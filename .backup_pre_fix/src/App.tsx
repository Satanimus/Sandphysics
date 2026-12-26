import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  BrickWall,
  Check,
  ChevronDown,
  Droplets,
  Eraser,
  Flame,
  Hand,
  Pause,
  Play,
  RotateCcw,
  Smartphone,
  Snowflake,
  StepForward,
  Wind,
  ZoomIn,
} from 'lucide-react';
import { SandCanvas } from './components/SandCanvas';
import {
  DEFAULT_GRID_HEIGHT,
  DEFAULT_GRID_WIDTH,
  MAX_GRID_SIZE,
  MAX_TOOL_SIZE,
  MIN_GRID_SIZE,
  MIN_TOOL_SIZE,
  SIZE_PRESETS,
  TILE_SIZE,
  type FilterElement,
  type SimStats,
  type ToolMode,
} from './sim/types';

interface ToolOption {
  id: ToolMode;
  label: string;
  keyHint: string;
  description: string;
}

const TOOL_OPTIONS: ToolOption[] = [
  { id: 'sand', label: 'Arena', keyHint: '1', description: 'Granos que caen y se hunden en el agua' },
  { id: 'block', label: 'Bloque', keyHint: '2', description: 'Barrera sólida fija de 5 × 5 px' },
  { id: 'conveyor', label: 'Cinta', keyHint: '3', description: 'Cinta fija 5 × 5 px; arrastra para darle dirección' },
  { id: 'hopper', label: 'Tolva', keyHint: '4', description: 'Sube arena y nieve que entran en sus 3 px internos' },
  { id: 'filter', label: 'Filtro', keyHint: '5', description: 'Deja pasar solo el elemento elegido; el resto avanza encima' },
  { id: 'water', label: 'Agua', keyHint: '6', description: 'Líquido que fluye y se nivela' },
  { id: 'snow', label: 'Nieve', keyHint: '7', description: 'Cae lento en aire y se hunde suave en agua' },
  { id: 'lava', label: 'Lava', keyHint: '8', description: 'Líquido espeso; transforma el agua en vapor' },
  { id: 'steam', label: 'Vapor', keyHint: '9', description: 'Sube lento, atraviesa arena y nieve y se nivela arriba' },
  { id: 'hand', label: 'Mano', keyHint: '0', description: 'Recoge y mueve elementos sueltos' },
  { id: 'eraser', label: 'Goma', keyHint: '-', description: 'Borra elementos o bloques, cintas, tolvas y filtros' },
];

const FILTER_OPTIONS: { id: FilterElement; label: string; color: string }[] = [
  { id: 'sand', label: 'Arena', color: '#e5b869' },
  { id: 'water', label: 'Agua', color: '#4098e0' },
  { id: 'snow', label: 'Nieve', color: '#e8eef4' },
  { id: 'lava', label: 'Lava', color: '#f06622' },
  { id: 'steam', label: 'Vapor', color: '#c6d2dc' },
];

function getFilterColor(el: FilterElement): string {
  return FILTER_OPTIONS.find((o) => o.id === el)?.color ?? '#e5b869';
}

function ToolIcon({
  tool,
  filterElement,
  className,
}: {
  tool: ToolMode;
  filterElement: FilterElement;
  className?: string;
}) {
  if (tool === 'sand') {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
        <rect x="7" y="1" width="2" height="2" />
        <rect x="4" y="5" width="2" height="2" />
        <rect x="10" y="4" width="2" height="2" />
        <rect x="7" y="8" width="2" height="2" />
        <rect x="2" y="12" width="3" height="3" />
        <rect x="6" y="11" width="4" height="4" />
        <rect x="11" y="12" width="3" height="3" />
      </svg>
    );
  }
  if (tool === 'conveyor') {
    return (
      <svg viewBox="0 0 10 10" className={className} aria-hidden="true">
        <rect x="0" y="0" width="10" height="10" fill="#9298a2" />
        <rect x="4" y="0" width="2" height="2" fill="#ef4444" />
        <rect x="2" y="2" width="6" height="6" fill="#f2f2f0" />
        <rect x="4" y="4" width="2" height="2" fill="#16161a" />
      </svg>
    );
  }
  if (tool === 'hopper') {
    return (
      <svg viewBox="0 0 12 12" fill="none" className={className} aria-hidden="true">
        <rect x="1.5" y="1.5" width="9" height="9" stroke="currentColor" strokeWidth="1.5" />
        <path d="M6 8.5V3.75M6 3.75L4 5.75M6 3.75L8 5.75" stroke="currentColor" strokeWidth="1.35" strokeLinecap="square" />
      </svg>
    );
  }
  if (tool === 'filter') {
    const sieve = getFilterColor(filterElement);
    return (
      <svg viewBox="0 0 10 10" className={className} aria-hidden="true">
        <rect x="0" y="0" width="10" height="10" fill="#141311" />
        <rect x="0" y="0" width="10" height="2" fill="#9298a2" />
        <rect x="0" y="8" width="10" height="2" fill="#7a808a" />
        <rect x="0" y="2" width="2" height="6" fill="#9298a2" />
        <rect x="8" y="2" width="2" height="6" fill="#7a808a" />
        <rect x="4" y="0" width="2" height="2" fill="#ef4444" />
        <rect x="2" y="2" width="2" height="2" fill={sieve} />
        <rect x="6" y="2" width="2" height="2" fill={sieve} />
        <rect x="4" y="4" width="2" height="2" fill={sieve} />
        <rect x="2" y="6" width="2" height="2" fill={sieve} />
        <rect x="6" y="6" width="2" height="2" fill={sieve} />
      </svg>
    );
  }
  if (tool === 'block') return <BrickWall className={className} aria-hidden="true" />;
  if (tool === 'water') return <Droplets className={className} aria-hidden="true" />;
  if (tool === 'snow') return <Snowflake className={className} aria-hidden="true" />;
  if (tool === 'lava') return <Flame className={className} aria-hidden="true" />;
  if (tool === 'steam') return <Wind className={className} aria-hidden="true" />;
  if (tool === 'hand') return <Hand className={className} aria-hidden="true" />;
  return <Eraser className={className} aria-hidden="true" />;
}

function getActiveToolStyle(id: ToolMode): string {
  if (id === 'water') return 'bg-[#3b93d9] text-[#0c1a28] border-[#52a6e8]';
  if (id === 'snow') return 'bg-[#e3ebf2] text-[#172028] border-[#f0f5f9]';
  if (id === 'lava') return 'bg-[#e05c1e] text-[#1c0c04] border-[#f07a3d]';
  if (id === 'steam') return 'bg-[#bcc8d4] text-[#141a20] border-[#d3dee8]';
  if (id === 'block') return 'bg-[#d9d2c7] text-[#171411] border-[#e6e0d6]';
  if (id === 'conveyor') return 'bg-[#2a2d32] text-[#f2ece1] border-[#9298a2]';
  if (id === 'hopper') return 'bg-[#7d8590] text-[#111316] border-[#a6aeb8]';
  if (id === 'filter') return 'bg-[#2a2d32] text-[#f2ece1] border-[#9298a2]';
  if (id === 'eraser') return 'bg-[#c96059] text-[#171211] border-[#d87770]';
  return 'bg-[#e5a94c] text-[#17130d] border-[#e5a94c]';
}

export default function App() {
  const [gridWidth, setGridWidth] = useState(DEFAULT_GRID_WIDTH);
  const [gridHeight, setGridHeight] = useState(DEFAULT_GRID_HEIGHT);
  const [widthInput, setWidthInput] = useState(String(DEFAULT_GRID_WIDTH));
  const [heightInput, setHeightInput] = useState(String(DEFAULT_GRID_HEIGHT));

  const [tool, setTool] = useState<ToolMode | null>('sand');
  const [filterElement, setFilterElement] = useState<FilterElement>('sand');
  const [quickFilterMenuOpen, setQuickFilterMenuOpen] = useState(false);
  const [sideFilterMenuOpen, setSideFilterMenuOpen] = useState(false);
  const quickFilterWrapRef = useRef<HTMLDivElement | null>(null);
  const [toolSize, setToolSize] = useState(12);
  const [sizeInput, setSizeInput] = useState('12');
  const [paused, setPaused] = useState(false);
  const [gravityAngle, setGravityAngle] = useState(0);
  const [gravityInput, setGravityInput] = useState('0');
  const [sensorEnabled, setSensorEnabled] = useState(false);
  const [sensorHint, setSensorHint] = useState<string | null>(null);
  const gravSmoothRef = useRef({ gx: 0, gy: 1, initialized: false });
  const [resetToken, setResetToken] = useState(0);
  const [stepToken, setStepToken] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [zoomResetToken, setZoomResetToken] = useState(0);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [stats, setStats] = useState<SimStats>({
    sandCount: 0,
    waterCount: 0,
    snowCount: 0,
    lavaCount: 0,
    steamCount: 0,
    blockCount: 0,
    conveyorCount: 0,
    hopperCount: 0,
    filterCount: 0,
    heldCount: 0,
  });

  const isFixedTileTool = tool === 'block' || tool === 'conveyor' || tool === 'hopper' || tool === 'filter';
  const sizeDisabled = tool === null || isFixedTileTool;

  const clampGrid = (n: number) => Math.max(MIN_GRID_SIZE, Math.min(MAX_GRID_SIZE, Math.round(n)));

  const handleWidthInputChange = (raw: string) => {
    setWidthInput(raw);
    const parsed = parseInt(raw, 10);
    if (!Number.isNaN(parsed) && parsed >= MIN_GRID_SIZE && parsed <= MAX_GRID_SIZE) {
      setGridWidth(parsed);
    }
  };

  const handleWidthCommit = () => {
    const parsed = parseInt(widthInput, 10);
    if (Number.isNaN(parsed)) {
      setWidthInput(String(gridWidth));
      return;
    }
    const clamped = clampGrid(parsed);
    setGridWidth(clamped);
    setWidthInput(String(clamped));
  };

  const handleHeightInputChange = (raw: string) => {
    setHeightInput(raw);
    const parsed = parseInt(raw, 10);
    if (!Number.isNaN(parsed) && parsed >= MIN_GRID_SIZE && parsed <= MAX_GRID_SIZE) {
      setGridHeight(parsed);
    }
  };

  const handleHeightCommit = () => {
    const parsed = parseInt(heightInput, 10);
    if (Number.isNaN(parsed)) {
      setHeightInput(String(gridHeight));
      return;
    }
    const clamped = clampGrid(parsed);
    setGridHeight(clamped);
    setHeightInput(String(clamped));
  };

  const applyToolSize = useCallback((next: number) => {
    const clamped = Math.max(MIN_TOOL_SIZE, Math.min(MAX_TOOL_SIZE, Math.round(next)));
    setToolSize(clamped);
    setSizeInput(String(clamped));
  }, []);

  const handleSizeInputChange = (raw: string) => {
    setSizeInput(raw);
    const parsed = parseInt(raw, 10);
    if (!Number.isNaN(parsed) && parsed >= MIN_TOOL_SIZE && parsed <= MAX_TOOL_SIZE) {
      setToolSize(parsed);
    }
  };

  const handleSizeInputBlur = () => {
    const parsed = parseInt(sizeInput, 10);
    if (Number.isNaN(parsed)) {
      setSizeInput(String(toolSize));
      return;
    }
    applyToolSize(parsed);
  };

  const handleReset = useCallback(() => {
    setResetToken((n) => n + 1);
  }, []);

  const handleTogglePause = useCallback(() => {
    setPaused((p) => !p);
  }, []);

  const handleStep = useCallback(() => {
    setPaused(true);
    setStepToken((n) => n + 1);
  }, []);

  const normalizeGravityAngle = (deg: number): number => {
    let norm = (((deg + 180) % 360) + 360) % 360 - 180;
    if (norm === -180 && deg > 0) norm = 180;
    return Math.round(norm * 10) / 10;
  };

  const handleGravityInputChange = (raw: string) => {
    setSensorEnabled(false);
    setSensorHint(null);
    setGravityInput(raw);
    if (raw === '' || raw === '-') return;
    const parsed = parseFloat(raw);
    if (!Number.isNaN(parsed) && Number.isFinite(parsed)) {
      setGravityAngle(normalizeGravityAngle(parsed));
    }
  };

  const handleGravityCommit = () => {
    const parsed = parseFloat(gravityInput);
    if (Number.isNaN(parsed) || !Number.isFinite(parsed)) {
      setGravityInput(String(gravityAngle));
      return;
    }
    const norm = normalizeGravityAngle(parsed);
    setGravityAngle(norm);
    setGravityInput(String(norm));
  };

  const handleResetGravity = () => {
    setSensorEnabled(false);
    setSensorHint(null);
    setGravityAngle(0);
    setGravityInput('0');
    gravSmoothRef.current = { gx: 0, gy: 1, initialized: false };
  };

  const handleToggleSensor = async () => {
    if (sensorEnabled) {
      setSensorEnabled(false);
      setSensorHint(null);
      return;
    }

    if (typeof window === 'undefined' || typeof DeviceMotionEvent === 'undefined') {
      setSensorHint('No disponible en este dispositivo');
      return;
    }

    const dme = DeviceMotionEvent as typeof DeviceMotionEvent & {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };

    if (typeof dme.requestPermission === 'function') {
      try {
        const res = await dme.requestPermission();
        if (res !== 'granted') {
          setSensorHint('Permiso denegado');
          return;
        }
      } catch {
        setSensorHint('No se pudo activar el sensor');
        return;
      }
    }

    gravSmoothRef.current.initialized = false;
    setSensorHint(null);
    setSensorEnabled(true);
  };

  useEffect(() => {
    if (!sensorEnabled) return;

    const isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const sign = isIOS ? -1 : 1;

    const onDeviceMotion = (e: DeviceMotionEvent) => {
      const acc = e.accelerationIncludingGravity;
      if (!acc || acc.x === null || acc.y === null) return;

      // Convert raw accelerometer reading to screen-space gravity vector (+X right, +Y down)
      let gx = -acc.x * sign;
      let gy = acc.y * sign;

      const screenAngle =
        typeof window.screen?.orientation?.angle === 'number'
          ? window.screen.orientation.angle
          : typeof (window as unknown as { orientation?: number }).orientation === 'number'
          ? (window as unknown as { orientation: number }).orientation
          : 0;

      if (screenAngle === 90) {
        const tmp = gx;
        gx = -gy;
        gy = tmp;
      } else if (screenAngle === -90 || screenAngle === 270) {
        const tmp = gx;
        gx = gy;
        gy = -tmp;
      } else if (screenAngle === 180) {
        gx = -gx;
        gy = -gy;
      }

      // Ignore flat-on-table readings so gravity doesn't spin randomly
      const mag = Math.hypot(gx, gy);
      if (mag < 1.8) return;

      const nx = gx / mag;
      const ny = gy / mag;
      const s = gravSmoothRef.current;
      if (!s.initialized) {
        s.gx = nx;
        s.gy = ny;
        s.initialized = true;
      } else {
        const alpha = 0.22;
        s.gx = s.gx + (nx - s.gx) * alpha;
        s.gy = s.gy + (ny - s.gy) * alpha;
      }

      const deg = Math.round((Math.atan2(s.gx, s.gy) * 180) / Math.PI);
      setGravityAngle(deg);
      setGravityInput(String(deg));
    };

    window.addEventListener('devicemotion', onDeviceMotion);
    return () => window.removeEventListener('devicemotion', onDeviceMotion);
  }, [sensorEnabled]);

  const handleFirstInteract = useCallback(() => {
    setHasInteracted(true);
  }, []);

  const handleSelectTool = useCallback(
    (id: ToolMode, source: 'quick' | 'side') => {
      if (id === 'filter') {
        if (tool === 'filter') {
          setTool(null);
          setQuickFilterMenuOpen(false);
          setSideFilterMenuOpen(false);
        } else {
          setTool('filter');
          setQuickFilterMenuOpen(source === 'quick');
          setSideFilterMenuOpen(source === 'side');
        }
        return;
      }

      setTool((current) => (current === id ? null : id));
      setQuickFilterMenuOpen(false);
      setSideFilterMenuOpen(false);
    },
    [tool]
  );

  const handleChooseFilterElement = useCallback((el: FilterElement) => {
    setFilterElement(el);
    setQuickFilterMenuOpen(false);
    setSideFilterMenuOpen(false);
  }, []);

  // Close the quick-access filter popover when clicking outside it
  useEffect(() => {
    if (!quickFilterMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (quickFilterWrapRef.current && !quickFilterWrapRef.current.contains(e.target as Node)) {
        setQuickFilterMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [quickFilterMenuOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === 'Escape') {
        setQuickFilterMenuOpen(false);
        setSideFilterMenuOpen(false);
        setTool(null);
      } else if (e.key === 'r' || e.key === 'R') {
        setResetToken((n) => n + 1);
      } else if (e.key === '1') {
        handleSelectTool('sand', 'side');
      } else if (e.key === '2') {
        handleSelectTool('block', 'side');
      } else if (e.key === '3') {
        handleSelectTool('conveyor', 'side');
      } else if (e.key === '4') {
        handleSelectTool('hopper', 'side');
      } else if (e.key === '5') {
        handleSelectTool('filter', 'quick');
      } else if (e.key === '6') {
        handleSelectTool('water', 'side');
      } else if (e.key === '7') {
        handleSelectTool('snow', 'side');
      } else if (e.key === '8') {
        handleSelectTool('lava', 'side');
      } else if (e.key === '9') {
        handleSelectTool('steam', 'side');
      } else if (e.key === '0') {
        handleSelectTool('hand', 'side');
      } else if (e.key === '-') {
        handleSelectTool('eraser', 'side');
      } else if (e.key === 'ArrowRight' && paused) {
        setStepToken((n) => n + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paused, handleSelectTool]);

  const activePreset = SIZE_PRESETS.find((p) => p.size === toolSize)?.id ?? null;
  const activeToolMeta = tool ? TOOL_OPTIONS.find((t) => t.id === tool) ?? null : null;
  const isEmpty =
    stats.sandCount === 0 &&
    stats.waterCount === 0 &&
    stats.snowCount === 0 &&
    stats.lavaCount === 0 &&
    stats.steamCount === 0 &&
    stats.blockCount === 0 &&
    stats.conveyorCount === 0 &&
    stats.hopperCount === 0 &&
    stats.filterCount === 0;

  return (
    <div className="min-h-dvh flex flex-col bg-[#121110] text-[#f2ece1]">
      {/* Header with title + inline X / Y stage size editor + counters */}
      <header className="w-full max-w-[980px] mx-auto px-4 sm:px-6 pt-4 pb-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
          <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#f5efe4] whitespace-nowrap shrink-0">
            Caja de Arena
          </h1>

          {/* Editable stage size X / Y */}
          <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums" role="group" aria-label="Tamaño del escenario">
            <label className="flex items-center bg-[#181614] border border-[#302b25] focus-within:border-[#e5a94c] transition-colors">
              <span className="pl-2 pr-1 text-[11px] text-[#8d8477] select-none">X</span>
              <input
                type="number"
                inputMode="numeric"
                min={MIN_GRID_SIZE}
                max={MAX_GRID_SIZE}
                step={1}
                value={widthInput}
                onChange={(e) => handleWidthInputChange(e.target.value)}
                onBlur={handleWidthCommit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                aria-label="Ancho del escenario en píxeles"
                className="w-12 h-[30px] pr-1.5 bg-transparent text-right text-xs text-[#f5efe4] focus:outline-none"
              />
            </label>

            <span aria-hidden="true" className="text-[#5e554a] select-none">×</span>

            <label className="flex items-center bg-[#181614] border border-[#302b25] focus-within:border-[#e5a94c] transition-colors">
              <span className="pl-2 pr-1 text-[11px] text-[#8d8477] select-none">Y</span>
              <input
                type="number"
                inputMode="numeric"
                min={MIN_GRID_SIZE}
                max={MAX_GRID_SIZE}
                step={1}
                value={heightInput}
                onChange={(e) => handleHeightInputChange(e.target.value)}
                onBlur={handleHeightCommit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                aria-label="Alto del escenario en píxeles"
                className="w-12 h-[30px] pr-1.5 bg-transparent text-right text-xs text-[#f5efe4] focus:outline-none"
              />
            </label>
          </div>

          {/* Continuous gravity angle editor + mobile sensor toggle */}
          <div className="flex items-center gap-1 text-xs font-mono tabular-nums" role="group" aria-label="Ángulo de gravedad">
            <button
              type="button"
              onClick={handleResetGravity}
              title={`Gravedad ${gravityAngle}° (clic para restablecer a 0°)`}
              aria-label="Restablecer gravedad a 0 grados"
              className="w-[30px] h-[30px] flex items-center justify-center bg-[#181614] border border-[#302b25] hover:border-[#e5a94c] text-[#e5a94c] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
            >
              <ArrowDown
                className="w-3.5 h-3.5 transition-transform duration-100"
                style={{ transform: `rotate(${-gravityAngle}deg)` }}
                aria-hidden="true"
              />
            </button>
            <label className="flex items-center bg-[#181614] border border-[#302b25] focus-within:border-[#e5a94c] transition-colors">
              <input
                type="number"
                inputMode="decimal"
                step={5}
                value={gravityInput}
                onChange={(e) => handleGravityInputChange(e.target.value)}
                onBlur={handleGravityCommit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                aria-label="Ángulo de gravedad en grados"
                className="w-12 h-[30px] pl-1.5 bg-transparent text-right text-xs text-[#f5efe4] focus:outline-none"
              />
              <span className="pr-2 pl-0.5 text-[11px] text-[#8d8477] select-none">°</span>
            </label>
            <button
              type="button"
              onClick={handleToggleSensor}
              aria-pressed={sensorEnabled}
              title={sensorEnabled ? 'Desactivar sensor de inclinación' : 'Usar inclinación del celular'}
              aria-label={sensorEnabled ? 'Desactivar sensor de inclinación' : 'Usar inclinación del celular'}
              className={`w-[30px] h-[30px] flex items-center justify-center border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                sensorEnabled
                  ? 'bg-[#e5a94c] border-[#e5a94c] text-[#17130d]'
                  : 'bg-[#181614] border-[#302b25] text-[#9e9486] hover:border-[#e5a94c] hover:text-[#f5efe4]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            {sensorHint && (
              <span className="text-[10px] font-sans text-[#d4a26a] ml-0.5">{sensorHint}</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 text-xs font-mono tabular-nums text-[#a89e8f] whitespace-nowrap shrink-0">
          <span>
            En mano <strong className="text-[#e5a94c] font-medium">{stats.heldCount.toLocaleString('es-ES')}</strong>
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-[#453e36]">·</span>
          <span className="hidden sm:inline">
            Arena <strong className="text-[#dfd7c9] font-medium">{stats.sandCount.toLocaleString('es-ES')}</strong>
          </span>
          <span aria-hidden="true" className="hidden md:inline text-[#453e36]">·</span>
          <span className="hidden md:inline">
            Agua <strong className="text-[#69b6f0] font-medium">{stats.waterCount.toLocaleString('es-ES')}</strong>
          </span>
          <span aria-hidden="true" className="hidden md:inline text-[#453e36]">·</span>
          <span className="hidden md:inline">
            Nieve <strong className="text-[#e6edf4] font-medium">{stats.snowCount.toLocaleString('es-ES')}</strong>
          </span>
          <span aria-hidden="true" className="hidden lg:inline text-[#453e36]">·</span>
          <span className="hidden lg:inline">
            Lava <strong className="text-[#f07a3d] font-medium">{stats.lavaCount.toLocaleString('es-ES')}</strong>
          </span>
          <span aria-hidden="true" className="hidden xl:inline text-[#453e36]">·</span>
          <span className="hidden xl:inline">
            Vapor <strong className="text-[#c6d2dc] font-medium">{stats.steamCount.toLocaleString('es-ES')}</strong>
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-[#453e36]">·</span>
          <span className="hidden sm:inline">
            Bloques <strong className="text-[#c8c0b4] font-medium">{stats.blockCount.toLocaleString('es-ES')}</strong>
          </span>
          <span aria-hidden="true" className="hidden lg:inline text-[#453e36]">·</span>
          <span className="hidden lg:inline">
            Cintas <strong className="text-[#f0716b] font-medium">{stats.conveyorCount.toLocaleString('es-ES')}</strong>
          </span>
          <span aria-hidden="true" className="hidden lg:inline text-[#453e36]">·</span>
          <span className="hidden lg:inline">
            Tolvas <strong className="text-[#b5bcc6] font-medium">{stats.hopperCount.toLocaleString('es-ES')}</strong>
          </span>
          <span aria-hidden="true" className="hidden xl:inline text-[#453e36]">·</span>
          <span className="hidden xl:inline">
            Filtros <strong className="text-[#c0c6d0] font-medium">{stats.filterCount.toLocaleString('es-ES')}</strong>
          </span>
        </div>
      </header>

      {/* Main workspace: dynamic X/Y canvas + side tool panel */}
      <main className="flex-1 w-full max-w-[980px] mx-auto flex flex-col lg:flex-row items-center lg:items-start justify-center px-4 sm:px-6 pb-6 gap-5 lg:gap-6">
        <div className="flex-1 w-full flex flex-col items-center gap-2.5">
          {/* Quick-access horizontal icon-only toolbar */}
          <div
            role="toolbar"
            aria-label="Acceso rápido de herramientas"
            className="relative z-20 flex items-center justify-center flex-wrap gap-1 bg-[#181614] border border-[#2f2a24] p-1 max-w-full"
          >
            {TOOL_OPTIONS.map((item) => {
              const isActive = tool === item.id;
              const isFilter = item.id === 'filter';
              const button = (
                <button
                  key={item.id}
                  type="button"
                  aria-label={item.label}
                  aria-pressed={isActive}
                  aria-expanded={isFilter ? quickFilterMenuOpen : undefined}
                  title={isActive ? `${item.label} (clic para deseleccionar)` : item.label}
                  onClick={() => handleSelectTool(item.id, 'quick')}
                  className={`w-10 h-10 flex items-center justify-center border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                    isActive
                      ? getActiveToolStyle(item.id)
                      : 'bg-[#1d1a17] border-[#2d2822] text-[#d5ccbe] hover:border-[#494036] hover:text-[#ffffff]'
                  }`}
                >
                  <ToolIcon tool={item.id} filterElement={filterElement} className="w-[18px] h-[18px]" />
                </button>
              );

              if (!isFilter) return button;

              return (
                <div key={item.id} ref={quickFilterWrapRef} className="relative">
                  {button}
                  {quickFilterMenuOpen && (
                    <div
                      role="radiogroup"
                      aria-label="Elemento a filtrar"
                      className="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 z-30 min-w-[144px] bg-[#151618] border border-[#4a4f57] p-1.5 shadow-[0_14px_30px_rgba(0,0,0,0.65)] flex flex-col gap-1"
                    >
                      {FILTER_OPTIONS.map((opt) => {
                        const checked = filterElement === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="radio"
                            aria-checked={checked}
                            onClick={() => handleChooseFilterElement(opt.id)}
                            className={`min-h-[36px] px-2.5 flex items-center justify-between gap-2 text-xs font-medium border transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                              checked
                                ? 'bg-[#2a2d32] border-[#9aa0aa] text-[#f2ece1]'
                                : 'bg-[#1a1c1f] border-[#2e3238] text-[#c2c7cf] hover:border-[#525861]'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <span
                                className="w-3 h-3 shrink-0 border border-black/30"
                                style={{ backgroundColor: opt.color }}
                                aria-hidden="true"
                              />
                              <span>{opt.label}</span>
                            </span>
                            {checked && <Check className="w-3.5 h-3.5 text-[#c0c6d0]" strokeWidth={2.5} />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div
            className="relative bg-[#181614] border border-[#322d27] p-1.5 sm:p-2 shadow-[0_18px_50px_rgba(0,0,0,0.55)]"
            style={{
              aspectRatio: `${gridWidth} / ${gridHeight}`,
              width: `min(calc(min(100dvh - 165px, 656px) * ${gridWidth} / ${gridHeight}), calc(100vw - 32px), 656px)`,
              maxWidth: '100%',
            }}
          >
            <div className="w-full h-full border border-[#26221d] bg-[#141311] overflow-hidden relative">
              <SandCanvas
                gridWidth={gridWidth}
                gridHeight={gridHeight}
                tool={tool}
                filterElement={filterElement}
                toolSize={toolSize}
                paused={paused}
                gravityAngle={gravityAngle}
                resetToken={resetToken}
                stepToken={stepToken}
                zoomResetToken={zoomResetToken}
                onZoomChange={setZoom}
                onStats={setStats}
                onFirstInteract={handleFirstInteract}
              />

              {zoom > 1.01 && (
                <button
                  type="button"
                  onClick={() => setZoomResetToken((n) => n + 1)}
                  title="Restablecer zoom a 1×"
                  className="absolute top-3 left-3 flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#f2ece1] bg-[#121110]/90 border border-[#3c362e] hover:border-[#e5a94c] px-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
                >
                  <ZoomIn className="w-3 h-3 text-[#e5a94c]" aria-hidden="true" />
                  <span>{zoom.toFixed(1)}×</span>
                  <span className="text-[#8d8477]">1:1</span>
                </button>
              )}

              {!hasInteracted && isEmpty && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                  <p className="text-xs sm:text-sm text-[#e0d6c4]/75 text-center max-w-[280px] leading-relaxed">
                    Área limpia ({gridWidth} × {gridHeight} px). Selecciona un elemento y haz clic o arrastra aquí.
                  </p>
                </div>
              )}

              {paused && (
                <div className="pointer-events-none absolute top-3 right-3 text-[11px] font-mono text-[#e5a94c] bg-[#121110]/85 border border-[#4a3c27] px-2 py-0.5">
                  Pausado
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Side tool panel */}
        <aside
          aria-label="Panel de herramientas"
          className="w-full max-w-[656px] lg:w-[260px] shrink-0 bg-[#181614] border border-[#2f2a24] p-4 flex flex-col gap-5"
        >
          {/* Elements & Tools */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#c9bfb0]">Elementos y herramientas</h2>
              <span className="text-[11px] font-mono text-[#7c7366]">1–0</span>
            </div>

            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Seleccionar herramienta">
              {TOOL_OPTIONS.map((item) => {
                const isActive = tool === item.id;
                const isWide = item.id === 'eraser';
                const isFilter = item.id === 'filter';
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={isActive}
                    aria-expanded={isFilter ? sideFilterMenuOpen : undefined}
                    title={isActive ? `${item.label} (clic para deseleccionar)` : item.label}
                    onClick={() => handleSelectTool(item.id, 'side')}
                    className={`${isWide ? 'col-span-2' : ''} min-h-[44px] px-2.5 flex items-center justify-between gap-1.5 text-sm font-medium border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                      isActive
                        ? getActiveToolStyle(item.id)
                        : 'bg-[#1d1a17] border-[#2d2822] text-[#d5ccbe] hover:border-[#494036] hover:text-[#ffffff]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <ToolIcon tool={item.id} filterElement={filterElement} className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {isFilter && (
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform ${sideFilterMenuOpen ? 'rotate-180' : ''} ${
                            isActive ? 'text-[#c0c6d0]' : 'text-[#736a5e]'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={`text-[10px] font-mono ${
                          isActive ? 'opacity-65' : 'text-[#736a5e]'
                        }`}
                      >
                        {item.keyHint}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {sideFilterMenuOpen && (
              <div
                className="bg-[#151618] border border-[#4a4f57] p-2.5 flex flex-col gap-2"
                role="radiogroup"
                aria-label="Elemento a filtrar"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#c9cfd8]">Filtrar elemento</span>
                  <span className="text-[10px] text-[#848a94]">Solo nuevos</span>
                </div>
                <div className="flex flex-col gap-1">
                  {FILTER_OPTIONS.map((opt) => {
                    const checked = filterElement === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        onClick={() => handleChooseFilterElement(opt.id)}
                        className={`min-h-[36px] px-2.5 flex items-center justify-between gap-2 text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                          checked
                            ? 'bg-[#2a2d32] border-[#9aa0aa] text-[#f2ece1]'
                            : 'bg-[#1a1c1f] border-[#2e3238] text-[#c2c7cf] hover:border-[#525861]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className="w-3.5 h-3.5 flex items-center justify-center border"
                            style={{
                              borderColor: checked ? '#aeb4be' : '#585e68',
                              backgroundColor: checked ? '#aeb4be' : 'transparent',
                            }}
                            aria-hidden="true"
                          >
                            {checked && <Check className="w-2.5 h-2.5 text-[#141618]" strokeWidth={3} />}
                          </span>
                          <span
                            className="w-2.5 h-2.5 shrink-0 border border-black/30"
                            style={{ backgroundColor: opt.color }}
                            aria-hidden="true"
                          />
                          <span>{opt.label}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <p className="text-[12px] text-[#8d8477] leading-snug pt-0.5">
              {activeToolMeta
                ? `${activeToolMeta.description}.`
                : 'Sin herramienta: arrastra en la pantalla para moverte cuando hay zoom.'}
            </p>
          </div>

          <hr className="border-t border-[#2a2520]" />

          {/* Shared square size (locked to 5x5 for Bloque & Cinta) */}
          <div className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#c9bfb0]">Tamaño cuadrado</h2>
              <span className="text-[11px] font-mono tabular-nums text-[#8d8477]">
                {isFixedTileTool ? `${TILE_SIZE} × ${TILE_SIZE} px (fijo)` : `${toolSize} × ${toolSize} px`}
              </span>
            </div>

            <div
              className={`grid grid-cols-3 gap-1 bg-[#141311] p-1 border border-[#2a2520] ${
                sizeDisabled ? 'opacity-45 pointer-events-none' : ''
              }`}
              role="group"
              aria-label="Preajustes de tamaño"
            >
              {SIZE_PRESETS.map((preset) => {
                const isActive = activePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={sizeDisabled}
                    onClick={() => applyToolSize(preset.size)}
                    aria-pressed={isActive}
                    title={`${preset.label}: ${preset.size} px`}
                    className={`min-h-[40px] px-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                      isActive
                        ? 'bg-[#e5a94c] text-[#17130d]'
                        : 'text-[#b7ad9f] hover:text-[#f2ece1] hover:bg-[#231f1b]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <label className={`flex items-center justify-between gap-3 ${sizeDisabled ? 'opacity-45' : ''}`}>
              <span className="text-xs text-[#a89e8f] whitespace-nowrap">Medida exacta</span>
              <div className="flex items-center bg-[#141311] border border-[#342e27] focus-within:border-[#e5a94c] transition-colors">
                <input
                  type="number"
                  inputMode="numeric"
                  disabled={sizeDisabled}
                  min={MIN_TOOL_SIZE}
                  max={MAX_TOOL_SIZE}
                  step={1}
                  value={isFixedTileTool ? String(TILE_SIZE) : sizeInput}
                  onChange={(e) => handleSizeInputChange(e.target.value)}
                  onBlur={handleSizeInputBlur}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  aria-label="Tamaño en píxeles"
                  className="w-16 h-[38px] px-2.5 bg-transparent text-right font-mono tabular-nums text-sm text-[#f5efe4] focus:outline-none disabled:cursor-not-allowed"
                />
                <span className="pr-2.5 text-xs font-mono text-[#7c7366] select-none">px</span>
              </div>
            </label>

            <p className="text-[11px] font-mono tabular-nums text-[#7c7366]">
              {isFixedTileTool
                ? 'Bloques, cintas, tolvas y filtros usan cuadrícula fija de 5 × 5 px.'
                : tool === null
                ? 'Elige una herramienta para pintar o editar.'
                : `Área: ${(toolSize * toolSize).toLocaleString('es-ES')} celdas · Rango ${MIN_TOOL_SIZE}–${MAX_TOOL_SIZE} px`}
            </p>
          </div>

          <hr className="border-t border-[#2a2520]" />

          {/* Simulation controls */}
          <div className="flex flex-col gap-2">
            <h2 className="text-xs font-semibold text-[#c9bfb0]">Simulación</h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleTogglePause}
                title={paused ? 'Reanudar (Espacio)' : 'Pausar (Espacio)'}
                className="flex-1 min-h-[40px] px-2.5 flex items-center justify-center gap-1.5 text-xs font-medium bg-[#1d1a17] border border-[#2d2822] text-[#dfd7c9] hover:border-[#4b4237] hover:text-[#ffffff] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
              >
                {paused ? (
                  <Play className="w-3.5 h-3.5 text-[#e5a94c]" aria-hidden="true" />
                ) : (
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{paused ? 'Reanudar' : 'Pausar'}</span>
              </button>

              {paused && (
                <button
                  type="button"
                  onClick={handleStep}
                  title="Avanzar un paso (Flecha derecha)"
                  aria-label="Avanzar un paso"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center bg-[#1d1a17] border border-[#2d2822] text-[#dfd7c9] hover:border-[#4b4237] hover:text-[#ffffff] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
                >
                  <StepForward className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                onClick={handleReset}
                title="Limpiar todo (R)"
                className="flex-1 min-h-[40px] px-2.5 flex items-center justify-center gap-1.5 text-xs font-medium bg-[#1d1a17] border border-[#2d2822] text-[#dfd7c9] hover:border-[#4b4237] hover:text-[#ffffff] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Limpiar</span>
              </button>
            </div>
          </div>

          <p className="text-[11px] text-[#786f62] leading-relaxed hidden lg:block pt-0.5">
            Rueda del ratón para zoom · Pellizca en táctil · Espacio para pausar · R para limpiar.
          </p>
        </aside>
      </main>
    </div>
  );
}
