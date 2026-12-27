import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  BrickWall,
  Check,
  ChevronDown,
  ChevronUp,
  Droplets,
  Flame,
  Hand,
  Pause,
  Pickaxe,
  Play,
  RotateCcw,
  Rows3,
  Settings,
  Smartphone,
  Snowflake,
  Leaf,
  Gem,
  FlaskConical,
  Square,
  StepForward,
  ZoomIn,
} from 'lucide-react';
import { SandCanvas } from './components/SandCanvas';
import { TERRAIN_LIFE, SAND, SNOW, MIX, LEAVES, COAL, COMPOST, WATER, OIL, LAVA, ACID, STEAM, GAS } from './sim/sandEngine';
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
  type HopperMode,
  type HopperDirection,
  type HoverInfo,
  type EraseTarget,
  type SimStats,
  type ToolMode,
} from './sim/types';
import { BackgroundPicker, type RGB } from './components/BackgroundPicker';

interface ToolOption {
  id: ToolMode;
  label: string;
  keyHint: string;
  description: string;
}

type ToolbarMode = '1' | '2' | 'all';

const TOOLBAR_MODE_OPTIONS: { id: ToolbarMode; label: string }[] = [
  { id: '1', label: '1 fila' },
  { id: '2', label: '2 filas' },
  { id: 'all', label: 'Todos' },
];

const TOOL_OPTIONS: ToolOption[] = [
  { id: 'block', label: 'Bloque', keyHint: '2', description: 'Barrera sólida fija de 5 × 5 px' },
  { id: 'laser', label: 'Láser', keyHint: 'L', description: 'Clic: encender. Arrastrar: apuntar. Rompe terreno' },
  { id: 'terrain', label: 'Terreno', keyHint: 'T', description: 'Bloque de 5 × 5 px que se rompe con la picota' },
  { id: 'hopper', label: 'Tolva', keyHint: '4', description: 'Arrastra para trazar el recorrido; mueve sólidos, líquidos o gases' },
  { id: 'conveyor', label: 'Cinta', keyHint: '3', description: 'Cinta fija 5 × 5 px; arrastra para darle dirección y opcionalmente filtra elementos' },
  { id: 'emitter', label: 'AB', keyHint: 'A', description: 'Agujero blanco: crea sin parar el elemento elegido' },
  { id: 'sink', label: 'AN', keyHint: 'N', description: 'Agujero negro: elimina lo que entra' },
  { id: 'portal', label: 'Portal', keyHint: 'P', description: 'Un toque crea la entrada azul y el siguiente la salida roja' },
  { id: 'sand', label: 'Arena', keyHint: '1', description: 'Granos que caen y se hunden en el agua' },
  { id: 'water', label: 'Agua', keyHint: '6', description: 'Líquido que fluye y se nivela' },
  { id: 'snow', label: 'Nieve', keyHint: '7', description: 'Cae lento en aire y se hunde suave en agua' },
  { id: 'lava', label: 'Lava', keyHint: '8', description: 'Líquido espeso; transforma el agua en vapor' },
  { id: 'steam', label: 'Vapor', keyHint: '9', description: 'Sube lento, atraviesa arena y nieve y se nivela arriba' },
  { id: 'oil', label: 'Oil', keyHint: 'O', description: 'Flota sobre el agua y arde en cadena al tocar lava' },
  { id: 'mix', label: 'Mix', keyHint: 'M', description: 'Sólido brillante multicolor; flota en agua y estalla con lava' },
  { id: 'leaves', label: 'Hojas', keyHint: 'H', description: 'Flotan en agua, la consumen y forman compost; arden lento' },
  { id: 'coal', label: 'Carbón', keyHint: 'C', description: 'Granos negros y grises que caen como la arena' },
  { id: 'compost', label: 'Compost', keyHint: '5', description: 'Granos verde oscuro que caen pesados como el carbón' },
  { id: 'acid', label: 'Ácido', keyHint: 'I', description: 'Disuelve partículas y se convierte en gas' },
  { id: 'gas', label: 'Gas', keyHint: 'G', description: 'Sube, se acumula y estalla con fuego o lava' },
  { id: 'hand', label: 'Mano', keyHint: '0', description: 'Recoge y mueve elementos sueltos' },
  { id: 'eraser', label: 'Goma', keyHint: '-', description: 'Borra bloques, elementos o ambos' },
  { id: 'pickaxe', label: 'Picota', keyHint: 'Q', description: 'Mantén pulsado sobre un terreno para romperlo' },
];

const BLOCK_TOOL_IDS: ToolMode[] = ['block', 'terrain', 'laser', 'hopper', 'conveyor', 'emitter', 'sink', 'portal'];
const SOLID_ELEMENT_IDS: ToolMode[] = ['sand', 'snow', 'mix', 'leaves', 'coal', 'compost'];
const LIQUID_ELEMENT_IDS: ToolMode[] = ['water', 'oil', 'lava', 'acid'];
const GAS_ELEMENT_IDS: ToolMode[] = ['steam', 'gas'];
const UTILITY_TOOL_IDS: ToolMode[] = ['hand', 'eraser', 'pickaxe'];

const FILTER_OPTIONS: { id: FilterElement; label: string; color: string }[] = [
  { id: 'sand', label: 'Arena', color: '#e5b869' },
  { id: 'snow', label: 'Nieve', color: '#e8eef4' },
  { id: 'mix', label: 'Mix', color: '#e872f0' },
  { id: 'leaves', label: 'Hojas', color: '#5caa46' },
  { id: 'coal', label: 'Carbón', color: '#5c5c60' },
  { id: 'compost', label: 'Compost', color: '#2b5e24' },
  { id: 'water', label: 'Agua', color: '#4098e0' },
  { id: 'oil', label: 'Oil', color: '#7a42b3' },
  { id: 'lava', label: 'Lava', color: '#f06622' },
  { id: 'acid', label: 'Ácido', color: '#b0de2c' },
  { id: 'steam', label: 'Vapor', color: '#c6d2dc' },
  { id: 'gas', label: 'Gas', color: '#ced660' },
];

const filterElementLife: Record<FilterElement, keyof typeof TERRAIN_LIFE> = {
  sand: SAND, snow: SNOW, mix: MIX, leaves: LEAVES, coal: COAL, compost: COMPOST,
  water: WATER, oil: OIL, lava: LAVA, acid: ACID, steam: STEAM, gas: GAS,
};

function getFilterColor(el: FilterElement): string {
  return FILTER_OPTIONS.find((o) => o.id === el)?.color ?? '#e5b869';
}

const HOPPER_MODE_OPTIONS: { id: HopperMode; label: string }[] = [
  { id: 'solid', label: 'Sólidos' },
  { id: 'liquid', label: 'Líquidos (bomba)' },
  { id: 'gas', label: 'Gases' },
];

const ERASE_OPTIONS: { id: EraseTarget; label: string; color: string }[] = [
  { id: 'blocks', label: 'Bloques', color: '#f59e0b' },
  { id: 'elements', label: 'Elementos', color: '#22d3ee' },
];

// Nube de tres curvas para Vapor y Gas
function CloudShape({ className, color = 'currentColor' }: { className?: string; color?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 19C3.8 19 2 17.3 2 15.2C2 13.2 3.5 11.6 5.5 11.4C5.3 8 8 5 11.5 5C14.4 5 16.7 6.9 17.3 9.6C20 9.6 22 11.7 22 14.3C22 16.9 20 19 17.5 19Z" />
    </svg>
  );
}

/** Color del dibujo de cada elemento mientras su botón no está seleccionado */
const ELEMENT_ICON_COLOR: Partial<Record<NonNullable<ToolMode>, string>> = {
  sand: 'text-[#f5cc47]',
  water: 'text-[#4fb0f0] fill-current/35',
  lava: 'text-[#ff7a2f] fill-current/35',
  leaves: 'text-[#72c95a] fill-current/35',
  acid: 'text-[#c4ee3a] fill-current/35',
  steam: 'text-[#a9d3f0] fill-current/35',
};

function ToolIcon({
  tool,
  filterElements,
  emitterElement,
  terrainElement,
  hopperMode,
  hopperDirection,
  eraseTargets,
  className,
}: {
  tool: ToolMode;
  filterElements: FilterElement[];
  emitterElement: FilterElement;
  terrainElement: FilterElement;
  hopperMode: HopperMode;
  hopperDirection: HopperDirection;
  eraseTargets: EraseTarget[];
  className?: string;
}) {
  if (tool === 'sand') {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
        <rect x="7" y="1.6" width="2" height="2" rx="0.4" />
        <rect x="5.75" y="3.9" width="2" height="2" rx="0.4" />
        <rect x="8.25" y="3.9" width="2" height="2" rx="0.4" />
        <rect x="4.5" y="6.2" width="2" height="2" rx="0.4" />
        <rect x="7" y="6.2" width="2" height="2" rx="0.4" />
        <rect x="9.5" y="6.2" width="2" height="2" rx="0.4" />
        <rect x="3.25" y="8.5" width="2" height="2" rx="0.4" />
        <rect x="5.75" y="8.5" width="2" height="2" rx="0.4" />
        <rect x="8.25" y="8.5" width="2" height="2" rx="0.4" />
        <rect x="10.75" y="8.5" width="2" height="2" rx="0.4" />
        <rect x="2" y="10.8" width="2" height="2" rx="0.4" />
        <rect x="4.5" y="10.8" width="2" height="2" rx="0.4" />
        <rect x="7" y="10.8" width="2" height="2" rx="0.4" />
        <rect x="9.5" y="10.8" width="2" height="2" rx="0.4" />
        <rect x="12" y="10.8" width="2" height="2" rx="0.4" />
        <rect x="0.75" y="13.1" width="2" height="2" rx="0.4" />
        <rect x="3.25" y="13.1" width="2" height="2" rx="0.4" />
        <rect x="5.75" y="13.1" width="2" height="2" rx="0.4" />
        <rect x="8.25" y="13.1" width="2" height="2" rx="0.4" />
        <rect x="10.75" y="13.1" width="2" height="2" rx="0.4" />
        <rect x="13.25" y="13.1" width="2" height="2" rx="0.4" />
      </svg>
    );
  }
  if (tool === 'laser') {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="1" y="4" width="10" height="10" fill="#f2f2f2" />
        <path d="M9 4h2v10H1v-2h8Z" fill="#b4b4b8" />
        <path d="M1 4h2v2H1zM9 4h2v2H9zM1 12h2v2H1zM9 12h2v2H9z" fill="#1c1c1c" />
        <path d="M6 9 15 1" stroke="#ef3030" strokeWidth="2" />
      </svg>
    );
  }
  if (tool === 'terrain') {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="1" y="1" width="14" height="14" fill={getFilterColor(terrainElement)} />
        <path d="M1 1h14l-3 3H4v8l-3 3Z" fill="#fff" opacity="0.35" />
        <path d="M15 15H1l3-3h8V4l3-3Z" fill="#000" opacity="0.4" />
      </svg>
    );
  }
  if (tool === 'pickaxe') {
    return <Pickaxe className={className} strokeWidth={1.8} />;
  }
  if (tool === 'conveyor') {
    if (filterElements.length === 0) {
      return (
        <svg viewBox="0 0 10 10" className={className} aria-hidden="true">
          <rect x="0" y="0" width="10" height="10" fill="#9298a2" />
          <rect x="4" y="0" width="2" height="2" fill="#ef4444" />
          <rect x="2" y="2" width="6" height="6" fill="#16161a" />
          <rect x="4" y="4" width="2" height="2" fill="#f2f2f0" />
        </svg>
      );
    }
    const sieveA = getFilterColor(filterElements[0]);
    const sieveB = getFilterColor(filterElements[1] ?? filterElements[0]);
    return (
      <svg viewBox="0 0 10 10" className={className} aria-hidden="true">
        <rect x="0" y="0" width="10" height="10" fill="#141311" />
        <rect x="0" y="0" width="10" height="2" fill="#9298a2" />
        <rect x="0" y="8" width="10" height="2" fill="#7a808a" />
        <rect x="0" y="2" width="2" height="6" fill="#9298a2" />
        <rect x="8" y="2" width="2" height="6" fill="#7a808a" />
        <rect x="4" y="0" width="2" height="2" fill="#ef4444" />
        <rect x="2" y="2" width="2" height="2" fill={sieveA} />
        <rect x="6" y="2" width="2" height="2" fill={sieveB} />
        <rect x="4" y="4" width="2" height="2" fill={sieveA} />
        <rect x="2" y="6" width="2" height="2" fill={sieveB} />
        <rect x="6" y="6" width="2" height="2" fill={sieveA} />
      </svg>
    );
  }
  if (tool === 'hopper') {
    return (
      <svg
        viewBox="0 0 12 12"
        fill="none"
        stroke={hopperMode === 'liquid' ? '#4da3ff' : hopperMode === 'gas' ? '#9fd62a' : 'currentColor'}
        className={className}
        aria-hidden="true"
      >
        <rect x="1.5" y="1.5" width="9" height="9" strokeWidth="1.5" />
        <path
          d="M6 8.5V3.75M6 3.75L4 5.75M6 3.75L8 5.75"
          strokeWidth="1.35"
          strokeLinecap="square"
          transform={`rotate(${{ up: 0, right: 90, down: 180, left: 270 }[hopperDirection]} 6 6)`}
        />
      </svg>
    );
  }
  if (tool === 'emitter') {
    return (
      <svg viewBox="0 0 10 10" shapeRendering="crispEdges" className={className} aria-hidden="true">
        <rect x="0" y="0" width="4" height="2" fill="#f2f2f0" />
        <rect x="6" y="8" width="4" height="2" fill="#f2f2f0" />
        <rect x="8" y="0" width="2" height="4" fill="#101010" />
        <rect x="0" y="6" width="2" height="4" fill="#101010" />
        <rect x="2" y="2" width="6" height="6" fill="#f2f2f0" />
        <rect x="4" y="4" width="2" height="2" fill={getFilterColor(emitterElement)} />
      </svg>
    );
  }
  if (tool === 'sink') {
    return (
      <svg viewBox="0 0 10 10" shapeRendering="crispEdges" className={className} aria-hidden="true">
        <rect x="0" y="0" width="4" height="2" fill="#f2f2f0" />
        <rect x="6" y="8" width="4" height="2" fill="#f2f2f0" />
        <rect x="8" y="0" width="2" height="4" fill="#101010" />
        <rect x="0" y="6" width="2" height="4" fill="#101010" />
        <rect x="2" y="2" width="6" height="6" fill="#101010" />
        <rect x="4" y="4" width="2" height="2" fill="#f2f2f0" />
      </svg>
    );
  }
  if (tool === 'portal') {
    return (
      <svg viewBox="0 0 10 10" className={className} fill="none" strokeWidth="1.6" aria-hidden="true">
        <circle cx="3.5" cy="3.5" r="2.6" stroke="#3b82f6" />
        <circle cx="6.5" cy="6.5" r="2.6" stroke="#ef4444" />
      </svg>
    );
  }
  if (tool === 'block') return <BrickWall className={className} aria-hidden="true" />;
  if (tool === 'water') return <Droplets className={className} aria-hidden="true" />;
  if (tool === 'snow') return <Snowflake className={className} aria-hidden="true" />;
  if (tool === 'lava') return <Flame className={className} aria-hidden="true" />;
  if (tool === 'steam') return <CloudShape className={className} />;
  if (tool === 'oil') {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <path
          d="M8 1.5C8 1.5 3 7.1 3 10.3a5 5 0 0 0 10 0C13 7.1 8 1.5 8 1.5Z"
          fill="#1b1228"
          stroke="#9c5fd6"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path
          d="M5.7 10.3a2.4 2.4 0 0 0 2 2.3"
          fill="none"
          stroke="#c38ef5"
          strokeWidth="1.25"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (tool === 'mix') {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="7" y="1" width="2" height="2" fill="#ffe066" />
        <rect x="3" y="4" width="2.2" height="2.2" fill="#5ce8ff" />
        <rect x="11" y="3" width="2.2" height="2.2" fill="#ff62c8" />
        <rect x="6.5" y="6.5" width="3" height="3" fill="#ffffff" />
        <rect x="2" y="10" width="2.4" height="2.4" fill="#ae70ff" />
        <rect x="6.8" y="11.5" width="2.4" height="2.4" fill="#70f8b2" />
        <rect x="11.5" y="10" width="2.4" height="2.4" fill="#ff8a68" />
      </svg>
    );
  }
  if (tool === 'leaves') return <Leaf className={className} aria-hidden="true" />;
  if (tool === 'coal') return <Gem className={className} aria-hidden="true" />;
  if (tool === 'compost') {
    return (
      <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className={className} aria-hidden="true">
        <rect x="6" y="2" width="3" height="2" fill="#4f9444" />
        <rect x="4" y="5" width="3" height="3" fill="#3a7531" />
        <rect x="9" y="4" width="3" height="3" fill="#4f9444" />
        <rect x="2" y="9" width="4" height="5" fill="#2b5c24" />
        <rect x="6" y="8" width="4" height="6" fill="#3a7531" />
        <rect x="10" y="9" width="4" height="5" fill="#234d1d" />
        <rect x="7" y="10" width="2" height="2" fill="#5da651" />
      </svg>
    );
  }
  if (tool === 'acid') return <FlaskConical className={className} aria-hidden="true" />;
  if (tool === 'gas') return <CloudShape className={className} color="#9fd62a" />;
  if (tool === 'hand') return <Hand className={className} aria-hidden="true" />;
  const [left, right] = ERASE_OPTIONS.map((opt) =>
    eraseTargets.includes(opt.id) ? opt.color : ERASE_OPTIONS.find((o) => eraseTargets.includes(o.id))!.color
  );
  return (
    <svg viewBox="0 0 12 12" className={className} aria-hidden="true">
      <path d="M6 1.5L3 4.5L1.5 6L4.5 9H6Z" fill={left} />
      <path d="M6 1.5L10.5 6L7.5 9H6Z" fill={right} />
      <path d="M3 4.5L7.5 9" stroke="#141311" strokeWidth="0.8" />
      <rect x="1.5" y="10" width="4.5" height="1" fill={left} />
      <rect x="6" y="10" width="4.5" height="1" fill={right} />
    </svg>
  );
}

function getActiveToolStyle(id: ToolMode): string {
  if (id === 'water') return 'bg-[#3b93d9] text-[#0c1a28] border-[#52a6e8]';
  if (id === 'snow') return 'bg-[#e3ebf2] text-[#172028] border-[#f0f5f9]';
  if (id === 'lava') return 'bg-[#e05c1e] text-[#1c0c04] border-[#f07a3d]';
  if (id === 'steam') return 'bg-[#bcc8d4] text-[#141a20] border-[#d3dee8]';
  if (id === 'oil') return 'bg-[#4f2678] text-[#f3ecfa] border-[#8b52c4]';
  if (id === 'mix') return 'bg-gradient-to-br from-[#ff62c8]/30 via-[#5ce8ff]/25 to-[#ffe066]/30 text-[#ffffff] border-[#f29eff]';
  if (id === 'leaves') return 'bg-[#4d9a3c] text-[#0f1c0b] border-[#77c263]';
  if (id === 'coal') return 'bg-[#45454a] text-[#f2f2f4] border-[#8a8a90]';
  if (id === 'compost') return 'bg-[#1a3817] text-[#dff2db] border-[#4f9444]';
  if (id === 'emitter') return 'bg-[#2a2d32] text-[#f2ece1] border-[#f2f2f0]';
  if (id === 'sink') return 'bg-[#0c0c0e] text-[#f2ece1] border-[#f2f2f0]';
  if (id === 'acid') return 'bg-[#b0de2c] text-[#1b2405] border-[#d4f573]';
  if (id === 'gas') return 'bg-[#20260f] text-[#eef7c4] border-[#9fd62a]';
  if (id === 'portal') return 'bg-[#141a2e] text-[#f2ece1] border-[#3b82f6]';
  if (id === 'block') return 'bg-[#d9d2c7] text-[#171411] border-[#e6e0d6]';
  if (id === 'conveyor') return 'bg-[#2a2d32] text-[#f2ece1] border-[#9298a2]';
  if (id === 'hopper') return 'bg-[#7d8590] text-[#111316] border-[#a6aeb8]';
  if (id === 'eraser') return 'bg-[#26272b] text-[#f2ece1] border-[#9aa0aa]';
  return 'bg-[#e5a94c] text-[#17130d] border-[#e5a94c]';
}

export default function App() {
  const [gridWidth, setGridWidth] = useState(DEFAULT_GRID_WIDTH);
  const [gridHeight, setGridHeight] = useState(DEFAULT_GRID_HEIGHT);
  const [widthInput, setWidthInput] = useState(String(DEFAULT_GRID_WIDTH));
  const [heightInput, setHeightInput] = useState(String(DEFAULT_GRID_HEIGHT));

  const [tool, setTool] = useState<ToolMode | null>('sand');
  const [showSettings, setShowSettings] = useState(false);
  const [showInfoBar, setShowInfoBar] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [showLabels, setShowLabels] = useState(false);
  // En PC (ratón) la barra empieza en horizontal
  const [horizontalToolbar, setHorizontalToolbar] = useState(
    () => window.matchMedia('(hover: hover) and (pointer: fine)').matches
  );
  const [toolbarMode, setToolbarMode] = useState<ToolbarMode>('all');
  const [toolbarRowIndex, setToolbarRowIndex] = useState(0);
  const [toolbarMenuOpen, setToolbarMenuOpen] = useState(false);
  const toolbarMenuWrapRef = useRef<HTMLDivElement | null>(null);
  const [filterElements, setFilterElements] = useState<FilterElement[]>([]);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterWrapRef = useRef<HTMLDivElement | null>(null);
  const [emitterElement, setEmitterElement] = useState<FilterElement>('sand');
  const [emitterMenuOpen, setEmitterMenuOpen] = useState(false);
  const emitterWrapRef = useRef<HTMLDivElement | null>(null);
  const [terrainElement, setTerrainElement] = useState<FilterElement>('sand');
  const [terrainMenuOpen, setTerrainMenuOpen] = useState(false);
  const terrainWrapRef = useRef<HTMLDivElement | null>(null);
  const [hopperMode, setHopperMode] = useState<HopperMode>('solid');
  const [hopperDirection, setHopperDirection] = useState<HopperDirection>('up');
  const [eraseTargets, setEraseTargets] = useState<EraseTarget[]>(['blocks', 'elements']);
  const [eraserMenuOpen, setEraserMenuOpen] = useState(false);
  const eraserWrapRef = useRef<HTMLDivElement | null>(null);
  const [hopperMenuOpen, setHopperMenuOpen] = useState(false);
  const hopperWrapRef = useRef<HTMLDivElement | null>(null);
  const [sizeMenuOpen, setSizeMenuOpen] = useState(false);
  const sizeWrapRef = useRef<HTMLDivElement | null>(null);
  const [toolSize, setToolSize] = useState(10);
  const [background, setBackground] = useState<RGB>([0, 50, 60]);
  const [sizeInput, setSizeInput] = useState('10');
  const [paused, setPaused] = useState(false);
  const [gravityAngle, setGravityAngle] = useState(0);
  const [gravityDragging, setGravityDragging] = useState(false);
  const gravityDragRef = useRef<{ pointerId: number; moved: boolean; startAngle: number } | null>(null);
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
    oilCount: 0,
    mixCount: 0,
    leavesCount: 0,
    coalCount: 0,
    compostCount: 0,
    acidCount: 0,
    gasCount: 0,
    blockCount: 0,
    terrainCount: 0,
    laserCount: 0,
    conveyorCount: 0,
    hopperCount: 0,
    filterCount: 0,
    holeCount: 0,
    portalCount: 0,
    heldCount: 0,
  });

  const isHandOrEraser = tool === 'hand' || tool === 'eraser';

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

  const computeDragGravityAngle = (dx: number, dy: number): number => {
    let deg = Math.round((Math.atan2(dx, dy) * 180) / Math.PI);
    if (deg === -180) deg = 180;
    for (const cardinal of [0, 90, -90, 180]) {
      if (Math.abs(deg - cardinal) <= 2) return cardinal;
    }
    return deg;
  };

  const handleResetGravity = () => {
    setSensorEnabled(false);
    setSensorHint(null);
    setGravityAngle(0);
    gravSmoothRef.current = { gx: 0, gy: 1, initialized: false };
  };

  const handleGravityPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    gravityDragRef.current = {
      pointerId: e.pointerId,
      moved: false,
      startAngle: gravityAngle,
    };
    setGravityDragging(true);
  };

  const handleGravityPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = gravityDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    if (Math.hypot(dx, dy) < 8) return;
    drag.moved = true;
    setSensorEnabled(false);
    setSensorHint(null);
    setGravityAngle(computeDragGravityAngle(dx, dy));
  };

  const handleGravityPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = gravityDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    if (drag.moved || Math.hypot(dx, dy) >= 8) {
      setSensorEnabled(false);
      setSensorHint(null);
      setGravityAngle(computeDragGravityAngle(dx, dy));
    } else {
      handleResetGravity();
    }
    gravityDragRef.current = null;
    setGravityDragging(false);
  };

  const handleGravityPointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = gravityDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setGravityAngle(drag.startAngle);
    gravityDragRef.current = null;
    setGravityDragging(false);
  };

  const handleToggleSensor = async () => {
    if (sensorEnabled) {
      setSensorEnabled(false);
      setSensorHint(null);
      return;
    }

    if (typeof window === 'undefined') {
      setSensorHint('No disponible');
      return;
    }

    if (!window.isSecureContext) {
      setSensorHint('Requiere HTTPS');
      return;
    }

    const hasMotion = typeof DeviceMotionEvent !== 'undefined';
    const hasOrientation = typeof DeviceOrientationEvent !== 'undefined';
    if (!hasMotion && !hasOrientation) {
      setSensorHint('No disponible en este dispositivo');
      return;
    }

    let anyGranted = false;

    if (hasMotion) {
      const dme = DeviceMotionEvent as typeof DeviceMotionEvent & {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof dme.requestPermission === 'function') {
        try {
          const res = await dme.requestPermission();
          if (res === 'granted') anyGranted = true;
        } catch {
          // Will try orientation fallback below
        }
      } else {
        anyGranted = true;
      }
    }

    if (hasOrientation) {
      const doe = DeviceOrientationEvent as typeof DeviceOrientationEvent & {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof doe.requestPermission === 'function') {
        try {
          const res = await doe.requestPermission();
          if (res === 'granted') anyGranted = true;
        } catch {
          // Keep whatever was granted
        }
      } else {
        anyGranted = true;
      }
    }

    if (!anyGranted) {
      setSensorHint('Permiso de sensor denegado');
      return;
    }

    gravSmoothRef.current.initialized = false;
    setSensorHint('Detectando sensor…');
    setSensorEnabled(true);
  };

  useEffect(() => {
    if (!sensorEnabled) return;

    const isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const sign = isIOS ? -1 : 1;

    let gotValidReading = false;
    let gotMotionReading = false;

    const getScreenAngle = () => {
      if (typeof window.screen?.orientation?.angle === 'number') {
        return window.screen.orientation.angle;
      }
      const legacy = (window as unknown as { orientation?: number }).orientation;
      return typeof legacy === 'number' ? legacy : 0;
    };

    const applyGravityVector = (rawGx: number, rawGy: number) => {
      let gx = rawGx;
      let gy = rawGy;
      const screenAngle = getScreenAngle();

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

      const mag = Math.hypot(gx, gy);
      if (mag < 0.22) return;

      if (!gotValidReading) {
        gotValidReading = true;
        setSensorHint(null);
      }

      const nx = gx / mag;
      const ny = gy / mag;
      const s = gravSmoothRef.current;
      if (!s.initialized) {
        s.gx = nx;
        s.gy = ny;
        s.initialized = true;
      } else {
        const alpha = 0.24;
        s.gx = s.gx + (nx - s.gx) * alpha;
        s.gy = s.gy + (ny - s.gy) * alpha;
      }

      const deg = Math.round((Math.atan2(s.gx, s.gy) * 180) / Math.PI);
      setGravityAngle(deg);
    };

    const onDeviceMotion = (e: DeviceMotionEvent) => {
      const acc = e.accelerationIncludingGravity;
      if (!acc || typeof acc.x !== 'number' || typeof acc.y !== 'number') return;
      if (!Number.isFinite(acc.x) || !Number.isFinite(acc.y)) return;
      if (Math.hypot(acc.x, acc.y) < 1.8) return;
      gotMotionReading = true;
      applyGravityVector(-acc.x * sign, acc.y * sign);
    };

    const onDeviceOrientation = (e: DeviceOrientationEvent) => {
      if (gotMotionReading) return;
      if (typeof e.beta !== 'number' || typeof e.gamma !== 'number') return;
      if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;
      const betaRad = (e.beta * Math.PI) / 180;
      const gammaRad = (e.gamma * Math.PI) / 180;
      const gx = Math.sin(gammaRad) * Math.cos(betaRad);
      const gy = Math.sin(betaRad);
      applyGravityVector(gx, gy);
    };

    window.addEventListener('devicemotion', onDeviceMotion);
    window.addEventListener('deviceorientation', onDeviceOrientation);

    // Watchdog: detect silently blocked sensors (common inside preview iframes or on desktop)
    const watchdog = window.setTimeout(() => {
      if (!gotValidReading) {
        setSensorEnabled(false);
        setSensorHint('Sensor bloqueado aquí · usa el ángulo manual');
      }
    }, 1500);

    return () => {
      window.clearTimeout(watchdog);
      window.removeEventListener('devicemotion', onDeviceMotion);
      window.removeEventListener('deviceorientation', onDeviceOrientation);
    };
  }, [sensorEnabled]);

  const handleFirstInteract = useCallback(() => {
    setHasInteracted(true);
  }, []);

  const handleSelectTool = useCallback(
    (id: ToolMode) => {
      setSizeMenuOpen(false);
      setTerrainMenuOpen(id === 'terrain' && tool !== 'terrain');
      if (id === 'eraser') {
        setTool(tool === 'eraser' ? null : 'eraser');
        setEraserMenuOpen(tool !== 'eraser');
        setEmitterMenuOpen(false);
        setFilterMenuOpen(false);
        setHopperMenuOpen(false);
        return;
      }
      setEraserMenuOpen(false);
      if (id === 'emitter') {
        setTool(tool === 'emitter' ? null : 'emitter');
        setEmitterMenuOpen(tool !== 'emitter');
        setFilterMenuOpen(false);
        setHopperMenuOpen(false);
        return;
      }
      setEmitterMenuOpen(false);
      if (id === 'conveyor') {
        if (tool === 'conveyor') {
          setTool(null);
          setFilterMenuOpen(false);
        } else {
          setTool('conveyor');
          setFilterMenuOpen(true);
          setHopperMenuOpen(false);
        }
        return;
      }

      if (id === 'hopper') {
        if (tool === 'hopper') {
          setTool(null);
          setHopperMenuOpen(false);
        } else {
          setTool('hopper');
          setHopperMenuOpen(true);
          setFilterMenuOpen(false);
        }
        return;
      }

      setTool((current) => (current === id ? null : id));
      setFilterMenuOpen(false);
      setHopperMenuOpen(false);
    },
    [tool]
  );

  const handleToggleSizeMenu = useCallback(() => {
    setEraserMenuOpen(false);
    setEmitterMenuOpen(false);
    setFilterMenuOpen(false);
    setHopperMenuOpen(false);
    setSizeMenuOpen((open) => !open);
  }, []);

  const handleChooseFilterElement = useCallback((el: FilterElement) => {
    setFilterElements((prev) =>
      prev.includes(el) ? prev.filter((e) => e !== el) : [...prev, el]
    );
  }, []);

  const handleChooseEmitterElement = useCallback((el: FilterElement) => {
    setEmitterElement(el);
    setEmitterMenuOpen(false);
  }, []);

  const handleChooseTerrainElement = useCallback((el: FilterElement) => {
    setTerrainElement(el);
    setTerrainMenuOpen(false);
  }, []);

  const handleToggleEraseTarget = useCallback((target: EraseTarget) => {
    // Siempre queda al menos una opción marcada
    setEraseTargets((prev) =>
      !prev.includes(target) ? [...prev, target] : prev.length > 1 ? prev.filter((t) => t !== target) : prev
    );
  }, []);

  const handleChooseHopperMode = useCallback((mode: HopperMode) => {
    setHopperMode(mode);
    setHopperMenuOpen(false);
  }, []);

  const handleSelectToolbarMode = useCallback((next: ToolbarMode) => {
    setToolbarMode((prev) => {
      if (prev === next) return prev;
      if (next === '1' && prev === '2') {
        setToolbarRowIndex((idx) => (idx % 2) * 2);
      } else if (next === '2' && prev === '1') {
        setToolbarRowIndex((idx) => Math.floor(idx / 2) % 2);
      } else if (next === '1' || next === '2') {
        setToolbarRowIndex(0);
      }
      return next;
    });
    setToolbarMenuOpen(false);
  }, []);

  const handleCycleToolbarRows = useCallback(() => {
    if (toolbarMode === '1') {
      setToolbarRowIndex((idx) => (idx + 1) % 4);
    } else if (toolbarMode === '2') {
      setToolbarRowIndex((idx) => (idx + 1) % 2);
    }
  }, [toolbarMode]);

  // Close inline toolbar popovers when clicking outside them
  useEffect(() => {
    if (!filterMenuOpen && !emitterMenuOpen && !hopperMenuOpen && !sizeMenuOpen && !eraserMenuOpen && !toolbarMenuOpen && !terrainMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (terrainMenuOpen && terrainWrapRef.current && !terrainWrapRef.current.contains(target)) {
        setTerrainMenuOpen(false);
      }
      if (emitterMenuOpen && emitterWrapRef.current && !emitterWrapRef.current.contains(target)) {
        setEmitterMenuOpen(false);
      }
      if (filterMenuOpen && filterWrapRef.current && !filterWrapRef.current.contains(target)) {
        setFilterMenuOpen(false);
      }
      if (eraserMenuOpen && eraserWrapRef.current && !eraserWrapRef.current.contains(target)) {
        setEraserMenuOpen(false);
      }
      if (hopperMenuOpen && hopperWrapRef.current && !hopperWrapRef.current.contains(target)) {
        setHopperMenuOpen(false);
      }
      if (sizeMenuOpen && sizeWrapRef.current && !sizeWrapRef.current.contains(target)) {
        setSizeMenuOpen(false);
      }
      if (toolbarMenuOpen && toolbarMenuWrapRef.current && !toolbarMenuWrapRef.current.contains(target)) {
        setToolbarMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [filterMenuOpen, emitterMenuOpen, hopperMenuOpen, sizeMenuOpen, eraserMenuOpen, toolbarMenuOpen, terrainMenuOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === 'Escape') {
        setShowSettings(false);
        setToolbarMenuOpen(false);
        setFilterMenuOpen(false);
        setEmitterMenuOpen(false);
        setHopperMenuOpen(false);
        setEraserMenuOpen(false);
        setSizeMenuOpen(false);
        setTerrainMenuOpen(false);
        setTool(null);
      } else if (e.key === 'l' || e.key === 'L') {
        setTool('laser');
      } else if (e.key === 't' || e.key === 'T') {
        setTool('terrain');
      } else if (e.key === 'q' || e.key === 'Q') {
        setTool('pickaxe');
      } else if (e.key === 'r' || e.key === 'R') {
        setResetToken((n) => n + 1);
      } else if (e.key === '1') {
        handleSelectTool('sand');
      } else if (e.key === '2') {
        handleSelectTool('block');
      } else if (e.key === '3') {
        handleSelectTool('conveyor');
      } else if (e.key === '4') {
        handleSelectTool('hopper');
      } else if (e.key === '5') {
        handleSelectTool('compost');
      } else if (e.key === 'a' || e.key === 'A') {
        handleSelectTool('emitter');
      } else if (e.key === 'n' || e.key === 'N') {
        handleSelectTool('sink');
      } else if (e.key === 'i' || e.key === 'I') {
        handleSelectTool('acid');
      } else if (e.key === 'g' || e.key === 'G') {
        handleSelectTool('gas');
      } else if (e.key === 'p' || e.key === 'P') {
        handleSelectTool('portal');
      } else if (e.key === '6') {
        handleSelectTool('water');
      } else if (e.key === '7') {
        handleSelectTool('snow');
      } else if (e.key === '8') {
        handleSelectTool('lava');
      } else if (e.key === '9') {
        handleSelectTool('steam');
      } else if (e.key === 'o' || e.key === 'O') {
        handleSelectTool('oil');
      } else if (e.key === 'm' || e.key === 'M') {
        handleSelectTool('mix');
      } else if (e.key === 'h' || e.key === 'H') {
        handleSelectTool('leaves');
      } else if (e.key === 'c' || e.key === 'C') {
        handleSelectTool('coal');
      } else if (e.key === '0') {
        handleSelectTool('hand');
      } else if (e.key === '-') {
        handleSelectTool('eraser');
      } else if (e.key === 'ArrowRight' && paused) {
        setStepToken((n) => n + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paused, handleSelectTool]);

  const activePreset = SIZE_PRESETS.find((p) => p.size === toolSize)?.id ?? null;
  const toolById = (id: ToolMode) => TOOL_OPTIONS.find((t) => t.id === id)!;
  const blockTools = BLOCK_TOOL_IDS.map(toolById);
  const solidElementTools = SOLID_ELEMENT_IDS.map(toolById);
  const liquidElementTools = LIQUID_ELEMENT_IDS.map(toolById);
  const gasElementTools = GAS_ELEMENT_IDS.map(toolById);
  const utilityTools = UTILITY_TOOL_IDS.map(toolById);
  const compactBtnClass = showLabels
    ? 'min-w-[40px] sm:min-w-[44px] h-[44px] sm:h-[46px] px-1 sm:px-1.5 flex-col gap-1'
    : 'w-9 h-9 sm:w-10 sm:h-10';
  const renderToolButton = (item: ToolOption) => {
    const isActive = tool === item.id;
    const isConveyor = item.id === 'conveyor';
    const isHopper = item.id === 'hopper';
    const isEmitter = item.id === 'emitter';
    const isTerrain = item.id === 'terrain';
    const button = (
      <button
        key={item.id}
        type="button"
        aria-label={item.label}
        aria-pressed={isActive}
        aria-expanded={isTerrain ? terrainMenuOpen : isConveyor ? filterMenuOpen : isEmitter ? emitterMenuOpen : isHopper ? hopperMenuOpen : item.id === 'eraser' ? eraserMenuOpen : undefined}
        title={
          isActive
            ? `${item.label} (${item.keyHint}) — clic para deseleccionar`
            : `${item.label} (${item.keyHint}) · ${item.description}`
        }
        onClick={() => handleSelectTool(item.id)}
        className={`${compactBtnClass} flex items-center justify-center border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
          isActive
            ? isHopper && hopperMode === 'liquid'
              ? 'bg-[#10233f] text-[#f2ece1] border-[#4da3ff]'
              : isHopper && hopperMode === 'gas'
                ? 'bg-[#1a260d] text-[#f2ece1] border-[#9fd62a]'
                : getActiveToolStyle(item.id)
            : 'bg-[#1d1a17] border-[#2d2822] text-[#d5ccbe] hover:border-[#494036] hover:text-[#ffffff]'
        }`}
      >
        <ToolIcon
          tool={item.id}
          filterElements={filterElements}
          emitterElement={emitterElement}
          terrainElement={terrainElement}
          hopperMode={hopperMode}
          hopperDirection={hopperDirection}
          eraseTargets={eraseTargets}
          className={`w-6 h-6 sm:w-7 sm:h-7 shrink-0 ${isActive ? '' : ELEMENT_ICON_COLOR[item.id] ?? ''}`}
        />
        {showLabels && (
          <span className="text-[10px] leading-none font-medium whitespace-nowrap">
            {item.label}
          </span>
        )}
      </button>
    );

    if (item.id === 'eraser') {
      return (
        <div key={item.id} ref={eraserWrapRef} className="relative">
          {button}
          {eraserMenuOpen && (
            <div
              role="group"
              aria-label="Qué borra la goma"
              className="absolute top-full left-0 mt-1.5 z-30 min-w-[144px] bg-[#151618] border border-[#4a4f57] p-1.5 shadow-[0_14px_30px_rgba(0,0,0,0.65)] flex flex-col gap-1"
            >
              {ERASE_OPTIONS.map((opt) => {
                const checked = eraseTargets.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => handleToggleEraseTarget(opt.id)}
                    className={`min-h-[36px] px-2.5 flex items-center justify-between gap-2 text-xs font-medium border transition-colors whitespace-nowrap ${
                      checked
                        ? 'bg-[#2a2d32] border-[#9aa0aa] text-[#f2ece1]'
                        : 'bg-[#1a1c1f] border-[#2e3238] text-[#c2c7cf] hover:border-[#525861]'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="w-3 h-3" style={{ backgroundColor: opt.color }} />
                      {opt.label}
                    </span>
                    {checked && <Check className="w-3.5 h-3.5 text-[#c0c6d0]" strokeWidth={2.5} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (isHopper) {
      return (
        <div key={item.id} ref={hopperWrapRef} className="relative">
          {button}
          {hopperMenuOpen && (
            <div
              role="radiogroup"
              aria-label="Qué mueve la tolva"
              className="absolute top-full left-0 sm:left-1/2 sm:-translate-x-1/2 mt-1.5 z-30 min-w-[144px] bg-[#151618] border border-[#4a4f57] p-1.5 shadow-[0_14px_30px_rgba(0,0,0,0.65)] flex flex-col gap-1"
            >
              {HOPPER_MODE_OPTIONS.map((opt) => {
                const checked = hopperMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    onClick={() => handleChooseHopperMode(opt.id)}
                    className={`min-h-[36px] px-2.5 flex items-center justify-between gap-2 text-xs font-medium border transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                      checked
                        ? 'bg-[#2a2d32] border-[#9aa0aa] text-[#f2ece1]'
                        : 'bg-[#1a1c1f] border-[#2e3238] text-[#c2c7cf] hover:border-[#525861]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {checked && <Check className="w-3.5 h-3.5 text-[#c0c6d0]" strokeWidth={2.5} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (isConveyor || isEmitter || isTerrain) {
      return (
        <div key={item.id} ref={isConveyor ? filterWrapRef : isTerrain ? terrainWrapRef : emitterWrapRef} className="relative">
          {button}
          {(isConveyor ? filterMenuOpen : isTerrain ? terrainMenuOpen : emitterMenuOpen) && (
            <div
              role={isConveyor ? 'group' : 'radiogroup'}
              aria-label={isConveyor ? 'Elementos a filtrar' : isTerrain ? 'Elemento del terreno' : 'Elemento a crear'}
              className="absolute top-full left-0 sm:left-1/2 sm:-translate-x-1/2 mt-1.5 z-30 min-w-[144px] bg-[#151618] border border-[#4a4f57] p-1.5 shadow-[0_14px_30px_rgba(0,0,0,0.65)] flex flex-col gap-1"
            >
              {isConveyor && (
                <div className="px-2 py-1 text-[11px] font-semibold text-[#9e9486] border-b border-[#2a2d33] mb-0.5 select-none">
                  Filtrar:
                </div>
              )}
              {FILTER_OPTIONS.map((opt) => {
                const checked = isConveyor
                  ? filterElements.includes(opt.id)
                  : (isTerrain ? terrainElement : emitterElement) === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role={isConveyor ? 'checkbox' : 'radio'}
                    aria-checked={checked}
                    onClick={() =>
                      (isConveyor
                        ? handleChooseFilterElement
                        : isTerrain
                          ? handleChooseTerrainElement
                          : handleChooseEmitterElement)(opt.id)
                    }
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
                    {isTerrain && (
                      <span className="ml-auto text-[10px] text-[#8f877b]">
                        {TERRAIN_LIFE[filterElementLife[opt.id]]} s
                      </span>
                    )}
                    {checked && <Check className="w-3.5 h-3.5 text-[#c0c6d0]" strokeWidth={2.5} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    return button;
  };
  const isEmpty =
    stats.sandCount === 0 &&
    stats.waterCount === 0 &&
    stats.snowCount === 0 &&
    stats.lavaCount === 0 &&
    stats.steamCount === 0 &&
    stats.oilCount === 0 &&
    stats.mixCount === 0 &&
    stats.leavesCount === 0 &&
    stats.coalCount === 0 &&
    stats.compostCount === 0 &&
    stats.acidCount === 0 &&
    stats.gasCount === 0 &&
    stats.blockCount === 0 &&
    stats.terrainCount === 0 &&
    stats.laserCount === 0 &&
    stats.conveyorCount === 0 &&
    stats.hopperCount === 0 &&
    stats.filterCount === 0 &&
    stats.holeCount === 0 &&
    stats.portalCount === 0;

  const row1Blocks = (
    <div key="row-blocks" className="flex items-center justify-start gap-1" role="group" aria-label="Fila 1: Bloques">
      {blockTools.map(renderToolButton)}
    </div>
  );

  const row2Tools = (
    <div key="row-tools" className="flex items-center justify-start gap-1" role="group" aria-label="Fila 2: Herramientas">
      {utilityTools.map(renderToolButton)}

      {/* Square size popover trigger (applies to Mano and Goma only) */}
      <div ref={sizeWrapRef} className="relative">
        <button
          type="button"
          aria-label="Tamaño de mano y goma"
          aria-expanded={sizeMenuOpen}
          title={`Tamaño para Mano y Goma: ${toolSize} × ${toolSize} px (elementos y bloques: ${TILE_SIZE} × ${TILE_SIZE} px)`}
          onClick={handleToggleSizeMenu}
          className={`${compactBtnClass} flex items-center justify-center border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
            sizeMenuOpen
              ? 'bg-[#2a2520] border-[#e5a94c] text-[#f5efe4]'
              : 'bg-[#1d1a17] border-[#2d2822] text-[#d5ccbe] hover:border-[#494036] hover:text-[#ffffff]'
          } ${tool !== null && !isHandOrEraser ? 'opacity-75' : ''}`}
        >
          <span className="relative flex items-center justify-center w-6 h-6 sm:w-7 sm:h-7 shrink-0">
            <Square className="w-full h-full" strokeWidth={1.6} aria-hidden="true" />
            <span className="absolute text-[11px] font-mono font-semibold leading-none tabular-nums">
              {toolSize}
            </span>
          </span>
          {showLabels && (
            <span className="text-[10px] leading-none font-medium whitespace-nowrap">
              Tamaño
            </span>
          )}
        </button>

        {sizeMenuOpen && (
          <div
            role="dialog"
            aria-label="Tamaño de mano y goma"
            className="absolute top-full left-0 mt-1.5 z-30 w-[164px] bg-[#151618] border border-[#4a4f57] p-2 shadow-[0_14px_30px_rgba(0,0,0,0.65)] flex flex-col gap-2"
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#d5ccbe]">Tamaño</span>
              <span className="text-[10px] font-mono tabular-nums text-[#8d8477]">
                {toolSize} × {toolSize} px
              </span>
            </div>

            <div
              className="flex flex-col gap-1"
              role="group"
              aria-label="Preajustes de tamaño"
            >
              {SIZE_PRESETS.map((preset) => {
                const isActive = activePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyToolSize(preset.size)}
                    aria-pressed={isActive}
                    title={`${preset.label}: ${preset.size} px`}
                    className={`min-h-[34px] px-2.5 flex items-center justify-between gap-2 text-xs font-medium border transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                      isActive
                        ? 'bg-[#e5a94c] border-[#e5a94c] text-[#17130d]'
                        : 'bg-[#1a1c1f] border-[#2e3238] text-[#c2c7cf] hover:border-[#525861] hover:text-[#f2ece1]'
                    }`}
                  >
                    <span>{preset.label}</span>
                    <span
                      className={`text-[10px] font-mono tabular-nums ${
                        isActive ? 'text-[#17130d]/75' : 'text-[#848a94]'
                      }`}
                    >
                      {preset.size} px
                    </span>
                  </button>
                );
              })}
            </div>

            <label className="flex items-center justify-between gap-2 pt-1 border-t border-[#2a2d33]">
              <span className="text-[11px] text-[#a89e8f] whitespace-nowrap">Exacto</span>
              <div className="flex items-center bg-[#141311] border border-[#342e27] focus-within:border-[#e5a94c] transition-colors">
                <input
                  type="number"
                  inputMode="numeric"
                  min={MIN_TOOL_SIZE}
                  max={MAX_TOOL_SIZE}
                  step={1}
                  value={sizeInput}
                  onChange={(e) => handleSizeInputChange(e.target.value)}
                  onBlur={handleSizeInputBlur}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  aria-label="Tamaño en píxeles"
                  className="w-12 h-[30px] px-1.5 bg-transparent text-right font-mono tabular-nums text-xs text-[#f5efe4] focus:outline-none"
                />
                <span className="pr-2 text-[10px] font-mono text-[#7c7366] select-none">px</span>
              </div>
            </label>

            <p className="text-[10px] font-mono tabular-nums text-[#7c7366] leading-snug">
              Solo Mano y Goma · Elementos fijos {TILE_SIZE} × {TILE_SIZE} px.
            </p>
          </div>
        )}
      </div>
    </div>
  );

  const row3Solids = (
    <div key="row-solids" className="flex items-center justify-start gap-1" role="group" aria-label="Fila 3: Elementos sólidos">
      {solidElementTools.map(renderToolButton)}
    </div>
  );

  const row4LiquidsAndGases = (
    <div key="row-liquids-gases" className="flex items-center justify-start gap-1" role="group" aria-label="Fila 4: Elementos líquidos y gases">
      {liquidElementTools.map(renderToolButton)}
      <span aria-hidden="true" className={`${showLabels ? 'h-7' : 'h-5'} w-px bg-[#38312a] mx-0.5 shrink-0`} />
      {gasElementTools.map(renderToolButton)}
    </div>
  );

  const allToolbarRows = [row1Blocks, row2Tools, row3Solids, row4LiquidsAndGases];
  const visibleToolbarRows =
    toolbarMode === '1'
      ? [allToolbarRows[toolbarRowIndex % 4]]
      : toolbarMode === '2'
        ? toolbarRowIndex % 2 === 0
          ? [row1Blocks, row2Tools]
          : [row3Solids, row4LiquidsAndGases]
        : allToolbarRows;

  const toolbarRowLabel =
    toolbarMode === '1'
      ? String((toolbarRowIndex % 4) + 1)
      : toolbarRowIndex % 2 === 0
        ? '1-2'
        : '3-4';


  return (
    <div className="h-dvh min-h-[480px] flex flex-col bg-[#121110] text-[#f2ece1]">
      {/* Header with title + gear switch (Pause, Reset, X/Y size, background) + gravity + counters */}
      <header className="w-full max-w-[980px] mx-auto px-4 sm:px-6 pt-4 pb-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
          <div className="relative flex items-center gap-2 shrink-0">
            <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#f5efe4] whitespace-nowrap shrink-0">
              Sandphysics
            </h1>
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              aria-pressed={showSettings}
              aria-expanded={showSettings}
              aria-label={showSettings ? 'Ocultar ajustes' : 'Mostrar ajustes'}
              title={showSettings ? 'Ocultar menú de ajustes' : 'Abrir menú de ajustes'}
              className={`w-[30px] h-[30px] flex items-center justify-center border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                showSettings
                  ? 'bg-[#e5a94c] border-[#e5a94c] text-[#17130d]'
                  : 'bg-[#181614] border-[#302b25] text-[#9e9486] hover:border-[#e5a94c] hover:text-[#f5efe4]'
              }`}
            >
              <Settings className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            {showSettings && (
              <div
                role="region"
                aria-label="Ajustes de simulación, color, dimensiones y barra de información"
                className="absolute top-full left-0 mt-1.5 z-30 bg-[#181614] border border-[#3a342d] p-2.5 shadow-[0_14px_30px_rgba(0,0,0,0.65)] flex flex-col gap-2 w-max max-w-[calc(100vw-24px)]"
              >
                {/* Nivel 1: Pause - Reset */}
                <div className="flex items-center gap-1.5 text-xs font-mono" role="group" aria-label="Simulación">
                  <button
                    type="button"
                    onClick={handleTogglePause}
                    aria-label={paused ? 'Reanudar simulación' : 'Pausar simulación'}
                    aria-pressed={paused}
                    title={paused ? 'Reanudar (Espacio)' : 'Pausar (Espacio)'}
                    className={`h-[30px] px-2 flex items-center gap-1.5 border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                      paused
                        ? 'bg-[#2a251c] border-[#e5a94c]/70 text-[#e5a94c]'
                        : 'bg-[#141311] border-[#302b25] text-[#f5efe4] hover:border-[#e5a94c]'
                    }`}
                  >
                    {paused ? (
                      <Play className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Pause className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{paused ? 'Seguir' : 'Pause'}</span>
                  </button>

                  {paused && (
                    <button
                      type="button"
                      onClick={handleStep}
                      aria-label="Avanzar un paso"
                      title="Avanzar un paso (Flecha derecha)"
                      className="h-[30px] px-2 flex items-center gap-1 bg-[#141311] border border-[#302b25] text-[#f5efe4] hover:border-[#e5a94c] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
                    >
                      <StepForward className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Paso</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleReset}
                    aria-label="Limpiar todo"
                    title="Reset / Limpiar todo (R)"
                    className="h-[30px] px-2 flex items-center gap-1.5 bg-[#141311] border border-[#302b25] text-[#f5efe4] hover:border-[#e5a94c] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                </div>

                {/* Nivel 2: Color y dimensiones */}
                <div className="flex items-center gap-2 flex-wrap">
                  <BackgroundPicker value={background} onChange={setBackground} />

                  <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums" role="group" aria-label="Tamaño del escenario">
                    <label className="flex items-center bg-[#141311] border border-[#302b25] focus-within:border-[#e5a94c] transition-colors">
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

                    <label className="flex items-center bg-[#141311] border border-[#302b25] focus-within:border-[#e5a94c] transition-colors">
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
                </div>

                {/* Nivel 3: Barra información */}
                <label className="flex items-center gap-2 pt-1.5 border-t border-[#2d2822] text-xs text-[#d5ccbe] cursor-pointer select-none hover:text-[#f5efe4]">
                  <input
                    type="checkbox"
                    checked={showInfoBar}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setShowInfoBar(next);
                      if (!next) setHoverInfo(null);
                    }}
                    className="w-3.5 h-3.5 accent-[#e5a94c] cursor-pointer"
                  />
                  <span>Barra información</span>
                </label>
              </div>
            )}
          </div>

          {/* Radial drag gravity button + compact angle readout + mobile sensor toggle */}
          <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums" role="group" aria-label="Dirección de gravedad">
            <div className="relative">
              <button
                type="button"
                onPointerDown={handleGravityPointerDown}
                onPointerMove={handleGravityPointerMove}
                onPointerUp={handleGravityPointerUp}
                onPointerCancel={handleGravityPointerCancel}
                onClick={(e) => {
                  if (e.detail === 0) handleResetGravity();
                }}
                title={`Gravedad ${gravityAngle}° · Arrastra desde aquí hacia el nuevo abajo (clic para 0°)`}
                aria-label={`Dirección de gravedad ${gravityAngle} grados. Arrastra desde el botón para elegir el ángulo o pulsa para restablecer a 0 grados`}
                className={`w-[30px] h-[30px] touch-none select-none flex items-center justify-center border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                  gravityDragging
                    ? 'bg-[#2a251c] border-[#e5a94c] text-[#f5efe4]'
                    : 'bg-[#181614] border-[#302b25] hover:border-[#e5a94c] text-[#e5a94c]'
                }`}
              >
                <ArrowDown
                  className="w-3.5 h-3.5 transition-transform duration-75"
                  style={{ transform: `rotate(${-gravityAngle}deg)` }}
                  aria-hidden="true"
                />
              </button>

              {gravityDragging && (
                <svg
                  viewBox="0 0 80 80"
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[80px] h-[80px] z-40 overflow-visible"
                >
                  <circle
                    cx="40"
                    cy="40"
                    r="34"
                    fill="none"
                    stroke="rgba(18, 17, 16, 0.72)"
                    strokeWidth="6"
                  />
                  <circle
                    cx="40"
                    cy="40"
                    r="34"
                    fill="none"
                    stroke="rgba(229, 169, 76, 0.6)"
                    strokeWidth="1.25"
                  />
                  <line x1="40" y1="6" x2="40" y2="11" stroke="rgba(229, 169, 76, 0.55)" strokeWidth="1" />
                  <line x1="40" y1="69" x2="40" y2="74" stroke="rgba(229, 169, 76, 0.55)" strokeWidth="1" />
                  <line x1="6" y1="40" x2="11" y2="40" stroke="rgba(229, 169, 76, 0.55)" strokeWidth="1" />
                  <line x1="69" y1="40" x2="74" y2="40" stroke="rgba(229, 169, 76, 0.55)" strokeWidth="1" />
                  <line
                    x1={40 + 18 * Math.sin((gravityAngle * Math.PI) / 180)}
                    y1={40 + 18 * Math.cos((gravityAngle * Math.PI) / 180)}
                    x2={40 + 34 * Math.sin((gravityAngle * Math.PI) / 180)}
                    y2={40 + 34 * Math.cos((gravityAngle * Math.PI) / 180)}
                    stroke="#e5a94c"
                    strokeWidth="1.5"
                  />
                  <circle
                    cx={40 + 34 * Math.sin((gravityAngle * Math.PI) / 180)}
                    cy={40 + 34 * Math.cos((gravityAngle * Math.PI) / 180)}
                    r="3.2"
                    fill="#e5a94c"
                  />
                </svg>
              )}
            </div>
            <span
              aria-label={`Ángulo de gravedad: ${gravityAngle} grados`}
              className="text-[11px] font-mono tabular-nums text-[#cfc6b8] select-none min-w-[26px]"
            >
              {gravityAngle}°
            </span>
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

        <div className="flex items-center justify-end gap-3 ml-auto flex-1 min-w-0">
          <div className="hidden sm:flex flex-wrap justify-end items-center gap-x-3 gap-y-1 min-w-0 text-xs font-mono tabular-nums text-[#a89e8f] whitespace-nowrap">
            {(
              [
                ['Arena', stats.sandCount, '#dfd7c9'],
                ['Agua', stats.waterCount, '#69b6f0'],
                ['Nieve', stats.snowCount, '#e6edf4'],
                ['Lava', stats.lavaCount, '#f07a3d'],
                ['Vapor', stats.steamCount, '#c6d2dc'],
                ['Oil', stats.oilCount, '#b48ade'],
                ['Mix', stats.mixCount, '#e872f0'],
                ['Hojas', stats.leavesCount, '#8fd67a'],
                ['Carbón', stats.coalCount, '#a5a5aa'],
                ['Compost', stats.compostCount, '#6fae60'],
                ['Ácido', stats.acidCount, '#c4ee3a'],
                ['Gas', stats.gasCount, '#9fd62a'],
                ['Bloques', stats.blockCount, '#c8c0b4'],
                ['Terreno', stats.terrainCount, '#c49c52'],
                ['Láser', stats.laserCount, '#ef6a6a'],
                ['Cintas', stats.conveyorCount, '#e58b8b'],
                ['Tolvas', stats.hopperCount, '#b5bcc6'],
                ['Filtros', stats.filterCount, '#c0c6d0'],
                ['AB/AN', stats.holeCount, '#f2f2f0'],
                ['Portales', stats.portalCount, '#6ba4f8'],
              ] as const
            )
              .filter(([, count]) => count > 0)
              .map(([label, count, color]) => (
                <span key={label}>
                  {label}{' '}
                  <strong className="font-medium" style={{ color }}>
                    {count.toLocaleString('es-ES')}
                  </strong>
                </span>
              ))}
          </div>

          {/* Toolbar display mode popup (right-aligned next to tilt/counters) */}
          <div ref={toolbarMenuWrapRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setToolbarMenuOpen((v) => !v)}
              aria-expanded={toolbarMenuOpen}
              aria-haspopup="menu"
              aria-label="Modo de barra de herramientas"
              title="Modo de barra de herramientas"
              className={`w-[30px] h-[30px] flex items-center justify-center border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                toolbarMenuOpen
                  ? 'bg-[#e5a94c] border-[#e5a94c] text-[#17130d]'
                  : 'bg-[#181614] border-[#302b25] text-[#9e9486] hover:border-[#e5a94c] hover:text-[#f5efe4]'
              }`}
            >
              <Rows3 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            {toolbarMenuOpen && (
              <div
                role="dialog"
                aria-label="Modo de barra de herramientas"
                className="absolute top-full right-0 mt-1.5 z-30 min-w-[168px] bg-[#151618] border border-[#4a4f57] p-1.5 shadow-[0_14px_30px_rgba(0,0,0,0.65)] flex flex-col gap-1"
              >
                <div role="radiogroup" aria-label="Filas visibles" className="flex flex-col gap-1">
                  {TOOLBAR_MODE_OPTIONS.map((opt) => {
                    const checked = toolbarMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        onClick={() => handleSelectToolbarMode(opt.id)}
                        className={`min-h-[34px] px-2.5 flex items-center justify-between gap-2 text-xs font-medium border transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                          checked
                            ? 'bg-[#2a2d32] border-[#9aa0aa] text-[#f2ece1]'
                            : 'bg-[#1a1c1f] border-[#2e3238] text-[#c2c7cf] hover:border-[#525861]'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {checked && <Check className="w-3.5 h-3.5 text-[#c0c6d0]" strokeWidth={2.5} />}
                      </button>
                    );
                  })}
                </div>

                <div className="my-0.5 border-t border-[#2a2d33]" aria-hidden="true" />

                <label className="min-h-[32px] px-2 flex items-center gap-2 text-xs text-[#d5ccbe] cursor-pointer select-none hover:text-[#f5efe4]">
                  <input
                    type="checkbox"
                    checked={showLabels}
                    onChange={(e) => setShowLabels(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#e5a94c] cursor-pointer"
                  />
                  <span>Mostrar nombres</span>
                </label>
                <label className="min-h-[32px] px-2 flex items-center gap-2 text-xs text-[#d5ccbe] cursor-pointer select-none hover:text-[#f5efe4]">
                  <input
                    type="checkbox"
                    checked={horizontalToolbar}
                    onChange={(e) => setHorizontalToolbar(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#e5a94c] cursor-pointer"
                  />
                  <span>Horizontal</span>
                </label>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main workspace: 4-row toolbar + centered X/Y canvas */}
      <main className="flex-1 min-h-0 w-full flex flex-col items-center px-3 pb-3 gap-2.5">
        {/* Toolbar always anchored to the left so row switcher stays fixed */}
        <div
          role="toolbar"
          aria-label="Barra de herramientas"
          className="relative z-20 self-start shrink-0 flex items-stretch justify-start gap-1.5 bg-[#181614] border border-[#2f2a24] p-1.5 max-w-full"
        >
          {toolbarMode !== 'all' && (
            <button
              type="button"
              onClick={handleCycleToolbarRows}
              aria-label={
                toolbarMode === '1'
                  ? `Cambiar fila de herramientas (actual: fila ${(toolbarRowIndex % 4) + 1} de 4)`
                  : `Cambiar filas de herramientas (actual: ${toolbarRowIndex % 2 === 0 ? 'filas 1 y 2' : 'filas 3 y 4'})`
              }
              title={
                toolbarMode === '1'
                  ? `Fila ${(toolbarRowIndex % 4) + 1} de 4 · Pulsa para alternar`
                  : `${toolbarRowIndex % 2 === 0 ? 'Filas 1 y 2' : 'Filas 3 y 4'} · Pulsa para alternar`
              }
              className="w-7 sm:w-8 flex flex-col items-center justify-center gap-0.5 bg-[#1d1a17] border border-[#2d2822] hover:border-[#e5a94c] text-[#b7ad9f] hover:text-[#f5efe4] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
            >
              <ChevronUp className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span className="text-[9px] font-mono leading-none tabular-nums text-[#e5a94c] select-none">
                {toolbarRowLabel}
              </span>
              <ChevronDown className="w-3 h-3 shrink-0" aria-hidden="true" />
            </button>
          )}

          <div
            className={
              horizontalToolbar
                ? 'flex flex-row flex-wrap items-start gap-x-4 gap-y-1.5 min-w-0'
                : 'flex flex-col items-start gap-1.5'
            }
          >
            {visibleToolbarRows}
          </div>
        </div>

        {/* Centered stage canvas */}
        <div
          className="relative flex-1 min-h-0 w-full bg-[#181614] border border-[#322d27] p-1.5 sm:p-2 shadow-[0_18px_50px_rgba(0,0,0,0.55)]"
        >
          <div className="w-full h-full border border-[#26221d] bg-[#141311] overflow-hidden relative">
            <SandCanvas
              gridWidth={gridWidth}
              gridHeight={gridHeight}
              background={background}
              tool={tool}
              emitterElement={emitterElement}
              terrainElement={terrainElement}
              filterElements={filterElements}
              hopperMode={hopperMode}
              toolSize={toolSize}
              paused={paused}
              gravityAngle={gravityAngle}
              showInfoBar={showInfoBar}
              resetToken={resetToken}
              stepToken={stepToken}
              zoomResetToken={zoomResetToken}
              onZoomChange={setZoom}
              onHopperDirection={setHopperDirection}
              eraseTargets={eraseTargets}
              onStats={setStats}
              onHoverInfo={setHoverInfo}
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

        {showInfoBar && (
          <div
            role="status"
            aria-live="polite"
            className="w-full max-w-[720px] bg-[#181614] border border-[#2f2a24] px-3 py-1.5 flex items-center justify-between gap-3 text-xs font-mono tabular-nums"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 shrink-0 border border-black/40"
                style={{ backgroundColor: hoverInfo ? hoverInfo.color : '#2c2721' }}
                aria-hidden="true"
              />
              <span className="text-[#8d8477]">Elemento:</span>
              <strong className="text-[#f5efe4] font-medium truncate">
                {hoverInfo ? hoverInfo.label : '—'}
              </strong>
              {hoverInfo && (
                <span className="text-[11px] text-[#7c7366] shrink-0">
                  ({hoverInfo.x}, {hoverInfo.y})
                </span>
              )}
            </div>

            {hoverInfo && (() => {
              const countMap: Record<string, number> = {
                Arena: stats.sandCount,
                Agua: stats.waterCount,
                Nieve: stats.snowCount,
                Lava: stats.lavaCount,
                Vapor: stats.steamCount,
                Oil: stats.oilCount,
                Mix: stats.mixCount,
                Hojas: stats.leavesCount,
                'Hojas (ardiendo)': stats.leavesCount,
                Carbón: stats.coalCount,
                Compost: stats.compostCount,
                Ácido: stats.acidCount,
                Gas: stats.gasCount,
                Bloque: stats.blockCount,
                Cinta: stats.conveyorCount,
                Tolva: stats.hopperCount,
                Filtro: stats.filterCount,
                Portal: stats.portalCount,
              };
              const count = countMap[hoverInfo.label];
              return count !== undefined ? (
                <span className="hidden sm:inline text-[11px] text-[#a89e8f] shrink-0">
                  {count.toLocaleString('es-ES')} en escena
                </span>
              ) : null;
            })()}
          </div>
        )}
      </main>
    </div>
  );
}
