import { links, linkOf, services, type ServiceId } from '../engine/graph';
import { LAMP_STEP, type Area, type PanelLayout } from './layout';

/** Every word that is printed on the hardware. */
export interface PlateWords {
  services: Record<ServiceId, string>;
  breakers: string;
  on: string;
  off: string;
  delay: string;
  /** Said of the three services that others lean on: what happens without them, in two short lines. */
  without: Partial<Record<ServiceId, readonly [string, string]>>;
}

export const INK = '#1c1512';
const SILK = '"Panel Silk", "Panel Arabic", sans-serif';

/** The three outcomes in one small set of signs: the more ink, the worse. Used on the plate and on the paper. */
export function drawSign(pen: CanvasRenderingContext2D, sign: 'served' | 'degraded' | 'failed', x: number, y: number, size: number) {
  const half = size / 2;
  pen.lineWidth = size * 0.16;
  if (sign === 'failed') {
    pen.fillRect(x - half, y - half, size, size);
    return;
  }
  const inset = pen.lineWidth / 2;
  pen.strokeRect(x - half + inset, y - half + inset, size - pen.lineWidth, size - pen.lineWidth);
  if (sign === 'served') return;
  pen.beginPath();
  pen.moveTo(x - half, y + half);
  pen.lineTo(x + half, y + half);
  pen.lineTo(x + half, y - half);
  pen.fill();
}

/** Prints the plate: names, rules, signs and scales. One unit is `scale` pixels. */
export function drawLettering(pen: CanvasRenderingContext2D, layout: PanelLayout, words: PlateWords, scale: number) {
  const { mirrored, type, cells, cords, master, kind } = layout;
  const start = mirrored ? 'right' : 'left';
  const ahead = mirrored ? -1 : 1;
  const text = (value: string, x: number, y: number, size: number, align: CanvasTextAlign = 'left', weight = 640) => {
    pen.font = `${weight} ${size}px ${SILK}`;
    pen.textAlign = align;
    pen.fillText(value, x, y);
  };

  pen.save();
  pen.scale(scale, scale);
  pen.fillStyle = pen.strokeStyle = INK;
  pen.textBaseline = 'alphabetic';
  pen.direction = mirrored ? 'rtl' : 'ltr';

  const names = mirrored ? type.name * 1.12 : type.name;
  const small = mirrored ? type.small * 1.14 : type.small;

  for (const { id } of services) {
    const cell = cells[id];
    text(words.services[id], cell.name.x, cell.name.y, names, start, 700);
    const lines = words.without[id];
    if (lines && cell.without) lines.forEach((line, i) => text(line, cell.without!.x, cell.without!.y + i * small * 1.32, small, start, i === 0 ? 560 : 700));
    (['served', 'degraded', 'failed'] as const).forEach((sign, i) => {
      drawSign(pen, sign, cell.lamps.x + ahead * (i * LAMP_STEP + 0.125), cell.lamps.y, 0.08);
    });
  }

  pen.lineWidth = 0.011;
  const rule = (x0: number, y0: number, x1: number, y1: number) => {
    pen.beginPath();
    pen.moveTo(x0, y0);
    pen.lineTo(x1, y1);
    pen.stroke();
  };
  if (kind === 'wide') {
    for (const { id } of services) {
      const cell = cells[id];
      const edge = mirrored ? cell.x : cell.x + cell.w;
      rule(edge, cell.y + 0.04, edge, cell.y + cell.h - 0.02);
    }
  } else {
    const { checkout, catalogue, search, stock, payments, cache } = cells;
    const inner = (cell: Area) => (mirrored ? cell.x + cell.w : cell.x);
    const foot = search.y + search.h;
    rule(inner(checkout), checkout.y + 0.06, inner(checkout), foot - 0.06);
    rule(inner(stock), stock.y + 0.06, inner(stock), foot - 0.06);
    for (const cell of [catalogue, search, payments, cache]) rule(cell.x + (mirrored || cell === catalogue || cell === search ? 0.08 : 0.6), cell.y, cell.x + cell.w - (mirrored && cell !== catalogue && cell !== search ? 0.6 : 0.08), cell.y);
    rule(0.16, foot, layout.plate.w - 0.16, foot);
  }

  for (const { id } of links) {
    const cord = cords[id];
    if (kind === 'wide') text(words.services[linkOf[id].to], cord.lever.x, cord.lever.y - 0.365, small, 'center', 620);
    // A ring with a gap marks the jack a call comes in through.
    pen.lineWidth = 0.02;
    pen.beginPath();
    pen.arc(cord.in.x, cord.in.y, 0.262, -Math.PI * 0.36, Math.PI * 1.36);
    pen.stroke();
  }

  drawScale(pen, layout);
  const { titles } = layout;
  text(words.delay, titles.delay.x, titles.delay.y, names, start, 700);
  text(words.breakers, titles.breakers.x, titles.breakers.y, names, 'center', 700);
  if (kind === 'wide') {
    text(words.on, master.x + master.w / 2, master.y - 0.12, small * 1.1, 'center', 700);
    text(words.off, master.x + master.w / 2, master.y + master.h + 0.22, small * 1.1, 'center', 700);
  } else {
    const beside = mirrored ? master.x + master.w + 0.14 : master.x - 0.14;
    const end = mirrored ? 'left' : 'right';
    text(words.on, beside, master.y + 0.17, small, end, 700);
    text(words.off, beside, master.y + master.h - 0.09, small, end, 700);
  }
  pen.restore();
}

/** Lamps in the order served, degraded, failed, and the two shades of the worker meter. */
export const LAMPS = ['#00b84a', '#ff9a00', '#ff1e08'] as const;
export const METER = { busy: '#fff1d6', full: '#ff3a1a' };

/** The knob's scale. It turns the same way in both languages. */
export const KNOB = { from: -2.36, to: 2.36 };

function drawScale(pen: CanvasRenderingContext2D, { knob }: PanelLayout) {
  const marks = 20;
  for (let i = 0; i <= marks; i += 1) {
    const angle = KNOB.from + ((KNOB.to - KNOB.from) * i) / marks - Math.PI / 2;
    const long = i % 5 === 0;
    const far = knob.r + (long ? 0.17 : 0.13);
    pen.lineWidth = long ? 0.022 : 0.012;
    pen.beginPath();
    pen.moveTo(knob.x + Math.cos(angle) * (knob.r + 0.075), knob.y + Math.sin(angle) * (knob.r + 0.075));
    pen.lineTo(knob.x + Math.cos(angle) * far, knob.y + Math.sin(angle) * far);
    pen.stroke();
  }
}

/** The display beside the knob: which service it slows, and by how much. */
export function drawDial(pen: CanvasRenderingContext2D, { dial, mirrored }: PanelLayout, name: string, value: string) {
  const w = dial.w - 0.08;
  const h = dial.h - 0.08;
  pen.fillStyle = '#120d0b';
  pen.fillRect(0, 0, w, h);
  pen.direction = mirrored ? 'rtl' : 'ltr';
  pen.textAlign = 'start';
  pen.textBaseline = 'alphabetic';
  const x = mirrored ? w - 0.06 : 0.06;
  pen.fillStyle = '#ffb08a';
  pen.font = `600 ${h * (mirrored ? 0.34 : 0.36)}px ${SILK}`;
  pen.fillText(name, x, h * (mirrored ? 0.38 : 0.43));
  pen.fillStyle = '#ff7a3d';
  pen.font = `700 ${h * (mirrored ? 0.36 : 0.42)}px ${SILK}`;
  pen.fillText(value, x, h * (mirrored ? 0.78 : 0.86));
}
