import { links, services, type LinkId } from '../../engine/graph';
import { CABLE, PLUG, type Cords } from '../cords';
import type { PanelView } from '../driver';
import { CLOTH, LAMP_STEP, type PanelLayout } from '../layout';
import { drawDial, drawLettering, INK, KNOB, LAMPS, METER, type PlateWords } from '../lettering';
import type { PanelState, TagText } from '../scene/scene';
import type { Strip } from '../strip';
import { drawTag } from '../tag-face';
import { plateToWorld, project, type Point } from '../view';

type Pen = CanvasRenderingContext2D;

/** Without a graphics chip every pixel is work for the processor, so the lights move at a calmer pace. */
const LIGHTS_EVERY = 1 / 20;
const LEVER = { closed: -0.62, 'half-open': 0, open: 0.62 };

interface Pulse {
  id: LinkId;
  age: number;
  lasts: number;
  reaches: boolean;
}

/**
 * The panel without 3D: a still picture of the bare plate, and on top of it everything that can change, painted
 * from the same state, the same cables and the same measures as the 3D scene.
 */
export class Drawing implements PanelView {
  private canvas = document.createElement('canvas');
  private pen = this.canvas.getContext('2d')!;
  /** Lettering, and then cables and levers: each painted again only when it changes. */
  private print = document.createElement('canvas');
  private body = document.createElement('canvas');
  private state: PanelState | null = null;
  private tag: { face: HTMLCanvasElement; on: TagText['on']; w: number; h: number } | null = null;
  private pulses: Pulse[] = [];
  private width = 0;
  private ratio = 1;
  private stale = true;
  private since = 1;
  /** What the last painting showed: whether there were lights in it, and how far the paper had run. */
  private lit = false;
  private turned = 0;

  constructor(
    host: HTMLElement,
    private layout: PanelLayout,
    private cords: Cords,
    private words: PlateWords,
    private strip: Strip,
  ) {
    host.append(this.canvas);
  }

  set(state: PanelState) {
    if (JSON.stringify(state) === JSON.stringify(this.state)) return;
    this.state = state;
    this.stale = true;
  }
  jump() {
    this.stale = true;
  }
  tear() {
    this.stale = true;
  }
  pulse(id: LinkId, reaches: boolean) {
    if (this.pulses.length < 40) this.pulses.push({ id, age: 0, lasts: 0.42 + this.layout.cords[id].length * 0.05, reaches });
  }
  hang(tag: TagText | null, { w, h }: { w: number; h: number }) {
    this.tag = tag && { face: drawTag(tag.lines, w, h, this.layout.mirrored), on: tag.on, w, h };
    this.stale = true;
  }

  resize(_room: unknown, stage: { width: number }, ratio: number) {
    this.width = stage.width;
    this.ratio = Math.min(2, ratio);
    for (const canvas of [this.canvas, this.print, this.body]) {
      canvas.width = Math.round(stage.width * this.ratio);
      canvas.height = Math.round((stage.width / this.layout.aspect) * this.ratio);
    }
    this.letter();
    this.stale = true;
  }

  frame(dt: number, { moved, turn, ink }: { moved: boolean; turn: number; ink: boolean }) {
    this.since += dt;
    this.pulses = this.pulses.filter((pulse) => (pulse.age += dt) < pulse.lasts * (pulse.reaches ? 1 : 1.4));
    // Lights and paper that are on the move, and once more after the last light has gone out.
    const lively = this.pulses.length > 0 || this.lit || turn !== this.turned;
    if (!(moved || this.stale || ink || (lively && this.since > LIGHTS_EVERY)) || !this.width) return;
    this.since = 0;
    this.lit = this.pulses.length > 0;
    this.turned = turn;
    if (moved || this.stale) this.paintBody();
    this.stale = false;
    const { pen, canvas } = this;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    this.paintPaper(turn);
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.drawImage(this.print, 0, 0);
    pen.drawImage(this.body, 0, 0);
    this.scaled(pen);
    for (const pulse of this.pulses) this.paintPulse(pulse);
  }

  dispose() {
    this.canvas.remove();
  }

  /** From here on, one step of the pen is one CSS pixel of the stage. */
  private scaled(pen: Pen) {
    pen.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
  }

  private at(point: Point) {
    return project(this.layout, point, this.width);
  }
  private on(x: number, y: number, out = 0) {
    return this.at(plateToWorld(this.layout, x, y, out));
  }

  /**
   * Lays a flat picture on the plate. The camera looks at the plate without turning, so every line of the
   * plate stays level and only its width changes: the picture is laid down in thin level bands.
   */
  private lay(pen: Pen, picture: CanvasImageSource, from: { x: number; y: number; w: number; h: number }, to: { x: number; y: number; w: number; h: number }, out: number) {
    const bands = Math.ceil((this.on(to.x, to.y + to.h, out).y - this.on(to.x, to.y, out).y) * this.ratio);
    for (let i = 0; i < bands; i += 1) {
      const start = this.on(to.x, to.y + (to.h * i) / bands, out);
      const end = this.on(to.x + to.w, to.y + (to.h * i) / bands, out);
      const next = this.on(to.x, to.y + (to.h * (i + 1)) / bands, out);
      // Each band reaches a little into the next one, so that no gap shows between them.
      pen.drawImage(picture, from.x, from.y + (from.h * i) / bands, from.w, from.h / bands, start.x, start.y, end.x - start.x, next.y - start.y + 0.35);
    }
  }

  private letter() {
    const { layout, words } = this;
    const { w, h } = layout.plate;
    const scale = layout.kind === 'wide' ? 200 : 260;
    const flat = document.createElement('canvas');
    flat.width = Math.round(w * scale);
    flat.height = Math.round(h * scale);
    drawLettering(flat.getContext('2d')!, layout, words, scale);
    const pen = this.print.getContext('2d')!;
    this.scaled(pen);
    this.lay(pen, flat, { x: 0, y: 0, w: flat.width, h: flat.height }, { x: 0, y: 0, w, h }, 0.012);

    const { head, mirrored } = layout;
    const at = this.on(mirrored ? head.x + head.w - 0.14 : head.x + 0.14, head.y + head.h - 0.16, 0.28);
    pen.fillStyle = '#f4efe5';
    pen.font = `700 ${(head.w - 0.16) * 0.145 * at.scale}px "Panel Silk"`;
    pen.textAlign = mirrored ? 'right' : 'left';
    pen.fillText('MeshPanel', at.x, at.y);
  }

  private paintPaper(turn: number) {
    const { pen, strip, layout } = this;
    const { paper, mirrored, head } = layout;
    const long = strip.canvas.width;
    const { w } = layout.plate;
    // Seen between the recorder and the start edge of the plate.
    const inner = mirrored ? head.x + head.w - 0.02 : head.x + 0.02;
    const seen = mirrored ? w - inner : inner;
    const piece = document.createElement('canvas');
    piece.width = Math.round(seen * strip.scale);
    piece.height = strip.canvas.height;
    const into = piece.getContext('2d')!;
    // The loop is unrolled into one piece, with the newest print at the slot. See `turn` in the strip.
    const start = mirrored ? (turn - 1) * long + (paper.from - inner) * strip.scale : paper.to * strip.scale - turn * long;
    for (const shift of [-long, 0, long]) into.drawImage(strip.canvas, Math.round(start + shift), 0);
    // The channel lies in the shade of the plate, and warms the white of the paper.
    into.globalCompositeOperation = 'multiply';
    const shade = into.createLinearGradient(0, 0, 0, piece.height);
    shade.addColorStop(0, '#d8cdbf');
    shade.addColorStop(0.1, '#f4ece1');
    shade.addColorStop(1, '#f6efe5');
    into.fillStyle = shade;
    into.fillRect(0, 0, piece.width, piece.height);
    this.scaled(pen);
    this.lay(pen, piece, { x: 0, y: 0, w: piece.width, h: piece.height }, { x: mirrored ? inner : 0, y: paper.y, w: seen, h: paper.h }, 0);
  }

  private paintBody() {
    const { state, layout } = this;
    const pen = this.body.getContext('2d')!;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, this.body.width, this.body.height);
    if (!state) return;
    this.scaled(pen);
    this.paintGauges(pen, state);
    for (const { id } of links) this.paintLever(pen, id, LEVER[state.levers[id]]);
    this.paintKnob(pen, state.knob);
    this.paintRocker(pen, state.breakers);
    const order = [...links].sort((a, b) => layout.cords[a.id].drift - layout.cords[b.id].drift);
    for (const { id } of order) this.paintShadow(pen, id);
    for (const { id } of order) this.paintCable(pen, id);
    this.paintTag(pen);
  }

  private paintGauges(pen: Pen, state: PanelState) {
    const { cells, mirrored } = this.layout;
    const ahead = mirrored ? -1 : 1;
    for (const { id, workers } of services) {
      const { lamps, meter, pilot } = cells[id];
      const lit = { served: 0, degraded: 1, failed: 2, idle: -1 }[state.lamps[id]];
      if (lit >= 0) this.paintLight(pen, lamps.x + ahead * lit * LAMP_STEP, lamps.y, LAMPS[lit]!);
      if (state.knob.service === id) this.paintLight(pen, pilot.x, pilot.y, '#ff5a1f');
      const gap = 0.02;
      const cell = (meter.w - 0.05 - gap * (workers - 1)) / workers;
      pen.fillStyle = state.busy[id] >= workers ? METER.full : METER.busy;
      for (let i = 0; i < state.busy[id]; i += 1) {
        const place = mirrored ? workers - 1 - i : i;
        const x = meter.x + 0.025 + place * (cell + gap);
        const a = this.on(x, meter.y - 0.037, 0.03);
        const b = this.on(x + cell, meter.y + 0.037, 0.03);
        pen.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      }
    }
  }

  private paintLight(pen: Pen, x: number, y: number, color: string) {
    const { x: px, y: py, scale } = this.on(x, y, 0.03);
    const glow = pen.createRadialGradient(px, py, scale * 0.04, px, py, scale * 0.2);
    glow.addColorStop(0, `${color}88`);
    glow.addColorStop(1, `${color}00`);
    pen.fillStyle = glow;
    pen.fillRect(px - scale * 0.2, py - scale * 0.2, scale * 0.4, scale * 0.4);
    disc(pen, px, py, scale * 0.054, color);
    disc(pen, px - scale * 0.016, py - scale * 0.018, scale * 0.016, 'rgba(255,255,255,0.7)');
  }

  private paintLever(pen: Pen, id: LinkId, angle: number) {
    const { x, y } = this.layout.cords[id].lever;
    const down = Math.min(1, Math.max(0, (angle + 0.45) / 0.9));
    if (down > 0.05) {
      const a = this.on(x - 0.115, y - 0.25, -0.02);
      const b = this.on(x + 0.115, y - 0.25 + 0.31 * down, -0.02);
      const r = (b.x - a.x) / 2;
      pen.fillStyle = '#d5210d';
      pen.beginPath();
      pen.moveTo(a.x, b.y);
      pen.lineTo(a.x, a.y + r);
      pen.arc(a.x + r, a.y + r, r, Math.PI, 0);
      pen.lineTo(b.x, b.y);
      pen.fill();
    }
    const along = (reach: number) => this.on(x, y + Math.sin(angle) * reach, -0.05 + Math.cos(angle) * reach);
    const seat = along(0);
    const neck = along(0.17);
    const tip = along(0.33);
    bar(pen, seat, neck, 0.09 * seat.scale, '#8d8983');
    bar(pen, { x: neck.x + 2, y: neck.y + 3 }, { x: tip.x + 2, y: tip.y + 3 }, 0.166 * tip.scale, 'rgba(60,30,16,0.28)');
    bar(pen, neck, tip, 0.166 * tip.scale, '#d6cfc0');
    bar(pen, { x: neck.x - 1, y: neck.y - 1 }, { x: tip.x - 1, y: tip.y - 1 }, 0.12 * tip.scale, '#f7f2e6');
  }

  private paintKnob(pen: Pen, knob: PanelState['knob']) {
    const { layout } = this;
    const { x, y, r } = layout.knob;
    const angle = KNOB.from + (KNOB.to - KNOB.from) * knob.turn - Math.PI / 2;
    const from = this.on(x + Math.cos(angle) * r * 0.3, y + Math.sin(angle) * r * 0.3, 0.34);
    const to = this.on(x + Math.cos(angle) * r * 0.7, y + Math.sin(angle) * r * 0.7, 0.34);
    bar(pen, from, to, 0.04 * from.scale, '#ff4d12');
    const { dial } = layout;
    const face = document.createElement('canvas');
    const scale = 300;
    face.width = (dial.w - 0.08) * scale;
    face.height = (dial.h - 0.08) * scale;
    const into = face.getContext('2d')!;
    into.scale(scale, scale);
    drawDial(into, layout, knob.name, knob.value);
    const a = this.on(dial.x + 0.04, dial.y + 0.04, 0.026);
    const b = this.on(dial.x + dial.w - 0.04, dial.y + dial.h - 0.04, 0.026);
    pen.drawImage(face, a.x, a.y, b.x - a.x, b.y - a.y);
  }

  private paintRocker(pen: Pen, on: boolean) {
    const { master } = this.layout;
    const inset = 0.05;
    const corner = (x: number, y: number, out: number) => this.on(master.x + x * master.w, master.y + y * master.h, out);
    const high = on ? 0.05 : 0.14;
    const low = on ? 0.14 : 0.05;
    const shape = [corner(inset, inset, high), corner(1 - inset, inset, high), corner(1 - inset, 1 - inset, low), corner(inset, 1 - inset, low)];
    const light = pen.createLinearGradient(0, shape[0]!.y, 0, shape[2]!.y);
    light.addColorStop(0, on ? '#ff5526' : '#a93411');
    light.addColorStop(0.5, on ? '#ff3f08' : '#872508');
    light.addColorStop(1, on ? '#ff6a3c' : '#6f1c05');
    pen.fillStyle = light;
    pen.beginPath();
    shape.forEach(({ x, y }) => pen.lineTo(x, y));
    pen.fill();
    const upper = corner(0.5, 0.2, high);
    const lower = corner(0.5, 0.8, low);
    bar(pen, { x: upper.x, y: upper.y - 0.06 * upper.scale }, { x: upper.x, y: upper.y + 0.06 * upper.scale }, 0.028 * upper.scale, '#f6f1e4');
    pen.strokeStyle = '#f6f1e4';
    pen.lineWidth = 0.026 * lower.scale;
    pen.beginPath();
    pen.arc(lower.x, lower.y, 0.056 * lower.scale, 0, Math.PI * 2);
    pen.stroke();
  }

  private path(pen: Pen, points: { x: number; y: number }[], dx = 0, dy = 0) {
    pen.beginPath();
    pen.moveTo(points[0]!.x + dx, points[0]!.y + dy);
    for (let i = 1; i < points.length - 1; i += 1) {
      const a = points[i]!;
      const b = points[i + 1]!;
      pen.quadraticCurveTo(a.x + dx, a.y + dy, (a.x + b.x) / 2 + dx, (a.y + b.y) / 2 + dy);
    }
    pen.lineTo(points.at(-1)!.x + dx, points.at(-1)!.y + dy);
  }

  /** The shadow a cable throws: on the plate behind it, or on the desk under it. */
  private paintShadow(pen: Pen, id: LinkId) {
    const { rope } = this.cords.all[id];
    const side = this.layout.mirrored ? -1 : 1;
    const foot = plateToWorld(this.layout, 0, this.layout.plate.h, 0);
    const plate: Point[] = [];
    const desk: Point[] = [];
    for (const p of rope.points.slice(1, -1)) {
      const low = p.y - p.z * 0.8;
      if (low > foot.y) plate.push({ x: p.x + p.z * 0.5 * side, y: low, z: foot.z });
      else if (p.y < foot.y) desk.push({ x: p.x + p.y * 0.42 * side, y: 0, z: p.z - p.y * 0.55 });
    }
    pen.lineCap = 'round';
    pen.lineJoin = 'round';
    for (const [points, color] of [[plate, 'rgba(70,40,24,0.07)'], [desk, 'rgba(110,21,0,0.1)']] as const) {
      if (points.length < 3) continue;
      const line = points.map((p) => this.at(p));
      for (const wide of [4.4, 3, 1.8]) {
        pen.strokeStyle = color;
        pen.lineWidth = CABLE * line[0]!.scale * wide;
        this.path(pen, line);
        pen.stroke();
      }
    }
  }

  private paintCable(pen: Pen, id: LinkId) {
    const { rope } = this.cords.all[id];
    const cloth = CLOTH[this.layout.cords[id].cloth];
    const line = rope.points.slice(1, -1).map((p) => this.at(p));
    const thick = CABLE * 2 * line[0]!.scale;
    pen.lineCap = 'round';
    pen.lineJoin = 'round';
    const stroke = (color: string, wide: number, shift: number) => {
      pen.strokeStyle = color;
      pen.lineWidth = thick * wide;
      this.path(pen, line, -shift * thick, -shift * thick);
      pen.stroke();
    };
    stroke(cloth, 1, 0);
    stroke('rgba(0,0,0,0.3)', 1, 0);
    stroke(cloth, 0.78, 0.07);
    stroke('rgba(255,255,255,0.22)', 0.2, 0.2);
    this.paintPlug(pen, rope.points[0]!, rope.points[1]!, cloth, false);
    this.paintPlug(pen, rope.points[rope.nose]!, rope.points[rope.back]!, cloth, this.cords.all[id].hold !== 'in');
  }

  /** A turned part is a stack of discs, and drawn as one it looks right from every side. */
  private paintPlug(pen: Pen, nose: Point, back: Point, cloth: string, pin: boolean) {
    const along = (t: number): Point => ({ x: nose.x + ((back.x - nose.x) * t) / PLUG.length, y: nose.y + ((back.y - nose.y) * t) / PLUG.length, z: nose.z + ((back.z - nose.z) * t) / PLUG.length });
    const parts: [number, number, number, string][] = [
      [0, 0.07, 0.112, '#b9b5ae'],
      [0.07, 0.62, 0.126, cloth],
      [0.62, 1.03, 0.09, '#1a1614'],
    ];
    if (pin) parts.unshift([-0.55, 0, 0.056, '#b98b45']);
    const discs = parts.flatMap(([from, to, r, color]) => Array.from({ length: 9 }, (_, i) => ({ t: from + ((to - from) * i) / 8, r, color })));
    // The end that is nearer to the camera is painted last.
    if (this.at(nose).scale > this.at(back).scale) discs.reverse();
    for (const { t, r, color } of discs) {
      const { x, y, scale } = this.at(along(t));
      disc(pen, x, y, r * scale, color);
      disc(pen, x + r * scale * 0.18, y + r * scale * 0.1, r * scale * 0.82, 'rgba(0,0,0,0.05)');
      disc(pen, x - r * scale * 0.34, y - r * scale * 0.34, r * scale * 0.34, 'rgba(255,255,255,0.045)');
    }
  }

  private paintTag(pen: Pen) {
    const { tag, layout, cords } = this;
    if (!tag) return;
    const { master, mirrored } = layout;
    const tied = tag.on === 'cable' ? this.at(cords.knot()) : this.on(mirrored ? master.x + 0.04 : master.x + master.w - 0.04, master.y + master.h + 0.04, 0.2);
    pen.save();
    pen.translate(tied.x, tied.y);
    pen.rotate(mirrored ? -0.04 : 0.04);
    pen.strokeStyle = INK;
    pen.lineWidth = 0.02 * tied.scale;
    pen.beginPath();
    pen.moveTo(0, 0);
    pen.lineTo(0, 0.38 * tied.scale);
    pen.stroke();
    const w = tag.w * tied.scale;
    const h = tag.h * tied.scale;
    const cut = Math.min(w, h) * 0.24;
    pen.translate(-w / 2, 0.29 * tied.scale);
    pen.beginPath();
    for (const [x, y] of [[cut, 0], [w - cut, 0], [w, cut], [w, h], [0, h], [0, cut]] as const) pen.lineTo(x, y);
    pen.closePath();
    pen.shadowColor = 'rgba(90,24,0,0.45)';
    pen.shadowBlur = 12 * this.ratio;
    pen.shadowOffsetX = pen.shadowOffsetY = 5 * this.ratio;
    pen.fillStyle = '#fffaf0';
    pen.fill();
    pen.shadowColor = 'transparent';
    pen.clip();
    pen.drawImage(tag.face, 0, 0, w, h);
    pen.restore();
  }

  private paintPulse({ id, age, lasts, reaches }: Pulse) {
    const { pen } = this;
    const { points } = this.cords.all[id].rope;
    const t = Math.min(1, age / lasts);
    const at = 1 + t * (points.length - 3);
    const i = Math.min(points.length - 3, Math.floor(at));
    const a = points[i]!;
    const b = points[i + 1]!;
    const f = at - i;
    const { x, y, scale } = this.at({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f });
    const r = CABLE * scale;
    disc(pen, x, y, r * 1.5, reaches || t < 0.6 ? 'rgba(255,240,205,0.3)' : 'rgba(255,60,20,0.35)');
    disc(pen, x, y, r * 0.95, reaches || t < 0.6 ? '#fff3d6' : '#ff5230');
  }
}

function disc(pen: Pen, x: number, y: number, r: number, color: string) {
  pen.fillStyle = color;
  pen.beginPath();
  pen.arc(x, y, r, 0, Math.PI * 2);
  pen.fill();
}

function bar(pen: Pen, from: { x: number; y: number }, to: { x: number; y: number }, thick: number, color: string) {
  pen.strokeStyle = color;
  pen.lineWidth = thick;
  pen.lineCap = 'round';
  pen.beginPath();
  pen.moveTo(from.x, from.y);
  pen.lineTo(to.x, to.y);
  pen.stroke();
}
