import {
  DEFAULT_SIGN_FONT_SIZE,
  MAX_SIGN_FONT_SIZE,
  MIN_SIGN_FONT_SIZE,
  type Biome,
  type ForgeShape,
  type HopperDirection,
  type HopperMode,
  type ReducerOrientation,
  type ReducerWidth,
  type RigidObject,
  type ToolMode,
} from './types';
import {
  ACID,
  COAL,
  COMPOST,
  COPPER,
  DRY_FERTILIZER,
  FERTILIZER,
  GAS,
  GOLD,
  IRON,
  LAVA,
  LEAVES,
  MIX,
  MOLTEN_COPPER,
  MOLTEN_GOLD,
  MOLTEN_IRON,
  MOLTEN_OBSIDIAN,
  MOLTEN_QUARTZ,
  MUD,
  OBSIDIAN,
  OIL,
  QUARTZ,
  ROCK,
  SAND,
  SNOW,
  STEAM,
  WATER,
  type PaintableMat,
  type HeldGrain,
} from './sandEngine';

/**
 * ============================================================================
 *  TABLA TRADUCTORA DE NIVELES Y PARTIDAS — Sandphysics (Formato ordinal RLE)
 * ============================================================================
 *
 *  REGLA DE ESCALABILIDAD:
 *  - NUNCA reordenes ni reutilices un código existente (ni números ni letras).
 *  - Para agregar un nuevo ELEMENTO (partícula suelta / relleno / terreno / filtro / AB):
 *      1. Añade su constante en `sandEngine.ts` (y en `PaintableMat`).
 *      2. Añádelo al final de `ELEMENT_TO_CODE` con el siguiente número libre (ej. 13, 14…).
 *      3. `CODE_TO_ELEMENT` se actualiza automáticamente.
 *  - Para agregar un nuevo TIPO DE CUADRANTE fijo:
 *      1. Reserva la siguiente letra MAYÚSCULA libre en `TILE_CODES` (actualmente libre desde `K`).
 *      2. Añade su variante en `EncodedFixedTile`.
 *      3. Añade su serialización en `encodeFixedTile` y su lectura en `parseToken`.
 *      4. Conecta su lectura/escritura en `SandEngine.exportLevelData` / `importLevelData`.
 *  - Campos extra futuros en cualquier bloque:
 *      añádelos al final separados por punto (`.`). Las versiones antiguas ignoran
 *      automáticamente los campos sobrantes que no conocen.
 *
 *  ESTRUCTURA DEL ARCHIVO (.txt plano):
 *    Cabecera: `v<ver>.<cols>x<rows>[.g<gravedad>];`
 *      - Incluye muros, cuadrantes 5×5 llenos (A) y partículas sueltas por
 *        conteo en cuadrantes parciales o mixtos (Z) cuando existan.
 *      - `g` = Ángulo de gravedad en grados enteros (opcional, solo si ≠ 0).
 *
 *    Cuerpo: filas recorridas de ABAJO hacia ARRIBA (ancladas abajo-izquierda):
 *      - `;`  = separador entre cuadrantes de la misma fila
 *      - `;;` = cambio a la siguiente fila (hacia arriba)
 *      - `*N` = repite el cuadrante anterior N veces (ej. `A1*10`, `_*14`)
 *      - `+Z` = añade partículas sueltas a un bloque sin colisión (ej. `Ga+Z2.4`)
 *      - `+A` = añade cuadrante lleno a un bloque sin colisión (ej. `Fa+A2`)
 *
 *  El estado que no cabe en los cuadrantes (objetos, mano, niveles, cofres guardados,
 *  vida y estado interno de bloques) va en la cabecera como `.x<base64url(JSON)>`.
 */

export const FORMAT_VERSION = 1;

/**
 * 1. TABLA DE ELEMENTOS (números fijos).
 *    Para agregar un nuevo material, añade una línea al final con el siguiente número libre:
 *      [NUEVO_MAT]: 13,
 */
export const ELEMENT_TO_CODE: Record<PaintableMat, number> = {
  [SAND]: 1, // Arena
  [WATER]: 2, // Agua
  [SNOW]: 3, // Nieve
  [LAVA]: 4, // Lava
  [STEAM]: 5, // Vapor
  [OIL]: 6, // Oil
  [MIX]: 7, // Mix
  [LEAVES]: 8, // Hojas
  [COAL]: 9, // Carbón
  [COMPOST]: 10, // Compost
  [ACID]: 11, // Ácido
  [GAS]: 12, // Gas
  [ROCK]: 13, // Roca
  [GOLD]: 14, // Oro
  [QUARTZ]: 15, // Cuarzo
  [IRON]: 16, // Hierro
  [COPPER]: 17, // Cobre
  [MOLTEN_GOLD]: 18, // Oro Liq
  [MOLTEN_QUARTZ]: 19, // Cuarzo Liq
  [MOLTEN_IRON]: 20, // Hierro Liq
  [MOLTEN_COPPER]: 21, // Cobre Liq
  [MUD]: 22, // Lodo
  [OBSIDIAN]: 23, // Obsidiana
  [MOLTEN_OBSIDIAN]: 24, // Obsidiana Liq
  [FERTILIZER]: 25, // Abono
  [DRY_FERTILIZER]: 26, // Abono seco
  // Próximos elementos: 27, 28...
};

/** Traducción inversa generada automáticamente desde ELEMENT_TO_CODE */
export const CODE_TO_ELEMENT: Record<number, PaintableMat> = Object.fromEntries(
  Object.entries(ELEMENT_TO_CODE).map(([mat, code]) => [code, Number(mat) as PaintableMat])
);

/**
 * 2. CÓDIGOS DE CUADRANTE (letra mayúscula fija).
 *    Próximas letras libres: 'K', 'L', ...
 */
export const TILE_CODES = {
  FULL_ELEMENT: 'A', // A<el>                     → cuadrante 5×5 lleno de 1 solo elemento
  TERRAIN: 'B', // B<el>                     → bloque de terreno (siempre vida máxima)
  LASER: 'C', // C<a=on|b=off><grados>     → láser encendido/apagado y ángulo entero
  HOPPER: 'D', // D<modo><empuje>[salida]   → tolva (salida opcional si gira)
  WALL: 'E', // E                         → muro (sólido fijo)
  CONVEYOR: 'F', // F<a=←|b=→>[el.el…]       → cinta o filtro si lleva elementos
  HOLE: 'G', // Ga (AN) | Gb<el> (AB)     → agujero negro o agujero blanco
  PORTAL: 'H', // H<a=ent|b=sal><idPar>     → portal enlazado por id numérico
  FORGE: 'I', // I<empuje><a=2x3|b=4x4><el>.<cargado> → forja 10×10, en su cuadrante inferior izquierdo
  OCCUPIED: 'J', // J                         → cuadrante ocupado por un objeto mayor
  BOMB: 'K', // K                         → bomba (apagada al cargar)
  SIGN: 'L', // L[~tam.][base64url]         → cartel en capa de fondo (tamaño y texto opcional)
  GATE: 'M', // M<a=abierta|b=cerrada>      → compuerta multidireccional
  REDUCER: 'N', // N<1..4>[v|h]            → paso reductor simétrico (ancho 1-4 px y orientación)
  PLANT: 'O', // O<1=creativo|0=natural><seg>.<hojas>.<1=mix|0> → bloque enredadera de planta
  CHEST: 'P', // P<nameB64>.<outEl|0>.<el:cnt,…>.<worldB64> → cofre 10×10 con mundo interior anidado
  BUFFER: 'Q', // Q                         → celda de área Buffer en capa de fondo
  VORTEX: 'R', // R                         → vórtice 20×20 (4×4 cuadrantes), en esquina superior izquierda
  LOOSE: 'Z', // Z<el>.<cant>…             → partículas sueltas por conteo
  EMPTY: '_', // _ o _*N                   → cuadrante vacío
} as const;

/** Subcódigos para Tolva (D): modo */
export const HOPPER_MODE_TO_CODE: Record<HopperMode, string> = {
  solid: 'a',
  liquid: 'b',
  gas: 'c',
  sieve: 'd', // Tamiz
};

export const CODE_TO_HOPPER_MODE: Record<string, HopperMode> = {
  a: 'solid',
  b: 'liquid',
  c: 'gas',
  d: 'sieve',
};

/** Subcódigos para Tolva (D): dirección de empuje y salida */
export const HOPPER_DIR_TO_CODE: Record<HopperDirection, string> = {
  up: 'a',
  down: 'b',
  left: 'c',
  right: 'd',
};

export const CODE_TO_HOPPER_DIR: Record<string, HopperDirection> = {
  a: 'up',
  b: 'down',
  c: 'left',
  d: 'right',
};

/** Subcódigos para Cinta / Filtro (F): dirección */
export const CONVEYOR_DIR_TO_CODE = {
  [-1]: 'a',
  [1]: 'b',
} as const;

export const CODE_TO_CONVEYOR_DIR: Record<string, -1 | 1> = {
  a: -1,
  b: 1,
};

export type EncodedFixedTile =
  | { kind: 'wall' }
  | { kind: 'terrain'; mat: PaintableMat }
  | { kind: 'laser'; on: boolean; angleDeg: number }
  | { kind: 'bomb' }
  | { kind: 'hopper'; mode: HopperMode; dir: HopperDirection; out: HopperDirection }
  | { kind: 'conveyor'; dir: -1 | 1; filterMats: PaintableMat[] }
  | { kind: 'hole'; mat: PaintableMat | null }
  | { kind: 'portal'; side: 'a' | 'b'; pairId: number }
  | { kind: 'forge'; dir: HopperDirection; shape: ForgeShape; mat: PaintableMat; count: number }
  | { kind: 'gate'; open: boolean }
  | { kind: 'reducer'; width: ReducerWidth; orient: ReducerOrientation }
  | { kind: 'plant'; creative: boolean; segment: number; leavesSpawned: number; spawnedMix: boolean }
  | {
      kind: 'chest';
      name: string;
      outputMat: PaintableMat | null;
      bufferCounts: LooseCount[];
      world: LevelData | null;
      locked?: boolean;
      unlockMat?: PaintableMat | null;
      unlockCount?: number;
    }
  | { kind: 'vortex' }
  | { kind: 'occupied' };

export interface LooseCount {
  mat: PaintableMat;
  count: number;
}

export interface EncodedTile {
  /** Columna ordinal desde la izquierda (0 .. cols-1) */
  col: number;
  /** Fila ordinal desde abajo (0 = suelo .. rows-1 = techo) */
  rowFromBottom: number;
  fixed?: EncodedFixedTile;
  /** Texto del cartel en capa de fondo si hay un cuadrante de cartel en esta celda */
  signText?: string;
  /** Tamaño de letra del cartel en unidades de cuadrícula */
  signFontSize?: number;
  /** Indica si esta celda pertenece al área de Buffer en capa de fondo */
  buffer?: boolean;
  /** Cuadrante 5×5 completo de un solo elemento (código A<el>) */
  fullMat?: PaintableMat;
  /** Conteo de partículas sueltas en cuadrante parcial/mixto (código Z...) */
  loose?: LooseCount[];
}

export type EncodedChest = Extract<EncodedFixedTile, { kind: 'chest' }>;

/** Estado interno de un bloque: [tipo, x, altura desde el suelo, campos] */
export type TileState = ['terrain' | 'plant' | 'hopper' | 'bomb', number, number, object];

/** Datos de la partida que no se describen por cuadrantes; `y` se mide desde el suelo */
export interface LevelExtras {
  biome?: Biome;
  bgSeed?: number;
  drillLevel?: number;
  laserLevel?: number;
  objects?: RigidObject[];
  heldGrains?: HeldGrain[];
  heldObjects?: Array<{ ox: number; oy: number; obj: RigidObject }>;
  tileStates?: TileState[];
  bufferBlocks?: Array<[number, number]>;
  creativeMode?: boolean;
  discoveredLogbook?: string[];
  unlockedCraftTools?: ToolMode[];
}

export interface LevelData extends LevelExtras {
  savedChests?: EncodedChest[];
  version: number;
  cols: number;
  rows: number;
  gravityAngle: number;
  /** Posición del slime en píxeles; `y` se mide desde el suelo */
  slime?: { x: number; y: number };
  /** Registro global de lingotes absorbidos por el vórtice (clave: "<metal>_<forma>") */
  vortexLedger?: Partial<Record<string, number>>;
  /** Inventario global de bloques fabricados en el vórtice */
  vortexInventory?: Partial<Record<string, number>>;
  tiles: EncodedTile[];
}

function encodeFixedTile(tile: EncodedFixedTile): string {
  switch (tile.kind) {
    case 'forge':
      return `${TILE_CODES.FORGE}${HOPPER_DIR_TO_CODE[tile.dir]}${tile.shape === '2x3' ? 'a' : 'b'}${ELEMENT_TO_CODE[tile.mat]}.${tile.count}`;
    case 'occupied':
      return TILE_CODES.OCCUPIED;
    case 'wall':
      return TILE_CODES.WALL;
    case 'terrain':
      return `${TILE_CODES.TERRAIN}${ELEMENT_TO_CODE[tile.mat]}`;
    case 'laser': {
      const state = tile.on ? 'a' : 'b';
      const deg = ((Math.round(tile.angleDeg) % 360) + 360) % 360;
      return `${TILE_CODES.LASER}${state}${deg}`;
    }
    case 'bomb':
      return TILE_CODES.BOMB;
    case 'hopper': {
      const base = `${TILE_CODES.HOPPER}${HOPPER_MODE_TO_CODE[tile.mode]}${HOPPER_DIR_TO_CODE[tile.dir]}`;
      return tile.out !== tile.dir ? `${base}${HOPPER_DIR_TO_CODE[tile.out]}` : base;
    }
    case 'conveyor': {
      const dirCode = CONVEYOR_DIR_TO_CODE[tile.dir];
      if (!tile.filterMats.length) return `${TILE_CODES.CONVEYOR}${dirCode}`;
      const mats = tile.filterMats.map((m) => ELEMENT_TO_CODE[m]).join('.');
      return `${TILE_CODES.CONVEYOR}${dirCode}${mats}`;
    }
    case 'hole':
      return tile.mat === null
        ? `${TILE_CODES.HOLE}a`
        : `${TILE_CODES.HOLE}b${ELEMENT_TO_CODE[tile.mat]}`;
    case 'portal':
      return `${TILE_CODES.PORTAL}${tile.side}${tile.pairId}`;
    case 'gate':
      return `${TILE_CODES.GATE}${tile.open ? 'a' : 'b'}`;
    case 'reducer': {
      const orientPart = tile.orient === 'horizontal' ? 'h' : '';
      return `${TILE_CODES.REDUCER}${tile.width}${orientPart}`;
    }
    case 'plant':
      return `${TILE_CODES.PLANT}${tile.creative ? '1' : '0'}${tile.segment}.${tile.leavesSpawned}.${tile.spawnedMix ? '1' : '0'}`;
    case 'chest': {
      const nameB64 = tile.name.length > 0 ? encodeSignText(tile.name) : '';
      const outCode = tile.outputMat !== null ? ELEMENT_TO_CODE[tile.outputMat] ?? 0 : 0;
      const bufStr = tile.bufferCounts
        .filter((b) => b.count > 0 && ELEMENT_TO_CODE[b.mat] !== undefined)
        .map((b) => `${ELEMENT_TO_CODE[b.mat]}:${Math.round(b.count)}`)
        .join(',');
      const worldB64 = tile.world ? encodeSignText(encodeLevel(tile.world)) : '';
      const base = `${TILE_CODES.CHEST}${nameB64}.${outCode}.${bufStr}.${worldB64}`;
      const hasLock = Boolean(tile.locked || (tile.unlockMat !== undefined && tile.unlockMat !== null) || (tile.unlockCount && tile.unlockCount > 0));
      if (!hasLock) return base;
      const lockedFlag = tile.locked ? 1 : 0;
      const unlockCode = tile.unlockMat !== null && tile.unlockMat !== undefined ? (ELEMENT_TO_CODE[tile.unlockMat] ?? 0) : 0;
      const unlockCount = Math.max(0, Math.round(tile.unlockCount ?? 0));
      return `${base}.${lockedFlag}.${unlockCode}.${unlockCount}`;
    }
    case 'vortex':
      return TILE_CODES.VORTEX;
  }
}

function encodeLoose(loose: LooseCount[]): string {
  const parts: string[] = [];
  for (const item of loose) {
    const code = ELEMENT_TO_CODE[item.mat];
    if (code === undefined || item.count <= 0) continue;
    parts.push(`${code}.${Math.round(item.count)}`);
  }
  return parts.length ? `${TILE_CODES.LOOSE}${parts.join('.')}` : '';
}

function encodeSignText(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeSignText(raw: string): string {
  try {
    const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

function encodeCell(tile: EncodedTile | undefined): string {
  if (!tile) return TILE_CODES.EMPTY;
  const parts: string[] = [];
  if (tile.fixed) parts.push(encodeFixedTile(tile.fixed));
  if (tile.signText !== undefined) {
    const hasCustomSize =
      tile.signFontSize !== undefined &&
      Math.abs(tile.signFontSize - DEFAULT_SIGN_FONT_SIZE) > 0.01;
    const payload = tile.signText.length > 0 ? encodeSignText(tile.signText) : '';
    if (hasCustomSize) {
      const clamped = Math.max(MIN_SIGN_FONT_SIZE, Math.min(MAX_SIGN_FONT_SIZE, tile.signFontSize!));
      const sizeStr = Number(clamped.toFixed(1));
      parts.push(`${TILE_CODES.SIGN}~${sizeStr}.${payload}`);
    } else {
      parts.push(payload ? `${TILE_CODES.SIGN}${payload}` : TILE_CODES.SIGN);
    }
  }
  if (tile.buffer) {
    parts.push(TILE_CODES.BUFFER);
  }
  if (tile.fullMat !== undefined) {
    parts.push(`${TILE_CODES.FULL_ELEMENT}${ELEMENT_TO_CODE[tile.fullMat]}`);
  } else if (tile.loose && tile.loose.length > 0) {
    const z = encodeLoose(tile.loose);
    if (z) parts.push(z);
  }
  return parts.length ? parts.join('+') : TILE_CODES.EMPTY;
}

/**
 * Codifica una escena al formato de texto compacto (incluye partículas sueltas si existen).
 */
export function encodeLevel(data: LevelData): string {
  const gravDeg = Math.round(data.gravityAngle);
  const gravPart = gravDeg !== 0 ? `.g${gravDeg}` : '';
  const slimePart = data.slime ? `.s${data.slime.x}_${data.slime.y}` : '';
  const vortexEntries = data.vortexLedger
    ? Object.entries(data.vortexLedger).filter(([, v]) => typeof v === 'number' && v > 0)
    : [];
  const vortexPart =
    vortexEntries.length > 0
      ? `.v${vortexEntries
          .map(([k, v]) => `${k}-${Math.round(v!)}`)
          .join(',')}`
      : '';
  const invEntries = data.vortexInventory
    ? Object.entries(data.vortexInventory).filter(([, v]) => typeof v === 'number' && v > 0)
    : [];
  const invPart =
    invEntries.length > 0
      ? `.i${invEntries
          .map(([k, v]) => `${k}-${Math.round(v!)}`)
          .join(',')}`
      : '';
  const extras = {
    biome: data.biome,
    bgSeed: data.bgSeed,
    drillLevel: data.drillLevel,
    laserLevel: data.laserLevel,
    objects: data.objects,
    heldGrains: data.heldGrains,
    heldObjects: data.heldObjects,
    tileStates: data.tileStates,
    bufferBlocks: data.bufferBlocks,
    creativeMode: data.creativeMode,
    discoveredLogbook: data.discoveredLogbook,
    unlockedCraftTools: data.unlockedCraftTools,
    savedChests: data.savedChests?.map(encodeFixedTile),
  };
  const extraPart = `.x${encodeSignText(JSON.stringify(extras))}`;
  const header = `v${FORMAT_VERSION}.${data.cols}x${data.rows}${gravPart}${slimePart}${vortexPart}${invPart}${extraPart};`;

  const grid = new Map<string, EncodedTile>();
  let maxRow = -1;
  for (const t of data.tiles) {
    if (t.col < 0 || t.col >= data.cols || t.rowFromBottom < 0 || t.rowFromBottom >= data.rows) continue;
    const token = encodeCell(t);
    if (token === TILE_CODES.EMPTY) continue;
    grid.set(`${t.col},${t.rowFromBottom}`, t);
    if (t.rowFromBottom > maxRow) maxRow = t.rowFromBottom;
  }

  if (maxRow < 0) {
    return `${header}${TILE_CODES.EMPTY}*${data.cols};;`;
  }

  const rowsOut: string[] = [];
  for (let r = 0; r <= maxRow; r++) {
    const tokens: string[] = [];
    for (let c = 0; c < data.cols; c++) {
      tokens.push(encodeCell(grid.get(`${c},${r}`)));
    }

    // Compresión por repetición (*N)
    const compressed: string[] = [];
    let i = 0;
    while (i < tokens.length) {
      const tok = tokens[i];
      let count = 1;
      while (i + count < tokens.length && tokens[i + count] === tok) {
        count++;
      }
      compressed.push(count > 1 ? `${tok}*${count}` : tok);
      i += count;
    }
    rowsOut.push(compressed.join(';'));
  }

  return `${header}${rowsOut.join(';;')};;`;
}

function parseLooseSegment(raw: string): LooseCount[] {
  const tokens = raw.split('.');
  const out: LooseCount[] = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const elCode = parseInt(tokens[i], 10);
    const count = parseInt(tokens[i + 1], 10);
    const mat = CODE_TO_ELEMENT[elCode];
    if (mat !== undefined && Number.isFinite(count) && count > 0) {
      out.push({ mat, count });
    }
  }
  return out;
}

function parseSubToken(
  raw: string,
  target: EncodedTile,
  warnings: string[]
): void {
  if (!raw || raw === TILE_CODES.EMPTY) return;
  const head = raw[0];
  const rest = raw.slice(1);

  switch (head) {
    case TILE_CODES.FULL_ELEMENT: {
      const elCode = parseInt(rest.split('.')[0], 10);
      const mat = CODE_TO_ELEMENT[elCode];
      if (mat !== undefined) target.fullMat = mat;
      else warnings.push(`Elemento desconocido en ${raw}`);
      return;
    }
    case TILE_CODES.TERRAIN: {
      const elCode = parseInt(rest.split('.')[0], 10);
      const mat = CODE_TO_ELEMENT[elCode];
      if (mat !== undefined) target.fixed = { kind: 'terrain', mat };
      else warnings.push(`Terreno desconocido en ${raw}`);
      return;
    }
    case TILE_CODES.LASER: {
      const stateChar = rest[0];
      const anglePart = rest.slice(1).split('.')[0];
      const angleDeg = parseFloat(anglePart);
      if ((stateChar === 'a' || stateChar === 'b') && Number.isFinite(angleDeg)) {
        target.fixed = { kind: 'laser', on: stateChar === 'a', angleDeg };
      } else {
        warnings.push(`Láser inválido: ${raw}`);
      }
      return;
    }
    case TILE_CODES.HOPPER: {
      const mode = CODE_TO_HOPPER_MODE[rest[0]];
      const dir = CODE_TO_HOPPER_DIR[rest[1]];
      const out = CODE_TO_HOPPER_DIR[rest[2]] ?? dir;
      if (mode && dir) {
        target.fixed = { kind: 'hopper', mode, dir, out };
      } else {
        warnings.push(`Tolva inválida: ${raw}`);
      }
      return;
    }
    case TILE_CODES.FORGE: {
      const match = /^.([abcd])([ab])(\d+)\.(\d+)$/.exec(raw);
      const mat = match ? CODE_TO_ELEMENT[Number(match[3])] : undefined;
      if (match && mat !== undefined) {
        target.fixed = {
          kind: 'forge',
          dir: CODE_TO_HOPPER_DIR[match[1]],
          shape: match[2] === 'a' ? '2x3' : '4x4',
          mat,
          count: Number(match[4]),
        };
      }
      break;
    }
    case TILE_CODES.OCCUPIED:
      break;
    case TILE_CODES.WALL: {
      target.fixed = { kind: 'wall' };
      return;
    }
    case TILE_CODES.CONVEYOR: {
      const dir = CODE_TO_CONVEYOR_DIR[rest[0]];
      if (!dir) {
        warnings.push(`Cinta inválida: ${raw}`);
        return;
      }
      const filterStr = rest.slice(1);
      const filterMats: PaintableMat[] = [];
      if (filterStr) {
        for (const piece of filterStr.split('.')) {
          const elCode = parseInt(piece, 10);
          const mat = CODE_TO_ELEMENT[elCode];
          if (mat !== undefined && !filterMats.includes(mat)) filterMats.push(mat);
        }
      }
      target.fixed = { kind: 'conveyor', dir, filterMats };
      return;
    }
    case TILE_CODES.HOLE: {
      if (rest[0] === 'a') {
        target.fixed = { kind: 'hole', mat: null };
      } else if (rest[0] === 'b') {
        const elCode = parseInt(rest.slice(1).split('.')[0], 10);
        const mat = CODE_TO_ELEMENT[elCode];
        if (mat !== undefined) target.fixed = { kind: 'hole', mat };
        else warnings.push(`AB desconocido en ${raw}`);
      } else {
        warnings.push(`Agujero inválido: ${raw}`);
      }
      return;
    }
    case TILE_CODES.PORTAL: {
      const side = rest[0];
      const pairId = parseInt(rest.slice(1).split('.')[0], 10);
      if ((side === 'a' || side === 'b') && Number.isFinite(pairId) && pairId >= 1) {
        target.fixed = { kind: 'portal', side, pairId };
      } else {
        warnings.push(`Portal inválido: ${raw}`);
      }
      return;
    }
    case TILE_CODES.BOMB: {
      target.fixed = { kind: 'bomb' };
      return;
    }
    case TILE_CODES.SIGN: {
      if (rest.startsWith('~')) {
        const afterTilde = rest.slice(1);
        const dotIdx = afterTilde.indexOf('.');
        if (dotIdx !== -1) {
          const parsedSize = parseFloat(afterTilde.slice(0, dotIdx));
          target.signFontSize = Number.isFinite(parsedSize)
            ? Math.max(MIN_SIGN_FONT_SIZE, Math.min(MAX_SIGN_FONT_SIZE, parsedSize))
            : DEFAULT_SIGN_FONT_SIZE;
          const txtPart = afterTilde.slice(dotIdx + 1);
          target.signText = txtPart.length > 0 ? decodeSignText(txtPart) : '';
        } else {
          target.signFontSize = DEFAULT_SIGN_FONT_SIZE;
          target.signText = afterTilde.length > 0 ? decodeSignText(afterTilde) : '';
        }
      } else {
        target.signFontSize = DEFAULT_SIGN_FONT_SIZE;
        target.signText = rest.length > 0 ? decodeSignText(rest) : '';
      }
      return;
    }
    case TILE_CODES.GATE: {
      const open = rest[0] === 'a';
      target.fixed = { kind: 'gate', open };
      return;
    }
    case TILE_CODES.REDUCER: {
      const wNum = parseInt(rest[0] ?? '', 10);
      const width: ReducerWidth = wNum === 1 || wNum === 2 || wNum === 3 || wNum === 4 ? wNum : 1;
      const code = rest[1];
      const orient: ReducerOrientation = code === 'h' || code === 'c' || code === 'd' ? 'horizontal' : 'vertical';
      target.fixed = { kind: 'reducer', width, orient };
      return;
    }
    case TILE_CODES.PLANT: {
      const creative = rest[0] === '1';
      const parts = rest.slice(1).split('.');
      const seg = parseInt(parts[0] ?? '1', 10);
      const leaves = parseInt(parts[1] ?? '2', 10);
      const spawnedMix = parts[2] === '1';
      target.fixed = {
        kind: 'plant',
        creative,
        segment: Number.isFinite(seg) && seg >= 1 ? seg : 1,
        leavesSpawned: Number.isFinite(leaves) && leaves >= 1 && leaves <= 4 ? leaves : 2,
        spawnedMix,
      };
      return;
    }
    case TILE_CODES.CHEST: {
      const parts = rest.split('.');
      const nameB64 = parts[0] ?? '';
      const outCode = parseInt(parts[1] ?? '0', 10);
      const bufStr = parts[2] ?? '';
      const worldB64 = parts[3] ?? '';
      const name = nameB64.length > 0 ? decodeSignText(nameB64) : 'Cofre';
      const outputMat = outCode > 0 ? (CODE_TO_ELEMENT[outCode] ?? null) : null;
      const bufferCounts: LooseCount[] = [];
      if (bufStr) {
        for (const pair of bufStr.split(',')) {
          const [elStr, cntStr] = pair.split(':');
          const elCode = parseInt(elStr ?? '', 10);
          const count = parseInt(cntStr ?? '', 10);
          const mat = CODE_TO_ELEMENT[elCode];
          if (mat !== undefined && Number.isFinite(count) && count > 0) {
            bufferCounts.push({ mat, count });
          }
        }
      }
      let world: LevelData | null = null;
      if (worldB64.length > 0) {
        const decodedText = decodeSignText(worldB64);
        const res = decodeLevel(decodedText);
        if (res.ok) world = res.data;
        else warnings.push(`Cofre "${name}" con mundo inválido: ${res.error}`);
      }
      const locked = parts[4] === '1';
      const unlockCode = parseInt(parts[5] ?? '0', 10);
      const unlockMat = unlockCode > 0 ? (CODE_TO_ELEMENT[unlockCode] ?? null) : null;
      const parsedUnlockCount = parseInt(parts[6] ?? '0', 10);
      const unlockCount = Number.isFinite(parsedUnlockCount) && parsedUnlockCount > 0 ? parsedUnlockCount : 0;
      target.fixed = {
        kind: 'chest',
        name: name || 'Cofre',
        outputMat,
        bufferCounts,
        world,
        locked,
        unlockMat,
        unlockCount,
      };
      return;
    }
    case TILE_CODES.BUFFER: {
      target.buffer = true;
      return;
    }
    case TILE_CODES.VORTEX: {
      target.fixed = { kind: 'vortex' };
      return;
    }
    case TILE_CODES.LOOSE: {
      const parsed = parseLooseSegment(rest);
      if (parsed.length > 0) target.loose = parsed;
      return;
    }
    default:
      // Código futuro o desconocido: se omite sin romper la carga
      warnings.push(`Código no reconocido: ${raw}`);
  }
}

export type DecodeResult =
  | { ok: true; data: LevelData; warnings: string[] }
  | { ok: false; error: string };

/**
 * Decodifica un texto en formato Sandphysics a LevelData.
 */
export function decodeLevel(rawInput: string): DecodeResult {
  const cleaned = rawInput.replace(/[\r\n\t]+/g, '').trim();
  if (!cleaned) {
    return { ok: false, error: 'El texto está vacío.' };
  }

  const firstSemi = cleaned.indexOf(';');
  if (firstSemi === -1) {
    return { ok: false, error: 'Falta la cabecera separada por ";".' };
  }

  const headerParts = cleaned.slice(0, firstSemi).split('.');
  const versionMatch = /^v(\d+)$/.exec(headerParts[0] ?? '');
  if (!versionMatch) {
    return { ok: false, error: 'Cabecera inválida: debe empezar con "v1.".' };
  }
  const version = parseInt(versionMatch[1], 10);

  const dimsMatch = /^(\d+)x(\d+)$/.exec(headerParts[1] ?? '');
  if (!dimsMatch) {
    return { ok: false, error: 'Dimensiones inválidas en cabecera (ej. 32x32).' };
  }
  const cols = parseInt(dimsMatch[1], 10);
  const rows = parseInt(dimsMatch[2], 10);
  if (cols < 1 || rows < 1 || cols > 200 || rows > 200) {
    return { ok: false, error: 'Dimensiones fuera de rango.' };
  }

  let gravityAngle = 0;
  let slime: LevelData['slime'];
  let vortexLedger: LevelData['vortexLedger'];
  let vortexInventory: LevelData['vortexInventory'];
  const warnings: string[] = [];
  let extras: LevelExtras = {};
  let savedChests: EncodedChest[] | undefined;
  for (let i = 2; i < headerParts.length; i++) {
    const extra = headerParts[i];
    const pos = /^s(\d+)_(\d+)$/.exec(extra);
    if (pos) slime = { x: Number(pos[1]), y: Number(pos[2]) };
    if (extra.startsWith('x')) {
      try {
        const { savedChests: tokens, ...rest } = JSON.parse(decodeSignText(extra.slice(1)));
        extras = rest;
        savedChests = (tokens as string[] | undefined)?.flatMap((token) => {
          const tile: EncodedTile = { col: 0, rowFromBottom: 0 };
          parseSubToken(token, tile, warnings);
          return tile.fixed?.kind === 'chest' ? [tile.fixed] : [];
        });
      } catch {
        warnings.push('Datos adicionales ilegibles.');
      }
    }
    if (extra.startsWith('g')) {
      const g = parseFloat(extra.slice(1));
      if (Number.isFinite(g)) gravityAngle = g;
    }
    if (extra.startsWith('v') && extra.length > 1) {
      const ledger: Partial<Record<string, number>> = {};
      for (const item of extra.slice(1).split(',')) {
        const dash = item.lastIndexOf('-');
        if (dash <= 0) continue;
        const key = item.slice(0, dash);
        const cnt = parseInt(item.slice(dash + 1), 10);
        if (key && Number.isFinite(cnt) && cnt > 0) ledger[key] = cnt;
      }
      if (Object.keys(ledger).length > 0) vortexLedger = ledger;
    }
    if (extra.startsWith('i') && extra.length > 1) {
      const inv: Partial<Record<string, number>> = {};
      for (const item of extra.slice(1).split(',')) {
        const dash = item.lastIndexOf('-');
        if (dash <= 0) continue;
        const key = item.slice(0, dash);
        const cnt = parseInt(item.slice(dash + 1), 10);
        if (key && Number.isFinite(cnt) && cnt > 0) inv[key] = cnt;
      }
      if (Object.keys(inv).length > 0) vortexInventory = inv;
    }
  }

  const body = cleaned.slice(firstSemi + 1);
  const tiles: EncodedTile[] = [];

  if (body) {
    const rowStrings = body.split(';;');
    // Si el archivo termina con ';;', la última entrada es vacía
    if (rowStrings.length > 0 && rowStrings[rowStrings.length - 1] === '') {
      rowStrings.pop();
    }

    for (let r = 0; r < rowStrings.length && r < rows; r++) {
      const rowStr = rowStrings[r];
      if (!rowStr) continue;
      const entries = rowStr.split(';');
      let col = 0;

      for (const entry of entries) {
        if (col >= cols) break;
        const starIdx = entry.indexOf('*');
        let cellCode = entry;
        let repeat = 1;
        if (starIdx !== -1) {
          cellCode = entry.slice(0, starIdx);
          const parsedRep = parseInt(entry.slice(starIdx + 1), 10);
          if (!Number.isFinite(parsedRep) || parsedRep < 1) {
            warnings.push(`Repetición inválida: ${entry}`);
            continue;
          }
          repeat = Math.min(parsedRep, cols - col);
        }

        // Permitir espacio si alguien lo escribió manualmente
        const normalized = cellCode === ' ' || cellCode === '' ? TILE_CODES.EMPTY : cellCode;

        if (normalized !== TILE_CODES.EMPTY) {
          const subParts = normalized.split('+');
          for (let k = 0; k < repeat; k++) {
            const tile: EncodedTile = { col: col + k, rowFromBottom: r };
            for (const sub of subParts) {
              parseSubToken(sub, tile, warnings);
            }
            if (tile.fixed || tile.signText !== undefined || tile.buffer || tile.fullMat !== undefined || (tile.loose && tile.loose.length > 0)) {
              tiles.push(tile);
            }
          }
        }
        col += repeat;
      }
    }
  }

  return {
    ok: true,
    data: { version, cols, rows, gravityAngle, slime, vortexLedger, vortexInventory, ...extras, savedChests, tiles },
    warnings,
  };
}
