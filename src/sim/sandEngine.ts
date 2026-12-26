import { TILE_SIZE, type HopperDirection, type SimStats } from './types';

export const GRID_SIZE = 160;
export const EMPTY = 0;
export const SAND = 1;
export const BLOCK = 2;
export const WATER = 3;
export const SNOW = 4;
export const CONVEYOR = 5;
export const LAVA = 6;
export const STEAM = 7;
export const OIL = 8;
export const FIRE = 9;
export const MIX = 10;
export const SPARK = 11;

export interface ConveyorTile {
  tx: number;
  ty: number;
  dir: -1 | 1;
}

export interface HopperTile {
  tx: number;
  ty: number;
  dir: HopperDirection;
}

const HOPPER_DIR_CODE: Record<HopperDirection, number> = {
  up: 0,
  down: 1,
  left: 2,
  right: 3,
};

const HOPPER_VEC_X = [0, 0, -1, 1] as const;
const HOPPER_VEC_Y = [-1, 1, 0, 0] as const;
const HOPPER_PERP_X = [1, 1, 0, 0] as const;
const HOPPER_PERP_Y = [0, 0, 1, 1] as const;

// 16 outer perimeter pixels of a 5x5 belt or filter block (clockwise)
const BELT_BORDER: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [1, 0],
  [2, 0],
  [3, 0],
  [4, 0],
  [4, 1],
  [4, 2],
  [4, 3],
  [4, 4],
  [3, 4],
  [2, 4],
  [1, 4],
  [0, 4],
  [0, 3],
  [0, 2],
  [0, 1],
];

export type PaintableMat =
  | typeof SAND
  | typeof WATER
  | typeof SNOW
  | typeof LAVA
  | typeof STEAM
  | typeof OIL
  | typeof MIX;

export function isLooseMat(m: number): m is PaintableMat {
  return m === SAND || m === WATER || m === SNOW || m === LAVA || m === STEAM || m === OIL || m === MIX;
}

export interface FilterTile {
  tx: number;
  ty: number;
  dir: -1 | 1;
  filterMat: PaintableMat;
}

const FILTER_SIEVE_COLOR: Record<PaintableMat, readonly [number, number, number]> = {
  [SAND]: [229, 184, 105],
  [WATER]: [64, 152, 224],
  [SNOW]: [232, 238, 244],
  [LAVA]: [240, 102, 34],
  [STEAM]: [198, 210, 220],
  [OIL]: [132, 74, 188],
  [MIX]: [232, 114, 240],
};

interface HeldGrain {
  mat: PaintableMat;
  r: number;
  g: number;
  b: number;
  ox: number;
  oy: number;
  vx: number;
  vy: number;
}

interface PaletteStop {
  r: number;
  g: number;
  b: number;
}

const SAND_PALETTE: PaletteStop[] = [
  { r: 229, g: 184, b: 105 },
  { r: 214, g: 158, b: 80 },
  { r: 199, g: 133, b: 64 },
  { r: 237, g: 201, b: 130 },
  { r: 184, g: 114, b: 56 },
  { r: 222, g: 171, b: 92 },
];

const WATER_PALETTE: PaletteStop[] = [
  { r: 44, g: 126, b: 198 },
  { r: 48, g: 132, b: 204 },
  { r: 40, g: 120, b: 192 },
  { r: 52, g: 136, b: 208 },
];

const SNOW_PALETTE: PaletteStop[] = [
  { r: 232, g: 238, b: 244 },
  { r: 220, g: 229, b: 238 },
  { r: 242, g: 246, b: 250 },
  { r: 207, g: 219, b: 232 },
];

const LAVA_PALETTE: PaletteStop[] = [
  { r: 218, g: 64, b: 20 },
  { r: 236, g: 98, b: 30 },
  { r: 244, g: 132, b: 38 },
  { r: 194, g: 48, b: 14 },
];

const STEAM_PALETTE: PaletteStop[] = [
  { r: 204, g: 216, b: 226 },
  { r: 220, g: 229, b: 236 },
  { r: 186, g: 200, b: 212 },
  { r: 230, g: 236, b: 242 },
];

const OIL_PALETTE: PaletteStop[] = [
  { r: 20, g: 14, b: 30 },
  { r: 34, g: 20, b: 52 },
  { r: 52, g: 26, b: 78 },
  { r: 16, g: 12, b: 24 },
  { r: 68, g: 34, b: 102 },
];

const MIX_PALETTE: PaletteStop[] = [
  { r: 255, g: 98, b: 200 },
  { r: 92, g: 232, b: 255 },
  { r: 255, g: 222, b: 96 },
  { r: 174, g: 112, b: 255 },
  { r: 112, g: 248, b: 178 },
  { r: 255, g: 138, b: 104 },
  { r: 120, g: 168, b: 255 },
  { r: 255, g: 162, b: 238 },
];

const BG_R = 20;
const BG_G = 19;
const BG_B = 17;

const GRID_LINE_R = 27;
const GRID_LINE_G = 25;
const GRID_LINE_B = 22;

const HALF_MARK_R = 88;
const HALF_MARK_G = 72;
const HALF_MARK_B = 47;

function hash2D(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

export class SandEngine {
  width: number;
  height: number;
  size: number;

  private mat: Uint8Array;
  private colR: Uint8Array;
  private colG: Uint8Array;
  private colB: Uint8Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private remX: Float32Array;
  private remY: Float32Array;
  private waterDir: Int8Array;
  private fireLife: Uint8Array;
  private updated: Uint8Array;

  private tickStamp = 1;
  private tickCount = 0;
  private seed = 1;

  private held: HeldGrain[] = [];
  private blockTiles = new Set<string>();
  private conveyors = new Map<string, ConveyorTile>();
  private hoppers = new Map<string, HopperTile>();
  private hopperMask: Uint8Array;
  private hopperDirGrid: Uint8Array;
  private filters = new Map<string, FilterTile>();
  private filterMask: Uint8Array;
  private sandCount = 0;
  private waterCount = 0;
  private snowCount = 0;
  private lavaCount = 0;
  private steamCount = 0;
  private oilCount = 0;
  private mixCount = 0;
  private fireCount = 0;
  private sparkCount = 0;
  private paintCounter = 0;

  // Continuous gravity vector (0° = straight down, +90° = right, 180° = up, -90° = left)
  private gravityAngle = 0;
  private gravX = 0;
  private gravY = 1;
  private gravTanX = -1;
  private gravTanY = 0;
  private gravDownDirs: ReadonlyArray<readonly [number, number]> = [
    [0, 1],
    [-1, 1],
    [1, 1],
  ];
  private gravUpDirs: ReadonlyArray<readonly [number, number]> = [
    [0, -1],
    [-1, -1],
    [1, -1],
  ];

  private scoopOccSide = 96;
  private scoopOcc = new Uint8Array(96 * 96);

  imageData: ImageData;
  private pixels: Uint8Array | Uint8ClampedArray;

  constructor(initialWidth = GRID_SIZE, initialHeight = GRID_SIZE) {
    this.width = Math.max(20, Math.round(initialWidth));
    this.height = Math.max(20, Math.round(initialHeight));
    this.size = this.width * this.height;

    this.mat = new Uint8Array(this.size);
    this.colR = new Uint8Array(this.size);
    this.colG = new Uint8Array(this.size);
    this.colB = new Uint8Array(this.size);
    this.vx = new Float32Array(this.size);
    this.vy = new Float32Array(this.size);
    this.remX = new Float32Array(this.size);
    this.remY = new Float32Array(this.size);
    this.waterDir = new Int8Array(this.size);
    this.fireLife = new Uint8Array(this.size);
    this.updated = new Uint8Array(this.size);
    this.hopperMask = new Uint8Array(this.size);
    this.hopperDirGrid = new Uint8Array(this.size);
    this.filterMask = new Uint8Array(this.size);

    this.imageData = new ImageData(this.width, this.height);
    this.pixels = this.imageData.data;
    this.reset();
  }

  /**
   * Resizes the simulation stage, preserving existing elements anchored to the bottom-center.
   */
  resize(newWidth: number, newHeight: number): void {
    const nw = Math.max(20, Math.round(newWidth));
    const nh = Math.max(20, Math.round(newHeight));
    if (nw === this.width && nh === this.height) return;

    const oldW = this.width;
    const oldH = this.height;
    const oldMat = this.mat;
    const oldR = this.colR;
    const oldG = this.colG;
    const oldB = this.colB;
    const oldVx = this.vx;
    const oldVy = this.vy;
    const oldRemX = this.remX;
    const oldRemY = this.remY;
    const oldWaterDir = this.waterDir;
    const oldFireLife = this.fireLife;

    const newSize = nw * nh;
    const newMat = new Uint8Array(newSize);
    const newR = new Uint8Array(newSize);
    const newG = new Uint8Array(newSize);
    const newB = new Uint8Array(newSize);
    const newVx = new Float32Array(newSize);
    const newVy = new Float32Array(newSize);
    const newRemX = new Float32Array(newSize);
    const newRemY = new Float32Array(newSize);
    const newWaterDir = new Int8Array(newSize);
    const newFireLife = new Uint8Array(newSize);
    const newUpdated = new Uint8Array(newSize);

    const offsetX = Math.floor(Math.floor((nw - oldW) / 2) / TILE_SIZE) * TILE_SIZE;
    const offsetY = Math.floor((nh - oldH) / TILE_SIZE) * TILE_SIZE;

    let sand = 0;
    let water = 0;
    let snow = 0;
    let lava = 0;
    let steam = 0;
    let oil = 0;
    let mix = 0;
    let fire = 0;
    let spark = 0;

    for (let oy = 0; oy < oldH; oy++) {
      const ny = oy + offsetY;
      if (ny < 0 || ny >= nh) continue;
      for (let ox = 0; ox < oldW; ox++) {
        const nx = ox + offsetX;
        if (nx < 0 || nx >= nw) continue;

        const oi = oy * oldW + ox;
        const m = oldMat[oi];
        if (m === EMPTY) continue;

        const ni = ny * nw + nx;
        newMat[ni] = m;
        newR[ni] = oldR[oi];
        newG[ni] = oldG[oi];
        newB[ni] = oldB[oi];
        newVx[ni] = oldVx[oi];
        newVy[ni] = oldVy[oi];
        newRemX[ni] = oldRemX[oi];
        newRemY[ni] = oldRemY[oi];
        newWaterDir[ni] = oldWaterDir[oi];
        newFireLife[ni] = oldFireLife[oi];

        if (m === SAND) sand += 1;
        else if (m === WATER) water += 1;
        else if (m === SNOW) snow += 1;
        else if (m === LAVA) lava += 1;
        else if (m === STEAM) steam += 1;
        else if (m === OIL) oil += 1;
        else if (m === MIX) mix += 1;
        else if (m === FIRE) fire += 1;
        else if (m === SPARK) spark += 1;
      }
    }

    // Remap 5x5 structural tiles cleanly to the new dimensions
    const newBlockTiles = new Set<string>();
    for (const key of this.blockTiles) {
      const [oxStr, oyStr] = key.split(',');
      const nx = Number(oxStr) + offsetX;
      const ny = Number(oyStr) + offsetY;
      if (nx + TILE_SIZE > 0 && nx < nw && ny + TILE_SIZE > 0 && ny < nh) {
        newBlockTiles.add(`${nx},${ny}`);
      }
    }

    const newConveyors = new Map<string, ConveyorTile>();
    for (const tile of this.conveyors.values()) {
      const nx = tile.tx + offsetX;
      const ny = tile.ty + offsetY;
      if (nx + TILE_SIZE > 0 && nx < nw && ny + TILE_SIZE > 0 && ny < nh) {
        newConveyors.set(`${nx},${ny}`, { tx: nx, ty: ny, dir: tile.dir });
      }
    }

    const newHoppers = new Map<string, HopperTile>();
    for (const tile of this.hoppers.values()) {
      const nx = tile.tx + offsetX;
      const ny = tile.ty + offsetY;
      if (nx + TILE_SIZE > 0 && nx < nw && ny + TILE_SIZE > 0 && ny < nh) {
        newHoppers.set(`${nx},${ny}`, { tx: nx, ty: ny, dir: tile.dir });
      }
    }

    const newFilters = new Map<string, FilterTile>();
    for (const tile of this.filters.values()) {
      const nx = tile.tx + offsetX;
      const ny = tile.ty + offsetY;
      if (nx + TILE_SIZE > 0 && nx < nw && ny + TILE_SIZE > 0 && ny < nh) {
        newFilters.set(`${nx},${ny}`, {
          tx: nx,
          ty: ny,
          dir: tile.dir,
          filterMat: tile.filterMat,
        });
      }
    }

    this.width = nw;
    this.height = nh;
    this.size = newSize;
    this.mat = newMat;
    this.colR = newR;
    this.colG = newG;
    this.colB = newB;
    this.vx = newVx;
    this.vy = newVy;
    this.remX = newRemX;
    this.remY = newRemY;
    this.waterDir = newWaterDir;
    this.fireLife = newFireLife;
    this.updated = newUpdated;
    this.tickStamp = 1;
    this.held = [];

    this.blockTiles = newBlockTiles;
    this.conveyors = newConveyors;
    this.hoppers = newHoppers;
    this.hopperMask = new Uint8Array(newSize);
    this.hopperDirGrid = new Uint8Array(newSize);
    this.rebuildHopperMask();
    this.filters = newFilters;
    this.filterMask = new Uint8Array(newSize);
    this.rebuildFilterMask();
    this.sandCount = sand;
    this.waterCount = water;
    this.snowCount = snow;
    this.lavaCount = lava;
    this.steamCount = steam;
    this.oilCount = oil;
    this.fireCount = fire;

    this.imageData = new ImageData(nw, nh);
    this.pixels = this.imageData.data;
  }

  private idx(x: number, y: number): number {
    return y * this.width + x;
  }

  static getSquareOrigin(cx: number, cy: number, size: number): { left: number; top: number } {
    const s = Math.max(1, Math.round(size));
    const half = s / 2;
    return {
      left: Math.floor(cx - half + 0.5),
      top: Math.floor(cy - half + 0.5),
    };
  }

  static getTileOrigin(cx: number, cy: number): { left: number; top: number } {
    return {
      left: Math.floor(cx / TILE_SIZE) * TILE_SIZE,
      top: Math.floor(cy / TILE_SIZE) * TILE_SIZE,
    };
  }

  private addCount(m: number, delta: number): void {
    if (m === SAND) this.sandCount += delta;
    else if (m === WATER) this.waterCount += delta;
    else if (m === SNOW) this.snowCount += delta;
    else if (m === LAVA) this.lavaCount += delta;
    else if (m === STEAM) this.steamCount += delta;
    else if (m === OIL) this.oilCount += delta;
    else if (m === MIX) this.mixCount += delta;
    else if (m === FIRE) this.fireCount += delta;
    else if (m === SPARK) this.sparkCount += delta;
  }

  reset(): void {
    this.seed += 1;
    this.mat.fill(EMPTY);
    this.vx.fill(0);
    this.vy.fill(0);
    this.remX.fill(0);
    this.remY.fill(0);
    this.waterDir.fill(0);
    this.fireLife.fill(0);
    this.updated.fill(0);
    this.held = [];
    this.blockTiles.clear();
    this.conveyors.clear();
    this.hoppers.clear();
    this.hopperMask.fill(0);
    this.hopperDirGrid.fill(0);
    this.filters.clear();
    this.filterMask.fill(0);
    this.tickStamp = 1;
    this.tickCount = 0;
    this.sandCount = 0;
    this.waterCount = 0;
    this.snowCount = 0;
    this.lavaCount = 0;
    this.steamCount = 0;
    this.oilCount = 0;
    this.mixCount = 0;
    this.fireCount = 0;
    this.sparkCount = 0;
    this.paintCounter = 0;
  }

  getHeldCount(): number {
    return this.held.length;
  }

  getGravityAngle(): number {
    return this.gravityAngle;
  }

  setGravityAngle(deg: number): void {
    if (!Number.isFinite(deg)) return;
    // Wrap cleanly to [-180, 180]
    let norm = ((deg + 180) % 360 + 360) % 360 - 180;
    if (norm === -180 && deg > 0) norm = 180;
    this.gravityAngle = norm;

    if (Math.abs(norm) < 0.5) {
      this.gravityAngle = 0;
      this.gravX = 0;
      this.gravY = 1;
      this.gravTanX = -1;
      this.gravTanY = 0;
      this.gravDownDirs = [
        [0, 1],
        [-1, 1],
        [1, 1],
      ];
      this.gravUpDirs = [
        [0, -1],
        [-1, -1],
        [1, -1],
      ];
      return;
    }

    const rad = (norm * Math.PI) / 180;
    const gx = Math.sin(rad);
    const gy = Math.cos(rad);
    this.gravX = gx;
    this.gravY = gy;
    this.gravTanX = -gy;
    this.gravTanY = gx;

    const allDirs: ReadonlyArray<readonly [number, number]> = [
      [-1, -1],
      [0, -1],
      [1, -1],
      [-1, 0],
      [1, 0],
      [-1, 1],
      [0, 1],
      [1, 1],
    ];

    const sortByDir = (tx: number, ty: number) =>
      allDirs
        .map(([dx, dy]) => ({ dx, dy, dot: (dx * tx + dy * ty) / Math.hypot(dx, dy) }))
        .filter((e) => e.dot > 0.28)
        .sort((a, b) => b.dot - a.dot)
        .map((e) => [e.dx, e.dy] as const);

    this.gravDownDirs = sortByDir(gx, gy);
    this.gravUpDirs = sortByDir(-gx, -gy);
  }

  getStats(): SimStats {
    return {
      sandCount: this.sandCount,
      waterCount: this.waterCount,
      snowCount: this.snowCount,
      lavaCount: this.lavaCount,
      steamCount: this.steamCount,
      oilCount: this.oilCount,
      mixCount: this.mixCount,
      blockCount: this.blockTiles.size,
      conveyorCount: this.conveyors.size,
      hopperCount: this.hoppers.size,
      filterCount: this.filters.size,
      heldCount: this.held.length,
    };
  }

  getHandCapacity(size: number): number {
    const s = Math.max(1, Math.round(size));
    return s * s;
  }

  private sampleColor(material: PaintableMat, x: number, y: number): PaletteStop {
    const noise = hash2D(x, y + this.tickCount, this.seed);

    if (material === SAND) {
      const bandPos = (this.paintCounter * 0.0022 + this.tickCount * 0.015 + y * 0.025) % SAND_PALETTE.length;
      const bandIdx = Math.abs(Math.floor(bandPos)) % SAND_PALETTE.length;
      const nextIdx = (bandIdx + 1) % SAND_PALETTE.length;
      const frac = bandPos - Math.floor(bandPos);
      const blend = frac > 0.65 ? (frac - 0.65) / 0.35 : 0;
      const base = SAND_PALETTE[bandIdx];
      const next = SAND_PALETTE[nextIdx];
      const delta = (noise - 0.5) * 20;
      const glint = noise > 0.965 ? 26 : noise < 0.03 ? -26 : 0;
      return {
        r: clampByte(base.r + (next.r - base.r) * blend + delta + glint),
        g: clampByte(base.g + (next.g - base.g) * blend + delta * 0.88 + glint * 0.85),
        b: clampByte(base.b + (next.b - base.b) * blend + delta * 0.65 + glint * 0.65),
      };
    }

    if (material === WATER) {
      const pIdx = Math.floor(noise * WATER_PALETTE.length) % WATER_PALETTE.length;
      const base = WATER_PALETTE[pIdx];
      const delta = (noise - 0.5) * 6;
      return {
        r: clampByte(base.r + delta * 0.7),
        g: clampByte(base.g + delta * 0.85),
        b: clampByte(base.b + delta),
      };
    }

    if (material === SNOW) {
      const pIdx = Math.floor(noise * SNOW_PALETTE.length) % SNOW_PALETTE.length;
      const base = SNOW_PALETTE[pIdx];
      const delta = (noise - 0.5) * 12;
      const sparkle = noise > 0.96 ? 12 : 0;
      return {
        r: clampByte(base.r + delta + sparkle),
        g: clampByte(base.g + delta + sparkle),
        b: clampByte(base.b + delta * 0.9 + sparkle),
      };
    }

    if (material === LAVA) {
      const bandPos = (this.paintCounter * 0.004 + y * 0.06 + x * 0.03) % LAVA_PALETTE.length;
      const pIdx = Math.abs(Math.floor(bandPos)) % LAVA_PALETTE.length;
      const base = LAVA_PALETTE[pIdx];
      const delta = (noise - 0.5) * 16;
      return {
        r: clampByte(base.r + delta),
        g: clampByte(base.g + delta * 0.7),
        b: clampByte(base.b + delta * 0.35),
      };
    }

    if (material === OIL) {
      const bandPos = (this.paintCounter * 0.0045 + y * 0.08 - x * 0.05) % OIL_PALETTE.length;
      const pIdx = Math.abs(Math.floor(bandPos)) % OIL_PALETTE.length;
      const base = OIL_PALETTE[pIdx];
      const delta = (noise - 0.5) * 10;
      const glint = noise > 0.94 ? 14 : 0;
      return {
        r: clampByte(base.r + delta * 0.7 + glint * 0.75),
        g: clampByte(base.g + delta * 0.45 + glint * 0.3),
        b: clampByte(base.b + delta + glint),
      };
    }

    if (material === MIX) {
      const pIdx = Math.floor(noise * MIX_PALETTE.length) % MIX_PALETTE.length;
      const base = MIX_PALETTE[pIdx];
      const glint = noise > 0.88 ? 46 : 0;
      const jitter = (hash2D(x + 7, y + 13, this.seed + this.tickCount) - 0.5) * 26;
      return {
        r: clampByte(base.r + jitter + glint),
        g: clampByte(base.g + jitter + glint),
        b: clampByte(base.b + jitter + glint),
      };
    }

    // STEAM
    const pIdx = Math.floor(noise * STEAM_PALETTE.length) % STEAM_PALETTE.length;
    const base = STEAM_PALETTE[pIdx];
    const delta = (noise - 0.5) * 10;
    return {
      r: clampByte(base.r + delta),
      g: clampByte(base.g + delta),
      b: clampByte(base.b + delta),
    };
  }

  private sampleBlockColor(lx: number, ly: number, gx: number, gy: number, size: number): PaletteStop {
    const noise = (hash2D(gx, gy, this.seed + 19) - 0.5) * 14;
    let baseR = 104 + noise;
    let baseG = 99 + noise;
    let baseB = 93 + noise;

    if (size >= 3) {
      const isTop = ly === 0;
      const isLeft = lx === 0;
      const isBottom = ly === size - 1;
      const isRight = lx === size - 1;

      if (isTop || isLeft) {
        baseR += 28;
        baseG += 26;
        baseB += 24;
      }
      if (isBottom || isRight) {
        baseR -= 30;
        baseG -= 28;
        baseB -= 26;
      }
      if (size >= 8 && (lx === 1 || ly === 1) && !isBottom && !isRight) {
        baseR += 8;
        baseG += 8;
        baseB += 7;
      }
      if (
        size >= 10 &&
        ((lx === 2 && ly === 2) ||
          (lx === size - 3 && ly === 2) ||
          (lx === 2 && ly === size - 3) ||
          (lx === size - 3 && ly === size - 3))
      ) {
        baseR -= 16;
        baseG -= 15;
        baseB -= 14;
      }
    }

    return {
      r: clampByte(baseR),
      g: clampByte(baseG),
      b: clampByte(baseB),
    };
  }

  /**
   * Creates a square of SAND, WATER, SNOW, LAVA, or STEAM into EMPTY cells only.
   */
  paintMaterialSquare(material: PaintableMat, left: number, top: number, size: number): number {
    const s = Math.max(1, Math.round(size));
    const minX = Math.max(0, left);
    const maxX = Math.min(this.width - 1, left + s - 1);
    const minY = Math.max(0, top);
    const maxY = Math.min(this.height - 1, top + s - 1);
    if (minX > maxX || minY > maxY) return 0;

    let added = 0;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const i = this.idx(x, y);
        if (this.mat[i] !== EMPTY) continue;
        const fm = this.filterMask[i];
        if (fm !== 0 && fm !== material) continue;

        const c = this.sampleColor(material, x, y);
        this.mat[i] = material;
        this.colR[i] = c.r;
        this.colG[i] = c.g;
        this.colB[i] = c.b;

        if (material === SAND) {
          this.vx[i] = (Math.random() - 0.5) * 0.12;
          this.vy[i] = 0.2 + Math.random() * 0.25;
        } else if (material === WATER) {
          this.vx[i] = 0;
          this.vy[i] = 0.25 + Math.random() * 0.2;
          this.waterDir[i] = Math.random() < 0.5 ? -1 : 1;
        } else if (material === LAVA) {
          this.vx[i] = 0;
          this.vy[i] = 0.14 + Math.random() * 0.1;
          this.waterDir[i] = Math.random() < 0.5 ? -1 : 1;
        } else if (material === STEAM) {
          this.vx[i] = 0;
          this.vy[i] = -0.15 - Math.random() * 0.1;
          this.waterDir[i] = Math.random() < 0.5 ? -1 : 1;
        } else if (material === OIL) {
          this.vx[i] = 0;
          this.vy[i] = 0.2 + Math.random() * 0.16;
          this.waterDir[i] = Math.random() < 0.5 ? -1 : 1;
        } else {
          // SNOW starts slow and gentle
          this.vx[i] = (Math.random() - 0.5) * 0.08;
          this.vy[i] = 0.12 + Math.random() * 0.12;
        }

        this.remX[i] = 0;
        this.remY[i] = 0;
        this.addCount(material, 1);
        this.paintCounter += 1;
        added += 1;
      }
    }
    return added;
  }

  paintMaterialLine(material: PaintableMat, x0: number, y0: number, x1: number, y1: number, size: number): number {
    const s = Math.max(1, Math.round(size));
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, s * 0.35)));
    let total = 0;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const { left, top } = SandEngine.getSquareOrigin(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, s);
      total += this.paintMaterialSquare(material, left, top, s);
    }
    return total;
  }

  /**
   * Places a fixed 5x5 solid immovable block aligned to the universal 5x5 grid.
   * Replaces any loose material or conveyor tile underneath.
   */
  placeBlockTile(rawX: number, rawY: number): number {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return 0;

    const key = `${left},${top}`;
    this.conveyors.delete(key);
    if (this.hoppers.delete(key)) {
      this.rebuildHopperMask();
    }
    if (this.filters.delete(key)) {
      this.rebuildFilterMask();
    }
    this.blockTiles.add(key);

    let changed = 0;
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = top + ly;
      if (gy < 0 || gy >= this.height) continue;

      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = left + lx;
        if (gx < 0 || gx >= this.width) continue;

        const i = this.idx(gx, gy);
        const prevMat = this.mat[i];
        if (isLooseMat(prevMat)) {
          this.addCount(prevMat, -1);
          changed += 1;
        }
        if (prevMat !== BLOCK) {
          changed += 1;
        }

        const c = this.sampleBlockColor(lx, ly, gx, gy, TILE_SIZE);
        this.mat[i] = BLOCK;
        this.colR[i] = c.r;
        this.colG[i] = c.g;
        this.colB[i] = c.b;
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.remX[i] = 0;
        this.remY[i] = 0;
      }
    }

    return changed;
  }

  /**
   * Places a fixed 5x5 horizontal conveyor belt block aligned to the universal 5x5 grid.
   * Replaces any loose material or solid block underneath.
   */
  placeConveyorTile(rawX: number, rawY: number, dir: -1 | 1): number {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return 0;

    const key = `${left},${top}`;
    this.blockTiles.delete(key);
    if (this.hoppers.delete(key)) {
      this.rebuildHopperMask();
    }
    if (this.filters.delete(key)) {
      this.rebuildFilterMask();
    }
    this.conveyors.set(key, { tx: left, ty: top, dir });

    let changed = 0;
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = top + ly;
      if (gy < 0 || gy >= this.height) continue;

      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = left + lx;
        if (gx < 0 || gx >= this.width) continue;

        const i = this.idx(gx, gy);
        const prevMat = this.mat[i];
        if (isLooseMat(prevMat)) {
          this.addCount(prevMat, -1);
          changed += 1;
        }
        if (prevMat !== CONVEYOR) {
          changed += 1;
        }

        this.mat[i] = CONVEYOR;
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.remX[i] = 0;
        this.remY[i] = 0;
      }
    }

    return changed;
  }

  setConveyorDir(tx: number, ty: number, dir: -1 | 1): void {
    const key = `${tx},${ty}`;
    const existing = this.conveyors.get(key);
    if (existing) {
      existing.dir = dir;
    }
  }

  /**
   * Rebuilds hopperMask encoding:
   *   0 = outside any hopper
   *   1 = full 5x5 active directional hopper tile (all 5 lanes drive particles and remain erasable)
   */
  private rebuildHopperMask(): void {
    this.hopperMask.fill(0);
    this.hopperDirGrid.fill(0);
    const W = this.width;
    const H = this.height;

    for (const hopper of this.hoppers.values()) {
      const dirCode = HOPPER_DIR_CODE[hopper.dir];

      for (let ly = 0; ly < TILE_SIZE; ly++) {
        const gy = hopper.ty + ly;
        if (gy < 0 || gy >= H) continue;

        for (let lx = 0; lx < TILE_SIZE; lx++) {
          const gx = hopper.tx + lx;
          if (gx < 0 || gx >= W) continue;
          const idx = gy * W + gx;
          this.hopperMask[idx] = 1;
          this.hopperDirGrid[idx] = dirCode;
        }
      }
    }
  }

  private rebuildFilterMask(): void {
    this.filterMask.fill(0);
    const W = this.width;
    const H = this.height;

    for (const f of this.filters.values()) {
      const minX = Math.max(0, f.tx);
      const maxX = Math.min(W - 1, f.tx + TILE_SIZE - 1);
      const minY = Math.max(0, f.ty);
      const maxY = Math.min(H - 1, f.ty + TILE_SIZE - 1);
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          this.filterMask[y * W + x] = f.filterMat;
        }
      }
    }
  }

  /**
   * Returns true if particle `moverMat` can enter an EMPTY destination cell.
   */
  private canEnterEmpty(moverMat: number, dstIdx: number): boolean {
    if (this.mat[dstIdx] !== EMPTY) return false;
    const fm = this.filterMask[dstIdx];
    return fm === 0 || fm === moverMat;
  }

  /**
   * Returns true if swapping the occupants of `srcIdx` and `dstIdx` respects solid tiles
   * and per-cell filter rules in both directions (prevents mismatched displacement into a filter).
   */
  private canSwapMove(srcIdx: number, dstIdx: number): boolean {
    const srcMat = this.mat[srcIdx];
    const dstMat = this.mat[dstIdx];
    if (srcMat === BLOCK || srcMat === CONVEYOR || dstMat === BLOCK || dstMat === CONVEYOR) {
      return false;
    }
    const fDst = this.filterMask[dstIdx];
    if (fDst !== 0 && srcMat !== EMPTY && fDst !== srcMat) return false;
    const fSrc = this.filterMask[srcIdx];
    if (fSrc !== 0 && dstMat !== EMPTY && fSrc !== dstMat) return false;
    return true;
  }

  /**
   * Returns true if a sinking solid (`SAND`/`SNOW`) can move from `srcIdx` into `dstIdx`
   * (EMPTY, WATER, or OIL) while respecting any Filter tile at either cell.
   */
  private canPassFor(srcIdx: number, dstIdx: number): boolean {
    const m = this.mat[dstIdx];
    if (m !== EMPTY && m !== WATER && m !== OIL) return false;
    return this.canSwapMove(srcIdx, dstIdx);
  }

  /**
   * Returns true if rising STEAM can pass from `srcIdx` into `dstIdx`.
   * Steam rises through empty air, sand/snow, water, and oil,
   * while strictly obeying solid tiles and Filter rules.
   */
  private canSteamPass(srcIdx: number, dstIdx: number): boolean {
    const m = this.mat[dstIdx];
    if (m !== EMPTY && m !== SAND && m !== SNOW && m !== MIX && m !== WATER && m !== OIL) return false;
    return this.canSwapMove(srcIdx, dstIdx);
  }

  /**
   * Places a fixed 5x5 transparent directional hopper overlay aligned to the 5x5 grid.
   * Replaces solid blocks, conveyors, or filters underneath while preserving loose elements inside.
   */
  placeHopperTile(rawX: number, rawY: number, dir: HopperDirection = 'up'): number {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return 0;

    const key = `${left},${top}`;
    const existing = this.hoppers.get(key);
    this.blockTiles.delete(key);
    this.conveyors.delete(key);
    if (this.filters.delete(key)) {
      this.rebuildFilterMask();
    }
    this.hoppers.set(key, { tx: left, ty: top, dir });
    this.rebuildHopperMask();

    let changed = existing && existing.dir === dir ? 0 : 1;
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = top + ly;
      if (gy < 0 || gy >= this.height) continue;
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = left + lx;
        if (gx < 0 || gx >= this.width) continue;
        const i = this.idx(gx, gy);
        if (this.mat[i] === BLOCK || this.mat[i] === CONVEYOR) {
          this.mat[i] = EMPTY;
          this.vx[i] = 0;
          this.vy[i] = 0;
          this.remX[i] = 0;
          this.remY[i] = 0;
          changed += 1;
        }
      }
    }
    return changed;
  }

  /**
   * Places a fixed 5x5 directional filter conveyor belt aligned to the universal 5x5 grid.
   * Allows only `filterMat` particles to pass through from any direction; carries all other
   * solids on top like a normal conveyor belt while water levels calmly on top.
   */
  placeFilterTile(rawX: number, rawY: number, dir: -1 | 1, filterMat: PaintableMat): number {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return 0;

    const key = `${left},${top}`;
    const existing = this.filters.get(key);
    this.blockTiles.delete(key);
    this.conveyors.delete(key);
    if (this.hoppers.delete(key)) {
      this.rebuildHopperMask();
    }
    this.filters.set(key, { tx: left, ty: top, dir, filterMat });
    this.rebuildFilterMask();

    let changed = existing && existing.dir === dir && existing.filterMat === filterMat ? 0 : 1;
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = top + ly;
      if (gy < 0 || gy >= this.height) continue;
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = left + lx;
        if (gx < 0 || gx >= this.width) continue;
        const i = this.idx(gx, gy);
        const m = this.mat[i];
        if (m === BLOCK || m === CONVEYOR || (m !== EMPTY && m !== filterMat)) {
          if (isLooseMat(m)) {
            this.addCount(m, -1);
          }
          this.mat[i] = EMPTY;
          this.vx[i] = 0;
          this.vy[i] = 0;
          this.remX[i] = 0;
          this.remY[i] = 0;
          changed += 1;
        }
      }
    }
    return changed;
  }

  setFilterDir(tx: number, ty: number, dir: -1 | 1): void {
    const existing = this.filters.get(`${tx},${ty}`);
    if (existing) {
      existing.dir = dir;
    }
  }

  /**
   * Removes an entire 5x5 solid block, conveyor belt, hopper, or filter tile cleanly.
   */
  private eraseTileAt(tx: number, ty: number): number {
    const key = `${tx},${ty}`;
    const hadHopper = this.hoppers.delete(key);
    if (hadHopper) {
      this.rebuildHopperMask();
    }
    const hadFilter = this.filters.delete(key);
    if (hadFilter) {
      this.rebuildFilterMask();
    }
    this.blockTiles.delete(key);
    this.conveyors.delete(key);

    let removed = hadHopper || hadFilter ? 1 : 0;
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = ty + ly;
      if (gy < 0 || gy >= this.height) continue;
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = tx + lx;
        if (gx < 0 || gx >= this.width) continue;
        const i = this.idx(gx, gy);
        const m = this.mat[i];
        if (m === EMPTY) continue;
        if (isLooseMat(m)) {
          this.addCount(m, -1);
        }
        this.mat[i] = EMPTY;
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.remX[i] = 0;
        this.remY[i] = 0;
        removed += 1;
      }
    }
    return removed;
  }

  eraseSquare(left: number, top: number, size: number): number {
    const s = Math.max(1, Math.round(size));
    const minX = Math.max(0, left);
    const maxX = Math.min(this.width - 1, left + s - 1);
    const minY = Math.max(0, top);
    const maxY = Math.min(this.height - 1, top + s - 1);
    if (minX > maxX || minY > maxY) return 0;

    let removed = 0;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const i = this.idx(x, y);
        const m = this.mat[i];
        if (m === EMPTY && this.hopperMask[i] === 0 && this.filterMask[i] === 0) continue;

        // Touching any pixel of a 5x5 block, conveyor, hopper, or filter erases the entire tile
        if (m === BLOCK || m === CONVEYOR || this.hopperMask[i] !== 0 || this.filterMask[i] !== 0) {
          const origin = SandEngine.getTileOrigin(x, y);
          removed += this.eraseTileAt(origin.left, origin.top);
          continue;
        }

        this.addCount(m, -1);
        this.mat[i] = EMPTY;
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.remX[i] = 0;
        this.remY[i] = 0;
        this.fireLife[i] = 0;
        removed += 1;
      }
    }
    return removed;
  }

  eraseLine(x0: number, y0: number, x1: number, y1: number, size: number): number {
    const s = Math.max(1, Math.round(size));
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, s * 0.35)));
    let total = 0;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const { left, top } = SandEngine.getSquareOrigin(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, s);
      total += this.eraseSquare(left, top, s);
    }
    return total;
  }

  /**
   * Square Hand Tool: scoops loose elements (sand, water, snow), ignoring solid blocks.
   */
  scoopSquare(cx: number, cy: number, size: number): number {
    const s = Math.max(1, Math.round(size));
    const capacity = this.getHandCapacity(s);
    if (this.held.length >= capacity) return 0;

    const { left, top } = SandEngine.getSquareOrigin(cx, cy, s);
    const minX = Math.max(0, left);
    const maxX = Math.min(this.width - 1, left + s - 1);
    const minY = Math.max(0, top);
    const maxY = Math.min(this.height - 1, top + s - 1);
    if (minX > maxX || minY > maxY) return 0;

    const candidates: number[] = [];
    for (let y = maxY; y >= minY; y--) {
      for (let x = minX; x <= maxX; x++) {
        const i = this.idx(x, y);
        const m = this.mat[i];
        if (isLooseMat(m)) {
          candidates.push(i);
        }
      }
    }

    if (candidates.length === 0) return 0;

    const remaining = capacity - this.held.length;
    if (candidates.length > remaining) {
      for (let k = candidates.length - 1; k > 0; k--) {
        const j = (Math.random() * (k + 1)) | 0;
        const tmp = candidates[k];
        candidates[k] = candidates[j];
        candidates[j] = tmp;
      }
    }

    const take = Math.min(remaining, candidates.length);
    const centerX = left + (s - 1) / 2;
    const centerY = top + (s - 1) / 2;

    for (let k = 0; k < take; k++) {
      const i = candidates[k];
      const gx = i % this.width;
      const gy = (i - gx) / this.width;
      const m = this.mat[i] as PaintableMat;

      this.held.push({
        mat: m,
        r: this.colR[i],
        g: this.colG[i],
        b: this.colB[i],
        ox: gx - centerX,
        oy: gy - centerY,
        vx: 0,
        vy: 0,
      });

      this.mat[i] = EMPTY;
      this.vx[i] = 0;
      this.vy[i] = 0;
      this.remX[i] = 0;
      this.remY[i] = 0;
      this.addCount(m, -1);
    }

    return take;
  }

  scoopLine(x0: number, y0: number, x1: number, y1: number, size: number): number {
    const s = Math.max(1, Math.round(size));
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, s * 0.35)));
    let total = 0;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      total += this.scoopSquare(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, s);
    }
    return total;
  }

  updateHeld(dt: number, pointerVx: number, pointerVy: number, size: number): void {
    const count = this.held.length;
    if (count === 0) return;

    const s = Math.max(1, Math.round(size));
    if (s <= 1) {
      for (let i = 0; i < count; i++) {
        this.held[i].ox = 0;
        this.held[i].oy = 0;
      }
      return;
    }

    const halfExtent = (s - 1) / 2;
    const minOff = -halfExtent;
    const maxOff = halfExtent;
    const occSide = Math.max(16, s + 4);
    if (occSide > this.scoopOccSide) {
      this.scoopOccSide = occSide;
      this.scoopOcc = new Uint8Array(occSide * occSide);
    }
    const pad = Math.floor(this.scoopOccSide / 2);
    const occ = this.scoopOcc;
    occ.fill(0, 0, this.scoopOccSide * this.scoopOccSide);

    const gravX =
      this.gravityAngle === 0
        ? Math.max(-18, Math.min(18, -pointerVx * 0.38))
        : Math.max(-28, Math.min(28, this.gravX * 18 - pointerVx * 0.38));
    const gravY =
      this.gravityAngle === 0
        ? Math.max(-8, Math.min(34, 18 - pointerVy * 0.25))
        : Math.max(-28, Math.min(28, this.gravY * 18 - pointerVy * 0.25));
    const stepDt = Math.min(dt, 0.033);

    for (let i = 0; i < count; i++) {
      const g = this.held[i];
      if (g.ox < minOff) g.ox = minOff;
      if (g.ox > maxOff) g.ox = maxOff;
      if (g.oy < minOff) g.oy = minOff;
      if (g.oy > maxOff) g.oy = maxOff;

      const gx = Math.round(g.ox) + pad;
      const gy = Math.round(g.oy) + pad;
      if (gx >= 0 && gx < this.scoopOccSide && gy >= 0 && gy < this.scoopOccSide) {
        occ[gy * this.scoopOccSide + gx] = 1;
      }
    }

    const dir = this.tickCount % 2 === 0 ? 1 : -1;
    const orderOffset = this.tickCount % 3;
    const pushSide = gravX > 2.5 ? 1 : gravX < -2.5 ? -1 : 0;
    const pushVert = gravY > 2.5 ? 1 : gravY < -2.5 ? -1 : 0;
    const xDom = Math.abs(gravX) > Math.abs(gravY) + 1.5;

    const inSquare = (nx: number, ny: number) =>
      nx >= minOff - 0.01 && nx <= maxOff + 0.01 && ny >= minOff - 0.01 && ny <= maxOff + 0.01;

    for (let k = 0; k < count; k++) {
      const i = (k + orderOffset) % count;
      const g = this.held[i];

      g.vx = g.vx * 0.85 + gravX * stepDt * 0.22;
      g.vy = g.vy * 0.85 + gravY * stepDt * 0.22;

      const curX = Math.round(g.ox);
      const curY = Math.round(g.oy);
      const oCurIdx = (curY + pad) * this.scoopOccSide + (curX + pad);

      const isOccFree = (nx: number, ny: number) => {
        if (!inSquare(nx, ny)) return false;
        const ox = nx + pad;
        const oy = ny + pad;
        if (ox < 0 || ox >= this.scoopOccSide || oy < 0 || oy >= this.scoopOccSide) return false;
        return occ[oy * this.scoopOccSide + ox] === 0;
      };

      let moved = false;

      if (xDom) {
        const stepX = gravX >= 0 ? 1 : -1;
        const firstVert = pushVert !== 0 ? pushVert : (i + this.tickCount) % 2 === 0 ? dir : -dir;
        if (isOccFree(curX + stepX, curY)) {
          if (oCurIdx >= 0 && oCurIdx < occ.length) occ[oCurIdx] = 0;
          g.ox = curX + stepX;
          g.oy = curY;
          moved = true;
        } else if (isOccFree(curX + stepX, curY + firstVert)) {
          if (oCurIdx >= 0 && oCurIdx < occ.length) occ[oCurIdx] = 0;
          g.ox = curX + stepX;
          g.oy = curY + firstVert;
          moved = true;
        } else if (isOccFree(curX + stepX, curY - firstVert)) {
          if (oCurIdx >= 0 && oCurIdx < occ.length) occ[oCurIdx] = 0;
          g.ox = curX + stepX;
          g.oy = curY - firstVert;
          moved = true;
        } else if (pushVert !== 0 && isOccFree(curX, curY + pushVert)) {
          if (oCurIdx >= 0 && oCurIdx < occ.length) occ[oCurIdx] = 0;
          g.ox = curX;
          g.oy = curY + pushVert;
          moved = true;
        }
      } else {
        const stepY = gravY >= 0 ? 1 : -1;
        const firstDiag = pushSide !== 0 ? pushSide : (i + this.tickCount) % 2 === 0 ? dir : -dir;

        if (Math.abs(gravY) > 1.5 && isOccFree(curX, curY + stepY)) {
          if (oCurIdx >= 0 && oCurIdx < occ.length) occ[oCurIdx] = 0;
          g.ox = curX;
          g.oy = curY + stepY;
          moved = true;
        } else if (isOccFree(curX + firstDiag, curY + stepY)) {
          if (oCurIdx >= 0 && oCurIdx < occ.length) occ[oCurIdx] = 0;
          g.ox = curX + firstDiag;
          g.oy = curY + stepY;
          moved = true;
        } else if (isOccFree(curX - firstDiag, curY + stepY)) {
          if (oCurIdx >= 0 && oCurIdx < occ.length) occ[oCurIdx] = 0;
          g.ox = curX - firstDiag;
          g.oy = curY + stepY;
          moved = true;
        } else if (pushSide !== 0 && isOccFree(curX + pushSide, curY)) {
          if (oCurIdx >= 0 && oCurIdx < occ.length) occ[oCurIdx] = 0;
          g.ox = curX + pushSide;
          g.oy = curY;
          moved = true;
        }
      }

      if (moved) {
        const nx = Math.round(g.ox) + pad;
        const ny = Math.round(g.oy) + pad;
        occ[ny * this.scoopOccSide + nx] = 1;
      }
    }
  }

  dropHeld(cx: number, cy: number, releaseVx: number, releaseVy: number, size: number): number {
    const count = this.held.length;
    if (count === 0) return 0;

    const gx = this.gravX;
    const gy = this.gravY;
    this.held.sort((a, b) => (b.ox * gx + b.oy * gy) - (a.ox * gx + a.oy * gy));
    const s = Math.max(1, Math.round(size));
    const { left, top } = SandEngine.getSquareOrigin(cx, cy, s);
    const centerX = left + (s - 1) / 2;
    const centerY = top + (s - 1) / 2;

    const baseVx = Math.max(-2.6, Math.min(2.6, releaseVx * 0.08 + gx * 0.35));
    const baseVy = Math.max(-2.6, Math.min(2.8, releaseVy * 0.06 + gy * 0.35));

    let dropped = 0;
    for (let k = 0; k < count; k++) {
      const g = this.held[k];
      const tx = Math.max(0, Math.min(this.width - 1, Math.round(centerX + g.ox)));
      const ty = Math.max(0, Math.min(this.height - 1, Math.round(centerY + g.oy)));
      const targetIdx = this.findNearestEmpty(tx, ty, g.mat);
      if (targetIdx !== -1) {
        this.mat[targetIdx] = g.mat;
        this.colR[targetIdx] = g.r;
        this.colG[targetIdx] = g.g;
        this.colB[targetIdx] = g.b;
        const jx = (Math.random() - 0.5) * 0.34;
        const jy = (Math.random() - 0.5) * 0.34;
        if (g.mat === SNOW) {
          this.vx[targetIdx] = baseVx * 0.4 + jx * 0.45;
          this.vy[targetIdx] = baseVy * 0.4 + jy * 0.45;
          this.remX[targetIdx] = Math.random() * 0.25;
          this.remY[targetIdx] = Math.random() * 0.25;
        } else if (g.mat === STEAM) {
          this.vx[targetIdx] = releaseVx * 0.02 - gx * 0.2 + jx * 0.25;
          this.vy[targetIdx] = releaseVy * 0.02 - gy * 0.2 + jy * 0.25;
          this.waterDir[targetIdx] = Math.random() < 0.5 ? -1 : 1;
          this.remX[targetIdx] = Math.random() * 0.2;
          this.remY[targetIdx] = Math.random() * 0.2;
        } else if (g.mat === LAVA) {
          this.vx[targetIdx] = baseVx * 0.45 + jx * 0.2;
          this.vy[targetIdx] = baseVy * 0.45 + jy * 0.2;
          this.waterDir[targetIdx] = Math.random() < 0.5 ? -1 : 1;
          this.remX[targetIdx] = 0;
          this.remY[targetIdx] = Math.random() * 0.2;
        } else if (g.mat === OIL) {
          this.vx[targetIdx] = baseVx * 0.8 + jx * 0.25;
          this.vy[targetIdx] = baseVy * 0.8 + jy * 0.25;
          this.waterDir[targetIdx] = Math.random() < 0.5 ? -1 : 1;
          this.remX[targetIdx] = 0;
          this.remY[targetIdx] = Math.random() * 0.25;
        } else {
          // Loose per-grain release scatter so dropped sand/water breaks into particles immediately
          this.vx[targetIdx] = baseVx + jx + gx * Math.random() * 0.35;
          this.vy[targetIdx] = baseVy + jy + gy * Math.random() * 0.35;
          this.remX[targetIdx] = (Math.random() - 0.5) * 0.3;
          this.remY[targetIdx] = Math.random() * 0.38;
        }
        this.addCount(g.mat, 1);
        dropped += 1;
      }
    }

    this.held = [];
    return dropped;
  }

  private findNearestEmpty(startX: number, startY: number, moverMat: PaintableMat): number {
    const sIdx = this.idx(startX, startY);
    if (this.canEnterEmpty(moverMat, sIdx)) return sIdx;

    const maxR = Math.max(this.width, this.height);
    for (let r = 1; r < maxR; r++) {
      const top = startY - r;
      const bottom = startY + r;
      const left = startX - r;
      const right = startX + r;

      if (top >= 0) {
        for (let x = Math.max(0, left); x <= Math.min(this.width - 1, right); x++) {
          const i = this.idx(x, top);
          if (this.canEnterEmpty(moverMat, i)) return i;
        }
      }
      if (left >= 0) {
        for (let y = Math.max(0, top + 1); y <= Math.min(this.height - 1, bottom - 1); y++) {
          const i = this.idx(left, y);
          if (this.canEnterEmpty(moverMat, i)) return i;
        }
      }
      if (right < this.width) {
        for (let y = Math.max(0, top + 1); y <= Math.min(this.height - 1, bottom - 1); y++) {
          const i = this.idx(right, y);
          if (this.canEnterEmpty(moverMat, i)) return i;
        }
      }
      if (bottom < this.height) {
        for (let x = Math.max(0, left); x <= Math.min(this.width - 1, right); x++) {
          const i = this.idx(x, bottom);
          if (this.canEnterEmpty(moverMat, i)) return i;
        }
      }
    }

    return -1;
  }

  private swapCells(a: number, b: number): void {
    const tm = this.mat[a];
    const tr = this.colR[a];
    const tg = this.colG[a];
    const tb = this.colB[a];
    const tvx = this.vx[a];
    const tvy = this.vy[a];
    const trx = this.remX[a];
    const try_ = this.remY[a];
    const twd = this.waterDir[a];
    const tfl = this.fireLife[a];

    this.mat[a] = this.mat[b];
    this.colR[a] = this.colR[b];
    this.colG[a] = this.colG[b];
    this.colB[a] = this.colB[b];
    this.vx[a] = this.vx[b];
    this.vy[a] = this.vy[b];
    this.remX[a] = this.remX[b];
    this.remY[a] = this.remY[b];
    this.waterDir[a] = this.waterDir[b];
    this.fireLife[a] = this.fireLife[b];

    this.mat[b] = tm;
    this.colR[b] = tr;
    this.colG[b] = tg;
    this.colB[b] = tb;
    this.vx[b] = tvx;
    this.vy[b] = tvy;
    this.remX[b] = trx;
    this.remY[b] = try_;
    this.waterDir[b] = twd;
    this.fireLife[b] = tfl;

    this.updated[b] = this.tickStamp;
    if (this.mat[a] !== EMPTY) {
      this.updated[a] = this.tickStamp;
    }
  }

  private stepSand(x: number, y: number, i: number): void {
    const W = this.width;
    const H = this.height;
    let cx = x;
    let cy = y;
    let ci = i;

    const belowIdx = cy + 1 < H ? (cy + 1) * W + cx : -1;
    const belowPass = belowIdx !== -1 && this.canPassFor(ci, belowIdx);
    const curVy = this.vy[ci];
    const curVx = this.vx[ci];

    if (!belowPass && curVy === 0 && curVx === 0) {
      if (cy + 1 < H) {
        const firstDir = ((this.tickCount + x + y) & 1) === 0 ? -1 : 1;
        const d1x = cx + firstDir;
        const d2x = cx - firstDir;
        const nextRow = (cy + 1) * W;

        if (d1x >= 0 && d1x < W && this.canPassFor(ci, nextRow + d1x)) {
          this.swapCells(ci, nextRow + d1x);
          return;
        }
        if (d2x >= 0 && d2x < W && this.canPassFor(ci, nextRow + d2x)) {
          this.swapCells(ci, nextRow + d2x);
          return;
        }
      }
      return;
    }

    const inWater = belowPass && belowIdx !== -1 && this.mat[belowIdx] === WATER;
    const gravity = inWater ? 0.06 : 0.19;
    const maxVy = inWater ? 0.85 : 3.4;
    const ny = Math.min(maxVy, curVy + gravity);
    let nx = curVx * (inWater ? 0.78 : 0.965);
    if (Math.abs(nx) < 0.06) nx = 0;

    this.vy[ci] = ny;
    this.vx[ci] = nx;

    const accX = this.remX[ci] + nx;
    const accY = this.remY[ci] + ny;
    const moveX = Math.trunc(accX);
    const moveY = Math.trunc(accY);
    this.remX[ci] = accX - moveX;
    this.remY[ci] = accY - moveY;

    if (moveX !== 0) {
      const sx = moveX > 0 ? 1 : -1;
      const stepsX = Math.abs(moveX);
      for (let k = 0; k < stepsX; k++) {
        const targetX = cx + sx;
        if (targetX < 0 || targetX >= W) {
          this.vx[ci] = -this.vx[ci] * 0.25;
          this.remX[ci] = 0;
          break;
        }
        const nextIdx = cy * W + targetX;
        if (this.canPassFor(ci, nextIdx)) {
          this.swapCells(ci, nextIdx);
          cx = targetX;
          ci = nextIdx;
        } else {
          this.vx[ci] = 0;
          this.remX[ci] = 0;
          break;
        }
      }
    }

    if (moveY < 0) {
      const stepsUp = Math.min(3, Math.abs(moveY));
      for (let k = 0; k < stepsUp; k++) {
        const targetY = cy - 1;
        if (targetY < 0) {
          this.vy[ci] = 0;
          this.remY[ci] = 0;
          break;
        }
        const upIdx = targetY * W + cx;
        if (this.canPassFor(ci, upIdx)) {
          const hitWater = this.mat[upIdx] === WATER;
          this.swapCells(ci, upIdx);
          cy = targetY;
          ci = upIdx;
          if (hitWater) {
            this.vy[ci] *= 0.45;
            this.remY[ci] = 0;
            break;
          }
        } else {
          this.vy[ci] = 0;
          this.remY[ci] = 0;
          break;
        }
      }
    } else {
      const stepsDown = Math.max(1, moveY);
      let impacted = false;
      for (let k = 0; k < stepsDown; k++) {
        const targetY = cy + 1;
        if (targetY >= H) {
          impacted = true;
          break;
        }
        const downIdx = targetY * W + cx;
        if (this.canPassFor(ci, downIdx)) {
          const hitWater = this.mat[downIdx] === WATER;
          this.swapCells(ci, downIdx);
          cy = targetY;
          ci = downIdx;
          if (hitWater) {
            this.vy[ci] = Math.min(this.vy[ci], 0.85);
            break;
          }
        } else {
          const pref = ((this.tickCount + cx + cy) & 1) === 0 ? -1 : 1;
          const d1x = cx + pref;
          const d2x = cx - pref;
          const nextRow = targetY * W;

          if (d1x >= 0 && d1x < W && this.canPassFor(ci, nextRow + d1x)) {
            this.swapCells(ci, nextRow + d1x);
            cx = d1x;
            cy = targetY;
            ci = nextRow + d1x;
            this.vy[ci] *= 0.72;
          } else if (d2x >= 0 && d2x < W && this.canPassFor(ci, nextRow + d2x)) {
            this.swapCells(ci, nextRow + d2x);
            cx = d2x;
            cy = targetY;
            ci = nextRow + d2x;
            this.vy[ci] *= 0.72;
          } else {
            impacted = true;
            break;
          }
        }
      }

      if (impacted) {
        this.vy[ci] = 0;
        this.vx[ci] *= 0.25;
        this.remY[ci] = 0;
        if (Math.abs(this.vx[ci]) < 0.08) this.vx[ci] = 0;
      }
    }
  }

  /**
   * Snow falls slowly in air with low gravity and gentle drift.
   * When touching water below, only the bottom snow pixels in direct contact with water
   * detach and sink slowly through it (slower than in air), never stopping mid-water.
   */
  private stepSnow(x: number, y: number, i: number): void {
    const W = this.width;
    const H = this.height;
    let cx = x;
    let cy = y;
    let ci = i;

    // Handle upward launch arc (e.g. expelled from the top of a hopper) even when snow/solids are below
    if (this.vy[ci] < 0) {
      const ny = this.vy[ci] + 0.025;
      const nx = this.vx[ci] * 0.985;
      this.vy[ci] = ny;
      this.vx[ci] = Math.abs(nx) < 0.03 ? 0 : nx;

      const accX = this.remX[ci] + this.vx[ci];
      const accY = this.remY[ci] + ny;
      const moveX = Math.trunc(accX);
      const moveY = Math.trunc(accY);
      this.remX[ci] = accX - moveX;
      this.remY[ci] = accY - moveY;

      if (moveX !== 0) {
        const sx = moveX > 0 ? 1 : -1;
        const targetX = cx + sx;
        if (targetX >= 0 && targetX < W) {
          const hIdx = cy * W + targetX;
          if (this.canPassFor(ci, hIdx)) {
            this.swapCells(ci, hIdx);
            cx = targetX;
            ci = hIdx;
          } else {
            this.vx[ci] = 0;
            this.remX[ci] = 0;
          }
        } else {
          this.vx[ci] = 0;
          this.remX[ci] = 0;
        }
      }

      if (moveY < 0) {
        const targetY = cy - 1;
        if (targetY >= 0) {
          const uIdx = targetY * W + cx;
          if (this.canPassFor(ci, uIdx)) {
            const hitWater = this.mat[uIdx] === WATER;
            this.swapCells(ci, uIdx);
            if (hitWater) {
              this.vy[uIdx] = 0;
              this.remY[uIdx] = 0;
            }
          } else {
            this.vy[ci] = 0;
            this.remY[ci] = 0;
          }
        } else {
          this.vy[ci] = 0;
          this.remY[ci] = 0;
        }
      }
      return;
    }

    const belowIdx = cy + 1 < H ? (cy + 1) * W + cx : -1;
    const belowMat = belowIdx !== -1 ? this.mat[belowIdx] : BLOCK;
    const belowAllowed = belowIdx !== -1 && this.canPassFor(ci, belowIdx);

    // Case 1: Directly in contact with passable WATER below -> slowly detach and sink through water
    if (belowMat === WATER && belowAllowed) {
      // Smoothly brake on entering water so fast drops don't punch through as a block
      if (this.vy[ci] > 0.21) {
        this.vy[ci] = 0.08 + hash2D(cx, cy, this.seed + 7) * 0.05;
        this.remY[ci] = hash2D(cx, cy, this.seed + 13) * 0.35;
      }

      // Per-grain slight variation keeps bottom pixels peeling off individually, not as a flat brick
      const grainFactor = 0.8 + hash2D(cx, cy, this.seed + 31) * 0.45;
      const ny = Math.min(0.21, this.vy[ci] + 0.008 * grainFactor);
      const flutter = Math.sin(this.tickCount * 0.06 + x * 0.4 + y * 0.25) * 0.08;
      const nx = this.vx[ci] * 0.8 + flutter * 0.2;

      this.vy[ci] = ny;
      this.vx[ci] = nx;

      const accX = this.remX[ci] + nx;
      const accY = this.remY[ci] + ny;
      const moveX = Math.trunc(accX);
      const moveY = Math.trunc(accY);
      this.remX[ci] = accX - moveX;
      this.remY[ci] = accY - moveY;

      // Very gentle horizontal drift through water only when surrounded by passable water
      if (moveX !== 0) {
        const sx = moveX > 0 ? 1 : -1;
        const targetX = cx + sx;
        if (targetX >= 0 && targetX < W) {
          const hIdx = cy * W + targetX;
          if (this.mat[hIdx] === WATER && this.canSwapMove(ci, hIdx)) {
            this.swapCells(ci, hIdx);
            cx = targetX;
            ci = hIdx;
          } else {
            this.remX[ci] = 0;
          }
        } else {
          this.remX[ci] = 0;
        }
      }

      if (moveY > 0 && cy + 1 < H) {
        const downIdx = (cy + 1) * W + cx;
        if (this.canPassFor(ci, downIdx)) {
          this.swapCells(ci, downIdx);
        }
      }
      return;
    }

    // Case 2: Blocked below by SNOW, SAND, BLOCK, non-matching Filter, or floor -> gentle slope tumble only
    if (!(belowMat === EMPTY && belowAllowed)) {
      if (cy + 1 < H) {
        const firstDir = ((this.tickCount + x + y) & 1) === 0 ? -1 : 1;
        const d1x = cx + firstDir;
        const d2x = cx - firstDir;
        const nextRow = (cy + 1) * W;

        // Tumble into empty air diagonally, or slowly peel into diagonal water below
        const checkDiag = (dx: number): boolean => {
          if (dx < 0 || dx >= W) return false;
          const dIdx = nextRow + dx;
          const dm = this.mat[dIdx];
          if (dm === EMPTY && this.canEnterEmpty(SNOW, dIdx)) {
            this.swapCells(ci, dIdx);
            return true;
          }
          if (dm === WATER && this.canSwapMove(ci, dIdx) && ((this.tickCount + x * 5 + y * 3) & 15) === 0) {
            this.vy[ci] = 0.08;
            this.remY[ci] = 0;
            this.swapCells(ci, dIdx);
            return true;
          }
          return false;
        };

        if (((this.tickCount + x * 3 + y) & 3) !== 0) {
          if (checkDiag(d1x) || checkDiag(d2x)) {
            return;
          }
        }
      }
      this.vy[ci] = 0;
      this.vx[ci] = 0;
      this.remX[ci] = 0;
      this.remY[ci] = 0;
      return;
    }

    // Case 3: Falling in EMPTY air — lower gravity than sand and gentle sway
    const ny = Math.min(0.62, this.vy[ci] + 0.025);
    const flutter = Math.sin(this.tickCount * 0.08 + x * 0.35 + y * 0.15) * 0.16;
    const nx = this.vx[ci] * 0.9 + flutter * 0.15;

    this.vy[ci] = ny;
    this.vx[ci] = nx;

    const accX = this.remX[ci] + nx;
    const accY = this.remY[ci] + ny;
    const moveX = Math.trunc(accX);
    const moveY = Math.trunc(accY);
    this.remX[ci] = accX - moveX;
    this.remY[ci] = accY - moveY;

    if (moveX !== 0) {
      const sx = moveX > 0 ? 1 : -1;
      const targetX = cx + sx;
      if (targetX >= 0 && targetX < W && this.canEnterEmpty(SNOW, cy * W + targetX)) {
        this.swapCells(ci, cy * W + targetX);
        cx = targetX;
        ci = cy * W + targetX;
      } else {
        this.remX[ci] = 0;
      }
    }

    if (moveY > 0) {
      const targetY = cy + 1;
      if (targetY < H && this.canEnterEmpty(SNOW, targetY * W + cx)) {
        this.swapCells(ci, targetY * W + cx);
      } else {
        this.vy[ci] = 0;
        this.remY[ci] = 0;
      }
    } else if (moveY < 0 && cy - 1 >= 0 && this.canEnterEmpty(SNOW, (cy - 1) * W + cx)) {
      this.swapCells(ci, (cy - 1) * W + cx);
    }
  }

  /**
   * Water falls gently, slides diagonally down, and levels calmly across basins.
   * Horizontal flow is paced smoothly via `remX` so water never shoots violently sideways
   * off ledges, yet still seeks real drop-offs until the entire pool rests mirror-flat.
   */
  private convertWaterToSteam(idx: number, x: number, y: number): void {
    if (this.mat[idx] !== WATER) return;
    this.addCount(WATER, -1);
    this.addCount(STEAM, 1);
    const c = this.sampleColor(STEAM, x, y);
    this.mat[idx] = STEAM;
    this.colR[idx] = c.r;
    this.colG[idx] = c.g;
    this.colB[idx] = c.b;
    this.vx[idx] = 0;
    this.vy[idx] = -0.15 - Math.random() * 0.1;
    this.remX[idx] = 0;
    this.remY[idx] = 0;
    this.waterDir[idx] = Math.random() < 0.5 ? -1 : 1;
    this.updated[idx] = this.tickStamp;
  }

  private igniteOil(idx: number, _x: number, _y: number, fromLava: boolean): void {
    if (this.mat[idx] !== OIL) return;
    this.addCount(OIL, -1);
    this.addCount(FIRE, 1);
    this.mat[idx] = FIRE;
    const life = fromLava
      ? 48 + Math.floor(Math.random() * 30)
      : 38 + Math.floor(Math.random() * 36);
    this.fireLife[idx] = life;
    this.colR[idx] = 255;
    this.colG[idx] = 210;
    this.colB[idx] = 90;
    this.vx[idx] = (Math.random() - 0.5) * 0.4;
    this.vy[idx] = -0.35 - Math.random() * 0.35;
    this.remX[idx] = 0;
    this.remY[idx] = 0;
    this.waterDir[idx] = Math.random() < 0.5 ? -1 : 1;
    this.updated[idx] = this.tickStamp;
  }

  private reactLavaNeighbors(cx: number, cy: number): boolean {
    const W = this.width;
    const H = this.height;
    let reacted = false;
    const check = (nx: number, ny: number) => {
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) return;
      const ni = ny * W + nx;
      const m = this.mat[ni];
      if (m === WATER) {
        this.convertWaterToSteam(ni, nx, ny);
        reacted = true;
      } else if (m === OIL && Math.random() < 0.08) {
        this.igniteOil(ni, nx, ny, true);
        reacted = true;
      } else if (m === MIX && Math.random() < 0.45) {
        this.explodeMix(ni, nx, ny);
        reacted = true;
      }
    };
    check(cx, cy - 1);
    check(cx, cy + 1);
    check(cx - 1, cy);
    check(cx + 1, cy);
    return reacted;
  }

  private touchesOilIgnition(cx: number, cy: number): 'lava' | 'fire' | null {
    const W = this.width;
    const H = this.height;
    let sawFire = false;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = cy + dy;
      if (ny < 0 || ny >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        if (nx < 0 || nx >= W) continue;
        const m = this.mat[ny * W + nx];
        if (m === LAVA && (dx === 0 || dy === 0)) return 'lava';
        if (m === FIRE) sawFire = true;
      }
    }
    return sawFire ? 'fire' : null;
  }

  private touchesLava(cx: number, cy: number): boolean {
    const W = this.width;
    const H = this.height;
    if (cy > 0 && this.mat[(cy - 1) * W + cx] === LAVA) return true;
    if (cy + 1 < H && this.mat[(cy + 1) * W + cx] === LAVA) return true;
    if (cx > 0 && this.mat[cy * W + cx - 1] === LAVA) return true;
    if (cx + 1 < W && this.mat[cy * W + cx + 1] === LAVA) return true;
    return false;
  }

  private stepWater(x: number, y: number, i: number): void {
    const W = this.width;
    const H = this.height;
    let cx = x;
    let cy = y;
    let ci = i;

    if (this.touchesLava(cx, cy)) {
      this.convertWaterToSteam(ci, cx, cy);
      return;
    }

    const belowFree = cy + 1 < H && this.canEnterEmpty(WATER, (cy + 1) * W + cx);

    if (belowFree) {
      this.remX[ci] = 0;
      const ny = Math.min(2.4, this.vy[ci] + 0.16);
      this.vy[ci] = ny;
      const accY = this.remY[ci] + ny;
      const moveY = Math.max(1, Math.trunc(accY));
      this.remY[ci] = accY - moveY;

      for (let k = 0; k < moveY; k++) {
        const targetY = cy + 1;
        if (targetY >= H) break;
        const downIdx = targetY * W + cx;
        if (this.canEnterEmpty(WATER, downIdx)) {
          this.swapCells(ci, downIdx);
          cy = targetY;
          ci = downIdx;
        } else {
          break;
        }
      }
      return;
    }

    // Water is denser than OIL and MIX: sink gently underneath them so they float cleanly on top
    if (cy + 1 < H) {
      const downIdx = (cy + 1) * W + cx;
      const dm = this.mat[downIdx];
      if ((dm === OIL || dm === MIX) && this.canSwapMove(ci, downIdx)) {
        if (Math.random() < (dm === MIX ? 0.55 : 0.65)) {
          this.swapCells(ci, downIdx);
        }
        return;
      }
    }

    this.vy[ci] = 0;
    this.remY[ci] = 0;

    let pref = this.waterDir[ci];
    if (pref === 0) {
      pref = ((x + y) & 1) === 0 ? -1 : 1;
      this.waterDir[ci] = pref;
    }

    // Try diagonal down calmly first (including sinking diagonally under OIL or MIX)
    if (cy + 1 < H) {
      const d1x = cx + pref;
      const d2x = cx - pref;
      const nextRow = (cy + 1) * W;

      if (
        d1x >= 0 &&
        d1x < W &&
        (this.canEnterEmpty(WATER, nextRow + d1x) ||
          ((this.mat[nextRow + d1x] === OIL || this.mat[nextRow + d1x] === MIX) &&
            this.canSwapMove(ci, nextRow + d1x)))
      ) {
        this.remX[ci] = 0;
        this.swapCells(ci, nextRow + d1x);
        return;
      }
      if (
        d2x >= 0 &&
        d2x < W &&
        (this.canEnterEmpty(WATER, nextRow + d2x) ||
          ((this.mat[nextRow + d2x] === OIL || this.mat[nextRow + d2x] === MIX) &&
            this.canSwapMove(ci, nextRow + d2x)))
      ) {
        this.waterDir[ci] = -pref;
        this.remX[ci] = 0;
        this.swapCells(ci, nextRow + d2x);
        return;
      }
    }

    const rowBase = cy * W;
    const nextRow = (cy + 1) * W;
    const hasDropRow = cy + 1 < H;

    const adjLeftOpen = cx > 0 && this.canEnterEmpty(WATER, rowBase + cx - 1);
    const adjRightOpen = cx < W - 1 && this.canEnterEmpty(WATER, rowBase + cx + 1);
    const buriedUnderWater = cy > 0 && this.mat[(cy - 1) * W + cx] === WATER;
    if (buriedUnderWater && !adjLeftOpen && !adjRightOpen) {
      this.remX[ci] = 0;
      return;
    }

    // Scan one side along row `y` for the nearest real drop-off (passable EMPTY at y AND y+1)
    const scanSide = (dir: number): { dropDist: number; firstEmptyX: number } => {
      let firstEmptyX = -1;
      let sx = cx + dir;
      while (sx >= 0 && sx < W) {
        const sIdx = rowBase + sx;
        const m = this.mat[sIdx];
        const fm = this.filterMask[sIdx];
        if (
          m === BLOCK ||
          m === CONVEYOR ||
          m === SAND ||
          m === SNOW ||
          m === MIX ||
          m === LAVA ||
          m === OIL ||
          m === STEAM ||
          m === FIRE ||
          m === SPARK ||
          (fm !== 0 && fm !== WATER)
        )
          break;

        if (m === EMPTY) {
          if (firstEmptyX === -1) firstEmptyX = sx;
          if (hasDropRow && this.canEnterEmpty(WATER, nextRow + sx)) {
            return { dropDist: Math.abs(sx - cx), firstEmptyX };
          }
        }
        sx += dir;
      }
      return { dropDist: -1, firstEmptyX };
    };

    const leftScan = scanSide(-1);
    const rightScan = scanSide(1);

    let chosenDir = 0;
    let targetEmptyX = -1;

    if (leftScan.dropDist !== -1 && rightScan.dropDist !== -1) {
      if (leftScan.dropDist < rightScan.dropDist) {
        chosenDir = -1;
        targetEmptyX = leftScan.firstEmptyX;
      } else if (rightScan.dropDist < leftScan.dropDist) {
        chosenDir = 1;
        targetEmptyX = rightScan.firstEmptyX;
      } else {
        chosenDir = pref;
        targetEmptyX = pref === -1 ? leftScan.firstEmptyX : rightScan.firstEmptyX;
      }
    } else if (leftScan.dropDist !== -1) {
      chosenDir = -1;
      targetEmptyX = leftScan.firstEmptyX;
    } else if (rightScan.dropDist !== -1) {
      chosenDir = 1;
      targetEmptyX = rightScan.firstEmptyX;
    }

    // Pace horizontal flow gently so it never blasts sideways off ledges
    if (chosenDir !== 0 && targetEmptyX !== -1) {
      this.waterDir[ci] = chosenDir;
      const adjX = cx + chosenDir;

      if (adjX >= 0 && adjX < W && this.canEnterEmpty(WATER, rowBase + adjX)) {
        // Adjacent open air: move at a calm steady horizontal pace (~0.65 px/tick)
        this.remX[ci] += 0.65;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjX);
        }
      } else if (!buriedUnderWater) {
        // Top-surface leveling across contiguous water: gentle slow transfer (~0.25 px/tick)
        this.remX[ci] += 0.25;
        if (this.remX[ci] >= 1) {
          this.remX[ci] = 0;
          this.swapCells(ci, rowBase + targetEmptyX);
        }
      }
      return;
    }

    // Priority 2: Gentle hydrostatic spreading when water is stacked on top on a flat floor
    if (buriedUnderWater) {
      const adjPref = cx + pref;
      const adjOpp = cx - pref;
      if (adjPref >= 0 && adjPref < W && this.canEnterEmpty(WATER, rowBase + adjPref)) {
        this.remX[ci] += 0.5;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjPref);
        }
        return;
      }
      if (adjOpp >= 0 && adjOpp < W && this.canEnterEmpty(WATER, rowBase + adjOpp)) {
        this.waterDir[ci] = -pref;
        this.remX[ci] += 0.5;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjOpp);
        }
        return;
      }
    }

    // Priority 3: Loose top-surface pixels that have not formed a complete level line yet
    // keep gliding calmly horizontally searching for a drop-off or open space.
    if (!buriedUnderWater && (adjLeftOpen || adjRightOpen)) {
      const adjPref = cx + pref;
      const adjOpp = cx - pref;
      const canPref = adjPref >= 0 && adjPref < W && this.canEnterEmpty(WATER, rowBase + adjPref);
      const canOpp = adjOpp >= 0 && adjOpp < W && this.canEnterEmpty(WATER, rowBase + adjOpp);

      if (canPref) {
        this.remX[ci] += 0.35;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjPref);
        }
        return;
      }

      if (canOpp) {
        this.waterDir[ci] = -pref;
        this.remX[ci] += 0.35;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjOpp);
        }
        return;
      }
    }

    this.remX[ci] = 0;
  }

  /**
   * Lava moves like thick water: falls gently, levels calmly but noticeably slower than water,
   * and converts any contacting WATER pixel into STEAM.
   */
  private stepLava(x: number, y: number, i: number): void {
    const W = this.width;
    const H = this.height;
    let cx = x;
    let cy = y;
    let ci = i;

    this.reactLavaNeighbors(cx, cy);

    const belowFree = cy + 1 < H && this.canEnterEmpty(LAVA, (cy + 1) * W + cx);

    if (belowFree) {
      this.remX[ci] = 0;
      const ny = Math.min(1.4, this.vy[ci] + 0.1);
      this.vy[ci] = ny;
      const accY = this.remY[ci] + ny;
      const moveY = Math.trunc(accY);
      this.remY[ci] = accY - moveY;

      for (let k = 0; k < moveY; k++) {
        const targetY = cy + 1;
        if (targetY >= H) break;
        const downIdx = targetY * W + cx;
        if (this.canEnterEmpty(LAVA, downIdx)) {
          this.swapCells(ci, downIdx);
          cy = targetY;
          ci = downIdx;
          this.reactLavaNeighbors(cx, cy);
        } else {
          break;
        }
      }
      return;
    }

    this.vy[ci] = 0;
    this.remY[ci] = 0;

    let pref = this.waterDir[ci];
    if (pref === 0) {
      pref = ((x + y) & 1) === 0 ? -1 : 1;
      this.waterDir[ci] = pref;
    }

    // Thick diagonal slide down
    if (cy + 1 < H) {
      const d1x = cx + pref;
      const d2x = cx - pref;
      const nextRow = (cy + 1) * W;

      if (d1x >= 0 && d1x < W && this.canEnterEmpty(LAVA, nextRow + d1x)) {
        this.remX[ci] += 0.45;
        if (this.remX[ci] >= 1) {
          this.remX[ci] = 0;
          this.swapCells(ci, nextRow + d1x);
          this.reactLavaNeighbors(d1x, cy + 1);
        }
        return;
      }
      if (d2x >= 0 && d2x < W && this.canEnterEmpty(LAVA, nextRow + d2x)) {
        this.waterDir[ci] = -pref;
        this.remX[ci] += 0.45;
        if (this.remX[ci] >= 1) {
          this.remX[ci] = 0;
          this.swapCells(ci, nextRow + d2x);
          this.reactLavaNeighbors(d2x, cy + 1);
        }
        return;
      }
    }

    const rowBase = cy * W;
    const nextRow = (cy + 1) * W;
    const hasDropRow = cy + 1 < H;

    const adjLeftOpen = cx > 0 && this.canEnterEmpty(LAVA, rowBase + cx - 1);
    const adjRightOpen = cx < W - 1 && this.canEnterEmpty(LAVA, rowBase + cx + 1);
    const buriedUnderLava = cy > 0 && this.mat[(cy - 1) * W + cx] === LAVA;
    if (buriedUnderLava && !adjLeftOpen && !adjRightOpen) {
      this.remX[ci] = 0;
      return;
    }

    const scanSide = (dir: number): { dropDist: number; firstEmptyX: number } => {
      let firstEmptyX = -1;
      let sx = cx + dir;
      while (sx >= 0 && sx < W) {
        const sIdx = rowBase + sx;
        const m = this.mat[sIdx];
        const fm = this.filterMask[sIdx];
        if (
          m === BLOCK ||
          m === CONVEYOR ||
          m === SAND ||
          m === SNOW ||
          m === MIX ||
          m === WATER ||
          m === OIL ||
          m === STEAM ||
          m === FIRE ||
          m === SPARK ||
          (fm !== 0 && fm !== LAVA)
        ) {
          break;
        }

        if (m === EMPTY) {
          if (firstEmptyX === -1) firstEmptyX = sx;
          if (hasDropRow && this.canEnterEmpty(LAVA, nextRow + sx)) {
            return { dropDist: Math.abs(sx - cx), firstEmptyX };
          }
        }
        sx += dir;
      }
      return { dropDist: -1, firstEmptyX };
    };

    const leftScan = scanSide(-1);
    const rightScan = scanSide(1);

    let chosenDir = 0;
    let targetEmptyX = -1;

    if (leftScan.dropDist !== -1 && rightScan.dropDist !== -1) {
      if (leftScan.dropDist < rightScan.dropDist) {
        chosenDir = -1;
        targetEmptyX = leftScan.firstEmptyX;
      } else if (rightScan.dropDist < leftScan.dropDist) {
        chosenDir = 1;
        targetEmptyX = rightScan.firstEmptyX;
      } else {
        chosenDir = pref;
        targetEmptyX = pref === -1 ? leftScan.firstEmptyX : rightScan.firstEmptyX;
      }
    } else if (leftScan.dropDist !== -1) {
      chosenDir = -1;
      targetEmptyX = leftScan.firstEmptyX;
    } else if (rightScan.dropDist !== -1) {
      chosenDir = 1;
      targetEmptyX = rightScan.firstEmptyX;
    }

    if (chosenDir !== 0 && targetEmptyX !== -1) {
      this.waterDir[ci] = chosenDir;
      const adjX = cx + chosenDir;

      if (adjX >= 0 && adjX < W && this.canEnterEmpty(LAVA, rowBase + adjX)) {
        // Slower than water (~0.28 vs 0.65 px/tick) because lava is viscous
        this.remX[ci] += 0.28;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjX);
          this.reactLavaNeighbors(adjX, cy);
        }
      } else if (!buriedUnderLava) {
        // Thick surface leveling transfer (~0.12 vs 0.25 px/tick)
        this.remX[ci] += 0.12;
        if (this.remX[ci] >= 1) {
          this.remX[ci] = 0;
          this.swapCells(ci, rowBase + targetEmptyX);
          this.reactLavaNeighbors(targetEmptyX, cy);
        }
      }
      return;
    }

    if (buriedUnderLava) {
      const adjPref = cx + pref;
      const adjOpp = cx - pref;
      if (adjPref >= 0 && adjPref < W && this.canEnterEmpty(LAVA, rowBase + adjPref)) {
        this.remX[ci] += 0.22;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjPref);
          this.reactLavaNeighbors(adjPref, cy);
        }
        return;
      }
      if (adjOpp >= 0 && adjOpp < W && this.canEnterEmpty(LAVA, rowBase + adjOpp)) {
        this.waterDir[ci] = -pref;
        this.remX[ci] += 0.22;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjOpp);
          this.reactLavaNeighbors(adjOpp, cy);
        }
        return;
      }
    }

    if (!buriedUnderLava && (adjLeftOpen || adjRightOpen)) {
      const adjPref = cx + pref;
      const adjOpp = cx - pref;
      const canPref = adjPref >= 0 && adjPref < W && this.canEnterEmpty(LAVA, rowBase + adjPref);
      const canOpp = adjOpp >= 0 && adjOpp < W && this.canEnterEmpty(LAVA, rowBase + adjOpp);

      if (canPref) {
        this.remX[ci] += 0.16;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjPref);
          this.reactLavaNeighbors(adjPref, cy);
        }
        return;
      }

      if (canOpp) {
        this.waterDir[ci] = -pref;
        this.remX[ci] += 0.16;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjOpp);
          this.reactLavaNeighbors(adjOpp, cy);
        }
        return;
      }
    }

    this.remX[ci] = 0;
  }

  /**
   * Oil moves smoothly like water (slightly thicker), floats cleanly on top of WATER,
   * and ignites in a chain reaction into volatile rising FIRE particles on contact with LAVA or FIRE.
   */
  private stepOil(x: number, y: number, i: number): void {
    const W = this.width;
    const H = this.height;
    let cx = x;
    let cy = y;
    let ci = i;

    const ign = this.touchesOilIgnition(cx, cy);
    if (ign === 'lava' && Math.random() < 0.06) {
      this.igniteOil(ci, cx, cy, true);
      return;
    }

    const belowFree = cy + 1 < H && this.canEnterEmpty(OIL, (cy + 1) * W + cx);
    if (belowFree) {
      this.remX[ci] = 0;
      const ny = Math.min(2.0, this.vy[ci] + 0.14);
      this.vy[ci] = ny;
      const accY = this.remY[ci] + ny;
      const moveY = Math.max(1, Math.trunc(accY));
      this.remY[ci] = accY - moveY;

      for (let k = 0; k < moveY; k++) {
        const targetY = cy + 1;
        if (targetY >= H) break;
        const downIdx = targetY * W + cx;
        if (this.canEnterEmpty(OIL, downIdx)) {
          this.swapCells(ci, downIdx);
          cy = targetY;
          ci = downIdx;
          const midIgn = this.touchesOilIgnition(cx, cy);
          if (midIgn === 'lava' && Math.random() < 0.06) {
            this.igniteOil(ci, cx, cy, true);
            return;
          }
        } else {
          break;
        }
      }
      return;
    }

    this.vy[ci] = 0;
    this.remY[ci] = 0;

    let pref = this.waterDir[ci];
    if (pref === 0) {
      pref = ((x + y) & 1) === 0 ? -1 : 1;
      this.waterDir[ci] = pref;
    }

    if (cy + 1 < H) {
      const d1x = cx + pref;
      const d2x = cx - pref;
      const nextRow = (cy + 1) * W;

      if (d1x >= 0 && d1x < W && this.canEnterEmpty(OIL, nextRow + d1x)) {
        this.remX[ci] = 0;
        this.swapCells(ci, nextRow + d1x);
        return;
      }
      if (d2x >= 0 && d2x < W && this.canEnterEmpty(OIL, nextRow + d2x)) {
        this.waterDir[ci] = -pref;
        this.remX[ci] = 0;
        this.swapCells(ci, nextRow + d2x);
        return;
      }
    }

    const rowBase = cy * W;
    const nextRow = (cy + 1) * W;
    const hasDropRow = cy + 1 < H;

    const adjLeftOpen = cx > 0 && this.canEnterEmpty(OIL, rowBase + cx - 1);
    const adjRightOpen = cx < W - 1 && this.canEnterEmpty(OIL, rowBase + cx + 1);
    const buriedUnderOil = cy > 0 && this.mat[(cy - 1) * W + cx] === OIL;
    if (buriedUnderOil && !adjLeftOpen && !adjRightOpen) {
      this.remX[ci] = 0;
      return;
    }

    const scanSide = (dir: number): { dropDist: number; firstEmptyX: number } => {
      let firstEmptyX = -1;
      let sx = cx + dir;
      while (sx >= 0 && sx < W) {
        const sIdx = rowBase + sx;
        const m = this.mat[sIdx];
        const fm = this.filterMask[sIdx];
        if (
          m === BLOCK ||
          m === CONVEYOR ||
          m === SAND ||
          m === SNOW ||
          m === MIX ||
          m === WATER ||
          m === LAVA ||
          m === STEAM ||
          m === FIRE ||
          m === SPARK ||
          (fm !== 0 && fm !== OIL)
        ) {
          break;
        }

        if (m === EMPTY) {
          if (firstEmptyX === -1) firstEmptyX = sx;
          if (hasDropRow && this.canEnterEmpty(OIL, nextRow + sx)) {
            return { dropDist: Math.abs(sx - cx), firstEmptyX };
          }
        }
        sx += dir;
      }
      return { dropDist: -1, firstEmptyX };
    };

    const leftScan = scanSide(-1);
    const rightScan = scanSide(1);

    let chosenDir = 0;
    let targetEmptyX = -1;

    if (leftScan.dropDist !== -1 && rightScan.dropDist !== -1) {
      if (leftScan.dropDist < rightScan.dropDist) {
        chosenDir = -1;
        targetEmptyX = leftScan.firstEmptyX;
      } else if (rightScan.dropDist < leftScan.dropDist) {
        chosenDir = 1;
        targetEmptyX = rightScan.firstEmptyX;
      } else {
        chosenDir = pref;
        targetEmptyX = pref === -1 ? leftScan.firstEmptyX : rightScan.firstEmptyX;
      }
    } else if (leftScan.dropDist !== -1) {
      chosenDir = -1;
      targetEmptyX = leftScan.firstEmptyX;
    } else if (rightScan.dropDist !== -1) {
      chosenDir = 1;
      targetEmptyX = rightScan.firstEmptyX;
    }

    if (chosenDir !== 0 && targetEmptyX !== -1) {
      this.waterDir[ci] = chosenDir;
      const adjX = cx + chosenDir;

      if (adjX >= 0 && adjX < W && this.canEnterEmpty(OIL, rowBase + adjX)) {
        this.remX[ci] += 0.52;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjX);
        }
      } else if (!buriedUnderOil) {
        this.remX[ci] += 0.2;
        if (this.remX[ci] >= 1) {
          this.remX[ci] = 0;
          this.swapCells(ci, rowBase + targetEmptyX);
        }
      }
      return;
    }

    if (buriedUnderOil) {
      const adjPref = cx + pref;
      const adjOpp = cx - pref;
      if (adjPref >= 0 && adjPref < W && this.canEnterEmpty(OIL, rowBase + adjPref)) {
        this.remX[ci] += 0.4;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjPref);
        }
        return;
      }
      if (adjOpp >= 0 && adjOpp < W && this.canEnterEmpty(OIL, rowBase + adjOpp)) {
        this.waterDir[ci] = -pref;
        this.remX[ci] += 0.4;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjOpp);
        }
        return;
      }
    }

    if (!buriedUnderOil && (adjLeftOpen || adjRightOpen)) {
      const adjPref = cx + pref;
      const adjOpp = cx - pref;
      const canPref = adjPref >= 0 && adjPref < W && this.canEnterEmpty(OIL, rowBase + adjPref);
      const canOpp = adjOpp >= 0 && adjOpp < W && this.canEnterEmpty(OIL, rowBase + adjOpp);

      if (canPref) {
        this.remX[ci] += 0.28;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjPref);
        }
        return;
      }
      if (canOpp) {
        this.waterDir[ci] = -pref;
        this.remX[ci] += 0.28;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjOpp);
        }
        return;
      }
    }

    this.remX[ci] = 0;
  }

  /**
   * Turns a MIX grain into a bright colorful SPARK and bursts 2–3 extra colored sparks
   * outward into adjacent empty/steam cells (mini firework pop on contact with LAVA).
   */
  private explodeMix(idx: number, x: number, y: number): void {
    if (this.mat[idx] !== MIX) return;
    const W = this.width;
    const H = this.height;
    const baseStop = MIX_PALETTE[Math.floor(Math.random() * MIX_PALETTE.length)];
    const origR = this.colR[idx];
    const origG = this.colG[idx];
    const origB = this.colB[idx];

    this.addCount(MIX, -1);
    this.addCount(SPARK, 1);
    this.mat[idx] = SPARK;
    this.colR[idx] = clampByte(Math.max(origR, baseStop.r));
    this.colG[idx] = clampByte(Math.max(origG, baseStop.g));
    this.colB[idx] = clampByte(Math.max(origB, baseStop.b));
    this.fireLife[idx] = 36 + Math.floor(Math.random() * 28);

    const baseAngle = Math.random() * Math.PI * 2;
    const baseSpd = 0.75 + Math.random() * 1.15;
    // Bias slightly upward relative to current gravity so bursts blossom open
    this.vx[idx] = Math.cos(baseAngle) * baseSpd - this.gravX * 0.65;
    this.vy[idx] = Math.sin(baseAngle) * baseSpd - this.gravY * 0.65;
    this.remX[idx] = 0;
    this.remY[idx] = 0;
    this.updated[idx] = this.tickStamp;

    // Emit up to 3 extra colorful burst particles into nearby open cells
    const offsets: ReadonlyArray<readonly [number, number]> = [
      [0, -1],
      [1, -1],
      [-1, -1],
      [1, 0],
      [-1, 0],
      [0, 1],
      [1, 1],
      [-1, 1],
    ];
    let spawned = 0;
    const startOff = Math.floor(Math.random() * offsets.length);
    for (let k = 0; k < offsets.length && spawned < 3; k++) {
      const [ox, oy] = offsets[(startOff + k) % offsets.length];
      const nx = x + ox;
      const ny = y + oy;
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
      const ni = ny * W + nx;
      const nm = this.mat[ni];
      if (nm !== EMPTY && nm !== STEAM) continue;
      if (this.filterMask[ni] !== 0) continue;

      if (nm === STEAM) this.addCount(STEAM, -1);
      this.addCount(SPARK, 1);
      const sp = MIX_PALETTE[Math.floor(Math.random() * MIX_PALETTE.length)];
      this.mat[ni] = SPARK;
      this.colR[ni] = sp.r;
      this.colG[ni] = sp.g;
      this.colB[ni] = sp.b;
      this.fireLife[ni] = 24 + Math.floor(Math.random() * 28);
      const ang = Math.atan2(oy, ox) + (Math.random() - 0.5) * 0.7;
      const spd = 0.8 + Math.random() * 1.35;
      this.vx[ni] = Math.cos(ang) * spd - this.gravX * 0.45;
      this.vy[ni] = Math.sin(ang) * spd - this.gravY * 0.45;
      this.remX[ni] = 0;
      this.remY[ni] = 0;
      this.updated[ni] = this.tickStamp;
      spawned += 1;
    }
  }

  private touchesMixIgnition(cx: number, cy: number): boolean {
    const W = this.width;
    const H = this.height;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = cy + dy;
      if (ny < 0 || ny >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        if (nx < 0 || nx >= W) continue;
        const m = this.mat[ny * W + nx];
        if (m === LAVA && (dx === 0 || dy === 0)) return true;
        if ((m === FIRE || m === SPARK) && Math.random() < 0.08) return true;
      }
    }
    return false;
  }

  /**
   * MIX solid: drifts down slower than snow with graceful iridescent sway,
   * floats on top of WATER (rising if submerged), and explodes into colorful SPARK bursts on LAVA.
   */
  private stepMix(x: number, y: number, i: number): void {
    const W = this.width;
    const H = this.height;
    let cx = x;
    let cy = y;
    let ci = i;

    if (this.touchesMixIgnition(cx, cy)) {
      this.explodeMix(ci, cx, cy);
      return;
    }

    // Handle upward launch arc (e.g. expelled from a hopper)
    if (this.vy[ci] < 0) {
      const ny = this.vy[ci] + 0.015;
      const nx = this.vx[ci] * 0.985;
      this.vy[ci] = ny;
      this.vx[ci] = Math.abs(nx) < 0.03 ? 0 : nx;
      const accX = this.remX[ci] + this.vx[ci];
      const accY = this.remY[ci] + ny;
      const moveX = Math.trunc(accX);
      const moveY = Math.trunc(accY);
      this.remX[ci] = accX - moveX;
      this.remY[ci] = accY - moveY;

      if (moveX !== 0) {
        const tx = cx + (moveX > 0 ? 1 : -1);
        if (tx >= 0 && tx < W && this.canEnterEmpty(MIX, cy * W + tx)) {
          this.swapCells(ci, cy * W + tx);
          cx = tx;
          ci = cy * W + tx;
        } else {
          this.vx[ci] = 0;
          this.remX[ci] = 0;
        }
      }
      if (moveY < 0 && cy > 0) {
        const uIdx = (cy - 1) * W + cx;
        if (this.canEnterEmpty(MIX, uIdx) || (this.mat[uIdx] === WATER && this.canSwapMove(ci, uIdx))) {
          this.swapCells(ci, uIdx);
        } else {
          this.vy[ci] = 0;
          this.remY[ci] = 0;
        }
      }
      return;
    }

    // Buoyancy: if submerged under WATER, gently float upward so MIX rests on the water surface
    if (cy > 0) {
      const upIdx = (cy - 1) * W + cx;
      if (this.mat[upIdx] === WATER && this.canSwapMove(ci, upIdx)) {
        if (((this.tickCount + x * 3 + y) & 3) !== 0) {
          this.vy[ci] = 0;
          this.remY[ci] = 0;
          this.swapCells(ci, upIdx);
          return;
        }
      }
    }

    const belowIdx = cy + 1 < H ? (cy + 1) * W + cx : -1;
    const belowMat = belowIdx !== -1 ? this.mat[belowIdx] : BLOCK;
    const belowEmpty = belowIdx !== -1 && this.canEnterEmpty(MIX, belowIdx);

    // Resting on WATER: float softly and slide gently into adjacent open surface cells
    if (belowMat === WATER) {
      this.vy[ci] = 0;
      this.remY[ci] = 0;
      if (Math.random() < 0.09) {
        const dir = ((this.tickCount + x + y) & 1) === 0 ? -1 : 1;
        for (let k = 0; k < 2; k++) {
          const sx = cx + (k === 0 ? dir : -dir);
          if (sx < 0 || sx >= W) continue;
          const sIdx = cy * W + sx;
          if (this.canEnterEmpty(MIX, sIdx)) {
            this.swapCells(ci, sIdx);
            return;
          }
        }
      }
      return;
    }

    // Blocked below: gentle crystalline tumble down slopes
    if (!belowEmpty) {
      if (cy + 1 < H && ((this.tickCount + x * 3 + y) & 3) === 0) {
        const firstDir = ((this.tickCount + x + y) & 1) === 0 ? -1 : 1;
        const nextRow = (cy + 1) * W;
        for (let k = 0; k < 2; k++) {
          const dx = cx + (k === 0 ? firstDir : -firstDir);
          if (dx < 0 || dx >= W) continue;
          const dIdx = nextRow + dx;
          if (this.canEnterEmpty(MIX, dIdx)) {
            this.swapCells(ci, dIdx);
            return;
          }
        }
      }
      this.vy[ci] = 0;
      this.vx[ci] = 0;
      this.remX[ci] = 0;
      this.remY[ci] = 0;
      return;
    }

    // Falling in empty air — slower and floatier than snow
    const ny = Math.min(0.3, this.vy[ci] + 0.011);
    const flutter = Math.sin(this.tickCount * 0.055 + x * 0.3 + y * 0.2) * 0.26;
    const nx = this.vx[ci] * 0.88 + flutter * 0.16;

    this.vy[ci] = ny;
    this.vx[ci] = nx;

    const accX = this.remX[ci] + nx;
    const accY = this.remY[ci] + ny;
    const moveX = Math.trunc(accX);
    const moveY = Math.trunc(accY);
    this.remX[ci] = accX - moveX;
    this.remY[ci] = accY - moveY;

    if (moveX !== 0) {
      const tx = cx + (moveX > 0 ? 1 : -1);
      if (tx >= 0 && tx < W && this.canEnterEmpty(MIX, cy * W + tx)) {
        this.swapCells(ci, cy * W + tx);
        cx = tx;
        ci = cy * W + tx;
      } else {
        this.remX[ci] = 0;
      }
    }

    if (moveY > 0 && cy + 1 < H && this.canEnterEmpty(MIX, (cy + 1) * W + cx)) {
      this.swapCells(ci, (cy + 1) * W + cx);
    }
  }

  private stepMixTilted(x: number, y: number, i: number): void {
    const W = this.width;
    const H = this.height;

    if (this.touchesMixIgnition(x, y)) {
      this.explodeMix(i, x, y);
      return;
    }

    // Buoyancy opposite gravity when submerged in WATER
    const [upDx, upDy] = this.gravUpDirs[0];
    const ux = x + upDx;
    const uy = y + upDy;
    if (ux >= 0 && ux < W && uy >= 0 && uy < H) {
      const uIdx = uy * W + ux;
      if (this.mat[uIdx] === WATER && this.canSwapMove(i, uIdx) && ((this.tickCount + x * 3 + y) & 3) !== 0) {
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.remX[i] = 0;
        this.remY[i] = 0;
        this.swapCells(i, uIdx);
        return;
      }
    }

    const dirs = this.pickDownhillNeighbors(this.gravDownDirs, ((this.tickCount + x + y) & 1) === 0 ? -1 : 1);
    const [pDx, pDy] = dirs[0];
    const px = x + pDx;
    const py = y + pDy;
    const pIdx = px >= 0 && px < W && py >= 0 && py < H ? py * W + px : -1;
    const primaryEmpty = pIdx !== -1 && this.canEnterEmpty(MIX, pIdx);

    if (pIdx !== -1 && this.mat[pIdx] === WATER) {
      this.vx[i] = 0;
      this.vy[i] = 0;
      this.remX[i] = 0;
      this.remY[i] = 0;
      return;
    }

    const accel = 0.011;
    const maxSpeed = 0.3;
    const flutter = Math.sin(this.tickCount * 0.055 + x * 0.3 + y * 0.2) * 0.24;

    let nvx = this.vx[i] * 0.88 + this.gravX * accel + this.gravTanX * flutter * 0.16;
    let nvy = this.vy[i] * 0.88 + this.gravY * accel + this.gravTanY * flutter * 0.16;
    const speed = Math.hypot(nvx, nvy);
    if (speed > maxSpeed) {
      const s = maxSpeed / speed;
      nvx *= s;
      nvy *= s;
    }
    this.vx[i] = nvx;
    this.vy[i] = nvy;

    const res = this.advanceAlongVector(x, y, i, (_src, dst) => this.canEnterEmpty(MIX, dst));
    if (res.moved || (primaryEmpty && !res.blocked)) return;

    if (((this.tickCount + x * 3 + y) & 3) === 0) {
      for (let k = 1; k < Math.min(3, dirs.length); k++) {
        const [dx, dy] = dirs[k];
        const nx = res.cx + dx;
        const ny = res.cy + dy;
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        const ni = ny * W + nx;
        if (this.canEnterEmpty(MIX, ni)) {
          this.swapCells(res.ci, ni);
          return;
        }
      }
    }

    if (!primaryEmpty) {
      this.vx[res.ci] = 0;
      this.vy[res.ci] = 0;
      this.remX[res.ci] = 0;
      this.remY[res.ci] = 0;
    }
  }

  /**
   * Colorful firework spark released when MIX burns in contact with LAVA.
   * Arcs outward with gentle gravity and drag, propagates chain bursts to nearby MIX,
   * extinguishes on WATER, and fades cleanly away.
   */
  private stepSpark(x: number, y: number, i: number, useTilted: boolean): void {
    const W = this.width;
    const H = this.height;
    let cx = x;
    let cy = y;
    let ci = i;

    let touchedWater = false;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = cy + dy;
      if (ny < 0 || ny >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        if (nx < 0 || nx >= W) continue;
        const ni = ny * W + nx;
        const m = this.mat[ni];
        if (m === MIX && Math.random() < (dx === 0 || dy === 0 ? 0.14 : 0.05)) {
          this.explodeMix(ni, nx, ny);
        } else if (m === WATER && (dx === 0 || dy === 0)) {
          touchedWater = true;
        }
      }
    }

    if (touchedWater) {
      this.addCount(SPARK, -1);
      this.fireLife[ci] = 0;
      this.vx[ci] = 0;
      this.vy[ci] = 0;
      this.remX[ci] = 0;
      this.remY[ci] = 0;
      if (Math.random() < 0.25) {
        const c = this.sampleColor(STEAM, cx, cy);
        this.mat[ci] = STEAM;
        this.colR[ci] = c.r;
        this.colG[ci] = c.g;
        this.colB[ci] = c.b;
        this.vy[ci] = -0.16;
        this.addCount(STEAM, 1);
      } else {
        this.mat[ci] = EMPTY;
      }
      return;
    }

    const nextLife = this.fireLife[ci] - 1;
    if (nextLife <= 0) {
      this.addCount(SPARK, -1);
      this.mat[ci] = EMPTY;
      this.fireLife[ci] = 0;
      this.vx[ci] = 0;
      this.vy[ci] = 0;
      this.remX[ci] = 0;
      this.remY[ci] = 0;
      return;
    }
    this.fireLife[ci] = nextLife;

    const gx = useTilted ? this.gravX : 0;
    const gy = useTilted ? this.gravY : 1;
    const nvx = this.vx[ci] * 0.96 + gx * 0.028;
    const nvy = this.vy[ci] * 0.96 + gy * 0.028;
    this.vx[ci] = nvx;
    this.vy[ci] = nvy;

    const accX = this.remX[ci] + nvx;
    const accY = this.remY[ci] + nvy;
    let mx = Math.trunc(accX);
    let my = Math.trunc(accY);
    this.remX[ci] = accX - mx;
    this.remY[ci] = accY - my;

    const steps = Math.max(Math.abs(mx), Math.abs(my));
    for (let s = 0; s < steps; s++) {
      const sx = mx === 0 ? 0 : mx > 0 ? 1 : -1;
      const sy = my === 0 ? 0 : my > 0 ? 1 : -1;
      const nx = cx + sx;
      const ny = cy + sy;
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) {
        this.vx[ci] *= -0.35;
        this.vy[ci] *= -0.35;
        break;
      }
      const ni = ny * W + nx;
      const dm = this.mat[ni];
      if (dm === EMPTY || dm === STEAM) {
        this.swapCells(ci, ni);
        cx = nx;
        cy = ny;
        ci = ni;
        mx -= sx;
        my -= sy;
      } else {
        this.vx[ci] *= -0.25;
        this.vy[ci] *= -0.25;
        break;
      }
    }
  }

  /**
   * Volatile rising flame particle: propagates chain-reaction ignition to neighboring OIL,
   * drifts upward opposite gravity with lively flickering turbulence, extinguishes on WATER,
   * and disappears when its lifetime expires.
   */
  private stepFire(x: number, y: number, i: number, useTilted: boolean): void {
    const W = this.width;
    const H = this.height;
    let cx = x;
    let cy = y;
    let ci = i;

    // Slow chain-reaction ignition of adjacent OIL & check WATER extinguishing
    let touchedWater = false;
    let touchedOil = false;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = cy + dy;
      if (ny < 0 || ny >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        if (nx < 0 || nx >= W) continue;
        const ni = ny * W + nx;
        const m = this.mat[ni];
        if (m === OIL) {
          touchedOil = true;
          if (Math.random() < (dx === 0 || dy === 0 ? 0.038 : 0.012)) {
            this.igniteOil(ni, nx, ny, false);
          }
        } else if (m === WATER && (dx === 0 || dy === 0)) {
          touchedWater = true;
        }
      }
    }

    if (touchedWater) {
      this.addCount(FIRE, -1);
      this.fireLife[ci] = 0;
      this.vx[ci] = 0;
      this.vy[ci] = 0;
      this.remX[ci] = 0;
      this.remY[ci] = 0;
      if (Math.random() < 0.35) {
        const c = this.sampleColor(STEAM, cx, cy);
        this.mat[ci] = STEAM;
        this.colR[ci] = c.r;
        this.colG[ci] = c.g;
        this.colB[ci] = c.b;
        this.vy[ci] = -0.18;
        this.addCount(STEAM, 1);
      } else {
        this.mat[ci] = EMPTY;
      }
      return;
    }

    const lifeDecay = Math.random() < 0.18 ? 2 : 1;
    const nextLife = this.fireLife[ci] - lifeDecay;
    if (nextLife <= 0) {
      this.addCount(FIRE, -1);
      this.mat[ci] = EMPTY;
      this.fireLife[ci] = 0;
      this.vx[ci] = 0;
      this.vy[ci] = 0;
      this.remX[ci] = 0;
      this.remY[ci] = 0;
      return;
    }
    this.fireLife[ci] = nextLife;

    // Cling briefly to the oil surface while hot so slow flames hug and steadily consume thin slicks
    if (touchedOil && nextLife > 24 && Math.random() < 0.65) {
      return;
    }

    const canFirePass = (dstIdx: number): boolean => {
      const dm = this.mat[dstIdx];
      return dm === EMPTY || dm === STEAM;
    };

    const riseX = useTilted ? -this.gravX : 0;
    const riseY = useTilted ? -this.gravY : -1;
    const tanX = useTilted ? this.gravTanX : 1;
    const tanY = useTilted ? this.gravTanY : 0;

    // Gentle turbulent flicker sway while rising
    if (Math.random() < 0.55) {
      this.waterDir[ci] = Math.random() < 0.5 ? -1 : 1;
    }
    const sway = (this.waterDir[ci] || 1) * (Math.random() < 0.45 ? 1 : 0);

    const stepX = Math.round(riseX + tanX * sway * 0.8);
    const stepY = Math.round(riseY + tanY * sway * 0.8);

    const candidates: Array<[number, number]> = [];
    if (stepX !== 0 || stepY !== 0) candidates.push([cx + stepX, cy + stepY]);
    const pureRx = Math.round(riseX);
    const pureRy = Math.round(riseY);
    if (pureRx !== 0 || pureRy !== 0) candidates.push([cx + pureRx, cy + pureRy]);
    if (sway !== 0) {
      candidates.push([cx + Math.round(tanX * sway), cy + Math.round(tanY * sway)]);
    }

    for (let k = 0; k < candidates.length; k++) {
      const [nx, ny] = candidates[k];
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
      const ni = ny * W + nx;
      if (canFirePass(ni) && this.canSwapMove(ci, ni)) {
        this.swapCells(ci, ni);
        return;
      }
    }
  }

  private touchesSnow(cx: number, cy: number): boolean {
    const W = this.width;
    const H = this.height;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = cy + dy;
      if (ny < 0 || ny >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        if (nx < 0 || nx >= W) continue;
        if (this.mat[ny * W + nx] === SNOW) return true;
      }
    }
    return false;
  }

  private condenseSteamToWater(idx: number, x: number, y: number): void {
    if (this.mat[idx] !== STEAM) return;
    this.addCount(STEAM, -1);
    this.addCount(WATER, 1);
    const c = this.sampleColor(WATER, x, y);
    this.mat[idx] = WATER;
    this.colR[idx] = c.r;
    this.colG[idx] = c.g;
    this.colB[idx] = c.b;
    this.vx[idx] = 0;
    this.vy[idx] = 0.08;
    this.remX[idx] = 0;
    this.remY[idx] = 0;
    this.waterDir[idx] = Math.random() < 0.5 ? -1 : 1;
    this.updated[idx] = this.tickStamp;
  }

  /**
   * Steam always rises slowly, works its way up through sand and snow (and water),
   * and levels calmly along ceilings and undersides of barriers.
   * Run in a dedicated top-to-bottom pass so rising gas never teleports in a single frame.
   */
  private stepSteam(x: number, y: number, i: number): void {
    const W = this.width;
    const H = this.height;
    let cx = x;
    let cy = y;
    let ci = i;

    if (this.touchesSnow(cx, cy) && Math.random() < 0.28) {
      this.condenseSteamToWater(ci, cx, cy);
      return;
    }

    let pref = this.waterDir[ci];
    if (pref === 0) {
      pref = ((x + y) & 1) === 0 ? -1 : 1;
      this.waterDir[ci] = pref;
    }

    // 1. Try rising straight up (through empty air, sand, snow, or water)
    if (cy > 0) {
      const upIdx = (cy - 1) * W + cx;
      if (this.canSteamPass(ci, upIdx)) {
        const dstMat = this.mat[upIdx];
        const riseRate = dstMat === EMPTY ? 0.34 : 0.18;
        this.remY[ci] += riseRate;
        if (this.remY[ci] >= 1) {
          this.remY[ci] -= 1;
          // Gentle slight sideways drift when pushing through solids or rising in open air
          if (((this.tickCount + x * 3 + y * 7) & 3) === 0) {
            const driftX = cx + pref;
            const diagUp = driftX >= 0 && driftX < W ? (cy - 1) * W + driftX : -1;
            if (diagUp !== -1 && this.mat[diagUp] === EMPTY && dstMat === EMPTY && this.canSteamPass(ci, diagUp)) {
              this.swapCells(ci, diagUp);
              return;
            }
          }
          this.swapCells(ci, upIdx);
          return;
        }
        return;
      }
    }

    // 2. Try diagonal upward around obstacles
    if (cy > 0) {
      const prevRow = (cy - 1) * W;
      const d1x = cx + pref;
      const d2x = cx - pref;
      const canD1 = d1x >= 0 && d1x < W && this.canSteamPass(ci, prevRow + d1x);
      const canD2 = d2x >= 0 && d2x < W && this.canSteamPass(ci, prevRow + d2x);

      if (canD1 || canD2) {
        this.remY[ci] += 0.28;
        if (this.remY[ci] >= 1) {
          this.remY[ci] = 0;
          if (canD1) {
            this.swapCells(ci, prevRow + d1x);
          } else {
            this.waterDir[ci] = -pref;
            this.swapCells(ci, prevRow + d2x);
          }
        }
        return;
      }
    }

    this.remY[ci] = 0;

    // 3. Level calmly horizontally along the ceiling / underside of a barrier
    const rowBase = cy * W;
    const prevRow = (cy - 1) * W;
    const hasRiseRow = cy > 0;

    const adjLeftOpen = cx > 0 && this.canEnterEmpty(STEAM, rowBase + cx - 1);
    const adjRightOpen = cx < W - 1 && this.canEnterEmpty(STEAM, rowBase + cx + 1);
    const pressedUnderSteam = cy + 1 < H && this.mat[(cy + 1) * W + cx] === STEAM;

    if (pressedUnderSteam && !adjLeftOpen && !adjRightOpen) {
      this.remX[ci] = 0;
      return;
    }

    const scanSide = (dir: number): { gapDist: number; firstEmptyX: number } => {
      let firstEmptyX = -1;
      let sx = cx + dir;
      while (sx >= 0 && sx < W) {
        const sIdx = rowBase + sx;
        const m = this.mat[sIdx];
        const fm = this.filterMask[sIdx];
        if (
          m === BLOCK ||
          m === CONVEYOR ||
          m === WATER ||
          m === LAVA ||
          (fm !== 0 && fm !== STEAM)
        ) {
          break;
        }

        if (m === EMPTY) {
          if (firstEmptyX === -1) firstEmptyX = sx;
          if (hasRiseRow && this.canSteamPass(ci, prevRow + sx)) {
            return { gapDist: Math.abs(sx - cx), firstEmptyX };
          }
        }
        sx += dir;
      }
      return { gapDist: -1, firstEmptyX };
    };

    const leftScan = scanSide(-1);
    const rightScan = scanSide(1);

    let chosenDir = 0;
    let targetEmptyX = -1;

    if (leftScan.gapDist !== -1 && rightScan.gapDist !== -1) {
      if (leftScan.gapDist < rightScan.gapDist) {
        chosenDir = -1;
        targetEmptyX = leftScan.firstEmptyX;
      } else if (rightScan.gapDist < leftScan.gapDist) {
        chosenDir = 1;
        targetEmptyX = rightScan.firstEmptyX;
      } else {
        chosenDir = pref;
        targetEmptyX = pref === -1 ? leftScan.firstEmptyX : rightScan.firstEmptyX;
      }
    } else if (leftScan.gapDist !== -1) {
      chosenDir = -1;
      targetEmptyX = leftScan.firstEmptyX;
    } else if (rightScan.gapDist !== -1) {
      chosenDir = 1;
      targetEmptyX = rightScan.firstEmptyX;
    }

    if (chosenDir !== 0 && targetEmptyX !== -1) {
      this.waterDir[ci] = chosenDir;
      const adjX = cx + chosenDir;

      if (adjX >= 0 && adjX < W && this.canEnterEmpty(STEAM, rowBase + adjX)) {
        this.remX[ci] += 0.4;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjX);
        }
      } else if (!pressedUnderSteam) {
        this.remX[ci] += 0.2;
        if (this.remX[ci] >= 1) {
          this.remX[ci] = 0;
          this.swapCells(ci, rowBase + targetEmptyX);
        }
      }
      return;
    }

    if (pressedUnderSteam) {
      const adjPref = cx + pref;
      const adjOpp = cx - pref;
      if (adjPref >= 0 && adjPref < W && this.canEnterEmpty(STEAM, rowBase + adjPref)) {
        this.remX[ci] += 0.32;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjPref);
        }
        return;
      }
      if (adjOpp >= 0 && adjOpp < W && this.canEnterEmpty(STEAM, rowBase + adjOpp)) {
        this.waterDir[ci] = -pref;
        this.remX[ci] += 0.32;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjOpp);
        }
        return;
      }
    }

    // Loose underside steam pixels keep gliding horizontally to level upward cleanly
    if (!pressedUnderSteam && (adjLeftOpen || adjRightOpen)) {
      const adjPref = cx + pref;
      const adjOpp = cx - pref;
      const canPref = adjPref >= 0 && adjPref < W && this.canEnterEmpty(STEAM, rowBase + adjPref);
      const canOpp = adjOpp >= 0 && adjOpp < W && this.canEnterEmpty(STEAM, rowBase + adjOpp);

      if (canPref) {
        this.remX[ci] += 0.25;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjPref);
        }
        return;
      }

      if (canOpp) {
        this.waterDir[ci] = -pref;
        this.remX[ci] += 0.25;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, rowBase + adjOpp);
        }
        return;
      }
    }

    this.remX[ci] = 0;
  }

  /**
   * Moves a cell step-by-step along velocity (nvx, nvy) respecting passability check `canMove`.
   * Returns updated coordinates and whether any step was blocked.
   */
  private advanceAlongVector(
    x: number,
    y: number,
    i: number,
    canMove: (src: number, dst: number) => boolean,
    onSwap?: (nx: number, ny: number, ni: number) => void
  ): { cx: number; cy: number; ci: number; blocked: boolean; moved: boolean } {
    const W = this.width;
    const H = this.height;
    let cx = x;
    let cy = y;
    let ci = i;
    let blocked = false;
    let moved = false;

    const accX = this.remX[ci] + this.vx[ci];
    const accY = this.remY[ci] + this.vy[ci];
    let remStepX = Math.trunc(accX);
    let remStepY = Math.trunc(accY);
    this.remX[ci] = accX - remStepX;
    this.remY[ci] = accY - remStepY;

    const sx = remStepX > 0 ? 1 : -1;
    const sy = remStepY > 0 ? 1 : -1;
    let ax = Math.abs(remStepX);
    let ay = Math.abs(remStepY);
    const maxSteps = Math.min(4, ax + ay);

    for (let k = 0; k < maxSteps; k++) {
      let stepX = 0;
      let stepY = 0;
      if (ax > 0 && ay > 0) {
        if (ax >= ay) {
          stepX = sx;
          ax -= 1;
        } else {
          stepY = sy;
          ay -= 1;
        }
      } else if (ax > 0) {
        stepX = sx;
        ax -= 1;
      } else if (ay > 0) {
        stepY = sy;
        ay -= 1;
      } else {
        break;
      }

      const nx = cx + stepX;
      const ny = cy + stepY;
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) {
        blocked = true;
        break;
      }
      const ni = ny * W + nx;
      if (canMove(ci, ni)) {
        this.swapCells(ci, ni);
        cx = nx;
        cy = ny;
        ci = ni;
        moved = true;
        if (onSwap) onSwap(cx, cy, ci);
      } else {
        blocked = true;
        break;
      }
    }

    return { cx, cy, ci, blocked, moved };
  }

  private pickDownhillNeighbors(dirs: ReadonlyArray<readonly [number, number]>, pref: number): ReadonlyArray<readonly [number, number]> {
    if (dirs.length < 3 || pref >= 0) return dirs;
    // Swap indices 1 and 2 so left/right ties follow persistent direction
    return [dirs[0], dirs[2], dirs[1], ...dirs.slice(3)];
  }

  private stepSandTilted(x: number, y: number, i: number): void {
    const W = this.width;
    const H = this.height;
    const gx = this.gravX;
    const gy = this.gravY;
    const dirs = this.pickDownhillNeighbors(this.gravDownDirs, ((this.tickCount + x + y) & 1) === 0 ? -1 : 1);

    const [pDx, pDy] = dirs[0];
    const px = x + pDx;
    const py = y + pDy;
    const pIdx = px >= 0 && px < W && py >= 0 && py < H ? py * W + px : -1;
    const primaryOpen = pIdx !== -1 && this.canPassFor(i, pIdx);
    const inWater = primaryOpen && this.mat[pIdx] === WATER;

    const accel = inWater ? 0.06 : 0.19;
    const maxSpeed = inWater ? 0.85 : 3.4;
    const drag = inWater ? 0.78 : 0.965;

    let nvx = this.vx[i] * drag + gx * accel;
    let nvy = this.vy[i] * drag + gy * accel;
    const speed = Math.hypot(nvx, nvy);
    if (speed > maxSpeed) {
      const s = maxSpeed / speed;
      nvx *= s;
      nvy *= s;
    }

    this.vx[i] = nvx;
    this.vy[i] = nvy;

    const canMove = (src: number, dst: number) => this.canPassFor(src, dst);
    const res = this.advanceAlongVector(x, y, i, canMove);

    if (res.moved && !res.blocked) return;

    if (!res.moved) {
      // Sub-pixel speed: keep accumulated velocity and immediately advance 1 downhill step if open
      const curSpeed = Math.hypot(this.vx[res.ci], this.vy[res.ci]);
      if (primaryOpen) {
        this.swapCells(res.ci, pIdx);
        // Preserve velocity so grains accelerate smoothly instead of crawling as a block
        return;
      }

      for (let k = 1; k < Math.min(3, dirs.length); k++) {
        const [dx, dy] = dirs[k];
        const nx = res.cx + dx;
        const ny = res.cy + dy;
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        const ni = ny * W + nx;
        if (this.canPassFor(res.ci, ni)) {
          this.swapCells(res.ci, ni);
          this.vx[ni] *= 0.72;
          this.vy[ni] *= 0.72;
          if (curSpeed < 0.15) {
            this.vx[ni] = gx * 0.2;
            this.vy[ni] = gy * 0.2;
          }
          return;
        }
      }
      this.vx[res.ci] = 0;
      this.vy[res.ci] = 0;
      this.remX[res.ci] = 0;
      this.remY[res.ci] = 0;
    } else if (res.blocked) {
      // Try rolling diagonally off obstacle instead of freezing flat
      for (let k = 1; k < Math.min(3, dirs.length); k++) {
        const [dx, dy] = dirs[k];
        const nx = res.cx + dx;
        const ny = res.cy + dy;
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        const ni = ny * W + nx;
        if (this.canPassFor(res.ci, ni)) {
          this.swapCells(res.ci, ni);
          this.vx[ni] *= 0.72;
          this.vy[ni] *= 0.72;
          return;
        }
      }
      this.vx[res.ci] *= 0.25;
      this.vy[res.ci] *= 0.25;
      this.remX[res.ci] = 0;
      this.remY[res.ci] = 0;
    }
  }

  private stepSnowTilted(x: number, y: number, i: number): void {
    const W = this.width;
    const H = this.height;
    const gx = this.gravX;
    const gy = this.gravY;
    const dirs = this.pickDownhillNeighbors(this.gravDownDirs, ((this.tickCount + x + y) & 1) === 0 ? -1 : 1);

    const [pDx, pDy] = dirs[0];
    const px = x + pDx;
    const py = y + pDy;
    const pIdx = px >= 0 && px < W && py >= 0 && py < H ? py * W + px : -1;
    const primaryOpen = pIdx !== -1 && this.canPassFor(i, pIdx);
    const inWater = primaryOpen && this.mat[pIdx] === WATER;

    const accel = inWater ? 0.008 : 0.025;
    const maxSpeed = inWater ? 0.21 : 0.62;
    const flutter = Math.sin(this.tickCount * 0.07 + x * 0.35 + y * 0.2) * (inWater ? 0.05 : 0.16);

    let nvx = this.vx[i] * 0.9 + gx * accel + this.gravTanX * flutter * 0.18;
    let nvy = this.vy[i] * 0.9 + gy * accel + this.gravTanY * flutter * 0.18;
    const speed = Math.hypot(nvx, nvy);
    if (speed > maxSpeed) {
      const s = maxSpeed / speed;
      nvx *= s;
      nvy *= s;
    }

    this.vx[i] = nvx;
    this.vy[i] = nvy;

    const res = this.advanceAlongVector(x, y, i, (src, dst) => this.canPassFor(src, dst));
    if (res.moved) return;

    // Keep accumulated sub-pixel velocity when falling cleanly through open air
    if (primaryOpen && !res.blocked) return;

    if (((this.tickCount + x * 3 + y) & 3) !== 0) {
      for (let k = 1; k < Math.min(3, dirs.length); k++) {
        const [dx, dy] = dirs[k];
        const nx = res.cx + dx;
        const ny = res.cy + dy;
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        const ni = ny * W + nx;
        const dm = this.mat[ni];
        if (dm === EMPTY && this.canEnterEmpty(SNOW, ni)) {
          this.swapCells(res.ci, ni);
          return;
        }
        if (dm === WATER && this.canSwapMove(res.ci, ni) && ((this.tickCount + x * 5 + y * 3) & 15) === 0) {
          this.swapCells(res.ci, ni);
          return;
        }
      }
    }

    if (!primaryOpen) {
      this.vx[res.ci] = 0;
      this.vy[res.ci] = 0;
      this.remX[res.ci] = 0;
      this.remY[res.ci] = 0;
    }
  }

  /**
   * Shared continuous-gravity fluid solver for WATER and LAVA:
   * - falls along (gravX, gravY)
   * - slides down steep downhill neighbors
   * - levels along the real-world horizon perpendicular to gravity (gravTanX, gravTanY)
   */
  private stepLiquidTilted(
    x: number,
    y: number,
    i: number,
    mat: typeof WATER | typeof LAVA | typeof OIL,
    accel: number,
    maxSpeed: number,
    slideRate: number,
    adjRate: number,
    transferRate: number,
    spreadRate: number,
    glideRate: number
  ): void {
    const W = this.width;
    const H = this.height;
    let cx = x;
    let cy = y;
    let ci = i;

    if (mat === WATER) {
      if (this.touchesLava(cx, cy)) {
        this.convertWaterToSteam(ci, cx, cy);
        return;
      }
    } else if (mat === LAVA) {
      this.reactLavaNeighbors(cx, cy);
    } else {
      const ign = this.touchesOilIgnition(cx, cy);
      if (ign === 'lava' && Math.random() < 0.06) {
        this.igniteOil(ci, cx, cy, true);
        return;
      }
    }

    const gx = this.gravX;
    const gy = this.gravY;
    const tx = this.gravTanX;
    const ty = this.gravTanY;

    let pref = this.waterDir[ci];
    if (pref === 0) {
      pref = ((x + y) & 1) === 0 ? -1 : 1;
      this.waterDir[ci] = pref;
    }

    const dirs = this.pickDownhillNeighbors(this.gravDownDirs, pref);
    const [pDx, pDy] = dirs[0];
    const pNx = cx + pDx;
    const pNy = cy + pDy;
    const primaryOpen =
      pNx >= 0 && pNx < W && pNy >= 0 && pNy < H && this.canEnterEmpty(mat, pNy * W + pNx);

    // 1. Free fall along exact continuous gravity vector
    if (primaryOpen) {
      this.remX[ci] = 0;
      const curSpd = Math.hypot(this.vx[ci], this.vy[ci]);
      const nextSpd = Math.min(maxSpeed, curSpd + accel);
      this.vx[ci] = gx * nextSpd;
      this.vy[ci] = gy * nextSpd;
      const res = this.advanceAlongVector(
        cx,
        cy,
        ci,
        (src, dst) => this.canEnterEmpty(this.mat[src], dst),
        mat === LAVA ? (nx, ny) => this.reactLavaNeighbors(nx, ny) : undefined
      );
      if (!res.moved) {
        const ni = pNy * W + pNx;
        this.swapCells(ci, ni);
        if (mat === LAVA) this.reactLavaNeighbors(pNx, pNy);
      }
      return;
    }

    this.vx[ci] = 0;
    this.vy[ci] = 0;
    this.remY[ci] = 0;

    // WATER is denser than OIL and MIX: dive gently downhill through them so they float on top
    if (mat === WATER && pNx >= 0 && pNx < W && pNy >= 0 && pNy < H) {
      const pIdx = pNy * W + pNx;
      const pm = this.mat[pIdx];
      if ((pm === OIL || pm === MIX) && this.canSwapMove(ci, pIdx)) {
        if (Math.random() < (pm === MIX ? 0.55 : 0.65)) {
          this.swapCells(ci, pIdx);
        }
        return;
      }
    }

    // 2. Steep downhill diagonal steps (including water sinking under oil or mix)
    for (let k = 1; k < Math.min(3, dirs.length); k++) {
      const [dx, dy] = dirs[k];
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
      const ni = ny * W + nx;
      const waterUnderFloat =
        mat === WATER && (this.mat[ni] === OIL || this.mat[ni] === MIX) && this.canSwapMove(ci, ni);
      if (this.canEnterEmpty(mat, ni) || waterUnderFloat) {
        if (slideRate >= 0.99 || waterUnderFloat) {
          this.remX[ci] = 0;
          this.swapCells(ci, ni);
          if (mat === LAVA) this.reactLavaNeighbors(nx, ny);
        } else {
          this.remX[ci] += slideRate;
          if (this.remX[ci] >= 1) {
            this.remX[ci] = 0;
            this.swapCells(ci, ni);
            if (mat === LAVA) this.reactLavaNeighbors(nx, ny);
          }
        }
        return;
      }
    }

    // 3. Calm horizon leveling perpendicular to gravity along ±(tx, ty)
    const upX = cx - Math.round(gx);
    const upY = cy - Math.round(gy);
    const buried = upX >= 0 && upX < W && upY >= 0 && upY < H && this.mat[upY * W + upX] === mat;

    const tanStep = (dir: number): { nx: number; ny: number; idx: number } | null => {
      const nx = cx + Math.round(tx * dir);
      const ny = cy + Math.round(ty * dir);
      if ((nx === cx && ny === cy) || nx < 0 || nx >= W || ny < 0 || ny >= H) return null;
      return { nx, ny, idx: ny * W + nx };
    };

    const leftAdj = tanStep(-1);
    const rightAdj = tanStep(1);
    const adjLeftOpen = leftAdj !== null && this.canEnterEmpty(mat, leftAdj.idx);
    const adjRightOpen = rightAdj !== null && this.canEnterEmpty(mat, rightAdj.idx);

    if (buried && !adjLeftOpen && !adjRightOpen) {
      this.remX[ci] = 0;
      return;
    }

    const downStepX = Math.round(gx);
    const downStepY = Math.round(gy);

    const scanHorizon = (dir: number): { dropDist: number; firstEmptyIdx: number; firstX: number; firstY: number } => {
      let firstEmptyIdx = -1;
      let firstX = -1;
      let firstY = -1;
      let lastX = cx;
      let lastY = cy;

      for (let step = 1; step <= 48; step++) {
        const sx = Math.round(cx + tx * dir * step);
        const sy = Math.round(cy + ty * dir * step);
        if (sx < 0 || sx >= W || sy < 0 || sy >= H) break;
        if (sx === lastX && sy === lastY) continue;
        lastX = sx;
        lastY = sy;

        const sIdx = sy * W + sx;
        const m = this.mat[sIdx];
        const fm = this.filterMask[sIdx];
        if (
          m === BLOCK ||
          m === CONVEYOR ||
          m === SAND ||
          m === SNOW ||
          m === MIX ||
          (m !== EMPTY && m !== mat) ||
          (fm !== 0 && fm !== mat)
        ) {
          break;
        }

        if (m === EMPTY) {
          if (firstEmptyIdx === -1) {
            firstEmptyIdx = sIdx;
            firstX = sx;
            firstY = sy;
          }
          const dx = sx + downStepX;
          const dy = sy + downStepY;
          if (dx >= 0 && dx < W && dy >= 0 && dy < H && this.canEnterEmpty(mat, dy * W + dx)) {
            return { dropDist: step, firstEmptyIdx, firstX, firstY };
          }
        }
      }
      return { dropDist: -1, firstEmptyIdx, firstX, firstY };
    };

    const leftScan = scanHorizon(-1);
    const rightScan = scanHorizon(1);

    let chosenDir = 0;
    let targetIdx = -1;
    let targetX = -1;
    let targetY = -1;

    if (leftScan.dropDist !== -1 && rightScan.dropDist !== -1) {
      if (leftScan.dropDist < rightScan.dropDist) {
        chosenDir = -1;
        targetIdx = leftScan.firstEmptyIdx;
        targetX = leftScan.firstX;
        targetY = leftScan.firstY;
      } else if (rightScan.dropDist < leftScan.dropDist) {
        chosenDir = 1;
        targetIdx = rightScan.firstEmptyIdx;
        targetX = rightScan.firstX;
        targetY = rightScan.firstY;
      } else {
        chosenDir = pref;
        const s = pref === -1 ? leftScan : rightScan;
        targetIdx = s.firstEmptyIdx;
        targetX = s.firstX;
        targetY = s.firstY;
      }
    } else if (leftScan.dropDist !== -1) {
      chosenDir = -1;
      targetIdx = leftScan.firstEmptyIdx;
      targetX = leftScan.firstX;
      targetY = leftScan.firstY;
    } else if (rightScan.dropDist !== -1) {
      chosenDir = 1;
      targetIdx = rightScan.firstEmptyIdx;
      targetX = rightScan.firstX;
      targetY = rightScan.firstY;
    }

    if (chosenDir !== 0 && targetIdx !== -1) {
      this.waterDir[ci] = chosenDir;
      const adj = chosenDir === -1 ? leftAdj : rightAdj;
      if (adj && this.canEnterEmpty(mat, adj.idx)) {
        this.remX[ci] += adjRate;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adj.idx);
          if (mat === LAVA) this.reactLavaNeighbors(adj.nx, adj.ny);
        }
      } else if (!buried) {
        this.remX[ci] += transferRate;
        if (this.remX[ci] >= 1) {
          this.remX[ci] = 0;
          this.swapCells(ci, targetIdx);
          if (mat === LAVA) this.reactLavaNeighbors(targetX, targetY);
        }
      }
      return;
    }

    if (buried) {
      const adjPref = pref === -1 ? leftAdj : rightAdj;
      const adjOpp = pref === -1 ? rightAdj : leftAdj;
      if (adjPref && this.canEnterEmpty(mat, adjPref.idx)) {
        this.remX[ci] += spreadRate;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adjPref.idx);
          if (mat === LAVA) this.reactLavaNeighbors(adjPref.nx, adjPref.ny);
        }
        return;
      }
      if (adjOpp && this.canEnterEmpty(mat, adjOpp.idx)) {
        this.waterDir[ci] = -pref;
        this.remX[ci] += spreadRate;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adjOpp.idx);
          if (mat === LAVA) this.reactLavaNeighbors(adjOpp.nx, adjOpp.ny);
        }
        return;
      }
    }

    if (!buried && (adjLeftOpen || adjRightOpen)) {
      const adjPref = pref === -1 ? leftAdj : rightAdj;
      const adjOpp = pref === -1 ? rightAdj : leftAdj;
      if (adjPref && this.canEnterEmpty(mat, adjPref.idx)) {
        this.remX[ci] += glideRate;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adjPref.idx);
          if (mat === LAVA) this.reactLavaNeighbors(adjPref.nx, adjPref.ny);
        }
        return;
      }
      if (adjOpp && this.canEnterEmpty(mat, adjOpp.idx)) {
        this.waterDir[ci] = -pref;
        this.remX[ci] += glideRate;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adjOpp.idx);
          if (mat === LAVA) this.reactLavaNeighbors(adjOpp.nx, adjOpp.ny);
        }
        return;
      }
    }

    this.remX[ci] = 0;
  }

  private stepSteamTilted(x: number, y: number, i: number): void {
    const W = this.width;
    const H = this.height;
    let cx = x;
    let cy = y;
    let ci = i;

    const bx = -this.gravX;
    const by = -this.gravY;

    if (this.touchesSnow(cx, cy) && Math.random() < 0.28) {
      this.condenseSteamToWater(ci, cx, cy);
      return;
    }
    const tx = this.gravTanX;
    const ty = this.gravTanY;

    let pref = this.waterDir[ci];
    if (pref === 0) {
      pref = ((x + y) & 1) === 0 ? -1 : 1;
      this.waterDir[ci] = pref;
    }

    const dirs = this.pickDownhillNeighbors(this.gravUpDirs, pref);
    const [pDx, pDy] = dirs[0];
    const pNx = cx + pDx;
    const pNy = cy + pDy;

    // 1. Primary buoyancy rise (empty, sand, snow, or water)
    if (pNx >= 0 && pNx < W && pNy >= 0 && pNy < H) {
      const upIdx = pNy * W + pNx;
      if (this.canSteamPass(ci, upIdx)) {
        const dstMat = this.mat[upIdx];
        const riseRate = dstMat === EMPTY ? 0.34 : 0.18;
        this.remY[ci] += riseRate;
        if (this.remY[ci] >= 1) {
          this.remY[ci] -= 1;
          this.swapCells(ci, upIdx);
        }
        return;
      }
    }

    // 2. Diagonal rise around obstacles
    for (let k = 1; k < Math.min(3, dirs.length); k++) {
      const [dx, dy] = dirs[k];
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
      const ni = ny * W + nx;
      if (this.canSteamPass(ci, ni)) {
        this.remY[ci] += 0.28;
        if (this.remY[ci] >= 1) {
          this.remY[ci] = 0;
          this.swapCells(ci, ni);
        }
        return;
      }
    }

    this.remY[ci] = 0;

    // 3. Level along the ceiling perpendicular to gravity
    const belowX = cx - Math.round(bx);
    const belowY = cy - Math.round(by);
    const pressedUnderSteam =
      belowX >= 0 && belowX < W && belowY >= 0 && belowY < H && this.mat[belowY * W + belowX] === STEAM;

    const tanStep = (dir: number): { nx: number; ny: number; idx: number } | null => {
      const nx = cx + Math.round(tx * dir);
      const ny = cy + Math.round(ty * dir);
      if ((nx === cx && ny === cy) || nx < 0 || nx >= W || ny < 0 || ny >= H) return null;
      return { nx, ny, idx: ny * W + nx };
    };

    const leftAdj = tanStep(-1);
    const rightAdj = tanStep(1);
    const adjLeftOpen = leftAdj !== null && this.canEnterEmpty(STEAM, leftAdj.idx);
    const adjRightOpen = rightAdj !== null && this.canEnterEmpty(STEAM, rightAdj.idx);

    if (pressedUnderSteam && !adjLeftOpen && !adjRightOpen) {
      this.remX[ci] = 0;
      return;
    }

    const riseStepX = Math.round(bx);
    const riseStepY = Math.round(by);

    const scanHorizon = (dir: number): { gapDist: number; firstEmptyIdx: number } => {
      let firstEmptyIdx = -1;
      let lastX = cx;
      let lastY = cy;

      for (let step = 1; step <= 48; step++) {
        const sx = Math.round(cx + tx * dir * step);
        const sy = Math.round(cy + ty * dir * step);
        if (sx < 0 || sx >= W || sy < 0 || sy >= H) break;
        if (sx === lastX && sy === lastY) continue;
        lastX = sx;
        lastY = sy;

        const sIdx = sy * W + sx;
        const m = this.mat[sIdx];
        const fm = this.filterMask[sIdx];
        if (
          m === BLOCK ||
          m === CONVEYOR ||
          m === WATER ||
          m === LAVA ||
          m === OIL ||
          m === FIRE ||
          m === SPARK ||
          (fm !== 0 && fm !== STEAM)
        ) {
          break;
        }

        if (m === EMPTY) {
          if (firstEmptyIdx === -1) firstEmptyIdx = sIdx;
          const rx = sx + riseStepX;
          const ry = sy + riseStepY;
          if (rx >= 0 && rx < W && ry >= 0 && ry < H && this.canSteamPass(ci, ry * W + rx)) {
            return { gapDist: step, firstEmptyIdx };
          }
        }
      }
      return { gapDist: -1, firstEmptyIdx };
    };

    const leftScan = scanHorizon(-1);
    const rightScan = scanHorizon(1);

    let chosenDir = 0;
    let targetIdx = -1;

    if (leftScan.gapDist !== -1 && rightScan.gapDist !== -1) {
      if (leftScan.gapDist < rightScan.gapDist) {
        chosenDir = -1;
        targetIdx = leftScan.firstEmptyIdx;
      } else if (rightScan.gapDist < leftScan.gapDist) {
        chosenDir = 1;
        targetIdx = rightScan.firstEmptyIdx;
      } else {
        chosenDir = pref;
        targetIdx = pref === -1 ? leftScan.firstEmptyIdx : rightScan.firstEmptyIdx;
      }
    } else if (leftScan.gapDist !== -1) {
      chosenDir = -1;
      targetIdx = leftScan.firstEmptyIdx;
    } else if (rightScan.gapDist !== -1) {
      chosenDir = 1;
      targetIdx = rightScan.firstEmptyIdx;
    }

    if (chosenDir !== 0 && targetIdx !== -1) {
      this.waterDir[ci] = chosenDir;
      const adj = chosenDir === -1 ? leftAdj : rightAdj;
      if (adj && this.canEnterEmpty(STEAM, adj.idx)) {
        this.remX[ci] += 0.4;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adj.idx);
        }
      } else if (!pressedUnderSteam) {
        this.remX[ci] += 0.2;
        if (this.remX[ci] >= 1) {
          this.remX[ci] = 0;
          this.swapCells(ci, targetIdx);
        }
      }
      return;
    }

    if (pressedUnderSteam) {
      const adjPref = pref === -1 ? leftAdj : rightAdj;
      const adjOpp = pref === -1 ? rightAdj : leftAdj;
      if (adjPref && this.canEnterEmpty(STEAM, adjPref.idx)) {
        this.remX[ci] += 0.32;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adjPref.idx);
        }
        return;
      }
      if (adjOpp && this.canEnterEmpty(STEAM, adjOpp.idx)) {
        this.waterDir[ci] = -pref;
        this.remX[ci] += 0.32;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adjOpp.idx);
        }
        return;
      }
    }

    if (!pressedUnderSteam && (adjLeftOpen || adjRightOpen)) {
      const adjPref = pref === -1 ? leftAdj : rightAdj;
      const adjOpp = pref === -1 ? rightAdj : leftAdj;
      if (adjPref && this.canEnterEmpty(STEAM, adjPref.idx)) {
        this.remX[ci] += 0.25;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adjPref.idx);
        }
        return;
      }
      if (adjOpp && this.canEnterEmpty(STEAM, adjOpp.idx)) {
        this.waterDir[ci] = -pref;
        this.remX[ci] += 0.25;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adjOpp.idx);
        }
        return;
      }
    }

    this.remX[ci] = 0;
  }

  private stepConveyors(stamp: number): void {
    // Move solids cleanly in sync with the belt cadence (~20 px/sec) across all 4 faces
    // of every Conveyor & Filter, following the exact rotation of the red perimeter pixel:
    //   dir =  1 (clockwise):        top -> right, right -> down, bottom -> left,  left -> up
    //   dir = -1 (counter-clockwise): top -> left,  right -> up,   bottom -> right, left -> down
    if ((this.conveyors.size === 0 && this.filters.size === 0) || this.tickCount % 3 !== 0) return;

    interface BeltEntry {
      tx: number;
      ty: number;
      dir: -1 | 1;
      skipMat: number;
    }

    const W = this.width;
    const H = this.height;
    const allBelts: BeltEntry[] = [];

    for (const conv of this.conveyors.values()) {
      allBelts.push({ tx: conv.tx, ty: conv.ty, dir: conv.dir, skipMat: -1 });
    }
    for (const flt of this.filters.values()) {
      // Filtered particles pass straight through instead of being shoved by the belt
      allBelts.push({ tx: flt.tx, ty: flt.ty, dir: flt.dir, skipMat: flt.filterMat });
    }

    const runHorizontalFace = (rowOffset: number, pushDir: (belt: BeltEntry) => -1 | 1) => {
      const rightList: BeltEntry[] = [];
      const leftList: BeltEntry[] = [];
      for (let k = 0; k < allBelts.length; k++) {
        const b = allBelts[k];
        if (pushDir(b) === 1) rightList.push(b);
        else leftList.push(b);
      }
      rightList.sort((a, b) => b.tx - a.tx);
      leftList.sort((a, b) => a.tx - b.tx);

      const process = (list: BeltEntry[], dx: -1 | 1) => {
        for (let k = 0; k < list.length; k++) {
          const belt = list[k];
          const rowY = belt.ty + rowOffset;
          if (rowY < 0 || rowY >= H) continue;

          const rowBase = rowY * W;
          const startX = dx === 1 ? belt.tx + TILE_SIZE - 1 : belt.tx;
          const endX = dx === 1 ? belt.tx - 1 : belt.tx + TILE_SIZE;
          const stepX = dx === 1 ? -1 : 1;

          for (let x = startX; x !== endX; x += stepX) {
            if (x < 0 || x >= W) continue;
            const ci = rowBase + x;
            const m = this.mat[ci];
            if ((m !== SAND && m !== SNOW && m !== MIX) || m === belt.skipMat || this.updated[ci] === stamp) continue;

            const nx = x + dx;
            if (nx < 0 || nx >= W) continue;
            const ni = rowBase + nx;
            if (this.canPassFor(ci, ni)) {
              this.swapCells(ci, ni);
            }
          }
        }
      };

      process(rightList, 1);
      process(leftList, -1);
    };

    const runVerticalFace = (colOffset: number, pushDir: (belt: BeltEntry) => -1 | 1) => {
      const downList: BeltEntry[] = [];
      const upList: BeltEntry[] = [];
      for (let k = 0; k < allBelts.length; k++) {
        const b = allBelts[k];
        if (pushDir(b) === 1) downList.push(b);
        else upList.push(b);
      }
      downList.sort((a, b) => b.ty - a.ty);
      upList.sort((a, b) => a.ty - b.ty);

      const process = (list: BeltEntry[], dy: -1 | 1) => {
        for (let k = 0; k < list.length; k++) {
          const belt = list[k];
          const colX = belt.tx + colOffset;
          if (colX < 0 || colX >= W) continue;

          const startY = dy === 1 ? belt.ty + TILE_SIZE - 1 : belt.ty;
          const endY = dy === 1 ? belt.ty - 1 : belt.ty + TILE_SIZE;
          const stepY = dy === 1 ? -1 : 1;

          for (let y = startY; y !== endY; y += stepY) {
            if (y < 0 || y >= H) continue;
            const ci = y * W + colX;
            const m = this.mat[ci];
            if ((m !== SAND && m !== SNOW && m !== MIX) || m === belt.skipMat || this.updated[ci] === stamp) continue;

            const ny = y + dy;
            if (ny < 0 || ny >= H) continue;
            const ni = ny * W + colX;
            if (this.canPassFor(ci, ni)) {
              this.swapCells(ci, ni);
            }
          }
        }
      };

      process(downList, 1);
      process(upList, -1);
    };

    // Top face (y = ty - 1): clockwise -> right (+1)
    runHorizontalFace(-1, (b) => b.dir);
    // Bottom face (y = ty + TILE_SIZE): clockwise -> left (-1)
    runHorizontalFace(TILE_SIZE, (b) => (b.dir === 1 ? -1 : 1));
    // Right face (x = tx + TILE_SIZE): clockwise -> down (+1)
    runVerticalFace(TILE_SIZE, (b) => b.dir);
    // Left face (x = tx - 1): clockwise -> up (-1)
    runVerticalFace(-1, (b) => (b.dir === 1 ? -1 : 1));
  }

  private stepHoppers(stamp: number): void {
    if (this.hoppers.size === 0 || this.tickCount % 2 !== 0) return;

    const W = this.width;
    const H = this.height;

    // Sort front-to-back along each hopper's own exit direction so leading segments vacate first
    const list = Array.from(this.hoppers.values()).sort((a, b) => {
      if (a.dir !== b.dir) return HOPPER_DIR_CODE[a.dir] - HOPPER_DIR_CODE[b.dir];
      if (a.dir === 'up') return a.ty - b.ty;
      if (a.dir === 'down') return b.ty - a.ty;
      if (a.dir === 'left') return a.tx - b.tx;
      return b.tx - a.tx;
    });

    for (let k = 0; k < list.length; k++) {
      const { tx, ty, dir } = list[k];
      const dirCode = HOPPER_DIR_CODE[dir];
      const dx = HOPPER_VEC_X[dirCode];
      const dy = HOPPER_VEC_Y[dirCode];
      const px = HOPPER_PERP_X[dirCode];
      const py = HOPPER_PERP_Y[dirCode];

      const ahead = this.hoppers.get(`${tx + dx * TILE_SIZE},${ty + dy * TILE_SIZE}`);
      const hasAhead = ahead !== undefined && ahead.dir === dir;

      // Drive all 5x5 pixels from the exit edge (s = 4) back to the entry edge (s = 0)
      for (let s = TILE_SIZE - 1; s >= 0; s--) {
        for (let w = 0; w < TILE_SIZE; w++) {
          const x =
            dir === 'right' ? tx + s : dir === 'left' ? tx + (TILE_SIZE - 1 - s) : tx + w;
          const y =
            dir === 'down' ? ty + s : dir === 'up' ? ty + (TILE_SIZE - 1 - s) : ty + w;
          if (x < 0 || x >= W || y < 0 || y >= H) continue;

          const ci = y * W + x;
          const m = this.mat[ci];
          if ((m !== SAND && m !== SNOW && m !== MIX) || this.updated[ci] === stamp) continue;

          const isExitRim = !hasAhead && s === TILE_SIZE - 1;
          const isInnerExitLaunch = !hasAhead && s === TILE_SIZE - 2 && w >= 1 && w <= TILE_SIZE - 2;
          const isEjectRow = isExitRim || isInnerExitLaunch;
          const stepDist = isInnerExitLaunch ? 2 : 1;

          const nx = x + dx * stepDist;
          const ny = y + dy * stepDist;
          if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;

          let ni = ny * W + nx;
          if (!this.canPassFor(ci, ni)) {
            // If straight ahead is jammed, try diagonal-forward across all 5 lanes so piles fan out evenly
            const firstOff = ((this.tickCount + x + y) & 1) === 0 ? 1 : -1;
            let altNi = -1;
            for (let d = 0; d < 2; d++) {
              const off = d === 0 ? firstOff : -firstOff;
              const nw = w + off;
              if (nw < 0 || nw >= TILE_SIZE) continue;
              const ax = nx + px * off;
              const ay = ny + py * off;
              if (ax < 0 || ax >= W || ay < 0 || ay >= H) continue;
              const cand = ay * W + ax;
              if (this.canPassFor(ci, cand)) {
                altNi = cand;
                break;
              }
            }
            if (altNi === -1) continue;
            ni = altNi;
          }

          this.swapCells(ci, ni);
          if (isEjectRow) {
            const scatterDir = Math.random() < 0.5 ? -1 : 1;
            const fwd =
              m === SAND ? 1.85 + Math.random() * 0.45 : 0.65 + Math.random() * 0.14;
            const lat =
              m === SAND ? 0.45 + Math.random() * 0.75 : 0.35 + Math.random() * 0.55;
            this.vx[ni] = dx * fwd + px * scatterDir * lat;
            this.vy[ni] = dy * fwd + py * scatterDir * lat;
            // Give horizontal ejections a subtle upward lift so sand and snow arc cleanly out the mouth
            if (dy === 0) {
              this.vy[ni] = m === SAND ? -0.35 : -0.22;
            }
          } else {
            this.vx[ni] = 0;
            this.vy[ni] = 0;
          }
          this.remX[ni] = 0;
          this.remY[ni] = 0;
        }
      }
    }
  }

  /**
   * Lets SAND/SNOW inside a hopper's 5-pixel width spread perpendicularly across all lanes
   * under pile pressure (preventing a 1px barrier) and spill out the far side when pressed by
   * a mound, without letting straight opposing gravity cancel the hopper's drive.
   */
  private stepHopperInteriorPressure(x: number, y: number, i: number, dirCode: number): boolean {
    const W = this.width;
    const H = this.height;
    const dx = HOPPER_VEC_X[dirCode];
    const dy = HOPPER_VEC_Y[dirCode];
    const px = HOPPER_PERP_X[dirCode];
    const py = HOPPER_PERP_Y[dirCode];
    const perpGrav = px * this.gravX + py * this.gravY;

    const isSolid = (cx: number, cy: number): boolean => {
      if (cx < 0 || cx >= W || cy < 0 || cy >= H) return false;
      const cm = this.mat[cy * W + cx];
      return cm === SAND || cm === SNOW || cm === MIX;
    };

    const firstDir = ((this.tickCount + x + y) & 1) === 0 ? 1 : -1;
    for (let k = 0; k < 2; k++) {
      const step = k === 0 ? firstDir : -firstDir;
      // Don't push grains uphill against a strong gravity component perpendicular to the hopper
      if (step * perpGrav < -0.5) continue;

      const oppX = x - px * step;
      const oppY = y - py * step;
      const dstX = x + px * step;
      const dstY = y + py * step;
      if (dstX < 0 || dstX >= W || dstY < 0 || dstY >= H) continue;
      if (!isSolid(oppX, oppY)) continue;

      const dstIdx = dstY * W + dstX;
      if (!this.canPassFor(i, dstIdx)) continue;

      // Inside the 3px hopper interior, any adjacent solid spreads material across so all lanes fill.
      // Crossing out the outer border requires pile pressure behind or upstream of it.
      const dstInHopper = this.hopperMask[dstIdx] === 1;
      const hasPilePressure =
        dstInHopper ||
        isSolid(oppX - dx, oppY - dy) ||
        isSolid(oppX - px * step, oppY - py * step) ||
        isSolid(x - dx, y - dy);
      if (!hasPilePressure) continue;

      this.swapCells(i, dstIdx);
      this.vx[dstIdx] = 0;
      this.vy[dstIdx] = 0;
      this.remX[dstIdx] = 0;
      this.remY[dstIdx] = 0;
      return true;
    }
    return false;
  }

  step(): void {
    this.tickCount += 1;
    this.tickStamp += 1;
    if (this.tickStamp > 250) {
      this.updated.fill(0);
      this.tickStamp = 1;
    }

    const stamp = this.tickStamp;
    this.stepConveyors(stamp);
    this.stepHoppers(stamp);

    const leftToRight = (this.tickCount & 1) === 0;
    const W = this.width;
    const H = this.height;

    const handleHopperInteriorGrain = (
      x: number,
      y: number,
      i: number,
      m: number,
      useTilted: boolean
    ): void => {
      const dirCode = this.hopperDirGrid[i];
      const dx = HOPPER_VEC_X[dirCode];
      const dy = HOPPER_VEC_Y[dirCode];
      const px = HOPPER_PERP_X[dirCode];
      const py = HOPPER_PERP_Y[dirCode];
      const alignWithMouth = dx * this.gravX + dy * this.gravY;
      const sidePull = Math.abs(px * this.gravX + py * this.gravY);
      const gravProb = Math.min(0.24, sidePull * 0.22);

      if (alignWithMouth > 0.5 || (sidePull > 0.12 && Math.random() < gravProb)) {
        if (useTilted) {
          if (m === SAND) this.stepSandTilted(x, y, i);
          else if (m === MIX) this.stepMixTilted(x, y, i);
          else this.stepSnowTilted(x, y, i);
        } else {
          if (m === SAND) this.stepSand(x, y, i);
          else if (m === MIX) this.stepMix(x, y, i);
          else this.stepSnow(x, y, i);
        }
      } else {
        this.stepHopperInteriorPressure(x, y, i, dirCode);
      }
    };

    // Fast-path: classic 0° straight-down gravity preserves exact tuned physics
    if (this.gravityAngle === 0) {
      if (this.steamCount > 0 || this.fireCount > 0 || this.sparkCount > 0) {
        for (let y = 0; y < H; y++) {
          for (let xi = 0; xi < W; xi++) {
            const x = leftToRight ? xi : W - 1 - xi;
            const i = y * W + x;
            const m = this.mat[i];
            if (this.updated[i] === stamp) continue;
            if (m === STEAM) {
              this.stepSteam(x, y, i);
            } else if (m === FIRE) {
              this.stepFire(x, y, i, false);
            } else if (m === SPARK) {
              this.stepSpark(x, y, i, false);
            }
          }
        }
      }

      for (let y = H - 1; y >= 0; y--) {
        for (let xi = 0; xi < W; xi++) {
          const x = leftToRight ? xi : W - 1 - xi;
          const i = y * W + x;
          const m = this.mat[i];

          if (
            m === EMPTY ||
            m === BLOCK ||
            m === CONVEYOR ||
            m === STEAM ||
            m === FIRE ||
            m === SPARK ||
            this.updated[i] === stamp
          ) {
            continue;
          }
          if ((m === SAND || m === SNOW || m === MIX) && this.hopperMask[i] === 1) {
            handleHopperInteriorGrain(x, y, i, m, false);
            continue;
          }

          if (m === SAND) {
            this.stepSand(x, y, i);
          } else if (m === WATER) {
            this.stepWater(x, y, i);
          } else if (m === SNOW) {
            this.stepSnow(x, y, i);
          } else if (m === MIX) {
            this.stepMix(x, y, i);
          } else if (m === LAVA) {
            this.stepLava(x, y, i);
          } else if (m === OIL) {
            this.stepOil(x, y, i);
          }
        }
      }
      return;
    }

    // Continuous tilted gravity: scan opposite the dominant gravity axis so nothing teleports
    const yDominant = Math.abs(this.gravY) >= Math.abs(this.gravX);
    const forEachOriented = (dirX: number, dirY: number, fn: (x: number, y: number, i: number) => void) => {
      if (yDominant) {
        const yStart = dirY >= 0 ? H - 1 : 0;
        const yEnd = dirY >= 0 ? -1 : H;
        const yStep = dirY >= 0 ? -1 : 1;
        const xForward = dirX < 0 ? true : dirX > 0 ? false : leftToRight;
        for (let y = yStart; y !== yEnd; y += yStep) {
          for (let xi = 0; xi < W; xi++) {
            const x = xForward ? xi : W - 1 - xi;
            fn(x, y, y * W + x);
          }
        }
      } else {
        const xStart = dirX >= 0 ? W - 1 : 0;
        const xEnd = dirX >= 0 ? -1 : W;
        const xStep = dirX >= 0 ? -1 : 1;
        const yForward = dirY < 0 ? true : dirY > 0 ? false : leftToRight;
        for (let x = xStart; x !== xEnd; x += xStep) {
          for (let yi = 0; yi < H; yi++) {
            const y = yForward ? yi : H - 1 - yi;
            fn(x, y, y * W + x);
          }
        }
      }
    };

    if (this.steamCount > 0 || this.fireCount > 0 || this.sparkCount > 0) {
      forEachOriented(-this.gravX, -this.gravY, (x, y, i) => {
        if (this.updated[i] === stamp) return;
        const m = this.mat[i];
        if (m === STEAM) {
          this.stepSteamTilted(x, y, i);
        } else if (m === FIRE) {
          this.stepFire(x, y, i, true);
        } else if (m === SPARK) {
          this.stepSpark(x, y, i, true);
        }
      });
    }

    forEachOriented(this.gravX, this.gravY, (x, y, i) => {
      const m = this.mat[i];
      if (
        m === EMPTY ||
        m === BLOCK ||
        m === CONVEYOR ||
        m === STEAM ||
        m === FIRE ||
        m === SPARK ||
        this.updated[i] === stamp
      ) {
        return;
      }
      if ((m === SAND || m === SNOW || m === MIX) && this.hopperMask[i] === 1) {
        handleHopperInteriorGrain(x, y, i, m, true);
        return;
      }

      if (m === SAND) {
        this.stepSandTilted(x, y, i);
      } else if (m === WATER) {
        this.stepLiquidTilted(x, y, i, WATER, 0.16, 2.4, 1.0, 0.65, 0.25, 0.5, 0.35);
      } else if (m === SNOW) {
        this.stepSnowTilted(x, y, i);
      } else if (m === MIX) {
        this.stepMixTilted(x, y, i);
      } else if (m === LAVA) {
        this.stepLiquidTilted(x, y, i, LAVA, 0.1, 1.4, 0.45, 0.28, 0.12, 0.22, 0.16);
      } else if (m === OIL) {
        this.stepLiquidTilted(x, y, i, OIL, 0.14, 2.0, 0.85, 0.52, 0.2, 0.4, 0.28);
      }
    });
  }

  renderToBuffer(cursorX: number | null, cursorY: number | null, isHoldingHand: boolean, toolSize: number): void {
    const W = this.width;
    const H = this.height;
    const data = this.pixels;
    const halfY = H >> 1;
    const t = this.tickCount;

    for (let y = 0; y < H; y++) {
      const isMajorGridY = y > 0 && y % 20 === 0;
      const isHalfLine = y === halfY;

      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const p = i * 4;
        const m = this.mat[i];

        if (m === SAND) {
          let rr = this.colR[i];
          let gg = this.colG[i];
          let bb = this.colB[i];

          if (y > 0 && this.mat[i - W] === EMPTY) {
            rr = rr + 16 > 255 ? 255 : rr + 16;
            gg = gg + 13 > 255 ? 255 : gg + 13;
            bb = bb + 9 > 255 ? 255 : bb + 9;
          } else if (y > 1 && this.mat[i - W] === SAND && this.mat[i - W * 2] === SAND) {
            rr = rr - 6 < 0 ? 0 : rr - 6;
            gg = gg - 5 < 0 ? 0 : gg - 5;
            bb = bb - 4 < 0 ? 0 : bb - 4;
          }

          data[p] = rr;
          data[p + 1] = gg;
          data[p + 2] = bb;
          data[p + 3] = 255;
        } else if (m === WATER) {
          let rr = this.colR[i];
          let gg = this.colG[i];
          let bb = this.colB[i];

          // Subtle calm traveling wave / caustic drift so still pools feel fluid
          if (y > 0 && this.mat[i - W] === EMPTY) {
            const ripple = Math.sin(t * 0.055 + x * 0.28) * 0.5 + 0.5;
            rr = clampByte(rr + 12 + ripple * 9);
            gg = clampByte(gg + 16 + ripple * 12);
            bb = clampByte(bb + 18 + ripple * 14);
          } else {
            const current =
              Math.sin(t * 0.032 + x * 0.16 + y * 0.22) * 5.5 +
              Math.sin(t * 0.021 - x * 0.11 + y * 0.14) * 3.5;
            rr = clampByte(rr + current * 0.55);
            gg = clampByte(gg + current * 0.85);
            bb = clampByte(bb + current * 1.15);
          }

          data[p] = rr;
          data[p + 1] = gg;
          data[p + 2] = bb;
          data[p + 3] = 255;
        } else if (m === SNOW) {
          let rr = this.colR[i];
          let gg = this.colG[i];
          let bb = this.colB[i];

          if (y > 0 && this.mat[i - W] === EMPTY) {
            rr = clampByte(rr + 12);
            gg = clampByte(gg + 12);
            bb = clampByte(bb + 12);
          } else if (y > 1 && this.mat[i - W] === SNOW && this.mat[i - W * 2] === SNOW) {
            rr = clampByte(rr - 14);
            gg = clampByte(gg - 10);
            bb = clampByte(bb - 4);
          }

          data[p] = rr;
          data[p + 1] = gg;
          data[p + 2] = bb;
          data[p + 3] = 255;
        } else if (m === LAVA) {
          let rr = this.colR[i];
          let gg = this.colG[i];
          let bb = this.colB[i];

          // Slow churning magma convection + gentle molten surface shimmer
          if (y > 0 && (this.mat[i - W] === EMPTY || this.mat[i - W] === STEAM)) {
            const crest = Math.sin(t * 0.042 + x * 0.24) * 9;
            rr = clampByte(rr + 16 + crest * 0.75);
            gg = clampByte(gg + 22 + crest * 1.0);
            bb = clampByte(bb + 8 + crest * 0.25);
          } else {
            const heat =
              Math.sin(t * 0.028 + x * 0.14 - y * 0.18) * 12 +
              Math.sin(t * 0.019 - x * 0.2 + y * 0.13) * 8;
            rr = clampByte(rr + heat);
            gg = clampByte(gg + heat * 0.9);
            bb = clampByte(bb + heat * 0.22);
          }

          data[p] = rr;
          data[p + 1] = gg;
          data[p + 2] = bb;
          data[p + 3] = 255;
        } else if (m === STEAM) {
          // Soft drifting mist density waves so settled steam keeps wafting gently
          const wisp =
            Math.sin(t * 0.038 + x * 0.18 + y * 0.24) * 0.11 +
            Math.cos(t * 0.026 - x * 0.14 + y * 0.19) * 0.07;
          const alpha = 0.62 + wisp;
          const invAlpha = 1 - alpha;
          data[p] = (this.colR[i] * alpha + BG_R * invAlpha) | 0;
          data[p + 1] = (this.colG[i] * alpha + BG_G * invAlpha) | 0;
          data[p + 2] = (this.colB[i] * alpha + BG_B * invAlpha) | 0;
          data[p + 3] = 255;
        } else if (m === OIL) {
          let rr = this.colR[i];
          let gg = this.colG[i];
          let bb = this.colB[i];

          // Subtle iridescent black-and-violet sheen ripple so settled oil looks slick and liquid
          if (y > 0 && (this.mat[i - W] === EMPTY || this.mat[i - W] === STEAM || this.mat[i - W] === FIRE)) {
            const sheen = Math.sin(t * 0.048 + x * 0.3) * 0.5 + 0.5;
            rr = clampByte(rr + 12 + sheen * 22);
            gg = clampByte(gg + 4 + sheen * 8);
            bb = clampByte(bb + 20 + sheen * 34);
          } else {
            const swirl =
              Math.sin(t * 0.03 + x * 0.17 - y * 0.21) * 9 +
              Math.cos(t * 0.022 + x * 0.13 + y * 0.15) * 6;
            rr = clampByte(rr + swirl * 0.75);
            gg = clampByte(gg + swirl * 0.3);
            bb = clampByte(bb + swirl * 1.15);
          }

          data[p] = rr;
          data[p + 1] = gg;
          data[p + 2] = bb;
          data[p + 3] = 255;
        } else if (m === FIRE) {
          const lifeFrac = Math.min(1, this.fireLife[i] / 64);
          const flicker = Math.sin(t * 0.55 + x * 1.7 + y * 1.3) * 0.12;
          const heat = Math.max(0, Math.min(1, lifeFrac + flicker));
          let rr: number;
          let gg: number;
          let bb: number;
          if (heat > 0.68) {
            const u = (heat - 0.68) / 0.32;
            rr = 255;
            gg = clampByte(192 + u * 60);
            bb = clampByte(62 + u * 125);
          } else if (heat > 0.32) {
            const u = (heat - 0.32) / 0.36;
            rr = clampByte(228 + u * 27);
            gg = clampByte(74 + u * 118);
            bb = clampByte(18 + u * 44);
          } else {
            const u = heat / 0.32;
            rr = clampByte(BG_R + u * (228 - BG_R));
            gg = clampByte(BG_G + u * (74 - BG_G));
            bb = clampByte(BG_B + u * (18 - BG_B));
          }
          data[p] = rr;
          data[p + 1] = gg;
          data[p + 2] = bb;
          data[p + 3] = 255;
        } else if (m === MIX) {
          // Prismatic shimmering solid with crisp animated starlight glints
          const phase = hash2D(this.colR[i], this.colG[i] + this.colB[i], 37) * 6.28318;
          const shimmer = Math.sin(t * 0.12 + phase + x * 0.35 + y * 0.27);
          const sparkleWave = Math.sin(t * 0.26 + phase * 3.1 + x * 1.13 - y * 0.91);
          const glint = sparkleWave > 0.96 ? 105 : shimmer > 0.72 ? 22 : 0;
          data[p] = clampByte(this.colR[i] + shimmer * 14 + glint);
          data[p + 1] = clampByte(this.colG[i] + shimmer * 12 + glint);
          data[p + 2] = clampByte(this.colB[i] + shimmer * 16 + glint);
          data[p + 3] = 255;
        } else if (m === SPARK) {
          const lifeFrac = Math.min(1, this.fireLife[i] / 40);
          const flash = lifeFrac > 0.65 ? (lifeFrac - 0.65) * 2.2 : 0;
          const sr = clampByte(this.colR[i] + flash * 120);
          const sg = clampByte(this.colG[i] + flash * 120);
          const sb = clampByte(this.colB[i] + flash * 120);
          const alpha = Math.max(0, Math.min(1, lifeFrac * 1.15));
          data[p] = (sr * alpha + BG_R * (1 - alpha)) | 0;
          data[p + 1] = (sg * alpha + BG_G * (1 - alpha)) | 0;
          data[p + 2] = (sb * alpha + BG_B * (1 - alpha)) | 0;
          data[p + 3] = 255;
        } else if (m === BLOCK) {
          data[p] = this.colR[i];
          data[p + 1] = this.colG[i];
          data[p + 2] = this.colB[i];
          data[p + 3] = 255;
        } else if (m === CONVEYOR) {
          // Painted cleanly in the conveyor pass below
          data[p] = 8;
          data[p + 1] = 8;
          data[p + 2] = 10;
          data[p + 3] = 255;
        } else {
          const isEdgeTick = isHalfLine && (x < 5 || x >= W - 5);
          if (isEdgeTick) {
            data[p] = HALF_MARK_R;
            data[p + 1] = HALF_MARK_G;
            data[p + 2] = HALF_MARK_B;
            data[p + 3] = 255;
          } else if (isMajorGridY || (x > 0 && x % 20 === 0)) {
            data[p] = GRID_LINE_R;
            data[p + 1] = GRID_LINE_G;
            data[p + 2] = GRID_LINE_B;
            data[p + 3] = 255;
          } else {
            data[p] = BG_R;
            data[p + 1] = BG_G;
            data[p + 2] = BG_B;
            data[p + 3] = 255;
          }
        }
      }
    }

    // Soft magical light halo emitted only by MIX particles that have stopped falling on a surface
    if (this.mixCount > 0) {
      const [downDx, downDy] = this.gravDownDirs[0];
      const radius = 5;
      const maxDistSq = radius * radius;
      const invMaxDist = 1 / (radius + 0.35);

      for (let y = 0; y < H; y++) {
        const rowBase = y * W;
        for (let x = 0; x < W; x++) {
          const i = rowBase + x;
          if (this.mat[i] !== MIX) continue;
          if (Math.abs(this.vx[i]) > 0.04 || Math.abs(this.vy[i]) > 0.04) continue;

          // Supported below along current gravity direction (floor, solid, water surface, or pile)
          const bx = x + downDx;
          const by = y + downDy;
          if (bx >= 0 && bx < W && by >= 0 && by < H) {
            const bm = this.mat[by * W + bx];
            if (bm === EMPTY || bm === STEAM || bm === FIRE || bm === SPARK) continue;
          }

          // Emit from exposed perimeter grains so dense piles glow cleanly around their silhouette
          const exposed =
            y === 0 ||
            y === H - 1 ||
            x === 0 ||
            x === W - 1 ||
            this.mat[i - W] !== MIX ||
            this.mat[i + W] !== MIX ||
            this.mat[i - 1] !== MIX ||
            this.mat[i + 1] !== MIX;
          if (!exposed) continue;

          const pulse = 0.8 + Math.sin(t * 0.06 + x * 0.21 + y * 0.17) * 0.2;
          const sr = this.colR[i];
          const sg = this.colG[i];
          const sb = this.colB[i];

          const minY = Math.max(0, y - radius);
          const maxY = Math.min(H - 1, y + radius);
          const minX = Math.max(0, x - radius);
          const maxX = Math.min(W - 1, x + radius);

          for (let gy = minY; gy <= maxY; gy++) {
            const dy = gy - y;
            const dySq = dy * dy;
            const gRow = gy * W;
            for (let gx = minX; gx <= maxX; gx++) {
              const dx = gx - x;
              const dSq = dx * dx + dySq;
              if (dSq === 0 || dSq > maxDistSq) continue;

              const gi = gRow + gx;
              const gm = this.mat[gi];
              if (gm === MIX) continue;

              const dist = Math.sqrt(dSq);
              const tFall = 1 - dist * invMaxDist;
              const strength = tFall * tFall * pulse * (gm === EMPTY || gm === STEAM ? 0.11 : 0.045);
              if (strength <= 0.002) continue;

              const gp = gi * 4;
              const curR = data[gp];
              const curG = data[gp + 1];
              const curB = data[gp + 2];
              data[gp] = curR + ((sr * strength * (255 - curR)) / 255) | 0;
              data[gp + 1] = curG + ((sg * strength * (255 - curG)) / 255) | 0;
              data[gp + 2] = curB + ((sb * strength * (255 - curB)) / 255) | 0;
            }
          }
        }
      }
    }

    const beltPhase = Math.floor(this.tickCount / 5) % 16;

    const paintBeltBorderPixel = (
      p: number,
      lx: number,
      ly: number,
      markLx: number,
      markLy: number,
      isLeft: boolean,
      isRight: boolean,
      isTop: boolean,
      isBottom: boolean
    ) => {
      if (lx === markLx && ly === markLy) {
        data[p] = 239;
        data[p + 1] = 68;
        data[p + 2] = 68;
        data[p + 3] = 255;
      } else {
        const isCorner = (isLeft || isRight) && (isTop || isBottom);
        if (isCorner) {
          data[p] = 174;
          data[p + 1] = 180;
          data[p + 2] = 190;
        } else if (isTop || isLeft) {
          data[p] = 146;
          data[p + 1] = 152;
          data[p + 2] = 162;
        } else {
          data[p] = 122;
          data[p + 1] = 128;
          data[p + 2] = 138;
        }
        data[p + 3] = 255;
      }
    };

    // Unified 5x5 Conveyor blocks: gray border, rotating red pixel, complete white 3x3 wheel + black hub
    if (this.conveyors.size > 0) {
      for (const conv of this.conveyors.values()) {
        const markIdx = conv.dir === 1 ? beltPhase : (16 - beltPhase) % 16;
        const [markLx, markLy] = BELT_BORDER[markIdx];

        for (let ly = 0; ly < TILE_SIZE; ly++) {
          const gy = conv.ty + ly;
          if (gy < 0 || gy >= H) continue;
          const isTop = ly === 0;
          const isBottom = ly === TILE_SIZE - 1;

          for (let lx = 0; lx < TILE_SIZE; lx++) {
            const gx = conv.tx + lx;
            if (gx < 0 || gx >= W) continue;
            const isLeft = lx === 0;
            const isRight = lx === TILE_SIZE - 1;
            const p = (gy * W + gx) * 4;

            if (isLeft || isRight || isTop || isBottom) {
              paintBeltBorderPixel(p, lx, ly, markLx, markLy, isLeft, isRight, isTop, isBottom);
            } else if (lx === 2 && ly === 2) {
              // Black center axle hub
              data[p] = 22;
              data[p + 1] = 22;
              data[p + 2] = 26;
              data[p + 3] = 255;
            } else {
              // Complete solid white inner wheel
              data[p] = 242;
              data[p + 1] = 242;
              data[p + 2] = 240;
              data[p + 3] = 255;
            }
          }
        }
      }
    }

    // Transparent 5x5 directional hoppers: gray 1px outer border; the final exit tile replaces its straight end with an internal chevron arrow
    if (this.hoppers.size > 0) {
      for (const hopper of this.hoppers.values()) {
        const dirCode = HOPPER_DIR_CODE[hopper.dir];
        const dx = HOPPER_VEC_X[dirCode];
        const dy = HOPPER_VEC_Y[dirCode];
        const isVertical = dx === 0;
        const ahead = this.hoppers.get(`${hopper.tx + dx * TILE_SIZE},${hopper.ty + dy * TILE_SIZE}`);
        const behind = this.hoppers.get(`${hopper.tx - dx * TILE_SIZE},${hopper.ty - dy * TILE_SIZE}`);
        const hasAhead = ahead !== undefined && ahead.dir === hopper.dir;
        const hasBehind = behind !== undefined && behind.dir === hopper.dir;

        const hasAbove = isVertical && ((dy === -1 && hasAhead) || (dy === 1 && hasBehind));
        const hasBelow = isVertical && ((dy === 1 && hasAhead) || (dy === -1 && hasBehind));
        const hasLeft = !isVertical && ((dx === -1 && hasAhead) || (dx === 1 && hasBehind));
        const hasRight = !isVertical && ((dx === 1 && hasAhead) || (dx === -1 && hasBehind));

        const showExitArrow = !hasAhead;

        for (let ly = 0; ly < TILE_SIZE; ly++) {
          const gy = hopper.ty + ly;
          if (gy < 0 || gy >= H) continue;
          const isTop = ly === 0;
          const isBottom = ly === TILE_SIZE - 1;

          for (let lx = 0; lx < TILE_SIZE; lx++) {
            const gx = hopper.tx + lx;
            if (gx < 0 || gx >= W) continue;
            const isLeft = lx === 0;
            const isRight = lx === TILE_SIZE - 1;
            const isCorner = (isLeft || isRight) && (isTop || isBottom);

            let isArrowPixel = false;
            let isReplacedExitEdge = false;
            if (showExitArrow) {
              if (hopper.dir === 'up') {
                isReplacedExitEdge = isTop && !isCorner;
                isArrowPixel = (ly === 0 && lx === 2) || (ly === 1 && (lx === 1 || lx === 3));
              } else if (hopper.dir === 'down') {
                isReplacedExitEdge = isBottom && !isCorner;
                isArrowPixel = (ly === 4 && lx === 2) || (ly === 3 && (lx === 1 || lx === 3));
              } else if (hopper.dir === 'left') {
                isReplacedExitEdge = isLeft && !isCorner;
                isArrowPixel = (lx === 0 && ly === 2) || (lx === 1 && (ly === 1 || ly === 3));
              } else {
                isReplacedExitEdge = isRight && !isCorner;
                isArrowPixel = (lx === 4 && ly === 2) || (lx === 3 && (ly === 1 || ly === 3));
              }
            }

            let drawBorder = false;
            if (isVertical) {
              if (isLeft || isRight || (isTop && !hasAbove) || (isBottom && !hasBelow)) {
                drawBorder = !isReplacedExitEdge;
              }
            } else {
              if (isTop || isBottom || (isLeft && !hasLeft) || (isRight && !hasRight)) {
                drawBorder = !isReplacedExitEdge;
              }
            }

            if (!drawBorder && !isArrowPixel) continue;

            const p = (gy * W + gx) * 4;
            const borderShade = isCorner ? 176 : isArrowPixel ? 178 : 146;

            data[p] = borderShade;
            data[p + 1] = borderShade + 5;
            data[p + 2] = borderShade + 12;
            data[p + 3] = 255;
          }
        }
      }
    }

    // Unified 5x5 Filter blocks: identical gray border + rotating red pixel, transparent checkerboard sieve inside
    if (this.filters.size > 0) {
      for (const flt of this.filters.values()) {
        const markIdx = flt.dir === 1 ? beltPhase : (16 - beltPhase) % 16;
        const [markLx, markLy] = BELT_BORDER[markIdx];
        const [sr, sg, sb] = FILTER_SIEVE_COLOR[flt.filterMat];

        for (let ly = 0; ly < TILE_SIZE; ly++) {
          const gy = flt.ty + ly;
          if (gy < 0 || gy >= H) continue;
          const isTop = ly === 0;
          const isBottom = ly === TILE_SIZE - 1;

          for (let lx = 0; lx < TILE_SIZE; lx++) {
            const gx = flt.tx + lx;
            if (gx < 0 || gx >= W) continue;
            const isLeft = lx === 0;
            const isRight = lx === TILE_SIZE - 1;
            const p = (gy * W + gx) * 4;

            if (isLeft || isRight || isTop || isBottom) {
              paintBeltBorderPixel(p, lx, ly, markLx, markLy, isLeft, isRight, isTop, isBottom);
            } else if (((lx + ly) & 1) === 0) {
              // Fixed opaque checkerboard sieve pixel matching the filtered element color
              data[p] = sr;
              data[p + 1] = sg;
              data[p + 2] = sb;
              data[p + 3] = 255;
            }
            // Checkerboard odd cells remain untouched (transparent) so passing particles show through
          }
        }
      }
    }

    if (isHoldingHand && cursorX !== null && cursorY !== null && this.held.length > 0) {
      const s = Math.max(1, Math.round(toolSize));
      const { left, top } = SandEngine.getSquareOrigin(cursorX, cursorY, s);
      const centerX = left + (s - 1) / 2;
      const centerY = top + (s - 1) / 2;

      const guideX = Math.round(centerX);
      if (guideX >= 0 && guideX < W) {
        const startGuideY = Math.max(0, top + s + 2);
        for (let gy = startGuideY; gy < H; gy += 3) {
          const gi = gy * W + guideX;
          if (this.mat[gi] !== EMPTY) break;
          const gp = gi * 4;
          data[gp] = Math.min(255, data[gp] + 22);
          data[gp + 1] = Math.min(255, data[gp + 1] + 18);
          data[gp + 2] = Math.min(255, data[gp + 2] + 10);
        }
      }

      for (let k = 0; k < this.held.length; k++) {
        const g = this.held[k];
        const gx = Math.round(centerX + g.ox);
        const gy = Math.round(centerY + g.oy);
        if (gx < 0 || gx >= W || gy < 0 || gy >= H) continue;
        const p = (gy * W + gx) * 4;
        data[p] = g.r;
        data[p + 1] = g.g;
        data[p + 2] = g.b;
        data[p + 3] = 255;
      }
    }
  }
}
