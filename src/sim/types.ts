export type ToolMode =
  | 'sand'
  | 'block'
  | 'terrain'
  | 'drill'
  | 'laser'
  | 'conveyor'
  | 'hopper'
  | 'emitter'
  | 'sink'
  | 'portal'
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
  | 'gas';

/** Qué mueve la tolva: sólidos, líquidos (bomba) o gases */
export type HopperMode = 'solid' | 'liquid' | 'gas';

export type EraseTarget = 'blocks' | 'elements';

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
  moltenGoldCount: number;
  moltenQuartzCount: number;
  moltenIronCount: number;
  moltenCopperCount: number;
  acidCount: number;
  gasCount: number;
  blockCount: number;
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
