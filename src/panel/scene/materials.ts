import { Color, MeshPhysicalMaterial, MeshStandardMaterial } from 'three';
import { CLOTH, type Cloth } from '../layout';
import { drawPowder, drawWeave, toTexture } from './surfaces';

export const PLATE = '#f4f3ef';

/** What the panel is made of. Everything is disposed together with the scene. */
export function makeMaterials() {
  const powder = toTexture(drawPowder(), { color: false, repeat: true });
  powder.repeat.set(0.62, 0.62);
  const weave = toTexture(drawWeave(), { color: false, repeat: true });

  const coat = (color: string, extra = {}) =>
    new MeshPhysicalMaterial({ color, roughness: 0.6, metalness: 0, bumpMap: powder, bumpScale: 0.5, ...extra });

  return {
    textures: { powder, weave },
    plate: coat(PLATE),
    plateEdge: coat(PLATE, { bumpMap: null }),
    chassis: coat('#262120', { roughness: 0.62, bumpMap: null }),
    pit: new MeshStandardMaterial({ color: '#0c0a09', roughness: 0.95, envMapIntensity: 0.25 }),
    steel: new MeshStandardMaterial({ color: '#c9c7c3', metalness: 1, roughness: 0.2 }),
    satin: new MeshStandardMaterial({ color: '#b9b4ac', metalness: 1, roughness: 0.42 }),
    brass: new MeshStandardMaterial({ color: '#e2b56a', metalness: 1, roughness: 0.28 }),
    black: new MeshPhysicalMaterial({ color: '#171413', roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.4 }),
    rubber: new MeshStandardMaterial({ color: '#151211', roughness: 0.78 }),
    signal: new MeshStandardMaterial({ color: '#ff3d00', roughness: 0.55, envMapIntensity: 0.35, toneMapped: false }),
    /** The rocker is lit from inside while the breakers are on. */
    rocker: new MeshStandardMaterial({ color: '#8f2408', emissive: '#ff3c00', emissiveIntensity: 0, roughness: 0.5, envMapIntensity: 0.4, toneMapped: false }),
    ivory: new MeshPhysicalMaterial({ color: '#f6f1e4', roughness: 0.34, clearcoat: 0.4, clearcoatRoughness: 0.25 }),
    flag: new MeshStandardMaterial({ color: '#d5210d', roughness: 0.6 }),
    paper: new MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, envMapIntensity: 1.1 }),
    body: (cloth: Cloth) =>
      new MeshPhysicalMaterial({ color: CLOTH[cloth], roughness: 0.46, clearcoat: 0.2, clearcoatRoughness: 0.5 }),
    sleeve: (cloth: Cloth) =>
      new MeshPhysicalMaterial({
        color: CLOTH[cloth],
        roughness: 0.74,
        bumpMap: weave,
        bumpScale: 0.8,
        sheen: cloth === 'ink' ? 0.35 : 0.2,
        sheenRoughness: 0.5,
        sheenColor: new Color(cloth === 'ink' ? '#8b817b' : '#ffffff'),
      }),
  };
}

export type Materials = ReturnType<typeof makeMaterials>;
