import { links, type LinkId } from '../engine/graph';
import type { PanelLayout } from './layout';
import { Rope, type Room } from './rope';
import { plateNormal, plateToWorld, type Point } from './view';

export const PLUG = { length: 0.98, radius: 0.125 };
export const CABLE = 0.062;
/** Pulled this far out of the jack, the contact is broken. */
const BREAKS_AT = 0.42;
/** Let go this close to its jack, the plug goes in. */
const CATCHES_AT = 0.85;
const SAG = 0.13;
/** Nothing slides further towards the visitor than this, or it would leave the first screen and be out of reach. */
const DESK_ENDS = 2.05;

type Hold = 'in' | 'hand' | 'loose' | 'going-out' | 'going-in';

export interface Cord {
  rope: Rope;
  hold: Hold;
  /** How far the nose is out of its jack while it still points at it. */
  out: number;
  aim: number;
  time: number;
  from: Point;
}

const ease = (t: number) => 1 - (1 - t) ** 3;
const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

/** Every cable on the panel: where its plugs are, and who holds them. Knows nothing about drawing. */
export class Cords {
  readonly all: Record<LinkId, Cord>;
  /** Called when a plug has gone all the way into its jack. */
  seated: (id: LinkId) => void = () => {};
  private normal: Point;
  private along: Point;

  constructor(
    private layout: PanelLayout,
    unplugged: readonly LinkId[] = [],
  ) {
    const { y, z } = plateNormal(layout);
    this.normal = { x: 0, y, z };
    // A plug in its jack hangs a little under the weight of its cable.
    this.along = { x: 0, y: y * Math.cos(SAG) - z * Math.sin(SAG), z: z * Math.cos(SAG) + y * Math.sin(SAG) };
    const room = this.room();
    this.all = Object.fromEntries(
      links.map(({ id }) => {
        const { out, length, drift } = layout.cords[id];
        const rope = new Rope({ length, radius: CABLE, plug: PLUG, drift, landing: layout.kind === 'wide' ? 1.55 : 0.6 }, room);
        const start = plateToWorld(layout, out.x, out.y, 0);
        rope.hold.set(0, start);
        rope.hold.set(1, this.behind(start));
        const cord: Cord = { rope, hold: 'in', out: 0, aim: 0, time: 0, from: start };
        this.keep(id, cord, 0);
        rope.lay();
        return [id, cord];
      }),
    ) as Record<LinkId, Cord>;
    for (const id of unplugged) this.pull(id);
  }

  /** Lets the cables come to rest. Done in slices, because it takes longer than one frame. */
  async settle() {
    while (!this.still()) {
      const began = performance.now();
      while (performance.now() - began < 7 && this.step(1 / 60));
      await new Promise((next) => setTimeout(next));
    }
  }

  private still() {
    return links.every(({ id }) => this.all[id].rope.asleep);
  }

  private room(): Room {
    const { layout, normal } = this;
    const { w, h } = layout.plate;
    const foot = plateToWorld(layout, 0, h, 0);
    return {
      desk: 0,
      keepOut(p, radius) {
        if (p.z > DESK_ENDS) p.z = DESK_ENDS;
        if (Math.abs(p.x) > w / 2) return;
        const y = p.y - foot.y;
        const z = p.z - foot.z;
        const out = y * normal.y + z * normal.z;
        const up = y * normal.z - z * normal.y;
        if (up < 0 || up > h || out > radius || out < -1) return;
        p.y += normal.y * (radius - out);
        p.z += normal.z * (radius - out);
      },
    };
  }

  jack(id: LinkId, out = 0): Point {
    const spot = this.layout.cords[id].in;
    return plateToWorld(this.layout, spot.x, spot.y, out);
  }

  private behind(nose: Point): Point {
    const { along } = this;
    return { x: nose.x, y: nose.y + along.y * PLUG.length, z: nose.z + along.z * PLUG.length };
  }

  private keep(id: LinkId, cord: Cord, out: number) {
    cord.out = out;
    const nose = this.jack(id, out);
    cord.rope.hold.set(cord.rope.nose, nose);
    cord.rope.hold.set(cord.rope.back, this.behind(nose));
  }

  private letGo(cord: Cord) {
    cord.hold = 'loose';
    cord.rope.hold.delete(cord.rope.nose);
    cord.rope.hold.delete(cord.rope.back);
    cord.rope.wake();
  }

  /** The plug slides out by itself and falls. One that is still on its way in is let go where it is. */
  pull(id: LinkId) {
    const cord = this.all[id];
    if (cord.hold === 'going-in') this.letGo(cord);
    if (cord.hold !== 'in') return;
    cord.hold = 'going-out';
    cord.time = 0;
    cord.rope.wake();
  }

  /** The plug finds its jack from wherever it lies. */
  plug(id: LinkId) {
    const cord = this.all[id];
    if (cord.hold === 'in' || cord.hold === 'going-in') return;
    cord.from = { ...cord.rope.points[cord.rope.nose]! };
    cord.hold = 'going-in';
    cord.time = 0;
    cord.rope.wake();
  }

  /** Makes a seated plug lean out a little, as an answer to a pointer or as an invitation. */
  lean(id: LinkId, aim: number) {
    const cord = this.all[id];
    if (cord.hold !== 'in' || cord.aim === aim) return;
    cord.aim = aim;
    cord.rope.wake();
  }

  grab(id: LinkId) {
    const cord = this.all[id];
    cord.hold = 'hand';
    cord.rope.wake();
  }

  /** The hand moves to `at`. Returns whether the plug still makes contact. */
  drag(id: LinkId, at: Point): boolean {
    const cord = this.all[id];
    const jack = this.jack(id);
    const away = Math.hypot(at.x - jack.x, at.y - jack.y, at.z - jack.z);
    if (cord.out < BREAKS_AT && away < BREAKS_AT * 3) {
      this.keep(id, cord, Math.min(BREAKS_AT * 0.7, away / 3));
      cord.rope.wake();
      return true;
    }
    cord.out = BREAKS_AT;
    cord.rope.hold.set(cord.rope.nose, at);
    cord.rope.hold.set(cord.rope.back, this.behind(at));
    cord.rope.wake();
    return false;
  }

  /** Where the paper tag is tied: right behind the plug, or on a small panel further along the cable, clear of the lettering. */
  knot(): Point {
    const { rope } = this.all['checkout-payments'];
    const { x, y, z } = rope.points[this.layout.kind === 'wide' ? rope.back : rope.back - 3]!;
    return { x, y: y - 0.06, z: z + 0.14 };
  }

  /** Whether a plug let go here would find its jack. */
  near(id: LinkId): boolean {
    const { rope } = this.all[id];
    const nose = rope.points[rope.nose]!;
    const jack = this.jack(id, 0.3);
    return Math.hypot(nose.x - jack.x, nose.y - jack.y) < CATCHES_AT;
  }

  /** Lets go of a plug that never lost contact. */
  settleIn(id: LinkId) {
    const cord = this.all[id];
    cord.hold = 'in';
    cord.aim = 0;
    cord.rope.wake();
  }

  release(id: LinkId): boolean {
    const cord = this.all[id];
    if (this.near(id)) {
      cord.hold = 'loose';
      this.plug(id);
      return true;
    }
    this.letGo(cord);
    // It drops towards the visitor, in front of the other cables, where it can be picked up again.
    const { rope } = cord;
    for (const end of [rope.nose, rope.back]) rope.push(end, { x: 0, y: 1, z: 5 });
    return false;
  }

  /** Once the hand has let go, a plug follows what was decided about it elsewhere in the meantime. */
  agree(id: LinkId, plugged: boolean) {
    const { hold } = this.all[id];
    if (plugged && hold === 'loose') this.plug(id);
    if (!plugged && hold === 'in') this.pull(id);
  }

  /** Skips every movement, for visitors who asked for less of it. */
  rest() {
    for (const { id } of links) {
      const cord = this.all[id];
      if (cord.hold === 'going-in') {
        cord.hold = 'in';
        this.keep(id, cord, 0);
        this.seated(id);
      }
      if (cord.hold === 'going-out') this.letGo(cord);
    }
    for (let i = 0; i < 400 && !this.still(); i += 1) this.step(1 / 60);
  }

  step(dt: number): boolean {
    let moved = false;
    for (const { id } of links) {
      const cord = this.all[id];
      cord.time += dt;
      if (cord.hold === 'in' && cord.out !== cord.aim) {
        const next = cord.out + (cord.aim - cord.out) * Math.min(1, dt * 14);
        this.keep(id, cord, Math.abs(next - cord.aim) < 0.002 ? cord.aim : next);
      } else if (cord.hold === 'going-out') {
        const t = Math.min(1, cord.time / 0.16);
        this.keep(id, cord, 0.75 * t * t);
        if (t === 1) {
          this.letGo(cord);
          const { normal } = this;
          cord.rope.push(cord.rope.nose, { x: 0, y: normal.y * 4 + 2.5, z: normal.z * 4 });
          cord.rope.push(cord.rope.back, { x: 0, y: normal.y * 4, z: normal.z * 4 });
        }
      } else if (cord.hold === 'going-in') {
        const lift = Math.min(1, cord.time / 0.34);
        const push = Math.min(1, Math.max(0, (cord.time - 0.32) / 0.11));
        const over = this.jack(id, 0.7 * (1 - push * push));
        const nose = mix(cord.from, over, ease(lift));
        cord.rope.hold.set(cord.rope.nose, nose);
        cord.rope.hold.set(cord.rope.back, this.behind(nose));
        if (push === 1) {
          cord.hold = 'in';
          cord.aim = 0;
          this.keep(id, cord, 0);
          this.seated(id);
        }
      }
      if (cord.rope.step(dt)) moved = true;
    }
    if (moved) this.separate();
    return moved;
  }

  private separate() {
    links.forEach(({ id }, i) => {
      const one = this.all[id].rope;
      for (const { id: next } of links.slice(i + 1)) {
        const other = this.all[next].rope;
        if (!one.asleep || !other.asleep) one.part(other);
      }
    });
  }
}
