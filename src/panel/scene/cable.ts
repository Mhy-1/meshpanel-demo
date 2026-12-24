import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Vector4, type MeshPhysicalMaterial } from 'three';
import type { Point } from '../view';

const RINGS = 132;
const SIDES = 12;
export const PULSES = 8;

/** The skin of one cable. It follows the points of a rope and carries the pulses of light. */
export class CableMesh {
  readonly mesh: Mesh<BufferGeometry, MeshPhysicalMaterial>;
  /** x: place along the cable from 0 to 1. y: strength. z: 0 for a call, 1 for a call that nobody answers. */
  readonly pulses = Array.from({ length: PULSES }, () => new Vector4(0, 0, 0, 0));
  private position = new BufferAttribute(new Float32Array(RINGS * (SIDES + 1) * 3), 3).setUsage(DynamicDrawUsage);
  private normal = new BufferAttribute(new Float32Array(RINGS * (SIDES + 1) * 3), 3).setUsage(DynamicDrawUsage);

  constructor(
    material: MeshPhysicalMaterial,
    private radius: number,
    length: number,
  ) {
    const uv = new Float32Array(RINGS * (SIDES + 1) * 2);
    const index: number[] = [];
    for (let i = 0; i < RINGS; i += 1) {
      for (let j = 0; j <= SIDES; j += 1) {
        const at = i * (SIDES + 1) + j;
        // Stretched along the cable so that one repeat of the weave is about square.
        uv[at * 2] = j / SIDES + (i / (RINGS - 1)) * length * 0.9;
        uv[at * 2 + 1] = i / (RINGS - 1);
        if (i < RINGS - 1 && j < SIDES) index.push(at, at + 1, at + SIDES + 1, at + 1, at + SIDES + 2, at + SIDES + 1);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('normal', this.normal);
    geometry.setAttribute('uv', new BufferAttribute(uv, 2));
    geometry.setIndex(index);
    const repeats = Math.round(length * 4.6);
    material.onBeforeCompile = (shader) => {
      shader.uniforms.pulses = { value: this.pulses };
      // On a short cable a pulse is drawn shorter too, or it would light the whole of it.
      shader.uniforms.span = { value: Math.max(length, 1.9) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float along;')
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>\nalong = uv.y;\n#ifdef USE_BUMPMAP\nvBumpMapUv = vec2(uv.x, uv.y * ${repeats.toFixed(1)});\n#endif`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying float along;\nuniform vec4 pulses[${PULSES}];\nuniform float span;`)
        .replace(
          '#include <emissivemap_fragment>',
          `for (int i = 0; i < ${PULSES}; i++) {
            float off = (along - pulses[i].x) * span;
            float core = exp(-off * off * 210.0);
            float halo = exp(-off * off * 34.0);
            vec3 tint = mix(vec3(1.0, 0.93, 0.74), vec3(1.0, 0.16, 0.05), pulses[i].z);
            totalEmissiveRadiance += tint * pulses[i].y * (core * 1.5 + halo * 0.24);
          }`,
        );
    };
    material.customProgramCacheKey = () => `cable-${repeats}`;
    this.mesh = new Mesh(geometry, material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** Wraps the skin around a smooth line through a rope, from inside one plug to inside the other. */
  follow(rope: readonly Point[]) {
    const points = rope.slice();
    points[0] = inside(rope[0]!, rope[1]!);
    points[rope.length - 1] = inside(rope[rope.length - 1]!, rope[rope.length - 2]!);
    const { radius } = this;
    const position = this.position.array as Float32Array;
    const normal = this.normal.array as Float32Array;
    const last = points.length - 1;
    // The frame is carried from ring to ring, so that the weave never twists.
    let nx = 0;
    let ny = 1;
    let nz = 0;
    for (let i = 0; i < RINGS; i += 1) {
      const at = (i / (RINGS - 1)) * last;
      const k = Math.min(last - 1, Math.floor(at));
      const t = at - k;
      const a = points[Math.max(0, k - 1)]!;
      const b = points[k]!;
      const c = points[k + 1]!;
      const d = points[Math.min(last, k + 2)]!;
      const curve = (p: number, q: number, r: number, s: number) =>
        0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t * t * t);
      const slope = (p: number, q: number, r: number, s: number) =>
        0.5 * (r - p + 2 * (2 * p - 5 * q + 4 * r - s) * t + 3 * (3 * q - p - 3 * r + s) * t * t);
      const x = curve(a.x, b.x, c.x, d.x);
      const y = curve(a.y, b.y, c.y, d.y);
      const z = curve(a.z, b.z, c.z, d.z);
      let tx = slope(a.x, b.x, c.x, d.x);
      let ty = slope(a.y, b.y, c.y, d.y);
      let tz = slope(a.z, b.z, c.z, d.z);
      const long = Math.hypot(tx, ty, tz) || 1;
      tx /= long;
      ty /= long;
      tz /= long;
      const dot = nx * tx + ny * ty + nz * tz;
      nx -= tx * dot;
      ny -= ty * dot;
      nz -= tz * dot;
      const size = Math.hypot(nx, ny, nz) || 1;
      nx /= size;
      ny /= size;
      nz /= size;
      const bx = ty * nz - tz * ny;
      const by = tz * nx - tx * nz;
      const bz = tx * ny - ty * nx;
      for (let j = 0; j <= SIDES; j += 1) {
        const angle = (j / SIDES) * Math.PI * 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const o = (i * (SIDES + 1) + j) * 3;
        const ox = nx * cos + bx * sin;
        const oy = ny * cos + by * sin;
        const oz = nz * cos + bz * sin;
        normal[o] = ox;
        normal[o + 1] = oy;
        normal[o + 2] = oz;
        position[o] = x + ox * radius;
        position[o + 1] = y + oy * radius;
        position[o + 2] = z + oz * radius;
      }
    }
    this.position.needsUpdate = this.normal.needsUpdate = true;
  }
}

const inside = (nose: Point, back: Point): Point => ({
  x: nose.x + (back.x - nose.x) * 0.8,
  y: nose.y + (back.y - nose.y) * 0.8,
  z: nose.z + (back.z - nose.z) * 0.8,
});
