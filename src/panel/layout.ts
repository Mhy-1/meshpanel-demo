import type { LinkId, ServiceId } from '../engine/graph';

/**
 * Where every part sits, in units measured from the top start corner of the plate. The 3D scene, the
 * lettering, the still picture and the buttons all read this one table, so they cannot drift apart.
 */

export interface Spot {
  x: number;
  y: number;
}
export interface Area extends Spot {
  w: number;
  h: number;
}

/** From one lamp to the next. */
export const LAMP_STEP = 0.255;

export type Cloth = 'ink' | 'cobalt' | 'yellow';
export const CLOTH: Record<Cloth, string> = { ink: '#1b1817', cobalt: '#1440d8', yellow: '#ffc21a' };

export interface Cell extends Area {
  name: Spot;
  /** The small light that says the knob is turned to this service. */
  pilot: Spot;
  /** The first of three lamps. The others follow in reading direction, each with its sign beside it. */
  lamps: Spot;
  /** Two short lines on what the callers do without this service. */
  without?: Spot;
  meter: Spot & { w: number };
}

export interface Cord {
  out: Spot;
  in: Spot;
  lever: Spot;
  cloth: Cloth;
  length: number;
  /** How far in front of the plate the middle hangs, so that cables that cross do not touch. */
  drift: number;
}

export interface PanelLayout {
  kind: 'wide' | 'upright';
  mirrored: boolean;
  plate: { w: number; h: number; lift: number; lean: number };
  cells: Record<ServiceId, Cell>;
  cords: Record<LinkId, Cord>;
  /** The channel the paper runs in, and how much of the paper hangs free beyond the start edge of the plate. */
  paper: { from: number; to: number; y: number; h: number; free: number };
  head: Area;
  knob: Spot & { r: number };
  dial: Area;
  master: Area;
  titles: { delay: Spot; breakers: Spot };
  screws: Spot[];
  /** Text size of the lettering, in units. */
  type: { name: number; small: number };
  camera: { rise: number; yaw: number; fov: number; distance: number; look: [number, number, number] };
  /** Width divided by height of the part of the page the camera frames. */
  aspect: number;
}

const column = (x: number, w: number): Cell => ({
  x,
  y: 1.38,
  w,
  h: 2.2,
  name: { x: x + 0.16, y: 1.66 },
  pilot: { x: x + w - 0.18, y: 2.07 },
  meter: { x: x + 0.16, y: 1.85, w: w - 0.32 },
  lamps: { x: x + 0.22, y: 2.07 },
  without: { x: x + 0.16, y: 2.5 },
});

const jacks = 3.28;
const levers = 2.7;
const wide: PanelLayout = {
  kind: 'wide',
  mirrored: false,
  plate: { w: 13.4, h: 3.86, lift: 1.1, lean: 0.17 },
  cells: {
    gateway: column(0.24, 2.2),
    checkout: column(2.44, 1.94),
    catalogue: column(4.38, 1.44),
    search: column(5.82, 1.44),
    stock: column(7.26, 1.18),
    payments: column(8.44, 1.4),
    cache: column(9.84, 1.24),
  },
  cords: {
    'gateway-checkout': { out: { x: 0.62, y: jacks }, lever: { x: 0.62, y: levers }, in: { x: 2.82, y: jacks }, cloth: 'ink', length: 3.7, drift: 0.55 },
    'gateway-catalogue': { out: { x: 1.33, y: jacks }, lever: { x: 1.33, y: levers }, in: { x: 4.76, y: jacks }, cloth: 'yellow', length: 5, drift: 0.95 },
    'gateway-search': { out: { x: 2.04, y: jacks }, lever: { x: 2.04, y: levers }, in: { x: 6.2, y: jacks }, cloth: 'ink', length: 5.9, drift: 1.3 },
    'checkout-stock': { out: { x: 3.4, y: jacks }, lever: { x: 3.4, y: levers }, in: { x: 7.85, y: jacks }, cloth: 'yellow', length: 6.1, drift: 0.75 },
    'checkout-payments': { out: { x: 4.0, y: jacks }, lever: { x: 4.0, y: levers }, in: { x: 9.14, y: jacks }, cloth: 'cobalt', length: 6.7, drift: 1.15 },
    'catalogue-cache': { out: { x: 5.42, y: jacks }, lever: { x: 5.42, y: levers }, in: { x: 10.16, y: jacks }, cloth: 'ink', length: 6.2, drift: 0.6 },
    'search-cache': { out: { x: 6.86, y: jacks }, lever: { x: 6.86, y: levers }, in: { x: 10.76, y: jacks }, cloth: 'yellow', length: 5.3, drift: 0.95 },
  },
  paper: { from: 0, to: 11.4, y: 0.24, h: 1.02, free: 0.66 },
  head: { x: 11.18, y: 0.17, w: 1.94, h: 1.16 },
  knob: { x: 11.78, y: 2.92, r: 0.4 },
  dial: { x: 11.22, y: 1.78, w: 1.12, h: 0.4 },
  master: { x: 12.58, y: 2.06, w: 0.52, h: 1.06 },
  titles: { delay: { x: 11.22, y: 1.66 }, breakers: { x: 12.84, y: 1.66 } },
  screws: [
    { x: 0.13, y: 0.13 },
    { x: 13.27, y: 0.13 },
    { x: 0.13, y: 3.73 },
    { x: 13.27, y: 3.73 },
  ],
  type: { name: 0.18, small: 0.12 },
  camera: { rise: 0.44, yaw: 0, fov: 17, distance: 21.8, look: [0, 2.05, 0] },
  aspect: 1440 / 620,
};

const caller = (y: number, h: number): Cell => ({
  x: 0.98,
  y,
  w: 1.74,
  h,
  name: { x: 1.1, y: y + 0.26 },
  pilot: { x: 2.58, y: y + 0.2 },
  lamps: { x: 1.16, y: y + 0.44 },
  meter: { x: 1.96, y: y + 0.44, w: 0.68 },
});
/** What the leaves say keeps clear of the cables, which hang down their start side. */
const leaf = (y: number, h: number): Cell => ({
  x: 2.72,
  y,
  w: 1.06,
  h,
  name: { x: 2.93, y: y + 0.31 },
  pilot: { x: 3.7, y: y + 0.86 },
  lamps: { x: 3.0, y: y + 0.49 },
  meter: { x: 2.94, y: y + 0.65, w: 0.82 },
});

/** The gateway is a spine on the start side, so that every cable is a short hop across one of two gutters. */
const upright: PanelLayout = {
  kind: 'upright',
  mirrored: false,
  plate: { w: 3.9, h: 6.4, lift: 0.5, lean: 0.12 },
  cells: {
    gateway: { x: 0.12, y: 1.0, w: 0.86, h: 4.1, name: { x: 0.16, y: 1.26 }, pilot: { x: 0.84, y: 1.62 }, lamps: { x: 0.21, y: 1.44 }, meter: { x: 0.16, y: 1.62, w: 0.57 } },
    checkout: caller(1.0, 1.8),
    catalogue: caller(2.8, 1.15),
    search: caller(3.95, 1.15),
    stock: leaf(0.95, 1.21),
    payments: leaf(2.16, 1.16),
    cache: leaf(3.32, 1.78),
  },
  cords: {
    'gateway-checkout': { out: { x: 0.72, y: 2.04 }, lever: { x: 0.31, y: 2.04 }, in: { x: 1.25, y: 1.96 }, cloth: 'ink', length: 0.6, drift: 0.7 },
    'gateway-catalogue': { out: { x: 0.72, y: 3.64 }, lever: { x: 0.31, y: 3.64 }, in: { x: 1.25, y: 3.6 }, cloth: 'yellow', length: 0.6, drift: 0.7 },
    'gateway-search': { out: { x: 0.72, y: 4.76 }, lever: { x: 0.31, y: 4.76 }, in: { x: 1.25, y: 4.74 }, cloth: 'ink', length: 0.6, drift: 0.7 },
    'checkout-stock': { out: { x: 2.4, y: 1.84 }, lever: { x: 1.98, y: 1.84 }, in: { x: 2.99, y: 2.0 }, cloth: 'yellow', length: 0.68, drift: 0.7 },
    'checkout-payments': { out: { x: 2.4, y: 2.46 }, lever: { x: 1.98, y: 2.46 }, in: { x: 2.99, y: 3.14 }, cloth: 'cobalt', length: 0.96, drift: 0.85 },
    'catalogue-cache': { out: { x: 2.4, y: 3.6 }, lever: { x: 1.98, y: 3.6 }, in: { x: 2.99, y: 4.26 }, cloth: 'ink', length: 0.95, drift: 0.7 },
    'search-cache': { out: { x: 2.4, y: 4.74 }, lever: { x: 1.98, y: 4.74 }, in: { x: 2.99, y: 4.82 }, cloth: 'yellow', length: 0.66, drift: 0.7 },
  },
  paper: { from: 0, to: 2.95, y: 0.2, h: 0.68, free: 0.24 },
  head: { x: 2.74, y: 0.13, w: 0.98, h: 0.82 },
  knob: { x: 0.62, y: 5.76, r: 0.3 },
  dial: { x: 1.24, y: 5.58, w: 1.22, h: 0.42 },
  master: { x: 3.14, y: 5.54, w: 0.42, h: 0.66 },
  titles: { delay: { x: 1.24, y: 5.45 }, breakers: { x: 3.26, y: 5.45 } },
  screws: [
    { x: 0.13, y: 0.13 },
    { x: 3.77, y: 0.13 },
    { x: 0.13, y: 6.27 },
    { x: 3.77, y: 6.27 },
  ],
  type: { name: 0.155, small: 0.11 },
  camera: { rise: 0.3, yaw: 0, fov: 22.3, distance: 18.5, look: [0, 3.4, 0] },
  aspect: 390 / 650,
};

function mirror(from: PanelLayout): PanelLayout {
  const { w } = from.plate;
  const spot = <T extends Spot>(at: T): T => ({ ...at, x: w - at.x });
  const area = <T extends Area>(at: T): T => ({ ...at, x: w - at.x - at.w });
  return {
    ...from,
    mirrored: true,
    cells: Object.fromEntries(
      Object.entries(from.cells).map(([id, cell]) => [
        id,
        { ...area(cell), name: spot(cell.name), pilot: spot(cell.pilot), lamps: spot(cell.lamps), without: cell.without && spot(cell.without), meter: { ...cell.meter, x: w - cell.meter.x - cell.meter.w } },
      ]),
    ) as unknown as PanelLayout['cells'],
    cords: Object.fromEntries(
      Object.entries(from.cords).map(([id, cord]) => [id, { ...cord, out: spot(cord.out), in: spot(cord.in), lever: spot(cord.lever) }]),
    ) as PanelLayout['cords'],
    paper: { ...from.paper, from: w - from.paper.to, to: w - from.paper.from },
    head: area(from.head),
    knob: spot(from.knob),
    dial: area(from.dial),
    master: area(from.master),
    titles: { delay: spot(from.titles.delay), breakers: spot(from.titles.breakers) },
    screws: from.screws.map(spot),
    camera: { ...from.camera, yaw: -from.camera.yaw },
  };
}

const layouts = { wide, upright, 'wide-mirrored': mirror(wide), 'upright-mirrored': mirror(upright) };

export function layoutFor(kind: PanelLayout['kind'], mirrored: boolean): PanelLayout {
  return layouts[mirrored ? (`${kind}-mirrored` as const) : kind];
}
