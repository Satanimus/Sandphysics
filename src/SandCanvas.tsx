import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Check, Copy, Move, Trash2, X } from 'lucide-react';
import { encodeLevel, type LevelData } from './levelCodec';
import {
  ACID,
  COAL,
  COMPOST,
  COPPER,
  DRY_FERTILIZER,
  FERTILIZER,
  GAS,
  GOLD,
  IRON,
  LAVA,
  LEAVES,
  MIX,
  MOLTEN_COPPER,
  MOLTEN_GOLD,
  MOLTEN_IRON,
  MOLTEN_OBSIDIAN,
  MOLTEN_QUARTZ,
  MUD,
  OBSIDIAN,
  OIL,
  QUARTZ,
  ROCK,
  SAND,
  SandEngine,
  SNOW,
  STEAM,
  WATER,
  type DefaultSignOverlay,
  type ChestTile,
  type ChestWorldSnapshot,
  type VortexTile,
  type FixedTileSnapshot,
  type PaintableMat,
} from './sandEngine';
import {
  BUFFER_SIZE,
  CHEST_SIZE,
  VORTEX_SIZE,
  VORTEX_ACTION_SIZE,
  TILE_SIZE,
  type ChestPopupInfo,
  type VortexPopupInfo,
  type FilterElement,
  type HopperDirection,
  type ForgeMetal,
  type HoverInfo,
  type EraseTarget,
  type HopperMode,
  type PickedBlockConfig,
  type ReducerOrientation,
  type ReducerWidth,
  type SimStats,
  type ToolMode,
  FORGE_METAL_META,
  INGOT_PIXEL_ART,
  INGOT_PIXEL_PALETTE,
} from './types';
import { getElementSpriteCanvas } from './elementSprites';

interface SandCanvasProps {
  gridWidth: number;
  gridHeight: number;
  tool: ToolMode | null;
  filterElements: FilterElement[];
  /** Elemento del agujero blanco; `null` = agujero negro */
  emitterElement: FilterElement | null;
  terrainElement: FilterElement;
  hopperMode: HopperMode;
  reducerWidth: ReducerWidth;
  reducerOrientation: ReducerOrientation;
  forgeMetal: ForgeMetal;
  eraseTargets: EraseTarget[];
  creativeMode?: boolean;
  handSize: number;
  handFilterElements: FilterElement[];
  eraserSize: number;
  objectWidth: number;
  objectHeight: number;
  objectMetal: ForgeMetal;
  drillLevel: number;
  laserLevel: number;
  background: [number, number, number];
  flatBackground: boolean;
  paused: boolean;
  gravityAngle: number;
  showInfoBar: boolean;
  terrainLighting: boolean;
  slimeActive: boolean;
  resetToken: number;
  stepToken: number;
  zoomResetToken: number;
  undoToken: number;
  onZoomChange: (zoom: number) => void;
  onHopperDirection: (dir: HopperDirection) => void;
  onReducerOrientation: (orient: ReducerOrientation) => void;
  onStats: (stats: SimStats) => void;
  onHoverInfo: (info: HoverInfo | null) => void;
  onFirstInteract: () => void;
  onUndoCountChange: (count: number) => void;
  onPickStaticBlock?: (config: PickedBlockConfig) => void;
  onEditSign?: (info: { tx: number; ty: number; text: string; fontSize: number }) => void;
  onOpenChest?: (info: ChestPopupInfo) => void;
  onSavedChestRemoved?: (chest: ChestTile) => void;
  selectedSavedChest?: ChestTile | null;
  onSavedChestPlaced?: (id: string) => void;
  onOpenVortex?: (info: VortexPopupInfo) => void;
  onSavedVortexRemoved?: (vortex: VortexTile) => void;
  onRecipesTriggered?: (recipeIds: string[]) => void;
  onCraftToolsUnlocked?: (tools: ToolMode[]) => void;
  ioRef?: MutableRefObject<SandCanvasIO | null>;
}

export interface SandCanvasIO {
  exportText: (
    stack: Array<{ chestKey: string; parentSnapshot: ChestWorldSnapshot }>,
    savedChests: ChestTile[],
    extraState?: { creativeMode?: boolean; discoveredLogbook?: string[]; unlockedCraftTools?: ToolMode[] },
  ) => string;
  importData: (data: LevelData, nextWidth: number, nextHeight: number) => void;
  setSignText: (tx: number, ty: number, text: string, fontSize: number) => void;
  getChestPopupInfo: (key: string) => ChestPopupInfo | null;
  setChestName: (key: string, name: string) => void;
  setChestOutputMat: (key: string, outputMat: FilterElement | null) => void;
  setChestLock: (key: string, locked: boolean, unlockMat: FilterElement | null, unlockCount: number) => void;
  decodeSavedChests: (data: LevelData) => ChestTile[];
  enterChest: (key: string) => { chestName: string; parentSnapshot: ChestWorldSnapshot } | null;
  exitToSnapshot: (snapshot: ChestWorldSnapshot, chestKey: string) => { updatedInfo: ChestPopupInfo | null };
  getCurrentWorldSnapshot: () => ChestWorldSnapshot;
  restoreWorldSnapshot: (snapshot: ChestWorldSnapshot) => void;
  getVortexPopupInfo: (key?: string) => VortexPopupInfo | null;
  consumeVortexRecipe: (recipeId: string, vortexKey?: string) => {
    ok: boolean;
    ledger: Record<string, number>;
    inventory: Record<string, number>;
    totalCount: number;
  };
}

interface TileDragAnchor {
  firstLeft: number;
  firstTop: number;
  anchorX: number;
  anchorY: number;
  lastCol: number;
  lastRow: number;
  dir: -1 | 1;
  reducerOrient?: ReducerOrientation;
  dirLocked: boolean;
  /** Eje del trazo: la otra coordenada queda fija hasta desviarse a propósito */
  axis?: 'h' | 'v';
}

interface PointerState {
  active: boolean;
  pointerId: number | null;
  isTouch: boolean;
  activeSince: number;
  gridX: number | null;
  gridY: number | null;
  prevGridX: number | null;
  prevGridY: number | null;
  lastMoveTime: number;
  vx: number;
  vy: number;
  inside: boolean;
  tileAnchor: TileDragAnchor | null;
  buildSession: BuildSession | null;
  eraseAction: UndoAction | null;
}

type FixedTilePayload =
  | { kind: 'wall'; left: number; top: number; rgb: readonly [number, number, number] }
  | { kind: 'terrain'; left: number; top: number; terrainMat: PaintableMat; rgb: readonly [number, number, number] }
  | { kind: 'conveyor'; left: number; top: number; dir: -1 | 1; filterMats: PaintableMat[]; strokeId: number; rgb: readonly [number, number, number] }
  | { kind: 'hopper'; left: number; top: number; prevLeft: number | null; prevTop: number | null; dir: HopperDirection; out?: HopperDirection; mode: HopperMode; rgb: readonly [number, number, number] }
  | { kind: 'hole'; left: number; top: number; mat: PaintableMat | null; rgb: readonly [number, number, number] }
  | { kind: 'laser'; left: number; top: number; rgb: readonly [number, number, number] }
  | { kind: 'bomb'; left: number; top: number; rgb: readonly [number, number, number] }
  | { kind: 'portal'; left: number; top: number; rgb: readonly [number, number, number] }
  | { kind: 'sign'; left: number; top: number; rgb: readonly [number, number, number] }
  | { kind: 'gate'; left: number; top: number; open: boolean; rgb: readonly [number, number, number] }
  | { kind: 'reducer'; left: number; top: number; width: ReducerWidth; orient: ReducerOrientation; strokeId: number; rgb: readonly [number, number, number] }
  | { kind: 'plant'; left: number; top: number; creative: boolean; rgb: readonly [number, number, number] }
  | { kind: 'snapshot'; left: number; top: number; snapshot: FixedTileSnapshot; rgb: readonly [number, number, number] };

type BuildStepPayload =
  | { kind: 'element'; mat: PaintableMat; left: number; top: number; rgb: readonly [number, number, number] }
  | { kind: 'forge'; left: number; top: number; rgb: readonly [number, number, number]; actionId: number | null }
  | (FixedTilePayload & { actionId: number | null });

type QueuedBuildStep = BuildStepPayload & {
  startAt: number;
};

type WaitingTile = FixedTilePayload & {
  actionId: number | null;
};

interface QueuedEraseOutline {
  key: string;
  left: number;
  top: number;
  width: number;
  height: number;
  rgb: readonly [number, number, number];
  startAt: number;
}

interface UndoTileRecord {
  key: string;
  tx: number;
  ty: number;
  before: FixedTileSnapshot;
}

interface UndoAction {
  id: number;
  tiles: Map<string, UndoTileRecord>;
}

interface BuildSession {
  strokeId: number;
  actionId: number | null;
  tool: ToolMode;
  startClientX: number;
  startClientY: number;
  lastStampX: number;
  lastStampY: number;
  tileAnchor: TileDragAnchor | null;
  steps: BuildStepPayload[];
  seenKeys: Set<string>;
}

function walkGridLine(
  c0: number,
  r0: number,
  c1: number,
  r1: number,
  visit: (col: number, row: number) => void
): void {
  let x0 = Math.round(c0);
  let y0 = Math.round(r0);
  const tx = Math.round(c1);
  const ty = Math.round(r1);
  if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(tx) || !Number.isFinite(ty)) {
    return;
  }
  const dx = Math.abs(tx - x0);
  const dy = Math.abs(ty - y0);
  const sx = x0 < tx ? 1 : -1;
  const sy = y0 < ty ? 1 : -1;
  let err = dx - dy;
  let guard = dx + dy + 2;

  while (guard-- > 0) {
    visit(x0, y0);
    if (x0 === tx && y0 === ty) break;
    const e2 = err * 2;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
}

function toolToPaintMaterial(tool: ToolMode | null): PaintableMat | null {
  if (tool === 'sand') return SAND;
  if (tool === 'water') return WATER;
  if (tool === 'snow') return SNOW;
  if (tool === 'lava') return LAVA;
  if (tool === 'steam') return STEAM;
  if (tool === 'oil') return OIL;
  if (tool === 'mix') return MIX;
  if (tool === 'leaves') return LEAVES;
  if (tool === 'coal') return COAL;
  if (tool === 'rock') return ROCK;
  if (tool === 'gold') return GOLD;
  if (tool === 'quartz') return QUARTZ;
  if (tool === 'iron') return IRON;
  if (tool === 'copper') return COPPER;
  if (tool === 'obsidian') return OBSIDIAN;
  if (tool === 'compost') return COMPOST;
  if (tool === 'fertilizer') return FERTILIZER;
  if (tool === 'dry_fertilizer') return DRY_FERTILIZER;
  if (tool === 'molten_gold') return MOLTEN_GOLD;
  if (tool === 'molten_quartz') return MOLTEN_QUARTZ;
  if (tool === 'molten_iron') return MOLTEN_IRON;
  if (tool === 'molten_copper') return MOLTEN_COPPER;
  if (tool === 'molten_obsidian') return MOLTEN_OBSIDIAN;
  if (tool === 'mud') return MUD;
  if (tool === 'acid') return ACID;
  if (tool === 'gas') return GAS;
  return null;
}

function filterElementToMat(el: FilterElement): PaintableMat {
  if (el === 'water') return WATER;
  if (el === 'snow') return SNOW;
  if (el === 'lava') return LAVA;
  if (el === 'steam') return STEAM;
  if (el === 'oil') return OIL;
  if (el === 'mix') return MIX;
  if (el === 'leaves') return LEAVES;
  if (el === 'coal') return COAL;
  if (el === 'rock') return ROCK;
  if (el === 'gold') return GOLD;
  if (el === 'quartz') return QUARTZ;
  if (el === 'iron') return IRON;
  if (el === 'copper') return COPPER;
  if (el === 'obsidian') return OBSIDIAN;
  if (el === 'compost') return COMPOST;
  if (el === 'fertilizer') return FERTILIZER;
  if (el === 'dry_fertilizer') return DRY_FERTILIZER;
  if (el === 'molten_gold') return MOLTEN_GOLD;
  if (el === 'molten_quartz') return MOLTEN_QUARTZ;
  if (el === 'molten_iron') return MOLTEN_IRON;
  if (el === 'molten_copper') return MOLTEN_COPPER;
  if (el === 'molten_obsidian') return MOLTEN_OBSIDIAN;
  if (el === 'mud') return MUD;
  if (el === 'acid') return ACID;
  if (el === 'gas') return GAS;
  return SAND;
}

function matToFilterElement(mat: PaintableMat): FilterElement {
  if (mat === WATER) return 'water';
  if (mat === SNOW) return 'snow';
  if (mat === LAVA) return 'lava';
  if (mat === STEAM) return 'steam';
  if (mat === OIL) return 'oil';
  if (mat === MIX) return 'mix';
  if (mat === LEAVES) return 'leaves';
  if (mat === COAL) return 'coal';
  if (mat === ROCK) return 'rock';
  if (mat === GOLD) return 'gold';
  if (mat === QUARTZ) return 'quartz';
  if (mat === IRON) return 'iron';
  if (mat === COPPER) return 'copper';
  if (mat === OBSIDIAN) return 'obsidian';
  if (mat === COMPOST) return 'compost';
  if (mat === FERTILIZER) return 'fertilizer';
  if (mat === DRY_FERTILIZER) return 'dry_fertilizer';
  if (mat === MOLTEN_GOLD) return 'molten_gold';
  if (mat === MOLTEN_QUARTZ) return 'molten_quartz';
  if (mat === MOLTEN_IRON) return 'molten_iron';
  if (mat === MOLTEN_COPPER) return 'molten_copper';
  if (mat === MOLTEN_OBSIDIAN) return 'molten_obsidian';
  if (mat === MUD) return 'mud';
  if (mat === ACID) return 'acid';
  if (mat === GAS) return 'gas';
  return 'sand';
}

interface SelectorRect {
  /** Inclusive top-left tile origin (multiple of TILE_SIZE) */
  left: number;
  top: number;
  /** Inclusive bottom-right tile origin (width = right - left + TILE_SIZE) */
  right: number;
  bottom: number;
}

interface CapturedStaticBlock {
  relX: number;
  relY: number;
  snapshot: FixedTileSnapshot;
  rgb: readonly [number, number, number];
}

interface SelectorPending {
  mode: 'copy' | 'move';
  sourceRect: SelectorRect;
  sourceBlocks: CapturedStaticBlock[];
  destLeft: number;
  destTop: number;
  wTiles: number;
  hTiles: number;
  dragging: boolean;
  grabOffsetX: number;
  grabOffsetY: number;
}

interface SelectorState {
  drawing: { startCol: number; startRow: number; curCol: number; curRow: number } | null;
  selection: SelectorRect | null;
  captured: CapturedStaticBlock[];
  awaitingClick: 'copy' | 'move' | null;
  pending: SelectorPending | null;
  popupPos: { x: number; y: number } | null;
  pointer: {
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startGx: number;
    startGy: number;
    moved: boolean;
    kind: 'create_or_pick' | 'inside_sel' | 'outside_sel' | 'awaiting_place' | 'drag_pending';
  } | null;
}

function createEmptySelectorState(): SelectorState {
  return {
    drawing: null,
    selection: null,
    captured: [],
    awaitingClick: null,
    pending: null,
    popupPos: null,
    pointer: null,
  };
}

function snapshotToPickedConfig(snap: FixedTileSnapshot): PickedBlockConfig | null {
  if (snap.kind === 'empty') return null;
  if (snap.kind === 'wall') return { tool: 'wall' };
  if (snap.kind === 'terrain') return { tool: 'terrain', element: matToFilterElement(snap.mat) };
  if (snap.kind === 'laser') return { tool: 'laser' };
  if (snap.kind === 'bomb') return { tool: 'bomb' };
  if (snap.kind === 'conveyor') return { tool: 'conveyor', filterElements: [], dir: snap.dir };
  if (snap.kind === 'filter') {
    return {
      tool: 'conveyor',
      filterElements: snap.filterMats.map(matToFilterElement),
      dir: snap.dir,
    };
  }
  if (snap.kind === 'hopper') {
    if (snap.mode === 'sieve') return { tool: 'sieve' };
    return { tool: 'hopper', mode: snap.mode };
  }
  if (snap.kind === 'hole') {
    return { tool: 'emitter', element: snap.mat === null ? null : matToFilterElement(snap.mat) };
  }
  if (snap.kind === 'portal') return { tool: 'portal' };
  if (snap.kind === 'forge') return { tool: 'forge', metal: snap.metal, dir: snap.dir };
  if (snap.kind === 'sign') return { tool: 'sign' };
  if (snap.kind === 'gate') return { tool: 'gate', open: snap.open };
  if (snap.kind === 'reducer') return { tool: 'reducer', width: snap.width, orient: snap.orient };
  if (snap.kind === 'plant') return { tool: 'plant' };
  return null;
}

let cachedIngotSprites: Record<ForgeMetal, HTMLCanvasElement> | null = null;

function createIngotSprite(metal: ForgeMetal): HTMLCanvasElement {
  const h = INGOT_PIXEL_ART.length;
  const w = INGOT_PIXEL_ART[0].length;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const pal = INGOT_PIXEL_PALETTE[metal];
  for (let y = 0; y < h; y++) {
    const row = INGOT_PIXEL_ART[y];
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      if (ch === '.') continue;
      ctx.fillStyle = pal[ch];
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return canvas;
}

function getIngotSprites(): Record<ForgeMetal, HTMLCanvasElement> {
  if (!cachedIngotSprites) {
    cachedIngotSprites = {
      gold: createIngotSprite('gold'),
      copper: createIngotSprite('copper'),
      iron: createIngotSprite('iron'),
      quartz: createIngotSprite('quartz'),
    };
  }
  return cachedIngotSprites;
}

const FILTER_PREVIEW_COLOR: Record<FilterElement, string> = {
  sand: 'rgba(229, 184, 105, 0.25)',
  water: 'rgba(64, 152, 224, 0.28)',
  snow: 'rgba(232, 238, 244, 0.25)',
  lava: 'rgba(240, 102, 34, 0.28)',
  steam: 'rgba(198, 210, 220, 0.24)',
  oil: 'rgba(116, 62, 168, 0.3)',
  mix: 'rgba(232, 114, 240, 0.28)',
  leaves: 'rgba(92, 170, 70, 0.28)',
  coal: 'rgba(92, 92, 96, 0.35)',
  rock: 'rgba(124, 102, 86, 0.35)',
  gold: 'rgba(240, 196, 56, 0.32)',
  quartz: 'rgba(232, 224, 244, 0.32)',
  iron: 'rgba(152, 162, 176, 0.34)',
  copper: 'rgba(212, 128, 72, 0.32)',
  obsidian: 'rgba(62, 24, 30, 0.5)',
  compost: 'rgba(34, 78, 30, 0.35)',
  fertilizer: 'rgba(90, 62, 34, 0.38)',
  dry_fertilizer: 'rgba(166, 140, 106, 0.36)',
  molten_gold: 'rgba(255, 214, 64, 0.34)',
  molten_quartz: 'rgba(244, 184, 204, 0.34)',
  molten_iron: 'rgba(168, 72, 38, 0.36)',
  molten_copper: 'rgba(255, 194, 128, 0.34)',
  molten_obsidian: 'rgba(168, 38, 34, 0.38)',
  mud: 'rgba(118, 80, 48, 0.35)',
  acid: 'rgba(176, 222, 44, 0.3)',
  gas: 'rgba(206, 214, 96, 0.22)',
};

const FILTER_ICON_COLOR: Record<FilterElement, string> = {
  sand: '#f5cc47',
  water: '#4fb0f0',
  snow: '#e8f4ff',
  lava: '#ff7a2f',
  steam: '#c9dfef',
  oil: '#a96ae8',
  mix: '#f27ef8',
  leaves: '#72c95a',
  coal: '#9e9486',
  rock: '#b69c84',
  gold: '#f5d04c',
  quartz: '#efe8fa',
  iron: '#b4c0cf',
  copper: '#e49658',
  obsidian: '#9b4454',
  compost: '#4ea344',
  fertilizer: '#9c7046',
  dry_fertilizer: '#cbb08a',
  molten_gold: '#ffe066',
  molten_quartz: '#f9c2d6',
  molten_iron: '#e06e3a',
  molten_copper: '#ffcb8c',
  molten_obsidian: '#e24c44',
  mud: '#a8744a',
  acid: '#c4ee3a',
  gas: '#dce368',
};

const LIQUID_ELEMENT_SET = new Set<FilterElement>([
  'water',
  'oil',
  'lava',
  'molten_gold',
  'molten_quartz',
  'molten_iron',
  'molten_copper',
  'molten_obsidian',
  'acid',
  'mud',
]);
const GAS_ELEMENT_SET = new Set<FilterElement>(['steam', 'gas']);

function drawBufferElementIcon(
  ctx: CanvasRenderingContext2D,
  element: FilterElement,
  cx: number,
  cy: number,
  size: number
): void {
  const sprite = getElementSpriteCanvas(element);
  if (sprite) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    const scale = size / Math.max(sprite.width, sprite.height);
    const dw = sprite.width * scale;
    const dh = sprite.height * scale;
    ctx.drawImage(sprite, cx - dw * 0.5, cy - dh * 0.5, dw, dh);
    ctx.restore();
    return;
  }
  const color = FILTER_ICON_COLOR[element];
  const r = size * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const outlineW = Math.max(1.2, size * 0.14);

  if (GAS_ELEMENT_SET.has(element)) {
    // Nube compacta para gases
    const s = size / 16;
    ctx.beginPath();
    ctx.moveTo(-4.8 * s, 3.6 * s);
    ctx.lineTo(4.8 * s, 3.6 * s);
    ctx.bezierCurveTo(7.2 * s, 3.6 * s, 7.2 * s, -0.4 * s, 4.4 * s, -0.6 * s);
    ctx.bezierCurveTo(4.2 * s, -4.4 * s, -0.6 * s, -5.2 * s, -2.2 * s, -2.4 * s);
    ctx.bezierCurveTo(-4.2 * s, -3.2 * s, -6.2 * s, -1.2 * s, -5.6 * s, 0.8 * s);
    ctx.bezierCurveTo(-7.2 * s, 1.2 * s, -6.8 * s, 3.6 * s, -4.8 * s, 3.6 * s);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(14, 13, 11, 0.9)';
    ctx.lineWidth = outlineW;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill();
  } else if (LIQUID_ELEMENT_SET.has(element)) {
    // Gota para líquidos
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.92);
    ctx.bezierCurveTo(r * 0.72, -r * 0.08, r * 0.86, r * 0.34, r * 0.56, r * 0.72);
    ctx.arc(0, r * 0.32, r * 0.62, 0.45, Math.PI - 0.45, false);
    ctx.bezierCurveTo(-r * 0.86, r * 0.34, -r * 0.72, -r * 0.08, 0, -r * 0.92);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(14, 13, 11, 0.9)';
    ctx.lineWidth = outlineW;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.2, r * 0.14, r * 0.12, r * 0.24, -0.35, 0, Math.PI * 2);
    ctx.fill();
  } else if (element === 'leaves') {
    // Hoja para hojas
    ctx.beginPath();
    ctx.moveTo(-r * 0.78, r * 0.68);
    ctx.quadraticCurveTo(-r * 0.72, -r * 0.62, r * 0.78, -r * 0.72);
    ctx.quadraticCurveTo(r * 0.66, r * 0.62, -r * 0.78, r * 0.68);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(14, 13, 11, 0.9)';
    ctx.lineWidth = outlineW;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(20, 52, 18, 0.75)';
    ctx.lineWidth = Math.max(0.8, size * 0.08);
    ctx.beginPath();
    ctx.moveTo(-r * 0.52, r * 0.46);
    ctx.lineTo(r * 0.42, -r * 0.38);
    ctx.stroke();
  } else {
    // Pirámide de granos para sólidos
    const g = Math.max(1.5, size * 0.2);
    const gap = g * 0.28;
    const step = g + gap;
    const rows = [
      [0],
      [-0.5, 0.5],
      [-1, 0, 1],
    ];
    for (let ry = 0; ry < rows.length; ry++) {
      const py = (ry - 1) * step - g * 0.5;
      for (const ox of rows[ry]) {
        const px = ox * step - g * 0.5;
        ctx.fillStyle = 'rgba(14, 13, 11, 0.88)';
        ctx.fillRect(px - 0.8, py - 0.8, g + 1.6, g + 1.6);
        ctx.fillStyle = color;
        ctx.fillRect(px, py, g, g);
      }
    }
  }
  ctx.restore();
}

const TOUCH_HOLD_DELAY_MS = 250;
const MIN_TWO_FINGER_DIST_PX = 24;
const BUILD_LEAD_MS_TOUCH = 85;
const BUILD_LEAD_MS_PC = 45;
const BUILD_STAGGER_MS = 20;
const BUILD_FADE_MS = 120;
const MAX_BUILD_BACKLOG_MS = 950;
const ERASE_OUTLINE_LEAD_MS = 120;
const ERASE_OUTLINE_STAGGER_MS = 22;
const ERASE_OUTLINE_FADE_MS = 120;
const MAX_ERASE_BACKLOG_MS = 950;
const MAX_UNDO_ACTIONS = 50;

const MAT_PREVIEW_RGB: Record<PaintableMat, readonly [number, number, number]> = {
  [SAND]: [229, 184, 105],
  [WATER]: [64, 152, 224],
  [SNOW]: [232, 238, 244],
  [LAVA]: [240, 102, 34],
  [STEAM]: [198, 210, 220],
  [OIL]: [122, 66, 179],
  [MIX]: [232, 114, 240],
  [LEAVES]: [92, 170, 70],
  [COAL]: [92, 92, 96],
  [ROCK]: [128, 110, 94],
  [GOLD]: [240, 196, 56],
  [QUARTZ]: [232, 224, 244],
  [IRON]: [152, 162, 176],
  [COPPER]: [212, 128, 72],
  [OBSIDIAN]: [56, 24, 30],
  [COMPOST]: [43, 94, 36],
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

function isTileCopyTool(t: ToolMode | null): boolean {
  return (
    t === 'wall' ||
    t === 'terrain' ||
    t === 'conveyor' ||
    t === 'hopper' ||
    t === 'sieve' ||
    t === 'emitter' ||
    t === 'gate' ||
    t === 'reducer' ||
    t === 'plant'
  );
}

function isCopyDragTool(t: ToolMode | null): boolean {
  return isTileCopyTool(t) || t === 'forge' || toolToPaintMaterial(t) !== null;
}

function snapshotPreviewRgb(snap: FixedTileSnapshot): readonly [number, number, number] {
  if (snap.kind === 'wall') return [175, 168, 158];
  if (snap.kind === 'terrain') return MAT_PREVIEW_RGB[snap.mat];
  if (snap.kind === 'laser') return [235, 96, 96];
  if (snap.kind === 'bomb') return [235, 118, 56];
  if (snap.kind === 'conveyor') return [156, 162, 172];
  if (snap.kind === 'filter') return snap.filterMats.length > 0 ? MAT_PREVIEW_RGB[snap.filterMats[0]] : [156, 162, 172];
  if (snap.kind === 'hopper') {
    if (snap.mode === 'sieve') return [244, 194, 176];
    return snap.mode === 'liquid' ? [77, 163, 255] : snap.mode === 'gas' ? [159, 214, 42] : [181, 188, 198];
  }
  if (snap.kind === 'hole') return snap.mat === null ? [242, 242, 240] : MAT_PREVIEW_RGB[snap.mat];
  if (snap.kind === 'portal') return snap.side === 'b' ? [239, 68, 68] : [59, 130, 246];
  if (snap.kind === 'forge') return [172, 162, 172];
  if (snap.kind === 'sign') return [147, 51, 234];
  if (snap.kind === 'gate') return snap.open ? [46, 210, 108] : [220, 48, 48];
  if (snap.kind === 'reducer') return [114, 168, 198];
  if (snap.kind === 'plant') return [74, 152, 62];
  return [175, 168, 158];
}

function snapshotsEqual(a: FixedTileSnapshot, b: FixedTileSnapshot): boolean {
  if (a.kind !== b.kind || a.tx !== b.tx || a.ty !== b.ty) return false;
  if (a.kind === 'empty' || a.kind === 'wall') return true;
  if (a.kind === 'terrain' && b.kind === 'terrain') return a.mat === b.mat;
  if (a.kind === 'laser' && b.kind === 'laser') return a.angle === b.angle && a.on === b.on;
  if (a.kind === 'bomb' && b.kind === 'bomb') return a.armed === b.armed;
  if (a.kind === 'conveyor' && b.kind === 'conveyor') return a.dir === b.dir;
  if (a.kind === 'filter' && b.kind === 'filter') {
    return a.dir === b.dir && a.filterMats.length === b.filterMats.length && a.filterMats.every((m, idx) => m === b.filterMats[idx]);
  }
  if (a.kind === 'hopper' && b.kind === 'hopper') return a.dir === b.dir && a.out === b.out && a.mode === b.mode;
  if (a.kind === 'hole' && b.kind === 'hole') return a.mat === b.mat;
  if (a.kind === 'portal' && b.kind === 'portal') return a.side === b.side;
  if (a.kind === 'sign' && b.kind === 'sign') return a.text === b.text && a.fontSize === b.fontSize;
  if (a.kind === 'gate' && b.kind === 'gate') return a.open === b.open;
  if (a.kind === 'reducer' && b.kind === 'reducer') return a.width === b.width && a.orient === b.orient;
  if (a.kind === 'plant' && b.kind === 'plant') {
    return a.creative === b.creative && a.segment === b.segment && a.leavesSpawned === b.leavesSpawned && a.spawnedMix === b.spawnedMix;
  }
  if (a.kind === 'forge' && b.kind === 'forge') {
    return (
      a.dir === b.dir &&
      a.metal === b.metal &&
      a.count === b.count &&
      a.isOrigin === b.isOrigin
    );
  }
  return false;
}

const SIGN_FONT_STACK = 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const SIGN_MEASURE_SCALE = 10;

function computeWorldSignLines(ctx: CanvasRenderingContext2D, ov: DefaultSignOverlay): string[] {
  const padX = Math.min(0.45, ov.innerW * 0.08);
  const padY = Math.min(0.2, ov.innerH * 0.05);
  const availW = Math.max(0.1, ov.innerW - padX * 2);
  const availH = Math.max(0.1, ov.innerH - padY * 2);

  const lineStep = ov.fontSize * 1.15;
  const inkH = ov.fontSize * 0.8;
  const maxLines = availH >= inkH ? 1 + Math.floor((availH - inkH + 0.05) / lineStep) : 0;
  if (maxLines <= 0) return [];

  ctx.font = `600 ${ov.fontSize * SIGN_MEASURE_SCALE}px ${SIGN_FONT_STACK}`;
  const measureWorld = (str: string) => ctx.measureText(str).width / SIGN_MEASURE_SCALE;

  const paragraphs = ov.text.replace(/\r\n?/g, '\n').split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (lines.length >= maxLines) break;
    const trimmed = para.replace(/\s+/g, ' ').trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureWorld(candidate) <= availW) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          if (lines.length >= maxLines) {
            current = '';
            break;
          }
          current = '';
        }
        if (measureWorld(word) <= availW) {
          current = word;
        } else {
          let chunk = '';
          for (const ch of word) {
            const nextChunk = chunk + ch;
            if (measureWorld(nextChunk) <= availW) {
              chunk = nextChunk;
            } else {
              if (chunk) {
                lines.push(chunk);
                if (lines.length >= maxLines) {
                  chunk = '';
                  break;
                }
              }
              if (measureWorld(ch) <= availW) {
                chunk = ch;
              } else {
                chunk = '';
                break;
              }
            }
          }
          if (chunk && lines.length < maxLines) current = chunk;
          if (lines.length >= maxLines) {
            current = '';
            break;
          }
        }
      }
    }
    if (current && lines.length < maxLines) lines.push(current);
  }

  return lines.slice(0, maxLines);
}

function drawDefaultSignTexts(
  ctx: CanvasRenderingContext2D,
  overlays: ReadonlyArray<DefaultSignOverlay>,
  layouts: ReadonlyArray<string[]>,
  panX: number,
  panY: number,
  sx: number,
  sy: number,
  cw: number,
  ch: number
): void {
  const scale = Math.min(sx, sy);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f5f0fb';

  for (let i = 0; i < overlays.length; i++) {
    const ov = overlays[i];
    const visibleLines = layouts[i];
    if (!visibleLines || visibleLines.length === 0) continue;

    const rx = (ov.innerLeft - panX) * sx;
    const ry = (ov.innerTop - panY) * sy;
    const rw = ov.innerW * sx;
    const rh = ov.innerH * sy;
    if (rx + rw < 0 || rx > cw || ry + rh < 0 || ry > ch || rw < 2 || rh < 2) continue;

    const screenFontSize = ov.fontSize * scale;
    const lineStep = ov.fontSize * 1.15;
    const totalGridH = visibleLines.length * lineStep;
    const startGridY = ov.innerTop + (ov.innerH - totalGridH) * 0.5 + lineStep * 0.5;
    const centerX = (ov.innerLeft + ov.innerW * 0.5 - panX) * sx;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rx, ry, rw, rh);
    ctx.clip();
    ctx.font = `600 ${screenFontSize}px ${SIGN_FONT_STACK}`;
    for (let li = 0; li < visibleLines.length; li++) {
      if (!visibleLines[li]) continue;
      const py = (startGridY + li * lineStep - panY) * sy;
      ctx.fillText(visibleLines[li], centerX, py);
    }
    ctx.restore();
  }

  ctx.restore();
}

export function SandCanvas({
  gridWidth,
  gridHeight,
  tool,
  filterElements,
  emitterElement,
  terrainElement,
  hopperMode,
  reducerWidth,
  reducerOrientation,
  forgeMetal,
  eraseTargets,
  creativeMode = true,
  handSize,
  handFilterElements,
  eraserSize,
  objectWidth,
  objectHeight,
  objectMetal,
  drillLevel,
  laserLevel,
  background,
  flatBackground,
  paused,
  gravityAngle,
  showInfoBar,
  terrainLighting,
  slimeActive,
  resetToken,
  stepToken,
  zoomResetToken,
  undoToken,
  onZoomChange,
  onHopperDirection,
  onReducerOrientation,
  onStats,
  onHoverInfo,
  onFirstInteract,
  onUndoCountChange,
  onPickStaticBlock,
  onEditSign,
  onOpenChest,
  onSavedChestRemoved,
  selectedSavedChest,
  onSavedChestPlaced,
  onOpenVortex,
  onSavedVortexRemoved,
  onRecipesTriggered,
  onCraftToolsUnlocked,
  ioRef,
}: SandCanvasProps) {
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const confirmBarRef = useRef<HTMLDivElement | null>(null);
  const selectorRef = useRef<SelectorState>(createEmptySelectorState());
  const selectorActionsRef = useRef<{
    deleteSelection: () => void;
    chooseAction: (mode: 'copy' | 'move') => void;
    cancelAll: () => void;
    confirmPending: () => void;
    cancelPending: () => void;
  } | null>(null);
  const [selectorUi, setSelectorUi] = useState<{
    popup: { x: number; y: number } | null;
    awaiting: 'copy' | 'move' | null;
    pendingMode: 'copy' | 'move' | null;
    blockCount: number;
  }>({ popup: null, awaiting: null, pendingMode: null, blockCount: 0 });
  const syncSelectorUi = useCallback(() => {
    const s = selectorRef.current;
    setSelectorUi({
      popup: s.popupPos,
      awaiting: s.awaitingClick,
      pendingMode: s.pending ? s.pending.mode : null,
      blockCount: s.captured.length,
    });
  }, []);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const slimeOverlayRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<SandEngine | null>(null);
  const lastConveyorDirRef = useRef<-1 | 1>(1);
  const lastForgeDirRef = useRef<HopperDirection>('right');
  const lastHopperDirRef = useRef<HopperDirection>('up');
  const lastReducerOrientRef = useRef<ReducerOrientation>(reducerOrientation);
  const nextStrokeIdRef = useRef(1);
  const nextActionIdRef = useRef(1);

  const viewRef = useRef({ zoom: 1, panX: 0, panY: 0 });
  const touchMapRef = useRef(new Map<number, { clientX: number; clientY: number }>());
  const buildQueueRef = useRef<QueuedBuildStep[]>([]);
  const waitingTilesRef = useRef(new Map<string, WaitingTile>());
  const eraseOutlineQueueRef = useRef<QueuedEraseOutline[]>([]);
  const undoStackRef = useRef<UndoAction[]>([]);
  const lastReportedUndoCountRef = useRef(0);
  const lastBuildScheduledRef = useRef(0);
  const lastEraseScheduledRef = useRef(0);
  const pendingTouchRef = useRef<{
    pointerId: number;
    downTime: number;
    startClientX: number;
    startClientY: number;
    moves: Array<{ clientX: number; clientY: number }>;
    session: BuildSession | null;
    timerId: number;
  } | null>(null);
  const laserDragRef = useRef<{ pointerId: number; key: string; startX: number; startY: number; moved: boolean; created: boolean } | null>(null);
  const signPressRef = useRef<{ pointerId: number; startClientX: number; startClientY: number; tx: number; ty: number; text: string; fontSize: number; isTouch: boolean } | null>(null);
  const signDragRef = useRef<{ pointerId: number; startLeft: number; startTop: number; curLeft: number; curTop: number } | null>(null);
  const bufferDragRef = useRef<{
    pointerId: number;
    mode: 'place' | 'move' | 'delete';
    sourceTx: number;
    sourceTy: number;
    grabOffsetX: number;
    grabOffsetY: number;
    curLeft: number;
    curTop: number;
    deleteTarget: { tx: number; ty: number } | null;
    moved: boolean;
    startClientX: number;
    startClientY: number;
    isTouch: boolean;
  } | null>(null);
  const vortexDragRef = useRef<{
    pointerId: number;
    mode: 'place' | 'move' | 'delete';
    sourceTx: number;
    sourceTy: number;
    grabOffsetX: number;
    grabOffsetY: number;
    curLeft: number;
    curTop: number;
    deleteTarget: VortexTile | null;
    moved: boolean;
    startClientX: number;
    startClientY: number;
    isTouch: boolean;
  } | null>(null);
  const gatePressRef = useRef<{ pointerId: number; startClientX: number; startClientY: number; key: string; tx: number; ty: number; isTouch: boolean } | null>(null);
  const reducerPressRef = useRef<{ pointerId: number; startClientX: number; startClientY: number; key: string; tx: number; ty: number; isTouch: boolean } | null>(null);
  const eraseStrokeSkipSignsRef = useRef(new WeakMap<UndoAction, Set<string>>());
  const slimeDragRef = useRef<{ pointerId: number } | null>(null);
  const pinchRef = useRef<{
    startDist: number;
    startZoom: number;
    anchorGx: number;
    anchorGy: number;
  } | null>(null);
  const panDragRef = useRef<{
    pointerId: number;
    anchorGx: number;
    anchorGy: number;
  } | null>(null);

  const handAllowedMats = useMemo(
    () => new Set<number>(handFilterElements.map(filterElementToMat)),
    [handFilterElements]
  );

  const propsRef = useRef({
    gridWidth,
    gridHeight,
    tool,
    filterElements,
    emitterElement,
    terrainElement,
    hopperMode,
    reducerWidth,
    reducerOrientation,
    forgeMetal,
    eraseTargets,
    creativeMode,
    handSize,
    handAllowedMats,
    eraserSize,
    objectWidth,
    objectHeight,
    objectMetal,
    drillLevel,
    laserLevel,
    background,
    flatBackground,
    paused,
    gravityAngle,
    showInfoBar,
    terrainLighting,
    slimeActive,
    onZoomChange,
    onHopperDirection,
    onReducerOrientation,
    onStats,
    onHoverInfo,
    onFirstInteract,
    onUndoCountChange,
    onPickStaticBlock,
    onEditSign,
    onOpenChest,
    onSavedChestRemoved,
    selectedSavedChest,
    onSavedChestPlaced,
    onOpenVortex,
    onSavedVortexRemoved,
    onRecipesTriggered,
    onCraftToolsUnlocked,
  });
  propsRef.current = {
    gridWidth,
    gridHeight,
    tool,
    filterElements,
    emitterElement,
    terrainElement,
    hopperMode,
    reducerWidth,
    reducerOrientation,
    forgeMetal,
    eraseTargets,
    creativeMode,
    handSize,
    handAllowedMats,
    eraserSize,
    objectWidth,
    objectHeight,
    objectMetal,
    drillLevel,
    laserLevel,
    background,
    flatBackground,
    paused,
    gravityAngle,
    showInfoBar,
    terrainLighting,
    slimeActive,
    onZoomChange,
    onHopperDirection,
    onReducerOrientation,
    onStats,
    onHoverInfo,
    onFirstInteract,
    onUndoCountChange,
    onPickStaticBlock,
    onEditSign,
    onOpenChest,
    onSavedChestRemoved,
    selectedSavedChest,
    onSavedChestPlaced,
    onOpenVortex,
    onSavedVortexRemoved,
    onRecipesTriggered,
    onCraftToolsUnlocked,
  };

  useEffect(() => {
    lastReducerOrientRef.current = reducerOrientation;
  }, [reducerOrientation]);

  const syncUndoCount = () => {
    const next = undoStackRef.current.length;
    if (next !== lastReportedUndoCountRef.current) {
      lastReportedUndoCountRef.current = next;
      propsRef.current.onUndoCountChange(next);
    }
  };

  const pruneEmptyUndoActions = () => {
    if (undoStackRef.current.length === 0) return;
    const referenced = new Set<number>();
    for (const s of buildQueueRef.current) {
      if (s.kind !== 'element' && s.actionId !== null) referenced.add(s.actionId);
    }
    for (const w of waitingTilesRef.current.values()) {
      if (w.actionId !== null) referenced.add(w.actionId);
    }
    const filtered = undoStackRef.current.filter((act) => act.tiles.size > 0 || referenced.has(act.id));
    if (filtered.length !== undoStackRef.current.length) {
      undoStackRef.current = filtered;
      syncUndoCount();
    }
  };

  const interactedRef = useRef(false);
  const lastObjectSpawnRef = useRef<{ time: number; x: number; y: number }>({
    time: 0,
    x: -9999,
    y: -9999,
  });

  const pointerRef = useRef<PointerState>({
    active: false,
    pointerId: null,
    isTouch: false,
    activeSince: 0,
    gridX: null,
    gridY: null,
    prevGridX: null,
    prevGridY: null,
    lastMoveTime: 0,
    vx: 0,
    vy: 0,
    inside: false,
    tileAnchor: null,
    buildSession: null,
    eraseAction: null,
  });

  // Resize engine and offscreen buffer smoothly when X/Y stage dimensions change
  useEffect(() => {
    const engine = engineRef.current;
    const offscreen = offscreenRef.current;
    if (!engine || !offscreen) return;

    if (engine.getHeldCount() > 0) {
      const p = pointerRef.current;
      engine.dropHeld(
        p.gridX ?? engine.width / 2,
        p.gridY ?? engine.height / 4,
        0,
        0,
        propsRef.current.handSize
      );
    }

    const prevH = engine.height;
    engine.resize(gridWidth, gridHeight);
    offscreen.width = engine.width;
    offscreen.height = engine.height;
    const slimeOverlay = slimeOverlayRef.current;
    if (slimeOverlay) {
      slimeOverlay.width = engine.width;
      slimeOverlay.height = engine.height;
    }
    const deltaH = engine.height - prevH;

    // El siguiente fotograma ajusta la cámara a los nuevos límites
    viewRef.current.panY += deltaH;

    if (pendingTouchRef.current) {
      window.clearTimeout(pendingTouchRef.current.timerId);
      pendingTouchRef.current = null;
    }
    buildQueueRef.current = [];
    // Shift waiting outlines & undo history vertically to match bottom-left anchored resize
    const inBounds = (tx: number, ty: number) =>
      tx + TILE_SIZE > 0 && tx < engine.width && ty + TILE_SIZE > 0 && ty < engine.height;
    const nextWaiting = new Map<string, WaitingTile>();
    for (const w of waitingTilesRef.current.values()) {
      const ny = w.top + deltaH;
      if (!inBounds(w.left, ny)) continue;
      const shifted: WaitingTile =
        w.kind === 'hopper'
          ? { ...w, top: ny, prevTop: w.prevTop !== null ? w.prevTop + deltaH : null }
          : w.kind === 'snapshot'
            ? { ...w, top: ny, snapshot: { ...w.snapshot, ty: ny } }
            : { ...w, top: ny };
      nextWaiting.set(`${w.left},${ny}`, shifted);
    }
    waitingTilesRef.current = nextWaiting;
    eraseOutlineQueueRef.current = eraseOutlineQueueRef.current
      .map((e) => ({ ...e, top: e.top + deltaH }))
      .filter((e) => e.left + e.width > 0 && e.left < engine.width && e.top + e.height > 0 && e.top < engine.height);

    const shiftSnapshot = (s: FixedTileSnapshot): FixedTileSnapshot => {
      const ny = s.ty + deltaH;
      if (s.kind === 'portal' && s.partner) {
        const pty = s.partner.ty + deltaH;
        return {
          ...s,
          ty: ny,
          partner: inBounds(s.partner.tx, pty) ? { tx: s.partner.tx, ty: pty } : null,
        };
      }
      return { ...s, ty: ny };
    };
    const nextUndo: UndoAction[] = [];
    for (const act of undoStackRef.current) {
      const nextTiles = new Map<string, UndoTileRecord>();
      for (const rec of act.tiles.values()) {
        const ny = rec.ty + deltaH;
        if (!inBounds(rec.tx, ny)) continue;
        const key = `${rec.tx},${ny}`;
        nextTiles.set(key, { key, tx: rec.tx, ty: ny, before: shiftSnapshot(rec.before) });
      }
      if (nextTiles.size > 0) {
        nextUndo.push({ id: act.id, tiles: nextTiles });
      }
    }
    undoStackRef.current = nextUndo;
    pruneEmptyUndoActions();
    syncUndoCount();

    const p = pointerRef.current;
    p.active = false;
    p.pointerId = null;
    p.isTouch = false;
    p.tileAnchor = null;
    p.buildSession = null;
    p.eraseAction = null;
    if (p.gridX !== null) p.gridX = Math.max(0, Math.min(engine.width - 1, p.gridX));
    if (p.gridY !== null) p.gridY = Math.max(0, Math.min(engine.height - 1, p.gridY + deltaH));

    propsRef.current.onStats(engine.getStats());
  }, [gridWidth, gridHeight]);

  // Sync continuous gravity angle to the engine
  useEffect(() => {
    engineRef.current?.setGravityAngle(gravityAngle);
  }, [gravityAngle]);

  // Reset camera zoom when requested from UI
  const lastZoomResetRef = useRef(zoomResetToken);
  useEffect(() => {
    if (zoomResetToken === lastZoomResetRef.current) return;
    lastZoomResetRef.current = zoomResetToken;
    viewRef.current = { zoom: 1, panX: 0, panY: 0 };
    pinchRef.current = null;
    if (displayCanvasRef.current && propsRef.current.tool === null) {
      displayCanvasRef.current.style.cursor = 'default';
    }
    propsRef.current.onZoomChange(1);
  }, [zoomResetToken]);

  // Safely release held material if user switches away from hand tool mid-drag
  useEffect(() => {
    const displayCanvas = displayCanvasRef.current;
    if (displayCanvas && tool !== null) {
      const p = pointerRef.current;
      displayCanvas.style.cursor = p.inside || p.active ? 'none' : 'default';
    } else if (displayCanvas) {
      const p = pointerRef.current;
      displayCanvas.style.cursor = viewRef.current.zoom > 1.01 && (p.inside || p.active) ? 'grab' : 'default';
    }

    if (tool !== 'hand') {
      const engine = engineRef.current;
      const p = pointerRef.current;
      if (engine && engine.getHeldCount() > 0) {
        engine.dropHeld(
          p.gridX ?? engine.width / 2,
          p.gridY ?? engine.height / 4,
          0,
          0,
          propsRef.current.handSize
        );
        propsRef.current.onStats(engine.getStats());
      }
      if (tool !== 'drill') {
        engine?.releaseSlimeHold();
      }
      if (tool !== 'wall' && tool !== 'conveyor' && tool !== 'hopper' && tool !== 'sieve' && tool !== 'emitter' && tool !== 'portal' && tool !== 'forge' && tool !== 'gate' && tool !== 'reducer' && tool !== 'plant') {
        p.tileAnchor = null;
      }
    }
    if (tool !== 'selector') {
      selectorRef.current = createEmptySelectorState();
      syncSelectorUi();
    }
    if (tool !== 'sign') {
      signPressRef.current = null;
      signDragRef.current = null;
    }
    if (tool !== 'buffer') {
      bufferDragRef.current = null;
    }
    if (tool !== 'vortex') {
      vortexDragRef.current = null;
    }
    if (tool !== 'gate') {
      gatePressRef.current = null;
    }
    if (tool !== 'reducer') {
      reducerPressRef.current = null;
    }
  }, [tool, syncSelectorUi]);

  // Clear entire canvas when resetToken increments
  const lastResetTokenRef = useRef(resetToken);
  useEffect(() => {
    if (resetToken === lastResetTokenRef.current) return;
    lastResetTokenRef.current = resetToken;
    const engine = engineRef.current;
    if (!engine) return;
    engine.reset();
    if (pendingTouchRef.current) {
      window.clearTimeout(pendingTouchRef.current.timerId);
      pendingTouchRef.current = null;
    }
    buildQueueRef.current = [];
    waitingTilesRef.current.clear();
    eraseOutlineQueueRef.current = [];
    lastEraseScheduledRef.current = 0;
    undoStackRef.current = [];
    selectorRef.current = createEmptySelectorState();
    signPressRef.current = null;
    signDragRef.current = null;
    bufferDragRef.current = null;
    vortexDragRef.current = null;
    gatePressRef.current = null;
    reducerPressRef.current = null;
    syncSelectorUi();
    syncUndoCount();
    pointerRef.current.active = false;
    pointerRef.current.pointerId = null;
    pointerRef.current.isTouch = false;
    pointerRef.current.tileAnchor = null;
    pointerRef.current.buildSession = null;
    pointerRef.current.eraseAction = null;
    propsRef.current.onStats(engine.getStats());
  }, [resetToken]);

  // Undo last fixed-block create or erase stroke
  const lastUndoTokenRef = useRef(undoToken);
  useEffect(() => {
    if (undoToken === lastUndoTokenRef.current) return;
    lastUndoTokenRef.current = undoToken;
    const engine = engineRef.current;
    if (!engine) return;
    const action = undoStackRef.current.pop();
    if (!action) {
      syncUndoCount();
      return;
    }

    // Cancel any pending incremental animations & waiting outlines owned by this action
    buildQueueRef.current = buildQueueRef.current.filter(
      (s) => s.kind === 'element' || s.actionId !== action.id
    );
    for (const [k, w] of waitingTilesRef.current) {
      if (w.actionId === action.id) {
        waitingTilesRef.current.delete(k);
      }
    }

    for (const rec of action.tiles.values()) {
      const key = `${rec.tx},${rec.ty}`;
      waitingTilesRef.current.delete(key);
      buildQueueRef.current = buildQueueRef.current.filter(
        (s) => s.kind === 'element' || `${s.left},${s.top}` !== key
      );
      eraseOutlineQueueRef.current = eraseOutlineQueueRef.current.filter(
        (e) => !(rec.tx < e.left + e.width && rec.tx + TILE_SIZE > e.left && rec.ty < e.top + e.height && rec.ty + TILE_SIZE > e.top)
      );

      if (rec.before.kind === 'empty') {
        engine.clearFixedTilePreserveElements(rec.tx, rec.ty);
      } else if (
        rec.before.kind === 'forge' &&
        rec.before.isOrigin &&
        engine.hasLooseParticlesInForge(rec.tx, rec.ty)
      ) {
        waitingTilesRef.current.set(key, {
          kind: 'snapshot',
          left: rec.tx,
          top: rec.ty,
          snapshot: rec.before,
          rgb: snapshotPreviewRgb(rec.before),
          actionId: null,
        });
      } else if (rec.before.kind !== 'forge' && engine.hasLooseParticlesInTile(rec.tx, rec.ty)) {
        waitingTilesRef.current.set(key, {
          kind: 'snapshot',
          left: rec.tx,
          top: rec.ty,
          snapshot: rec.before,
          rgb: snapshotPreviewRgb(rec.before),
          actionId: null,
        });
      } else {
        engine.restoreFixedTileSnapshot(rec.before);
      }
    }

    if (pointerRef.current.eraseAction?.id === action.id) {
      pointerRef.current.eraseAction = null;
    }
    syncUndoCount();
    propsRef.current.onStats(engine.getStats());
  }, [undoToken]);

  // Single-step simulation when paused
  const lastStepTokenRef = useRef(stepToken);
  useEffect(() => {
    if (stepToken === lastStepTokenRef.current) return;
    lastStepTokenRef.current = stepToken;
    const engine = engineRef.current;
    if (!engine) return;
    engine.step();
    const triggered = engine.consumeTriggeredRecipes();
    if (triggered.length > 0) {
      propsRef.current.onRecipesTriggered?.(triggered);
    }
    const unlockedTools = engine.consumeUnlockedCraftTools();
    if (unlockedTools.length > 0) {
      propsRef.current.onCraftToolsUnlocked?.(unlockedTools);
    }
    propsRef.current.onStats(engine.getStats());
  }, [stepToken]);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.eraseTargets = {
        walls: eraseTargets.includes('walls'),
        elements: creativeMode && eraseTargets.includes('elements'),
        terrain: creativeMode && eraseTargets.includes('walls'),
        rigids: creativeMode && (eraseTargets.includes('walls') || eraseTargets.includes('elements')),
      };
    }
  }, [eraseTargets, creativeMode]);

  useEffect(() => {
    engineRef.current?.setBackground(...background, flatBackground);
  }, [background, flatBackground]);

  useEffect(() => {
    const displayCanvas = displayCanvasRef.current;
    if (!displayCanvas) return;

    const displayCtx = displayCanvas.getContext('2d', { alpha: false });
    if (!displayCtx) return;

    const engine = new SandEngine(propsRef.current.gridWidth, propsRef.current.gridHeight);
    engine.eraseTargets = {
      walls: propsRef.current.eraseTargets.includes('walls'),
      elements: propsRef.current.creativeMode && propsRef.current.eraseTargets.includes('elements'),
      terrain: propsRef.current.creativeMode && propsRef.current.eraseTargets.includes('walls'),
      rigids:
        propsRef.current.creativeMode &&
        (propsRef.current.eraseTargets.includes('walls') || propsRef.current.eraseTargets.includes('elements')),
    };
    engine.setGravityAngle(propsRef.current.gravityAngle);
    engine.onSavedChestRemoved = (chest) => propsRef.current.onSavedChestRemoved?.(chest);
    engine.onSavedVortexRemoved = (vortex) => propsRef.current.onSavedVortexRemoved?.(vortex);
    engineRef.current = engine;

    const offscreen = document.createElement('canvas');
    offscreen.width = engine.width;
    offscreen.height = engine.height;
    const offCtx = offscreen.getContext('2d', { alpha: true });
    if (!offCtx) return;
    offscreenRef.current = offscreen;

    const signOffscreen = document.createElement('canvas');
    signOffscreen.width = engine.width;
    signOffscreen.height = engine.height;
    const signOffCtx = signOffscreen.getContext('2d', { alpha: true });
    if (!signOffCtx) return;
    let lastSignVer = -1;
    let cachedLayoutVer = -1;
    let cachedSignLayouts: string[][] = [];

    const slimeOverlay = document.createElement('canvas');
    slimeOverlay.width = engine.width;
    slimeOverlay.height = engine.height;
    const slimeCtx = slimeOverlay.getContext('2d');
    if (!slimeCtx) return;
    slimeOverlayRef.current = slimeOverlay;
    let prevSlimeRect: { x: number; y: number; w: number; h: number } | null = null;

    engine.setBackground(...propsRef.current.background, propsRef.current.flatBackground);
    propsRef.current.onStats(engine.getStats());

    if (ioRef) {
      ioRef.current = {
        exportText: (stack, savedChests, extraState) => {
          const levelData = engine.exportGameData(stack, savedChests);
          if (extraState) {
            if (extraState.creativeMode !== undefined) levelData.creativeMode = extraState.creativeMode;
            if (extraState.discoveredLogbook !== undefined) levelData.discoveredLogbook = extraState.discoveredLogbook;
            if (extraState.unlockedCraftTools !== undefined) levelData.unlockedCraftTools = extraState.unlockedCraftTools;
          }
          return encodeLevel(levelData);
        },
        decodeSavedChests: (data: LevelData) => engine.decodeSavedChests(data),
        importData: (data: LevelData, nextWidth: number, nextHeight: number) => {
          if (pendingTouchRef.current) {
            window.clearTimeout(pendingTouchRef.current.timerId);
            pendingTouchRef.current = null;
          }
          buildQueueRef.current = [];
          waitingTilesRef.current.clear();
          eraseOutlineQueueRef.current = [];
          lastEraseScheduledRef.current = 0;
          undoStackRef.current = [];
          signPressRef.current = null;
          signDragRef.current = null;
          bufferDragRef.current = null;
          vortexDragRef.current = null;
          syncUndoCount();
          pointerRef.current.active = false;
          pointerRef.current.pointerId = null;
          pointerRef.current.isTouch = false;
          pointerRef.current.tileAnchor = null;
          pointerRef.current.buildSession = null;
          pointerRef.current.eraseAction = null;

          engine.protectedBorder = false;
          if (engine.width !== nextWidth || engine.height !== nextHeight) {
            engine.resize(nextWidth, nextHeight);
            offscreen.width = engine.width;
            offscreen.height = engine.height;
            slimeOverlay.width = engine.width;
            slimeOverlay.height = engine.height;
            prevSlimeRect = null;
          }
          viewRef.current.zoom = 1;
          viewRef.current.panX = 0;
          viewRef.current.panY = 0;
          propsRef.current.onZoomChange(1);

          engine.importLevelData(data);
          interactedRef.current = true;
          propsRef.current.onFirstInteract();
          propsRef.current.onStats(engine.getStats());
        },
        setSignText: (tx: number, ty: number, text: string, fontSize: number) => {
          if (engine.setSignClusterText(tx, ty, text, fontSize)) {
            propsRef.current.onStats(engine.getStats());
          }
        },
        getChestPopupInfo: (key: string) => engine.getChestPopupInfo(key),
        setChestName: (key: string, name: string) => {
          engine.setChestName(key, name);
        },
        setChestOutputMat: (key: string, outputMat: FilterElement | null) => {
          engine.setChestOutputMat(key, outputMat);
        },
        setChestLock: (key: string, locked: boolean, unlockMat: FilterElement | null, unlockCount: number) => {
          engine.setChestLock(key, locked, unlockMat, unlockCount);
        },
        getVortexPopupInfo: (key?: string) => engine.getVortexPopupInfo(key),
        consumeVortexRecipe: (recipeId: string, vortexKey?: string) => {
          const res = engine.consumeVortexRecipe(recipeId, vortexKey);
          const unlockedTools = engine.consumeUnlockedCraftTools();
          if (unlockedTools.length > 0) {
            propsRef.current.onCraftToolsUnlocked?.(unlockedTools);
          }
          propsRef.current.onStats(engine.getStats());
          return {
            ok: res.ok,
            ledger: res.ledger as Record<string, number>,
            inventory: res.inventory as Record<string, number>,
            totalCount: res.totalCount,
          };
        },
        enterChest: (key: string) => {
          const chest = engine.getChestByKey(key);
          if (!chest || chest.locked) return null;
          if (!chest.world) {
            chest.world = engine.createEmptyChestWorldSnapshot();
          }
          const targetWorld = chest.world;
          const savedBufferCounts = { ...chest.bufferCounts };
          const chestName = chest.name;
          const parentSnapshot = engine.captureWorldSnapshot();

          buildQueueRef.current = [];
          waitingTilesRef.current.clear();
          eraseOutlineQueueRef.current = [];
          lastEraseScheduledRef.current = 0;
          undoStackRef.current = [];
          signPressRef.current = null;
          signDragRef.current = null;
          bufferDragRef.current = null;
          vortexDragRef.current = null;
          syncUndoCount();

          engine.restoreWorldSnapshot(targetWorld);
          if (Object.keys(savedBufferCounts).length > 0) {
            engine.reconcileBufferCounts(savedBufferCounts);
          }
          if (offscreen.width !== engine.width || offscreen.height !== engine.height) {
            offscreen.width = engine.width;
            offscreen.height = engine.height;
            slimeOverlay.width = engine.width;
            slimeOverlay.height = engine.height;
            prevSlimeRect = null;
          }
          viewRef.current.zoom = 1;
          viewRef.current.panX = 0;
          viewRef.current.panY = 0;
          propsRef.current.onZoomChange(1);
          propsRef.current.onStats(engine.getStats());
          return { chestName, parentSnapshot };
        },
        exitToSnapshot: (parentSnapshot: ChestWorldSnapshot, chestKey: string) => {
          // Antes de salir, contar lo que quedó dentro del Buffer del cofre actual
          const latestBufferCounts = engine.countParticlesInBuffer();
          const currentWorldSnapshot = engine.captureWorldSnapshot();

          buildQueueRef.current = [];
          waitingTilesRef.current.clear();
          eraseOutlineQueueRef.current = [];
          lastEraseScheduledRef.current = 0;
          undoStackRef.current = [];
          signPressRef.current = null;
          signDragRef.current = null;
          bufferDragRef.current = null;
          vortexDragRef.current = null;
          syncUndoCount();

          engine.restoreWorldSnapshot(parentSnapshot);
          const chest = engine.getChestByKey(chestKey);
          if (chest) {
            chest.world = currentWorldSnapshot;
            chest.bufferCounts = latestBufferCounts;
          }
          if (offscreen.width !== engine.width || offscreen.height !== engine.height) {
            offscreen.width = engine.width;
            offscreen.height = engine.height;
            slimeOverlay.width = engine.width;
            slimeOverlay.height = engine.height;
            prevSlimeRect = null;
          }
          viewRef.current.zoom = 1;
          viewRef.current.panX = 0;
          viewRef.current.panY = 0;
          propsRef.current.onZoomChange(1);
          propsRef.current.onStats(engine.getStats());
          return { updatedInfo: engine.getChestPopupInfo(chestKey) };
        },
        getCurrentWorldSnapshot: () => engine.captureWorldSnapshot(),
        restoreWorldSnapshot: (snapshot: ChestWorldSnapshot) => {
          buildQueueRef.current = [];
          waitingTilesRef.current.clear();
          eraseOutlineQueueRef.current = [];
          lastEraseScheduledRef.current = 0;
          undoStackRef.current = [];
          signPressRef.current = null;
          signDragRef.current = null;
          bufferDragRef.current = null;
          vortexDragRef.current = null;
          syncUndoCount();
          engine.restoreWorldSnapshot(snapshot);
          if (offscreen.width !== engine.width || offscreen.height !== engine.height) {
            offscreen.width = engine.width;
            offscreen.height = engine.height;
            slimeOverlay.width = engine.width;
            slimeOverlay.height = engine.height;
            prevSlimeRect = null;
          }
          viewRef.current.zoom = 1;
          viewRef.current.panX = 0;
          viewRef.current.panY = 0;
          propsRef.current.onZoomChange(1);
          propsRef.current.onStats(engine.getStats());
        },
      };
    }

    const applyCanvasSize = (width: number, height: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(width * dpr));
      const h = Math.max(1, Math.round(height * dpr));
      if (displayCanvas.width !== w || displayCanvas.height !== h) {
        displayCanvas.width = w;
        displayCanvas.height = h;
      }
    };

    const initialRect = displayCanvas.getBoundingClientRect();
    applyCanvasSize(initialRect.width, initialRect.height);

    let resizeRafId = 0;
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        applyCanvasSize(width, height);
      });
    });
    resizeObserver.observe(displayCanvas);

    // Celdas visibles: a zoom 1 el tablero entero cabe en la ventana; al acercar la llena
    const viewSize = (zoom: number) => {
      const rect = displayCanvas.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      const scale = Math.min(width / engine.width, height / engine.height) * zoom;
      return { rect, viewW: width / scale, viewH: height / scale };
    };
    // Si el tablero cabe en ese eje se centra; si no, la cámara no sale de él
    const clampPan = (pan: number, view: number, size: number) =>
      view >= size ? (size - view) / 2 : Math.max(0, Math.min(size - view, pan));

    const toGridCoords = (clientX: number, clientY: number) => {
      const v = viewRef.current;
      const { rect, viewW, viewH } = viewSize(v.zoom);
      const nx = (clientX - rect.left) / Math.max(1, rect.width);
      const ny = (clientY - rect.top) / Math.max(1, rect.height);
      return {
        gx: v.panX + nx * viewW,
        gy: v.panY + ny * viewH,
      };
    };

    const syncCursor = () => {
      const p = pointerRef.current;
      const sel = selectorRef.current;
      if (panDragRef.current) {
        displayCanvas.style.cursor = 'grabbing';
      } else if (propsRef.current.tool === 'selector') {
        if (sel.pending?.dragging || sel.pointer?.kind === 'drag_pending' || sel.pointer?.kind === 'inside_sel') {
          displayCanvas.style.cursor = 'grabbing';
        } else if (sel.awaitingClick) {
          displayCanvas.style.cursor = 'crosshair';
        } else if (p.inside && p.gridX !== null && p.gridY !== null) {
          const box = sel.pending
            ? {
                left: sel.pending.destLeft,
                top: sel.pending.destTop,
                right: sel.pending.destLeft + sel.pending.wTiles - TILE_SIZE,
                bottom: sel.pending.destTop + sel.pending.hTiles - TILE_SIZE,
              }
            : sel.selection;
          if (
            box &&
            p.gridX >= box.left &&
            p.gridX < box.right + TILE_SIZE &&
            p.gridY >= box.top &&
            p.gridY < box.bottom + TILE_SIZE
          ) {
            displayCanvas.style.cursor = 'grab';
          } else {
            displayCanvas.style.cursor = 'crosshair';
          }
        } else {
          displayCanvas.style.cursor = 'default';
        }
      } else if (propsRef.current.tool === null) {
        displayCanvas.style.cursor = viewRef.current.zoom > 1.01 && (p.inside || p.active) ? 'grab' : 'default';
      } else {
        displayCanvas.style.cursor = p.inside || p.active ? 'none' : 'default';
      }
    };

    const applyZoomAt = (
      nextZoom: number,
      clientX: number,
      clientY: number,
      anchorGx: number,
      anchorGy: number
    ) => {
      const clampedZoom = Math.max(1, Math.min(8, nextZoom));
      const { rect, viewW, viewH } = viewSize(clampedZoom);
      const nx = (clientX - rect.left) / Math.max(1, rect.width);
      const ny = (clientY - rect.top) / Math.max(1, rect.height);
      const newPanX = clampPan(anchorGx - nx * viewW, viewW, engine.width);
      const newPanY = clampPan(anchorGy - ny * viewH, viewH, engine.height);
      viewRef.current = { zoom: clampedZoom, panX: newPanX, panY: newPanY };
      const inRect =
        clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
      const gx = newPanX + nx * viewW;
      const gy = newPanY + ny * viewH;
      pointerRef.current.inside = inRect && gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
      syncCursor();
      propsRef.current.onZoomChange(clampedZoom);
    };

    const cancelActiveDraw = () => {
      const p = pointerRef.current;
      if (!p.active) return;
      if (propsRef.current.tool === 'hand' && engine.getHeldCount() > 0) {
        engine.dropHeld(
          p.gridX ?? engine.width / 2,
          p.gridY ?? engine.height / 4,
          0,
          0,
          propsRef.current.handSize
        );
      }
      if (propsRef.current.slimeActive) {
        engine.releaseSlimeHold();
      }
      if (p.pointerId !== null) {
        try {
          displayCanvas.releasePointerCapture(p.pointerId);
        } catch {
          // Ignore if already released
        }
      }
      p.active = false;
      p.pointerId = null;
      p.isTouch = false;
      p.tileAnchor = null;
      p.buildSession = null;
      p.eraseAction = null;
      p.vx = 0;
      p.vy = 0;
      signDragRef.current = null;
      bufferDragRef.current = null;
      vortexDragRef.current = null;
    };

    const clearPendingTouch = () => {
      const pt = pendingTouchRef.current;
      if (!pt) return;
      window.clearTimeout(pt.timerId);
      pendingTouchRef.current = null;
    };

    const pushUndoAction = (action: UndoAction) => {
      if (undoStackRef.current.some((a) => a.id === action.id)) return;
      undoStackRef.current.push(action);
      if (undoStackRef.current.length > MAX_UNDO_ACTIONS) {
        undoStackRef.current.splice(0, undoStackRef.current.length - MAX_UNDO_ACTIONS);
      }
      syncUndoCount();
    };

    const ensureUndoAction = (actionId: number | null): UndoAction | null => {
      if (actionId === null) return null;
      return undoStackRef.current.find((a) => a.id === actionId) ?? null;
    };

    const applyFixedPayloadImmediate = (step: FixedTilePayload) => {
      if (step.kind === 'wall') {
        engine.placeWallTile(step.left, step.top);
      } else if (step.kind === 'terrain') {
        engine.placeTerrainTile(step.left, step.top, step.terrainMat);
      } else if (step.kind === 'conveyor') {
        if (step.filterMats.length === 0) {
          engine.placeConveyorTile(step.left, step.top, step.dir);
        } else {
          engine.placeFilterTile(step.left, step.top, step.dir, step.filterMats);
        }
      } else if (step.kind === 'hopper') {
        if (step.prevLeft !== null && step.prevTop !== null) {
          engine.setHopperOut(step.prevLeft, step.prevTop, step.dir);
          const waitingPrev = waitingTilesRef.current.get(`${step.prevLeft},${step.prevTop}`);
          if (waitingPrev && waitingPrev.kind === 'hopper') {
            waitingPrev.out = step.dir;
          }
        }
        engine.placeHopperTile(step.left, step.top, step.dir, step.mode);
        if (step.out && step.out !== step.dir) {
          engine.setHopperOut(step.left, step.top, step.out);
        }
      } else if (step.kind === 'hole') {
        engine.placeHoleTile(step.left, step.top, step.mat);
      } else if (step.kind === 'laser') {
        engine.placeLaserTile(step.left, step.top);
      } else if (step.kind === 'bomb') {
        engine.placeBombTile(step.left, step.top);
      } else if (step.kind === 'portal') {
        engine.placePortalTile(step.left, step.top);
      } else if (step.kind === 'sign') {
        engine.placeSignTile(step.left, step.top);
      } else if (step.kind === 'gate') {
        engine.placeGateTile(step.left, step.top, step.open);
      } else if (step.kind === 'reducer') {
        engine.placeReducerTile(step.left, step.top, step.width, step.orient);
      } else if (step.kind === 'plant') {
        engine.placePlantTile(step.left, step.top, step.creative);
      } else if (step.kind === 'snapshot') {
        engine.restoreFixedTileSnapshot(step.snapshot);
      }
    };

    const snapshotToolForInventory = (snap: FixedTileSnapshot): ToolMode | null => {
      switch (snap.kind) {
        case 'wall':
          return 'wall';
        case 'laser':
          return 'laser';
        case 'bomb':
          return 'bomb';
        case 'gate':
          return 'gate';
        case 'reducer':
          return 'reducer';
        case 'conveyor':
        case 'filter':
          return 'conveyor';
        case 'hopper':
          return snap.mode === 'sieve' ? 'sieve' : 'hopper';
        case 'hole':
          return 'emitter';
        case 'portal':
          return 'portal';
        case 'sign':
          return 'sign';
        default:
          return null;
      }
    };

    const payloadToolForInventory = (step: FixedTilePayload): ToolMode | null => {
      switch (step.kind) {
        case 'wall':
          return 'wall';
        case 'laser':
          return 'laser';
        case 'bomb':
          return 'bomb';
        case 'gate':
          return 'gate';
        case 'reducer':
          return 'reducer';
        case 'conveyor':
          return 'conveyor';
        case 'hopper':
          return step.mode === 'sieve' ? 'sieve' : 'hopper';
        case 'hole':
          return 'emitter';
        case 'portal':
          return 'portal';
        case 'sign':
          return 'sign';
        default:
          return null;
      }
    };

    const canPlaceTool = (t: ToolMode | null): boolean => {
      if (propsRef.current.creativeMode || t === null) return true;
      return engine.hasVortexInventory(t);
    };

    const commitOrWaitFixedStep = (step: FixedTilePayload & { actionId: number | null }): boolean => {
      if (
        step.left + TILE_SIZE <= 0 ||
        step.left >= engine.width ||
        step.top + TILE_SIZE <= 0 ||
        step.top >= engine.height
      ) {
        return false;
      }

      const key = `${step.left},${step.top}`;
      const before = engine.getFixedTileSnapshot(step.left, step.top);
      const beforeTool = snapshotToolForInventory(before);
      const reqTool = step.kind !== 'snapshot' ? payloadToolForInventory(step) : null;
      if (reqTool !== null && reqTool !== beforeTool && !canPlaceTool(reqTool)) {
        return false;
      }

      const isForgeSnap = step.kind === 'snapshot' && step.snapshot.kind === 'forge';
      const isSignStep = step.kind === 'sign' || (step.kind === 'snapshot' && step.snapshot.kind === 'sign');
      // La tolva y el cartel en fondo son transparentes: se crean aunque haya partículas u objetos
      const isTransparentTile =
        step.kind === 'hopper' ||
        isSignStep ||
        (step.kind === 'snapshot' && step.snapshot.kind === 'hopper');
      const blockedByParticles = isForgeSnap
        ? engine.hasLooseParticlesInForge(step.left, step.top)
        : !isTransparentTile && engine.hasLooseParticlesInTile(step.left, step.top);
      if (blockedByParticles) {
        waitingTilesRef.current.set(key, { ...step });
        return false;
      }

      const prevKey =
        step.kind === 'hopper' && step.prevLeft !== null && step.prevTop !== null
          ? `${step.prevLeft},${step.prevTop}`
          : null;
      const prevBefore =
        prevKey !== null && step.kind === 'hopper' && step.prevLeft !== null && step.prevTop !== null
          ? engine.getFixedTileSnapshot(step.prevLeft, step.prevTop)
          : null;

      // La forja reemplazada suelta su metal después, para no ocupar el sitio del bloque nuevo (el cartel en fondo no la toca)
      const forge = isForgeSnap || isSignStep ? null : engine.detachForgeAt(step.left, step.top);
      applyFixedPayloadImmediate(step);
      if (forge) engine.spillForge(forge);
      eraseOutlineQueueRef.current = eraseOutlineQueueRef.current.filter(
        (e) => !(step.left < e.left + e.width && step.left + TILE_SIZE > e.left && step.top < e.top + e.height && step.top + TILE_SIZE > e.top)
      );

      const after = engine.getFixedTileSnapshot(step.left, step.top);
      if (step.kind !== 'snapshot') {
        const beforeTool = snapshotToolForInventory(before);
        const afterTool = snapshotToolForInventory(after);
        if (afterTool !== null && afterTool !== beforeTool) {
          engine.consumeVortexInventory(afterTool);
        }
      }

      const action = ensureUndoAction(step.actionId);
      if (action) {
        if (!snapshotsEqual(before, after) && !action.tiles.has(key)) {
          action.tiles.set(key, { key, tx: step.left, ty: step.top, before });
        }
        if (prevKey !== null && prevBefore !== null && step.kind === 'hopper' && step.prevLeft !== null && step.prevTop !== null) {
          const prevAfter = engine.getFixedTileSnapshot(step.prevLeft, step.prevTop);
          if (!snapshotsEqual(prevBefore, prevAfter) && !action.tiles.has(prevKey)) {
            action.tiles.set(prevKey, { key: prevKey, tx: step.prevLeft, ty: step.prevTop, before: prevBefore });
          }
        }
      }
      return true;
    };

    const commitBuildStep = (step: BuildStepPayload) => {
      if (step.kind === 'element') {
        engine.paintMaterialSquare(step.mat, step.left, step.top, TILE_SIZE);
        return;
      }
      if (step.kind === 'forge') {
        const { forgeMetal: metal } = propsRef.current;
        const hadForge = engine.hasForgeAt(step.left, step.top);
        if (!hadForge && !canPlaceTool('forge')) return;
        if (engine.placeForge(step.left, step.top, lastForgeDirRef.current, metal) && !hadForge) {
          engine.consumeVortexInventory('forge');
        }
        return;
      }
      commitOrWaitFixedStep(step);
    };

    const enqueueBuildSteps = (steps: BuildStepPayload[], now: number, isTouch: boolean) => {
      if (steps.length === 0) return;
      const lead = isTouch ? BUILD_LEAD_MS_TOUCH : BUILD_LEAD_MS_PC;
      let nextStart = Math.max(now + lead, lastBuildScheduledRef.current + BUILD_STAGGER_MS);
      const maxStart = now + MAX_BUILD_BACKLOG_MS;
      for (const s of steps) {
        const clampedStart = Math.min(maxStart, nextStart);
        buildQueueRef.current.push({ ...s, startAt: clampedStart });
        lastBuildScheduledRef.current = clampedStart;
        nextStart = clampedStart + BUILD_STAGGER_MS;
      }
    };

    const applyEraseSquareTracked = (left: number, top: number, size: number, eraseAction: UndoAction | null) => {
      const s = Math.max(1, Math.round(size));
      const minX = Math.max(0, left);
      const maxX = Math.min(engine.width - 1, left + s - 1);
      const minY = Math.max(0, top);
      const maxY = Math.min(engine.height - 1, top + s - 1);
      if (minX > maxX || minY > maxY) return;

      const wallsEnabled = propsRef.current.eraseTargets.includes('walls');
      const preSnapshots = new Map<string, { tx: number; ty: number; before: FixedTileSnapshot }>();
      interface EraseCandidate {
        key: string;
        left: number;
        top: number;
        width: number;
        height: number;
        rgb: readonly [number, number, number];
        verifyGone: () => boolean;
      }
      const eraseCandidates: EraseCandidate[] = [];
      const seenCandidateKeys = new Set<string>();

      if (wallsEnabled) {
        // Cancel any waiting outlines or queued walls overlapping the eraser box
        for (const [key, w] of waitingTilesRef.current) {
          if (w.left + TILE_SIZE > minX && w.left <= maxX && w.top + TILE_SIZE > minY && w.top <= maxY) {
            waitingTilesRef.current.delete(key);
          }
        }
        buildQueueRef.current = buildQueueRef.current.filter(
          (st) =>
            st.kind === 'element' ||
            !(st.left + TILE_SIZE > minX && st.left <= maxX && st.top + TILE_SIZE > minY && st.top <= maxY)
        );

        for (const b of engine.getBufferBlocks()) {
          if (b.tx <= maxX && b.tx + BUFFER_SIZE > minX && b.ty <= maxY && b.ty + BUFFER_SIZE > minY) {
            const bKey = `buffer:${b.tx},${b.ty}`;
            if (!seenCandidateKeys.has(bKey)) {
              seenCandidateKeys.add(bKey);
              eraseCandidates.push({
                key: bKey,
                left: b.tx,
                top: b.ty,
                width: BUFFER_SIZE,
                height: BUFFER_SIZE,
                rgb: [52, 211, 153],
                verifyGone: () => !engine.bufferAt(b.tx, b.ty),
              });
            }
          }
        }

        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const firstOrigin = SandEngine.getTileOrigin(minX, minY, engine.height);
        const lastOrigin = SandEngine.getTileOrigin(maxX, maxY, engine.height);
        for (let ty = firstOrigin.top; ty <= lastOrigin.top; ty += TILE_SIZE) {
          for (let tx = firstOrigin.left; tx <= lastOrigin.left; tx += TILE_SIZE) {
            const key = `${tx},${ty}`;
            const before = engine.getFixedTileSnapshot(tx, ty);
            if (eraseAction && !eraseAction.tiles.has(key) && before.kind !== 'empty') {
              preSnapshots.set(key, { tx, ty, before });
            }

            const chest = engine.chestAt(tx, ty);
            if (chest) {
              const cKey = `chest:${chest.tx},${chest.ty}`;
              if (!seenCandidateKeys.has(cKey)) {
                seenCandidateKeys.add(cKey);
                eraseCandidates.push({
                  key: cKey,
                  left: chest.tx,
                  top: chest.ty - TILE_SIZE,
                  width: CHEST_SIZE,
                  height: CHEST_SIZE,
                  rgb: [212, 162, 74],
                  verifyGone: () => !engine.chestAt(chest.tx, chest.ty),
                });
              }
              continue;
            }
            const vortex = engine.vortexAt(tx, ty);
            if (vortex) {
              const vKey = `vortex:${vortex.tx},${vortex.ty}`;
              if (!seenCandidateKeys.has(vKey)) {
                seenCandidateKeys.add(vKey);
                eraseCandidates.push({
                  key: vKey,
                  left: vortex.tx,
                  top: vortex.ty,
                  width: VORTEX_SIZE,
                  height: VORTEX_SIZE,
                  rgb: [167, 139, 250],
                  verifyGone: () => !engine.vortexAt(vortex.tx, vortex.ty),
                });
              }
              continue;
            }
            if (before.kind === 'forge') {
              const fKey = `forge:${before.tx},${before.ty}`;
              if (!seenCandidateKeys.has(fKey)) {
                seenCandidateKeys.add(fKey);
                eraseCandidates.push({
                  key: fKey,
                  left: before.tx,
                  top: before.ty - TILE_SIZE,
                  width: TILE_SIZE * 2,
                  height: TILE_SIZE * 2,
                  rgb: snapshotPreviewRgb(before),
                  verifyGone: () => engine.getFixedTileSnapshot(before.tx, before.ty).kind !== 'forge',
                });
              }
            } else if (before.kind !== 'empty') {
              const tKey = `tile:${tx},${ty}`;
              if (!seenCandidateKeys.has(tKey)) {
                seenCandidateKeys.add(tKey);
                eraseCandidates.push({
                  key: tKey,
                  left: tx,
                  top: ty,
                  width: TILE_SIZE,
                  height: TILE_SIZE,
                  rgb: snapshotPreviewRgb(before),
                  verifyGone: () => engine.getFixedTileSnapshot(tx, ty).kind !== before.kind,
                });
              }
            }
          }
        }
        void phaseY;
      }

      let skipSignKeys: Set<string> | undefined;
      if (wallsEnabled && eraseAction) {
        skipSignKeys = eraseStrokeSkipSignsRef.current.get(eraseAction);
        if (!skipSignKeys) {
          skipSignKeys = new Set<string>();
          eraseStrokeSkipSignsRef.current.set(eraseAction, skipSignKeys);
        }
      }
      engine.eraseSquare(left, top, s, skipSignKeys);
      const unlockedTools = engine.consumeUnlockedCraftTools();
      if (unlockedTools.length > 0) {
        propsRef.current.onCraftToolsUnlocked?.(unlockedTools);
      }

      if (wallsEnabled && eraseCandidates.length > 0) {
        const queuedKeys = new Set(eraseOutlineQueueRef.current.map((e) => e.key));
        const newlyErased = eraseCandidates.filter((c) => !queuedKeys.has(c.key) && c.verifyGone());
        if (newlyErased.length > 0) {
          const cx = left + s * 0.5;
          const cy = top + s * 0.5;
          newlyErased.sort((a, b) => {
            const da = Math.hypot(a.left + a.width * 0.5 - cx, a.top + a.height * 0.5 - cy);
            const db = Math.hypot(b.left + b.width * 0.5 - cx, b.top + b.height * 0.5 - cy);
            return da - db;
          });
          const nowMs = performance.now();
          let nextStart = Math.max(
            nowMs + ERASE_OUTLINE_LEAD_MS,
            lastEraseScheduledRef.current + ERASE_OUTLINE_STAGGER_MS
          );
          const maxStart = nowMs + MAX_ERASE_BACKLOG_MS;
          for (const c of newlyErased) {
            const clampedStart = Math.min(maxStart, nextStart);
            eraseOutlineQueueRef.current.push({
              key: c.key,
              left: c.left,
              top: c.top,
              width: c.width,
              height: c.height,
              rgb: c.rgb,
              startAt: clampedStart,
            });
            lastEraseScheduledRef.current = clampedStart;
            nextStart = clampedStart + ERASE_OUTLINE_STAGGER_MS;
          }
        }
      }

      if (wallsEnabled && eraseAction && preSnapshots.size > 0) {
        for (const [key, item] of preSnapshots) {
          const after = engine.getFixedTileSnapshot(item.tx, item.ty);
          if (!snapshotsEqual(item.before, after)) {
            eraseAction.tiles.set(key, { key, tx: item.tx, ty: item.ty, before: item.before });
          }
        }
        if (eraseAction.tiles.size > 0) {
          pushUndoAction(eraseAction);
        }
      }
      if (wallsEnabled) {
        pruneEmptyUndoActions();
      }
    };

    const applyEraseLineTracked = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      size: number,
      eraseAction: UndoAction | null
    ) => {
      const s = Math.max(1, Math.round(size));
      const dist = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(1, Math.ceil(dist / Math.max(1, s * 0.35)));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const { left, top } = SandEngine.getSquareOrigin(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, s);
        applyEraseSquareTracked(left, top, s, eraseAction);
      }
    };

    const createBuildSession = (
      clientX: number,
      clientY: number,
      activeTool: ToolMode,
      actionId: number | null
    ): BuildSession => {
      const { gx, gy } = toGridCoords(clientX, clientY);
      const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
      const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
      const startPx = Math.floor(clampedX);
      const startPy = Math.floor(clampedY);
      const strokeId = nextStrokeIdRef.current++;
      const seenKeys = new Set<string>();
      const steps: BuildStepPayload[] = [];
      let tileAnchor: TileDragAnchor | null = null;

      const paintMat = toolToPaintMaterial(activeTool);
      if (paintMat !== null) {
        const { left, top } = SandEngine.getSquareOrigin(startPx, startPy, TILE_SIZE);
        seenKeys.add(`${left},${top}`);
        steps.push({ kind: 'element', mat: paintMat, left, top, rgb: MAT_PREVIEW_RGB[paintMat] });
      } else if (activeTool === 'wall' || activeTool === 'terrain' || activeTool === 'gate' || activeTool === 'plant') {
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        const col = origin.left / TILE_SIZE;
        const row = (origin.top - phaseY) / TILE_SIZE;
        tileAnchor = {
          firstLeft: origin.left,
          firstTop: origin.top,
          anchorX: clampedX,
          anchorY: clampedY,
          lastCol: col,
          lastRow: row,
          dir: 1,
          dirLocked: false,
        };
        seenKeys.add(`${origin.left},${origin.top}`);
        if (activeTool === 'terrain') {
          const terrainMat = filterElementToMat(propsRef.current.terrainElement);
          steps.push({ kind: 'terrain', left: origin.left, top: origin.top, terrainMat, rgb: MAT_PREVIEW_RGB[terrainMat], actionId });
        } else if (activeTool === 'gate') {
          steps.push({ kind: 'gate', left: origin.left, top: origin.top, open: false, rgb: [220, 48, 48], actionId });
        } else if (activeTool === 'plant') {
          steps.push({ kind: 'plant', left: origin.left, top: origin.top, creative: true, rgb: [74, 152, 62], actionId });
        } else {
          steps.push({ kind: 'wall', left: origin.left, top: origin.top, rgb: [175, 168, 158], actionId });
        }
      } else if (activeTool === 'reducer') {
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        const col = origin.left / TILE_SIZE;
        const row = (origin.top - phaseY) / TILE_SIZE;
        const orient = lastReducerOrientRef.current;
        tileAnchor = {
          firstLeft: origin.left,
          firstTop: origin.top,
          anchorX: clampedX,
          anchorY: clampedY,
          lastCol: col,
          lastRow: row,
          dir: 1,
          reducerOrient: orient,
          dirLocked: false,
        };
        seenKeys.add(`${origin.left},${origin.top}`);
        steps.push({
          kind: 'reducer',
          left: origin.left,
          top: origin.top,
          width: propsRef.current.reducerWidth,
          orient,
          strokeId,
          rgb: [114, 168, 198],
          actionId,
        });
      } else if (activeTool === 'conveyor') {
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        const col = origin.left / TILE_SIZE;
        const row = (origin.top - phaseY) / TILE_SIZE;
        const dir = lastConveyorDirRef.current;
        tileAnchor = {
          firstLeft: origin.left,
          firstTop: origin.top,
          anchorX: clampedX,
          anchorY: clampedY,
          lastCol: col,
          lastRow: row,
          dir,
          dirLocked: false,
        };
        const filterMats = propsRef.current.filterElements.map(filterElementToMat);
        seenKeys.add(`${origin.left},${origin.top}`);
        steps.push({
          kind: 'conveyor',
          left: origin.left,
          top: origin.top,
          dir,
          filterMats,
          strokeId,
          rgb: filterMats.length > 0 ? MAT_PREVIEW_RGB[filterMats[0]] : [156, 162, 172],
          actionId,
        });
      } else if ((activeTool === 'hopper' || activeTool === 'sieve')) {
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        const col = origin.left / TILE_SIZE;
        const row = (origin.top - phaseY) / TILE_SIZE;
        tileAnchor = {
          firstLeft: origin.left,
          firstTop: origin.top,
          anchorX: clampedX,
          anchorY: clampedY,
          lastCol: col,
          lastRow: row,
          dir: 1,
          dirLocked: false,
        };
        const mode: HopperMode = activeTool === 'sieve' ? 'sieve' : propsRef.current.hopperMode;
        const rgb: readonly [number, number, number] =
          mode === 'sieve' ? [244, 194, 176] : mode === 'liquid' ? [77, 163, 255] : mode === 'gas' ? [159, 214, 42] : [181, 188, 198];
        seenKeys.add(`${origin.left},${origin.top}`);
        steps.push({
          kind: 'hopper',
          left: origin.left,
          top: origin.top,
          prevLeft: null,
          prevTop: null,
          dir: lastHopperDirRef.current,
          mode,
          rgb,
          actionId,
        });
      } else if (activeTool === 'forge') {
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        tileAnchor = {
          firstLeft: origin.left,
          firstTop: origin.top,
          anchorX: clampedX,
          anchorY: clampedY,
          lastCol: 0,
          lastRow: 0,
          dir: 1,
          dirLocked: false,
        };
        steps.push({ kind: 'forge', left: origin.left, top: origin.top, rgb: [112, 106, 112], actionId });
      } else if (activeTool === 'emitter') {
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        tileAnchor = {
          firstLeft: origin.left,
          firstTop: origin.top,
          anchorX: clampedX,
          anchorY: clampedY,
          lastCol: origin.left / TILE_SIZE,
          lastRow: (origin.top - phaseY) / TILE_SIZE,
          dir: 1,
          dirLocked: false,
        };
        const element = propsRef.current.emitterElement;
        const mat = element === null ? null : filterElementToMat(element);
        seenKeys.add(`${origin.left},${origin.top}`);
        steps.push({
          kind: 'hole',
          left: origin.left,
          top: origin.top,
          mat,
          rgb: mat === null ? [242, 242, 240] : MAT_PREVIEW_RGB[mat],
          actionId,
        });
      } else if (activeTool === 'sign') {
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        const col = origin.left / TILE_SIZE;
        const row = (origin.top - phaseY) / TILE_SIZE;
        seenKeys.add(`${origin.left},${origin.top}`);
        steps.push({
          kind: 'sign',
          left: origin.left,
          top: origin.top,
          rgb: [147, 51, 234],
          actionId,
        });
        return {
          strokeId,
          actionId,
          tool: activeTool,
          startClientX: clientX,
          startClientY: clientY,
          lastStampX: col,
          lastStampY: row,
          tileAnchor: null,
          steps,
          seenKeys,
        };
      }

      return {
        strokeId,
        actionId,
        tool: activeTool,
        startClientX: clientX,
        startClientY: clientY,
        lastStampX: startPx,
        lastStampY: startPy,
        tileAnchor,
        steps,
        seenKeys,
      };
    };

    const resolveTileLaneCoords = (
      lane: TileDragAnchor,
      rawX: number,
      rawY: number,
      mutateLane: boolean
    ): { x: number; y: number } => {
      const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
      const centerX = lane.lastCol * TILE_SIZE + TILE_SIZE / 2;
      const centerY = lane.lastRow * TILE_SIZE + phaseY + TILE_SIZE / 2;
      const offX = Math.abs(rawX - centerX);
      const offY = Math.abs(rawY - centerY);
      const zoom = Math.max(1, viewRef.current.zoom);
      // Salir del cuadrante actual (2.8 px) fija el eje inicial; girar en ángulo recto se vuelve más fino al hacer zoom
      const startLimit = TILE_SIZE * 0.56;
      const turnLimit = TILE_SIZE * (0.56 + 0.64 / Math.pow(zoom, 1.15));
      let axis = lane.axis;
      if (!axis) {
        if (Math.max(offX, offY) >= startLimit) axis = offX >= offY ? 'h' : 'v';
      } else if (axis === 'h' && offY >= turnLimit) {
        axis = 'v';
      } else if (axis === 'v' && offX >= turnLimit) {
        axis = 'h';
      }
      if (mutateLane) lane.axis = axis;
      return {
        x: axis === 'h' ? rawX : centerX,
        y: axis === 'v' ? rawY : centerY,
      };
    };

    const appendBuildMove = (
      session: BuildSession,
      clientX: number,
      clientY: number,
      targetQueue: BuildStepPayload[]
    ) => {
      const { gx, gy } = toGridCoords(clientX, clientY);
      let clampedX = Math.max(0, Math.min(engine.width - 1, gx));
      let clampedY = Math.max(0, Math.min(engine.height - 1, gy));
      const lane = session.tileAnchor;
      if (lane) {
        const resolved = resolveTileLaneCoords(lane, clampedX, clampedY, true);
        clampedX = resolved.x;
        clampedY = resolved.y;
      }

      const activeTool = session.tool;
      const paintMat = toolToPaintMaterial(activeTool);

      if (paintMat !== null) {
        const targetPx = Math.floor(clampedX);
        const targetPy = Math.floor(clampedY);
        walkGridLine(session.lastStampX, session.lastStampY, targetPx, targetPy, (px, py) => {
          if (Math.hypot(px - session.lastStampX, py - session.lastStampY) < 3) return;
          session.lastStampX = px;
          session.lastStampY = py;
          const { left, top } = SandEngine.getSquareOrigin(px, py, TILE_SIZE);
          const key = `${left},${top}`;
          if (session.seenKeys.has(key)) return;
          session.seenKeys.add(key);
          targetQueue.push({ kind: 'element', mat: paintMat, left, top, rgb: MAT_PREVIEW_RGB[paintMat] });
        });
      } else if ((activeTool === 'wall' || activeTool === 'terrain' || activeTool === 'gate' || activeTool === 'plant') && session.tileAnchor) {
        const anchor = session.tileAnchor;
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const targetCol = Math.floor(clampedX / TILE_SIZE);
        const targetRow = Math.floor((clampedY - phaseY) / TILE_SIZE);
        if (targetCol !== anchor.lastCol || targetRow !== anchor.lastRow) {
          walkGridLine(anchor.lastCol, anchor.lastRow, targetCol, targetRow, (col, row) => {
            if (col === anchor.lastCol && row === anchor.lastRow) return;
            const left = col * TILE_SIZE;
            const top = row * TILE_SIZE + phaseY;
            const key = `${left},${top}`;
            if (session.seenKeys.has(key)) return;
            session.seenKeys.add(key);
            if (activeTool === 'terrain') {
              const terrainMat = filterElementToMat(propsRef.current.terrainElement);
              targetQueue.push({ kind: 'terrain', left, top, terrainMat, rgb: MAT_PREVIEW_RGB[terrainMat], actionId: session.actionId });
            } else if (activeTool === 'gate') {
              targetQueue.push({ kind: 'gate', left, top, open: false, rgb: [220, 48, 48], actionId: session.actionId });
            } else if (activeTool === 'plant') {
              targetQueue.push({ kind: 'plant', left, top, creative: true, rgb: [74, 152, 62], actionId: session.actionId });
            } else {
              targetQueue.push({ kind: 'wall', left, top, rgb: [175, 168, 158], actionId: session.actionId });
            }
          });
          anchor.lastCol = targetCol;
          anchor.lastRow = targetRow;
        }
      } else if (activeTool === 'reducer' && session.tileAnchor) {
        const anchor = session.tileAnchor;
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const syncReducerOrient = (nextOrient: ReducerOrientation) => {
          for (const s of session.steps) {
            if (s.kind === 'reducer' && s.strokeId === session.strokeId) s.orient = nextOrient;
          }
          for (const s of buildQueueRef.current) {
            if (s.kind === 'reducer' && s.strokeId === session.strokeId) s.orient = nextOrient;
          }
          for (const w of waitingTilesRef.current.values()) {
            if (w.kind === 'reducer' && w.strokeId === session.strokeId) w.orient = nextOrient;
          }
        };
        const dx = clampedX - anchor.anchorX;
        const dy = clampedY - anchor.anchorY;
        if (!anchor.dirLocked && Math.hypot(dx, dy) >= 2) {
          const nextOrient: ReducerOrientation = Math.abs(dx) >= Math.abs(dy) ? 'horizontal' : 'vertical';
          anchor.reducerOrient = nextOrient;
          anchor.dirLocked = true;
          lastReducerOrientRef.current = nextOrient;
          propsRef.current.onReducerOrientation(nextOrient);
          syncReducerOrient(nextOrient);
          if (session.steps.some((s) => s.kind === 'reducer' && s.strokeId === session.strokeId)) {
            engine.setReducerOrientation(anchor.firstLeft, anchor.firstTop, nextOrient);
          }
        }
        const targetCol = Math.floor(clampedX / TILE_SIZE);
        const targetRow = Math.floor((clampedY - phaseY) / TILE_SIZE);
        if (targetCol !== anchor.lastCol || targetRow !== anchor.lastRow) {
          const stepOrient: ReducerOrientation =
            anchor.axis === 'h'
              ? 'horizontal'
              : anchor.axis === 'v'
                ? 'vertical'
                : Math.abs(targetCol - anchor.lastCol) >= Math.abs(targetRow - anchor.lastRow)
                  ? 'horizontal'
                  : 'vertical';
          if (!anchor.dirLocked) {
            anchor.dirLocked = true;
            syncReducerOrient(stepOrient);
            if (session.steps.some((s) => s.kind === 'reducer' && s.strokeId === session.strokeId)) {
              engine.setReducerOrientation(anchor.firstLeft, anchor.firstTop, stepOrient);
            }
          }
          anchor.reducerOrient = stepOrient;
          lastReducerOrientRef.current = stepOrient;
          propsRef.current.onReducerOrientation(stepOrient);
          walkGridLine(anchor.lastCol, anchor.lastRow, targetCol, targetRow, (col, row) => {
            if (col === anchor.lastCol && row === anchor.lastRow) return;
            const left = col * TILE_SIZE;
            const top = row * TILE_SIZE + phaseY;
            const key = `${left},${top}`;
            if (session.seenKeys.has(key)) return;
            session.seenKeys.add(key);
            targetQueue.push({
              kind: 'reducer',
              left,
              top,
              width: propsRef.current.reducerWidth,
              orient: stepOrient,
              strokeId: session.strokeId,
              rgb: [114, 168, 198],
              actionId: session.actionId,
            });
          });
          anchor.lastCol = targetCol;
          anchor.lastRow = targetRow;
        }
      } else if (activeTool === 'conveyor' && session.tileAnchor) {
        const anchor = session.tileAnchor;
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const filterMats = propsRef.current.filterElements.map(filterElementToMat);
        const syncConveyorDir = (nextDir: -1 | 1) => {
          for (const s of session.steps) {
            if (s.kind === 'conveyor' && s.strokeId === session.strokeId) s.dir = nextDir;
          }
          for (const s of buildQueueRef.current) {
            if (s.kind === 'conveyor' && s.strokeId === session.strokeId) s.dir = nextDir;
          }
          for (const w of waitingTilesRef.current.values()) {
            if (w.kind === 'conveyor' && w.strokeId === session.strokeId) w.dir = nextDir;
          }
        };
        const dx = clampedX - anchor.anchorX;
        if (!anchor.dirLocked && Math.abs(dx) >= 2) {
          const nextDir: -1 | 1 = dx >= 0 ? 1 : -1;
          anchor.dir = nextDir;
          anchor.dirLocked = true;
          lastConveyorDirRef.current = nextDir;
          syncConveyorDir(nextDir);
          if (filterMats.length > 0) {
            engine.setFilterDir(anchor.firstLeft, anchor.firstTop, nextDir);
          } else {
            engine.setConveyorDir(anchor.firstLeft, anchor.firstTop, nextDir);
          }
        }
        const targetCol = Math.floor(clampedX / TILE_SIZE);
        const targetRow = Math.floor((clampedY - phaseY) / TILE_SIZE);
        if (targetCol !== anchor.lastCol || targetRow !== anchor.lastRow) {
          if (targetCol !== anchor.lastCol) {
            const dragDir: -1 | 1 = targetCol > anchor.lastCol ? 1 : -1;
            anchor.dir = dragDir;
            anchor.dirLocked = true;
            lastConveyorDirRef.current = dragDir;
            syncConveyorDir(dragDir);
            if (targetRow === Math.floor((anchor.firstTop - phaseY) / TILE_SIZE)) {
              if (filterMats.length > 0) {
                engine.setFilterDir(anchor.lastCol * TILE_SIZE, anchor.lastRow * TILE_SIZE + phaseY, dragDir);
              } else {
                engine.setConveyorDir(anchor.lastCol * TILE_SIZE, anchor.lastRow * TILE_SIZE + phaseY, dragDir);
              }
            }
          }
          walkGridLine(anchor.lastCol, anchor.lastRow, targetCol, targetRow, (col, row) => {
            if (col === anchor.lastCol && row === anchor.lastRow) return;
            const left = col * TILE_SIZE;
            const top = row * TILE_SIZE + phaseY;
            const key = `${left},${top}`;
            if (session.seenKeys.has(key)) return;
            session.seenKeys.add(key);
            targetQueue.push({
              kind: 'conveyor',
              left,
              top,
              dir: anchor.dir,
              filterMats,
              strokeId: session.strokeId,
              rgb: filterMats.length > 0 ? MAT_PREVIEW_RGB[filterMats[0]] : [156, 162, 172],
              actionId: session.actionId,
            });
          });
          anchor.lastCol = targetCol;
          anchor.lastRow = targetRow;
        }
      } else if ((activeTool === 'hopper' || activeTool === 'sieve') && session.tileAnchor) {
        const anchor = session.tileAnchor;
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const mode: HopperMode = activeTool === 'sieve' ? 'sieve' : propsRef.current.hopperMode;
        const rgb: readonly [number, number, number] =
          mode === 'sieve' ? [244, 194, 176] : mode === 'liquid' ? [77, 163, 255] : mode === 'gas' ? [159, 214, 42] : [181, 188, 198];
        const targetCol = Math.floor(clampedX / TILE_SIZE);
        const targetRow = Math.floor((clampedY - phaseY) / TILE_SIZE);
        while (anchor.lastCol !== targetCol || anchor.lastRow !== targetRow) {
          const dc = targetCol - anchor.lastCol;
          const dr = targetRow - anchor.lastRow;
          const horizontal = Math.abs(dc) >= Math.abs(dr);
          const col = anchor.lastCol + (horizontal ? Math.sign(dc) : 0);
          const row = anchor.lastRow + (horizontal ? 0 : Math.sign(dr));
          const dir: HopperDirection = horizontal ? (dc > 0 ? 'right' : 'left') : dr > 0 ? 'down' : 'up';
          if (mode !== 'sieve') {
            lastHopperDirRef.current = dir;
            propsRef.current.onHopperDirection(dir);
          }
          const prevLeft = anchor.lastCol * TILE_SIZE;
          const prevTop = anchor.lastRow * TILE_SIZE + phaseY;
          const left = col * TILE_SIZE;
          const top = row * TILE_SIZE + phaseY;
          targetQueue.push({ kind: 'hopper', left, top, prevLeft, prevTop, dir, mode, rgb, actionId: session.actionId });
          anchor.lastCol = col;
          anchor.lastRow = row;
        }
      } else if (activeTool === 'forge' && session.tileAnchor) {
        // Arrastrar desde la forja recién puesta orienta su salida
        const { firstLeft, firstTop } = session.tileAnchor;
        const fx = gx - (firstLeft + TILE_SIZE / 2);
        const fy = gy - (firstTop + TILE_SIZE / 2);
        if (Math.max(Math.abs(fx), Math.abs(fy)) >= TILE_SIZE) {
          const dir: HopperDirection = Math.abs(fx) >= Math.abs(fy) ? (fx > 0 ? 'right' : 'left') : fy > 0 ? 'down' : 'up';
          lastForgeDirRef.current = dir;
          engine.setForgeDir(firstLeft, firstTop, dir);
        }
      } else if (activeTool === 'emitter' && session.tileAnchor) {
        const anchor = session.tileAnchor;
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const element = propsRef.current.emitterElement;
        const mat = element === null ? null : filterElementToMat(element);
        const targetCol = Math.floor(clampedX / TILE_SIZE);
        const targetRow = Math.floor((clampedY - phaseY) / TILE_SIZE);
        if (targetCol !== anchor.lastCol || targetRow !== anchor.lastRow) {
          walkGridLine(anchor.lastCol, anchor.lastRow, targetCol, targetRow, (col, row) => {
            const left = col * TILE_SIZE;
            const top = row * TILE_SIZE + phaseY;
            const key = `${left},${top}`;
            if (session.seenKeys.has(key)) return;
            session.seenKeys.add(key);
            targetQueue.push({
              kind: 'hole',
              left,
              top,
              mat,
              rgb: mat === null ? [242, 242, 240] : MAT_PREVIEW_RGB[mat],
              actionId: session.actionId,
            });
          });
          anchor.lastCol = targetCol;
          anchor.lastRow = targetRow;
        }
      } else if (activeTool === 'sign') {
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const targetCol = Math.floor(clampedX / TILE_SIZE);
        const targetRow = Math.floor((clampedY - phaseY) / TILE_SIZE);
        if (targetCol !== session.lastStampX || targetRow !== session.lastStampY) {
          walkGridLine(session.lastStampX, session.lastStampY, targetCol, targetRow, (col, row) => {
            const left = col * TILE_SIZE;
            const top = row * TILE_SIZE + phaseY;
            const key = `${left},${top}`;
            if (session.seenKeys.has(key)) return;
            session.seenKeys.add(key);
            targetQueue.push({
              kind: 'sign',
              left,
              top,
              rgb: [147, 51, 234],
              actionId: session.actionId,
            });
          });
          session.lastStampX = targetCol;
          session.lastStampY = targetRow;
        }
      }
    };

    const snapTileOrigin = (gx: number, gy: number) => SandEngine.getTileOrigin(gx, gy, engine.height);

    const clampSelectorDest = (left: number, top: number, wTiles: number, hTiles: number) => {
      const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
      const maxLeft = Math.max(0, Math.floor((engine.width - wTiles) / TILE_SIZE) * TILE_SIZE);
      const minTop = phaseY;
      const maxTop = Math.max(minTop, engine.height - hTiles);
      const snappedLeft = Math.round(left / TILE_SIZE) * TILE_SIZE;
      const snappedTop = Math.round((top - phaseY) / TILE_SIZE) * TILE_SIZE + phaseY;
      return {
        left: Math.max(0, Math.min(maxLeft, snappedLeft)),
        top: Math.max(minTop, Math.min(maxTop, snappedTop)),
      };
    };

    const captureBlocksInRect = (rect: SelectorRect): CapturedStaticBlock[] => {
      const blocks: CapturedStaticBlock[] = [];
      const seenForges = new Set<string>();
      for (let ty = rect.top; ty <= rect.bottom; ty += TILE_SIZE) {
        for (let tx = rect.left; tx <= rect.right; tx += TILE_SIZE) {
          const snap = engine.getFixedTileSnapshot(tx, ty);
          if (snap.kind === 'empty') continue;
          if (snap.kind === 'forge') {
            const fKey = `${snap.tx},${snap.ty}`;
            if (seenForges.has(fKey)) continue;
            seenForges.add(fKey);
            blocks.push({
              relX: snap.tx - rect.left,
              relY: snap.ty - rect.top,
              snapshot: { ...snap, isOrigin: true },
              rgb: snapshotPreviewRgb(snap),
            });
            continue;
          }
          blocks.push({
            relX: tx - rect.left,
            relY: ty - rect.top,
            snapshot: snap,
            rgb: snapshotPreviewRgb(snap),
          });
        }
      }
      return blocks;
    };

    const recordUndoTile = (action: UndoAction, tx: number, ty: number) => {
      const key = `${tx},${ty}`;
      if (action.tiles.has(key)) return;
      if (tx < 0 || tx >= engine.width || ty < 0 || ty >= engine.height) return;
      action.tiles.set(key, { key, tx, ty, before: engine.getFixedTileSnapshot(tx, ty) });
    };

    const recordUndoForgeFootprint = (action: UndoAction, tx: number, ty: number) => {
      recordUndoTile(action, tx, ty);
      recordUndoTile(action, tx + TILE_SIZE, ty);
      recordUndoTile(action, tx, ty - TILE_SIZE);
      recordUndoTile(action, tx + TILE_SIZE, ty - TILE_SIZE);
    };

    const deleteSelectorSelection = () => {
      const sel = selectorRef.current;
      if (!sel.selection) {
        sel.popupPos = null;
        syncSelectorUi();
        return;
      }
      const rect = sel.selection;
      const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
      const detachedForges: Array<{ tx: number; ty: number }> = [];

      for (let ty = rect.top; ty <= rect.bottom; ty += TILE_SIZE) {
        for (let tx = rect.left; tx <= rect.right; tx += TILE_SIZE) {
          const snap = engine.getFixedTileSnapshot(tx, ty);
          if (snap.kind === 'forge') {
            recordUndoForgeFootprint(action, snap.tx, snap.ty);
            if (!detachedForges.some((f) => f.tx === snap.tx && f.ty === snap.ty)) {
              detachedForges.push({ tx: snap.tx, ty: snap.ty });
            }
          } else if (snap.kind !== 'empty') {
            recordUndoTile(action, tx, ty);
          }
        }
      }

      for (const f of detachedForges) {
        const forge = engine.detachForgeAt(f.tx, f.ty);
        if (forge) engine.spillForge(forge);
      }

      const detachedChests: Array<{ tx: number; ty: number }> = [];
      for (let ty = rect.top; ty <= rect.bottom; ty += TILE_SIZE) {
        for (let tx = rect.left; tx <= rect.right; tx += TILE_SIZE) {
          const chest = engine.chestAt(tx, ty);
          if (chest && !detachedChests.some((c) => c.tx === chest.tx && c.ty === chest.ty)) {
            detachedChests.push({ tx: chest.tx, ty: chest.ty });
          }
        }
      }
      for (const c of detachedChests) {
        engine.detachChestAt(c.tx, c.ty, true);
      }

      for (let ty = rect.top; ty <= rect.bottom; ty += TILE_SIZE) {
        for (let tx = rect.left; tx <= rect.right; tx += TILE_SIZE) {
          const key = `${tx},${ty}`;
          waitingTilesRef.current.delete(key);
          buildQueueRef.current = buildQueueRef.current.filter(
            (st) => st.kind === 'element' || `${st.left},${st.top}` !== key
          );
          engine.clearFixedTilePreserveElements(tx, ty);
        }
      }

      if (action.tiles.size > 0) {
        pushUndoAction(action);
      }
      sel.selection = null;
      sel.captured = [];
      sel.popupPos = null;
      sel.awaitingClick = null;
      sel.pending = null;
      syncSelectorUi();
      syncCursor();
      propsRef.current.onStats(engine.getStats());
    };

    const commitSelectorPending = () => {
      const sel = selectorRef.current;
      const pend = sel.pending;
      if (!pend) return;

      const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
      const { mode, sourceRect, sourceBlocks, destLeft, destTop, wTiles, hTiles } = pend;

      // Record undo snapshots for all affected source tiles (on move) and destination tiles
      if (mode === 'move') {
        for (const blk of sourceBlocks) {
          if (blk.snapshot.kind === 'forge') {
            recordUndoForgeFootprint(action, blk.snapshot.tx, blk.snapshot.ty);
          } else {
            recordUndoTile(action, blk.snapshot.tx, blk.snapshot.ty);
          }
        }
      }
      for (const blk of sourceBlocks) {
        const dtx = destLeft + blk.relX;
        const dty = destTop + blk.relY;
        if (blk.snapshot.kind === 'forge') {
          recordUndoForgeFootprint(action, dtx, dty);
        } else {
          recordUndoTile(action, dtx, dty);
        }
      }

      // If moving, clear source tiles first (detach forges without spilling so molten count moves intact)
      if (mode === 'move') {
        for (const blk of sourceBlocks) {
          if (blk.snapshot.kind === 'forge') {
            engine.detachForgeAt(blk.snapshot.tx, blk.snapshot.ty);
          }
        }
        for (let ty = sourceRect.top; ty <= sourceRect.bottom; ty += TILE_SIZE) {
          for (let tx = sourceRect.left; tx <= sourceRect.right; tx += TILE_SIZE) {
            const key = `${tx},${ty}`;
            waitingTilesRef.current.delete(key);
            engine.clearFixedTilePreserveElements(tx, ty);
          }
        }
      }

      // Map original portal coords -> destination coords so copied/moved pairs stay linked
      const portalDestMap = new Map<string, { tx: number; ty: number }>();
      for (const blk of sourceBlocks) {
        if (blk.snapshot.kind === 'portal') {
          portalDestMap.set(`${blk.snapshot.tx},${blk.snapshot.ty}`, {
            tx: destLeft + blk.relX,
            ty: destTop + blk.relY,
          });
        }
      }

      const handledPortals = new Set<string>();
      const nextCaptured: CapturedStaticBlock[] = [];

      // Clear any waiting tiles overlapped by destination blocks
      for (const blk of sourceBlocks) {
        const dtx = destLeft + blk.relX;
        const dty = destTop + blk.relY;
        const dKey = `${dtx},${dty}`;
        if (blk.snapshot.kind === 'forge') {
          const forgeOk =
            dtx >= 0 && dtx + TILE_SIZE * 2 <= engine.width && dty - TILE_SIZE >= 0 && dty + TILE_SIZE <= engine.height;
          if (!forgeOk) continue;
          const nextSnap: FixedTileSnapshot = {
            ...blk.snapshot,
            tx: dtx,
            ty: dty,
            isOrigin: true,
          };
          waitingTilesRef.current.delete(dKey);
          if (engine.hasLooseParticlesInForge(dtx, dty)) {
            waitingTilesRef.current.set(dKey, {
              kind: 'snapshot',
              left: dtx,
              top: dty,
              snapshot: nextSnap,
              rgb: blk.rgb,
              actionId: action.id,
            });
          } else {
            engine.restoreFixedTileSnapshot(nextSnap);
          }
          nextCaptured.push({ relX: blk.relX, relY: blk.relY, snapshot: nextSnap, rgb: blk.rgb });
          continue;
        }

        if (dtx < 0 || dtx >= engine.width || dty < 0 || dty >= engine.height) continue;

        if (blk.snapshot.kind === 'portal') {
          const origKey = `${blk.snapshot.tx},${blk.snapshot.ty}`;
          if (handledPortals.has(origKey)) continue;
          const origPartner = blk.snapshot.partner;
          const partnerKey = origPartner ? `${origPartner.tx},${origPartner.ty}` : null;
          const partnerDest = partnerKey ? portalDestMap.get(partnerKey) : undefined;
          const destPos = { tx: dtx, ty: dty };

          if (partnerDest && partnerKey) {
            handledPortals.add(origKey);
            handledPortals.add(partnerKey);
            const partnerBlk = sourceBlocks.find(
              (b) => b.snapshot.kind === 'portal' && b.snapshot.tx === origPartner!.tx && b.snapshot.ty === origPartner!.ty
            );
            const aPos = blk.snapshot.side === 'a' ? destPos : partnerDest;
            const bPos = blk.snapshot.side === 'b' ? destPos : partnerDest;
            const aBlocked = engine.hasLooseParticlesInTile(aPos.tx, aPos.ty);
            const bBlocked = engine.hasLooseParticlesInTile(bPos.tx, bPos.ty);
            if (!aBlocked && !bBlocked) {
              engine.placePortalPairExact(aPos, bPos);
            } else {
              const aSnap: FixedTileSnapshot = { kind: 'portal', tx: aPos.tx, ty: aPos.ty, side: 'a', partner: bPos };
              const bSnap: FixedTileSnapshot = { kind: 'portal', tx: bPos.tx, ty: bPos.ty, side: 'b', partner: aPos };
              if (aBlocked) {
                waitingTilesRef.current.set(`${aPos.tx},${aPos.ty}`, {
                  kind: 'snapshot',
                  left: aPos.tx,
                  top: aPos.ty,
                  snapshot: aSnap,
                  rgb: snapshotPreviewRgb(aSnap),
                  actionId: action.id,
                });
              } else {
                engine.restoreFixedTileSnapshot(aSnap);
              }
              if (bBlocked) {
                waitingTilesRef.current.set(`${bPos.tx},${bPos.ty}`, {
                  kind: 'snapshot',
                  left: bPos.tx,
                  top: bPos.ty,
                  snapshot: bSnap,
                  rgb: snapshotPreviewRgb(bSnap),
                  actionId: action.id,
                });
              } else {
                engine.restoreFixedTileSnapshot(bSnap);
              }
            }
            nextCaptured.push({
              relX: blk.relX,
              relY: blk.relY,
              snapshot: { kind: 'portal', tx: destPos.tx, ty: destPos.ty, side: blk.snapshot.side, partner: partnerDest },
              rgb: blk.rgb,
            });
            if (partnerBlk && partnerBlk.snapshot.kind === 'portal') {
              nextCaptured.push({
                relX: partnerBlk.relX,
                relY: partnerBlk.relY,
                snapshot: { kind: 'portal', tx: partnerDest.tx, ty: partnerDest.ty, side: partnerBlk.snapshot.side, partner: destPos },
                rgb: partnerBlk.rgb,
              });
            }
            continue;
          }

          // Unpaired portal: copy creates independent half-pair; move keeps link to outside partner if any
          const nextPartner = mode === 'move' ? origPartner : null;
          const nextSnap: FixedTileSnapshot = {
            kind: 'portal',
            tx: dtx,
            ty: dty,
            side: blk.snapshot.side,
            partner: nextPartner,
          };
          waitingTilesRef.current.delete(dKey);
          if (engine.hasLooseParticlesInTile(dtx, dty)) {
            waitingTilesRef.current.set(dKey, {
              kind: 'snapshot',
              left: dtx,
              top: dty,
              snapshot: nextSnap,
              rgb: blk.rgb,
              actionId: action.id,
            });
          } else if (mode === 'copy') {
            engine.placePortalPairExact(
              blk.snapshot.side === 'a' ? destPos : null,
              blk.snapshot.side === 'b' ? destPos : null
            );
          } else {
            engine.restoreFixedTileSnapshot(nextSnap);
          }
          nextCaptured.push({ relX: blk.relX, relY: blk.relY, snapshot: nextSnap, rgb: blk.rgb });
          continue;
        }

        const nextSnap: FixedTileSnapshot = { ...blk.snapshot, tx: dtx, ty: dty };
        waitingTilesRef.current.delete(dKey);
        const isTransparentTile = nextSnap.kind === 'hopper' || nextSnap.kind === 'sign';
        if (!isTransparentTile && engine.hasLooseParticlesInTile(dtx, dty)) {
          waitingTilesRef.current.set(dKey, {
            kind: 'snapshot',
            left: dtx,
            top: dty,
            snapshot: nextSnap,
            rgb: blk.rgb,
            actionId: action.id,
          });
        } else if (nextSnap.kind === 'sign') {
          engine.placeSignTile(dtx, dty, nextSnap.text, nextSnap.fontSize);
        } else {
          const oldForge = engine.detachForgeAt(dtx, dty);
          engine.restoreFixedTileSnapshot(nextSnap);
          if (oldForge) engine.spillForge(oldForge);
        }
        nextCaptured.push({ relX: blk.relX, relY: blk.relY, snapshot: nextSnap, rgb: blk.rgb });
      }

      if (action.tiles.size > 0) {
        pushUndoAction(action);
      }

      // Move the selection box to the destination
      sel.selection = {
        left: destLeft,
        top: destTop,
        right: destLeft + wTiles - TILE_SIZE,
        bottom: destTop + hTiles - TILE_SIZE,
      };
      sel.captured = nextCaptured;
      sel.pending = null;
      sel.awaitingClick = null;
      sel.popupPos = null;
      syncSelectorUi();
      syncCursor();
      propsRef.current.onStats(engine.getStats());
    };

    selectorActionsRef.current = {
      deleteSelection: deleteSelectorSelection,
      chooseAction: (mode: 'copy' | 'move') => {
        const sel = selectorRef.current;
        if (!sel.selection || sel.captured.length === 0) {
          sel.popupPos = null;
          syncSelectorUi();
          return;
        }
        sel.popupPos = null;
        sel.awaitingClick = mode;
        syncSelectorUi();
        syncCursor();
      },
      cancelAll: () => {
        selectorRef.current = createEmptySelectorState();
        syncSelectorUi();
        syncCursor();
      },
      confirmPending: commitSelectorPending,
      cancelPending: () => {
        const sel = selectorRef.current;
        sel.pending = null;
        syncSelectorUi();
        syncCursor();
      },
    };

    const startSingleDraw = (pointerId: number, clientX: number, clientY: number) => {
      // Láser existente (con su herramienta o sin ninguna): clic lo conmuta, arrastrar lo apunta
      const currentTool = propsRef.current.tool;

      // Herramienta Selector: cuentagotas de bloques estáticos, selección punteada, mover/copiar con confirmación
      if (currentTool === 'selector') {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
        const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
        const p = pointerRef.current;
        p.gridX = clampedX;
        p.gridY = clampedY;
        p.inside = gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
        const sel = selectorRef.current;
        if (sel.popupPos) {
          sel.popupPos = null;
          syncSelectorUi();
        }

        const isInsideBox = (box: SelectorRect | null) =>
          box !== null &&
          clampedX >= box.left &&
          clampedX < box.right + TILE_SIZE &&
          clampedY >= box.top &&
          clampedY < box.bottom + TILE_SIZE;

        try {
          displayCanvas.setPointerCapture(pointerId);
        } catch {
          // Ignore
        }

        if (sel.pending) {
          const pend = sel.pending;
          const pBox: SelectorRect = {
            left: pend.destLeft,
            top: pend.destTop,
            right: pend.destLeft + pend.wTiles - TILE_SIZE,
            bottom: pend.destTop + pend.hTiles - TILE_SIZE,
          };
          if (isInsideBox(pBox)) {
            pend.grabOffsetX = clampedX - pend.destLeft;
            pend.grabOffsetY = clampedY - pend.destTop;
          } else {
            const nextPos = clampSelectorDest(
              clampedX - pend.wTiles * 0.5,
              clampedY - pend.hTiles * 0.5,
              pend.wTiles,
              pend.hTiles
            );
            pend.destLeft = nextPos.left;
            pend.destTop = nextPos.top;
            pend.grabOffsetX = pend.wTiles * 0.5;
            pend.grabOffsetY = pend.hTiles * 0.5;
          }
          pend.dragging = true;
          sel.pointer = {
            pointerId,
            startClientX: clientX,
            startClientY: clientY,
            startGx: clampedX,
            startGy: clampedY,
            moved: true,
            kind: 'drag_pending',
          };
          syncCursor();
          return;
        }

        if (sel.awaitingClick) {
          sel.pointer = {
            pointerId,
            startClientX: clientX,
            startClientY: clientY,
            startGx: clampedX,
            startGy: clampedY,
            moved: false,
            kind: 'awaiting_place',
          };
          return;
        }

        if (sel.selection) {
          sel.pointer = {
            pointerId,
            startClientX: clientX,
            startClientY: clientY,
            startGx: clampedX,
            startGy: clampedY,
            moved: false,
            kind: isInsideBox(sel.selection) ? 'inside_sel' : 'outside_sel',
          };
          return;
        }

        sel.pointer = {
          pointerId,
          startClientX: clientX,
          startClientY: clientY,
          startGx: clampedX,
          startGy: clampedY,
          moved: false,
          kind: 'create_or_pick',
        };
        return;
      }

      if (currentTool === null || currentTool === 'laser') {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const key = engine.laserAt(gx, gy);
        if (key) {
          laserDragRef.current = { pointerId, key, startX: clientX, startY: clientY, moved: false, created: false };
          try {
            displayCanvas.setPointerCapture(pointerId);
          } catch {
            // Ignore
          }
          return;
        }
        if (currentTool === 'laser' && gx >= 0 && gx < engine.width && gy >= 0 && gy < engine.height) {
          const origin = SandEngine.getTileOrigin(gx, gy, engine.height);
          const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
          pushUndoAction(action);
          const placed = commitOrWaitFixedStep({
            kind: 'laser',
            left: origin.left,
            top: origin.top,
            rgb: [235, 96, 96],
            actionId: action.id,
          });
          if (!interactedRef.current) {
            interactedRef.current = true;
            propsRef.current.onFirstInteract();
          }
          pruneEmptyUndoActions();
          propsRef.current.onStats(engine.getStats());
          if (placed) {
            const placedKey = `${origin.left},${origin.top}`;
            laserDragRef.current = { pointerId, key: placedKey, startX: clientX, startY: clientY, moved: false, created: true };
            try {
              displayCanvas.setPointerCapture(pointerId);
            } catch {
              // Ignore
            }
          }
          return;
        }
      }

      if (currentTool === null || currentTool === 'bomb') {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const key = engine.bombAt(gx, gy);
        if (key) {
          engine.triggerBomb(key);
          if (!interactedRef.current) {
            interactedRef.current = true;
            propsRef.current.onFirstInteract();
          }
          return;
        }
        if (currentTool === 'bomb' && gx >= 0 && gx < engine.width && gy >= 0 && gy < engine.height) {
          const origin = SandEngine.getTileOrigin(gx, gy, engine.height);
          const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
          pushUndoAction(action);
          commitOrWaitFixedStep({
            kind: 'bomb',
            left: origin.left,
            top: origin.top,
            rgb: [235, 118, 56],
            actionId: action.id,
          });
          if (!interactedRef.current) {
            interactedRef.current = true;
            propsRef.current.onFirstInteract();
          }
          pruneEmptyUndoActions();
          propsRef.current.onStats(engine.getStats());
          return;
        }
      }

      if (currentTool === null || currentTool === 'chest' || currentTool === 'hand') {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const existingChest = engine.chestAtPixel(gx, gy);
        if (existingChest) {
          const key = `${existingChest.tx},${existingChest.ty}`;
          const info = engine.getChestPopupInfo(key);
          if (info) {
            if (!interactedRef.current) {
              interactedRef.current = true;
              propsRef.current.onFirstInteract();
            }
            propsRef.current.onOpenChest?.(info);
            return;
          }
        }
        if (currentTool === 'chest') {
          const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
          const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
          const saved = propsRef.current.selectedSavedChest;
          if (!saved && !canPlaceTool('chest')) return;
          const created = saved
            ? engine.placeSavedChest(clampedX, clampedY, saved)
            : engine.placeChest(clampedX, clampedY);
          if (created) {
            if (!saved) {
              engine.consumeVortexInventory('chest');
            }
            if (saved) {
              propsRef.current.onSavedChestPlaced?.(saved.id);
            }
            if (!interactedRef.current) {
              interactedRef.current = true;
              propsRef.current.onFirstInteract();
            }
            propsRef.current.onStats(engine.getStats());
          }
          return;
        }
      }

      if (currentTool === null || currentTool === 'vortex' || currentTool === 'hand') {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const existingVortex = engine.vortexAtPixel(gx, gy);
        if (currentTool === 'vortex') {
          if (gx < 0 || gx > engine.width || gy < 0 || gy > engine.height) {
            return;
          }
          const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
          const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
          const p = pointerRef.current;
          p.gridX = clampedX;
          p.gridY = clampedY;
          p.inside = true;
          p.active = true;
          p.pointerId = pointerId;
          p.isTouch = touchMapRef.current.size > 0;
          p.activeSince = performance.now();
          p.prevGridX = clampedX;
          p.prevGridY = clampedY;
          p.lastMoveTime = p.activeSince;
          p.vx = 0;
          p.vy = 0;
          p.tileAnchor = null;
          p.buildSession = null;
          p.eraseAction = null;

          if (existingVortex) {
            vortexDragRef.current = {
              pointerId,
              mode: 'move',
              sourceTx: existingVortex.tx,
              sourceTy: existingVortex.ty,
              grabOffsetX: clampedX - existingVortex.tx,
              grabOffsetY: clampedY - existingVortex.ty,
              curLeft: existingVortex.tx,
              curTop: existingVortex.ty,
              deleteTarget: null,
              moved: false,
              startClientX: clientX,
              startClientY: clientY,
              isTouch: p.isTouch,
            };
          } else if (canPlaceTool('vortex')) {
            const origin = engine.vortexOrigin(clampedX, clampedY);
            const exact = engine.getVortexByOrigin(origin.left, origin.top);
            vortexDragRef.current = {
              pointerId,
              mode: 'place',
              sourceTx: origin.left,
              sourceTy: origin.top,
              grabOffsetX: VORTEX_SIZE * 0.5,
              grabOffsetY: VORTEX_SIZE * 0.5,
              curLeft: origin.left,
              curTop: origin.top,
              deleteTarget: exact,
              moved: false,
              startClientX: clientX,
              startClientY: clientY,
              isTouch: p.isTouch,
            };
          } else {
            const origin = engine.vortexOrigin(clampedX, clampedY);
            vortexDragRef.current = {
              pointerId,
              mode: 'delete',
              sourceTx: origin.left,
              sourceTy: origin.top,
              grabOffsetX: VORTEX_SIZE * 0.5,
              grabOffsetY: VORTEX_SIZE * 0.5,
              curLeft: origin.left,
              curTop: origin.top,
              deleteTarget: null,
              moved: false,
              startClientX: clientX,
              startClientY: clientY,
              isTouch: p.isTouch,
            };
          }
          syncCursor();
          try {
            displayCanvas.setPointerCapture(pointerId);
          } catch {
            // Ignore
          }
          return;
        }
        if (existingVortex) {
          const key = `${existingVortex.tx},${existingVortex.ty}`;
          const info = engine.getVortexPopupInfo(key);
          if (info) {
            if (!interactedRef.current) {
              interactedRef.current = true;
              propsRef.current.onFirstInteract();
            }
            propsRef.current.onOpenVortex?.(info);
            return;
          }
        }
      }

      if (currentTool === null || currentTool === 'gate') {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const key = engine.gateAt(gx, gy);
        if (key) {
          const origin = SandEngine.getTileOrigin(gx, gy, engine.height);
          if (currentTool === null) {
            const before = engine.getFixedTileSnapshot(origin.left, origin.top);
            engine.toggleGate(key);
            const after = engine.getFixedTileSnapshot(origin.left, origin.top);
            if (!snapshotsEqual(before, after)) {
              const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
              action.tiles.set(key, { key, tx: origin.left, ty: origin.top, before });
              pushUndoAction(action);
            }
            if (!interactedRef.current) {
              interactedRef.current = true;
              propsRef.current.onFirstInteract();
            }
            propsRef.current.onStats(engine.getStats());
            return;
          }
          gatePressRef.current = {
            pointerId,
            startClientX: clientX,
            startClientY: clientY,
            key,
            tx: origin.left,
            ty: origin.top,
            isTouch: touchMapRef.current.size > 0,
          };
          try {
            displayCanvas.setPointerCapture(pointerId);
          } catch {
            // Ignore
          }
          return;
        }
      }

      if (currentTool === null || currentTool === 'reducer') {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const key = engine.reducerAt(gx, gy);
        if (key) {
          const origin = SandEngine.getTileOrigin(gx, gy, engine.height);
          if (currentTool === null) {
            const before = engine.getFixedTileSnapshot(origin.left, origin.top);
            engine.cycleReducerWidth(key);
            const after = engine.getFixedTileSnapshot(origin.left, origin.top);
            if (!snapshotsEqual(before, after)) {
              const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
              action.tiles.set(key, { key, tx: origin.left, ty: origin.top, before });
              pushUndoAction(action);
            }
            if (!interactedRef.current) {
              interactedRef.current = true;
              propsRef.current.onFirstInteract();
            }
            propsRef.current.onStats(engine.getStats());
            return;
          }
          reducerPressRef.current = {
            pointerId,
            startClientX: clientX,
            startClientY: clientY,
            key,
            tx: origin.left,
            ty: origin.top,
            isTouch: touchMapRef.current.size > 0,
          };
          try {
            displayCanvas.setPointerCapture(pointerId);
          } catch {
            // Ignore
          }
          return;
        }
      }

      // Cartel: clic en existente para editar; arrastrar desde existente o vacío rellena un rectángulo completo
      if (currentTool === 'sign') {
        const { gx, gy } = toGridCoords(clientX, clientY);
        if (gx < 0 || gx > engine.width || gy < 0 || gy > engine.height) {
          return;
        }
        const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
        const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
        const p = pointerRef.current;
        p.gridX = clampedX;
        p.gridY = clampedY;
        p.inside = true;
        const hit = engine.signAt(gx, gy);
        if (hit) {
          signPressRef.current = {
            pointerId,
            startClientX: clientX,
            startClientY: clientY,
            tx: hit.tx,
            ty: hit.ty,
            text: hit.text,
            fontSize: hit.fontSize,
            isTouch: touchMapRef.current.size > 0,
          };
          try {
            displayCanvas.setPointerCapture(pointerId);
          } catch {
            // Ignore
          }
          return;
        }
        if (!canPlaceTool('sign')) return;
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        p.active = true;
        p.pointerId = pointerId;
        p.isTouch = touchMapRef.current.size > 0;
        p.activeSince = performance.now();
        p.prevGridX = clampedX;
        p.prevGridY = clampedY;
        p.lastMoveTime = p.activeSince;
        p.vx = 0;
        p.vy = 0;
        p.tileAnchor = null;
        p.buildSession = null;
        p.eraseAction = null;
        signDragRef.current = {
          pointerId,
          startLeft: origin.left,
          startTop: origin.top,
          curLeft: origin.left,
          curTop: origin.top,
        };
        syncCursor();
        try {
          displayCanvas.setPointerCapture(pointerId);
        } catch {
          // Ignore
        }
        return;
      }

      if (propsRef.current.tool === 'buffer') {
        const { gx, gy } = toGridCoords(clientX, clientY);
        if (gx < 0 || gx > engine.width || gy < 0 || gy > engine.height) {
          return;
        }
        const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
        const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
        const p = pointerRef.current;
        p.gridX = clampedX;
        p.gridY = clampedY;
        p.inside = true;
        p.active = true;
        p.pointerId = pointerId;
        p.isTouch = touchMapRef.current.size > 0;
        p.activeSince = performance.now();
        p.prevGridX = clampedX;
        p.prevGridY = clampedY;
        p.lastMoveTime = p.activeSince;
        p.vx = 0;
        p.vy = 0;
        p.tileAnchor = null;
        p.buildSession = null;
        p.eraseAction = null;

        const hit = engine.getBufferBlockAt(clampedX, clampedY);
        if (hit) {
          bufferDragRef.current = {
            pointerId,
            mode: 'move',
            sourceTx: hit.tx,
            sourceTy: hit.ty,
            grabOffsetX: clampedX - hit.tx,
            grabOffsetY: clampedY - hit.ty,
            curLeft: hit.tx,
            curTop: hit.ty,
            deleteTarget: null,
            moved: false,
            startClientX: clientX,
            startClientY: clientY,
            isTouch: p.isTouch,
          };
        } else if (canPlaceTool('buffer')) {
          const origin = engine.bufferOrigin(clampedX, clampedY);
          const exact = engine.getBufferBlockByOrigin(origin.left, origin.top);
          bufferDragRef.current = {
            pointerId,
            mode: 'place',
            sourceTx: origin.left,
            sourceTy: origin.top,
            grabOffsetX: BUFFER_SIZE * 0.5,
            grabOffsetY: BUFFER_SIZE * 0.5,
            curLeft: origin.left,
            curTop: origin.top,
            deleteTarget: exact,
            moved: false,
            startClientX: clientX,
            startClientY: clientY,
            isTouch: p.isTouch,
          };
        } else {
          const origin = engine.bufferOrigin(clampedX, clampedY);
          bufferDragRef.current = {
            pointerId,
            mode: 'delete',
            sourceTx: origin.left,
            sourceTy: origin.top,
            grabOffsetX: BUFFER_SIZE * 0.5,
            grabOffsetY: BUFFER_SIZE * 0.5,
            curLeft: origin.left,
            curTop: origin.top,
            deleteTarget: null,
            moved: false,
            startClientX: clientX,
            startClientY: clientY,
            isTouch: p.isTouch,
          };
        }
        syncCursor();
        try {
          displayCanvas.setPointerCapture(pointerId);
        } catch {
          // Ignore
        }
        return;
      }

      // When no tool is selected, update hover coords, send slime there if active, and pan if zoomed
      if (propsRef.current.tool === null) {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
        const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
        const p = pointerRef.current;
        p.gridX = clampedX;
        p.gridY = clampedY;
        p.inside = gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
        if (viewRef.current.zoom > 1.01) {
          panDragRef.current = { pointerId, anchorGx: gx, anchorGy: gy };
          syncCursor();
          try {
            displayCanvas.setPointerCapture(pointerId);
          } catch {
            // Ignore
          }
        }
        return;
      }

      const { gx, gy } = toGridCoords(clientX, clientY);
      if (gx < 0 || gx > engine.width || gy < 0 || gy > engine.height) {
        return;
      }

      if (!interactedRef.current) {
        interactedRef.current = true;
        propsRef.current.onFirstInteract();
      }

      const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
      const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
      const now = performance.now();

      if (propsRef.current.slimeActive && (propsRef.current.tool === 'hand' || propsRef.current.tool === 'drill')) {
        engine.startSlimeHold(clampedX, clampedY, propsRef.current.tool === 'drill');
      }

      const p = pointerRef.current;
      p.active = true;
      p.pointerId = pointerId;
      p.isTouch = false;
      p.activeSince = now;
      p.inside = true;
      syncCursor();
      p.gridX = clampedX;
      p.gridY = clampedY;
      p.prevGridX = clampedX;
      p.prevGridY = clampedY;
      p.lastMoveTime = now;
      p.vx = 0;
      p.vy = 0;
      p.tileAnchor = null;
      p.buildSession = null;
      p.eraseAction = null;

      try {
        displayCanvas.setPointerCapture(pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }

      const { tool: activeTool, handSize: hSize, eraserSize: eSize } = propsRef.current;

      if (activeTool !== null && isCopyDragTool(activeTool)) {
        let actionId: number | null = null;
        if (isTileCopyTool(activeTool)) {
          const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
          actionId = action.id;
          pushUndoAction(action);
        }
        const session = createBuildSession(clientX, clientY, activeTool, actionId);
        const initialSteps = session.steps;
        session.steps = [];
        p.buildSession = session;
        enqueueBuildSteps(initialSteps, now, false);
        return;
      }

      if (activeTool === 'portal') {
        p.tileAnchor = null;
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
        pushUndoAction(action);
        const rgb: readonly [number, number, number] = engine.nextPortalIsExit() ? [239, 68, 68] : [59, 130, 246];
        commitOrWaitFixedStep({
          kind: 'portal',
          left: origin.left,
          top: origin.top,
          rgb,
          actionId: action.id,
        });
        pruneEmptyUndoActions();
      } else if (activeTool === 'object') {
        engine.spawnRigidObject(
          clampedX,
          clampedY,
          propsRef.current.objectWidth,
          propsRef.current.objectHeight,
          propsRef.current.objectMetal
        );
        lastObjectSpawnRef.current = { time: now, x: clampedX, y: clampedY };
      } else if (activeTool === 'hand') {
        engine.scoopSquare(clampedX, clampedY, hSize, propsRef.current.handAllowedMats);
      } else if (activeTool === 'eraser') {
        const eraseAction: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
        p.eraseAction = eraseAction;
        const { left, top } = SandEngine.getSquareOrigin(clampedX, clampedY, eSize);
        applyEraseSquareTracked(left, top, eSize, eraseAction);
      }

      propsRef.current.onStats(engine.getStats());
    };

    const continueSingleMove = (pointerId: number, clientX: number, clientY: number) => {
      const sel = selectorRef.current;
      const sp = sel.pointer;
      if (sp && pointerId === sp.pointerId) {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
        const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
        const p = pointerRef.current;
        p.gridX = clampedX;
        p.gridY = clampedY;
        p.inside = gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
        const dist = Math.hypot(clientX - sp.startClientX, clientY - sp.startClientY);

        if (sp.kind === 'drag_pending' && sel.pending) {
          const pend = sel.pending;
          const nextPos = clampSelectorDest(
            clampedX - pend.grabOffsetX,
            clampedY - pend.grabOffsetY,
            pend.wTiles,
            pend.hTiles
          );
          pend.destLeft = nextPos.left;
          pend.destTop = nextPos.top;
          syncCursor();
          return;
        }

        if (sp.kind === 'awaiting_place') {
          if (dist > 6 && viewRef.current.zoom > 1.01) {
            sel.pointer = null;
            panDragRef.current = { pointerId, anchorGx: sp.startGx, anchorGy: sp.startGy };
            syncCursor();
          } else if (dist > 6) {
            sp.moved = true;
          }
          return;
        }

        if (sp.kind === 'create_or_pick') {
          if (!sp.moved && dist > 5) sp.moved = true;
          if (sp.moved) {
            const a = snapTileOrigin(sp.startGx, sp.startGy);
            const b = snapTileOrigin(clampedX, clampedY);
            sel.drawing = {
              startCol: a.left,
              startRow: a.top,
              curCol: b.left,
              curRow: b.top,
            };
          }
          syncCursor();
          return;
        }

        if ((sp.kind === 'inside_sel' || sp.kind === 'outside_sel') && sel.selection) {
          if (!sp.moved && dist > 5) {
            sp.moved = true;
            const sRect = sel.selection;
            const wTiles = sRect.right - sRect.left + TILE_SIZE;
            const hTiles = sRect.bottom - sRect.top + TILE_SIZE;
            if (sel.captured.length === 0) return;
            const isMove = sp.kind === 'inside_sel';
            const grabX = isMove ? sp.startGx - sRect.left : wTiles * 0.5;
            const grabY = isMove ? sp.startGy - sRect.top : hTiles * 0.5;
            const initPos = clampSelectorDest(
              clampedX - grabX,
              clampedY - grabY,
              wTiles,
              hTiles
            );
            sel.pending = {
              mode: isMove ? 'move' : 'copy',
              sourceRect: { ...sRect },
              sourceBlocks: sel.captured,
              destLeft: initPos.left,
              destTop: initPos.top,
              wTiles,
              hTiles,
              dragging: true,
              grabOffsetX: grabX,
              grabOffsetY: grabY,
            };
            sp.kind = 'drag_pending';
            syncSelectorUi();
          }
          syncCursor();
          return;
        }
        return;
      }

      const aim = laserDragRef.current;
      if (aim && pointerId === aim.pointerId) {
        if (Math.hypot(clientX - aim.startX, clientY - aim.startY) > 8) aim.moved = true;
        if (aim.moved) {
          const { gx, gy } = toGridCoords(clientX, clientY);
          engine.aimLaser(aim.key, gx + 0.5, gy + 0.5);
        }
        return;
      }

      const spSign = signPressRef.current;
      if (spSign && pointerId === spSign.pointerId) {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
        const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
        const p = pointerRef.current;
        p.gridX = clampedX;
        p.gridY = clampedY;
        p.inside = gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
        if (Math.hypot(clientX - spSign.startClientX, clientY - spSign.startClientY) > 5) {
          signPressRef.current = null;
          if (!interactedRef.current) {
            interactedRef.current = true;
            propsRef.current.onFirstInteract();
          }
          const now = performance.now();
          p.active = true;
          p.pointerId = pointerId;
          p.isTouch = spSign.isTouch;
          p.activeSince = now;
          p.prevGridX = clampedX;
          p.prevGridY = clampedY;
          p.lastMoveTime = now;
          p.vx = 0;
          p.vy = 0;
          p.tileAnchor = null;
          p.buildSession = null;
          p.eraseAction = null;
          const curOrigin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
          signDragRef.current = {
            pointerId,
            startLeft: spSign.tx,
            startTop: spSign.ty,
            curLeft: curOrigin.left,
            curTop: curOrigin.top,
          };
          syncCursor();
        }
        return;
      }

      const gpGate = gatePressRef.current;
      if (gpGate && pointerId === gpGate.pointerId) {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
        const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
        const p = pointerRef.current;
        p.gridX = clampedX;
        p.gridY = clampedY;
        p.inside = gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
        if (Math.hypot(clientX - gpGate.startClientX, clientY - gpGate.startClientY) > 5) {
          gatePressRef.current = null;
          if (!interactedRef.current) {
            interactedRef.current = true;
            propsRef.current.onFirstInteract();
          }
          const now = performance.now();
          p.active = true;
          p.pointerId = pointerId;
          p.isTouch = gpGate.isTouch;
          p.activeSince = now;
          p.prevGridX = clampedX;
          p.prevGridY = clampedY;
          p.lastMoveTime = now;
          p.vx = 0;
          p.vy = 0;
          p.tileAnchor = null;
          p.eraseAction = null;
          const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
          pushUndoAction(action);
          const session = createBuildSession(gpGate.startClientX, gpGate.startClientY, 'gate', action.id);
          session.steps = [];
          p.buildSession = session;
          const added: BuildStepPayload[] = [];
          appendBuildMove(session, clientX, clientY, added);
          enqueueBuildSteps(added, now, gpGate.isTouch);
          syncCursor();
        }
        return;
      }

      const rpReducer = reducerPressRef.current;
      if (rpReducer && pointerId === rpReducer.pointerId) {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
        const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
        const p = pointerRef.current;
        p.gridX = clampedX;
        p.gridY = clampedY;
        p.inside = gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
        if (Math.hypot(clientX - rpReducer.startClientX, clientY - rpReducer.startClientY) > 5) {
          reducerPressRef.current = null;
          if (!interactedRef.current) {
            interactedRef.current = true;
            propsRef.current.onFirstInteract();
          }
          const now = performance.now();
          p.active = true;
          p.pointerId = pointerId;
          p.isTouch = rpReducer.isTouch;
          p.activeSince = now;
          p.prevGridX = clampedX;
          p.prevGridY = clampedY;
          p.lastMoveTime = now;
          p.vx = 0;
          p.vy = 0;
          p.tileAnchor = null;
          p.eraseAction = null;
          const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
          pushUndoAction(action);
          const session = createBuildSession(rpReducer.startClientX, rpReducer.startClientY, 'reducer', action.id);
          session.steps = [];
          p.buildSession = session;
          const added: BuildStepPayload[] = [];
          appendBuildMove(session, clientX, clientY, added);
          enqueueBuildSteps(added, now, rpReducer.isTouch);
          syncCursor();
        }
        return;
      }

      const sdSign = signDragRef.current;
      if (sdSign && pointerId === sdSign.pointerId) {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
        const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
        const p = pointerRef.current;
        p.gridX = clampedX;
        p.gridY = clampedY;
        p.inside = gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
        const curOrigin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        sdSign.curLeft = curOrigin.left;
        sdSign.curTop = curOrigin.top;
        syncCursor();
        return;
      }

      const bdBuf = bufferDragRef.current;
      if (bdBuf && pointerId === bdBuf.pointerId) {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
        const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
        const p = pointerRef.current;
        p.gridX = clampedX;
        p.gridY = clampedY;
        p.inside = gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
        if (Math.hypot(clientX - bdBuf.startClientX, clientY - bdBuf.startClientY) > 4) {
          bdBuf.moved = true;
        }
        if (bdBuf.mode === 'move') {
          const origin = engine.bufferOrigin(
            clampedX - bdBuf.grabOffsetX + TILE_SIZE * 0.5,
            clampedY - bdBuf.grabOffsetY + TILE_SIZE * 0.5
          );
          bdBuf.curLeft = origin.left;
          bdBuf.curTop = origin.top;
          bdBuf.deleteTarget = null;
        } else if (bdBuf.mode === 'place') {
          const origin = engine.bufferOrigin(clampedX, clampedY);
          bdBuf.curLeft = origin.left;
          bdBuf.curTop = origin.top;
          bdBuf.deleteTarget = engine.getBufferBlockByOrigin(origin.left, origin.top);
        } else {
          const over = engine.getBufferBlockAt(clampedX, clampedY);
          if (over) {
            bdBuf.deleteTarget = over;
            bdBuf.curLeft = over.tx;
            bdBuf.curTop = over.ty;
          } else {
            const origin = engine.bufferOrigin(clampedX, clampedY);
            bdBuf.deleteTarget = null;
            bdBuf.curLeft = origin.left;
            bdBuf.curTop = origin.top;
          }
        }
        syncCursor();
        return;
      }

      const vdVor = vortexDragRef.current;
      if (vdVor && pointerId === vdVor.pointerId) {
        const { gx, gy } = toGridCoords(clientX, clientY);
        const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
        const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
        const p = pointerRef.current;
        p.gridX = clampedX;
        p.gridY = clampedY;
        p.inside = gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
        if (Math.hypot(clientX - vdVor.startClientX, clientY - vdVor.startClientY) > 5) {
          vdVor.moved = true;
        }
        if (vdVor.mode === 'move') {
          if (vdVor.moved) {
            const origin = engine.vortexOrigin(
              clampedX - vdVor.grabOffsetX + TILE_SIZE * 0.5,
              clampedY - vdVor.grabOffsetY + TILE_SIZE * 0.5
            );
            vdVor.curLeft = origin.left;
            vdVor.curTop = origin.top;
          }
          vdVor.deleteTarget = null;
        } else if (vdVor.mode === 'place') {
          const origin = engine.vortexOrigin(clampedX, clampedY);
          vdVor.curLeft = origin.left;
          vdVor.curTop = origin.top;
          vdVor.deleteTarget = engine.getVortexByOrigin(origin.left, origin.top);
        } else {
          const over = engine.vortexAtPixel(clampedX, clampedY);
          if (over) {
            vdVor.deleteTarget = over;
            vdVor.curLeft = over.tx;
            vdVor.curTop = over.ty;
          } else {
            const origin = engine.vortexOrigin(clampedX, clampedY);
            vdVor.deleteTarget = null;
            vdVor.curLeft = origin.left;
            vdVor.curTop = origin.top;
          }
        }
        syncCursor();
        return;
      }

      if (panDragRef.current && pointerId === panDragRef.current.pointerId) {
        const pd = panDragRef.current;
        applyZoomAt(viewRef.current.zoom, clientX, clientY, pd.anchorGx, pd.anchorGy);
        return;
      }

      if (pinchRef.current) return;

      const p = pointerRef.current;
      if (p.active && p.pointerId !== null && pointerId !== p.pointerId) return;

      const { gx, gy } = toGridCoords(clientX, clientY);
      const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
      const clampedY = Math.max(0, Math.min(engine.height - 1, gy));
      const now = performance.now();
      const dtSec = Math.max(0.008, (now - p.lastMoveTime) / 1000);

      if (p.gridX !== null && p.gridY !== null) {
        const instVx = (clampedX - p.gridX) / dtSec;
        const instVy = (clampedY - p.gridY) / dtSec;
        p.vx = p.vx * 0.45 + Math.max(-180, Math.min(180, instVx)) * 0.55;
        p.vy = p.vy * 0.45 + Math.max(-180, Math.min(180, instVy)) * 0.55;
      }

      const rect = displayCanvas.getBoundingClientRect();
      const inRect =
        clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
      p.prevGridX = p.gridX ?? clampedX;
      p.prevGridY = p.gridY ?? clampedY;
      p.gridX = clampedX;
      p.gridY = clampedY;
      p.lastMoveTime = now;
      p.inside = inRect && gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
      syncCursor();

      if (!p.active) return;

      if (propsRef.current.slimeActive && (propsRef.current.tool === 'hand' || propsRef.current.tool === 'drill')) {
        engine.updateSlimeHold(clampedX, clampedY, propsRef.current.tool === 'drill');
      }

      if (p.buildSession) {
        const added: BuildStepPayload[] = [];
        appendBuildMove(p.buildSession, clientX, clientY, added);
        enqueueBuildSteps(added, now, p.isTouch);
        return;
      }

      const { tool: activeTool, handSize: hSize, eraserSize: eSize } = propsRef.current;

      if (activeTool === 'hand') {
        engine.scoopLine(p.prevGridX, p.prevGridY, clampedX, clampedY, hSize, propsRef.current.handAllowedMats);
      } else if (activeTool === 'eraser') {
        applyEraseLineTracked(p.prevGridX, p.prevGridY, clampedX, clampedY, eSize, p.eraseAction);
      }
    };

    const commitPendingTouch = (fromRelease: boolean) => {
      const pt = pendingTouchRef.current;
      if (!pt) return;
      window.clearTimeout(pt.timerId);
      pendingTouchRef.current = null;

      if (pt.session) {
        const now = performance.now();
        if (!interactedRef.current) {
          interactedRef.current = true;
          propsRef.current.onFirstInteract();
        }
        let actionId: number | null = null;
        if (isTileCopyTool(pt.session.tool)) {
          const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
          actionId = action.id;
          pt.session.actionId = actionId;
          for (const st of pt.session.steps) {
            if (st.kind !== 'element') st.actionId = actionId;
          }
          pushUndoAction(action);
        }

        const steps = pt.session.steps;
        pt.session.steps = [];

        if (fromRelease && steps.length <= 1) {
          // Toque breve sin arrastre: crea el objeto (o contorno si hay partículas) de inmediato
          for (const s of steps) commitBuildStep(s);
          pruneEmptyUndoActions();
          propsRef.current.onStats(engine.getStats());
          return;
        }

        enqueueBuildSteps(steps, now, true);
        if (!fromRelease) {
          const { gx, gy } = toGridCoords(
            pt.moves.length > 0 ? pt.moves[pt.moves.length - 1].clientX : pt.startClientX,
            pt.moves.length > 0 ? pt.moves[pt.moves.length - 1].clientY : pt.startClientY
          );
          const p = pointerRef.current;
          p.active = true;
          p.pointerId = pt.pointerId;
          p.isTouch = true;
          p.activeSince = now;
          p.inside = true;
          p.gridX = Math.max(0, Math.min(engine.width - 1, gx));
          p.gridY = Math.max(0, Math.min(engine.height - 1, gy));
          p.prevGridX = p.gridX;
          p.prevGridY = p.gridY;
          p.lastMoveTime = now;
          p.vx = 0;
          p.vy = 0;
          p.tileAnchor = null;
          p.buildSession = pt.session;
          p.eraseAction = null;
          try {
            displayCanvas.setPointerCapture(pt.pointerId);
          } catch {
            // Ignore
          }
        }
        return;
      }

      startSingleDraw(pt.pointerId, pt.startClientX, pt.startClientY);
      for (const mv of pt.moves) {
        continueSingleMove(pt.pointerId, mv.clientX, mv.clientY);
      }
    };

    const enterTwoFingerPanZoom = (pts: Array<{ clientX: number; clientY: number }>) => {
      clearPendingTouch();
      cancelActiveDraw();
      laserDragRef.current = null;
      signPressRef.current = null;
      signDragRef.current = null;
      bufferDragRef.current = null;
      vortexDragRef.current = null;
      gatePressRef.current = null;
      reducerPressRef.current = null;
      if (panDragRef.current) {
        try {
          displayCanvas.releasePointerCapture(panDragRef.current.pointerId);
        } catch {
          // Ignore
        }
        panDragRef.current = null;
        syncCursor();
      }
      const midX = (pts[0].clientX + pts[1].clientX) / 2;
      const midY = (pts[0].clientY + pts[1].clientY) / 2;
      const dist = Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY);
      const { gx, gy } = toGridCoords(midX, midY);
      pinchRef.current = {
        startDist: Math.max(10, dist),
        startZoom: viewRef.current.zoom,
        anchorGx: gx,
        anchorGy: gy,
      };
    };

    const handlePointerDown = (e: PointerEvent) => {
      // Con el slime en modo diseño (switch apagado), permitir arrastrarlo para ubicarlo en el escenario
      if (!propsRef.current.slimeActive) {
        const { gx, gy } = toGridCoords(e.clientX, e.clientY);
        const pad = e.pointerType === 'touch' ? 4.5 : 2.5;
        if (engine.isPointOnSlime(gx, gy, pad)) {
          e.preventDefault();
          clearPendingTouch();
          slimeDragRef.current = { pointerId: e.pointerId };
          engine.setSlimeDragging(true);
          try {
            displayCanvas.setPointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
          return;
        }
      }

      if (e.pointerType === 'touch') {
        e.preventDefault();
        touchMapRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
        const pts = Array.from(touchMapRef.current.values());
        if (pts.length >= 2) {
          const dist = Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY);
          const pt = pendingTouchRef.current;
          const withinHoldWindow = pt ? performance.now() - pt.downTime < TOUCH_HOLD_DELAY_MS : true;
          // Distinguir dos dedos reales (separados >= 24 px) vs mismo dedo en píxeles adyacentes
          if (dist >= MIN_TWO_FINGER_DIST_PX && withinHoldWindow) {
            enterTwoFingerPanZoom(pts);
            return;
          }
          if (dist < MIN_TWO_FINGER_DIST_PX) {
            return;
          }
        }

        // Sin herramienta seleccionada o en modo Selector, responder de inmediato para no retrasar clic ni arrastre
        const activeTool = propsRef.current.tool;
        if (activeTool === null || activeTool === 'selector') {
          clearPendingTouch();
          startSingleDraw(e.pointerId, e.clientX, e.clientY);
          return;
        }

        // Un solo toque con herramienta: esperar 250 ms si se mantiene para detectar posible 2.º dedo antes de crear;
        // si se suelta antes (toque breve), se ejecuta inmediatamente en releasePointer.
        clearPendingTouch();
        const { gx, gy } = toGridCoords(e.clientX, e.clientY);
        const p = pointerRef.current;
        p.gridX = Math.max(0, Math.min(engine.width - 1, gx));
        p.gridY = Math.max(0, Math.min(engine.height - 1, gy));
        p.inside = true;
        const touchingExistingSign = activeTool === 'sign' && engine.signAt(gx, gy) !== null;
        const touchingExistingGate = activeTool === 'gate' && engine.gateAt(gx, gy) !== null;
        const touchingExistingReducer = activeTool === 'reducer' && engine.reducerAt(gx, gy) !== null;
        const session =
          !touchingExistingSign && !touchingExistingGate && !touchingExistingReducer && isCopyDragTool(activeTool)
            ? createBuildSession(e.clientX, e.clientY, activeTool, null)
            : null;
        const timerId = window.setTimeout(() => {
          commitPendingTouch(false);
        }, TOUCH_HOLD_DELAY_MS);
        pendingTouchRef.current = {
          pointerId: e.pointerId,
          downTime: performance.now(),
          startClientX: e.clientX,
          startClientY: e.clientY,
          moves: [],
          session,
          timerId,
        };
        return;
      }

      if (e.pointerType === 'mouse' && e.button === 1) {
        e.preventDefault();
        const { gx, gy } = toGridCoords(e.clientX, e.clientY);
        panDragRef.current = { pointerId: e.pointerId, anchorGx: gx, anchorGy: gy };
        syncCursor();
        try {
          displayCanvas.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        return;
      }

      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      startSingleDraw(e.pointerId, e.clientX, e.clientY);
    };

    const handlePointerMove = (e: PointerEvent) => {
      const sd = slimeDragRef.current;
      if (sd && e.pointerId === sd.pointerId) {
        const { gx, gy } = toGridCoords(e.clientX, e.clientY);
        engine.setSlimePosition(gx, gy);
        return;
      }

      if (e.pointerType === 'touch' && touchMapRef.current.has(e.pointerId)) {
        touchMapRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
        const pts = Array.from(touchMapRef.current.values());
        if (pinchRef.current && pts.length >= 2) {
          const midX = (pts[0].clientX + pts[1].clientX) / 2;
          const midY = (pts[0].clientY + pts[1].clientY) / 2;
          const dist = Math.max(10, Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY));
          const pinch = pinchRef.current;
          applyZoomAt(pinch.startZoom * (dist / pinch.startDist), midX, midY, pinch.anchorGx, pinch.anchorGy);
          return;
        }
        if (!pinchRef.current && pts.length >= 2) {
          const dist = Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY);
          const pt = pendingTouchRef.current;
          const withinHoldWindow = pt ? performance.now() - pt.downTime < TOUCH_HOLD_DELAY_MS : true;
          if (dist >= MIN_TWO_FINGER_DIST_PX && withinHoldWindow) {
            enterTwoFingerPanZoom(pts);
            return;
          }
          if (dist < MIN_TWO_FINGER_DIST_PX) {
            return;
          }
        }
      }

      const pt = pendingTouchRef.current;
      if (pt && e.pointerId === pt.pointerId) {
        const { gx, gy } = toGridCoords(e.clientX, e.clientY);
        const p = pointerRef.current;
        p.gridX = Math.max(0, Math.min(engine.width - 1, gx));
        p.gridY = Math.max(0, Math.min(engine.height - 1, gy));
        p.inside = true;
        if (pt.session) {
          appendBuildMove(pt.session, e.clientX, e.clientY, pt.session.steps);
        } else if (pt.moves.length < 128) {
          pt.moves.push({ clientX: e.clientX, clientY: e.clientY });
        }
        return;
      }

      continueSingleMove(e.pointerId, e.clientX, e.clientY);
    };

    const releasePointer = (e?: PointerEvent) => {
      const sd = slimeDragRef.current;
      if (sd && (!e || e.pointerId === sd.pointerId)) {
        engine.setSlimeDragging(false);
        slimeDragRef.current = null;
        if (e) {
          try {
            displayCanvas.releasePointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        }
        return;
      }

      if (e && e.pointerType === 'touch') {
        touchMapRef.current.delete(e.pointerId);
        if (touchMapRef.current.size < 2) {
          pinchRef.current = null;
        }

        const pt = pendingTouchRef.current;
        if (pt && e.pointerId === pt.pointerId) {
          if (e.type === 'pointerup') {
            commitPendingTouch(true);
            if (pt.session) {
              pointerRef.current.inside = false;
              return;
            }
          } else {
            clearPendingTouch();
            pointerRef.current.inside = false;
            return;
          }
        }
      }

      const sel = selectorRef.current;
      const sp = sel.pointer;
      if (sp && (!e || e.pointerId === sp.pointerId)) {
        sel.pointer = null;
        if (e) {
          try {
            displayCanvas.releasePointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        }
        if (sp.kind === 'drag_pending' && sel.pending) {
          sel.pending.dragging = false;
          syncCursor();
          return;
        }
        if (sp.kind === 'awaiting_place' && !sp.moved && sel.awaitingClick && sel.selection && e?.type === 'pointerup') {
          const sRect = sel.selection;
          const wTiles = sRect.right - sRect.left + TILE_SIZE;
          const hTiles = sRect.bottom - sRect.top + TILE_SIZE;
          const initPos = clampSelectorDest(
            sp.startGx - wTiles * 0.5,
            sp.startGy - hTiles * 0.5,
            wTiles,
            hTiles
          );
          sel.pending = {
            mode: sel.awaitingClick,
            sourceRect: { ...sRect },
            sourceBlocks: sel.captured,
            destLeft: initPos.left,
            destTop: initPos.top,
            wTiles,
            hTiles,
            dragging: false,
            grabOffsetX: wTiles * 0.5,
            grabOffsetY: hTiles * 0.5,
          };
          sel.awaitingClick = null;
          syncSelectorUi();
          syncCursor();
          return;
        }
        if (sp.kind === 'create_or_pick' && e?.type === 'pointerup') {
          if (sp.moved && sel.drawing) {
            const left = Math.min(sel.drawing.startCol, sel.drawing.curCol);
            const right = Math.max(sel.drawing.startCol, sel.drawing.curCol);
            const top = Math.min(sel.drawing.startRow, sel.drawing.curRow);
            const bottom = Math.max(sel.drawing.startRow, sel.drawing.curRow);
            const rect: SelectorRect = { left, top, right, bottom };
            sel.drawing = null;
            sel.selection = rect;
            sel.captured = captureBlocksInRect(rect);
            syncSelectorUi();
          } else {
            sel.drawing = null;
            const origin = snapTileOrigin(sp.startGx, sp.startGy);
            const snap = engine.getFixedTileSnapshot(origin.left, origin.top);
            const config = snapshotToPickedConfig(snap);
            if (config) {
              if (config.tool === 'conveyor') lastConveyorDirRef.current = config.dir;
              if (config.tool === 'forge') lastForgeDirRef.current = config.dir;
              propsRef.current.onPickStaticBlock?.(config);
            }
          }
          syncCursor();
          return;
        }
        if ((sp.kind === 'inside_sel' || sp.kind === 'outside_sel') && !sp.moved && e?.type === 'pointerup') {
          const rect = displayCanvas.getBoundingClientRect();
          const px = e.clientX - rect.left;
          const py = e.clientY - rect.top;
          sel.popupPos = {
            x: Math.max(8, Math.min(rect.width - 168, px)),
            y: Math.max(8, Math.min(rect.height - 156, py)),
          };
          syncSelectorUi();
          syncCursor();
          return;
        }
        sel.drawing = null;
        syncCursor();
        return;
      }

      const aim = laserDragRef.current;
      if (e && aim && e.pointerId === aim.pointerId) {
        laserDragRef.current = null;
        if (!aim.moved && !aim.created && e.type === 'pointerup') engine.toggleLaser(aim.key);
        return;
      }

      const spSign = signPressRef.current;
      if (spSign && (!e || e.pointerId === spSign.pointerId)) {
        signPressRef.current = null;
        if (e) {
          try {
            displayCanvas.releasePointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        }
        if (e?.type === 'pointerup') {
          if (!interactedRef.current) {
            interactedRef.current = true;
            propsRef.current.onFirstInteract();
          }
          propsRef.current.onEditSign?.({ tx: spSign.tx, ty: spSign.ty, text: spSign.text, fontSize: spSign.fontSize });
        }
        syncCursor();
        return;
      }

      const sdSign = signDragRef.current;
      if (sdSign && (!e || e.pointerId === sdSign.pointerId)) {
        signDragRef.current = null;
        if (e) {
          try {
            displayCanvas.releasePointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        }
        const p = pointerRef.current;
        p.active = false;
        p.pointerId = null;
        p.isTouch = false;
        p.tileAnchor = null;
        p.buildSession = null;
        p.eraseAction = null;
        p.vx = 0;
        p.vy = 0;

        if (!e || e.type === 'pointerup') {
          const minLeft = Math.min(sdSign.startLeft, sdSign.curLeft);
          const maxLeft = Math.max(sdSign.startLeft, sdSign.curLeft);
          const minTop = Math.min(sdSign.startTop, sdSign.curTop);
          const maxTop = Math.max(sdSign.startTop, sdSign.curTop);
          const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
          for (let top = minTop; top <= maxTop; top += TILE_SIZE) {
            for (let left = minLeft; left <= maxLeft; left += TILE_SIZE) {
              if (left + TILE_SIZE <= 0 || left >= engine.width || top + TILE_SIZE <= 0 || top >= engine.height) {
                continue;
              }
              const key = `${left},${top}`;
              const before = engine.getFixedTileSnapshot(left, top);
              if (before.kind !== 'sign' && !canPlaceTool('sign')) continue;
              if (engine.placeSignTile(left, top)) {
                if (before.kind !== 'sign') engine.consumeVortexInventory('sign');
                const after = engine.getFixedTileSnapshot(left, top);
                if (!snapshotsEqual(before, after) && !action.tiles.has(key)) {
                  action.tiles.set(key, { key, tx: left, ty: top, before });
                }
              }
            }
          }
          if (action.tiles.size > 0) {
            pushUndoAction(action);
            if (!interactedRef.current) {
              interactedRef.current = true;
              propsRef.current.onFirstInteract();
            }
            propsRef.current.onStats(engine.getStats());
          }
        }

        if (e && e.pointerType === 'touch') {
          p.inside = false;
        } else if (e) {
          const rect = displayCanvas.getBoundingClientRect();
          const inRect =
            e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
          const { gx, gy } = toGridCoords(e.clientX, e.clientY);
          p.inside = inRect && gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
        }
        syncCursor();
        return;
      }

      const bdBuf = bufferDragRef.current;
      if (bdBuf && (!e || e.pointerId === bdBuf.pointerId)) {
        bufferDragRef.current = null;
        if (e) {
          try {
            displayCanvas.releasePointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        }
        const p = pointerRef.current;
        p.active = false;
        p.pointerId = null;
        p.isTouch = false;
        p.tileAnchor = null;
        p.buildSession = null;
        p.eraseAction = null;
        p.vx = 0;
        p.vy = 0;

        if (!e || e.type === 'pointerup') {
          let changed = false;
          if (bdBuf.mode === 'place') {
            if (bdBuf.deleteTarget) {
              if (engine.removeBufferBlock(bdBuf.deleteTarget.tx, bdBuf.deleteTarget.ty)) {
                engine.recoverVortexInventory('buffer');
                changed = true;
              }
            } else if (!engine.hasBufferBlockOverlap(bdBuf.curLeft, bdBuf.curTop)) {
              const created = engine.placeBufferBlock(bdBuf.curLeft, bdBuf.curTop);
              if (created) {
                engine.consumeVortexInventory('buffer');
                changed = true;
              }
            }
          } else if (bdBuf.mode === 'move') {
            if (bdBuf.curLeft !== bdBuf.sourceTx || bdBuf.curTop !== bdBuf.sourceTy) {
              const moved = engine.moveBufferBlock(bdBuf.sourceTx, bdBuf.sourceTy, bdBuf.curLeft, bdBuf.curTop);
              if (moved) changed = true;
            }
          } else if (bdBuf.mode === 'delete') {
            if (bdBuf.deleteTarget) {
              if (engine.removeBufferBlock(bdBuf.deleteTarget.tx, bdBuf.deleteTarget.ty)) {
                engine.recoverVortexInventory('buffer');
                changed = true;
              }
            }
          }
          if (changed) {
            if (!interactedRef.current) {
              interactedRef.current = true;
              propsRef.current.onFirstInteract();
            }
            propsRef.current.onStats(engine.getStats());
          }
        }

        if (e && e.pointerType === 'touch') {
          p.inside = false;
        } else if (e) {
          const rect = displayCanvas.getBoundingClientRect();
          const inRect =
            e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
          const { gx, gy } = toGridCoords(e.clientX, e.clientY);
          p.inside = inRect && gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
        }
        syncCursor();
        return;
      }

      const vdVor = vortexDragRef.current;
      if (vdVor && (!e || e.pointerId === vdVor.pointerId)) {
        vortexDragRef.current = null;
        if (e) {
          try {
            displayCanvas.releasePointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        }
        const p = pointerRef.current;
        p.active = false;
        p.pointerId = null;
        p.isTouch = false;
        p.tileAnchor = null;
        p.buildSession = null;
        p.eraseAction = null;
        p.vx = 0;
        p.vy = 0;

        if (!e || e.type === 'pointerup') {
          let changed = false;
          if (vdVor.mode === 'place') {
            if (vdVor.deleteTarget) {
              if (engine.detachVortexAt(vdVor.deleteTarget.tx, vdVor.deleteTarget.ty)) {
                engine.recoverVortexInventory('vortex');
                changed = true;
              }
            } else if (!engine.hasVortexOverlap(vdVor.curLeft, vdVor.curTop)) {
              const prevCount = engine.getVortices().length;
              const created = engine.placeVortex(vdVor.curLeft, vdVor.curTop);
              if (created) {
                if (engine.getVortices().length > prevCount) {
                  engine.consumeVortexInventory('vortex');
                }
                changed = true;
              }
            }
          } else if (vdVor.mode === 'move') {
            if (!vdVor.moved) {
              const key = `${vdVor.sourceTx},${vdVor.sourceTy}`;
              const info = engine.getVortexPopupInfo(key);
              if (info) {
                if (!interactedRef.current) {
                  interactedRef.current = true;
                  propsRef.current.onFirstInteract();
                }
                propsRef.current.onOpenVortex?.(info);
              }
            } else if (vdVor.curLeft !== vdVor.sourceTx || vdVor.curTop !== vdVor.sourceTy) {
              const moved = engine.moveVortex(vdVor.sourceTx, vdVor.sourceTy, vdVor.curLeft, vdVor.curTop);
              if (moved) changed = true;
            }
          } else if (vdVor.mode === 'delete') {
            if (vdVor.deleteTarget) {
              if (engine.detachVortexAt(vdVor.deleteTarget.tx, vdVor.deleteTarget.ty)) {
                engine.recoverVortexInventory('vortex');
                changed = true;
              }
            }
          }
          if (changed) {
            if (!interactedRef.current) {
              interactedRef.current = true;
              propsRef.current.onFirstInteract();
            }
            propsRef.current.onStats(engine.getStats());
          }
        }

        if (e && e.pointerType === 'touch') {
          p.inside = false;
        } else if (e) {
          const rect = displayCanvas.getBoundingClientRect();
          const inRect =
            e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
          const { gx, gy } = toGridCoords(e.clientX, e.clientY);
          p.inside = inRect && gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
        }
        syncCursor();
        return;
      }

      const gpGate = gatePressRef.current;
      if (gpGate && (!e || e.pointerId === gpGate.pointerId)) {
        gatePressRef.current = null;
        if (e) {
          try {
            displayCanvas.releasePointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        }
        if (e?.type === 'pointerup') {
          const before = engine.getFixedTileSnapshot(gpGate.tx, gpGate.ty);
          engine.toggleGate(gpGate.key);
          const after = engine.getFixedTileSnapshot(gpGate.tx, gpGate.ty);
          if (!snapshotsEqual(before, after)) {
            const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
            action.tiles.set(gpGate.key, { key: gpGate.key, tx: gpGate.tx, ty: gpGate.ty, before });
            pushUndoAction(action);
          }
          if (!interactedRef.current) {
            interactedRef.current = true;
            propsRef.current.onFirstInteract();
          }
          propsRef.current.onStats(engine.getStats());
        }
        syncCursor();
        return;
      }

      const rpReducer = reducerPressRef.current;
      if (rpReducer && (!e || e.pointerId === rpReducer.pointerId)) {
        reducerPressRef.current = null;
        if (e) {
          try {
            displayCanvas.releasePointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        }
        if (e?.type === 'pointerup') {
          const before = engine.getFixedTileSnapshot(rpReducer.tx, rpReducer.ty);
          engine.cycleReducerWidth(rpReducer.key);
          const after = engine.getFixedTileSnapshot(rpReducer.tx, rpReducer.ty);
          if (!snapshotsEqual(before, after)) {
            const action: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
            action.tiles.set(rpReducer.key, { key: rpReducer.key, tx: rpReducer.tx, ty: rpReducer.ty, before });
            pushUndoAction(action);
          }
          if (!interactedRef.current) {
            interactedRef.current = true;
            propsRef.current.onFirstInteract();
          }
          propsRef.current.onStats(engine.getStats());
        }
        syncCursor();
        return;
      }

      if (e && panDragRef.current && e.pointerId === panDragRef.current.pointerId) {
        panDragRef.current = null;
        syncCursor();
        try {
          displayCanvas.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        return;
      }

      const p = pointerRef.current;
      if (!p.active) return;
      if (e && p.pointerId !== null && e.pointerId !== p.pointerId) return;

      if (propsRef.current.tool === 'hand' && engine.getHeldCount() > 0) {
        const dropX = p.gridX ?? engine.width / 2;
        const dropY = p.gridY ?? engine.height / 4;
        const timeSinceMove = performance.now() - p.lastMoveTime;
        const velScale = timeSinceMove > 90 ? 0 : 1;

        engine.dropHeld(
          dropX,
          dropY,
          p.vx * velScale,
          p.vy * velScale,
          propsRef.current.handSize
        );
      }

      if (propsRef.current.slimeActive && (propsRef.current.tool === 'hand' || propsRef.current.tool === 'drill')) {
        engine.releaseSlimeHold();
      }

      if (p.pointerId !== null) {
        try {
          displayCanvas.releasePointerCapture(p.pointerId);
        } catch {
          // Ignore if already released
        }
      }

      p.active = false;
      p.pointerId = null;
      p.isTouch = false;
      p.tileAnchor = null;
      p.buildSession = null;
      p.eraseAction = null;
      p.vx = 0;
      p.vy = 0;
      if (e && e.pointerType === 'touch') {
        p.inside = false;
      } else if (e) {
        const rect = displayCanvas.getBoundingClientRect();
        const inRect =
          e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
        const { gx, gy } = toGridCoords(e.clientX, e.clientY);
        p.inside = inRect && gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;
      }
      syncCursor();
      pruneEmptyUndoActions();
      propsRef.current.onStats(engine.getStats());
    };

    const handlePointerLeave = () => {
      if (!pointerRef.current.active) {
        pointerRef.current.inside = false;
        syncCursor();
      }
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { gx, gy } = toGridCoords(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      applyZoomAt(viewRef.current.zoom * factor, e.clientX, e.clientY, gx, gy);
    };

    displayCanvas.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointercancel', releasePointer);
    displayCanvas.addEventListener('pointerleave', handlePointerLeave);
    displayCanvas.addEventListener('wheel', handleWheel, { passive: false });

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    let lastStatsEmit = 0;
    let lastHoverSent: HoverInfo | null = null;
    const FIXED_STEP = 1 / 60;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      let committedAny = false;
      const queue = buildQueueRef.current;
      if (queue.length > 0) {
        while (queue.length > 0 && now >= queue[0].startAt + BUILD_FADE_MS) {
          const step = queue.shift()!;
          commitBuildStep(step);
          committedAny = true;
        }
      }

      const eraseQueue = eraseOutlineQueueRef.current;
      if (eraseQueue.length > 0) {
        while (eraseQueue.length > 0 && now >= eraseQueue[0].startAt + ERASE_OUTLINE_FADE_MS) {
          eraseQueue.shift();
        }
      }

      // Revisar cuadrantes en espera: en cuanto quedan libres de partículas, crear el muro o forja
      if (waitingTilesRef.current.size > 0) {
        for (const [key, w] of waitingTilesRef.current) {
          const isForgeWait = w.kind === 'snapshot' && w.snapshot.kind === 'forge';
          const isTransparentWait =
            w.kind === 'hopper' ||
            w.kind === 'sign' ||
            (w.kind === 'snapshot' && (w.snapshot.kind === 'hopper' || w.snapshot.kind === 'sign'));
          const clear = isForgeWait
            ? !engine.hasLooseParticlesInForge(w.left, w.top)
            : isTransparentWait || !engine.hasLooseParticlesInTile(w.left, w.top);
          if (clear) {
            waitingTilesRef.current.delete(key);
            if (commitOrWaitFixedStep(w)) {
              committedAny = true;
            }
          }
        }
      }

      if (committedAny) {
        if (!interactedRef.current) {
          interactedRef.current = true;
          propsRef.current.onFirstInteract();
        }
        pruneEmptyUndoActions();
        propsRef.current.onStats(engine.getStats());
      }

      const p = pointerRef.current;
      const { tool: activeTool, handSize: hSize, eraserSize: eSize, paused: isPaused } = propsRef.current;

      if (now - p.lastMoveTime > 40) {
        p.vx *= 0.82;
        p.vy *= 0.82;
      }

      if (p.active && p.gridX !== null && p.gridY !== null) {
        const paintMat = toolToPaintMaterial(activeTool);
        if (paintMat !== null) {
          // Vierte continuo cuando no hay trazos pendientes; así los micro-movimientos del dedo no entrecortan la emisión
          const lead = p.isTouch ? BUILD_LEAD_MS_TOUCH : BUILD_LEAD_MS_PC;
          const canStationaryPour =
            buildQueueRef.current.length === 0 && now - p.activeSince >= lead + BUILD_FADE_MS;
          if (canStationaryPour) {
            const { left, top } = SandEngine.getSquareOrigin(p.gridX, p.gridY, TILE_SIZE);
            engine.paintMaterialSquare(paintMat, left, top, TILE_SIZE);
          }
        } else if (activeTool === 'object') {
          const ow = Math.max(1, Math.round(propsRef.current.objectWidth));
          const oh = Math.max(1, Math.round(propsRef.current.objectHeight));
          const lastSpawn = lastObjectSpawnRef.current;
          const dx = Math.abs(p.gridX - lastSpawn.x);
          const dy = Math.abs(p.gridY - lastSpawn.y);
          const movedEnough =
            (dx >= Math.max(1, ow * 0.9) || dy >= Math.max(1, oh * 0.9)) &&
            now - lastSpawn.time >= 45;
          const holdInterval = Math.max(85, Math.min(220, 65 + Math.max(ow, oh) * 14));
          const heldEnough = !isPaused && now - lastSpawn.time >= holdInterval;
          if (movedEnough || heldEnough) {
            engine.spawnRigidObject(p.gridX, p.gridY, ow, oh, propsRef.current.objectMetal);
            lastObjectSpawnRef.current = { time: now, x: p.gridX, y: p.gridY };
          }
        } else if (activeTool === 'hand') {
          engine.scoopSquare(p.gridX, p.gridY, hSize, propsRef.current.handAllowedMats);
          engine.updateHeld(dt, p.vx, p.vy, hSize, p.gridX, p.gridY);
        } else if (activeTool === 'eraser') {
          const { left, top } = SandEngine.getSquareOrigin(p.gridX, p.gridY, eSize);
          applyEraseSquareTracked(left, top, eSize, p.eraseAction);
        }
      }

      if (!isPaused) {
        accumulator += dt;
        let subSteps = 0;
        while (accumulator >= FIXED_STEP && subSteps < 2) {
          engine.step();
          accumulator -= FIXED_STEP;
          subSteps += 1;
        }
        if (subSteps > 0) {
          const triggered = engine.consumeTriggeredRecipes();
          if (triggered.length > 0) {
            propsRef.current.onRecipesTriggered?.(triggered);
          }
          const unlockedTools = engine.consumeUnlockedCraftTools();
          if (unlockedTools.length > 0) {
            propsRef.current.onCraftToolsUnlocked?.(unlockedTools);
          }
        }
      } else {
        accumulator = 0;
      }

      const mining = activeTool === 'drill' && p.active && !pinchRef.current && !panDragRef.current;
      engine.setSlimeActive(propsRef.current.slimeActive);
      engine.drillLevel = propsRef.current.drillLevel;
      engine.laserLevel = propsRef.current.laserLevel;
      engine.updateSlime(dt);
      engine.updateTerrain(dt, mining ? p.gridX : null, mining ? p.gridY : null);
      engine.advanceChestUnlockEffects(dt);

      const isHoldingHand = activeTool === 'hand' && p.active;
      engine.setTerrainLighting(propsRef.current.terrainLighting);
      engine.renderToBuffer(p.gridX, p.gridY, isHoldingHand, hSize);
      offCtx.putImageData(engine.imageData, 0, 0);

      const cw = displayCanvas.width;
      const ch = displayCanvas.height;
      const v = viewRef.current;
      const { viewW, viewH } = viewSize(v.zoom);
      v.panX = clampPan(v.panX, viewW, engine.width);
      v.panY = clampPan(v.panY, viewH, engine.height);

      const dx = (-v.panX * cw) / viewW;
      const dy = (-v.panY * ch) / viewH;
      const dw = (engine.width * cw) / viewW;
      const dh = (engine.height * ch) / viewH;

      displayCtx.imageSmoothingEnabled = false;
      displayCtx.fillStyle = '#141311';
      displayCtx.fillRect(0, 0, cw, ch);

      const defaultSigns = engine.getDefaultSignOverlays();
      if (defaultSigns.length > 0) {
        if (signOffscreen.width !== engine.width || signOffscreen.height !== engine.height) {
          signOffscreen.width = engine.width;
          signOffscreen.height = engine.height;
          lastSignVer = -1;
          cachedLayoutVer = -1;
        }
        const curSignVer = engine.getSignVersion();
        if (lastSignVer !== curSignVer) {
          signOffCtx.putImageData(engine.signImageData, 0, 0);
          lastSignVer = curSignVer;
        }
        if (cachedLayoutVer !== curSignVer) {
          cachedSignLayouts = defaultSigns.map((ov) => computeWorldSignLines(signOffCtx, ov));
          cachedLayoutVer = curSignVer;
        }
        displayCtx.drawImage(signOffscreen, dx, dy, dw, dh);
        drawDefaultSignTexts(displayCtx, defaultSigns, cachedSignLayouts, v.panX, v.panY, cw / viewW, ch / viewH, cw, ch);
      }

      displayCtx.drawImage(offscreen, dx, dy, dw, dh);

      // Borde punteado exterior alrededor de las zonas de Buffer (sobre el fondo y celdas vacías)
      const bufferTiles = engine.getBufferTiles();
      if (bufferTiles.length > 0) {
        const sx = cw / viewW;
        const sy = ch / viewH;
        const bufferSet = new Set(bufferTiles.map((b) => `${b.tx},${b.ty}`));
        displayCtx.save();
        displayCtx.strokeStyle = 'rgba(52, 211, 153, 0.92)';
        displayCtx.lineWidth = Math.max(1.2, Math.min(sx, sy) * 0.28);
        displayCtx.setLineDash([Math.max(3, sx * 1.4), Math.max(2, sx * 1.1)]);
        displayCtx.beginPath();
        for (const bt of bufferTiles) {
          const bx = (bt.tx - v.panX) * sx;
          const by = (bt.ty - v.panY) * sy;
          const bw = TILE_SIZE * sx;
          const bh = TILE_SIZE * sy;
          if (!bufferSet.has(`${bt.tx},${bt.ty - TILE_SIZE}`)) {
            displayCtx.moveTo(bx, by);
            displayCtx.lineTo(bx + bw, by);
          }
          if (!bufferSet.has(`${bt.tx},${bt.ty + TILE_SIZE}`)) {
            displayCtx.moveTo(bx, by + bh);
            displayCtx.lineTo(bx + bw, by + bh);
          }
          if (!bufferSet.has(`${bt.tx - TILE_SIZE},${bt.ty}`)) {
            displayCtx.moveTo(bx, by);
            displayCtx.lineTo(bx, by + bh);
          }
          if (!bufferSet.has(`${bt.tx + TILE_SIZE},${bt.ty}`)) {
            displayCtx.moveTo(bx + bw, by);
            displayCtx.lineTo(bx + bw, by + bh);
          }
        }
        displayCtx.stroke();
        displayCtx.restore();
      }

      // Indicadores sobre buffers adyacentes a cofres cerrados: icono del elemento + partículas pendientes
      const chestBufferOverlays = engine.getLockedChestBufferOverlays();
      if (chestBufferOverlays.length > 0) {
        const sx = cw / viewW;
        const sy = ch / viewH;
        const grouped = new Map<string, typeof chestBufferOverlays>();
        for (const ov of chestBufferOverlays) {
          const gKey = `${ov.tx},${ov.ty}`;
          let arr = grouped.get(gKey);
          if (!arr) {
            arr = [];
            grouped.set(gKey, arr);
          }
          arr.push(ov);
        }
        displayCtx.save();
        for (const group of grouped.values()) {
          const first = group[0];
          const bx = (first.tx - v.panX) * sx;
          const by = (first.ty - v.panY) * sy;
          const bw = first.size * sx;
          const bh = first.size * sy;
          const minSide = Math.min(bw, bh);
          if (minSide < 12) continue;

          if (group.length === 1) {
            const ov = first;
            const iconSize = Math.max(9, Math.min(28, minSide * 0.44));
            drawBufferElementIcon(displayCtx, ov.element, bx + bw * 0.5, by + bh * 0.36, iconSize);
            const label = String(ov.pending);
            const fontPx = Math.max(9, Math.min(16, minSide * (label.length >= 5 ? 0.2 : 0.25)));
            displayCtx.font = `700 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
            displayCtx.textAlign = 'center';
            displayCtx.textBaseline = 'middle';
            displayCtx.lineJoin = 'round';
            displayCtx.lineWidth = Math.max(2.2, fontPx * 0.28);
            displayCtx.strokeStyle = 'rgba(12, 14, 12, 0.92)';
            displayCtx.strokeText(label, bx + bw * 0.5, by + bh * 0.76);
            displayCtx.fillStyle = ov.pending === 0 ? '#a7f3d0' : '#fef9ee';
            displayCtx.fillText(label, bx + bw * 0.5, by + bh * 0.76);
          } else {
            const shown = group.slice(0, 2);
            const rowH = bh / shown.length;
            const iconSize = Math.max(8, Math.min(18, rowH * 0.56));
            const fontPx = Math.max(8, Math.min(13, rowH * 0.42));
            displayCtx.font = `700 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
            displayCtx.textAlign = 'left';
            displayCtx.textBaseline = 'middle';
            displayCtx.lineJoin = 'round';
            displayCtx.lineWidth = Math.max(2, fontPx * 0.26);
            displayCtx.strokeStyle = 'rgba(12, 14, 12, 0.92)';
            shown.forEach((ov, idx) => {
              const cy = by + rowH * (idx + 0.5);
              drawBufferElementIcon(displayCtx, ov.element, bx + bw * 0.24, cy, iconSize);
              const label = String(ov.pending);
              displayCtx.strokeText(label, bx + bw * 0.44, cy);
              displayCtx.fillStyle = ov.pending === 0 ? '#a7f3d0' : '#fef9ee';
              displayCtx.fillText(label, bx + bw * 0.44, cy);
            });
          }
        }
        displayCtx.restore();
      }

      // Animaciones mágicas de desbloqueo de cofres:
      // 0.00..0.28 brillo del material → 0.28..0.72 explosión lenta → 0.42..0.72 llave aparece y brilla → 0.72..0.92 llave baja al cofre → 0.92+ destello final
      const unlockEffects = engine.getChestUnlockEffects();
      if (unlockEffects.length > 0) {
        const sx = cw / viewW;
        const sy = ch / viewH;
        const unit = Math.min(sx, sy);
        displayCtx.save();
        for (const eff of unlockEffects) {
          const t = Math.max(0, eff.progress);
          const fx = (eff.fromX - v.panX) * sx;
          const fy = (eff.fromY - v.panY) * sy;
          const tx = (eff.toX - v.panX) * sx;
          const ty = (eff.toY - v.panY) * sy;

          // Fase 1: Brillo mágico creciente sobre el Buffer con el material todavía intacto
          if (t < 0.28) {
            const pGlow = t / 0.28;
            const pulse = 0.55 + 0.45 * Math.sin(pGlow * Math.PI * 10);
            const alpha = (0.18 + pGlow * 0.52) * pulse;
            const glowColor = pGlow > 0.78 ? '#ffffff' : '#fef08a';
            displayCtx.fillStyle = glowColor;
            displayCtx.globalAlpha = alpha;
            for (const bt of eff.bufferTiles) {
              const bx = (bt.tx - v.panX) * sx;
              const by = (bt.ty - v.panY) * sy;
              displayCtx.fillRect(bx, by, TILE_SIZE * sx, TILE_SIZE * sy);
            }
            displayCtx.globalAlpha = Math.min(1, 0.4 + pGlow * 0.6);
            displayCtx.strokeStyle = pGlow > 0.75 ? '#ffffff' : '#f8d45c';
            displayCtx.lineWidth = Math.max(1.5, unit * (0.45 + pGlow * 0.5));
            for (const bt of eff.bufferTiles) {
              const bx = (bt.tx - v.panX) * sx;
              const by = (bt.ty - v.panY) * sy;
              displayCtx.strokeRect(bx, by, TILE_SIZE * sx, TILE_SIZE * sy);
            }
          }

          // Fase 2: Explosión mágica lenta con 3 ondas expansivas superpuestas
          if (t >= 0.28 && t < 0.74) {
            const pWave = (t - 0.28) / 0.46;
            const easeOut = 1 - Math.pow(1 - pWave, 2.4);
            const alpha = Math.max(0, 1 - pWave);

            displayCtx.globalAlpha = alpha * 0.85;
            displayCtx.strokeStyle = '#f8d45c';
            displayCtx.lineWidth = Math.max(1.8, unit * 0.85 * (1 - pWave * 0.55));
            displayCtx.beginPath();
            displayCtx.arc(fx, fy, (6 + easeOut * 44) * unit, 0, Math.PI * 2);
            displayCtx.stroke();

            displayCtx.globalAlpha = alpha * 0.68;
            displayCtx.strokeStyle = '#c084fc';
            displayCtx.lineWidth = Math.max(1.4, unit * 0.6 * (1 - pWave * 0.5));
            displayCtx.beginPath();
            displayCtx.arc(fx, fy, (4 + easeOut * 30) * unit, 0, Math.PI * 2);
            displayCtx.stroke();

            displayCtx.globalAlpha = alpha * 0.5;
            displayCtx.strokeStyle = '#67e8f9';
            displayCtx.lineWidth = Math.max(1.1, unit * 0.4);
            displayCtx.beginPath();
            displayCtx.arc(fx, fy, (2 + easeOut * 18) * unit, 0, Math.PI * 2);
            displayCtx.stroke();

            // Destello blanco inicial suave
            if (pWave < 0.28) {
              displayCtx.globalAlpha = (1 - pWave / 0.28) * 0.7;
              displayCtx.fillStyle = '#fff9db';
              displayCtx.beginPath();
              displayCtx.arc(fx, fy, (8 + pWave * 28) * unit, 0, Math.PI * 2);
              displayCtx.fill();
            }
          }

          // Chispas brillantes flotantes
          for (const sp of eff.sparkles) {
            const lifeFrac = Math.max(0, 1 - sp.age / sp.maxAge);
            displayCtx.globalAlpha = lifeFrac;
            displayCtx.fillStyle = sp.color;
            const px = (sp.x - v.panX) * sx;
            const py = (sp.y - v.panY) * sy;
            const sz = Math.max(2, sp.size * unit * (0.55 + lifeFrac * 0.7));
            displayCtx.fillRect(px - sz * 0.5, py - sz * 0.5, sz, sz);
          }

          // Fases 3 y 4: la llave aparece flotando, brilla con rayos dorados, espera y luego baja al cofre
          if (t >= 0.42 && t <= 0.96) {
            const hoverLift = Math.max(14, Math.min(28, Math.hypot(tx - fx, ty - fy) * 0.35 + 14)) * unit;
            const hx = fx;
            const hy = fy - hoverLift;
            let kx = hx;
            let ky = hy;
            let keyAlpha = 1;
            let keyPop = 1.1;
            let angle = -0.15;
            let shineStrength = 0;

            if (t < 0.72) {
              // Fase 3: aparición (0.42..0.52) y brillo sostenido (0.52..0.72)
              const appear = Math.min(1, (t - 0.42) / 0.1);
              const shinePhase = Math.max(0, (t - 0.5) / 0.22);
              keyAlpha = appear;
              keyPop = appear < 1
                ? 0.35 + appear * 0.85
                : 1.18 + Math.sin(shinePhase * Math.PI * 4) * 0.08;
              ky = hy + Math.sin(t * 24) * 2.2 * unit;
              angle = -0.12 + Math.sin(t * 16) * 0.12;
              shineStrength = appear < 1 ? appear * 0.7 : 0.75 + 0.25 * Math.sin(shinePhase * Math.PI * 6);
            } else {
              // Fase 4: descenso suave en arco hacia la cerradura del cofre
              const kf = Math.min(1, (t - 0.72) / (0.92 - 0.72));
              const ease = kf < 0.5 ? 4 * kf * kf * kf : 1 - Math.pow(-2 * kf + 2, 3) / 2;
              const arcLift = Math.sin(kf * Math.PI) * Math.max(8, Math.hypot(tx - hx, ty - hy) * 0.18);
              kx = hx + (tx - hx) * ease;
              ky = hy + (ty - hy) * ease - arcLift;
              keyPop = kf > 0.82 ? 1.12 - ((kf - 0.82) / 0.18) * 0.52 : 1.12;
              angle = Math.atan2(ty - hy, tx - hx) * 0.3 + (1 - ease) * -0.12;
              shineStrength = 0.45 * (1 - kf * 0.6);
            }

            const keyUnit = Math.max(2.4, unit * 1.25) * keyPop;

            displayCtx.save();
            displayCtx.translate(kx, ky);

            // Rayos giratorios de brillo dorado mientras la llave se presenta
            if (shineStrength > 0.05) {
              displayCtx.save();
              displayCtx.rotate(t * 6.5);
              displayCtx.globalAlpha = shineStrength * 0.55;
              displayCtx.strokeStyle = '#fef08a';
              displayCtx.lineWidth = Math.max(1.5, keyUnit * 0.55);
              for (let r = 0; r < 8; r++) {
                const a = (Math.PI * 2 * r) / 8;
                const len = r % 2 === 0 ? 8.2 : 5.6;
                displayCtx.beginPath();
                displayCtx.moveTo(Math.cos(a) * keyUnit * 2.2, Math.sin(a) * keyUnit * 2.2);
                displayCtx.lineTo(Math.cos(a) * keyUnit * len, Math.sin(a) * keyUnit * len);
                displayCtx.stroke();
              }
              displayCtx.restore();

              // Destellos orbitales alrededor de la llave
              if (t < 0.72) {
                for (let o = 0; o < 4; o++) {
                  const oa = t * 14 + (Math.PI * 2 * o) / 4;
                  const ox = Math.cos(oa) * keyUnit * 6.2;
                  const oy = Math.sin(oa) * keyUnit * 4.4;
                  const os = keyUnit * (0.7 + 0.35 * Math.sin(t * 28 + o));
                  displayCtx.globalAlpha = shineStrength * 0.9;
                  displayCtx.fillStyle = o % 2 === 0 ? '#ffffff' : '#fef08a';
                  displayCtx.fillRect(ox - os * 0.5, oy - os * 0.5, os, os);
                }
              }
            }

            // Halo dorado suave alrededor de la llave
            displayCtx.globalAlpha = keyAlpha * 0.42;
            displayCtx.fillStyle = '#fef08a';
            displayCtx.beginPath();
            displayCtx.arc(0, 0, keyUnit * 5.6, 0, Math.PI * 2);
            displayCtx.fill();

            // Silueta pixel-art de llave dorada
            displayCtx.rotate(angle);
            displayCtx.globalAlpha = keyAlpha;
            const rect = (rx0: number, ry0: number, rw0: number, rh0: number, color: string) => {
              displayCtx.fillStyle = color;
              displayCtx.fillRect(rx0 * keyUnit, ry0 * keyUnit, rw0 * keyUnit, rh0 * keyUnit);
            };
            rect(-4.6, -2.1, 4.2, 4.2, '#78480c');
            rect(-0.8, -0.9, 6.0, 1.8, '#78480c');
            rect(2.4, 0.5, 1.3, 1.9, '#78480c');
            rect(4.0, 0.5, 1.2, 1.5, '#78480c');
            rect(-4.2, -1.7, 3.4, 3.4, '#f8d45c');
            rect(-3.1, -0.7, 1.2, 1.4, '#5a3609');
            rect(-0.8, -0.5, 5.5, 1.0, '#f8d45c');
            rect(2.7, 0.4, 0.7, 1.5, '#e5a94c');
            rect(4.2, 0.4, 0.7, 1.1, '#e5a94c');
            rect(-3.8, -1.3, 1.0, 1.0, '#fff9db');
            displayCtx.restore();
          }

          // Fase 5: Destello final lento al abrirse la cerradura (roja → dorada)
          if (t >= 0.9 && t <= 1.28) {
            const fp = (t - 0.9) / 0.38;
            const alpha = Math.max(0, 1 - fp);
            displayCtx.globalAlpha = alpha * 0.92;
            displayCtx.strokeStyle = '#fef08a';
            displayCtx.lineWidth = Math.max(1.8, unit * 0.75 * (1 - fp * 0.5));
            displayCtx.beginPath();
            displayCtx.arc(tx, ty, (3 + fp * 24) * unit, 0, Math.PI * 2);
            displayCtx.stroke();

            displayCtx.globalAlpha = alpha * 0.65;
            displayCtx.strokeStyle = '#ffffff';
            displayCtx.lineWidth = Math.max(1.2, unit * 0.45);
            displayCtx.beginPath();
            displayCtx.arc(tx, ty, (2 + fp * 14) * unit, 0, Math.PI * 2);
            displayCtx.stroke();
          }
        }
        displayCtx.restore();
      }

      // Renderizar cuerpos rígidos con recorte de vista, ruta rápida sin rotación y bordes agrupados
      // Dentro del slime los objetos se representan con su propio efecto
      const rigids = engine.getRigidObjects().filter((o) => !(o.held && propsRef.current.slimeActive));
      if (rigids.length > 0) {
        const sx = cw / viewW;
        const sy = ch / viewH;
        const minScale = Math.min(sx, sy);
        const vpLeft = v.panX;
        const vpRight = v.panX + viewW;
        const vpTop = v.panY;
        const vpBottom = v.panY + viewH;
        const bigLw = Math.max(1, minScale * 0.22);
        const smallLw = Math.max(1, minScale * 0.2);

        displayCtx.save();
        displayCtx.beginPath();
        displayCtx.rect(-v.panX * sx, -v.panY * sy, engine.width * sx, engine.height * sy);
        displayCtx.clip();

        // Pasada 1: rellenos planos para objetos no-lingote y sprites cacheados para lingotes 3×5
        const sprites = getIngotSprites();
        const nowMs = performance.now();
        const glints: Array<{ x: number; y: number; size: number; alpha: number }> = [];
        let lastColor = '';
        for (let k = 0; k < rigids.length; k++) {
          const obj = rigids[k];
          const maxR = Math.max(obj.w, obj.h) * 0.72;
          if (
            obj.x + maxR < vpLeft ||
            obj.x - maxR > vpRight ||
            obj.y + maxR < vpTop ||
            obj.y - maxR > vpBottom
          ) {
            continue;
          }
          const rw = obj.w * sx;
          const rh = obj.h * sy;
          const px = (obj.x - vpLeft) * sx;
          const py = (obj.y - vpTop) * sy;

          if (obj.isIngot && obj.ingotMetal) {
            const sprite = sprites[obj.ingotMetal];
            const vertical = obj.w < obj.h;
            const drawW = vertical ? rh : rw;
            const drawH = vertical ? rw : rh;
            const rot = obj.angle + (vertical ? Math.PI * 0.5 : 0);
            const prevSmooth: boolean = displayCtx.imageSmoothingEnabled;
            displayCtx.imageSmoothingEnabled = false;
            if (Math.abs(rot) < 0.002) {
              displayCtx.drawImage(sprite, px - drawW * 0.5, py - drawH * 0.5, drawW, drawH);
            } else {
              displayCtx.save();
              displayCtx.translate(px, py);
              displayCtx.rotate(rot);
              displayCtx.drawImage(sprite, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
              displayCtx.restore();
            }
            displayCtx.imageSmoothingEnabled = prevSmooth;

            // Destello esporádico en cruz pixel art (hash determinístico por id y ciclo lento)
            const h1 = ((obj.id * 2654435761) >>> 0) % 1000;
            const period = 2400 + (h1 % 1400);
            const activeMs = 280;
            const phase = (nowMs + h1 * 17) % period;
            if (phase < activeMs) {
              const t = phase / activeMs;
              const pulse = t < 0.5 ? t * 2 : (1 - t) * 2;
              const offX = h1 % 2 === 0 ? 0.34 : -0.34;
              const offY = vertical ? -0.32 : -0.28;
              const lx = offX * drawW;
              const ly = offY * drawH;
              const c = Math.cos(rot);
              const s = Math.sin(rot);
              glints.push({
                x: px + lx * c - ly * s,
                y: py + lx * s + ly * c,
                size: Math.max(1.5, Math.min(rw, rh) * 0.36) * (0.5 + 0.5 * pulse),
                alpha: 0.35 + 0.65 * pulse,
              });
            }
            continue;
          }

          const col = `rgb(${obj.r},${obj.g},${obj.b})`;
          if (col !== lastColor) {
            displayCtx.fillStyle = col;
            lastColor = col;
          }
          if (Math.abs(obj.angle) < 0.002) {
            displayCtx.fillRect(px - rw * 0.5, py - rh * 0.5, rw, rh);
          } else {
            displayCtx.save();
            displayCtx.translate(px, py);
            displayCtx.rotate(obj.angle);
            displayCtx.fillRect(-rw * 0.5, -rh * 0.5, rw, rh);
            displayCtx.restore();
          }
        }

        // Pasada 2: bordes agrupados por estilo para reducir llamadas de dibujo (solo no-lingotes)
        let hasBigRect = false;
        displayCtx.beginPath();
        for (let k = 0; k < rigids.length; k++) {
          const obj = rigids[k];
          if ((obj.isIngot && obj.ingotMetal) || obj.w < 2 || obj.h < 2 || Math.abs(obj.angle) >= 0.002) continue;
          const maxR = Math.max(obj.w, obj.h) * 0.72;
          if (
            obj.x + maxR < vpLeft ||
            obj.x - maxR > vpRight ||
            obj.y + maxR < vpTop ||
            obj.y - maxR > vpBottom
          ) {
            continue;
          }
          const rw = obj.w * sx;
          const rh = obj.h * sy;
          displayCtx.rect((obj.x - vpLeft) * sx - rw * 0.5, (obj.y - vpTop) * sy - rh * 0.5, rw, rh);
          hasBigRect = true;
        }
        if (hasBigRect) {
          displayCtx.strokeStyle = 'rgba(255, 240, 205, 0.42)';
          displayCtx.lineWidth = bigLw;
          displayCtx.stroke();
        }

        let hasSmallRect = false;
        displayCtx.beginPath();
        for (let k = 0; k < rigids.length; k++) {
          const obj = rigids[k];
          if ((obj.isIngot && obj.ingotMetal) || (obj.w >= 2 && obj.h >= 2) || Math.abs(obj.angle) >= 0.002) continue;
          const maxR = Math.max(obj.w, obj.h) * 0.72;
          if (
            obj.x + maxR < vpLeft ||
            obj.x - maxR > vpRight ||
            obj.y + maxR < vpTop ||
            obj.y - maxR > vpBottom
          ) {
            continue;
          }
          const rw = obj.w * sx;
          const rh = obj.h * sy;
          displayCtx.rect((obj.x - vpLeft) * sx - rw * 0.5, (obj.y - vpTop) * sy - rh * 0.5, rw, rh);
          hasSmallRect = true;
        }
        if (hasSmallRect) {
          displayCtx.strokeStyle = 'rgba(42, 30, 14, 0.48)';
          displayCtx.lineWidth = smallLw;
          displayCtx.stroke();
        }

        // Pasada 3: bordes de cuerpos rotados (solo no-lingotes)
        for (let k = 0; k < rigids.length; k++) {
          const obj = rigids[k];
          if ((obj.isIngot && obj.ingotMetal) || Math.abs(obj.angle) < 0.002) continue;
          const maxR = Math.max(obj.w, obj.h) * 0.72;
          if (
            obj.x + maxR < vpLeft ||
            obj.x - maxR > vpRight ||
            obj.y + maxR < vpTop ||
            obj.y - maxR > vpBottom
          ) {
            continue;
          }
          const rw = obj.w * sx;
          const rh = obj.h * sy;
          const isBig = obj.w >= 2 && obj.h >= 2;
          displayCtx.save();
          displayCtx.translate((obj.x - vpLeft) * sx, (obj.y - vpTop) * sy);
          displayCtx.rotate(obj.angle);
          displayCtx.strokeStyle = isBig ? 'rgba(255, 240, 205, 0.42)' : 'rgba(42, 30, 14, 0.48)';
          displayCtx.lineWidth = isBig ? bigLw : smallLw;
          displayCtx.strokeRect(-rw * 0.5, -rh * 0.5, rw, rh);
          displayCtx.restore();
        }

        // Pasada 4: destellos en cruz pixel art esporádicos sobre lingotes (sin shadowBlur)
        if (glints.length > 0) {
          displayCtx.fillStyle = '#ffffff';
          for (let i = 0; i < glints.length; i++) {
            const g = glints[i];
            const pxSize = Math.max(1, Math.round(g.size * 0.72));
            const gx = Math.round(g.x);
            const gy = Math.round(g.y);
            const half = Math.floor(pxSize / 2);
            displayCtx.globalAlpha = g.alpha;
            displayCtx.fillRect(gx - pxSize - half, gy - half, pxSize * 3, pxSize);
            displayCtx.fillRect(gx - half, gy - pxSize - half, pxSize, pxSize * 3);
          }
          displayCtx.globalAlpha = 1;
        }
        displayCtx.restore();
      }

      // Superponer el slime (con su taladro) por encima de los objetos rígidos
      const slimeRect = engine.renderSlimeOverlay(Math.max(1, Math.round(hSize)));
      if (prevSlimeRect) {
        slimeCtx.clearRect(prevSlimeRect.x, prevSlimeRect.y, prevSlimeRect.w, prevSlimeRect.h);
      }
      if (slimeRect) {
        slimeCtx.putImageData(engine.slimeImageData, 0, 0, slimeRect.x, slimeRect.y, slimeRect.w, slimeRect.h);
        const ssx = cw / viewW;
        const ssy = ch / viewH;
        displayCtx.drawImage(
          slimeOverlay,
          slimeRect.x,
          slimeRect.y,
          slimeRect.w,
          slimeRect.h,
          (slimeRect.x - v.panX) * ssx,
          (slimeRect.y - v.panY) * ssy,
          slimeRect.w * ssx,
          slimeRect.h * ssy
        );
      }
      prevSlimeRect = slimeRect;

      // Borde del tablero dentro de la ventana
      displayCtx.strokeStyle = '#3c362e';
      displayCtx.lineWidth = 1;
      displayCtx.strokeRect(
        (-v.panX * cw) / viewW - 0.5,
        (-v.panY * ch) / viewH - 0.5,
        (engine.width * cw) / viewW + 1,
        (engine.height * ch) / viewH + 1
      );

      // Indicador sutil del destino del slime o bloque objetivo de minado
      if (propsRef.current.slimeActive) {
        const sx = cw / viewW;
        const sy = ch / viewH;
        const sp = engine.getSlimePos();
        const web = engine.getSlimeWebState();
        if (web) {
          const x0 = (web.x0 - v.panX) * sx;
          const y0 = (web.y0 - v.panY) * sy;
          const x1 = (web.x1 - v.panX) * sx;
          const y1 = (web.y1 - v.panY) * sy;
          const scaleMin = Math.min(sx, sy);

          displayCtx.save();
          displayCtx.lineCap = 'round';
          // Halo celeste traslúcido estilo telaraña (recta y tensa)
          displayCtx.strokeStyle = 'rgba(135, 218, 255, 0.36)';
          displayCtx.lineWidth = Math.max(2, scaleMin * 0.58);
          displayCtx.beginPath();
          displayCtx.moveTo(x0, y0);
          displayCtx.lineTo(x1, y1);
          displayCtx.stroke();
          // Hebra central fina más luminosa
          displayCtx.strokeStyle = 'rgba(218, 245, 255, 0.68)';
          displayCtx.lineWidth = Math.max(0.9, scaleMin * 0.2);
          displayCtx.beginPath();
          displayCtx.moveTo(x0, y0);
          displayCtx.lineTo(x1, y1);
          displayCtx.stroke();
          // Anclaje sutil en el dedo
          displayCtx.fillStyle = 'rgba(186, 236, 255, 0.58)';
          displayCtx.beginPath();
          displayCtx.arc(x1, y1, Math.max(2, scaleMin * 0.55), 0, Math.PI * 2);
          displayCtx.fill();
          displayCtx.restore();
        }
        if (sp.targetX !== null && sp.targetY !== null) {
          const tx = (sp.targetX - v.panX) * sx;
          const ty = (sp.targetY - v.panY) * sy;
          const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
          displayCtx.save();
          displayCtx.strokeStyle = `rgba(110, 205, 255, ${0.3 + pulse * 0.35})`;
          displayCtx.lineWidth = Math.max(1, Math.min(sx, sy) * 0.25);
          displayCtx.beginPath();
          displayCtx.arc(tx, ty, Math.max(3, Math.min(sx, sy) * (1.2 + pulse * 0.6)), 0, Math.PI * 2);
          displayCtx.stroke();
          displayCtx.restore();
        }
        const mineTarget = engine.getSlimeMineTarget();
        if (mineTarget) {
          const pulse = 0.5 + 0.5 * Math.sin(now * 0.01);
          displayCtx.save();
          displayCtx.strokeStyle = `rgba(229, 169, 76, ${0.45 + pulse * 0.4})`;
          displayCtx.lineWidth = Math.max(1.25, Math.min(sx, sy) * 0.28);
          displayCtx.strokeRect(
            (mineTarget.tx - v.panX) * sx,
            (mineTarget.ty - v.panY) * sy,
            TILE_SIZE * sx,
            TILE_SIZE * sy
          );
          displayCtx.restore();
        }
      }

      // Destello y onda expansiva visual de explosiones de bomba
      const bombFlashes = engine.getBombFlashes();
      if (bombFlashes.length > 0) {
        const sx = cw / viewW;
        const sy = ch / viewH;
        const scale = Math.min(sx, sy);
        for (const f of bombFlashes) {
          const t = 1 - Math.max(0, f.life) / f.maxLife;
          const cx = (f.x - v.panX) * sx;
          const cy = (f.y - v.panY) * sy;
          const maxR = TILE_SIZE * 1.9 * scale;
          const r = maxR * (0.25 + 0.85 * t);
          const alpha = 1 - t;
          displayCtx.save();
          displayCtx.fillStyle = `rgba(255, 155, 55, ${(alpha * 0.42).toFixed(3)})`;
          displayCtx.beginPath();
          displayCtx.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
          displayCtx.fill();
          displayCtx.strokeStyle = `rgba(255, 232, 150, ${(alpha * 0.9).toFixed(3)})`;
          displayCtx.lineWidth = Math.max(1.5, scale * 0.7 * alpha);
          displayCtx.beginPath();
          displayCtx.arc(cx, cy, r, 0, Math.PI * 2);
          displayCtx.stroke();
          displayCtx.restore();
        }
      }

      // Círculo de ángulo mientras se apunta un láser (igual al de la gravedad)
      const aim = laserDragRef.current;
      const laser = aim?.moved ? engine.getLaserAim(aim.key) : null;
      if (laser) {
        const dpr = cw / Math.max(1, displayCanvas.getBoundingClientRect().width);
        const dx = Math.cos(laser.angle);
        const dy = Math.sin(laser.angle);
        displayCtx.save();
        displayCtx.translate(((laser.x - v.panX) * cw) / viewW, ((laser.y - v.panY) * ch) / viewH);
        displayCtx.scale(dpr, dpr);
        const ring = (color: string, width: number) => {
          displayCtx.strokeStyle = color;
          displayCtx.lineWidth = width;
          displayCtx.beginPath();
          displayCtx.arc(0, 0, 34, 0, Math.PI * 2);
          displayCtx.stroke();
        };
        ring('rgba(18, 17, 16, 0.72)', 6);
        ring('rgba(229, 169, 76, 0.6)', 1.25);
        displayCtx.strokeStyle = 'rgba(229, 169, 76, 0.55)';
        displayCtx.lineWidth = 1;
        displayCtx.beginPath();
        for (const [ux, uy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
          displayCtx.moveTo(ux * 34, uy * 34);
          displayCtx.lineTo(ux * 29, uy * 29);
        }
        displayCtx.stroke();
        displayCtx.strokeStyle = '#e5a94c';
        displayCtx.lineWidth = 1.5;
        displayCtx.beginPath();
        displayCtx.moveTo(dx * 18, dy * 18);
        displayCtx.lineTo(dx * 34, dy * 34);
        displayCtx.stroke();
        displayCtx.fillStyle = '#e5a94c';
        displayCtx.beginPath();
        displayCtx.arc(dx * 34, dy * 34, 3.2, 0, Math.PI * 2);
        displayCtx.fill();
        displayCtx.restore();
      }

      if (activeTool === 'portal') {
        const sx = cw / viewW;
        const sy = ch / viewH;
        displayCtx.save();
        displayCtx.strokeStyle = 'rgba(235, 235, 245, 0.75)';
        displayCtx.lineWidth = Math.max(1, Math.min(sx, sy) * 0.25);
        displayCtx.setLineDash([Math.min(sx, sy) * 1.5, Math.min(sx, sy)]);
        displayCtx.beginPath();
        for (const [ax, ay, bx, by] of engine.getPortalLinks()) {
          displayCtx.moveTo((ax - v.panX) * sx, (ay - v.panY) * sy);
          displayCtx.lineTo((bx - v.panX) * sx, (by - v.panY) * sy);
        }
        displayCtx.stroke();
        displayCtx.restore();
      }

      // Construcción gradual (PC y pantalla táctil): borde traslúcido delimitando el área + opacidad incremental
      const pendingSteps = pendingTouchRef.current?.session?.steps ?? [];
      if (buildQueueRef.current.length > 0 || pendingSteps.length > 0) {
        const scaleX = cw / viewW;
        const scaleY = ch / viewH;
        const items: Array<{ step: BuildStepPayload; progress: number }> = [];
        for (const s of buildQueueRef.current) {
          const t = now > s.startAt ? Math.min(1, (now - s.startAt) / BUILD_FADE_MS) : 0;
          items.push({ step: s, progress: t });
        }
        for (const s of pendingSteps) {
          items.push({ step: s, progress: 0 });
        }

        const cellSet = new Set<string>();
        for (const it of items) {
          cellSet.add(`${it.step.left},${it.step.top}`);
        }

        displayCtx.save();
        // 1. Área traslúcida y borde perimetral delimitando toda la zona trazada
        const borderWidth = Math.max(1.2, Math.min(scaleX, scaleY) * 0.32);
        for (const { step, progress } of items) {
          const [r, g, b] = step.rgb;
          const rx = (step.left - v.panX) * scaleX;
          const ry = (step.top - v.panY) * scaleY;
          const rw = TILE_SIZE * scaleX;
          const rh = TILE_SIZE * scaleY;

          // Relleno gradual: empieza traslúcido (0.14) y sube en orden hasta sólido
          const fillAlpha = 0.14 + 0.8 * progress;
          displayCtx.fillStyle = `rgba(${r}, ${g}, ${b}, ${fillAlpha.toFixed(3)})`;
          displayCtx.fillRect(rx, ry, rw, rh);

          // Borde traslúcido solo en los lados exteriores del área dibujada
          const edgeAlpha = progress > 0 ? 0.55 - 0.25 * progress : 0.45;
          displayCtx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${edgeAlpha.toFixed(3)})`;
          displayCtx.lineWidth = borderWidth;
          displayCtx.beginPath();
          if (!cellSet.has(`${step.left},${step.top - TILE_SIZE}`)) {
            displayCtx.moveTo(rx, ry);
            displayCtx.lineTo(rx + rw, ry);
          }
          if (!cellSet.has(`${step.left},${step.top + TILE_SIZE}`)) {
            displayCtx.moveTo(rx, ry + rh);
            displayCtx.lineTo(rx + rw, ry + rh);
          }
          if (!cellSet.has(`${step.left - TILE_SIZE},${step.top}`)) {
            displayCtx.moveTo(rx, ry);
            displayCtx.lineTo(rx, ry + rh);
          }
          if (!cellSet.has(`${step.left + TILE_SIZE},${step.top}`)) {
            displayCtx.moveTo(rx + rw, ry);
            displayCtx.lineTo(rx + rw, ry + rh);
          }
          displayCtx.stroke();
        }
        displayCtx.restore();
      }

      // Muros en espera por contener partículas: dibujar solo el contorno del cuadrante
      if (waitingTilesRef.current.size > 0) {
        const scaleX = cw / viewW;
        const scaleY = ch / viewH;
        const strokeScale = Math.min(scaleX, scaleY);
        displayCtx.save();
        displayCtx.setLineDash([Math.max(3, strokeScale * 1.15), Math.max(2, strokeScale * 0.85)]);
        for (const w of waitingTilesRef.current.values()) {
          const [r, g, b] = w.rgb;
          const isForgeWait = w.kind === 'snapshot' && w.snapshot.kind === 'forge';
          const wTop = isForgeWait ? w.top - TILE_SIZE : w.top;
          const rx = (w.left - v.panX) * scaleX;
          const ry = (wTop - v.panY) * scaleY;
          const rw = (isForgeWait ? TILE_SIZE * 2 : TILE_SIZE) * scaleX;
          const rh = (isForgeWait ? TILE_SIZE * 2 : TILE_SIZE) * scaleY;
          const inset = Math.min(rw, rh) * 0.08;
          displayCtx.strokeStyle = 'rgba(14, 13, 11, 0.72)';
          displayCtx.lineWidth = Math.max(2.2, strokeScale * 0.55);
          displayCtx.strokeRect(rx + inset, ry + inset, rw - inset * 2, rh - inset * 2);
          displayCtx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.95)`;
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.34);
          displayCtx.strokeRect(rx + inset, ry + inset, rw - inset * 2, rh - inset * 2);
        }
        displayCtx.restore();
      }

      // Contornos residuales tras borrar con la goma: desaparecen progresivamente en orden FIFO
      if (eraseOutlineQueueRef.current.length > 0) {
        const scaleX = cw / viewW;
        const scaleY = ch / viewH;
        const strokeScale = Math.min(scaleX, scaleY);
        const items = eraseOutlineQueueRef.current.map((e) => ({
          item: e,
          progress: now > e.startAt ? Math.min(1, (now - e.startAt) / ERASE_OUTLINE_FADE_MS) : 0,
        }));
        const activeTileSet = new Set<string>();
        for (const { item, progress } of items) {
          if (progress === 0 && item.width === TILE_SIZE && item.height === TILE_SIZE) {
            activeTileSet.add(`${item.left},${item.top}`);
          }
        }

        displayCtx.save();
        const lineW = Math.max(1.2, strokeScale * 0.34);
        const backW = Math.max(2.2, strokeScale * 0.56);
        for (const { item, progress } of items) {
          const [r, g, b] = item.rgb;
          const rx = (item.left - v.panX) * scaleX;
          const ry = (item.top - v.panY) * scaleY;
          const rw = item.width * scaleX;
          const rh = item.height * scaleY;
          const fade = progress === 0 ? 1 : 1 - progress;
          const flash = progress > 0 ? Math.sin(Math.min(1, progress * 1.4) * Math.PI) * 0.65 : 0;
          const cr = Math.round(r + (255 - r) * flash);
          const cg = Math.round(g + (255 - g) * flash);
          const cb = Math.round(b + (255 - b) * flash);

          const isSingleTile = item.width === TILE_SIZE && item.height === TILE_SIZE;
          if (!isSingleTile) {
            displayCtx.strokeStyle = `rgba(14, 13, 11, ${(0.72 * fade).toFixed(3)})`;
            displayCtx.lineWidth = backW;
            displayCtx.strokeRect(rx, ry, rw, rh);
            displayCtx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${(0.95 * fade).toFixed(3)})`;
            displayCtx.lineWidth = lineW;
            displayCtx.strokeRect(rx, ry, rw, rh);
            continue;
          }

          const hasUp = activeTileSet.has(`${item.left},${item.top - TILE_SIZE}`);
          const hasDown = activeTileSet.has(`${item.left},${item.top + TILE_SIZE}`);
          const hasLeft = activeTileSet.has(`${item.left - TILE_SIZE},${item.top}`);
          const hasRight = activeTileSet.has(`${item.left + TILE_SIZE},${item.top}`);
          if (hasUp && hasDown && hasLeft && hasRight) continue;

          const drawPerimeter = () => {
            displayCtx.beginPath();
            if (!hasUp) {
              displayCtx.moveTo(rx, ry);
              displayCtx.lineTo(rx + rw, ry);
            }
            if (!hasDown) {
              displayCtx.moveTo(rx, ry + rh);
              displayCtx.lineTo(rx + rw, ry + rh);
            }
            if (!hasLeft) {
              displayCtx.moveTo(rx, ry);
              displayCtx.lineTo(rx, ry + rh);
            }
            if (!hasRight) {
              displayCtx.moveTo(rx + rw, ry);
              displayCtx.lineTo(rx + rw, ry + rh);
            }
            displayCtx.stroke();
          };

          displayCtx.strokeStyle = `rgba(14, 13, 11, ${(0.72 * fade).toFixed(3)})`;
          displayCtx.lineWidth = backW;
          drawPerimeter();
          displayCtx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${(0.95 * fade).toFixed(3)})`;
          displayCtx.lineWidth = lineW;
          drawPerimeter();
        }
        displayCtx.restore();
      }

      // Selector: área punteada activa, rectángulo mientras se arrastra y vista previa de copiar/mover
      {
        const sel = selectorRef.current;
        const scaleX = cw / viewW;
        const scaleY = ch / viewH;
        const strokeScale = Math.min(scaleX, scaleY);
        const dashA = Math.max(4, strokeScale * 1.4);
        const dashB = Math.max(3, strokeScale * 1.1);
        const drawDashedBox = (
          left: number,
          top: number,
          w: number,
          h: number,
          stroke: string,
          fill: string | null,
          lineWidth: number
        ) => {
          const rx = (left - v.panX) * scaleX;
          const ry = (top - v.panY) * scaleY;
          const rw = w * scaleX;
          const rh = h * scaleY;
          displayCtx.save();
          if (fill) {
            displayCtx.fillStyle = fill;
            displayCtx.fillRect(rx, ry, rw, rh);
          }
          displayCtx.setLineDash([dashA, dashB]);
          displayCtx.lineDashOffset = -(now * 0.015);
          displayCtx.strokeStyle = 'rgba(10, 10, 10, 0.75)';
          displayCtx.lineWidth = lineWidth + 1.4;
          displayCtx.strokeRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = stroke;
          displayCtx.lineWidth = lineWidth;
          displayCtx.strokeRect(rx, ry, rw, rh);
          displayCtx.restore();
        };

        if (sel.drawing) {
          const left = Math.min(sel.drawing.startCol, sel.drawing.curCol);
          const right = Math.max(sel.drawing.startCol, sel.drawing.curCol);
          const top = Math.min(sel.drawing.startRow, sel.drawing.curRow);
          const bottom = Math.max(sel.drawing.startRow, sel.drawing.curRow);
          drawDashedBox(
            left,
            top,
            right - left + TILE_SIZE,
            bottom - top + TILE_SIZE,
            'rgba(245, 204, 71, 0.96)',
            'rgba(245, 204, 71, 0.1)',
            Math.max(1.5, strokeScale * 0.36)
          );
        } else if (sel.selection) {
          const sRect = sel.selection;
          const isMovingSource = sel.pending?.mode === 'move';
          drawDashedBox(
            sRect.left,
            sRect.top,
            sRect.right - sRect.left + TILE_SIZE,
            sRect.bottom - sRect.top + TILE_SIZE,
            isMovingSource ? 'rgba(160, 166, 176, 0.7)' : 'rgba(96, 205, 255, 0.95)',
            isMovingSource ? 'rgba(14, 13, 11, 0.32)' : 'rgba(56, 189, 248, 0.08)',
            Math.max(1.5, strokeScale * 0.36)
          );
        }

        const confirmEl = confirmBarRef.current;
        if (sel.pending) {
          const pend = sel.pending;
          displayCtx.save();
          for (const blk of pend.sourceBlocks) {
            const [r, g, b] = blk.rgb;
            const isForge = blk.snapshot.kind === 'forge';
            const bx = (pend.destLeft + blk.relX - v.panX) * scaleX;
            const by = (pend.destTop + blk.relY - (isForge ? TILE_SIZE : 0) - v.panY) * scaleY;
            const bw = (isForge ? TILE_SIZE * 2 : TILE_SIZE) * scaleX;
            const bh = (isForge ? TILE_SIZE * 2 : TILE_SIZE) * scaleY;
            displayCtx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.58)`;
            displayCtx.fillRect(bx, by, bw, bh);
            displayCtx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.92)`;
            displayCtx.lineWidth = Math.max(1, strokeScale * 0.2);
            displayCtx.strokeRect(bx + 0.5, by + 0.5, Math.max(1, bw - 1), Math.max(1, bh - 1));
          }
          displayCtx.restore();

          drawDashedBox(
            pend.destLeft,
            pend.destTop,
            pend.wTiles,
            pend.hTiles,
            'rgba(74, 222, 128, 0.98)',
            'rgba(34, 197, 94, 0.1)',
            Math.max(1.8, strokeScale * 0.42)
          );

          if (confirmEl) {
            const rect = displayCanvas.getBoundingClientRect();
            const cssSx = rect.width / viewW;
            const cssSy = rect.height / viewH;
            const boxRight = (pend.destLeft + pend.wTiles - v.panX) * cssSx;
            const boxBottom = (pend.destTop + pend.hTiles - v.panY) * cssSy;
            const boxTop = (pend.destTop - v.panY) * cssSy;
            const barW = 76;
            const barH = 34;
            const targetX = Math.max(8, Math.min(rect.width - barW - 8, boxRight - barW));
            const targetY =
              boxBottom + barH + 10 <= rect.height
                ? boxBottom + 6
                : Math.max(8, boxTop - barH - 6);
            confirmEl.style.left = `${Math.round(targetX)}px`;
            confirmEl.style.top = `${Math.round(targetY)}px`;
          }
        }
      }

      if (
        activeTool !== null &&
        activeTool !== 'selector' &&
        (p.inside || p.active) &&
        !pinchRef.current &&
        !panDragRef.current &&
        p.gridX !== null &&
        p.gridY !== null
      ) {
        const scaleX = cw / viewW;
        const scaleY = ch / viewH;
        const strokeScale = Math.min(scaleX, scaleY);
        let left = 0;
        let top = 0;
        let drawSize = TILE_SIZE;

        if (activeTool === 'wall' || activeTool === 'terrain' || activeTool === 'drill' || activeTool === 'laser' || activeTool === 'bomb' || activeTool === 'conveyor' || activeTool === 'hopper' || activeTool === 'sieve' || activeTool === 'emitter' || activeTool === 'portal' || activeTool === 'sign' || activeTool === 'gate' || activeTool === 'reducer' || activeTool === 'plant') {
          let reticleX = p.gridX;
          let reticleY = p.gridY;
          const activeAnchor = p.buildSession?.tileAnchor ?? pendingTouchRef.current?.session?.tileAnchor ?? null;
          if (activeAnchor && (p.active || pendingTouchRef.current)) {
            const resolved = resolveTileLaneCoords(activeAnchor, p.gridX, p.gridY, false);
            reticleX = resolved.x;
            reticleY = resolved.y;
          }
          const origin = SandEngine.getTileOrigin(reticleX, reticleY, engine.height);
          left = origin.left;
          top = origin.top;
          drawSize = TILE_SIZE;
        } else if (activeTool === 'buffer') {
          const origin = engine.bufferOrigin(p.gridX, p.gridY);
          left = origin.left;
          top = origin.top;
          drawSize = BUFFER_SIZE;
        } else if (activeTool === 'forge') {
          const origin = engine.forgeOrigin(p.gridX, p.gridY);
          left = origin.left;
          top = origin.top - TILE_SIZE;
          drawSize = TILE_SIZE * 2;
        } else if (activeTool === 'chest') {
          const origin = engine.chestOrigin(p.gridX, p.gridY);
          left = origin.left;
          top = origin.top - TILE_SIZE;
          drawSize = CHEST_SIZE;
        } else if (activeTool === 'vortex') {
          const origin = engine.vortexOrigin(p.gridX, p.gridY);
          left = origin.left;
          top = origin.top;
          drawSize = VORTEX_SIZE;
        } else if (activeTool === 'hand' || activeTool === 'eraser') {
          const brush = activeTool === 'hand' ? hSize : eSize;
          drawSize = Math.max(1, Math.round(brush));
          const origin = SandEngine.getSquareOrigin(p.gridX, p.gridY, drawSize);
          left = origin.left;
          top = origin.top;
        } else {
          drawSize = TILE_SIZE;
          const origin = SandEngine.getSquareOrigin(p.gridX, p.gridY, drawSize);
          left = origin.left;
          top = origin.top;
        }

        const rx = (left - v.panX) * scaleX;
        const ry = (top - v.panY) * scaleY;
        const rw = drawSize * scaleX;
        const rh = drawSize * scaleY;

        displayCtx.save();
        if (activeTool === 'sand') {
          displayCtx.fillStyle = 'rgba(229, 169, 76, 0.14)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 1)]);
          displayCtx.strokeStyle = 'rgba(229, 169, 76, 0.85)';
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.35);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'water') {
          displayCtx.fillStyle = 'rgba(57, 144, 214, 0.16)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 1)]);
          displayCtx.strokeStyle = 'rgba(84, 174, 240, 0.9)';
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.35);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'snow') {
          displayCtx.fillStyle = 'rgba(228, 236, 244, 0.14)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 1)]);
          displayCtx.strokeStyle = 'rgba(232, 238, 244, 0.85)';
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.35);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'lava') {
          displayCtx.fillStyle = 'rgba(236, 98, 30, 0.16)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 1)]);
          displayCtx.strokeStyle = 'rgba(244, 132, 38, 0.9)';
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.35);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'steam') {
          displayCtx.fillStyle = 'rgba(198, 210, 220, 0.14)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 1)]);
          displayCtx.strokeStyle = 'rgba(210, 222, 232, 0.82)';
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.35);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'oil') {
          displayCtx.fillStyle = 'rgba(72, 34, 108, 0.28)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 1)]);
          displayCtx.strokeStyle = 'rgba(148, 88, 210, 0.9)';
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.35);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (
          activeTool === 'leaves' ||
          activeTool === 'coal' ||
          activeTool === 'rock' ||
          activeTool === 'gold' ||
          activeTool === 'quartz' ||
          activeTool === 'iron' ||
          activeTool === 'copper' ||
          activeTool === 'obsidian' ||
          activeTool === 'compost' ||
          activeTool === 'fertilizer' ||
          activeTool === 'dry_fertilizer' ||
          activeTool === 'molten_gold' ||
          activeTool === 'molten_quartz' ||
          activeTool === 'molten_iron' ||
          activeTool === 'molten_copper' ||
          activeTool === 'molten_obsidian' ||
          activeTool === 'mud' ||
          activeTool === 'acid' ||
          activeTool === 'gas'
        ) {
          displayCtx.fillStyle = FILTER_PREVIEW_COLOR[activeTool];
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle =
            activeTool === 'leaves'
              ? 'rgba(130, 205, 100, 0.9)'
              : activeTool === 'coal'
                ? 'rgba(165, 165, 170, 0.9)'
                : activeTool === 'rock'
                  ? 'rgba(196, 134, 78, 0.9)'
                  : activeTool === 'gold'
                    ? 'rgba(255, 220, 88, 0.92)'
                    : activeTool === 'quartz'
                      ? 'rgba(242, 236, 252, 0.92)'
                      : activeTool === 'iron'
                        ? 'rgba(186, 198, 212, 0.92)'
                        : activeTool === 'copper'
                          ? 'rgba(232, 148, 86, 0.92)'
                          : activeTool === 'obsidian'
                            ? 'rgba(148, 52, 68, 0.92)'
                            : activeTool === 'molten_gold'
                              ? 'rgba(255, 232, 92, 0.95)'
                              : activeTool === 'molten_quartz'
                                ? 'rgba(250, 198, 218, 0.95)'
                                : activeTool === 'molten_iron'
                                  ? 'rgba(210, 102, 56, 0.95)'
                                  : activeTool === 'molten_copper'
                                    ? 'rgba(255, 218, 158, 0.95)'
                                    : activeTool === 'molten_obsidian'
                                      ? 'rgba(214, 62, 56, 0.95)'
                                      : activeTool === 'mud'
                                        ? 'rgba(160, 112, 72, 0.92)'
                                        : activeTool === 'compost'
                                          ? 'rgba(72, 138, 62, 0.9)'
                                          : activeTool === 'fertilizer'
                                            ? 'rgba(138, 96, 56, 0.92)'
                                            : activeTool === 'dry_fertilizer'
                                              ? 'rgba(198, 174, 138, 0.92)'
                                              : 'rgba(200, 230, 80, 0.9)';
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.35);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'mix') {
          const grad = displayCtx.createLinearGradient(rx, ry, rx + rw, ry + rh);
          grad.addColorStop(0, 'rgba(255, 98, 200, 0.22)');
          grad.addColorStop(0.5, 'rgba(92, 232, 255, 0.22)');
          grad.addColorStop(1, 'rgba(255, 222, 96, 0.22)');
          displayCtx.fillStyle = grad;
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 1)]);
          displayCtx.strokeStyle = 'rgba(244, 152, 255, 0.92)';
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.35);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'forge') {
          displayCtx.fillStyle = 'rgba(245, 215, 110, 0.16)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = p.active ? '#f2ece1' : 'rgba(245, 215, 110, 0.92)';
          displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.35);
          displayCtx.strokeRect(rx, ry, rw, rh);
          // Flecha hacia la salida
          const dir = lastForgeDirRef.current;
          displayCtx.translate(rx + rw / 2, ry + rh / 2);
          displayCtx.rotate({ right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }[dir]);
          displayCtx.fillStyle = 'rgba(245, 215, 110, 0.92)';
          displayCtx.beginPath();
          displayCtx.moveTo(rw * 0.42, 0);
          displayCtx.lineTo(rw * 0.14, -rw * 0.22);
          displayCtx.lineTo(rw * 0.14, rw * 0.22);
          displayCtx.closePath();
          displayCtx.fill();
        } else if (activeTool === 'chest') {
          displayCtx.fillStyle = 'rgba(229, 169, 76, 0.2)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = p.active ? '#fff5d6' : 'rgba(248, 212, 92, 0.95)';
          displayCtx.lineWidth = Math.max(1.5, strokeScale * 0.36);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'vortex') {
          const vd = vortexDragRef.current;
          const traceOctagon = (ox: number, oy: number, ow: number, oh: number) => {
            const cut = ow * 0.29;
            displayCtx.beginPath();
            displayCtx.moveTo(ox + cut, oy);
            displayCtx.lineTo(ox + ow - cut, oy);
            displayCtx.lineTo(ox + ow, oy + cut);
            displayCtx.lineTo(ox + ow, oy + oh - cut);
            displayCtx.lineTo(ox + ow - cut, oy + oh);
            displayCtx.lineTo(ox + cut, oy + oh);
            displayCtx.lineTo(ox, oy + oh - cut);
            displayCtx.lineTo(ox, oy + cut);
            displayCtx.closePath();
          };
          const drawVortexCross = (ox: number, oy: number, ow: number, oh: number) => {
            const pad = Math.min(ow, oh) * 0.24;
            displayCtx.beginPath();
            displayCtx.moveTo(ox + pad, oy + pad);
            displayCtx.lineTo(ox + ow - pad, oy + oh - pad);
            displayCtx.moveTo(ox + ow - pad, oy + pad);
            displayCtx.lineTo(ox + pad, oy + oh - pad);
            displayCtx.stroke();
          };
          const drawActionAura = (worldX: number, worldY: number, color: string) => {
            const margin = (VORTEX_ACTION_SIZE - VORTEX_SIZE) / 2;
            const ax = (worldX - margin - v.panX) * scaleX;
            const ay = (worldY - margin - v.panY) * scaleY;
            const aw = VORTEX_ACTION_SIZE * scaleX;
            const ah = VORTEX_ACTION_SIZE * scaleY;
            displayCtx.save();
            displayCtx.setLineDash([Math.max(4, strokeScale * 1.1), Math.max(3, strokeScale * 0.9)]);
            displayCtx.strokeStyle = color;
            displayCtx.lineWidth = Math.max(1.1, strokeScale * 0.28);
            displayCtx.strokeRect(ax, ay, aw, ah);
            displayCtx.restore();
          };
          if (vd) {
            const vx = (vd.curLeft - v.panX) * scaleX;
            const vy = (vd.curTop - v.panY) * scaleY;
            const vw = VORTEX_SIZE * scaleX;
            const vh = VORTEX_SIZE * scaleY;
            if (vd.mode === 'move') {
              const sourceVortex = engine.vortexAt(vd.sourceTx, vd.sourceTy);
              if (vd.moved && (vd.curLeft !== vd.sourceTx || vd.curTop !== vd.sourceTy)) {
                const ox = (vd.sourceTx - v.panX) * scaleX;
                const oy = (vd.sourceTy - v.panY) * scaleY;
                displayCtx.save();
                displayCtx.setLineDash([Math.max(3, strokeScale * 0.9), Math.max(3, strokeScale * 0.9)]);
                displayCtx.strokeStyle = 'rgba(167, 139, 250, 0.42)';
                displayCtx.lineWidth = Math.max(1.1, strokeScale * 0.25);
                traceOctagon(ox, oy, vw, vh);
                displayCtx.stroke();
                displayCtx.restore();
              }
              const overlap = engine.hasVortexOverlap(vd.curLeft, vd.curTop, sourceVortex);
              if (!overlap) drawActionAura(vd.curLeft, vd.curTop, 'rgba(167, 139, 250, 0.55)');
              traceOctagon(vx, vy, vw, vh);
              displayCtx.fillStyle = overlap ? 'rgba(239, 68, 68, 0.26)' : 'rgba(124, 58, 237, 0.26)';
              displayCtx.fill();
              displayCtx.save();
              displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 0.9)]);
              displayCtx.strokeStyle = overlap ? '#fca5a5' : '#ede9fe';
              displayCtx.lineWidth = Math.max(1.6, strokeScale * 0.38);
              displayCtx.stroke();
              displayCtx.restore();
            } else if (vd.mode === 'place') {
              const isDelete = vd.deleteTarget !== null;
              const isInvalid = !isDelete && engine.hasVortexOverlap(vd.curLeft, vd.curTop);
              if (!isDelete && !isInvalid) drawActionAura(vd.curLeft, vd.curTop, 'rgba(167, 139, 250, 0.52)');
              traceOctagon(vx, vy, vw, vh);
              displayCtx.fillStyle = isDelete
                ? 'rgba(239, 68, 68, 0.36)'
                : isInvalid
                  ? 'rgba(239, 68, 68, 0.22)'
                  : 'rgba(124, 58, 237, 0.24)';
              displayCtx.fill();
              displayCtx.save();
              if (!isDelete) {
                displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 0.9)]);
              }
              displayCtx.strokeStyle = isDelete ? '#f87171' : isInvalid ? '#fca5a5' : '#ede9fe';
              displayCtx.lineWidth = Math.max(1.6, strokeScale * 0.38);
              displayCtx.stroke();
              if (isDelete) {
                displayCtx.strokeStyle = 'rgba(254, 202, 202, 0.92)';
                displayCtx.lineWidth = Math.max(1.6, strokeScale * 0.4);
                drawVortexCross(vx, vy, vw, vh);
              }
              displayCtx.restore();
            } else {
              const locked = vd.deleteTarget !== null;
              traceOctagon(vx, vy, vw, vh);
              displayCtx.fillStyle = locked ? 'rgba(239, 68, 68, 0.38)' : 'rgba(239, 68, 68, 0.22)';
              displayCtx.fill();
              displayCtx.save();
              if (!locked) {
                displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 0.9)]);
              }
              displayCtx.strokeStyle = locked ? '#ef4444' : '#fca5a5';
              displayCtx.lineWidth = Math.max(1.6, strokeScale * 0.38);
              displayCtx.stroke();
              displayCtx.strokeStyle = locked ? 'rgba(254, 202, 202, 0.95)' : 'rgba(252, 165, 165, 0.65)';
              displayCtx.lineWidth = Math.max(1.5, strokeScale * 0.38);
              drawVortexCross(vx, vy, vw, vh);
              displayCtx.restore();
            }
          } else {
            const hasStock = canPlaceTool('vortex');
            const over = engine.vortexAtPixel(p.gridX, p.gridY);
            if (!hasStock) {
              if (over) {
                const ox = (over.tx - v.panX) * scaleX;
                const oy = (over.ty - v.panY) * scaleY;
                traceOctagon(ox, oy, rw, rh);
                displayCtx.fillStyle = 'rgba(124, 58, 237, 0.14)';
                displayCtx.fill();
                displayCtx.save();
                displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 0.9)]);
                displayCtx.strokeStyle = 'rgba(196, 181, 253, 0.85)';
                displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.34);
                displayCtx.stroke();
                displayCtx.restore();
              } else {
                traceOctagon(rx, ry, rw, rh);
                displayCtx.fillStyle = 'rgba(239, 68, 68, 0.16)';
                displayCtx.fill();
                displayCtx.save();
                displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 0.9)]);
                displayCtx.strokeStyle = 'rgba(248, 113, 113, 0.85)';
                displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.34);
                displayCtx.stroke();
                displayCtx.restore();
              }
            } else if (over) {
              const ox = (over.tx - v.panX) * scaleX;
              const oy = (over.ty - v.panY) * scaleY;
              traceOctagon(ox, oy, rw, rh);
              displayCtx.fillStyle = 'rgba(124, 58, 237, 0.16)';
              displayCtx.fill();
              displayCtx.save();
              displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 0.9)]);
              displayCtx.strokeStyle = 'rgba(196, 181, 253, 0.92)';
              displayCtx.lineWidth = Math.max(1.5, strokeScale * 0.36);
              displayCtx.stroke();
              displayCtx.restore();
            } else {
              const overlap = engine.hasVortexOverlap(left, top);
              if (!overlap) drawActionAura(left, top, 'rgba(167, 139, 250, 0.52)');
              traceOctagon(rx, ry, rw, rh);
              displayCtx.fillStyle = overlap ? 'rgba(239, 68, 68, 0.22)' : 'rgba(124, 58, 237, 0.2)';
              displayCtx.fill();
              displayCtx.strokeStyle = overlap ? '#fca5a5' : 'rgba(196, 181, 253, 0.95)';
              displayCtx.lineWidth = Math.max(1.6, strokeScale * 0.38);
              displayCtx.stroke();
            }
          }
        } else if (activeTool === 'buffer') {
          const bd = bufferDragRef.current;
          const drawDeleteCross = (x: number, y: number, w: number, h: number) => {
            const pad = Math.min(w, h) * 0.22;
            displayCtx.beginPath();
            displayCtx.moveTo(x + pad, y + pad);
            displayCtx.lineTo(x + w - pad, y + h - pad);
            displayCtx.moveTo(x + w - pad, y + pad);
            displayCtx.lineTo(x + pad, y + h - pad);
            displayCtx.stroke();
          };
          if (bd) {
            const bx = (bd.curLeft - v.panX) * scaleX;
            const by = (bd.curTop - v.panY) * scaleY;
            const bw = BUFFER_SIZE * scaleX;
            const bh = BUFFER_SIZE * scaleY;
            if (bd.mode === 'move') {
              if (bd.curLeft !== bd.sourceTx || bd.curTop !== bd.sourceTy) {
                const ox = (bd.sourceTx - v.panX) * scaleX;
                const oy = (bd.sourceTy - v.panY) * scaleY;
                displayCtx.save();
                displayCtx.setLineDash([Math.max(3, strokeScale * 0.9), Math.max(3, strokeScale * 0.9)]);
                displayCtx.strokeStyle = 'rgba(52, 211, 153, 0.38)';
                displayCtx.lineWidth = Math.max(1.1, strokeScale * 0.25);
                displayCtx.strokeRect(ox, oy, bw, bh);
                displayCtx.restore();
              }
              const overlap = engine.hasBufferBlockOverlap(bd.curLeft, bd.curTop, { tx: bd.sourceTx, ty: bd.sourceTy });
              displayCtx.fillStyle = overlap ? 'rgba(239, 68, 68, 0.26)' : 'rgba(16, 185, 129, 0.3)';
              displayCtx.fillRect(bx, by, bw, bh);
              displayCtx.save();
              displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 0.9)]);
              displayCtx.strokeStyle = overlap ? '#fca5a5' : '#d1fae5';
              displayCtx.lineWidth = Math.max(1.5, strokeScale * 0.38);
              displayCtx.strokeRect(bx, by, bw, bh);
              displayCtx.restore();
            } else if (bd.mode === 'place') {
              const isDelete = bd.deleteTarget !== null;
              const isInvalid = !isDelete && engine.hasBufferBlockOverlap(bd.curLeft, bd.curTop);
              displayCtx.fillStyle = isDelete
                ? 'rgba(239, 68, 68, 0.36)'
                : isInvalid
                  ? 'rgba(239, 68, 68, 0.22)'
                  : 'rgba(16, 185, 129, 0.26)';
              displayCtx.fillRect(bx, by, bw, bh);
              displayCtx.save();
              if (!isDelete) {
                displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 0.9)]);
              }
              displayCtx.strokeStyle = isDelete ? '#f87171' : isInvalid ? '#fca5a5' : '#d1fae5';
              displayCtx.lineWidth = Math.max(1.5, strokeScale * 0.38);
              displayCtx.strokeRect(bx, by, bw, bh);
              if (isDelete) {
                displayCtx.strokeStyle = 'rgba(254, 202, 202, 0.92)';
                displayCtx.lineWidth = Math.max(1.6, strokeScale * 0.4);
                drawDeleteCross(bx, by, bw, bh);
              }
              displayCtx.restore();
            } else {
              const locked = bd.deleteTarget !== null;
              displayCtx.fillStyle = locked ? 'rgba(239, 68, 68, 0.38)' : 'rgba(239, 68, 68, 0.22)';
              displayCtx.fillRect(bx, by, bw, bh);
              displayCtx.save();
              if (!locked) {
                displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 0.9)]);
              }
              displayCtx.strokeStyle = locked ? '#ef4444' : '#fca5a5';
              displayCtx.lineWidth = Math.max(1.5, strokeScale * 0.38);
              displayCtx.strokeRect(bx, by, bw, bh);
              displayCtx.strokeStyle = locked ? 'rgba(254, 202, 202, 0.95)' : 'rgba(252, 165, 165, 0.65)';
              displayCtx.lineWidth = Math.max(1.5, strokeScale * 0.38);
              drawDeleteCross(bx, by, bw, bh);
              displayCtx.restore();
            }
          } else {
            const hasStock = canPlaceTool('buffer');
            if (!hasStock) {
              const over = engine.getBufferBlockAt(p.gridX, p.gridY);
              if (over) {
                const ox = (over.tx - v.panX) * scaleX;
                const oy = (over.ty - v.panY) * scaleY;
                displayCtx.fillStyle = 'rgba(16, 185, 129, 0.14)';
                displayCtx.fillRect(ox, oy, rw, rh);
                displayCtx.save();
                displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 0.9)]);
                displayCtx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
                displayCtx.lineWidth = Math.max(1.3, strokeScale * 0.34);
                displayCtx.strokeRect(ox, oy, rw, rh);
                displayCtx.restore();
              } else {
                displayCtx.fillStyle = 'rgba(239, 68, 68, 0.16)';
                displayCtx.fillRect(rx, ry, rw, rh);
                displayCtx.save();
                displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 0.9)]);
                displayCtx.strokeStyle = 'rgba(248, 113, 113, 0.85)';
                displayCtx.lineWidth = Math.max(1.3, strokeScale * 0.34);
                displayCtx.strokeRect(rx, ry, rw, rh);
                displayCtx.restore();
              }
            } else {
              const over = engine.getBufferBlockAt(p.gridX, p.gridY);
              if (over) {
                const ox = (over.tx - v.panX) * scaleX;
                const oy = (over.ty - v.panY) * scaleY;
                displayCtx.fillStyle = 'rgba(16, 185, 129, 0.16)';
                displayCtx.fillRect(ox, oy, rw, rh);
                displayCtx.save();
                displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 0.9)]);
                displayCtx.strokeStyle = 'rgba(110, 231, 183, 0.9)';
                displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.35);
                displayCtx.strokeRect(ox, oy, rw, rh);
                displayCtx.restore();
              } else {
                const overlap = engine.hasBufferBlockOverlap(left, top);
                displayCtx.fillStyle = overlap ? 'rgba(239, 68, 68, 0.22)' : 'rgba(16, 185, 129, 0.22)';
                displayCtx.fillRect(rx, ry, rw, rh);
                displayCtx.save();
                displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 0.9)]);
                displayCtx.strokeStyle = overlap ? '#fca5a5' : 'rgba(52, 211, 153, 0.95)';
                displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.35);
                displayCtx.strokeRect(rx, ry, rw, rh);
                displayCtx.restore();
              }
            }
          }
        } else if (activeTool === 'wall' || activeTool === 'laser') {
          displayCtx.fillStyle = 'rgba(168, 161, 152, 0.2)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = p.active ? '#f2ece1' : 'rgba(220, 213, 201, 0.88)';
          displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.35);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'bomb') {
          // Marco 3×3 punteado indicando el radio de explosión y cuadro 5×5 de la bomba
          displayCtx.save();
          displayCtx.setLineDash([4, 3]);
          displayCtx.strokeStyle = 'rgba(249, 115, 22, 0.75)';
          displayCtx.lineWidth = Math.max(1.1, strokeScale * 0.25);
          displayCtx.strokeRect(rx - rw, ry - rh, rw * 3, rh * 3);
          displayCtx.restore();
          displayCtx.fillStyle = 'rgba(249, 115, 22, 0.2)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = p.active ? '#fff0d6' : 'rgba(255, 168, 88, 0.95)';
          displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.35);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'terrain') {
          displayCtx.fillStyle = FILTER_PREVIEW_COLOR[propsRef.current.terrainElement];
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = p.active ? '#f2ece1' : 'rgba(220, 213, 201, 0.88)';
          displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.35);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'drill') {
          // Marco sobre el bloque apuntado y un taladro cónico gris con helicoides giratorios
          displayCtx.strokeStyle = 'rgba(242, 236, 225, 0.85)';
          displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.3);
          displayCtx.strokeRect(rx, ry, rw, rh);
          const u = Math.max(16, strokeScale * 5.2);
          const len = u * 0.86;
          const jitter = p.active ? Math.sin(now / 18) * u * 0.045 : 0;
          const phase = p.active ? ((now / 70) % 1) : 0;
          displayCtx.save();
          displayCtx.translate(rx + rw * 0.5, ry + rh * 0.5);
          displayCtx.rotate((Math.PI * 3) / 4); // Punta orientada hacia abajo-izquierda al centro del bloque
          displayCtx.translate(-len + jitter, 0);
          // Collarín metálico en la base
          displayCtx.fillStyle = '#5f6773';
          displayCtx.strokeStyle = '#181a1f';
          displayCtx.lineWidth = Math.max(1.2, u * 0.07);
          displayCtx.beginPath();
          displayCtx.rect(-u * 0.14, -u * 0.3, u * 0.22, u * 0.6);
          displayCtx.fill();
          displayCtx.stroke();
          // Cuerpo cónico gris del taladro
          const halfBase = u * 0.31;
          displayCtx.save();
          displayCtx.beginPath();
          displayCtx.moveTo(0, -halfBase);
          displayCtx.lineTo(len, 0);
          displayCtx.lineTo(0, halfBase);
          displayCtx.closePath();
          const grad = displayCtx.createLinearGradient(0, -halfBase, 0, halfBase);
          grad.addColorStop(0, '#dde4ee');
          grad.addColorStop(0.45, '#9aa3b0');
          grad.addColorStop(1, '#4f5661');
          displayCtx.fillStyle = grad;
          displayCtx.fill();
          displayCtx.clip();
          // Helicoides giratorios estilo tornillo
          displayCtx.strokeStyle = '#252a32';
          displayCtx.lineWidth = Math.max(1.2, u * 0.09);
          for (let k = -1; k <= 4; k++) {
            const sx = (k + phase) * (len / 4);
            displayCtx.beginPath();
            displayCtx.moveTo(sx - u * 0.1, -halfBase);
            displayCtx.lineTo(sx + u * 0.12, halfBase);
            displayCtx.stroke();
          }
          displayCtx.strokeStyle = 'rgba(236, 242, 248, 0.72)';
          displayCtx.lineWidth = Math.max(0.8, u * 0.04);
          for (let k = -1; k <= 4; k++) {
            const sx = (k + phase) * (len / 4) + u * 0.05;
            displayCtx.beginPath();
            displayCtx.moveTo(sx - u * 0.1, -halfBase);
            displayCtx.lineTo(sx + u * 0.12, halfBase);
            displayCtx.stroke();
          }
          displayCtx.restore();
          // Contorno triangular nítido
          displayCtx.beginPath();
          displayCtx.moveTo(0, -halfBase);
          displayCtx.lineTo(len, 0);
          displayCtx.lineTo(0, halfBase);
          displayCtx.closePath();
          displayCtx.strokeStyle = '#181a1f';
          displayCtx.lineWidth = Math.max(1.2, u * 0.075);
          displayCtx.lineJoin = 'round';
          displayCtx.stroke();
          displayCtx.restore();

          // X roja en la punta cuando el nivel no alcanza
          if (engine.isDrillBlocked(p.gridX, p.gridY)) {
            const xc = rx + rw * 0.5;
            const yc = ry + rh * 0.5;
            const arm = Math.max(5, strokeScale * 1.6);
            displayCtx.beginPath();
            displayCtx.moveTo(xc - arm, yc - arm);
            displayCtx.lineTo(xc + arm, yc + arm);
            displayCtx.moveTo(xc + arm, yc - arm);
            displayCtx.lineTo(xc - arm, yc + arm);
            displayCtx.strokeStyle = '#ef4444';
            displayCtx.lineWidth = Math.max(2.5, strokeScale * 0.7);
            displayCtx.stroke();
          }
        } else if (activeTool === 'conveyor') {
          const activeFilters = propsRef.current.filterElements;
          if (activeFilters.length > 0) {
            displayCtx.fillStyle = FILTER_PREVIEW_COLOR[activeFilters[0]];
            displayCtx.fillRect(rx, ry, rw, rh);
            displayCtx.strokeStyle = p.active ? '#ef4444' : 'rgba(174, 180, 190, 0.92)';
            displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.36);
            displayCtx.strokeRect(rx, ry, rw, rh);
          } else {
            displayCtx.fillStyle = 'rgba(239, 68, 68, 0.12)';
            displayCtx.fillRect(rx, ry, rw, rh);
            displayCtx.strokeStyle = p.active ? '#ef4444' : 'rgba(242, 236, 225, 0.9)';
            displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.35);
            displayCtx.strokeRect(rx, ry, rw, rh);
          }

          // Tiny directional arrow chevron above the 5x5 conveyor/filter reticle
          const dir = p.active && p.tileAnchor ? p.tileAnchor.dir : lastConveyorDirRef.current;
          const cx = rx + rw / 2;
          const cy = ry - Math.max(6, strokeScale * 1.8);
          const arm = Math.max(3.5, strokeScale * 1.1);
          displayCtx.beginPath();
          displayCtx.moveTo(cx - dir * arm * 0.5, cy - arm * 0.8);
          displayCtx.lineTo(cx + dir * arm * 0.6, cy);
          displayCtx.lineTo(cx - dir * arm * 0.5, cy + arm * 0.8);
          displayCtx.strokeStyle = '#ef4444';
          displayCtx.lineWidth = Math.max(1.6, strokeScale * 0.4);
          displayCtx.stroke();
        } else if (activeTool === 'hopper') {
          const mode = propsRef.current.hopperMode;
          const activeColor = mode === 'liquid' ? '#4da3ff' : mode === 'gas' ? '#9fd62a' : '#c9cfd8';
          const idleColor =
            mode === 'liquid'
              ? 'rgba(77, 163, 255, 0.92)'
              : mode === 'gas'
                ? 'rgba(159, 214, 42, 0.92)'
                : 'rgba(176, 182, 192, 0.92)';
          displayCtx.strokeStyle = p.active ? activeColor : idleColor;
          displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.36);
          displayCtx.strokeRect(rx, ry, rw, rh);

          // Tiny directional chevron outside the exit face of the 5x5 hopper reticle
          const hDir = lastHopperDirRef.current;
          const offset = Math.max(6, strokeScale * 1.8);
          const arm = Math.max(3.5, strokeScale * 1.1);
          displayCtx.beginPath();
          if (hDir === 'up') {
            const cx = rx + rw / 2;
            const cy = ry - offset;
            displayCtx.moveTo(cx - arm * 0.75, cy + arm * 0.45);
            displayCtx.lineTo(cx, cy - arm * 0.5);
            displayCtx.lineTo(cx + arm * 0.75, cy + arm * 0.45);
          } else if (hDir === 'down') {
            const cx = rx + rw / 2;
            const cy = ry + rh + offset;
            displayCtx.moveTo(cx - arm * 0.75, cy - arm * 0.45);
            displayCtx.lineTo(cx, cy + arm * 0.5);
            displayCtx.lineTo(cx + arm * 0.75, cy - arm * 0.45);
          } else if (hDir === 'left') {
            const cx = rx - offset;
            const cy = ry + rh / 2;
            displayCtx.moveTo(cx + arm * 0.45, cy - arm * 0.75);
            displayCtx.lineTo(cx - arm * 0.5, cy);
            displayCtx.lineTo(cx + arm * 0.45, cy + arm * 0.75);
          } else {
            const cx = rx + rw + offset;
            const cy = ry + rh / 2;
            displayCtx.moveTo(cx - arm * 0.45, cy - arm * 0.75);
            displayCtx.lineTo(cx + arm * 0.5, cy);
            displayCtx.lineTo(cx - arm * 0.45, cy + arm * 0.75);
          }
          displayCtx.strokeStyle = activeColor;
          displayCtx.lineWidth = Math.max(1.5, strokeScale * 0.38);
          displayCtx.stroke();
        } else if (activeTool === 'sieve') {
          displayCtx.strokeStyle = 'rgba(244, 194, 176, 0.95)';
          displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.36);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'portal') {
          const exit = engine.nextPortalIsExit();
          displayCtx.fillStyle = exit ? 'rgba(225, 52, 52, 0.35)' : 'rgba(40, 120, 240, 0.35)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = exit ? '#ef4444' : '#3b82f6';
          displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.36);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'emitter') {
          const element = propsRef.current.emitterElement;
          displayCtx.fillStyle = element === null ? 'rgba(8, 8, 10, 0.7)' : FILTER_PREVIEW_COLOR[element];
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = 'rgba(242, 242, 240, 0.92)';
          displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.36);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'gate') {
          displayCtx.fillStyle = 'rgba(28, 28, 34, 0.72)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = p.active ? '#f2ece1' : 'rgba(176, 184, 196, 0.9)';
          displayCtx.lineWidth = Math.max(1.3, strokeScale * 0.34);
          displayCtx.strokeRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = '#ef4444';
          displayCtx.lineWidth = Math.max(1.6, strokeScale * 0.42);
          displayCtx.beginPath();
          displayCtx.moveTo(rx + rw * 0.18, ry + rh * 0.18);
          displayCtx.lineTo(rx + rw * 0.82, ry + rh * 0.82);
          displayCtx.moveTo(rx + rw * 0.82, ry + rh * 0.18);
          displayCtx.lineTo(rx + rw * 0.18, ry + rh * 0.82);
          displayCtx.stroke();
        } else if (activeTool === 'plant') {
          displayCtx.fillStyle = 'rgba(74, 152, 62, 0.28)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = p.active ? '#f2ece1' : 'rgba(116, 206, 94, 0.92)';
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.34);
          displayCtx.strokeRect(rx, ry, rw, rh);
          displayCtx.fillStyle = 'rgba(92, 178, 70, 0.85)';
          displayCtx.fillRect(rx + rw * 0.4, ry, rw * 0.2, rh);
          displayCtx.fillRect(rx + rw * 0.18, ry + rh * 0.22, rw * 0.24, rh * 0.22);
          displayCtx.fillRect(rx + rw * 0.58, ry + rh * 0.56, rw * 0.24, rh * 0.22);
        } else if (activeTool === 'reducer') {
          const rW = propsRef.current.reducerWidth;
          const rO = p.buildSession?.tileAnchor?.reducerOrient ?? propsRef.current.reducerOrientation;
          for (let ly = 0; ly < TILE_SIZE; ly++) {
            for (let lx = 0; lx < TILE_SIZE; lx++) {
              if (SandEngine.isReducerWallPixel(lx, ly, rW, rO)) {
                const isEnd = rO === 'vertical' ? ly === 0 || ly === TILE_SIZE - 1 : lx === 0 || lx === TILE_SIZE - 1;
                displayCtx.fillStyle = isEnd ? 'rgba(244, 198, 76, 0.72)' : 'rgba(114, 168, 198, 0.56)';
                displayCtx.fillRect(rx + lx * scaleX, ry + ly * scaleY, scaleX, scaleY);
              }
            }
          }
          displayCtx.strokeStyle = p.active ? '#f2ece1' : 'rgba(114, 168, 198, 0.9)';
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.32);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'sign') {
          const sdSign = signDragRef.current;
          if (sdSign) {
            const minLeft = Math.min(sdSign.startLeft, sdSign.curLeft);
            const maxLeft = Math.max(sdSign.startLeft, sdSign.curLeft);
            const minTop = Math.min(sdSign.startTop, sdSign.curTop);
            const maxTop = Math.max(sdSign.startTop, sdSign.curTop);
            const sx = (minLeft - v.panX) * scaleX;
            const sy = (minTop - v.panY) * scaleY;
            const sw = (maxLeft - minLeft + TILE_SIZE) * scaleX;
            const sh = (maxTop - minTop + TILE_SIZE) * scaleY;
            displayCtx.fillStyle = 'rgba(18, 12, 26, 0.52)';
            displayCtx.fillRect(sx, sy, sw, sh);
            displayCtx.strokeStyle = '#c084fc';
            displayCtx.lineWidth = Math.max(1.5, strokeScale * 0.36);
            displayCtx.strokeRect(sx, sy, sw, sh);

            const cols = Math.round((maxLeft - minLeft) / TILE_SIZE) + 1;
            const rows = Math.round((maxTop - minTop) / TILE_SIZE) + 1;
            if (cols > 1 || rows > 1) {
              const label = `${cols}×${rows}`;
              const fontPx = Math.max(10, Math.min(13, strokeScale * 2.8));
              displayCtx.font = `600 ${fontPx}px "DM Sans", ui-sans-serif, system-ui, sans-serif`;
              const pad = 4;
              const tw = displayCtx.measureText(label).width + pad * 2;
              const th = fontPx + 6;
              const lx = sx + sw - tw - 4;
              const ly = sy + sh - th - 4;
              if (sw > tw + 8 && sh > th + 8) {
                displayCtx.fillStyle = 'rgba(16, 12, 20, 0.85)';
                displayCtx.fillRect(lx, ly, tw, th);
                displayCtx.fillStyle = '#e9d5ff';
                displayCtx.textAlign = 'center';
                displayCtx.textBaseline = 'middle';
                displayCtx.fillText(label, lx + tw * 0.5, ly + th * 0.5);
              }
            }
          } else {
            displayCtx.fillStyle = 'rgba(18, 12, 26, 0.45)';
            displayCtx.fillRect(rx, ry, rw, rh);
            displayCtx.strokeStyle = p.active ? '#c084fc' : 'rgba(168, 85, 247, 0.92)';
            displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.36);
            displayCtx.strokeRect(rx, ry, rw, rh);
          }
        } else if (activeTool === 'hand') {
          displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 1)]);
          displayCtx.strokeStyle = 'rgba(242, 236, 225, 0.6)';
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.32);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'object') {
          const ow = Math.max(1, Math.round(propsRef.current.objectWidth));
          const oh = Math.max(1, Math.round(propsRef.current.objectHeight));
          const ox = (p.gridX + 0.5 - ow * 0.5 - v.panX) * scaleX;
          const oy = (p.gridY + 0.5 - oh * 0.5 - v.panY) * scaleY;
          const orw = ow * scaleX;
          const orh = oh * scaleY;
          const metalColor = FORGE_METAL_META[propsRef.current.objectMetal].color;
          displayCtx.fillStyle = `${metalColor}47`;
          displayCtx.fillRect(ox, oy, orw, orh);
          displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 1)]);
          displayCtx.strokeStyle = metalColor;
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.35);
          displayCtx.strokeRect(ox, oy, orw, orh);
        } else if (activeTool === 'eraser') {
          const targets = propsRef.current.eraseTargets;
          const first = targets.includes('walls') ? '245, 158, 11' : '34, 211, 238';
          const second = targets.includes('elements') ? '34, 211, 238' : first;
          displayCtx.fillStyle = `rgba(${first}, 0.12)`;
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.35);
          // Mitad izquierda y mitad derecha del contorno según lo que borra
          [first, second].forEach((color, half) => {
            displayCtx.save();
            displayCtx.beginPath();
            displayCtx.rect(rx - 4 + half * (rw / 2 + 4), ry - 4, rw / 2 + 4, rh + 8);
            displayCtx.clip();
            displayCtx.strokeStyle = `rgba(${color}, 0.95)`;
            displayCtx.strokeRect(rx, ry, rw, rh);
            displayCtx.restore();
          });
        }
        displayCtx.restore();
      }

      if (now - lastStatsEmit > 90) {
        lastStatsEmit = now;
        propsRef.current.onStats(engine.getStats());

        if (propsRef.current.showInfoBar) {
          const nextHover =
            (p.inside || p.active) && !pinchRef.current && p.gridX !== null && p.gridY !== null
              ? engine.inspectCell(p.gridX, p.gridY)
              : null;
          const changed =
            (nextHover === null) !== (lastHoverSent === null) ||
            (nextHover !== null &&
              lastHoverSent !== null &&
              (nextHover.x !== lastHoverSent.x ||
                nextHover.y !== lastHoverSent.y ||
                nextHover.label !== lastHoverSent.label));
          if (changed) {
            lastHoverSent = nextHover;
            propsRef.current.onHoverInfo(nextHover);
          }
        } else if (lastHoverSent !== null) {
          lastHoverSent = null;
          propsRef.current.onHoverInfo(null);
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      clearPendingTouch();
      cancelAnimationFrame(rafId);
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeObserver.disconnect();
      displayCanvas.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', releasePointer);
      window.removeEventListener('pointercancel', releasePointer);
      displayCanvas.removeEventListener('pointerleave', handlePointerLeave);
      displayCanvas.removeEventListener('wheel', handleWheel);
      if (ioRef) ioRef.current = null;
    };
  }, []);

  return (
    <>
      <canvas
        ref={displayCanvasRef}
        aria-label={`Área de simulación pixel art ${gridWidth} por ${gridHeight}`}
        className="absolute inset-0 block h-full w-full pixelated touch-none select-none focus-visible:outline-none"
        style={{
          touchAction: 'none',
        }}
      />

      {selectorUi.awaiting && !selectorUi.pendingMode && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-30 bg-[#151618]/92 border border-[#4a4f57] px-2.5 py-1 text-[11px] font-medium text-[#f2ece1] shadow-lg whitespace-nowrap">
          {selectorUi.awaiting === 'copy'
            ? 'Pulsa dónde colocar la copia'
            : 'Pulsa dónde mover los bloques'}
        </div>
      )}

      {selectorUi.popup && (
        <div
          role="menu"
          aria-label="Opciones de selección"
          onPointerDown={(e) => e.stopPropagation()}
          style={{ left: `${selectorUi.popup.x}px`, top: `${selectorUi.popup.y}px` }}
          className="absolute z-40 min-w-[158px] bg-[#151618] border border-[#4a4f57] p-1 shadow-[0_14px_30px_rgba(0,0,0,0.7)] flex flex-col gap-0.5"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => selectorActionsRef.current?.chooseAction('copy')}
            disabled={selectorUi.blockCount === 0}
            className="min-h-[32px] px-2.5 flex items-center gap-2 text-xs text-[#f2ece1] hover:bg-[#2a2d32] disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-left"
          >
            <Copy className="w-3.5 h-3.5 text-[#60cdff] shrink-0" aria-hidden="true" />
            <span>Copiar</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => selectorActionsRef.current?.chooseAction('move')}
            disabled={selectorUi.blockCount === 0}
            className="min-h-[32px] px-2.5 flex items-center gap-2 text-xs text-[#f2ece1] hover:bg-[#2a2d32] disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-left"
          >
            <Move className="w-3.5 h-3.5 text-[#e5a94c] shrink-0" aria-hidden="true" />
            <span>Mover</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => selectorActionsRef.current?.deleteSelection()}
            disabled={selectorUi.blockCount === 0}
            className="min-h-[32px] px-2.5 flex items-center gap-2 text-xs text-[#fca5a5] hover:bg-[#3a1f1f] disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-left"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Borrar bloques</span>
          </button>
          <div className="my-0.5 border-t border-[#2c2f36]" aria-hidden="true" />
          <button
            type="button"
            role="menuitem"
            onClick={() => selectorActionsRef.current?.cancelAll()}
            className="min-h-[30px] px-2.5 flex items-center gap-2 text-xs text-[#a89e8f] hover:bg-[#23252a] hover:text-[#f2ece1] transition-colors text-left"
          >
            <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Cancelar</span>
          </button>
        </div>
      )}

      {selectorUi.pendingMode && (
        <div
          ref={confirmBarRef}
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute z-40 flex items-center gap-1 bg-[#151618]/95 border border-[#4a4f57] p-1 shadow-[0_10px_24px_rgba(0,0,0,0.7)]"
        >
          <button
            type="button"
            onClick={() => selectorActionsRef.current?.confirmPending()}
            title="Confirmar ubicación"
            aria-label="Confirmar ubicación"
            className="w-7 h-7 flex items-center justify-center bg-[#22c55e] hover:bg-[#16a34a] text-[#052e16] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86efac]"
          >
            <Check className="w-4 h-4" strokeWidth={3} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => selectorActionsRef.current?.cancelPending()}
            title="Cancelar"
            aria-label="Cancelar"
            className="w-7 h-7 flex items-center justify-center bg-[#1e2024] hover:bg-[#2d3036] text-[#d5ccbe] border border-[#3a3f47] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
