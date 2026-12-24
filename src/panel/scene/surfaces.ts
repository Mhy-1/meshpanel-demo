import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';

export function canvas(width: number, height = width) {
  const made = document.createElement('canvas');
  made.width = width;
  made.height = height;
  return [made, made.getContext('2d')!] as const;
}

export function toTexture(source: HTMLCanvasElement, { color = true, repeat = false } = {}) {
  const texture = new CanvasTexture(source);
  if (color) texture.colorSpace = SRGBColorSpace;
  if (repeat) texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 12;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  return texture;
}

/** A small repeatable generator, so that the grain is the same on every visit. */
function noise(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** The fine orange-peel of baked powder coat, as height. */
export function drawPowder() {
  const size = 512;
  const [made, pen] = canvas(size);
  pen.fillStyle = '#808080';
  pen.fillRect(0, 0, size, size);
  const next = noise(11);
  for (let i = 0; i < 9000; i += 1) {
    const x = next() * size;
    const y = next() * size;
    const r = 1.2 + next() * 2.6;
    const up = next() > 0.5;
    const spot = pen.createRadialGradient(x, y, 0, x, y, r);
    spot.addColorStop(0, up ? 'rgba(255,255,255,0.34)' : 'rgba(0,0,0,0.34)');
    spot.addColorStop(1, 'rgba(128,128,128,0)');
    pen.fillStyle = spot;
    for (const dx of [0, -size, size]) for (const dy of [0, -size, size]) if (x + dx > -r && x + dx < size + r && y + dy > -r && y + dy < size + r) {
      pen.setTransform(1, 0, 0, 1, dx, dy);
      pen.fillRect(x - r, y - r, r * 2, r * 2);
    }
    pen.setTransform(1, 0, 0, 1, 0, 0);
  }
  return made;
}

/** One repeat of a woven sleeve: two directions of thread over and under each other. */
export function drawWeave() {
  const size = 128;
  const [made, pen] = canvas(size);
  pen.fillStyle = '#3a3a3a';
  pen.fillRect(0, 0, size, size);
  const cell = size / 4;
  for (let row = 0; row < 4; row += 1) {
    for (let column = 0; column < 4; column += 1) {
      const lift = (row + column) % 2 === 0;
      const x = column * cell;
      const y = row * cell;
      const shade = pen.createLinearGradient(x, y, lift ? x + cell : x, lift ? y : y + cell);
      shade.addColorStop(0, '#4a4a4a');
      shade.addColorStop(0.5, '#ffffff');
      shade.addColorStop(1, '#4a4a4a');
      pen.fillStyle = shade;
      pen.fillRect(x + 1.5, y + 1.5, cell - 3, cell - 3);
    }
  }
  return made;
}

/** Light falling off around a point. */
export function drawGlow() {
  const size = 128;
  const [made, pen] = canvas(size);
  const glow = pen.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  glow.addColorStop(0, '#fff');
  glow.addColorStop(0.25, '#8a8a8a');
  glow.addColorStop(0.6, '#1c1c1c');
  glow.addColorStop(1, '#000');
  pen.fillStyle = glow;
  pen.fillRect(0, 0, size, size);
  return made;
}
