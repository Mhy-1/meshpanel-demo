import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  Path,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { PanelLayout } from '../layout';
import type { Materials } from './materials';

/** Every part is built around its own seat on the plate: x to the right, y up, z towards the visitor. */

const SLOT = { w: 0.23, h: 0.5 };
export const PLATE_DEPTH = 0.045;

function roundRect<T extends Path>(path: T, x: number, y: number, w: number, h: number, r: number): T {
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y);
  path.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x + w, y + h - r);
  path.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  path.lineTo(x + r, y + h);
  path.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(x, y + r);
  path.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}

const mesh = (geometry: BufferGeometry, material: Material, { cast = true, receive = true } = {}) => {
  const made = new Mesh(geometry, material);
  made.castShadow = cast;
  made.receiveShadow = receive;
  return made;
};

const lathe = (points: [number, number][], sides = 48) => {
  const geometry = new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), sides);
  return geometry.rotateX(Math.PI / 2);
};

/** The sheet itself, cut out for the paper, the levers and the master switch. */
export function makePlate(layout: PanelLayout, materials: Materials) {
  const { w, h } = layout.plate;
  const outline = roundRect(new Shape(), 0, 0, w, h, 0.13);
  const hole = (x: number, y: number, width: number, height: number, r: number) =>
    outline.holes.push(roundRect(new Path(), x, h - y - height, width, height, r));
  const { paper, cords, master } = layout;
  // The channel stops just short of the edge, so that the sheet stays in one piece. The paper passes over the bridge.
  const from = Math.max(paper.from, 0.12);
  const to = Math.min(paper.to, w - 0.12);
  hole(from, paper.y, to - from, paper.h, 0.03);
  for (const { lever } of Object.values(cords)) hole(lever.x - SLOT.w / 2, lever.y - SLOT.h / 2, SLOT.w, SLOT.h, SLOT.w / 2);
  hole(master.x, master.y, master.w, master.h, 0.08);
  const geometry = new ExtrudeGeometry(outline, {
    depth: PLATE_DEPTH,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelOffset: -0.012,
    bevelSegments: 3,
    curveSegments: 14,
  });
  geometry.translate(-w / 2, 0, -PLATE_DEPTH - 0.012);
  return mesh(geometry, [materials.plate, materials.plateEdge] as unknown as Material);
}

/** The case behind the sheet, the feet it stands on, and the dark inside that shows through the cuts. */
export function makeCase(layout: PanelLayout, materials: Materials) {
  const { w, h, lift, lean } = layout.plate;
  const group = new Group();
  const depth = layout.kind === 'wide' ? 0.95 : 0.7;
  const box = mesh(new RoundedBoxGeometry(w - 0.1, h - 0.1, depth, 4, 0.07), materials.chassis);
  box.position.set(0, h / 2, -depth / 2 - PLATE_DEPTH - 0.1);
  group.add(box);
  const inside = mesh(new BoxGeometry(w - 0.3, h - 0.3, 0.02), materials.pit, { cast: false });
  inside.position.set(0, h / 2, -PLATE_DEPTH - 0.08);
  group.add(inside);

  const reach = w / 2 - (layout.kind === 'wide' ? 1.25 : 0.42);
  for (const side of [-1, 1]) {
    // One bent steel rod per side: down from the case, along the desk towards the visitor.
    const down = (y: number, z: number) => new Vector3(side * reach, y * Math.cos(lean) - z * Math.sin(lean), y * Math.sin(lean) + z * Math.cos(lean));
    const floor = -lift + 0.055;
    const curve = new CatmullRomCurve3(
      [down(0.9, -0.62), down(0.2, -0.62), down(floor + 0.42, -0.62), down(floor + 0.09, -0.5), down(floor, -0.2), down(floor, 0.5), down(floor, 1.1)],
      false,
      'catmullrom',
      0.12,
    );
    const rod = mesh(new TubeGeometry(curve, 80, 0.055, 14), materials.black);
    group.add(rod);
    const cap = mesh(new SphereGeometry(0.055, 14, 10), materials.black);
    cap.position.copy(down(floor, 1.1));
    group.add(cap);
  }
  return group;
}

export function makeScrew(materials: Materials, turn: number) {
  const group = new Group();
  group.add(mesh(lathe([[0.1, 0], [0.098, 0.014], [0.084, 0.034], [0.058, 0.043], [0, 0.044]], 40), materials.black));
  const socket = mesh(new CircleGeometry(0.046, 6), materials.pit, { cast: false });
  socket.position.z = 0.0455;
  socket.rotation.z = turn;
  group.add(socket);
  return group;
}

/** A jack: a hexagonal nut, a turned ring, and a real hole. */
export function makeJack(materials: Materials, turn: number) {
  const group = new Group();
  const nut = mesh(new CylinderGeometry(0.196, 0.205, 0.05, 6).rotateX(Math.PI / 2), materials.satin);
  nut.position.z = 0.025;
  nut.rotation.z = turn;
  group.add(nut);
  group.add(
    mesh(lathe([[0.146, 0.03], [0.146, 0.074], [0.135, 0.086], [0.09, 0.086], [0.082, 0.07], [0.082, 0.02]], 56), materials.steel),
  );
  const hole = mesh(new CircleGeometry(0.083, 32), materials.pit, { cast: false });
  hole.position.z = 0.053;
  group.add(hole);
  return group;
}

/** A plug lies along z: its nose at 0 with the pin behind it, its back where the cable comes out. */
export function makePlug(materials: Materials, body: Material, length: number) {
  const group = new Group();
  const pin = lathe([[0, -0.56], [0.022, -0.555], [0.05, -0.51], [0.054, -0.47], [0.036, -0.445], [0.058, -0.42], [0.058, 0.01]], 28);
  group.add(mesh(pin, materials.brass));
  for (const z of [-0.37, -0.25]) {
    const ring = mesh(lathe([[0.0592, z - 0.013], [0.0592, z + 0.013]], 28), materials.black, { cast: false });
    group.add(ring);
  }
  group.add(mesh(lathe([[0.05, 0], [0.104, 0], [0.112, 0.01], [0.112, 0.06], [0.104, 0.07], [0.09, 0.07]], 44), materials.steel));
  group.add(
    mesh(
      lathe([[0.1, 0.07], [0.12, 0.075], [0.126, 0.09], [0.126, 0.5], [0.118, 0.56], [0.09, 0.62], [0.074, 0.64]], 48),
      body,
    ),
  );
  const grip = new Group();
  for (let i = 0; i < 5; i += 1) {
    const ridge = mesh(new TorusGeometry(0.1255, 0.0085, 8, 44), body, { cast: false });
    ridge.position.z = 0.2 + i * 0.042;
    grip.add(ridge);
  }
  group.add(grip);
  // The strain relief: rubber rings that get smaller towards the cable.
  const relief: [number, number][] = [];
  const rings = 6;
  for (let i = 0; i < rings; i += 1) {
    const z = 0.63 + (i / rings) * (length + 0.06 - 0.63);
    const r = 0.098 - i * 0.0024;
    const step = (length + 0.06 - 0.63) / rings;
    relief.push([r - 0.014, z], [r, z + step * 0.2], [r, z + step * 0.62], [r - 0.014, z + step * 0.82]);
  }
  relief.push([0.05, length + 0.06]);
  group.add(mesh(lathe(relief, 32), materials.rubber));
  return group;
}

/** The lever turns around its seat. Up: the breaker is closed. Down: it has tripped, and a red plate slides in above it. */
export function makeLever(materials: Materials) {
  const group = new Group();
  const flag = mesh(new BoxGeometry(SLOT.w, SLOT.h * 0.62, 0.004), materials.flag, { cast: false });
  flag.position.z = -0.066;
  group.add(flag);
  const outer = roundRect(new Shape(), -SLOT.w / 2 - 0.035, -SLOT.h / 2 - 0.035, SLOT.w + 0.07, SLOT.h + 0.07, SLOT.w / 2 + 0.035);
  outer.holes.push(roundRect(new Path(), -SLOT.w / 2, -SLOT.h / 2, SLOT.w, SLOT.h, SLOT.w / 2));
  const rim = new ExtrudeGeometry(outer, { depth: 0.014, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 20 });
  group.add(mesh(rim, materials.satin));
  const arm = new Group();
  const stem = mesh(new CylinderGeometry(0.04, 0.05, 0.2, 24).rotateX(Math.PI / 2), materials.steel);
  stem.position.z = 0.08;
  const head = mesh(new CapsuleGeometry(0.083, 0.15, 8, 28).rotateX(Math.PI / 2), materials.ivory);
  head.position.z = 0.25;
  arm.add(stem, head);
  arm.position.z = -0.05;
  group.add(arm);
  return { group, arm, flag };
}

/** Lets the red plate down behind the slot, as far as the lever at `angle` has come down. */
export function lowerFlag(flag: Object3D, angle: number) {
  const shown = Math.max(0.001, Math.min(1, (angle + 0.45) / 0.9));
  flag.scale.y = shown;
  flag.position.y = SLOT.h / 2 - SLOT.h * 0.31 * shown;
}

export function makeKnob(r: number, materials: Materials) {
  const group = new Group();
  const skirt = mesh(lathe([[r, 0.02], [r, 0.05], [r - 0.012, 0.07], [r * 0.86, 0.085]], 80), materials.black);
  group.add(skirt);
  const turning = new Group();
  const points: Vector2[] = [];
  const teeth = 44;
  for (let i = 0; i < teeth * 4; i += 1) {
    const angle = (i / (teeth * 4)) * Math.PI * 2;
    const radius = r * (i % 4 < 2 ? 0.86 : 0.835);
    points.push(new Vector2(Math.cos(angle) * radius, Math.sin(angle) * radius));
  }
  const grip = mesh(
    new ExtrudeGeometry(new Shape(points), { depth: 0.24, bevelThickness: 0.02, bevelSize: 0.02, bevelOffset: -0.02, bevelSegments: 3 }),
    materials.black,
  );
  grip.position.z = 0.08;
  turning.add(grip);
  const line = mesh(new RoundedBoxGeometry(0.04, r * 0.44, 0.016, 2, 0.007), materials.signal, { cast: false });
  line.position.set(0, r * 0.5, 0.342);
  turning.add(line);
  group.add(turning);
  return { group, turning };
}

/** The one orange part on the plate: a rocker that switches every breaker at once. */
export function makeMaster(w: number, h: number, materials: Materials) {
  const group = new Group();
  const frame = roundRect(new Shape(), -w / 2 - 0.05, -h / 2 - 0.05, w + 0.1, h + 0.1, 0.12);
  frame.holes.push(roundRect(new Path(), -w / 2, -h / 2, w, h, 0.08));
  group.add(
    mesh(new ExtrudeGeometry(frame, { depth: 0.03, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 3, curveSegments: 16 }), materials.black),
  );
  const rocker = new Group();
  const side = new Shape();
  const half = h / 2 - 0.02;
  side.moveTo(-half, -0.1);
  side.lineTo(half, -0.1);
  side.lineTo(half, 0.15);
  side.quadraticCurveTo(0, 0.0, -half, 0.15);
  side.closePath();
  const body = new ExtrudeGeometry(side, { depth: w - 0.09, bevelThickness: 0.02, bevelSize: 0.02, bevelOffset: -0.02, bevelSegments: 4, curveSegments: 24 });
  body.translate(0, 0, -(w - 0.09) / 2);
  // Drawn as a side view: its length runs up the plate, its height towards the visitor.
  body.applyMatrix4(new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0)));
  rocker.add(mesh(body, materials.rocker));
  const line = mesh(new CapsuleGeometry(0.014, 0.13, 4, 12), materials.ivory, { cast: false });
  line.position.set(0, half * 0.62, 0.108);
  const ring = mesh(new TorusGeometry(0.056, 0.013, 10, 36), materials.ivory, { cast: false });
  ring.position.set(0, -half * 0.62, 0.108);
  rocker.add(line, ring);
  group.add(rocker);
  return { group, rocker };
}

/** The recorder: a black block the paper comes out of, with a toothed edge to tear it on. */
export function makeHead(w: number, h: number, materials: Materials, side: 1 | -1, print: Material) {
  const group = new Group();
  const block = mesh(new RoundedBoxGeometry(w, h, 0.36, 6, 0.07), materials.black);
  block.position.z = 0.1;
  group.add(block);
  const front = mesh(new PlaneGeometry(w - 0.16, h - 0.16), print, { cast: false });
  front.position.z = 0.2805;
  group.add(front);
  const teeth = new Shape();
  const count = 26;
  const tall = h - 0.1;
  teeth.moveTo(0.1, -tall / 2);
  teeth.lineTo(0, -tall / 2);
  for (let i = 0; i < count; i += 1) {
    teeth.lineTo(-0.04, -tall / 2 + ((i + 0.5) / count) * tall);
    teeth.lineTo(0, -tall / 2 + ((i + 1) / count) * tall);
  }
  teeth.lineTo(0.1, tall / 2);
  teeth.closePath();
  const blade = mesh(new ExtrudeGeometry(teeth, { depth: 0.014, bevelEnabled: false }), materials.steel);
  blade.position.set((-side * w) / 2 - side * 0.035, 0, 0.12);
  if (side < 0) blade.rotation.y = Math.PI;
  group.add(blade);
  return group;
}

export function makeLamp(materials: Materials, lens: Material) {
  const group = new Group();
  group.add(mesh(lathe([[0.062, 0], [0.07, 0.014], [0.062, 0.022], [0.054, 0.02]], 32), materials.satin, { cast: false }));
  const dome = mesh(new SphereGeometry(0.054, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.62), lens, { cast: false });
  dome.position.z = 0.006;
  group.add(dome);
  return group;
}
