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

export function generateMine(opt: MineOptions): { data: LevelData; report: string } {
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

  // 6. Depósitos sueltos (con apoyo debajo) y plantas (sobre terreno)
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
  scatter('plant', plants, 'air');
  scatter('sand', blocks(bioma.arena), 'terrain');
  scatter('rock', special.piedra ?? Math.round(value(bioma.piedra)), 'terrain');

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
  const tiles: EncodedTile[] = [];
  grid.forEach((cell, i) => {
    if (cell === 'air') return;
    const col = i % cols;
    const y = Math.floor(i / cols);
    const tile: EncodedTile = { col, rowFromBottom: rows - 1 - y };
    if (cell === 'terrain') tile.fixed = { kind: 'terrain', mat: terrainAt(col, y) };
    else if (cell === 'plant') {
      tile.fixed = { kind: 'plant', creative: false, segment: 1, leavesSpawned: int(1, 4), spawnedMix: false };
    } else tile.loose = [{ mat: loose[cell], count: full[i] ? TILE_SIZE * TILE_SIZE : int(pMin, pMax) }];
    tiles.push(tile);
  });

  const pct = (c: Cell) => Math.round((count(c) * 100) / total);
  const report =
    `Aire ${pct('air')} % (pedido ${Math.round(value(bioma.aire))}) · agua ${count('water')}` +
    ` · lava ${count('lava')} · piedra ${count('rock')} · arena ${count('sand')}` +
    ` · plantas ${count('plant')} · pozo ${deepPool ? 'sí' : 'no'}`;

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
