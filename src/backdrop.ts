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
  duna: {
    sky: [34, 52, 74], // cielo alto despejado y cálido
    deep: [168, 114, 74], // horizonte ámbar terracota
    far: [116, 80, 60], // dunas lejanas
    near: [64, 42, 29], // base de duna cercana (alto contraste para arena dorada)
    edge: [148, 102, 70], // cresta iluminada por el sol
    detail: [82, 54, 37], // ondas de viento
  },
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

const mixTone = (a: Tone, b: Tone, t: number): Tone => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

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

function paintDunaBackdrop(out: Uint8Array, width: number, height: number, seed: number): void {
  const skyTop: Tone = [30, 48, 72];
  const skyMid: Tone = [68, 92, 114];
  const skyWarm: Tone = [148, 108, 90];
  const horizon: Tone = [178, 120, 74];
  const sunCore: Tone = [252, 228, 162];
  const sunHalo: Tone = [226, 162, 98];
  const cloudLight: Tone = [214, 180, 150];
  const cloudShade: Tone = [132, 98, 86];

  const farLit: Tone = [142, 98, 72];
  const farBody: Tone = [116, 79, 58];
  const farShade: Tone = [92, 62, 47];

  const midLit: Tone = [124, 82, 54];
  const midBody: Tone = [94, 62, 42];
  const midShade: Tone = [68, 44, 31];

  const nearLit: Tone = [88, 58, 38];
  const nearBody: Tone = [66, 44, 30];
  const nearRipple: Tone = [54, 35, 24];
  const nearSpeck: Tone = [42, 27, 19];

  // Posición del sol en el cielo superior (determinista según semilla)
  const sunX = width * (0.24 + hash(11, 3, seed + 17) * 0.52);
  const sunY = height * (0.19 + hash(7, 5, seed + 19) * 0.1);
  const sunR = Math.max(5, Math.min(11, Math.min(width, height) * 0.055));

  // Precalcular siluetas de 3 planos de dunas con curvas suaves y asimétricas
  const phaseFar = hash(1, 2, seed + 31) * Math.PI * 2;
  const phaseMid = hash(3, 4, seed + 37) * Math.PI * 2;
  const phaseNear = hash(5, 6, seed + 41) * Math.PI * 2;

  const farHeights = new Float32Array(width);
  const midHeights = new Float32Array(width);
  const nearHeights = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const nx = x / Math.max(1, width);
    const farWave =
      Math.sin(nx * Math.PI * 2.2 + phaseFar) * 0.5 +
      Math.sin(nx * Math.PI * 4.7 + phaseFar * 1.4 + Math.cos(nx * Math.PI * 2.2 + phaseFar) * 0.55) * 0.3 +
      (noise(x / 32, 0, seed + 101) - 0.5) * 0.45;
    const midWave =
      Math.sin(nx * Math.PI * 2.9 + phaseMid + Math.sin(nx * Math.PI * 2.9 + phaseMid) * 0.35) * 0.55 +
      Math.cos(nx * Math.PI * 6.1 + phaseMid * 0.8) * 0.22 +
      (noise(x / 24, 0, seed + 103) - 0.5) * 0.35;
    const nearWave =
      Math.sin(nx * Math.PI * 3.4 + phaseNear) * 0.48 +
      Math.sin(nx * Math.PI * 7.2 + phaseNear * 1.6) * 0.18 +
      (noise(x / 18, 0, seed + 107) - 0.5) * 0.3;

    farHeights[x] = height * 0.33 + farWave * (height * 0.085);
    midHeights[x] = height * 0.22 + midWave * (height * 0.068);
    nearHeights[x] = height * 0.12 + nearWave * (height * 0.042);
  }

  for (let x = 0; x < width; x++) {
    const farH = farHeights[x];
    const midH = midHeights[x];
    const nearH = nearHeights[x];
    // Pendiente para iluminar la ladera que mira al sol
    const farSlope = farHeights[Math.min(width - 1, x + 1)] - farHeights[Math.max(0, x - 1)];
    const midSlope = midHeights[Math.min(width - 1, x + 1)] - midHeights[Math.max(0, x - 1)];
    const sunDir = x < sunX ? 1 : -1;

    for (let y = 0; y < height; y++) {
      const up = height - 1 - y;
      const dither = (BAYER[(x & 3) + (up & 3) * 4] + 0.5) / 16;
      const yf = y / Math.max(1, height - 1);

      let tone: Tone;

      // 1. Cielo con degradado en bandas tramadas
      const skyT = Math.max(0, Math.min(1, yf / 0.72));
      const banded = Math.min(8, Math.floor(skyT * 8 + dither * 0.85)) / 8;
      if (banded < 0.42) {
        tone = mixTone(skyTop, skyMid, banded / 0.42);
      } else if (banded < 0.76) {
        tone = mixTone(skyMid, skyWarm, (banded - 0.42) / 0.34);
      } else {
        tone = mixTone(skyWarm, horizon, (banded - 0.76) / 0.24);
      }

      // 2. Sol y halo cálido
      const dx = x - sunX;
      const dy = y - sunY;
      const dist = Math.hypot(dx, dy);
      if (dist <= sunR) {
        const coreT = dist / sunR;
        tone = coreT < 0.72 + dither * 0.12 ? sunCore : mixTone(sunCore, sunHalo, 0.5);
      } else if (dist < sunR * 4.2) {
        const haloT = 1 - (dist - sunR) / (sunR * 3.2);
        const step = Math.floor(haloT * 4 + dither * 0.9) / 4;
        if (step > 0.05) {
          tone = mixTone(tone, sunHalo, step * 0.48);
        }
      }

      // 3. Nubes finas de desierto en el tercio superior
      if (yf > 0.08 && yf < 0.46) {
        const cloudShape =
          noise(x / 26, y / 7, seed + 53) * 0.72 +
          noise(x / 10, y / 4, seed + 59) * 0.28;
        const heightFade = 1 - Math.abs((yf - 0.24) / 0.22);
        const density = cloudShape * (0.65 + heightFade * 0.5);
        if (density > 0.72 + dither * 0.05) {
          const lit = noise(x / 26, (y - 2) / 7, seed + 53) < cloudShape + 0.03;
          tone = lit ? mixTone(tone, cloudLight, 0.55) : mixTone(tone, cloudShade, 0.42);
        }
      }

      // 4. Capas de dunas (lejana -> media -> cercana)
      if (up <= farH) {
        const depth = farH - up;
        const slopeSun = farSlope * sunDir > 0.06;
        if (depth < 1.2) {
          tone = farLit;
        } else if (slopeSun) {
          const band = depth < 6 && dither > 0.35;
          tone = band ? mixTone(farLit, farBody, 0.5) : farBody;
        } else {
          tone = farShade;
        }
        // Sutiles ondas de viento lejanas
        if (depth > 3 && ((up + Math.floor(noise(x / 22, up / 14, seed + 71) * 5)) % 11 === 0)) {
          tone = mixTone(tone, farShade, 0.45);
        }
      }

      if (up <= midH) {
        const depth = midH - up;
        const slopeSun = midSlope * sunDir > 0.04;
        if (depth < 1.4) {
          tone = midLit;
        } else if (slopeSun) {
          tone = depth < 5 + dither * 3 ? mixTone(midLit, midBody, 0.55) : midBody;
        } else {
          tone = midShade;
        }
        if (depth > 2 && ((up + Math.floor(noise(x / 18, up / 11, seed + 79) * 4)) % 8 === 0) && noise(x / 12, up, seed + 83) > 0.38) {
          tone = mixTone(tone, midShade, 0.5);
        }
      }

      if (up <= nearH) {
        const depth = nearH - up;
        if (depth < 1.2) {
          tone = nearLit;
        } else {
          const ripple = (up + Math.floor(noise(x / 15, up / 9, seed + 89) * 3)) % 6 === 0;
          if (ripple && noise(x / 10, up, seed + 97) > 0.35) {
            tone = nearRipple;
          } else if (hash(x >> 1, up >> 1, seed + 109) > 0.985) {
            tone = nearSpeck;
          } else {
            tone = nearBody;
          }
        }
      }

      const i = (y * width + x) * 3;
      out[i] = tone[0];
      out[i + 1] = tone[1];
      out[i + 2] = tone[2];
    }
  }
}

export function paintBackdrop(out: Uint8Array, width: number, height: number, biome: Biome, seed: number): void {
  if (biome === 'duna') {
    paintDunaBackdrop(out, width, height, seed);
    return;
  }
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
