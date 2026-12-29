import { useEffect, useRef, type MutableRefObject } from 'react';
import { encodeLevel, type LevelData } from '../sim/levelCodec';
import {
  ACID,
  COAL,
  COMPOST,
  COPPER,
  GAS,
  GOLD,
  IRON,
  LAVA,
  LEAVES,
  MIX,
  MOLTEN_COPPER,
  MOLTEN_GOLD,
  MOLTEN_IRON,
  MOLTEN_QUARTZ,
  MUD,
  OIL,
  QUARTZ,
  ROCK,
  SAND,
  SandEngine,
  SNOW,
  STEAM,
  WATER,
  type FixedTileSnapshot,
  type PaintableMat,
} from '../sim/sandEngine';
import {
  TILE_SIZE,
  type FilterElement,
  type HopperDirection,
  type ForgeShape,
  type ForgeMetal,
  type HoverInfo,
  type EraseTarget,
  type HopperMode,
  type SimStats,
  type ToolMode,
} from '../sim/types';

interface SandCanvasProps {
  gridWidth: number;
  gridHeight: number;
  tool: ToolMode | null;
  filterElements: FilterElement[];
  /** Elemento del agujero blanco; `null` = agujero negro */
  emitterElement: FilterElement | null;
  terrainElement: FilterElement;
  hopperMode: HopperMode;
  forgeShape: ForgeShape;
  forgeMetal: ForgeMetal;
  eraseTargets: EraseTarget[];
  handSize: number;
  eraserSize: number;
  objectWidth: number;
  objectHeight: number;
  background: [number, number, number];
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
  onStats: (stats: SimStats) => void;
  onHoverInfo: (info: HoverInfo | null) => void;
  onFirstInteract: () => void;
  onUndoCountChange: (count: number) => void;
  ioRef?: MutableRefObject<SandCanvasIO | null>;
}

export interface SandCanvasIO {
  exportText: () => string;
  importData: (data: LevelData, nextWidth: number, nextHeight: number) => void;
}

interface TileDragAnchor {
  firstLeft: number;
  firstTop: number;
  anchorX: number;
  lastCol: number;
  lastRow: number;
  dir: -1 | 1;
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
  | { kind: 'portal'; left: number; top: number; rgb: readonly [number, number, number] }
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
  if (tool === 'compost') return COMPOST;
  if (tool === 'molten_gold') return MOLTEN_GOLD;
  if (tool === 'molten_quartz') return MOLTEN_QUARTZ;
  if (tool === 'molten_iron') return MOLTEN_IRON;
  if (tool === 'molten_copper') return MOLTEN_COPPER;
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
  if (el === 'compost') return COMPOST;
  if (el === 'molten_gold') return MOLTEN_GOLD;
  if (el === 'molten_quartz') return MOLTEN_QUARTZ;
  if (el === 'molten_iron') return MOLTEN_IRON;
  if (el === 'molten_copper') return MOLTEN_COPPER;
  if (el === 'mud') return MUD;
  if (el === 'acid') return ACID;
  if (el === 'gas') return GAS;
  return SAND;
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
  compost: 'rgba(34, 78, 30, 0.35)',
  molten_gold: 'rgba(255, 214, 64, 0.34)',
  molten_quartz: 'rgba(244, 184, 204, 0.34)',
  molten_iron: 'rgba(168, 72, 38, 0.36)',
  molten_copper: 'rgba(255, 194, 128, 0.34)',
  mud: 'rgba(118, 80, 48, 0.35)',
  acid: 'rgba(176, 222, 44, 0.3)',
  gas: 'rgba(206, 214, 96, 0.22)',
};

const TOUCH_HOLD_DELAY_MS = 250;
const MIN_TWO_FINGER_DIST_PX = 24;
const BUILD_LEAD_MS_TOUCH = 85;
const BUILD_LEAD_MS_PC = 45;
const BUILD_STAGGER_MS = 20;
const BUILD_FADE_MS = 120;
const MAX_BUILD_BACKLOG_MS = 950;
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
  [COMPOST]: [43, 94, 36],
  [MOLTEN_GOLD]: [255, 214, 64],
  [MOLTEN_QUARTZ]: [244, 184, 204],
  [MOLTEN_IRON]: [168, 72, 38],
  [MOLTEN_COPPER]: [255, 194, 128],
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
    t === 'emitter'
  );
}

function isCopyDragTool(t: ToolMode | null): boolean {
  return isTileCopyTool(t) || t === 'forge' || toolToPaintMaterial(t) !== null;
}

function snapshotPreviewRgb(snap: FixedTileSnapshot): readonly [number, number, number] {
  if (snap.kind === 'wall') return [175, 168, 158];
  if (snap.kind === 'terrain') return MAT_PREVIEW_RGB[snap.mat];
  if (snap.kind === 'laser') return [235, 96, 96];
  if (snap.kind === 'conveyor') return [156, 162, 172];
  if (snap.kind === 'filter') return snap.filterMats.length > 0 ? MAT_PREVIEW_RGB[snap.filterMats[0]] : [156, 162, 172];
  if (snap.kind === 'hopper') {
    if (snap.mode === 'sieve') return [244, 194, 176];
    return snap.mode === 'liquid' ? [77, 163, 255] : snap.mode === 'gas' ? [159, 214, 42] : [181, 188, 198];
  }
  if (snap.kind === 'hole') return snap.mat === null ? [242, 242, 240] : MAT_PREVIEW_RGB[snap.mat];
  if (snap.kind === 'portal') return snap.side === 'b' ? [239, 68, 68] : [59, 130, 246];
  return [175, 168, 158];
}

function snapshotsEqual(a: FixedTileSnapshot, b: FixedTileSnapshot): boolean {
  if (a.kind !== b.kind || a.tx !== b.tx || a.ty !== b.ty) return false;
  if (a.kind === 'empty' || a.kind === 'wall') return true;
  if (a.kind === 'terrain' && b.kind === 'terrain') return a.mat === b.mat;
  if (a.kind === 'laser' && b.kind === 'laser') return a.angle === b.angle && a.on === b.on;
  if (a.kind === 'conveyor' && b.kind === 'conveyor') return a.dir === b.dir;
  if (a.kind === 'filter' && b.kind === 'filter') {
    return a.dir === b.dir && a.filterMats.length === b.filterMats.length && a.filterMats.every((m, idx) => m === b.filterMats[idx]);
  }
  if (a.kind === 'hopper' && b.kind === 'hopper') return a.dir === b.dir && a.out === b.out && a.mode === b.mode;
  if (a.kind === 'hole' && b.kind === 'hole') return a.mat === b.mat;
  if (a.kind === 'portal' && b.kind === 'portal') return a.side === b.side;
  return false;
}

export function SandCanvas({
  gridWidth,
  gridHeight,
  tool,
  filterElements,
  emitterElement,
  terrainElement,
  hopperMode,
  forgeShape,
  forgeMetal,
  eraseTargets,
  handSize,
  eraserSize,
  objectWidth,
  objectHeight,
  background,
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
  onStats,
  onHoverInfo,
  onFirstInteract,
  onUndoCountChange,
  ioRef,
}: SandCanvasProps) {
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const slimeOverlayRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<SandEngine | null>(null);
  const lastConveyorDirRef = useRef<-1 | 1>(1);
  const lastForgeDirRef = useRef<HopperDirection>('right');
  const lastHopperDirRef = useRef<HopperDirection>('up');
  const nextStrokeIdRef = useRef(1);
  const nextActionIdRef = useRef(1);

  const viewRef = useRef({ zoom: 1, panX: 0, panY: 0 });
  const touchMapRef = useRef(new Map<number, { clientX: number; clientY: number }>());
  const buildQueueRef = useRef<QueuedBuildStep[]>([]);
  const waitingTilesRef = useRef(new Map<string, WaitingTile>());
  const undoStackRef = useRef<UndoAction[]>([]);
  const lastReportedUndoCountRef = useRef(0);
  const lastBuildScheduledRef = useRef(0);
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

  const propsRef = useRef({
    gridWidth,
    gridHeight,
    tool,
    filterElements,
    emitterElement,
    terrainElement,
    hopperMode,
    forgeShape,
    forgeMetal,
    eraseTargets,
    handSize,
    eraserSize,
    objectWidth,
    objectHeight,
    background,
    paused,
    gravityAngle,
    showInfoBar,
    terrainLighting,
    slimeActive,
    onZoomChange,
    onHopperDirection,
    onStats,
    onHoverInfo,
    onFirstInteract,
    onUndoCountChange,
  });
  propsRef.current = {
    gridWidth,
    gridHeight,
    tool,
    filterElements,
    emitterElement,
    terrainElement,
    hopperMode,
    forgeShape,
    forgeMetal,
    eraseTargets,
    handSize,
    eraserSize,
    objectWidth,
    objectHeight,
    background,
    paused,
    gravityAngle,
    showInfoBar,
    terrainLighting,
    slimeActive,
    onZoomChange,
    onHopperDirection,
    onStats,
    onHoverInfo,
    onFirstInteract,
    onUndoCountChange,
  };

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
      if (tool !== 'wall' && tool !== 'conveyor' && tool !== 'hopper' && tool !== 'sieve' && tool !== 'emitter' && tool !== 'portal' && tool !== 'forge') {
        p.tileAnchor = null;
      }
    }
  }, [tool]);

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
    undoStackRef.current = [];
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

      if (rec.before.kind === 'empty') {
        engine.clearFixedTilePreserveElements(rec.tx, rec.ty);
      } else if (engine.hasLooseParticlesInTile(rec.tx, rec.ty)) {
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
    propsRef.current.onStats(engine.getStats());
  }, [stepToken]);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.eraseTargets = {
        walls: eraseTargets.includes('walls'),
        elements: eraseTargets.includes('elements'),
      };
    }
  }, [eraseTargets]);

  useEffect(() => {
    engineRef.current?.setBackground(...background);
  }, [background]);

  useEffect(() => {
    const displayCanvas = displayCanvasRef.current;
    if (!displayCanvas) return;

    const displayCtx = displayCanvas.getContext('2d', { alpha: false });
    if (!displayCtx) return;

    const engine = new SandEngine(propsRef.current.gridWidth, propsRef.current.gridHeight);
    engine.setGravityAngle(propsRef.current.gravityAngle);
    engineRef.current = engine;

    const offscreen = document.createElement('canvas');
    offscreen.width = engine.width;
    offscreen.height = engine.height;
    const offCtx = offscreen.getContext('2d', { alpha: false });
    if (!offCtx) return;
    offscreenRef.current = offscreen;

    const slimeOverlay = document.createElement('canvas');
    slimeOverlay.width = engine.width;
    slimeOverlay.height = engine.height;
    const slimeCtx = slimeOverlay.getContext('2d');
    if (!slimeCtx) return;
    slimeOverlayRef.current = slimeOverlay;
    let prevSlimeRect: { x: number; y: number; w: number; h: number } | null = null;

    engine.setBackground(...propsRef.current.background);
    propsRef.current.onStats(engine.getStats());

    if (ioRef) {
      ioRef.current = {
        exportText: () => encodeLevel(engine.exportLevelData()),
        importData: (data: LevelData, nextWidth: number, nextHeight: number) => {
          if (pendingTouchRef.current) {
            window.clearTimeout(pendingTouchRef.current.timerId);
            pendingTouchRef.current = null;
          }
          buildQueueRef.current = [];
          waitingTilesRef.current.clear();
          undoStackRef.current = [];
          syncUndoCount();
          pointerRef.current.active = false;
          pointerRef.current.pointerId = null;
          pointerRef.current.isTouch = false;
          pointerRef.current.tileAnchor = null;
          pointerRef.current.buildSession = null;
          pointerRef.current.eraseAction = null;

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
      if (panDragRef.current) {
        displayCanvas.style.cursor = 'grabbing';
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
      } else if (step.kind === 'portal') {
        engine.placePortalTile(step.left, step.top);
      } else if (step.kind === 'snapshot') {
        engine.restoreFixedTileSnapshot(step.snapshot);
      }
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
      // La tolva es transparente y no ocupa espacio: se crea aunque haya partículas u objetos
      if (step.kind !== 'hopper' && engine.hasLooseParticlesInTile(step.left, step.top)) {
        waitingTilesRef.current.set(key, { ...step });
        return false;
      }

      const before = engine.getFixedTileSnapshot(step.left, step.top);
      const prevKey =
        step.kind === 'hopper' && step.prevLeft !== null && step.prevTop !== null
          ? `${step.prevLeft},${step.prevTop}`
          : null;
      const prevBefore =
        prevKey !== null && step.kind === 'hopper' && step.prevLeft !== null && step.prevTop !== null
          ? engine.getFixedTileSnapshot(step.prevLeft, step.prevTop)
          : null;

      // La forja reemplazada suelta su metal después, para no ocupar el sitio del bloque nuevo
      const forge = engine.detachForgeAt(step.left, step.top);
      applyFixedPayloadImmediate(step);
      if (forge) engine.spillForge(forge);

      const action = ensureUndoAction(step.actionId);
      if (action) {
        const after = engine.getFixedTileSnapshot(step.left, step.top);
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
        const { forgeShape: shape, forgeMetal: metal } = propsRef.current;
        engine.placeForge(step.left, step.top, lastForgeDirRef.current, shape, metal);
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

        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const firstOrigin = SandEngine.getTileOrigin(minX, minY, engine.height);
        const lastOrigin = SandEngine.getTileOrigin(maxX, maxY, engine.height);
        for (let ty = firstOrigin.top; ty <= lastOrigin.top; ty += TILE_SIZE) {
          for (let tx = firstOrigin.left; tx <= lastOrigin.left; tx += TILE_SIZE) {
            const key = `${tx},${ty}`;
            if (eraseAction && !eraseAction.tiles.has(key)) {
              const before = engine.getFixedTileSnapshot(tx, ty);
              if (before.kind !== 'empty') {
                preSnapshots.set(key, { tx, ty, before });
              }
            }
          }
        }
        void phaseY;
      }

      engine.eraseSquare(left, top, s);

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
      } else if (activeTool === 'wall' || activeTool === 'terrain') {
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        const col = origin.left / TILE_SIZE;
        const row = (origin.top - phaseY) / TILE_SIZE;
        tileAnchor = {
          firstLeft: origin.left,
          firstTop: origin.top,
          anchorX: clampedX,
          lastCol: col,
          lastRow: row,
          dir: 1,
          dirLocked: false,
        };
        seenKeys.add(`${origin.left},${origin.top}`);
        if (activeTool === 'terrain') {
          const terrainMat = filterElementToMat(propsRef.current.terrainElement);
          steps.push({ kind: 'terrain', left: origin.left, top: origin.top, terrainMat, rgb: MAT_PREVIEW_RGB[terrainMat], actionId });
        } else {
          steps.push({ kind: 'wall', left: origin.left, top: origin.top, rgb: [175, 168, 158], actionId });
        }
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
      } else if ((activeTool === 'wall' || activeTool === 'terrain') && session.tileAnchor) {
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
            } else {
              targetQueue.push({ kind: 'wall', left, top, rgb: [175, 168, 158], actionId: session.actionId });
            }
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
      }
    };

    const startSingleDraw = (pointerId: number, clientX: number, clientY: number) => {
      // Láser existente (con su herramienta o sin ninguna): clic lo conmuta, arrastrar lo apunta
      const currentTool = propsRef.current.tool;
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
          propsRef.current.objectHeight
        );
        lastObjectSpawnRef.current = { time: now, x: clampedX, y: clampedY };
      } else if (activeTool === 'hand') {
        engine.scoopSquare(clampedX, clampedY, hSize);
      } else if (activeTool === 'eraser') {
        const eraseAction: UndoAction = { id: nextActionIdRef.current++, tiles: new Map() };
        p.eraseAction = eraseAction;
        const { left, top } = SandEngine.getSquareOrigin(clampedX, clampedY, eSize);
        applyEraseSquareTracked(left, top, eSize, eraseAction);
      }

      propsRef.current.onStats(engine.getStats());
    };

    const continueSingleMove = (pointerId: number, clientX: number, clientY: number) => {
      const aim = laserDragRef.current;
      if (aim && pointerId === aim.pointerId) {
        if (Math.hypot(clientX - aim.startX, clientY - aim.startY) > 8) aim.moved = true;
        if (aim.moved) {
          const { gx, gy } = toGridCoords(clientX, clientY);
          engine.aimLaser(aim.key, gx + 0.5, gy + 0.5);
        }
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
        engine.scoopLine(p.prevGridX, p.prevGridY, clampedX, clampedY, hSize);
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

        // Sin herramienta seleccionada, responder de inmediato para mover la pantalla sin pausa
        const activeTool = propsRef.current.tool;
        if (activeTool === null) {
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
        const session = isCopyDragTool(activeTool)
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

      const aim = laserDragRef.current;
      if (e && aim && e.pointerId === aim.pointerId) {
        laserDragRef.current = null;
        if (!aim.moved && !aim.created && e.type === 'pointerup') engine.toggleLaser(aim.key);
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

      // Revisar cuadrantes en espera: en cuanto quedan libres de partículas, crear el muro
      if (waitingTilesRef.current.size > 0) {
        for (const [key, w] of waitingTilesRef.current) {
          if (!engine.hasLooseParticlesInTile(w.left, w.top)) {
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
            engine.spawnRigidObject(p.gridX, p.gridY, ow, oh);
            lastObjectSpawnRef.current = { time: now, x: p.gridX, y: p.gridY };
          }
        } else if (activeTool === 'hand') {
          engine.scoopSquare(p.gridX, p.gridY, hSize);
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
      } else {
        accumulator = 0;
      }

      const mining = activeTool === 'drill' && p.active && !pinchRef.current && !panDragRef.current;
      engine.setSlimeActive(propsRef.current.slimeActive);
      engine.updateSlime(dt);
      engine.updateTerrain(dt, mining ? p.gridX : null, mining ? p.gridY : null);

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

      displayCtx.imageSmoothingEnabled = false;
      displayCtx.fillStyle = '#141311';
      displayCtx.fillRect(0, 0, cw, ch);
      displayCtx.drawImage(
        offscreen,
        (-v.panX * cw) / viewW,
        (-v.panY * ch) / viewH,
        (engine.width * cw) / viewW,
        (engine.height * ch) / viewH
      );

      // Renderizar cuerpos rígidos con recorte de vista, ruta rápida sin rotación y bordes agrupados
      const rigids = engine.getRigidObjects();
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

        // Pasada 1: rellenos (sin save/restore para cuerpos rectos)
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
          const col = `rgb(${obj.r},${obj.g},${obj.b})`;
          if (col !== lastColor) {
            displayCtx.fillStyle = col;
            lastColor = col;
          }
          const rw = obj.w * sx;
          const rh = obj.h * sy;
          const px = (obj.x - vpLeft) * sx;
          const py = (obj.y - vpTop) * sy;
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

        // Pasada 2: bordes agrupados por estilo para reducir llamadas de dibujo
        let hasBigRect = false;
        displayCtx.beginPath();
        for (let k = 0; k < rigids.length; k++) {
          const obj = rigids[k];
          if (obj.w < 2 || obj.h < 2 || Math.abs(obj.angle) >= 0.002) continue;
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
          if ((obj.w >= 2 && obj.h >= 2) || Math.abs(obj.angle) >= 0.002) continue;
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

        // Pasada 3: bordes de cuerpos rotados
        for (let k = 0; k < rigids.length; k++) {
          const obj = rigids[k];
          if (Math.abs(obj.angle) < 0.002) continue;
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
          const rx = (w.left - v.panX) * scaleX;
          const ry = (w.top - v.panY) * scaleY;
          const rw = TILE_SIZE * scaleX;
          const rh = TILE_SIZE * scaleY;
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

      if (
        activeTool !== null &&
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

        if (activeTool === 'wall' || activeTool === 'terrain' || activeTool === 'drill' || activeTool === 'laser' || activeTool === 'conveyor' || activeTool === 'hopper' || activeTool === 'sieve' || activeTool === 'emitter' || activeTool === 'portal') {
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
        } else if (activeTool === 'forge') {
          const origin = engine.forgeOrigin(p.gridX, p.gridY);
          left = origin.left;
          top = origin.top - TILE_SIZE;
          drawSize = TILE_SIZE * 2;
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
          activeTool === 'compost' ||
          activeTool === 'molten_gold' ||
          activeTool === 'molten_quartz' ||
          activeTool === 'molten_iron' ||
          activeTool === 'molten_copper' ||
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
                          : activeTool === 'molten_gold'
                            ? 'rgba(255, 232, 92, 0.95)'
                            : activeTool === 'molten_quartz'
                              ? 'rgba(250, 198, 218, 0.95)'
                              : activeTool === 'molten_iron'
                                ? 'rgba(210, 102, 56, 0.95)'
                                : activeTool === 'molten_copper'
                                  ? 'rgba(255, 218, 158, 0.95)'
                                  : activeTool === 'mud'
                                    ? 'rgba(160, 112, 72, 0.92)'
                                    : activeTool === 'compost'
                                    ? 'rgba(72, 138, 62, 0.9)'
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
        } else if (activeTool === 'wall' || activeTool === 'laser') {
          displayCtx.fillStyle = 'rgba(168, 161, 152, 0.2)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = p.active ? '#f2ece1' : 'rgba(220, 213, 201, 0.88)';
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
          displayCtx.fillStyle = 'rgba(229, 184, 105, 0.28)';
          displayCtx.fillRect(ox, oy, orw, orh);
          displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 1)]);
          displayCtx.strokeStyle = 'rgba(245, 204, 71, 0.92)';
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
    <canvas
      ref={displayCanvasRef}
      aria-label={`Área de simulación pixel art ${gridWidth} por ${gridHeight}`}
      className="absolute inset-0 block h-full w-full pixelated touch-none select-none focus-visible:outline-none"
      style={{
        touchAction: 'none',
      }}
    />
  );
}
