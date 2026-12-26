export type ToolMode =
  | 'sand'
  | 'block'
  | 'conveyor'
  | 'hopper'
  | 'filter'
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
  | 'acid'
  | 'gas'
  | 'hand'
  | 'eraser';

export type FilterElement = 'sand' | 'water' | 'snow' | 'lava' | 'steam' | 'oil' | 'mix' | 'leaves' | 'coal' | 'acid' | 'gas';

/** Qué mueve la tolva: sólidos o líquidos (bomba) */
export type HopperMode = 'solid' | 'liquid';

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
  acidCount: number;
  gasCount: number;
  blockCount: number;
  conveyorCount: number;
  hopperCount: number;
  filterCount: number;
  holeCount: number;
  portalCount: number;
  heldCount: number;
}

export interface SizePreset {
  id: 'small' | 'medium' | 'large';
  label: string;
  size: number;
}

export const DEFAULT_GRID_WIDTH = 160;
export const DEFAULT_GRID_HEIGHT = 160;
export const MIN_GRID_SIZE = 20;
export const MAX_GRID_SIZE = 320;

export const TILE_SIZE = 5;

export const MIN_TOOL_SIZE = 1;
export const MAX_TOOL_SIZE = 80;

export const SIZE_PRESETS: SizePreset[] = [
  { id: 'small', label: 'Pequeño', size: 5 },
  { id: 'medium', label: 'Mediano', size: 10 },
  { id: 'large', label: 'Grande', size: 15 },
];
