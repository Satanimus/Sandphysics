export type ToolMode =
  | 'sand'
  | 'wall'
  | 'terrain'
  | 'drill'
  | 'laser'
  | 'bomb'
  | 'conveyor'
  | 'hopper'
  | 'emitter'
  | 'portal'
  | 'forge'
  | 'sign'
  | 'gate'
  | 'reducer'
  | 'plant'
  | 'water'
  | 'snow'
  | 'lava'
  | 'steam'
  | 'oil'
  | 'mix'
  | 'leaves'
  | 'coal'
  | 'rock'
  | 'gold'
  | 'quartz'
  | 'iron'
  | 'copper'
  | 'obsidian'
  | 'compost'
  | 'fertilizer'
  | 'dry_fertilizer'
  | 'molten_gold'
  | 'molten_quartz'
  | 'molten_iron'
  | 'molten_copper'
  | 'molten_obsidian'
  | 'acid'
  | 'gas'
  | 'mud'
  | 'sieve'
  | 'hand'
  | 'eraser'
  | 'selector'
  | 'object'
  | 'chest'
  | 'buffer'
  | 'vortex';

export interface RigidObject {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  vx: number;
  vy: number;
  omega: number;
  r: number;
  g: number;
  b: number;
  held: boolean;
  sleeping: boolean;
  sleepTimer: number;
  ingotMetal?: ForgeMetal;
  isIngot?: boolean;
}

export type FilterElement =
  | 'sand'
  | 'water'
  | 'snow'
  | 'lava'
  | 'steam'
  | 'oil'
  | 'mix'
  | 'leaves'
  | 'coal'
  | 'rock'
  | 'gold'
  | 'quartz'
  | 'iron'
  | 'copper'
  | 'obsidian'
  | 'compost'
  | 'fertilizer'
  | 'dry_fertilizer'
  | 'molten_gold'
  | 'molten_quartz'
  | 'molten_iron'
  | 'molten_copper'
  | 'molten_obsidian'
  | 'acid'
  | 'gas'
  | 'mud';

/** Qué mueve la tolva: sólidos, líquidos (bomba) o gases */
export type HopperMode = 'solid' | 'liquid' | 'gas' | 'sieve';

export type EraseTarget = 'walls' | 'elements';

export const DEFAULT_SIGN_FONT_SIZE = 3;
export const MIN_SIGN_FONT_SIZE = 2;
export const MAX_SIGN_FONT_SIZE = 16;

export type ReducerWidth = 1 | 2 | 3 | 4;
export type ReducerOrientation = 'vertical' | 'horizontal';

export type PickedBlockConfig =
  | { tool: 'wall' }
  | { tool: 'terrain'; element: FilterElement }
  | { tool: 'laser' }
  | { tool: 'bomb' }
  | { tool: 'conveyor'; filterElements: FilterElement[]; dir: -1 | 1 }
  | { tool: 'sieve' }
  | { tool: 'hopper'; mode: Exclude<HopperMode, 'sieve'> }
  | { tool: 'emitter'; element: FilterElement | null }
  | { tool: 'portal' }
  | { tool: 'forge'; metal: ForgeMetal; dir: HopperDirection }
  | { tool: 'sign' }
  | { tool: 'gate'; open: boolean }
  | { tool: 'reducer'; width: ReducerWidth; orient: ReducerOrientation }
  | { tool: 'plant' };
export type ForgeMetal = 'gold' | 'copper' | 'iron' | 'quartz';

export const FORGE_METAL_META: Record<ForgeMetal, { label: string; color: string; line: string }> = {
  gold: { label: 'Oro', color: '#f0c438', line: '#7a5909' },
  copper: { label: 'Cobre', color: '#d48048', line: '#5e2e10' },
  iron: { label: 'Hierro', color: '#98a2b0', line: '#3b424d' },
  quartz: { label: 'Cuarzo', color: '#e8e0f4', line: '#6d5e80' },
};

/** Medida única de los lingotes forjados: 3 de alto × 5 de ancho */
export const INGOT_WIDTH = 5;
export const INGOT_HEIGHT = 3;
export const INGOT_AREA = INGOT_WIDTH * INGOT_HEIGHT;

export const INGOT_PIXEL_ART: readonly string[] = [
  '.BBBBBBBBBBBBB.',
  'BHHHHHHHHHHHHSB',
  'BHGGGGGGGGGGRSB',
  'BHGMMMDMMMDMRSB',
  'BHGMMDMMMDMMRSB',
  'BHGMDMMMDMMMRSB',
  'BHGRRRRRRRRRRSB',
  'BSSSSSSSSSSSSSB',
  '.BBBBBBBBBBBBB.',
];

export const INGOT_PIXEL_PALETTE: Record<ForgeMetal, Record<string, string>> = {
  gold: {
    B: '#1e1202',
    H: '#fff199',
    R: '#ffe066',
    D: '#fff5b8',
    M: '#e8b52c',
    G: '#8c5d06',
    S: '#a6710a',
  },
  copper: {
    B: '#1c0b03',
    H: '#ffbc8c',
    R: '#f09c62',
    D: '#ffd2ae',
    M: '#cc743c',
    G: '#6b3010',
    S: '#853c15',
  },
  iron: {
    B: '#0e1319',
    H: '#e4edf5',
    R: '#c2cdd8',
    D: '#f0f6fc',
    M: '#929dac',
    G: '#434b57',
    S: '#586270',
  },
  quartz: {
    B: '#1e1629',
    H: '#ffffff',
    R: '#f2ecfc',
    D: '#ffffff',
    M: '#ded4ee',
    G: '#7d6c96',
    S: '#9c8ab5',
  },
};

export type HopperDirection = 'up' | 'down' | 'left' | 'right';

export interface HeldBreakdownItem {
  label: string;
  color: string;
  count: number;
}

export interface SimStats {
  /** Bloques en inventario, creados en el vórtice */
  inventory: VortexInventory;
  sandCount: number;
  waterCount: number;
  snowCount: number;
  lavaCount: number;
  steamCount: number;
  oilCount: number;
  mixCount: number;
  leavesCount: number;
  coalCount: number;
  rockCount: number;
  goldCount: number;
  quartzCount: number;
  ironCount: number;
  copperCount: number;
  obsidianCount: number;
  compostCount: number;
  fertilizerCount: number;
  dryFertilizerCount: number;
  mudCount: number;
  moltenGoldCount: number;
  moltenQuartzCount: number;
  moltenIronCount: number;
  moltenCopperCount: number;
  moltenObsidianCount: number;
  acidCount: number;
  gasCount: number;
  wallCount: number;
  terrainCount: number;
  laserCount: number;
  conveyorCount: number;
  hopperCount: number;
  filterCount: number;
  holeCount: number;
  portalCount: number;
  signCount: number;
  gateCount: number;
  reducerCount: number;
  plantCount: number;
  heldCount: number;
  heldBreakdown: HeldBreakdownItem[];
}

export interface HoverInfo {
  x: number;
  y: number;
  label: string;
  color: string;
}

export const DEFAULT_GRID_WIDTH = 160;
export const DEFAULT_GRID_HEIGHT = 160;
export const MIN_GRID_SIZE = 20;
export const MAX_GRID_SIZE = 320;

export const TILE_SIZE = 5;

/** Tipo de mundo o caverna: decide el fondo y las reglas de generación */
export type Biome = 'duna' | 'arena' | 'roca';

export const MIN_TOOL_SIZE = 1;
export const MAX_TOOL_SIZE = 80;

export const DEFAULT_BRUSH_SIZE = 3;
export const DEFAULT_EXACT_BRUSH_SIZE = 10;

export const MIN_OBJECT_SIZE = 1;
export const MAX_OBJECT_SIZE = 40;
export const DEFAULT_OBJECT_WIDTH = INGOT_WIDTH;
export const DEFAULT_OBJECT_HEIGHT = INGOT_HEIGHT;

export const CHEST_SIZE = 10;
export const BUFFER_SIZE = 20;
export const DEFAULT_CHEST_WORLD_SIZE = 160;

export interface ChestBufferItem {
  element: FilterElement;
  label: string;
  color: string;
  count: number;
}

export interface ChestPopupInfo {
  key: string;
  tx: number;
  ty: number;
  name: string;
  outputMat: FilterElement | null;
  bufferItems: ChestBufferItem[];
  locked: boolean;
  unlockMat: FilterElement | null;
  unlockCount: number;
  unlockProgress: number;
}

export interface ChestNavItem {
  chestKey: string;
  name: string;
}

export const VORTEX_SIZE = 20;
export const VORTEX_ACTION_SIZE = 30;

export type VortexLedgerKey = ForgeMetal;
export type VortexLedger = Partial<Record<VortexLedgerKey, number>>;

export type VortexInventory = Partial<Record<ToolMode, number>>;

export interface VortexPopupInfo {
  key: string;
  tx: number;
  ty: number;
  ledger: VortexLedger;
  inventory: VortexInventory;
  totalCount: number;
}

export interface VortexRecipeCostItem {
  metal: ForgeMetal;
  count: number;
}

export interface VortexRecipe {
  id: string;
  label: string;
  tool: ToolMode;
  outputCount: number;
  cost: ReadonlyArray<VortexRecipeCostItem>;
}

/** Recetas del vórtice */
export const VORTEX_RECIPES: ReadonlyArray<VortexRecipe> = [
  {
    id: 'hopper',
    label: 'Tolva',
    tool: 'hopper',
    outputCount: 1,
    cost: [{ metal: 'quartz', count: 1 }],
  },
  {
    id: 'chest',
    label: 'Cofre',
    tool: 'chest',
    outputCount: 1,
    cost: [{ metal: 'gold', count: 1 }],
  },
  {
    id: 'bomb',
    label: 'Bomba',
    tool: 'bomb',
    outputCount: 1,
    cost: [{ metal: 'copper', count: 1 }],
  },
  {
    id: 'forge',
    label: 'Forja',
    tool: 'forge',
    outputCount: 1,
    cost: [{ metal: 'iron', count: 1 }],
  },
  {
    id: 'wall',
    label: 'Muro',
    tool: 'wall',
    outputCount: 1,
    cost: [{ metal: 'gold', count: 1 }],
  },
  {
    id: 'laser',
    label: 'Láser',
    tool: 'laser',
    outputCount: 1,
    cost: [{ metal: 'gold', count: 1 }],
  },
  {
    id: 'gate',
    label: 'Compuerta',
    tool: 'gate',
    outputCount: 1,
    cost: [{ metal: 'gold', count: 1 }],
  },
  {
    id: 'reducer',
    label: 'Reductor',
    tool: 'reducer',
    outputCount: 1,
    cost: [{ metal: 'gold', count: 1 }],
  },
  {
    id: 'sieve',
    label: 'Tamiz',
    tool: 'sieve',
    outputCount: 1,
    cost: [{ metal: 'gold', count: 1 }],
  },
  {
    id: 'conveyor',
    label: 'Cinta',
    tool: 'conveyor',
    outputCount: 1,
    cost: [{ metal: 'gold', count: 1 }],
  },
  {
    id: 'emitter',
    label: 'Agujero',
    tool: 'emitter',
    outputCount: 1,
    cost: [{ metal: 'gold', count: 1 }],
  },
  {
    id: 'portal',
    label: 'Portal',
    tool: 'portal',
    outputCount: 1,
    cost: [{ metal: 'gold', count: 1 }],
  },
  {
    id: 'sign',
    label: 'Cartel',
    tool: 'sign',
    outputCount: 1,
    cost: [{ metal: 'gold', count: 1 }],
  },
  {
    id: 'buffer',
    label: 'Buffer',
    tool: 'buffer',
    outputCount: 1,
    cost: [{ metal: 'gold', count: 1 }],
  },
  {
    id: 'vortex',
    label: 'Vórtice',
    tool: 'vortex',
    outputCount: 1,
    cost: [{ metal: 'gold', count: 1 }],
  },
];
