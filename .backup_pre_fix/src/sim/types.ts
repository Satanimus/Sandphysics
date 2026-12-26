export type ToolMode =
  | 'sand'
  | 'block'
  | 'conveyor'
  | 'hopper'
  | 'filter'
  | 'water'
  | 'snow'
  | 'lava'
  | 'steam'
  | 'hand'
  | 'eraser';

export type FilterElement = 'sand' | 'water' | 'snow' | 'lava' | 'steam';

export interface SimStats {
  sandCount: number;
  waterCount: number;
  snowCount: number;
  lavaCount: number;
  steamCount: number;
  blockCount: number;
  conveyorCount: number;
  hopperCount: number;
  filterCount: number;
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
  { id: 'small', label: 'Pequeño', size: 6 },
  { id: 'medium', label: 'Mediano', size: 12 },
  { id: 'large', label: 'Grande', size: 24 },
];
