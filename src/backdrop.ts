/** Fondos de caverna en pixel art: un píxel por celda, anclados al suelo y a la izquierda */
import type { Biome } from './types';

type Tone = [number, number, number];

interface Palette {
  sky: Tone; // parte alta
  deep: Tone; // parte baja
  far: Tone; // roca lejana
  near: Tone; // estalactitas y estalagmitas
  edge: Tone; // borde iluminado
  detail: Tone; // estratos o cristales
}

const PALETTES: Record<Biome, Palette> = {
  arena: {
    sky: [58, 42, 30],
    deep: [34, 25, 21],
    far: [72, 52, 35],
    near: [26, 19, 15],
    edge: [88, 63, 40],
    detail: [84, 62, 40],
  },
  roca: {
    sky: [27, 32, 42],
    deep: [17, 18, 25],
    far: [38, 44, 56],
    near: [10, 11, 16],
    edge: [52, 60, 76],
    detail: [70, 128, 140],
  },
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const hash = (x: number, y: number, s: number) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const noise = (x: number, y: number, s: number) => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const top = hash(xi, yi, s) + (hash(xi + 1, yi, s) - hash(xi, yi, s)) * u;
  const bottom = hash(xi, yi + 1, s) + (hash(xi + 1, yi + 1, s) - hash(xi, yi + 1, s)) * u;
  return top + (bottom - top) * v;
};

/** Largo de la punta que cae en la columna `x`: como mucho una por cada tramo de `span` px */
const spike = (x: number, span: number, maxLength: number, seed: number) => {
  let length = 0;
  const cell = Math.floor(x / span);
  for (let c = cell - 1; c <= cell + 1; c++) {
    if (hash(c, 1, seed) < 0.3) continue;
    const center = (c + hash(c, 2, seed)) * span;
    const half = 2 + hash(c, 3, seed) * span * 0.45;
    const tall = maxLength * (0.35 + 0.65 * hash(c, 4, seed));
    length = Math.max(length, Math.floor(tall * (1 - Math.abs(x - center) / half)));
  }
  return length;
};

export function paintBackdrop(out: Uint8Array, width: number, height: number, biome: Biome, seed: number): void {
  const pal = PALETTES[biome];
  for (let x = 0; x < width; x++) {
    const ceiling = 3 + Math.floor(noise(x / 11, 0, seed + 1) * 7) + spike(x, 17, 30, seed + 2);
    const floor = 3 + Math.floor(noise(x / 13, 0, seed + 3) * 9) + spike(x, 29, 22, seed + 4);
    for (let y = 0; y < height; y++) {
      const up = height - 1 - y; // altura desde el suelo
      const dither = (BAYER[(x & 3) + (up & 3) * 4] + 0.5) / 16;

      // Degradado por profundidad en 6 bandas con tramado
      const depth = Math.min(5, Math.floor((y / height) * 5 + dither)) / 5;
      let tone: Tone = [
        pal.sky[0] + (pal.deep[0] - pal.sky[0]) * depth,
        pal.sky[1] + (pal.deep[1] - pal.sky[1]) * depth,
        pal.sky[2] + (pal.deep[2] - pal.sky[2]) * depth,
      ];

      // Roca lejana
      const rock = (px: number, pu: number) => noise(px / 22, pu / 15, seed + 5) * 0.7 + noise(px / 7, pu / 6, seed + 6) * 0.3;
      if (rock(x, up) > 0.56) tone = rock(x, up + 2) > 0.56 ? pal.far : pal.edge;

      if (biome === 'arena') {
        // Estratos ondulados y guijarros
        const wave = up + Math.floor(noise(x / 26, up / 40, seed + 7) * 10);
        if (wave % 19 === 0 && noise(x / 9, wave, seed + 8) > 0.35) tone = pal.detail;
        else if (hash(x >> 1, up >> 1, seed + 9) > 0.985) tone = pal.near;
      } else {
        // Grietas y cristales
        if (Math.abs(noise(x / 14, up / 24, seed + 7) - 0.5) < 0.014 && noise(x / 30, up / 30, seed + 8) > 0.5) tone = pal.near;
        const cx = Math.floor(x / 24);
        const cu = Math.floor(up / 24);
        if (hash(cx, cu, seed + 9) > 0.72) {
          const dx = x - (cx * 24 + 4 + Math.floor(hash(cx, cu, seed + 10) * 16));
          const du = up - (cu * 24 + 4 + Math.floor(hash(cx, cu, seed + 11) * 16));
          if ((dx === 0 && du >= 0 && du < 4) || (Math.abs(dx) === 1 && du >= 0 && du < 2)) tone = pal.detail;
        }
      }

      // Primer plano: techo y suelo
      const top = ceiling - y;
      const bottom = floor - up;
      if (top > 0 || bottom > 0) tone = top === 1 || bottom === 1 ? pal.edge : pal.near;

      const i = (y * width + x) * 3;
      out[i] = tone[0];
      out[i + 1] = tone[1];
      out[i + 2] = tone[2];
    }
  }
}
