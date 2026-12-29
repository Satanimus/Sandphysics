import type { ForgeShape, HopperDirection, HopperMode } from './types';
import {
  ACID,
  COAL,
  COMPOST,
  COPPER,
  GAS,
  GOLD,
  IRON,
  LAVA,
  LEAVES,
  MIX,
  MOLTEN_COPPER,
  MOLTEN_GOLD,
  MOLTEN_IRON,
  MOLTEN_QUARTZ,
  MUD,
  OIL,
  QUARTZ,
  ROCK,
  SAND,
  SNOW,
  STEAM,
  WATER,
  type PaintableMat,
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
 *  Nota: La vida de los bloques de terreno (B) NO se guarda; siempre inician al máximo.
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
  // Próximos elementos: 23, 24...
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
  | { kind: 'hopper'; mode: HopperMode; dir: HopperDirection; out: HopperDirection }
  | { kind: 'conveyor'; dir: -1 | 1; filterMats: PaintableMat[] }
  | { kind: 'hole'; mat: PaintableMat | null }
  | { kind: 'portal'; side: 'a' | 'b'; pairId: number }
  | { kind: 'forge'; dir: HopperDirection; shape: ForgeShape; mat: PaintableMat; count: number }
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
  /** Cuadrante 5×5 completo de un solo elemento (código A<el>) */
  fullMat?: PaintableMat;
  /** Conteo de partículas sueltas en cuadrante parcial/mixto (código Z...) */
  loose?: LooseCount[];
}

export interface LevelData {
  version: number;
  cols: number;
  rows: number;
  gravityAngle: number;
  /** Posición del slime en píxeles; `y` se mide desde el suelo */
  slime?: { x: number; y: number };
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

function encodeCell(tile: EncodedTile | undefined): string {
  if (!tile) return TILE_CODES.EMPTY;
  const parts: string[] = [];
  if (tile.fixed) parts.push(encodeFixedTile(tile.fixed));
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
  const header = `v${FORMAT_VERSION}.${data.cols}x${data.rows}${gravPart}${slimePart};`;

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
  for (let i = 2; i < headerParts.length; i++) {
    const extra = headerParts[i];
    const pos = /^s(\d+)_(\d+)$/.exec(extra);
    if (pos) slime = { x: Number(pos[1]), y: Number(pos[2]) };
    if (extra.startsWith('g')) {
      const g = parseFloat(extra.slice(1));
      if (Number.isFinite(g)) gravityAngle = g;
    }
  }

  const body = cleaned.slice(firstSemi + 1);
  const warnings: string[] = [];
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
            if (tile.fixed || tile.fullMat !== undefined || (tile.loose && tile.loose.length > 0)) {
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
    data: { version, cols, rows, gravityAngle, slime, tiles },
    warnings,
  };
}
