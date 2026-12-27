import { useEffect, useRef } from 'react';
import { ACID, COAL, COMPOST, GAS, LAVA, LEAVES, MIX, OIL, SAND, SandEngine, SNOW, STEAM, WATER, type PaintableMat } from '../sim/sandEngine';
import {
  TILE_SIZE,
  type FilterElement,
  type HopperDirection,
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
  emitterElement: FilterElement;
  terrainElement: FilterElement;
  hopperMode: HopperMode;
  eraseTargets: EraseTarget[];
  toolSize: number;
  background: [number, number, number];
  paused: boolean;
  gravityAngle: number;
  showInfoBar: boolean;
  resetToken: number;
  stepToken: number;
  zoomResetToken: number;
  onZoomChange: (zoom: number) => void;
  onHopperDirection: (dir: HopperDirection) => void;
  onStats: (stats: SimStats) => void;
  onHoverInfo: (info: HoverInfo | null) => void;
  onFirstInteract: () => void;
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
  gridX: number | null;
  gridY: number | null;
  prevGridX: number | null;
  prevGridY: number | null;
  lastMoveTime: number;
  vx: number;
  vy: number;
  inside: boolean;
  tileAnchor: TileDragAnchor | null;
}

function walkGridLine(
  c0: number,
  r0: number,
  c1: number,
  r1: number,
  visit: (col: number, row: number) => void
): void {
  let x0 = c0;
  let y0 = r0;
  const dx = Math.abs(c1 - x0);
  const dy = Math.abs(r1 - y0);
  const sx = x0 < c1 ? 1 : -1;
  const sy = y0 < r1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    visit(x0, y0);
    if (x0 === c1 && y0 === r1) break;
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
  if (tool === 'compost') return COMPOST;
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
  if (el === 'compost') return COMPOST;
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
  compost: 'rgba(34, 78, 30, 0.35)',
  acid: 'rgba(176, 222, 44, 0.3)',
  gas: 'rgba(206, 214, 96, 0.22)',
};

export function SandCanvas({
  gridWidth,
  gridHeight,
  tool,
  filterElements,
  emitterElement,
  terrainElement,
  hopperMode,
  eraseTargets,
  toolSize,
  background,
  paused,
  gravityAngle,
  showInfoBar,
  resetToken,
  stepToken,
  zoomResetToken,
  onZoomChange,
  onHopperDirection,
  onStats,
  onHoverInfo,
  onFirstInteract,
}: SandCanvasProps) {
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<SandEngine | null>(null);
  const lastConveyorDirRef = useRef<-1 | 1>(1);
  const lastHopperDirRef = useRef<HopperDirection>('up');

  const viewRef = useRef({ zoom: 1, panX: 0, panY: 0 });
  const touchMapRef = useRef(new Map<number, { clientX: number; clientY: number }>());
  const laserDragRef = useRef<{ pointerId: number; key: string; startX: number; startY: number; moved: boolean; created: boolean } | null>(null);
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
    eraseTargets,
    toolSize,
    background,
    paused,
    gravityAngle,
    showInfoBar,
    onZoomChange,
    onHopperDirection,
    onStats,
    onHoverInfo,
    onFirstInteract,
  });
  propsRef.current = {
    gridWidth,
    gridHeight,
    tool,
    filterElements,
    emitterElement,
    terrainElement,
    hopperMode,
    eraseTargets,
    toolSize,
    background,
    paused,
    gravityAngle,
    showInfoBar,
    onZoomChange,
    onHopperDirection,
    onStats,
    onHoverInfo,
    onFirstInteract,
  };

  const interactedRef = useRef(false);

  const pointerRef = useRef<PointerState>({
    active: false,
    pointerId: null,
    gridX: null,
    gridY: null,
    prevGridX: null,
    prevGridY: null,
    lastMoveTime: 0,
    vx: 0,
    vy: 0,
    inside: false,
    tileAnchor: null,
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
        propsRef.current.toolSize
      );
    }

    const prevH = engine.height;
    engine.resize(gridWidth, gridHeight);
    offscreen.width = engine.width;
    offscreen.height = engine.height;
    const deltaH = engine.height - prevH;

    // El siguiente fotograma ajusta la cámara a los nuevos límites
    viewRef.current.panY += deltaH;

    const p = pointerRef.current;
    p.active = false;
    p.pointerId = null;
    p.tileAnchor = null;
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
      displayCanvas.style.cursor = 'none';
    } else if (displayCanvas) {
      displayCanvas.style.cursor = viewRef.current.zoom > 1.01 ? 'grab' : 'default';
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
          propsRef.current.toolSize
        );
        propsRef.current.onStats(engine.getStats());
      }
      if (tool !== 'block' && tool !== 'conveyor' && tool !== 'hopper' && tool !== 'emitter' && tool !== 'sink' && tool !== 'portal') {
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
    pointerRef.current.active = false;
    pointerRef.current.pointerId = null;
    pointerRef.current.tileAnchor = null;
    propsRef.current.onStats(engine.getStats());
  }, [resetToken]);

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
        blocks: eraseTargets.includes('blocks'),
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

    engine.setBackground(...propsRef.current.background);
    propsRef.current.onStats(engine.getStats());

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
      if (panDragRef.current) {
        displayCanvas.style.cursor = 'grabbing';
      } else if (propsRef.current.tool === null) {
        displayCanvas.style.cursor = viewRef.current.zoom > 1.01 ? 'grab' : 'default';
      } else {
        displayCanvas.style.cursor = 'none';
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
          propsRef.current.toolSize
        );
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
      p.tileAnchor = null;
      p.vx = 0;
      p.vy = 0;
    };

    const placeSolid = (x: number, y: number) => {
      if (propsRef.current.tool === 'terrain') {
        engine.placeTerrainTile(x, y, filterElementToMat(propsRef.current.terrainElement));
      } else {
        engine.placeBlockTile(x, y);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        touchMapRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
        if (touchMapRef.current.size >= 2) {
          e.preventDefault();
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
          const pts = Array.from(touchMapRef.current.values());
          const midX = (pts[0].clientX + pts[1].clientX) / 2;
          const midY = (pts[0].clientY + pts[1].clientY) / 2;
          const dist = Math.max(10, Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY));
          const { gx, gy } = toGridCoords(midX, midY);
          pinchRef.current = {
            startDist: dist,
            startZoom: viewRef.current.zoom,
            anchorGx: gx,
            anchorGy: gy,
          };
          return;
        }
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

      // Láser existente (con su herramienta o sin ninguna): clic lo conmuta, arrastrar lo apunta
      const currentTool = propsRef.current.tool;
      if (currentTool === null || currentTool === 'laser') {
        const { gx, gy } = toGridCoords(e.clientX, e.clientY);
        let key = engine.laserAt(gx, gy);
        // Un toque en un lugar sin láser crea uno solo; arrastrar lo apunta
        let created = false;
        if (!key && currentTool === 'laser' && gx >= 0 && gx < engine.width && gy >= 0 && gy < engine.height) {
          engine.placeLaserTile(gx, gy);
          key = engine.laserAt(gx, gy);
          created = true;
          if (!interactedRef.current) {
            interactedRef.current = true;
            propsRef.current.onFirstInteract();
          }
          propsRef.current.onStats(engine.getStats());
        }
        if (key) {
          laserDragRef.current = { pointerId: e.pointerId, key, startX: e.clientX, startY: e.clientY, moved: false, created };
          try {
            displayCanvas.setPointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
          return;
        }
      }

      // When no tool is selected, update hover coords and pan zoomed viewport if zoomed
      if (propsRef.current.tool === null) {
        const { gx, gy } = toGridCoords(e.clientX, e.clientY);
        const p = pointerRef.current;
        p.gridX = Math.max(0, Math.min(engine.width - 1, gx));
        p.gridY = Math.max(0, Math.min(engine.height - 1, gy));
        p.inside = true;
        if (viewRef.current.zoom > 1.01) {
          panDragRef.current = { pointerId: e.pointerId, anchorGx: gx, anchorGy: gy };
          syncCursor();
          try {
            displayCanvas.setPointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        }
        return;
      }

      if (!interactedRef.current) {
        interactedRef.current = true;
        propsRef.current.onFirstInteract();
      }

      const { gx, gy } = toGridCoords(e.clientX, e.clientY);
      const clampedX = Math.max(0, Math.min(engine.width - 1, gx));
      const clampedY = Math.max(0, Math.min(engine.height - 1, gy));

      const p = pointerRef.current;
      p.active = true;
      p.pointerId = e.pointerId;
      p.inside = true;
      p.gridX = clampedX;
      p.gridY = clampedY;
      p.prevGridX = clampedX;
      p.prevGridY = clampedY;
      p.lastMoveTime = performance.now();
      p.vx = 0;
      p.vy = 0;
      p.tileAnchor = null;

      try {
        displayCanvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }

      const { tool: activeTool, toolSize: size } = propsRef.current;
      const paintMat = toolToPaintMaterial(activeTool);

      if (paintMat !== null) {
        const { left, top } = SandEngine.getSquareOrigin(clampedX, clampedY, TILE_SIZE);
        engine.paintMaterialSquare(paintMat, left, top, TILE_SIZE);
      } else if (activeTool === 'block' || activeTool === 'terrain') {
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        const col = origin.left / TILE_SIZE;
        const row = (origin.top - phaseY) / TILE_SIZE;
        p.tileAnchor = {
          firstLeft: origin.left,
          firstTop: origin.top,
          anchorX: clampedX,
          lastCol: col,
          lastRow: row,
          dir: 1,
          dirLocked: false,
        };
        placeSolid(origin.left, origin.top);
      } else if (activeTool === 'conveyor') {
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        const col = origin.left / TILE_SIZE;
        const row = (origin.top - phaseY) / TILE_SIZE;
        const dir = lastConveyorDirRef.current;
        p.tileAnchor = {
          firstLeft: origin.left,
          firstTop: origin.top,
          anchorX: clampedX,
          lastCol: col,
          lastRow: row,
          dir,
          dirLocked: false,
        };
        const filterMats = propsRef.current.filterElements.map(filterElementToMat);
        if (filterMats.length === 0) {
          engine.placeConveyorTile(origin.left, origin.top, dir);
        } else {
          engine.placeFilterTile(origin.left, origin.top, dir, filterMats);
        }
      } else if (activeTool === 'hopper') {
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        const col = origin.left / TILE_SIZE;
        const row = (origin.top - phaseY) / TILE_SIZE;
        p.tileAnchor = {
          firstLeft: origin.left,
          firstTop: origin.top,
          anchorX: clampedX,
          lastCol: col,
          lastRow: row,
          dir: 1,
          dirLocked: false,
        };
        engine.placeHopperTile(origin.left, origin.top, lastHopperDirRef.current, propsRef.current.hopperMode);
      } else if (activeTool === 'emitter' || activeTool === 'sink') {
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const origin = SandEngine.getTileOrigin(clampedX, clampedY, engine.height);
        p.tileAnchor = {
          firstLeft: origin.left,
          firstTop: origin.top,
          anchorX: clampedX,
          lastCol: origin.left / TILE_SIZE,
          lastRow: (origin.top - phaseY) / TILE_SIZE,
          dir: 1,
          dirLocked: false,
        };
        engine.placeHoleTile(
          origin.left,
          origin.top,
          activeTool === 'sink' ? null : filterElementToMat(propsRef.current.emitterElement)
        );
      } else if (activeTool === 'portal') {
        // Un portal por toque
        p.tileAnchor = null;
        engine.placePortalTile(clampedX, clampedY);
      } else if (activeTool === 'hand') {
        engine.scoopSquare(clampedX, clampedY, size);
      } else if (activeTool === 'eraser') {
        const { left, top } = SandEngine.getSquareOrigin(clampedX, clampedY, size);
        engine.eraseSquare(left, top, size);
      }

      propsRef.current.onStats(engine.getStats());
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && touchMapRef.current.has(e.pointerId)) {
        touchMapRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
        if (pinchRef.current && touchMapRef.current.size >= 2) {
          const pts = Array.from(touchMapRef.current.values());
          const midX = (pts[0].clientX + pts[1].clientX) / 2;
          const midY = (pts[0].clientY + pts[1].clientY) / 2;
          const dist = Math.max(10, Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY));
          const pinch = pinchRef.current;
          applyZoomAt(pinch.startZoom * (dist / pinch.startDist), midX, midY, pinch.anchorGx, pinch.anchorGy);
          return;
        }
      }

      const aim = laserDragRef.current;
      if (aim && e.pointerId === aim.pointerId) {
        if (Math.hypot(e.clientX - aim.startX, e.clientY - aim.startY) > 8) aim.moved = true;
        if (aim.moved) {
          const { gx, gy } = toGridCoords(e.clientX, e.clientY);
          engine.aimLaser(aim.key, gx + 0.5, gy + 0.5);
        }
        return;
      }

      if (panDragRef.current && e.pointerId === panDragRef.current.pointerId) {
        const pd = panDragRef.current;
        applyZoomAt(viewRef.current.zoom, e.clientX, e.clientY, pd.anchorGx, pd.anchorGy);
        return;
      }

      if (pinchRef.current) return;

      const p = pointerRef.current;
      if (p.active && p.pointerId !== null && e.pointerId !== p.pointerId) return;

      const { gx, gy } = toGridCoords(e.clientX, e.clientY);
      let clampedX = Math.max(0, Math.min(engine.width - 1, gx));
      let clampedY = Math.max(0, Math.min(engine.height - 1, gy));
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
        e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
      p.prevGridX = p.gridX ?? clampedX;
      p.prevGridY = p.gridY ?? clampedY;
      p.gridX = clampedX;
      p.gridY = clampedY;
      p.lastMoveTime = now;
      p.inside = inRect && gx >= 0 && gx <= engine.width && gy >= 0 && gy <= engine.height;

      if (!p.active) return;

      // Bloques en serie: el temblor del mouse o del dedo no cambia de fila ni de columna
      const lane = p.tileAnchor;
      if (lane) {
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const centerX = lane.lastCol * TILE_SIZE + 2;
        const centerY = lane.lastRow * TILE_SIZE + phaseY + 2;
        const offX = Math.abs(clampedX - centerX);
        const offY = Math.abs(clampedY - centerY);
        // Para girar: 1,5 bloques y al menos 24 px de pantalla
        const limit = Math.max(TILE_SIZE * 1.5, toGridCoords(e.clientX + 24, e.clientY).gx - gx);
        if (!lane.axis) {
          if (Math.max(offX, offY) >= limit) lane.axis = offX >= offY ? 'h' : 'v';
        } else if (lane.axis === 'h' && offY >= limit) {
          lane.axis = 'v';
        } else if (lane.axis === 'v' && offX >= limit) {
          lane.axis = 'h';
        }
        if (lane.axis !== 'v') clampedY = centerY;
        if (lane.axis !== 'h') clampedX = centerX;
      }

      const { tool: activeTool, toolSize: size } = propsRef.current;
      const paintMat = toolToPaintMaterial(activeTool);

      if (paintMat !== null) {
        engine.paintMaterialLine(paintMat, p.prevGridX, p.prevGridY, clampedX, clampedY, TILE_SIZE);
      } else if ((activeTool === 'block' || activeTool === 'terrain') && p.tileAnchor) {
        const anchor = p.tileAnchor;
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const targetCol = Math.floor(clampedX / TILE_SIZE);
        const targetRow = Math.floor((clampedY - phaseY) / TILE_SIZE);
        if (targetCol !== anchor.lastCol || targetRow !== anchor.lastRow) {
          walkGridLine(anchor.lastCol, anchor.lastRow, targetCol, targetRow, (col, row) => {
            if (col === anchor.lastCol && row === anchor.lastRow) return;
            placeSolid(col * TILE_SIZE, row * TILE_SIZE + phaseY);
          });
          anchor.lastCol = targetCol;
          anchor.lastRow = targetRow;
        }
      } else if (activeTool === 'conveyor' && p.tileAnchor) {
        const anchor = p.tileAnchor;
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const filterMats = propsRef.current.filterElements.map(filterElementToMat);
        const isFiltering = filterMats.length > 0;
        const dx = clampedX - anchor.anchorX;
        if (!anchor.dirLocked && Math.abs(dx) >= 2) {
          const nextDir: -1 | 1 = dx >= 0 ? 1 : -1;
          anchor.dir = nextDir;
          anchor.dirLocked = true;
          lastConveyorDirRef.current = nextDir;
          if (isFiltering) {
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
            // Orient the starting tile if still on the same row as the stroke began
            if (targetRow === Math.floor((anchor.firstTop - phaseY) / TILE_SIZE)) {
              if (isFiltering) {
                engine.setFilterDir(anchor.lastCol * TILE_SIZE, anchor.lastRow * TILE_SIZE + phaseY, dragDir);
              } else {
                engine.setConveyorDir(anchor.lastCol * TILE_SIZE, anchor.lastRow * TILE_SIZE + phaseY, dragDir);
              }
            }
          }
          walkGridLine(anchor.lastCol, anchor.lastRow, targetCol, targetRow, (col, row) => {
            if (col === anchor.lastCol && row === anchor.lastRow) return;
            if (isFiltering) {
              engine.placeFilterTile(col * TILE_SIZE, row * TILE_SIZE + phaseY, anchor.dir, filterMats);
            } else {
              engine.placeConveyorTile(col * TILE_SIZE, row * TILE_SIZE + phaseY, anchor.dir);
            }
          });
          anchor.lastCol = targetCol;
          anchor.lastRow = targetRow;
        }
      } else if (activeTool === 'hopper' && p.tileAnchor) {
        const anchor = p.tileAnchor;
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const mode = propsRef.current.hopperMode;
        const targetCol = Math.floor(clampedX / TILE_SIZE);
        const targetRow = Math.floor((clampedY - phaseY) / TILE_SIZE);
        // Avanza celda a celda (sin diagonales): cada tramo apunta hacia el siguiente
        while (anchor.lastCol !== targetCol || anchor.lastRow !== targetRow) {
          const dc = targetCol - anchor.lastCol;
          const dr = targetRow - anchor.lastRow;
          const horizontal = Math.abs(dc) >= Math.abs(dr);
          const col = anchor.lastCol + (horizontal ? Math.sign(dc) : 0);
          const row = anchor.lastRow + (horizontal ? 0 : Math.sign(dr));
          const dir: HopperDirection = horizontal ? (dc > 0 ? 'right' : 'left') : dr > 0 ? 'down' : 'up';
          lastHopperDirRef.current = dir;
          propsRef.current.onHopperDirection(dir);
          engine.setHopperOut(anchor.lastCol * TILE_SIZE, anchor.lastRow * TILE_SIZE + phaseY, dir);
          engine.placeHopperTile(col * TILE_SIZE, row * TILE_SIZE + phaseY, dir, mode);
          anchor.lastCol = col;
          anchor.lastRow = row;
        }
      } else if ((activeTool === 'emitter' || activeTool === 'sink') && p.tileAnchor) {
        const anchor = p.tileAnchor;
        const phaseY = ((engine.height % TILE_SIZE) + TILE_SIZE) % TILE_SIZE;
        const mat = activeTool === 'sink' ? null : filterElementToMat(propsRef.current.emitterElement);
        const targetCol = Math.floor(clampedX / TILE_SIZE);
        const targetRow = Math.floor((clampedY - phaseY) / TILE_SIZE);
        if (targetCol !== anchor.lastCol || targetRow !== anchor.lastRow) {
          walkGridLine(anchor.lastCol, anchor.lastRow, targetCol, targetRow, (col, row) => {
            engine.placeHoleTile(col * TILE_SIZE, row * TILE_SIZE + phaseY, mat);
          });
          anchor.lastCol = targetCol;
          anchor.lastRow = targetRow;
        }
      } else if (activeTool === 'hand') {
        engine.scoopLine(p.prevGridX, p.prevGridY, clampedX, clampedY, size);
      } else if (activeTool === 'eraser') {
        engine.eraseLine(p.prevGridX, p.prevGridY, clampedX, clampedY, size);
      }
    };

    const releasePointer = (e?: PointerEvent) => {
      if (e && e.pointerType === 'touch') {
        touchMapRef.current.delete(e.pointerId);
        if (touchMapRef.current.size < 2) {
          pinchRef.current = null;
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
          propsRef.current.toolSize
        );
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
      p.tileAnchor = null;
      p.vx = 0;
      p.vy = 0;
      if (e && e.pointerType === 'touch') {
        p.inside = false;
      }
      propsRef.current.onStats(engine.getStats());
    };

    const handlePointerLeave = () => {
      if (!pointerRef.current.active) {
        pointerRef.current.inside = false;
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

      const p = pointerRef.current;
      const { tool: activeTool, toolSize: size, paused: isPaused } = propsRef.current;

      if (now - p.lastMoveTime > 40) {
        p.vx *= 0.82;
        p.vy *= 0.82;
      }

      if (p.active && p.gridX !== null && p.gridY !== null) {
        const paintMat = toolToPaintMaterial(activeTool);
        if (paintMat !== null) {
          const { left, top } = SandEngine.getSquareOrigin(p.gridX, p.gridY, TILE_SIZE);
          engine.paintMaterialSquare(paintMat, left, top, TILE_SIZE);
        } else if (activeTool === 'hand') {
          engine.scoopSquare(p.gridX, p.gridY, size);
          engine.updateHeld(dt, p.vx, p.vy, size);
        } else if (activeTool === 'eraser') {
          const { left, top } = SandEngine.getSquareOrigin(p.gridX, p.gridY, size);
          engine.eraseSquare(left, top, size);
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

      const mining = activeTool === 'pickaxe' && p.active && !pinchRef.current && !panDragRef.current;
      engine.updateTerrain(dt, mining ? p.gridX : null, mining ? p.gridY : null);

      const isHoldingHand = activeTool === 'hand' && p.active;
      engine.renderToBuffer(p.gridX, p.gridY, isHoldingHand, size);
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
      // Borde del tablero dentro de la ventana
      displayCtx.strokeStyle = '#3c362e';
      displayCtx.lineWidth = 1;
      displayCtx.strokeRect(
        (-v.panX * cw) / viewW - 0.5,
        (-v.panY * ch) / viewH - 0.5,
        (engine.width * cw) / viewW + 1,
        (engine.height * ch) / viewH + 1
      );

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

        if (activeTool === 'block' || activeTool === 'terrain' || activeTool === 'pickaxe' || activeTool === 'laser' || activeTool === 'conveyor' || activeTool === 'hopper' || activeTool === 'emitter' || activeTool === 'sink' || activeTool === 'portal') {
          const origin = SandEngine.getTileOrigin(p.gridX, p.gridY, engine.height);
          left = origin.left;
          top = origin.top;
          drawSize = TILE_SIZE;
        } else if (activeTool === 'hand' || activeTool === 'eraser') {
          drawSize = Math.max(1, Math.round(size));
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
        } else if (activeTool === 'leaves' || activeTool === 'coal' || activeTool === 'compost' || activeTool === 'acid' || activeTool === 'gas') {
          displayCtx.fillStyle = FILTER_PREVIEW_COLOR[activeTool];
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle =
            activeTool === 'leaves'
              ? 'rgba(130, 205, 100, 0.9)'
              : activeTool === 'coal'
                ? 'rgba(165, 165, 170, 0.9)'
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
        } else if (activeTool === 'block' || activeTool === 'laser') {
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
        } else if (activeTool === 'pickaxe') {
          // Marco sobre el bloque apuntado y una picota que golpea al mantener pulsado
          displayCtx.strokeStyle = 'rgba(242, 236, 225, 0.85)';
          displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.3);
          displayCtx.strokeRect(rx, ry, rw, rh);
          const u = Math.max(16, strokeScale * 5);
          displayCtx.save();
          displayCtx.translate(rx + rw + u * 0.35, ry);
          if (p.active) displayCtx.rotate(-0.6 * Math.abs(Math.sin(now / 90)));
          displayCtx.lineCap = 'round';
          for (const [color, width] of [['#141311', 0.26], ['#f2ece1', 0.12]] as const) {
            displayCtx.strokeStyle = color;
            displayCtx.lineWidth = u * width;
            displayCtx.beginPath();
            displayCtx.moveTo(u * 0.35, u * 0.45);
            displayCtx.lineTo(-u * 0.3, -u * 0.2);
            displayCtx.moveTo(-u * 0.55, u * 0.15);
            displayCtx.quadraticCurveTo(-u * 0.45, -u * 0.35, u * 0.05, -u * 0.5);
            displayCtx.stroke();
          }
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
        } else if (activeTool === 'portal') {
          const exit = engine.nextPortalIsExit();
          displayCtx.fillStyle = exit ? 'rgba(225, 52, 52, 0.35)' : 'rgba(40, 120, 240, 0.35)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = exit ? '#ef4444' : '#3b82f6';
          displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.36);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'sink') {
          displayCtx.fillStyle = 'rgba(8, 8, 10, 0.7)';
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = 'rgba(242, 242, 240, 0.92)';
          displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.36);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'emitter') {
          displayCtx.fillStyle = FILTER_PREVIEW_COLOR[propsRef.current.emitterElement];
          displayCtx.fillRect(rx, ry, rw, rh);
          displayCtx.strokeStyle = 'rgba(242, 242, 240, 0.92)';
          displayCtx.lineWidth = Math.max(1.4, strokeScale * 0.36);
          displayCtx.strokeRect(rx, ry, rw, rh);
        } else if (activeTool === 'hand') {
          const heldCount = engine.getHeldCount();
          const cap = engine.getHandCapacity(drawSize);
          const fillRatio = cap > 0 ? Math.min(1, heldCount / cap) : 0;

          if (p.active) {
            displayCtx.strokeStyle = 'rgba(229, 169, 76, 0.45)';
            displayCtx.lineWidth = Math.max(1.5, strokeScale * 0.38);
            displayCtx.strokeRect(rx, ry, rw, rh);

            if (fillRatio > 0.01) {
              displayCtx.fillStyle = '#e5a94c';
              displayCtx.fillRect(rx, ry - Math.max(3, strokeScale * 0.9), rw * fillRatio, Math.max(2, strokeScale * 0.55));
            }
          } else {
            displayCtx.setLineDash([Math.max(4, strokeScale * 1.2), Math.max(3, strokeScale * 1)]);
            displayCtx.strokeStyle = 'rgba(242, 236, 225, 0.6)';
            displayCtx.lineWidth = Math.max(1.2, strokeScale * 0.32);
            displayCtx.strokeRect(rx, ry, rw, rh);
          }
        } else if (activeTool === 'eraser') {
          const targets = propsRef.current.eraseTargets;
          const first = targets.includes('blocks') ? '245, 158, 11' : '34, 211, 238';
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
      cancelAnimationFrame(rafId);
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeObserver.disconnect();
      displayCanvas.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', releasePointer);
      window.removeEventListener('pointercancel', releasePointer);
      displayCanvas.removeEventListener('pointerleave', handlePointerLeave);
      displayCanvas.removeEventListener('wheel', handleWheel);
    };
  }, []);

  return (
    <canvas
      ref={displayCanvasRef}
      aria-label={`Área de simulación pixel art ${gridWidth} por ${gridHeight}`}
      className="absolute inset-0 block h-full w-full pixelated touch-none select-none focus-visible:outline-none"
      style={{
        touchAction: 'none',
        cursor: tool === null ? (viewRef.current.zoom > 1.01 ? 'grab' : 'default') : 'none',
      }}
    />
  );
}
