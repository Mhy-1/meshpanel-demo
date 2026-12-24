import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, Path, Shape, ShapeGeometry, Vector3 } from 'three';
import type { Point } from '../view';
import { drawTag } from '../tag-face';
import { toTexture } from './surfaces';

const STRING = 0.3;
const STEP = 1 / 120;

/** A paper tag on a string, written by hand. It swings from whatever it is tied to. */
export class Tag {
  readonly group = new Group();
  private card: Mesh;
  private string: Mesh;
  private at = new Vector3();
  private before = new Vector3();
  private spare = 0;
  private quiet = 0;
  private reach: number;

  constructor(lines: readonly [string, string], size: { w: number; h: number }, rtl: boolean, from: Point) {
    const { w, h } = size;
    const cut = Math.min(w, h) * 0.24;
    const shape = new Shape();
    shape.moveTo(-w / 2, -h);
    shape.lineTo(w / 2, -h);
    shape.lineTo(w / 2, -cut);
    shape.lineTo(w / 2 - cut, 0);
    shape.lineTo(-w / 2 + cut, 0);
    shape.lineTo(-w / 2, -cut);
    shape.closePath();
    shape.holes.push(new Path().absarc(0, -0.09, 0.032, 0, Math.PI * 2, true));
    const geometry = new ShapeGeometry(shape, 12);
    const map = toTexture(drawTag(lines, w, h, rtl));
    map.repeat.set(1 / w, 1 / h);
    map.offset.set(0.5, 1);
    this.card = new Mesh(geometry, new MeshStandardMaterial({ map, roughness: 0.85, side: 2 }));
    this.card.castShadow = true;
    this.string = new Mesh(new CylinderGeometry(0.009, 0.009, 1, 6), new MeshStandardMaterial({ color: '#2a211c', roughness: 0.9 }));
    this.string.castShadow = true;
    this.group.add(this.card, this.string);
    this.reach = STRING + 0.09;
    this.at.set(from.x + 0.12, from.y - this.reach, from.z + 0.04);
    this.before.copy(this.at);
    this.hang(from);
  }

  /** Follows the point it is tied to. Returns whether it moved. */
  step(dt: number, from: Point): boolean {
    this.spare = Math.min(0.05, this.spare + dt);
    const start = this.at.clone();
    while (this.spare >= STEP) {
      this.spare -= STEP;
      const next = this.at.clone().sub(this.before).multiplyScalar(0.988).add(this.at);
      this.before.copy(this.at);
      this.at.copy(next);
      this.at.y -= 14 * STEP * STEP;
      const away = this.at.clone().sub(from as Vector3);
      this.at.copy(from as Vector3).addScaledVector(away, this.reach / away.length());
    }
    this.quiet = this.at.distanceTo(start) < 0.0002 ? this.quiet + 1 : 0;
    if (this.quiet > 20) return false;
    this.hang(from);
    return true;
  }

  nudge(x: number) {
    this.before.x -= x * STEP;
    this.quiet = 0;
  }

  private hang(from: Point) {
    const up = new Vector3(from.x - this.at.x, from.y - this.at.y, from.z - this.at.z).normalize();
    const angle = Math.atan2(-up.x, up.y);
    this.card.position.copy(this.at).addScaledVector(up, 0.09);
    this.card.position.z += 0.05;
    this.card.rotation.set(-0.06, 0.1, angle);
    const middle = this.at.clone().add(from as Vector3).multiplyScalar(0.5);
    this.string.position.copy(middle);
    this.string.scale.y = this.reach;
    this.string.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), up);
  }

  dispose() {
    for (const mesh of [this.card, this.string]) {
      mesh.geometry.dispose();
      const material = mesh.material as MeshStandardMaterial;
      material.map?.dispose();
      material.dispose();
    }
  }
}
