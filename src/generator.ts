import { FORMAT_VERSION, type EncodedTile, type LevelData } from './levelCodec';
import { LAVA, ROCK, SAND, WATER, type PaintableMat } from './sandEngine';
import { TILE_SIZE, type Biome } from './types';
import { BIOMAS, GENERAL, type Escala } from './rules';

export interface MineOptions {
  biome: Biome;
  level: number;
  width: number;
  height: number;
  seed: number;
}

/**
 * Afianza todas las plantas al final de la generación, después de elegir terreno,
 * bloques fijos y partículas sueltas. Cada tramo de planta se extiende detrás de
 * aire o partículas (sin borrarlas) hasta tocar un bloque fijo no-planta (terreno,
 * muro, tolva, cinta, forja, etc.) o el borde superior/inferior de la pantalla.
 */
function anchorPlantsInTiles(
  tileMap: Map<string, EncodedTile>,
  cols: number,
  rows: number,
  int: (min: number, max: number) => number,
  rnd: () => number,
  prefer: 'down' | 'nearest'
): number {
  const keyOf = (col: number, r: number) => `${col},${r}`;
  const isSolidAnchor = (col: number, r: number): boolean => {
    if (r < 0 || r >= rows) return true; // borde inferior o superior de la pantalla
    const f = tileMap.get(keyOf(col, r))?.fixed;
    return f !== undefined && f.kind !== 'plant';
  };
  const isPlantAt = (col: number, r: number): boolean =>
    tileMap.get(keyOf(col, r))?.fixed?.kind === 'plant';

  let added = 0;
  const ensurePlantAt = (col: number, r: number) => {
    const key = keyOf(col, r);
    let tile = tileMap.get(key);
    if (!tile) {
      tile = { col, rowFromBottom: r };
      tileMap.set(key, tile);
    }
    if (!tile.fixed) {
      tile.fixed = {
        kind: 'plant',
        creative: false,
        segment: 1,
        leavesSpawned: int(1, 4),
        spawnedMix: false,
      };
      added++;
    }
  };

  const plantCols = new Set<number>();
  for (const tile of tileMap.values()) {
    if (tile.fixed?.kind === 'plant') plantCols.add(tile.col);
  }

  for (const col of plantCols) {
    const getRuns = () => {
      const runs: Array<{ bottom: number; top: number; anchored: boolean }> = [];
      let r = 0;
      while (r < rows) {
        if (!isPlantAt(col, r)) {
          r++;
          continue;
        }
        const bottom = r;
        while (r + 1 < rows && isPlantAt(col, r + 1)) r++;
        const top = r;
        const anchored = isSolidAnchor(col, bottom - 1) || isSolidAnchor(col, top + 1);
        runs.push({ bottom, top, anchored });
        r++;
      }
      return runs;
    };

    for (let guard = 0; guard <= rows; guard++) {
      const runs = getRuns();
      const target = runs.find((run) => !run.anchored);
      if (!target) break;

      const anchoredRows = new Set<number>();
      for (const run of runs) {
        if (!run.anchored) continue;
        for (let r = run.bottom; r <= run.top; r++) anchoredRows.add(r);
      }

      let downStop = target.bottom - 1;
      while (downStop >= 0 && !isSolidAnchor(col, downStop) && !anchoredRows.has(downStop)) {
        downStop--;
      }
      let upStop = target.top + 1;
      while (upStop < rows && !isSolidAnchor(col, upStop) && !anchoredRows.has(upStop)) {
        upStop++;
      }

      const distDown = target.bottom - 1 - downStop;
      const distUp = upStop - (target.top + 1);

      const dir: 'down' | 'up' =
        prefer === 'down'
          ? 'down'
          : distDown < distUp
            ? 'down'
            : distUp < distDown
              ? 'up'
              : rnd() < 0.5
                ? 'down'
                : 'up';

      if (dir === 'down') {
        for (let r = target.bottom - 1; r > downStop; r--) ensurePlantAt(col, r);
      } else {
        for (let r = target.top + 1; r < upStop; r++) ensurePlantAt(col, r);
      }
    }

    // Renumerar segmentos desde el extremo anclado (abajo→arriba o arriba→abajo si cuelga)
    for (const run of getRuns()) {
      const fromBottom = isSolidAnchor(col, run.bottom - 1);
      let seg = 1;
      if (fromBottom) {
        for (let r = run.bottom; r <= run.top; r++) {
          const f = tileMap.get(keyOf(col, r))?.fixed;
          if (f?.kind === 'plant') f.segment = seg++;
        }
      } else {
        for (let r = run.top; r >= run.bottom; r--) {
          const f = tileMap.get(keyOf(col, r))?.fixed;
          if (f?.kind === 'plant') f.segment = seg++;
        }
      }
    }
  }

  return added;
}

function generateDunaSurface(opt: MineOptions): { data: LevelData; report: string } {
  const cols = Math.floor(opt.width / TILE_SIZE);
  const rows = Math.floor(opt.height / TILE_SIZE);
  const total = cols * rows;
  const maxLiquidRow = Math.min(rows - 1, 14); // 15 cuadrantes inferiores: filas 0..14 desde abajo

  // Azar reproducible (mulberry32)
  let state = opt.seed >>> 0;
  const rnd = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(rnd() * (max - min + 1));

  // 1. Oasis: 1 o 2 depresiones poco profundas llenas de agua
  const oasisCount = cols >= 26 ? 2 : 1;
  const oases: Array<{ cx: number; halfW: number; waterTop: number }> = [];
  if (oasisCount === 1) {
    const cx = Math.round(cols * (0.35 + rnd() * 0.3));
    const halfW = Math.min(Math.max(2, Math.floor(cols * 0.14)), 4);
    const waterTop = Math.min(maxLiquidRow, Math.max(4, int(5, 7)));
    oases.push({ cx, halfW, waterTop });
  } else {
    const cxA = int(Math.max(4, Math.round(cols * 0.22)), Math.max(5, Math.round(cols * 0.36)));
    const cxB = int(Math.min(cols - 5, Math.round(cols * 0.64)), Math.max(cxA + 7, Math.min(cols - 5, Math.round(cols * 0.8))));
    oases.push({
      cx: cxA,
      halfW: int(2, 3),
      waterTop: Math.min(maxLiquidRow, int(4, 6)),
    });
    oases.push({
      cx: cxB,
      halfW: int(2, 3),
      waterTop: Math.min(maxLiquidRow, int(4, 7)),
    });
  }

  // 2. Perfil de dunas (estrictamente <= 14 desde abajo)
  const p1 = rnd() * Math.PI * 2;
  const p2 = rnd() * Math.PI * 2;
  const sandTop: number[] = new Array(cols);
  const waterTopAt: number[] = new Array(cols).fill(-1);

  for (let x = 0; x < cols; x++) {
    const nx = x / Math.max(1, cols - 1);
    const dune =
      6.4 +
      Math.sin(nx * Math.PI * 2.4 + p1) * 3.1 +
      Math.cos(nx * Math.PI * 5.2 + p2) * 1.4 +
      (rnd() - 0.5) * 0.9;
    let h = Math.round(Math.max(2, Math.min(maxLiquidRow - 1, dune)));

    for (const o of oases) {
      const dist = Math.abs(x - o.cx);
      if (dist <= o.halfW) {
        const bowl = Math.round(1 + (dist / Math.max(1, o.halfW)) * 1.6);
        h = Math.min(h, Math.max(1, bowl));
        waterTopAt[x] = Math.max(waterTopAt[x], o.waterTop);
      } else if (dist <= o.halfW + 2) {
        // Bordes arenosos que contienen el oasis (siempre <= 14)
        h = Math.min(maxLiquidRow, Math.max(h, o.waterTop + 1));
      }
    }
    sandTop[x] = Math.min(maxLiquidRow, h);
  }

  // Asegurar que la arena alcance al menos una cresta llamativa dentro de los 15 cuadrantes inferiores
  const maxSandRow = Math.max(...sandTop);
  if (maxSandRow < Math.min(maxLiquidRow, 10)) {
    const bump = Math.min(maxLiquidRow - maxSandRow, 3);
    for (let x = 0; x < cols; x++) {
      if (waterTopAt[x] < 0) sandTop[x] = Math.min(maxLiquidRow, sandTop[x] + bump);
    }
  }

  // 3. Dos cuadrantes inferiores con bloques de terreno de arena casi completos
  const terrainMap = new Uint8Array(cols * 2); // idx = rowFromBottom * cols + x
  terrainMap.fill(1);
  // Dejar pequeños huecos naturales en la fila 1 (y ocasionalmente 1 en fila 0) para que no sea un bloque rígido 100%
  const row1Gaps = Math.max(1, Math.min(4, Math.round(cols * 0.08)));
  for (let i = 0; i < row1Gaps; i++) {
    const gx = int(1, Math.max(1, cols - 2));
    terrainMap[cols + gx] = 0;
  }
  if (cols >= 12) {
    // Como mucho 1 pequeño hueco en la fila 0 fuera de las paredes de oasis
    for (let attempt = 0; attempt < 20; attempt++) {
      const gx = int(1, cols - 2);
      if (waterTopAt[gx] < 0) {
        terrainMap[gx] = 0;
        break;
      }
    }
  }

  // 4. Construir cuadrantes de terreno, arena y agua (arena y agua solo en filas 0..14)
  const tileMap = new Map<string, EncodedTile>();
  const getTile = (col: number, rowFromBottom: number): EncodedTile => {
    const key = `${col},${rowFromBottom}`;
    let t = tileMap.get(key);
    if (!t) {
      t = { col, rowFromBottom };
      tileMap.set(key, t);
    }
    return t;
  };

  let terrainCount = 0;
  let sandCount = 0;
  let waterCount = 0;
  let plantCount = 0;

  for (let x = 0; x < cols; x++) {
    const st = sandTop[x];
    const wt = waterTopAt[x];
    for (let r = 0; r <= maxLiquidRow; r++) {
      if (r < 2 && terrainMap[r * cols + x] === 1) {
        getTile(x, r).fixed = { kind: 'terrain', mat: SAND };
        terrainCount++;
        continue;
      }
      if (r <= st) {
        const isCrest = r === st;
        const count = isCrest ? int(14, TILE_SIZE * TILE_SIZE) : TILE_SIZE * TILE_SIZE;
        getTile(x, r).loose = [{ mat: SAND, count }];
        sandCount++;
      } else if (wt >= 0 && r <= wt) {
        const isSurface = r === wt;
        const count = isSurface ? int(18, TILE_SIZE * TILE_SIZE) : TILE_SIZE * TILE_SIZE;
        getTile(x, r).loose = [{ mat: WATER, count }];
        waterCount++;
      }
    }
  }

  // 5. Plantas grandes: columnas verticales altas en orillas de oasis y dunas
  const usedCols = new Set<number>();
  const plantAnchors: Array<{ col: number; tall: number }> = [];
  const addPlant = (col: number, tall: number, allowClose = false) => {
    if (col < 1 || col >= cols - 1 || usedCols.has(col)) return false;
    if (!allowClose) {
      for (const prev of usedCols) {
        if (Math.abs(prev - col) < 3) return false;
      }
    }
    const baseRow = Math.max(2, Math.min(rows - 3, sandTop[col]));
    const maxAllowedTall = Math.max(4, rows - 2 - baseRow);
    const height = Math.max(4, Math.min(maxAllowedTall, tall));
    if (height < 4) return false;

    usedCols.add(col);
    plantAnchors.push({ col, tall: height });
    // 1 mix al azar por cada tramo de 5 bloques de planta
    const mixRows = new Set<number>();
    for (let start = 1; start <= height; start += 5) {
      const end = Math.min(height, start + 4);
      if (end - start + 1 >= 3) {
        mixRows.add(int(start, end));
      }
    }
    for (let seg = 1; seg <= height; seg++) {
      const r = baseRow + seg - 1;
      if (r >= rows) break;
      getTile(col, r).fixed = {
        kind: 'plant',
        creative: false,
        segment: seg,
        leavesSpawned: int(1, 4),
        spawnedMix: mixRows.has(seg),
      };
      plantCount++;
    }
    return true;
  };

  // Enmarcar los oasis con plantas grandes (y un brote gemelo algo menor)
  for (const o of oases) {
    const leftBank = o.cx - o.halfW - 1;
    const rightBank = o.cx + o.halfW + 1;
    if (addPlant(leftBank, int(10, 16))) {
      if (rnd() < 0.65) addPlant(leftBank - 1, int(6, 10), true);
    }
    if (addPlant(rightBank, int(9, 15))) {
      if (rnd() < 0.65) addPlant(rightBank + 1, int(6, 9), true);
    }
  }

  // Añadir plantas altas adicionales sobre crestas de arena
  const extraTargets = Math.max(1, Math.min(4, Math.floor(cols / 9)));
  for (let attempt = 0; attempt < 40 && plantAnchors.length < oases.length * 2 + extraTargets; attempt++) {
    const c = int(2, Math.max(2, cols - 3));
    if (waterTopAt[c] >= 0) continue;
    addPlant(c, int(7, 13));
  }

  // 6. Afianzamiento final: extender cada planta hacia abajo detrás de las partículas hasta terreno sólido o borde inferior
  plantCount += anchorPlantsInTiles(tileMap, cols, rows, int, rnd, 'down');

  const tiles = Array.from(tileMap.values());
  const occupied = tileMap.size;
  const airPct = Math.round(((total - occupied) * 100) / total);

  // Ubicar el slime sobre la superficie en el centro
  const slimeCol = Math.floor(cols / 2);
  const slimeSurfaceRow = Math.max(sandTop[slimeCol], waterTopAt[slimeCol]) + 2;
  const slimeYFromBottom = Math.min(opt.height - TILE_SIZE * 2, (slimeSurfaceRow + 0.5) * TILE_SIZE);

  const report =
    `Aire ${airPct} % · terreno arena ${terrainCount}/${cols * 2} · arena ${sandCount}` +
    ` · agua ${waterCount} · plantas ${plantCount} (${plantAnchors.length} grandes)`;

  return {
    data: {
      version: FORMAT_VERSION,
      cols,
      rows,
      gravityAngle: 0,
      biome: 'duna',
      bgSeed: opt.seed,
      slime: { x: (slimeCol + 0.5) * TILE_SIZE, y: Math.round(slimeYFromBottom) },
      tiles,
    },
    report,
  };
}

export function generateMine(opt: MineOptions): { data: LevelData; report: string } {
  if (opt.biome === 'duna') return generateDunaSurface(opt);
  const bioma = BIOMAS[opt.biome];
  const cols = Math.floor(opt.width / TILE_SIZE);
  const rows = Math.floor(opt.height / TILE_SIZE);
  const total = cols * rows;

  // Azar reproducible (mulberry32)
  let state = opt.seed >>> 0;
  const rnd = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(rnd() * (max - min + 1));

  const step = opt.level - bioma.niveles[0];
  const special = bioma.especiales[opt.level] ?? {};
  const value = (e: Escala) => Math.max(0, e.base + (e.porNivel ?? 0) * step);
  const blocks = (e: Escala) => Math.round((total * value(e)) / 100);

  type Cell = 'terrain' | 'air' | 'water' | 'lava' | 'sand' | 'rock' | 'plant';
  const grid: Cell[] = new Array<Cell>(total).fill('terrain');
  const locked = new Uint8Array(total);
  const full = new Uint8Array(total);
  const count = (c: Cell) => grid.reduce((n, v) => n + (v === c ? 1 : 0), 0);
  const inside = (x: number, y: number) => x >= 0 && x < cols && y >= 0 && y < rows;
  const neighbors = (i: number) => {
    const x = i % cols;
    const y = Math.floor(i / cols);
    return [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]
      .filter(([a, b]) => inside(a, b))
      .map(([a, b]) => b * cols + a);
  };
  const open = (i: number) => {
    if (!locked[i]) grid[i] = 'air';
  };

  // 1. Entrada libre arriba al centro
  const ex = Math.floor(cols / 2) - 2;
  for (let y = 0; y < 4; y++) for (let x = ex; x < ex + 5; x++) if (inside(x, y)) grid[y * cols + x] = 'air';

  // 2. Recipientes de líquido: interior con suelo y paredes de terreno bloqueados
  const basin = (cell: Cell, w: number, h: number): boolean => {
    for (let attempt = 0; attempt < 300; attempt++) {
      const x0 = int(1, Math.max(1, cols - w - 1));
      const y0 = int(5, Math.max(5, rows - h - 1));
      let free = x0 + w < cols && y0 + h < rows;
      for (let y = y0; free && y <= y0 + h; y++) {
        for (let x = x0 - 1; free && x <= x0 + w; x++) {
          free = grid[y * cols + x] === 'terrain' && !locked[y * cols + x];
        }
      }
      if (!free) continue;
      for (let y = y0; y <= y0 + h; y++) {
        for (let x = x0 - 1; x <= x0 + w; x++) {
          const i = y * cols + x;
          locked[i] = 1;
          if (y < y0 + h && x >= x0 && x < x0 + w) grid[i] = cell;
        }
      }
      return true;
    }
    return false;
  };

  let water = blocks(bioma.agua);
  const { ancho, profundidad } = GENERAL.pozo;
  let deepPool = false;
  if (water >= ancho * profundidad && basin('water', ancho, profundidad)) {
    deepPool = true;
    water -= ancho * profundidad;
    grid.forEach((c, i) => { if (c === 'water') full[i] = 1; });
  }
  while (water > 0) {
    const w = Math.min(water, int(3, 5));
    if (!basin('water', w, 1)) break;
    water -= w;
  }

  const [lavaMin, lavaMax] = special.lava ?? bioma.lava;
  const [groupMin, groupMax] = GENERAL.grupoLava;
  let lava = lavaMax > 0 ? Math.max(groupMin, int(lavaMin, lavaMax)) : 0;
  while (lava >= groupMin) {
    let w = Math.min(lava, int(groupMin, groupMax));
    if (lava - w > 0 && lava - w < groupMin) w = lava <= groupMax ? lava : lava - groupMin;
    if (!basin('lava', w, 1)) break;
    lava -= w;
  }

  // 3. Cavernas compactas
  const freeCell = () => {
    for (let attempt = 0; attempt < 500; attempt++) {
      const i = int(0, total - 1);
      if (grid[i] === 'terrain' && !locked[i]) return i;
    }
    return -1;
  };
  const grow = (start: number, size: number): number[] => {
    const cells = [start];
    const frontier = neighbors(start);
    open(start);
    while (cells.length < size && frontier.length > 0) {
      const i = frontier.splice(int(0, frontier.length - 1), 1)[0];
      if (locked[i] || grid[i] !== 'terrain') continue;
      open(i);
      cells.push(i);
      frontier.push(...neighbors(i));
    }
    return cells;
  };

  // 4. Túneles: camino más corto que esquiva los recipientes, con algo de azar
  const tunnel = (from: number, to: number) => {
    const prev = new Int32Array(total).fill(-1);
    prev[from] = from;
    const queue = [from];
    for (let n = 0; n < queue.length && prev[to] < 0; n++) {
      for (const j of neighbors(queue[n]).sort(() => rnd() - 0.5)) {
        if (prev[j] >= 0 || locked[j]) continue;
        prev[j] = queue[n];
        queue.push(j);
      }
    }
    if (prev[to] < 0) return;
    for (let i = to; i !== from; i = prev[i]) {
      for (let k = 0; k < GENERAL.anchoTunel; k++) {
        open(i);
        if (i + cols * k < total) open(i + cols * k);
      }
    }
  };

  let last = 2 * cols + ex + 2;
  for (let c = 0; c < GENERAL.cavernas.cantidad; c++) {
    const start = freeCell();
    if (start < 0) break;
    const cave = grow(start, int(GENERAL.cavernas.minBloques, GENERAL.cavernas.minBloques * 2));
    tunnel(last, start);
    last = cave[0];
  }

  // Entrada, cavernas y túneles quedan sin plantas para que sigan conectados
  const reserved = grid.map((c) => c === 'air');

  // 5. Ampliar el aire desde lo ya conectado hasta el porcentaje pedido (+ plantas)
  const plants = Math.round(blocks(bioma.plantas) * (special.factorPlantas ?? 1));
  const airTarget = Math.round((total * value(bioma.aire)) / 100);
  const frontier: number[] = [];
  grid.forEach((c, i) => { if (c === 'air') frontier.push(...neighbors(i)); });
  let air = count('air');
  const goal = Math.max(airTarget, air) + plants;
  while (air < goal && frontier.length > 0) {
    const k = int(0, frontier.length - 1);
    const i = frontier[k];
    frontier[k] = frontier[frontier.length - 1];
    frontier.pop();
    if (locked[i] || grid[i] !== 'terrain') continue;
    open(i);
    air++;
    frontier.push(...neighbors(i));
  }

  // 6. Depósitos sueltos (con apoyo debajo) y plantas libres (se afianzan al final)
  const supported = (i: number) => i + cols >= total || grid[i + cols] === 'terrain';
  const scatter = (cell: Cell, amount: number, on: Cell) => {
    const spots: number[] = [];
    grid.forEach((c, i) => {
      if (c === on && !locked[i] && !reserved[i] && supported(i)) spots.push(i);
    });
    for (let n = 0; n < amount && spots.length > 0; n++) {
      const i = spots.splice(int(0, spots.length - 1), 1)[0];
      // Sin apoyo, o dejaría sin apoyo a lo que ya está encima: se descarta
      const above = i >= cols ? grid[i - cols] : 'air';
      if (!supported(i) || (above !== 'air' && above !== 'terrain')) { n--; continue; }
      grid[i] = cell;
    }
  };
  scatter('sand', blocks(bioma.arena), 'terrain');
  scatter('rock', special.piedra ?? Math.round(value(bioma.piedra)), 'terrain');

  // Colocar plantas después de los materiales sin exigir terreno pelado debajo
  const plantSpots: number[] = [];
  grid.forEach((c, i) => {
    if (c === 'air' && !locked[i] && !reserved[i]) plantSpots.push(i);
  });
  for (let n = 0; n < plants && plantSpots.length > 0; n++) {
    const i = plantSpots.splice(int(0, plantSpots.length - 1), 1)[0];
    grid[i] = 'plant';
  }

  // 7. Convertir a cuadrantes; el terreno se reparte por manchas de 4×4 bloques
  const weight = bioma.terreno.reduce((n, [, w]) => n + w, 0);
  const patches = new Map<number, PaintableMat>();
  const terrainAt = (x: number, y: number) => {
    const key = Math.floor(y / 4) * cols + Math.floor(x / 4);
    let mat = patches.get(key);
    if (mat === undefined) {
      let roll = rnd() * weight;
      mat = (bioma.terreno.find(([, w]) => (roll -= w) < 0) ?? bioma.terreno[0])[0];
      patches.set(key, mat);
    }
    return mat;
  };
  const loose = { water: WATER, lava: LAVA, sand: SAND, rock: ROCK } as const;
  const [pMin, pMax] = GENERAL.particulasPorBloque;
  const tileMap = new Map<string, EncodedTile>();
  grid.forEach((cell, i) => {
    if (cell === 'air') return;
    const col = i % cols;
    const y = Math.floor(i / cols);
    const rowFromBottom = rows - 1 - y;
    const tile: EncodedTile = { col, rowFromBottom };
    if (cell === 'terrain') tile.fixed = { kind: 'terrain', mat: terrainAt(col, y) };
    else if (cell === 'plant') {
      tile.fixed = { kind: 'plant', creative: false, segment: 1, leavesSpawned: int(1, 4), spawnedMix: false };
    } else tile.loose = [{ mat: loose[cell], count: full[i] ? TILE_SIZE * TILE_SIZE : int(pMin, pMax) }];
    tileMap.set(`${col},${rowFromBottom}`, tile);
  });

  // 8. Afianzamiento final: extender cada planta flotante detrás de las partículas hasta un bloque sólido o borde
  const totalPlants = count('plant') + anchorPlantsInTiles(tileMap, cols, rows, int, rnd, 'nearest');
  const tiles = Array.from(tileMap.values());

  const pct = (c: Cell) => Math.round((count(c) * 100) / total);
  const report =
    `Aire ${pct('air')} % (pedido ${Math.round(value(bioma.aire))}) · agua ${count('water')}` +
    ` · lava ${count('lava')} · piedra ${count('rock')} · arena ${count('sand')}` +
    ` · plantas ${totalPlants} · pozo ${deepPool ? 'sí' : 'no'}`;

  return {
    data: {
      version: FORMAT_VERSION,
      cols,
      rows,
      gravityAngle: 0,
      biome: opt.biome,
      bgSeed: opt.seed,
      slime: { x: (ex + 2.5) * TILE_SIZE, y: (rows - 2) * TILE_SIZE },
      tiles,
    },
    report,
  };
}
