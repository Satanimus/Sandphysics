import {
  BUFFER_SIZE,
  CHEST_SIZE,
  DEFAULT_CHEST_WORLD_SIZE,
  DEFAULT_SIGN_FONT_SIZE,
  MAX_OBJECT_SIZE,
  MAX_SIGN_FONT_SIZE,
  MIN_OBJECT_SIZE,
  MIN_SIGN_FONT_SIZE,
  TILE_SIZE,
  type ChestBufferItem,
  type ChestPopupInfo,
  type FilterElement,
  type HeldBreakdownItem,
  type HoverInfo,
  type HopperDirection,
  type HopperMode,
  type ReducerOrientation,
  type ReducerWidth,
  type RigidObject,
  type SimStats,
  INGOT_AREA,
  INGOT_HEIGHT,
  INGOT_WIDTH,
  type Biome,
  type ForgeMetal,
  VORTEX_SIZE,
  VORTEX_ACTION_SIZE,
  VORTEX_RECIPES,
  type ToolMode,
  type VortexInventory,
  type VortexLedger,
  type VortexLedgerKey,
  type VortexPopupInfo,
} from './types';
import { paintBackdrop } from './backdrop';
import type {
  EncodedChest,
  TileState, EncodedFixedTile, EncodedTile, LevelData, LooseCount } from './levelCodec';

export const GRID_SIZE = 160;
export const EMPTY = 0;
export const SAND = 1;
export const WALL = 2;
export const WATER = 3;
export const SNOW = 4;
export const CONVEYOR = 5;
export const LAVA = 6;
export const STEAM = 7;
export const OIL = 8;
export const FIRE = 9;
export const MIX = 10;
export const SPARK = 11;
export const LEAVES = 12;
export const COAL = 13;
export const ACID = 14;
export const GAS = 15;
export const COMPOST = 16;
export const ROCK = 17;
export const GOLD = 18;
export const QUARTZ = 19;
export const IRON = 20;
export const COPPER = 21;
export const MOLTEN_GOLD = 22;
export const MOLTEN_QUARTZ = 23;
export const MOLTEN_IRON = 24;
export const MOLTEN_COPPER = 25;
export const MUD = 26;
export const OBSIDIAN = 27;
export const MOLTEN_OBSIDIAN = 28;
export const FERTILIZER = 29;
export const DRY_FERTILIZER = 30;

const PLANT_SPROUT_MIN_TICKS = 300; // 5 s a 60 pasos/s
const PLANT_SPROUT_MAX_TICKS = 600; // 10 s a 60 pasos/s
const PLANT_LIFE = 1; // s de taladro o láser por bloque
const PLANT_CASCADE_STEP = 0.06; // s entre bloques en cascada

const isMeltableOre = (m: number): boolean =>
  m === GOLD || m === QUARTZ || m === IRON || m === COPPER || m === OBSIDIAN;

const isMoltenLiquid = (m: number): boolean =>
  m === MOLTEN_GOLD || m === MOLTEN_QUARTZ || m === MOLTEN_IRON || m === MOLTEN_COPPER || m === MOLTEN_OBSIDIAN;

const isFertilizer = (m: number): boolean => m === FERTILIZER || m === DRY_FERTILIZER;

const isHeavyGranular = (m: number): boolean =>
  m === SAND || m === COAL || m === ROCK || m === COMPOST || m === FERTILIZER || m === DRY_FERTILIZER || isMeltableOre(m);

const moltenFormOf = (m: number): PaintableMat | null => {
  if (m === GOLD) return MOLTEN_GOLD;
  if (m === QUARTZ) return MOLTEN_QUARTZ;
  if (m === IRON) return MOLTEN_IRON;
  if (m === COPPER) return MOLTEN_COPPER;
  if (m === OBSIDIAN) return MOLTEN_OBSIDIAN;
  return null;
};

export interface ConveyorTile {
  tx: number;
  ty: number;
  dir: -1 | 1;
}

export interface HopperTile {
  tx: number;
  ty: number;
  /** Sentido en que empuja el material */
  dir: HopperDirection;
  /** Lado por el que entrega; difiere de `dir` en los bloques de giro */
  out: HopperDirection;
  mode: HopperMode;
  /** Solo tamiz: acumulado propio y último tick en que absorbió */
  sieve?: SieveState;
  lastAbsorb?: number;
}

/** Ingredientes y productos de un tamiz */
interface SieveState {
  sand: number;
  water: number;
  quartz: number;
  pending: PaintableMat[];
  /** Tiene a la vez un sólido y un líquido a su alcance */
  active: boolean;
}

const SIEVE_ABSORB_TICKS = 24;
/** Alcance del tamiz hacia arriba: 3 bloques */
const SIEVE_REACH = TILE_SIZE * 3;
/** Probabilidad por pasada de que una partícula de la superficie salte */
const SIEVE_JUMP_CHANCE = 0.3;
/** Probabilidad por pasada de que una partícula cambie de sitio con una vecina */
const SIEVE_JITTER_CHANCE = 0.6;
const SIEVE_LAUNCHED = 2;
const SIEVE_RISE_GRAVITY = 0.22;
const SOLID_HAND_MATS = new Set<number>([
  SAND,
  SNOW,
  MIX,
  LEAVES,
  COAL,
  ROCK,
  GOLD,
  QUARTZ,
  IRON,
  COPPER,
  OBSIDIAN,
  COMPOST,
  FERTILIZER,
  DRY_FERTILIZER,
]);
const SIEVE_ROCK_PRODUCTS = [IRON, COPPER, IRON, MUD] as const;

/** El tamiz deja pasar sus propios productos (y los gases suben solos) */
const passesSieve = (m: number): boolean =>
  m === QUARTZ || m === GOLD || m === IRON || m === COPPER || m === MUD || m === STEAM || m === GAS;

// hopperMask: 1/2/3/4 = conducto de sólidos/líquidos/gases/tamiz, 5..8 = borde
const hopperModeOf = (v: number): HopperMode =>
  v === 1 || v === 5 ? 'solid' : v === 2 || v === 6 ? 'liquid' : v === 3 || v === 7 ? 'gas' : 'sieve';

const isHopperCargo = (m: number, mode: HopperMode): boolean =>
  mode === 'sieve'
    ? isLooseMat(m) && !passesSieve(m)
    : mode === 'solid'
    ? m === SAND || m === SNOW || m === LEAVES || m === COAL || m === ROCK || m === COMPOST || m === FERTILIZER || m === DRY_FERTILIZER || m === MIX || isMeltableOre(m)
    : mode === 'liquid'
      ? m === WATER || m === LAVA || m === OIL || m === ACID || m === MUD || isMoltenLiquid(m)
      : m === STEAM || m === GAS;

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
const HOPPER_PRESSURE_REACH = 10;
const PRESSURE_BFS_SIDE = HOPPER_PRESSURE_REACH * 2 + 1;
const PRESSURE_BFS_CELLS = PRESSURE_BFS_SIDE * PRESSURE_BFS_SIDE;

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
  | typeof MIX
  | typeof LEAVES
  | typeof COAL
  | typeof ROCK
  | typeof GOLD
  | typeof QUARTZ
  | typeof IRON
  | typeof COPPER
  | typeof OBSIDIAN
  | typeof COMPOST
  | typeof FERTILIZER
  | typeof DRY_FERTILIZER
  | typeof MOLTEN_GOLD
  | typeof MOLTEN_QUARTZ
  | typeof MOLTEN_IRON
  | typeof MOLTEN_COPPER
  | typeof MOLTEN_OBSIDIAN
  | typeof MUD
  | typeof ACID
  | typeof GAS;

export function isLooseMat(m: number): m is PaintableMat {
  return (
    m === SAND ||
    m === WATER ||
    m === SNOW ||
    m === LAVA ||
    m === STEAM ||
    m === OIL ||
    m === MIX ||
    m === LEAVES ||
    m === COAL ||
    m === ROCK ||
    m === GOLD ||
    m === QUARTZ ||
    m === IRON ||
    m === COPPER ||
    m === OBSIDIAN ||
    m === COMPOST ||
    m === FERTILIZER ||
    m === DRY_FERTILIZER ||
    m === MOLTEN_GOLD ||
    m === MOLTEN_QUARTZ ||
    m === MOLTEN_IRON ||
    m === MOLTEN_COPPER ||
    m === MOLTEN_OBSIDIAN ||
    m === MUD ||
    m === ACID ||
    m === GAS
  );
}

/** Animación de fallo: cuándo suelta el taladro y cuándo termina */
const SLIME_FAIL_DROP = 1.5;
const SLIME_FAIL_END = 3.2;

/** Segundos de taladro que aguanta cada terreno; también es el nivel que exige */
export const TERRAIN_LIFE: Record<PaintableMat, number> = {
  [STEAM]: 3,
  [GAS]: 3,
  [SNOW]: 3,
  [LEAVES]: 3,
  [WATER]: 4,
  [OIL]: 4,
  [MIX]: 4,
  [QUARTZ]: 4,
  [MOLTEN_QUARTZ]: 4,
  [SAND]: 2,
  [COMPOST]: 5,
  [FERTILIZER]: 5,
  [DRY_FERTILIZER]: 4,
  [MUD]: 5,
  [ACID]: 6,
  [COPPER]: 6,
  [MOLTEN_COPPER]: 6,
  [COAL]: 7,
  [LAVA]: 8,
  [ROCK]: 8,
  [GOLD]: 9,
  [MOLTEN_GOLD]: 9,
  [IRON]: 9,
  [MOLTEN_IRON]: 9,
  [OBSIDIAN]: 1000,
  [MOLTEN_OBSIDIAN]: 1000,
};

const TERRAIN_RGB: Record<PaintableMat, readonly [number, number, number]> = {
  [SAND]: [196, 156, 82],
  [SNOW]: [188, 200, 212],
  [MIX]: [180, 84, 190],
  [LEAVES]: [76, 140, 58],
  [COAL]: [66, 66, 74],
  [ROCK]: [96, 84, 74],
  [GOLD]: [212, 168, 42],
  [QUARTZ]: [214, 210, 224],
  [IRON]: [132, 140, 152],
  [COPPER]: [188, 108, 62],
  [OBSIDIAN]: [36, 16, 22],
  [COMPOST]: [58, 98, 44],
  [FERTILIZER]: [74, 52, 30],
  [DRY_FERTILIZER]: [148, 124, 94],
  [WATER]: [52, 122, 188],
  [OIL]: [108, 66, 156],
  [LAVA]: [196, 80, 30],
  [MOLTEN_GOLD]: [242, 198, 48],
  [MOLTEN_QUARTZ]: [236, 178, 192],
  [MOLTEN_IRON]: [142, 62, 34],
  [MOLTEN_COPPER]: [246, 172, 104],
  [MOLTEN_OBSIDIAN]: [132, 28, 30],
  [MUD]: [104, 70, 42],
  [ACID]: [140, 180, 36],
  [STEAM]: [142, 160, 176],
  [GAS]: [160, 166, 72],
};

/** Espera sin picar antes de recuperar vida, y ritmo de recuperación (vida/s) */
const TERRAIN_HEAL_DELAY = 3;
const TERRAIN_HEAL_RATE = 1;

interface TerrainTile {
  tx: number;
  ty: number;
  mat: PaintableMat;
  hp: number;
  mining: boolean;
  idle: number;
}

interface LaserTile {
  tx: number;
  ty: number;
  angle: number;
  on: boolean;
  emit: number;
  /** Terreno que alcanzó su luz y tiempo que sigue contando entre pulsos */
  hitKey: string;
  hitTime: number;
}

interface LaserDot {
  x: number;
  y: number;
  dx: number;
  dy: number;
  source: string;
}

/** Píxeles que sale el cañón, rapidez de la luz y largo de cada pulso y hueco */
const LASER_CANNON = 3;
const LASER_SPEED = 120;
const LASER_PULSE = 3;

interface BombTile {
  tx: number;
  ty: number;
  armed: boolean;
  timer: number;
  fuse: number;
  /** Activada por lava o por otra explosión: 1 s apagada, 1 s iluminada y explota (2 s) */
  fast: boolean;
}

export interface BombFlash {
  x: number;
  y: number;
  life: number;
  maxLife: number;
}

/** 1 parpadeo por segundo (3 s al hacer clic) y 2 s si la activa lava u otra explosión */
const BOMB_BLINK_PERIOD = 1.0;
const BOMB_BLINK_COUNT = 3;
const BOMB_FUSE_TIME = BOMB_BLINK_PERIOD * BOMB_BLINK_COUNT;
const BOMB_FAST_FUSE_TIME = 2.0;
const BOMB_TERRAIN_DAMAGE = 5;
const BOMB_FLASH_TIME = 0.28;

/** Esquirla puramente visual */
interface Debris {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  rgb: readonly [number, number, number];
}

export interface FilterTile {
  tx: number;
  ty: number;
  dir: -1 | 1;
  /** En orden de elección; los dos primeros dan color al tamiz */
  filterMats: PaintableMat[];
}

const FILTER_SIEVE_COLOR: Record<PaintableMat, readonly [number, number, number]> = {
  [SAND]: [229, 184, 105],
  [WATER]: [64, 152, 224],
  [SNOW]: [232, 238, 244],
  [LAVA]: [240, 102, 34],
  [STEAM]: [198, 210, 220],
  [OIL]: [132, 74, 188],
  [MIX]: [232, 114, 240],
  [LEAVES]: [92, 170, 70],
  [COAL]: [92, 92, 96],
  [ROCK]: [128, 110, 94],
  [GOLD]: [240, 196, 56],
  [QUARTZ]: [232, 224, 244],
  [IRON]: [152, 162, 176],
  [COPPER]: [212, 128, 72],
  [OBSIDIAN]: [56, 24, 30],
  [COMPOST]: [34, 78, 30],
  [FERTILIZER]: [90, 62, 34],
  [DRY_FERTILIZER]: [166, 140, 106],
  [MOLTEN_GOLD]: [255, 214, 64],
  [MOLTEN_QUARTZ]: [244, 184, 204],
  [MOLTEN_IRON]: [168, 72, 38],
  [MOLTEN_COPPER]: [255, 194, 128],
  [MOLTEN_OBSIDIAN]: [152, 34, 34],
  [MUD]: [118, 80, 48],
  [ACID]: [176, 222, 44],
  [GAS]: [206, 214, 96],
};

/** Agujeros, sin colisión. Con elemento: agujero blanco (lo crea desde el centro). Sin él: agujero negro (elimina lo que entra) */
export interface HoleTile {
  tx: number;
  ty: number;
  mat: PaintableMat | null;
}

// agujero negro: 8 revisiones de borde por segundo, en orden abajo, derecha, arriba, izquierda
const SINK_CHECKS_PER_SECOND = 8;
const SINK_SIDES: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[0, 4], [1, 4], [2, 4], [3, 4], [4, 4]],
  [[4, 0], [4, 1], [4, 2], [4, 3], [4, 4]],
  [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]],
  [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]],
];

// 10 partículas por segundo a 60 pasos por segundo
const EMIT_INTERVAL_TICKS = 6;

type PortalSide = { tx: number; ty: number } | null;

interface Forge {
  /** Esquina superior izquierda del cuadrante inferior izquierdo */
  tx: number;
  ty: number;
  dir: HopperDirection;
  metal: ForgeMetal;
  count: number;
  wait: number;
  busy: boolean;
}

const FORGE_METALS: Record<ForgeMetal, { molten: PaintableMat; solid: PaintableMat }> = {
  gold: { molten: MOLTEN_GOLD, solid: GOLD },
  copper: { molten: MOLTEN_COPPER, solid: COPPER },
  iron: { molten: MOLTEN_IRON, solid: IRON },
  quartz: { molten: MOLTEN_QUARTZ, solid: QUARTZ },
};
const FORGE_SIZE = TILE_SIZE * 2;
const FORGE_VEC: Record<HopperDirection, readonly [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

/** Pareja de portales: `a` es la entrada y `b` la salida */
export interface PortalPair {
  a: PortalSide;
  b: PortalSide;
}

export interface SignTile {
  tx: number;
  ty: number;
  text: string;
  fontSize: number;
}

export interface DefaultSignOverlay {
  innerLeft: number;
  innerTop: number;
  innerW: number;
  innerH: number;
  text: string;
  fontSize: number;
}

export interface ChestWorldSnapshot {
  biome: Biome;
  bgSeed: number;
  width: number;
  height: number;
  protectedBorder: boolean;
  gravityAngle: number;
  mat: Uint8Array;
  colR: Uint8Array;
  colG: Uint8Array;
  colB: Uint8Array;
  vx: Float32Array;
  vy: Float32Array;
  remX: Float32Array;
  remY: Float32Array;
  waterDir: Int8Array;
  fireLife: Uint8Array;
  condenseTimer: Uint8Array;
  sproutTimer: Uint16Array;
  wallTiles: Set<string>;
  terrain: Map<string, TerrainTile>;
  lasers: Map<string, LaserTile>;
  bombs: Map<string, BombTile>;
  conveyors: Map<string, ConveyorTile>;
  hoppers: Map<string, HopperTile>;
  filters: Map<string, FilterTile>;
  gates: Map<string, GateTile>;
  reducers: Map<string, ReducerTile>;
  plants: Map<string, PlantTile>;
  holes: Map<string, HoleTile>;
  forges: Map<string, Forge>;
  signs: Map<string, SignTile>;
  portals: PortalPair[];
  chests: Map<string, ChestTile>;
  buffers: Map<string, { tx: number; ty: number }>;
  bufferBlocks: Map<string, { tx: number; ty: number }>;
  vortices: Map<string, VortexTile>;
  rigidObjects: RigidObject[];
  slimeActive: boolean;
  slimeX: number;
  slimeY: number;
}

export interface VortexTile {
  id: string;
  tx: number;
  ty: number;
}

interface VortexContourPulse {
  color: readonly [number, number, number];
  startAngle: number; // 0..1 normalized
  progress: number; // 0..1
}

interface VortexOrbitSpark {
  color: readonly [number, number, number];
  angle: number;
  startRadius: number;
  speed: number;
  age: number;
  maxAge: number;
}

interface VortexBurstSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: readonly [number, number, number];
  age: number;
  maxAge: number;
}

interface VortexVisualState {
  pulses: VortexContourPulse[];
  orbits: VortexOrbitSpark[];
  bursts: VortexBurstSpark[];
  coreFlash: number;
}

export interface ChestTile {
  id: string;
  tx: number;
  ty: number;
  name: string;
  outputMat: FilterElement | null;
  bufferCounts: Partial<Record<FilterElement, number>>;
  world: ChestWorldSnapshot | null;
  locked?: boolean;
  unlockMat?: FilterElement | null;
  unlockCount?: number;
}

export interface LockedChestBufferOverlay {
  tx: number;
  ty: number;
  size: number;
  element: FilterElement;
  pending: number;
  total: number;
}

export interface ChestUnlockSparkle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  age: number;
  maxAge: number;
}

export interface ChestUnlockEffect {
  chestKey: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  /** 0..1 progreso total de la animación (brillo → explosión lenta → llave brilla → bajada → apertura) */
  progress: number;
  burstColor: string;
  targetMat: PaintableMat;
  bufferTiles: Array<{ key: string; tx: number; ty: number }>;
  sparkles: ChestUnlockSparkle[];
  explodedApplied: boolean;
  unlockedApplied: boolean;
  trailTimer: number;
}

const FILTER_ELEMENT_MAT_MAP: Record<FilterElement, PaintableMat> = {
  sand: SAND,
  water: WATER,
  snow: SNOW,
  lava: LAVA,
  steam: STEAM,
  oil: OIL,
  mix: MIX,
  leaves: LEAVES,
  coal: COAL,
  rock: ROCK,
  gold: GOLD,
  quartz: QUARTZ,
  iron: IRON,
  copper: COPPER,
  obsidian: OBSIDIAN,
  compost: COMPOST,
  fertilizer: FERTILIZER,
  dry_fertilizer: DRY_FERTILIZER,
  molten_gold: MOLTEN_GOLD,
  molten_quartz: MOLTEN_QUARTZ,
  molten_iron: MOLTEN_IRON,
  molten_copper: MOLTEN_COPPER,
  molten_obsidian: MOLTEN_OBSIDIAN,
  acid: ACID,
  gas: GAS,
  mud: MUD,
};

const MAT_TO_FILTER_ELEMENT_MAP: Partial<Record<number, FilterElement>> = Object.fromEntries(
  (Object.entries(FILTER_ELEMENT_MAT_MAP) as Array<[FilterElement, PaintableMat]>).map(([el, mat]) => [mat, el])
);

export interface GateTile {
  tx: number;
  ty: number;
  open: boolean;
}

export interface ReducerTile {
  tx: number;
  ty: number;
  width: ReducerWidth;
  orient: ReducerOrientation;
}

export interface PlantTile {
  tx: number;
  ty: number;
  creative: boolean;
  segment: number;
  leavesSpawned: number;
  spawnedMix: boolean;
  growTimer: number;
  hasGrownUp: boolean;
  pendingLeaves: number;
  pendingMix: boolean;
  variant: number;
  hp: number;
  idle: number;
  mining: boolean;
  breakTimer: number;
}

export type FixedTileSnapshot =
  | { kind: 'empty'; tx: number; ty: number }
  | { kind: 'wall'; tx: number; ty: number }
  | { kind: 'terrain'; tx: number; ty: number; mat: PaintableMat; hp: number }
  | { kind: 'laser'; tx: number; ty: number; angle: number; on: boolean }
  | { kind: 'bomb'; tx: number; ty: number; armed: boolean }
  | { kind: 'conveyor'; tx: number; ty: number; dir: -1 | 1 }
  | { kind: 'filter'; tx: number; ty: number; dir: -1 | 1; filterMats: PaintableMat[] }
  | { kind: 'hopper'; tx: number; ty: number; dir: HopperDirection; out: HopperDirection; mode: HopperMode }
  | { kind: 'hole'; tx: number; ty: number; mat: PaintableMat | null }
  | { kind: 'portal'; tx: number; ty: number; side: 'a' | 'b'; partner: { tx: number; ty: number } | null }
  | { kind: 'forge'; tx: number; ty: number; dir: HopperDirection; metal: ForgeMetal; count: number; isOrigin: boolean }
  | { kind: 'sign'; tx: number; ty: number; text: string; fontSize: number }
  | { kind: 'gate'; tx: number; ty: number; open: boolean }
  | { kind: 'reducer'; tx: number; ty: number; width: ReducerWidth; orient: ReducerOrientation }
  | { kind: 'plant'; tx: number; ty: number; creative: boolean; segment: number; leavesSpawned: number; spawnedMix: boolean };

export interface HeldGrain {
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

const LEAVES_PALETTE: PaletteStop[] = [
  { r: 74, g: 150, b: 58 },
  { r: 104, g: 178, b: 66 },
  { r: 52, g: 118, b: 48 },
  { r: 138, g: 190, b: 76 },
  { r: 38, g: 96, b: 52 },
];

const COAL_PALETTE: PaletteStop[] = [
  { r: 24, g: 24, b: 26 },
  { r: 44, g: 44, b: 48 },
  { r: 66, g: 66, b: 70 },
  { r: 34, g: 33, b: 35 },
  { r: 94, g: 94, b: 98 },
];

const ROCK_PALETTE: PaletteStop[] = [
  { r: 112, g: 110, b: 106 },
  { r: 90, g: 88, b: 84 },
  { r: 130, g: 126, b: 120 },
  { r: 78, g: 58, b: 44 },
  { r: 62, g: 46, b: 36 },
];

const ROCK_COPPER_PALETTE: PaletteStop[] = [
  { r: 184, g: 115, b: 51 },
  { r: 204, g: 128, b: 64 },
  { r: 158, g: 92, b: 44 },
];

const GOLD_PALETTE: PaletteStop[] = [
  { r: 247, g: 216, b: 78 },
  { r: 230, g: 185, b: 44 },
  { r: 201, g: 147, b: 24 },
  { r: 255, g: 236, b: 138 },
];

const QUARTZ_PALETTE: PaletteStop[] = [
  { r: 242, g: 240, b: 248 },
  { r: 220, g: 214, b: 236 },
  { r: 232, g: 220, b: 230 },
  { r: 207, g: 200, b: 222 },
  { r: 255, g: 255, b: 255 },
];

const IRON_PALETTE: PaletteStop[] = [
  { r: 155, g: 164, b: 178 },
  { r: 123, g: 132, b: 148 },
  { r: 181, g: 190, b: 202 },
  { r: 98, g: 107, b: 122 },
  { r: 207, g: 214, b: 224 },
];

const COPPER_PALETTE: PaletteStop[] = [
  { r: 217, g: 127, b: 69 },
  { r: 184, g: 97, b: 47 },
  { r: 232, g: 156, b: 98 },
  { r: 156, g: 78, b: 36 },
  { r: 240, g: 179, b: 122 },
];

const OBSIDIAN_PALETTE: PaletteStop[] = [
  { r: 16, g: 11, b: 14 },
  { r: 28, g: 15, b: 19 },
  { r: 44, g: 19, b: 24 },
  { r: 22, g: 13, b: 17 },
  { r: 62, g: 24, b: 30 },
];

const MOLTEN_GOLD_PALETTE: PaletteStop[] = [
  { r: 255, g: 228, b: 92 },
  { r: 255, g: 190, b: 40 },
  { r: 240, g: 154, b: 20 },
  { r: 255, g: 243, b: 154 },
];

const MOLTEN_QUARTZ_PALETTE: PaletteStop[] = [
  { r: 255, g: 216, b: 228 },
  { r: 242, g: 168, b: 190 },
  { r: 255, g: 184, b: 154 },
  { r: 255, g: 240, b: 244 },
];

const MOLTEN_IRON_PALETTE: PaletteStop[] = [
  { r: 176, g: 76, b: 36 },
  { r: 144, g: 56, b: 28 },
  { r: 204, g: 98, b: 44 },
  { r: 122, g: 46, b: 24 },
];

const MOLTEN_COPPER_PALETTE: PaletteStop[] = [
  { r: 255, g: 196, b: 122 },
  { r: 248, g: 168, b: 96 },
  { r: 255, g: 218, b: 156 },
  { r: 238, g: 150, b: 84 },
];

const MOLTEN_OBSIDIAN_PALETTE: PaletteStop[] = [
  { r: 122, g: 24, b: 28 },
  { r: 74, g: 16, b: 20 },
  { r: 168, g: 38, b: 34 },
  { r: 46, g: 14, b: 18 },
];

const FERTILIZER_PALETTE: PaletteStop[] = [
  { r: 62, g: 42, b: 24 },
  { r: 76, g: 52, b: 29 },
  { r: 48, g: 33, b: 19 },
  { r: 88, g: 60, b: 34 },
  { r: 66, g: 49, b: 26 },
];

const DRY_FERTILIZER_PALETTE: PaletteStop[] = [
  { r: 138, g: 115, b: 85 },
  { r: 156, g: 132, b: 100 },
  { r: 120, g: 99, b: 73 },
  { r: 172, g: 148, b: 116 },
  { r: 146, g: 124, b: 92 },
];

const COMPOST_PALETTE: PaletteStop[] = [
  { r: 24, g: 58, b: 22 },
  { r: 32, g: 70, b: 28 },
  { r: 18, g: 44, b: 17 },
  { r: 38, g: 78, b: 32 },
  { r: 28, g: 64, b: 24 },
];

const PLANT_STEM_PALETTE: PaletteStop[] = [
  { r: 30, g: 98, b: 36 },
  { r: 44, g: 138, b: 44 },
  { r: 72, g: 158, b: 38 },
  { r: 26, g: 120, b: 70 },
  { r: 62, g: 124, b: 30 },
  { r: 40, g: 162, b: 82 },
];

const GAS_BURST_PALETTE: PaletteStop[] = [
  { r: 232, g: 52, b: 34 },
  { r: 255, g: 96, b: 40 },
  { r: 178, g: 30, b: 30 },
  { r: 196, g: 230, b: 48 },
  { r: 150, g: 205, b: 40 },
  { r: 240, g: 244, b: 96 },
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

function hash2D(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

export class SandEngine {
  /** Forjas de 10×10, indexadas por su cuadrante inferior izquierdo */
  private forges = new Map<string, Forge>();
  /** Qué borra la goma */
  eraseTargets = { walls: true, elements: true, terrain: true, rigids: true };
  private portals: PortalPair[] = [];
  /** Celdas de entrada con salida: índice de la celda gemela + 1 */
  private portalMask = new Int32Array(0);
  private lastBlastTick = 0;
  private sinkMask = new Uint8Array(0);
  private holes = new Map<string, HoleTile>();
  biome: Biome = 'duna';
  bgSeed = 0;
  private flatBg = false;
  /** Color de fondo por píxel (RGB) y la clave con la que se pintó */
  private backdrop = new Uint8Array(0);
  private backdropKey = '';
  private bgR = 0;
  private bgG = 50;
  private bgB = 60;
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
  private condenseTimer: Uint8Array;
  private sproutTimer: Uint16Array;
  private updated: Uint8Array;

  private tickStamp = 1;
  private tickCount = 0;
  private seed = 1;

  private held: HeldGrain[] = [];
  private rigidObjects: RigidObject[] = [];
  private heldRigids: Array<{ id: number; ox: number; oy: number }> = [];
  private rigidMask: Int32Array;
  private nextRigidId = 1;
  private lastRigidGravAngle = 0;
  private rigidMaskDirty = false;
  private rigidForceFullDisplace = false;
  private rigidSampleCache = new Map<
    number,
    { perim: Array<[number, number]>; interior: Array<[number, number]> }
  >();
  private rigidGridCols = 0;
  private rigidGridRows = 0;
  private rigidCellHead = new Int32Array(0);
  private rigidNodeNext = new Int32Array(256);
  private rigidNodeObj = new Int32Array(256);
  private rigidNodeCount = 0;
  private rigidPairStamp = new Int32Array(64);
  private rigidPairStampId = 1;
  private activeRigidBuf: RigidObject[] = [];
  private awakeIdxBuf: number[] = [];
  private awakeFlagBuf = new Uint8Array(64);
  private rCosBuf = new Float64Array(64);
  private rSinBuf = new Float64Array(64);
  private rExBuf = new Float64Array(64);
  private rEyBuf = new Float64Array(64);
  private rRadBuf = new Float64Array(64);
  private rStartXBuf = new Float64Array(64);
  private rStartYBuf = new Float64Array(64);
  private rStartAngBuf = new Float64Array(64);
  private rHadSupBuf = new Uint8Array(64);
  private rDynBlkBuf = new Uint8Array(64);
  private rPinnedBuf = new Uint8Array(64);
  private rGroundedBuf = new Uint8Array(64);
  private rTouchedBuf = new Uint8Array(64);
  private satOverlap = 0;
  private satNx = 0;
  private satNy = 0;
  private contactXBuf = new Float64Array(8);
  private contactYBuf = new Float64Array(8);
  private contactJnBuf = new Float64Array(8);
  private contactJtBuf = new Float64Array(8);
  private granJnBuf = new Float64Array(64);
  private granJtBuf = new Float64Array(64);
  private displaceStamp: Int32Array;
  private displaceStampId = 1;
  private displaceQueue: Int32Array;
  private displaceDist: Uint8Array;
  private wallTiles = new Set<string>();
  private terrain = new Map<string, TerrainTile>();
  private debris: Debris[] = [];
  private terrainClock = 0;
  private terrainLightingEnabled = true;
  private terrainDepthBuf = new Uint8Array(0);
  private terrainLightBuf = new Uint8Array(0);
  private terrainOpenBuf = new Uint8Array(0);
  private terrainLavaBuf = new Uint8Array(0);
  private terrainVisitBuf = new Int32Array(0);
  private terrainQueueBuf = new Int32Array(0);
  private terrainCompBuf = new Int32Array(0);
  private terrainLightVisitId = 1;
  private terrainLightCols = 0;
  private terrainLightRows = 0;
  private terrainLightPhaseY = 0;
  private terrainMask: Uint8Array;
  private terrainVersion = 1;
  private terrainMaskVersion = -1;

  // Personaje principal: slime azul adaptable (base 10×10 px)
  private slimeActive = false;
  private slimeX = 0;
  private slimeY = 0;
  private slimeVx = 0;
  private slimeVy = 0;
  private slimeW = 10;
  private slimeH = 10;
  private slimeTargetX: number | null = null;
  private slimeTargetY: number | null = null;
  private static readonly SLIME_MINE_REACH = 12.2;
  private static readonly SLIME_MINE_STOP_DIST = 11.4;
  private slimeMineKey: string | null = null;
  /** Niveles elegidos en los popups de taladro y láser */
  drillLevel = 1;
  laserLevel = 1;
  /** Segundos de la animación de fallo del taladro (-1 = inactiva) */
  private slimeFailT = -1;
  private slimeFailKey = '';
  /** Bloque que el slime ya rechazó: no se reintenta hasta una nueva pulsación */
  private slimeRefusedKey = '';
  private slimeDrop = { x: 0, y: 0, ux: 0, uy: 1, fall: 0 };
  private slimeMineX = 0;
  private slimeMineY = 0;
  private slimeMiningNow = false;
  private slimeMineRepathTimer = 0;
  private slimeJumpCount = 0;
  private slimeWasNearSurface = false;
  private slimeLastJumpTime = -999;
  private slimeGravVisualAngle = Math.PI * 0.5;
  private slimeBaseAngle = Math.PI * 0.5;
  private slimeSupX = 0;
  private slimeSupY = 1;
  private slimeHasSupport = false;
  private slimeFacing: -1 | 1 = 1;
  private slimeTime = 0;
  private slimeSquash = 0;
  private slimeGrounded = false;
  private slimeDragging = false;
  /** Se soltó la mano y aún quedan cosas dentro del slime */
  private slimeReleasing = false;
  /** Momento en que el slime se llenó al 100 %, o -1 */
  private slimeFullSince = -1;
  private slimeHolding = false;
  private slimeHoldX = 0;
  private slimeHoldY = 0;
  private slimeWebActive = false;
  private slimeWebX = 0;
  private slimeWebY = 0;
  private slimeWebLen = 0;
  private slimeWebAngle = 0;
  private slimeWebOmega = 0;
  private slimeWebStartDist = 0;
  private slimeWebSpeed = 0;
  /** Impulso extra mientras el dedo sigue jalando */
  private slimeWebPull = 0;
  private slimeWebVisualCurve = 0;
  private slimeLaunched = false;
  private slimeStickTimer = 0;
  private slimeStickSide: 'none' | 'floor' | 'wall' | 'ceiling' = 'none';
  private slimeStickSupX = 0;
  private slimeStickSupY = 1;
  private slimePath: number[] = [];
  private slimePathIdx = 0;
  private slimePathTargetCell = -1;
  private slimePathTerrainVer = -1;
  private slimePathGravAngle = -999;
  private slimeBfsQueue = new Int32Array(0);
  private slimeBfsPrev = new Int32Array(0);
  private slimeBfsStamp = new Int32Array(0);
  private slimeBfsStampId = 1;

  private lasers = new Map<string, LaserTile>();
  private laserDots: LaserDot[] = [];
  private bombs = new Map<string, BombTile>();
  private bombFlashes: BombFlash[] = [];
  private conveyors = new Map<string, ConveyorTile>();
  private hoppers = new Map<string, HopperTile>();
  private hopperMask: Uint8Array;
  /** Celda interior a la que pasa lo que cae en cada píxel de borde */
  private hopperInward = new Int32Array(0);
  /** Índice + 1 en `sieveStates` para cada celda del tamiz y los 3 cuadrantes de encima */
  private sieveZone = new Int32Array(0);
  private sieveStates: SieveState[] = [];
  private rockYield = 0;
  private gasCondenseCount = 0;
  private hopperDriving = false;
  private pressureVisited = new Int32Array(PRESSURE_BFS_CELLS);
  private pressureStamp = 0;
  private pressureQueue = new Int32Array(PRESSURE_BFS_CELLS);
  private pressureParent = new Int16Array(PRESSURE_BFS_CELLS);
  private pressureDist = new Uint8Array(PRESSURE_BFS_CELLS);
  private pressurePath = new Int32Array(HOPPER_PRESSURE_REACH + 2);
  private pressureRev = new Int32Array(HOPPER_PRESSURE_REACH + 2);
  private filters = new Map<string, FilterTile>();
  private filterMask: Uint32Array;
  private gates = new Map<string, GateTile>();
  /** 0 = sin compuerta, 1 = abierta (paso libre), 2 = cerrada (bloquea todo) */
  private gateMask: Uint8Array;
  private reducers = new Map<string, ReducerTile>();
  private plants = new Map<string, PlantTile>();
  private signs = new Map<string, SignTile>();
  private signVersion = 0;
  private signRenderVersion = -1;
  signImageData: ImageData;
  private signPixels: Uint8ClampedArray;
  private defaultSignMask: Uint8Array;
  private defaultSignOverlays: DefaultSignOverlay[] = [];
  private chests = new Map<string, ChestTile>();
  private chestIdSeq = 1;
  private chestUnlockEffects: ChestUnlockEffect[] = [];
  onSavedChestRemoved?: (chest: ChestTile) => void;
  private buffers = new Map<string, { tx: number; ty: number }>();
  private bufferBlocks = new Map<string, { tx: number; ty: number }>();
  private bufferVersion = 0;
  private vortices = new Map<string, VortexTile>();
  private vortexIdSeq = 1;
  private vortexLedger: VortexLedger = {};
  private vortexInventory: VortexInventory = {};
  private vortexVisuals = new Map<string, VortexVisualState>();
  onSavedVortexRemoved?: (vortex: VortexTile) => void;
  protectedBorder = false;
  private sandCount = 0;
  private waterCount = 0;
  private snowCount = 0;
  private lavaCount = 0;
  private steamCount = 0;
  private oilCount = 0;
  private leavesCount = 0;
  private coalCount = 0;
  private rockCount = 0;
  private goldCount = 0;
  private quartzCount = 0;
  private ironCount = 0;
  private copperCount = 0;
  private obsidianCount = 0;
  private compostCount = 0;
  private fertilizerCount = 0;
  private dryFertilizerCount = 0;
  private mudCount = 0;
  private moltenGoldCount = 0;
  private moltenQuartzCount = 0;
  private moltenIronCount = 0;
  private moltenCopperCount = 0;
  private moltenObsidianCount = 0;
  private acidCount = 0;
  private gasCount = 0;
  private mixCount = 0;
  private fireCount = 0;
  private sparkCount = 0;
  private paintCounter = 0;
  private triggeredRecipes = new Set<string>();

  private markRecipeTriggered(recipeId: string): void {
    this.triggeredRecipes.add(recipeId);
  }

  consumeTriggeredRecipes(): string[] {
    if (this.triggeredRecipes.size === 0) return [];
    const list = Array.from(this.triggeredRecipes);
    this.triggeredRecipes.clear();
    return list;
  }

  private unlockedCraftToolsQueue = new Set<ToolMode>();

  consumeUnlockedCraftTools(): ToolMode[] {
    if (this.unlockedCraftToolsQueue.size === 0) return [];
    const list = Array.from(this.unlockedCraftToolsQueue);
    this.unlockedCraftToolsQueue.clear();
    return list;
  }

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
  slimeImageData: ImageData;
  private slimePixels: Uint8ClampedArray;
  private slimePrevMinX = 0;
  private slimePrevMaxX = -1;
  private slimePrevMinY = 0;
  private slimePrevMaxY = -1;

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
    this.condenseTimer = new Uint8Array(this.size);
    this.sproutTimer = new Uint16Array(this.size);
    this.updated = new Uint8Array(this.size);
    this.hopperMask = new Uint8Array(this.size);
    this.filterMask = new Uint32Array(this.size);
    this.gateMask = new Uint8Array(this.size);
    this.rigidMask = new Int32Array(this.size);
    this.rigidGridCols = Math.ceil(this.width / 16);
    this.rigidGridRows = Math.ceil(this.height / 16);
    this.rigidCellHead = new Int32Array(this.rigidGridCols * this.rigidGridRows);
    this.displaceStamp = new Int32Array(this.size);
    this.displaceQueue = new Int32Array(this.size);
    this.displaceDist = new Uint8Array(this.size);
    this.terrainMask = new Uint8Array(this.size);
    this.slimeX = Math.floor(this.width * 0.5) + 0.5;
    this.slimeY = Math.max(12, Math.floor(this.height * 0.3));

    this.imageData = new ImageData(this.width, this.height);
    this.pixels = this.imageData.data;
    this.slimeImageData = new ImageData(this.width, this.height);
    this.slimePixels = this.slimeImageData.data;
    this.signImageData = new ImageData(this.width, this.height);
    this.signPixels = this.signImageData.data;
    this.defaultSignMask = new Uint8Array(this.size);
    this.reset();
  }

  /**
   * Resizes the simulation stage, preserving existing elements anchored to the bottom-left corner.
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
    const oldCondenseTimer = this.condenseTimer;
    const oldSproutTimer = this.sproutTimer;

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
    const newCondenseTimer = new Uint8Array(newSize);
    const newSproutTimer = new Uint16Array(newSize);
    const newUpdated = new Uint8Array(newSize);

    const offsetX = 0;
    const offsetY = nh - oldH;

    let sand = 0;
    let water = 0;
    let snow = 0;
    let lava = 0;
    let steam = 0;
    let oil = 0;
    let mix = 0;
    let leaves = 0;
    let coal = 0;
    let rock = 0;
    let gold = 0;
    let quartz = 0;
    let iron = 0;
    let copper = 0;
    let obsidian = 0;
    let compost = 0;
    let fertilizer = 0;
    let dryFertilizer = 0;
    let mud = 0;
    let moltenGold = 0;
    let moltenQuartz = 0;
    let moltenIron = 0;
    let moltenCopper = 0;
    let moltenObsidian = 0;
    let acid = 0;
    let gas = 0;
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
        newCondenseTimer[ni] = oldCondenseTimer[oi];
        newSproutTimer[ni] = oldSproutTimer[oi];

        if (m === SAND) sand += 1;
        else if (m === WATER) water += 1;
        else if (m === SNOW) snow += 1;
        else if (m === LAVA) lava += 1;
        else if (m === STEAM) steam += 1;
        else if (m === OIL) oil += 1;
        else if (m === MIX) mix += 1;
        else if (m === LEAVES) leaves += 1;
        else if (m === COAL) coal += 1;
        else if (m === ROCK) rock += 1;
        else if (m === GOLD) gold += 1;
        else if (m === QUARTZ) quartz += 1;
        else if (m === IRON) iron += 1;
        else if (m === COPPER) copper += 1;
        else if (m === OBSIDIAN) obsidian += 1;
        else if (m === COMPOST) compost += 1;
        else if (m === FERTILIZER) fertilizer += 1;
        else if (m === DRY_FERTILIZER) dryFertilizer += 1;
        else if (m === MUD) mud += 1;
        else if (m === MOLTEN_GOLD) moltenGold += 1;
        else if (m === MOLTEN_QUARTZ) moltenQuartz += 1;
        else if (m === MOLTEN_IRON) moltenIron += 1;
        else if (m === MOLTEN_COPPER) moltenCopper += 1;
        else if (m === MOLTEN_OBSIDIAN) moltenObsidian += 1;
        else if (m === ACID) acid += 1;
        else if (m === GAS) gas += 1;
        else if (m === FIRE) fire += 1;
        else if (m === SPARK) spark += 1;
      }
    }

    // Remap 5x5 structural tiles cleanly to the new dimensions
    const newWallTiles = new Set<string>();
    for (const key of this.wallTiles) {
      const [oxStr, oyStr] = key.split(',');
      const nx = Number(oxStr) + offsetX;
      const ny = Number(oyStr) + offsetY;
      if (nx + TILE_SIZE > 0 && nx < nw && ny + TILE_SIZE > 0 && ny < nh) {
        newWallTiles.add(`${nx},${ny}`);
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
        newHoppers.set(`${nx},${ny}`, { tx: nx, ty: ny, dir: tile.dir, out: tile.out, mode: tile.mode });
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
          filterMats: tile.filterMats,
        });
      }
    }

    const newHoles = new Map<string, HoleTile>();
    for (const tile of this.holes.values()) {
      const nx = tile.tx + offsetX;
      const ny = tile.ty + offsetY;
      if (nx + TILE_SIZE > 0 && nx < nw && ny + TILE_SIZE > 0 && ny < nh) {
        newHoles.set(`${nx},${ny}`, { tx: nx, ty: ny, mat: tile.mat });
      }
    }
    this.holes = newHoles;

    const newGates = new Map<string, GateTile>();
    for (const tile of this.gates.values()) {
      const nx = tile.tx + offsetX;
      const ny = tile.ty + offsetY;
      if (nx + TILE_SIZE > 0 && nx < nw && ny + TILE_SIZE > 0 && ny < nh) {
        newGates.set(`${nx},${ny}`, { tx: nx, ty: ny, open: tile.open });
      }
    }
    this.gates = newGates;

    const newReducers = new Map<string, ReducerTile>();
    for (const tile of this.reducers.values()) {
      const nx = tile.tx + offsetX;
      const ny = tile.ty + offsetY;
      if (nx + TILE_SIZE > 0 && nx < nw && ny + TILE_SIZE > 0 && ny < nh) {
        newReducers.set(`${nx},${ny}`, { tx: nx, ty: ny, width: tile.width, orient: tile.orient });
      }
    }
    this.reducers = newReducers;

    const newPlants = new Map<string, PlantTile>();
    for (const tile of this.plants.values()) {
      const nx = tile.tx + offsetX;
      const ny = tile.ty + offsetY;
      if (nx + TILE_SIZE > 0 && nx < nw && ny + TILE_SIZE > 0 && ny < nh) {
        newPlants.set(`${nx},${ny}`, { ...tile, tx: nx, ty: ny });
      }
    }
    this.plants = newPlants;

    const newSigns = new Map<string, SignTile>();
    for (const tile of this.signs.values()) {
      const nx = tile.tx + offsetX;
      const ny = tile.ty + offsetY;
      if (nx + TILE_SIZE > 0 && nx < nw && ny + TILE_SIZE > 0 && ny < nh) {
        newSigns.set(`${nx},${ny}`, { tx: nx, ty: ny, text: tile.text, fontSize: tile.fontSize });
      }
    }
    this.signs = newSigns;
    this.signVersion += 1;
    this.signRenderVersion = -1;
    this.forges = new Map(
      Array.from(this.forges.values())
        .map((f) => ({ ...f, tx: f.tx + offsetX, ty: f.ty + offsetY }))
        .filter((f) => f.tx >= 0 && f.tx + FORGE_SIZE <= nw && f.ty - TILE_SIZE >= 0 && f.ty + TILE_SIZE <= nh)
        .map((f) => [`${f.tx},${f.ty}`, f])
    );

    const moveSide = (side: PortalSide): PortalSide => {
      if (!side) return null;
      const tx = side.tx + offsetX;
      const ty = side.ty + offsetY;
      return tx + TILE_SIZE > 0 && tx < nw && ty + TILE_SIZE > 0 && ty < nh ? { tx, ty } : null;
    };
    this.portals = this.portals.map((p) => ({ a: moveSide(p.a), b: moveSide(p.b) })).filter((p) => p.a || p.b);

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
    this.condenseTimer = newCondenseTimer;
    this.sproutTimer = newSproutTimer;
    this.updated = newUpdated;
    this.tickStamp = 1;
    this.held = [];
    this.heldRigids = [];
    this.slimeReleasing = false;
    this.rigidObjects = this.rigidObjects
      .map((obj) => ({ ...obj, x: obj.x + offsetX, y: obj.y + offsetY, held: false, sleeping: false, sleepTimer: 0 }))
      .filter((obj) => obj.x >= -obj.w && obj.x <= nw + obj.w && obj.y >= -obj.h && obj.y <= nh + obj.h);

    this.wallTiles = newWallTiles;
    const newTerrain = new Map<string, TerrainTile>();
    for (const tile of this.terrain.values()) {
      const tx = tile.tx + offsetX;
      const ty = tile.ty + offsetY;
      if (newWallTiles.has(`${tx},${ty}`)) newTerrain.set(`${tx},${ty}`, { ...tile, tx, ty });
    }
    this.terrain = newTerrain;
    this.terrainMask = new Uint8Array(newSize);
    this.terrainVersion += 1;
    this.slimeX = Math.max(3, Math.min(nw - 3, this.slimeX + offsetX));
    this.slimeY = Math.max(5, Math.min(nh - 5, this.slimeY + offsetY));
    this.slimePath = [];
    this.slimePathTargetCell = -1;
    this.slimeTargetX = null;
    this.slimeTargetY = null;
    this.slimeMineKey = null;
    this.slimeMiningNow = false;
    this.slimeHolding = false;
    this.slimeWebActive = false;
    this.slimeWebSpeed = 0;
    this.slimeLaunched = false;
    this.slimeStickTimer = 0;
    this.slimeStickSide = 'none';
    this.slimeJumpCount = 0;
    this.slimeLastJumpTime = -999;
    const newLasers = new Map<string, LaserTile>();
    for (const tile of this.lasers.values()) {
      const tx = tile.tx + offsetX;
      const ty = tile.ty + offsetY;
      if (newWallTiles.has(`${tx},${ty}`)) newLasers.set(`${tx},${ty}`, { ...tile, tx, ty, hitTime: 0 });
    }
    this.lasers = newLasers;
    this.laserDots = [];
    const newBombs = new Map<string, BombTile>();
    for (const bomb of this.bombs.values()) {
      const tx = bomb.tx + offsetX;
      const ty = bomb.ty + offsetY;
      if (newWallTiles.has(`${tx},${ty}`)) newBombs.set(`${tx},${ty}`, { ...bomb, tx, ty });
    }
    this.bombs = newBombs;
    this.bombFlashes = [];
    this.debris = [];
    this.conveyors = newConveyors;
    this.hoppers = newHoppers;
    this.hopperMask = new Uint8Array(newSize);
    this.rebuildHopperMask();
    this.filters = newFilters;
    this.filterMask = new Uint32Array(newSize);
    this.rebuildFilterMask();
    this.gateMask = new Uint8Array(newSize);
    this.rebuildGateMask();
    this.rigidMask = new Int32Array(newSize);
    this.rigidGridCols = Math.ceil(nw / 16);
    this.rigidGridRows = Math.ceil(nh / 16);
    this.rigidCellHead = new Int32Array(this.rigidGridCols * this.rigidGridRows);
    this.rigidMaskDirty = true;
    this.rigidForceFullDisplace = true;
    this.displaceStamp = new Int32Array(newSize);
    this.displaceStampId = 1;
    this.displaceQueue = new Int32Array(newSize);
    this.displaceDist = new Uint8Array(newSize);
    this.rebuildRigidMask();
    this.rebuildPortalMask();
    this.rebuildSinkMask();
    this.sandCount = sand;
    this.waterCount = water;
    this.snowCount = snow;
    this.lavaCount = lava;
    this.steamCount = steam;
    this.oilCount = oil;
    this.mixCount = mix;
    this.leavesCount = leaves;
    this.coalCount = coal;
    this.rockCount = rock;
    this.goldCount = gold;
    this.quartzCount = quartz;
    this.ironCount = iron;
    this.copperCount = copper;
    this.obsidianCount = obsidian;
    this.compostCount = compost;
    this.fertilizerCount = fertilizer;
    this.dryFertilizerCount = dryFertilizer;
    this.mudCount = mud;
    this.moltenGoldCount = moltenGold;
    this.moltenQuartzCount = moltenQuartz;
    this.moltenIronCount = moltenIron;
    this.moltenCopperCount = moltenCopper;
    this.moltenObsidianCount = moltenObsidian;
    this.acidCount = acid;
    this.gasCount = gas;
    this.fireCount = fire;
    this.sparkCount = spark;

    this.imageData = new ImageData(nw, nh);
    this.pixels = this.imageData.data;
    this.slimeImageData = new ImageData(nw, nh);
    this.slimePixels = this.slimeImageData.data;
    this.signImageData = new ImageData(nw, nh);
    this.signPixels = this.signImageData.data;
    this.defaultSignMask = new Uint8Array(newSize);
    this.defaultSignOverlays = [];
    this.signRenderVersion = -1;
    this.slimePrevMaxX = -1;
  }

  /** `flat` usa el color liso; si no, se pinta la caverna del bioma */
  setBackground(r: number, g: number, b: number, flat: boolean): void {
    this.flatBg = flat;
    this.bgR = clampByte(r);
    this.bgG = clampByte(g);
    this.bgB = clampByte(b);
  }

  private updateBackdrop(): void {
    const key = this.flatBg
      ? `${this.width}x${this.height}:${this.bgR},${this.bgG},${this.bgB}`
      : `${this.width}x${this.height}:${this.biome}:${this.bgSeed}`;
    if (key === this.backdropKey) return;
    this.backdropKey = key;
    const size = this.width * this.height * 3;
    if (this.backdrop.length !== size) this.backdrop = new Uint8Array(size);
    if (this.flatBg) {
      for (let i = 0; i < size; i += 3) {
        this.backdrop[i] = this.bgR;
        this.backdrop[i + 1] = this.bgG;
        this.backdrop[i + 2] = this.bgB;
      }
    } else {
      paintBackdrop(this.backdrop, this.width, this.height, this.biome, this.bgSeed);
    }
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

  static getTileOrigin(cx: number, cy: number, stageHeight = 0): { left: number; top: number } {
    const phaseY = ((stageHeight % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
    return {
      left: Math.floor(cx / TILE_SIZE) * TILE_SIZE,
      top: Math.floor((cy - phaseY) / TILE_SIZE) * TILE_SIZE + phaseY,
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
    else if (m === LEAVES) this.leavesCount += delta;
    else if (m === COAL) this.coalCount += delta;
    else if (m === ROCK) this.rockCount += delta;
    else if (m === GOLD) this.goldCount += delta;
    else if (m === QUARTZ) this.quartzCount += delta;
    else if (m === IRON) this.ironCount += delta;
    else if (m === COPPER) this.copperCount += delta;
    else if (m === OBSIDIAN) this.obsidianCount += delta;
    else if (m === COMPOST) this.compostCount += delta;
    else if (m === FERTILIZER) this.fertilizerCount += delta;
    else if (m === DRY_FERTILIZER) this.dryFertilizerCount += delta;
    else if (m === MUD) this.mudCount += delta;
    else if (m === MOLTEN_GOLD) this.moltenGoldCount += delta;
    else if (m === MOLTEN_QUARTZ) this.moltenQuartzCount += delta;
    else if (m === MOLTEN_IRON) this.moltenIronCount += delta;
    else if (m === MOLTEN_COPPER) this.moltenCopperCount += delta;
    else if (m === MOLTEN_OBSIDIAN) this.moltenObsidianCount += delta;
    else if (m === ACID) this.acidCount += delta;
    else if (m === GAS) this.gasCount += delta;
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
    this.condenseTimer.fill(0);
    this.sproutTimer.fill(0);
    this.updated.fill(0);
    this.held = [];
    this.heldRigids = [];
    this.slimeReleasing = false;
    this.rigidObjects = [];
    this.rigidMask.fill(0);
    this.rigidMaskDirty = false;
    this.rigidForceFullDisplace = false;
    this.displaceStamp.fill(0);
    this.displaceStampId = 1;
    this.nextRigidId = 1;
    this.lastRigidGravAngle = this.gravityAngle;
    this.wallTiles.clear();
    this.terrain.clear();
    this.terrainMask.fill(0);
    this.terrainVersion += 1;
    this.terrainMaskVersion = this.terrainVersion;
    this.slimeX = Math.floor(this.width * 0.5) + 0.5;
    this.slimeY = Math.max(12, Math.floor(this.height * 0.3));
    this.slimeVx = 0;
    this.slimeVy = 0;
    this.slimeW = 10;
    this.slimeH = 10;
    this.slimeSquash = 0;
    this.slimeTargetX = null;
    this.slimeTargetY = null;
    this.slimeMineKey = null;
    this.slimeMiningNow = false;
    this.slimeHolding = false;
    this.slimeWebActive = false;
    this.slimeWebOmega = 0;
    this.slimeWebSpeed = 0;
    this.slimeWebVisualCurve = 0;
    this.slimeLaunched = false;
    this.slimeStickTimer = 0;
    this.slimeStickSide = 'none';
    this.slimeJumpCount = 0;
    this.slimeWasNearSurface = false;
    this.slimeLastJumpTime = -999;
    this.slimeGravVisualAngle = Math.atan2(this.gravY, this.gravX);
    this.slimeBaseAngle = this.slimeGravVisualAngle;
    this.slimeSupX = this.gravX;
    this.slimeSupY = this.gravY;
    this.slimeHasSupport = false;
    this.slimePath = [];
    this.slimePathIdx = 0;
    this.slimePathTargetCell = -1;
    this.slimeGrounded = false;
    this.lasers.clear();
    this.laserDots = [];
    this.bombs.clear();
    this.bombFlashes = [];
    this.debris = [];
    this.conveyors.clear();
    this.hoppers.clear();
    this.hopperMask.fill(0);
    this.sieveZone.fill(0);
    this.gasCondenseCount = 0;
    this.filters.clear();
    this.filterMask.fill(0);
    this.gates.clear();
    this.gateMask.fill(0);
    this.reducers.clear();
    this.plants.clear();
    this.holes.clear();
    this.forges.clear();
    this.signs.clear();
    this.signVersion += 1;
    this.signRenderVersion = -1;
    this.defaultSignMask.fill(0);
    this.defaultSignOverlays = [];
    this.chests.clear();
    this.buffers.clear();
    this.bufferBlocks.clear();
    this.bufferVersion += 1;
    this.vortices.clear();
    this.vortexVisuals.clear();
    this.portals = [];
    this.portalMask.fill(0);
    this.tickStamp = 1;
    this.tickCount = 0;
    this.lastBlastTick = 0;
    this.sandCount = 0;
    this.waterCount = 0;
    this.snowCount = 0;
    this.lavaCount = 0;
    this.steamCount = 0;
    this.oilCount = 0;
    this.leavesCount = 0;
    this.coalCount = 0;
    this.rockCount = 0;
    this.goldCount = 0;
    this.quartzCount = 0;
    this.ironCount = 0;
    this.copperCount = 0;
    this.obsidianCount = 0;
    this.compostCount = 0;
    this.fertilizerCount = 0;
    this.dryFertilizerCount = 0;
    this.mudCount = 0;
    this.moltenGoldCount = 0;
    this.moltenQuartzCount = 0;
    this.moltenIronCount = 0;
    this.moltenCopperCount = 0;
    this.moltenObsidianCount = 0;
    this.acidCount = 0;
    this.gasCount = 0;
    this.mixCount = 0;
    this.fireCount = 0;
    this.sparkCount = 0;
    this.paintCounter = 0;
    this.chestUnlockEffects = [];
    this.triggeredRecipes.clear();
    this.unlockedCraftToolsQueue.clear();
    if (this.protectedBorder) {
      this.ensureOuterObsidianRing();
    }
  }

  getHeldCount(): number {
    return this.held.length + this.heldRigids.length;
  }

  getHeldArea(): number {
    let area = this.held.length;
    for (const hr of this.heldRigids) {
      const obj = this.rigidObjects.find((o) => o.id === hr.id);
      if (obj) area += obj.w * obj.h;
    }
    return area;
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
      leavesCount: this.leavesCount,
      coalCount: this.coalCount,
      rockCount: this.rockCount,
      goldCount: this.goldCount,
      quartzCount: this.quartzCount,
      ironCount: this.ironCount,
      copperCount: this.copperCount,
      obsidianCount: this.obsidianCount,
      compostCount: this.compostCount,
      fertilizerCount: this.fertilizerCount,
      dryFertilizerCount: this.dryFertilizerCount,
      mudCount: this.mudCount,
      moltenGoldCount: this.moltenGoldCount,
      moltenQuartzCount: this.moltenQuartzCount,
      moltenIronCount: this.moltenIronCount,
      moltenCopperCount: this.moltenCopperCount,
      moltenObsidianCount: this.moltenObsidianCount,
      acidCount: this.acidCount,
      gasCount: this.gasCount,
      mixCount: this.mixCount,
      wallCount: this.wallTiles.size - this.terrain.size - this.lasers.size - this.bombs.size,
      laserCount: this.lasers.size,
      terrainCount: this.terrain.size,
      conveyorCount: this.conveyors.size,
      hopperCount: this.hoppers.size,
      filterCount: this.filters.size,
      holeCount: this.holes.size,
      portalCount: this.portals.reduce((n, p) => n + (p.a ? 1 : 0) + (p.b ? 1 : 0), 0),
      signCount: this.signs.size,
      gateCount: this.gates.size,
      reducerCount: this.reducers.size,
      plantCount: this.plants.size,
      heldCount: this.held.length,
      heldBreakdown: this.getHeldBreakdown(),
      inventory: this.getVortexInventory(),
    };
  }

  private getHeldBreakdown(): HeldBreakdownItem[] {
    if (this.held.length === 0 && this.heldRigids.length === 0) return [];
    const counts = new Map<PaintableMat, number>();
    for (let i = 0; i < this.held.length; i++) {
      const m = this.held[i].mat;
      counts.set(m, (counts.get(m) ?? 0) + 1);
    }
    const items: HeldBreakdownItem[] = [];
    for (const [m, count] of counts) {
      const meta = SandEngine.describeMaterial(m);
      if (meta) items.push({ label: meta.label, color: meta.color, count });
    }
    items.sort((a, b) => b.count - a.count);
    if (this.heldRigids.length > 0) {
      const firstObj = this.rigidObjects.find((o) => o.id === this.heldRigids[0].id);
      items.push({
        label: 'Objeto',
        color: firstObj ? `rgb(${firstObj.r}, ${firstObj.g}, ${firstObj.b})` : '#e2b46d',
        count: this.heldRigids.length,
      });
    }
    return items;
  }

  private static describeMaterial(m: number): { label: string; color: string } | null {
    if (m === SAND) return { label: 'Arena', color: '#e5b869' };
    if (m === WATER) return { label: 'Agua', color: '#4098e0' };
    if (m === SNOW) return { label: 'Nieve', color: '#e8eef4' };
    if (m === LAVA) return { label: 'Lava', color: '#f06622' };
    if (m === STEAM) return { label: 'Vapor', color: '#c6d2dc' };
    if (m === OIL) return { label: 'Oil', color: '#9c5fd6' };
    if (m === MIX) return { label: 'Mix', color: '#e872f0' };
    if (m === LEAVES) return { label: 'Hojas', color: '#5caa46' };
    if (m === COAL) return { label: 'Carbón', color: '#7a7a82' };
    if (m === ROCK) return { label: 'Roca', color: '#c08754' };
    if (m === GOLD) return { label: 'Oro', color: '#f0c438' };
    if (m === QUARTZ) return { label: 'Cuarzo', color: '#e8e0f4' };
    if (m === IRON) return { label: 'Hierro', color: '#98a2b0' };
    if (m === COPPER) return { label: 'Cobre', color: '#d97f45' };
    if (m === OBSIDIAN) return { label: 'Obsidiana', color: '#4a1f28' };
    if (m === COMPOST) return { label: 'Compost', color: '#3a7531' };
    if (m === FERTILIZER) return { label: 'Abono', color: '#5a3d22' };
    if (m === DRY_FERTILIZER) return { label: 'Abono seco', color: '#a68c6a' };
    if (m === MOLTEN_GOLD) return { label: 'Oro Liq', color: '#ffd640' };
    if (m === MOLTEN_QUARTZ) return { label: 'Cuarzo Liq', color: '#f4b8cc' };
    if (m === MOLTEN_IRON) return { label: 'Hierro Liq', color: '#c86234' };
    if (m === MOLTEN_COPPER) return { label: 'Cobre Liq', color: '#ffc280' };
    if (m === MOLTEN_OBSIDIAN) return { label: 'Obsidiana Liq', color: '#b82e32' };
    if (m === MUD) return { label: 'Lodo', color: '#8a5c36' };
    if (m === ACID) return { label: 'Ácido', color: '#b0de2c' };
    if (m === GAS) return { label: 'Gas', color: '#ced660' };
    if (m === FIRE) return { label: 'Fuego', color: '#ff9a38' };
    if (m === SPARK) return { label: 'Chispa', color: '#ffd278' };
    return null;
  }

  inspectCell(rawX: number, rawY: number): HoverInfo | null {
    const x = Math.floor(rawX);
    const y = Math.floor(rawY);
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return null;
    const i = y * this.width + x;
    const rigidId = this.rigidMask[i];
    if (rigidId !== 0) {
      const obj = this.rigidObjects.find((o) => o.id === rigidId);
      if (obj) {
        return {
          x,
          y,
          label: `Objeto (${obj.w}×${obj.h})`,
          color: `rgb(${obj.r}, ${obj.g}, ${obj.b})`,
        };
      }
    }
    const m = this.mat[i];
    const origin = SandEngine.getTileOrigin(x, y, this.height);
    const tileKey = `${origin.left},${origin.top}`;

    if (m === SAND) return { x, y, label: 'Arena', color: '#e5b869' };
    if (m === WATER) return { x, y, label: 'Agua', color: '#4098e0' };
    if (m === SNOW) return { x, y, label: 'Nieve', color: '#e8eef4' };
    if (m === LAVA) return { x, y, label: 'Lava', color: '#f06622' };
    if (m === STEAM) return { x, y, label: 'Vapor', color: '#c6d2dc' };
    if (m === OIL) return { x, y, label: 'Oil', color: '#9c5fd6' };
    if (m === MIX) return { x, y, label: 'Mix', color: '#e872f0' };
    if (m === LEAVES) {
      return this.fireLife[i] > 0
        ? { x, y, label: 'Hojas (ardiendo)', color: '#f08a24' }
        : { x, y, label: 'Hojas', color: '#5caa46' };
    }
    if (m === COAL) return { x, y, label: 'Carbón', color: '#7a7a82' };
    if (m === ROCK) return { x, y, label: 'Roca', color: '#c08754' };
    if (m === GOLD) return { x, y, label: 'Oro', color: '#f0c438' };
    if (m === QUARTZ) return { x, y, label: 'Cuarzo', color: '#e8e0f4' };
    if (m === IRON) return { x, y, label: 'Hierro', color: '#98a2b0' };
    if (m === COPPER) return { x, y, label: 'Cobre', color: '#d97f45' };
    if (m === OBSIDIAN) return { x, y, label: 'Obsidiana', color: '#4a1f28' };
    if (m === COMPOST) return { x, y, label: 'Compost', color: '#3a7531' };
    if (m === FERTILIZER) return { x, y, label: 'Abono', color: '#5a3d22' };
    if (m === DRY_FERTILIZER) return { x, y, label: 'Abono seco', color: '#a68c6a' };
    if (m === MOLTEN_GOLD) return { x, y, label: 'Oro Liq', color: '#ffd640' };
    if (m === MOLTEN_QUARTZ) return { x, y, label: 'Cuarzo Liq', color: '#f4b8cc' };
    if (m === MOLTEN_IRON) return { x, y, label: 'Hierro Liq', color: '#c86234' };
    if (m === MOLTEN_COPPER) return { x, y, label: 'Cobre Liq', color: '#ffc280' };
    if (m === MOLTEN_OBSIDIAN) return { x, y, label: 'Obsidiana Liq', color: '#b82e32' };
    if (m === MUD) return { x, y, label: 'Lodo', color: '#8a5c36' };
    if (m === ACID) return { x, y, label: 'Ácido', color: '#b0de2c' };
    if (m === GAS) return { x, y, label: 'Gas', color: '#ced660' };
    if (m === FIRE) return { x, y, label: 'Fuego', color: '#ff9a38' };
    if (m === SPARK) return { x, y, label: 'Chispa', color: '#ffd278' };
    const hoveredVortex = this.vortexAtPixel(x, y);
    if (hoveredVortex) {
      const total = this.getVortexTotalCount();
      return {
        x,
        y,
        label: `Vórtice${total > 0 ? ` · ${total} lingotes` : ''}`,
        color: '#a78bfa',
      };
    }
    if (m === WALL) {
      const laser = this.lasers.get(tileKey);
      if (laser) return { x, y, label: laser.on ? 'Láser encendido' : 'Láser apagado', color: '#ef4444' };
      const bomb = this.bombs.get(tileKey);
      if (bomb) return { x, y, label: bomb.armed ? 'Bomba armada' : 'Bomba apagada', color: '#f97316' };
      const reducer = this.reducers.get(tileKey);
      if (reducer) return { x, y, label: `Reductor (${reducer.width} px)`, color: '#72a8c6' };
      const chest = this.chestAt(origin.left, origin.top);
      if (chest) {
        const outMeta = chest.outputMat ? SandEngine.describeMaterial(FILTER_ELEMENT_MAT_MAP[chest.outputMat]) : null;
        const total = Object.values(chest.bufferCounts).reduce((acc, v) => acc + (v ?? 0), 0);
        return {
          x,
          y,
          label: `${chest.name}${total > 0 ? ` · ${total} px` : ''}`,
          color: outMeta?.color ?? '#e5a94c',
        };
      }
      const terrain = this.terrain.get(tileKey);
      if (!terrain) return { x, y, label: 'Muro', color: '#c8c0b4' };
      if (terrain.mat === OBSIDIAN) {
        return {
          x,
          y,
          label: this.isProtectedBorderTile(origin.left, origin.top) ? 'Obsidiana (borde protegido)' : 'Obsidiana',
          color: '#4a1f28',
        };
      }
      const [r, g, b] = TERRAIN_RGB[terrain.mat];
      return {
        x,
        y,
        label: `Terreno · vida ${Math.ceil(terrain.hp)}/${TERRAIN_LIFE[terrain.mat]}`,
        color: `rgb(${r}, ${g}, ${b})`,
      };
    }
    if (m === CONVEYOR) {
      return this.filters.has(tileKey)
        ? { x, y, label: 'Filtro', color: '#9298a2' }
        : { x, y, label: 'Cinta', color: '#f0716b' };
    }

    if (this.filters.has(tileKey)) return { x, y, label: 'Filtro', color: '#9298a2' };
    const hopper = this.hoppers.get(tileKey);
    if (hopper) {
      if (hopper.mode === 'sieve') return { x, y, label: 'Tamiz', color: '#f4c2b0' };
      const hColor = hopper.mode === 'liquid' ? '#4da3ff' : hopper.mode === 'gas' ? '#9fd62a' : '#b5bcc6';
      return { x, y, label: 'Tolva', color: hColor };
    }
    const hole = this.holes.get(tileKey);
    if (hole) {
      return hole.mat === null
        ? { x, y, label: 'Agujero negro', color: '#f2f2f0' }
        : { x, y, label: 'Agujero blanco', color: '#f2f2f0' };
    }
    if (this.findPortal(tileKey)) return { x, y, label: 'Portal', color: '#60a5fa' };
    const gate = this.gates.get(tileKey);
    if (gate) {
      return {
        x,
        y,
        label: gate.open ? 'Compuerta (abierta)' : 'Compuerta (cerrada)',
        color: gate.open ? '#22c55e' : '#ef4444',
      };
    }
    const reducer = this.reducers.get(tileKey);
    if (reducer) {
      return { x, y, label: `Reductor (${reducer.width} px)`, color: '#72a8c6' };
    }
    const plant = this.plants.get(tileKey);
    if (plant) {
      return {
        x,
        y,
        label: plant.spawnedMix ? 'Planta (mix)' : 'Planta',
        color: '#44a846',
      };
    }
    const sign = this.signs.get(tileKey);
    if (sign) {
      const snippet = sign.text.trim().replace(/\s+/g, ' ');
      return {
        x,
        y,
        label: snippet ? `Cartel: ${snippet.slice(0, 18)}` : 'Cartel',
        color: '#9333ea',
      };
    }
    return { x, y, label: 'Vacío', color: '#5e554a' };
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

    if (material === ACID || material === GAS || material === MUD) {
      const [r, g, b] = FILTER_SIEVE_COLOR[material];
      const delta = (noise - 0.5) * 30;
      return { r: clampByte(r + delta), g: clampByte(g + delta), b: clampByte(b + delta * 0.5) };
    }

    if (material === ROCK) {
      const speckHash = hash2D(x + 17, y + 29, this.seed + this.paintCounter * 3);
      if (speckHash > 0.89) {
        const copper = ROCK_COPPER_PALETTE[Math.floor(noise * ROCK_COPPER_PALETTE.length) % ROCK_COPPER_PALETTE.length];
        const delta = (speckHash - 0.94) * 32;
        return {
          r: clampByte(copper.r + delta),
          g: clampByte(copper.g + delta * 0.7),
          b: clampByte(copper.b + delta * 0.4),
        };
      }
      const base = ROCK_PALETTE[Math.floor(noise * ROCK_PALETTE.length) % ROCK_PALETTE.length];
      const delta = (hash2D(x + 11, y + 5, this.seed + this.paintCounter) - 0.5) * 16;
      return { r: clampByte(base.r + delta), g: clampByte(base.g + delta), b: clampByte(base.b + delta) };
    }

    if (material === LEAVES || material === COAL || material === COMPOST || material === FERTILIZER || material === DRY_FERTILIZER) {
      const palette =
        material === LEAVES
          ? LEAVES_PALETTE
          : material === COAL
            ? COAL_PALETTE
            : material === FERTILIZER
              ? FERTILIZER_PALETTE
              : material === DRY_FERTILIZER
                ? DRY_FERTILIZER_PALETTE
                : COMPOST_PALETTE;
      const base = palette[Math.floor(noise * palette.length) % palette.length];
      const delta = (hash2D(x + 11, y + 5, this.seed + this.paintCounter) - 0.5) * 14;
      return { r: clampByte(base.r + delta), g: clampByte(base.g + delta), b: clampByte(base.b + delta) };
    }

    if (material === OBSIDIAN) {
      const base = OBSIDIAN_PALETTE[Math.floor(noise * OBSIDIAN_PALETTE.length) % OBSIDIAN_PALETTE.length];
      const delta = (hash2D(x + 13, y + 7, this.seed + this.paintCounter) - 0.5) * 10;
      const glintRoll = hash2D(x + 29, y + 17, this.seed + this.paintCounter * 2);
      const glintR = glintRoll > 0.89 ? 36 : 0;
      const glintG = glintRoll > 0.89 ? 20 : 0;
      const glintB = glintRoll > 0.89 ? 24 : 0;
      return {
        r: clampByte(base.r + delta + glintR),
        g: clampByte(base.g + delta * 0.65 + glintG),
        b: clampByte(base.b + delta * 0.7 + glintB),
      };
    }

    if (material === GOLD || material === QUARTZ || material === IRON || material === COPPER) {
      const palette =
        material === GOLD
          ? GOLD_PALETTE
          : material === QUARTZ
            ? QUARTZ_PALETTE
            : material === IRON
              ? IRON_PALETTE
              : COPPER_PALETTE;
      const base = palette[Math.floor(noise * palette.length) % palette.length];
      const delta = (hash2D(x + 13, y + 7, this.seed + this.paintCounter) - 0.5) * 14;
      const glint = hash2D(x + 29, y + 17, this.seed + this.paintCounter * 2) > 0.9 ? 26 : 0;
      return {
        r: clampByte(base.r + delta + glint),
        g: clampByte(base.g + delta + glint),
        b: clampByte(base.b + delta + glint),
      };
    }

    if (isMoltenLiquid(material)) {
      const palette =
        material === MOLTEN_GOLD
          ? MOLTEN_GOLD_PALETTE
          : material === MOLTEN_QUARTZ
            ? MOLTEN_QUARTZ_PALETTE
            : material === MOLTEN_IRON
              ? MOLTEN_IRON_PALETTE
              : material === MOLTEN_OBSIDIAN
                ? MOLTEN_OBSIDIAN_PALETTE
                : MOLTEN_COPPER_PALETTE;
      const bandPos = (this.paintCounter * 0.004 + y * 0.07 + x * 0.04) % palette.length;
      const base = palette[Math.abs(Math.floor(bandPos)) % palette.length];
      const delta = (noise - 0.5) * 16;
      return {
        r: clampByte(base.r + delta),
        g: clampByte(base.g + delta * 0.85),
        b: clampByte(base.b + delta * 0.6),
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

  private sampleWallColor(lx: number, ly: number, gx: number, gy: number, size: number): PaletteStop {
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
        if (this.mat[i] !== EMPTY || this.rigidMask[i] !== 0 || this.gateMask[i] === 2) continue;
        const fm = this.filterMask[i];
        if (fm !== 0 && !(fm & (1 << material))) continue;

        const c = this.sampleColor(material, x, y);
        this.mat[i] = material;
        this.colR[i] = c.r;
        this.colG[i] = c.g;
        this.colB[i] = c.b;

        this.fireLife[i] = 0;
        if (isHeavyGranular(material)) {
          this.vx[i] = (Math.random() - 0.5) * 0.12;
          this.vy[i] = 0.2 + Math.random() * 0.25;
        } else if (material === WATER) {
          this.vx[i] = 0;
          this.vy[i] = 0.25 + Math.random() * 0.2;
          this.waterDir[i] = Math.random() < 0.5 ? -1 : 1;
        } else if (material === LAVA || isMoltenLiquid(material)) {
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
          // SNOW y LEAVES empiezan lentos y suaves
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
  placeWallTile(rawX: number, rawY: number): number {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return 0;
    if (this.isProtectedBorderTile(left, top)) return 0;

    const key = `${left},${top}`;
    this.conveyors.delete(key);
    this.holes.delete(key);
    this.removePortal(key);
    if (this.hoppers.delete(key)) {
      this.rebuildHopperMask();
    }
    if (this.filters.delete(key)) {
      this.rebuildFilterMask();
    }
    if (this.gates.delete(key)) {
      this.rebuildGateMask();
    }
    this.reducers.delete(key);
    this.plants.delete(key);
    this.wallTiles.add(key);
    if (this.terrain.delete(key)) this.terrainVersion += 1;
    this.lasers.delete(key);
    this.bombs.delete(key);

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
        if (prevMat !== WALL) {
          changed += 1;
        }

        const c = this.sampleWallColor(lx, ly, gx, gy, TILE_SIZE);
        this.mat[i] = WALL;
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

  /** Bloque de terreno: mismo relieve que la piedra, teñido según su elemento */
  placeTerrainTile(rawX: number, rawY: number, mat: PaintableMat): void {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return;
    if (this.isProtectedBorderTile(left, top)) return;
    const key = `${left},${top}`;
    // Arrastrar sobre el mismo terreno no le devuelve la vida
    if (this.terrain.get(key)?.mat === mat) return;
    this.placeWallTile(left, top);
    const [r, g, b] = TERRAIN_RGB[mat];
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = left + lx;
        const gy = top + ly;
        if (gx < 0 || gx >= this.width || gy < 0 || gy >= this.height) continue;
        const i = this.idx(gx, gy);
        const isTopLeft = ly === 0 || lx === 0;
        const isBottomRight = ly === TILE_SIZE - 1 || lx === TILE_SIZE - 1;
        const isInner = !isTopLeft && !isBottomRight;
        const bevel = isTopLeft && isBottomRight ? -12 : isBottomRight ? -54 : isTopLeft ? 50 : -14;
        const shade = bevel + (hash2D(gx, gy, this.seed + 19) - 0.5) * 12;
        if (mat === ROCK) {
          const speck = hash2D(gx + 17, gy + 29, this.seed + 31);
          const isCopper = speck > 0.87;
          const pick = isCopper
            ? ROCK_COPPER_PALETTE[Math.floor(speck * 100) % ROCK_COPPER_PALETTE.length]
            : ROCK_PALETTE[Math.floor(hash2D(gx + 3, gy + 7, this.seed + 23) * ROCK_PALETTE.length) % ROCK_PALETTE.length];
          const tone = isCopper ? 0.82 : 0.64;
          const faceShift = isInner ? -6 : 0;
          this.colR[i] = clampByte(pick.r * tone + shade + faceShift);
          this.colG[i] = clampByte(pick.g * tone + shade + faceShift);
          this.colB[i] = clampByte(pick.b * tone + shade + faceShift);
        } else if (mat === OBSIDIAN) {
          const pick = OBSIDIAN_PALETTE[Math.floor(hash2D(gx + 5, gy + 11, this.seed + 37) * OBSIDIAN_PALETTE.length) % OBSIDIAN_PALETTE.length];
          const bevelR = isTopLeft && isBottomRight ? -4 : isBottomRight ? -16 : isTopLeft ? 28 : -4;
          const bevelG = isTopLeft && isBottomRight ? -4 : isBottomRight ? -14 : isTopLeft ? 14 : -4;
          const bevelB = isTopLeft && isBottomRight ? -4 : isBottomRight ? -14 : isTopLeft ? 18 : -4;
          const sheen = lx === 1 && ly === 1 ? 38 : hash2D(gx + 19, gy + 23, this.seed + 43) > 0.82 ? 26 : 0;
          const jitter = (hash2D(gx, gy, this.seed + 19) - 0.5) * 6;
          this.colR[i] = clampByte(pick.r + bevelR + sheen + jitter);
          this.colG[i] = clampByte(pick.g + bevelG + sheen * 0.52 + jitter * 0.6);
          this.colB[i] = clampByte(pick.b + bevelB + sheen * 0.62 + jitter * 0.65);
        } else if (isMeltableOre(mat)) {
          const glint = hash2D(gx + 13, gy + 23, this.seed + 41) > 0.84 ? 28 : 0;
          const tone = 0.68;
          this.colR[i] = clampByte(r * tone + shade + glint);
          this.colG[i] = clampByte(g * tone + shade + glint);
          this.colB[i] = clampByte(b * tone + shade + glint);
        } else if (isMoltenLiquid(mat)) {
          const vein = hash2D(gx + 7, gy + 19, this.seed + 47) > 0.72 ? 22 : 0;
          const tone = 0.74;
          const faceShift = isInner ? 6 : 0;
          this.colR[i] = clampByte(r * tone + shade + vein + faceShift);
          this.colG[i] = clampByte(g * tone + shade + vein * 0.7 + faceShift * 0.6);
          this.colB[i] = clampByte(b * tone + shade + vein * 0.4 + faceShift * 0.3);
        } else {
          const tone = 0.68;
          this.colR[i] = clampByte(r * tone + shade);
          this.colG[i] = clampByte(g * tone + shade);
          this.colB[i] = clampByte(b * tone + shade);
        }
      }
    }
    this.terrain.set(key, { tx: left, ty: top, mat, hp: TERRAIN_LIFE[mat], mining: false, idle: 0 });
    this.terrainVersion += 1;
  }

  placeLaserTile(rawX: number, rawY: number): void {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return;
    if (this.isProtectedBorderTile(left, top)) return;
    const key = `${left},${top}`;
    if (this.lasers.has(key)) return;
    this.placeWallTile(left, top);
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = left + lx;
        const gy = top + ly;
        if (gx < 0 || gx >= this.width || gy < 0 || gy >= this.height) continue;
        const i = this.idx(gx, gy);
        const corner = (lx === 0 || lx === TILE_SIZE - 1) && (ly === 0 || ly === TILE_SIZE - 1);
        const shadow = lx === TILE_SIZE - 1 || ly === TILE_SIZE - 1;
        const v = corner || (lx === 2 && ly === 2) ? 28 : shadow ? 178 : 242;
        this.colR[i] = v;
        this.colG[i] = v;
        this.colB[i] = v;
      }
    }
    this.lasers.set(key, { tx: left, ty: top, angle: -Math.PI / 2, on: false, emit: 0, hitKey: '', hitTime: 0 });
  }

  placeBombTile(rawX: number, rawY: number): void {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return;
    if (this.isProtectedBorderTile(left, top)) return;
    const key = `${left},${top}`;
    if (this.bombs.has(key)) return;
    this.placeWallTile(left, top);
    // Quita las 4 esquinas para que el bloque de bomba quede redondo
    for (const [cx, cy] of [
      [left, top],
      [left + TILE_SIZE - 1, top],
      [left, top + TILE_SIZE - 1],
      [left + TILE_SIZE - 1, top + TILE_SIZE - 1],
    ]) {
      if (cx < 0 || cx >= this.width || cy < 0 || cy >= this.height) continue;
      const i = this.idx(cx, cy);
      if (this.mat[i] === WALL) {
        this.mat[i] = EMPTY;
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.remX[i] = 0;
        this.remY[i] = 0;
      }
    }
    this.bombs.set(key, { tx: left, ty: top, armed: false, timer: 0, fuse: BOMB_FUSE_TIME, fast: false });
  }

  /** Clave de la bomba que ocupa la celda, o null */
  bombAt(x: number, y: number): string | null {
    const { left, top } = SandEngine.getTileOrigin(x, y, this.height);
    const key = `${left},${top}`;
    return this.bombs.has(key) ? key : null;
  }

  /** Arma una bomba apagada para que parpadee 3 veces (1/s) y explote */
  triggerBomb(key: string): boolean {
    const bomb = this.bombs.get(key);
    if (!bomb || bomb.armed) return false;
    bomb.armed = true;
    bomb.timer = 0;
    bomb.fuse = BOMB_FUSE_TIME;
    bomb.fast = false;
    return true;
  }

  /** Activa por lava u otra explosión: espera 1 s, se ilumina 1 s y explota (2 s total) */
  private triggerBombFast(key: string): void {
    const bomb = this.bombs.get(key);
    if (!bomb) return;
    if (!bomb.armed) {
      bomb.armed = true;
      bomb.timer = 0;
      bomb.fuse = BOMB_FAST_FUSE_TIME;
      bomb.fast = true;
    } else if (!bomb.fast && bomb.fuse - bomb.timer > BOMB_FAST_FUSE_TIME) {
      bomb.timer = 0;
      bomb.fuse = BOMB_FAST_FUSE_TIME;
      bomb.fast = true;
    }
  }

  getBombFlashes(): readonly BombFlash[] {
    return this.bombFlashes;
  }

  private bombTouchesLava(tx: number, ty: number): boolean {
    const W = this.width;
    const H = this.height;
    for (let y = ty - 1; y <= ty + TILE_SIZE; y++) {
      if (y < 0 || y >= H) continue;
      for (let x = tx - 1; x <= tx + TILE_SIZE; x++) {
        if (x < 0 || x >= W) continue;
        const lx = x - tx;
        const ly = y - ty;
        const insideBox = lx >= 0 && lx < TILE_SIZE && ly >= 0 && ly < TILE_SIZE;
        const isOpenCorner = (lx === 0 || lx === TILE_SIZE - 1) && (ly === 0 || ly === TILE_SIZE - 1);
        if (insideBox && !isOpenCorner) continue;
        if (this.mat[y * W + x] === LAVA) return true;
      }
    }
    return false;
  }

  private updateBombs(dt: number): void {
    if (this.bombFlashes.length > 0) {
      this.bombFlashes = this.bombFlashes.filter((f) => {
        f.life -= dt;
        return f.life > 0;
      });
    }
    if (this.bombs.size === 0) return;
    const toDetonate: Array<[string, BombTile]> = [];
    for (const [key, bomb] of this.bombs) {
      if (this.bombTouchesLava(bomb.tx, bomb.ty)) {
        this.triggerBombFast(key);
      }
      if (bomb.armed) {
        bomb.timer += dt;
        if (bomb.timer >= bomb.fuse) {
          toDetonate.push([key, bomb]);
        }
      }
    }
    for (const [key, bomb] of toDetonate) {
      if (this.bombs.has(key)) this.detonateBomb(key, bomb);
    }
  }

  private detonateBomb(key: string, bomb: BombTile): void {
    const { tx, ty } = bomb;
    const W = this.width;
    const H = this.height;

    this.bombs.delete(key);
    this.wallTiles.delete(key);
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = ty + ly;
      if (gy < 0 || gy >= H) continue;
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = tx + lx;
        if (gx < 0 || gx >= W) continue;
        const i = gy * W + gx;
        if (this.mat[i] === WALL) {
          this.mat[i] = EMPTY;
          this.vx[i] = 0;
          this.vy[i] = 0;
          this.remX[i] = 0;
          this.remY[i] = 0;
        }
      }
    }

    // Daña hasta 5 segundos de vida en un área de 3×3 bloques de terreno y activa otras bombas en el área
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bx = tx + dx * TILE_SIZE;
        const by = ty + dy * TILE_SIZE;
        const bKey = `${bx},${by}`;
        if (this.bombs.has(bKey)) {
          this.triggerBombFast(bKey);
          continue;
        }
        const tile = this.terrain.get(bKey);
        if (!tile || tile.mat === OBSIDIAN || tile.mat === MOLTEN_OBSIDIAN || this.isProtectedBorderTile(bx, by)) continue;
        tile.idle = 0;
        tile.hp -= BOMB_TERRAIN_DAMAGE;
        if (tile.hp <= 0) {
          this.breakTerrain(bKey, tile);
        } else {
          this.spawnDebris(tile, 8);
        }
      }
    }

    // Fuerza radial a todas las partículas dentro del área 3×3 (15×15 px)
    const cx = tx + 2;
    const cy = ty + 2;
    const half = Math.floor((TILE_SIZE * 3) / 2); // 7 px → 15×15 exactos
    for (let ring = half; ring >= 0; ring--) {
      for (let oy = -ring; oy <= ring; oy++) {
        for (let ox = -ring; ox <= ring; ox++) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== ring) continue;
          const sx = cx + ox;
          const sy = cy + oy;
          if (sx < 0 || sx >= W || sy < 0 || sy >= H) continue;
          let idx = sy * W + sx;
          const m = this.mat[idx];
          if (!isLooseMat(m)) continue;

          const dist = Math.hypot(ox, oy);
          let ux: number;
          let uy: number;
          if (dist > 0.01) {
            ux = ox / dist + (Math.random() - 0.5) * 0.35;
            uy = oy / dist + (Math.random() - 0.5) * 0.35;
          } else {
            const ang = Math.random() * Math.PI * 2;
            ux = Math.cos(ang);
            uy = Math.sin(ang);
          }
          const len = Math.hypot(ux, uy) || 1;
          ux /= len;
          uy /= len;

          const falloff = 1 - ring / (half + 2);
          const pushSteps = Math.max(1, Math.round(1 + falloff * 4));
          for (let step = 1; step <= pushSteps; step++) {
            const nx = sx + Math.round(ux * step);
            const ny = sy + Math.round(uy * step);
            if (nx < 0 || nx >= W || ny < 0 || ny >= H) break;
            const t = ny * W + nx;
            if (t === idx) continue;
            if (this.mat[t] !== EMPTY || !this.canSwapMove(idx, t)) break;
            this.swapCells(idx, t);
            if ((this.mat[t] as number) !== m) break;
            idx = t;
          }
          const speed = 2.4 + falloff * 2.2 + Math.random() * 0.9;
          this.vx[idx] = ux * speed - this.gravX * 0.4;
          this.vy[idx] = uy * speed - this.gravY * 0.4;
          this.remX[idx] = 0;
          this.remY[idx] = 0;
          this.updated[idx] = this.tickStamp;
        }
      }
    }

    // Chispas y destello visual en la cavidad central
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = ty + ly;
      if (gy < 0 || gy >= H) continue;
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = tx + lx;
        if (gx < 0 || gx >= W) continue;
        const i = gy * W + gx;
        if (this.mat[i] !== EMPTY || this.filterMask[i] !== 0 || this.gateMask[i] !== 0) continue;
        if (Math.random() < 0.45) {
          const isFire = Math.random() < 0.4;
          const mat = isFire ? FIRE : SPARK;
          this.mat[i] = mat;
          this.addCount(mat, 1);
          this.colR[i] = 255;
          this.colG[i] = isFire ? 150 + Math.floor(Math.random() * 70) : 220 + Math.floor(Math.random() * 35);
          this.colB[i] = isFire ? 40 : 110;
          this.fireLife[i] = 14 + Math.floor(Math.random() * 20);
          const ang = Math.atan2(ly - 2, lx - 2) + (Math.random() - 0.5) * 0.8;
          const spd = 1.2 + Math.random() * 1.8;
          this.vx[i] = Math.cos(ang) * spd;
          this.vy[i] = Math.sin(ang) * spd - 0.4;
          this.remX[i] = 0;
          this.remY[i] = 0;
          this.updated[i] = this.tickStamp;
        }
      }
    }

    this.bombFlashes.push({
      x: tx + TILE_SIZE * 0.5,
      y: ty + TILE_SIZE * 0.5,
      life: BOMB_FLASH_TIME,
      maxLife: BOMB_FLASH_TIME,
    });
  }

  private renderBombs(): void {
    if (this.bombs.size === 0) return;
    const data = this.imageData.data;
    const W = this.width;
    const H = this.height;
    const halfPeriod = BOMB_BLINK_PERIOD * 0.5;
    for (const bomb of this.bombs.values()) {
      const flashOn = bomb.armed && (bomb.fast ? bomb.timer >= 1.0 : bomb.timer % BOMB_BLINK_PERIOD < halfPeriod);
      const bodyR = flashOn ? 235 : 44;
      const bodyG = flashOn ? 64 : 44;
      const bodyB = flashOn ? 46 : 52;
      const edgeR = flashOn ? 185 : 26;
      const edgeG = flashOn ? 38 : 26;
      const edgeB = flashOn ? 30 : 32;
      const hiR = flashOn ? 255 : 108;
      const hiG = flashOn ? 210 : 112;
      const hiB = flashOn ? 150 : 124;

      for (let ly = 0; ly < TILE_SIZE; ly++) {
        const gy = bomb.ty + ly;
        if (gy < 0 || gy >= H) continue;
        for (let lx = 0; lx < TILE_SIZE; lx++) {
          const corner = (lx === 0 || lx === 4) && (ly === 0 || ly === 4);
          if (corner) continue;
          const gx = bomb.tx + lx;
          if (gx < 0 || gx >= W) continue;
          const p = (gy * W + gx) * 4;
          let r = bodyR;
          let g = bodyG;
          let b = bodyB;
          if (ly === 0 && lx === 2) {
            // Mecha / indicador superior
            if (flashOn) {
              r = 255; g = 248; b = 175;
            } else if (bomb.armed) {
              r = 165; g = 42; b = 38;
            } else {
              r = 212; g = 168; b = 96;
            }
          } else if (lx === 2 && ly === 2) {
            // Centro / LED
            if (flashOn) {
              r = 255; g = 244; b = 180;
            } else if (bomb.armed) {
              r = 210; g = 45; b = 45;
            } else {
              r = 72; g = 74; b = 86;
            }
          } else if (lx === 1 && ly === 1) {
            r = hiR; g = hiG; b = hiB;
          } else if (lx === 0 || lx === 4 || ly === 4 || ly === 0) {
            r = edgeR; g = edgeG; b = edgeB;
          }
          data[p] = r;
          data[p + 1] = g;
          data[p + 2] = b;
          data[p + 3] = 255;
        }
      }
    }
  }

  /** Clave del láser que ocupa la celda, o null */
  laserAt(x: number, y: number): string | null {
    const { left, top } = SandEngine.getTileOrigin(x, y, this.height);
    const key = `${left},${top}`;
    return this.lasers.has(key) ? key : null;
  }

  /** El cañón necesita libre el bloque vecino hacia el que apunta */
  private isLaserBlocked(tile: LaserTile): boolean {
    const step = Math.round(tile.angle / (Math.PI / 4)) * (Math.PI / 4);
    const left = tile.tx + Math.round(Math.cos(step)) * TILE_SIZE;
    const top = tile.ty + Math.round(Math.sin(step)) * TILE_SIZE;
    const key = `${left},${top}`;
    if (this.wallTiles.has(key) || this.conveyors.has(key) || this.hoppers.has(key) || this.reducers.has(key)) return true;
    if (this.gates.get(key)?.open === false) return true;
    return this.filters.has(key) || this.holes.has(key) || Boolean(this.findPortal(key));
  }

  toggleLaser(key: string): void {
    const tile = this.lasers.get(key);
    if (tile && (tile.on || !this.isLaserBlocked(tile))) tile.on = !tile.on;
  }

  aimLaser(key: string, x: number, y: number): void {
    const tile = this.lasers.get(key);
    if (tile) tile.angle = Math.atan2(y - (tile.ty + TILE_SIZE / 2), x - (tile.tx + TILE_SIZE / 2));
  }

  /** Centro y ángulo de un láser, para su indicador */
  getLaserAim(key: string): { x: number; y: number; angle: number } | null {
    const tile = this.lasers.get(key);
    return tile ? { x: tile.tx + TILE_SIZE / 2, y: tile.ty + TILE_SIZE / 2, angle: tile.angle } : null;
  }

  /** Centro, dirección y distancia al borde del bloque */
  private laserGeometry(tile: LaserTile) {
    const dx = Math.cos(tile.angle);
    const dy = Math.sin(tile.angle);
    const edge = TILE_SIZE / 2 / Math.max(Math.abs(dx), Math.abs(dy));
    return { cx: tile.tx + TILE_SIZE / 2, cy: tile.ty + TILE_SIZE / 2, dx, dy, edge };
  }

  private updateLasers(dt: number): void {
    for (const [key, tile] of this.lasers) {
      tile.hitTime -= dt;
      if (!tile.on || this.isLaserBlocked(tile)) {
        tile.hitTime = 0;
        continue;
      }
      const { cx, cy, dx, dy, edge } = this.laserGeometry(tile);
      const tip = edge + LASER_CANNON;
      // Pulsos constantes: LASER_PULSE puntos seguidos y el mismo hueco
      const before = tile.emit;
      tile.emit += dt * LASER_SPEED;
      for (let n = Math.floor(before) + 1; n <= Math.floor(tile.emit); n++) {
        if (n % (LASER_PULSE * 2) >= LASER_PULSE) continue;
        const dot = { x: cx + dx * tip, y: cy + dy * tip, dx, dy, source: key };
        // Separa los puntos emitidos en el mismo paso
        if (this.moveLaserDot(dot, tile.emit - n)) this.laserDots.push(dot);
      }
      if (Math.random() < dt * 30) this.spawnSpark(cx + dx * tip, cy + dy * tip);
    }
    this.laserDots = this.laserDots.filter((dot) => this.moveLaserDot(dot, dt * LASER_SPEED));
  }

  /** Avanza en línea recta; devuelve false al estallar o salir del tablero */
  private moveLaserDot(dot: LaserDot, distance: number): boolean {
    const steps = Math.max(1, Math.ceil(distance * 2));
    for (let n = 0; n <= steps; n++) {
      const x = dot.x + (dot.dx * distance * n) / steps;
      const y = dot.y + (dot.dy * distance * n) / steps;
      const gx = Math.floor(x);
      const gy = Math.floor(y);
      const inside = gx >= 0 && gx < this.width && gy >= 0 && gy < this.height;
      const i = inside ? this.idx(gx, gy) : 0;
      if (inside && this.mat[i] === EMPTY && this.hopperMask[i] === 0 && this.filterMask[i] === 0 && this.gateMask[i] !== 2) {
        const { left: pLeft, top: pTop } = SandEngine.getTileOrigin(gx, gy, this.height);
        if (!this.plants.has(`${pLeft},${pTop}`)) continue;
      }
      if (inside) {
        const { left, top } = SandEngine.getTileOrigin(gx, gy, this.height);
        const key = `${left},${top}`;
        const laser = this.lasers.get(dot.source);
        if (laser && (this.terrain.has(key) || this.plants.has(key))) {
          laser.hitKey = key;
          laser.hitTime = 0.15;
        }
        if (Math.random() < 0.35) this.spawnSpark(x - dot.dx * 0.5, y - dot.dy * 0.5);
      }
      return false;
    }
    dot.x += dot.dx * distance;
    dot.y += dot.dy * distance;
    return true;
  }

  private spawnSpark(x: number, y: number): void {
    this.debris.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 36,
      vy: (Math.random() - 0.7) * 30,
      life: 0.1 + Math.random() * 0.2,
      rgb: [255, 90, 70],
    });
  }

  private renderLasers(): void {
    const data = this.pixels;
    const set = (x: number, y: number, r: number, g: number, b: number) => {
      const gx = Math.floor(x);
      const gy = Math.floor(y);
      if (gx < 0 || gx >= this.width || gy < 0 || gy >= this.height) return;
      const p = (gy * this.width + gx) * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = 255;
    };
    for (const dot of this.laserDots) set(dot.x, dot.y, 255, 48, 48);
    for (const tile of this.lasers.values()) {
      const { cx, cy, dx, dy, edge } = this.laserGeometry(tile);
      if (tile.on && !this.isLaserBlocked(tile)) {
        for (let d = edge + 0.5; d < edge + LASER_CANNON; d += 0.5) set(cx + dx * d, cy + dy * d, 150, 152, 158);
      }
      // Línea roja desde el centro que marca la dirección
      for (let d = 0; d <= edge - 0.5; d += 0.5) set(cx + dx * d, cy + dy * d, 228, 36, 36);
    }
  }

  /** Avanza perforado, recuperación y esquirlas. (mineX, mineY) es la celda bajo el taladro activo */
  updateTerrain(dt: number, mineX: number | null, mineY: number | null): void {
    this.terrainClock += dt;
    this.updateLasers(dt);
    let target: string | null = null;
    this.slimeMiningNow = false;
    if (this.slimeActive) {
      if (this.slimeMineKey !== null) {
        const mineTile = this.getSlimeMineableTile(this.slimeMineKey);
        if (!mineTile) {
          this.slimeMineKey = null;
        } else if (this.canSlimeMineTileFrom(this.slimeX, this.slimeY, mineTile, SandEngine.SLIME_MINE_REACH)) {
          target = this.slimeMineKey;
          this.slimeMiningNow = true;
        }
      }
    } else if (mineX !== null && mineY !== null) {
      const { left, top } = SandEngine.getTileOrigin(mineX, mineY, this.height);
      target = `${left},${top}`;
    }

    this.updateSlimeDrillFail(dt);

    for (const [key, tile] of this.terrain) {
      if (tile.mat === OBSIDIAN || tile.mat === MOLTEN_OBSIDIAN || this.isProtectedBorderTile(tile.tx, tile.ty)) {
        tile.mining = false;
        tile.idle = 0;
        continue;
      }
      const max = TERRAIN_LIFE[tile.mat];
      // El daño del taladro y de cada láser se suma
      let power = key === target && this.drillLevel >= max ? 1 : 0;
      if (this.laserLevel >= max) {
        for (const laser of this.lasers.values()) {
          if (laser.hitTime > 0 && laser.hitKey === key) power += 1;
        }
      }
      tile.mining = power > 0;
      if (tile.mining) {
        tile.idle = 0;
        tile.hp -= dt * power;
        const damage = 1 - Math.max(0, tile.hp) / max;
        // Cuanta menos vida, más esquirlas
        if (Math.random() < dt * (6 + 60 * damage * damage)) this.spawnDebris(tile, 1);
        if (tile.hp <= 0) this.breakTerrain(key, tile);
      } else if (tile.hp < max) {
        tile.idle += dt;
        if (tile.idle >= TERRAIN_HEAL_DELAY) tile.hp = Math.min(max, tile.hp + TERRAIN_HEAL_RATE * dt);
      }
    }

    for (const [key, plant] of this.plants) {
      if (plant.breakTimer >= 0) continue;
      let power = key === target ? 1 : 0;
      for (const laser of this.lasers.values()) {
        if (laser.hitTime > 0 && laser.hitKey === key) power += 1;
      }
      plant.mining = power > 0;
      if (plant.mining) {
        plant.idle = 0;
        plant.hp -= dt * power;
        if (Math.random() < dt * 28) {
          this.debris.push({
            x: plant.tx + Math.random() * TILE_SIZE,
            y: plant.ty + Math.random() * TILE_SIZE,
            vx: (Math.random() - 0.5) * 32,
            vy: -10 - Math.random() * 16,
            life: 0.25 + Math.random() * 0.28,
            rgb: [68, 168, 70],
          });
        }
        if (plant.hp <= 0) {
          this.triggerPlantCascade(key);
        }
      } else if (plant.hp < PLANT_LIFE) {
        plant.idle += dt;
        if (plant.idle >= 1.5) plant.hp = Math.min(PLANT_LIFE, plant.hp + 0.8 * dt);
      }
    }

    this.debris = this.debris.filter((d) => {
      d.life -= dt;
      d.vy += 60 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      return d.life > 0;
    });
  }

  private isTooHard(key: string): boolean {
    const t = this.terrain.get(key);
    if (!t) return false;
    return (
      t.mat === OBSIDIAN ||
      t.mat === MOLTEN_OBSIDIAN ||
      this.isProtectedBorderTile(t.tx, t.ty) ||
      this.drillLevel < TERRAIN_LIFE[t.mat]
    );
  }

  /** ¿El taladro no tiene nivel para el bloque de esta celda? */
  isDrillBlocked(x: number, y: number): boolean {
    const { left, top } = SandEngine.getTileOrigin(x, y, this.height);
    return this.isTooHard(`${left},${top}`);
  }

  /** El slime intenta taladrar, se pone colorado, suelta el taladro y queda triste */
  private updateSlimeDrillFail(dt: number): void {
    if (!this.slimeActive) {
      this.slimeFailT = -1;
      return;
    }
    if (this.slimeFailT < 0) {
      if (this.slimeMiningNow && this.slimeMineKey !== null && this.isTooHard(this.slimeMineKey)) {
        this.slimeFailT = 0;
        this.slimeFailKey = this.slimeMineKey;
      }
      return;
    }
    const before = this.slimeFailT;
    // Antes de soltarlo se cancela si cambia la orden o ya le alcanza el nivel
    if (before < SLIME_FAIL_DROP && (this.slimeMineKey !== this.slimeFailKey || !this.isTooHard(this.slimeFailKey))) {
      this.slimeFailT = -1;
      return;
    }
    this.slimeFailT += dt;
    if (before < SLIME_FAIL_DROP && this.slimeFailT >= SLIME_FAIL_DROP) this.dropSlimeDrill();
    if (this.slimeFailT >= SLIME_FAIL_END) this.slimeFailT = -1;
  }

  private dropSlimeDrill(): void {
    const tile = this.terrain.get(this.slimeFailKey)!;
    const dx = tile.tx + TILE_SIZE * 0.5 - this.slimeX;
    const dy = tile.ty + TILE_SIZE * 0.5 - this.slimeY;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const x = this.slimeX + ux * this.slimeW * 0.5;
    const y = this.slimeY + uy * this.slimeW * 0.5;
    let fall = 0;
    while (fall < 40) {
      const px = x + this.gravX * (fall + 2);
      const py = y + this.gravY * (fall + 2);
      if (px < 0 || px >= this.width || py < 0 || py >= this.height || this.hasSlimeSurfaceAt(px, py)) break;
      fall += 1;
    }
    this.slimeDrop = { x, y, ux, uy, fall };
    this.slimeRefusedKey = this.slimeFailKey;
    this.slimeMineKey = null;
    this.slimeMiningNow = false;
    this.slimeTargetX = null;
    this.slimeTargetY = null;
    this.slimePath = [];
  }

  private spawnDebris(tile: TerrainTile, count: number): void {
    for (let n = 0; n < count; n++) {
      this.debris.push({
        x: tile.tx + Math.random() * TILE_SIZE,
        y: tile.ty + Math.random() * TILE_SIZE,
        vx: (Math.random() - 0.5) * 30,
        vy: -8 - Math.random() * 18,
        life: 0.25 + Math.random() * 0.35,
        rgb: TERRAIN_RGB[tile.mat],
      });
    }
  }

  /** El bloque desaparece y deja una partícula de su elemento por cada píxel */
  private breakTerrain(key: string, tile: TerrainTile): void {
    if (tile.mat === OBSIDIAN || tile.mat === MOLTEN_OBSIDIAN || this.isProtectedBorderTile(tile.tx, tile.ty)) return;
    this.terrain.delete(key);
    this.terrainVersion += 1;
    if (this.slimeMineKey === key) {
      // Al destruir el bloque, termina el taladrado y vuelve a afectarle la gravedad
      this.slimeMineKey = null;
      this.slimeMiningNow = false;
      this.slimeTargetX = null;
      this.slimeTargetY = null;
      this.slimePath = [];
      this.slimePathIdx = 0;
      this.slimePathTargetCell = -1;
      this.slimeStickTimer = 0;
      this.slimeStickSide = 'none';
      this.slimeVx = 0;
      this.slimeVy = 0;
    }
    this.wallTiles.delete(key);
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = tile.tx + lx;
        const gy = tile.ty + ly;
        if (gx >= 0 && gx < this.width && gy >= 0 && gy < this.height) this.mat[this.idx(gx, gy)] = EMPTY;
      }
    }
    this.paintMaterialSquare(tile.mat, tile.tx, tile.ty, TILE_SIZE);
    this.spawnDebris(tile, 18);
  }

  setTerrainLighting(enabled: boolean): void {
    this.terrainLightingEnabled = enabled;
  }

  private ensureTerrainMask(): void {
    if (this.terrainMaskVersion === this.terrainVersion) return;
    this.terrainMask.fill(0);
    const W = this.width;
    const H = this.height;
    for (const tile of this.terrain.values()) {
      const x0 = Math.max(0, tile.tx);
      const x1 = Math.min(W - 1, tile.tx + TILE_SIZE - 1);
      const y0 = Math.max(0, tile.ty);
      const y1 = Math.min(H - 1, tile.ty + TILE_SIZE - 1);
      for (let gy = y0; gy <= y1; gy++) {
        const row = gy * W;
        for (let gx = x0; gx <= x1; gx++) {
          this.terrainMask[row + gx] = 1;
        }
      }
    }
    this.terrainMaskVersion = this.terrainVersion;
  }

  private hasTerrainAt(x: number, y: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return false;
    return this.terrainMask[iy * this.width + ix] !== 0;
  }

  private hasClearTerrainLine(x0: number, y0: number, x1: number, y1: number): boolean {
    this.ensureTerrainMask();
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.5) return !this.hasTerrainAt(x1, y1);
    const steps = Math.ceil(dist / 0.75);
    const W = this.width;
    const H = this.height;
    const mask = this.terrainMask;
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const ix = Math.floor(x0 + dx * t);
      const iy = Math.floor(y0 + dy * t);
      if (ix < 0 || ix >= W || iy < 0 || iy >= H) continue;
      if (mask[iy * W + ix] !== 0) return false;
    }
    return true;
  }

  /**
   * Comprueba si desde (x0, y0) se puede minar el bloque: distancia dentro de maxDist,
   * bloque iluminado al 100 % y sin ningún otro bloque de terreno intermedio.
   */
  private getSlimeMineableTile(key: string): { tx: number; ty: number; isPlant: boolean } | null {
    const terrain = this.terrain.get(key);
    if (terrain) return { tx: terrain.tx, ty: terrain.ty, isPlant: false };
    const plant = this.plants.get(key);
    if (plant && plant.breakTimer < 0) return { tx: plant.tx, ty: plant.ty, isPlant: true };
    return null;
  }

  private canSlimeMineTileFrom(
    x0: number,
    y0: number,
    tile: { tx: number; ty: number; isPlant?: boolean },
    maxDist = SandEngine.SLIME_MINE_REACH
  ): boolean {
    const x1 = tile.tx + TILE_SIZE * 0.5;
    const y1 = tile.ty + TILE_SIZE * 0.5;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist > maxDist) return false;

    if (dist < 0.5) return true;
    this.ensureTerrainMask();
    const W = this.width;
    const H = this.height;
    const mask = this.terrainMask;
    const xEnd = tile.tx + TILE_SIZE;
    const yEnd = tile.ty + TILE_SIZE;
    const steps = Math.ceil(dist / 0.75);
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const ix = Math.floor(x0 + dx * t);
      const iy = Math.floor(y0 + dy * t);
      if (ix >= tile.tx && ix < xEnd && iy >= tile.ty && iy < yEnd) return true;
      if (ix < 0 || ix >= W || iy < 0 || iy >= H) continue;
      if (mask[iy * W + ix] !== 0) return false;
    }
    return true;
  }

  /**
   * Calcula la iluminación por cuadrante combinando:
   * 1) Tamaño de cavidad conectada (aire o partículas):
   *    <10 => 0 %, 10-14 => 30 %, 15-19 => 65 %, 20+ (o borde superior) => 100 %
   * 2) Caída gradual hacia el interior del terreno (30-32 % por capa)
   * 3) Luz de lava (radio de 3 cuadrantes) y luz radial del slime activo
   */
  private ensureTerrainLightGrid(): void {
    const W = this.width;
    const H = this.height;
    const phaseY = ((H % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
    const cols = Math.ceil(W / TILE_SIZE);
    const rows = Math.floor((H - 1 - phaseY) / TILE_SIZE) + 2;
    const total = cols * rows;

    this.terrainLightCols = cols;
    this.terrainLightRows = rows;
    this.terrainLightPhaseY = phaseY;

    if (this.terrainLightBuf.length < total) {
      this.terrainDepthBuf = new Uint8Array(total);
      this.terrainLightBuf = new Uint8Array(total);
      this.terrainOpenBuf = new Uint8Array(total);
      this.terrainLavaBuf = new Uint8Array(total);
      this.terrainVisitBuf = new Int32Array(total);
      this.terrainQueueBuf = new Int32Array(total);
      this.terrainCompBuf = new Int32Array(total);
    }

    const depth = this.terrainDepthBuf;
    const light = this.terrainLightBuf;
    const open = this.terrainOpenBuf;
    const lava = this.terrainLavaBuf;
    const visited = this.terrainVisitBuf;
    const queue = this.terrainQueueBuf;
    const comp = this.terrainCompBuf;

    depth.fill(255, 0, total);
    light.fill(0, 0, total);
    open.fill(0, 0, total);
    lava.fill(0, 0, total);

    const tileCoords = (tx: number, ty: number) => ({
      c: tx / TILE_SIZE,
      r: (ty - phaseY) / TILE_SIZE + 1,
    });

    for (const tile of this.terrain.values()) {
      const { c, r } = tileCoords(tile.tx, tile.ty);
      if (c >= 0 && c < cols && r >= 0 && r < rows) {
        depth[r * cols + c] = 1;
      }
    }

    const hasAnyLava = this.lavaCount > 0;

    // 1. Marcar cuadrantes libres (aire o partículas sueltas) y detectar lava
    for (let r = 0; r < rows; r++) {
      const nty = (r - 1) * TILE_SIZE + phaseY;
      const y0 = Math.max(0, nty);
      const y1 = Math.min(H - 1, nty + TILE_SIZE - 1);
      if (y0 > y1) continue;
      for (let c = 0; c < cols; c++) {
        const cell = r * cols + c;
        const ntx = c * TILE_SIZE;
        const x0 = Math.max(0, ntx);
        const x1 = Math.min(W - 1, ntx + TILE_SIZE - 1);
        if (x0 > x1) continue;

        if (hasAnyLava) {
          let foundLava = false;
          for (let gy = y0; gy <= y1 && !foundLava; gy++) {
            const rowOff = gy * W;
            for (let gx = x0; gx <= x1; gx++) {
              if (this.mat[rowOff + gx] === LAVA) {
                foundLava = true;
                break;
              }
            }
          }
          if (foundLava) {
            lava[cell] = 1;
          }
        }

        if (depth[cell] !== 255) continue;
        const sx = ntx < 0 ? 0 : ntx + 2 < W ? ntx + 2 : W - 1;
        const sy = nty < 0 ? 0 : nty + 2 < H ? nty + 2 : H - 1;
        const m = this.mat[sy * W + sx];
        if (m !== WALL && m !== CONVEYOR) {
          open[cell] = 1;
        }
      }
    }

    // 2. Flood-fill de cavidades libres para medir el área conectada de cada espacio
    this.terrainLightVisitId += 1;
    if (this.terrainLightVisitId > 0x70000000) {
      visited.fill(0, 0, total);
      this.terrainLightVisitId = 1;
    }
    const stamp = this.terrainLightVisitId;

    for (let cell = 0; cell < total; cell++) {
      if (open[cell] === 0 || visited[cell] === stamp) continue;
      let qHead = 0;
      let qTail = 0;
      let compLen = 0;
      let touchesSky = false;

      visited[cell] = stamp;
      queue[qTail++] = cell;

      while (qHead < qTail) {
        const cur = queue[qHead++];
        comp[compLen++] = cur;
        const cr = Math.floor(cur / cols);
        const cc = cur - cr * cols;
        const nty = (cr - 1) * TILE_SIZE + phaseY;
        if (nty <= 0) touchesSky = true;

        if (cc > 0) {
          const n = cur - 1;
          if (open[n] !== 0 && visited[n] !== stamp) {
            visited[n] = stamp;
            queue[qTail++] = n;
          }
        }
        if (cc < cols - 1) {
          const n = cur + 1;
          if (open[n] !== 0 && visited[n] !== stamp) {
            visited[n] = stamp;
            queue[qTail++] = n;
          }
        }
        if (cr > 0) {
          const n = cur - cols;
          if (open[n] !== 0 && visited[n] !== stamp) {
            visited[n] = stamp;
            queue[qTail++] = n;
          }
        }
        if (cr < rows - 1) {
          const n = cur + cols;
          if (open[n] !== 0 && visited[n] !== stamp) {
            visited[n] = stamp;
            queue[qTail++] = n;
          }
        }
      }

      const baseLight = touchesSky || compLen >= 20 ? 100 : compLen >= 15 ? 65 : compLen >= 10 ? 30 : 0;
      if (baseLight > 0) {
        for (let i = 0; i < compLen; i++) {
          light[comp[i]] = baseLight;
        }
      }
    }

    // 3. Emisión de luz de lava (siempre brilla y propaga calor 100 > 50 > 10)
    if (hasAnyLava) {
      for (let cell = 0; cell < total; cell++) {
        if (lava[cell] !== 0) light[cell] = 100;
      }
      for (let pass = 0; pass < 2; pass++) {
        for (let r = 0; r < rows; r++) {
          const rowOff = r * cols;
          for (let c = 0; c < cols; c++) {
            const cell = rowOff + c;
            if (lava[cell] === 0) continue;
            const cur = light[cell];
            const nextLight = cur >= 85 ? 50 : cur >= 45 ? 10 : 0;
            if (nextLight <= 0) continue;
            if (c > 0 && nextLight > light[cell - 1]) {
              light[cell - 1] = nextLight;
              lava[cell - 1] = 1;
            }
            if (c < cols - 1 && nextLight > light[cell + 1]) {
              light[cell + 1] = nextLight;
              lava[cell + 1] = 1;
            }
            if (r > 0 && nextLight > light[cell - cols]) {
              light[cell - cols] = nextLight;
              lava[cell - cols] = 1;
            }
            if (r < rows - 1 && nextLight > light[cell + cols]) {
              light[cell + cols] = nextLight;
              lava[cell + cols] = 1;
            }
          }
        }
      }
    }

    // 4. Propagación rápida hacia el interior del terreno: borde recibe luz de la cavidad, luego cae 100 > 50 > 10 > 0
    for (let r = 0; r < rows; r++) {
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const cell = rowOff + c;
        if (open[cell] === 0) continue;
        const curLight = light[cell];
        if (curLight <= 0) continue;
        if (c > 0 && open[cell - 1] === 0 && curLight > light[cell - 1]) light[cell - 1] = curLight;
        if (c < cols - 1 && open[cell + 1] === 0 && curLight > light[cell + 1]) light[cell + 1] = curLight;
        if (r > 0 && open[cell - cols] === 0 && curLight > light[cell - cols]) light[cell - cols] = curLight;
        if (r < rows - 1 && open[cell + cols] === 0 && curLight > light[cell + cols]) light[cell + cols] = curLight;
      }
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let r = 0; r < rows; r++) {
        const rowOff = r * cols;
        for (let c = 0; c < cols; c++) {
          const cell = rowOff + c;
          if (open[cell] !== 0) continue;
          const cur = light[cell];
          const nextLight = cur >= 85 ? 50 : cur >= 45 ? 10 : 0;
          if (nextLight <= 0) continue;
          if (c > 0 && open[cell - 1] === 0 && nextLight > light[cell - 1]) light[cell - 1] = nextLight;
          if (c < cols - 1 && open[cell + 1] === 0 && nextLight > light[cell + 1]) light[cell + 1] = nextLight;
          if (r > 0 && open[cell - cols] === 0 && nextLight > light[cell - cols]) light[cell - cols] = nextLight;
          if (r < rows - 1 && open[cell + cols] === 0 && nextLight > light[cell + cols]) light[cell + cols] = nextLight;
        }
      }
    }

    // Mantener depth sincronizado (0 = iluminado, 1 = penumbra, 2 = oscuridad) por compatibilidad
    for (let cell = 0; cell < total; cell++) {
      if (depth[cell] === 255) continue;
      const l = light[cell];
      depth[cell] = l >= 85 ? 0 : l >= 30 ? 1 : 2;
    }
  }

  /**
   * Con el slime activo, el taladro puede picar cualquier bloque alcanzable
   * con línea de visión despejada (sin importar su nivel de iluminación).
   */
  canMineTerrainAt(gx: number, gy: number): boolean {
    if (!this.slimeActive) return true;
    if (this.terrain.size === 0) return false;
    const { left, top } = SandEngine.getTileOrigin(gx, gy, this.height);
    const tile = this.terrain.get(`${left},${top}`);
    if (!tile) return false;

    const x0 = this.slimeX;
    const y0 = this.slimeY;
    const x1 = left + TILE_SIZE * 0.5;
    const y1 = top + TILE_SIZE * 0.5;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return true;

    this.ensureTerrainMask();
    const W = this.width;
    const H = this.height;
    const mask = this.terrainMask;
    const xEnd = left + TILE_SIZE;
    const yEnd = top + TILE_SIZE;
    const steps = Math.ceil(dist / 0.8);
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const ix = Math.floor(x0 + dx * t);
      const iy = Math.floor(y0 + dy * t);
      if (ix >= left && ix < xEnd && iy >= top && iy < yEnd) return true;
      if (ix < 0 || ix >= W || iy < 0 || iy >= H) continue;
      if (mask[iy * W + ix] !== 0) return false;
    }
    return true;
  }

  /**
   * Iluminación escalonada por cuadrante sobre terreno, muros y partículas atrapadas.
   */
  private renderTerrainLighting(): void {
    if (!this.terrainLightingEnabled || this.terrain.size === 0) return;

    const W = this.width;
    const H = this.height;
    const data = this.pixels;
    this.ensureTerrainLightGrid();
    const cols = this.terrainLightCols;
    const rows = this.terrainLightRows;
    const phaseY = this.terrainLightPhaseY;
    const depth = this.terrainDepthBuf;
    const light = this.terrainLightBuf;
    const lava = this.terrainLavaBuf;

    // Tinte oscuro acorde al bioma para sombras más ricas y naturales
    const sr = this.biome === 'roca' ? 10 : this.biome === 'arena' ? 18 : 20;
    const sg = this.biome === 'roca' ? 12 : this.biome === 'arena' ? 13 : 14;
    const sb = this.biome === 'roca' ? 19 : this.biome === 'arena' ? 10 : 11;

    for (let r = 0; r < rows; r++) {
      const ty = (r - 1) * TILE_SIZE + phaseY;
      const y0 = Math.max(0, ty);
      const y1 = Math.min(H - 1, ty + TILE_SIZE - 1);
      if (y0 > y1) continue;
      for (let c = 0; c < cols; c++) {
        const tx = c * TILE_SIZE;
        const x0 = Math.max(0, tx);
        const x1 = Math.min(W - 1, tx + TILE_SIZE - 1);
        if (x0 > x1) continue;

        const cell = r * cols + c;
        const l = light[cell];
        const isTerrain = depth[cell] !== 255;
        const warm = lava[cell] !== 0 && isTerrain;

        if (l >= 85 && !warm) continue;

        if (l >= 85) {
          // Borde de roca tocando lava: brillo cálido
          for (let gy = y0; gy <= y1; gy++) {
            const row = gy * W;
            for (let gx = x0; gx <= x1; gx++) {
              const p = (row + gx) * 4;
              data[p] = clampByte(data[p] + 20);
              data[p + 1] = clampByte(data[p + 1] + 8);
              data[p + 2] = clampByte(data[p + 2] - 4);
            }
          }
        } else if (l >= 10) {
          // Escalones directos: 65 % (cavidad 15-19), 50 % (segunda capa), 30 % (cavidad 10-14), 10 % (tercera capa)
          const keep = l / 100;
          const inv = 1 - keep;
          const addR = sr * inv + (warm ? 10 * keep : 0);
          const addG = sg * inv + (warm ? 4 * keep : 0);
          const addB = sb * inv - (warm ? 2 * keep : 0);
          for (let gy = y0; gy <= y1; gy++) {
            const row = gy * W;
            for (let gx = x0; gx <= x1; gx++) {
              const p = (row + gx) * 4;
              data[p] = clampByte(data[p] * keep + addR);
              data[p + 1] = clampByte(data[p + 1] * keep + addG);
              data[p + 2] = clampByte(data[p + 2] * keep + addB);
            }
          }
        } else if (isTerrain) {
          // Interior profundo de roca: oscuridad con bisel sutil
          for (let gy = y0; gy <= y1; gy++) {
            const ly = gy - ty;
            const row = gy * W;
            for (let gx = x0; gx <= x1; gx++) {
              const lx = gx - tx;
              const bevel = ly === 0 || lx === 0 ? 3 : ly === TILE_SIZE - 1 || lx === TILE_SIZE - 1 ? -3 : 0;
              const p = (row + gx) * 4;
              data[p] = clampByte(sr + bevel);
              data[p + 1] = clampByte(sg + bevel);
              data[p + 2] = clampByte(sb + bevel);
            }
          }
        } else {
          // Cuadrante de aire o partículas atrapadas en bolsillo oscuro (<10)
          for (let gy = y0; gy <= y1; gy++) {
            const row = gy * W;
            for (let gx = x0; gx <= x1; gx++) {
              const p = (row + gx) * 4;
              data[p] = sr;
              data[p + 1] = sg;
              data[p + 2] = sb;
            }
          }
        }
      }
    }
  }

  // ==================== Personaje Slime ====================

  private static lerpAngle(from: number, to: number, t: number): number {
    const diff = Math.atan2(Math.sin(to - from), Math.cos(to - from));
    return from + diff * t;
  }

  setSlimeActive(active: boolean): void {
    if (this.slimeActive === active) return;
    this.slimeActive = active;
    this.slimeTargetX = null;
    this.slimeTargetY = null;
    this.slimeMineKey = null;
    this.slimeMiningNow = false;
    this.slimeHolding = false;
    this.slimeWebActive = false;
    this.slimeWebOmega = 0;
    this.slimeWebSpeed = 0;
    this.slimeWebVisualCurve = 0;
    this.slimeLaunched = false;
    this.slimeStickTimer = 0;
    this.slimeStickSide = 'none';
    this.slimeJumpCount = 0;
    this.slimeWasNearSurface = false;
    this.slimeLastJumpTime = -999;
    this.slimePath = [];
    this.slimePathIdx = 0;
    this.slimePathTargetCell = -1;
    this.slimeVx = 0;
    this.slimeVy = 0;
    if (active) {
      this.ensureTerrainMask();
      this.resolveSlimeOutOfTerrain();
    }
  }

  isSlimeActive(): boolean {
    return this.slimeActive;
  }

  setSlimeDragging(dragging: boolean): void {
    this.slimeDragging = dragging;
  }

  getSlimePos(): { x: number; y: number; w: number; h: number; targetX: number | null; targetY: number | null } {
    return {
      x: this.slimeX,
      y: this.slimeY,
      w: this.slimeW,
      h: this.slimeH,
      targetX: this.slimeTargetX,
      targetY: this.slimeTargetY,
    };
  }

  getSlimeMineTarget(): { tx: number; ty: number } | null {
    if (!this.slimeActive || this.slimeMineKey === null) return null;
    const tile = this.getSlimeMineableTile(this.slimeMineKey);
    return tile ? { tx: tile.tx, ty: tile.ty } : null;
  }

  clearSlimeMineTarget(): void {
    this.slimeMineKey = null;
    this.slimeMiningNow = false;
  }

  isPointOnSlime(gx: number, gy: number, pad = 2.5): boolean {
    const hw = this.slimeW * 0.5 + pad;
    const hh = this.slimeH * 0.5 + pad;
    return Math.abs(gx - this.slimeX) <= hw && Math.abs(gy - this.slimeY) <= hh;
  }

  setSlimePosition(gx: number, gy: number): void {
    this.slimeX = Math.max(2.5, Math.min(this.width - 2.5, gx));
    this.slimeY = Math.max(2.5, Math.min(this.height - 2.5, gy));
    this.slimeVx = 0;
    this.slimeVy = 0;
    this.slimeTargetX = null;
    this.slimeTargetY = null;
    this.slimeMineKey = null;
    this.slimeMiningNow = false;
    this.slimeHolding = false;
    this.slimeWebActive = false;
    this.slimeWebOmega = 0;
    this.slimeWebSpeed = 0;
    this.slimeWebVisualCurve = 0;
    this.slimeLaunched = false;
    this.slimeStickTimer = 0;
    this.slimeStickSide = 'none';
    this.slimeJumpCount = 0;
    this.slimeWasNearSurface = false;
    this.slimeLastJumpTime = -999;
    this.slimePath = [];
    this.slimePathTargetCell = -1;
  }

  getSlimeWebState(): { x0: number; y0: number; x1: number; y1: number; curve: number } | null {
    if (!this.slimeActive || !this.slimeWebActive) return null;
    if (Math.hypot(this.slimeWebX - this.slimeX, this.slimeWebY - this.slimeY) < 1.2) return null;
    return {
      x0: this.slimeX,
      y0: this.slimeY,
      x1: this.slimeWebX,
      y1: this.slimeWebY,
      curve: this.slimeWebVisualCurve,
    };
  }

  private getSlimeWebAnchor(tx: number, ty: number): { x: number; y: number; clear: boolean } {
    const cx = Math.max(2, Math.min(this.width - 2, tx));
    const cy = Math.max(2, Math.min(this.height - 2, ty));
    if (!this.hasTerrainAt(cx, cy)) {
      return { x: cx, y: cy, clear: this.hasClearTerrainLine(this.slimeX, this.slimeY, cx, cy) };
    }
    // Si el dedo está dentro de un bloque de terreno, anclar en la cara frontal si no hay otro terreno en medio
    const dx = this.slimeX - cx;
    const dy = this.slimeY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.5) return { x: cx, y: cy, clear: false };
    const ux = dx / dist;
    const uy = dy / dist;
    const maxMarch = Math.min(dist, TILE_SIZE + 2.5);
    for (let d = 0.75; d <= maxMarch; d += 0.75) {
      const px = cx + ux * d;
      const py = cy + uy * d;
      if (!this.hasTerrainAt(px, py)) {
        const ax = Math.max(2, Math.min(this.width - 2, px));
        const ay = Math.max(2, Math.min(this.height - 2, py));
        return { x: ax, y: ay, clear: this.hasClearTerrainLine(this.slimeX, this.slimeY, ax, ay) };
      }
    }
    return { x: cx, y: cy, clear: false };
  }

  private isSlimeAnchorTile(left: number, top: number): boolean {
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return false;
    const key = `${left},${top}`;
    if (
      this.terrain.has(key) ||
      this.wallTiles.has(key) ||
      this.conveyors.has(key) ||
      this.hoppers.has(key) ||
      this.filters.has(key) ||
      this.reducers.has(key) ||
      this.gates.get(key)?.open === false
    ) {
      return true;
    }
    return false;
  }

  private trySnapSlimeToNearbyBlock(refX: number, refY: number): boolean {
    const collHW = 1.95;
    const collHH = 1.95;
    const origin = SandEngine.getTileOrigin(refX, refY, this.height);
    const candidates: Array<{ left: number; top: number; dist: number }> = [];

    const checkTile = (left: number, top: number, bias: number) => {
      if (!this.isSlimeAnchorTile(left, top)) return;
      const cx = left + TILE_SIZE * 0.5;
      const cy = top + TILE_SIZE * 0.5;
      candidates.push({ left, top, dist: Math.hypot(cx - refX, cy - refY) + bias });
    };

    checkTile(origin.left, origin.top, -10);
    if (candidates.length === 0) {
      for (const [dx, dy] of [
        [0, -1],
        [0, 1],
        [-1, 0],
        [1, 0],
      ]) {
        checkTile(origin.left + dx * TILE_SIZE, origin.top + dy * TILE_SIZE, 0);
      }
    }
    if (candidates.length === 0) {
      for (const [dx, dy] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        checkTile(origin.left + dx * TILE_SIZE, origin.top + dy * TILE_SIZE, 1.5);
      }
    }
    if (candidates.length === 0) return false;

    candidates.sort((a, b) => a.dist - b.dist);
    const chosen = candidates[0];
    const bcx = chosen.left + TILE_SIZE * 0.5;
    const bcy = chosen.top + TILE_SIZE * 0.5;

    const faces = [
      { x: bcx, y: chosen.top - collHH - 0.1, nx: 0, ny: 1 },
      { x: bcx, y: chosen.top + TILE_SIZE + collHH + 0.1, nx: 0, ny: -1 },
      { x: chosen.left - collHW - 0.1, y: bcy, nx: 1, ny: 0 },
      { x: chosen.left + TILE_SIZE + collHW + 0.1, y: bcy, nx: -1, ny: 0 },
    ];

    let best: { x: number; y: number; nx: number; ny: number; score: number } | null = null;
    for (const f of faces) {
      if (f.x < collHW || f.x > this.width - collHW || f.y < collHH || f.y > this.height - collHH) continue;
      if (this.slimeOverlapsTerrain(f.x, f.y, collHW, collHH)) continue;
      // Preferir la cara más cercana al dedo; en empate, la más cercana al slime
      const score = Math.hypot(f.x - refX, f.y - refY) + Math.hypot(f.x - this.slimeX, f.y - this.slimeY) * 0.2;
      if (!best || score < best.score) best = { ...f, score };
    }

    if (!best) return false;

    // Solo permitir un salto corto y con visión directa desde la posición real del slime (nunca teletransportar)
    const hopDist = Math.hypot(best.x - this.slimeX, best.y - this.slimeY);
    if (hopDist > 12 || !this.hasClearTerrainLine(this.slimeX, this.slimeY, best.x, best.y)) {
      return false;
    }

    this.slimeX = best.x;
    this.slimeY = best.y;
    this.slimeVx = 0;
    this.slimeVy = 0;
    const dotGrav = best.nx * this.gravX + best.ny * this.gravY;
    this.slimeStickSide = dotGrav > 0.55 ? 'floor' : dotGrav < -0.55 ? 'ceiling' : 'wall';
    this.slimeStickSupX = best.nx;
    this.slimeStickSupY = best.ny;
    this.slimeStickTimer = 3.0;
    this.slimeSquash = 1.4;
    return true;
  }

  startSlimeHold(gx: number, gy: number, isDrill: boolean): void {
    if (!this.slimeActive) return;
    const tx = Math.max(2, Math.min(this.width - 2, gx));
    const ty = Math.max(2, Math.min(this.height - 2, gy));
    this.slimeHolding = true;
    this.slimeHoldX = tx;
    this.slimeHoldY = ty;
    this.slimeLaunched = false;
    this.slimeWebSpeed = Math.min(28, Math.hypot(this.slimeVx, this.slimeVy) * 0.4);
    this.slimeStickTimer = 0;
    this.slimeStickSide = 'none';
    this.slimeRefusedKey = '';
    if (isDrill) {
      this.setSlimeMineTarget(tx, ty, true);
    } else {
      this.setSlimeTarget(tx, ty, false);
    }
  }

  updateSlimeHold(gx: number, gy: number, isDrill: boolean): void {
    if (!this.slimeActive || !this.slimeHolding) return;
    const tx = Math.max(2, Math.min(this.width - 2, gx));
    const ty = Math.max(2, Math.min(this.height - 2, gy));
    const moved = Math.hypot(tx - this.slimeHoldX, ty - this.slimeHoldY);
    if (this.slimeWebActive && moved > 0) {
      // Todo arrastre suma impulso; jalar alejándose del slime suma el doble
      const rx = tx - this.slimeX;
      const ry = ty - this.slimeY;
      const away = ((tx - this.slimeHoldX) * rx + (ty - this.slimeHoldY) * ry) / Math.max(1, Math.hypot(rx, ry));
      this.slimeWebPull = Math.min(120, this.slimeWebPull + (moved + Math.max(0, away)) * 2.5);
    }
    this.slimeHoldX = tx;
    this.slimeHoldY = ty;
    if (isDrill) {
      const origin = SandEngine.getTileOrigin(tx, ty, this.height);
      const tile = this.getSlimeMineableTile(`${origin.left},${origin.top}`);
      if (tile) {
        this.setSlimeMineTarget(tx, ty, true);
      } else {
        // Arrastrar el taladro por espacio vacío también mueve/arrastra al slime con el hilo
        this.slimeMineKey = null;
        this.slimeMiningNow = false;
        this.slimeTargetX = tx;
        this.slimeTargetY = ty;
        if (!this.slimeWebActive && moved > 3.5) {
          this.rebuildSlimePath();
        }
      }
    } else {
      this.slimeMineKey = null;
      this.slimeMiningNow = false;
      this.slimeTargetX = tx;
      this.slimeTargetY = ty;
      if (!this.slimeWebActive && moved > 3.5) {
        this.rebuildSlimePath();
      }
    }
  }

  releaseSlimeHold(): void {
    if (!this.slimeHolding) return;
    const refX = this.slimeHoldX;
    const refY = this.slimeHoldY;
    const hadActiveMine = this.slimeMineKey !== null;
    this.slimeHolding = false;
    this.slimeWebActive = false;
    this.slimeWebOmega = 0;
    this.slimeWebSpeed = 0;
    this.slimeWebVisualCurve = 0;

    if (!hadActiveMine) {
      this.slimeTargetX = null;
      this.slimeTargetY = null;
      this.slimePath = [];
      this.slimePathIdx = 0;
      this.slimePathTargetCell = -1;
      const speed = Math.hypot(this.slimeVx, this.slimeVy);
      if (speed >= 36) {
        // Impulso elástico al soltar en movimiento para poder lanzarlo hacia techos o paredes
        const boost = 1.12;
        const nextSpeed = Math.min(185, speed * boost);
        const scale = nextSpeed / speed;
        this.slimeVx *= scale;
        this.slimeVy *= scale;
        this.slimeStickTimer = 0;
        this.slimeStickSide = 'none';
        this.slimeLaunched = true;
      } else if (!this.trySnapSlimeToNearbyBlock(refX, refY)) {
        this.slimeStickTimer = 0;
        this.slimeStickSide = 'none';
        this.slimeLaunched = false;
      } else {
        this.slimeLaunched = false;
      }
    } else {
      this.slimeLaunched = false;
      const mineTile = this.getSlimeMineableTile(this.slimeMineKey!);
      if (mineTile && this.canSlimeMineTileFrom(this.slimeX, this.slimeY, mineTile, SandEngine.SLIME_MINE_REACH)) {
        this.trySnapSlimeToNearbyBlock(refX, refY);
      }
    }
  }

  setSlimeTarget(gx: number, gy: number, preserveMine = false): void {
    if (!this.slimeActive) return;
    if (!preserveMine) {
      this.slimeMineKey = null;
      this.slimeMiningNow = false;
    }
    const tx = Math.max(2, Math.min(this.width - 2, gx));
    const ty = Math.max(2, Math.min(this.height - 2, gy));
    const isNewTarget =
      this.slimeTargetX === null ||
      this.slimeTargetY === null ||
      Math.hypot(tx - this.slimeTargetX, ty - this.slimeTargetY) > 6;
    if (isNewTarget) {
      this.slimeJumpCount = 0;
      this.slimeLastJumpTime = -999;
    }
    this.slimeTargetX = tx;
    this.slimeTargetY = ty;
    if (!preserveMine && Math.hypot(tx - this.slimeX, ty - this.slimeY) > 0.5) {
      const tanX = -this.gravY;
      const tanY = this.gravX;
      this.slimeFacing = (tx - this.slimeX) * tanX + (ty - this.slimeY) * tanY >= 0 ? 1 : -1;
    }
    this.rebuildSlimePath();
  }

  /**
   * Busca con BFS desde la posición actual del slime la primera celda alcanzable desde
   * la cual ya puede minar el bloque objetivo (acercamiento mínimo, nunca se pasa de largo).
   */
  private assignNearestSlimeMinePath(tile: { tx: number; ty: number; isPlant?: boolean }): boolean {
    const W = this.width;
    const H = this.height;
    const phaseY = ((H % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
    const cols = Math.ceil(W / TILE_SIZE);
    const rows = Math.floor((H - 1 - phaseY) / TILE_SIZE) + 2;
    const total = cols * rows;

    this.ensureTerrainMask();
    this.ensureTerrainLightGrid();
    const mask = this.terrainMask;

    const toCell = (x: number, y: number) => {
      const c = Math.max(0, Math.min(cols - 1, Math.floor(x / TILE_SIZE)));
      const r = Math.max(0, Math.min(rows - 1, Math.floor((y - phaseY) / TILE_SIZE) + 1));
      return r * cols + c;
    };

    const isWalkableCell = (cell: number): boolean => {
      const r = (cell / cols) | 0;
      const c = cell - r * cols;
      const tx = c * TILE_SIZE;
      const ty = (r - 1) * TILE_SIZE + phaseY;
      if (tx + TILE_SIZE <= 0 || tx >= W || ty + TILE_SIZE <= 0 || ty >= H) return false;
      const sx = tx < 0 ? 0 : tx + 2 < W ? tx + 2 : W - 1;
      const sy = ty < 0 ? 0 : ty + 2 < H ? ty + 2 : H - 1;
      return mask[sy * W + sx] === 0;
    };

    if (this.slimeBfsQueue.length < total) {
      this.slimeBfsQueue = new Int32Array(total);
      this.slimeBfsPrev = new Int32Array(total);
      this.slimeBfsStamp = new Int32Array(total);
    }

    this.slimeBfsStampId += 1;
    if (this.slimeBfsStampId > 0x70000000) {
      this.slimeBfsStamp.fill(0);
      this.slimeBfsStampId = 1;
    }
    const stamp = this.slimeBfsStampId;
    const q = this.slimeBfsQueue;
    const prev = this.slimeBfsPrev;
    const vis = this.slimeBfsStamp;

    const startCell = toCell(this.slimeX, this.slimeY);
    const targetX = tile.tx + TILE_SIZE * 0.5;
    const targetY = tile.ty + TILE_SIZE * 0.5;

    let head = 0;
    let tail = 0;
    vis[startCell] = stamp;
    prev[startCell] = -1;
    q[tail++] = startCell;

    let foundCell = -1;
    let foundX = this.slimeX;
    let foundY = this.slimeY;

    while (head < tail) {
      const cur = q[head++];
      const r = (cur / cols) | 0;
      const c = cur - r * cols;
      const cx = Math.max(2, Math.min(W - 2, c * TILE_SIZE + TILE_SIZE * 0.5));
      const cy = Math.max(2, Math.min(H - 2, (r - 1) * TILE_SIZE + phaseY + TILE_SIZE * 0.5));

      if (
        cur !== startCell &&
        Math.hypot(cx - targetX, cy - targetY) <= SandEngine.SLIME_MINE_STOP_DIST &&
        !this.slimeOverlapsTerrain(cx, cy, 1.95, 1.95) &&
        this.canSlimeMineTileFrom(cx, cy, tile, SandEngine.SLIME_MINE_STOP_DIST)
      ) {
        foundCell = cur;
        foundX = cx;
        foundY = cy;
        break;
      }

      if (c > 0) {
        const n = cur - 1;
        if (vis[n] !== stamp && isWalkableCell(n)) {
          vis[n] = stamp;
          prev[n] = cur;
          q[tail++] = n;
        }
      }
      if (c < cols - 1) {
        const n = cur + 1;
        if (vis[n] !== stamp && isWalkableCell(n)) {
          vis[n] = stamp;
          prev[n] = cur;
          q[tail++] = n;
        }
      }
      if (r > 0) {
        const n = cur - cols;
        if (vis[n] !== stamp && isWalkableCell(n)) {
          vis[n] = stamp;
          prev[n] = cur;
          q[tail++] = n;
        }
      }
      if (r < rows - 1) {
        const n = cur + cols;
        if (vis[n] !== stamp && isWalkableCell(n)) {
          vis[n] = stamp;
          prev[n] = cur;
          q[tail++] = n;
        }
      }
    }

    if (foundCell === -1) {
      this.slimeTargetX = null;
      this.slimeTargetY = null;
      this.slimePath = [];
      this.slimePathIdx = 0;
      this.slimePathTargetCell = -1;
      return false;
    }

    const rev: number[] = [];
    let cur = foundCell;
    while (cur !== -1 && cur !== startCell) {
      rev.push(cur);
      cur = prev[cur];
    }
    rev.reverse();

    this.slimeTargetX = foundX;
    this.slimeTargetY = foundY;
    this.slimePath = rev;
    this.slimePathIdx = 0;
    this.slimePathTargetCell = foundCell;
    this.slimePathTerrainVer = this.terrainVersion;
    this.slimePathGravAngle = this.gravityAngle;
    return true;
  }

  /**
   * Con el taladro y el slime activo, verifica primero si ya puede minar el bloque desde su
   * posición actual. Solo se acerca si es necesario y hasta la distancia mínima para picar.
   */
  setSlimeMineTarget(gx: number, gy: number, allowMoveToEmpty = true): void {
    if (!this.slimeActive) return;
    const { left, top } = SandEngine.getTileOrigin(gx, gy, this.height);
    const key = `${left},${top}`;
    if (key === this.slimeRefusedKey) return;
    const tile = this.getSlimeMineableTile(key);
    if (!tile) {
      if (allowMoveToEmpty) this.setSlimeTarget(gx, gy, false);
      return;
    }

    const mx = left + TILE_SIZE * 0.5;
    const my = top + TILE_SIZE * 0.5;

    // Si ya está minando este mismo bloque y sigue con ruta válida, no reiniciar
    if (this.slimeMineKey === key) {
      if (this.canSlimeMineTileFrom(this.slimeX, this.slimeY, tile, SandEngine.SLIME_MINE_REACH)) {
        this.slimeTargetX = null;
        this.slimeTargetY = null;
        this.slimePath = [];
        this.slimePathIdx = 0;
        this.slimeFacing = mx >= this.slimeX ? 1 : -1;
        return;
      }
      if (this.slimeTargetX !== null && this.slimeTargetY !== null) return;
    }

    const isSameMineKey = this.slimeMineKey === key;
    this.slimeMineKey = key;
    this.slimeMineX = mx;
    this.slimeMineY = my;
    {
      const tanX = -this.gravY;
      const tanY = this.gravX;
      this.slimeFacing = (mx - this.slimeX) * tanX + (my - this.slimeY) * tanY >= 0 ? 1 : -1;
    }
    this.slimeMineRepathTimer = 0;
    if (!isSameMineKey) {
      this.slimeJumpCount = 0;
      this.slimeLastJumpTime = -999;
    }

    // 1. Si ya puede minar el bloque desde donde está, NO moverse
    if (this.canSlimeMineTileFrom(this.slimeX, this.slimeY, tile, SandEngine.SLIME_MINE_REACH)) {
      this.slimeTargetX = null;
      this.slimeTargetY = null;
      this.slimePath = [];
      this.slimePathIdx = 0;
      this.slimePathTargetCell = -1;
      this.slimeVx = 0;
      this.slimeVy = 0;
      return;
    }

    // 2. Solo si hace falta, ir al punto alcanzable más cercano en rango de minado
    if (!this.assignNearestSlimeMinePath(tile)) {
      this.slimeMineRepathTimer = 0.35;
    }
  }

  /** Superficie caminable para el slime: terreno (sólido) + muros, cintas, filtros y tolvas (atravesables; los objetos rígidos no colisionan) */
  private hasSlimeSurfaceAt(x: number, y: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return false;
    const i = iy * this.width + ix;
    if (this.terrainMask[i] !== 0) return true;
    const m = this.mat[i];
    return m === WALL || m === CONVEYOR || this.hopperMask[i] !== 0 || this.filterMask[i] !== 0 || this.gateMask[i] === 2;
  }

  private slimeOverlapsSurface(cx: number, cy: number, hw: number, hh: number): boolean {
    const W = this.width;
    const H = this.height;
    const x0 = Math.max(0, Math.floor(cx - hw));
    const x1 = Math.min(W - 1, Math.floor(cx + hw));
    const y0 = Math.max(0, Math.floor(cy - hh));
    const y1 = Math.min(H - 1, Math.floor(cy + hh));
    const tMask = this.terrainMask;
    const mat = this.mat;
    const hMask = this.hopperMask;
    const fMask = this.filterMask;
    const gMask = this.gateMask;
    for (let y = y0; y <= y1; y++) {
      const row = y * W;
      for (let x = x0; x <= x1; x++) {
        const i = row + x;
        if (tMask[i] !== 0) return true;
        const m = mat[i];
        if (m === WALL || m === CONVEYOR || hMask[i] !== 0 || fMask[i] !== 0 || gMask[i] === 2) return true;
      }
    }
    return false;
  }

  private slimeOverlapsTerrain(cx: number, cy: number, hw: number, hh: number): boolean {
    const W = this.width;
    const H = this.height;
    const x0 = Math.max(0, Math.floor(cx - hw));
    const x1 = Math.min(W - 1, Math.floor(cx + hw));
    const y0 = Math.max(0, Math.floor(cy - hh));
    const y1 = Math.min(H - 1, Math.floor(cy + hh));
    const mask = this.terrainMask;
    for (let y = y0; y <= y1; y++) {
      const row = y * W;
      for (let x = x0; x <= x1; x++) {
        if (mask[row + x] !== 0) return true;
      }
    }
    return false;
  }

  private resolveSlimeOutOfTerrain(): void {
    if (!this.slimeOverlapsTerrain(this.slimeX, this.slimeY, 1.9, 1.9)) return;
    const baseX = this.slimeX;
    const baseY = this.slimeY;
    for (let r = 1; r <= 32; r++) {
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const nx = Math.max(2.5, Math.min(this.width - 2.5, baseX + Math.cos(ang) * r));
        const ny = Math.max(2.5, Math.min(this.height - 2.5, baseY + Math.sin(ang) * r));
        if (!this.slimeOverlapsTerrain(nx, ny, 1.9, 1.9)) {
          this.slimeX = nx;
          this.slimeY = ny;
          return;
        }
      }
    }
  }

  private rebuildSlimePath(): void {
    if (this.slimeTargetX === null || this.slimeTargetY === null) {
      this.slimePath = [];
      this.slimePathIdx = 0;
      this.slimePathTargetCell = -1;
      return;
    }

    const W = this.width;
    const H = this.height;
    const phaseY = ((H % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
    const cols = Math.ceil(W / TILE_SIZE);
    const rows = Math.floor((H - 1 - phaseY) / TILE_SIZE) + 2;
    const total = cols * rows;

    this.ensureTerrainMask();
    const mask = this.terrainMask;

    const toCell = (x: number, y: number) => {
      const c = Math.max(0, Math.min(cols - 1, Math.floor(x / TILE_SIZE)));
      const r = Math.max(0, Math.min(rows - 1, Math.floor((y - phaseY) / TILE_SIZE) + 1));
      return r * cols + c;
    };

    const isWalkableCell = (cell: number): boolean => {
      const r = (cell / cols) | 0;
      const c = cell - r * cols;
      const tx = c * TILE_SIZE;
      const ty = (r - 1) * TILE_SIZE + phaseY;
      if (tx + TILE_SIZE <= 0 || tx >= W || ty + TILE_SIZE <= 0 || ty >= H) return false;
      const sx = tx < 0 ? 0 : tx + 2 < W ? tx + 2 : W - 1;
      const sy = ty < 0 ? 0 : ty + 2 < H ? ty + 2 : H - 1;
      return mask[sy * W + sx] === 0;
    };

    const startCell = toCell(this.slimeX, this.slimeY);
    const rawGoalCell = toCell(this.slimeTargetX, this.slimeTargetY);

    if (
      rawGoalCell === this.slimePathTargetCell &&
      this.slimePathTerrainVer === this.terrainVersion &&
      this.slimePathGravAngle === this.gravityAngle &&
      this.slimePath.length > 0
    ) {
      return;
    }

    this.slimePathTargetCell = rawGoalCell;
    this.slimePathTerrainVer = this.terrainVersion;
    this.slimePathGravAngle = this.gravityAngle;

    if (this.slimeBfsQueue.length < total) {
      this.slimeBfsQueue = new Int32Array(total);
      this.slimeBfsPrev = new Int32Array(total);
      this.slimeBfsStamp = new Int32Array(total);
    }

    this.slimeBfsStampId += 1;
    if (this.slimeBfsStampId > 0x70000000) {
      this.slimeBfsStamp.fill(0);
      this.slimeBfsStampId = 1;
    }
    const stamp = this.slimeBfsStampId;
    const q = this.slimeBfsQueue;
    const prev = this.slimeBfsPrev;
    const vis = this.slimeBfsStamp;

    const goalR = (rawGoalCell / cols) | 0;
    const goalC = rawGoalCell - goalR * cols;
    const goalWalkable = isWalkableCell(rawGoalCell);

    let head = 0;
    let tail = 0;
    vis[startCell] = stamp;
    prev[startCell] = -1;
    q[tail++] = startCell;

    let bestCell = startCell;
    let bestDistSq = Infinity;
    let found = false;

    while (head < tail) {
      const cur = q[head++];
      const r = (cur / cols) | 0;
      const c = cur - r * cols;
      const dSq = (c - goalC) * (c - goalC) + (r - goalR) * (r - goalR);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestCell = cur;
      }
      if (cur === rawGoalCell || (!goalWalkable && dSq <= 1)) {
        bestCell = cur;
        found = true;
        break;
      }

      if (c > 0) {
        const n = cur - 1;
        if (vis[n] !== stamp && isWalkableCell(n)) {
          vis[n] = stamp;
          prev[n] = cur;
          q[tail++] = n;
        }
      }
      if (c < cols - 1) {
        const n = cur + 1;
        if (vis[n] !== stamp && isWalkableCell(n)) {
          vis[n] = stamp;
          prev[n] = cur;
          q[tail++] = n;
        }
      }
      if (r > 0) {
        const n = cur - cols;
        if (vis[n] !== stamp && isWalkableCell(n)) {
          vis[n] = stamp;
          prev[n] = cur;
          q[tail++] = n;
        }
      }
      if (r < rows - 1) {
        const n = cur + cols;
        if (vis[n] !== stamp && isWalkableCell(n)) {
          vis[n] = stamp;
          prev[n] = cur;
          q[tail++] = n;
        }
      }
    }

    if (!found && bestCell === startCell) {
      this.slimePath = [];
      this.slimePathIdx = 0;
      return;
    }

    const rev: number[] = [];
    let cur = bestCell;
    while (cur !== -1 && cur !== startCell) {
      rev.push(cur);
      cur = prev[cur];
    }
    rev.reverse();
    this.slimePath = rev;
    this.slimePathIdx = 0;
  }

  private moveSlimeAxis(
    dx: number,
    dy: number,
    collHalfW: number,
    collHalfH: number,
    allowPassPlatforms = false
  ): boolean {
    const W = this.width;
    const H = this.height;
    const gnx = this.gravX;
    const gny = this.gravY;
    let blocked = false;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.5));
    const sx = dx / steps;
    const sy = dy / steps;

    for (let k = 0; k < steps; k++) {
      if (sx !== 0) {
        const nx = Math.max(collHalfW, Math.min(W - collHalfW, this.slimeX + sx));
        const hitPlatformX =
          !allowPassPlatforms &&
          sx * gnx > 0.001 &&
          !this.slimeOverlapsSurface(this.slimeX, this.slimeY, collHalfW, collHalfH) &&
          this.slimeOverlapsSurface(nx, this.slimeY, collHalfW, collHalfH);
        if (nx !== this.slimeX + sx || this.slimeOverlapsTerrain(nx, this.slimeY, collHalfW, collHalfH) || hitPlatformX) {
          blocked = true;
        } else {
          this.slimeX = nx;
        }
      }
      if (sy !== 0) {
        const ny = Math.max(collHalfH, Math.min(H - collHalfH, this.slimeY + sy));
        const hitPlatformY =
          !allowPassPlatforms &&
          sy * gny > 0.001 &&
          !this.slimeOverlapsSurface(this.slimeX, this.slimeY, collHalfW, collHalfH) &&
          this.slimeOverlapsSurface(this.slimeX, ny, collHalfW, collHalfH);
        if (ny !== this.slimeY + sy || this.slimeOverlapsTerrain(this.slimeX, ny, collHalfW, collHalfH) || hitPlatformY) {
          blocked = true;
        } else {
          this.slimeY = ny;
        }
      }
    }
    return blocked;
  }

  private measureSlimeClearance(cx: number, cy: number, maxHalf: number, horiz: boolean): number {
    let neg = 0;
    let pos = 0;
    const W = this.width;
    const H = this.height;
    for (let d = 1; d <= maxHalf; d++) {
      const x = horiz ? cx - d : cx;
      const y = horiz ? cy : cy - d;
      if (x < 0 || y < 0 || this.hasTerrainAt(x, y)) break;
      neg = d;
    }
    for (let d = 1; d <= maxHalf; d++) {
      const x = horiz ? cx + d : cx;
      const y = horiz ? cy : cy + d;
      if (x >= W || y >= H || this.hasTerrainAt(x, y)) break;
      pos = d;
    }
    return Math.max(3, neg + pos + 1);
  }

  updateSlime(dt: number): void {
    this.slimeTime += dt;
    this.slimeSquash *= Math.pow(0.06, dt);

    const heldArea = this.getHeldArea();
    const inflate = heldArea > 0 ? Math.min(10, Math.sqrt(heldArea) * 0.72) : 0;
    const baseW = 10 + inflate;
    const baseH = 10 + inflate * 0.85;

    const targetGravAngle = Math.atan2(this.gravY, this.gravX);

    if (!this.slimeActive) {
      // En modo diseño conserva su forma base (10×10 con suave respiración) y gira con la gravedad
      const breathe = Math.sin(this.slimeTime * 2.8) * 0.35;
      this.slimeW += (10 + breathe - this.slimeW) * Math.min(1, dt * 10);
      this.slimeH += (10 - breathe - this.slimeH) * Math.min(1, dt * 10);
      this.slimeGravVisualAngle = SandEngine.lerpAngle(this.slimeGravVisualAngle, targetGravAngle, Math.min(1, dt * 11));
      this.slimeBaseAngle = SandEngine.lerpAngle(this.slimeBaseAngle, targetGravAngle, Math.min(1, dt * 11));
      this.slimeHasSupport = false;
      return;
    }

    this.ensureTerrainMask();
    this.resolveSlimeOutOfTerrain();
    if (this.slimeReleasing) this.releaseFromSlime();

    const W = this.width;
    const H = this.height;
    const phaseY = ((H % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
    const cols = Math.ceil(W / TILE_SIZE);
    const gnx = this.gravX;
    const gny = this.gravY;
    const tanX = -gny;
    const tanY = gnx;

    // Radio de colisión compacto (4×4 px) para deslizarse limpio por túneles de 5×5
    const collHW = 1.95;
    const collHH = 1.95;

    // Los muros que no son de terreno son andamios: se atraviesan al moverse y sirven de apoyo quieto
    const wantPassThrough =
      this.slimeWebActive ||
      (this.slimeTargetX !== null && this.slimeTargetY !== null);
    const insideNonTerrain =
      !this.slimeOverlapsTerrain(this.slimeX, this.slimeY, collHW, collHH) &&
      this.slimeOverlapsSurface(this.slimeX, this.slimeY, collHW, collHH);
    const checkSupport = (ox: number, oy: number) =>
      wantPassThrough || insideNonTerrain
        ? this.slimeOverlapsTerrain(this.slimeX + ox, this.slimeY + oy, collHW, collHH)
        : this.slimeOverlapsSurface(this.slimeX + ox, this.slimeY + oy, collHW, collHH);

    const touchDown = this.slimeY >= H - collHH - 1.2 || checkSupport(0, 2.8);
    const touchUp = this.slimeY <= collHH + 1.2 || checkSupport(0, -2.8);
    const touchRight = this.slimeX >= W - collHW - 1.2 || checkSupport(2.8, 0);
    const touchLeft = this.slimeX <= collHW + 1.2 || checkSupport(-2.8, 0);

    // Determinar hacia qué bloque (piso, pared o techo) apunta la base recta del slime
    let supX = gnx;
    let supY = gny;
    let hasSupport = false;
    let bestSupDot = -Infinity;
    const considerSupport = (dx: number, dy: number) => {
      const d = dx * gnx + dy * gny;
      if (d > bestSupDot) {
        bestSupDot = d;
        supX = dx;
        supY = dy;
        hasSupport = true;
      }
    };
    if (touchDown) considerSupport(0, 1);
    if (touchUp) considerSupport(0, -1);
    if (touchRight) considerSupport(1, 0);
    if (touchLeft) considerSupport(-1, 0);
    this.slimeSupX = supX;
    this.slimeSupY = supY;
    this.slimeHasSupport = hasSupport;

    const nearGround =
      this.slimeY + gny * 2.4 >= H - collHH ||
      this.slimeY + gny * 2.4 <= collHH ||
      this.slimeX + gnx * 2.4 >= W - collHW ||
      this.slimeX + gnx * 2.4 <= collHW ||
      checkSupport(gnx * 1.6, gny * 1.6);

    const nearSurface =
      nearGround ||
      touchDown ||
      touchUp ||
      touchRight ||
      touchLeft ||
      this.slimeOverlapsSurface(this.slimeX, this.slimeY, collHW + 0.6, collHH + 0.6);
    const wasNearSurface = this.slimeWasNearSurface;
    this.slimeWasNearSurface = nearSurface;

    const wasGrounded = this.slimeGrounded;
    this.slimeGrounded = !this.slimeWebActive && nearGround;
    if (!this.slimeWebActive && !wasGrounded && nearGround && Math.hypot(this.slimeVx, this.slimeVy) > 30) {
      this.slimeSquash = Math.min(2.6, Math.hypot(this.slimeVx, this.slimeVy) * 0.025);
    }

    // Recalcular ruta si el terreno o la gravedad cambiaron
    if (
      this.slimeTargetX !== null &&
      this.slimeTargetY !== null &&
      (this.slimePathTerrainVer !== this.terrainVersion || this.slimePathGravAngle !== this.gravityAngle)
    ) {
      this.rebuildSlimePath();
    }

    const moveSpeed = heldArea > 0 ? 48 : 64;
    let wpX: number | null = null;
    let wpY: number | null = null;

    // Si hay bloque objetivo de taladro: frenar apenas entre en alcance y volver a buscar si se alejó
    this.slimeMineRepathTimer = Math.max(0, this.slimeMineRepathTimer - dt);
    let facingMineBlock = false;
    if (this.slimeMineKey !== null) {
      const mineTile = this.getSlimeMineableTile(this.slimeMineKey);
      if (!mineTile) {
        this.slimeMineKey = null;
        this.slimeMiningNow = false;
      } else {
        const inReach = this.canSlimeMineTileFrom(this.slimeX, this.slimeY, mineTile, SandEngine.SLIME_MINE_REACH);
        if (inReach) {
          this.slimeFacing = (this.slimeMineX - this.slimeX) * tanX + (this.slimeMineY - this.slimeY) * tanY >= 0 ? 1 : -1;
          facingMineBlock = true;
          const hadTarget = this.slimeTargetX !== null || this.slimeTargetY !== null;
          if (hadTarget && this.canSlimeMineTileFrom(this.slimeX, this.slimeY, mineTile, SandEngine.SLIME_MINE_STOP_DIST)) {
            // Entró en rango de minado: detenerse de inmediato para no pasarse de largo
            this.slimeTargetX = null;
            this.slimeTargetY = null;
            this.slimePath = [];
            this.slimePathIdx = 0;
            this.slimePathTargetCell = -1;
            this.slimeJumpCount = 0;
            if (nearSurface) {
              this.slimeVx = 0;
              this.slimeVy = 0;
            } else {
              // Frenar impulso lateral en el aire para no seguir deslizándose
              const gravComp = this.slimeVx * gnx + this.slimeVy * gny;
              const tanComp = (this.slimeVx * tanX + this.slimeVy * tanY) * 0.2;
              this.slimeVx = gnx * gravComp + tanX * tanComp;
              this.slimeVy = gny * gravComp + tanY * tanComp;
            }
          }
        } else if ((this.slimeTargetX === null || this.slimeTargetY === null) && this.slimeMineRepathTimer <= 0) {
          // Si se cayó o se pasó de largo y perdió el alcance, volver a acercarse para minarlo
          if (!this.assignNearestSlimeMinePath(mineTile)) {
            this.slimeMineRepathTimer = 0.35;
          } else {
            this.slimeMineRepathTimer = 0.2;
          }
        }
      }
    }

    if (this.slimeTargetX !== null && this.slimeTargetY !== null) {
      // Avanzar por la ruta BFS de celdas 5×5
      while (this.slimePathIdx < this.slimePath.length) {
        const cell = this.slimePath[this.slimePathIdx];
        const r = (cell / cols) | 0;
        const c = cell - r * cols;
        const cx = Math.max(collHW, Math.min(W - collHW, c * TILE_SIZE + TILE_SIZE * 0.5));
        const cy = Math.max(collHH, Math.min(H - collHH, (r - 1) * TILE_SIZE + phaseY + TILE_SIZE * 0.5));
        if (Math.hypot(cx - this.slimeX, cy - this.slimeY) < 2.8) {
          this.slimePathIdx += 1;
        } else {
          wpX = cx;
          wpY = cy;
          break;
        }
      }

      if (wpX === null && this.slimePathIdx >= this.slimePath.length) {
        const distDirect = Math.hypot(this.slimeTargetX - this.slimeX, this.slimeTargetY - this.slimeY);
        if (distDirect < 2.2) {
          this.slimeTargetX = null;
          this.slimeTargetY = null;
          this.slimePath = [];
          this.slimePathIdx = 0;
          this.slimePathTargetCell = -1;
          if (nearSurface) {
            this.slimeVx = 0;
            this.slimeVy = 0;
          }
        } else if (this.hasClearTerrainLine(this.slimeX, this.slimeY, this.slimeTargetX, this.slimeTargetY)) {
          wpX = this.slimeTargetX;
          wpY = this.slimeTargetY;
        } else {
          this.slimeTargetX = null;
          this.slimeTargetY = null;
          this.slimePath = [];
          this.slimePathIdx = 0;
          this.slimePathTargetCell = -1;
          if (nearSurface) {
            this.slimeVx = 0;
            this.slimeVy = 0;
          }
        }
      }
    }

    // Limitar a 3 saltos cuando no puede alcanzar un punto flotante o inalcanzable
    if (wpX !== null && wpY !== null) {
      const wpDotGrav = (wpX - this.slimeX) * gnx + (wpY - this.slimeY) * gny;
      if (wasNearSurface && !nearSurface && wpDotGrav < -0.5) {
        if (this.slimeTime - this.slimeLastJumpTime > 0.18) {
          this.slimeJumpCount += 1;
          this.slimeLastJumpTime = this.slimeTime;
        }
      }
      const gaveUpOnLanding = nearSurface && !wasNearSurface && this.slimeJumpCount >= 3;
      const gaveUpBeforeLaunch = nearSurface && wpDotGrav < -0.5 && this.slimeJumpCount >= 3;
      if (gaveUpOnLanding || gaveUpBeforeLaunch) {
        this.slimeTargetX = null;
        this.slimeTargetY = null;
        this.slimeMineKey = null;
        this.slimeMiningNow = false;
        this.slimePath = [];
        this.slimePathIdx = 0;
        this.slimePathTargetCell = -1;
        this.slimeJumpCount = 0;
        this.slimeVx = 0;
        this.slimeVy = 0;
        wpX = null;
        wpY = null;
      }
    }

    // Telaraña / gancho celeste mientras se mantiene click con visión directa (sin terreno entremedio)
    if (this.slimeHolding && !this.slimeMiningNow) {
      const anchor = this.getSlimeWebAnchor(this.slimeHoldX, this.slimeHoldY);
      if (anchor.clear) {
        this.slimePath = [];
        this.slimePathIdx = 0;
        this.slimeJumpCount = 0;
        if (!this.slimeWebActive) {
          this.slimeWebActive = true;
          this.slimeWebPull = 0;
          this.slimeWebX = anchor.x;
          this.slimeWebY = anchor.y;
          const dx = this.slimeX - anchor.x;
          const dy = this.slimeY - anchor.y;
          const dist = Math.hypot(dx, dy);
          this.slimeWebLen = dist;
          this.slimeWebStartDist = Math.max(8, dist);
          this.slimeWebSpeed = Math.min(28, Math.hypot(this.slimeVx, this.slimeVy) * 0.4);
          this.slimeWebAngle = Math.atan2(dy, dx);
          this.slimeWebVisualCurve = 0;
          if (dist >= 4) {
            const tx = -Math.sin(this.slimeWebAngle);
            const ty = Math.cos(this.slimeWebAngle);
            const tangVel = this.slimeVx * tx + this.slimeVy * ty;
            // Solo conservar la inercia tangencial real; sin impulso artificial en tiros verticales
            this.slimeWebOmega =
              Math.abs(tangVel) > 2
                ? Math.max(-4.5, Math.min(4.5, tangVel / Math.max(12, dist)))
                : 0;
          } else {
            this.slimeWebOmega = 0;
          }
        } else if (Math.hypot(anchor.x - this.slimeWebX, anchor.y - this.slimeWebY) > 0.25) {
          const prevLen = this.slimeWebLen;
          this.slimeWebX = anchor.x;
          this.slimeWebY = anchor.y;
          const dx = this.slimeX - anchor.x;
          const dy = this.slimeY - anchor.y;
          const dist = Math.hypot(dx, dy);
          this.slimeWebLen = dist;
          this.slimeWebAngle = Math.atan2(dy, dx);
          if (dist > prevLen + 0.5) {
            // Pequeño empujón elástico cuando el usuario estira la telaraña
            this.slimeWebSpeed = Math.min(125, this.slimeWebSpeed + (dist - prevLen) * 3.5);
          }
          if (dist > this.slimeWebStartDist) this.slimeWebStartDist = dist;
        }

        // Aceleración elástica suave de la telaraña: arranca progresivamente y gana tensión al estirarse
        const baseMax = heldArea > 0 ? 74 : 96;
        const stretch = Math.max(0, this.slimeWebLen - 12);
        // El impulso del dedo se disipa al dejar de moverlo
        this.slimeWebPull *= Math.pow(0.12, dt);
        const targetSpeed =
          Math.max(
            baseMax * 0.8,
            Math.min(baseMax + 26, baseMax * 0.78 + this.slimeWebStartDist * 0.32 + stretch * 0.12)
          ) + this.slimeWebPull;
        const accel = 155 + Math.min(95, stretch * 4) + this.slimeWebPull * 5;
        if (this.slimeWebSpeed < targetSpeed) {
          this.slimeWebSpeed = Math.min(targetSpeed, this.slimeWebSpeed + accel * dt);
        } else {
          this.slimeWebSpeed = Math.max(targetSpeed, this.slimeWebSpeed - 120 * dt);
        }
        const pullSpeed = this.slimeWebSpeed;

        const dxToAnchor = anchor.x - this.slimeX;
        const dyToAnchor = anchor.y - this.slimeY;
        if (Math.hypot(dxToAnchor, dyToAnchor) > 0.6) {
          this.slimeFacing = dxToAnchor * tanX + dyToAnchor * tanY >= 0 ? 1 : -1;
        }

        if (this.slimeWebLen <= 2.4) {
          const oldX = this.slimeX;
          const oldY = this.slimeY;
          this.moveSlimeAxis(dxToAnchor, dyToAnchor, collHW, collHH, true);
          const invDt = 1 / Math.max(0.001, dt);
          const rawVx = Math.max(-185, Math.min(185, (this.slimeX - oldX) * invDt));
          const rawVy = Math.max(-185, Math.min(185, (this.slimeY - oldY) * invDt));
          // Suavizar la velocidad de arrastre para conservar el impulso al soltar el dedo
          const velBlend = Math.min(1, dt * 16);
          this.slimeVx += (rawVx - this.slimeVx) * velBlend;
          this.slimeVy += (rawVy - this.slimeVy) * velBlend;
          this.slimeWebOmega = 0;
          this.slimeWebLen = Math.hypot(this.slimeX - anchor.x, this.slimeY - anchor.y);
          this.slimeWebSpeed = Math.min(48, Math.hypot(this.slimeVx, this.slimeVy) * 0.5);
        } else {
          const oldX = this.slimeX;
          const oldY = this.slimeY;
          const tangX = -Math.sin(this.slimeWebAngle);
          const tangY = Math.cos(this.slimeWebAngle);
          const radX = Math.cos(this.slimeWebAngle);
          const radY = Math.sin(this.slimeWebAngle);
          const tangGrav = gnx * tangX + gny * tangY;
          const radialAlign = gnx * radX + gny * radY; // +1 colgando bajo el ancla, -1 sobre el ancla
          // Evitar efecto de péndulo invertido inestable al tirar casi recto hacia abajo
          const gravTorqueScale =
            radialAlign < 0 && Math.abs(tangGrav) < 0.25 ? Math.abs(tangGrav) / 0.25 : 1;
          const alpha = (tangGrav * gravTorqueScale * 290) / Math.max(10, this.slimeWebLen);

          // Amortiguar poco el balanceo lateral real con inercia y mucho más cuando el movimiento es vertical
          const horizFactor = Math.min(1, Math.abs(tangGrav) * 1.6);
          const tangSpeed = Math.abs(this.slimeWebOmega * this.slimeWebLen);
          const verticalRatio = 1 - Math.min(1, tangSpeed / Math.max(12, pullSpeed + 12));
          const isNearVertical = (1 - horizFactor) * verticalRatio;
          const dampingBase = 0.45 * (1 - isNearVertical) + 0.04 * isNearVertical;

          this.slimeWebOmega = Math.max(
            -4.8,
            Math.min(4.8, (this.slimeWebOmega + alpha * dt) * Math.pow(dampingBase, dt))
          );
          if (Math.abs(tangGrav) < 0.08 && Math.abs(this.slimeWebOmega) < 0.08) {
            this.slimeWebOmega = 0;
          }
          this.slimeWebLen = Math.max(0, this.slimeWebLen - pullSpeed * dt);
          const swingScale = Math.min(1, this.slimeWebLen / 8);
          this.slimeWebAngle += this.slimeWebOmega * swingScale * dt;

          const desX = anchor.x + Math.cos(this.slimeWebAngle) * this.slimeWebLen;
          const desY = anchor.y + Math.sin(this.slimeWebAngle) * this.slimeWebLen;
          const blockedByTerrain = this.moveSlimeAxis(desX - oldX, desY - oldY, collHW, collHH, true);
          if (blockedByTerrain) {
            const ndx = this.slimeX - anchor.x;
            const ndy = this.slimeY - anchor.y;
            this.slimeWebLen = Math.hypot(ndx, ndy);
            this.slimeWebAngle = Math.atan2(ndy, ndx);
            // Fricción muy baja al rozar terreno durante el vuelo para evitar saltitos y agarres indeseados
            this.slimeWebOmega *= 0.85;
          }
          const invDt = 1 / Math.max(0.001, dt);
          const rawVx = Math.max(-185, Math.min(185, (this.slimeX - oldX) * invDt));
          const rawVy = Math.max(-185, Math.min(185, (this.slimeY - oldY) * invDt));
          const velBlend = Math.min(1, dt * 20);
          this.slimeVx += (rawVx - this.slimeVx) * velBlend;
          this.slimeVy += (rawVy - this.slimeVy) * velBlend;
        }

        // Mantener forma suspendida alineada con la gravedad: no intentar pegarse a paredes hasta soltar el dedo
        this.slimeHasSupport = false;
        this.slimeSupX = gnx;
        this.slimeSupY = gny;
        this.slimeGravVisualAngle = SandEngine.lerpAngle(this.slimeGravVisualAngle, targetGravAngle, Math.min(1, dt * 11));
        this.slimeBaseAngle = SandEngine.lerpAngle(this.slimeBaseAngle, targetGravAngle, Math.min(1, dt * 14));
        const availW = this.measureSlimeClearance(this.slimeX, this.slimeY, 14, true);
        const availH = this.measureSlimeClearance(this.slimeX, this.slimeY, 14, false);
        const breathe = Math.sin(this.slimeTime * 3.4) * 0.35;
        const moveStretch = Math.min(1.8, Math.hypot(this.slimeVx, this.slimeVy) * 0.014);
        let targetW = baseW + breathe + this.slimeSquash;
        let targetH = baseH - breathe - this.slimeSquash * 0.8 + moveStretch;
        if (availH < targetH) {
          targetH = Math.max(3.5, Math.min(targetH, availH - 0.1));
          targetW = Math.min(availW, Math.max(targetW, Math.min(18, ((baseW * baseH) / targetH) * 0.5)));
        }
        if (availW < targetW) {
          targetW = Math.max(3.5, Math.min(targetW, availW - 0.1));
          targetH = Math.min(availH, Math.max(targetH, Math.min(18, ((baseW * baseH) / targetW) * 0.5)));
        }
        const lerp = Math.min(1, dt * 14);
        this.slimeW += (targetW - this.slimeW) * lerp;
        this.slimeH += (targetH - this.slimeH) * lerp;
        return;
      } else {
        this.slimeWebActive = false;
        this.slimeWebOmega = 0;
        this.slimeWebSpeed = 0;
        this.slimeWebVisualCurve = 0;
      }
    } else if (this.slimeWebActive) {
      this.slimeWebActive = false;
      this.slimeWebOmega = 0;
      this.slimeWebSpeed = 0;
      this.slimeWebVisualCurve = 0;
    }

    // Actualizar adherencia temporal de 3 segundos tras soltar sobre/junto a un bloque o chocar lanzado
    let stickActive = false;
    if (this.slimeStickTimer > 0 && !this.slimeHolding && !this.slimeMiningNow && this.slimeTargetX === null) {
      const checkX = this.slimeX + this.slimeStickSupX * 2.2;
      const checkY = this.slimeY + this.slimeStickSupY * 2.2;
      const hitBound =
        checkX <= collHW || checkX >= W - collHW || checkY <= collHH || checkY >= H - collHH;
      const stillSupported =
        hitBound ||
        this.slimeOverlapsSurface(checkX, checkY, collHW + 0.6, collHH + 0.6);
      if (!stillSupported) {
        this.slimeStickTimer = 0;
        this.slimeStickSide = 'none';
      } else {
        this.slimeStickTimer = Math.max(0, this.slimeStickTimer - dt);
        if (this.slimeStickTimer > 0) {
          stickActive = true;
          supX = this.slimeStickSupX;
          supY = this.slimeStickSupY;
          hasSupport = true;
          this.slimeSupX = supX;
          this.slimeSupY = supY;
          this.slimeHasSupport = true;
        } else {
          const prevSide = this.slimeStickSide;
          this.slimeStickSide = 'none';
          if (prevSide === 'ceiling') {
            // Al terminar los 3 s en el techo, se despega y cae por gravedad
            this.moveSlimeAxis(gnx * 1.4, gny * 1.4, collHW, collHH, false);
            this.slimeVx = gnx * 16;
            this.slimeVy = gny * 16;
          }
        }
      }
    }

    if (wpX !== null && wpY !== null) {
      const dx = wpX - this.slimeX;
      const dy = wpY - this.slimeY;
      const dist = Math.hypot(dx, dy);
      if (!facingMineBlock && dist > 0.4) {
        this.slimeFacing = dx * tanX + dy * tanY >= 0 ? 1 : -1;
      }
      const nx = dist > 0.001 ? dx / dist : 0;
      const ny = dist > 0.001 ? dy / dist : 0;
      const onFinalLeg = this.slimePathIdx >= this.slimePath.length;
      const goalDist =
        this.slimeTargetX !== null && this.slimeTargetY !== null
          ? Math.hypot(this.slimeTargetX - this.slimeX, this.slimeTargetY - this.slimeY)
          : dist;
      // Frenar suavemente al llegar a la plataforma o destino para no pasarse de largo
      const arriveScale = onFinalLeg || goalDist < 12 ? Math.max(0.24, Math.min(1, goalDist / 12)) : 1;
      const targetSpeed = moveSpeed * arriveScale;

      if (nearSurface) {
        // Adherido a suelo/pared/techo: trepar con control y fricción sin catapultarse en las esquinas
        let vx = nx * targetSpeed;
        let vy = ny * targetSpeed;
        const gravComp = vx * gnx + vy * gny;
        const tanComp = vx * tanX + vy * tanY;
        const clampedGrav = gravComp < 0 ? Math.max(-42, gravComp) : gravComp;
        vx = gnx * clampedGrav + tanX * tanComp;
        vy = gny * clampedGrav + tanY * tanComp;
        this.slimeVx = vx;
        this.slimeVy = vy;
      } else {
        // En el aire: si acaba de despegar de la esquina de una pared/plataforma, frenar el salto hacia arriba
        const desiredTan = (nx * tanX + ny * tanY) * targetSpeed * 0.72;
        let curGrav = this.slimeVx * gnx + this.slimeVy * gny;
        if (wasNearSurface && curGrav < -14) {
          const targetDotGrav = (nx * gnx + ny * gny);
          if (targetDotGrav >= -0.35 || goalDist < 14) curGrav = -14;
        }
        const nextGrav = Math.min(145, curGrav + 180 * dt);
        this.slimeVx = gnx * nextGrav + tanX * desiredTan;
        this.slimeVy = gny * nextGrav + tanY * desiredTan;
      }
    } else if (this.slimeMiningNow && this.slimeMineKey !== null) {
      // Mientras taladra un bloque de pared o techo, la gravedad no lo hace caer
      this.slimeVx = 0;
      this.slimeVy = 0;
    } else if (stickActive) {
      // Pegado fijo durante los 3 s después de soltarlo en/junto a un bloque
      this.slimeVx = 0;
      this.slimeVy = 0;
    } else if (this.slimeLaunched) {
      // Recién lanzado con la telaraña: conservar el impulso bajo gravedad hasta chocar y pegarse
      this.slimeVx = Math.max(-185, Math.min(185, this.slimeVx + gnx * 180 * dt));
      this.slimeVy = Math.max(-185, Math.min(185, this.slimeVy + gny * 180 * dt));
    } else if (nearGround) {
      // Alta fricción en el suelo para frenar de inmediato sin patinar
      const damp = Math.pow(0.0001, dt);
      this.slimeVx *= damp;
      this.slimeVy *= damp;
      if (Math.hypot(this.slimeVx, this.slimeVy) < 3.5) {
        this.slimeVx = 0;
        this.slimeVy = 0;
      }
    } else if (nearSurface) {
      // Alta fricción viscosa contra paredes y techos: se agarra y apenas se desliza
      const damp = Math.pow(0.0002, dt);
      const curGrav = this.slimeVx * gnx + this.slimeVy * gny;
      const curTan = (this.slimeVx * tanX + this.slimeVy * tanY) * damp;
      const wallSlide = Math.min(10, Math.max(-10, curGrav * damp + 22 * dt));
      this.slimeVx = gnx * wallSlide + tanX * curTan;
      this.slimeVy = gny * wallSlide + tanY * curTan;
      if (Math.abs(curTan) < 2) {
        this.slimeVx = gnx * wallSlide;
        this.slimeVy = gny * wallSlide;
      }
    } else {
      // Caída libre con gravedad real del escenario
      this.slimeVx = Math.max(-145, Math.min(145, this.slimeVx + gnx * 180 * dt));
      this.slimeVy = Math.max(-145, Math.min(145, this.slimeVy + gny * 180 * dt));
    }

    const prevX = this.slimeX;
    const prevY = this.slimeY;
    const desDx = this.slimeVx * dt;
    const desDy = this.slimeVy * dt;
    const blocked = this.moveSlimeAxis(desDx, desDy, collHW, collHH, wantPassThrough);
    if (this.slimeLaunched && blocked) {
      const movedX = Math.abs(this.slimeX - prevX);
      const movedY = Math.abs(this.slimeY - prevY);
      const hitX = Math.abs(desDx) > 0.001 && movedX < Math.abs(desDx) * 0.7;
      const hitY = Math.abs(desDy) > 0.001 && movedY < Math.abs(desDy) * 0.7;
      let nx = 0;
      let ny = 0;
      if (hitY && (!hitX || Math.abs(this.slimeVy) >= Math.abs(this.slimeVx))) {
        ny = desDy >= 0 ? 1 : -1;
      } else if (hitX) {
        nx = desDx >= 0 ? 1 : -1;
      }
      if (nx !== 0 || ny !== 0) {
        const dotGrav = nx * gnx + ny * gny;
        this.slimeStickSide = dotGrav > 0.55 ? 'floor' : dotGrav < -0.55 ? 'ceiling' : 'wall';
        this.slimeStickSupX = nx;
        this.slimeStickSupY = ny;
        this.slimeStickTimer = 3.0;
        this.slimeHasSupport = true;
        this.slimeSupX = nx;
        this.slimeSupY = ny;
        supX = nx;
        supY = ny;
        this.slimeSquash = Math.min(2.6, Math.max(1.4, Math.hypot(this.slimeVx, this.slimeVy) * 0.02));
        this.slimeVx = 0;
        this.slimeVy = 0;
        this.slimeLaunched = false;
      }
    } else if (blocked && wpX !== null && wpY !== null && Math.hypot(this.slimeX - prevX, this.slimeY - prevY) < 0.08 * dt * 60) {
      // Pequeño empuje hacia el centro del waypoint para no atascarse en esquinas de 5×5
      const stepX = wpX - this.slimeX;
      const stepY = wpY - this.slimeY;
      this.moveSlimeAxis(Math.sign(stepX) * 0.6, Math.sign(stepY) * 0.6, collHW, collHH, wantPassThrough);
    }

    // Rotar suavemente con la gravedad y orientar la base recta hacia el bloque de apoyo
    const targetBaseAngle = Math.atan2(supY, supX);
    this.slimeGravVisualAngle = SandEngine.lerpAngle(this.slimeGravVisualAngle, targetGravAngle, Math.min(1, dt * 11));
    this.slimeBaseAngle = SandEngine.lerpAngle(this.slimeBaseAngle, targetBaseAngle, Math.min(1, dt * 14));

    // Adaptar forma y tamaño al espacio disponible (aplastarse para pasar por túneles chicos)
    const availW = this.measureSlimeClearance(this.slimeX, this.slimeY, 14, true);
    const availH = this.measureSlimeClearance(this.slimeX, this.slimeY, 14, false);
    const breathe = Math.sin(this.slimeTime * 3.4) * 0.35;
    const moveStretch = Math.min(1.5, Math.hypot(this.slimeVx, this.slimeVy) * 0.015);

    let targetW = baseW + breathe + this.slimeSquash;
    let targetH = baseH - breathe - this.slimeSquash * 0.8 + (this.slimeGrounded ? 0 : moveStretch);

    if (availH < targetH) {
      targetH = Math.max(3.5, Math.min(targetH, availH - 0.1));
      targetW = Math.min(availW, Math.max(targetW, Math.min(18, (baseW * baseH) / targetH * 0.5)));
    }
    if (availW < targetW) {
      targetW = Math.max(3.5, Math.min(targetW, availW - 0.1));
      targetH = Math.min(availH, Math.max(targetH, Math.min(18, (baseW * baseH) / targetW * 0.5)));
    }

    const lerp = Math.min(1, dt * 14);
    this.slimeW += (targetW - this.slimeW) * lerp;
    this.slimeH += (targetH - this.slimeH) * lerp;
  }

  /** Dibuja el slime (y su taladro) en el búfer transparente slimeImageData para superponerlo sobre los objetos rígidos */
  renderSlimeOverlay(handSize: number): { x: number; y: number; w: number; h: number } | null {
    const W = this.width;
    const H = this.height;
    const data = this.slimePixels;

    // Limpiar solo el rectángulo usado en el fotograma anterior
    if (this.slimePrevMaxX >= this.slimePrevMinX && this.slimePrevMaxY >= this.slimePrevMinY) {
      const px0 = Math.max(0, this.slimePrevMinX);
      const px1 = Math.min(W - 1, this.slimePrevMaxX);
      const py0 = Math.max(0, this.slimePrevMinY);
      const py1 = Math.min(H - 1, this.slimePrevMaxY);
      for (let gy = py0; gy <= py1; gy++) {
        const row = gy * W;
        data.fill(0, (row + px0) * 4, (row + px1 + 1) * 4);
      }
    }

    const hw = Math.max(1.8, this.slimeW * 0.5);
    const hh = Math.max(1.8, this.slimeH * 0.5);

    // Base local del cuerpo: bdx/bdy apunta hacia la base recta (piso, pared o techo)
    const bdx = Math.cos(this.slimeBaseAngle);
    const bdy = Math.sin(this.slimeBaseAngle);
    const btx = Math.sin(this.slimeBaseAngle);
    const bty = -Math.cos(this.slimeBaseAngle);

    // Marco visual de gravedad: gdx/gdy apunta "abajo" y gtx/gty "derecha" horizontal
    const gdx = Math.cos(this.slimeGravVisualAngle);
    const gdy = Math.sin(this.slimeGravVisualAngle);
    const gtx = Math.sin(this.slimeGravVisualAngle);
    const gty = -Math.cos(this.slimeGravVisualAngle);

    // Alinear la base recta al ras del bloque donde está afirmado (piso, pared o techo)
    let cx = this.slimeX;
    let cy = this.slimeY;
    if (this.slimeActive && this.slimeHasSupport) {
      const sx = this.slimeSupX;
      const sy = this.slimeSupY;
      let hitDist = 2.5;
      for (let d = 1; d <= 5; d++) {
        const px = this.slimeX + sx * d;
        const py = this.slimeY + sy * d;
        if (px < 0 || px >= W || py < 0 || py >= H || this.hasSlimeSurfaceAt(px, py)) {
          hitDist = d;
          break;
        }
      }
      const shift = Math.max(-hh, Math.min(hh, hitDist - hh));
      cx = this.slimeX + sx * shift;
      cy = this.slimeY + sy * shift;
    }

    const maxR = Math.max(hw, hh) + 1.5;
    const minX = Math.max(0, Math.floor(cx - maxR));
    const maxX = Math.min(W - 1, Math.ceil(cx + maxR));
    const minY = Math.max(0, Math.floor(cy - maxR));
    const maxY = Math.min(H - 1, Math.ceil(cy + maxR));

    const alphaScale = this.slimeActive ? 0.88 : this.slimeDragging ? 0.72 : 0.46;
    const heldCount = this.slimeActive ? this.held.length : 0;

    // Lleno: un brillo interno y después el azul oscuro del cuerpo pasa a verde
    const full = this.slimeActive && this.getHeldArea() >= this.getHandCapacity(handSize);
    if (!full) this.slimeFullSince = -1;
    else if (this.slimeFullSince < 0) this.slimeFullSince = this.slimeTime;
    const fullFor = full ? this.slimeTime - this.slimeFullSince : 0;
    const glow = full && fullFor < 0.6 ? Math.sin((fullFor / 0.6) * Math.PI) * 0.75 : 0;
    const green = full ? Math.max(0, Math.min(1, (fullFor - 0.6) / 0.3)) : 0;

    const failT = this.slimeActive ? this.slimeFailT : -1;
    const sad = failT >= SLIME_FAIL_DROP;
    const flush = failT < 0 ? 0 : Math.max(0, Math.min(1, (failT - 0.3) / 0.8, (SLIME_FAIL_END - failT) / 0.4));

    // 1. Dibujar cuerpo gelatinoso azul orientado con la base recta hacia el soporte
    for (let gy = minY; gy <= maxY; gy++) {
      const ry = gy + 0.5 - cy;
      const row = gy * W;
      for (let gx = minX; gx <= maxX; gx++) {
        const rx = gx + 0.5 - cx;
        const ny = (rx * bdx + ry * bdy) / hh; // -1 cúpula, +1 base recta hacia el bloque
        const widthScale = ny > 0 ? 1.0 + ny * 0.14 : 1.0 - ny * ny * 0.12;
        const nx = (rx * btx + ry * bty) / (hw * widthScale);
        const d2 = nx * nx + ny * ny;
        const flatBase = ny > 0.65 && Math.abs(nx) <= 0.92 && ny <= 1.02;
        if (d2 > 1.02 && !flatBase) continue;

        let r = 56;
        let g = 152;
        let b = 248;

        // Iluminación superior izquierda relativa a la gravedad
        const lhx = (rx * gtx + ry * gty) / Math.max(1, hw);
        const lhy = (rx * gdx + ry * gdy) / Math.max(1, hh);
        const isEdge = d2 > 0.62 || ny > 0.84;
        const isHighlight = lhx < -0.15 && lhx > -0.68 && lhy < -0.1 && lhy > -0.72;
        const isBottomShade = ny > 0.45;

        if (!this.slimeActive) {
          // Tono azulado más apagado en modo diseño
          r = isEdge ? 42 : 76;
          g = isEdge ? 72 : 122;
          b = isEdge ? 108 : 168;
        } else if (isEdge) {
          r = 18;
          g = 68;
          b = 148;
        } else if (isHighlight) {
          r = 150;
          g = 224;
          b = 255;
        } else if (isBottomShade) {
          r = 32;
          g = 112;
          b = 212;
        }

        if (this.slimeActive && (isEdge || (isBottomShade && !isHighlight))) {
          // Borde y sombra: de azul oscuro a verde
          r += ((isEdge ? 20 : 40) - r) * green;
          g += ((isEdge ? 118 : 184) - g) * green;
          b += ((isEdge ? 52 : 88) - b) * green;
        }
        if (!isEdge && glow > 0) {
          r += (235 - r) * glow;
          g += (252 - g) * glow;
          b += (255 - b) * glow;
        }

        if (flush > 0) {
          r += ((isEdge ? 140 : 232) - r) * flush;
          g += ((isEdge ? 26 : 72) - g) * flush;
          b += ((isEdge ? 26 : 60) - b) * flush;
        }

        const p = (row + gx) * 4;
        const a = isEdge ? Math.min(0.95, alphaScale + 0.08) : alphaScale;
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = clampByte(a * 255);
      }
    }

    // 2. Si lleva partículas absorbidas con la mano, mostrarlas dentro del slime con ligero tinte azul
    // Los objetos atrapados no se dibujan a tamaño real: cada uno se muestra como 1 barrita de su color
    const bars: RigidObject[] = [];
    if (this.slimeActive) {
      for (const hr of this.heldRigids) {
        const obj = this.rigidObjects.find((o) => o.id === hr.id);
        if (obj) bars.push(obj);
      }
    }
    if (heldCount > 0 || bars.length > 0) {
      const grains = Math.min(heldCount, 90);
      const stride = Math.max(1, heldCount / Math.max(1, grains));
      const items: Array<{ r: number; g: number; b: number; bar: boolean }> = [];
      for (let k = 0; k < grains; k++) {
        const g = this.held[Math.min(heldCount - 1, Math.floor(k * stride))];
        items.push({
          r: g.r * 0.72 + 40 * 0.28,
          g: g.g * 0.72 + 135 * 0.28,
          b: g.b * 0.72 + 235 * 0.28,
          bar: false,
        });
      }
      for (const o of bars.slice(0, 45)) items.push({ r: o.r, g: o.g, b: o.b, bar: true });
      // Mezclar para que granos y barritas queden repartidos por todo el cuerpo
      const mixed = items
        .map((it, i) => ({ it, key: (i * 0.618034) % 1 }))
        .sort((a, b) => a.key - b.key)
        .map((e) => e.it);
      const show = mixed.length;
      const maxRx = Math.max(1, hw - 1.1);
      const maxRy = Math.max(1, hh - 1.3);
      for (let idx = 0; idx < show; idx++) {
        const g = mixed[idx];
        const ang = (idx * 2.39996 + this.slimeTime * 1.4) % (Math.PI * 2);
        const rad = Math.sqrt((idx + 0.5) / show);
        const lx = Math.cos(ang) * rad * maxRx;
        const ly = Math.sin(ang) * rad * maxRy;
        const px = Math.round(cx + lx * btx + ly * bdx);
        const py = Math.round(cy + lx * bty + ly * bdy);
        // La barrita ocupa 2 px: el segundo, más claro, hace de brillo
        for (let e = 0; e < (g.bar ? 2 : 1); e++) {
          const bx = px - e;
          if (bx < 0 || bx >= W || py < 0 || py >= H) continue;
          const p = (py * W + bx) * 4;
          data[p] = clampByte(g.r + e * 45);
          data[p + 1] = clampByte(g.g + e * 45);
          data[p + 2] = clampByte(g.b + e * 45);
          data[p + 3] = 255;
        }
      }
    }

    // 3. Ojos siempre horizontales respecto a la gravedad actual (parpadeo suave cada ~3.6 s)
    const blinking = !sad && this.slimeTime % 3.6 > 3.47;
    const eyeBaseX = cx - gdx * hh * 0.14;
    const eyeBaseY = cy - gdy * hh * 0.14;
    const eyeOff = Math.max(1.2, Math.round(hw * 0.42));
    const look = this.slimeFacing;
    const pupDx = Math.round(gdx);
    const pupDy = Math.round(gdy);
    for (const side of [-1, 1]) {
      const horiz = side * eyeOff + look * 0.35;
      const ex = Math.round(eyeBaseX + gtx * horiz);
      const ey = Math.round(eyeBaseY + gty * horiz);
      if (ex < 0 || ex >= W || ey < 0 || ey >= H) continue;
      const p = (ey * W + ex) * 4;
      if (blinking) {
        data[p] = 14;
        data[p + 1] = 36;
        data[p + 2] = 84;
      } else {
        data[p] = this.slimeActive ? 245 : 210;
        data[p + 1] = this.slimeActive ? 250 : 220;
        data[p + 2] = this.slimeActive ? 255 : 235;
        // Pupila oscura orientada hacia "abajo" según la gravedad
        if (!sad && this.slimeH >= 7 && (pupDx !== 0 || pupDy !== 0)) {
          const ppx = ex + pupDx;
          const ppy = ey + pupDy;
          if (ppx >= 0 && ppx < W && ppy >= 0 && ppy < H) {
            const pp = (ppy * W + ppx) * 4;
            data[pp] = 12;
            data[pp + 1] = 26;
            data[pp + 2] = 62;
            data[pp + 3] = 255;
          }
        }
      }
      data[p + 3] = 255;
    }

    let dirtyMinX = minX;
    let dirtyMaxX = maxX;
    let dirtyMinY = minY;
    let dirtyMaxY = maxY;

    // Cara triste: boca vertical de 2 píxeles entre los ojos
    if (sad) {
      const mx = eyeBaseX + gtx * look * 0.35;
      const my = eyeBaseY + gty * look * 0.35;
      for (const down of [1, 2]) {
        const px = Math.round(mx + gdx * down);
        const py = Math.round(my + gdy * down);
        if (px >= 0 && px < W && py >= 0 && py < H) data.set([0, 0, 0, 255], (py * W + px) * 4);
      }
    }

    // 4. Taladro cónico giratorio estilo Big Daddy cuando está minando un bloque
    if (this.slimeActive && this.slimeMiningNow && this.slimeMineKey !== null) {
      const mineTile = this.getSlimeMineableTile(this.slimeMineKey);
      if (mineTile) {
        const db = this.renderSlimeDrill(data, cx, cy, hw, hh, mineTile);
        if (db) {
          if (db.minX < dirtyMinX) dirtyMinX = db.minX;
          if (db.maxX > dirtyMaxX) dirtyMaxX = db.maxX;
          if (db.minY < dirtyMinY) dirtyMinY = db.minY;
          if (db.maxY > dirtyMaxY) dirtyMaxY = db.maxY;
        }
      }
    }

    // Taladro soltado: cae girando hasta apoyarse
    if (sad) {
      const t = failT - SLIME_FAIL_DROP;
      const d = this.slimeDrop;
      const fall = Math.min(d.fall, 45 * t * t);
      const turn = Math.min(t, 0.4) * 6;
      const ux = d.ux * Math.cos(turn) - d.uy * Math.sin(turn);
      const uy = d.ux * Math.sin(turn) + d.uy * Math.cos(turn);
      const ox = d.x + this.gravX * fall;
      const oy = d.y + this.gravY * fall;
      for (let l = 0; l <= 5; l += 0.5) {
        const half = 1.6 * (1 - l / 5);
        for (let w = -half; w <= half; w += 0.5) {
          const gx = Math.floor(ox + ux * l - uy * w);
          const gy = Math.floor(oy + uy * l + ux * w);
          if (gx < 0 || gx >= W || gy < 0 || gy >= H) continue;
          const shade = l < 1 ? 100 : w < 0 ? 210 : 140;
          data.set([shade, shade + 8, shade + 18, 255], (gy * W + gx) * 4);
          dirtyMinX = Math.min(dirtyMinX, gx);
          dirtyMaxX = Math.max(dirtyMaxX, gx);
          dirtyMinY = Math.min(dirtyMinY, gy);
          dirtyMaxY = Math.max(dirtyMaxY, gy);
        }
      }
    }

    // El cuerpo se aplasta contra el terreno: no asoma al otro lado aunque se estire. Ante los muros pasa por delante
    if (this.slimeActive) {
      for (let gy = Math.max(0, dirtyMinY); gy <= Math.min(H - 1, dirtyMaxY); gy++) {
        for (let gx = Math.max(0, dirtyMinX); gx <= Math.min(W - 1, dirtyMaxX); gx++) {
          const i = gy * W + gx;
          if (data[i * 4 + 3] === 0) continue;
          const dx = gx + 0.5 - this.slimeX;
          const dy = gy + 0.5 - this.slimeY;
          const steps = Math.ceil(Math.hypot(dx, dy) / 0.4);
          for (let n = 1; n <= steps; n++) {
            const x = Math.floor(this.slimeX + (dx * n) / steps);
            const y = Math.floor(this.slimeY + (dy * n) / steps);
            const c = y * W + x;
            if (this.terrainMask[c] !== 0) {
              data[i * 4 + 3] = 0;
              break;
            }
          }
        }
      }
    }

    this.slimePrevMinX = dirtyMinX;
    this.slimePrevMaxX = dirtyMaxX;
    this.slimePrevMinY = dirtyMinY;
    this.slimePrevMaxY = dirtyMaxY;

    if (dirtyMaxX < dirtyMinX || dirtyMaxY < dirtyMinY) return null;
    return {
      x: dirtyMinX,
      y: dirtyMinY,
      w: dirtyMaxX - dirtyMinX + 1,
      h: dirtyMaxY - dirtyMinY + 1,
    };
  }

  /** Dibuja un taladro cónico metálico gris con helicoides giratorios apuntando al bloque minado */
  private renderSlimeDrill(
    data: Uint8Array | Uint8ClampedArray,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    tile: { tx: number; ty: number; isPlant?: boolean }
  ): { minX: number; maxX: number; minY: number; maxY: number } | null {
    const W = this.width;
    const H = this.height;

    const tx = tile.tx + TILE_SIZE * 0.5;
    const ty = tile.ty + TILE_SIZE * 0.5;
    const rawDx = tx - cx;
    const rawDy = ty - cy;
    const dist = Math.hypot(rawDx, rawDy);
    if (dist < 0.5) return null;

    const ux = rawDx / dist;
    const uy = rawDy / dist;
    const vx = -uy;
    const vy = ux;

    // Intersección rayo–caja con el borde del bloque objetivo para apoyar la punta sobre la roca
    let tMin = 0;
    let tMax = dist;
    if (Math.abs(ux) > 1e-5) {
      const tx1 = (tile.tx - cx) / ux;
      const tx2 = (tile.tx + TILE_SIZE - cx) / ux;
      tMin = Math.max(tMin, Math.min(tx1, tx2));
      tMax = Math.min(tMax, Math.max(tx1, tx2));
    }
    if (Math.abs(uy) > 1e-5) {
      const ty1 = (tile.ty - cy) / uy;
      const ty2 = (tile.ty + TILE_SIZE - cy) / uy;
      tMin = Math.max(tMin, Math.min(ty1, ty2));
      tMax = Math.min(tMax, Math.max(ty1, ty2));
    }

    const jitter = Math.sin(this.slimeTime * 68) * 0.4;
    const edgeHit = tMax >= tMin ? tMin : Math.max(2, dist - TILE_SIZE * 0.5);
    const tipDist = Math.max(4.5, edgeHit + 0.5 + jitter);

    // Anclar la base del taladro en el costado del slime (garantizando silueta triangular legible)
    const bodyEdge = Math.min(hw, hh) * 0.72;
    const baseDist = Math.max(0.8, Math.min(bodyEdge, tipDist - 6.0));
    const drillLen = Math.max(5.5, tipDist - baseDist);
    const baseHalfW = 3.4;

    const bx = cx + ux * baseDist;
    const by = cy + uy * baseDist;
    const tipX = bx + ux * drillLen;
    const tipY = by + uy * drillLen;

    const minX = Math.max(0, Math.floor(Math.min(bx, tipX) - baseHalfW - 2));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(bx, tipX) + baseHalfW + 2));
    const minY = Math.max(0, Math.floor(Math.min(by, tipY) - baseHalfW - 2));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(by, tipY) + baseHalfW + 2));

    const spinPhase = this.slimeTime * 28.0;

    for (let gy = minY; gy <= maxY; gy++) {
      const row = gy * W;
      for (let gx = minX; gx <= maxX; gx++) {
        const px = gx + 0.5 - bx;
        const py = gy + 0.5 - by;
        const s = px * ux + py * uy;
        if (s < -0.7 || s > drillLen + 0.7) continue;

        const w = px * vx + py * vy;
        const t = Math.max(0, Math.min(1, s / drillLen));
        const coneR = baseHalfW * (1 - t) + 0.35 * t;
        const absW = Math.abs(w);
        if (absW > coneR + 0.65) continue;

        const isOutline = absW > coneR || s < 0.1 || s > drillLen + 0.15;
        let r = 34;
        let g = 38;
        let b = 44;

        if (!isOutline) {
          const surf = coneR > 0.01 ? w / coneR : 0;
          // Iluminación cilíndrica sutil sobre el cono metálico
          const cyl = 0.74 + 0.26 * (1 - Math.abs(surf + 0.32));
          let shade = 132 * cyl;

          if (t < 0.16) {
            // Collarín oscuro donde se monta el taladro
            shade = 82 * cyl;
            if (t > 0.1 && t < 0.15) shade += 28;
          } else if (t > 0.88) {
            // Punta brillante de acero
            shade = 212 * cyl;
          } else {
            // Helicoides en espiral girando a lo largo del cono
            const groove = Math.sin(t * 21.0 + surf * 2.4 - spinPhase);
            if (groove > 0.4) {
              shade += 56;
            } else if (groove < -0.35) {
              shade -= 58;
            } else {
              shade += groove * 18;
            }
          }

          r = clampByte(shade - 2);
          g = clampByte(shade);
          b = clampByte(shade + 6);
        }

        const p = (row + gx) * 4;
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = 255;
      }
    }

    // Chispas breves en la punta del taladro al perforar roca
    const sparkTick = Math.floor(this.slimeTime * 24);
    for (let k = 0; k < 2; k++) {
      if ((sparkTick + k) % 3 === 0) continue;
      const spread = Math.sin(this.slimeTime * 53 + k * 4.1) * 1.9;
      const back = Math.abs(Math.cos(this.slimeTime * 47 + k * 2.7)) * 1.6;
      const sx = Math.round(tipX - ux * back + vx * spread);
      const sy = Math.round(tipY - uy * back + vy * spread);
      if (sx < 0 || sx >= W || sy < 0 || sy >= H) continue;
      const sp = (sy * W + sx) * 4;
      data[sp] = 255;
      data[sp + 1] = k === 0 ? 235 : 196;
      data[sp + 2] = k === 0 ? 170 : 96;
      data[sp + 3] = 255;
    }

    // Incluir chispas en la caja envolvente del taladro para limpiarlas el próximo fotograma
    return {
      minX: Math.max(0, minX - 2),
      maxX: Math.min(W - 1, maxX + 2),
      minY: Math.max(0, minY - 2),
      maxY: Math.min(H - 1, maxY + 2),
    };
  }

  /** Grietas y temblor al picar, pulso del centro a la orilla al recuperar, y esquirlas */
  private renderTerrainEffects(): void {
    const data = this.pixels;
    const clock = this.terrainClock;
    const tint = (x: number, y: number, add: number) => {
      if (x < 0 || x >= this.width || y < 0 || y >= this.height) return;
      const p = (y * this.width + x) * 4;
      data[p] = clampByte(data[p] + add);
      data[p + 1] = clampByte(data[p + 1] + add);
      data[p + 2] = clampByte(data[p + 2] + add);
    };

    for (const tile of this.terrain.values()) {
      if (tile.mat === OBSIDIAN || tile.mat === MOLTEN_OBSIDIAN) continue;
      const max = TERRAIN_LIFE[tile.mat];
      if (tile.hp >= max) continue;
      const damage = 1 - tile.hp / max;
      const healing = !tile.mining && tile.idle >= TERRAIN_HEAL_DELAY;
      const ring = ((clock * 0.9) % 1) * 3.6 - 0.4;
      const flash = tile.mining && Math.floor(clock * (6 + 14 * damage)) % 2 === 0;
      for (let ly = 0; ly < TILE_SIZE; ly++) {
        for (let lx = 0; lx < TILE_SIZE; lx++) {
          const x = tile.tx + lx;
          const y = tile.ty + ly;
          // Grietas estables que se multiplican con el daño
          if (hash2D(x, y, this.seed + 91) < damage * 0.7) tint(x, y, -70);
          if (flash) tint(x, y, 28);
          if (healing) {
            const dist = Math.max(Math.abs(lx - 2), Math.abs(ly - 2));
            const glow = 1 - Math.abs(dist - ring);
            if (glow > 0) tint(x, y, 110 * glow);
          }
        }
      }
    }

    for (const d of this.debris) {
      const x = Math.floor(d.x);
      const y = Math.floor(d.y);
      if (x < 0 || x >= this.width || y < 0 || y >= this.height) continue;
      const p = (y * this.width + x) * 4;
      const [r, g, b] = d.rgb;
      data[p] = clampByte(r + 45);
      data[p + 1] = clampByte(g + 45);
      data[p + 2] = clampByte(b + 45);
      data[p + 3] = 255;
    }
  }

  /**
   * Places a fixed 5x5 horizontal conveyor belt block aligned to the universal 5x5 grid.
   * Replaces any loose material or walls underneath.
   */
  placeConveyorTile(rawX: number, rawY: number, dir: -1 | 1): number {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return 0;
    if (this.isProtectedBorderTile(left, top)) return 0;

    const key = `${left},${top}`;
    this.wallTiles.delete(key);
    if (this.terrain.delete(key)) this.terrainVersion += 1;
    this.lasers.delete(key);
    this.bombs.delete(key);
    if (this.hoppers.delete(key)) {
      this.rebuildHopperMask();
    }
    if (this.filters.delete(key)) {
      this.rebuildFilterMask();
    }
    if (this.gates.delete(key)) {
      this.rebuildGateMask();
    }
    this.reducers.delete(key);
    this.plants.delete(key);
    this.holes.delete(key);
    this.removePortal(key);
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
   *   1/2/3 = conducto de sólidos/líquidos/gases, 4/5/6 = borde
   */
  private rebuildHopperMask(): void {
    this.hopperMask.fill(0);
    if (this.hopperInward.length !== this.size) this.hopperInward = new Int32Array(this.size);
    const W = this.width;
    const H = this.height;
    const last = TILE_SIZE - 1;

    for (const hopper of this.hoppers.values()) {
      const open = new Set<number>([HOPPER_DIR_CODE[hopper.out]]);
      for (let code = 0; code < 4; code++) {
        const other = this.hoppers.get(`${hopper.tx + HOPPER_VEC_X[code] * TILE_SIZE},${hopper.ty + HOPPER_VEC_Y[code] * TILE_SIZE}`);
        if (other && this.nextHopper(other) === hopper) open.add(code);
      }
      const base = hopper.mode === 'solid' ? 1 : hopper.mode === 'liquid' ? 2 : hopper.mode === 'gas' ? 3 : 4;

      for (let ly = 0; ly < TILE_SIZE; ly++) {
        const gy = hopper.ty + ly;
        if (gy < 0 || gy >= H) continue;
        for (let lx = 0; lx < TILE_SIZE; lx++) {
          const gx = hopper.tx + lx;
          if (gx < 0 || gx >= W) continue;
          const idx = gy * W + gx;
          const edgeX = lx === 0 || lx === last;
          const edgeY = ly === 0 || ly === last;
          const side = ly === 0 ? 0 : ly === last ? 1 : lx === 0 ? 2 : 3;
          const tube = (!edgeX && !edgeY) || (edgeX !== edgeY && open.has(side));
          this.hopperMask[idx] = tube ? base : base + 4;
          if (!tube) {
            const ix = Math.max(0, Math.min(W - 1, hopper.tx + Math.max(1, Math.min(last - 1, lx))));
            const iy = Math.max(0, Math.min(H - 1, hopper.ty + Math.max(1, Math.min(last - 1, ly))));
            this.hopperInward[idx] = iy * W + ix;
          }
        }
      }
    }
    this.rebuildSieves();
  }

  private rebuildSieves(): void {
    if (this.sieveZone.length !== this.size) this.sieveZone = new Int32Array(this.size);
    else this.sieveZone.fill(0);
    this.sieveStates = [];
    for (const tile of this.hoppers.values()) {
      if (tile.mode !== 'sieve') continue;
      tile.sieve ??= { sand: 0, water: 0, quartz: 0, pending: [], active: false };
      const id = this.sieveStates.push(tile.sieve);
      for (let y = Math.max(0, tile.ty - SIEVE_REACH); y < Math.min(this.height, tile.ty + TILE_SIZE); y++) {
        for (let x = Math.max(0, tile.tx); x < Math.min(this.width, tile.tx + TILE_SIZE); x++) {
          this.sieveZone[y * this.width + x] = id;
        }
      }
    }
  }

  /**
   * Celdas al alcance del tamiz (malla y 3 bloques encima), de abajo arriba.
   * Cada columna se corta en el primer obstáculo.
   */
  private sieveCells(tile: HopperTile): number[] {
    const cells: number[] = [];
    const top = Math.max(0, tile.ty - SIEVE_REACH);
    const bottom = Math.min(this.height - 1, tile.ty + TILE_SIZE - 2);
    for (let x = Math.max(0, tile.tx); x < Math.min(this.width, tile.tx + TILE_SIZE); x++) {
      for (let y = bottom; y >= top; y--) {
        const i = y * this.width + x;
        const mask = this.hopperMask[i];
        if (y >= tile.ty) {
          if (mask === 4) cells.push(i);
          continue;
        }
        const m = this.mat[i];
        if (mask !== 0 || m === WALL || m === CONVEYOR || this.rigidMask[i] !== 0 || this.filterMask[i] !== 0 || this.gateMask[i] === 2) break;
        cells.push(i);
      }
    }
    return cells.sort((a, b) => b - a);
  }

  /** Arena + agua: 4 + 1 dan 1 cuarzo y 1 lodo (y 1 oro cada 10 cuarzos). Entrega los productos dentro de la malla */
  private stepSieves(): void {
    for (const tile of this.hoppers.values()) {
      const state = tile.sieve;
      if (!state) continue;
      const cells = this.sieveCells(tile);

      if (state.pending.length < 4 && this.tickCount - (tile.lastAbsorb ?? 0) >= SIEVE_ABSORB_TICKS) {
        const i = cells.find(
          (c) => (this.mat[c] === SAND && state.sand < 4) || (this.mat[c] === WATER && state.water < 1),
        );
        if (i !== undefined) {
          if (this.mat[i] === SAND) state.sand += 1;
          else state.water += 1;
          this.clearCell(i);
          tile.lastAbsorb = this.tickCount;
        }
      }

      // Después de absorber: así el hueco recién abierto sirve de salida aunque la malla esté llena
      if (state.pending.length > 0) {
        const i = cells.find(
          (c) => Math.floor(c / this.width) >= tile.ty && this.mat[c] === EMPTY && this.rigidMask[c] === 0,
        );
        if (i !== undefined) {
          this.setSieveProduct(i, state.pending.shift()!, i % this.width, Math.floor(i / this.width));
        }
      }

      if (state.sand >= 4 && state.water >= 1) {
        state.sand -= 4;
        state.water -= 1;
        state.pending.push(QUARTZ, MUD);
        state.quartz += 1;
        if (state.quartz % 10 === 0) state.pending.push(GOLD);
        this.markRecipeTriggered('sieve-sand-water');
      }
    }
  }

  private clearCell(i: number): void {
    this.addCount(this.mat[i], -1);
    this.mat[i] = EMPTY;
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.remX[i] = 0;
    this.remY[i] = 0;
    this.fireLife[i] = 0;
    this.condenseTimer[i] = 0;
    this.sproutTimer[i] = 0;
  }

  private setSieveProduct(i: number, material: PaintableMat, x: number, y: number): void {
    const c = this.sampleColor(material, x, y);
    this.addCount(material, 1);
    this.mat[i] = material;
    this.colR[i] = c.r;
    this.colG[i] = c.g;
    this.colB[i] = c.b;
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.remX[i] = 0;
    this.remY[i] = 0;
    this.fireLife[i] = 0;
    this.updated[i] = this.tickStamp;
  }

  /** Vuelo de un líquido lanzado por el tamiz; devuelve false cuando deja de subir */
  private riseFromSieve(x: number, y: number, i: number): boolean {
    if (this.waterDir[i] !== SIEVE_LAUNCHED) return false;
    const [dx, dy] = this.gridDown();
    let lateral = Math.random() < Math.abs(this.vx[i]) * 0.35 ? Math.sign(this.vx[i]) : 0;
    let cur = i;
    let cx = x;
    let cy = y;
    for (let k = Math.round(-this.vy[i]); k > 0; k--) {
      const next = this.tryMoveFluid(cur, cx - dx + dy * lateral, cy - dy - dx * lateral);
      lateral = 0;
      if (next < 0) break;
      cur = next;
      cx = cur % this.width;
      cy = Math.floor(cur / this.width);
    }
    this.vy[cur] += SIEVE_RISE_GRAVITY;
    if (cur === i || this.vy[cur] > -0.5) {
      this.waterDir[cur] = 0;
      this.vy[cur] = 0;
    }
    return cur !== i;
  }

  /** Lo que el tamiz deja pasar se cuela hacia abajo entre lo que está agitando */
  private passThroughSieve(x: number, y: number, i: number): boolean {
    const m = this.mat[i];
    if (this.sieveZone[i] === 0 || !passesSieve(m) || m === STEAM || m === GAS) return false;
    const [dx, dy] = this.gridDown();
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= this.width || ny < 0 || ny >= this.height) return false;
    const j = ny * this.width + nx;
    if (!isHopperCargo(this.mat[j], 'sieve')) return false;
    this.vx[i] = 0;
    this.vy[i] = 0;
    if (Math.random() < 0.35) this.swapThroughMesh(i, j);
    return true;
  }

  /** Intercambio que permite al material retenido por el tamiz salir de la malla hacia arriba */
  private swapThroughMesh(i: number, j: number): void {
    if (!this.canSwapMove(i, j)) return;
    const driving = this.hopperDriving;
    if (this.sieveZone[j] !== 0) this.hopperDriving = true;
    this.swapCells(i, j);
    this.hopperDriving = driving;
    this.updated[j] = this.tickStamp;
  }

  /** Los granos pesados se hunden despacio en el lodo; roca, hierro y cobre, también en el ácido */
  private sinkSlowly(x: number, y: number, i: number): boolean {
    // Lo que sube lanzado por el tamiz no se hunde
    if (this.vy[i] < 0) return false;
    const [dx, dy] = this.gridDown();
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= this.width || ny < 0 || ny >= this.height) return false;
    const j = ny * this.width + nx;
    const m = this.mat[i];
    const inAcid = this.mat[j] === ACID && (m === ROCK || m === IRON || m === COPPER || m === OBSIDIAN);
    if (this.mat[j] !== MUD && !inAcid) return false;
    this.vx[i] = 0;
    this.vy[i] = 0;
    if (Math.random() < (inAcid ? 0.2 : 0.04)) this.swapThroughMesh(i, j);
    return true;
  }

  /** Lodo: líquido muy espeso, cae normal pero escurre muy despacio */
  private stepMud(x: number, y: number, i: number): void {
    const [dx, dy] = this.gridDown();
    const nx = x + dx;
    const ny = y + dy;
    const falling = nx >= 0 && nx < this.width && ny >= 0 && ny < this.height && this.mat[ny * this.width + nx] === EMPTY;
    if (falling || (this.tickCount & 3) === 0) this.stepMoltenLiquid(x, y, i, MUD);
  }

  private isHopperInwardOpen(inwardIdx: number, mode: HopperMode): boolean {
    const m = this.mat[inwardIdx];
    if (m === EMPTY) return true;
    if (mode === 'solid' || mode === 'sieve') {
      return m === MUD || m === WATER || m === OIL || m === LAVA || m === ACID || m === STEAM || m === GAS || isMoltenLiquid(m);
    }
    if (mode === 'liquid') {
      return m === STEAM || m === GAS;
    }
    return false;
  }

  /** Lo retenido por una tolva no se mueve solo, salvo el ácido del tamiz, que se nivela */
  private isHeldByHopper(m: number, i: number): boolean {
    const v = this.hopperMask[i];
    if (v === 0 || !isHopperCargo(m, hopperModeOf(v))) return false;
    return !(m === ACID && hopperModeOf(v) === 'sieve');
  }

  /** El material de una tolva no sale, y solo entra por un borde si hay sitio o fluido desplazable dentro */
  private hopperBlocks(from: number, to: number): boolean {
    const m = this.mat[from];
    if (m === EMPTY) return false;
    const v = this.hopperMask[from];
    const w = this.hopperMask[to];
    // Dentro de las mallas del tamiz (interior y borde) se mueve libremente
    if (v !== 0 && w !== 0 && hopperModeOf(v) === 'sieve' && hopperModeOf(w) === 'sieve') return false;
    if (v !== 0 && isHopperCargo(m, hopperModeOf(v)) && w !== v && !(v >= 5 && w === v - 4)) return true;
    return (
      w >= 5 &&
      v !== w &&
      v !== w - 4 &&
      isHopperCargo(m, hopperModeOf(w)) &&
      !this.isHopperInwardOpen(this.hopperInward[to], hopperModeOf(w))
    );
  }

  private moveParticle(from: number, to: number): void {
    this.mat[to] = this.mat[from];
    this.colR[to] = this.colR[from];
    this.colG[to] = this.colG[from];
    this.colB[to] = this.colB[from];
    this.vx[to] = this.vx[from];
    this.vy[to] = this.vy[from];
    this.remX[to] = this.remX[from];
    this.remY[to] = this.remY[from];
    this.waterDir[to] = this.waterDir[from];
    this.fireLife[to] = this.fireLife[from];
    this.updated[to] = this.tickStamp;
    this.mat[from] = EMPTY;
    this.vx[from] = 0;
    this.vy[from] = 0;
    this.remX[from] = 0;
    this.remY[from] = 0;
    this.fireLife[from] = 0;
  }

  /** Lo que cae en un borde pasa al interior (desplazando líquido si la tolva es de sólidos) */
  private stepHopperWalls(): void {
    if (this.hoppers.size === 0) return;
    for (let i = 0; i < this.size; i++) {
      const v = this.hopperMask[i];
      if (v < 5 || !isHopperCargo(this.mat[i], hopperModeOf(v))) continue;
      const to = this.hopperInward[i];
      if (this.mat[to] === EMPTY) {
        this.moveParticle(i, to);
      } else if (this.isHopperInwardOpen(to, hopperModeOf(v)) && this.canSwapMove(i, to)) {
        this.swapCells(i, to);
        this.updated[to] = this.tickStamp;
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
          this.filterMask[y * W + x] = f.filterMats.reduce((mask, m) => mask | (1 << m), 0);
        }
      }
    }
  }

  /**
   * Returns true if particle `moverMat` can enter an EMPTY destination cell.
   */
  private canEnterEmpty(moverMat: number, dstIdx: number): boolean {
    if (this.mat[dstIdx] !== EMPTY || this.rigidMask[dstIdx] !== 0 || this.gateMask[dstIdx] === 2 || this.isPortalFull(dstIdx)) return false;
    const wall = this.hopperMask[dstIdx];
    if (
      wall >= 5 &&
      isHopperCargo(moverMat, hopperModeOf(wall)) &&
      !this.isHopperInwardOpen(this.hopperInward[dstIdx], hopperModeOf(wall))
    ) {
      return false;
    }
    const fm = this.filterMask[dstIdx];
    return fm === 0 || (fm & (1 << moverMat)) !== 0;
  }

  private isFixedWall(idx: number): boolean {
    const m = this.mat[idx];
    return m === WALL || m === CONVEYOR;
  }

  /** Bloque rígido que ocupa la celda para `mover`: -1 muro o cinta, id del cuadrante (tolva, tamiz, filtro) o 0 */
  private blockIdOf(idx: number, mover: number): number {
    if (this.isFixedWall(idx) || this.gateMask[idx] === 2) return -1;
    const filter = this.filterMask[idx];
    if (this.hopperMask[idx] === 0 && (filter === 0 || (filter & (1 << mover)) !== 0)) return 0;
    const phaseY = this.height % TILE_SIZE;
    const col = Math.floor((idx % this.width) / TILE_SIZE);
    const row = Math.floor((Math.floor(idx / this.width) - phaseY) / TILE_SIZE) + 1;
    return 1 + col + row * this.width;
  }

  /**
   * True when a 1-cell diagonal step squeezes through a corner where two rigid blocks meet.
   * Applies to every material; moving within or into one of those blocks is not a pinch.
   */
  private isDiagonalWallPinch(srcIdx: number, dstIdx: number, mover: number = this.mat[srcIdx]): boolean {
    const W = this.width;
    const x = srcIdx % W;
    const dx = (dstIdx % W) - x;
    const dy = Math.floor(dstIdx / W) - Math.floor(srcIdx / W);
    if ((dx !== 1 && dx !== -1) || (dy !== 1 && dy !== -1)) return false;
    const sideA = srcIdx + dx;
    const sideB = srcIdx + dy * W;
    const a = this.blockIdOf(sideA, mover);
    if (a === 0) return false;
    const b = this.blockIdOf(sideB, mover);
    if (b === 0) return false;
    if (a === -1 && b === -1) return true;
    if (a === b) return false;
    const from = this.blockIdOf(srcIdx, mover);
    const to = this.blockIdOf(dstIdx, mover);
    return from !== a && from !== b && to !== a && to !== b;
  }

  /** Recorre un desplazamiento corto en diagonal y corta si cruza una esquina rígida */
  private crossesCorner(a: number, b: number): boolean {
    const W = this.width;
    let x = a % W;
    let y = Math.floor(a / W);
    const tx = b % W;
    const ty = Math.floor(b / W);
    if (x === tx || y === ty || Math.abs(tx - x) > 3 || Math.abs(ty - y) > 3) return false;
    let cur = a;
    while (x !== tx || y !== ty) {
      x += Math.sign(tx - x);
      y += Math.sign(ty - y);
      const next = y * W + x;
      if (this.isDiagonalWallPinch(cur, next, this.mat[a])) return true;
      cur = next;
    }
    return false;
  }

  private canEnterEmptyFrom(srcIdx: number, moverMat: number, dstIdx: number): boolean {
    return this.canEnterEmpty(moverMat, dstIdx) && !this.isDiagonalWallPinch(srcIdx, dstIdx, moverMat);
  }

  /**
   * Returns true if swapping the occupants of `srcIdx` and `dstIdx` respects solid tiles,
   * diagonal fixed-block corners, and per-cell filter rules in both directions.
   */
  private canSwapMove(srcIdx: number, dstIdx: number): boolean {
    if (this.rigidMask[srcIdx] !== 0 || this.rigidMask[dstIdx] !== 0) {
      return false;
    }
    const srcMat = this.mat[srcIdx];
    const dstMat = this.mat[dstIdx];
    if (srcMat === WALL || srcMat === CONVEYOR || dstMat === WALL || dstMat === CONVEYOR) {
      return false;
    }
    if (this.gateMask[dstIdx] === 2 || (this.gateMask[srcIdx] === 2 && dstMat !== EMPTY)) {
      return false;
    }
    if (this.isDiagonalWallPinch(srcIdx, dstIdx)) {
      return false;
    }
    const fDst = this.filterMask[dstIdx];
    if (fDst !== 0 && srcMat !== EMPTY && !(fDst & (1 << srcMat))) return false;
    const fSrc = this.filterMask[srcIdx];
    if (fSrc !== 0 && dstMat !== EMPTY && !(fSrc & (1 << dstMat))) return false;
    return true;
  }

  /**
   * Returns true if a sinking solid (`SAND`/`SNOW`) can move from `srcIdx` into `dstIdx`
   * (EMPTY, WATER, or OIL) while respecting any Filter tile at either cell.
   */
  /** Enlaza con el siguiente tramo; un bloque ya alimentado conserva su sentido de empuje */
  setHopperOut(left: number, top: number, out: HopperDirection): void {
    const hopper = this.hoppers.get(`${left},${top}`);
    if (!hopper || hopper.mode === 'sieve') return;
    hopper.out = out;
    const fed = Array.from(this.hoppers.values()).some((other) => this.nextHopper(other) === hopper);
    if (!fed) hopper.dir = out;
    this.rebuildHopperMask();
  }

  /** Tolva a la que entrega `tile`; dos enfrentadas no se conectan */
  private nextHopper(tile: HopperTile): HopperTile | null {
    if (tile.mode === 'sieve') return null;
    const code = HOPPER_DIR_CODE[tile.out];
    const next = this.hoppers.get(`${tile.tx + HOPPER_VEC_X[code] * TILE_SIZE},${tile.ty + HOPPER_VEC_Y[code] * TILE_SIZE}`);
    if (!next || next.mode === 'sieve') return null;
    const nextCode = HOPPER_DIR_CODE[next.out];
    const facing = HOPPER_VEC_X[code] === -HOPPER_VEC_X[nextCode] && HOPPER_VEC_Y[code] === -HOPPER_VEC_Y[nextCode];
    return facing ? null : next;
  }

  private canHopperMove(src: number, dst: number): boolean {
    const srcMat = this.mat[src];
    if (isHopperCargo(srcMat, 'solid')) {
      const m = this.mat[dst];
      if (
        m === EMPTY ||
        m === WATER ||
        m === OIL ||
        m === MUD ||
        m === GAS ||
        m === LAVA ||
        m === ACID ||
        m === STEAM
      ) {
        return this.canSwapMove(src, dst);
      }
      return false;
    }
    if (isHopperCargo(srcMat, 'gas')) {
      const target = this.mat[dst];
      return (target === EMPTY || target === WATER || target === OIL) && this.canSwapMove(src, dst);
    }
    const target = this.mat[dst];
    return (target === EMPTY || target === STEAM || target === GAS) && this.canSwapMove(src, dst);
  }

  private canPassFor(srcIdx: number, dstIdx: number): boolean {
    const m = this.mat[dstIdx];
    const srcMat = this.mat[srcIdx];
    const inSolidHopper = this.hopperMask[dstIdx] !== 0 && hopperModeOf(this.hopperMask[dstIdx]) === 'solid';
    if (
      m !== EMPTY &&
      m !== WATER &&
      m !== OIL &&
      m !== GAS &&
      !(srcMat === LEAVES && isFertilizer(m)) &&
      !(inSolidHopper && (m === LAVA || m === ACID || m === STEAM))
    ) {
      return false;
    }
    return this.canSwapMove(srcIdx, dstIdx);
  }

  /**
   * Returns true if rising STEAM can pass from `srcIdx` into `dstIdx`.
   * Steam rises through empty air, sand/snow, water, and oil,
   * while strictly obeying solid tiles and Filter rules.
   */
  private canSteamPass(srcIdx: number, dstIdx: number): boolean {
    const m = this.mat[dstIdx];
    if (
      m !== EMPTY &&
      m !== SAND &&
      m !== SNOW &&
      m !== LEAVES &&
      m !== COAL &&
      m !== ROCK &&
      !isMeltableOre(m) &&
      m !== COMPOST &&
      m !== MIX &&
      m !== WATER &&
      m !== MUD &&
      m !== OIL
    )
      return false;
    return this.canSwapMove(srcIdx, dstIdx);
  }

  /**
   * Places a fixed 5x5 transparent directional hopper overlay aligned to the 5x5 grid.
   * Replaces walls, conveyors, or filters underneath while preserving loose elements inside.
   */
  placeHopperTile(rawX: number, rawY: number, dir: HopperDirection = 'up', mode: HopperMode = 'solid'): number {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return 0;
    if (this.isProtectedBorderTile(left, top)) return 0;

    const key = `${left},${top}`;
    const existing = this.hoppers.get(key);
    if (mode === 'sieve') dir = 'up';
    this.wallTiles.delete(key);
    if (this.terrain.delete(key)) this.terrainVersion += 1;
    this.lasers.delete(key);
    this.bombs.delete(key);
    this.conveyors.delete(key);
    if (this.filters.delete(key)) {
      this.rebuildFilterMask();
    }
    if (this.gates.delete(key)) {
      this.rebuildGateMask();
    }
    this.reducers.delete(key);
    this.plants.delete(key);
    this.holes.delete(key);
    this.removePortal(key);
    this.hoppers.set(key, { tx: left, ty: top, dir, out: dir, mode, sieve: existing?.sieve });
    this.rebuildHopperMask();

    let changed = existing && existing.dir === dir && existing.out === dir && existing.mode === mode ? 0 : 1;
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = top + ly;
      if (gy < 0 || gy >= this.height) continue;
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = left + lx;
        if (gx < 0 || gx >= this.width) continue;
        const i = this.idx(gx, gy);
        if (this.mat[i] === WALL || this.mat[i] === CONVEYOR) {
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
   * Allows only `filterMats` particles to pass through from any direction; carries all other
   * solids on top like a normal conveyor belt while water levels calmly on top.
   */
  placeFilterTile(rawX: number, rawY: number, dir: -1 | 1, filterMats: PaintableMat[]): number {
    if (filterMats.length === 0) {
      return this.placeConveyorTile(rawX, rawY, dir);
    }
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return 0;
    if (this.isProtectedBorderTile(left, top)) return 0;

    const key = `${left},${top}`;
    const existing = this.filters.get(key);
    this.wallTiles.delete(key);
    if (this.terrain.delete(key)) this.terrainVersion += 1;
    this.lasers.delete(key);
    this.bombs.delete(key);
    this.conveyors.delete(key);
    if (this.hoppers.delete(key)) {
      this.rebuildHopperMask();
    }
    if (this.gates.delete(key)) {
      this.rebuildGateMask();
    }
    this.reducers.delete(key);
    this.plants.delete(key);
    this.holes.delete(key);
    this.removePortal(key);
    this.filters.set(key, { tx: left, ty: top, dir, filterMats: [...filterMats] });
    this.rebuildFilterMask();

    let changed = existing && existing.dir === dir && existing.filterMats.join() === filterMats.join() ? 0 : 1;
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = top + ly;
      if (gy < 0 || gy >= this.height) continue;
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = left + lx;
        if (gx < 0 || gx >= this.width) continue;
        const i = this.idx(gx, gy);
        const m = this.mat[i];
        if (m === WALL || m === CONVEYOR || (m !== EMPTY && !(filterMats as number[]).includes(m))) {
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

  /** Coloca un agujero blanco; sustituye otros bloques pero conserva los elementos sueltos */
  placeHoleTile(rawX: number, rawY: number, mat: PaintableMat | null): void {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return;
    if (this.isProtectedBorderTile(left, top)) return;

    const key = `${left},${top}`;
    if (this.wallTiles.has(key) || this.conveyors.has(key) || this.reducers.has(key) || this.gates.has(key)) {
      this.eraseTileAt(left, top);
    }
    if (this.hoppers.delete(key)) {
      this.rebuildHopperMask();
    }
    if (this.filters.delete(key)) {
      this.rebuildFilterMask();
    }
    this.removePortal(key);
    this.plants.delete(key);
    this.holes.set(key, { tx: left, ty: top, mat });
  }

  private findPortal(key: string): { pair: PortalPair; side: 'a' | 'b' } | null {
    for (const pair of this.portals) {
      for (const side of ['a', 'b'] as const) {
        const t = pair[side];
        if (t && `${t.tx},${t.ty}` === key) return { pair, side };
      }
    }
    return null;
  }

  private removePortal(key: string): boolean {
    const found = this.findPortal(key);
    if (!found) return false;
    found.pair[found.side] = null;
    if (!found.pair.a && !found.pair.b) this.portals.splice(this.portals.indexOf(found.pair), 1);
    this.rebuildPortalMask();
    return true;
  }

  /** Indica si el próximo portal será una salida (B) */
  nextPortalIsExit(): boolean {
    const pending = this.portals.find((p) => !p.a || !p.b);
    return !!pending && !pending.b;
  }

  /** Completa la pareja incompleta más antigua o crea una nueva empezando por la entrada */
  placePortalTile(rawX: number, rawY: number): void {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return;
    if (this.isProtectedBorderTile(left, top)) return;

    const key = `${left},${top}`;
    if (this.findPortal(key)) return;
    if (this.wallTiles.has(key) || this.conveyors.has(key) || this.reducers.has(key) || this.gates.has(key)) {
      this.eraseTileAt(left, top);
    }
    if (this.hoppers.delete(key)) {
      this.rebuildHopperMask();
    }
    if (this.filters.delete(key)) {
      this.rebuildFilterMask();
    }
    this.holes.delete(key);
    this.plants.delete(key);

    const tile = { tx: left, ty: top };
    const pending = this.portals.find((p) => !p.a || !p.b);
    if (!pending) this.portals.push({ a: tile, b: null });
    else if (!pending.a) pending.a = tile;
    else pending.b = tile;
    this.rebuildPortalMask();
  }

  /** Centros de las parejas completas, para la línea de enlace */
  getPortalLinks(): Array<[number, number, number, number]> {
    const links: Array<[number, number, number, number]> = [];
    for (const { a, b } of this.portals) {
      if (a && b) links.push([a.tx + 2.5, a.ty + 2.5, b.tx + 2.5, b.ty + 2.5]);
    }
    return links;
  }

  private rebuildPortalMask(): void {
    if (this.portalMask.length !== this.size) this.portalMask = new Int32Array(this.size);
    else this.portalMask.fill(0);
    const W = this.width;
    const H = this.height;
    for (const { a, b } of this.portals) {
      if (!a || !b) continue;
      for (let ly = 0; ly < TILE_SIZE; ly++) {
        for (let lx = 0; lx < TILE_SIZE; lx++) {
          const ax = a.tx + lx;
          const ay = a.ty + ly;
          const bx = b.tx + lx;
          const by = b.ty + ly;
          if (ax < 0 || ax >= W || ay < 0 || ay >= H || bx < 0 || bx >= W || by < 0 || by >= H) continue;
          this.portalMask[ay * W + ax] = by * W + bx + 1;
        }
      }
    }
  }

  private isPortalFull(i: number): boolean {
    const exit = this.portalMask[i];
    return exit > 0 && this.mat[exit - 1] !== EMPTY;
  }

  /** Traslada cada partícula de una entrada a la misma posición de su salida, con su velocidad */
  private stepPortals(): void {
    if (this.portals.length === 0) return;
    for (let i = 0; i < this.size; i++) {
      const exit = this.portalMask[i] - 1;
      const m = this.mat[i];
      if (exit < 0 || m === EMPTY || m === WALL || m === CONVEYOR || this.mat[exit] !== EMPTY || this.rigidMask[exit] !== 0) continue;
      this.moveParticle(i, exit);
    }
  }

  private rebuildSinkMask(): void {
    if (this.sinkMask.length !== this.size) this.sinkMask = new Uint8Array(this.size);
    else this.sinkMask.fill(0);
    for (const hole of this.holes.values()) {
      if (hole.mat !== null) continue;
      for (let y = Math.max(0, hole.ty); y < Math.min(this.height, hole.ty + TILE_SIZE); y++) {
        for (let x = Math.max(0, hole.tx); x < Math.min(this.width, hole.tx + TILE_SIZE); x++) {
          this.sinkMask[y * this.width + x] = 1;
        }
      }
    }
  }

  private stepSinks(): void {
    const checks = Math.floor((this.tickCount * SINK_CHECKS_PER_SECOND) / 60);
    if (checks === Math.floor(((this.tickCount - 1) * SINK_CHECKS_PER_SECOND) / 60)) return;
    const side = SINK_SIDES[(checks - 1) % SINK_SIDES.length];
    for (const hole of this.holes.values()) {
      if (hole.mat !== null) continue;
      for (const [lx, ly] of side) {
        const x = hole.tx + lx;
        const y = hole.ty + ly;
        if (x < 0 || x >= this.width || y < 0 || y >= this.height) continue;
        const i = this.idx(x, y);
        const m = this.mat[i];
        if (m === EMPTY) continue;
        this.addCount(m, -1);
        this.mat[i] = EMPTY;
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.remX[i] = 0;
        this.remY[i] = 0;
        this.fireLife[i] = 0;
      }
    }
  }

  private stepHoles(): void {
    if (this.tickCount % EMIT_INTERVAL_TICKS !== 0) return;
    for (const hole of this.holes.values()) {
      if (hole.mat === null) continue;
      // Solo crea si el centro está libre
      const x = hole.tx + 2;
      const y = hole.ty + 2;
      // Mix cae tan lento que sin este impulso no despejaría el centro a tiempo
      if (this.paintMaterialSquare(hole.mat, x, y, 1) && hole.mat === MIX && x >= 0 && x < this.width && y >= 0 && y < this.height) {
        this.remY[this.idx(x, y)] = 0.9;
      }
    }
  }

  setFilterDir(tx: number, ty: number, dir: -1 | 1): void {
    const existing = this.filters.get(`${tx},${ty}`);
    if (existing) {
      existing.dir = dir;
    }
  }

  /**
   * Removes an entire 5x5 walls, conveyor belt, hopper, or filter tile cleanly.
   */
  private forgeAt(left: number, top: number): Forge | null {
    for (const f of this.forges.values()) {
      if (left >= f.tx && left < f.tx + FORGE_SIZE && top >= f.ty - TILE_SIZE && top <= f.ty) return f;
    }
    return null;
  }

  private fillForge(f: Forge, mat: number): void {
    for (let y = Math.max(0, f.ty - TILE_SIZE); y < Math.min(this.height, f.ty + TILE_SIZE); y++) {
      for (let x = Math.max(0, f.tx); x < Math.min(this.width, f.tx + FORGE_SIZE); x++) {
        const i = this.idx(x, y);
        this.mat[i] = mat;
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.remX[i] = 0;
        this.remY[i] = 0;
        this.fireLife[i] = 0;
      }
    }
  }

  /** Suelta metal líquido sobre el sitio de la forja y, si no cabe, alrededor */
  spillForge(f: Forge, count = f.count): void {
    const mat = FORGE_METALS[f.metal].molten;
    const top = f.ty - TILE_SIZE;
    for (let r = 0; r <= FORGE_SIZE && count > 0; r++) {
      for (let y = top + FORGE_SIZE - 1 + r; y >= top - r && count > 0; y--) {
        for (let x = f.tx - r; x < f.tx + FORGE_SIZE + r && count > 0; x++) {
          if (this.paintMaterialSquare(mat, x, y, 1)) count--;
        }
      }
    }
  }

  /** Quita la forja sin soltar todavía su contenido */
  private detachForge(f: Forge): void {
    this.forges.delete(`${f.tx},${f.ty}`);
    this.fillForge(f, EMPTY);
  }

  /** Retira la forja que ocupa el cuadrante, si hay; quien llama debe soltar su metal */
  detachForgeAt(left: number, top: number): Forge | null {
    const forge = this.forgeAt(left, top);
    if (forge) this.detachForge(forge);
    return forge;
  }

  /** Indica si alguno de los 4 cuadrantes de una forja (esquina inf. izq. en tx,ty) contiene partículas sueltas */
  hasLooseParticlesInForge(tx: number, ty: number): boolean {
    return (
      this.hasLooseParticlesInTile(tx, ty) ||
      this.hasLooseParticlesInTile(tx + TILE_SIZE, ty) ||
      this.hasLooseParticlesInTile(tx, ty - TILE_SIZE) ||
      this.hasLooseParticlesInTile(tx + TILE_SIZE, ty - TILE_SIZE)
    );
  }

  /** Crea una pareja de portales nueva en las posiciones dadas (útil al copiar/mover un par completo) */
  placePortalPairExact(a: { tx: number; ty: number } | null, b: { tx: number; ty: number } | null): void {
    if (a) this.clearFixedTilePreserveElements(a.tx, a.ty);
    if (b) this.clearFixedTilePreserveElements(b.tx, b.ty);
    this.portals.push({ a, b });
    this.rebuildPortalMask();
  }

  /** Cuadrante inferior izquierdo de la forja que se colocaría en ese punto */
  forgeOrigin(rawX: number, rawY: number): { left: number; top: number } {
    const origin = SandEngine.getTileOrigin(rawX, rawY, this.height);
    const left = Math.max(0, Math.min(origin.left, Math.floor((this.width - FORGE_SIZE) / TILE_SIZE) * TILE_SIZE));
    let top = origin.top;
    while (top - TILE_SIZE < 0) top += TILE_SIZE;
    return { left, top };
  }

  placeForge(rawX: number, rawY: number, dir: HopperDirection, metal: ForgeMetal): boolean {
    const { left, top } = this.forgeOrigin(rawX, rawY);
    const key = `${left},${top}`;
    const tiles = [0, TILE_SIZE].flatMap((dx) => [0, -TILE_SIZE].map((dy) => [left + dx, top + dy] as const));
    if (tiles.some(([x, y]) => this.isProtectedBorderTile(x, y))) return false;
    if (tiles.some(([x, y]) => this.hasLooseParticlesInTile(x, y))) return false;
    const same = this.forges.get(key);
    const kept = same && same.metal === metal ? Math.min(same.count, INGOT_AREA) : 0;
    const old = new Set(tiles.map(([x, y]) => this.forgeAt(x, y)).filter((f): f is Forge => f !== null));
    for (const f of old) this.detachForge(f);
    for (const [x, y] of tiles) {
      this.eraseTileAt(x, y);
      if (this.terrain.delete(`${x},${y}`)) this.terrainVersion += 1;
      this.lasers.delete(`${x},${y}`);
      this.bombs.delete(`${x},${y}`);
    }
    const forge: Forge = { tx: left, ty: top, dir, metal, count: kept, wait: 0, busy: false };
    this.forges.set(key, forge);
    this.fillForge(forge, WALL);
    for (const f of old) this.spillForge(f, f === same ? f.count - kept : f.count);
    return true;
  }

  setForgeDir(rawX: number, rawY: number, dir: HopperDirection): void {
    const { left, top } = this.forgeOrigin(rawX, rawY);
    const forge = this.forges.get(`${left},${top}`);
    if (forge) forge.dir = dir;
  }

  // ==================== COFRES, BUFFER Y BORDES PROTEGIDOS ====================

  isProtectedBorderTile(left: number, top: number): boolean {
    if (!this.protectedBorder) return false;
    return (
      left < TILE_SIZE ||
      left >= this.width - TILE_SIZE ||
      top < TILE_SIZE ||
      top >= this.height - TILE_SIZE
    );
  }

  /** Rellena el anillo exterior (5 px) de obsidiana indestructible para el interior de un cofre */
  ensureOuterObsidianRing(): void {
    const prevProtected = this.protectedBorder;
    this.protectedBorder = false;
    const cols = Math.floor(this.width / TILE_SIZE);
    const rows = Math.floor(this.height / TILE_SIZE);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (r === 0 || r === rows - 1 || c === 0 || c === cols - 1) {
          const left = c * TILE_SIZE;
          const top = r * TILE_SIZE;
          this.placeTerrainTile(left, top, OBSIDIAN);
        }
      }
    }
    this.protectedBorder = prevProtected || true;
  }

  chestOrigin(rawX: number, rawY: number): { left: number; top: number } {
    const origin = SandEngine.getTileOrigin(rawX, rawY, this.height);
    const minLeft = this.protectedBorder ? TILE_SIZE : 0;
    const maxLeft = Math.floor((this.width - CHEST_SIZE - (this.protectedBorder ? TILE_SIZE : 0)) / TILE_SIZE) * TILE_SIZE;
    const left = Math.max(minLeft, Math.min(origin.left, maxLeft));
    let top = origin.top;
    const minTop = (this.protectedBorder ? TILE_SIZE : 0) + TILE_SIZE;
    const maxTop = this.height - TILE_SIZE - (this.protectedBorder ? TILE_SIZE : 0);
    if (top < minTop) top = minTop;
    if (top > maxTop) top = maxTop;
    return { left, top };
  }

  chestAt(left: number, top: number): ChestTile | null {
    for (const c of this.chests.values()) {
      if (left >= c.tx && left < c.tx + CHEST_SIZE && top >= c.ty - TILE_SIZE && top <= c.ty) return c;
    }
    return null;
  }

  chestAtPixel(rawX: number, rawY: number): ChestTile | null {
    const x = Math.floor(rawX);
    const y = Math.floor(rawY);
    for (const c of this.chests.values()) {
      if (x >= c.tx && x < c.tx + CHEST_SIZE && y >= c.ty - TILE_SIZE && y < c.ty + TILE_SIZE) return c;
    }
    return null;
  }

  private fillChest(c: ChestTile, mat: number): void {
    for (let y = Math.max(0, c.ty - TILE_SIZE); y < Math.min(this.height, c.ty + TILE_SIZE); y++) {
      for (let x = Math.max(0, c.tx); x < Math.min(this.width, c.tx + CHEST_SIZE); x++) {
        const i = this.idx(x, y);
        const prev = this.mat[i];
        if (isLooseMat(prev)) this.addCount(prev, -1);
        this.mat[i] = mat;
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.remX[i] = 0;
        this.remY[i] = 0;
        this.fireLife[i] = 0;
      }
    }
  }

  private chestHasContent(c: ChestTile): boolean {
    for (const count of Object.values(c.bufferCounts)) {
      if (typeof count === 'number' && count > 0) return true;
    }
    const w = c.world;
    if (!w) return false;
    if (
      w.buffers.size > 0 ||
      w.chests.size > 0 ||
      w.wallTiles.size > 0 ||
      w.lasers.size > 0 ||
      w.bombs.size > 0 ||
      w.conveyors.size > 0 ||
      w.hoppers.size > 0 ||
      w.filters.size > 0 ||
      w.gates.size > 0 ||
      w.reducers.size > 0 ||
      w.plants.size > 0 ||
      w.holes.size > 0 ||
      w.forges.size > 0 ||
      w.signs.size > 0 ||
      w.portals.length > 0 ||
      w.rigidObjects.length > 0
    ) {
      return true;
    }
    for (const t of w.terrain.values()) {
      const isOuter =
        t.tx === 0 ||
        t.tx + TILE_SIZE >= w.width ||
        t.ty === 0 ||
        t.ty + TILE_SIZE >= w.height;
      if (!isOuter) return true;
    }
    for (let i = 0; i < w.mat.length; i++) {
      if (isLooseMat(w.mat[i])) return true;
    }
    return false;
  }

  private cloneChestTile(c: ChestTile): ChestTile {
    return {
      ...c,
      bufferCounts: { ...c.bufferCounts },
    };
  }

  private detachChest(c: ChestTile, notifySaved = true): void {
    this.chests.delete(`${c.tx},${c.ty}`);
    this.fillChest(c, EMPTY);
    if (notifySaved && this.onSavedChestRemoved && this.chestHasContent(c)) {
      this.onSavedChestRemoved(this.cloneChestTile(c));
    }
  }

  detachChestAt(tx: number, ty: number, notifySaved = true): ChestTile | null {
    const chest = this.chestAt(tx, ty);
    if (!chest) return null;
    this.detachChest(chest, notifySaved);
    return chest;
  }

  placeChest(
    rawX: number,
    rawY: number,
    name?: string,
    outputMat: FilterElement | null = null
  ): ChestTile | null {
    const { left, top } = this.chestOrigin(rawX, rawY);
    const tiles: Array<readonly [number, number]> = [
      [left, top],
      [left + TILE_SIZE, top],
      [left, top - TILE_SIZE],
      [left + TILE_SIZE, top - TILE_SIZE],
    ];
    if (tiles.some(([x, y]) => this.isProtectedBorderTile(x, y))) return null;
    if (tiles.some(([x, y]) => this.hasLooseParticlesInTile(x, y))) return null;
    const key = `${left},${top}`;
    const existing = this.chests.get(key);
    if (existing) return existing;

    for (const [x, y] of tiles) {
      this.eraseTileAt(x, y);
      if (this.terrain.delete(`${x},${y}`)) this.terrainVersion += 1;
      this.lasers.delete(`${x},${y}`);
      this.bombs.delete(`${x},${y}`);
    }
    const chest: ChestTile = {
      id: `chest_${this.chestIdSeq++}_${Date.now().toString(36)}`,
      tx: left,
      ty: top,
      name: name ?? `Cofre ${this.chests.size + 1}`,
      outputMat,
      bufferCounts: {},
      world: null,
    };
    this.chests.set(key, chest);
    this.fillChest(chest, WALL);
    return chest;
  }

  placeSavedChest(rawX: number, rawY: number, saved: ChestTile): ChestTile | null {
    const { left, top } = this.chestOrigin(rawX, rawY);
    const tiles: Array<readonly [number, number]> = [
      [left, top],
      [left + TILE_SIZE, top],
      [left, top - TILE_SIZE],
      [left + TILE_SIZE, top - TILE_SIZE],
    ];
    if (tiles.some(([x, y]) => this.isProtectedBorderTile(x, y))) return null;
    if (tiles.some(([x, y]) => this.hasLooseParticlesInTile(x, y))) return null;
    const key = `${left},${top}`;
    if (this.chests.has(key)) return null;

    for (const [x, y] of tiles) {
      this.eraseTileAt(x, y);
      if (this.terrain.delete(`${x},${y}`)) this.terrainVersion += 1;
      this.lasers.delete(`${x},${y}`);
      this.bombs.delete(`${x},${y}`);
    }
    const chest: ChestTile = {
      id: saved.id || `chest_${this.chestIdSeq++}_${Date.now().toString(36)}`,
      tx: left,
      ty: top,
      name: saved.name || `Cofre ${this.chests.size + 1}`,
      outputMat: saved.outputMat ?? null,
      bufferCounts: { ...saved.bufferCounts },
      world: saved.world,
      locked: saved.locked ?? false,
      unlockMat: saved.unlockMat ?? null,
      unlockCount: saved.unlockCount ?? 1000,
    };
    this.chests.set(key, chest);
    this.fillChest(chest, WALL);
    return chest;
  }

  getChests(): ReadonlyArray<ChestTile> {
    return Array.from(this.chests.values());
  }

  getChestByKey(key: string): ChestTile | null {
    return this.chests.get(key) ?? null;
  }

  setChestName(key: string, name: string): boolean {
    const chest = this.chests.get(key);
    if (!chest) return false;
    chest.name = name.trim() || 'Cofre';
    return true;
  }

  setChestOutputMat(key: string, outputMat: FilterElement | null): boolean {
    const chest = this.chests.get(key);
    if (!chest) return false;
    chest.outputMat = outputMat;
    return true;
  }

  setChestLock(key: string, locked: boolean, unlockMat: FilterElement | null, unlockCount: number): boolean {
    const chest = this.chests.get(key);
    if (!chest) return false;
    chest.locked = locked;
    chest.unlockMat = unlockMat;
    chest.unlockCount = Math.max(1, Math.round(Number.isFinite(unlockCount) ? unlockCount : 1000));
    return true;
  }

  getChestUnlockEffects(): ReadonlyArray<ChestUnlockEffect> {
    return this.chestUnlockEffects;
  }

  advanceChestUnlockEffects(dtSec: number): void {
    if (this.chestUnlockEffects.length === 0) return;
    const clampedDt = Math.max(0, Math.min(0.05, dtSec));
    const durationSec = 3.8;
    const magicPalette = ['#f8d45c', '#c084fc', '#67e8f9', '#fef08a'];

    for (let i = this.chestUnlockEffects.length - 1; i >= 0; i--) {
      const eff = this.chestUnlockEffects[i];
      eff.progress += clampedDt / durationSec;
      eff.trailTimer += clampedDt;

      // Actualizar chispas con caída y arrastre lentos para que se aprecien bien
      for (let s = eff.sparkles.length - 1; s >= 0; s--) {
        const sp = eff.sparkles[s];
        sp.age += clampedDt;
        sp.x += sp.vx * clampedDt;
        sp.y += sp.vy * clampedDt;
        sp.vx *= Math.pow(0.42, clampedDt);
        sp.vy *= Math.pow(0.42, clampedDt);
        sp.vy += 4.5 * clampedDt;
        if (sp.age >= sp.maxAge) eff.sparkles.splice(s, 1);
      }

      // Fase 1 (0.00..0.28): el material brilla en el Buffer y suelta motas doradas suaves
      if (!eff.explodedApplied && eff.progress < 0.28 && eff.trailTimer >= 0.065) {
        eff.trailTimer = 0;
        const bt = eff.bufferTiles[Math.floor(Math.random() * eff.bufferTiles.length)];
        if (bt) {
          eff.sparkles.push({
            x: bt.tx + Math.random() * TILE_SIZE,
            y: bt.ty + Math.random() * TILE_SIZE,
            vx: (Math.random() - 0.5) * 6,
            vy: -10 - Math.random() * 10,
            size: 1.0 + Math.random() * 1.1,
            color: Math.random() < 0.65 ? '#fef08a' : '#ffffff',
            age: 0,
            maxAge: 0.55 + Math.random() * 0.35,
          });
        }
      }

      // Fase 2 (t = 0.28): ahora sí el material explota lentamente y se elimina el Buffer
      if (!eff.explodedApplied && eff.progress >= 0.28) {
        eff.explodedApplied = true;
        const allTiles = Array.from(this.buffers.values());
        const matched = this.countMatInBufferTiles(allTiles.length > 0 ? allTiles : eff.bufferTiles, eff.targetMat);
        for (let m = 0; m < matched.length; m++) {
          const idx = matched[m];
          const prev = this.mat[idx];
          if (prev === eff.targetMat) {
            this.addCount(prev, -1);
            this.mat[idx] = EMPTY;
            this.vx[idx] = 0;
            this.vy[idx] = 0;
            this.remX[idx] = 0;
            this.remY[idx] = 0;
            this.fireLife[idx] = 0;
          }
        }
        // Chispas físicas reales que flotan despacio desde donde estaba el material
        const realSparks = Math.min(24, matched.length);
        for (let m = 0; m < realSparks; m++) {
          const pick = matched[Math.floor((m * matched.length) / realSparks)];
          if (this.mat[pick] === EMPTY) {
            this.mat[pick] = SPARK;
            this.addCount(SPARK, 1);
            this.colR[pick] = 250;
            this.colG[pick] = 216;
            this.colB[pick] = 110;
            this.fireLife[pick] = 44 + Math.floor(Math.random() * 40);
            const ang = Math.random() * Math.PI * 2;
            const spd = 0.6 + Math.random() * 1.3;
            this.vx[pick] = Math.cos(ang) * spd;
            this.vy[pick] = Math.sin(ang) * spd - 0.5;
          }
        }
        // Eliminar el Buffer conectado (y limpiar bloques 20x20 afectados)
        for (const t of eff.bufferTiles) {
          this.buffers.delete(t.key);
        }
        for (const [bKey, b] of this.bufferBlocks) {
          const bTiles = this.bufferTilesFor(b.tx, b.ty);
          if (bTiles.some(([bx, by]) => !this.buffers.has(`${bx},${by}`))) {
            for (const [bx, by] of bTiles) this.buffers.delete(`${bx},${by}`);
            this.bufferBlocks.delete(bKey);
          }
        }
        this.bufferVersion += 1;

        // Explosión mágica lenta y vistosa
        const burstPalette = [...magicPalette, eff.burstColor];
        const count = Math.min(64, Math.max(40, Math.round(eff.bufferTiles.length * 3.2)));
        for (let m = 0; m < count; m++) {
          const ang = (Math.PI * 2 * m) / count + (Math.random() - 0.5) * 0.25;
          const spd = 9 + Math.random() * 24;
          eff.sparkles.push({
            x: eff.fromX + (Math.random() - 0.5) * 8,
            y: eff.fromY + (Math.random() - 0.5) * 8,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 5,
            size: 1.5 + Math.random() * 2.2,
            color: burstPalette[m % burstPalette.length],
            age: 0,
            maxAge: 1.05 + Math.random() * 0.75,
          });
        }
      }

      // Fase 5 (t = 0.92): la llave llega, la cerradura roja cambia a dorada y destella
      if (!eff.unlockedApplied && eff.progress >= 0.92) {
        eff.unlockedApplied = true;
        const chest = this.chests.get(eff.chestKey);
        if (chest) {
          chest.locked = false;
        }
        const flashColors = ['#fef08a', '#f8d45c', '#ffffff', '#fbbf24'];
        for (let k = 0; k < 28; k++) {
          const ang = (Math.PI * 2 * k) / 28 + (Math.random() - 0.5) * 0.18;
          const spd = 10 + Math.random() * 20;
          eff.sparkles.push({
            x: eff.toX,
            y: eff.toY,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            size: 1.2 + Math.random() * 1.6,
            color: flashColors[k % flashColors.length],
            age: 0,
            maxAge: 0.65 + Math.random() * 0.4,
          });
        }
      }

      if (eff.progress >= 1.3 && eff.sparkles.length === 0) {
        this.chestUnlockEffects.splice(i, 1);
      }
    }
  }

  /** Encuentra el conjunto de celdas Buffer contiguas (4-conexión) que tocan cualquier lado de un cofre */
  private findConnectedBufferTilesToChest(chest: ChestTile): Array<{ key: string; tx: number; ty: number }> {
    if (this.buffers.size === 0) return [];
    const adjacentKeys = [
      `${chest.tx - TILE_SIZE},${chest.ty - TILE_SIZE}`,
      `${chest.tx - TILE_SIZE},${chest.ty}`,
      `${chest.tx + CHEST_SIZE},${chest.ty - TILE_SIZE}`,
      `${chest.tx + CHEST_SIZE},${chest.ty}`,
      `${chest.tx},${chest.ty - TILE_SIZE * 2}`,
      `${chest.tx + TILE_SIZE},${chest.ty - TILE_SIZE * 2}`,
      `${chest.tx},${chest.ty + TILE_SIZE}`,
      `${chest.tx + TILE_SIZE},${chest.ty + TILE_SIZE}`,
    ];
    const visited = new Set<string>();
    const queue: Array<{ key: string; tx: number; ty: number }> = [];
    for (const k of adjacentKeys) {
      const tile = this.buffers.get(k);
      if (tile && !visited.has(k)) {
        visited.add(k);
        queue.push({ key: k, tx: tile.tx, ty: tile.ty });
      }
    }
    if (queue.length === 0) return [];
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i];
      const neighbors = [
        `${cur.tx - TILE_SIZE},${cur.ty}`,
        `${cur.tx + TILE_SIZE},${cur.ty}`,
        `${cur.tx},${cur.ty - TILE_SIZE}`,
        `${cur.tx},${cur.ty + TILE_SIZE}`,
      ];
      for (const nk of neighbors) {
        if (visited.has(nk)) continue;
        const nt = this.buffers.get(nk);
        if (nt) {
          visited.add(nk);
          queue.push({ key: nk, tx: nt.tx, ty: nt.ty });
        }
      }
    }
    return queue;
  }

  private countMatInBufferTiles(
    tiles: ReadonlyArray<{ tx: number; ty: number }>,
    mat: PaintableMat
  ): number[] {
    const matched: number[] = [];
    for (const tile of tiles) {
      const yEnd = Math.min(this.height, tile.ty + TILE_SIZE);
      const xEnd = Math.min(this.width, tile.tx + TILE_SIZE);
      for (let y = Math.max(0, tile.ty); y < yEnd; y++) {
        for (let x = Math.max(0, tile.tx); x < xEnd; x++) {
          const idx = this.idx(x, y);
          if (this.mat[idx] === mat) matched.push(idx);
        }
      }
    }
    return matched;
  }

  private stepChestUnlocks(): void {
    if (this.chests.size === 0 || this.buffers.size === 0) return;
    for (const [key, chest] of this.chests) {
      if (!chest.locked) continue;
      if (!chest.unlockMat || !chest.unlockCount || chest.unlockCount <= 0) continue;
      if (this.chestUnlockEffects.some((e) => e.chestKey === key && !e.unlockedApplied)) continue;

      const targetMat = FILTER_ELEMENT_MAT_MAP[chest.unlockMat];
      if (targetMat === undefined) continue;

      const connectedTiles = this.findConnectedBufferTilesToChest(chest);
      if (connectedTiles.length === 0) continue;

      const sharedTiles = Array.from(this.buffers.values());
      const matched = this.countMatInBufferTiles(sharedTiles, targetMat);
      if (matched.length < chest.unlockCount) continue;

      // Calcular centro del Buffer conectado
      let sumX = 0;
      let sumY = 0;
      for (const t of connectedTiles) {
        sumX += t.tx + TILE_SIZE * 0.5;
        sumY += t.ty + TILE_SIZE * 0.5;
      }
      const fromX = sumX / connectedTiles.length;
      const fromY = sumY / connectedTiles.length;
      const toX = chest.tx + CHEST_SIZE * 0.5;
      const toY = chest.ty;

      const meta = SandEngine.describeMaterial(targetMat);
      const matColor = meta?.color ?? '#f8d45c';

      // Empezar con la fase de brillo: el material permanece visible y resplandece antes de explotar
      this.chestUnlockEffects.push({
        chestKey: key,
        fromX,
        fromY,
        toX,
        toY,
        progress: 0,
        burstColor: matColor,
        targetMat,
        bufferTiles: connectedTiles,
        sparkles: [],
        explodedApplied: false,
        unlockedApplied: false,
        trailTimer: 0,
      });
    }
  }

  getChestPopupInfo(key: string): ChestPopupInfo | null {
    const chest = this.chests.get(key);
    if (!chest) return null;
    const bufferItems: ChestBufferItem[] = [];
    for (const [el, count] of Object.entries(chest.bufferCounts) as Array<[FilterElement, number]>) {
      if (!count || count <= 0) continue;
      const mat = FILTER_ELEMENT_MAT_MAP[el];
      const meta = mat !== undefined ? SandEngine.describeMaterial(mat) : null;
      bufferItems.push({
        element: el,
        label: meta?.label ?? el,
        color: meta?.color ?? '#e5a94c',
        count,
      });
    }
    bufferItems.sort((a, b) => b.count - a.count);
    let unlockProgress = 0;
    if (chest.locked && chest.unlockMat) {
      const targetMat = FILTER_ELEMENT_MAT_MAP[chest.unlockMat];
      if (targetMat !== undefined) {
        const connected = this.findConnectedBufferTilesToChest(chest);
        if (connected.length > 0) {
          unlockProgress = this.countMatInBufferTiles(Array.from(this.buffers.values()), targetMat).length;
        }
      }
    }
    return {
      key,
      tx: chest.tx,
      ty: chest.ty,
      name: chest.name,
      outputMat: chest.outputMat,
      bufferItems,
      locked: Boolean(chest.locked),
      unlockMat: chest.unlockMat ?? null,
      unlockCount: chest.unlockCount ?? 1000,
      unlockProgress,
    };
  }

  /** Crea el mundo interior inicial de un cofre (160×160 con anillo de obsidiana protegido) */
  createEmptyChestWorldSnapshot(): ChestWorldSnapshot {
    const size = DEFAULT_CHEST_WORLD_SIZE;
    const temp = new SandEngine(size, size);
    temp.biome = 'arena';
    temp.protectedBorder = true;
    temp.ensureOuterObsidianRing();
    return temp.captureWorldSnapshot();
  }

  bufferOrigin(rawX: number, rawY: number): { left: number; top: number } {
    const origin = SandEngine.getTileOrigin(rawX, rawY, this.height);
    const pad = this.protectedBorder ? TILE_SIZE : 0;
    const minLeft = pad;
    const maxLeft = Math.max(minLeft, Math.floor((this.width - BUFFER_SIZE - pad) / TILE_SIZE) * TILE_SIZE);
    const minTop = pad;
    const maxTop = Math.max(minTop, Math.floor((this.height - BUFFER_SIZE - pad) / TILE_SIZE) * TILE_SIZE);
    const left = Math.max(minLeft, Math.min(origin.left, maxLeft));
    const top = Math.max(minTop, Math.min(origin.top, maxTop));
    return { left, top };
  }

  private bufferTilesFor(left: number, top: number): Array<readonly [number, number]> {
    const out: Array<readonly [number, number]> = [];
    for (let dy = 0; dy < BUFFER_SIZE; dy += TILE_SIZE) {
      for (let dx = 0; dx < BUFFER_SIZE; dx += TILE_SIZE) {
        out.push([left + dx, top + dy]);
      }
    }
    return out;
  }

  hasBufferBlockOverlap(
    left: number,
    top: number,
    ignoreBlock?: { tx: number; ty: number } | null
  ): boolean {
    const tiles = this.bufferTilesFor(left, top);
    if (tiles.some(([x, y]) => x < 0 || x + TILE_SIZE > this.width || y < 0 || y + TILE_SIZE > this.height)) {
      return true;
    }
    if (tiles.some(([x, y]) => this.isProtectedBorderTile(x, y))) return true;
    return tiles.some(([x, y]) => {
      if (!this.buffers.has(`${x},${y}`)) return false;
      if (
        ignoreBlock &&
        x >= ignoreBlock.tx &&
        x < ignoreBlock.tx + BUFFER_SIZE &&
        y >= ignoreBlock.ty &&
        y < ignoreBlock.ty + BUFFER_SIZE
      ) {
        return false;
      }
      return true;
    });
  }

  getBufferBlockAt(rawX: number, rawY: number): { tx: number; ty: number } | null {
    for (const b of this.bufferBlocks.values()) {
      if (rawX >= b.tx && rawX < b.tx + BUFFER_SIZE && rawY >= b.ty && rawY < b.ty + BUFFER_SIZE) {
        return b;
      }
    }
    return null;
  }

  getBufferBlockByOrigin(left: number, top: number): { tx: number; ty: number } | null {
    return this.bufferBlocks.get(`${left},${top}`) ?? null;
  }

  placeBufferBlock(rawX: number, rawY: number): { tx: number; ty: number } | null {
    const { left, top } = this.bufferOrigin(rawX, rawY);
    if (this.hasBufferBlockOverlap(left, top)) return null;
    const key = `${left},${top}`;
    if (this.bufferBlocks.has(key)) return null;
    for (const [x, y] of this.bufferTilesFor(left, top)) {
      this.buffers.set(`${x},${y}`, { tx: x, ty: y });
    }
    const block = { tx: left, ty: top };
    this.bufferBlocks.set(key, block);
    this.bufferVersion += 1;
    return block;
  }

  moveBufferBlock(fromTx: number, fromTy: number, rawX: number, rawY: number): { tx: number; ty: number } | null {
    const oldKey = `${fromTx},${fromTy}`;
    const existing = this.bufferBlocks.get(oldKey);
    if (!existing) return null;
    const { left, top } = this.bufferOrigin(rawX, rawY);
    if (left === fromTx && top === fromTy) return existing;
    if (this.hasBufferBlockOverlap(left, top, existing)) return null;
    this.bufferBlocks.delete(oldKey);
    for (const [x, y] of this.bufferTilesFor(fromTx, fromTy)) {
      this.buffers.delete(`${x},${y}`);
    }
    for (const [x, y] of this.bufferTilesFor(left, top)) {
      this.buffers.set(`${x},${y}`, { tx: x, ty: y });
    }
    const next = { tx: left, ty: top };
    this.bufferBlocks.set(`${left},${top}`, next);
    this.bufferVersion += 1;
    return next;
  }

  removeBufferBlock(tx: number, ty: number): boolean {
    const block = this.bufferBlocks.get(`${tx},${ty}`);
    if (!block) return false;
    this.detachBufferBlock(block);
    return true;
  }

  private detachBufferBlock(b: { tx: number; ty: number }): void {
    this.bufferBlocks.delete(`${b.tx},${b.ty}`);
    for (const [x, y] of this.bufferTilesFor(b.tx, b.ty)) {
      this.buffers.delete(`${x},${y}`);
    }
    this.bufferVersion += 1;
  }

  getBufferBlocks(): ReadonlyArray<{ tx: number; ty: number }> {
    return Array.from(this.bufferBlocks.values());
  }

  /** Devuelve los iconos y partículas pendientes a mostrar sobre buffers adyacentes a cofres cerrados */
  getLockedChestBufferOverlays(): LockedChestBufferOverlay[] {
    if (this.chests.size === 0 || this.buffers.size === 0) return [];
    const overlays: LockedChestBufferOverlay[] = [];
    let sharedTiles: Array<{ tx: number; ty: number }> | null = null;
    for (const [key, chest] of this.chests) {
      if (!chest.locked || !chest.unlockMat || !chest.unlockCount || chest.unlockCount <= 0) continue;
      if (this.chestUnlockEffects.some((e) => e.chestKey === key)) continue;
      const connected = this.findConnectedBufferTilesToChest(chest);
      if (connected.length === 0) continue;
      const targetMat = FILTER_ELEMENT_MAT_MAP[chest.unlockMat];
      if (targetMat === undefined) continue;
      if (!sharedTiles) sharedTiles = Array.from(this.buffers.values());
      const currentCount = this.countMatInBufferTiles(sharedTiles, targetMat).length;
      const pending = Math.max(0, chest.unlockCount - currentCount);

      const adjacentCoords: Array<readonly [number, number]> = [
        [chest.tx - TILE_SIZE, chest.ty - TILE_SIZE],
        [chest.tx - TILE_SIZE, chest.ty],
        [chest.tx + CHEST_SIZE, chest.ty - TILE_SIZE],
        [chest.tx + CHEST_SIZE, chest.ty],
        [chest.tx, chest.ty - TILE_SIZE * 2],
        [chest.tx + TILE_SIZE, chest.ty - TILE_SIZE * 2],
        [chest.tx, chest.ty + TILE_SIZE],
        [chest.tx + TILE_SIZE, chest.ty + TILE_SIZE],
      ];

      const matchedBlocks = new Map<string, { tx: number; ty: number }>();
      for (const b of this.bufferBlocks.values()) {
        const touches = adjacentCoords.some(
          ([ax, ay]) => ax >= b.tx && ax < b.tx + BUFFER_SIZE && ay >= b.ty && ay < b.ty + BUFFER_SIZE
        );
        if (touches) {
          matchedBlocks.set(`${b.tx},${b.ty}`, b);
        }
      }

      if (matchedBlocks.size > 0) {
        for (const b of matchedBlocks.values()) {
          overlays.push({
            tx: b.tx,
            ty: b.ty,
            size: BUFFER_SIZE,
            element: chest.unlockMat,
            pending,
            total: chest.unlockCount,
          });
        }
      } else {
        // Fallback para buffers legacy compuestos por tiles individuales de 5×5
        let minX = connected[0].tx;
        let minY = connected[0].ty;
        let maxX = connected[0].tx + TILE_SIZE;
        let maxY = connected[0].ty + TILE_SIZE;
        for (let i = 1; i < connected.length; i++) {
          const t = connected[i];
          if (t.tx < minX) minX = t.tx;
          if (t.ty < minY) minY = t.ty;
          if (t.tx + TILE_SIZE > maxX) maxX = t.tx + TILE_SIZE;
          if (t.ty + TILE_SIZE > maxY) maxY = t.ty + TILE_SIZE;
        }
        const side = Math.min(BUFFER_SIZE, Math.max(maxX - minX, maxY - minY));
        overlays.push({
          tx: (minX + maxX - side) * 0.5,
          ty: (minY + maxY - side) * 0.5,
          size: side,
          element: chest.unlockMat,
          pending,
          total: chest.unlockCount,
        });
      }
    }
    return overlays;
  }

  placeBufferTile(rawX: number, rawY: number): boolean {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return false;
    if (this.isProtectedBorderTile(left, top)) return false;
    const key = `${left},${top}`;
    if (this.buffers.has(key)) return false;
    this.buffers.set(key, { tx: left, ty: top });
    this.bufferVersion += 1;
    return true;
  }

  eraseBufferTile(rawX: number, rawY: number): boolean {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    const deleted = this.buffers.delete(`${left},${top}`);
    if (deleted) this.bufferVersion += 1;
    return deleted;
  }

  bufferAt(rawX: number, rawY: number): boolean {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    return this.buffers.has(`${left},${top}`);
  }

  getBufferVersion(): number {
    return this.bufferVersion;
  }

  getBufferTiles(): ReadonlyArray<{ tx: number; ty: number }> {
    return Array.from(this.buffers.values());
  }

  /** Cuenta cuántas partículas sueltas hay dentro de las celdas marcadas como Buffer */
  countParticlesInBuffer(): Partial<Record<FilterElement, number>> {
    const counts: Partial<Record<FilterElement, number>> = {};
    for (const tile of this.buffers.values()) {
      for (let ly = 0; ly < TILE_SIZE; ly++) {
        const gy = tile.ty + ly;
        if (gy < 0 || gy >= this.height) continue;
        for (let lx = 0; lx < TILE_SIZE; lx++) {
          const gx = tile.tx + lx;
          if (gx < 0 || gx >= this.width) continue;
          const m = this.mat[this.idx(gx, gy)];
          if (!isLooseMat(m)) continue;
          const el = MAT_TO_FILTER_ELEMENT_MAP[m];
          if (!el) continue;
          counts[el] = (counts[el] ?? 0) + 1;
        }
      }
    }
    return counts;
  }

  /** Reconcilia las partículas dentro del Buffer al volver a entrar al cofre */
  reconcileBufferCounts(targetCounts: Partial<Record<FilterElement, number>>): void {
    const currentByEl = new Map<FilterElement, number[]>();
    for (const tile of this.buffers.values()) {
      for (let ly = 0; ly < TILE_SIZE; ly++) {
        const gy = tile.ty + ly;
        if (gy < 0 || gy >= this.height) continue;
        for (let lx = 0; lx < TILE_SIZE; lx++) {
          const gx = tile.tx + lx;
          if (gx < 0 || gx >= this.width) continue;
          const idx = this.idx(gx, gy);
          const m = this.mat[idx];
          if (!isLooseMat(m)) continue;
          const el = MAT_TO_FILTER_ELEMENT_MAP[m];
          if (!el) continue;
          let list = currentByEl.get(el);
          if (!list) {
            list = [];
            currentByEl.set(el, list);
          }
          list.push(idx);
        }
      }
    }
    for (const [el, indices] of currentByEl) {
      const target = Math.max(0, targetCounts[el] ?? 0);
      const excess = indices.length - target;
      if (excess <= 0) continue;
      // Borra de arriba hacia abajo para que se vea natural
      for (let k = 0; k < excess; k++) {
        const idx = indices[k];
        this.addCount(this.mat[idx], -1);
        this.mat[idx] = EMPTY;
        this.vx[idx] = 0;
        this.vy[idx] = 0;
        this.remX[idx] = 0;
        this.remY[idx] = 0;
        this.fireLife[idx] = 0;
      }
    }
  }

  captureWorldSnapshot(): ChestWorldSnapshot {
    const cloneMap = <V extends object>(m: Map<string, V>): Map<string, V> => {
      const out = new Map<string, V>();
      for (const [k, v] of m) out.set(k, { ...v });
      return out;
    };
    const cloneFilters = new Map<string, FilterTile>();
    for (const [k, v] of this.filters) {
      cloneFilters.set(k, { ...v, filterMats: [...v.filterMats] });
    }
    const cloneChests = new Map<string, ChestTile>();
    for (const [k, c] of this.chests) {
      cloneChests.set(k, {
        ...c,
        bufferCounts: { ...c.bufferCounts },
      });
    }
    return {
      width: this.width,
      height: this.height,
      biome: this.biome,
      bgSeed: this.bgSeed,
      protectedBorder: this.protectedBorder,
      gravityAngle: this.gravityAngle,
      mat: this.mat.slice(),
      colR: this.colR.slice(),
      colG: this.colG.slice(),
      colB: this.colB.slice(),
      vx: this.vx.slice(),
      vy: this.vy.slice(),
      remX: this.remX.slice(),
      remY: this.remY.slice(),
      waterDir: this.waterDir.slice(),
      fireLife: this.fireLife.slice(),
      condenseTimer: this.condenseTimer.slice(),
      sproutTimer: this.sproutTimer.slice(),
      wallTiles: new Set(this.wallTiles),
      terrain: cloneMap(this.terrain),
      lasers: cloneMap(this.lasers),
      bombs: cloneMap(this.bombs),
      conveyors: cloneMap(this.conveyors),
      hoppers: cloneMap(this.hoppers),
      filters: cloneFilters,
      gates: cloneMap(this.gates),
      reducers: cloneMap(this.reducers),
      plants: cloneMap(this.plants),
      holes: cloneMap(this.holes),
      forges: cloneMap(this.forges),
      signs: cloneMap(this.signs),
      portals: this.portals.map((p) => ({
        a: p.a ? { ...p.a } : null,
        b: p.b ? { ...p.b } : null,
      })),
      chests: cloneChests,
      buffers: cloneMap(this.buffers),
      bufferBlocks: cloneMap(this.bufferBlocks),
      vortices: cloneMap(this.vortices),
      rigidObjects: this.rigidObjects.map((o) => ({ ...o })),
      slimeActive: this.slimeActive,
      slimeX: this.slimeX,
      slimeY: this.slimeY,
    };
  }

  restoreWorldSnapshot(snap: ChestWorldSnapshot): void {
    if (this.width !== snap.width || this.height !== snap.height) {
      this.resize(snap.width, snap.height);
    }
    this.protectedBorder = false;
    this.reset();
    this.protectedBorder = snap.protectedBorder;
    this.biome = snap.biome;
    this.bgSeed = snap.bgSeed;
    this.setGravityAngle(snap.gravityAngle);
    this.mat.set(snap.mat);
    this.colR.set(snap.colR);
    this.colG.set(snap.colG);
    this.colB.set(snap.colB);
    this.vx.set(snap.vx);
    this.vy.set(snap.vy);
    this.remX.set(snap.remX);
    this.remY.set(snap.remY);
    this.waterDir.set(snap.waterDir);
    this.fireLife.set(snap.fireLife);
    this.condenseTimer.set(snap.condenseTimer);
    this.sproutTimer.set(snap.sproutTimer);
    this.wallTiles = new Set(snap.wallTiles);
    this.terrain = new Map(Array.from(snap.terrain.entries()).map(([k, v]) => [k, { ...v }]));
    this.terrainVersion += 1;
    this.lasers = new Map(Array.from(snap.lasers.entries()).map(([k, v]) => [k, { ...v }]));
    this.bombs = new Map(Array.from(snap.bombs.entries()).map(([k, v]) => [k, { ...v }]));
    this.conveyors = new Map(Array.from(snap.conveyors.entries()).map(([k, v]) => [k, { ...v }]));
    this.hoppers = new Map(Array.from(snap.hoppers.entries()).map(([k, v]) => [k, { ...v }]));
    this.filters = new Map(
      Array.from(snap.filters.entries()).map(([k, v]) => [k, { ...v, filterMats: [...v.filterMats] }])
    );
    this.gates = new Map(Array.from(snap.gates.entries()).map(([k, v]) => [k, { ...v }]));
    this.reducers = new Map(Array.from(snap.reducers.entries()).map(([k, v]) => [k, { ...v }]));
    this.plants = new Map(Array.from(snap.plants.entries()).map(([k, v]) => [k, { ...v }]));
    this.holes = new Map(Array.from(snap.holes.entries()).map(([k, v]) => [k, { ...v }]));
    this.forges = new Map(Array.from(snap.forges.entries()).map(([k, v]) => [k, { ...v }]));
    this.signs = new Map(Array.from(snap.signs.entries()).map(([k, v]) => [k, { ...v }]));
    this.signVersion += 1;
    this.signRenderVersion = -1;
    this.portals = snap.portals.map((p) => ({
      a: p.a ? { ...p.a } : null,
      b: p.b ? { ...p.b } : null,
    }));
    this.chests = new Map(
      Array.from(snap.chests.entries()).map(([k, c]) => [k, { ...c, bufferCounts: { ...c.bufferCounts } }])
    );
    this.buffers = new Map(Array.from(snap.buffers.entries()).map(([k, v]) => [k, { ...v }]));
    this.bufferBlocks = new Map(
      Array.from((snap.bufferBlocks ?? new Map()).entries()).map(([k, v]) => [k, { ...v }])
    );
    this.bufferVersion += 1;
    this.vortices = new Map(Array.from((snap.vortices ?? new Map()).entries()).map(([k, v]) => [k, { ...v }]));
    this.vortexVisuals.clear();
    this.rigidObjects = snap.rigidObjects.map((o) => ({ ...o }));
    this.setSlimeActive(snap.slimeActive);
    if (snap.slimeActive) {
      this.setSlimePosition(snap.slimeX, snap.slimeY);
    }

    // Recalcular contadores y máscaras espaciales
    this.sandCount = 0;
    this.waterCount = 0;
    this.snowCount = 0;
    this.lavaCount = 0;
    this.steamCount = 0;
    this.oilCount = 0;
    this.leavesCount = 0;
    this.coalCount = 0;
    this.rockCount = 0;
    this.goldCount = 0;
    this.quartzCount = 0;
    this.ironCount = 0;
    this.copperCount = 0;
    this.obsidianCount = 0;
    this.compostCount = 0;
    this.fertilizerCount = 0;
    this.dryFertilizerCount = 0;
    this.mudCount = 0;
    this.moltenGoldCount = 0;
    this.moltenQuartzCount = 0;
    this.moltenIronCount = 0;
    this.moltenCopperCount = 0;
    this.moltenObsidianCount = 0;
    this.acidCount = 0;
    this.gasCount = 0;
    this.mixCount = 0;
    this.fireCount = 0;
    this.sparkCount = 0;
    for (let i = 0; i < this.size; i++) {
      const m = this.mat[i];
      if (m !== EMPTY && m !== WALL && m !== CONVEYOR) this.addCount(m, 1);
    }
    this.rebuildHopperMask();
    this.rebuildFilterMask();
    this.rebuildGateMask();
    this.rebuildPortalMask();
    this.rebuildSinkMask();
    this.rebuildRigidMask();
  }

  /** Una partícula por segundo entra por cualquier píxel de la cara opuesta a la flecha */
  private stepForges(): void {
    for (const f of this.forges.values()) {
      const w = INGOT_WIDTH;
      const h = INGOT_HEIGHT;
      const [dx, dy] = FORGE_VEC[f.dir];
      const cx = f.tx + TILE_SIZE;
      const cy = f.ty;
      if (f.wait > 0) f.wait--;

      if (f.count < INGOT_AREA) {
        if (f.wait > 0) continue;
        const sources: number[] = [];
        for (let side = -TILE_SIZE; side < TILE_SIZE; side++) {
          const x = dx === 0 ? cx + side : cx + (dx > 0 ? -TILE_SIZE - 1 : TILE_SIZE);
          const y = dy === 0 ? cy + side : cy + (dy > 0 ? -TILE_SIZE - 1 : TILE_SIZE);
          if (x < 0 || x >= this.width || y < 0 || y >= this.height) continue;
          if (this.mat[this.idx(x, y)] === FORGE_METALS[f.metal].molten) sources.push(this.idx(x, y));
        }
        f.busy = sources.length > 0;
        if (f.busy) {
          const source = sources[Math.floor(Math.random() * sources.length)];
          this.addCount(this.mat[source], -1);
          this.mat[source] = EMPTY;
          f.count++;
          f.wait = 60;
        }
        continue;
      }

      f.busy = f.wait > 0;
      if (f.wait > 0) continue;
      const reach = TILE_SIZE + (dx !== 0 ? w : h) / 2;
      const ox = cx + dx * reach;
      const oy = cy + dy * reach;
      const x0 = Math.round(ox - w / 2);
      const y0 = Math.round(oy - h / 2);
      if (x0 < 0 || y0 < 0 || x0 + w > this.width || y0 + h > this.height) continue;
      let free = !this.rigidObjects.some(
        (o) => Math.abs(o.x - ox) < (o.w + w) / 2 && Math.abs(o.y - oy) < (o.h + h) / 2
      );
      for (let y = y0; y < y0 + h && free; y++) {
        for (let x = x0; x < x0 + w && free; x++) free = this.mat[this.idx(x, y)] === EMPTY;
      }
      if (!free) continue;
      this.spawnRigidObject(ox - 0.5, oy - 0.5, w, h, f.metal);
      f.count = 0;
    }
  }

  vortexOrigin(rawX: number, rawY: number): { left: number; top: number } {
    const origin = SandEngine.getTileOrigin(rawX, rawY, this.height);
    const pad = this.protectedBorder ? TILE_SIZE : 0;
    const minLeft = pad;
    const maxLeft = Math.max(minLeft, Math.floor((this.width - VORTEX_SIZE - pad) / TILE_SIZE) * TILE_SIZE);
    const minTop = pad;
    const maxTop = Math.max(minTop, Math.floor((this.height - VORTEX_SIZE - pad) / TILE_SIZE) * TILE_SIZE);
    const left = Math.max(minLeft, Math.min(origin.left, maxLeft));
    const top = Math.max(minTop, Math.min(origin.top, maxTop));
    return { left, top };
  }

  vortexAt(left: number, top: number): VortexTile | null {
    for (const v of this.vortices.values()) {
      if (left >= v.tx && left < v.tx + VORTEX_SIZE && top >= v.ty && top < v.ty + VORTEX_SIZE) {
        return v;
      }
    }
    return null;
  }

  vortexAtPixel(rawX: number, rawY: number): VortexTile | null {
    const x = Math.floor(rawX);
    const y = Math.floor(rawY);
    for (const v of this.vortices.values()) {
      if (x >= v.tx && x < v.tx + VORTEX_SIZE && y >= v.ty && y < v.ty + VORTEX_SIZE) {
        return v;
      }
    }
    return null;
  }

  private vortexTilesFor(left: number, top: number): Array<readonly [number, number]> {
    const out: Array<readonly [number, number]> = [];
    for (let dy = 0; dy < VORTEX_SIZE; dy += TILE_SIZE) {
      for (let dx = 0; dx < VORTEX_SIZE; dx += TILE_SIZE) {
        out.push([left + dx, top + dy]);
      }
    }
    return out;
  }

  getVortexByOrigin(left: number, top: number): VortexTile | null {
    return this.vortices.get(`${left},${top}`) ?? null;
  }

  hasVortexOverlap(left: number, top: number, ignoreVortex?: VortexTile | null): boolean {
    const tiles = this.vortexTilesFor(left, top);
    if (tiles.some(([x, y]) => x < 0 || x + TILE_SIZE > this.width || y < 0 || y + TILE_SIZE > this.height)) {
      return true;
    }
    if (tiles.some(([x, y]) => this.isProtectedBorderTile(x, y))) return true;
    return tiles.some(([x, y]) => {
      const hit = this.vortexAt(x, y);
      if (!hit) return false;
      if (ignoreVortex && hit.tx === ignoreVortex.tx && hit.ty === ignoreVortex.ty) return false;
      return true;
    });
  }

  placeVortex(rawX: number, rawY: number, existingId?: string): VortexTile | null {
    const { left, top } = this.vortexOrigin(rawX, rawY);
    if (this.hasVortexOverlap(left, top)) return null;
    const tiles = this.vortexTilesFor(left, top);
    const key = `${left},${top}`;
    const existing = this.vortices.get(key);
    if (existing) return existing;

    for (const [x, y] of tiles) {
      this.eraseTileAt(x, y);
      if (this.terrain.delete(`${x},${y}`)) this.terrainVersion += 1;
      this.lasers.delete(`${x},${y}`);
      this.bombs.delete(`${x},${y}`);
    }
    const vortex: VortexTile = {
      id: existingId || `vortex_${this.vortexIdSeq++}_${Date.now().toString(36)}`,
      tx: left,
      ty: top,
    };
    this.vortices.set(key, vortex);
    this.vortexVisuals.set(key, { pulses: [], orbits: [], bursts: [], coreFlash: 0 });
    return vortex;
  }

  moveVortex(fromTx: number, fromTy: number, rawX: number, rawY: number): VortexTile | null {
    const oldKey = `${fromTx},${fromTy}`;
    const existing = this.vortices.get(oldKey);
    if (!existing) return null;
    const { left, top } = this.vortexOrigin(rawX, rawY);
    if (left === fromTx && top === fromTy) return existing;
    if (this.hasVortexOverlap(left, top, existing)) return null;

    const tiles = this.vortexTilesFor(left, top);
    for (const [x, y] of tiles) {
      this.eraseTileAt(x, y);
      if (this.terrain.delete(`${x},${y}`)) this.terrainVersion += 1;
      this.lasers.delete(`${x},${y}`);
      this.bombs.delete(`${x},${y}`);
    }

    const oldVis = this.vortexVisuals.get(oldKey);
    this.vortices.delete(oldKey);
    this.vortexVisuals.delete(oldKey);
    existing.tx = left;
    existing.ty = top;
    const newKey = `${left},${top}`;
    this.vortices.set(newKey, existing);
    this.vortexVisuals.set(newKey, oldVis ?? { pulses: [], orbits: [], bursts: [], coreFlash: 0 });
    return existing;
  }

  private detachVortex(v: VortexTile, notifySaved = true): void {
    const key = `${v.tx},${v.ty}`;
    this.vortices.delete(key);
    this.vortexVisuals.delete(key);
    if (notifySaved && this.onSavedVortexRemoved) {
      this.onSavedVortexRemoved({ ...v });
    }
  }

  detachVortexAt(tx: number, ty: number, notifySaved = true): VortexTile | null {
    const v = this.vortexAt(tx, ty);
    if (!v) return null;
    this.detachVortex(v, notifySaved);
    return v;
  }

  getVortices(): ReadonlyArray<VortexTile> {
    return Array.from(this.vortices.values());
  }

  getVortexLedger(): VortexLedger {
    return { ...this.vortexLedger };
  }

  setVortexLedger(ledger: VortexLedger): void {
    this.vortexLedger = { ...ledger };
  }

  getVortexTotalCount(): number {
    let total = 0;
    for (const val of Object.values(this.vortexLedger)) {
      if (typeof val === 'number' && val > 0) total += val;
    }
    return total;
  }

  getVortexPopupInfo(key?: string): VortexPopupInfo | null {
    if (key && key !== 'global') {
      const v = this.vortices.get(key);
      if (!v) return null;
      return {
        key,
        tx: v.tx,
        ty: v.ty,
        ledger: { ...this.vortexLedger },
        inventory: { ...this.vortexInventory },
        totalCount: this.getVortexTotalCount(),
      };
    }
    return {
      key: 'global',
      tx: 0,
      ty: 0,
      ledger: { ...this.vortexLedger },
      inventory: { ...this.vortexInventory },
      totalCount: this.getVortexTotalCount(),
    };
  }

  getVortexInventory(): VortexInventory {
    return { ...this.vortexInventory };
  }

  hasVortexInventory(tool: ToolMode): boolean {
    return (this.vortexInventory[tool] ?? 0) > 0;
  }

  consumeVortexInventory(tool: ToolMode, amount = 1): void {
    if (amount <= 0) return;
    const cur = this.vortexInventory[tool] ?? 0;
    if (cur <= 0) return;
    const next = cur - amount;
    if (next > 0) this.vortexInventory[tool] = next;
    else delete this.vortexInventory[tool];
  }

  recoverVortexInventory(tool: ToolMode, amount = 1): void {
    if (amount <= 0) return;
    this.vortexInventory[tool] = (this.vortexInventory[tool] ?? 0) + amount;
    this.unlockedCraftToolsQueue.add(tool);
  }

  hasHopperAt(left: number, top: number): boolean {
    return this.hoppers.has(`${left},${top}`);
  }

  hasBombAt(left: number, top: number): boolean {
    return this.bombs.has(`${left},${top}`);
  }

  hasForgeAt(left: number, top: number): boolean {
    return this.forgeAt(left, top) !== null;
  }

  consumeVortexRecipe(
    recipeId: string,
    vortexKey?: string
  ): { ok: boolean; ledger: VortexLedger; inventory: VortexInventory; totalCount: number } {
    const recipe = VORTEX_RECIPES.find((r) => r.id === recipeId);
    if (!recipe) {
      return {
        ok: false,
        ledger: { ...this.vortexLedger },
        inventory: { ...this.vortexInventory },
        totalCount: this.getVortexTotalCount(),
      };
    }
    for (const item of recipe.cost) {
      const k: VortexLedgerKey = item.metal;
      if ((this.vortexLedger[k] ?? 0) < item.count) {
        return {
          ok: false,
          ledger: { ...this.vortexLedger },
          inventory: { ...this.vortexInventory },
          totalCount: this.getVortexTotalCount(),
        };
      }
    }
    for (const item of recipe.cost) {
      const k: VortexLedgerKey = item.metal;
      const next = (this.vortexLedger[k] ?? 0) - item.count;
      if (next > 0) this.vortexLedger[k] = next;
      else delete this.vortexLedger[k];
    }
    this.vortexInventory[recipe.tool] = (this.vortexInventory[recipe.tool] ?? 0) + recipe.outputCount;
    this.unlockedCraftToolsQueue.add(recipe.tool);
    const v = vortexKey && vortexKey !== 'global' ? this.vortices.get(vortexKey) : this.vortices.values().next().value;
    if (v && recipe.cost.length > 0) {
      const rgb = FILTER_SIEVE_COLOR[FORGE_METALS[recipe.cost[0].metal].solid];
      const vis = this.getOrCreateVortexVisual(`${v.tx},${v.ty}`);
      vis.pulses.push({ color: rgb, startAngle: 0, progress: 0 });
      vis.coreFlash = 0.85;
    }
    return {
      ok: true,
      ledger: { ...this.vortexLedger },
      inventory: { ...this.vortexInventory },
      totalCount: this.getVortexTotalCount(),
    };
  }

  private getOrCreateVortexVisual(key: string): VortexVisualState {
    let vis = this.vortexVisuals.get(key);
    if (!vis) {
      vis = { pulses: [], orbits: [], bursts: [], coreFlash: 0 };
      this.vortexVisuals.set(key, vis);
    }
    return vis;
  }

  private triggerVortexAbsorptionVisual(
    v: VortexTile,
    rgb: readonly [number, number, number],
    entryAngleRad: number
  ): void {
    const key = `${v.tx},${v.ty}`;
    const vis = this.getOrCreateVortexVisual(key);
    const startAngle = ((entryAngleRad / (Math.PI * 2)) % 1 + 1) % 1;
    vis.pulses.push({ color: rgb, startAngle, progress: 0 });
    vis.coreFlash = 1;

    // Chispas temporales que orbitan unos segundos y luego se desvanecen hacia el centro
    const orbitCount = 10;
    for (let i = 0; i < orbitCount; i++) {
      const angle = entryAngleRad + (i / orbitCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      vis.orbits.push({
        color: rgb,
        angle,
        startRadius: 9.2 + Math.random() * 2.8,
        speed: 0.045 + Math.random() * 0.025,
        age: 0,
        maxAge: 165 + Math.floor(Math.random() * 75),
      });
    }

    // Estallido breve puramente visual de desintegración
    const cx = v.tx + 9.5;
    const cy = v.ty + 9.5;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
      const spd = 0.28 + Math.random() * 0.52;
      vis.bursts.push({
        x: cx + Math.cos(a) * 1.5,
        y: cy + Math.sin(a) * 1.5,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        color: rgb,
        age: 0,
        maxAge: 26 + Math.floor(Math.random() * 20),
      });
    }
  }

  private stepVortices(): void {
    if (this.vortices.size === 0) return;
    const W = this.width;
    const H = this.height;
    const margin = (VORTEX_ACTION_SIZE - VORTEX_SIZE) / 2; // 5 px -> área 30×30

    for (const [key, v] of this.vortices) {
      const cx = v.tx + 9.5;
      const cy = v.ty + 9.5;
      const minX = v.tx - margin;
      const maxX = v.tx + VORTEX_SIZE + margin - 1;
      const minY = v.ty - margin;
      const maxY = v.ty + VORTEX_SIZE + margin - 1;

      // 1. Avanzar efectos visuales del vórtice
      const vis = this.getOrCreateVortexVisual(key);
      if (vis.coreFlash > 0) vis.coreFlash = Math.max(0, vis.coreFlash - 0.045);
      for (let i = vis.pulses.length - 1; i >= 0; i--) {
        vis.pulses[i].progress += 0.022;
        if (vis.pulses[i].progress >= 1) vis.pulses.splice(i, 1);
      }
      for (let i = vis.orbits.length - 1; i >= 0; i--) {
        const sp = vis.orbits[i];
        sp.age += 1;
        sp.angle += sp.speed;
        if (sp.age >= sp.maxAge) vis.orbits.splice(i, 1);
      }
      for (let i = vis.bursts.length - 1; i >= 0; i--) {
        const b = vis.bursts[i];
        b.age += 1;
        b.x += b.vx;
        b.y += b.vy;
        b.vx *= 0.94;
        b.vy *= 0.94;
        if (b.age >= b.maxAge) vis.bursts.splice(i, 1);
      }

      // 2. Absorción magnética de lingotes válidos dentro del área 30×30
      for (let k = this.rigidObjects.length - 1; k >= 0; k--) {
        const obj = this.rigidObjects[k];
        if (!obj.ingotMetal || !obj.isIngot) continue;
        if (obj.x < minX || obj.x > maxX + 1 || obj.y < minY || obj.y > maxY + 1) continue;
        // Si el usuario lo está sosteniendo con la mano, no se lo quitamos hasta que lo suelte
        if (obj.held) continue;

        obj.sleeping = false;
        obj.sleepTimer = 0;
        const dx = cx - obj.x;
        const dy = cy - obj.y;
        const dist = Math.hypot(dx, dy);

        if (dist < 3.4) {
          const ledgerKey: VortexLedgerKey = obj.ingotMetal;
          this.vortexLedger[ledgerKey] = (this.vortexLedger[ledgerKey] ?? 0) + 1;
          const rgb = FILTER_SIEVE_COLOR[FORGE_METALS[obj.ingotMetal].solid];
          const entryAngle = Math.atan2(obj.y - cy, obj.x - cx);
          this.triggerVortexAbsorptionVisual(v, rgb, entryAngle);
          this.rigidObjects.splice(k, 1);
          this.rigidMaskDirty = true;
          continue;
        }

        const nx = dx / Math.max(0.001, dist);
        const ny = dy / Math.max(0.001, dist);
        const pull = 0.24 + (1 - Math.min(1, dist / 18)) * 0.34;
        // Suave arrastre radial + ligero giro espiral
        const tx = -ny;
        const ty = nx;
        const swirl = 0.08 * (1 - Math.min(1, dist / 18));
        obj.vx = obj.vx * 0.84 + nx * pull + tx * swirl;
        obj.vy = obj.vy * 0.84 + ny * pull + ty * swirl;
        obj.omega = obj.omega * 0.88 + 0.025;
      }

      // 3. Deflexión gravitatoria suave de partículas no permitidas en el área 30×30 (+ colas superior/inferior)
      const x0 = Math.max(0, Math.floor(minX));
      const x1 = Math.min(W - 1, Math.ceil(maxX));
      const y0 = Math.max(0, Math.floor(minY - 4));
      const y1 = Math.min(H - 1, Math.ceil(maxY + 4));

      for (let y = y0; y <= y1; y++) {
        const dy = y - cy;
        for (let x = x0; x <= x1; x++) {
          const i = y * W + x;
          const m = this.mat[i];
          if (!isLooseMat(m)) continue;
          if (this.updated[i] === this.tickStamp) continue;

          const isRising = m === GAS || m === STEAM;
          if (isRising ? y > maxY : y < minY) continue;

          const dx = x - cx;
          const r = Math.hypot(dx, dy);
          if (r > 15.8) continue;

          // Lado de desvío estable (izquierda o derecha del eje central)
          const side = dx < -0.25 ? -1 : dx > 0.25 ? 1 : (x + y + this.tickCount) & 1 ? 1 : -1;
          const stepY = isRising ? -1 : 1;
          const beforeMid = isRising ? y >= cy - 0.5 : y <= cy + 0.5;

          if (beforeMid) {
            // Mitad de entrada / ecuador: curvar suavemente hacia afuera alrededor del vórtice
            if (r < 11.4) {
              // Fuera del núcleo de 20x20: empujar hacia afuera en curva tangencial-radial
              const candidates: Array<readonly [number, number]> = [
                [x + side, y],
                [x + side, y + stepY],
                [x + side * 2, y],
                [x + side * 2, y + stepY],
                [x + side, y - stepY],
              ];
              for (const [nx, ny] of candidates) {
                if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
                const ni = ny * W + nx;
                if (this.mat[ni] === EMPTY) {
                  this.swapCells(i, ni);
                  this.vx[ni] = side * (0.95 + (1 - r / 12) * 0.65);
                  const nextVy = Math.abs(this.vy[ni]) * 0.85 + 0.14;
                  this.vy[ni] = stepY * Math.max(0.25, nextVy);
                  this.updated[ni] = this.tickStamp;
                  break;
                }
              }
            } else {
              // Zona externa de entrada: curvar velocidad lateralmente para bordear el vórtice
              const curve = Math.max(0, 1 - (r - 11.4) / 4.6);
              this.vx[i] += side * (0.14 + curve * 0.22);
              this.vy[i] += stepY * 0.06;
              const nx = x + side;
              const ny = y + stepY;
              if (nx >= 0 && nx < W && ny >= 0 && ny < H && Math.random() < 0.22 + curve * 0.45) {
                const ni = ny * W + nx;
                if (this.mat[ni] === EMPTY) {
                  this.swapCells(i, ni);
                  this.updated[ni] = this.tickStamp;
                }
              }
            }
          } else {
            // Mitad de salida: después de pasar el centro, atracción hacia el eje central X (abajo para sólidos/líquidos, arriba para gases)
            if (r < 10.6) {
              // Evitar que se quede metida dentro del disco del vórtice
              const nx = x + side;
              const ny = y + stepY;
              if (nx >= 0 && nx < W && ny >= 0 && ny < H) {
                const ni = ny * W + nx;
                if (this.mat[ni] === EMPTY) {
                  this.swapCells(i, ni);
                  this.vx[ni] = side * 0.45;
                  this.vy[ni] = stepY * Math.max(0.55, Math.abs(this.vy[ni]));
                  this.updated[ni] = this.tickStamp;
                  continue;
                }
              }
            }
            const pullAxis = Math.abs(dx);
            if (pullAxis > 0.6) {
              const inward = dx > 0 ? -1 : 1;
              const strength = Math.min(1, pullAxis / 11);
              this.vx[i] += inward * (0.16 + strength * 0.26);
              this.vy[i] = stepY * Math.max(Math.abs(this.vy[i]) + 0.04, 0.35);
              if (Math.random() < 0.25 + strength * 0.45) {
                const nx = x + inward;
                const ny = y + stepY;
                if (nx >= 0 && nx < W && ny >= 0 && ny < H) {
                  const ni = ny * W + nx;
                  if (this.mat[ni] === EMPTY) {
                    this.swapCells(i, ni);
                    this.updated[ni] = this.tickStamp;
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  private eraseTileAt(tx: number, ty: number): number {
    if (this.isProtectedBorderTile(tx, ty)) return 0;
    const key = `${tx},${ty}`;
    const chest = this.chestAt(tx, ty);
    if (chest) {
      this.detachChest(chest);
      return 1;
    }
    const vortex = this.vortexAt(tx, ty);
    if (vortex) {
      this.detachVortex(vortex);
      return 1;
    }
    const forge = this.forgeAt(tx, ty);
    if (forge) {
      this.detachForge(forge);
      this.spillForge(forge);
      return 1;
    }
    const hadHole = this.holes.delete(key);
    const hadPortal = this.removePortal(key);
    const hadHopper = this.hoppers.delete(key);
    if (hadHopper) {
      this.rebuildHopperMask();
    }
    const hadFilter = this.filters.delete(key);
    if (hadFilter) {
      this.rebuildFilterMask();
    }
    const hadGate = this.gates.delete(key);
    if (hadGate) {
      this.rebuildGateMask();
    }
    const hadReducer = this.reducers.delete(key);
    const hadPlant = this.plants.delete(key);
    this.wallTiles.delete(key);
    if (this.terrain.delete(key)) this.terrainVersion += 1;
    this.lasers.delete(key);
    this.bombs.delete(key);
    this.conveyors.delete(key);

    let removed = hadHopper || hadFilter || hadHole || hadPortal || hadGate || hadReducer || hadPlant ? 1 : 0;
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = ty + ly;
      if (gy < 0 || gy >= this.height) continue;
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = tx + lx;
        if (gx < 0 || gx >= this.width) continue;
        const i = this.idx(gx, gy);
        const m = this.mat[i];
        // Sin "Elementos" marcado, lo suelto dentro del bloque se conserva
        if (m === EMPTY || (!this.eraseTargets.elements && m !== WALL && m !== CONVEYOR)) continue;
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

  /** Indica si hay partículas de algún elemento dentro del cuadrante 5×5 */
  hasLooseParticlesInTile(left: number, top: number): boolean {
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) {
      return false;
    }
    const minY = Math.max(0, top);
    const maxY = Math.min(this.height - 1, top + TILE_SIZE - 1);
    const minX = Math.max(0, left);
    const maxX = Math.min(this.width - 1, left + TILE_SIZE - 1);
    for (let gy = minY; gy <= maxY; gy++) {
      for (let gx = minX; gx <= maxX; gx++) {
        const m = this.mat[this.idx(gx, gy)];
        if (m !== EMPTY && m !== WALL && m !== CONVEYOR) {
          return true;
        }
      }
    }
    return false;
  }

  /** Captura el estado estructural actual del cuadrante 5×5 (para deshacer y selector) */
  getFixedTileSnapshot(left: number, top: number): FixedTileSnapshot {
    const key = `${left},${top}`;
    const forge = this.forgeAt(left, top);
    if (forge) {
      return {
        kind: 'forge',
        tx: forge.tx,
        ty: forge.ty,
        dir: forge.dir,
        metal: forge.metal,
        count: forge.count,
        isOrigin: forge.tx === left && forge.ty === top,
      };
    }
    const laser = this.lasers.get(key);
    if (laser) {
      return { kind: 'laser', tx: left, ty: top, angle: laser.angle, on: laser.on };
    }
    const bomb = this.bombs.get(key);
    if (bomb) {
      return { kind: 'bomb', tx: left, ty: top, armed: bomb.armed };
    }
    const terrain = this.terrain.get(key);
    if (terrain) {
      return { kind: 'terrain', tx: left, ty: top, mat: terrain.mat, hp: terrain.hp };
    }
    if (this.wallTiles.has(key)) {
      return { kind: 'wall', tx: left, ty: top };
    }
    const conveyor = this.conveyors.get(key);
    if (conveyor) {
      return { kind: 'conveyor', tx: left, ty: top, dir: conveyor.dir };
    }
    const filter = this.filters.get(key);
    if (filter) {
      return { kind: 'filter', tx: left, ty: top, dir: filter.dir, filterMats: [...filter.filterMats] };
    }
    const hopper = this.hoppers.get(key);
    if (hopper) {
      return { kind: 'hopper', tx: left, ty: top, dir: hopper.dir, out: hopper.out, mode: hopper.mode };
    }
    const hole = this.holes.get(key);
    if (hole) {
      return { kind: 'hole', tx: left, ty: top, mat: hole.mat };
    }
    const portalFound = this.findPortal(key);
    if (portalFound) {
      const otherSide = portalFound.side === 'a' ? portalFound.pair.b : portalFound.pair.a;
      return {
        kind: 'portal',
        tx: left,
        ty: top,
        side: portalFound.side,
        partner: otherSide ? { tx: otherSide.tx, ty: otherSide.ty } : null,
      };
    }
    const gate = this.gates.get(key);
    if (gate) {
      return { kind: 'gate', tx: left, ty: top, open: gate.open };
    }
    const reducer = this.reducers.get(key);
    if (reducer) {
      return { kind: 'reducer', tx: left, ty: top, width: reducer.width, orient: reducer.orient };
    }
    const plant = this.plants.get(key);
    if (plant) {
      return {
        kind: 'plant',
        tx: left,
        ty: top,
        creative: plant.creative,
        segment: plant.segment,
        leavesSpawned: plant.leavesSpawned,
        spawnedMix: plant.spawnedMix,
      };
    }
    const sign = this.signs.get(key);
    if (sign) {
      return { kind: 'sign', tx: left, ty: top, text: sign.text, fontSize: sign.fontSize };
    }
    return { kind: 'empty', tx: left, ty: top };
  }

  private rebuildGateMask(): void {
    this.gateMask.fill(0);
    const W = this.width;
    const H = this.height;
    for (const gate of this.gates.values()) {
      const code = gate.open ? 1 : 2;
      for (let ly = 0; ly < TILE_SIZE; ly++) {
        const gy = gate.ty + ly;
        if (gy < 0 || gy >= H) continue;
        for (let lx = 0; lx < TILE_SIZE; lx++) {
          const gx = gate.tx + lx;
          if (gx < 0 || gx >= W) continue;
          this.gateMask[gy * W + gx] = code;
        }
      }
    }
  }

  private displaceLooseCellNearest(
    sx: number,
    sy: number,
    canPlaceAt: (x: number, y: number, idx: number, mat: number) => boolean,
    extraBlocked?: (x: number, y: number, idx: number) => boolean
  ): boolean {
    const W = this.width;
    const H = this.height;
    const srcIdx = sy * W + sx;
    const m = this.mat[srcIdx];
    if (!isLooseMat(m) && m !== FIRE && m !== SPARK) return false;

    const MAX_RADIUS = 8;
    const visited = new Set<number>([srcIdx]);
    const queue: number[] = [srcIdx];
    let head = 0;

    while (head < queue.length) {
      const cur = queue[head++];
      const cx = cur % W;
      const cy = (cur - cx) / W;

      for (let dir = 0; dir < 8; dir++) {
        const dx = dir === 0 ? 1 : dir === 1 ? -1 : dir === 2 || dir === 3 ? 0 : dir === 4 || dir === 6 ? 1 : -1;
        const dy = dir === 2 ? 1 : dir === 3 ? -1 : dir === 0 || dir === 1 ? 0 : dir === 4 || dir === 5 ? 1 : -1;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        if (Math.max(Math.abs(nx - sx), Math.abs(ny - sy)) > MAX_RADIUS) continue;
        const ni = ny * W + nx;
        if (visited.has(ni)) continue;

        if (this.isFixedWall(ni) || this.gateMask[ni] === 2 || this.rigidMask[ni] !== 0) continue;
        if (extraBlocked && extraBlocked(nx, ny, ni)) continue;
        const fm = this.filterMask[ni];
        if (fm !== 0 && (fm & (1 << m)) === 0) continue;
        const wall = this.hopperMask[ni];
        if (
          wall >= 5 &&
          isHopperCargo(m, hopperModeOf(wall)) &&
          !this.isHopperInwardOpen(this.hopperInward[ni], hopperModeOf(wall))
        ) {
          continue;
        }
        if (dx !== 0 && dy !== 0 && this.isDiagonalWallPinch(cur, ni, m)) continue;

        if (canPlaceAt(nx, ny, ni, m)) {
          this.moveParticle(srcIdx, ni);
          return true;
        }

        visited.add(ni);
        queue.push(ni);
      }
    }
    return false;
  }

  private displaceParticlesFromClosedGate(tx: number, ty: number): void {
    const W = this.width;
    const H = this.height;
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = ty + ly;
      if (gy < 0 || gy >= H) continue;
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = tx + lx;
        if (gx < 0 || gx >= W) continue;
        const i = gy * W + gx;
        const m = this.mat[i];
        if (!isLooseMat(m) && m !== FIRE && m !== SPARK) continue;
        const moved = this.displaceLooseCellNearest(
          gx,
          gy,
          (_x, _y, dstIdx, mat) => this.gateMask[dstIdx] !== 2 && this.canEnterEmpty(mat, dstIdx)
        );
        if (!moved) {
          this.clearCell(i);
        }
      }
    }
    if (this.rigidObjects.length > 0) {
      this.wakeRigidsInRect(tx - 1, ty - 1, tx + TILE_SIZE + 1, ty + TILE_SIZE + 1);
    }
  }

  placeGateTile(rawX: number, rawY: number, open = false): number {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return 0;
    if (this.isProtectedBorderTile(left, top)) return 0;

    const key = `${left},${top}`;
    const existing = this.gates.get(key);
    if (existing && existing.open === open) return 0;

    this.clearForegroundTilePreserveElements(left, top);
    this.gates.set(key, { tx: left, ty: top, open });
    this.rebuildGateMask();
    if (!open) {
      this.displaceParticlesFromClosedGate(left, top);
    }
    return 1;
  }

  gateAt(rawX: number, rawY: number): string | null {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    const key = `${left},${top}`;
    return this.gates.has(key) ? key : null;
  }

  toggleGate(key: string): boolean {
    const gate = this.gates.get(key);
    if (!gate) return false;
    gate.open = !gate.open;
    this.rebuildGateMask();
    if (!gate.open) {
      this.displaceParticlesFromClosedGate(gate.tx, gate.ty);
    }
    return true;
  }

  placePlantTile(
    rawX: number,
    rawY: number,
    creative = true,
    segment?: number,
    leavesSpawned?: number,
    spawnedMix?: boolean
  ): number {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return 0;
    if (this.isProtectedBorderTile(left, top)) return 0;

    const key = `${left},${top}`;
    if (this.plants.has(key)) return 0;

    this.clearForegroundTilePreserveElements(left, top);
    let seg = segment;
    if (seg === undefined || seg < 1) {
      let below = 0;
      let curY = top + TILE_SIZE;
      while (this.plants.has(`${left},${curY}`)) {
        below += 1;
        curY += TILE_SIZE;
      }
      seg = below + 1;
    }
    const leaves = leavesSpawned !== undefined ? Math.max(1, Math.min(4, Math.round(leavesSpawned))) : 1 + Math.floor(Math.random() * 4);
    const hasMix =
      spawnedMix !== undefined ? spawnedMix : this.shouldSpawnMixInGroup(left, top, seg, false);
    const nextPendingMix = this.shouldSpawnMixInGroup(left, top, seg + 1, hasMix);
    const variant = Math.floor(hash2D(left, top, this.seed + 71) * 4) & 3;
    this.plants.set(key, {
      tx: left,
      ty: top,
      creative,
      segment: seg,
      leavesSpawned: leaves,
      spawnedMix: hasMix,
      growTimer: 1.4 + Math.random() * 1.8,
      hasGrownUp: false,
      pendingLeaves: 1 + Math.floor(Math.random() * 4),
      pendingMix: nextPendingMix,
      variant,
      hp: PLANT_LIFE,
      idle: 0,
      mining: false,
      breakTimer: -1,
    });
    return 1;
  }

  private shouldSpawnMixInGroup(tx: number, ty: number, targetSeg: number, currentTileHasMix: boolean): boolean {
    const posInGroup = ((targetSeg - 1) % 5) + 1; // 1..5
    if (posInGroup === 1) {
      // Nuevo grupo de 5: elige un slot al azar entre 1 y 5
      return Math.random() * 5 < 1;
    }
    if (currentTileHasMix) return false;
    // Verifica los bloques anteriores del mismo grupo de 5 por debajo de ty
    let curY = ty + TILE_SIZE;
    let curPos = posInGroup - 2; // ya revisamos posInGroup - 1 (el bloque actual en ty)
    while (curPos >= 1) {
      const below = this.plants.get(`${tx},${curY}`);
      if (!below) break;
      if (below.spawnedMix) return false;
      curY += TILE_SIZE;
      curPos -= 1;
    }
    const remaining = 6 - posInGroup; // 4 en pos 2 ... 1 en pos 5
    return Math.random() * remaining < 1;
  }

  plantAt(rawX: number, rawY: number): string | null {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    const key = `${left},${top}`;
    return this.plants.has(key) ? key : null;
  }

  private isTileForegroundBlocked(left: number, top: number): boolean {
    const key = `${left},${top}`;
    return (
      this.wallTiles.has(key) ||
      this.terrain.has(key) ||
      this.lasers.has(key) ||
      this.bombs.has(key) ||
      this.conveyors.has(key) ||
      this.filters.has(key) ||
      this.hoppers.has(key) ||
      this.holes.has(key) ||
      this.gates.has(key) ||
      this.reducers.has(key) ||
      this.plants.has(key) ||
      Boolean(this.findPortal(key)) ||
      this.forgeAt(left, top) !== null ||
      this.chestAt(left, top) !== null ||
      this.vortexAt(left, top) !== null
    );
  }

  private consumeFreshFertilizerFromBase(baseTx: number, baseTy: number, needed: number, commit: boolean): number {
    if (needed <= 0) return 0;
    const W = this.width;
    const H = this.height;
    const visited = new Uint8Array(this.size);
    const queue: number[] = [];
    let head = 0;

    const trySeed = (sx: number, sy: number) => {
      if (sx < 0 || sx >= W || sy < 0 || sy >= H) return;
      const idx = sy * W + sx;
      if (visited[idx]) return;
      const m = this.mat[idx];
      if (m === FERTILIZER || m === DRY_FERTILIZER) {
        visited[idx] = 1;
        queue.push(idx);
      }
    };

    // Sembrar desde la base del bloque de planta (fila inferior y laterales)
    for (let lx = -1; lx <= TILE_SIZE; lx++) {
      trySeed(baseTx + lx, baseTy + TILE_SIZE);
    }
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      trySeed(baseTx - 1, baseTy + ly);
      trySeed(baseTx + TILE_SIZE, baseTy + ly);
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        trySeed(baseTx + lx, baseTy + ly);
      }
    }

    const foundFresh: number[] = [];
    while (head < queue.length && foundFresh.length < needed) {
      const idx = queue[head++];
      if (this.mat[idx] === FERTILIZER) {
        foundFresh.push(idx);
        if (foundFresh.length >= needed) break;
      }
      const cx = idx % W;
      const cy = (idx - cx) / W;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          if (nx < 0 || nx >= W) continue;
          const ni = ny * W + nx;
          if (visited[ni]) continue;
          const m = this.mat[ni];
          if (m === FERTILIZER || m === DRY_FERTILIZER) {
            visited[ni] = 1;
            queue.push(ni);
          }
        }
      }
    }

    if (commit && foundFresh.length >= needed) {
      for (let k = 0; k < needed; k++) {
        const idx = foundFresh[k];
        const fx = idx % W;
        const fy = (idx - fx) / W;
        const c = this.sampleColor(DRY_FERTILIZER, fx, fy);
        this.addCount(FERTILIZER, -1);
        this.addCount(DRY_FERTILIZER, 1);
        this.mat[idx] = DRY_FERTILIZER;
        this.colR[idx] = c.r;
        this.colG[idx] = c.g;
        this.colB[idx] = c.b;
        this.updated[idx] = this.tickStamp;
      }
    }
    return foundFresh.length;
  }

  private destroyConnectedDryFertilizer(baseTx: number, baseTy: number): void {
    const W = this.width;
    const H = this.height;
    const visited = new Uint8Array(this.size);
    const queue: number[] = [];
    let head = 0;

    const trySeed = (sx: number, sy: number) => {
      if (sx < 0 || sx >= W || sy < 0 || sy >= H) return;
      const idx = sy * W + sx;
      if (visited[idx]) return;
      if (this.mat[idx] === DRY_FERTILIZER) {
        visited[idx] = 1;
        queue.push(idx);
      }
    };

    for (let lx = -1; lx <= TILE_SIZE; lx++) {
      trySeed(baseTx + lx, baseTy + TILE_SIZE);
    }
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      trySeed(baseTx - 1, baseTy + ly);
      trySeed(baseTx + TILE_SIZE, baseTy + ly);
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        trySeed(baseTx + lx, baseTy + ly);
      }
    }

    while (head < queue.length) {
      const idx = queue[head++];
      const cx = idx % W;
      const cy = (idx - cx) / W;
      this.clearCell(idx);
      if (Math.random() < 0.25 && this.debris.length < 320) {
        this.debris.push({
          x: cx + 0.5,
          y: cy + 0.5,
          vx: (Math.random() - 0.5) * 24,
          vy: -6 - Math.random() * 14,
          life: 0.2 + Math.random() * 0.25,
          rgb: [152, 128, 96],
        });
      }
      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          if (nx < 0 || nx >= W) continue;
          const ni = ny * W + nx;
          if (!visited[ni] && this.mat[ni] === DRY_FERTILIZER) {
            visited[ni] = 1;
            queue.push(ni);
          }
        }
      }
    }
  }

  private spawnPlantDrop(tx: number, ty: number, mat: PaintableMat, count: number): void {
    const W = this.width;
    const H = this.height;
    const cells: Array<[number, number]> = [];
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = ty + ly;
      if (gy < 0 || gy >= H) continue;
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = tx + lx;
        if (gx < 0 || gx >= W) continue;
        if (this.mat[gy * W + gx] === EMPTY) cells.push([gx, gy]);
      }
    }
    for (let i = cells.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = cells[i];
      cells[i] = cells[j];
      cells[j] = tmp;
    }
    let spawned = 0;
    for (let k = 0; k < cells.length && spawned < count; k++) {
      const [px, py] = cells[k];
      if (this.paintMaterialSquare(mat, px, py, 1) > 0) spawned += 1;
    }
  }

  private findPlantColumnBase(tx: number, ty: number): { tx: number; ty: number } {
    let curY = ty;
    while (this.plants.has(`${tx},${curY + TILE_SIZE}`)) {
      curY += TILE_SIZE;
    }
    return { tx, ty: curY };
  }

  private triggerPlantCascade(hitKey: string): void {
    const hit = this.plants.get(hitKey);
    if (!hit) return;
    const { tx, ty } = hit;
    const col: PlantTile[] = [hit];
    let curY = ty + TILE_SIZE;
    while (this.plants.has(`${tx},${curY}`)) {
      col.push(this.plants.get(`${tx},${curY}`)!);
      curY += TILE_SIZE;
    }
    curY = ty - TILE_SIZE;
    while (this.plants.has(`${tx},${curY}`)) {
      col.push(this.plants.get(`${tx},${curY}`)!);
      curY -= TILE_SIZE;
    }
    for (const tile of col) {
      const dist = Math.abs(tile.ty - ty) / TILE_SIZE;
      if (dist === 0) {
        this.breakPlantTile(`${tile.tx},${tile.ty}`, tile);
      } else {
        const delay = dist * PLANT_CASCADE_STEP;
        if (tile.breakTimer < 0 || delay < tile.breakTimer) {
          tile.breakTimer = delay;
        }
      }
    }
  }

  private breakPlantTile(key: string, tile: PlantTile): void {
    this.plants.delete(key);
    this.spawnPlantDrop(tile.tx, tile.ty, LEAVES, tile.leavesSpawned);
    if (tile.spawnedMix) {
      this.spawnPlantDrop(tile.tx, tile.ty, MIX, 1);
    }
    for (let n = 0; n < 8; n++) {
      this.debris.push({
        x: tile.tx + Math.random() * TILE_SIZE,
        y: tile.ty + Math.random() * TILE_SIZE,
        vx: (Math.random() - 0.5) * 30,
        vy: -8 - Math.random() * 18,
        life: 0.25 + Math.random() * 0.35,
        rgb: tile.spawnedMix && n < 2 ? [232, 114, 240] : [68, 168, 70],
      });
    }
    // Cuando ya no queda ningún bloque de planta sobre la base, destruir el abono seco conectado
    const belowKey = `${tile.tx},${tile.ty + TILE_SIZE}`;
    const aboveKey = `${tile.tx},${tile.ty - TILE_SIZE}`;
    if (!this.plants.has(belowKey) && !this.plants.has(aboveKey)) {
      this.destroyConnectedDryFertilizer(tile.tx, tile.ty);
    } else if (!this.plants.has(belowKey)) {
      // Si todavía queda columna arriba pero éste era la base, esperar a que termine la cascada
      // (al caer el último bloque superior, belowKey tampoco existirá y lo limpiará).
      const baseAbove = this.plants.get(aboveKey);
      if (baseAbove && baseAbove.breakTimer < 0) {
        this.destroyConnectedDryFertilizer(tile.tx, tile.ty);
      }
    }
  }

  private stepPlants(dt: number): void {
    if (this.plants.size === 0) return;
    const toBreak: Array<[string, PlantTile]> = [];
    for (const [key, plant] of this.plants) {
      if (plant.breakTimer >= 0) {
        plant.breakTimer -= dt;
        if (plant.breakTimer <= 0) {
          toBreak.push([key, plant]);
        }
        continue;
      }
      if (plant.creative || plant.hasGrownUp) continue;
      plant.growTimer -= dt;
      if (plant.growTimer > 0) continue;

      const ux = plant.tx;
      const uy = plant.ty - TILE_SIZE;
      if (uy < 0 || this.isTileForegroundBlocked(ux, uy)) {
        plant.growTimer = 0.5;
        continue;
      }
      // Comprobar que en el cuadrante superior hay aire suficiente
      let emptyCells = 0;
      for (let ly = 0; ly < TILE_SIZE; ly++) {
        const gy = uy + ly;
        if (gy < 0 || gy >= this.height) continue;
        for (let lx = 0; lx < TILE_SIZE; lx++) {
          const gx = ux + lx;
          if (gx < 0 || gx >= this.width) continue;
          if (this.mat[gy * this.width + gx] === EMPTY) emptyCells += 1;
        }
      }
      if (emptyCells < 13) {
        plant.growTimer = 0.4;
        continue;
      }

      const nextSeg = plant.segment + 1;
      const leafCount = plant.pendingLeaves;
      const needsMix = plant.pendingMix;
      const cost = leafCount + (needsMix ? 3 : 0);
      const base = this.findPlantColumnBase(plant.tx, plant.ty);
      const available = this.consumeFreshFertilizerFromBase(base.tx, base.ty, cost, false);
      if (available < cost) {
        // Sin abono fresco suficiente: pausa el crecimiento hasta recibir más abono
        plant.growTimer = 0.45;
        continue;
      }
      this.consumeFreshFertilizerFromBase(base.tx, base.ty, cost, true);
      plant.hasGrownUp = true;
      this.placePlantTile(ux, uy, false, nextSeg, leafCount, needsMix);
      this.spawnPlantDrop(ux, uy, LEAVES, leafCount);
      if (needsMix) {
        this.spawnPlantDrop(ux, uy, MIX, 1);
      }
    }
    for (const [key, plant] of toBreak) {
      if (this.plants.has(key)) this.breakPlantTile(key, plant);
    }
  }

  private reactCompostToFertilizer(x: number, y: number, i: number): boolean {
    const W = this.width;
    const H = this.height;
    let mudIdx = -1;
    if (y + 1 < H && this.mat[(y + 1) * W + x] === MUD) mudIdx = (y + 1) * W + x;
    else if (y > 0 && this.mat[(y - 1) * W + x] === MUD) mudIdx = (y - 1) * W + x;
    else if (x > 0 && this.mat[y * W + (x - 1)] === MUD) mudIdx = y * W + (x - 1);
    else if (x + 1 < W && this.mat[y * W + (x + 1)] === MUD) mudIdx = y * W + (x + 1);
    if (mudIdx === -1) return false;

    this.clearCell(mudIdx);
    this.updated[mudIdx] = this.tickStamp;

    const c = this.sampleColor(FERTILIZER, x, y);
    this.addCount(COMPOST, -1);
    this.addCount(FERTILIZER, 1);
    this.mat[i] = FERTILIZER;
    this.colR[i] = c.r;
    this.colG[i] = c.g;
    this.colB[i] = c.b;
    this.vx[i] = 0;
    this.vy[i] = 0.15;
    this.remX[i] = 0;
    this.remY[i] = 0;
    this.fireLife[i] = 0;
    this.sproutTimer[i] = 0;
    this.updated[i] = this.tickStamp;
    this.markRecipeTriggered('compost-mud');
    return true;
  }

  private trySproutMixOnFertilizer(cx: number, cy: number, ci: number): boolean {
    const W = this.width;
    const H = this.height;
    const touchesFresh =
      (cy + 1 < H && this.mat[(cy + 1) * W + cx] === FERTILIZER) ||
      (cy > 0 && this.mat[(cy - 1) * W + cx] === FERTILIZER) ||
      (cx > 0 && this.mat[cy * W + (cx - 1)] === FERTILIZER) ||
      (cx + 1 < W && this.mat[cy * W + (cx + 1)] === FERTILIZER);
    if (!touchesFresh) {
      this.sproutTimer[ci] = 0;
      return false;
    }
    if (this.sproutTimer[ci] === 0) {
      this.sproutTimer[ci] =
        PLANT_SPROUT_MIN_TICKS +
        Math.floor(Math.random() * (PLANT_SPROUT_MAX_TICKS - PLANT_SPROUT_MIN_TICKS + 1));
      return false;
    }
    if (this.sproutTimer[ci] > 1) {
      this.sproutTimer[ci] -= 1;
      return false;
    }
    const { left, top } = SandEngine.getTileOrigin(cx, cy, H);
    let targetLeft = left;
    let targetTop = top;
    if (this.isTileForegroundBlocked(targetLeft, targetTop)) {
      if (targetTop - TILE_SIZE >= 0 && !this.isTileForegroundBlocked(targetLeft, targetTop - TILE_SIZE)) {
        targetTop -= TILE_SIZE;
      } else {
        return false;
      }
    }
    // Consume la partícula de mix al brotar
    this.clearCell(ci);
    const leafCount = 1 + Math.floor(Math.random() * 4);
    const consumed = this.consumeFreshFertilizerFromBase(targetLeft, targetTop, leafCount, false);
    const actualLeaves = Math.min(leafCount, consumed);
    if (actualLeaves > 0) {
      this.consumeFreshFertilizerFromBase(targetLeft, targetTop, actualLeaves, true);
    }
    this.placePlantTile(targetLeft, targetTop, false, 1, actualLeaves, false);
    if (actualLeaves > 0) {
      this.spawnPlantDrop(targetLeft, targetTop, LEAVES, actualLeaves);
    }
    this.markRecipeTriggered('fertilizer-mix');
    return true;
  }

  static isReducerWallPixel(
    lx: number,
    ly: number,
    width: ReducerWidth,
    orient: ReducerOrientation = 'vertical'
  ): boolean {
    const pos = orient === 'vertical' ? lx : ly;
    if (width === 1) {
      return pos === 0 || pos === 1 || pos === 3 || pos === 4;
    }
    if (width === 2) {
      return pos === 0 || pos === 1 || pos === 4;
    }
    if (width === 3) {
      return pos === 0 || pos === 4;
    }
    return pos === 4;
  }

  placeReducerTile(
    rawX: number,
    rawY: number,
    width: ReducerWidth = 1,
    orient: ReducerOrientation = 'vertical'
  ): number {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) return 0;
    if (this.isProtectedBorderTile(left, top)) return 0;

    const key = `${left},${top}`;
    const existing = this.reducers.get(key);
    if (existing && existing.width === width && existing.orient === orient) return 0;

    this.clearForegroundTilePreserveElements(left, top);
    this.reducers.set(key, { tx: left, ty: top, width, orient });

    const W = this.width;
    const H = this.height;
    const wallCells: Array<{ lx: number; ly: number; gx: number; gy: number }> = [];
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = top + ly;
      if (gy < 0 || gy >= H) continue;
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = left + lx;
        if (gx < 0 || gx >= W) continue;
        if (SandEngine.isReducerWallPixel(lx, ly, width, orient)) {
          wallCells.push({ lx, ly, gx, gy });
        }
      }
    }

    const plannedWallIdx = new Set<number>(wallCells.map((c) => c.gy * W + c.gx));
    for (const c of wallCells) {
      const i = c.gy * W + c.gx;
      const m = this.mat[i];
      if (isLooseMat(m) || m === FIRE || m === SPARK) {
        const moved = this.displaceLooseCellNearest(
          c.gx,
          c.gy,
          (_nx, _ny, dstIdx, mat) => !plannedWallIdx.has(dstIdx) && this.canEnterEmpty(mat, dstIdx),
          (_nx, _ny, dstIdx) => plannedWallIdx.has(dstIdx)
        );
        if (!moved) {
          this.clearCell(i);
        }
      }
    }

    for (const c of wallCells) {
      const i = c.gy * W + c.gx;
      const isBevel = c.lx === 0 || c.ly === 0;
      const isEnd =
        orient === 'vertical'
          ? c.ly === 0 || c.ly === TILE_SIZE - 1
          : c.lx === 0 || c.lx === TILE_SIZE - 1;
      const jitter = Math.round((hash2D(c.gx, c.gy, this.seed + 59) - 0.5) * 10);
      this.mat[i] = WALL;
      if (isEnd) {
        this.colR[i] = clampByte((isBevel ? 244 : 212) + jitter);
        this.colG[i] = clampByte((isBevel ? 198 : 158) + jitter);
        this.colB[i] = clampByte((isBevel ? 76 : 46) + jitter);
      } else {
        this.colR[i] = clampByte((isBevel ? 114 : 74) + jitter);
        this.colG[i] = clampByte((isBevel ? 168 : 118) + jitter);
        this.colB[i] = clampByte((isBevel ? 198 : 144) + jitter);
      }
      this.vx[i] = 0;
      this.vy[i] = 0;
      this.remX[i] = 0;
      this.remY[i] = 0;
    }

    if (this.rigidObjects.length > 0) {
      this.wakeRigidsInRect(left - 1, top - 1, left + TILE_SIZE + 1, top + TILE_SIZE + 1);
    }
    return 1;
  }

  reducerAt(rawX: number, rawY: number): string | null {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    const key = `${left},${top}`;
    return this.reducers.has(key) ? key : null;
  }

  setReducerOrientation(rawX: number, rawY: number, orient: ReducerOrientation): boolean {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    const reducer = this.reducers.get(`${left},${top}`);
    if (!reducer || reducer.orient === orient) return false;
    this.placeReducerTile(reducer.tx, reducer.ty, reducer.width, orient);
    return true;
  }

  cycleReducerWidth(key: string): ReducerWidth | null {
    const reducer = this.reducers.get(key);
    if (!reducer) return null;
    const nextWidth = (((reducer.width % 4) + 1) as ReducerWidth);
    this.placeReducerTile(reducer.tx, reducer.ty, nextWidth, reducer.orient);
    return nextWidth;
  }

  private clampSignSize(size: number | undefined): number {
    if (size === undefined || !Number.isFinite(size)) return DEFAULT_SIGN_FONT_SIZE;
    return Math.max(MIN_SIGN_FONT_SIZE, Math.min(MAX_SIGN_FONT_SIZE, Math.round(size * 10) / 10));
  }

  signAt(rawX: number, rawY: number): { key: string; tx: number; ty: number; text: string; fontSize: number } | null {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    const key = `${left},${top}`;
    const s = this.signs.get(key);
    return s ? { key, tx: s.tx, ty: s.ty, text: s.text, fontSize: s.fontSize } : null;
  }

  private getSignClusterKeys(startKey: string): string[] {
    if (!this.signs.has(startKey)) return [];
    const visited = new Set<string>([startKey]);
    const queue = [startKey];
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      const tile = this.signs.get(cur);
      if (!tile) continue;
      for (const [nx, ny] of [
        [tile.tx, tile.ty - TILE_SIZE],
        [tile.tx - TILE_SIZE, tile.ty],
        [tile.tx + TILE_SIZE, tile.ty],
        [tile.tx, tile.ty + TILE_SIZE],
      ]) {
        const nk = `${nx},${ny}`;
        if (!visited.has(nk) && this.signs.has(nk)) {
          visited.add(nk);
          queue.push(nk);
        }
      }
    }
    return queue;
  }

  /** Coloca un cuadrante de Cartel en la capa de fondo sin alterar bloques ni partículas */
  placeSignTile(rawX: number, rawY: number, textOverride?: string, fontSizeOverride?: number): boolean {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) {
      return false;
    }
    const key = `${left},${top}`;
    if (textOverride !== undefined) {
      const nextSize = this.clampSignSize(fontSizeOverride);
      const prev = this.signs.get(key);
      if (prev && prev.text === textOverride && prev.fontSize === nextSize) return false;
      this.signs.set(key, { tx: left, ty: top, text: textOverride, fontSize: nextSize });
      this.signVersion += 1;
      return true;
    }
    if (this.signs.has(key)) return false;

    // Al unir carteles se conserva un texto no vacío y su tamaño (priorizando el grupo vecino más grande)
    let chosenText = '';
    let chosenSize = DEFAULT_SIGN_FONT_SIZE;
    let bestTextSize = -1;
    let bestAnySize = -1;
    for (const [nx, ny] of [
      [left, top - TILE_SIZE],
      [left - TILE_SIZE, top],
      [left + TILE_SIZE, top],
      [left, top + TILE_SIZE],
    ]) {
      const nk = `${nx},${ny}`;
      const neighbor = this.signs.get(nk);
      if (!neighbor) continue;
      const clusterSize = this.getSignClusterKeys(nk).length;
      if (neighbor.text.length > 0 && clusterSize > bestTextSize) {
        bestTextSize = clusterSize;
        chosenText = neighbor.text;
        chosenSize = neighbor.fontSize;
      } else if (bestTextSize < 0 && clusterSize > bestAnySize) {
        bestAnySize = clusterSize;
        chosenSize = neighbor.fontSize;
      }
    }

    this.signs.set(key, { tx: left, ty: top, text: chosenText, fontSize: chosenSize });
    for (const ck of this.getSignClusterKeys(key)) {
      const tile = this.signs.get(ck);
      if (tile) {
        tile.text = chosenText;
        tile.fontSize = chosenSize;
      }
    }
    this.signVersion += 1;
    return true;
  }

  setSignClusterText(rawX: number, rawY: number, text: string, fontSize?: number): boolean {
    const { left, top } = SandEngine.getTileOrigin(rawX, rawY, this.height);
    const key = `${left},${top}`;
    if (!this.signs.has(key)) return false;
    const clamped = fontSize !== undefined ? this.clampSignSize(fontSize) : undefined;
    for (const ck of this.getSignClusterKeys(key)) {
      const tile = this.signs.get(ck);
      if (tile) {
        tile.text = text;
        if (clamped !== undefined) tile.fontSize = clamped;
      }
    }
    this.signVersion += 1;
    return true;
  }

  getSignVersion(): number {
    this.ensureSignBuffer();
    return this.signVersion;
  }

  getDefaultSignOverlays(): ReadonlyArray<DefaultSignOverlay> {
    this.ensureSignBuffer();
    return this.defaultSignOverlays;
  }

  hasDefaultFontSigns(): boolean {
    this.ensureSignBuffer();
    return this.defaultSignOverlays.length > 0;
  }

  eraseSignTile(tx: number, ty: number): boolean {
    const deleted = this.signs.delete(`${tx},${ty}`);
    if (deleted) this.signVersion += 1;
    return deleted;
  }

  private clearForegroundTilePreserveElements(tx: number, ty: number): boolean {
    const key = `${tx},${ty}`;
    const hadHole = this.holes.delete(key);
    if (hadHole) {
      this.rebuildSinkMask();
    }
    const hadPortal = this.removePortal(key);
    const hadHopper = this.hoppers.delete(key);
    if (hadHopper) {
      this.rebuildHopperMask();
    }
    const hadFilter = this.filters.delete(key);
    if (hadFilter) {
      this.rebuildFilterMask();
    }
    const hadGate = this.gates.delete(key);
    if (hadGate) {
      this.rebuildGateMask();
    }
    const hadReducer = this.reducers.delete(key);
    const hadPlant = this.plants.delete(key);
    const hadWall = this.wallTiles.delete(key);
    const hadTerrain = this.terrain.delete(key);
    if (hadTerrain) this.terrainVersion += 1;
    const hadLaser = this.lasers.delete(key);
    const hadBomb = this.bombs.delete(key);
    const hadConveyor = this.conveyors.delete(key);

    let clearedMat = false;
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      const gy = ty + ly;
      if (gy < 0 || gy >= this.height) continue;
      for (let lx = 0; lx < TILE_SIZE; lx++) {
        const gx = tx + lx;
        if (gx < 0 || gx >= this.width) continue;
        const i = this.idx(gx, gy);
        const m = this.mat[i];
        if (m === WALL || m === CONVEYOR) {
          this.mat[i] = EMPTY;
          this.vx[i] = 0;
          this.vy[i] = 0;
          this.remX[i] = 0;
          this.remY[i] = 0;
          clearedMat = true;
        }
      }
    }
    return hadHole || hadPortal || hadHopper || hadFilter || hadGate || hadReducer || hadPlant || hadWall || hadTerrain || hadLaser || hadBomb || hadConveyor || clearedMat;
  }

  /** Elimina cualquier muro del cuadrante 5×5 conservando las partículas sueltas; si solo había cartel en el fondo, lo borra */
  clearFixedTilePreserveElements(tx: number, ty: number): void {
    const hadForeground = this.clearForegroundTilePreserveElements(tx, ty);
    if (!hadForeground) {
      this.eraseSignTile(tx, ty);
    }
  }

  /** Restaura el estado estructural guardado de un cuadrante 5×5 */
  restoreFixedTileSnapshot(snap: FixedTileSnapshot): void {
    if (snap.tx + TILE_SIZE <= 0 || snap.tx >= this.width || snap.ty + TILE_SIZE <= 0 || snap.ty >= this.height) {
      return;
    }
    if (snap.kind === 'empty') {
      this.clearFixedTilePreserveElements(snap.tx, snap.ty);
      return;
    }
    if (snap.kind === 'sign') {
      this.clearForegroundTilePreserveElements(snap.tx, snap.ty);
      this.placeSignTile(snap.tx, snap.ty, snap.text, snap.fontSize);
      return;
    }
    if (snap.kind === 'wall') {
      this.placeWallTile(snap.tx, snap.ty);
      return;
    }
    if (snap.kind === 'terrain') {
      this.clearForegroundTilePreserveElements(snap.tx, snap.ty);
      this.placeTerrainTile(snap.tx, snap.ty, snap.mat);
      const t = this.terrain.get(`${snap.tx},${snap.ty}`);
      if (t) t.hp = Math.min(TERRAIN_LIFE[snap.mat], Math.max(0.1, snap.hp));
      return;
    }
    if (snap.kind === 'laser') {
      this.clearForegroundTilePreserveElements(snap.tx, snap.ty);
      this.placeLaserTile(snap.tx, snap.ty);
      const l = this.lasers.get(`${snap.tx},${snap.ty}`);
      if (l) {
        l.angle = snap.angle;
        l.on = snap.on && !this.isLaserBlocked(l);
      }
      return;
    }
    if (snap.kind === 'bomb') {
      this.clearForegroundTilePreserveElements(snap.tx, snap.ty);
      this.placeBombTile(snap.tx, snap.ty);
      const b = this.bombs.get(`${snap.tx},${snap.ty}`);
      if (b) b.armed = snap.armed;
      return;
    }
    if (snap.kind === 'conveyor') {
      this.placeConveyorTile(snap.tx, snap.ty, snap.dir);
      return;
    }
    if (snap.kind === 'filter') {
      this.placeFilterTile(snap.tx, snap.ty, snap.dir, snap.filterMats);
      return;
    }
    if (snap.kind === 'hopper') {
      this.placeHopperTile(snap.tx, snap.ty, snap.dir, snap.mode);
      const h = this.hoppers.get(`${snap.tx},${snap.ty}`);
      if (h) {
        h.out = snap.out;
        this.rebuildHopperMask();
      }
      return;
    }
    if (snap.kind === 'hole') {
      this.clearForegroundTilePreserveElements(snap.tx, snap.ty);
      this.placeHoleTile(snap.tx, snap.ty, snap.mat);
      return;
    }
    if (snap.kind === 'portal') {
      const key = `${snap.tx},${snap.ty}`;
      if (this.findPortal(key)) return;
      this.clearForegroundTilePreserveElements(snap.tx, snap.ty);
      const tile = { tx: snap.tx, ty: snap.ty };
      const otherSide: 'a' | 'b' = snap.side === 'a' ? 'b' : 'a';
      let targetPair: PortalPair | undefined;
      if (snap.partner) {
        targetPair = this.portals.find(
          (p) =>
            p[snap.side] === null &&
            p[otherSide]?.tx === snap.partner!.tx &&
            p[otherSide]?.ty === snap.partner!.ty
        );
      }
      if (!targetPair) {
        targetPair = this.portals.find((p) => p[snap.side] === null);
      }
      if (targetPair) {
        targetPair[snap.side] = tile;
      } else if (snap.side === 'a') {
        this.portals.push({ a: tile, b: null });
      } else {
        this.portals.push({ a: null, b: tile });
      }
      this.rebuildPortalMask();
      return;
    }
    if (snap.kind === 'forge') {
      if (!snap.isOrigin) return;
      if (this.placeForge(snap.tx, snap.ty, snap.dir, snap.metal)) {
        const f = this.forges.get(`${snap.tx},${snap.ty}`);
        if (f) f.count = Math.min(snap.count, INGOT_AREA);
      }
      return;
    }
    if (snap.kind === 'gate') {
      this.placeGateTile(snap.tx, snap.ty, snap.open);
      return;
    }
    if (snap.kind === 'reducer') {
      this.placeReducerTile(snap.tx, snap.ty, snap.width, snap.orient);
      return;
    }
    if (snap.kind === 'plant') {
      this.placePlantTile(snap.tx, snap.ty, snap.creative, snap.segment, snap.leavesSpawned, snap.spawnedMix);
    }
  }

  /** Exporta el estado actual en cuadrantes 5×5 (incluye partículas sueltas si existen) */
  private encodeChest(chest: ChestTile): EncodedChest {
    const bufferCounts: LooseCount[] = [];
    for (const [el, cnt] of Object.entries(chest.bufferCounts) as Array<[FilterElement, number]>) {
      if (cnt && cnt > 0) bufferCounts.push({ mat: FILTER_ELEMENT_MAT_MAP[el], count: cnt });
    }
    let world: LevelData | null = null;
    if (chest.world) {
      const temp = new SandEngine(chest.world.width, chest.world.height);
      temp.restoreWorldSnapshot(chest.world);
      world = temp.exportLevelData();
    }
    return {
      kind: 'chest',
      name: chest.name,
      outputMat: chest.outputMat ? FILTER_ELEMENT_MAT_MAP[chest.outputMat] : null,
      bufferCounts,
      world,
      locked: Boolean(chest.locked),
      unlockMat: chest.unlockMat ? FILTER_ELEMENT_MAT_MAP[chest.unlockMat] : null,
      unlockCount: chest.unlockCount ?? 0,
    };
  }

  private applyChestData(chest: ChestTile, f: EncodedChest): void {
    chest.locked = Boolean(f.locked);
    chest.unlockMat = f.unlockMat != null ? (MAT_TO_FILTER_ELEMENT_MAP[f.unlockMat] ?? null) : null;
    chest.unlockCount = f.unlockCount && f.unlockCount > 0 ? f.unlockCount : 1000;
    const counts: Partial<Record<FilterElement, number>> = {};
    for (const item of f.bufferCounts) {
      const el = MAT_TO_FILTER_ELEMENT_MAP[item.mat];
      if (el && item.count > 0) counts[el] = (counts[el] ?? 0) + item.count;
    }
    chest.bufferCounts = counts;
    if (f.world) {
      const ww = Math.max(TILE_SIZE * 4, f.world.cols * TILE_SIZE);
      const wh = Math.max(TILE_SIZE * 4, f.world.rows * TILE_SIZE);
      const temp = new SandEngine(ww, wh);
      temp.protectedBorder = true;
      temp.importLevelData(f.world);
      temp.ensureOuterObsidianRing();
      chest.world = temp.captureWorldSnapshot();
    }
  }

  /** Cofres guardados (fuera del mundo) a partir de una partida */
  decodeSavedChests(data: LevelData): ChestTile[] {
    return (data.savedChests ?? []).map((f, i) => {
      const chest: ChestTile = {
        id: `chest_saved_${i}_${Date.now().toString(36)}`,
        tx: 0,
        ty: 0,
        name: f.name,
        outputMat: f.outputMat !== null ? (MAT_TO_FILTER_ELEMENT_MAP[f.outputMat] ?? null) : null,
        bufferCounts: {},
        world: null,
      };
      this.applyChestData(chest, f);
      return chest;
    });
  }

  /** Partida completa desde el nivel principal, aunque se esté dentro de un cofre */
  exportGameData(
    stack: Array<{ chestKey: string; parentSnapshot: ChestWorldSnapshot }>,
    savedChests: ChestTile[],
  ): LevelData {
    let data: LevelData;
    if (stack.length === 0) {
      data = this.exportLevelData();
    } else {
      let child = this.captureWorldSnapshot();
      let counts = this.countParticlesInBuffer();
      const temp = new SandEngine(this.width, this.height);
      for (let i = stack.length - 1; i >= 0; i--) {
        temp.restoreWorldSnapshot(stack[i].parentSnapshot);
        const chest = temp.getChestByKey(stack[i].chestKey);
        if (chest) {
          chest.world = child;
          chest.bufferCounts = counts;
        }
        counts = temp.countParticlesInBuffer();
        child = temp.captureWorldSnapshot();
      }
      temp.vortexLedger = this.vortexLedger;
      temp.vortexInventory = this.vortexInventory;
      data = temp.exportLevelData();
      // La mano (o el slime) lleva lo que tiene ahora
      const held = this.exportLevelData();
      data.heldGrains = held.heldGrains;
      data.heldObjects = held.heldObjects;
    }
    data.drillLevel = this.drillLevel;
    data.laserLevel = this.laserLevel;
    data.savedChests = savedChests.map((c) => this.encodeChest(c));
    return data;
  }

  private exportTileStates(): TileState[] {
    const states: TileState[] = [];
    const add = (kind: TileState[0], tile: { tx: number; ty: number }, patch: object) =>
      states.push([kind, tile.tx, this.height - tile.ty, patch]);
    for (const t of this.terrain.values()) {
      if (t.hp < TERRAIN_LIFE[t.mat]) add('terrain', t, { hp: t.hp });
    }
    for (const p of this.plants.values()) {
      const { hp, growTimer, hasGrownUp, pendingLeaves, pendingMix, variant } = p;
      add('plant', p, { hp, growTimer, hasGrownUp, pendingLeaves, pendingMix, variant });
    }
    for (const h of this.hoppers.values()) {
      if (h.sieve) add('hopper', h, { sieve: h.sieve });
    }
    for (const b of this.bombs.values()) {
      if (b.armed) add('bomb', b, { armed: true, timer: b.timer, fuse: b.fuse, fast: b.fast });
    }
    return states;
  }

  exportLevelData(): LevelData {
    const cols = Math.ceil(this.width / TILE_SIZE);
    const rows = Math.ceil(this.height / TILE_SIZE);
    const portalIds = new Map<string, { side: 'a' | 'b'; pairId: number }>();
    this.portals.forEach((pair, idx) => {
      const pairId = idx + 1;
      if (pair.a) portalIds.set(`${pair.a.tx},${pair.a.ty}`, { side: 'a', pairId });
      if (pair.b) portalIds.set(`${pair.b.tx},${pair.b.ty}`, { side: 'b', pairId });
    });

    const tiles: EncodedTile[] = [];
    for (let rowFromBottom = 0; rowFromBottom < rows; rowFromBottom++) {
      const top = this.height - (rowFromBottom + 1) * TILE_SIZE;
      for (let col = 0; col < cols; col++) {
        const left = col * TILE_SIZE;
        const key = `${left},${top}`;

        let fixed: EncodedFixedTile | undefined;
        const laser = this.lasers.get(key);
        const bomb = this.bombs.get(key);
        const chest = this.chestAt(left, top);
        const vortex = this.vortexAt(left, top);
        const forge = this.forgeAt(left, top);
        if (vortex) {
          fixed = vortex.tx === left && vortex.ty === top ? { kind: 'vortex' } : { kind: 'occupied' };
        } else if (chest) {
          if (chest.tx === left && chest.ty === top) {
            fixed = this.encodeChest(chest);
          } else {
            fixed = { kind: 'occupied' };
          }
        } else if (forge) {
          // Los objetos de varios cuadrantes se describen en el inferior izquierdo
          fixed =
            forge.tx === left && forge.ty === top
              ? { kind: 'forge', dir: forge.dir, mat: FORGE_METALS[forge.metal].molten, count: forge.count }
              : { kind: 'occupied' };
        } else if (laser) {
          fixed = {
            kind: 'laser',
            on: laser.on,
            angleDeg: (laser.angle * 180) / Math.PI,
          };
        } else if (bomb) {
          fixed = { kind: 'bomb' };
        } else {
          const terrain = this.terrain.get(key);
          if (terrain) {
            fixed = { kind: 'terrain', mat: terrain.mat };
          } else if (this.wallTiles.has(key)) {
            fixed = { kind: 'wall' };
          } else {
            const conveyor = this.conveyors.get(key);
            if (conveyor) {
              fixed = { kind: 'conveyor', dir: conveyor.dir, filterMats: [] };
            } else {
              const filter = this.filters.get(key);
              if (filter) {
                fixed = {
                  kind: 'conveyor',
                  dir: filter.dir,
                  filterMats: [...filter.filterMats],
                };
              } else {
                const hopper = this.hoppers.get(key);
                if (hopper) {
                  fixed = {
                    kind: 'hopper',
                    mode: hopper.mode,
                    dir: hopper.dir,
                    out: hopper.out,
                  };
                } else {
                  const hole = this.holes.get(key);
                  if (hole) {
                    fixed = { kind: 'hole', mat: hole.mat };
                  } else {
                    const pInfo = portalIds.get(key);
                    if (pInfo) {
                      fixed = { kind: 'portal', side: pInfo.side, pairId: pInfo.pairId };
                    } else {
                      const gate = this.gates.get(key);
                      if (gate) {
                        fixed = { kind: 'gate', open: gate.open };
                      } else {
                        const reducer = this.reducers.get(key);
                        if (reducer) {
                          fixed = { kind: 'reducer', width: reducer.width, orient: reducer.orient };
                        } else {
                          const plant = this.plants.get(key);
                          if (plant) {
                            fixed = {
                              kind: 'plant',
                              creative: plant.creative,
                              segment: plant.segment,
                              leavesSpawned: plant.leavesSpawned,
                              spawnedMix: plant.spawnedMix,
                            };
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }

        // Contar partículas sueltas dentro del cuadrante 5×5
        const isSolidFixed =
          fixed?.kind === 'wall' ||
          fixed?.kind === 'terrain' ||
          fixed?.kind === 'laser' ||
          fixed?.kind === 'bomb' ||
          (fixed?.kind === 'gate' && !fixed.open) ||
          !!chest ||
          !!forge;
        let fullMat: PaintableMat | undefined;
        let loose: LooseCount[] | undefined;

        if (!isSolidFixed) {
          const minY = Math.max(0, top);
          const maxY = Math.min(this.height - 1, top + TILE_SIZE - 1);
          const minX = Math.max(0, left);
          const maxX = Math.min(this.width - 1, left + TILE_SIZE - 1);
          const counts = new Map<PaintableMat, number>();
          let totalCells = 0;

          for (let gy = minY; gy <= maxY; gy++) {
            for (let gx = minX; gx <= maxX; gx++) {
              totalCells++;
              const m = this.mat[this.idx(gx, gy)];
              if (isLooseMat(m)) {
                counts.set(m, (counts.get(m) ?? 0) + 1);
              }
            }
          }

          if (counts.size === 1 && totalCells > 0) {
            const [[onlyMat, onlyCount]] = counts.entries();
            if (onlyCount >= totalCells) {
              fullMat = onlyMat;
            } else {
              loose = [{ mat: onlyMat, count: onlyCount }];
            }
          } else if (counts.size > 0) {
            loose = Array.from(counts.entries()).map(([mat, count]) => ({ mat, count }));
          }
        }

        const sign = this.signs.get(key);
        const isBuffer = this.buffers.has(key);
        if (fixed || sign || isBuffer || fullMat !== undefined || (loose && loose.length > 0)) {
          const entry: EncodedTile = { col, rowFromBottom };
          if (fixed) entry.fixed = fixed;
          if (sign) {
            entry.signText = sign.text;
            entry.signFontSize = sign.fontSize;
          }
          if (isBuffer) entry.buffer = true;
          if (fullMat !== undefined) entry.fullMat = fullMat;
          if (loose && loose.length > 0) entry.loose = loose;
          tiles.push(entry);
        }
      }
    }

    const fromFloor = (o: RigidObject): RigidObject => ({ ...o, y: this.height - o.y });
    const heldIds = new Set(this.heldRigids.map((h) => h.id));

    return {
      version: 1,
      objects: this.rigidObjects.filter((o) => !heldIds.has(o.id)).map(fromFloor),
      heldGrains: this.held,
      heldObjects: this.heldRigids.flatMap((h) => {
        const obj = this.rigidObjects.find((o) => o.id === h.id);
        return obj ? [{ ox: h.ox, oy: h.oy, obj: fromFloor(obj) }] : [];
      }),
      tileStates: this.exportTileStates(),
      bufferBlocks:
        this.bufferBlocks.size > 0
          ? Array.from(this.bufferBlocks.values()).map((b) => [b.tx, this.height - (b.ty + BUFFER_SIZE)])
          : undefined,
      slime: this.slimeActive
        ? { x: Math.round(this.slimeX), y: Math.round(this.height - this.slimeY) }
        : undefined,
      cols,
      rows,
      gravityAngle: this.gravityAngle,
      biome: this.biome,
      bgSeed: this.bgSeed,
      vortexLedger: Object.keys(this.vortexLedger).length > 0 ? { ...this.vortexLedger } : undefined,
      vortexInventory: Object.keys(this.vortexInventory).length > 0 ? { ...this.vortexInventory } : undefined,
      tiles,
    };
  }

  /** Carga una escena anclada en la esquina inferior izquierda */
  importLevelData(data: LevelData): void {
    this.reset();
    this.biome = data.biome ?? 'arena';
    this.bgSeed = data.bgSeed ?? 0;
    this.vortexLedger = data.vortexLedger ? { ...(data.vortexLedger as VortexLedger) } : {};
    this.vortexInventory = data.vortexInventory ? { ...(data.vortexInventory as VortexInventory) } : {};
    if (Number.isFinite(data.gravityAngle)) {
      this.setGravityAngle(data.gravityAngle);
    }

    const portalGroups = new Map<number, PortalPair>();

    // Pasada 0: carteles y zonas de Buffer en capa de fondo
    for (const tile of data.tiles) {
      const left = tile.col * TILE_SIZE;
      const top = this.height - (tile.rowFromBottom + 1) * TILE_SIZE;
      if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) {
        continue;
      }
      if (tile.signText !== undefined) {
        this.placeSignTile(left, top, tile.signText, tile.signFontSize ?? DEFAULT_SIGN_FONT_SIZE);
      }
      if (tile.buffer) {
        this.placeBufferTile(left, top);
      }
    }
    if (data.bufferBlocks && data.bufferBlocks.length > 0) {
      for (const [bx, fromBottom] of data.bufferBlocks) {
        const top = this.height - fromBottom - BUFFER_SIZE;
        if (bx < 0 || bx + BUFFER_SIZE > this.width || top < 0 || top + BUFFER_SIZE > this.height) {
          continue;
        }
        const tiles = this.bufferTilesFor(bx, top);
        if (tiles.some(([tx, ty]) => this.isProtectedBorderTile(tx, ty))) continue;
        this.bufferBlocks.set(`${bx},${top}`, { tx: bx, ty: top });
        for (const [tx, ty] of tiles) {
          this.buffers.set(`${tx},${ty}`, { tx, ty });
        }
      }
      this.bufferVersion += 1;
    }

    // Pasada 1: muros (la vida del terreno siempre inicia al máximo)
    for (const tile of data.tiles) {
      if (!tile.fixed) continue;
      const left = tile.col * TILE_SIZE;
      const top = this.height - (tile.rowFromBottom + 1) * TILE_SIZE;
      if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) {
        continue;
      }

      const f = tile.fixed;
      if (f.kind === 'wall') {
        this.placeWallTile(left, top);
      } else if (f.kind === 'terrain') {
        this.placeTerrainTile(left, top, f.mat);
      } else if (f.kind === 'laser') {
        this.placeLaserTile(left, top);
        const l = this.lasers.get(`${left},${top}`);
        if (l) {
          l.angle = (f.angleDeg * Math.PI) / 180;
          l.on = f.on && !this.isLaserBlocked(l);
        }
      } else if (f.kind === 'bomb') {
        this.placeBombTile(left, top);
      } else if (f.kind === 'hopper') {
        this.placeHopperTile(left, top, f.dir, f.mode);
        const h = this.hoppers.get(`${left},${top}`);
        if (h) h.out = f.out;
      } else if (f.kind === 'conveyor') {
        if (f.filterMats.length > 0) {
          this.placeFilterTile(left, top, f.dir, f.filterMats);
        } else {
          this.placeConveyorTile(left, top, f.dir);
        }
      } else if (f.kind === 'hole') {
        this.placeHoleTile(left, top, f.mat);
      } else if (f.kind === 'forge') {
        const metal = (Object.keys(FORGE_METALS) as ForgeMetal[]).find((m) => FORGE_METALS[m].molten === f.mat);
        if (metal && this.placeForge(left, top, f.dir, metal)) {
          const forge = this.forges.get(`${left},${top}`);
          if (forge) forge.count = Math.min(f.count, INGOT_AREA);
        }
      } else if (f.kind === 'portal') {
        let pair = portalGroups.get(f.pairId);
        if (!pair) {
          pair = { a: null, b: null };
          portalGroups.set(f.pairId, pair);
        }
        pair[f.side] = { tx: left, ty: top };
      } else if (f.kind === 'gate') {
        this.placeGateTile(left, top, f.open);
      } else if (f.kind === 'reducer') {
        this.placeReducerTile(left, top, f.width, f.orient);
      } else if (f.kind === 'plant') {
        this.placePlantTile(left, top, f.creative, f.segment, f.leavesSpawned, f.spawnedMix);
      } else if (f.kind === 'chest') {
        const outEl = f.outputMat !== null ? (MAT_TO_FILTER_ELEMENT_MAP[f.outputMat] ?? null) : null;
        const created = this.placeChest(left, top, f.name, outEl);
        if (created) {
          this.applyChestData(created, f);
        }
      } else if (f.kind === 'vortex') {
        this.placeVortex(left, top);
      }
    }

    if (data.slime) this.placeImportedSlime(data.slime);

    // Reconstruir parejas de portales en orden de pairId
    const sortedPairIds = Array.from(portalGroups.keys()).sort((a, b) => a - b);
    for (const id of sortedPairIds) {
      const pair = portalGroups.get(id)!;
      if (pair.a || pair.b) {
        this.portals.push(pair);
      }
    }

    this.rebuildHopperMask();
    this.rebuildFilterMask();
    this.rebuildPortalMask();
    this.rebuildSinkMask();

    // Pasada 2: cuadrantes llenos (A) y partículas sueltas aleatorias en su cuadrante (Z)
    for (const tile of data.tiles) {
      const left = tile.col * TILE_SIZE;
      const top = this.height - (tile.rowFromBottom + 1) * TILE_SIZE;
      if (left + TILE_SIZE <= 0 || left >= this.width || top + TILE_SIZE <= 0 || top >= this.height) {
        continue;
      }

      if (tile.fullMat !== undefined) {
        this.paintMaterialSquare(tile.fullMat, left, top, TILE_SIZE);
      } else if (tile.loose && tile.loose.length > 0) {
        const minY = Math.max(0, top);
        const maxY = Math.min(this.height - 1, top + TILE_SIZE - 1);
        const minX = Math.max(0, left);
        const maxX = Math.min(this.width - 1, left + TILE_SIZE - 1);
        const emptyCells: Array<[number, number]> = [];
        for (let gy = minY; gy <= maxY; gy++) {
          for (let gx = minX; gx <= maxX; gx++) {
            if (this.mat[this.idx(gx, gy)] === EMPTY) {
              emptyCells.push([gx, gy]);
            }
          }
        }
        // Mezcla Fisher-Yates para repartirlas aleatoriamente dentro del cuadrante
        for (let i = emptyCells.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = emptyCells[i];
          emptyCells[i] = emptyCells[j];
          emptyCells[j] = tmp;
        }
        let cursor = 0;
        for (const item of tile.loose) {
          for (let k = 0; k < item.count && cursor < emptyCells.length; k++) {
            const [px, py] = emptyCells[cursor++];
            this.paintMaterialSquare(item.mat, px, py, 1);
          }
        }
      }
    }

    // Pasada 3: estado interno, objetos y contenido de la mano
    const maps = { terrain: this.terrain, plant: this.plants, hopper: this.hoppers, bomb: this.bombs };
    for (const [kind, x, fromBottom, patch] of data.tileStates ?? []) {
      const target = maps[kind]?.get(`${x},${this.height - fromBottom}`);
      if (target) Object.assign(target, patch);
    }
    this.drillLevel = data.drillLevel ?? 1;
    this.laserLevel = data.laserLevel ?? 1;
    const addObject = (o: RigidObject, held: boolean): RigidObject => {
      const obj = { ...o, id: this.nextRigidId++, y: this.height - o.y, held };
      this.rigidObjects.push(obj);
      return obj;
    };
    for (const o of data.objects ?? []) addObject(o, false);
    this.heldRigids = (data.heldObjects ?? []).map(({ ox, oy, obj }) => ({ id: addObject(obj, true).id, ox, oy }));
    this.held = (data.heldGrains ?? []).map((g) => ({ ...g }));
    this.rebuildRigidMask();
  }

  private placeImportedSlime(slime: { x: number; y: number }): void {
    this.setSlimeActive(true);
    this.setSlimePosition(slime.x, this.height - slime.y);
  }

  eraseSquare(left: number, top: number, size: number, skipSignKeys?: Set<string>): number {
    const s = Math.max(1, Math.round(size));
    const minX = Math.max(0, left);
    const maxX = Math.min(this.width - 1, left + s - 1);
    const minY = Math.max(0, top);
    const maxY = Math.min(this.height - 1, top + s - 1);
    if (minX > maxX || minY > maxY) return 0;

    let removed = 0;
    if (this.rigidObjects.length > 0) {
      if (this.eraseTargets.rigids) {
        removed += this.eraseRigidInRect(minX, minY, maxX + 1, maxY + 1);
      }
      // Despertar objetos dormidos cercanos por si se borró su soporte
      this.wakeRigidsInRect(minX - 6, minY - 6, maxX + 7, maxY + 7);
    }
    const doomed = this.eraseTargets.walls
      ? Array.from(this.forges.values()).filter(
          (f) => f.tx <= maxX && f.tx + FORGE_SIZE > minX && f.ty - TILE_SIZE <= maxY && f.ty + TILE_SIZE > minY
        )
      : [];
    const fgErasedHere = new Set<string>();
    for (const f of doomed) {
      this.detachForge(f);
      this.recoverVortexInventory('forge');
      fgErasedHere.add(`${f.tx},${f.ty}`);
      fgErasedHere.add(`${f.tx + TILE_SIZE},${f.ty}`);
      fgErasedHere.add(`${f.tx},${f.ty - TILE_SIZE}`);
      fgErasedHere.add(`${f.tx + TILE_SIZE},${f.ty - TILE_SIZE}`);
    }
    const doomedChests = this.eraseTargets.walls
      ? Array.from(this.chests.values()).filter(
          (c) => c.tx <= maxX && c.tx + CHEST_SIZE > minX && c.ty - TILE_SIZE <= maxY && c.ty + TILE_SIZE > minY
        )
      : [];
    for (const c of doomedChests) {
      this.detachChest(c);
      this.recoverVortexInventory('chest');
      fgErasedHere.add(`${c.tx},${c.ty}`);
      fgErasedHere.add(`${c.tx + TILE_SIZE},${c.ty}`);
      fgErasedHere.add(`${c.tx},${c.ty - TILE_SIZE}`);
      fgErasedHere.add(`${c.tx + TILE_SIZE},${c.ty - TILE_SIZE}`);
    }
    const doomedVortices = this.eraseTargets.walls
      ? Array.from(this.vortices.values()).filter(
          (v) => v.tx <= maxX && v.tx + VORTEX_SIZE > minX && v.ty <= maxY && v.ty + VORTEX_SIZE > minY
        )
      : [];
    for (const v of doomedVortices) {
      this.detachVortex(v);
      this.recoverVortexInventory('vortex');
      for (const [vx, vy] of this.vortexTilesFor(v.tx, v.ty)) {
        fgErasedHere.add(`${vx},${vy}`);
      }
    }
    const doomedBuffers = this.eraseTargets.walls
      ? Array.from(this.bufferBlocks.values()).filter(
          (b) => b.tx <= maxX && b.tx + BUFFER_SIZE > minX && b.ty <= maxY && b.ty + BUFFER_SIZE > minY
        )
      : [];
    for (const b of doomedBuffers) {
      this.detachBufferBlock(b);
      this.recoverVortexInventory('buffer');
    }
    removed += doomed.length + doomedChests.length + doomedVortices.length + doomedBuffers.length;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const i = this.idx(x, y);
        const m = this.mat[i];
        if (this.eraseTargets.walls) {
          // Tocar cualquier píxel de un bloque 5x5 lo borra entero
          const tile = SandEngine.getTileOrigin(x, y, this.height);
          if (this.isProtectedBorderTile(tile.left, tile.top)) continue;
          const key = `${tile.left},${tile.top}`;
          const isTerrainTile = this.terrain.has(key);
          if (
            (!isTerrainTile || this.eraseTargets.terrain) &&
            (
              m === WALL ||
              m === CONVEYOR ||
              this.hopperMask[i] !== 0 ||
              this.filterMask[i] !== 0 ||
              this.gateMask[i] !== 0 ||
              this.bombs.has(key) ||
              this.reducers.has(key) ||
              this.holes.has(key) ||
              this.findPortal(key)
            )
          ) {
            fgErasedHere.add(key);
            skipSignKeys?.add(key);
            const hopper = this.hoppers.get(key);
            if (hopper) {
              this.recoverVortexInventory(hopper.mode === 'sieve' ? 'sieve' : 'hopper');
            } else if (this.bombs.has(key)) {
              this.recoverVortexInventory('bomb');
            } else if (this.lasers.has(key)) {
              this.recoverVortexInventory('laser');
            } else if (this.gates.has(key)) {
              this.recoverVortexInventory('gate');
            } else if (this.reducers.has(key)) {
              this.recoverVortexInventory('reducer');
            } else if (this.conveyors.has(key) || this.filters.has(key)) {
              this.recoverVortexInventory('conveyor');
            } else if (this.holes.has(key)) {
              this.recoverVortexInventory('emitter');
            } else if (this.findPortal(key)) {
              this.recoverVortexInventory('portal');
            } else if (this.wallTiles.has(key) && !this.terrain.has(key)) {
              this.recoverVortexInventory('wall');
            }
            removed += this.eraseTileAt(tile.left, tile.top);
          } else if (
            this.signs.has(key) &&
            !fgErasedHere.has(key) &&
            !skipSignKeys?.has(key)
          ) {
            if (this.eraseSignTile(tile.left, tile.top)) {
              this.recoverVortexInventory('sign');
              removed += 1;
            }
          } else if (this.buffers.has(key) && !fgErasedHere.has(key)) {
            if (this.eraseBufferTile(tile.left, tile.top)) {
              removed += 1;
            }
          }
        }
        const m2 = this.mat[i];
        if (!this.eraseTargets.elements || m2 === EMPTY || m2 === WALL || m2 === CONVEYOR) continue;

        this.addCount(m2, -1);
        this.mat[i] = EMPTY;
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.remX[i] = 0;
        this.remY[i] = 0;
        this.fireLife[i] = 0;
        removed += 1;
      }
    }
    for (const f of doomed) this.spillForge(f);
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
   * Square Hand Tool: scoops loose elements (sand, water, snow), ignoring walls.
   */
  scoopSquare(cx: number, cy: number, size: number, allowedMats?: ReadonlySet<number> | null): number {
    const s = Math.max(1, Math.round(size));
    const { left, top } = SandEngine.getSquareOrigin(cx, cy, s);
    let minX = Math.max(0, left);
    let maxX = Math.min(this.width - 1, left + s - 1);
    let minY = Math.max(0, top);
    let maxY = Math.min(this.height - 1, top + s - 1);
    if (minX > maxX || minY > maxY) return 0;

    // Volver a recoger detiene la descarga del slime
    this.slimeReleasing = false;

    // Con el slime activo, la mano por sí sola no atrapa ni teletransporta nada:
    // solo se recogen las partículas/objetos que coinciden con el área del slime dentro del cuadrado.
    let slimeBoxL = minX;
    let slimeBoxT = minY;
    let slimeBoxR = maxX + 1;
    let slimeBoxB = maxY + 1;
    if (this.slimeActive) {
      const hw = this.slimeW * 0.5 + 1.5;
      const hh = this.slimeH * 0.5 + 1.5;
      slimeBoxL = Math.floor(this.slimeX - hw);
      slimeBoxT = Math.floor(this.slimeY - hh);
      slimeBoxR = Math.ceil(this.slimeX + hw);
      slimeBoxB = Math.ceil(this.slimeY + hh);
      minX = Math.max(minX, slimeBoxL);
      maxX = Math.min(maxX, slimeBoxR - 1);
      minY = Math.max(minY, slimeBoxT);
      maxY = Math.min(maxY, slimeBoxB - 1);
      if (minX > maxX || minY > maxY) return 0;
    }

    const capacity = this.getHandCapacity(s);
    let usedArea = this.getHeldArea();
    if (usedArea >= capacity) return 0;

    const centerX = left + (s - 1) / 2;
    const centerY = top + (s - 1) / 2;
    let isEmptyHand = this.held.length === 0 && this.heldRigids.length === 0;
    let grabbedRigids = 0;
    const allowRigids = !allowedMats || (() => {
      for (const sm of SOLID_HAND_MATS) {
        if (allowedMats.has(sm)) return true;
      }
      return false;
    })();
    if (allowRigids && this.rigidObjects.length > 0) {
      const rigidCandidates: RigidObject[] = [];
      for (const obj of this.rigidObjects) {
        if (obj.held) continue;
        if (!this.doesRigidOverlapRect(obj, minX, minY, maxX + 1, maxY + 1)) continue;
        if (this.slimeActive && !this.hasClearTerrainLine(this.slimeX, this.slimeY, obj.x, obj.y)) continue;
        rigidCandidates.push(obj);
      }
      if (rigidCandidates.length > 1) {
        rigidCandidates.sort((a, b) => {
          const da = (a.x - centerX) * (a.x - centerX) + (a.y - centerY) * (a.y - centerY);
          const db = (b.x - centerX) * (b.x - centerX) + (b.y - centerY) * (b.y - centerY);
          return da - db;
        });
      }
      for (const obj of rigidCandidates) {
        const objArea = obj.w * obj.h;
        if (!isEmptyHand && usedArea + objArea > capacity) continue;
        obj.held = true;
        obj.sleeping = false;
        obj.sleepTimer = 0;
        obj.vx = 0;
        obj.vy = 0;
        obj.omega = 0;
        this.heldRigids.push({ id: obj.id, ox: obj.x - centerX, oy: obj.y - centerY });
        usedArea += objArea;
        isEmptyHand = false;
        grabbedRigids += 1;
        if (usedArea >= capacity) break;
      }
      if (grabbedRigids > 0) {
        this.wakeRigidsInRect(left - 6, top - 6, left + s + 6, top + s + 6);
        this.rigidMaskDirty = true;
        this.rebuildRigidMask();
      }
    }

    const remaining = capacity - usedArea;
    if (remaining <= 0) return grabbedRigids;

    const candidates: number[] = [];
    const checkSlimeLos = this.slimeActive;
    for (let y = maxY; y >= minY; y--) {
      for (let x = minX; x <= maxX; x++) {
        const i = this.idx(x, y);
        const m = this.mat[i];
        if (isLooseMat(m) && (!allowedMats || allowedMats.has(m))) {
          if (checkSlimeLos && !this.hasClearTerrainLine(this.slimeX, this.slimeY, x + 0.5, y + 0.5)) continue;
          candidates.push(i);
        }
      }
    }

    if (candidates.length === 0) return grabbedRigids;
    if (candidates.length > remaining) {
      for (let k = candidates.length - 1; k > 0; k--) {
        const j = (Math.random() * (k + 1)) | 0;
        const tmp = candidates[k];
        candidates[k] = candidates[j];
        candidates[j] = tmp;
      }
    }

    const take = Math.min(remaining, candidates.length);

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

    return take + grabbedRigids;
  }

  scoopLine(x0: number, y0: number, x1: number, y1: number, size: number, allowedMats?: ReadonlySet<number> | null): number {
    const s = Math.max(1, Math.round(size));
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, s * 0.35)));
    let total = 0;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      total += this.scoopSquare(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, s, allowedMats);
    }
    return total;
  }

  updateHeld(dt: number, pointerVx: number, pointerVy: number, size: number, cursorX?: number | null, cursorY?: number | null): void {
    if (this.heldRigids.length > 0 && cursorX !== null && cursorX !== undefined && cursorY !== undefined && cursorY !== null) {
      const s = Math.max(1, Math.round(size));
      const { left, top } = SandEngine.getSquareOrigin(cursorX, cursorY, s);
      const centerX = this.slimeActive ? this.slimeX : left + (s - 1) / 2;
      const centerY = this.slimeActive ? this.slimeY : top + (s - 1) / 2;
      for (const hr of this.heldRigids) {
        const obj = this.rigidObjects.find((o) => o.id === hr.id);
        if (!obj) continue;
        const ox = this.slimeActive ? 0 : hr.ox;
        const oy = this.slimeActive ? 0 : hr.oy;
        obj.x = Math.max(obj.w * 0.25, Math.min(this.width - obj.w * 0.25, centerX + ox));
        obj.y = Math.max(obj.h * 0.25, Math.min(this.height - obj.h * 0.25, centerY + oy));
        obj.omega = Math.max(-0.18, Math.min(0.18, obj.omega * 0.85 - pointerVx * 0.0009));
        obj.angle += obj.omega * Math.min(dt * 60, 2);
      }
    }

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

  /** Recuadro del cuerpo del slime: por aquí salen las partículas que lleva */
  private getSlimeBox(): { left: number; top: number; w: number; h: number } {
    const w = Math.round(this.slimeW);
    const h = Math.round(this.slimeH);
    return { left: Math.round(this.slimeX - w / 2), top: Math.round(this.slimeY - h / 2), w, h };
  }

  /** Solo se puede soltar en aire o dentro de una tolva */
  private blocksRelease(i: number): boolean {
    const hopper = this.hopperMask[i];
    return (
      this.terrainMask[i] !== 0 ||
      this.isFixedWall(i) ||
      this.rigidMask[i] !== 0 ||
      this.filterMask[i] !== 0 ||
      this.portalMask[i] > 0 ||
      this.sinkMask[i] > 0 ||
      (hopper !== 0 && hopperModeOf(hopper) === 'sieve')
    );
  }

  /**
   * Suelta lo que esté sobre espacio libre; lo que caiga sobre un bloque sigue dentro del slime
   * hasta que este se mueva. `ox`/`oy` son la posición de cada partícula en el recuadro (-1..1).
   */
  private releaseFromSlime(): number {
    this.ensureTerrainMask();
    const W = this.width;
    const H = this.height;
    const { left, top, w, h } = this.getSlimeBox();
    let released = 0;

    const keptRigids: typeof this.heldRigids = [];
    for (const hr of this.heldRigids) {
      const obj = this.rigidObjects.find((o) => o.id === hr.id);
      if (!obj) continue;
      obj.x = Math.max(obj.w * 0.5, Math.min(W - obj.w * 0.5, this.slimeX));
      obj.y = Math.max(obj.h * 0.5, Math.min(H - obj.h * 0.5, this.slimeY));
      let free = true;
      for (let y = Math.floor(obj.y - obj.h / 2); free && y < obj.y + obj.h / 2; y++) {
        for (let x = Math.floor(obj.x - obj.w / 2); free && x < obj.x + obj.w / 2; x++) {
          if (x >= 0 && x < W && y >= 0 && y < H) free = !this.blocksRelease(y * W + x);
        }
      }
      if (!free) {
        keptRigids.push(hr);
        continue;
      }
      obj.held = false;
      obj.sleeping = false;
      obj.sleepTimer = 0;
      obj.vx = 0;
      obj.vy = 0;
      obj.omega = 0;
      released += 1;
    }
    if (keptRigids.length !== this.heldRigids.length) {
      this.heldRigids = keptRigids;
      this.rigidMaskDirty = true;
      this.rigidForceFullDisplace = true;
      this.rebuildRigidMask();
      this.displaceParticlesFromRigid(false);
    }

    // Celdas del recuadro conectadas con el centro sin cruzar terreno
    const inBox: number[] = [];
    const seen = new Set<number>();
    const visit = (x: number, y: number) => {
      if (x < Math.max(0, left) || x >= Math.min(W, left + w) || y < Math.max(0, top) || y >= Math.min(H, top + h)) return;
      const i = y * W + x;
      if (seen.has(i) || this.terrainMask[i] !== 0) return;
      seen.add(i);
      inBox.push(i);
    };
    visit(Math.floor(this.slimeX), Math.floor(this.slimeY));
    for (let n = 0; n < inBox.length; n++) {
      const x = inBox[n] % W;
      const y = Math.floor(inBox[n] / W);
      visit(x - 1, y);
      visit(x + 1, y);
      visit(x, y - 1);
      visit(x, y + 1);
    }

    this.held = this.held.filter((g) => {
      const tx = left + Math.min(w - 1, Math.floor(((g.ox + 1) / 2) * w));
      const ty = top + Math.min(h - 1, Math.floor(((g.oy + 1) / 2) * h));
      if (tx < 0 || tx >= W || ty < 0 || ty >= H) return true;
      let target = ty * W + tx;
      if (!seen.has(target) || this.blocksRelease(target)) return true;
      if (!this.canEnterEmpty(g.mat, target)) {
        let bestDist = Infinity;
        target = -1;
        for (const i of inBox) {
          const dist = ((i % W) - tx) ** 2 + (Math.floor(i / W) - ty) ** 2;
          if (dist < bestDist && !this.blocksRelease(i) && this.canEnterEmpty(g.mat, i)) {
            target = i;
            bestDist = dist;
          }
        }
        if (target < 0) return true;
      }
      // Sin impulso: así no atraviesa los bloques cercanos
      this.placeHeld(g, target, (Math.random() - 0.5) * 0.3, Math.random() * 0.2);
      released += 1;
      return false;
    });

    if (this.getHeldCount() === 0) this.slimeReleasing = false;
    return released;
  }

  private placeHeld(g: SandEngine['held'][number], i: number, vx: number, vy: number): void {
    this.mat[i] = g.mat;
    this.colR[i] = g.r;
    this.colG[i] = g.g;
    this.colB[i] = g.b;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.remX[i] = 0;
    this.remY[i] = 0;
    this.fireLife[i] = 0;
    if (g.mat === WATER || g.mat === OIL || g.mat === LAVA || g.mat === STEAM) {
      this.waterDir[i] = Math.random() < 0.5 ? -1 : 1;
    }
    this.addCount(g.mat, 1);
  }

  dropHeld(cx: number, cy: number, releaseVx: number, releaseVy: number, size: number): number {
    if (this.slimeActive) {
      // Con el slime activo todo sale de su recuadro, no del cursor
      for (const g of this.held) {
        g.ox = Math.random() * 2 - 1;
        g.oy = Math.random() * 2 - 1;
      }
      this.slimeReleasing = true;
      return this.releaseFromSlime();
    }

    const s = Math.max(1, Math.round(size));
    const { left, top } = SandEngine.getSquareOrigin(cx, cy, s);
    const centerX = left + (s - 1) / 2;
    const centerY = top + (s - 1) / 2;
    const gx = this.gravX;
    const gy = this.gravY;

    let droppedRigids = 0;
    if (this.heldRigids.length > 0) {
      const throwVx = Math.max(-3.2, Math.min(3.2, releaseVx * 0.08 + gx * 0.2));
      const throwVy = Math.max(-3.2, Math.min(3.2, releaseVy * 0.06 + gy * 0.2));
      const throwOmega = Math.max(-0.22, Math.min(0.22, -releaseVx * 0.0025));
      for (const hr of this.heldRigids) {
        const obj = this.rigidObjects.find((o) => o.id === hr.id);
        if (!obj) continue;
        obj.held = false;
        obj.sleeping = false;
        obj.sleepTimer = 0;
        obj.x = Math.max(obj.w * 0.5, Math.min(this.width - obj.w * 0.5, centerX + hr.ox));
        obj.y = Math.max(obj.h * 0.5, Math.min(this.height - obj.h * 0.5, centerY + hr.oy));
        obj.vx = throwVx;
        obj.vy = throwVy;
        obj.omega = throwOmega;
        droppedRigids += 1;
      }
      this.heldRigids = [];
      this.rigidMaskDirty = true;
      this.rigidForceFullDisplace = true;
      this.rebuildRigidMask();
      this.displaceParticlesFromRigid(false);
    }

    const count = this.held.length;
    if (count === 0) return droppedRigids;

    this.held.sort((a, b) => (b.ox * gx + b.oy * gy) - (a.ox * gx + a.oy * gy));

    const baseVx = Math.max(-2.6, Math.min(2.6, releaseVx * 0.08 + gx * 0.35));
    const baseVy = Math.max(-2.6, Math.min(2.8, releaseVy * 0.06 + gy * 0.35));

    let dropped = 0;
    const kept: typeof this.held = [];
    for (let k = 0; k < count; k++) {
      const g = this.held[k];
      const tx = Math.max(0, Math.min(this.width - 1, Math.round(centerX + g.ox)));
      const ty = Math.max(0, Math.min(this.height - 1, Math.round(centerY + g.oy)));
      const targetIdx = this.findNearestEmpty(tx, ty, g.mat);
      if (targetIdx === -1) kept.push(g);
      if (targetIdx !== -1) {
        this.mat[targetIdx] = g.mat;
        this.colR[targetIdx] = g.r;
        this.colG[targetIdx] = g.g;
        this.colB[targetIdx] = g.b;
        const jx = (Math.random() - 0.5) * 0.34;
        const jy = (Math.random() - 0.5) * 0.34;
        this.fireLife[targetIdx] = 0;
        if (g.mat === SNOW || g.mat === LEAVES) {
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

    // Lo que no cabe se queda en la mano
    this.held = kept;
    return dropped + droppedRigids;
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
    if (this.mat[a] !== EMPTY ? this.crossesCorner(a, b) : this.crossesCorner(b, a)) return;
    if (!this.hopperDriving && this.hoppers.size > 0 && (this.hopperBlocks(a, b) || this.hopperBlocks(b, a))) return;
    // Una entrada con la salida ocupada se comporta como si estuviera llena
    if (this.mat[a] !== EMPTY && this.mat[b] === EMPTY && this.isPortalFull(b)) return;
    if (this.mat[b] !== EMPTY && this.mat[a] === EMPTY && this.isPortalFull(a)) return;
    // Lo que entra en un agujero negro no puede salir
    if (this.sinkMask[a] !== this.sinkMask[b]) {
      const inside = this.sinkMask[a] ? a : b;
      if (this.mat[inside] !== EMPTY) return;
    }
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
    const tct = this.condenseTimer[a];
    const tst = this.sproutTimer[a];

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
    this.condenseTimer[a] = this.condenseTimer[b];
    this.sproutTimer[a] = this.sproutTimer[b];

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
    this.condenseTimer[b] = tct;
    this.sproutTimer[b] = tst;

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
    const gStep = inWater
      ? gravity
      : curVy === 0
        ? gravity * (0.2 + Math.random() * 1.6)
        : gravity * (0.75 + Math.random() * 0.5);
    const ny = Math.min(maxVy, curVy + gStep);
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
          const upMat = this.mat[upIdx];
          let slipped = false;
          if (upMat !== WALL && upMat !== CONVEYOR && this.gateMask[upIdx] !== 2) {
            const pref = ((this.tickCount + cx + cy) & 1) === 0 ? -1 : 1;
            const diagRow = targetY * W;
            for (let s = 0; s < 2; s++) {
              const dx = cx + (s === 0 ? pref : -pref);
              if (dx < 0 || dx >= W) continue;
              const dIdx = diagRow + dx;
              if (this.canPassFor(ci, dIdx)) {
                const hitWater = this.mat[dIdx] === WATER;
                this.swapCells(ci, dIdx);
                cx = dx;
                cy = targetY;
                ci = dIdx;
                if (hitWater) {
                  this.vy[ci] *= 0.45;
                  this.remY[ci] = 0;
                }
                slipped = true;
                break;
              }
            }
          }
          if (!slipped && this.vy[ci] < -0.55 && upMat !== WALL && upMat !== CONVEYOR && this.gateMask[upIdx] !== 2 && isLooseMat(upMat) && this.hopperMask[upIdx] === 0 && targetY > 0) {
            const pref = ((this.tickCount + cx + cy) & 1) === 0 ? -1 : 1;
            const pushY = targetY - 1;
            const pushXs = [cx + pref, cx - pref, cx];
            for (let p = 0; p < 3; p++) {
              const px = pushXs[p];
              if (px < 0 || px >= W) continue;
              if (px !== cx && (this.mat[targetY * W + px] === WALL || this.mat[targetY * W + px] === CONVEYOR || this.gateMask[targetY * W + px] === 2)) continue;
              const pushIdx = pushY * W + px;
              if (this.hopperMask[pushIdx] === 0 && this.mat[pushIdx] === EMPTY && this.canEnterEmpty(upMat, pushIdx) && !this.isDiagonalWallPinch(upIdx, pushIdx, upMat)) {
                this.swapCells(upIdx, pushIdx);
                this.vx[pushIdx] = px !== cx ? (px - cx) * (0.65 + Math.random() * 0.55) : (Math.random() - 0.5) * 0.9;
                this.vy[pushIdx] = -0.55 - Math.random() * 0.35;
                this.remX[pushIdx] = 0;
                this.remY[pushIdx] = 0;
                this.updated[pushIdx] = this.tickStamp;

                this.swapCells(ci, upIdx);
                cy = targetY;
                ci = upIdx;
                this.vy[ci] *= 0.85;
                slipped = true;
                break;
              }
            }
          }
          if (!slipped) {
            if (this.vy[upIdx] < 0) {
              this.remY[ci] = 0;
            } else {
              this.vy[ci] = 0;
              this.remY[ci] = 0;
            }
            break;
          }
        }
      }
    } else {
      let stepsDown: number;
      if (inWater) {
        stepsDown = Math.max(1, moveY);
        this.remY[ci] = accY - stepsDown;
      } else {
        const f = Math.floor(ny);
        stepsDown = Math.max(1, f + (Math.random() < ny - f ? 1 : 0));
        this.remY[ci] = 0;
      }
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
          // If the grain directly below is actively falling straight down, stay aligned
          // in the stream instead of deflecting sideways and tearing open horizontal gaps.
          const downMat = this.mat[downIdx];
          if (
            !inWater &&
            isLooseMat(downMat) &&
            (this.vy[downIdx] > 0 || (targetY + 1 < H && this.canPassFor(downIdx, (targetY + 1) * W + cx)))
          ) {
            impacted = true;
            break;
          }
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
    const self = this.mat[i] as PaintableMat;
    if (self === LEAVES && this.soakLeavesToCompost(x, y, i)) return;
    const W = this.width;
    const H = this.height;
    let cx = x;
    let cy = y;
    let ci = i;

    // Handle upward launch arc (e.g. expelled from the top of a hopper) even when snow/solids are below
    if (this.vy[ci] < 0) {
      const ny = this.vy[ci] + 0.06;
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
        const stepsUp = Math.min(2, Math.abs(moveY));
        for (let k = 0; k < stepsUp; k++) {
          const targetY = cy - 1;
          if (targetY < 0) {
            this.vy[ci] = 0;
            this.remY[ci] = 0;
            break;
          }
          const uIdx = targetY * W + cx;
          if (this.canPassFor(ci, uIdx)) {
            const hitWater = this.mat[uIdx] === WATER;
            this.swapCells(ci, uIdx);
            cy = targetY;
            ci = uIdx;
            if (hitWater) {
              this.vy[ci] = 0;
              this.remY[ci] = 0;
              break;
            }
          } else {
            const upMat = this.mat[uIdx];
            let slipped = false;
            if (upMat !== WALL && upMat !== CONVEYOR && this.gateMask[uIdx] !== 2) {
              const pref = ((this.tickCount + cx + cy) & 1) === 0 ? -1 : 1;
              for (let s = 0; s < 2; s++) {
                const dx = cx + (s === 0 ? pref : -pref);
                if (dx < 0 || dx >= W) continue;
                const dIdx = targetY * W + dx;
                if (this.canPassFor(ci, dIdx)) {
                  const hitWater = this.mat[dIdx] === WATER;
                  this.swapCells(ci, dIdx);
                  cx = dx;
                  cy = targetY;
                  ci = dIdx;
                  if (hitWater) {
                    this.vy[ci] = 0;
                    this.remY[ci] = 0;
                  }
                  slipped = true;
                  break;
                }
              }
            }
            if (!slipped && this.vy[ci] < -0.45 && upMat !== WALL && upMat !== CONVEYOR && this.gateMask[uIdx] !== 2 && isLooseMat(upMat) && this.hopperMask[uIdx] === 0 && targetY > 0) {
              const pref = ((this.tickCount + cx + cy) & 1) === 0 ? -1 : 1;
              const pushY = targetY - 1;
              const pushXs = [cx + pref, cx - pref, cx];
              for (let p = 0; p < 3; p++) {
                const px = pushXs[p];
                if (px < 0 || px >= W) continue;
                if (px !== cx && (this.mat[targetY * W + px] === WALL || this.mat[targetY * W + px] === CONVEYOR || this.gateMask[targetY * W + px] === 2)) continue;
                const pushIdx = pushY * W + px;
                if (this.hopperMask[pushIdx] === 0 && this.mat[pushIdx] === EMPTY && this.canEnterEmpty(upMat, pushIdx) && !this.isDiagonalWallPinch(uIdx, pushIdx, upMat)) {
                  this.swapCells(uIdx, pushIdx);
                  this.vx[pushIdx] = px !== cx ? (px - cx) * (0.5 + Math.random() * 0.45) : (Math.random() - 0.5) * 0.75;
                  this.vy[pushIdx] = -0.45 - Math.random() * 0.25;
                  this.remX[pushIdx] = 0;
                  this.remY[pushIdx] = 0;
                  this.updated[pushIdx] = this.tickStamp;

                  this.swapCells(ci, uIdx);
                  cy = targetY;
                  ci = uIdx;
                  this.vy[ci] *= 0.85;
                  slipped = true;
                  break;
                }
              }
            }
            if (!slipped) {
              if (this.vy[uIdx] < 0) {
                this.remY[ci] = 0;
              } else {
                this.vy[ci] = 0;
                this.remY[ci] = 0;
              }
              break;
            }
          }
        }
      }
      return;
    }

    // Leaves float upward like MIX when submerged under WATER
    if (self === LEAVES && cy > 0) {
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
    const belowMat = belowIdx !== -1 ? this.mat[belowIdx] : WALL;
    const belowAllowed = belowIdx !== -1 && this.canPassFor(ci, belowIdx);

    // Leaves resting on WATER float on the surface like MIX (until converted to Compost)
    if (self === LEAVES && belowMat === WATER) {
      if (
        this.hopperMask[belowIdx] >= 5 &&
        hopperModeOf(this.hopperMask[belowIdx]) === 'solid' &&
        this.isHopperInwardOpen(this.hopperInward[belowIdx], 'solid') &&
        this.canSwapMove(ci, belowIdx)
      ) {
        this.vy[ci] = 0;
        this.remY[ci] = 0;
        this.swapCells(ci, belowIdx);
        return;
      }
      this.vy[ci] = 0;
      this.remY[ci] = 0;
      if (Math.random() < 0.09) {
        const dir = ((this.tickCount + x + y) & 1) === 0 ? -1 : 1;
        for (let k = 0; k < 2; k++) {
          const sx = cx + (k === 0 ? dir : -dir);
          if (sx < 0 || sx >= W) continue;
          const sIdx = cy * W + sx;
          if (this.canEnterEmpty(LEAVES, sIdx)) {
            this.swapCells(ci, sIdx);
            return;
          }
        }
      }
      return;
    }

    // Leaves pass down through fresh or dry Fertilizer
    if (self === LEAVES && belowAllowed && isFertilizer(belowMat)) {
      if (Math.random() < 0.42) {
        this.vy[ci] = 0.25;
        this.remY[ci] = 0;
        this.swapCells(ci, belowIdx);
      }
      return;
    }

    // Case 1: Directly in contact with passable WATER (or any fluid inside a solid hopper) below
    if (
      belowAllowed &&
      (belowMat === WATER ||
        (belowMat !== EMPTY && this.hopperMask[belowIdx] !== 0 && hopperModeOf(this.hopperMask[belowIdx]) === 'solid'))
    ) {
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

    // Case 2: Blocked below by SNOW, SAND, WALL, non-matching Filter, or floor -> gentle slope tumble only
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
          if (dm === EMPTY && this.canEnterEmptyFrom(ci, self, dIdx)) {
            this.swapCells(ci, dIdx);
            return true;
          }
          if (self !== LEAVES && dm === WATER && this.canSwapMove(ci, dIdx) && ((this.tickCount + x * 5 + y * 3) & 15) === 0) {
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
    const wasResting = this.vy[ci] === 0 && this.remY[ci] === 0;
    const ny = Math.min(0.62, this.vy[ci] + 0.025 * (0.85 + Math.random() * 0.3));
    const flutter = Math.sin(this.tickCount * 0.08 + x * 0.35 + y * 0.15) * 0.16;
    const nx = this.vx[ci] * 0.9 + flutter * 0.15;

    this.vy[ci] = ny;
    this.vx[ci] = nx;

    const baseRemY = wasResting ? Math.random() : this.remY[ci];
    const accX = this.remX[ci] + nx;
    const accY = baseRemY + ny;
    const moveX = Math.trunc(accX);
    const moveY = Math.trunc(accY);
    this.remX[ci] = accX - moveX;
    this.remY[ci] = accY - moveY;

    if (moveX !== 0) {
      const sx = moveX > 0 ? 1 : -1;
      const targetX = cx + sx;
      if (targetX >= 0 && targetX < W && this.canEnterEmpty(self, cy * W + targetX)) {
        this.swapCells(ci, cy * W + targetX);
        cx = targetX;
        ci = cy * W + targetX;
      } else {
        this.remX[ci] = 0;
      }
    }

    if (moveY > 0) {
      const targetY = cy + 1;
      if (targetY < H && this.canEnterEmpty(self, targetY * W + cx)) {
        this.swapCells(ci, targetY * W + cx);
      } else {
        this.vy[ci] = 0;
        this.remY[ci] = 0;
      }
    } else if (moveY < 0 && cy - 1 >= 0 && this.canEnterEmpty(self, (cy - 1) * W + cx)) {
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
    this.markRecipeTriggered('water-lava');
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

  /** Hojas: arden despacio en su sitio y al consumirse quedan como carbón. */
  private burnLeaves(x: number, y: number, i: number): boolean {
    const W = this.width;
    const H = this.height;
    const source = this.touchesOilIgnition(x, y);
    if (this.fireLife[i] === 0) {
      if (source && Math.random() < (source === 'lava' ? 0.06 : 0.03)) {
        this.fireLife[i] = 150 + Math.floor(Math.random() * 100);
      }
      return false;
    }

    const neighbors: Array<[number, number]> = [
      [x, y - 1],
      [x - 1, y],
      [x + 1, y],
      [x, y + 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
      const ni = ny * W + nx;
      const m = this.mat[ni];
      if (m === WATER) {
        this.fireLife[i] = 0;
        return false;
      }
      if (m === LEAVES && this.fireLife[ni] === 0 && Math.random() < 0.012) {
        this.fireLife[ni] = 150 + Math.floor(Math.random() * 100);
      } else if (m === EMPTY && this.filterMask[ni] === 0 && Math.random() < 0.035) {
        this.mat[ni] = FIRE;
        this.fireLife[ni] = 38 + Math.floor(Math.random() * 36);
        this.colR[ni] = 255;
        this.colG[ni] = 210;
        this.colB[ni] = 90;
        this.vx[ni] = (Math.random() - 0.5) * 0.4;
        this.vy[ni] = -0.35 - Math.random() * 0.35;
        this.waterDir[ni] = Math.random() < 0.5 ? -1 : 1;
        this.remX[ni] = 0;
        this.remY[ni] = 0;
        this.updated[ni] = this.tickStamp;
        this.addCount(FIRE, 1);
      }
    }

    this.fireLife[i] -= 1;
    if (this.fireLife[i] > 0) return false;

    const c = this.sampleColor(COAL, x, y);
    this.mat[i] = COAL;
    this.colR[i] = c.r;
    this.colG[i] = c.g;
    this.colB[i] = c.b;
    this.vx[i] = 0;
    this.vy[i] = 0.2;
    this.addCount(LEAVES, -1);
    this.addCount(COAL, 1);
    this.updated[i] = this.tickStamp;
    this.markRecipeTriggered('leaves-lava');
    return true;
  }

  /** Hojas en contacto con agua se humedecen, consumen el agua tocada y se convierten en Compost pesado verde oscuro. */
  private soakLeavesToCompost(x: number, y: number, i: number): boolean {
    const W = this.width;
    const H = this.height;
    let waterIdx = -1;
    if (y + 1 < H && this.mat[(y + 1) * W + x] === WATER) waterIdx = (y + 1) * W + x;
    else if (y > 0 && this.mat[(y - 1) * W + x] === WATER) waterIdx = (y - 1) * W + x;
    else if (x > 0 && this.mat[y * W + (x - 1)] === WATER) waterIdx = y * W + (x - 1);
    else if (x + 1 < W && this.mat[y * W + (x + 1)] === WATER) waterIdx = y * W + (x + 1);

    if (waterIdx === -1) return false;
    this.fireLife[i] = 0;
    if (Math.random() >= 0.03) return false;

    this.mat[waterIdx] = EMPTY;
    this.vx[waterIdx] = 0;
    this.vy[waterIdx] = 0;
    this.remX[waterIdx] = 0;
    this.remY[waterIdx] = 0;
    this.waterDir[waterIdx] = 0;
    this.fireLife[waterIdx] = 0;
    this.addCount(WATER, -1);
    this.updated[waterIdx] = this.tickStamp;

    const c = this.sampleColor(COMPOST, x, y);
    this.mat[i] = COMPOST;
    this.colR[i] = c.r;
    this.colG[i] = c.g;
    this.colB[i] = c.b;
    this.vx[i] = 0;
    this.vy[i] = 0.2;
    this.remX[i] = 0;
    this.remY[i] = 0;
    this.addCount(LEAVES, -1);
    this.addCount(COMPOST, 1);
    this.updated[i] = this.tickStamp;
    this.markRecipeTriggered('leaves-water');
    return true;
  }

  /** Vector de gravedad redondeado a las 8 direcciones de la rejilla */
  private gridDown(): [number, number] {
    return this.gravityAngle === 0 ? [0, 1] : [Math.round(this.gravX), Math.round(this.gravY)];
  }

  /** Mueve la partícula si el destino la admite; devuelve el nuevo índice o -1 */
  private tryMoveFluid(i: number, x: number, y: number): number {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return -1;
    const j = y * this.width + x;
    const m = this.mat[i];
    const target = this.mat[j];
    // El gas sube atravesando líquidos, granos y vapor; el ácido solo cae por aire y gases
    const passable =
      this.gateMask[j] !== 2 &&
      (m === GAS
        ? target !== GAS && target !== FIRE && target !== SPARK && target !== WALL && target !== CONVEYOR
        : target === EMPTY || target === GAS);
    if (!passable || !this.canSwapMove(i, j)) return -1;
    this.swapCells(i, j);
    if (this.mat[j] !== m) return -1;
    this.updated[j] = this.tickStamp;
    return j;
  }

  /** Vecino (4 direcciones) que el ácido puede disolver, o -1 */
  private findAcidTarget(x: number, y: number): number {
    let found = -1;
    for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= this.width || ny < 0 || ny >= this.height) continue;
      const j = ny * this.width + nx;
      const m = this.mat[j];
      if (m === ROCK) {
        if (this.sieveZone[j] !== 0) return j;
        continue;
      }
      if (found < 0 && m !== EMPTY && m !== WALL && m !== CONVEYOR && m !== ACID && m !== GAS && m !== IRON && m !== COPPER && m !== OBSIDIAN && m !== MOLTEN_OBSIDIAN && m !== MUD) found = j;
    }
    return found;
  }

  private transmute(i: number, material: typeof GAS | typeof ACID, x: number, y: number): void {
    this.addCount(this.mat[i], -1);
    this.addCount(material, 1);
    const c = this.sampleColor(material, x, y);
    this.mat[i] = material;
    this.colR[i] = c.r;
    this.colG[i] = c.g;
    this.colB[i] = c.b;
    if (material === GAS) {
      this.vx[i] = (Math.random() - 0.5) * 0.6;
      this.vy[i] = -0.4;
    } else {
      this.vx[i] = 0;
      this.vy[i] = 0.2;
      this.waterDir[i] = Math.random() < 0.5 ? -1 : 1;
    }
    this.remX[i] = 0;
    this.remY[i] = 0;
    this.fireLife[i] = 0;
    this.condenseTimer[i] = 0;
    this.updated[i] = this.tickStamp;
  }

  /** Sólidos metálicos/cristalinos (Oro, Cuarzo, Hierro, Cobre, Obsidiana): flotan en lava y se funden tras un tiempo */
  private stepMeltableOre(x: number, y: number, i: number, mat: PaintableMat): void {
    const W = this.width;
    const H = this.height;
    let touchingLava = false;
    if (y > 0 && this.mat[(y - 1) * W + x] === LAVA) touchingLava = true;
    else if (y + 1 < H && this.mat[(y + 1) * W + x] === LAVA) touchingLava = true;
    else if (x > 0 && this.mat[y * W + (x - 1)] === LAVA) touchingLava = true;
    else if (x + 1 < W && this.mat[y * W + (x + 1)] === LAVA) touchingLava = true;

    if (touchingLava) {
      if (this.fireLife[i] === 0) {
        this.fireLife[i] =
          mat === QUARTZ
            ? 140 + Math.floor(Math.random() * 60)
            : mat === GOLD
              ? 170 + Math.floor(Math.random() * 60)
              : mat === COPPER
                ? 200 + Math.floor(Math.random() * 55)
                : 220 + Math.floor(Math.random() * 35);
      } else if ((mat !== IRON && mat !== OBSIDIAN) || Math.random() < (mat === OBSIDIAN ? 0.55 : 0.65)) {
        this.fireLife[i] -= 1;
        if (this.fireLife[i] === 0) {
          const molten = moltenFormOf(mat);
          if (molten !== null) {
            const c = this.sampleColor(molten, x, y);
            this.addCount(mat, -1);
            this.addCount(molten, 1);
            this.mat[i] = molten;
            this.colR[i] = c.r;
            this.colG[i] = c.g;
            this.colB[i] = c.b;
            this.vx[i] = 0;
            this.vy[i] = 0.15;
            this.remX[i] = 0;
            this.remY[i] = 0;
            this.waterDir[i] = Math.random() < 0.5 ? -1 : 1;
            this.fireLife[i] = 0;
            this.updated[i] = this.tickStamp;
            if (molten === MOLTEN_GOLD) this.markRecipeTriggered('gold-lava');
            else if (molten === MOLTEN_QUARTZ) this.markRecipeTriggered('quartz-lava');
            else if (molten === MOLTEN_IRON) this.markRecipeTriggered('iron-lava');
            else if (molten === MOLTEN_COPPER) this.markRecipeTriggered('copper-lava');
            else if (molten === MOLTEN_OBSIDIAN) this.markRecipeTriggered('obsidian-lava');
            return;
          }
        }
      }
    } else if (this.fireLife[i] > 0 && Math.random() < 0.02) {
      this.fireLife[i] = this.fireLife[i] >= 250 ? 0 : this.fireLife[i] + 1;
    }

    const [gdx, gdy] = this.gridDown();
    const ux = x - gdx;
    const uy = y - gdy;
    // Si quedó sumergido en lava, flota subiendo suavemente hacia la superficie
    if (ux >= 0 && ux < W && uy >= 0 && uy < H) {
      const upIdx = uy * W + ux;
      if (this.mat[upIdx] === LAVA && this.canSwapMove(i, upIdx)) {
        if (Math.random() < 0.42) {
          this.swapCells(i, upIdx);
          this.vx[upIdx] = 0;
          this.vy[upIdx] = 0;
          this.remX[upIdx] = 0;
          this.remY[upIdx] = 0;
        }
        return;
      }
      const side = ((this.tickCount + x + y) & 1) === 0 ? -1 : 1;
      for (const s of [side, -side]) {
        const dux = ux - gdy * s;
        const duy = uy + gdx * s;
        if (dux < 0 || dux >= W || duy < 0 || duy >= H) continue;
        const diagUpIdx = duy * W + dux;
        if (this.mat[diagUpIdx] === LAVA && this.canSwapMove(i, diagUpIdx)) {
          if (Math.random() < 0.3) {
            this.swapCells(i, diagUpIdx);
            this.vx[diagUpIdx] = 0;
            this.vy[diagUpIdx] = 0;
            this.remX[diagUpIdx] = 0;
            this.remY[diagUpIdx] = 0;
          }
          return;
        }
      }
    }

    // Si descansa sobre la superficie de lava, se queda flotando y apenas se acomoda de lado
    const bx = x + gdx;
    const by = y + gdy;
    if (bx >= 0 && bx < W && by >= 0 && by < H && this.mat[by * W + bx] === LAVA) {
      this.vx[i] = 0;
      this.vy[i] = 0;
      this.remX[i] = 0;
      this.remY[i] = 0;
      if (Math.random() < 0.08) {
        const side = Math.random() < 0.5 ? -1 : 1;
        for (const s of [side, -side]) {
          const sx = x - gdy * s;
          const sy = y + gdx * s;
          if (sx < 0 || sx >= W || sy < 0 || sy >= H) continue;
          const si = sy * W + sx;
          if (this.mat[si] === EMPTY && this.canEnterEmpty(mat, si)) {
            this.swapCells(i, si);
            return;
          }
        }
      }
      return;
    }

    if (this.gravityAngle === 0) {
      this.stepSand(x, y, i);
    } else {
      this.stepSandTilted(x, y, i);
    }
  }

  /** Líquidos fundidos (Oro/Cuarzo/Hierro/Cobre Liq): pesados, se hunden en la lava y se nivelan al fondo */
  private stepMoltenLiquid(x: number, y: number, i: number, mat: PaintableMat): void {
    const W = this.width;
    const H = this.height;
    const canEnter = (src: number, dst: number): boolean => {
      const m = this.mat[dst];
      if (
        m !== EMPTY &&
        m !== LAVA &&
        m !== WATER &&
        m !== OIL &&
        m !== ACID &&
        m !== GAS &&
        m !== STEAM
      ) {
        return false;
      }
      return this.canSwapMove(src, dst);
    };

    let pref = this.waterDir[i];
    if (pref === 0) {
      pref = ((x + y) & 1) === 0 ? -1 : 1;
      this.waterDir[i] = pref;
    }

    const dirs =
      this.gravityAngle === 0
        ? ([[0, 1], [pref, 1], [-pref, 1]] as const)
        : this.pickDownhillNeighbors(this.gravDownDirs, pref);

    const [pDx, pDy] = dirs[0];
    const pNx = x + pDx;
    const pNy = y + pDy;
    if (pNx >= 0 && pNx < W && pNy >= 0 && pNy < H) {
      const downIdx = pNy * W + pNx;
      if (canEnter(i, downIdx)) {
        const tm = this.mat[downIdx];
        if (tm === EMPTY) {
          this.remX[i] = 0;
          const prevSpeed = Math.hypot(this.vx[i], this.vy[i]);
          const gStep = prevSpeed === 0 ? 0.14 * (0.2 + Math.random() * 1.6) : 0.14 * (0.75 + Math.random() * 0.5);
          const speed = Math.min(2.0, prevSpeed + gStep);
          this.vx[i] = this.gravX * speed;
          this.vy[i] = this.gravY * speed;
          this.remY[i] = 0;
          const f = Math.floor(speed);
          const steps = Math.max(1, f + (Math.random() < speed - f ? 1 : 0));
          let cx = x;
          let cy = y;
          let ci = i;
          for (let k = 0; k < steps; k++) {
            const nx = cx + pDx;
            const ny = cy + pDy;
            if (nx < 0 || nx >= W || ny < 0 || ny >= H) break;
            const ni = ny * W + nx;
            if (this.mat[ni] === EMPTY && this.canSwapMove(ci, ni)) {
              this.swapCells(ci, ni);
              cx = nx;
              cy = ny;
              ci = ni;
            } else {
              this.vx[ci] = 0;
              this.vy[ci] = 0;
              break;
            }
          }
          return;
        }
        // Hundirse suavemente atravesando lava, agua, aceite, ácido o gases
        const sinkRate = tm === LAVA ? 0.55 : tm === WATER || tm === OIL || tm === ACID ? 0.75 : 1.0;
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.remY[i] += sinkRate;
        if (this.remY[i] >= 1) {
          this.remY[i] = 0;
          this.swapCells(i, downIdx);
        }
        return;
      }
    }

    this.vx[i] = 0;
    this.vy[i] = 0;
    this.remY[i] = 0;

    // Deslizar en diagonal hacia abajo (también atravesando lava/líquidos más ligeros)
    for (let k = 1; k < Math.min(3, dirs.length); k++) {
      const [dx, dy] = dirs[k];
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
      const ni = ny * W + nx;
      if (canEnter(i, ni)) {
        const rate = this.mat[ni] === EMPTY ? 0.6 : 0.45;
        this.remX[i] += rate;
        if (this.remX[i] >= 1) {
          this.remX[i] = 0;
          if (k === 2) this.waterDir[i] = -pref;
          this.swapCells(i, ni);
        }
        return;
      }
    }

    // Nivelarse en el fondo (por debajo de la lava si está sumergido)
    const tx = this.gravityAngle === 0 ? -1 : this.gravTanX;
    const ty = this.gravityAngle === 0 ? 0 : this.gravTanY;
    const [gdx, gdy] = this.gridDown();
    const ux = x - gdx;
    const uy = y - gdy;
    const buried = ux >= 0 && ux < W && uy >= 0 && uy < H && this.mat[uy * W + ux] === mat;

    const tanStep = (dir: number): { nx: number; ny: number; idx: number } | null => {
      const nx = x + Math.round(tx * dir);
      const ny = y + Math.round(ty * dir);
      if ((nx === x && ny === y) || nx < 0 || nx >= W || ny < 0 || ny >= H) return null;
      return { nx, ny, idx: ny * W + nx };
    };
    const leftAdj = tanStep(-1);
    const rightAdj = tanStep(1);
    const leftOpen = leftAdj !== null && canEnter(i, leftAdj.idx);
    const rightOpen = rightAdj !== null && canEnter(i, rightAdj.idx);
    if (buried && !leftOpen && !rightOpen) {
      this.remX[i] = 0;
      return;
    }

    const scanSide = (dir: number): { dropDist: number; firstIdx: number } => {
      let firstIdx = -1;
      let lastX = x;
      let lastY = y;
      for (let step = 1; step <= 32; step++) {
        const sx = Math.round(x + tx * dir * step);
        const sy = Math.round(y + ty * dir * step);
        if (sx < 0 || sx >= W || sy < 0 || sy >= H) break;
        if (sx === lastX && sy === lastY) continue;
        const prevIdx = lastY * W + lastX;
        const sIdx = sy * W + sx;
        if (this.isDiagonalWallPinch(prevIdx, sIdx, mat)) break;
        lastX = sx;
        lastY = sy;
        const sm = this.mat[sIdx];
        if (
          this.gateMask[sIdx] === 2 ||
          this.rigidMask[sIdx] !== 0 ||
          (sm !== mat && sm !== EMPTY && sm !== LAVA && sm !== WATER && sm !== OIL && sm !== ACID && sm !== GAS && sm !== STEAM)
        ) {
          break;
        }
        const fm = this.filterMask[sIdx];
        if (fm !== 0 && !(fm & (1 << mat))) break;
        if (sm !== mat) {
          if (sm === EMPTY && !this.canEnterEmpty(mat, sIdx)) break;
          if (firstIdx === -1) firstIdx = sIdx;
          const dx = sx + gdx;
          const dy = sy + gdy;
          if (dx >= 0 && dx < W && dy >= 0 && dy < H && canEnter(sIdx, dy * W + dx)) {
            return { dropDist: step, firstIdx };
          }
        }
      }
      return { dropDist: -1, firstIdx };
    };

    const leftScan = scanSide(-1);
    const rightScan = scanSide(1);
    let chosenDir = 0;
    let targetIdx = -1;
    if (leftScan.dropDist !== -1 && rightScan.dropDist !== -1) {
      if (leftScan.dropDist < rightScan.dropDist) {
        chosenDir = -1;
        targetIdx = leftScan.firstIdx;
      } else if (rightScan.dropDist < leftScan.dropDist) {
        chosenDir = 1;
        targetIdx = rightScan.firstIdx;
      } else {
        chosenDir = pref;
        targetIdx = pref === -1 ? leftScan.firstIdx : rightScan.firstIdx;
      }
    } else if (leftScan.dropDist !== -1) {
      chosenDir = -1;
      targetIdx = leftScan.firstIdx;
    } else if (rightScan.dropDist !== -1) {
      chosenDir = 1;
      targetIdx = rightScan.firstIdx;
    }

    if (chosenDir !== 0 && targetIdx !== -1) {
      this.waterDir[i] = chosenDir;
      const adj = chosenDir === -1 ? leftAdj : rightAdj;
      if (adj && canEnter(i, adj.idx)) {
        const rate = this.mat[adj.idx] === EMPTY ? 0.38 : 0.26;
        this.remX[i] += rate;
        if (this.remX[i] >= 1) {
          this.remX[i] = 0;
          this.swapCells(i, adj.idx);
        }
      } else if (!buried && this.canSwapMove(i, targetIdx)) {
        this.remX[i] += 0.16;
        if (this.remX[i] >= 1) {
          this.remX[i] = 0;
          this.swapCells(i, targetIdx);
        }
      }
      return;
    }

    if (!buried && (leftOpen || rightOpen)) {
      const adjPref = pref === -1 ? leftAdj : rightAdj;
      const adjOpp = pref === -1 ? rightAdj : leftAdj;
      if (adjPref && canEnter(i, adjPref.idx)) {
        this.remX[i] += this.mat[adjPref.idx] === EMPTY ? 0.2 : 0.14;
        if (this.remX[i] >= 1) {
          this.remX[i] = 0;
          this.swapCells(i, adjPref.idx);
        }
        return;
      }
      if (adjOpp && canEnter(i, adjOpp.idx)) {
        this.waterDir[i] = -pref;
        this.remX[i] += this.mat[adjOpp.idx] === EMPTY ? 0.2 : 0.14;
        if (this.remX[i] >= 1) {
          this.remX[i] = 0;
          this.swapCells(i, adjOpp.idx);
        }
        return;
      }
    }
    this.remX[i] = 0;
  }

  /**
   * El desgaste se acumula en la roca (`fireLife`) y solo lo aplica uno de sus vecinos de ácido,
   * así no arrastra progreso de rocas anteriores ni se acelera al sumergirla.
   * Devuelve true si la roca se disolvió y el ácido se volvió gas.
   */
  private corrodeRock(acid: number, rock: number, x: number, y: number): boolean {
    const W = this.width;
    const rx = rock % W;
    const lead = [rock - W, rx > 0 ? rock - 1 : -1, rx < W - 1 ? rock + 1 : -1, rock + W].find(
      (n) => n >= 0 && n < this.size && this.mat[n] === ACID,
    );
    if (lead !== acid) return false;
    if (this.sieveZone[rock] === 0) return false;
    if (this.fireLife[rock] === 0) {
      this.fireLife[rock] = 30 + Math.floor(Math.random() * 30);
      return false;
    }
    // Un punto de desgaste cada 3 ticks dentro del tamiz
    if (this.tickCount % 3 !== 0) return false;
    this.fireLife[rock] -= 1;
    if (this.fireLife[rock] > 0) return false;
    this.reactRock(rock);
    this.transmute(acid, GAS, x, y);
    this.markRecipeTriggered('sieve-rock-acid');
    return true;
  }

  /**
   * Solo dentro de un tamiz: 4 rocas y 4 ácidos dan 2 hierro, 1 cobre, 1 lodo y 4 gas.
   * El producto queda donde estaba la roca y desde ahí atraviesa la malla.
   */
  private reactRock(rock: number): void {
    this.clearCell(rock);
    const product = SIEVE_ROCK_PRODUCTS[this.rockYield++ % SIEVE_ROCK_PRODUCTS.length];
    this.setSieveProduct(rock, product, rock % this.width, Math.floor(rock / this.width));
  }

  /** Ácido: líquido que tarda un instante en disolver un píxel y entonces se vuelve gas */
  private stepAcid(x: number, y: number, i: number): void {
    const [dx, dy] = this.gridDown();
    const target = this.findAcidTarget(x, y);

    if (target >= 0 && this.mat[target] === ROCK) {
      this.fireLife[i] = 0;
      if (this.corrodeRock(i, target, x, y)) return;
    } else if (this.fireLife[i] > 0) {
      this.fireLife[i] -= 1;
      if (this.fireLife[i] === 0 && target >= 0) {
        this.clearCell(target);
        this.transmute(i, GAS, x, y);
        return;
      }
    } else if (target >= 0) {
      this.fireLife[i] = 20 + Math.floor(Math.random() * 20);
    }

    // Caída (hasta 2 celdas) y nivelado, también mientras reacciona
    let j = this.tryMoveFluid(i, x + dx, y + dy);
    if (j >= 0) {
      if (Math.random() < 0.5) {
        this.tryMoveFluid(j, x + dx * 2, y + dy * 2);
      }
      return;
    }

    const side = Math.random() < 0.5 ? -1 : 1;
    for (const s of [side, -side]) {
      if (this.tryMoveFluid(i, x + dx - dy * s, y + dy + dx * s) >= 0) return;
    }
    for (const s of [side, -side]) {
      let cur = i;
      for (let k = 1; k <= 3; k++) {
        j = this.tryMoveFluid(cur, x - dy * s * k, y + dx * s * k);
        if (j < 0) break;
        cur = j;
      }
      if (cur !== i) return;
    }
  }

  /** Gas: sube por encima del vapor, no se disipa y estalla al tocar fuego o lava */
  private stepGas(x: number, y: number, i: number): void {
    const W = this.width;
    const H = this.height;
    // fireLife > 0: la onda de ignición ya alcanzó este píxel
    let ignited = this.fireLife[i] > 0;
    for (const [ox, oy] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) {
      const nx = x + ox;
      const ny = y + oy;
      if (ignited || nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
      const j = ny * W + nx;
      const m = this.mat[j];
      ignited = m === FIRE || m === LAVA || (m === LEAVES && this.fireLife[j] > 0);
    }
    if (ignited) {
      this.spreadIgnition(x, y);
      this.explodeGas(i, x, y);
      return;
    }

    if (this.tickSnowCondensation(i, x, y)) {
      if (this.gasCondenseCount++ % 3 < 2) {
        this.transmute(i, ACID, x, y);
        this.markRecipeTriggered('gas-snow');
      } else {
        this.clearCell(i);
      }
      return;
    }

    const [dx, dy] = this.gridDown();
    if (this.tryMoveFluid(i, x - dx, y - dy) >= 0) return;
    const side = Math.random() < 0.5 ? -1 : 1;
    for (const s of [side, -side]) {
      if (this.tryMoveFluid(i, x - dx - dy * s, y - dy + dx * s) >= 0) return;
    }
    if (Math.random() < 0.6) {
      this.tryMoveFluid(i, x - dy * side, y + dx * side);
    }
  }

  /** El frente avanza hasta 2 píxeles por paso: esos gases estallan en el siguiente */
  private spreadIgnition(x: number, y: number): void {
    for (let ny = Math.max(0, y - 2); ny <= Math.min(this.height - 1, y + 2); ny++) {
      for (let nx = Math.max(0, x - 2); nx <= Math.min(this.width - 1, x + 2); nx++) {
        const j = ny * this.width + nx;
        if (this.mat[j] !== GAS || this.fireLife[j] > 0) continue;
        this.fireLife[j] = 1;
        this.updated[j] = this.tickStamp;
      }
    }
  }

  /** Estallido caótico del gas: chispas como las del Mix, en rojos y verdes amarillentos */
  private explodeGas(i: number, x: number, y: number): void {
    this.burstSpark(i, Math.random() * Math.PI * 2);

    const angle = Math.random() * Math.PI * 2;
    const nx = x + Math.round(Math.cos(angle) * 2);
    const ny = y + Math.round(Math.sin(angle) * 2);
    if (nx >= 0 && nx < this.width && ny >= 0 && ny < this.height) {
      const j = ny * this.width + nx;
      if (this.mat[j] === EMPTY && this.filterMask[j] === 0 && this.gateMask[j] === 0 && Math.random() < 0.6) this.burstSpark(j, angle);
    }

    if (this.tickCount - this.lastBlastTick >= 4) {
      this.lastBlastTick = this.tickCount;
      this.shockwave(x, y);
    }
  }

  private burstSpark(i: number, angle: number): void {
    if (this.mat[i] !== EMPTY) this.addCount(this.mat[i], -1);
    const c = GAS_BURST_PALETTE[Math.floor(Math.random() * GAS_BURST_PALETTE.length)];
    // Algunas quedan como llama para prender aceite y hojas
    const material = Math.random() < 0.2 ? FIRE : SPARK;
    const speed = 0.8 + Math.random() * 1.6;
    this.mat[i] = material;
    this.addCount(material, 1);
    this.colR[i] = c.r;
    this.colG[i] = c.g;
    this.colB[i] = c.b;
    this.fireLife[i] = 18 + Math.floor(Math.random() * 34);
    this.vx[i] = Math.cos(angle) * speed - this.gravX * 0.5;
    this.vy[i] = Math.sin(angle) * speed - this.gravY * 0.5;
    this.remX[i] = 0;
    this.remY[i] = 0;
    this.updated[i] = this.tickStamp;
  }

  /** Onda expansiva radial: lanza hacia fuera las partículas que están en el aire */
  private shockwave(x: number, y: number): void {
    const W = this.width;
    const H = this.height;
    const [dx, dy] = this.gridDown();
    const radius = 14;
    // Del borde hacia dentro, para que las exteriores dejen sitio a las interiores
    for (let ring = radius; ring >= 1; ring--) {
      for (let oy = -ring; oy <= ring; oy++) {
        for (let ox = -ring; ox <= ring; ox++) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== ring) continue;
          const sx = x + ox;
          const sy = y + oy;
          if (sx < 0 || sx >= W || sy < 0 || sy >= H) continue;
          let i = sy * W + sx;
          const m = this.mat[i];
          if (!isLooseMat(m)) continue;
          if (m !== STEAM && m !== GAS) {
            const bx = sx + dx;
            const by = sy + dy;
            if (bx < 0 || bx >= W || by < 0 || by >= H || this.mat[by * W + bx] !== EMPTY) continue;
          }
          const dist = Math.hypot(ox, oy);
          const ux = ox / dist + (Math.random() - 0.5) * 0.6;
          const uy = oy / dist + (Math.random() - 0.5) * 0.6;
          const reach = Math.round((radius - ring) * 0.5 * (0.5 + Math.random())) + 1;
          for (let step = 1; step <= reach; step++) {
            const tx = sx + Math.round(ux * step);
            const ty = sy + Math.round(uy * step);
            if (tx < 0 || tx >= W || ty < 0 || ty >= H) break;
            const t = ty * W + tx;
            if (t === i) continue;
            if (this.mat[t] !== EMPTY || !this.canSwapMove(i, t)) break;
            this.swapCells(i, t);
            if ((this.mat[t] as number) !== m) break;
            i = t;
          }
          this.vx[i] = ux * 1.8;
          this.vy[i] = uy * 1.8;
          this.updated[i] = this.tickStamp;
        }
      }
    }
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
      const gStep = this.vy[ci] === 0 ? 0.16 * (0.2 + Math.random() * 1.6) : 0.16 * (0.75 + Math.random() * 0.5);
      const ny = Math.min(2.4, this.vy[ci] + gStep);
      this.vy[ci] = ny;
      this.remY[ci] = 0;
      const f = Math.floor(ny);
      const moveY = Math.max(1, f + (Math.random() < ny - f ? 1 : 0));

      for (let k = 0; k < moveY; k++) {
        const targetY = cy + 1;
        if (targetY >= H) {
          this.vy[ci] = 0;
          break;
        }
        const downIdx = targetY * W + cx;
        if (this.canEnterEmpty(WATER, downIdx)) {
          this.swapCells(ci, downIdx);
          cy = targetY;
          ci = downIdx;
        } else {
          this.vy[ci] = 0;
          break;
        }
      }
      return;
    }

    // Water is denser than OIL, MIX, and LEAVES: sink gently underneath them so they float cleanly on top
    if (cy + 1 < H) {
      const downIdx = (cy + 1) * W + cx;
      const dm = this.mat[downIdx];
      if ((dm === OIL || dm === MIX || dm === LEAVES) && this.canSwapMove(ci, downIdx) && this.canWaterDisplace(ci, downIdx)) {
        if (Math.random() < (dm === MIX || dm === LEAVES ? 0.55 : 0.65)) {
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

    // Try diagonal down calmly first (including sinking diagonally under OIL, MIX, or LEAVES)
    if (cy + 1 < H) {
      const d1x = cx + pref;
      const d2x = cx - pref;
      const nextRow = (cy + 1) * W;

      if (
        d1x >= 0 &&
        d1x < W &&
        (this.canEnterEmptyFrom(ci, WATER, nextRow + d1x) ||
          ((this.mat[nextRow + d1x] === OIL || this.mat[nextRow + d1x] === MIX || this.mat[nextRow + d1x] === LEAVES) &&
            this.canSwapMove(ci, nextRow + d1x) &&
            this.canWaterDisplace(ci, nextRow + d1x)))
      ) {
        this.remX[ci] = 0;
        this.swapCells(ci, nextRow + d1x);
        return;
      }
      if (
        d2x >= 0 &&
        d2x < W &&
        (this.canEnterEmptyFrom(ci, WATER, nextRow + d2x) ||
          ((this.mat[nextRow + d2x] === OIL || this.mat[nextRow + d2x] === MIX || this.mat[nextRow + d2x] === LEAVES) &&
            this.canSwapMove(ci, nextRow + d2x) &&
            this.canWaterDisplace(ci, nextRow + d2x)))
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
          this.gateMask[sIdx] === 2 ||
          this.rigidMask[sIdx] !== 0 ||
          m === WALL ||
          m === CONVEYOR ||
          m === SAND ||
          m === SNOW ||
          m === LEAVES ||
          m === COAL ||
          m === ROCK ||
          isMeltableOre(m) ||
          m === COMPOST ||
          m === MIX ||
          m === LAVA ||
          isMoltenLiquid(m) ||
          m === OIL ||
          m === STEAM ||
          m === FIRE ||
          m === SPARK ||
          (fm !== 0 && !(fm & (1 << WATER)))
        )
          break;

        if (m === EMPTY) {
          if (!this.canEnterEmpty(WATER, sIdx)) break;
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
      const gStep = this.vy[ci] === 0 ? 0.1 * (0.2 + Math.random() * 1.6) : 0.1 * (0.75 + Math.random() * 0.5);
      const ny = Math.min(1.4, this.vy[ci] + gStep);
      this.vy[ci] = ny;
      this.remY[ci] = 0;
      const f = Math.floor(ny);
      const moveY = Math.max(1, f + (Math.random() < ny - f ? 1 : 0));

      for (let k = 0; k < moveY; k++) {
        const targetY = cy + 1;
        if (targetY >= H) {
          this.vy[ci] = 0;
          break;
        }
        const downIdx = targetY * W + cx;
        if (this.canEnterEmpty(LAVA, downIdx)) {
          this.swapCells(ci, downIdx);
          cy = targetY;
          ci = downIdx;
          this.reactLavaNeighbors(cx, cy);
        } else {
          this.vy[ci] = 0;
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

      if (d1x >= 0 && d1x < W && this.canEnterEmptyFrom(ci, LAVA, nextRow + d1x)) {
        this.remX[ci] += 0.45;
        if (this.remX[ci] >= 1) {
          this.remX[ci] = 0;
          this.swapCells(ci, nextRow + d1x);
          this.reactLavaNeighbors(d1x, cy + 1);
        }
        return;
      }
      if (d2x >= 0 && d2x < W && this.canEnterEmptyFrom(ci, LAVA, nextRow + d2x)) {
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
          this.gateMask[sIdx] === 2 ||
          this.rigidMask[sIdx] !== 0 ||
          m === WALL ||
          m === CONVEYOR ||
          m === SAND ||
          m === SNOW ||
          m === LEAVES ||
          m === COAL ||
          m === ROCK ||
          isMeltableOre(m) ||
          m === COMPOST ||
          m === MIX ||
          m === ACID ||
          m === GAS ||
          m === WATER ||
          m === OIL ||
          isMoltenLiquid(m) ||
          m === STEAM ||
          m === FIRE ||
          m === SPARK ||
          (fm !== 0 && !(fm & (1 << LAVA)))
        ) {
          break;
        }

        if (m === EMPTY) {
          if (!this.canEnterEmpty(LAVA, sIdx)) break;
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
      const gStep = this.vy[ci] === 0 ? 0.14 * (0.2 + Math.random() * 1.6) : 0.14 * (0.75 + Math.random() * 0.5);
      const ny = Math.min(2.0, this.vy[ci] + gStep);
      this.vy[ci] = ny;
      this.remY[ci] = 0;
      const f = Math.floor(ny);
      const moveY = Math.max(1, f + (Math.random() < ny - f ? 1 : 0));

      for (let k = 0; k < moveY; k++) {
        const targetY = cy + 1;
        if (targetY >= H) {
          this.vy[ci] = 0;
          break;
        }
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
          this.vy[ci] = 0;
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

      if (d1x >= 0 && d1x < W && this.canEnterEmptyFrom(ci, OIL, nextRow + d1x)) {
        this.remX[ci] = 0;
        this.swapCells(ci, nextRow + d1x);
        return;
      }
      if (d2x >= 0 && d2x < W && this.canEnterEmptyFrom(ci, OIL, nextRow + d2x)) {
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
          this.gateMask[sIdx] === 2 ||
          this.rigidMask[sIdx] !== 0 ||
          m === WALL ||
          m === CONVEYOR ||
          m === SAND ||
          m === SNOW ||
          m === LEAVES ||
          m === COAL ||
          m === ROCK ||
          isMeltableOre(m) ||
          m === COMPOST ||
          m === MIX ||
          m === ACID ||
          m === GAS ||
          m === WATER ||
          m === LAVA ||
          isMoltenLiquid(m) ||
          m === STEAM ||
          m === FIRE ||
          m === SPARK ||
          (fm !== 0 && !(fm & (1 << OIL)))
        ) {
          break;
        }

        if (m === EMPTY) {
          if (!this.canEnterEmpty(OIL, sIdx)) break;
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
      if (this.filterMask[ni] !== 0 || this.gateMask[ni] === 2) continue;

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
  /**
   * El agua solo se mete bajo un Mix a flote: una vez por paso y sin más agua encima de ella.
   * El Mix sumergido no lo mueve el agua; sube por su cuenta (`riseMix`).
   */
  private canWaterDisplace(water: number, target: number): boolean {
    if (this.mat[target] !== MIX) return true;
    if (this.updated[target] === this.tickStamp) return false;
    const [dx, dy] = this.gridDown();
    const x = (water % this.width) - dx;
    const y = ((water / this.width) | 0) - dy;
    return x < 0 || x >= this.width || y < 0 || y >= this.height || this.mat[y * this.width + x] !== WATER;
  }

  /** Mix sumergido: sube como cae la nieve en el aire, con un vaivén errático */
  private riseMix(x: number, y: number, i: number): boolean {
    const [dx, dy] = this.gridDown();
    const at = (cx: number, cy: number) =>
      cx < 0 || cx >= this.width || cy < 0 || cy >= this.height ? -1 : cy * this.width + cx;
    const free = (from: number, to: number) => to >= 0 && this.mat[to] === WATER && this.canSwapMove(from, to);
    if (!free(i, at(x - dx, y - dy))) return false;

    // Bajo el agua `vy` guarda la rapidez de subida y `vx` la deriva lateral
    this.vy[i] = Math.min(0.62, Math.max(0, this.vy[i]) + 0.025);
    this.vx[i] = this.vx[i] * 0.9 + (Math.random() - 0.5) * 0.16;
    const accX = this.remX[i] + this.vx[i];
    const accY = this.remY[i] + this.vy[i];
    const side = Math.trunc(accX);
    const up = Math.trunc(accY);
    this.remX[i] = accX - side;
    this.remY[i] = accY - up;

    let cx = x;
    let cy = y;
    let ci = i;
    if (side !== 0) {
      const sx = x - dy * Math.sign(side);
      const sy = y + dx * Math.sign(side);
      const to = at(sx, sy);
      if (free(ci, to)) {
        this.swapCells(ci, to);
        cx = sx;
        cy = sy;
        ci = to;
      }
    }
    if (up > 0) {
      const to = at(cx - dx, cy - dy);
      if (free(ci, to)) this.swapCells(ci, to);
    }
    // Aunque no avance este paso, el agua no vuelve a moverlo
    this.updated[i] = this.tickStamp;
    this.updated[ci] = this.tickStamp;
    return true;
  }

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
    if (this.trySproutMixOnFertilizer(cx, cy, ci)) return;

    // Handle upward launch arc (e.g. expelled from a hopper)
    if (this.vy[ci] < 0) {
      const ny = this.vy[ci] + 0.06;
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
      if (moveY < 0) {
        const stepsUp = Math.min(2, Math.abs(moveY));
        for (let k = 0; k < stepsUp; k++) {
          const targetY = cy - 1;
          if (targetY < 0) {
            this.vy[ci] = 0;
            this.remY[ci] = 0;
            break;
          }
          const uIdx = targetY * W + cx;
          if (this.canEnterEmpty(MIX, uIdx) || (this.mat[uIdx] === WATER && this.canSwapMove(ci, uIdx))) {
            this.swapCells(ci, uIdx);
            cy = targetY;
            ci = uIdx;
          } else {
            const upMat = this.mat[uIdx];
            let slipped = false;
            if (upMat !== WALL && upMat !== CONVEYOR) {
              const pref = ((this.tickCount + cx + cy) & 1) === 0 ? -1 : 1;
              for (let s = 0; s < 2; s++) {
                const dx = cx + (s === 0 ? pref : -pref);
                if (dx < 0 || dx >= W) continue;
                const dIdx = targetY * W + dx;
                if (this.canEnterEmpty(MIX, dIdx) || (this.mat[dIdx] === WATER && this.canSwapMove(ci, dIdx))) {
                  this.swapCells(ci, dIdx);
                  cx = dx;
                  cy = targetY;
                  ci = dIdx;
                  slipped = true;
                  break;
                }
              }
            }
            if (!slipped && this.vy[ci] < -0.45 && upMat !== WALL && upMat !== CONVEYOR && this.gateMask[uIdx] !== 2 && isLooseMat(upMat) && this.hopperMask[uIdx] === 0 && targetY > 0) {
              const pref = ((this.tickCount + cx + cy) & 1) === 0 ? -1 : 1;
              const pushY = targetY - 1;
              const pushXs = [cx + pref, cx - pref, cx];
              for (let p = 0; p < 3; p++) {
                const px = pushXs[p];
                if (px < 0 || px >= W) continue;
                if (px !== cx && (this.mat[targetY * W + px] === WALL || this.mat[targetY * W + px] === CONVEYOR || this.gateMask[targetY * W + px] === 2)) continue;
                const pushIdx = pushY * W + px;
                if (this.hopperMask[pushIdx] === 0 && this.mat[pushIdx] === EMPTY && this.canEnterEmpty(upMat, pushIdx) && !this.isDiagonalWallPinch(uIdx, pushIdx, upMat)) {
                  this.swapCells(uIdx, pushIdx);
                  this.vx[pushIdx] = px !== cx ? (px - cx) * (0.5 + Math.random() * 0.45) : (Math.random() - 0.5) * 0.75;
                  this.vy[pushIdx] = -0.45 - Math.random() * 0.25;
                  this.remX[pushIdx] = 0;
                  this.remY[pushIdx] = 0;
                  this.updated[pushIdx] = this.tickStamp;

                  this.swapCells(ci, uIdx);
                  cy = targetY;
                  ci = uIdx;
                  this.vy[ci] *= 0.85;
                  slipped = true;
                  break;
                }
              }
            }
            if (!slipped) {
              if (this.vy[uIdx] < 0) {
                this.remY[ci] = 0;
              } else {
                this.vy[ci] = 0;
                this.remY[ci] = 0;
              }
              break;
            }
          }
        }
      }
      return;
    }

    if (this.riseMix(cx, cy, ci)) return;

    const belowIdx = cy + 1 < H ? (cy + 1) * W + cx : -1;
    const belowMat = belowIdx !== -1 ? this.mat[belowIdx] : WALL;
    const belowEmpty = belowIdx !== -1 && this.canEnterEmpty(MIX, belowIdx);

    // Resting on WATER: float softly and slide gently into adjacent open surface cells
    if (belowMat === WATER) {
      if (
        this.hopperMask[belowIdx] >= 5 &&
        hopperModeOf(this.hopperMask[belowIdx]) === 'solid' &&
        this.isHopperInwardOpen(this.hopperInward[belowIdx], 'solid') &&
        this.canSwapMove(ci, belowIdx)
      ) {
        this.vy[ci] = 0;
        this.remY[ci] = 0;
        this.swapCells(ci, belowIdx);
        return;
      }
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
          if (this.canEnterEmptyFrom(ci, MIX, dIdx)) {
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
    const wasResting = this.vy[ci] === 0 && this.remY[ci] === 0;
    const ny = Math.min(0.3, this.vy[ci] + 0.011 * (0.85 + Math.random() * 0.3));
    const flutter = Math.sin(this.tickCount * 0.055 + x * 0.3 + y * 0.2) * 0.26;
    const nx = this.vx[ci] * 0.88 + flutter * 0.16;

    this.vy[ci] = ny;
    this.vx[ci] = nx;

    const baseRemY = wasResting ? Math.random() : this.remY[ci];
    const accX = this.remX[ci] + nx;
    const accY = baseRemY + ny;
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
    if (this.trySproutMixOnFertilizer(x, y, i)) return;

    if (this.riseMix(x, y, i)) return;

    const dirs = this.pickDownhillNeighbors(this.gravDownDirs, ((this.tickCount + x + y) & 1) === 0 ? -1 : 1);
    const [pDx, pDy] = dirs[0];
    const px = x + pDx;
    const py = y + pDy;
    const pIdx = px >= 0 && px < W && py >= 0 && py < H ? py * W + px : -1;
    const primaryEmpty = pIdx !== -1 && this.canEnterEmptyFrom(i, MIX, pIdx);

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
        if (this.canEnterEmptyFrom(res.ci, MIX, ni)) {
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
      if ((dm === EMPTY || dm === STEAM) && this.rigidMask[ni] === 0 && this.gateMask[ni] !== 2 && !this.isDiagonalWallPinch(ci, ni)) {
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
      if (this.gateMask[dstIdx] === 2) return false;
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

  /**
   * Acumula ~4 segundos (220–250 ticks a 60 Hz) en contacto con nieve antes de condensar.
   * Si pierde el contacto brevemente, el progreso se recupera poco a poco.
   */
  private tickSnowCondensation(i: number, x: number, y: number): boolean {
    if (!this.touchesSnow(x, y)) {
      if (this.condenseTimer[i] > 0 && Math.random() < 0.1) {
        this.condenseTimer[i] = this.condenseTimer[i] >= 250 ? 0 : this.condenseTimer[i] + 1;
      }
      return false;
    }
    if (this.condenseTimer[i] === 0) {
      this.condenseTimer[i] = 220 + Math.floor(Math.random() * 31);
      return false;
    }
    this.condenseTimer[i] -= 1;
    return this.condenseTimer[i] === 0;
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
    this.condenseTimer[idx] = 0;
    this.updated[idx] = this.tickStamp;
    this.markRecipeTriggered('steam-snow');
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

    if (this.tickSnowCondensation(ci, cx, cy)) {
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
          this.gateMask[sIdx] === 2 ||
          this.rigidMask[sIdx] !== 0 ||
          m === WALL ||
          m === CONVEYOR ||
          m === ACID ||
          m === GAS ||
          m === WATER ||
          m === LAVA ||
          (fm !== 0 && !(fm & (1 << STEAM)))
        ) {
          break;
        }

        if (m === EMPTY) {
          if (!this.canEnterEmpty(STEAM, sIdx)) break;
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
    const self = this.mat[i] as PaintableMat;
    if (self === LEAVES && this.soakLeavesToCompost(x, y, i)) return;
    const W = this.width;
    const H = this.height;
    const gx = this.gravX;
    const gy = this.gravY;

    if (self === LEAVES) {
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
    }

    const dirs = this.pickDownhillNeighbors(this.gravDownDirs, ((this.tickCount + x + y) & 1) === 0 ? -1 : 1);

    const [pDx, pDy] = dirs[0];
    const px = x + pDx;
    const py = y + pDy;
    const pIdx = px >= 0 && px < W && py >= 0 && py < H ? py * W + px : -1;

    if (self === LEAVES && pIdx !== -1 && this.mat[pIdx] === WATER && this.hopperMask[pIdx] === 0) {
      this.vx[i] = 0;
      this.vy[i] = 0;
      this.remX[i] = 0;
      this.remY[i] = 0;
      return;
    }

    if (self === LEAVES && pIdx !== -1 && isFertilizer(this.mat[pIdx]) && this.canPassFor(i, pIdx)) {
      if (Math.random() < 0.42) {
        this.vy[i] = 0;
        this.vx[i] = 0;
        this.swapCells(i, pIdx);
      }
      return;
    }

    const primaryOpen = pIdx !== -1 && this.canPassFor(i, pIdx);
    const inWater = self !== LEAVES && primaryOpen && this.mat[pIdx] === WATER;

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

    const res = this.advanceAlongVector(x, y, i, (src, dst) =>
      self === LEAVES
        ? this.hopperMask[dst] !== 0 && hopperModeOf(this.hopperMask[dst]) === 'solid'
          ? this.canPassFor(src, dst)
          : this.canEnterEmpty(LEAVES, dst)
        : this.canPassFor(src, dst)
    );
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
        if (dm === EMPTY && this.canEnterEmptyFrom(res.ci, self, ni)) {
          this.swapCells(res.ci, ni);
          return;
        }
        if (self !== LEAVES && dm === WATER && this.canSwapMove(res.ci, ni) && ((this.tickCount + x * 5 + y * 3) & 15) === 0) {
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
      pNx >= 0 && pNx < W && pNy >= 0 && pNy < H && this.canEnterEmptyFrom(ci, mat, pNy * W + pNx);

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

    // WATER is denser than OIL, MIX, and LEAVES: dive gently downhill through them so they float on top
    if (mat === WATER && pNx >= 0 && pNx < W && pNy >= 0 && pNy < H) {
      const pIdx = pNy * W + pNx;
      const pm = this.mat[pIdx];
      if ((pm === OIL || pm === MIX || pm === LEAVES) && this.canSwapMove(ci, pIdx) && (mat !== WATER || this.canWaterDisplace(ci, pIdx))) {
        if (Math.random() < (pm === MIX || pm === LEAVES ? 0.55 : 0.65)) {
          this.swapCells(ci, pIdx);
        }
        return;
      }
    }

    // 2. Steep downhill diagonal steps (including water sinking under oil, mix, or leaves)
    for (let k = 1; k < Math.min(3, dirs.length); k++) {
      const [dx, dy] = dirs[k];
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
      const ni = ny * W + nx;
      const waterUnderFloat =
        mat === WATER && (this.mat[ni] === OIL || this.mat[ni] === MIX || this.mat[ni] === LEAVES) && this.canSwapMove(ci, ni) && this.canWaterDisplace(ci, ni);
      if (this.canEnterEmptyFrom(ci, mat, ni) || waterUnderFloat) {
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
    const adjLeftOpen = leftAdj !== null && this.canEnterEmptyFrom(ci, mat, leftAdj.idx);
    const adjRightOpen = rightAdj !== null && this.canEnterEmptyFrom(ci, mat, rightAdj.idx);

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
        const prevIdx = lastY * W + lastX;
        const sIdx = sy * W + sx;
        if (this.isDiagonalWallPinch(prevIdx, sIdx, mat)) break;
        lastX = sx;
        lastY = sy;

        const m = this.mat[sIdx];
        const fm = this.filterMask[sIdx];
        if (
          this.gateMask[sIdx] === 2 ||
          this.rigidMask[sIdx] !== 0 ||
          m === WALL ||
          m === CONVEYOR ||
          m === SAND ||
          m === SNOW ||
          m === LEAVES ||
          m === COAL ||
          m === ROCK ||
          isMeltableOre(m) ||
          m === COMPOST ||
          m === MIX ||
          (m !== EMPTY && m !== mat) ||
          (fm !== 0 && !(fm & (1 << mat)))
        ) {
          break;
        }

        if (m === EMPTY) {
          if (!this.canEnterEmpty(mat, sIdx)) break;
          if (firstEmptyIdx === -1) {
            firstEmptyIdx = sIdx;
            firstX = sx;
            firstY = sy;
          }
          const dx = sx + downStepX;
          const dy = sy + downStepY;
          if (dx >= 0 && dx < W && dy >= 0 && dy < H && this.canEnterEmptyFrom(sIdx, mat, dy * W + dx)) {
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
      if (adj && this.canEnterEmptyFrom(ci, mat, adj.idx)) {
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
      if (adjPref && this.canEnterEmptyFrom(ci, mat, adjPref.idx)) {
        this.remX[ci] += spreadRate;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adjPref.idx);
          if (mat === LAVA) this.reactLavaNeighbors(adjPref.nx, adjPref.ny);
        }
        return;
      }
      if (adjOpp && this.canEnterEmptyFrom(ci, mat, adjOpp.idx)) {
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
      if (adjPref && this.canEnterEmptyFrom(ci, mat, adjPref.idx)) {
        this.remX[ci] += glideRate;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adjPref.idx);
          if (mat === LAVA) this.reactLavaNeighbors(adjPref.nx, adjPref.ny);
        }
        return;
      }
      if (adjOpp && this.canEnterEmptyFrom(ci, mat, adjOpp.idx)) {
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

    if (this.tickSnowCondensation(ci, cx, cy)) {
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
    const adjLeftOpen = leftAdj !== null && this.canEnterEmptyFrom(ci, STEAM, leftAdj.idx);
    const adjRightOpen = rightAdj !== null && this.canEnterEmptyFrom(ci, STEAM, rightAdj.idx);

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
        const prevIdx = lastY * W + lastX;
        const sIdx = sy * W + sx;
        if (this.isDiagonalWallPinch(prevIdx, sIdx, STEAM)) break;
        lastX = sx;
        lastY = sy;

        const m = this.mat[sIdx];
        const fm = this.filterMask[sIdx];
        if (
          this.gateMask[sIdx] === 2 ||
          this.rigidMask[sIdx] !== 0 ||
          m === WALL ||
          m === CONVEYOR ||
          m === ACID ||
          m === GAS ||
          m === WATER ||
          m === LAVA ||
          m === OIL ||
          m === FIRE ||
          m === SPARK ||
          (fm !== 0 && !(fm & (1 << STEAM)))
        ) {
          break;
        }

        if (m === EMPTY) {
          if (!this.canEnterEmpty(STEAM, sIdx)) break;
          if (firstEmptyIdx === -1) firstEmptyIdx = sIdx;
          const rx = sx + riseStepX;
          const ry = sy + riseStepY;
          if (
            rx >= 0 &&
            rx < W &&
            ry >= 0 &&
            ry < H &&
            !this.isDiagonalWallPinch(sIdx, ry * W + rx, STEAM) &&
            this.canSteamPass(ci, ry * W + rx)
          ) {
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
      if (adj && this.canEnterEmptyFrom(ci, STEAM, adj.idx)) {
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
      if (adjPref && this.canEnterEmptyFrom(ci, STEAM, adjPref.idx)) {
        this.remX[ci] += 0.32;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adjPref.idx);
        }
        return;
      }
      if (adjOpp && this.canEnterEmptyFrom(ci, STEAM, adjOpp.idx)) {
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
      if (adjPref && this.canEnterEmptyFrom(ci, STEAM, adjPref.idx)) {
        this.remX[ci] += 0.25;
        if (this.remX[ci] >= 1) {
          this.remX[ci] -= 1;
          this.swapCells(ci, adjPref.idx);
        }
        return;
      }
      if (adjOpp && this.canEnterEmptyFrom(ci, STEAM, adjOpp.idx)) {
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
      skipMask: number;
    }

    const W = this.width;
    const H = this.height;
    const allBelts: BeltEntry[] = [];

    for (const conv of this.conveyors.values()) {
      allBelts.push({ tx: conv.tx, ty: conv.ty, dir: conv.dir, skipMask: 0 });
    }
    for (const flt of this.filters.values()) {
      // Filtered particles pass straight through instead of being shoved by the belt
      allBelts.push({ tx: flt.tx, ty: flt.ty, dir: flt.dir, skipMask: flt.filterMats.reduce((mask, m) => mask | (1 << m), 0) });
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
            if ((m !== SAND && m !== SNOW && m !== LEAVES && m !== COAL && m !== ROCK && !isMeltableOre(m) && m !== COMPOST && m !== MIX) || (belt.skipMask & (1 << m)) !== 0 || this.updated[ci] === stamp) continue;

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
            if ((m !== SAND && m !== SNOW && m !== LEAVES && m !== COAL && m !== ROCK && !isMeltableOre(m) && m !== COMPOST && m !== MIX) || (belt.skipMask & (1 << m)) !== 0 || this.updated[ci] === stamp) continue;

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

    // Primero los tramos más cercanos a la salida del recorrido, para que vayan dejando sitio
    const depth = (tile: HopperTile): number => {
      let count = 0;
      for (let next = this.nextHopper(tile); next && count < this.hoppers.size; next = this.nextHopper(next)) count++;
      return count;
    };
    const list = Array.from(this.hoppers.values())
      .map((tile) => ({ tile, depth: depth(tile) }))
      .sort((a, b) => a.depth - b.depth);

    this.hopperDriving = true;
    for (const { tile } of list) {
      if (tile.mode === 'sieve') this.runSieve(tile);
      else this.driveHopper(tile, stamp);
    }
    this.hopperDriving = false;
    this.pullFromChestsIntoHoppers(stamp);
  }

  /**
   * Extrae partículas del Buffer de cada cofre hacia tolvas adyacentes que apunten HACIA AFUERA.
   * Solo salida: las tolvas apuntando hacia el cofre nunca introducen partículas.
   * Respeta el único elemento de salida elegido en el cofre y el modo compatible de la tolva.
   */
  private pullFromChestsIntoHoppers(stamp: number): void {
    if (this.chests.size === 0 || this.hoppers.size === 0) return;
    const laneOrder = [2, 1, 3, 0, 4];

    for (const chest of this.chests.values()) {
      if (chest.locked) continue;
      const outEl = chest.outputMat;
      if (!outEl) continue;
      let remaining = chest.bufferCounts[outEl] ?? 0;
      if (remaining <= 0) continue;
      const outMat = FILTER_ELEMENT_MAT_MAP[outEl];
      if (outMat === undefined) continue;

      const sides: ReadonlyArray<{ tx: number; ty: number; dir: HopperDirection }> = [
        // Izquierda
        { tx: chest.tx - TILE_SIZE, ty: chest.ty - TILE_SIZE, dir: 'left' },
        { tx: chest.tx - TILE_SIZE, ty: chest.ty, dir: 'left' },
        // Derecha
        { tx: chest.tx + CHEST_SIZE, ty: chest.ty - TILE_SIZE, dir: 'right' },
        { tx: chest.tx + CHEST_SIZE, ty: chest.ty, dir: 'right' },
        // Arriba
        { tx: chest.tx, ty: chest.ty - TILE_SIZE * 2, dir: 'up' },
        { tx: chest.tx + TILE_SIZE, ty: chest.ty - TILE_SIZE * 2, dir: 'up' },
        // Abajo
        { tx: chest.tx, ty: chest.ty + TILE_SIZE, dir: 'down' },
        { tx: chest.tx + TILE_SIZE, ty: chest.ty + TILE_SIZE, dir: 'down' },
      ];

      for (const s of sides) {
        if (remaining <= 0) break;
        const hopper = this.hoppers.get(`${s.tx},${s.ty}`);
        if (!hopper || hopper.mode === 'sieve') continue;
        // Solo tolvas que apunten hacia afuera del cofre
        if (hopper.dir !== s.dir) continue;
        // Solo modo compatible (sólido, líquido o gas)
        if (!isHopperCargo(outMat, hopper.mode)) continue;

        let spawned = false;
        for (const offset of laneOrder) {
          let gx = s.tx;
          let gy = s.ty;
          if (s.dir === 'left') {
            gx = s.tx + TILE_SIZE - 1;
            gy = s.ty + offset;
          } else if (s.dir === 'right') {
            gx = s.tx;
            gy = s.ty + offset;
          } else if (s.dir === 'up') {
            gx = s.tx + offset;
            gy = s.ty + TILE_SIZE - 1;
          } else {
            gx = s.tx + offset;
            gy = s.ty;
          }
          if (gx < 0 || gx >= this.width || gy < 0 || gy >= this.height) continue;
          const idx = this.idx(gx, gy);
          if (this.mat[idx] !== EMPTY) continue;
          if (this.paintMaterialSquare(outMat, gx, gy, 1) > 0) {
            this.vx[idx] = 0;
            this.vy[idx] = 0;
            this.remX[idx] = 0;
            this.remY[idx] = 0;
            this.updated[idx] = stamp;
            remaining -= 1;
            spawned = true;
            break;
          }
        }
        if (!spawned) continue;
      }

      if (remaining > 0) {
        chest.bufferCounts[outEl] = remaining;
      } else {
        delete chest.bufferCounts[outEl];
      }
    }
  }

  /**
   * Mientras tenga un sólido y un líquido a su alcance, la superficie salta (sin pasar del
   * tercer bloque) y el resto se desordena.
   */
  private runSieve(tile: HopperTile): void {
    const state = tile.sieve;
    if (!state) return;
    const W = this.width;
    const cells = this.sieveCells(tile);
    let solid = false;
    let liquid = false;
    for (const i of cells) {
      const m = this.mat[i];
      if (!isHopperCargo(m, 'sieve')) continue;
      if (isHopperCargo(m, 'solid')) solid = true;
      else liquid = true;
    }
    state.active = solid && liquid;
    if (!state.active) return;

    const reach = new Set(cells);
    const top = Math.max(0, tile.ty - SIEVE_REACH);
    for (const i of cells) {
      const m = this.mat[i];
      if (!isHopperCargo(m, 'sieve') || this.waterDir[i] === SIEVE_LAUNCHED) continue;
      const x = i % W;
      const y = Math.floor(i / W);

      if (y > top && this.mat[i - W] === EMPTY && Math.random() < SIEVE_JUMP_CHANCE) {
        // Desde dentro de la malla hay que salir primero por arriba para poder volar
        const from = y < tile.ty ? i : (tile.ty - 1) * W + x;
        if (from !== i) {
          if (!reach.has(from) || !this.canEnterEmpty(m, from)) continue;
          this.swapCells(i, from);
          if (this.mat[from] !== m) continue;
        }
        const height = 1 + Math.random() * (Math.floor(from / W) - top - 1);
        if (height < 1) continue;
        this.vx[from] = (Math.random() - 0.5) * 2;
        this.vy[from] = SIEVE_RISE_GRAVITY / 2 - Math.sqrt(2 * SIEVE_RISE_GRAVITY * height);
        this.remX[from] = 0;
        this.remY[from] = 0;
        this.waterDir[from] = SIEVE_LAUNCHED;
        continue;
      }

      if (Math.random() >= SIEVE_JITTER_CHANCE) continue;
      const nx = x + Math.floor(Math.random() * 3) - 1;
      const ny = y + Math.floor(Math.random() * 3) - 1;
      if (nx < 0 || nx >= W) continue;
      const j = ny * W + nx;
      if (j === i || !reach.has(j)) continue;
      const other = this.mat[j];
      // Al aire solo se desplaza de lado; hacia arriba se va saltando
      if (other === EMPTY ? ny !== y : !isHopperCargo(other, 'sieve') || this.waterDir[j] === SIEVE_LAUNCHED) continue;
      if (this.canSwapMove(i, j)) this.swapCells(i, j);
    }
  }

  /** Burbujas solo visuales sobre el material que el tamiz está agitando */
  private paintSieveBubbles(data: Uint8ClampedArray | Uint8Array, tile: HopperTile): void {
    if (!tile.sieve?.active) return;
    const W = this.width;
    for (let k = 0; k < TILE_SIZE - 2; k++) {
      const slot = tile.tx * TILE_SIZE + k;
      const period = 80 + Math.floor(hash2D(slot, tile.ty, this.seed) * 120);
      const t = this.tickCount + Math.floor(hash2D(slot, tile.ty, this.seed + 1) * period);
      const cycle = Math.floor(t / period);
      const rnd = (n: number): number => hash2D(slot, cycle, this.seed + tile.ty * 8 + n);
      // Cada ciclo cambia la espera, la velocidad, el origen, la deriva y el vaivén
      const age = (t % period) - rnd(2) * period * 0.6;
      const rise = Math.floor(age * (0.12 + rnd(3) * 0.22));
      if (age < 0 || rise >= SIEVE_REACH) continue;
      const sway = Math.sin(age * (0.07 + rnd(4) * 0.15) + rnd(5) * Math.PI * 2) * (1 + rnd(6) * 2.5);
      const drift = (rnd(7) - 0.5) * rise * 0.6;
      const x = Math.round(tile.tx + 1 + rnd(8) * (TILE_SIZE - 3) + drift + sway * Math.min(1, rise / 5));
      const y = tile.ty - 1 - rise;
      if (x < 0 || x >= W || y < 0 || y >= this.height) continue;
      const i = y * W + x;
      if (!isHopperCargo(this.mat[i], 'sieve')) continue;
      const alpha = 0.85 * (1 - rise / (SIEVE_REACH + 4));
      const p = i * 4;
      for (let c = 0; c < 3; c++) data[p + c] += (255 - data[p + c]) * alpha;
      data[p + 3] = Math.max(data[p + 3], alpha * 255);
    }
  }

  private driveHopper(hopper: HopperTile, stamp: number): void {
    const W = this.width;
    const H = this.height;
    const { tx, ty } = hopper;
    // Los tamices no empujan: van por runSieve
    const mode = hopper.mode as Exclude<HopperMode, 'sieve'>;
    const tube = mode === 'solid' ? 1 : mode === 'liquid' ? 2 : 3;
    const push = HOPPER_DIR_CODE[hopper.dir];
    const out = HOPPER_DIR_CODE[hopper.out];
    const exitX = HOPPER_VEC_X[out];
    const exitY = HOPPER_VEC_Y[out];
    const isExit = this.nextHopper(hopper) === null;
    // En un giro primero se llena hasta la pared del fondo, y así salen los 3 carriles
    const moves = push === out ? [out] : [push, out];

    const cells: Array<[number, number]> = [];
    for (let ly = 0; ly < TILE_SIZE; ly++) {
      for (let lx = 0; lx < TILE_SIZE; lx++) cells.push([lx, ly]);
    }
    const lead = (lx: number, ly: number) =>
      lx * (HOPPER_VEC_X[push] + (push === out ? 0 : exitX)) + ly * (HOPPER_VEC_Y[push] + (push === out ? 0 : exitY));
    cells.sort((a, b) => lead(b[0], b[1]) - lead(a[0], a[1]));

    for (const [lx, ly] of cells) {
      const x = tx + lx;
      const y = ty + ly;
      if (x < 0 || x >= W || y < 0 || y >= H) continue;
      const ci = y * W + x;
      const m = this.mat[ci];
      if (this.hopperMask[ci] !== tube || !isHopperCargo(m, mode) || this.updated[ci] === stamp) continue;

      const side = Math.random() < 0.5 ? 1 : -1;
      // Turbulencia: la mitad de las veces intenta cambiar de carril al avanzar
      let moved = false;
      for (const spread of Math.random() < 0.5 ? [side, 0, -side] : [0, side, -side]) {
        for (const code of moves) {
          const nx = x + HOPPER_VEC_X[code] + HOPPER_PERP_X[code] * spread;
          const ny = y + HOPPER_VEC_Y[code] + HOPPER_PERP_Y[code] * spread;
          if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
          const ni = ny * W + nx;
          const inTile = nx >= tx && nx < tx + TILE_SIZE && ny >= ty && ny < ty + TILE_SIZE;
          const beyondExit = (nx - tx - 2) * exitX + (ny - ty - 2) * exitY > 2;
          const ejects = !inTile && isExit && beyondExit;
          if (!ejects && (this.hopperMask[ni] !== tube || (!inTile && !beyondExit))) continue;
          if (!this.canHopperMove(ci, ni)) continue;

          this.swapCells(ci, ni);
          this.updated[ni] = stamp;
          this.vx[ni] = 0;
          this.vy[ni] = 0;
          this.remX[ni] = 0;
          this.remY[ni] = 0;
          if (ejects) {
            const fast = isHeavyGranular(m) || mode === 'liquid';
            let fwd: number;
            if (mode === 'solid' && exitY === -1) {
              fwd = fast ? 2.0 + Math.random() * 0.35 : 1.12 + Math.random() * 0.22;
            } else {
              fwd = fast ? 1.85 + Math.random() * 0.45 : 0.65 + Math.random() * 0.14;
            }
            const lat =
              (Math.random() - 0.5) *
              (mode === 'solid' && exitY === -1 ? (fast ? 1.4 : 1.05) : fast ? 2 : 1.4);
            this.vx[ni] = exitX * fwd + Math.abs(exitY) * lat;
            this.vy[ni] = exitY * fwd + Math.abs(exitX) * lat;
            if (exitY === 0) this.vy[ni] = fast ? -0.35 : -0.22;
          }
          moved = true;
          break;
        }
        if (moved) break;
      }

      if (!moved && isExit) {
        const perpX = HOPPER_PERP_X[out];
        const perpY = HOPPER_PERP_Y[out];
        for (const spread of [0, side, -side]) {
          const nx = x + exitX + perpX * spread;
          const ny = y + exitY + perpY * spread;
          if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
          const inTile = nx >= tx && nx < tx + TILE_SIZE && ny >= ty && ny < ty + TILE_SIZE;
          const beyondExit = (nx - tx - 2) * exitX + (ny - ty - 2) * exitY > 2;
          if (inTile || !beyondExit) continue;
          const ni = ny * W + nx;
          if (
            this.gateMask[ni] === 2 ||
            this.isFixedWall(ni) ||
            this.rigidMask[ni] !== 0 ||
            this.isDiagonalWallPinch(ci, ni, m)
          ) {
            continue;
          }
          const fNi = this.filterMask[ni];
          if (fNi !== 0 && !(fNi & (1 << m))) continue;
          const pushedLen = this.tryHopperPressurePush(nx, ny, ni, exitX, exitY, perpX, perpY, mode, stamp);
          if (pushedLen === 0) continue;
          if (!this.canHopperMove(ci, ni)) continue;

          this.swapCells(ci, ni);
          this.updated[ni] = stamp;
          this.remX[ni] = 0;
          this.remY[ni] = 0;
          if (mode === 'solid' && exitY === -1 && pushedLen <= 5) {
            const topIdx = this.pressurePath[pushedLen - 1];
            if (this.hopperMask[topIdx] === 0 && isLooseMat(this.mat[topIdx])) {
              this.vx[topIdx] = (Math.random() - 0.5) * 1.5;
              this.vy[topIdx] = -0.6 - Math.random() * 0.4;
            }
            const fast = isHeavyGranular(m);
            const scale = pushedLen === 2 ? 0.92 : 0.72;
            const fwd =
              (fast ? 2.0 + Math.random() * 0.35 : 1.12 + Math.random() * 0.22) * scale;
            const lat = (Math.random() - 0.5) * (fast ? 1.4 : 1.05);
            this.vx[ni] = lat;
            this.vy[ni] = -fwd;
          } else {
            this.vx[ni] = 0;
            this.vy[ni] = 0;
          }
          break;
        }
      }
    }
  }

  /**
   * Cuando la salida de una tolva está tapada por un montón de partículas,
   * busca el hueco libre más cercano en un radio de hasta 10px (hacia el frente o los lados)
   * y empuja la cadena de partículas un paso hacia ese hueco.
   * Devuelve la longitud de la cadena movida (>= 2), o 0 si no hubo espacio.
   */
  private tryHopperPressurePush(
    nx: number,
    ny: number,
    ni: number,
    exitX: number,
    exitY: number,
    perpX: number,
    perpY: number,
    mode: HopperMode,
    stamp: number
  ): number {
    const m0 = this.mat[ni];
    if (m0 === EMPTY || m0 === WALL || m0 === CONVEYOR) return 0;
    if (mode === 'gas' && m0 !== STEAM && m0 !== GAS) return 0;
    if (!isLooseMat(m0) && m0 !== FIRE && m0 !== SPARK) return 0;
    if (this.hopperMask[ni] !== 0 || this.gateMask[ni] === 2) return 0;

    this.pressureStamp += 1;
    if (this.pressureStamp > 0x7fffffff) {
      this.pressureVisited.fill(0);
      this.pressureStamp = 1;
    }
    const pStamp = this.pressureStamp;
    const W = this.width;
    const H = this.height;
    const loc0 = HOPPER_PRESSURE_REACH * PRESSURE_BFS_SIDE + HOPPER_PRESSURE_REACH;
    this.pressureVisited[loc0] = pStamp;
    this.pressureParent[loc0] = -1;
    this.pressureDist[loc0] = 0;
    this.pressureQueue[0] = loc0;
    let head = 0;
    let tail = 1;
    const maxR2 = HOPPER_PRESSURE_REACH * HOPPER_PRESSURE_REACH;

    while (head < tail) {
      const loc = this.pressureQueue[head++];
      const d = this.pressureDist[loc];
      if (d >= HOPPER_PRESSURE_REACH) continue;

      const lx = loc % PRESSURE_BFS_SIDE;
      const ly = (loc / PRESSURE_BFS_SIDE) | 0;
      const cx = nx + lx - HOPPER_PRESSURE_REACH;
      const cy = ny + ly - HOPPER_PRESSURE_REACH;
      const curr = cy * W + cx;
      const currMat = this.mat[curr];
      const s = Math.random() < 0.5 ? 1 : -1;

      for (let k = 0; k < 5; k++) {
        let odx = 0;
        let ody = 0;
        if (k === 0) {
          odx = exitX;
          ody = exitY;
        } else if (k === 1) {
          odx = exitX + s * perpX;
          ody = exitY + s * perpY;
        } else if (k === 2) {
          odx = exitX - s * perpX;
          ody = exitY - s * perpY;
        } else if (k === 3) {
          odx = s * perpX;
          ody = s * perpY;
        } else {
          odx = -s * perpX;
          ody = -s * perpY;
        }

        const nlx = lx + odx;
        const nly = ly + ody;
        if (nlx < 0 || nlx >= PRESSURE_BFS_SIDE || nly < 0 || nly >= PRESSURE_BFS_SIDE) continue;
        const gx = cx + odx;
        const gy = cy + ody;
        if (gx < 0 || gx >= W || gy < 0 || gy >= H) continue;
        const rx = gx - nx;
        const ry = gy - ny;
        if (rx * rx + ry * ry > maxR2) continue;

        const nloc = nly * PRESSURE_BFS_SIDE + nlx;
        if (this.pressureVisited[nloc] === pStamp) continue;

        if (this.isDiagonalWallPinch(curr, gy * W + gx, currMat)) continue;

        const next = gy * W + gx;
        const nm = this.mat[next];

        let isFree = false;
        if (nm === EMPTY) {
          if (this.canEnterEmpty(currMat, next)) {
            isFree = true;
          } else {
            continue;
          }
        } else if (
          mode === 'solid' &&
          (nm === WATER || nm === OIL || nm === GAS) &&
          this.hopperMask[next] === 0 &&
          this.filterMask[curr] === 0 &&
          this.canSwapMove(curr, next)
        ) {
          isFree = true;
        } else if (
          mode === 'liquid' &&
          (nm === STEAM || nm === GAS) &&
          this.hopperMask[next] === 0 &&
          this.filterMask[curr] === 0 &&
          this.canSwapMove(curr, next)
        ) {
          isFree = true;
        }

        if (isFree) {
          let len = 0;
          this.pressureRev[len++] = next;
          let curLoc = loc;
          while (curLoc !== -1) {
            const clx = curLoc % PRESSURE_BFS_SIDE;
            const cly = (curLoc / PRESSURE_BFS_SIDE) | 0;
            const cgx = nx + clx - HOPPER_PRESSURE_REACH;
            const cgy = ny + cly - HOPPER_PRESSURE_REACH;
            this.pressureRev[len++] = cgy * W + cgx;
            curLoc = this.pressureParent[curLoc];
          }
          for (let i = 0; i < len; i++) {
            this.pressurePath[i] = this.pressureRev[len - 1 - i];
          }
          for (let j = len - 2; j >= 0; j--) {
            const src = this.pressurePath[j];
            const dst = this.pressurePath[j + 1];
            this.swapCells(src, dst);
            this.updated[dst] = stamp;
            this.vx[dst] = 0;
            this.vy[dst] = 0;
            this.remX[dst] = 0;
            this.remY[dst] = 0;
          }
          return len;
        }

        if (nm === WALL || nm === CONVEYOR || this.gateMask[next] === 2 || this.rigidMask[next] !== 0) continue;
        if (mode === 'gas' && nm !== STEAM && nm !== GAS) continue;
        if (!isLooseMat(nm) && nm !== FIRE && nm !== SPARK) continue;
        if (this.hopperMask[next] !== 0) continue;
        const fDst = this.filterMask[next];
        if (fDst !== 0 && !(fDst & (1 << currMat))) continue;

        this.pressureVisited[nloc] = pStamp;
        this.pressureParent[nloc] = loc;
        this.pressureDist[nloc] = d + 1;
        this.pressureQueue[tail++] = nloc;
      }
    }

    return 0;
  }

  step(): void {
    this.rebuildSinkMask();
    this.rebuildPortalMask();
    this.stepRigidBodies();
    this.stepSimulation();
    this.stepHopperWalls();
    this.stepPortals();
    this.stepSinks();
    this.stepHoles();
    this.stepForges();
    this.stepPlants(1 / 60);
    this.updateBombs(1 / 60);
  }

  getRigidObjects(): readonly RigidObject[] {
    return this.rigidObjects;
  }

  spawnRigidObject(cx: number, cy: number, width: number, height: number, metal: ForgeMetal): RigidObject {
    const w = Math.max(MIN_OBJECT_SIZE, Math.min(MAX_OBJECT_SIZE, Math.round(width)));
    const h = Math.max(MIN_OBJECT_SIZE, Math.min(MAX_OBJECT_SIZE, Math.round(height)));
    const x = Math.max(w * 0.5, Math.min(this.width - w * 0.5, cx + 0.5));
    const y = Math.max(h * 0.5, Math.min(this.height - h * 0.5, cy + 0.5));
    const [r, g, b] = FILTER_SIEVE_COLOR[FORGE_METALS[metal].solid];
    // Solo la medida única de lingote (3×5, también girada) cuenta como lingote
    const isIngot = (w === INGOT_WIDTH && h === INGOT_HEIGHT) || (w === INGOT_HEIGHT && h === INGOT_WIDTH);
    const obj: RigidObject = {
      id: this.nextRigidId++,
      x,
      y,
      w,
      h,
      angle: 0,
      vx: 0,
      vy: 0,
      omega: 0,
      r,
      g,
      b,
      held: false,
      sleeping: false,
      sleepTimer: 0,
      ingotMetal: metal,
      isIngot,
    };
    this.rigidObjects.push(obj);
    // Despertar objetos cercanos y separar el nuevo cuerpo si se creó encima de otro
    const bound = Math.hypot(w * 0.5, h * 0.5) + 2;
    for (const other of this.rigidObjects) {
      if (other !== obj && Math.hypot(other.x - obj.x, other.y - obj.y) < bound + Math.hypot(other.w * 0.5, other.h * 0.5)) {
        other.sleeping = false;
        other.sleepTimer = 0;
      }
    }
    for (let pass = 0; pass < 6; pass++) {
      this.projectRigidOutOfStatic(obj, true);
      for (const other of this.rigidObjects) {
        if (other === obj || other.held) continue;
        const dx = obj.x - other.x;
        const dy = obj.y - other.y;
        if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) {
          obj.x -= this.gravX * Math.max(1, h * 0.75);
          obj.y -= this.gravY * Math.max(1, h * 0.75);
          continue;
        }
        const ca = Math.cos(other.angle);
        const sa = Math.sin(other.angle);
        if (this.testRigidSAT(other, obj, ca, sa, 1, 0) && this.satOverlap > 0.04) {
          obj.x += this.satNx * (this.satOverlap - 0.04) * 0.9;
          obj.y += this.satNy * (this.satOverlap - 0.04) * 0.9;
        }
      }
    }
    this.projectRigidOutOfStatic(obj, true);
    this.rigidMaskDirty = true;
    this.rigidForceFullDisplace = true;
    this.rebuildRigidMask();
    this.displaceParticlesFromRigid(false);
    return obj;
  }

  private doesRigidOverlapRect(obj: RigidObject, minX: number, minY: number, maxX: number, maxY: number): boolean {
    const hw = obj.w * 0.5;
    const hh = obj.h * 0.5;
    const r = Math.hypot(hw, hh);
    if (obj.x + r < minX || obj.x - r > maxX || obj.y + r < minY || obj.y - r > maxY) {
      return false;
    }
    const cos = Math.cos(obj.angle);
    const sin = Math.sin(obj.angle);
    const rcx = (minX + maxX) * 0.5;
    const rcy = (minY + maxY) * 0.5;
    const rhw = (maxX - minX) * 0.5;
    const rhh = (maxY - minY) * 0.5;
    const dx = rcx - obj.x;
    const dy = rcy - obj.y;

    // 4 SAT axes: X, Y (rect) and local X, Y (OBB)
    if (Math.abs(dx) > rhw + Math.abs(cos) * hw + Math.abs(sin) * hh) return false;
    if (Math.abs(dy) > rhh + Math.abs(sin) * hw + Math.abs(cos) * hh) return false;
    const lx = dx * cos + dy * sin;
    const ly = -dx * sin + dy * cos;
    if (Math.abs(lx) > hw + Math.abs(cos) * rhw + Math.abs(sin) * rhh) return false;
    if (Math.abs(ly) > hh + Math.abs(sin) * rhw + Math.abs(cos) * rhh) return false;
    return true;
  }

  private eraseRigidInRect(minX: number, minY: number, maxX: number, maxY: number): number {
    let removed = 0;
    const kept: RigidObject[] = [];
    for (const obj of this.rigidObjects) {
      if (this.doesRigidOverlapRect(obj, minX, minY, maxX, maxY)) {
        removed += 1;
        this.heldRigids = this.heldRigids.filter((hr) => hr.id !== obj.id);
      } else {
        kept.push(obj);
      }
    }
    if (removed > 0) {
      this.rigidObjects = kept;
      this.rigidMaskDirty = true;
      this.rebuildRigidMask();
    }
    return removed;
  }

  private wakeRigidsInRect(minX: number, minY: number, maxX: number, maxY: number): void {
    const objs = this.rigidObjects;
    if (objs.length === 0) return;
    for (let i = 0; i < objs.length; i++) {
      const obj = objs[i];
      if (obj.held || !obj.sleeping) continue;
      const hw = obj.w * 0.5;
      const hh = obj.h * 0.5;
      const cos = Math.cos(obj.angle);
      const sin = Math.sin(obj.angle);
      const ex = Math.abs(cos) * hw + Math.abs(sin) * hh;
      const ey = Math.abs(sin) * hw + Math.abs(cos) * hh;
      if (
        obj.x + ex >= minX &&
        obj.x - ex <= maxX &&
        obj.y + ey >= minY &&
        obj.y - ey <= maxY
      ) {
        obj.sleeping = false;
        obj.sleepTimer = 0;
      }
    }
  }

  private ensureRigidScratch(n: number): void {
    if (this.rCosBuf.length >= n) return;
    let cap = this.rCosBuf.length;
    while (cap < n) cap *= 2;
    this.rCosBuf = new Float64Array(cap);
    this.rSinBuf = new Float64Array(cap);
    this.rExBuf = new Float64Array(cap);
    this.rEyBuf = new Float64Array(cap);
    this.rRadBuf = new Float64Array(cap);
    this.rStartXBuf = new Float64Array(cap);
    this.rStartYBuf = new Float64Array(cap);
    this.rStartAngBuf = new Float64Array(cap);
    this.rHadSupBuf = new Uint8Array(cap);
    this.rDynBlkBuf = new Uint8Array(cap);
    this.rPinnedBuf = new Uint8Array(cap);
    this.rGroundedBuf = new Uint8Array(cap);
    this.rTouchedBuf = new Uint8Array(cap);
    this.awakeFlagBuf = new Uint8Array(cap);
    this.rigidPairStamp = new Int32Array(cap);
  }

  private ensureRigidNodeCap(needed: number): void {
    if (this.rigidNodeNext.length >= needed) return;
    let cap = this.rigidNodeNext.length;
    while (cap < needed) cap *= 2;
    const nextArr = new Int32Array(cap);
    const objArr = new Int32Array(cap);
    nextArr.set(this.rigidNodeNext);
    objArr.set(this.rigidNodeObj);
    this.rigidNodeNext = nextArr;
    this.rigidNodeObj = objArr;
  }

  private rebuildRigidSpatialGrid(activeObjs: RigidObject[]): void {
    const cols = this.rigidGridCols;
    const rows = this.rigidGridRows;
    if (cols <= 0 || rows <= 0) return;
    this.rigidCellHead.fill(-1);
    this.rigidNodeCount = 0;

    const head = this.rigidCellHead;
    const n = activeObjs.length;
    for (let i = 0; i < n; i++) {
      const obj = activeObjs[i];
      const ex = this.rExBuf[i] + 0.6;
      const ey = this.rEyBuf[i] + 0.6;
      const c0 = Math.max(0, Math.min(cols - 1, (obj.x - ex) >> 4));
      const c1 = Math.max(0, Math.min(cols - 1, (obj.x + ex) >> 4));
      const r0 = Math.max(0, Math.min(rows - 1, (obj.y - ey) >> 4));
      const r1 = Math.max(0, Math.min(rows - 1, (obj.y + ey) >> 4));
      const span = (c1 - c0 + 1) * (r1 - r0 + 1);
      this.ensureRigidNodeCap(this.rigidNodeCount + span);
      const nodeNext = this.rigidNodeNext;
      const nodeObj = this.rigidNodeObj;
      for (let r = r0; r <= r1; r++) {
        const rowBase = r * cols;
        for (let c = c0; c <= c1; c++) {
          const cell = rowBase + c;
          const node = this.rigidNodeCount++;
          nodeObj[node] = i;
          nodeNext[node] = head[cell];
          head[cell] = node;
        }
      }
    }
  }

  private rebuildRigidMask(): void {
    if (!this.rigidMaskDirty) return;
    this.rigidMaskDirty = false;
    this.rigidMask.fill(0);
    if (this.rigidObjects.length === 0) return;
    const W = this.width;
    const H = this.height;
    for (let k = 0; k < this.rigidObjects.length; k++) {
      const obj = this.rigidObjects[k];
      if (obj.held) continue;
      const cos = Math.cos(obj.angle);
      const sin = Math.sin(obj.angle);
      const hw = obj.w * 0.5;
      const hh = obj.h * 0.5;
      const testHw = hw <= 0.5 ? 0.58 : hw;
      const testHh = hh <= 0.5 ? 0.58 : hh;
      const ex = Math.abs(cos) * testHw + Math.abs(sin) * testHh + 0.5;
      const ey = Math.abs(sin) * testHw + Math.abs(cos) * testHh + 0.5;
      const x0 = Math.max(0, Math.floor(obj.x - ex));
      const x1 = Math.min(W - 1, Math.ceil(obj.x + ex));
      const y0 = Math.max(0, Math.floor(obj.y - ey));
      const y1 = Math.min(H - 1, Math.ceil(obj.y + ey));
      for (let gy = y0; gy <= y1; gy++) {
        const dy = gy + 0.5 - obj.y;
        const rowBase = gy * W;
        for (let gx = x0; gx <= x1; gx++) {
          const dx = gx + 0.5 - obj.x;
          const lx = dx * cos + dy * sin;
          if (lx < -testHw || lx > testHw) continue;
          const ly = -dx * sin + dy * cos;
          if (ly < -testHh || ly > testHh) continue;
          this.rigidMask[rowBase + gx] = obj.id;
        }
      }
    }
  }

  private isWallForParticle(ci: number, moverMat: PaintableMat): boolean {
    const m = this.mat[ci];
    if (m === WALL || m === CONVEYOR || this.gateMask[ci] === 2) return true;
    const fm = this.filterMask[ci];
    if (fm !== 0 && (fm & (1 << moverMat)) === 0) return true;
    const wall = this.hopperMask[ci];
    if (
      wall >= 5 &&
      isHopperCargo(moverMat, hopperModeOf(wall)) &&
      !this.isHopperInwardOpen(this.hopperInward[ci], hopperModeOf(wall))
    ) {
      return true;
    }
    return false;
  }

  private findDisplaceCell(
    startX: number,
    startY: number,
    moverMat: PaintableMat,
    pushX = 0,
    pushY = 0
  ): number {
    const W = this.width;
    const H = this.height;
    if (startX < 0 || startX >= W || startY < 0 || startY >= H) return -1;

    this.displaceStampId += 1;
    if (this.displaceStampId > 0x70000000) {
      this.displaceStamp.fill(0);
      this.displaceStampId = 1;
    }
    const stamp = this.displaceStampId;
    const q = this.displaceQueue;
    const distArr = this.displaceDist;
    const stamps = this.displaceStamp;

    const startIdx = startY * W + startX;
    let head = 0;
    let tail = 0;
    stamps[startIdx] = stamp;
    distArr[startIdx] = 0;
    q[tail++] = startIdx;

    const preferUp =
      moverMat === WATER || moverMat === MUD || moverMat === OIL || moverMat === ACID || moverMat === LAVA || isMoltenLiquid(moverMat) || moverMat === STEAM || moverMat === GAS;
    const upX = -this.gravX;
    const upY = -this.gravY;
    const pushLen = Math.hypot(pushX, pushY);
    const pnx = pushLen > 1e-4 ? pushX / pushLen : 0;
    const pny = pushLen > 1e-4 ? pushY / pushLen : 0;

    let bestIdx = -1;
    let bestScore = Infinity;
    let foundLayerDist = 255;
    const MAX_DIST = 16;
    const MAX_VISITED = 600;

    while (head < tail) {
      const cur = q[head++];
      const d = distArr[cur];
      if (d > foundLayerDist + 1 || d >= MAX_DIST) continue;

      const cx = cur % W;
      const cy = (cur - cx) / W;

      // Expandir primero cardinales y luego diagonales sin atravesar esquinas sólidas
      for (let dir = 0; dir < 8; dir++) {
        const dx = dir === 0 ? 1 : dir === 1 ? -1 : dir === 2 || dir === 3 ? 0 : dir === 4 || dir === 6 ? 1 : -1;
        const dy = dir === 2 ? 1 : dir === 3 ? -1 : dir === 0 || dir === 1 ? 0 : dir === 4 || dir === 5 ? 1 : -1;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
        const ni = ny * W + nx;
        if (stamps[ni] === stamp) continue;

        if (this.isWallForParticle(ni, moverMat)) continue;
        if (dx !== 0 && dy !== 0) {
          // Evitar cruzar en diagonal a través de muros sólidos de 1 px
          if (
            this.isWallForParticle(cy * W + nx, moverMat) ||
            this.isWallForParticle(ny * W + cx, moverMat)
          ) {
            continue;
          }
        }

        stamps[ni] = stamp;
        const nd = d + 1;
        distArr[ni] = nd;
        if (tail < MAX_VISITED && nd <= MAX_DIST) {
          q[tail++] = ni;
        }

        if (this.canEnterEmpty(moverMat, ni)) {
          if (nd < foundLayerDist) foundLayerDist = nd;
          const ox = nx - startX;
          const oy = ny - startY;
          const euclid = Math.hypot(ox, oy) || 1;
          const upBias = preferUp ? -((ox * upX + oy * upY) / euclid) * 1.4 : 0;
          const dirBias = pushLen > 1e-4 ? -((ox * pnx + oy * pny) / euclid) * 0.7 : 0;
          const score = nd + euclid * 0.25 + upBias + dirBias;
          if (score < bestScore) {
            bestScore = score;
            bestIdx = ni;
          }
        }
      }
    }

    return bestIdx;
  }

  private displaceParticlesFromRigid(onlyTouched = false): void {
    if (this.rigidObjects.length === 0) return;
    const W = this.width;
    const H = this.height;
    const list = onlyTouched ? this.activeRigidBuf : this.rigidObjects;
    const touched = this.rTouchedBuf;
    const len = list.length;
    for (let idx = 0; idx < len; idx++) {
      if (onlyTouched && touched[idx] === 0) continue;
      const obj = list[idx];
      if (obj.held) continue;
      const hw = obj.w * 0.5;
      const hh = obj.h * 0.5;
      const cos = onlyTouched ? this.rCosBuf[idx] : Math.cos(obj.angle);
      const sin = onlyTouched ? this.rSinBuf[idx] : Math.sin(obj.angle);
      const ex = Math.abs(cos) * hw + Math.abs(sin) * hh + 0.7;
      const ey = Math.abs(sin) * hw + Math.abs(cos) * hh + 0.7;
      const x0 = Math.max(0, Math.floor(obj.x - ex));
      const x1 = Math.min(W - 1, Math.ceil(obj.x + ex));
      const y0 = Math.max(0, Math.floor(obj.y - ey));
      const y1 = Math.min(H - 1, Math.ceil(obj.y + ey));
      for (let gy = y0; gy <= y1; gy++) {
        const rowBase = gy * W;
        for (let gx = x0; gx <= x1; gx++) {
          const i = rowBase + gx;
          if (this.rigidMask[i] !== obj.id) continue;
          const m = this.mat[i];
          if (m === EMPTY || m === WALL || m === CONVEYOR) continue;
          if (isLooseMat(m)) {
            const awayX = gx + 0.5 - obj.x + obj.vx * 1.5;
            const awayY = gy + 0.5 - obj.y + obj.vy * 1.5;
            const dst = this.findDisplaceCell(gx, gy, m, awayX, awayY);
            if (dst !== -1) {
              this.moveParticle(i, dst);
              if (m === WATER || m === OIL) {
                this.vx[dst] += obj.vx * 0.22 + ((gx + 0.5 - obj.x) >= 0 ? 0.1 : -0.1);
                this.vy[dst] += Math.min(0, obj.vy * 0.2) - 0.1;
              } else {
                this.vx[dst] += obj.vx * 0.28;
                this.vy[dst] += obj.vy * 0.28;
              }
            }
          } else {
            this.addCount(m, -1);
            this.mat[i] = EMPTY;
            this.vx[i] = 0;
            this.vy[i] = 0;
            this.remX[i] = 0;
            this.remY[i] = 0;
            this.fireLife[i] = 0;
          }
        }
      }
    }
    if (!onlyTouched) {
      this.rigidForceFullDisplace = false;
    }
  }

  private getRigidLocalPoints(w: number, h: number): {
    perim: Array<[number, number]>;
    interior: Array<[number, number]>;
  } {
    const key = (w << 8) | h;
    const cached = this.rigidSampleCache.get(key);
    if (cached) return cached;

    const hw = w * 0.5;
    const hh = h * 0.5;
    const perim: Array<[number, number]> = [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh],
    ];
    const addEdge = (x0: number, y0: number, x1: number, y1: number, len: number) => {
      const segs = Math.max(1, Math.ceil(len / 0.9));
      for (let k = 1; k < segs; k++) {
        const t = k / segs;
        perim.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
      }
    };
    addEdge(-hw, -hh, hw, -hh, w);
    addEdge(hw, -hh, hw, hh, h);
    addEdge(hw, hh, -hw, hh, w);
    addEdge(-hw, hh, -hw, -hh, h);

    const interior: Array<[number, number]> = [];
    const nx = Math.max(1, Math.min(6, Math.ceil(w / 1.5)));
    const ny = Math.max(1, Math.min(6, Math.ceil(h / 1.5)));
    for (let iy = 0; iy < ny; iy++) {
      const ly = ny === 1 ? 0 : -hh * 0.72 + ((hh * 1.44) * iy) / (ny - 1);
      for (let ix = 0; ix < nx; ix++) {
        const lx = nx === 1 ? 0 : -hw * 0.72 + ((hw * 1.44) * ix) / (nx - 1);
        interior.push([lx, ly]);
      }
    }
    const result = { perim, interior };
    this.rigidSampleCache.set(key, result);
    return result;
  }

  private isRigidStaticCell(gx: number, gy: number): boolean {
    if (gx < 0 || gx >= this.width || gy < 0 || gy >= this.height) return true;
    const ci = gy * this.width + gx;
    const m = this.mat[ci];
    return m === WALL || m === CONVEYOR || this.filterMask[ci] !== 0 || this.gateMask[ci] === 2;
  }

  /**
   * Proyecta un cuerpo rígido fuera de bordes y celdas estáticas (WALL / CONVEYOR / FILTER)
   * usando SAT OBB-vs-celda y respetando caras expuestas para evitar atascos internos o túneles.
   */
  private projectRigidOutOfStatic(obj: RigidObject, hard: boolean): {
    hit: boolean;
    contacts: Array<{
      rx: number;
      ry: number;
      nx: number;
      ny: number;
      beltVx: number;
      beltVy: number;
      isBelt: boolean;
    }>;
  } {
    const W = this.width;
    const H = this.height;
    const hw = obj.w * 0.5;
    const hh = obj.h * 0.5;
    const cos = Math.cos(obj.angle);
    const sin = Math.sin(obj.angle);
    const ex = Math.abs(cos) * hw + Math.abs(sin) * hh;
    const ey = Math.abs(sin) * hw + Math.abs(cos) * hh;

    const SLOP = hard ? 0.008 : 0.008;
    const contacts: Array<{
      rx: number;
      ry: number;
      nx: number;
      ny: number;
      beltVx: number;
      beltVy: number;
      isBelt: boolean;
    }> = [];
    let hit = false;

    // 1. Bordes del escenario
    if (obj.x - ex < 0) {
      const pen = -(obj.x - ex);
      if (pen > SLOP) obj.x += pen - SLOP;
      hit = true;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const rx = sx * hw * cos - sy * hh * sin;
        const ry = sx * hw * sin + sy * hh * cos;
        if (obj.x + rx < 0.03) {
          contacts.push({ rx, ry, nx: 1, ny: 0, beltVx: 0, beltVy: 0, isBelt: false });
        }
      }
    } else if (obj.x + ex > W) {
      const pen = obj.x + ex - W;
      if (pen > SLOP) obj.x -= pen - SLOP;
      hit = true;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const rx = sx * hw * cos - sy * hh * sin;
        const ry = sx * hw * sin + sy * hh * cos;
        if (obj.x + rx > W - 0.03) {
          contacts.push({ rx, ry, nx: -1, ny: 0, beltVx: 0, beltVy: 0, isBelt: false });
        }
      }
    }

    if (obj.y - ey < 0) {
      const pen = -(obj.y - ey);
      if (pen > SLOP) obj.y += pen - SLOP;
      hit = true;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const rx = sx * hw * cos - sy * hh * sin;
        const ry = sx * hw * sin + sy * hh * cos;
        if (obj.y + ry < 0.03) {
          contacts.push({ rx, ry, nx: 0, ny: 1, beltVx: 0, beltVy: 0, isBelt: false });
        }
      }
    } else if (obj.y + ey > H) {
      const pen = obj.y + ey - H;
      if (pen > SLOP) obj.y -= pen - SLOP;
      hit = true;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const rx = sx * hw * cos - sy * hh * sin;
        const ry = sx * hw * sin + sy * hh * cos;
        if (obj.y + ry > H - 0.03) {
          contacts.push({ rx, ry, nx: 0, ny: -1, beltVx: 0, beltVy: 0, isBelt: false });
        }
      }
    }

    // 2. SAT exacto contra cada celda estática expuesta dentro del AABB
    const gx0 = Math.max(0, Math.floor(obj.x - ex - 0.02));
    const gx1 = Math.min(W - 1, Math.floor(obj.x + ex + 0.02));
    const gy0 = Math.max(0, Math.floor(obj.y - ey - 0.02));
    const gy1 = Math.min(H - 1, Math.floor(obj.y + ey + 0.02));

    let corrPosX = 0;
    let corrNegX = 0;
    let corrPosY = 0;
    let corrNegY = 0;
    let interiorOverlapCount = 0;

    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        if (!this.isRigidStaticCell(gx, gy)) continue;

        const openLeft = !this.isRigidStaticCell(gx - 1, gy);
        const openRight = !this.isRigidStaticCell(gx + 1, gy);
        const openTop = !this.isRigidStaticCell(gx, gy - 1);
        const openBottom = !this.isRigidStaticCell(gx, gy + 1);

        const cx = gx + 0.5;
        const cy = gy + 0.5;
        const dx = obj.x - cx;
        const dy = obj.y - cy;

        const ox = 0.5 + ex - Math.abs(dx);
        if (ox <= 0) continue;
        const oy = 0.5 + ey - Math.abs(dy);
        if (oy <= 0) continue;

        const u0 = cos * dx + sin * dy;
        const u1 = -sin * dx + cos * dy;
        const p2 = 0.5 * (Math.abs(cos) + Math.abs(sin)) + hw - Math.abs(u0);
        if (p2 <= 0) continue;
        const p3 = 0.5 * (Math.abs(sin) + Math.abs(cos)) + hh - Math.abs(u1);
        if (p3 <= 0) continue;

        if (!openLeft && !openRight && !openTop && !openBottom) {
          interiorOverlapCount += 1;
          continue;
        }

        const sx = dx >= 0 ? 1 : -1;
        const sy = dy >= 0 ? 1 : -1;
        const validX = sx > 0 ? openRight : openLeft;
        const validY = sy > 0 ? openBottom : openTop;
        const isExposedCorner = (openLeft || openRight) && (openTop || openBottom);

        let bestDepth = Infinity;
        let bestNx = 0;
        let bestNy = 0;

        if (validX && ox < bestDepth) {
          bestDepth = ox;
          bestNx = sx;
          bestNy = 0;
        }
        if (validY && oy < bestDepth) {
          bestDepth = oy;
          bestNx = 0;
          bestNy = sy;
        }

        if (isExposedCorner) {
          const s2 = u0 >= 0 ? 1 : -1;
          const n2x = cos * s2;
          const n2y = sin * s2;
          if (
            p2 < bestDepth &&
            ((n2x >= 0 ? openRight : openLeft) || (n2y >= 0 ? openBottom : openTop))
          ) {
            bestDepth = p2;
            bestNx = n2x;
            bestNy = n2y;
          }

          const s3 = u1 >= 0 ? 1 : -1;
          const n3x = -sin * s3;
          const n3y = cos * s3;
          if (
            p3 < bestDepth &&
            ((n3x >= 0 ? openRight : openLeft) || (n3y >= 0 ? openBottom : openTop))
          ) {
            bestDepth = p3;
            bestNx = n3x;
            bestNy = n3y;
          }
        }

        if (!Number.isFinite(bestDepth)) {
          // Si ningún eje coincide con su lado abierto, usar el lado abierto más cercano
          const opts: Array<[number, number, number]> = [];
          if (openLeft) opts.push([obj.x + ex - gx, -1, 0]);
          if (openRight) opts.push([gx + 1 - (obj.x - ex), 1, 0]);
          if (openTop) opts.push([obj.y + ey - gy, 0, -1]);
          if (openBottom) opts.push([gy + 1 - (obj.y - ey), 0, 1]);
          opts.sort((a, b) => a[0] - b[0]);
          if (opts.length === 0) continue;
          bestDepth = Math.max(0, opts[0][0]);
          bestNx = opts[0][1];
          bestNy = opts[0][2];
        }

        hit = true;
        const push = Math.max(0, bestDepth - SLOP);
        if (push > 0) {
          if (bestNx > 0) corrPosX = Math.max(corrPosX, bestNx * push);
          else if (bestNx < 0) corrNegX = Math.max(corrNegX, -bestNx * push);
          if (bestNy > 0) corrPosY = Math.max(corrPosY, bestNy * push);
          else if (bestNy < 0) corrNegY = Math.max(corrNegY, -bestNy * push);
        }

        const ci = gy * W + gx;
        const m = this.mat[ci];
        const isBelt = m === CONVEYOR || this.filterMask[ci] !== 0;
        let beltVx = 0;
        let beltVy = 0;
        if (isBelt) {
          const tile = SandEngine.getTileOrigin(gx, gy, H);
          const tKey = `${tile.left},${tile.top}`;
          const beltDir = this.conveyors.get(tKey)?.dir ?? this.filters.get(tKey)?.dir ?? 0;
          if (beltDir !== 0) {
            const beltSpeed = 0.56;
            beltVx = -bestNy * beltDir * beltSpeed;
            beltVy = bestNx * beltDir * beltSpeed;
          }
        }

        // Puntos de contacto exactos (vértices del OBB dentro de la celda o viceversa)
        let sumX = 0;
        let sumY = 0;
        let count = 0;
        const cTol = 0.03;
        for (const [csx, csy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const vx = obj.x + csx * hw * cos - csy * hh * sin;
          const vy = obj.y + csx * hw * sin + csy * hh * cos;
          if (vx >= gx - cTol && vx <= gx + 1 + cTol && vy >= gy - cTol && vy <= gy + 1 + cTol) {
            sumX += vx;
            sumY += vy;
            count += 1;
          }
        }
        if (count === 0) {
          for (const [ux, uy] of [[gx, gy], [gx + 1, gy], [gx + 1, gy + 1], [gx, gy + 1]] as const) {
            const rx = ux - obj.x;
            const ry = uy - obj.y;
            const lx = rx * cos + ry * sin;
            const ly = -rx * sin + ry * cos;
            if (Math.abs(lx) <= hw + cTol && Math.abs(ly) <= hh + cTol) {
              sumX += ux;
              sumY += uy;
              count += 1;
            }
          }
        }

        const cpx = count > 0 ? sumX / count : Math.max(gx, Math.min(gx + 1, obj.x));
        const cpy = count > 0 ? sumY / count : Math.max(gy, Math.min(gy + 1, obj.y));
        contacts.push({
          rx: cpx - obj.x,
          ry: cpy - obj.y,
          nx: bestNx,
          ny: bestNy,
          beltVx,
          beltVy,
          isBelt,
        });
      }
    }

    const totalPushX = Math.min(2.5, corrPosX) - Math.min(2.5, corrNegX);
    const totalPushY = Math.min(2.5, corrPosY) - Math.min(2.5, corrNegY);
    obj.x += totalPushX;
    obj.y += totalPushY;

    // Respaldo si el centro quedó atrapado profundamente dentro de un bloque 5x5
    if (interiorOverlapCount > 0 && this.isRigidStaticCell(Math.floor(obj.x), Math.floor(obj.y))) {
      const startGx = Math.floor(obj.x);
      const startGy = Math.floor(obj.y);
      let bestDist = Infinity;
      let targetX = obj.x;
      let targetY = obj.y;
      for (let r = 1; r <= 6; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const tx = startGx + dx;
            const ty = startGy + dy;
            if (tx < 0 || tx >= W || ty < 0 || ty >= H) continue;
            if (this.isRigidStaticCell(tx, ty)) continue;
            const d = Math.hypot(dx, dy);
            if (d < bestDist) {
              bestDist = d;
              targetX = tx + 0.5;
              targetY = ty + 0.5;
            }
          }
        }
        if (bestDist < Infinity) break;
      }
      if (bestDist < Infinity) {
        const dx = targetX - obj.x;
        const dy = targetY - obj.y;
        const l = Math.hypot(dx, dy) || 1;
        obj.x += (dx / l) * Math.min(2.5, l);
        obj.y += (dy / l) * Math.min(2.5, l);
        hit = true;
      }
    }

    return { hit, contacts };
  }

  private stepRigidBodies(): void {
    if (this.rigidObjects.length === 0) return;

    const W = this.width;
    const H = this.height;
    const SUBSTEPS = 4;
    const dt = 1 / SUBSTEPS;

    // Despertar todos si cambió la gravedad
    if (this.gravityAngle !== this.lastRigidGravAngle) {
      this.lastRigidGravAngle = this.gravityAngle;
      for (const obj of this.rigidObjects) {
        obj.sleeping = false;
        obj.sleepTimer = 0;
      }
    }

    const isGranularCell = (gx: number, gy: number): boolean => {
      if (gx < 0 || gx >= W || gy < 0 || gy >= H) return true;
      const ci = gy * W + gx;
      const m = this.mat[ci];
      return (
        m === WALL ||
        m === CONVEYOR ||
        this.filterMask[ci] !== 0 ||
        this.gateMask[ci] === 2 ||
        m === SAND ||
        m === COAL ||
        m === ROCK ||
        isMeltableOre(m) ||
        m === COMPOST ||
        m === MIX ||
        m === SNOW ||
        m === LEAVES
      );
    };

    const isGrainMat = (m: number): boolean =>
      m === SAND || m === COAL || m === ROCK || isMeltableOre(m) || m === COMPOST || m === MIX || m === SNOW || m === LEAVES;

    const computeGridNormal = (gx: number, gy: number, fn: (nx: number, ny: number) => boolean): [number, number] | null => {
      let nx = 0;
      let ny = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const weight = dx === 0 || dy === 0 ? 1.4 : 0.7;
          if (!fn(gx + dx, gy + dy)) {
            nx += dx * weight;
            ny += dy * weight;
          }
        }
      }
      const len = Math.hypot(nx, ny);
      if (len < 1e-4) return null;
      return [nx / len, ny / len];
    };

    const gdx = this.gravityAngle === 0 ? 0 : Math.round(this.gravX);
    const gdy = this.gravityAngle === 0 ? 1 : Math.round(this.gravY);

    interface RigidContact {
      rx: number;
      ry: number;
      nx: number;
      ny: number;
      restitution: number;
      mu: number;
      invOtherMass: number;
      beltVx: number;
      beltVy: number;
    }

    const activeObjs = this.activeRigidBuf;
    activeObjs.length = 0;
    for (let k = 0; k < this.rigidObjects.length; k++) {
      const o = this.rigidObjects[k];
      if (!o.held) activeObjs.push(o);
    }
    const n = activeObjs.length;
    if (n === 0) {
      if (this.rigidMaskDirty) this.rebuildRigidMask();
      return;
    }

    this.ensureRigidScratch(n);
    const rCos = this.rCosBuf;
    const rSin = this.rSinBuf;
    const rEx = this.rExBuf;
    const rEy = this.rEyBuf;
    const rRad = this.rRadBuf;
    const startX = this.rStartXBuf;
    const startY = this.rStartYBuf;
    const startAngle = this.rStartAngBuf;
    const hadSupport = this.rHadSupBuf;
    const dynamicBlocked = this.rDynBlkBuf;
    const staticPinned = this.rPinnedBuf;
    const grounded = this.rGroundedBuf;
    const touched = this.rTouchedBuf;
    const isAwake = this.awakeFlagBuf;

    let sleepingCount = 0;
    for (let idx = 0; idx < n; idx++) {
      const obj = activeObjs[idx];
      const cos = Math.cos(obj.angle);
      const sin = Math.sin(obj.angle);
      const hw = obj.w * 0.5;
      const hh = obj.h * 0.5;
      rCos[idx] = cos;
      rSin[idx] = sin;
      rEx[idx] = Math.abs(cos) * hw + Math.abs(sin) * hh;
      rEy[idx] = Math.abs(sin) * hw + Math.abs(cos) * hh;
      rRad[idx] = Math.hypot(hw, hh);
      startX[idx] = obj.x;
      startY[idx] = obj.y;
      startAngle[idx] = obj.angle;
      hadSupport[idx] = 0;
      dynamicBlocked[idx] = 0;
      staticPinned[idx] = 0;
      grounded[idx] = 0;
      touched[idx] = 0;
      if (obj.sleeping) {
        isAwake[idx] = 0;
        sleepingCount += 1;
      } else {
        isAwake[idx] = 1;
      }
    }

    // Construir cuadrantes espaciales una vez (O(n), cero asignaciones)
    this.rebuildRigidSpatialGrid(activeObjs);
    const cols = this.rigidGridCols;
    const rows = this.rigidGridRows;
    const cellHead = this.rigidCellHead;
    let nodeNext = this.rigidNodeNext;
    let nodeObj = this.rigidNodeObj;

    // Comprobar despertar de objetos dormidos (en rondas si hay muchos, y al instante ante eventos/impactos)
    const staggerMask = sleepingCount > 24 ? 3 : 0;
    const gravX = this.gravX;
    const gravY = this.gravY;
    const pairStamp = this.rigidPairStamp;
    const awakeIdx = this.awakeIdxBuf;
    awakeIdx.length = 0;

    for (let idx = 0; idx < n; idx++) {
      const obj = activeObjs[idx];
      if (!obj.sleeping) {
        awakeIdx.push(idx);
        touched[idx] = 1;
        continue;
      }
      if (staggerMask !== 0 && ((idx + this.tickCount) & staggerMask) !== 0) {
        continue;
      }

      const cos = rCos[idx];
      const sin = rSin[idx];
      const hw = obj.w * 0.5;
      const hh = obj.h * 0.5;
      const ex = rEx[idx];
      const ey = rEy[idx];
      const sample = this.getRigidLocalPoints(obj.w, obj.h);

      let shouldWake = false;
      let liquidCount = 0;
      const interior = sample.interior;
      for (let k = 0; k < interior.length; k++) {
        const pt = interior[k];
        const gx = Math.floor(obj.x + pt[0] * cos - pt[1] * sin);
        const gy = Math.floor(obj.y + pt[0] * sin + pt[1] * cos);
        if (gx < 0 || gx >= W || gy < 0 || gy >= H) continue;
        const ci = gy * W + gx;
        const m = this.mat[ci];
        if (this.hopperMask[ci] === 1 || this.hopperMask[ci] === 5) {
          shouldWake = true;
          break;
        }
        if (m === WATER || m === MUD || m === OIL || m === LAVA || m === ACID || isMoltenLiquid(m)) {
          liquidCount += 1;
        }
      }
      if (!shouldWake && liquidCount >= Math.max(1, Math.ceil(interior.length * 0.18))) {
        shouldWake = true;
      }

      if (!shouldWake) {
        let supported = false;
        const probeOffX = gravX * 0.65;
        const probeOffY = gravY * 0.65;
        const projGrav =
          Math.abs(gravX * cos + gravY * sin) * hw +
          Math.abs(-gravX * sin + gravY * cos) * hh;
        const minGravProj = projGrav * 0.25;
        const perim = sample.perim;
        for (let k = 0; k < perim.length; k++) {
          const pt = perim[k];
          const wx = pt[0] * cos - pt[1] * sin;
          const wy = pt[0] * sin + pt[1] * cos;
          if (wx * gravX + wy * gravY < minGravProj) continue;
          const gx = Math.floor(obj.x + wx + probeOffX);
          const gy = Math.floor(obj.y + wy + probeOffY);
          if (gx < 0 || gx >= W || gy < 0 || gy >= H) {
            supported = true;
            break;
          }
          const ci = gy * W + gx;
          if (isGranularCell(gx, gy)) {
            if (this.mat[ci] === CONVEYOR || this.filterMask[ci] !== 0) {
              shouldWake = true;
            }
            supported = true;
            break;
          }
        }

        if (!supported && !shouldWake) {
          const minBx = obj.x - ex + probeOffX - 0.35;
          const maxBx = obj.x + ex + probeOffX + 0.35;
          const minBy = obj.y - ey + probeOffY - 0.35;
          const maxBy = obj.y + ey + probeOffY + 0.35;
          const c0 = Math.max(0, Math.min(cols - 1, minBx >> 4));
          const c1 = Math.max(0, Math.min(cols - 1, maxBx >> 4));
          const r0 = Math.max(0, Math.min(rows - 1, minBy >> 4));
          const r1 = Math.max(0, Math.min(rows - 1, maxBy >> 4));
          this.rigidPairStampId += 1;
          if (this.rigidPairStampId > 0x70000000) {
            pairStamp.fill(0);
            this.rigidPairStampId = 1;
          }
          const stamp = this.rigidPairStampId;
          outerSup: for (let r = r0; r <= r1; r++) {
            const rowBase = r * cols;
            for (let c = c0; c <= c1; c++) {
              let node = cellHead[rowBase + c];
              while (node !== -1) {
                const j = nodeObj[node];
                node = nodeNext[node];
                if (j === idx || pairStamp[j] === stamp) continue;
                pairStamp[j] = stamp;
                const other = activeObjs[j];
                if ((other.x - obj.x) * gravX + (other.y - obj.y) * gravY <= 0.15) continue;
                const oex = rEx[j];
                const oey = rEy[j];
                if (
                  other.x + oex >= minBx &&
                  other.x - oex <= maxBx &&
                  other.y + oey >= minBy &&
                  other.y - oey <= maxBy
                ) {
                  if (
                    !other.sleeping &&
                    (other.vx * other.vx + other.vy * other.vy >= 0.0064 || Math.abs(other.omega) >= 0.025)
                  ) {
                    shouldWake = true;
                  }
                  supported = true;
                  break outerSup;
                }
              }
            }
          }
        }

        if (!supported) shouldWake = true;
      }

      if (shouldWake) {
        obj.sleeping = false;
        obj.sleepTimer = 0;
        isAwake[idx] = 1;
        touched[idx] = 1;
        awakeIdx.push(idx);
      }
    }

    // Salida inmediata si todos los objetos están dormidos
    if (awakeIdx.length === 0) {
      if (this.rigidMaskDirty) this.rebuildRigidMask();
      if (this.rigidForceFullDisplace) this.displaceParticlesFromRigid(false);
      return;
    }

    // Ordenar SOLO los despiertos de abajo hacia arriba según la gravedad
    if (awakeIdx.length > 1) {
      awakeIdx.sort(
        (ia, ib) =>
          (activeObjs[ib].x * gravX + activeObjs[ib].y * gravY) -
          (activeObjs[ia].x * gravX + activeObjs[ia].y * gravY)
      );
    }

    const RIGID_DENSITY = 2.8;
    const wakeBody = (j: number) => {
      const target = activeObjs[j];
      if (!target.sleeping) return;
      target.sleeping = false;
      target.sleepTimer = 0;
      if (isAwake[j] === 0) {
        isAwake[j] = 1;
        touched[j] = 1;
        awakeIdx.push(j);
      }
    };

    const refreshCache = (idx: number, obj: RigidObject) => {
      const cos = Math.cos(obj.angle);
      const sin = Math.sin(obj.angle);
      const hw = obj.w * 0.5;
      const hh = obj.h * 0.5;
      rCos[idx] = cos;
      rSin[idx] = sin;
      rEx[idx] = Math.abs(cos) * hw + Math.abs(sin) * hh;
      rEy[idx] = Math.abs(sin) * hw + Math.abs(cos) * hh;
    };

    const PAIR_SLOP = 0.045;
    for (let sub = 0; sub < SUBSTEPS; sub++) {
      const awakeLenStart = awakeIdx.length;

      // 1. Fuerzas, inmersión, tolvas, gravedad e integración (solo despiertos)
      for (let ai = 0; ai < awakeLenStart; ai++) {
        const idx = awakeIdx[ai];
        const obj = activeObjs[idx];
        if (obj.sleeping) continue;

        const { interior } = this.getRigidLocalPoints(obj.w, obj.h);
        const cos = rCos[idx];
        const sin = rSin[idx];

        let waterHits = 0;
        let oilHits = 0;
        let lavaHits = 0;
        let acidHits = 0;
        let hopperHits = 0;
        let hPushX = 0;
        let hPushY = 0;
        let hCenterX = 0;
        let hCenterY = 0;
        let hEject = false;

        for (let k = 0; k < interior.length; k++) {
          const pt = interior[k];
          const gx = Math.floor(obj.x + pt[0] * cos - pt[1] * sin);
          const gy = Math.floor(obj.y + pt[0] * sin + pt[1] * cos);
          if (gx < 0 || gx >= W || gy < 0 || gy >= H) continue;
          const ci = gy * W + gx;
          const m = this.mat[ci];
          if (m === WATER) waterHits += 1;
          else if (m === OIL) oilHits += 1;
          else if (m === LAVA) lavaHits += 1;
          else if (m === ACID) acidHits += 1;

          if (this.hopperMask[ci] === 1 || this.hopperMask[ci] === 5) {
            const tile = SandEngine.getTileOrigin(gx, gy, H);
            const hopper = this.hoppers.get(`${tile.left},${tile.top}`);
            if (hopper && hopper.mode === 'solid') {
              const code = HOPPER_DIR_CODE[hopper.out];
              hPushX += HOPPER_VEC_X[code];
              hPushY += HOPPER_VEC_Y[code];
              hCenterX += tile.left + TILE_SIZE * 0.5;
              hCenterY += tile.top + TILE_SIZE * 0.5;
              if (this.nextHopper(hopper) === null) hEject = true;
              hopperHits += 1;
            }
          }
        }

        const nInt = interior.length;
        const waterFrac = waterHits / nInt;
        const oilFrac = oilHits / nInt;
        const lavaFrac = lavaHits / nInt;
        const acidFrac = acidHits / nInt;
        const liquidFrac = Math.min(1, waterFrac + oilFrac + lavaFrac + acidFrac);
        if (liquidFrac > 0.14 || hopperHits > 0) {
          dynamicBlocked[idx] = 1;
        }

        const gravScale = Math.max(
          0.26,
          1 - 0.56 * waterFrac - 0.22 * oilFrac - 0.62 * lavaFrac - 0.48 * acidFrac
        );
        const gravAccel = 0.22 * gravScale;

        if (hopperHits > 0) {
          const hpLen = Math.hypot(hPushX, hPushY) || 1;
          const px = hPushX / hpLen;
          const py = hPushY / hpLen;
          const avgCx = hCenterX / hopperHits;
          const avgCy = hCenterY / hopperHits;
          const targetSpeed = hEject ? 1.55 : 1.15;
          obj.vx += (px * targetSpeed - obj.vx) * 0.28;
          obj.vy += (py * targetSpeed - obj.vy) * 0.28;
          const perpX = -py;
          const perpY = px;
          const offset = (avgCx - obj.x) * perpX + (avgCy - obj.y) * perpY;
          obj.vx += perpX * offset * 0.12;
          obj.vy += perpY * offset * 0.12;
          obj.omega *= 0.88;
        } else {
          obj.vx += gravX * gravAccel * dt;
          obj.vy += gravY * gravAccel * dt;
        }

        if (liquidFrac > 0) {
          const linDrag =
            0.996 -
            (0.18 * waterFrac + 0.10 * oilFrac + 0.30 * lavaFrac + 0.14 * acidFrac);
          const angDrag =
            0.991 -
            (0.24 * waterFrac + 0.14 * oilFrac + 0.36 * lavaFrac + 0.18 * acidFrac);
          const ld = Math.max(0.5, linDrag);
          const ad = Math.max(0.45, angDrag);
          obj.vx *= ld;
          obj.vy *= ld;
          obj.omega *= ad;
        } else {
          obj.vx *= 0.996;
          obj.vy *= 0.996;
          obj.omega *= 0.991;
        }

        const maxSpeed = hopperHits > 0 ? 3.2 : 3.2 * (1 - 0.68 * liquidFrac);
        const spdSq = obj.vx * obj.vx + obj.vy * obj.vy;
        if (spdSq > maxSpeed * maxSpeed) {
          const s = maxSpeed / Math.sqrt(spdSq);
          obj.vx *= s;
          obj.vy *= s;
        }
        if (obj.omega > 0.36) obj.omega = 0.36;
        else if (obj.omega < -0.36) obj.omega = -0.36;

        const prevX = obj.x;
        const prevY = obj.y;
        obj.x += obj.vx * dt;
        obj.y += obj.vy * dt;
        if (obj.omega !== 0) {
          obj.angle += obj.omega * dt;
          refreshCache(idx, obj);
        }

        // Barrera continua: el centro nunca atraviesa celdas sólidas en un subpaso
        if (this.isRigidStaticCell(Math.floor(obj.x), Math.floor(obj.y))) {
          let lo = 0;
          let hi = 1;
          for (let b = 0; b < 5; b++) {
            const mid = (lo + hi) * 0.5;
            const mx = prevX + (obj.x - prevX) * mid;
            const my = prevY + (obj.y - prevY) * mid;
            if (this.isRigidStaticCell(Math.floor(mx), Math.floor(my))) hi = mid;
            else lo = mid;
          }
          obj.x = prevX + (obj.x - prevX) * lo;
          obj.y = prevY + (obj.y - prevY) * lo;
        }
      }

      // 2. Colisión estática + granular (solo despiertos)
      for (let ai = 0; ai < awakeIdx.length; ai++) {
        const idx = awakeIdx[ai];
        staticPinned[idx] = 0;
      }

      for (let ai = 0; ai < awakeIdx.length; ai++) {
        const idx = awakeIdx[ai];
        const obj = activeObjs[idx];
        if (obj.sleeping) continue;

        const { perim } = this.getRigidLocalPoints(obj.w, obj.h);
        const cos = rCos[idx];
        const sin = rSin[idx];
        const mass = Math.max(RIGID_DENSITY, obj.w * obj.h * RIGID_DENSITY);
        const invMass = 1 / mass;
        const inertia = Math.max(1.2, ((mass * (obj.w * obj.w + obj.h * obj.h)) / 12) * 1.25);
        const invInertia = 1 / inertia;

        const staticRes = this.projectRigidOutOfStatic(obj, false);
        if (staticRes.hit) {
          staticPinned[idx] = 1;
          hadSupport[idx] = 1;
        }

        const contacts: RigidContact[] = [];
        for (let k = 0; k < staticRes.contacts.length; k++) {
          const sc = staticRes.contacts[k];
          if (sc.isBelt) dynamicBlocked[idx] = 1;
          contacts.push({
            rx: sc.rx,
            ry: sc.ry,
            nx: sc.nx,
            ny: sc.ny,
            restitution: 0.02,
            mu: sc.isBelt ? 0.92 : 0.72,
            invOtherMass: 0,
            beltVx: sc.beltVx,
            beltVy: sc.beltVy,
          });
        }

        let corrPosX = 0;
        let corrNegX = 0;
        let corrPosY = 0;
        let corrNegY = 0;
        const GRAN_SLOP = 0.014;

        for (let k = 0; k < perim.length; k++) {
          const pt = perim[k];
          const rx = pt[0] * cos - pt[1] * sin;
          const ry = pt[0] * sin + pt[1] * cos;
          const px = obj.x + rx;
          const py = obj.y + ry;
          const gx = Math.floor(px);
          const gy = Math.floor(py);
          if (gx < 0 || gx >= W || gy < 0 || gy >= H) continue;
          const ci = gy * W + gx;
          const m = this.mat[ci];

          if (sub === 0 && !isGrainMat(m) && !this.isRigidStaticCell(gx, gy)) {
            const topGx = Math.floor(px - gdx * 0.9);
            const topGy = Math.floor(py - gdy * 0.9);
            if (topGx >= 0 && topGx < W && topGy >= 0 && topGy < H) {
              const ti = topGy * W + topGx;
              const tm = this.mat[ti];
              if (
                isGrainMat(tm) &&
                this.vx[ti] * this.vx[ti] + this.vy[ti] * this.vy[ti] > 0.1156
              ) {
                const weight = tm === SNOW || tm === LEAVES ? 0.008 : 0.024;
                const impX = this.vx[ti] * weight;
                const impY = this.vy[ti] * weight;
                obj.vx += impX * invMass;
                obj.vy += impY * invMass;
                obj.omega += (rx * impY - ry * impX) * invInertia;
              }
            }
          }

          if (isGrainMat(m)) {
            const supX = gx + gdx;
            const supY = gy + gdy;
            const supportedBelow = isGranularCell(supX, supY);
            let neighborCount = 0;
            if (isGranularCell(gx, gy + 1)) neighborCount += 1;
            if (isGranularCell(gx, gy - 1)) neighborCount += 1;
            if (isGranularCell(gx + 1, gy)) neighborCount += 1;
            if (isGranularCell(gx - 1, gy)) neighborCount += 1;
            const settled = supportedBelow || neighborCount >= 2;

            const norm = computeGridNormal(gx, gy, isGranularCell);
            const nx = norm ? norm[0] : -gravX;
            const ny = norm ? norm[1] : -gravY;

            let pen =
              Math.abs(ny) >= Math.abs(nx)
                ? ny < 0 ? py - gy : gy + 1 - py
                : nx < 0 ? px - gx : gx + 1 - px;
            pen = Math.max(0, Math.min(settled ? 0.45 : 0.1, pen));

            if (settled) {
              hadSupport[idx] = 1;
              if (pen > GRAN_SLOP) {
                const pCorr = (pen - GRAN_SLOP) * 0.35;
                if (nx > 0) corrPosX = Math.max(corrPosX, nx * pCorr);
                else corrNegX = Math.max(corrNegX, -nx * pCorr);
                if (ny > 0) corrPosY = Math.max(corrPosY, ny * pCorr);
                else corrNegY = Math.max(corrNegY, -ny * pCorr);
              }
            }

            const isFluffy = m === SNOW || m === LEAVES;
            const invOtherMass = !settled ? 1.8 : isFluffy ? 0.15 : m === MIX ? 0.06 : 0;
            contacts.push({
              rx,
              ry,
              nx,
              ny,
              restitution: 0,
              mu: isFluffy ? 0.55 : 0.86,
              invOtherMass,
              beltVx: 0,
              beltVy: 0,
            });
          }
        }

        if (corrPosX > 0 || corrNegX > 0 || corrPosY > 0 || corrNegY > 0) {
          obj.x += Math.min(0.9, corrPosX) - Math.min(0.9, corrNegX);
          obj.y += Math.min(0.9, corrPosY) - Math.min(0.9, corrNegY);
        }

        const cLen = contacts.length;
        if (cLen > 0) {
          if (this.granJnBuf.length < cLen) {
            this.granJnBuf = new Float64Array(cLen * 2);
            this.granJtBuf = new Float64Array(cLen * 2);
          }
          const jnAcc = this.granJnBuf;
          const jtAcc = this.granJtBuf;
          for (let cIdx = 0; cIdx < cLen; cIdx++) {
            jnAcc[cIdx] = 0;
            jtAcc[cIdx] = 0;
          }
          const relax = cLen > 4 ? 0.85 : 1;
          for (let it = 0; it < 4; it++) {
            for (let cIdx = 0; cIdx < cLen; cIdx++) {
              const c = contacts[cIdx];
              const vpx = obj.vx - obj.omega * c.ry - c.beltVx;
              const vpy = obj.vy + obj.omega * c.rx - c.beltVy;
              const vn = vpx * c.nx + vpy * c.ny;

              const rCrossN = c.rx * c.ny - c.ry * c.nx;
              const kN = invMass + rCrossN * rCrossN * invInertia + c.invOtherMass;
              const e = it === 0 && vn < -0.95 ? c.restitution : 0;
              const djn = ((-(1 + e) * vn) / kN) * relax;
              const prevJn = jnAcc[cIdx];
              const nextJn = Math.max(0, prevJn + djn);
              jnAcc[cIdx] = nextJn;
              const applyJn = nextJn - prevJn;

              if (applyJn !== 0) {
                const impX = applyJn * c.nx;
                const impY = applyJn * c.ny;
                obj.vx += impX * invMass;
                obj.vy += impY * invMass;
                obj.omega += (c.rx * impY - c.ry * impX) * invInertia;
              }

              const vpx2 = obj.vx - obj.omega * c.ry - c.beltVx;
              const vpy2 = obj.vy + obj.omega * c.rx - c.beltVy;
              const tx = -c.ny;
              const ty = c.nx;
              const vt = vpx2 * tx + vpy2 * ty;
              const rCrossT = c.rx * ty - c.ry * tx;
              const kT = invMass + rCrossT * rCrossT * invInertia + c.invOtherMass;
              const djt = (-vt / kT) * relax;
              const isBelt = c.beltVx !== 0 || c.beltVy !== 0;
              const maxFriction = c.mu * Math.max(nextJn, isBelt ? 0.18 * mass : 0);
              const prevJt = jtAcc[cIdx];
              const nextJt = Math.max(-maxFriction, Math.min(maxFriction, prevJt + djt));
              jtAcc[cIdx] = nextJt;
              const applyJt = nextJt - prevJt;

              if (applyJt !== 0) {
                const fImpX = applyJt * tx;
                const fImpY = applyJt * ty;
                obj.vx += fImpX * invMass;
                obj.vy += fImpY * invMass;
                obj.omega += (c.rx * fImpY - c.ry * fImpX) * invInertia;
              }
            }
          }
        }
      }

      // Actualizar cuadrantes para reflejar el movimiento del subpaso
      this.rebuildRigidSpatialGrid(activeObjs);
      nodeNext = this.rigidNodeNext;
      nodeObj = this.rigidNodeObj;

      // 3A. Impulsos de velocidad usando solo vecinos del cuadrante espacial
      for (let idx = 0; idx < n; idx++) {
        grounded[idx] = staticPinned[idx] === 1 || activeObjs[idx].sleeping ? 1 : 0;
      }

      for (let pass = 0; pass < 3; pass++) {
        for (let ai = 0; ai < awakeIdx.length; ai++) {
          const i = awakeIdx[ai];
          const a = activeObjs[i];
          const aEx = rEx[i] + 0.5;
          const aEy = rEy[i] + 0.5;
          const c0 = Math.max(0, Math.min(cols - 1, (a.x - aEx) >> 4));
          const c1 = Math.max(0, Math.min(cols - 1, (a.x + aEx) >> 4));
          const r0 = Math.max(0, Math.min(rows - 1, (a.y - aEy) >> 4));
          const r1 = Math.max(0, Math.min(rows - 1, (a.y + aEy) >> 4));

          this.rigidPairStampId += 1;
          if (this.rigidPairStampId > 0x70000000) {
            pairStamp.fill(0);
            this.rigidPairStampId = 1;
          }
          const stamp = this.rigidPairStampId;

          for (let r = r0; r <= r1; r++) {
            const rowBase = r * cols;
            for (let c = c0; c <= c1; c++) {
              let node = cellHead[rowBase + c];
              while (node !== -1) {
                const j = nodeObj[node];
                node = nodeNext[node];
                if (j === i || pairStamp[j] === stamp) continue;
                pairStamp[j] = stamp;
                if (isAwake[j] === 1 && j < i) continue;

                const b = activeObjs[j];
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const radSum = rRad[i] + rRad[j];
                if (dx * dx + dy * dy > radSum * radSum) continue;
                if (
                  Math.abs(dx) > rEx[i] + rEx[j] + 0.01 ||
                  Math.abs(dy) > rEy[i] + rEy[j] + 0.01
                ) {
                  continue;
                }

                if (!this.testRigidSAT(a, b, rCos[i], rSin[i], rCos[j], rSin[j])) continue;
                const nx = this.satNx;
                const ny = this.satNy;
                const overlap = this.satOverlap;

                const gravDot = nx * gravX + ny * gravY;
                if (gravDot < -0.2) {
                  hadSupport[j] = 1;
                  if (grounded[i] === 1) grounded[j] = 1;
                } else if (gravDot > 0.2) {
                  hadSupport[i] = 1;
                  if (grounded[j] === 1) grounded[i] = 1;
                }

                const relVx = b.vx - a.vx;
                const relVy = b.vy - a.vy;
                if (b.sleeping && (relVx * relVx + relVy * relVy > 0.0576 || overlap > 0.22)) {
                  wakeBody(j);
                }

                this.resolveRigidPairVelocity(
                  a,
                  b,
                  nx,
                  ny,
                  rCos[i],
                  rSin[i],
                  rCos[j],
                  rSin[j],
                  grounded[i] === 1 && gravDot < -0.2,
                  grounded[j] === 1 && gravDot > 0.2
                );
              }
            }
          }
        }
      }

      // 3B. Separación geométrica pura usando cuadrantes espaciales
      for (let posPass = 0; posPass < 6; posPass++) {
        for (let ai = 0; ai < awakeIdx.length; ai++) {
          const i = awakeIdx[ai];
          const a = activeObjs[i];
          const aEx = rEx[i] + 0.5;
          const aEy = rEy[i] + 0.5;
          const c0 = Math.max(0, Math.min(cols - 1, (a.x - aEx) >> 4));
          const c1 = Math.max(0, Math.min(cols - 1, (a.x + aEx) >> 4));
          const r0 = Math.max(0, Math.min(rows - 1, (a.y - aEy) >> 4));
          const r1 = Math.max(0, Math.min(rows - 1, (a.y + aEy) >> 4));

          this.rigidPairStampId += 1;
          if (this.rigidPairStampId > 0x70000000) {
            pairStamp.fill(0);
            this.rigidPairStampId = 1;
          }
          const stamp = this.rigidPairStampId;

          for (let r = r0; r <= r1; r++) {
            const rowBase = r * cols;
            for (let c = c0; c <= c1; c++) {
              let node = cellHead[rowBase + c];
              while (node !== -1) {
                const j = nodeObj[node];
                node = nodeNext[node];
                if (j === i || pairStamp[j] === stamp) continue;
                pairStamp[j] = stamp;
                if (isAwake[j] === 1 && j < i) continue;

                const b = activeObjs[j];
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const radSum = rRad[i] + rRad[j];
                if (dx * dx + dy * dy > radSum * radSum) continue;
                if (
                  Math.abs(dx) > rEx[i] + rEx[j] + 0.01 ||
                  Math.abs(dy) > rEy[i] + rEy[j] + 0.01
                ) {
                  continue;
                }

                if (!this.testRigidSAT(a, b, rCos[i], rSin[i], rCos[j], rSin[j])) continue;
                const nx = this.satNx;
                const ny = this.satNy;
                const overlap = this.satOverlap;

                const gravDot = nx * gravX + ny * gravY;
                if (gravDot < -0.2) {
                  hadSupport[j] = 1;
                  if (grounded[i] === 1) grounded[j] = 1;
                } else if (gravDot > 0.2) {
                  hadSupport[i] = 1;
                  if (grounded[j] === 1) grounded[i] = 1;
                }

                if (overlap <= PAIR_SLOP) continue;
                if (b.sleeping && overlap > 0.22) {
                  wakeBody(j);
                }

                const massA = Math.max(RIGID_DENSITY, a.w * a.h * RIGID_DENSITY);
                const massB = Math.max(RIGID_DENSITY, b.w * b.h * RIGID_DENSITY);
                let wA = a.sleeping ? 0 : 1 / massA;
                let wB = b.sleeping ? 0 : 1 / massB;

                if (staticPinned[i] === 1 && staticPinned[j] === 0) wA *= 0.04;
                else if (grounded[i] === 1 && grounded[j] === 0 && gravDot < -0.15) wA *= 0.08;

                if (staticPinned[j] === 1 && staticPinned[i] === 0) wB *= 0.04;
                else if (grounded[j] === 1 && grounded[i] === 0 && gravDot > 0.15) wB *= 0.08;

                const wSum = wA + wB;
                if (wSum <= 0) continue;

                const corr = Math.min(2.5, (overlap - PAIR_SLOP) * 0.8);
                a.x -= nx * corr * (wA / wSum);
                a.y -= ny * corr * (wA / wSum);
                b.x += nx * corr * (wB / wSum);
                b.y += ny * corr * (wB / wSum);
              }
            }
          }
        }

        // Mantener muros sólidos inviolables en cada iteración de separación
        for (let ai = 0; ai < awakeIdx.length; ai++) {
          const idx = awakeIdx[ai];
          const obj = activeObjs[idx];
          if (obj.sleeping) continue;
          const res = this.projectRigidOutOfStatic(obj, true);
          if (res.hit) {
            staticPinned[idx] = 1;
            grounded[idx] = 1;
            hadSupport[idx] = 1;
            for (let k = 0; k < res.contacts.length; k++) {
              const sc = res.contacts[k];
              const vn = obj.vx * sc.nx + obj.vy * sc.ny;
              if (vn < 0) {
                obj.vx -= vn * sc.nx;
                obj.vy -= vn * sc.ny;
              }
            }
          }
        }
      }
    }

    // 4. Estabilización pesada, detección de movimiento y sueño rápido
    let anyMoved = false;
    for (let ai = 0; ai < awakeIdx.length; ai++) {
      const idx = awakeIdx[ai];
      const obj = activeObjs[idx];
      obj.x = Math.max(0.5, Math.min(W - 0.5, obj.x));
      obj.y = Math.max(0.5, Math.min(H - 0.5, obj.y));
      if (obj.angle > Math.PI) obj.angle -= Math.PI * 2;
      else if (obj.angle < -Math.PI) obj.angle += Math.PI * 2;

      const dxNet = obj.x - startX[idx];
      const dyNet = obj.y - startY[idx];
      const dispSq = dxNet * dxNet + dyNet * dyNet;
      const dAng = Math.abs(obj.angle - startAngle[idx]);
      if (dispSq > 1e-6 || dAng > 1e-4) {
        anyMoved = true;
      }

      if (obj.sleeping) continue;

      const speedSq = obj.vx * obj.vx + obj.vy * obj.vy;
      const angTip = Math.abs(obj.omega) * Math.max(obj.w, obj.h) * 0.5;

      if (hadSupport[idx] && !dynamicBlocked[idx]) {
        if (speedSq < 0.03 && angTip < 0.06) {
          obj.vx *= 0.65;
          obj.vy *= 0.65;
          obj.omega *= 0.6;
        }
        const nearZeroVel = speedSq < 0.011 && angTip < 0.036;
        const trappedStatic = dispSq < 0.032 * 0.032 && dAng < 0.012 && speedSq < 0.06 && angTip < 0.08;
        if (nearZeroVel || trappedStatic) {
          obj.vx *= 0.28;
          obj.vy *= 0.28;
          obj.omega *= 0.28;
          obj.sleepTimer += 1;
          if (obj.sleepTimer >= 4) {
            obj.sleeping = true;
            obj.vx = 0;
            obj.vy = 0;
            obj.omega = 0;
          }
        } else {
          obj.sleepTimer = 0;
        }
      } else {
        obj.sleepTimer = 0;
      }
    }

    if (anyMoved || this.rigidMaskDirty) {
      this.rigidMaskDirty = true;
      this.rebuildRigidMask();
      this.displaceParticlesFromRigid(!this.rigidForceFullDisplace);
    } else if (this.rigidForceFullDisplace) {
      this.displaceParticlesFromRigid(false);
    }
  }

  private testRigidSAT(
    a: RigidObject,
    b: RigidObject,
    ca: number,
    sa: number,
    cb: number,
    sb: number
  ): boolean {
    const haw = a.w * 0.5;
    const hah = a.h * 0.5;
    const hbw = b.w * 0.5;
    const hbh = b.h * 0.5;
    const dx = b.x - a.x;
    const dy = b.y - a.y;

    let minOverlap = Infinity;
    let bestNx = 0;
    let bestNy = 0;

    // Eje 0: (ca, sa)
    {
      const pB = Math.abs(ca * cb + sa * sb) * hbw + Math.abs(-ca * sb + sa * cb) * hbh;
      const d = dx * ca + dy * sa;
      const ov = haw + pB - Math.abs(d);
      if (ov <= 0) return false;
      minOverlap = ov;
      const s = d >= 0 ? 1 : -1;
      bestNx = ca * s;
      bestNy = sa * s;
    }
    // Eje 1: (-sa, ca)
    {
      const pB = Math.abs(-sa * cb + ca * sb) * hbw + Math.abs(sa * sb + ca * cb) * hbh;
      const d = -dx * sa + dy * ca;
      const ov = hah + pB - Math.abs(d);
      if (ov <= 0) return false;
      if (ov < minOverlap) {
        minOverlap = ov;
        const s = d >= 0 ? 1 : -1;
        bestNx = -sa * s;
        bestNy = ca * s;
      }
    }
    // Eje 2: (cb, sb)
    {
      const pA = Math.abs(cb * ca + sb * sa) * haw + Math.abs(-cb * sa + sb * ca) * hah;
      const d = dx * cb + dy * sb;
      const ov = pA + hbw - Math.abs(d);
      if (ov <= 0) return false;
      if (ov < minOverlap) {
        minOverlap = ov;
        const s = d >= 0 ? 1 : -1;
        bestNx = cb * s;
        bestNy = sb * s;
      }
    }
    // Eje 3: (-sb, cb)
    {
      const pA = Math.abs(-sb * ca + cb * sa) * haw + Math.abs(sb * sa + cb * ca) * hah;
      const d = -dx * sb + dy * cb;
      const ov = pA + hbh - Math.abs(d);
      if (ov <= 0) return false;
      if (ov < minOverlap) {
        minOverlap = ov;
        const s = d >= 0 ? 1 : -1;
        bestNx = -sb * s;
        bestNy = cb * s;
      }
    }

    this.satOverlap = minOverlap;
    this.satNx = bestNx;
    this.satNy = bestNy;
    return true;
  }

  private resolveRigidPairVelocity(
    a: RigidObject,
    b: RigidObject,
    bestNx: number,
    bestNy: number,
    ca: number,
    sa: number,
    cb: number,
    sb: number,
    aResist: boolean,
    bResist: boolean
  ): void {
    const RIGID_DENSITY = 2.8;
    const massA = Math.max(RIGID_DENSITY, a.w * a.h * RIGID_DENSITY);
    const massB = Math.max(RIGID_DENSITY, b.w * b.h * RIGID_DENSITY);
    const baseInvMassA = 1 / massA;
    const baseInvMassB = 1 / massB;
    const invMassA = a.sleeping ? 0 : aResist && !bResist ? baseInvMassA * 0.08 : baseInvMassA;
    const invMassB = b.sleeping ? 0 : bResist && !aResist ? baseInvMassB * 0.08 : baseInvMassB;
    const invSum = invMassA + invMassB;
    if (invSum <= 0) return;

    const inertiaA = Math.max(1.2, ((massA * (a.w * a.w + a.h * a.h)) / 12) * 1.25);
    const inertiaB = Math.max(1.2, ((massB * (b.w * b.w + b.h * b.h)) / 12) * 1.25);
    const invInertiaA = a.sleeping ? 0 : aResist && !bResist ? (1 / inertiaA) * 0.14 : 1 / inertiaA;
    const invInertiaB = b.sleeping ? 0 : bResist && !aResist ? (1 / inertiaB) * 0.14 : 1 / inertiaB;

    const haw = a.w * 0.5;
    const hah = a.h * 0.5;
    const hbw = b.w * 0.5;
    const hbh = b.h * 0.5;
    const cxArr = this.contactXBuf;
    const cyArr = this.contactYBuf;
    let cCount = 0;
    const tol = 0.09;
    const limBw = hbw + tol;
    const limBh = hbh + tol;
    const limAw = haw + tol;
    const limAh = hah + tol;

    for (let corner = 0; corner < 4; corner++) {
      const sx = corner === 0 || corner === 3 ? -1 : 1;
      const sy = corner < 2 ? -1 : 1;
      const ax = a.x + sx * haw * ca - sy * hah * sa;
      const ay = a.y + sx * haw * sa + sy * hah * ca;
      const rxb = ax - b.x;
      const ryb = ay - b.y;
      if (Math.abs(rxb * cb + ryb * sb) <= limBw && Math.abs(-rxb * sb + ryb * cb) <= limBh) {
        cxArr[cCount] = ax;
        cyArr[cCount] = ay;
        cCount += 1;
      }

      const bx = b.x + sx * hbw * cb - sy * hbh * sb;
      const by = b.y + sx * hbw * sb + sy * hbh * cb;
      const rxa = bx - a.x;
      const rya = by - a.y;
      if (Math.abs(rxa * ca + rya * sa) <= limAw && Math.abs(-rxa * sa + rya * ca) <= limAh) {
        cxArr[cCount] = bx;
        cyArr[cCount] = by;
        cCount += 1;
      }
    }

    if (cCount === 0) {
      cxArr[0] = (a.x + b.x) * 0.5;
      cyArr[0] = (a.y + b.y) * 0.5;
      cCount = 1;
    }

    const tx = -bestNy;
    const ty = bestNx;
    const jnAcc = this.contactJnBuf;
    const jtAcc = this.contactJtBuf;
    for (let k = 0; k < cCount; k++) {
      jnAcc[k] = 0;
      jtAcc[k] = 0;
    }
    const relax = cCount > 2 ? 0.85 : 1;

    for (let it = 0; it < 4; it++) {
      for (let cIdx = 0; cIdx < cCount; cIdx++) {
        const cx = cxArr[cIdx];
        const cy = cyArr[cIdx];
        const rAx = cx - a.x;
        const rAy = cy - a.y;
        const rBx = cx - b.x;
        const rBy = cy - b.y;

        const rvx = (b.vx - b.omega * rBy) - (a.vx - a.omega * rAy);
        const rvy = (b.vy + b.omega * rBx) - (a.vy + a.omega * rAx);
        const vn = rvx * bestNx + rvy * bestNy;

        const rACrossN = rAx * bestNy - rAy * bestNx;
        const rBCrossN = rBx * bestNy - rBy * bestNx;
        const kN = invSum + rACrossN * rACrossN * invInertiaA + rBCrossN * rBCrossN * invInertiaB;
        const e = it === 0 && vn < -0.95 ? 0.02 : 0;
        const djn = ((-(1 + e) * vn) / kN) * relax;
        const prevJn = jnAcc[cIdx];
        const nextJn = Math.max(0, prevJn + djn);
        jnAcc[cIdx] = nextJn;
        const applyJn = nextJn - prevJn;

        if (applyJn !== 0) {
          const impX = applyJn * bestNx;
          const impY = applyJn * bestNy;
          a.vx -= impX * invMassA;
          a.vy -= impY * invMassA;
          a.omega -= (rAx * impY - rAy * impX) * invInertiaA;
          b.vx += impX * invMassB;
          b.vy += impY * invMassB;
          b.omega += (rBx * impY - rBy * impX) * invInertiaB;
        }

        const rvx2 = (b.vx - b.omega * rBy) - (a.vx - a.omega * rAy);
        const rvy2 = (b.vy + b.omega * rBx) - (a.vy + a.omega * rAx);
        const vt = rvx2 * tx + rvy2 * ty;
        const rACrossT = rAx * ty - rAy * tx;
        const rBCrossT = rBx * ty - rBy * tx;
        const kT = invSum + rACrossT * rACrossT * invInertiaA + rBCrossT * rBCrossT * invInertiaB;
        const djt = (-vt / kT) * relax;
        const maxF = 0.78 * nextJn;
        const prevJt = jtAcc[cIdx];
        const nextJt = Math.max(-maxF, Math.min(maxF, prevJt + djt));
        jtAcc[cIdx] = nextJt;
        const applyJt = nextJt - prevJt;

        if (applyJt !== 0) {
          const fX = applyJt * tx;
          const fY = applyJt * ty;
          a.vx -= fX * invMassA;
          a.vy -= fY * invMassA;
          a.omega -= (rAx * fY - rAy * fX) * invInertiaA;
          b.vx += fX * invMassB;
          b.vy += fY * invMassB;
          b.omega += (rBx * fY - rBy * fX) * invInertiaB;
        }
      }
    }
  }

  private stepSimulation(): void {
    this.tickCount += 1;
    this.tickStamp += 1;
    if (this.tickStamp > 250) {
      this.updated.fill(0);
      this.tickStamp = 1;
    }

    const stamp = this.tickStamp;
    this.stepConveyors(stamp);
    this.stepSieves();
    this.stepHoppers(stamp);
    this.stepChestUnlocks();
    this.stepVortices();

    // 0,1,1,0: las tolvas actúan en ticks pares y así el barrido siguiente también alterna de lado
    const leftToRight = ((this.tickCount ^ (this.tickCount >> 1)) & 1) === 0;
    const W = this.width;
    const H = this.height;

    // Fast-path: classic 0° straight-down gravity preserves exact tuned physics
    if (this.gravityAngle === 0) {
      if (this.steamCount > 0 || this.gasCount > 0 || this.fireCount > 0 || this.sparkCount > 0) {
        for (let y = 0; y < H; y++) {
          for (let xi = 0; xi < W; xi++) {
            const x = leftToRight ? xi : W - 1 - xi;
            const i = y * W + x;
            const m = this.mat[i];
            if (this.updated[i] === stamp) continue;
            if (this.hopperMask[i] !== 0 && isHopperCargo(m, hopperModeOf(this.hopperMask[i]))) continue;
            if (m === GAS) {
              this.stepGas(x, y, i);
            } else if (m === STEAM) {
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
            m === WALL ||
            m === CONVEYOR ||
            m === STEAM ||
            m === GAS ||
            m === FIRE ||
            m === SPARK ||
            this.updated[i] === stamp
          ) {
            continue;
          }
          if (m === LEAVES && this.burnLeaves(x, y, i)) continue;
          if (m === COMPOST && this.reactCompostToFertilizer(x, y, i)) continue;
          if (this.isHeldByHopper(m, i)) {
            continue;
          }

          if (this.passThroughSieve(x, y, i)) continue;
          if (isHeavyGranular(m) && this.sinkSlowly(x, y, i)) continue;
          if (this.riseFromSieve(x, y, i)) continue;

          if (m === SAND || m === COAL || m === ROCK || m === COMPOST || m === FERTILIZER || m === DRY_FERTILIZER) {
            this.stepSand(x, y, i);
          } else if (isMeltableOre(m)) {
            this.stepMeltableOre(x, y, i, m as PaintableMat);
          } else if (m === WATER) {
            this.stepWater(x, y, i);
          } else if (m === SNOW || m === LEAVES) {
            this.stepSnow(x, y, i);
          } else if (m === MIX) {
            this.stepMix(x, y, i);
          } else if (m === LAVA) {
            this.stepLava(x, y, i);
          } else if (isMoltenLiquid(m)) {
            this.stepMoltenLiquid(x, y, i, m as PaintableMat);
          } else if (m === OIL) {
            this.stepOil(x, y, i);
          } else if (m === MUD) {
            this.stepMud(x, y, i);
          } else if (m === ACID) {
            this.stepAcid(x, y, i);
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

    if (this.steamCount > 0 || this.gasCount > 0 || this.fireCount > 0 || this.sparkCount > 0) {
      forEachOriented(-this.gravX, -this.gravY, (x, y, i) => {
        if (this.updated[i] === stamp) return;
        const m = this.mat[i];
        if (this.hopperMask[i] !== 0 && isHopperCargo(m, hopperModeOf(this.hopperMask[i]))) return;
        if (m === GAS) {
          this.stepGas(x, y, i);
        } else if (m === STEAM) {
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
        m === WALL ||
        m === CONVEYOR ||
        m === STEAM ||
        m === GAS ||
        m === FIRE ||
        m === SPARK ||
        this.updated[i] === stamp
      ) {
        return;
      }
      if (m === LEAVES && this.burnLeaves(x, y, i)) return;
      if (m === COMPOST && this.reactCompostToFertilizer(x, y, i)) return;
      if (this.isHeldByHopper(m, i)) {
        return;
      }

      if (this.passThroughSieve(x, y, i)) return;
      if (isHeavyGranular(m) && this.sinkSlowly(x, y, i)) return;
      if (this.riseFromSieve(x, y, i)) return;

      if (m === SAND || m === COAL || m === ROCK || m === COMPOST || m === FERTILIZER || m === DRY_FERTILIZER) {
        this.stepSandTilted(x, y, i);
      } else if (isMeltableOre(m)) {
        this.stepMeltableOre(x, y, i, m as PaintableMat);
      } else if (m === WATER) {
        this.stepLiquidTilted(x, y, i, WATER, 0.16, 2.4, 1.0, 0.65, 0.25, 0.5, 0.35);
      } else if (m === SNOW || m === LEAVES) {
        this.stepSnowTilted(x, y, i);
      } else if (m === MIX) {
        this.stepMixTilted(x, y, i);
      } else if (m === LAVA) {
        this.stepLiquidTilted(x, y, i, LAVA, 0.1, 1.4, 0.45, 0.28, 0.12, 0.22, 0.16);
      } else if (isMoltenLiquid(m)) {
        this.stepMoltenLiquid(x, y, i, m as PaintableMat);
      } else if (m === OIL) {
        this.stepLiquidTilted(x, y, i, OIL, 0.14, 2.0, 0.85, 0.52, 0.2, 0.4, 0.28);
      } else if (m === MUD) {
        this.stepMud(x, y, i);
      } else if (m === ACID) {
        this.stepAcid(x, y, i);
      }
    });
  }

  /**
   * Cintas y filtros. Las contiguas con igual sentido y filtro forman un grupo cuyo contorno
   * gira como una sola oruga, con un punto rojo por contorno.
   */
  private paintBelts(data: Uint8Array | Uint8ClampedArray): void {
    if (this.conveyors.size === 0 && this.filters.size === 0) return;
    type Belt = { tx: number; ty: number; dir: -1 | 1; mats: PaintableMat[] | null };
    const belts = new Map<string, Belt>();
    for (const [key, c] of this.conveyors) belts.set(key, { tx: c.tx, ty: c.ty, dir: c.dir, mats: null });
    for (const [key, f] of this.filters) belts.set(key, { tx: f.tx, ty: f.ty, dir: f.dir, mats: f.filterMats });

    const W = this.width;
    const H = this.height;
    const beltStep = Math.floor(this.tickCount / 5);
    const seen = new Set<string>();
    const paint = (x: number, y: number, r: number, g: number, b: number) => {
      if (x < 0 || x >= W || y < 0 || y >= H) return;
      const p = (y * W + x) * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = 255;
    };
    // Sentidos: este, sur, oeste, norte
    const stepX = [1, 0, -1, 0];
    const stepY = [0, 1, 0, -1];

    for (const [key, first] of belts) {
      if (seen.has(key)) continue;
      seen.add(key);
      const signature = `${first.dir}:${first.mats?.join() ?? ''}`;
      const group = [first];
      const members = new Set([key]);
      for (let n = 0; n < group.length; n++) {
        for (let d = 0; d < 4; d++) {
          const next = `${group[n].tx + stepX[d] * TILE_SIZE},${group[n].ty + stepY[d] * TILE_SIZE}`;
          const belt = belts.get(next);
          if (!belt || seen.has(next) || `${belt.dir}:${belt.mats?.join() ?? ''}` !== signature) continue;
          seen.add(next);
          members.add(next);
          group.push(belt);
        }
      }
      const inGroup = (x: number, y: number) =>
        members.has(
          `${first.tx + Math.floor((x - first.tx) / TILE_SIZE) * TILE_SIZE},${first.ty + Math.floor((y - first.ty) / TILE_SIZE) * TILE_SIZE}`
        );

      // Recorre cada contorno del grupo dejando el exterior a la izquierda
      const edge = new Set<string>();
      for (const tile of group) {
        for (const [lx, ly] of BELT_BORDER) {
          const sx = tile.tx + lx;
          const sy = tile.ty + ly;
          if (edge.has(`${sx},${sy}`)) continue;
          let d = [0, 1, 2, 3].find((v) => !inGroup(sx + stepX[(v + 3) % 4], sy + stepY[(v + 3) % 4]));
          if (d === undefined) continue;
          const loop: Array<[number, number]> = [];
          let x = sx;
          let y = sy;
          let firstMove = -1;
          for (;;) {
            const heading: number = d;
            d = [3, 0, 1, 2]
              .map((turn) => (heading + turn) % 4)
              .find((v) => inGroup(x + stepX[v], y + stepY[v]))!;
            if (x === sx && y === sy) {
              if (d === firstMove) break;
              if (firstMove < 0) firstMove = d;
            }
            loop.push([x, y]);
            edge.add(`${x},${y}`);
            x += stepX[d];
            y += stepY[d];
          }
          const len = loop.length;
          loop.forEach(([px, py], k) => {
            const t = (((k - beltStep * first.dir) % len) + len) % len;
            if (t === 0) paint(px, py, 239, 68, 68);
            else if ((t >> 1) & 1) paint(px, py, 86, 90, 100);
            else paint(px, py, 150, 156, 166);
          });
        }
      }

      for (const belt of group) {
        const colorA = belt.mats && FILTER_SIEVE_COLOR[belt.mats[0]];
        const colorB = belt.mats && FILTER_SIEVE_COLOR[belt.mats[1] ?? belt.mats[0]];
        for (let ly = 0; ly < TILE_SIZE; ly++) {
          for (let lx = 0; lx < TILE_SIZE; lx++) {
            const gx = belt.tx + lx;
            const gy = belt.ty + ly;
            if (edge.has(`${gx},${gy}`)) continue;
            const seam = lx === 0 || ly === 0 || lx === TILE_SIZE - 1 || ly === TILE_SIZE - 1;
            if (colorA && colorB) {
              // Tamiz; los píxeles restantes quedan transparentes para ver pasar las partículas
              if (seam || (lx + ly) & 1) continue;
              const [r, g, b] = (((ly - 1) * 3 + lx - 1) >> 1) & 1 ? colorB : colorA;
              paint(gx, gy, r, g, b);
            } else if (seam) paint(gx, gy, 58, 60, 68);
            else if (lx === 2 && ly === 2) paint(gx, gy, 242, 242, 240);
            else paint(gx, gy, 22, 22, 26);
          }
        }
      }
    }
  }

  private ensureSignBuffer(): void {
    if (this.signRenderVersion === this.signVersion) return;
    this.signRenderVersion = this.signVersion;
    const W = this.width;
    const H = this.height;
    if (this.signImageData.width !== W || this.signImageData.height !== H) {
      this.signImageData = new ImageData(W, H);
      this.signPixels = this.signImageData.data;
    } else {
      this.signPixels.fill(0);
    }
    if (this.defaultSignMask.length !== W * H) {
      this.defaultSignMask = new Uint8Array(W * H);
    } else {
      this.defaultSignMask.fill(0);
    }
    this.defaultSignOverlays = [];
    if (this.signs.size === 0) return;

    const sp = this.signPixels;
    const phaseY = ((H % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
    const paint = (gx: number, gy: number, r: number, g: number, b: number) => {
      if (gx < 0 || gx >= W || gy < 0 || gy >= H) return;
      const p = (gy * W + gx) * 4;
      sp[p] = clampByte(r);
      sp[p + 1] = clampByte(g);
      sp[p + 2] = clampByte(b);
      sp[p + 3] = 255;
    };

    const visited = new Set<string>();
    const components: SignTile[][] = [];

    for (const startTile of this.signs.values()) {
      const startKey = `${startTile.tx},${startTile.ty}`;
      if (visited.has(startKey)) continue;
      visited.add(startKey);
      const comp: SignTile[] = [];
      const queue = [startKey];
      let head = 0;
      while (head < queue.length) {
        const curKey = queue[head++];
        const cur = this.signs.get(curKey);
        if (!cur) continue;
        comp.push(cur);

        const nUp = this.signs.has(`${cur.tx},${cur.ty - TILE_SIZE}`);
        const nDown = this.signs.has(`${cur.tx},${cur.ty + TILE_SIZE}`);
        const nLeft = this.signs.has(`${cur.tx - TILE_SIZE},${cur.ty}`);
        const nRight = this.signs.has(`${cur.tx + TILE_SIZE},${cur.ty}`);
        const nUL = this.signs.has(`${cur.tx - TILE_SIZE},${cur.ty - TILE_SIZE}`);
        const nUR = this.signs.has(`${cur.tx + TILE_SIZE},${cur.ty - TILE_SIZE}`);
        const nDL = this.signs.has(`${cur.tx - TILE_SIZE},${cur.ty + TILE_SIZE}`);
        const nDR = this.signs.has(`${cur.tx + TILE_SIZE},${cur.ty + TILE_SIZE}`);

        for (let ly = 0; ly < TILE_SIZE; ly++) {
          const gy = cur.ty + ly;
          if (gy < 0 || gy >= H) continue;
          const isTopEdge = ly === 0 && !nUp;
          const isBotEdge = ly === TILE_SIZE - 1 && !nDown;
          for (let lx = 0; lx < TILE_SIZE; lx++) {
            const gx = cur.tx + lx;
            if (gx < 0 || gx >= W) continue;
            const isLeftEdge = lx === 0 && !nLeft;
            const isRightEdge = lx === TILE_SIZE - 1 && !nRight;
            const isInnerCorner =
              (lx === 0 && ly === 0 && nUp && nLeft && !nUL) ||
              (lx === TILE_SIZE - 1 && ly === 0 && nUp && nRight && !nUR) ||
              (lx === 0 && ly === TILE_SIZE - 1 && nDown && nLeft && !nDL) ||
              (lx === TILE_SIZE - 1 && ly === TILE_SIZE - 1 && nDown && nRight && !nDR);

            const isBorder = isTopEdge || isBotEdge || isLeftEdge || isRightEdge || isInnerCorner;
            const n = hash2D(gx, gy, this.seed + 313);
            if (isBorder) {
              const delta = (n - 0.5) * 18;
              const hi = isTopEdge || isLeftEdge ? 14 : 0;
              const lo = isBotEdge || isRightEdge ? -18 : 0;
              const glint = n > 0.92 ? 12 : n < 0.08 ? -10 : 0;
              paint(gx, gy, 138 + hi + lo + delta * 0.8 + glint, 54 + hi * 0.5 + lo * 0.4 + delta * 0.35, 218 + hi * 0.7 + lo * 0.7 + delta * 0.9 + glint);
            } else {
              // Negro profundo con sutil textura pixel-art para integrarse en la escena
              const grain = (n - 0.5) * 7;
              const subtleTint = ((gx + gy) & 1) === 0 ? 1 : -1;
              paint(gx, gy, 12 + grain + subtleTint, 10 + grain * 0.8, 16 + grain + subtleTint);
            }
          }
        }

        for (const [nx, ny] of [
          [cur.tx, cur.ty - TILE_SIZE],
          [cur.tx - TILE_SIZE, cur.ty],
          [cur.tx + TILE_SIZE, cur.ty],
          [cur.tx, cur.ty + TILE_SIZE],
        ]) {
          const nk = `${nx},${ny}`;
          if (!visited.has(nk) && this.signs.has(nk)) {
            visited.add(nk);
            queue.push(nk);
          }
        }
      }
      components.push(comp);
    }

    // Renderizar texto centrado dentro del rectángulo inscrito mayor de cada conjunto continuo
    for (const comp of components) {
      const rawText = comp[0]?.text ?? '';
      if (!rawText.trim()) continue;

      let minC = Infinity;
      let maxC = -Infinity;
      let minR = Infinity;
      let maxR = -Infinity;
      const cellSet = new Set<string>();
      for (const t of comp) {
        const c = Math.round(t.tx / TILE_SIZE);
        const r = Math.round((t.ty - phaseY) / TILE_SIZE);
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        cellSet.add(`${c},${r}`);
      }
      const cols = maxC - minC + 1;
      const rows = maxR - minR + 1;
      const heights = new Int32Array(cols);
      let bestArea = 0;
      let rectC0 = minC;
      let rectC1 = minC;
      let rectR0 = minR;
      let rectR1 = minR;

      for (let lr = 0; lr < rows; lr++) {
        for (let lc = 0; lc < cols; lc++) {
          heights[lc] = cellSet.has(`${minC + lc},${minR + lr}`) ? heights[lc] + 1 : 0;
        }
        for (let lc = 0; lc < cols; lc++) {
          if (heights[lc] === 0) continue;
          let minH = heights[lc];
          for (let rc = lc; rc < cols && heights[rc] > 0; rc++) {
            if (heights[rc] < minH) minH = heights[rc];
            const area = (rc - lc + 1) * minH;
            if (area > bestArea) {
              bestArea = area;
              rectC0 = minC + lc;
              rectC1 = minC + rc;
              rectR1 = minR + lr;
              rectR0 = rectR1 - minH + 1;
            }
          }
        }
      }

      const innerLeft = Math.max(0, rectC0 * TILE_SIZE + 1);
      const innerRight = Math.min(W - 1, (rectC1 + 1) * TILE_SIZE - 2);
      const innerTop = Math.max(0, rectR0 * TILE_SIZE + phaseY + 1);
      const innerBottom = Math.min(H - 1, (rectR1 + 1) * TILE_SIZE + phaseY - 2);
      const innerW = innerRight - innerLeft + 1;
      const innerH = innerBottom - innerTop + 1;
      if (innerW < 3 || innerH < 3) continue;

      this.defaultSignOverlays.push({
        innerLeft,
        innerTop,
        innerW,
        innerH,
        text: rawText,
        fontSize: this.clampSignSize(comp[0]?.fontSize),
      });
      for (let gy = innerTop; gy <= innerBottom; gy++) {
        const rowBase = gy * W;
        for (let gx = innerLeft; gx <= innerRight; gx++) {
          this.defaultSignMask[rowBase + gx] = 1;
        }
      }
    }
  }

  renderToBuffer(cursorX: number | null, cursorY: number | null, isHoldingHand: boolean, toolSize: number): void {
    const W = this.width;
    const H = this.height;
    this.updateBackdrop();
    const data = this.pixels;
    const t = this.tickCount;
    this.ensureSignBuffer();
    const hasSigns = this.signs.size > 0;
    const hasDefaultSigns = this.defaultSignOverlays.length > 0;
    const sp = this.signPixels;

    for (let y = 0; y < H; y++) {
      const isMajorGridY = y > 0 && y % 20 === 0;

      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const p = i * 4;
        const b = i * 3;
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
        } else if (m === ACID) {
          const wave = Math.sin(t * 0.07 + x * 0.3 + y * 0.2) * 10;
          const bubble = this.fireLife[i] > 0 && hash2D(x, y, this.seed + (t >> 2)) > 0.6 ? 60 : 0;
          data[p] = clampByte(this.colR[i] + wave + bubble);
          data[p + 1] = clampByte(this.colG[i] + wave + bubble);
          data[p + 2] = clampByte(this.colB[i] + bubble);
          data[p + 3] = 255;
        } else if (m === GAS) {
          const mix = 0.55 + Math.sin(t * 0.04 + x * 0.21 - y * 0.17) * 0.15;
          if (hasDefaultSigns && this.defaultSignMask[i] === 1) {
            data[p] = this.colR[i];
            data[p + 1] = this.colG[i];
            data[p + 2] = this.colB[i];
            data[p + 3] = clampByte(mix * 255);
          } else {
            const signBg = hasSigns && sp[p + 3] !== 0;
            const br = signBg ? sp[p] : this.backdrop[b];
            const bg = signBg ? sp[p + 1] : this.backdrop[b + 1];
            const bb = signBg ? sp[p + 2] : this.backdrop[b + 2];
            data[p] = clampByte(br + (this.colR[i] - br) * mix);
            data[p + 1] = clampByte(bg + (this.colG[i] - bg) * mix);
            data[p + 2] = clampByte(bb + (this.colB[i] - bb) * mix);
            data[p + 3] = 255;
          }
        } else if ((m === LEAVES && this.fireLife[i] === 0) || m === COAL || m === ROCK || m === COMPOST || m === FERTILIZER || m === DRY_FERTILIZER || m === MUD) {
          const light = y > 0 && this.mat[i - W] === EMPTY ? 12 : 0;
          data[p] = clampByte(this.colR[i] + light);
          data[p + 1] = clampByte(this.colG[i] + light);
          data[p + 2] = clampByte(this.colB[i] + light);
          data[p + 3] = 255;
        } else if (isMeltableOre(m)) {
          // Brillo metálico/cristalino y leve resplandor anaranjado mientras se calienta en lava
          const topLight = y > 0 && this.mat[i - W] === EMPTY ? 16 : 0;
          const glint = Math.sin(t * 0.08 + x * 0.65 + y * 0.45) > 0.92 ? 22 : 0;
          const heat = this.fireLife[i] > 0 ? Math.max(0, 1 - this.fireLife[i] / 220) : 0;
          const rr = this.colR[i] + topLight + glint;
          const gg = this.colG[i] + topLight + glint;
          const bb = this.colB[i] + topLight + glint;
          data[p] = clampByte(rr + (255 - rr) * heat * 0.58);
          data[p + 1] = clampByte(gg + (120 - gg) * heat * 0.42);
          data[p + 2] = clampByte(bb * (1 - heat * 0.5));
          data[p + 3] = 255;
        } else if (isMoltenLiquid(m)) {
          // Brillo líquido incandescente con ondulación lenta
          const surf = y > 0 && (this.mat[i - W] === EMPTY || this.mat[i - W] === LAVA) ? 16 : 0;
          const glow =
            Math.sin(t * 0.045 + x * 0.22 - y * 0.2) * 14 +
            Math.cos(t * 0.03 - x * 0.17 + y * 0.15) * 9;
          data[p] = clampByte(this.colR[i] + surf + glow);
          data[p + 1] = clampByte(this.colG[i] + surf * 0.8 + glow * 0.78);
          data[p + 2] = clampByte(this.colB[i] + surf * 0.4 + glow * 0.35);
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
          if (hasDefaultSigns && this.defaultSignMask[i] === 1) {
            data[p] = this.colR[i];
            data[p + 1] = this.colG[i];
            data[p + 2] = this.colB[i];
            data[p + 3] = clampByte(alpha * 255);
          } else {
            const invAlpha = 1 - alpha;
            const signBg = hasSigns && sp[p + 3] !== 0;
            const br = signBg ? sp[p] : this.backdrop[b];
            const bg = signBg ? sp[p + 1] : this.backdrop[b + 1];
            const bb = signBg ? sp[p + 2] : this.backdrop[b + 2];
            data[p] = (this.colR[i] * alpha + br * invAlpha) | 0;
            data[p + 1] = (this.colG[i] * alpha + bg * invAlpha) | 0;
            data[p + 2] = (this.colB[i] * alpha + bb * invAlpha) | 0;
            data[p + 3] = 255;
          }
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
        } else if (m === FIRE || (m === LEAVES && this.fireLife[i] > 0)) {
          // Las hojas usan la misma rampa de color, con calor irregular y desfasado por celda
          const phase = (hash2D(x, y, this.seed) * 16) | 0;
          const lifeFrac =
            m === FIRE ? Math.min(1, this.fireLife[i] / 64) : 0.3 + hash2D(x, y, this.seed + ((t + phase) >> 3)) * 0.65;
          const flicker = m === FIRE ? Math.sin(t * 0.55 + x * 1.7 + y * 1.3) * 0.12 : 0;
          const heat = Math.max(0, Math.min(1, lifeFrac + flicker));
          let rr: number;
          let gg: number;
          let bb: number;
          let fireAlpha = 255;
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
          } else if (hasDefaultSigns && this.defaultSignMask[i] === 1) {
            const u = heat / 0.32;
            rr = 228;
            gg = 74;
            bb = 18;
            fireAlpha = clampByte(u * 255);
          } else {
            const u = heat / 0.32;
            const signBg = hasSigns && sp[p + 3] !== 0;
            const br = signBg ? sp[p] : this.backdrop[b];
            const bg = signBg ? sp[p + 1] : this.backdrop[b + 1];
            const baseB = signBg ? sp[p + 2] : this.backdrop[b + 2];
            rr = clampByte(br + u * (228 - br));
            gg = clampByte(bg + u * (74 - bg));
            bb = clampByte(baseB + u * (18 - baseB));
          }
          data[p] = rr;
          data[p + 1] = gg;
          data[p + 2] = bb;
          data[p + 3] = fireAlpha;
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
          if (hasDefaultSigns && this.defaultSignMask[i] === 1) {
            data[p] = sr;
            data[p + 1] = sg;
            data[p + 2] = sb;
            data[p + 3] = clampByte(alpha * 255);
          } else {
            const signBg = hasSigns && sp[p + 3] !== 0;
            const br = signBg ? sp[p] : this.backdrop[b];
            const bg = signBg ? sp[p + 1] : this.backdrop[b + 1];
            const bb = signBg ? sp[p + 2] : this.backdrop[b + 2];
            data[p] = (sr * alpha + br * (1 - alpha)) | 0;
            data[p + 1] = (sg * alpha + bg * (1 - alpha)) | 0;
            data[p + 2] = (sb * alpha + bb * (1 - alpha)) | 0;
            data[p + 3] = 255;
          }
        } else if (m === WALL) {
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
        } else if (hasSigns && sp[p + 3] !== 0) {
          if (hasDefaultSigns && this.defaultSignMask[i] === 1) {
            data[p] = 0;
            data[p + 1] = 0;
            data[p + 2] = 0;
            data[p + 3] = 0;
          } else {
            data[p] = sp[p];
            data[p + 1] = sp[p + 1];
            data[p + 2] = sp[p + 2];
            data[p + 3] = 255;
          }
        } else {
          if (isMajorGridY || (x > 0 && x % 20 === 0)) {
            data[p] = clampByte(this.backdrop[b] + 7);
            data[p + 1] = clampByte(this.backdrop[b + 1] + 6);
            data[p + 2] = clampByte(this.backdrop[b + 2] + 5);
            data[p + 3] = 255;
          } else {
            data[p] = this.backdrop[b];
            data[p + 1] = this.backdrop[b + 1];
            data[p + 2] = this.backdrop[b + 2];
            data[p + 3] = 255;
          }
        }
      }
    }

    // Zona de Buffer en el fondo: tiñe píxeles vacíos de verde esmeralda para que las partículas queden delante
    if (this.buffers.size > 0) {
      for (const bt of this.buffers.values()) {
        const yEnd = Math.min(H, bt.ty + TILE_SIZE);
        const xEnd = Math.min(W, bt.tx + TILE_SIZE);
        for (let y = Math.max(0, bt.ty); y < yEnd; y++) {
          const rowBase = y * W;
          for (let x = Math.max(0, bt.tx); x < xEnd; x++) {
            const i = rowBase + x;
            if (this.mat[i] !== EMPTY) continue;
            const p = i * 4;
            if (hasSigns && sp[p + 3] !== 0) continue;
            const br = data[p];
            const bg = data[p + 1];
            const bb = data[p + 2];
            data[p] = clampByte(br * 0.72 + 16 * 0.28);
            data[p + 1] = clampByte(bg * 0.72 + 185 * 0.28);
            data[p + 2] = clampByte(bb * 0.72 + 129 * 0.28);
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
              if (data[gp + 3] === 0) continue;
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

    this.paintBelts(data);

    // Transparent 5x5 directional hoppers: gray 1px outer border; the final exit tile replaces its straight end with an internal chevron arrow
    if (this.hoppers.size > 0) {
      for (const hopper of this.hoppers.values()) {
        const dirCode = HOPPER_DIR_CODE[hopper.out];
        const dx = HOPPER_VEC_X[dirCode];
        const dy = HOPPER_VEC_Y[dirCode];
        const hasAhead = this.nextHopper(hopper) !== null;
        // Lados abiertos: la salida conectada y cada tolva que alimenta a esta
        const feeds = (ox: number, oy: number): boolean => {
          const other = this.hoppers.get(`${hopper.tx + ox * TILE_SIZE},${hopper.ty + oy * TILE_SIZE}`);
          return !!other && this.nextHopper(other) === hopper;
        };
        const openTop = (hasAhead && dy === -1) || feeds(0, -1);
        const openBottom = (hasAhead && dy === 1) || feeds(0, 1);
        const openLeft = (hasAhead && dx === -1) || feeds(-1, 0);
        const openRight = (hasAhead && dx === 1) || feeds(1, 0);

        if (hopper.mode === 'sieve') {
          for (let ly = 0; ly < TILE_SIZE; ly++) {
            for (let lx = 0; lx < TILE_SIZE; lx++) {
              const gx = hopper.tx + lx;
              const gy = hopper.ty + ly;
              if (gx < 0 || gx >= W || gy < 0 || gy >= H) continue;
              const frame = lx === 0 || lx === TILE_SIZE - 1 || ly === TILE_SIZE - 1;
              if (!frame && (lx + ly) & 1) continue;
              const p = (gy * W + gx) * 4;
              data[p] = frame ? 244 : 238;
              data[p + 1] = frame ? 194 : 238;
              data[p + 2] = frame ? 176 : 236;
              data[p + 3] = 255;
            }
          }
          this.paintSieveBubbles(data, hopper);
          continue;
        }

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
              if (hopper.out === 'up') {
                isReplacedExitEdge = isTop && !isCorner;
                isArrowPixel = (ly === 0 && lx === 2) || (ly === 1 && (lx === 1 || lx === 3));
              } else if (hopper.out === 'down') {
                isReplacedExitEdge = isBottom && !isCorner;
                isArrowPixel = (ly === 4 && lx === 2) || (ly === 3 && (lx === 1 || lx === 3));
              } else if (hopper.out === 'left') {
                isReplacedExitEdge = isLeft && !isCorner;
                isArrowPixel = (lx === 0 && ly === 2) || (lx === 1 && (ly === 1 || ly === 3));
              } else {
                isReplacedExitEdge = isRight && !isCorner;
                isArrowPixel = (lx === 4 && ly === 2) || (lx === 3 && (ly === 1 || ly === 3));
              }
            }

            const onClosedSide =
              (isTop && !openTop) || (isBottom && !openBottom) || (isLeft && !openLeft) || (isRight && !openRight);
            const drawBorder = (isCorner || onClosedSide) && !isReplacedExitEdge;

            if (!drawBorder && !isArrowPixel) continue;
            // La flecha nunca tapa material
            if (!drawBorder && this.mat[gy * W + gx] !== EMPTY) continue;

            const p = (gy * W + gx) * 4;
            const borderShade = isCorner ? 176 : isArrowPixel ? 178 : 146;

            // Las bombas son azuladas y las tolvas de gases verdosas
            data[p] = hopper.mode === 'liquid' ? borderShade - 70 : hopper.mode === 'gas' ? borderShade - 34 : borderShade;
            data[p + 1] = hopper.mode === 'gas' ? borderShade + 48 : borderShade + 5;
            data[p + 2] = hopper.mode === 'liquid' ? borderShade + 60 : hopper.mode === 'gas' ? borderShade - 60 : borderShade + 12;
            data[p + 3] = 255;
          }
        }
      }
    }

    for (const f of this.forges.values()) {
      const w = INGOT_WIDTH;
      const h = INGOT_HEIGHT;
      const [dx, dy] = FORGE_VEC[f.dir];
      const metal = FILTER_SIEVE_COLOR[FORGE_METALS[f.metal].solid];
      const paint = (lx: number, ly: number, c: readonly number[]) => {
        const gx = f.tx + lx;
        const gy = f.ty - TILE_SIZE + ly;
        if (gx < 0 || gx >= W || gy < 0 || gy >= H) return;
        const p = (gy * W + gx) * 4;
        data[p] = c[0];
        data[p + 1] = c[1];
        data[p + 2] = c[2];
        data[p + 3] = 255;
      };
      // Carcasa de hierro con bisel
      for (let ly = 0; ly < FORGE_SIZE; ly++) {
        for (let lx = 0; lx < FORGE_SIZE; lx++) {
          const light = lx === 0 || ly === 0;
          const dark = lx === 9 || ly === 9;
          paint(lx, ly, dark ? [38, 34, 42] : light ? [156, 146, 158] : (lx + ly) % 2 ? [88, 80, 92] : [100, 91, 104]);
        }
      }
      for (const [lx, ly] of [[8, 1], [1, 8], [8, 8]]) paint(lx, ly, [210, 200, 184]);

      // Coordenadas orientadas: avance hacia la salida y posición lateral
      const face = (along: number, side: number, c: readonly number[]) =>
        paint(
          dx === 0 ? side : dx > 0 ? along : 9 - along,
          dy === 0 ? side : dy > 0 ? along : 9 - along,
          c
        );
      // Rejilla de entrada en toda la cara posterior
      for (let side = 1; side < 9; side++) face(0, side, side % 2 ? [14, 10, 12] : metal);
      // Boquilla de salida con flecha
      for (let side = 2; side < 8; side++) face(8, side, [44, 36, 32]);
      for (const [along, side] of [[9, 4], [9, 5], [8, 3], [8, 4], [8, 5], [8, 6]]) face(along, side, [252, 214, 92]);

      // Molde central: se llena de abajo hacia arriba y el metal ondula en tonos mientras trabaja
      const x0 = (FORGE_SIZE - w) >> 1;
      const y0 = 5 - (h >> 1);
      const phase = Math.floor(performance.now() / 160);
      for (let ly = 0; ly < h; ly++) {
        for (let lx = 0; lx < w; lx++) {
          const filled = (h - 1 - ly) * w + lx < f.count;
          const tone = f.busy ? [0.7, 1, 1.35][(phase + lx + ly) % 3] : 1;
          paint(x0 + lx, y0 + ly, filled ? metal.map((v) => Math.min(255, Math.round(v * tone))) : [22, 18, 24]);
        }
      }

      // Luz de estado
      const led = f.busy ? [52, 224, 84] : [232, 46, 46];
      paint(1, 1, f.busy ? [190, 255, 200] : [255, 170, 160]);
      paint(2, 1, led);
      paint(1, 2, led);
      paint(2, 2, f.busy ? [26, 128, 48] : [134, 22, 26]);
    }

    // Cofres 10×10: base café y tapa con color del material elegido y borde dorado
    for (const c of this.chests.values()) {
      const lidMat = c.outputMat ? FILTER_ELEMENT_MAT_MAP[c.outputMat] : null;
      const lidBase = lidMat !== null ? TERRAIN_RGB[lidMat] : [138, 86, 44];
      const paint = (lx: number, ly: number, rgb: readonly [number, number, number]) => {
        const gx = c.tx + lx;
        const gy = c.ty - TILE_SIZE + ly;
        if (gx < 0 || gx >= W || gy < 0 || gy >= H) return;
        const p = (gy * W + gx) * 4;
        data[p] = rgb[0];
        data[p + 1] = rgb[1];
        data[p + 2] = rgb[2];
        data[p + 3] = 255;
      };
      const goldLight: readonly [number, number, number] = [248, 212, 92];
      const goldMid: readonly [number, number, number] = [214, 162, 42];
      const goldDark: readonly [number, number, number] = [146, 98, 20];
      const woodBase: readonly [number, number, number] = [108, 66, 34];
      const woodDark: readonly [number, number, number] = [74, 42, 20];
      const woodHi: readonly [number, number, number] = [132, 84, 44];
      for (let ly = 0; ly < CHEST_SIZE; ly++) {
        for (let lx = 0; lx < CHEST_SIZE; lx++) {
          if (ly < 5) {
            // Tapa superior con borde dorado y color del material elegido
            const isBorder = ly === 0 || lx === 0 || lx === CHEST_SIZE - 1 || ly === 4;
            if (isBorder) {
              const col = ly === 0 || lx === 0 ? goldLight : ly === 4 ? goldDark : goldMid;
              paint(lx, ly, col);
            } else {
              const shade = ly === 1 ? 20 : ly === 3 ? -18 : 0;
              paint(lx, ly, [
                clampByte(lidBase[0] + shade),
                clampByte(lidBase[1] + shade),
                clampByte(lidBase[2] + shade),
              ]);
            }
          } else {
            // Base inferior café (dos bloques de abajo)
            const isRim = lx === 0 || lx === CHEST_SIZE - 1 || ly === CHEST_SIZE - 1;
            if (isRim) {
              paint(lx, ly, ly === CHEST_SIZE - 1 || lx === CHEST_SIZE - 1 ? [54, 30, 14] : woodDark);
            } else if (ly === 6) {
              paint(lx, ly, woodDark);
            } else {
              paint(lx, ly, (lx + ly) % 3 === 0 ? woodHi : woodBase);
            }
          }
        }
      }
      // Broche central: rojo si el cofre está cerrado con llave, dorado normal si está abierto
      if (c.locked) {
        paint(4, 4, [252, 102, 102]);
        paint(5, 4, [239, 68, 68]);
        paint(4, 5, [196, 28, 28]);
        paint(5, 5, [132, 14, 14]);
      } else {
        paint(4, 4, goldLight);
        paint(5, 4, goldLight);
        paint(4, 5, goldMid);
        paint(5, 5, goldDark);
      }
    }

    // Vórtice 20×20: anillo octogonal fino de 2 px, núcleo giratorio, pulso de luz viajera y chispas en órbita
    for (const [vKey, v] of this.vortices) {
      const vis = this.vortexVisuals.get(vKey);
      const flash = vis?.coreFlash ?? 0;
      const spin = this.tickCount * 0.036;
      const paintVortex = (px: number, py: number, r: number, g: number, b: number, alpha = 1) => {
        const gx = Math.round(px);
        const gy = Math.round(py);
        if (gx < 0 || gx >= W || gy < 0 || gy >= H) return;
        const p = (gy * W + gx) * 4;
        if (alpha >= 0.99) {
          data[p] = clampByte(r);
          data[p + 1] = clampByte(g);
          data[p + 2] = clampByte(b);
          data[p + 3] = 255;
        } else {
          const inv = 1 - alpha;
          data[p] = clampByte(data[p] * inv + r * alpha);
          data[p + 1] = clampByte(data[p + 1] * inv + g * alpha);
          data[p + 2] = clampByte(data[p + 2] * inv + b * alpha);
          data[p + 3] = 255;
        }
      };

      for (let ly = 0; ly < VORTEX_SIZE; ly++) {
        const dy = ly - 9.5;
        for (let lx = 0; lx < VORTEX_SIZE; lx++) {
          const dx = lx - 9.5;
          const ax = Math.abs(dx);
          const ay = Math.abs(dy);
          const oct = Math.max(ax, ay, (ax + ay) * 0.7071);
          if (oct > 9.75) continue;

          const gx = v.tx + lx;
          const gy = v.ty + ly;
          const ang = Math.atan2(dy, dx);
          const angNorm = ((ang / (Math.PI * 2)) % 1 + 1) % 1;

          if (oct >= 7.7) {
            // Anillo octogonal fino (~2 px) de metal oscuro/obsidiana con sutiles acentos dorados
            const isDiagonal = ax > 4 && ay > 4;
            const isOuter = oct > 8.85;
            let rr = isDiagonal ? (isOuter ? 168 : 96) : isOuter ? 68 : 36;
            let gg = isDiagonal ? (isOuter ? 132 : 76) : isOuter ? 58 : 32;
            let bb = isDiagonal ? (isOuter ? 58 : 42) : isOuter ? 88 : 52;

            // Luz de color viajando por el contorno al absorber un lingote
            if (vis && vis.pulses.length > 0) {
              for (const pulse of vis.pulses) {
                const head = (pulse.startAngle + pulse.progress) % 1;
                let distBack = head - angNorm;
                if (distBack < 0) distBack += 1;
                if (distBack < 0.24) {
                  const tail = (1 - distBack / 0.24) * (1 - pulse.progress * 0.35);
                  const boost = tail * tail;
                  rr = rr * (1 - boost) + pulse.color[0] * boost + 45 * boost;
                  gg = gg * (1 - boost) + pulse.color[1] * boost + 45 * boost;
                  bb = bb * (1 - boost) + pulse.color[2] * boost + 45 * boost;
                }
              }
            }
            paintVortex(gx, gy, rr, gg, bb, 1);
          } else {
            // 3 aspas simétricas girando en sentido horario; la onda brillante viaja de afuera hacia adentro en las 3 por igual
            const r = Math.hypot(dx, dy);
            const bladePhase = ang * 3 - r * 0.55 - spin;
            const blade = Math.pow(Math.sin(bladePhase) * 0.5 + 0.5, 2.0);
            const inwardWave = Math.sin(r * 0.92 + spin * 2.2) * 0.5 + 0.5;
            const swirl = blade * (0.55 + 0.45 * inwardWave);
            const coreGlow = Math.max(0, 1 - r / 7.8);
            let rr = 14 + swirl * 124 + coreGlow * 34;
            let gg = 8 + swirl * 62 + coreGlow * 28;
            let bb = 28 + swirl * 204 + coreGlow * 66;
            if (swirl > 0.52 && r > 2.0) {
              const cyan = (swirl - 0.52) / 0.48;
              rr += cyan * 26;
              gg += cyan * 155;
              bb += cyan * 82;
            }
            if (r < 1.9) {
              const pulseCore = 0.5 + 0.5 * Math.sin(this.tickCount * 0.08);
              rr = 10 + pulseCore * 48;
              gg = 6 + pulseCore * 32;
              bb = 22 + pulseCore * 96;
            }
            if (flash > 0) {
              const fMix = flash * Math.max(0, 1 - r / 8.5) * 0.65;
              rr = rr * (1 - fMix) + 255 * fMix;
              gg = gg * (1 - fMix) + 245 * fMix;
              bb = bb * (1 - fMix) + 255 * fMix;
            }
            paintVortex(gx, gy, rr, gg, bb, 0.96);
          }
        }
      }

      // Chispas de color en órbita que se desvanecen lentamente hacia el centro
      if (vis) {
        const cx = v.tx + 9.5;
        const cy = v.ty + 9.5;
        for (const sp of vis.orbits) {
          const t = sp.age / sp.maxAge;
          const shrink = t < 0.42 ? 1 : Math.max(0, 1 - ((t - 0.42) / 0.58) ** 1.4);
          const rad = sp.startRadius * shrink;
          const alpha = t < 0.12 ? t / 0.12 : Math.max(0, 1 - ((t - 0.12) / 0.88) ** 1.6);
          paintVortex(
            cx + Math.cos(sp.angle) * rad,
            cy + Math.sin(sp.angle) * rad,
            sp.color[0] + 40,
            sp.color[1] + 40,
            sp.color[2] + 40,
            alpha
          );
        }
        for (const b of vis.bursts) {
          const alpha = Math.max(0, 1 - b.age / b.maxAge);
          paintVortex(b.x, b.y, b.color[0] + 60, b.color[1] + 60, b.color[2] + 60, alpha);
        }
      }
    }

    // agujero blanco y agujero negro se dibujan por encima de las partículas
    for (const hole of this.holes.values()) {
      const [cr, cg, cb] = hole.mat === null ? [242, 242, 240] : FILTER_SIEVE_COLOR[hole.mat];
      const ring = hole.mat === null ? 16 : 242;
      const paint = (lx: number, ly: number, r: number, g: number, b: number) => {
        const gx = hole.tx + lx;
        const gy = hole.ty + ly;
        if (gx < 0 || gx >= W || gy < 0 || gy >= H) return;
        const p = (gy * W + gx) * 4;
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = 255;
      };
      BELT_BORDER.forEach(([lx, ly], k) => {
        // Giro: 2 blancos, 2 transparentes, 2 negros, 2 transparentes (x2)
        const step = (k - beltPhase + 16) % 8;
        if (step % 4 > 1) return;
        const v = step < 4 ? 242 : 16;
        paint(lx, ly, v, v, v);
      });
      for (let ly = 1; ly <= 3; ly++) {
        for (let lx = 1; lx <= 3; lx++) {
          if (lx === 2 && ly === 2) paint(lx, ly, cr, cg, cb);
          else paint(lx, ly, ring, ring, ring);
        }
      }

      // Partículas solo visuales y esporádicas: el negro las atrae, el blanco las expulsa y se desvanecen
      const dust = hole.mat === null ? [186, 176, 214] : [cr, cg, cb];
      for (let slot = 0; slot < 2; slot++) {
        const period = 110 + slot * 53;
        const clock = this.tickCount + Math.floor(hash2D(hole.tx, hole.ty, slot + 5) * period);
        const age = clock % period;
        const cycle = Math.floor(clock / period);
        if (age >= 36 || hash2D(hole.tx + cycle, hole.ty + slot * 31, 71) > 0.6) continue;
        const t = age / 36;
        const inward = hole.mat === null;
        const radius = inward ? 1 + 8 * (1 - t * t) : 1 + 8 * t;
        const angle = hash2D(hole.tx + slot, hole.ty + cycle, 113) * Math.PI * 2 + (inward ? t * 0.9 : 0);
        const gx = Math.floor(hole.tx + 2.5 + Math.cos(angle) * radius);
        const gy = Math.floor(hole.ty + 2.5 + Math.sin(angle) * radius);
        if (gx < 0 || gx >= W || gy < 0 || gy >= H) continue;
        const alpha = inward ? Math.min(1, t * 3) : 1 - t;
        const p = (gy * W + gx) * 4;
        const empty = data[p + 3] === 0;
        for (let c = 0; c < 3; c++) data[p + c] = empty ? dust[c] : data[p + c] + (dust[c] - data[p + c]) * alpha;
        data[p + 3] = empty ? Math.round(alpha * 255) : 255;
      }
    }

    // Portales: aro de color con remolino; el centro solo se oscurece si está vacío
    const swirl = Math.floor(t / 5);
    for (const pair of this.portals) {
      for (const side of ['a', 'b'] as const) {
        const tile = pair[side];
        if (!tile) continue;
        const base = side === 'a' ? [40, 120, 240] : [225, 52, 52];
        const glow = side === 'a' ? [190, 225, 255] : [255, 200, 180];
        const paint = (lx: number, ly: number, c: number[]) => {
          const gx = tile.tx + lx;
          const gy = tile.ty + ly;
          if (gx < 0 || gx >= W || gy < 0 || gy >= H) return;
          const p = (gy * W + gx) * 4;
          data[p] = c[0];
          data[p + 1] = c[1];
          data[p + 2] = c[2];
          data[p + 3] = 255;
        };
        // La entrada gira hacia dentro y la salida en sentido contrario
        const spin = side === 'a' ? swirl : -swirl;
        BELT_BORDER.forEach(([lx, ly], k) => {
          if ((lx === 0 || lx === 4) && (ly === 0 || ly === 4)) return;
          const step = (((k - spin) % 8) + 8) % 8;
          paint(lx, ly, step < 2 ? glow : base);
        });
        for (let ly = 1; ly <= 3; ly++) {
          for (let lx = 1; lx <= 3; lx++) {
            if (this.mat[(tile.ty + ly) * W + tile.tx + lx] === EMPTY) {
              paint(lx, ly, lx === 2 && ly === 2 ? base : [10, 10, 18]);
            }
          }
        }
      }
    }

    if (!this.slimeActive && isHoldingHand && cursorX !== null && cursorY !== null && this.held.length > 0) {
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
          if (data[gp + 3] === 0) {
            data[gp] = 210;
            data[gp + 1] = 195;
            data[gp + 2] = 175;
            data[gp + 3] = 72;
          } else {
            data[gp] = Math.min(255, data[gp] + 22);
            data[gp + 1] = Math.min(255, data[gp + 1] + 18);
            data[gp + 2] = Math.min(255, data[gp + 2] + 10);
          }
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
    this.renderWalls();
    this.renderTerrainLighting();
    this.renderTerrainEffects();
    this.renderPlants();
    this.renderGates();
    this.renderLasers();
    this.renderBombs();
  }

  /**
   * Dibuja muros planos agrupados (colindantes de 4 vías) con acabado liso azul-pizarra
   * para distinguirlos claramente de los bloques de terreno, conservando 1 px oscuro
   * hacia adentro en las orillas al final de cada bloque como regla de altura/ancho.
   */
  private renderWalls(): void {
    if (this.wallTiles.size === 0) return;
    const data = this.pixels;
    const W = this.width;
    const H = this.height;
    const isPlainWall = (k: string): boolean =>
      this.wallTiles.has(k) && !this.terrain.has(k) && !this.lasers.has(k) && !this.bombs.has(k);

    for (const key of this.wallTiles) {
      if (this.terrain.has(key) || this.lasers.has(key) || this.bombs.has(key)) continue;
      const comma = key.indexOf(',');
      if (comma < 0) continue;
      const tx = Number(key.slice(0, comma));
      const ty = Number(key.slice(comma + 1));

      const nUp = isPlainWall(`${tx},${ty - TILE_SIZE}`);
      const nDown = isPlainWall(`${tx},${ty + TILE_SIZE}`);
      const nLeft = isPlainWall(`${tx - TILE_SIZE},${ty}`);
      const nRight = isPlainWall(`${tx + TILE_SIZE},${ty}`);
      const nUL = isPlainWall(`${tx - TILE_SIZE},${ty - TILE_SIZE}`);
      const nUR = isPlainWall(`${tx + TILE_SIZE},${ty - TILE_SIZE}`);
      const nDL = isPlainWall(`${tx - TILE_SIZE},${ty + TILE_SIZE}`);
      const nDR = isPlainWall(`${tx + TILE_SIZE},${ty + TILE_SIZE}`);

      const yEnd = Math.min(H, ty + TILE_SIZE);
      const xEnd = Math.min(W, tx + TILE_SIZE);
      for (let gy = Math.max(0, ty); gy < yEnd; gy++) {
        const ly = gy - ty;
        const isOuterTop = ly === 0 && !nUp;
        const isOuterBottom = ly === TILE_SIZE - 1 && !nDown;
        const rowBase = gy * W;
        for (let gx = Math.max(0, tx); gx < xEnd; gx++) {
          const lx = gx - tx;
          const idx = rowBase + gx;
          if (this.mat[idx] !== WALL) continue;
          const isOuterLeft = lx === 0 && !nLeft;
          const isOuterRight = lx === TILE_SIZE - 1 && !nRight;
          const isInnerCorner =
            (lx === 0 && ly === 0 && nUp && nLeft && !nUL) ||
            (lx === TILE_SIZE - 1 && ly === 0 && nUp && nRight && !nUR) ||
            (lx === 0 && ly === TILE_SIZE - 1 && nDown && nLeft && !nDL) ||
            (lx === TILE_SIZE - 1 && ly === TILE_SIZE - 1 && nDown && nRight && !nDR);

          // Marca oscura de 1 px hacia adentro en las orillas al final de cada bloque (regla visual)
          const isRulerTickY =
            nDown &&
            ly === TILE_SIZE - 1 &&
            ((!nLeft && lx === 1) || (!nRight && lx === TILE_SIZE - 2));
          const isRulerTickX =
            nRight &&
            lx === TILE_SIZE - 1 &&
            ((!nUp && ly === 1) || (!nDown && ly === TILE_SIZE - 2));

          const p = idx * 4;
          if (isOuterTop || isOuterLeft) {
            // Esquina inferior-izquierda y superior-derecha suavizadas para el bisel
            const shade = isOuterBottom || isOuterRight ? -20 : 0;
            data[p] = clampByte(112 + shade);
            data[p + 1] = clampByte(123 + shade);
            data[p + 2] = clampByte(140 + shade);
            data[p + 3] = 255;
          } else if (isOuterBottom || isOuterRight) {
            data[p] = 42;
            data[p + 1] = 48;
            data[p + 2] = 59;
            data[p + 3] = 255;
          } else if (isInnerCorner) {
            data[p] = 42;
            data[p + 1] = 48;
            data[p + 2] = 59;
            data[p + 3] = 255;
          } else if (isRulerTickY || isRulerTickX) {
            data[p] = 50;
            data[p + 1] = 56;
            data[p + 2] = 67;
            data[p + 3] = 255;
          } else {
            // Superficie plana acero-pizarra con microvariación sutil para distinguirse del terreno rocoso
            const grain = ((gx + gy) & 1) === 0 ? 2 : -2;
            data[p] = 68 + grain;
            data[p + 1] = 76 + grain;
            data[p + 2] = 89 + grain;
            data[p + 3] = 255;
          }
        }
      }
    }
  }

  private renderPlants(): void {
    if (this.plants.size === 0) return;
    const data = this.imageData.data;
    const W = this.width;
    const H = this.height;
    for (const plant of this.plants.values()) {
      const v = plant.variant;
      const hitFlash = plant.mining || plant.breakTimer >= 0;
      const base = this.findPlantColumnBase(plant.tx, plant.ty);
      const baseCol = Math.floor(base.tx / TILE_SIZE);
      const baseRow = Math.floor(base.ty / TILE_SIZE);
      const stemRoll = hash2D(baseCol * 13 + 3, baseRow * 7 + 11, this.seed + 193);
      const stemColor = PLANT_STEM_PALETTE[Math.floor(stemRoll * PLANT_STEM_PALETTE.length) % PLANT_STEM_PALETTE.length];
      const stemDelta = Math.round((hash2D(baseCol + 19, baseRow + 29, this.seed + 311) - 0.5) * 16);
      const stemX = v === 0 || v === 2 ? 2 : v === 1 ? 1 : 3;
      const leafL = v % 2 === 0;
      for (let ly = 0; ly < TILE_SIZE; ly++) {
        const gy = plant.ty + ly;
        if (gy < 0 || gy >= H) continue;
        for (let lx = 0; lx < TILE_SIZE; lx++) {
          const gx = plant.tx + lx;
          if (gx < 0 || gx >= W) continue;
          const idx = gy * W + gx;
          // Partículas atraviesan la planta: mantenemos visible la partícula al frente
          if (this.mat[idx] !== EMPTY) continue;
          const p = idx * 4;
          const curveX = ly === 0 || ly === 4 ? 2 : stemX;
          const isStem = lx === curveX;
          const isLeafA = leafL ? ly === 1 && lx === Math.max(0, curveX - 1) : ly === 1 && lx === Math.min(4, curveX + 1);
          const isLeafB = leafL ? ly === 3 && lx === Math.min(4, curveX + 1) : ly === 3 && lx === Math.max(0, curveX - 1);
          const isLeafTip =
            (v === 0 && ly === 2 && lx === 0) ||
            (v === 1 && ly === 2 && lx === 4) ||
            (v === 2 && ly === 0 && lx === 4) ||
            (v === 3 && ly === 4 && lx === 0);
          const isBud =
            plant.spawnedMix &&
            ((lx === Math.min(4, curveX + 1) && ly === 2) || (lx === Math.max(0, curveX - 1) && ly === 2));

          if (isBud) {
            data[p] = hitFlash ? 255 : 238;
            data[p + 1] = hitFlash ? 210 : 118;
            data[p + 2] = hitFlash ? 255 : 244;
            data[p + 3] = 255;
          } else if (isStem) {
            const shade = (ly + v) % 3 === 0 ? 7 : (ly + v) % 3 === 1 ? 0 : -6;
            data[p] = hitFlash ? 132 : clampByte(stemColor.r + Math.round(stemDelta * 0.45) + shade);
            data[p + 1] = hitFlash ? 232 : clampByte(stemColor.g + stemDelta + shade);
            data[p + 2] = hitFlash ? 98 : clampByte(stemColor.b + Math.round(stemDelta * 0.45) + shade);
            data[p + 3] = 255;
          } else if (isLeafA || isLeafB || isLeafTip) {
            data[p] = hitFlash ? 168 : isLeafTip ? 108 : 74;
            data[p + 1] = hitFlash ? 248 : isLeafTip ? 204 : 176;
            data[p + 2] = hitFlash ? 124 : isLeafTip ? 78 : 62;
            data[p + 3] = 255;
          }
        }
      }
    }
  }

  private renderGates(): void {
    if (this.gates.size === 0) return;
    const data = this.imageData.data;
    const W = this.width;
    const H = this.height;
    for (const gate of this.gates.values()) {
      for (let ly = 0; ly < TILE_SIZE; ly++) {
        const gy = gate.ty + ly;
        if (gy < 0 || gy >= H) continue;
        for (let lx = 0; lx < TILE_SIZE; lx++) {
          const gx = gate.tx + lx;
          if (gx < 0 || gx >= W) continue;
          const idx = gy * W + gx;
          const p = idx * 4;
          if (!gate.open) {
            const isX = lx === ly || lx + ly === TILE_SIZE - 1;
            const isBorder = lx === 0 || lx === TILE_SIZE - 1 || ly === 0 || ly === TILE_SIZE - 1;
            if (isX) {
              const isCenter = lx === 2 && ly === 2;
              const isOuterCorner = isBorder;
              data[p] = isCenter ? 255 : isOuterCorner ? 202 : 236;
              data[p + 1] = isCenter ? 92 : isOuterCorner ? 38 : 48;
              data[p + 2] = isCenter ? 84 : isOuterCorner ? 38 : 48;
            } else if (isBorder) {
              data[p] = 56;
              data[p + 1] = 62;
              data[p + 2] = 74;
            } else {
              data[p] = 24;
              data[p + 1] = 26;
              data[p + 2] = 34;
            }
            data[p + 3] = 255;
          } else {
            const isCorner = (lx === 0 || lx === 4) && (ly === 0 || ly === 4);
            const isCornerArm =
              ((lx === 1 || lx === 3) && (ly === 0 || ly === 4)) ||
              ((ly === 1 || ly === 3) && (lx === 0 || lx === 4));
            const isInnerCross =
              (lx === 2 && (ly === 1 || ly === 3)) || (ly === 2 && (lx === 1 || lx === 3));
            const hasParticle = this.mat[idx] !== EMPTY;

            if (isCorner) {
              data[p] = 58;
              data[p + 1] = 238;
              data[p + 2] = 122;
              data[p + 3] = 255;
            } else if (isCornerArm) {
              if (hasParticle) {
                data[p] = Math.round(data[p] * 0.45 + 32 * 0.55);
                data[p + 1] = Math.round(data[p + 1] * 0.45 + 168 * 0.55);
                data[p + 2] = Math.round(data[p + 2] * 0.45 + 84 * 0.55);
                data[p + 3] = 255;
              } else {
                data[p] = 30;
                data[p + 1] = 148;
                data[p + 2] = 74;
                data[p + 3] = 235;
              }
            } else if (isInnerCross && !hasParticle) {
              data[p] = 44;
              data[p + 1] = 186;
              data[p + 2] = 96;
              data[p + 3] = 145;
            }
          }
        }
      }
    }
  }
}
