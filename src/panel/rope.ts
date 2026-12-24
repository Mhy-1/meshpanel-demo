import type { Point } from './view';

/** What a cable cannot pass through. */
export interface Room {
  desk: number;
  /** Pushes a point out of the plate and its case, and back onto the desk. */
  keepOut(point: Point, radius: number): void;
}

export interface RopeShape {
  /** Length of the cable between the two plugs. */
  length: number;
  radius: number;
  plug: { length: number; radius: number };
  /** Distance from the plate at which the middle likes to hang. */
  drift: number;
  /** The same for the plug once it is loose. Far enough, and it lands in front of the other cables. */
  landing: number;
}

const STEP = 1 / 120;
const PASSES = 22;
const GRAVITY = -30;
/** Links are about this long whatever the cable, so that a short cable does not bend tighter than a long one. */
const LINK = 0.15;
/** Seconds after which a cable that nobody touches lies still. */
const REST_AFTER = 6;

/**
 * A cable and its two plugs as one chain of points (Verlet integration with distance constraints). The first
 * and the last link of the chain are the plugs themselves: longer, heavier and stiff.
 */
export class Rope {
  readonly points: Point[] = [];
  /** Points that a jack or a hand is holding. */
  readonly hold = new Map<number, Point>();
  /** The plug at the far end: its nose goes into the jack, its back holds the cable. */
  readonly nose: number;
  readonly back: number;
  private before: Point[] = [];
  private spans: number[] = [];
  private give: number[] = [];
  private spare = 0;
  /** Seconds since something last touched it. The longer ago, the calmer it gets. */
  private age = 0;
  private rested: Point[] = [];
  /** Moved by a hand, and not only leaned on by another cable. */
  private driven = false;
  asleep = false;

  constructor(
    readonly shape: RopeShape,
    private room: Room,
  ) {
    const links = Math.max(8, Math.round(shape.length / LINK));
    this.nose = links + 2;
    this.back = links + 1;
    for (let i = 0; i <= this.nose; i += 1) {
      this.points.push({ x: 0, y: 0, z: 0 });
      this.before.push({ x: 0, y: 0, z: 0 });
      this.give.push(i <= 1 || i >= this.back ? 0.3 : 1);
      if (i < this.nose) this.spans.push(i === 0 || i === this.back ? shape.plug.length : shape.length / links);
    }
  }

  /** Lays the cable between the points that are held, close to how it will come to rest. */
  lay() {
    const a = this.hold.get(1)!;
    const b = this.hold.get(this.back) ?? { x: a.x + 0.4, y: 0, z: a.z + this.shape.length * 0.4 };
    const apart = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    // The sag of a shallow parabola of this length.
    const sag = Math.sqrt(Math.max(0.01, (3 * apart * (this.shape.length - apart)) / 8));
    const floor = this.room.desk + this.shape.radius;
    this.points.forEach((point, i) => {
      const t = Math.min(1, Math.max(0, (i - 1) / (this.back - 1)));
      point.x = a.x + (b.x - a.x) * t;
      point.y = Math.max(floor, a.y + (b.y - a.y) * t - 4 * t * (1 - t) * sag);
      point.z = a.z + (b.z - a.z) * t + Math.sin(t * Math.PI) * (this.shape.drift - a.z) * 0.6;
      const held = this.hold.get(i);
      if (held) Object.assign(point, held);
      Object.assign(this.before[i]!, point);
    });
    this.wake();
  }

  wake() {
    this.age = 0;
    this.driven = true;
    this.asleep = false;
    this.rested = [];
  }

  /**
   * Another cable leaned on it. It gives way, but does not start to swing, and does not pass the push on:
   * cables that keep waking each other would never rest.
   */
  private stir() {
    this.age = 3;
    this.driven = false;
    this.asleep = false;
    this.rested = [];
  }

  /** Adds speed to one point, in units per second. */
  push(index: number, by: Point) {
    const q = this.before[index]!;
    q.x -= by.x * STEP;
    q.y -= by.y * STEP;
    q.z -= by.z * STEP;
    this.wake();
  }

  /** Moves on by `dt` seconds. Returns whether anything moved. */
  step(dt: number): boolean {
    if (this.asleep) return false;
    this.spare = Math.min(this.spare + dt, 0.05);
    while (this.spare >= STEP) {
      this.spare -= STEP;
      this.age += STEP;
      this.once();
    }
    // It may tremble where it lies on another cable. It rests when it has not got anywhere for a while.
    if (this.age % 0.4 < dt) {
      const still = this.rested.length > 0 && this.points.every((p, i) => near(p, this.rested[i]!));
      this.rested = this.points.map((p) => ({ ...p }));
      this.asleep = still;
    }
    if (this.age > REST_AFTER) this.asleep = true;
    return true;
  }

  /** Pushes this cable and another apart where they touch, so that one lies over the other. */
  part(other: Rope) {
    const gap = this.shape.radius + other.shape.radius;
    for (let i = 1; i < this.back; i += 1) {
      const a = this.points[i]!;
      const b = this.points[i + 1]!;
      for (let j = 1; j < other.back; j += 1) {
        const c = other.points[j]!;
        if (Math.abs(a.x - c.x) > 0.6 || Math.abs(a.y - c.y) > 0.6 || Math.abs(a.z - c.z) > 0.6) continue;
        const d = other.points[j + 1]!;
        const near = closest(a, b, c, d);
        if (near.distance >= gap || near.distance < 0.00001) continue;
        if (gap - near.distance > 0.02) {
          if (this.asleep && other.driven) this.stir();
          if (other.asleep && this.driven) other.stir();
        }
        // A cable at rest does not give way, so the other one takes the whole of the push.
        const push = (gap - near.distance) / near.distance / (this.asleep || other.asleep ? 2 : 4);
        if (!this.asleep) {
          this.nudge(i, near, push);
          this.nudge(i + 1, near, push);
        }
        if (!other.asleep) {
          other.nudge(j, near, -push);
          other.nudge(j + 1, near, -push);
        }
      }
    }
  }

  private nudge(i: number, by: Point, amount: number) {
    if (this.hold.has(i)) return;
    const p = this.points[i]!;
    p.x += by.x * amount;
    p.y += by.y * amount;
    p.z += by.z * amount;
  }

  /** How far in front of the plate the cable is drawn, `t` of the way along it. */
  private leaning(t: number) {
    const { drift, landing } = this.shape;
    if (this.hold.has(this.nose) || t < 0.5) return drift * Math.sin(t * Math.PI);
    return drift + (landing - drift) * (t * 2 - 1);
  }

  private thickness(i: number) {
    return i >= this.back || i <= 1 ? this.shape.plug.radius : this.shape.radius;
  }

  private once() {
    const { points, before, hold, room, spans, nose } = this;
    // Air and the weave take the swing out of a cable. What is left after some seconds is only trembling.
    const drag = 0.986 - Math.min(0.12, Math.max(0, this.age - 1.6) * 0.045);
    for (let i = 0; i <= nose; i += 1) {
      const p = points[i]!;
      const q = before[i]!;
      const held = hold.get(i);
      if (held) {
        Object.assign(q, p);
        Object.assign(p, held);
        continue;
      }
      const resting = p.y <= room.desk + this.thickness(i) + 0.004;
      const glide = resting ? 0.72 : drag;
      const vx = (p.x - q.x) * glide;
      const vy = (p.y - q.y) * drag;
      const vz = (p.z - q.z) * glide;
      Object.assign(q, p);
      p.x += vx;
      p.y += vy + GRAVITY * STEP * STEP;
      p.z += vz + (resting ? 0 : (this.leaning(i / nose) - p.z) * 0.0016);
    }
    for (let pass = 0; pass < PASSES; pass += 1) {
      for (let i = 0; i < nose; i += 1) this.link(i, i + 1, spans[i]!, 1);
      if (pass % 2 === 0) {
        // Neighbours further along are kept apart as well. That is the cable's stiffness, and the plug's strain relief.
        for (let i = 0; i < nose - 1; i += 1) this.apart(i, i + 2, (spans[i]! + spans[i + 1]!) * 0.965, 0.6);
        for (let i = 1; i < nose - 3; i += 1) this.apart(i, i + 3, (spans[i]! + spans[i + 1]! + spans[i + 2]!) * 0.9, 0.3);
      }
      for (let i = 0; i <= nose; i += 1) {
        if (hold.has(i)) continue;
        const p = points[i]!;
        const thick = this.thickness(i);
        room.keepOut(p, thick);
        if (p.y < room.desk + thick) p.y = room.desk + thick;
      }
    }
  }

  private apart(a: number, b: number, length: number, strength: number) {
    const p = this.points[a]!;
    const q = this.points[b]!;
    if (Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) < length) this.link(a, b, length, strength);
  }

  private link(a: number, b: number, length: number, strength: number) {
    const p = this.points[a]!;
    const q = this.points[b]!;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const dz = q.z - p.z;
    const distance = Math.hypot(dx, dy, dz) || 0.0001;
    const giveP = this.hold.has(a) ? 0 : this.give[a]!;
    const giveQ = this.hold.has(b) ? 0 : this.give[b]!;
    if (giveP + giveQ === 0) return;
    const pull = (((distance - length) / distance) * strength) / (giveP + giveQ);
    p.x += dx * pull * giveP;
    p.y += dy * pull * giveP;
    p.z += dz * pull * giveP;
    q.x -= dx * pull * giveQ;
    q.y -= dy * pull * giveQ;
    q.z -= dz * pull * giveQ;
  }
}

/** The shortest way from segment cd to segment ab. */
function closest(a: Point, b: Point, c: Point, d: Point) {
  const u = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const v = { x: d.x - c.x, y: d.y - c.y, z: d.z - c.z };
  const w = { x: a.x - c.x, y: a.y - c.y, z: a.z - c.z };
  const dot = (p: Point, q: Point) => p.x * q.x + p.y * q.y + p.z * q.z;
  const uu = dot(u, u);
  const uv = dot(u, v);
  const vv = dot(v, v);
  const uw = dot(u, w);
  const vw = dot(v, w);
  const area = uu * vv - uv * uv;
  const s = area < 1e-9 ? 0 : clamp((uv * vw - vv * uw) / area);
  const t = clamp((uv * s + vw) / vv);
  const x = w.x + u.x * s - v.x * t;
  const y = w.y + u.y * s - v.y * t;
  const z = w.z + u.z * s - v.z * t;
  return { x, y, z, distance: Math.hypot(x, y, z) };
}

const near = (p: Point, q: Point) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y) + Math.abs(p.z - q.z) < 0.012;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
