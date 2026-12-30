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

export type ForgeShape = '2x3' | '4x4';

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
  | { tool: 'forge'; shape: ForgeShape; metal: ForgeMetal; dir: HopperDirection }
  | { tool: 'sign' }
  | { tool: 'gate'; open: boolean }
  | { tool: 'reducer'; width: ReducerWidth; orient: ReducerOrientation }
  | { tool: 'plant' };
export type ForgeMetal = 'gold' | 'copper' | 'iron' | 'quartz';

/** `w` × `h` del objeto que sale de la forja */
export const FORGE_SHAPES: Record<ForgeShape, { w: number; h: number; label: string }> = {
  '2x3': { w: 3, h: 2, label: '2 × 3' },
  '4x4': { w: 4, h: 4, label: '4 × 4' },
};

export type HopperDirection = 'up' | 'down' | 'left' | 'right';

export interface HeldBreakdownItem {
  label: string;
  color: string;
  count: number;
}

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

export const MIN_TOOL_SIZE = 1;
export const MAX_TOOL_SIZE = 80;

export const DEFAULT_BRUSH_SIZE = 3;
export const DEFAULT_EXACT_BRUSH_SIZE = 10;

export const MIN_OBJECT_SIZE = 1;
export const MAX_OBJECT_SIZE = 40;
export const DEFAULT_OBJECT_WIDTH = 6;
export const DEFAULT_OBJECT_HEIGHT = 4;
