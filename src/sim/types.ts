export type ToolMode =
  | 'sand'
  | 'wall'
  | 'terrain'
  | 'drill'
  | 'laser'
  | 'conveyor'
  | 'hopper'
  | 'emitter'
  | 'portal'
  | 'forge'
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
  | 'compost'
  | 'molten_gold'
  | 'molten_quartz'
  | 'molten_iron'
  | 'molten_copper'
  | 'acid'
  | 'gas'
  | 'mud'
  | 'sieve'
  | 'hand'
  | 'eraser'
  | 'object';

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
  | 'compost'
  | 'molten_gold'
  | 'molten_quartz'
  | 'molten_iron'
  | 'molten_copper'
  | 'acid'
  | 'gas'
  | 'mud';

/** Qué mueve la tolva: sólidos, líquidos (bomba) o gases */
export type HopperMode = 'solid' | 'liquid' | 'gas' | 'sieve';

export type EraseTarget = 'walls' | 'elements';

export type ForgeShape = '2x3' | '4x4';
export type ForgeMetal = 'gold' | 'copper' | 'iron' | 'quartz';

/** `w` × `h` del objeto que sale de la forja */
export const FORGE_SHAPES: Record<ForgeShape, { w: number; h: number; label: string }> = {
  '2x3': { w: 3, h: 2, label: '2 × 3' },
  '4x4': { w: 4, h: 4, label: '4 × 4' },
};

export type HopperDirection = 'up' | 'down' | 'left' | 'right';

export interface SimStats {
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
  compostCount: number;
  mudCount: number;
  moltenGoldCount: number;
  moltenQuartzCount: number;
  moltenIronCount: number;
  moltenCopperCount: number;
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
  heldCount: number;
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

export const MIN_TOOL_SIZE = 1;
export const MAX_TOOL_SIZE = 80;

export const DEFAULT_BRUSH_SIZE = 3;
export const DEFAULT_EXACT_BRUSH_SIZE = 10;

export const MIN_OBJECT_SIZE = 1;
export const MAX_OBJECT_SIZE = 40;
export const DEFAULT_OBJECT_WIDTH = 6;
export const DEFAULT_OBJECT_HEIGHT = 4;
