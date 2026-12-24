import type { PanelLayout } from './layout';

/** World units: the desk is y = 0, the plate stands on it and leans back, and the camera looks from the front. */
export interface Point {
  x: number;
  y: number;
  z: number;
}

/** From the plate's own measures (right, down, out towards the visitor) to the room. */
export function plateToWorld({ plate }: PanelLayout, x: number, y: number, out: number): Point {
  const up = plate.h - y;
  const cos = Math.cos(plate.lean);
  const sin = Math.sin(plate.lean);
  return { x: x - plate.w / 2, y: plate.lift + up * cos + out * sin, z: out * cos - up * sin };
}

/** How far a point of the room is in front of the plate, and the plate's outward direction. */
export function plateNormal({ plate }: PanelLayout) {
  return { y: Math.sin(plate.lean), z: Math.cos(plate.lean) };
}

export function eye({ camera }: PanelLayout): Point {
  const { rise, yaw, distance, look } = camera;
  return {
    x: look[0] + Math.sin(yaw) * Math.cos(rise) * distance,
    y: look[1] + Math.sin(rise) * distance,
    z: look[2] + Math.cos(yaw) * Math.cos(rise) * distance,
  };
}

/** The camera's right, up and forward directions. */
function frame(layout: PanelLayout) {
  const { rise, yaw } = layout.camera;
  return {
    right: { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) },
    up: { x: -Math.sin(yaw) * Math.sin(rise), y: Math.cos(rise), z: -Math.cos(yaw) * Math.sin(rise) },
    ahead: { x: -Math.sin(yaw) * Math.cos(rise), y: -Math.sin(rise), z: -Math.cos(yaw) * Math.cos(rise) },
  };
}

/** Where a point of the room falls on a stage that is `width` pixels wide, and how many pixels a unit is there. */
export function project(layout: PanelLayout, point: Point, width: number) {
  const from = eye(layout);
  const { right, up, ahead } = frame(layout);
  const d = { x: point.x - from.x, y: point.y - from.y, z: point.z - from.z };
  const dot = (a: Point) => a.x * d.x + a.y * d.y + a.z * d.z;
  const height = width / layout.aspect;
  const scale = height / 2 / Math.tan((layout.camera.fov * Math.PI) / 360) / dot(ahead);
  return { x: width / 2 + dot(right) * scale, y: height / 2 - dot(up) * scale, scale };
}

/** The point under the pointer, on the plane that lies `out` in front of the plate. */
export function reach(layout: PanelLayout, px: number, py: number, width: number, out: number): Point {
  const height = width / layout.aspect;
  const { right, up, ahead } = frame(layout);
  const span = Math.tan((layout.camera.fov * Math.PI) / 360) / (height / 2);
  const a = (px - width / 2) * span;
  const b = (height / 2 - py) * span;
  const ray = {
    x: ahead.x + right.x * a + up.x * b,
    y: ahead.y + right.y * a + up.y * b,
    z: ahead.z + right.z * a + up.z * b,
  };
  const from = eye(layout);
  const normal = plateNormal(layout);
  const on = plateToWorld(layout, 0, layout.plate.h, out);
  const t = ((on.y - from.y) * normal.y + (on.z - from.z) * normal.z) / (ray.y * normal.y + ray.z * normal.z);
  return { x: from.x + ray.x * t, y: from.y + ray.y * t, z: from.z + ray.z * t };
}
