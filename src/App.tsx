import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  ArrowDown,
  BrickWall,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Droplets,
  Flame,
  Hand,
  Pause,
  Play,
  RotateCcw,
  Rows3,
  Settings,
  Smartphone,
  Snowflake,
  Leaf,
  Gem,
  FlaskConical,
  StepForward,
  Undo2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { SandCanvas, type SandCanvasIO } from './components/SandCanvas';
import { decodeLevel } from './sim/levelCodec';
import {
  TERRAIN_LIFE,
  SAND,
  SNOW,
  MIX,
  LEAVES,
  COAL,
  ROCK,
  GOLD,
  QUARTZ,
  IRON,
  COPPER,
  COMPOST,
  MUD,
  MOLTEN_GOLD,
  MOLTEN_QUARTZ,
  MOLTEN_IRON,
  MOLTEN_COPPER,
  WATER,
  OIL,
  LAVA,
  ACID,
  STEAM,
  GAS,
} from './sim/sandEngine';
import {
  DEFAULT_BRUSH_SIZE,
  DEFAULT_EXACT_BRUSH_SIZE,
  DEFAULT_GRID_HEIGHT,
  DEFAULT_GRID_WIDTH,
  DEFAULT_OBJECT_HEIGHT,
  DEFAULT_OBJECT_WIDTH,
  MAX_GRID_SIZE,
  MAX_OBJECT_SIZE,
  MAX_TOOL_SIZE,
  MIN_GRID_SIZE,
  MIN_OBJECT_SIZE,
  MIN_TOOL_SIZE,
  TILE_SIZE,
  type FilterElement,
  type HopperMode,
  type HopperDirection,
  FORGE_SHAPES,
  type ForgeShape,
  type ForgeMetal,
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
  { id: 'wall', label: 'Muro', keyHint: '2', description: 'Barrera sólida fija de 5 × 5 px' },
  { id: 'laser', label: 'Láser', keyHint: 'L', description: 'Clic: encender. Arrastrar: apuntar. Rompe terreno' },
  { id: 'terrain', label: 'Terreno', keyHint: 'T', description: 'Bloque de 5 × 5 px que se rompe con el taladro' },
  { id: 'forge', label: 'Forja', keyHint: '', description: 'Convierte metal líquido en objetos; arrastra para orientar la salida' },
  { id: 'hopper', label: 'Tolva', keyHint: '4', description: 'Arrastra para trazar el recorrido; mueve sólidos, líquidos o gases' },
  { id: 'sieve', label: 'Tamiz', keyHint: 'Z', description: 'Hace saltar lo que cae; arena + agua dan cuarzo, lodo y oro. Sobre él la roca con ácido rinde más' },
  { id: 'conveyor', label: 'Cinta', keyHint: '3', description: 'Cinta fija 5 × 5 px; arrastra para darle dirección y opcionalmente filtra elementos' },
  { id: 'emitter', label: 'Agujero', keyHint: 'A', description: 'Agujero negro (elimina lo que entra) o blanco (crea el elemento elegido)' },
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
  { id: 'rock', label: 'Roca', keyHint: 'K', description: 'Granos gris y café oscuro con pintas de cobre; inmune a fuego y lava' },
  { id: 'gold', label: 'Oro', keyHint: 'U', description: 'Metal dorado (dureza 9); flota en lava y se funde en Oro Liq' },
  { id: 'quartz', label: 'Cuarzo', keyHint: 'D', description: 'Cristal claro (dureza 4); flota en lava y se funde en Cuarzo Liq' },
  { id: 'iron', label: 'Hierro', keyHint: 'F', description: 'Metal gris (dureza 9); flota en lava y se funde en Hierro Liq' },
  { id: 'copper', label: 'Cobre', keyHint: 'B', description: 'Metal cobrizo (dureza 6); flota en lava y se funde en Cobre Liq' },
  { id: 'compost', label: 'Compost', keyHint: '5', description: 'Granos verde oscuro que caen pesados como el carbón' },
  { id: 'mud', label: 'Lodo', keyHint: 'N', description: 'Líquido muy espeso color café; inmune a fuego y lava' },
  { id: 'molten_gold', label: 'Oro Liq', keyHint: 'Y', description: 'Oro fundido (dureza 9); se hunde en lava' },
  { id: 'molten_quartz', label: 'Cuarzo Liq', keyHint: 'E', description: 'Cuarzo fundido (dureza 4); se hunde en lava' },
  { id: 'molten_iron', label: 'Hierro Liq', keyHint: 'V', description: 'Hierro fundido (dureza 9); se hunde en lava' },
  { id: 'molten_copper', label: 'Cobre Liq', keyHint: 'W', description: 'Cobre fundido (dureza 6); se hunde en lava' },
  { id: 'acid', label: 'Ácido', keyHint: 'I', description: 'Disuelve partículas y se convierte en gas' },
  { id: 'gas', label: 'Gas', keyHint: 'G', description: 'Sube, se acumula y estalla con fuego o lava' },
  { id: 'hand', label: 'Mano', keyHint: '0', description: 'Recoge y mueve elementos sueltos y objetos' },
  { id: 'eraser', label: 'Goma', keyHint: '-', description: 'Borra muros, elementos y objetos' },
  { id: 'drill', label: 'Taladro', keyHint: 'Q', description: 'Pulsa o mantén pulsado sobre un terreno para perforarlo' },
  { id: 'object', label: 'Objeto', keyHint: 'J', description: 'Clic: crea un bloque rígido físico (peso de arena)' },
];

const BUILD_TOOL_IDS: ToolMode[] = ['wall', 'terrain', 'laser', 'hopper', 'sieve', 'conveyor', 'emitter', 'portal', 'forge'];
const SOLID_ELEMENT_IDS: ToolMode[] = ['sand', 'snow', 'mix', 'leaves', 'coal', 'rock', 'gold', 'quartz', 'iron', 'copper', 'compost'];
const LIQUID_ELEMENT_IDS: ToolMode[] = ['water', 'oil', 'lava', 'molten_gold', 'molten_quartz', 'molten_iron', 'molten_copper', 'acid', 'mud'];
const GAS_ELEMENT_IDS: ToolMode[] = ['steam', 'gas'];
const UTILITY_TOOL_IDS: ToolMode[] = ['hand', 'eraser', 'drill', 'object'];

const FILTER_OPTIONS: { id: FilterElement; label: string; color: string }[] = [
  { id: 'sand', label: 'Arena', color: '#e5b869' },
  { id: 'snow', label: 'Nieve', color: '#e8eef4' },
  { id: 'mix', label: 'Mix', color: '#e872f0' },
  { id: 'leaves', label: 'Hojas', color: '#5caa46' },
  { id: 'coal', label: 'Carbón', color: '#5c5c60' },
  { id: 'rock', label: 'Roca', color: '#8a6f59' },
  { id: 'gold', label: 'Oro', color: '#f0c438' },
  { id: 'quartz', label: 'Cuarzo', color: '#e8e0f4' },
  { id: 'iron', label: 'Hierro', color: '#98a2b0' },
  { id: 'copper', label: 'Cobre', color: '#d48048' },
  { id: 'compost', label: 'Compost', color: '#2b5e24' },
  { id: 'water', label: 'Agua', color: '#4098e0' },
  { id: 'oil', label: 'Oil', color: '#7a42b3' },
  { id: 'lava', label: 'Lava', color: '#f06622' },
  { id: 'molten_gold', label: 'Oro Liq', color: '#ffd640' },
  { id: 'molten_quartz', label: 'Cuarzo Liq', color: '#f4b8cc' },
  { id: 'molten_iron', label: 'Hierro Liq', color: '#a84826' },
  { id: 'molten_copper', label: 'Cobre Liq', color: '#ffc280' },
  { id: 'acid', label: 'Ácido', color: '#b0de2c' },
  { id: 'mud', label: 'Lodo', color: '#8a5c36' },
  { id: 'steam', label: 'Vapor', color: '#c6d2dc' },
  { id: 'gas', label: 'Gas', color: '#ced660' },
];

const filterElementLife: Record<FilterElement, keyof typeof TERRAIN_LIFE> = {
  sand: SAND,
  snow: SNOW,
  mix: MIX,
  leaves: LEAVES,
  coal: COAL,
  rock: ROCK,
  gold: GOLD,
  quartz: QUARTZ,
  iron: IRON,
  copper: COPPER,
  compost: COMPOST,
  water: WATER,
  oil: OIL,
  lava: LAVA,
  molten_gold: MOLTEN_GOLD,
  molten_quartz: MOLTEN_QUARTZ,
  molten_iron: MOLTEN_IRON,
  molten_copper: MOLTEN_COPPER,
  acid: ACID,
  mud: MUD,
  steam: STEAM,
  gas: GAS,
};

type FilterCategory = 'solid' | 'liquid' | 'gas';

const FILTER_TABS: { id: FilterCategory; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'liquid', label: 'Liq' },
  { id: 'gas', label: 'Gas' },
];

function getFilterCategory(el: FilterElement): FilterCategory {
  if (LIQUID_ELEMENT_IDS.includes(el)) return 'liquid';
  if (GAS_ELEMENT_IDS.includes(el)) return 'gas';
  return 'solid';
}

function getFilterColor(el: FilterElement): string {
  return FILTER_OPTIONS.find((o) => o.id === el)?.color ?? '#e5b869';
}

const HOPPER_MODE_OPTIONS: { id: HopperMode; label: string }[] = [
  { id: 'solid', label: 'Sólidos' },
  { id: 'liquid', label: 'Líquidos (bomba)' },
  { id: 'gas', label: 'Gases' },
];

const ERASE_OPTIONS: { id: EraseTarget; label: string; color: string }[] = [
  { id: 'walls', label: 'Muros', color: '#f59e0b' },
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
  emitterElement: FilterElement | null;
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
  if (tool === 'drill') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <g transform="translate(12 12) rotate(-45)">
          <rect x="-9.2" y="-5.6" width="3.8" height="11.2" rx="0.9" fill="#5e6570" stroke="#181a1f" strokeWidth="1.2" />
          <path d="M-5.6 -7.8 L14.2 0 L-5.6 7.8 Z" fill="#9ea6b2" stroke="#181a1f" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M-3.8 -6.2 L-1.1 5.2 M-0.2 -5.0 L2.3 4.1 M3.4 -3.7 L5.7 2.9 M7.0 -2.3 L9.0 1.7" stroke="#262b33" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M-4.4 -5.4 L11.8 -0.2" stroke="#e8eef6" strokeWidth="1.15" strokeLinecap="round" opacity="0.9" />
        </g>
      </svg>
    );
  }
  if (tool === 'conveyor') {
    if (filterElements.length === 0) {
      return (
        <svg viewBox="0 0 10 10" className={className} aria-hidden="true">
          <rect x="0" y="0" width="2" height="2" fill="#969ca6" />
          <rect x="2" y="0" width="2" height="2" fill="#969ca6" />
          <rect x="4" y="0" width="2" height="2" fill="#ef4444" />
          <rect x="6" y="0" width="2" height="2" fill="#565a64" />
          <rect x="8" y="0" width="2" height="2" fill="#969ca6" />
          <rect x="8" y="2" width="2" height="2" fill="#969ca6" />
          <rect x="8" y="4" width="2" height="2" fill="#565a64" />
          <rect x="8" y="6" width="2" height="2" fill="#565a64" />
          <rect x="8" y="8" width="2" height="2" fill="#969ca6" />
          <rect x="6" y="8" width="2" height="2" fill="#969ca6" />
          <rect x="4" y="8" width="2" height="2" fill="#565a64" />
          <rect x="2" y="8" width="2" height="2" fill="#565a64" />
          <rect x="0" y="8" width="2" height="2" fill="#969ca6" />
          <rect x="0" y="6" width="2" height="2" fill="#969ca6" />
          <rect x="0" y="4" width="2" height="2" fill="#565a64" />
          <rect x="0" y="2" width="2" height="2" fill="#565a64" />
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
        <rect x="0" y="0" width="2" height="2" fill="#969ca6" />
        <rect x="2" y="0" width="2" height="2" fill="#969ca6" />
        <rect x="4" y="0" width="2" height="2" fill="#ef4444" />
        <rect x="6" y="0" width="2" height="2" fill="#565a64" />
        <rect x="8" y="0" width="2" height="2" fill="#969ca6" />
        <rect x="8" y="2" width="2" height="2" fill="#969ca6" />
        <rect x="8" y="4" width="2" height="2" fill="#565a64" />
        <rect x="8" y="6" width="2" height="2" fill="#565a64" />
        <rect x="8" y="8" width="2" height="2" fill="#969ca6" />
        <rect x="6" y="8" width="2" height="2" fill="#969ca6" />
        <rect x="4" y="8" width="2" height="2" fill="#565a64" />
        <rect x="2" y="8" width="2" height="2" fill="#565a64" />
        <rect x="0" y="8" width="2" height="2" fill="#969ca6" />
        <rect x="0" y="6" width="2" height="2" fill="#969ca6" />
        <rect x="0" y="4" width="2" height="2" fill="#565a64" />
        <rect x="0" y="2" width="2" height="2" fill="#565a64" />
        <rect x="2" y="2" width="2" height="2" fill={sieveA} />
        <rect x="6" y="2" width="2" height="2" fill={sieveB} />
        <rect x="4" y="4" width="2" height="2" fill={sieveA} />
        <rect x="2" y="6" width="2" height="2" fill={sieveB} />
        <rect x="6" y="6" width="2" height="2" fill={sieveA} />
      </svg>
    );
  }
  if (tool === 'forge') {
    return (
      <svg viewBox="0 0 10 10" className={className} aria-hidden="true">
        <rect x="0.5" y="0.5" width="9" height="9" fill="#706a70" stroke="#343238" />
        <rect x="3" y="3.5" width="3" height="3" fill="#221e22" />
        <path d="M7 3l2.5 2L7 7z" fill="#f5d76e" />
        <rect x="0" y="1" width="1.8" height="1" fill="#0e0a0c" />
        <rect x="0" y="2" width="1.8" height="1" fill="#f5d76e" />
        <rect x="0" y="3" width="1.8" height="1" fill="#0e0a0c" />
        <rect x="0" y="4" width="1.8" height="1" fill="#f5d76e" />
        <rect x="0" y="5" width="1.8" height="1" fill="#0e0a0c" />
        <rect x="0" y="6" width="1.8" height="1" fill="#f5d76e" />
        <rect x="0" y="7" width="1.8" height="1" fill="#0e0a0c" />
        <rect x="0" y="8" width="1.8" height="1" fill="#f5d76e" />
        <rect x="2.4" y="1.5" width="1.2" height="1.2" fill="#3ce65a" />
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
    const core = emitterElement === null ? '#101010' : '#f2f2f0';
    return (
      <svg viewBox="0 0 10 10" shapeRendering="crispEdges" className={className} aria-hidden="true">
        <rect x="0" y="0" width="4" height="2" fill="#f2f2f0" />
        <rect x="6" y="8" width="4" height="2" fill="#f2f2f0" />
        <rect x="8" y="0" width="2" height="4" fill="#101010" />
        <rect x="0" y="6" width="2" height="4" fill="#101010" />
        <rect x="2" y="2" width="6" height="6" fill={core} />
        <rect x="4" y="4" width="2" height="2" fill={emitterElement === null ? '#f2f2f0' : getFilterColor(emitterElement)} />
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
  if (tool === 'wall') return <BrickWall className={className} aria-hidden="true" />;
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
  if (tool === 'rock') {
    return (
      <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className={className} aria-hidden="true">
        <rect x="4" y="3" width="6" height="3" fill="#7d7a76" />
        <rect x="3" y="5" width="9" height="4" fill="#635e59" />
        <rect x="2" y="8" width="12" height="5" fill="#4f3d30" />
        <rect x="4" y="7" width="5" height="3" fill="#746f6a" />
        <rect x="9" y="6" width="3" height="3" fill="#5b4636" />
        <rect x="6" y="4" width="2" height="1" fill="#9a9590" />
        <rect x="5" y="9" width="2" height="2" fill="#c27a3e" />
        <rect x="10" y="7" width="1" height="2" fill="#d48948" />
        <rect x="11" y="11" width="1" height="1" fill="#b87333" />
      </svg>
    );
  }
  if (tool === 'gold') {
    return (
      <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className={className} aria-hidden="true">
        <rect x="3" y="4" width="10" height="8" fill="#c99318" />
        <rect x="4" y="5" width="8" height="6" fill="#e6b92c" />
        <rect x="4" y="5" width="7" height="3" fill="#f7d84e" />
        <rect x="5" y="5" width="3" height="2" fill="#fff09a" />
        <rect x="2" y="10" width="12" height="3" fill="#a87610" />
      </svg>
    );
  }
  if (tool === 'quartz') {
    return (
      <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className={className} aria-hidden="true">
        <rect x="6" y="2" width="4" height="3" fill="#ffffff" />
        <rect x="5" y="4" width="6" height="5" fill="#e8e0f4" />
        <rect x="3" y="7" width="4" height="6" fill="#cfc8de" />
        <rect x="9" y="6" width="4" height="7" fill="#dcd6ec" />
        <rect x="5" y="9" width="6" height="5" fill="#e8dce6" />
        <rect x="7" y="4" width="2" height="4" fill="#ffffff" />
      </svg>
    );
  }
  if (tool === 'iron') {
    return (
      <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className={className} aria-hidden="true">
        <rect x="3" y="4" width="10" height="8" fill="#626b7a" />
        <rect x="4" y="5" width="8" height="6" fill="#8994a6" />
        <rect x="4" y="5" width="6" height="3" fill="#b5beca" />
        <rect x="5" y="5" width="3" height="1" fill="#e2e8f0" />
        <rect x="2" y="10" width="12" height="3" fill="#4f5766" />
      </svg>
    );
  }
  if (tool === 'copper') {
    return (
      <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className={className} aria-hidden="true">
        <rect x="3" y="4" width="10" height="8" fill="#9c4e24" />
        <rect x="4" y="5" width="8" height="6" fill="#c96f38" />
        <rect x="4" y="5" width="6" height="3" fill="#e89c62" />
        <rect x="5" y="5" width="3" height="1" fill="#f7c89a" />
        <rect x="2" y="10" width="12" height="3" fill="#7c3c1c" />
      </svg>
    );
  }
  if (tool === 'molten_gold' || tool === 'molten_quartz' || tool === 'molten_iron' || tool === 'molten_copper') {
    const [top, mid, bot, hi] =
      tool === 'molten_gold'
        ? ['#ffec7a', '#ffc82e', '#d98a10', '#fff7be']
        : tool === 'molten_quartz'
          ? ['#ffe4ec', '#f0a6be', '#cf7896', '#fff5f8']
          : tool === 'molten_iron'
            ? ['#c86234', '#9e4422', '#6e2a16', '#e07e4a']
            : ['#ffd69a', '#ffae66', '#e28842', '#ffebd0'];
    return (
      <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className={className} aria-hidden="true">
        <rect x="7" y="2" width="2" height="3" fill={top} />
        <rect x="5" y="5" width="6" height="3" fill={top} />
        <rect x="3" y="8" width="10" height="4" fill={mid} />
        <rect x="4" y="12" width="8" height="2" fill={bot} />
        <rect x="5" y="8" width="2" height="2" fill={hi} />
        <rect x="10" y="9" width="2" height="1" fill={hi} />
      </svg>
    );
  }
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
  if (tool === 'sieve') {
    return (
      <svg viewBox="0 0 5 5" shapeRendering="crispEdges" className={className} aria-hidden="true">
        <path d="M0 0H1V4H4V0H5V5H0Z" fill="#f4c2b0" />
        <path d="M1 1h1v1H1zM3 1h1v1H3zM2 0h1v1H2zM2 2h1v1H2zM1 3h1v1H1zM3 3h1v1H3z" fill="#eeeeec" />
      </svg>
    );
  }
  if (tool === 'mud') {
    return (
      <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className={className} aria-hidden="true">
        <rect x="2" y="9" width="12" height="5" fill="#76503a" />
        <rect x="4" y="7" width="5" height="2" fill="#76503a" />
        <rect x="5" y="10" width="2" height="2" fill="#9a6c46" />
        <rect x="10" y="11" width="2" height="2" fill="#553523" />
        <rect x="11" y="5" width="2" height="2" fill="#8a5c36" />
      </svg>
    );
  }
  if (tool === 'acid') return <FlaskConical className={className} aria-hidden="true" />;
  if (tool === 'gas') return <CloudShape className={className} color="#9fd62a" />;
  if (tool === 'hand') return <Hand className={className} aria-hidden="true" />;
  if (tool === 'object') {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <g transform="rotate(-18 8 8)">
          <rect x="2.5" y="4.5" width="11" height="7" fill="#e2b46d" stroke="#8f6324" strokeWidth="1.2" />
          <path d="M3.1 5.1H12.9" stroke="#fff0cd" strokeWidth="1" opacity="0.7" />
        </g>
      </svg>
    );
  }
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
  if (id === 'rock') return 'bg-[#4e4640] text-[#f4ebe1] border-[#b87333]';
  if (id === 'gold') return 'bg-[#7d5c10] text-[#fff6cc] border-[#f7d84e]';
  if (id === 'quartz') return 'bg-[#5c566b] text-[#ffffff] border-[#e8e0f4]';
  if (id === 'iron') return 'bg-[#464e5c] text-[#f0f4f8] border-[#98a2b0]';
  if (id === 'copper') return 'bg-[#6e381c] text-[#ffebd9] border-[#e89c62]';
  if (id === 'molten_gold') return 'bg-[#d99a14] text-[#241502] border-[#ffec7a]';
  if (id === 'molten_quartz') return 'bg-[#c97e98] text-[#240a14] border-[#ffd8e4]';
  if (id === 'molten_iron') return 'bg-[#7a3118] text-[#ffeadc] border-[#c86234]';
  if (id === 'molten_copper') return 'bg-[#f09e54] text-[#2b1404] border-[#ffd69a]';
  if (id === 'compost') return 'bg-[#1a3817] text-[#dff2db] border-[#4f9444]';
  if (id === 'emitter') return 'bg-[#2a2d32] text-[#f2ece1] border-[#f2f2f0]';
  if (id === 'mud') return 'bg-[#4a2f1c] text-[#f6e6d6] border-[#a5754c]';
  if (id === 'sieve') return 'bg-[#f4c2b0] text-[#2a1710] border-[#ffe0d4]';
  if (id === 'acid') return 'bg-[#b0de2c] text-[#1b2405] border-[#d4f573]';
  if (id === 'gas') return 'bg-[#20260f] text-[#eef7c4] border-[#9fd62a]';
  if (id === 'portal') return 'bg-[#141a2e] text-[#f2ece1] border-[#3b82f6]';
  if (id === 'wall') return 'bg-[#d9d2c7] text-[#171411] border-[#e6e0d6]';
  if (id === 'conveyor') return 'bg-[#2a2d32] text-[#f2ece1] border-[#9298a2]';
  if (id === 'hopper') return 'bg-[#7d8590] text-[#111316] border-[#a6aeb8]';
  if (id === 'eraser') return 'bg-[#26272b] text-[#f2ece1] border-[#9aa0aa]';
  if (id === 'object') return 'bg-[#e5a94c] text-[#17130d] border-[#f5d08a]';
  return 'bg-[#e5a94c] text-[#17130d] border-[#e5a94c]';
}

function ViewportPopup({
  anchorRef,
  role,
  ariaLabel,
  className = '',
  children,
}: {
  anchorRef: RefObject<HTMLDivElement | null>;
  role: string;
  ariaLabel: string;
  className?: string;
  children: ReactNode;
}) {
  const popupRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number; ready: boolean }>({
    left: 8,
    top: 8,
    maxHeight: 600,
    ready: false,
  });

  useLayoutEffect(() => {
    const update = () => {
      const anchor = anchorRef.current;
      const popup = popupRef.current;
      if (!anchor || !popup) return;
      const margin = 8;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const aRect = anchor.getBoundingClientRect();
      const pRect = popup.getBoundingClientRect();
      const popupW = Math.min(pRect.width, vw - margin * 2);
      const idealLeft = aRect.left + aRect.width * 0.5 - popupW * 0.5;
      const left = Math.max(margin, Math.min(vw - popupW - margin, idealLeft));
      const top = Math.max(margin, aRect.bottom + 6);
      const maxHeight = Math.max(120, vh - top - margin);
      setPos((prev) =>
        prev.ready && prev.left === left && prev.top === top && prev.maxHeight === maxHeight
          ? prev
          : { left, top, maxHeight, ready: true }
      );
    };

    update();
    const popup = popupRef.current;
    const ro = typeof ResizeObserver !== 'undefined' && popup ? new ResizeObserver(update) : null;
    if (ro && popup) ro.observe(popup);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [anchorRef]);

  return (
    <div
      ref={popupRef}
      role={role}
      aria-label={ariaLabel}
      style={{
        position: 'fixed',
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        maxHeight: `${pos.maxHeight}px`,
        maxWidth: 'calc(100vw - 16px)',
        visibility: pos.ready ? 'visible' : 'hidden',
      }}
      className={`z-50 overflow-y-auto overflow-x-hidden ${className}`}
    >
      {children}
    </div>
  );
}

export default function App() {
  const [gridWidth, setGridWidth] = useState(DEFAULT_GRID_WIDTH);
  const [gridHeight, setGridHeight] = useState(DEFAULT_GRID_HEIGHT);
  const [widthInput, setWidthInput] = useState(String(DEFAULT_GRID_WIDTH));
  const [heightInput, setHeightInput] = useState(String(DEFAULT_GRID_HEIGHT));
  const [editingGridSize, setEditingGridSize] = useState(false);

  const [tool, setTool] = useState<ToolMode | null>('hand');
  const [showSettings, setShowSettings] = useState(false);
  const [showInfoBar, setShowInfoBar] = useState(false);
  const [terrainLighting, setTerrainLighting] = useState(true);
  const [slimeActive, setSlimeActive] = useState(true);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [showLabels, setShowLabels] = useState(false);
  const MIN_TOOL_BTN_SIZE = 22;
  const MAX_TOOL_BTN_SIZE = 72;
  const DEFAULT_TOOL_BTN_SIZE = 36;
  const [toolBtnSize, setToolBtnSize] = useState(DEFAULT_TOOL_BTN_SIZE);
  const [toolBtnSizeInput, setToolBtnSizeInput] = useState(String(DEFAULT_TOOL_BTN_SIZE));
  const handleToolBtnSizeChange = (raw: string) => {
    setToolBtnSizeInput(raw);
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= MIN_TOOL_BTN_SIZE && parsed <= MAX_TOOL_BTN_SIZE) {
      setToolBtnSize(parsed);
    }
  };
  const handleToolBtnSizeBlur = () => {
    const parsed = Number.parseInt(toolBtnSizeInput, 10);
    const clamped = Number.isFinite(parsed)
      ? Math.max(MIN_TOOL_BTN_SIZE, Math.min(MAX_TOOL_BTN_SIZE, parsed))
      : DEFAULT_TOOL_BTN_SIZE;
    setToolBtnSize(clamped);
    setToolBtnSizeInput(String(clamped));
  };
  const [horizontalToolbar, setHorizontalToolbar] = useState(false);
  const [toolbarMode, setToolbarMode] = useState<ToolbarMode>('all');
  const [toolbarRowIndex, setToolbarRowIndex] = useState(0);
  const [toolbarMenuOpen, setToolbarMenuOpen] = useState(false);
  const toolbarMenuWrapRef = useRef<HTMLDivElement | null>(null);
  const [filterElements, setFilterElements] = useState<FilterElement[]>([]);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterWrapRef = useRef<HTMLDivElement | null>(null);
  const [emitterElement, setEmitterElement] = useState<FilterElement>('sand');
  const [emitterMenuOpen, setEmitterMenuOpen] = useState(false);
  const [holeWhite, setHoleWhite] = useState(false);
  const emitterWrapRef = useRef<HTMLDivElement | null>(null);
  const [terrainElement, setTerrainElement] = useState<FilterElement>('sand');
  const [terrainMenuOpen, setTerrainMenuOpen] = useState(false);
  const terrainWrapRef = useRef<HTMLDivElement | null>(null);
  const [filterMenuTab, setFilterMenuTab] = useState<FilterCategory>('solid');
  const [emitterMenuTab, setEmitterMenuTab] = useState<FilterCategory>('solid');
  const [terrainMenuTab, setTerrainMenuTab] = useState<FilterCategory>('solid');
  const [hopperMode, setHopperMode] = useState<HopperMode>('solid');
  const [hopperDirection, setHopperDirection] = useState<HopperDirection>('up');
  const [eraseTargets, setEraseTargets] = useState<EraseTarget[]>(['walls', 'elements']);
  const [eraserMenuOpen, setEraserMenuOpen] = useState(false);
  const eraserWrapRef = useRef<HTMLDivElement | null>(null);
  const [eraserSizeMode, setEraserSizeMode] = useState<'default' | 'exact'>('default');
  const [eraserExactSize, setEraserExactSize] = useState(DEFAULT_EXACT_BRUSH_SIZE);
  const [eraserExactInput, setEraserExactInput] = useState(String(DEFAULT_EXACT_BRUSH_SIZE));
  const [handMenuOpen, setHandMenuOpen] = useState(false);
  const handWrapRef = useRef<HTMLDivElement | null>(null);
  const DEFAULT_HAND_SIZE = 10;
  const DEFAULT_HAND_EXACT_SIZE = 5;
  const [handSizeMode, setHandSizeMode] = useState<'default' | 'exact'>('default');
  const [handExactSize, setHandExactSize] = useState(DEFAULT_HAND_EXACT_SIZE);
  const [handExactInput, setHandExactInput] = useState(String(DEFAULT_HAND_EXACT_SIZE));
  const [objectMenuOpen, setObjectMenuOpen] = useState(false);
  const objectWrapRef = useRef<HTMLDivElement | null>(null);
  const [objectWidth, setObjectWidth] = useState(DEFAULT_OBJECT_WIDTH);
  const [objectHeight, setObjectHeight] = useState(DEFAULT_OBJECT_HEIGHT);
  const [objectWidthInput, setObjectWidthInput] = useState(String(DEFAULT_OBJECT_WIDTH));
  const [objectHeightInput, setObjectHeightInput] = useState(String(DEFAULT_OBJECT_HEIGHT));
  const [forgeShape, setForgeShape] = useState<ForgeShape>('2x3');
  const [forgeMetal, setForgeMetal] = useState<ForgeMetal>('gold');
  const [forgeMenuOpen, setForgeMenuOpen] = useState(false);
  const forgeWrapRef = useRef<HTMLDivElement | null>(null);
  const [hopperMenuOpen, setHopperMenuOpen] = useState(false);
  const hopperWrapRef = useRef<HTMLDivElement | null>(null);
  const toolHoldTimerRef = useRef<number | null>(null);
  const toolHoldStartRef = useRef<{ id: ToolMode; x: number; y: number } | null>(null);
  const toolSuppressClickRef = useRef<ToolMode | null>(null);
  const toolLastClickRef = useRef<{ id: ToolMode; time: number } | null>(null);
  const [background, setBackground] = useState<RGB>([0, 50, 60]);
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
  const [undoToken, setUndoToken] = useState(0);
  const [undoCount, setUndoCount] = useState(0);
  const canvasIoRef = useRef<SandCanvasIO | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [ioDialog, setIoDialog] = useState<'export' | 'import' | null>(null);
  const [exportText, setExportText] = useState('');
  const [exportCopied, setExportCopied] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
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
    rockCount: 0,
    goldCount: 0,
    quartzCount: 0,
    ironCount: 0,
    copperCount: 0,
    compostCount: 0,
    mudCount: 0,
    moltenGoldCount: 0,
    moltenQuartzCount: 0,
    moltenIronCount: 0,
    moltenCopperCount: 0,
    acidCount: 0,
    gasCount: 0,
    wallCount: 0,
    terrainCount: 0,
    laserCount: 0,
    conveyorCount: 0,
    hopperCount: 0,
    filterCount: 0,
    holeCount: 0,
    portalCount: 0,
    heldCount: 0,
  });

  const handSize = handSizeMode === 'default' ? DEFAULT_HAND_SIZE : handExactSize;
  const eraserSize = eraserSizeMode === 'default' ? DEFAULT_BRUSH_SIZE : eraserExactSize;

  const clampGrid = (n: number) => Math.max(MIN_GRID_SIZE, Math.min(MAX_GRID_SIZE, Math.round(n)));

  const handleWidthInputChange = (raw: string) => {
    setEditingGridSize(true);
    setWidthInput(raw);
  };

  const handleHeightInputChange = (raw: string) => {
    setEditingGridSize(true);
    setHeightInput(raw);
  };

  const handleApplyGridSize = () => {
    const parsedW = parseInt(widthInput, 10);
    const parsedH = parseInt(heightInput, 10);
    const nextW = Number.isNaN(parsedW) ? gridWidth : clampGrid(parsedW);
    const nextH = Number.isNaN(parsedH) ? gridHeight : clampGrid(parsedH);
    setGridWidth(nextW);
    setGridHeight(nextH);
    setWidthInput(String(nextW));
    setHeightInput(String(nextH));
    setEditingGridSize(false);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };

  const handleGridSizeBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const nextTarget = e.relatedTarget as Node | null;
    if (nextTarget && e.currentTarget.contains(nextTarget)) return;
    setEditingGridSize(false);
    setWidthInput(String(gridWidth));
    setHeightInput(String(gridHeight));
  };

  const clampBrushSize = (n: number) => Math.max(MIN_TOOL_SIZE, Math.min(MAX_TOOL_SIZE, Math.round(n)));

  const handleHandExactChange = (raw: string) => {
    setHandSizeMode('exact');
    setHandExactInput(raw);
    const parsed = parseInt(raw, 10);
    if (!Number.isNaN(parsed) && parsed >= MIN_TOOL_SIZE && parsed <= MAX_TOOL_SIZE) {
      setHandExactSize(parsed);
    }
  };

  const handleHandExactBlur = () => {
    const parsed = parseInt(handExactInput, 10);
    if (Number.isNaN(parsed)) {
      setHandExactInput(String(handExactSize));
      return;
    }
    const clamped = clampBrushSize(parsed);
    setHandExactSize(clamped);
    setHandExactInput(String(clamped));
  };

  const handleEraserExactChange = (raw: string) => {
    setEraserSizeMode('exact');
    setEraserExactInput(raw);
    const parsed = parseInt(raw, 10);
    if (!Number.isNaN(parsed) && parsed >= MIN_TOOL_SIZE && parsed <= MAX_TOOL_SIZE) {
      setEraserExactSize(parsed);
    }
  };

  const handleEraserExactBlur = () => {
    const parsed = parseInt(eraserExactInput, 10);
    if (Number.isNaN(parsed)) {
      setEraserExactInput(String(eraserExactSize));
      return;
    }
    const clamped = clampBrushSize(parsed);
    setEraserExactSize(clamped);
    setEraserExactInput(String(clamped));
  };

  const clampObjectSize = (value: number) =>
    Math.max(MIN_OBJECT_SIZE, Math.min(MAX_OBJECT_SIZE, Math.round(value)));

  const handleObjectWidthChange = (raw: string) => {
    setObjectWidthInput(raw);
    const parsed = parseInt(raw, 10);
    if (!Number.isNaN(parsed) && parsed >= MIN_OBJECT_SIZE && parsed <= MAX_OBJECT_SIZE) {
      setObjectWidth(parsed);
    }
  };

  const handleObjectWidthBlur = () => {
    const parsed = parseInt(objectWidthInput, 10);
    if (Number.isNaN(parsed)) {
      setObjectWidthInput(String(objectWidth));
      return;
    }
    const clamped = clampObjectSize(parsed);
    setObjectWidth(clamped);
    setObjectWidthInput(String(clamped));
  };

  const handleObjectHeightChange = (raw: string) => {
    setObjectHeightInput(raw);
    const parsed = parseInt(raw, 10);
    if (!Number.isNaN(parsed) && parsed >= MIN_OBJECT_SIZE && parsed <= MAX_OBJECT_SIZE) {
      setObjectHeight(parsed);
    }
  };

  const handleObjectHeightBlur = () => {
    const parsed = parseInt(objectHeightInput, 10);
    if (Number.isNaN(parsed)) {
      setObjectHeightInput(String(objectHeight));
      return;
    }
    const clamped = clampObjectSize(parsed);
    setObjectHeight(clamped);
    setObjectHeightInput(String(clamped));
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

  const handleUndo = useCallback(() => {
    setUndoToken((n) => n + 1);
  }, []);

  const openExportDialog = useCallback(() => {
    setExportText(canvasIoRef.current?.exportText() ?? '');
    setExportCopied(false);
    setShowSettings(false);
    setIoDialog('export');
  }, []);

  const handleCopyExport = useCallback(async () => {
    if (!exportText) return;
    try {
      await navigator.clipboard.writeText(exportText);
      setExportCopied(true);
      window.setTimeout(() => setExportCopied(false), 1800);
    } catch {
      setExportCopied(false);
    }
  }, [exportText]);

  const handleDownloadExport = useCallback(() => {
    if (!exportText) return;
    const blob = new Blob([exportText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sandphysics.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [exportText]);

  const openImportDialog = useCallback(() => {
    setImportError(null);
    setImportNotice(null);
    setShowSettings(false);
    setIoDialog('import');
  }, []);

  const applyImportText = useCallback((raw: string) => {
    const result = decodeLevel(raw);
    if (!result.ok) {
      setImportError(result.error);
      setImportNotice(null);
      return;
    }
    const { data, warnings } = result;
    const nextW = Math.max(MIN_GRID_SIZE, Math.min(MAX_GRID_SIZE, data.cols * TILE_SIZE));
    const nextH = Math.max(MIN_GRID_SIZE, Math.min(MAX_GRID_SIZE, data.rows * TILE_SIZE));
    setGridWidth(nextW);
    setGridHeight(nextH);
    setWidthInput(String(nextW));
    setHeightInput(String(nextH));
    if (Number.isFinite(data.gravityAngle)) {
      const deg = Math.round(data.gravityAngle);
      setGravityAngle(deg);
      const rad = (deg * Math.PI) / 180;
      gravSmoothRef.current = { gx: Math.sin(rad), gy: Math.cos(rad), initialized: true };
    }
    canvasIoRef.current?.importData(data, nextW, nextH);
    if (data.slime) setSlimeActive(true);
    setImportError(null);
    if (warnings.length > 0) {
      setImportNotice(`Cargado con ${warnings.length} aviso${warnings.length === 1 ? '' : 's'} (códigos ignorados).`);
    } else {
      setIoDialog(null);
      setImportText('');
      setImportNotice(null);
    }
  }, []);

  const handleImportFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        setImportText(text);
        setImportError(null);
        setImportNotice(null);
      } catch {
        setImportError('No se pudo leer el archivo.');
      }
    },
    []
  );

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

  const closeAllToolMenus = useCallback(() => {
    setTerrainMenuOpen(false);
    setHandMenuOpen(false);
    setEraserMenuOpen(false);
    setObjectMenuOpen(false);
    setEmitterMenuOpen(false);
    setFilterMenuOpen(false);
    setHopperMenuOpen(false);
    setForgeMenuOpen(false);
  }, []);

  const openToolMenu = useCallback(
    (id: ToolMode) => {
      closeAllToolMenus();
      setTool(id);
      if (id === 'terrain') setTerrainMenuOpen(true);
      else if (id === 'hand') setHandMenuOpen(true);
      else if (id === 'eraser') setEraserMenuOpen(true);
      else if (id === 'object') setObjectMenuOpen(true);
      else if (id === 'emitter') setEmitterMenuOpen(true);
      else if (id === 'conveyor') setFilterMenuOpen(true);
      else if (id === 'hopper') setHopperMenuOpen(true);
      else if (id === 'forge') setForgeMenuOpen(true);
    },
    [closeAllToolMenus]
  );

  const handleSelectTool = useCallback(
    (id: ToolMode) => {
      closeAllToolMenus();
      setTool((current) => (current === id ? null : id));
    },
    [closeAllToolMenus]
  );

  const clearToolHoldTimer = useCallback(() => {
    if (toolHoldTimerRef.current !== null) {
      window.clearTimeout(toolHoldTimerRef.current);
      toolHoldTimerRef.current = null;
    }
    toolHoldStartRef.current = null;
  }, []);

  useEffect(() => clearToolHoldTimer, [clearToolHoldTimer]);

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
    if (!filterMenuOpen && !emitterMenuOpen && !hopperMenuOpen && !handMenuOpen && !eraserMenuOpen && !objectMenuOpen && !toolbarMenuOpen && !terrainMenuOpen && !forgeMenuOpen) return;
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
      if (handMenuOpen && handWrapRef.current && !handWrapRef.current.contains(target)) {
        setHandMenuOpen(false);
      }
      if (eraserMenuOpen && eraserWrapRef.current && !eraserWrapRef.current.contains(target)) {
        setEraserMenuOpen(false);
      }
      if (objectMenuOpen && objectWrapRef.current && !objectWrapRef.current.contains(target)) {
        setObjectMenuOpen(false);
      }
      if (forgeMenuOpen && forgeWrapRef.current && !forgeWrapRef.current.contains(target)) {
        setForgeMenuOpen(false);
      }
      if (hopperMenuOpen && hopperWrapRef.current && !hopperWrapRef.current.contains(target)) {
        setHopperMenuOpen(false);
      }
      if (toolbarMenuOpen && toolbarMenuWrapRef.current && !toolbarMenuWrapRef.current.contains(target)) {
        setToolbarMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [filterMenuOpen, emitterMenuOpen, hopperMenuOpen, handMenuOpen, eraserMenuOpen, objectMenuOpen, toolbarMenuOpen, terrainMenuOpen, forgeMenuOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setUndoToken((n) => n + 1);
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === 'Escape') {
        setShowSettings(false);
        setIoDialog(null);
        setToolbarMenuOpen(false);
        setFilterMenuOpen(false);
        setEmitterMenuOpen(false);
        setHopperMenuOpen(false);
        setHandMenuOpen(false);
        setEraserMenuOpen(false);
        setObjectMenuOpen(false);
        setTerrainMenuOpen(false);
        setTool(null);
      } else if (e.key === 'l' || e.key === 'L') {
        setTool('laser');
      } else if (e.key === 't' || e.key === 'T') {
        setTool('terrain');
      } else if (e.key === 'q' || e.key === 'Q') {
        setTool('drill');
      } else if (e.key === 'j' || e.key === 'J') {
        handleSelectTool('object');
      } else if (e.key === 'r' || e.key === 'R') {
        setResetToken((n) => n + 1);
      } else if (e.key === '1') {
        handleSelectTool('sand');
      } else if (e.key === '2') {
        handleSelectTool('wall');
      } else if (e.key === '3') {
        handleSelectTool('conveyor');
      } else if (e.key === '4') {
        handleSelectTool('hopper');
      } else if (e.key === '5') {
        handleSelectTool('compost');
      } else if (e.key === 'z' || e.key === 'Z') {
        handleSelectTool('sieve');
      } else if (e.key === 'n' || e.key === 'N') {
        handleSelectTool('mud');
      } else if (e.key === 'a' || e.key === 'A') {
        handleSelectTool('emitter');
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
      } else if (e.key === 'k' || e.key === 'K') {
        handleSelectTool('rock');
      } else if (e.key === 'u' || e.key === 'U') {
        handleSelectTool('gold');
      } else if (e.key === 'd' || e.key === 'D') {
        handleSelectTool('quartz');
      } else if (e.key === 'f' || e.key === 'F') {
        handleSelectTool('iron');
      } else if (e.key === 'b' || e.key === 'B') {
        handleSelectTool('copper');
      } else if (e.key === 'y' || e.key === 'Y') {
        handleSelectTool('molten_gold');
      } else if (e.key === 'e' || e.key === 'E') {
        handleSelectTool('molten_quartz');
      } else if (e.key === 'v' || e.key === 'V') {
        handleSelectTool('molten_iron');
      } else if (e.key === 'w' || e.key === 'W') {
        handleSelectTool('molten_copper');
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

  const toolById = (id: ToolMode) => TOOL_OPTIONS.find((t) => t.id === id)!;
  const buildTools = BUILD_TOOL_IDS.map(toolById);
  const solidElementTools = SOLID_ELEMENT_IDS.map(toolById);
  const liquidElementTools = LIQUID_ELEMENT_IDS.map(toolById);
  const gasElementTools = GAS_ELEMENT_IDS.map(toolById);
  const utilityTools = UTILITY_TOOL_IDS.map(toolById);
  const toolIconSize = Math.max(14, Math.min(48, Math.round(toolBtnSize * 0.68)));
  const toolLabelSize = Math.max(8, Math.min(12, Math.round(toolBtnSize * 0.25)));
  const toolPopupTriSize = Math.max(6, Math.min(10, Math.round(toolBtnSize * 0.2)));
  const compactBtnClass = showLabels ? 'px-1 flex-col gap-0.5' : '';
  const renderBrushSizeSection = (
    activeSize: number,
    mode: 'default' | 'exact',
    exactInput: string,
    onSelectMode: (next: 'default' | 'exact') => void,
    onExactChange: (raw: string) => void,
    onExactBlur: () => void,
    toolLabel: string,
    defaultSize = DEFAULT_BRUSH_SIZE
  ) => (
    <div className="flex flex-col gap-1" role="radiogroup" aria-label={`Tamaño de ${toolLabel}`}>
      <div className="flex items-baseline justify-between gap-2 px-1 pt-0.5">
        <span className="text-[11px] font-semibold text-[#d5ccbe]">Tamaño</span>
        <span className="text-[10px] font-mono tabular-nums text-[#8d8477]">
          {activeSize} × {activeSize} px
        </span>
      </div>

      <button
        type="button"
        role="radio"
        aria-checked={mode === 'default'}
        onClick={() => onSelectMode('default')}
        className={`min-h-[34px] px-2.5 flex items-center justify-between gap-2 text-xs font-medium border transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
          mode === 'default'
            ? 'bg-[#e5a94c] border-[#e5a94c] text-[#17130d]'
            : 'bg-[#1a1c1f] border-[#2e3238] text-[#c2c7cf] hover:border-[#525861] hover:text-[#f2ece1]'
        }`}
      >
        <span>Default</span>
        <span
          className={`text-[10px] font-mono tabular-nums ${
            mode === 'default' ? 'text-[#17130d]/80' : 'text-[#848a94]'
          }`}
        >
          {defaultSize} px
        </span>
      </button>

      <div
        className={`min-h-[36px] px-2 flex items-center justify-between gap-2 border transition-colors ${
          mode === 'exact'
            ? 'bg-[#e5a94c]/15 border-[#e5a94c] text-[#f5efe4]'
            : 'bg-[#1a1c1f] border-[#2e3238] text-[#c2c7cf] hover:border-[#525861]'
        }`}
      >
        <button
          type="button"
          role="radio"
          aria-checked={mode === 'exact'}
          onClick={() => onSelectMode('exact')}
          className="flex-1 py-1.5 text-left text-xs font-medium whitespace-nowrap focus-visible:outline-none"
        >
          Exacto
        </button>
        <div className="flex items-center bg-[#141311] border border-[#342e27] focus-within:border-[#e5a94c] transition-colors shrink-0">
          <input
            type="number"
            inputMode="numeric"
            min={MIN_TOOL_SIZE}
            max={MAX_TOOL_SIZE}
            step={1}
            value={exactInput}
            onFocus={() => onSelectMode('exact')}
            onChange={(e) => onExactChange(e.target.value)}
            onBlur={onExactBlur}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            aria-label={`${toolLabel}: tamaño exacto en píxeles`}
            className="w-11 h-[26px] px-1 bg-transparent text-right font-mono tabular-nums text-xs text-[#f5efe4] focus:outline-none"
          />
          <span className="pr-1.5 text-[10px] font-mono text-[#7c7366] select-none">px</span>
        </div>
      </div>
    </div>
  );

  const renderToolButton = (item: ToolOption) => {
    const isActive = tool === item.id;
    const isConveyor = item.id === 'conveyor';
    const isHopper = item.id === 'hopper';
    const isEmitter = item.id === 'emitter';
    const isTerrain = item.id === 'terrain';
    const isObject = item.id === 'object';
    const isForge = item.id === 'forge';
    const hasPopup =
      isTerrain || isConveyor || isEmitter || isHopper || item.id === 'hand' || item.id === 'eraser' || isObject || isForge;
    const sizeHint =
      item.id === 'hand'
        ? ` · ${handSize} × ${handSize} px`
        : item.id === 'eraser'
          ? ` · ${eraserSize} × ${eraserSize} px`
          : isObject
            ? ` · ${objectWidth} × ${objectHeight} px`
            : '';
    const popupHint = hasPopup ? ' · doble clic o mantener para opciones' : '';
    const button = (
      <button
        key={item.id}
        type="button"
        aria-label={item.label}
        aria-pressed={isActive}
        aria-expanded={
          isForge
            ? forgeMenuOpen
            : isTerrain
            ? terrainMenuOpen
            : isConveyor
              ? filterMenuOpen
              : isEmitter
                ? emitterMenuOpen
                : isHopper
                  ? hopperMenuOpen
                  : item.id === 'hand'
                    ? handMenuOpen
                    : item.id === 'eraser'
                      ? eraserMenuOpen
                      : isObject
                        ? objectMenuOpen
                        : undefined
        }
        title={
          isActive
            ? `${item.label} (${item.keyHint})${sizeHint} — clic para deseleccionar${popupHint}`
            : `${item.label} (${item.keyHint})${sizeHint} · ${item.description}${popupHint}`
        }
        onPointerDown={(e) => {
          if (!hasPopup) return;
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          clearToolHoldTimer();
          toolHoldStartRef.current = { id: item.id, x: e.clientX, y: e.clientY };
          toolHoldTimerRef.current = window.setTimeout(() => {
            toolHoldTimerRef.current = null;
            toolHoldStartRef.current = null;
            toolLastClickRef.current = null;
            toolSuppressClickRef.current = item.id;
            openToolMenu(item.id);
          }, 400);
        }}
        onPointerMove={(e) => {
          const start = toolHoldStartRef.current;
          if (!start || start.id !== item.id) return;
          if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
            clearToolHoldTimer();
          }
        }}
        onPointerUp={clearToolHoldTimer}
        onPointerCancel={clearToolHoldTimer}
        onPointerLeave={clearToolHoldTimer}
        onContextMenu={(e) => {
          if (hasPopup) e.preventDefault();
        }}
        onClick={() => {
          if (!hasPopup) {
            toolLastClickRef.current = null;
            handleSelectTool(item.id);
            return;
          }
          if (toolSuppressClickRef.current === item.id) {
            toolSuppressClickRef.current = null;
            return;
          }
          const now = performance.now();
          const prev = toolLastClickRef.current;
          if (prev && prev.id === item.id && now - prev.time < 360) {
            toolLastClickRef.current = null;
            openToolMenu(item.id);
            return;
          }
          toolLastClickRef.current = { id: item.id, time: now };
          handleSelectTool(item.id);
        }}
        style={
          showLabels
            ? {
                minWidth: `${Math.max(toolBtnSize, 40)}px`,
                height: `${toolBtnSize + toolLabelSize + 6}px`,
              }
            : {
                width: `${toolBtnSize}px`,
                height: `${toolBtnSize}px`,
              }
        }
        className={`relative select-none ${compactBtnClass} flex items-center justify-center border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
          isActive
            ? isHopper && hopperMode === 'liquid'
              ? 'bg-[#10233f] text-[#f2ece1] border-[#4da3ff]'
              : isHopper && hopperMode === 'gas'
                ? 'bg-[#1a260d] text-[#f2ece1] border-[#9fd62a]'
                : getActiveToolStyle(item.id)
            : 'bg-[#1d1a17] border-[#2d2822] text-[#d5ccbe] hover:border-[#494036] hover:text-[#ffffff]'
        }`}
      >
        <span
          className="shrink-0 flex items-center justify-center"
          style={{ width: `${toolIconSize}px`, height: `${toolIconSize}px` }}
        >
          <ToolIcon
            tool={item.id}
            filterElements={filterElements}
            emitterElement={holeWhite ? emitterElement : null}
            terrainElement={terrainElement}
            hopperMode={hopperMode}
            hopperDirection={hopperDirection}
            eraseTargets={eraseTargets}
            className={`w-full h-full ${isActive ? '' : ELEMENT_ICON_COLOR[item.id] ?? ''}`}
          />
        </span>
        {showLabels && (
          <span
            className="leading-none font-medium whitespace-nowrap"
            style={{ fontSize: `${toolLabelSize}px` }}
          >
            {item.label}
          </span>
        )}
        {hasPopup && (
          <svg
            viewBox="0 0 8 8"
            style={{ width: `${toolPopupTriSize}px`, height: `${toolPopupTriSize}px` }}
            className={`absolute bottom-[2px] right-[2px] pointer-events-none ${
              isActive ? 'opacity-90' : 'opacity-70'
            }`}
            aria-hidden="true"
          >
            <polygon points="8,0 8,8 0,8" fill="currentColor" />
          </svg>
        )}
      </button>
    );

    if (item.id === 'hand') {
      return (
        <div key={item.id} ref={handWrapRef} className="relative">
          {button}
          {handMenuOpen && (
            <ViewportPopup
              anchorRef={handWrapRef}
              role="dialog"
              ariaLabel="Tamaño de mano"
              className="w-[164px] bg-[#151618] border border-[#4a4f57] p-1.5 shadow-[0_14px_30px_rgba(0,0,0,0.65)] flex flex-col gap-1"
            >
              {renderBrushSizeSection(
                handSize,
                handSizeMode,
                handExactInput,
                setHandSizeMode,
                handleHandExactChange,
                handleHandExactBlur,
                'Mano',
                DEFAULT_HAND_SIZE
              )}
            </ViewportPopup>
          )}
        </div>
      );
    }

    if (item.id === 'object') {
      return (
        <div key={item.id} ref={objectWrapRef} className="relative">
          {button}
          {objectMenuOpen && (
            <ViewportPopup
              anchorRef={objectWrapRef}
              role="dialog"
              ariaLabel="Tamaño de objeto"
              className="w-[184px] bg-[#151618] border border-[#4a4f57] p-2 shadow-[0_14px_30px_rgba(0,0,0,0.65)] flex flex-col gap-2"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#d5ccbe]">Objeto (px)</span>
                <span className="text-[10px] font-mono tabular-nums text-[#8d8477]">
                  {objectWidth} × {objectHeight}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-1 text-[10px] text-[#a59c8f]">
                  <span>Ancho</span>
                  <div className="flex items-center bg-[#141311] border border-[#342e27] focus-within:border-[#e5a94c] transition-colors">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={MIN_OBJECT_SIZE}
                      max={MAX_OBJECT_SIZE}
                      step={1}
                      value={objectWidthInput}
                      onChange={(e) => handleObjectWidthChange(e.target.value)}
                      onBlur={handleObjectWidthBlur}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                      aria-label="Ancho del objeto en píxeles"
                      className="w-full h-[28px] px-1.5 bg-transparent text-right font-mono tabular-nums text-xs text-[#f5efe4] focus:outline-none"
                    />
                    <span className="pr-1.5 text-[10px] font-mono text-[#7c7366] select-none">px</span>
                  </div>
                </label>

                <label className="flex flex-col gap-1 text-[10px] text-[#a59c8f]">
                  <span>Alto</span>
                  <div className="flex items-center bg-[#141311] border border-[#342e27] focus-within:border-[#e5a94c] transition-colors">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={MIN_OBJECT_SIZE}
                      max={MAX_OBJECT_SIZE}
                      step={1}
                      value={objectHeightInput}
                      onChange={(e) => handleObjectHeightChange(e.target.value)}
                      onBlur={handleObjectHeightBlur}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                      aria-label="Alto del objeto en píxeles"
                      className="w-full h-[28px] px-1.5 bg-transparent text-right font-mono tabular-nums text-xs text-[#f5efe4] focus:outline-none"
                    />
                    <span className="pr-1.5 text-[10px] font-mono text-[#7c7366] select-none">px</span>
                  </div>
                </label>
              </div>
            </ViewportPopup>
          )}
        </div>
      );
    }

    if (item.id === 'eraser') {
      return (
        <div key={item.id} ref={eraserWrapRef} className="relative">
          {button}
          {eraserMenuOpen && (
            <ViewportPopup
              anchorRef={eraserWrapRef}
              role="dialog"
              ariaLabel="Opciones de goma"
              className="w-[164px] bg-[#151618] border border-[#4a4f57] p-1.5 shadow-[0_14px_30px_rgba(0,0,0,0.65)] flex flex-col gap-1.5"
            >
              <div className="flex flex-col gap-1" role="group" aria-label="Qué borra la goma">
                {ERASE_OPTIONS.map((opt) => {
                  const checked = eraseTargets.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => handleToggleEraseTarget(opt.id)}
                      className={`min-h-[34px] px-2.5 flex items-center justify-between gap-2 text-xs font-medium border transition-colors whitespace-nowrap ${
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

              <div className="border-t border-[#2a2d33] pt-1">
                {renderBrushSizeSection(
                  eraserSize,
                  eraserSizeMode,
                  eraserExactInput,
                  setEraserSizeMode,
                  handleEraserExactChange,
                  handleEraserExactBlur,
                  'Goma'
                )}
              </div>
            </ViewportPopup>
          )}
        </div>
      );
    }

    if (isForge) {
      const choice = (checked: boolean) =>
        `min-h-[34px] px-2.5 text-xs font-medium border whitespace-nowrap ${
          checked ? 'bg-[#2a2d32] border-[#e5a94c] text-[#f2ece1]' : 'bg-[#1a1c1f] border-[#2e3238] text-[#c2c7cf]'
        }`;
      return (
        <div key={item.id} ref={forgeWrapRef} className="relative">
          {button}
          {forgeMenuOpen && (
            <ViewportPopup
              anchorRef={forgeWrapRef}
              role="group"
              ariaLabel="Receta de la forja"
              className="min-w-[156px] bg-[#151618] border border-[#4a4f57] p-1.5 shadow-[0_14px_30px_rgba(0,0,0,0.65)] flex flex-col gap-1"
            >
              <span className="text-[10px] text-[#8d8477]">Forma</span>
              <div className="grid grid-cols-2 gap-1">
                {(Object.keys(FORGE_SHAPES) as ForgeShape[]).map((id) => (
                  <button key={id} type="button" aria-pressed={forgeShape === id} onClick={() => setForgeShape(id)} className={choice(forgeShape === id)}>
                    {FORGE_SHAPES[id].label}
                  </button>
                ))}
              </div>
              <span className="text-[10px] text-[#8d8477]">Material</span>
              <div className="grid grid-cols-2 gap-1">
                {([['gold', 'Oro'], ['copper', 'Cobre'], ['iron', 'Hierro'], ['quartz', 'Cuarzo']] as [ForgeMetal, string][]).map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={forgeMetal === id} onClick={() => setForgeMetal(id)} className={choice(forgeMetal === id)}>
                    {label}
                  </button>
                ))}
              </div>
            </ViewportPopup>
          )}
        </div>
      );
    }

    if (isHopper) {
      return (
        <div key={item.id} ref={hopperWrapRef} className="relative">
          {button}
          {hopperMenuOpen && (
            <ViewportPopup
              anchorRef={hopperWrapRef}
              role="radiogroup"
              ariaLabel="Qué mueve la tolva"
              className="min-w-[144px] bg-[#151618] border border-[#4a4f57] p-1.5 shadow-[0_14px_30px_rgba(0,0,0,0.65)] flex flex-col gap-1"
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
            </ViewportPopup>
          )}
        </div>
      );
    }

    if (isConveyor || isEmitter || isTerrain) {
      const isOpen = isConveyor ? filterMenuOpen : isTerrain ? terrainMenuOpen : emitterMenuOpen;
      const activeTab = isConveyor ? filterMenuTab : isTerrain ? terrainMenuTab : emitterMenuTab;
      const setActiveTab = isConveyor ? setFilterMenuTab : isTerrain ? setTerrainMenuTab : setEmitterMenuTab;
      const selectedIds: FilterElement[] = isConveyor
        ? filterElements
        : [isTerrain ? terrainElement : emitterElement];
      const selectedOptions = selectedIds
        .map((id) => FILTER_OPTIONS.find((o) => o.id === id))
        .filter((o): o is (typeof FILTER_OPTIONS)[number] => Boolean(o));
      const availableOptions = FILTER_OPTIONS.filter(
        (opt) => getFilterCategory(opt.id) === activeTab && !selectedIds.includes(opt.id)
      );

      const wrapRef = isConveyor ? filterWrapRef : isTerrain ? terrainWrapRef : emitterWrapRef;

      return (
        <div key={item.id} ref={wrapRef} className="relative">
          {button}
          {isOpen && (
            <ViewportPopup
              anchorRef={wrapRef}
              role={isConveyor || isEmitter ? 'group' : 'radiogroup'}
              ariaLabel={isConveyor ? 'Elementos a filtrar' : isTerrain ? 'Elemento del terreno' : 'Tipo de agujero'}
              className="min-w-[176px] w-[196px] bg-[#151618] border border-[#4a4f57] p-1.5 shadow-[0_14px_30px_rgba(0,0,0,0.65)] flex flex-col gap-1"
            >
              {isConveyor && (
                <div className="px-1.5 py-0.5 text-[11px] font-semibold text-[#9e9486] select-none">
                  Filtrar:
                </div>
              )}

              {isEmitter &&
                [false, true].map((white) => (
                  <label
                    key={String(white)}
                    className="min-h-[34px] px-2.5 flex items-center gap-2 text-xs font-medium border border-[#2e3238] bg-[#1a1c1f] text-[#f2ece1] cursor-pointer select-none shrink-0"
                  >
                    <input
                      type="checkbox"
                      checked={holeWhite === white}
                      onChange={() => {
                        setHoleWhite(white);
                        if (!white) setEmitterMenuOpen(false);
                      }}
                      className="accent-[#e5a94c]"
                    />
                    {white ? 'Agujero blanco' : 'Agujero negro'}
                  </label>
                ))}

              {(!isEmitter || holeWhite) && (
              <>
              {/* Elementos seleccionados siempre visibles arriba de las pestañas */}
              {selectedOptions.length > 0 && (
                <div className="flex flex-col gap-1 pb-1.5 mb-0.5 border-b border-[#2a2d33] shrink-0">
                  {selectedOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role={isConveyor ? 'checkbox' : 'radio'}
                      aria-checked={true}
                      title={isConveyor ? `Quitar ${opt.label}` : opt.label}
                      onClick={() => {
                        if (isConveyor) {
                          handleChooseFilterElement(opt.id);
                        } else if (isTerrain) {
                          setTerrainMenuOpen(false);
                        } else {
                          setEmitterMenuOpen(false);
                        }
                      }}
                      className={`min-h-[34px] px-2.5 flex items-center justify-between gap-2 text-xs font-medium border transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                        isConveyor
                          ? 'bg-[#2a2d32] border-[#9aa0aa] text-[#f2ece1] hover:border-[#e57a7a] hover:bg-[#322626]'
                          : 'bg-[#2a2d32] border-[#9aa0aa] text-[#f2ece1]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-3 h-3 shrink-0 border border-black/30"
                          style={{ backgroundColor: opt.color }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{opt.label}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {isTerrain && (
                          <span className="text-[10px] text-[#a89e8f]">
                            {TERRAIN_LIFE[filterElementLife[opt.id]]} s
                          </span>
                        )}
                        {isConveyor ? (
                          <X className="w-3.5 h-3.5 text-[#c0c6d0]" strokeWidth={2.5} aria-hidden="true" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-[#c0c6d0]" strokeWidth={2.5} aria-hidden="true" />
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Pestañas Solid / Liq / Gas */}
              <div className="grid grid-cols-3 gap-1 shrink-0" role="tablist" aria-label="Categoría de elemento">
                {FILTER_TABS.map((tab) => {
                  const tabActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={tabActive}
                      onClick={() => setActiveTab(tab.id)}
                      className={`h-7 px-1.5 text-[11px] font-semibold border transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                        tabActive
                          ? 'bg-[#2e3238] border-[#e5a94c] text-[#f2ece1]'
                          : 'bg-[#1a1c1f] border-[#2e3238] text-[#9e9486] hover:border-[#525861] hover:text-[#d8d0c4]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Opciones restantes de la pestaña activa */}
              <div className="flex flex-col gap-1 pt-0.5 shrink-0">
                {availableOptions.length === 0 ? (
                  <div className="px-2 py-2 text-[11px] text-center text-[#7d766b] select-none">
                    Todos seleccionados
                  </div>
                ) : (
                  availableOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role={isConveyor ? 'checkbox' : 'radio'}
                      aria-checked={false}
                      onClick={() =>
                        (isConveyor
                          ? handleChooseFilterElement
                          : isTerrain
                            ? handleChooseTerrainElement
                            : handleChooseEmitterElement)(opt.id)
                      }
                      className="min-h-[34px] px-2.5 flex items-center justify-between gap-2 text-xs font-medium border transition-colors whitespace-nowrap bg-[#1a1c1f] border-[#2e3238] text-[#c2c7cf] hover:border-[#525861] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-3 h-3 shrink-0 border border-black/30"
                          style={{ backgroundColor: opt.color }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{opt.label}</span>
                      </span>
                      {isTerrain && (
                        <span className="ml-auto text-[10px] text-[#8f877b] shrink-0">
                          {TERRAIN_LIFE[filterElementLife[opt.id]]} s
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>
              </>
              )}
            </ViewportPopup>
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
    stats.rockCount === 0 &&
    stats.goldCount === 0 &&
    stats.quartzCount === 0 &&
    stats.ironCount === 0 &&
    stats.copperCount === 0 &&
    stats.compostCount === 0 &&
    stats.mudCount === 0 &&
    stats.moltenGoldCount === 0 &&
    stats.moltenQuartzCount === 0 &&
    stats.moltenIronCount === 0 &&
    stats.moltenCopperCount === 0 &&
    stats.acidCount === 0 &&
    stats.gasCount === 0 &&
    stats.wallCount === 0 &&
    stats.terrainCount === 0 &&
    stats.laserCount === 0 &&
    stats.conveyorCount === 0 &&
    stats.hopperCount === 0 &&
    stats.filterCount === 0 &&
    stats.holeCount === 0 &&
    stats.portalCount === 0;

  const row1Build = (
    <div key="row-build" className="flex items-center justify-start gap-[1px] shrink-0" role="group" aria-label="Fila 1: Construcción">
      {buildTools.map(renderToolButton)}
    </div>
  );

  const row2Tools = (
    <div key="row-tools" className="flex items-center justify-start gap-[1px] shrink-0" role="group" aria-label="Fila 2: Herramientas">
      {utilityTools.map(renderToolButton)}
    </div>
  );

  const row3Solids = (
    <div key="row-solids" className="flex items-center justify-start gap-[1px] shrink-0" role="group" aria-label="Fila 3: Elementos sólidos">
      {solidElementTools.map(renderToolButton)}
    </div>
  );

  const row4LiquidsAndGases = (
    <div key="row-liquids-gases" className="flex items-center justify-start gap-[1px] shrink-0" role="group" aria-label="Fila 4: Elementos líquidos y gases">
      {liquidElementTools.map(renderToolButton)}
      <span aria-hidden="true" className={`${showLabels ? 'h-7' : 'h-5'} w-px bg-[#38312a] mx-[1px] shrink-0`} />
      {gasElementTools.map(renderToolButton)}
    </div>
  );

  const allToolbarRows = [row1Build, row2Tools, row3Solids, row4LiquidsAndGases];
  const visibleToolbarRows =
    toolbarMode === '1'
      ? [allToolbarRows[toolbarRowIndex % 4]]
      : toolbarMode === '2'
        ? toolbarRowIndex % 2 === 0
          ? [row1Build, row2Tools]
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

                  <div
                    className="flex items-center gap-1.5 text-xs font-mono tabular-nums"
                    role="group"
                    aria-label="Tamaño del escenario"
                    onBlur={handleGridSizeBlur}
                  >
                    <label className="flex items-center bg-[#141311] border border-[#302b25] focus-within:border-[#e5a94c] transition-colors">
                      <span className="pl-2 pr-1 text-[11px] text-[#8d8477] select-none">X</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={MIN_GRID_SIZE}
                        max={MAX_GRID_SIZE}
                        step={1}
                        value={widthInput}
                        onFocus={() => setEditingGridSize(true)}
                        onChange={(e) => handleWidthInputChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleApplyGridSize();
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
                        onFocus={() => setEditingGridSize(true)}
                        onChange={(e) => handleHeightInputChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleApplyGridSize();
                        }}
                        aria-label="Alto del escenario en píxeles"
                        className="w-12 h-[30px] pr-1.5 bg-transparent text-right text-xs text-[#f5efe4] focus:outline-none"
                      />
                    </label>

                    {(editingGridSize ||
                      widthInput !== String(gridWidth) ||
                      heightInput !== String(gridHeight)) && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={handleApplyGridSize}
                        aria-label="Aplicar tamaño del escenario"
                        className="h-[30px] px-2 bg-[#e5a94c] border border-[#e5a94c] text-[#17130d] text-[11px] font-semibold hover:brightness-105 transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
                      >
                        OK
                      </button>
                    )}
                  </div>
                </div>

                {/* Nivel 3: Barra información y Luz de terreno */}
                <div className="flex flex-col gap-2 pt-1.5 border-t border-[#2d2822]">
                  <label className="flex items-center gap-2 text-xs text-[#d5ccbe] cursor-pointer select-none hover:text-[#f5efe4]">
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

                  <button
                    type="button"
                    role="switch"
                    aria-checked={terrainLighting}
                    onClick={() => setTerrainLighting((v) => !v)}
                    className="flex items-center justify-between gap-3 text-xs text-[#d5ccbe] cursor-pointer select-none hover:text-[#f5efe4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
                  >
                    <span>Luz de terreno</span>
                    <span
                      aria-hidden="true"
                      className={`relative w-8 h-4 border transition-colors shrink-0 ${
                        terrainLighting
                          ? 'bg-[#e5a94c] border-[#e5a94c]'
                          : 'bg-[#141311] border-[#3a342d]'
                      }`}
                    >
                      <span
                        className={`block absolute left-0 top-0.5 w-2.5 h-2.5 transition-transform ${
                          terrainLighting
                            ? 'translate-x-[18px] bg-[#17130d]'
                            : 'translate-x-0.5 bg-[#8d8477]'
                        }`}
                      />
                    </span>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={slimeActive}
                    onClick={() => setSlimeActive((v) => !v)}
                    className="flex items-center justify-between gap-3 text-xs text-[#d5ccbe] cursor-pointer select-none hover:text-[#f5efe4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
                  >
                    <span>Personaje slime</span>
                    <span
                      aria-hidden="true"
                      className={`relative w-8 h-4 border transition-colors shrink-0 ${
                        slimeActive
                          ? 'bg-[#3898f8] border-[#3898f8]'
                          : 'bg-[#141311] border-[#3a342d]'
                      }`}
                    >
                      <span
                        className={`block absolute left-0 top-0.5 w-2.5 h-2.5 transition-transform ${
                          slimeActive
                            ? 'translate-x-[18px] bg-[#0d1f36]'
                            : 'translate-x-0.5 bg-[#8d8477]'
                        }`}
                      />
                    </span>
                  </button>
                </div>

                {/* Nivel 4: Importar / Exportar */}
                <div className="flex items-center gap-1.5 pt-1.5 border-t border-[#2d2822] text-xs font-mono" role="group" aria-label="Niveles y partidas">
                  <button
                    type="button"
                    onClick={openImportDialog}
                    className="flex-1 h-[30px] px-2 flex items-center justify-center gap-1.5 bg-[#141311] border border-[#302b25] text-[#f5efe4] hover:border-[#e5a94c] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
                  >
                    <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Importar</span>
                  </button>
                  <button
                    type="button"
                    onClick={openExportDialog}
                    className="flex-1 h-[30px] px-2 flex items-center justify-center gap-1.5 bg-[#141311] border border-[#302b25] text-[#f5efe4] hover:border-[#e5a94c] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c]"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Exportar</span>
                  </button>
                </div>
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
                ['Roca', stats.rockCount, '#c08754'],
                ['Oro', stats.goldCount, '#f0c438'],
                ['Cuarzo', stats.quartzCount, '#e8e0f4'],
                ['Hierro', stats.ironCount, '#98a2b0'],
                ['Cobre', stats.copperCount, '#d97f45'],
                ['Compost', stats.compostCount, '#6fae60'],
                ['Lodo', stats.mudCount, '#b0825a'],
                ['Oro Liq', stats.moltenGoldCount, '#ffd640'],
                ['Cuarzo Liq', stats.moltenQuartzCount, '#f4b8cc'],
                ['Hierro Liq', stats.moltenIronCount, '#c86234'],
                ['Cobre Liq', stats.moltenCopperCount, '#ffc280'],
                ['Ácido', stats.acidCount, '#c4ee3a'],
                ['Gas', stats.gasCount, '#9fd62a'],
                ['Muros', stats.wallCount, '#c8c0b4'],
                ['Terreno', stats.terrainCount, '#c49c52'],
                ['Láser', stats.laserCount, '#ef6a6a'],
                ['Cintas', stats.conveyorCount, '#e58b8b'],
                ['Tolvas', stats.hopperCount, '#b5bcc6'],
                ['Filtros', stats.filterCount, '#c0c6d0'],
                ['Agujeros', stats.holeCount, '#f2f2f0'],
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

          {/* Right-aligned undo + toolbar display mode controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoCount === 0}
              aria-label={undoCount > 0 ? `Deshacer último muro (${undoCount})` : 'Nada que deshacer'}
              title={
                undoCount > 0
                  ? `Deshacer muro (Ctrl+Z) · ${undoCount} en historial`
                  : 'Deshacer muro (nada en historial)'
              }
              className={`w-[30px] h-[30px] flex items-center justify-center border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5a94c] ${
                undoCount > 0
                  ? 'bg-[#181614] border-[#302b25] text-[#cfc6b8] hover:border-[#e5a94c] hover:text-[#f5efe4]'
                  : 'bg-[#181614]/60 border-[#26221d] text-[#5c544a] cursor-not-allowed'
              }`}
            >
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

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

                  <div className="my-0.5 border-t border-[#2a2d33]" aria-hidden="true" />

                  <div className="min-h-[34px] px-2 flex items-center justify-between gap-2 text-xs text-[#d5ccbe]">
                    <label htmlFor="toolbar-btn-size" className="whitespace-nowrap select-none">
                      Botones
                    </label>
                    <div className="flex items-center bg-[#141311] border border-[#342e27] focus-within:border-[#e5a94c] transition-colors shrink-0">
                      <input
                        id="toolbar-btn-size"
                        type="number"
                        inputMode="numeric"
                        min={MIN_TOOL_BTN_SIZE}
                        max={MAX_TOOL_BTN_SIZE}
                        step={1}
                        value={toolBtnSizeInput}
                        onChange={(e) => handleToolBtnSizeChange(e.target.value)}
                        onBlur={handleToolBtnSizeBlur}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                        aria-label="Tamaño de los botones de la barra de herramientas en píxeles"
                        className="w-11 h-[26px] px-1 bg-transparent text-right font-mono tabular-nums text-xs text-[#f5efe4] focus:outline-none"
                      />
                      <span className="pr-1.5 text-[10px] font-mono text-[#7c7366] select-none">px</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main workspace: 4-row toolbar + centered X/Y canvas */}
      <main className="flex-1 min-h-0 w-full flex flex-col items-center px-3 pb-3 gap-2.5">
        {/* Toolbar always anchored to the left so row switcher stays fixed */}
        <div
          role="toolbar"
          aria-label="Barra de herramientas"
          className="relative z-20 self-start shrink-0 flex items-stretch justify-start gap-1 bg-[#181614] border border-[#2f2a24] p-1 max-w-full"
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
            className={`flex-1 min-w-0 overflow-x-auto touch-pan-x [scrollbar-width:thin] [scrollbar-color:#443d35_transparent] ${
              horizontalToolbar
                ? 'flex flex-row flex-wrap items-start gap-x-2 gap-y-[1px]'
                : 'flex flex-col items-start gap-[1px]'
            }`}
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
              emitterElement={holeWhite ? emitterElement : null}
              terrainElement={terrainElement}
              filterElements={filterElements}
              forgeShape={forgeShape}
              forgeMetal={forgeMetal}
              hopperMode={hopperMode}
              handSize={handSize}
              eraserSize={eraserSize}
              objectWidth={objectWidth}
              objectHeight={objectHeight}
              paused={paused}
              gravityAngle={gravityAngle}
              showInfoBar={showInfoBar}
              terrainLighting={terrainLighting}
              slimeActive={slimeActive}
              resetToken={resetToken}
              stepToken={stepToken}
              zoomResetToken={zoomResetToken}
              undoToken={undoToken}
              onZoomChange={setZoom}
              onHopperDirection={setHopperDirection}
              eraseTargets={eraseTargets}
              onStats={setStats}
              onHoverInfo={setHoverInfo}
              onFirstInteract={handleFirstInteract}
              onUndoCountChange={setUndoCount}
              ioRef={canvasIoRef}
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
                Roca: stats.rockCount,
                Oro: stats.goldCount,
                Cuarzo: stats.quartzCount,
                Hierro: stats.ironCount,
                Cobre: stats.copperCount,
                Compost: stats.compostCount,
                Lodo: stats.mudCount,
                Tamiz: stats.hopperCount,
                'Oro Liq': stats.moltenGoldCount,
                'Cuarzo Liq': stats.moltenQuartzCount,
                'Hierro Liq': stats.moltenIronCount,
                'Cobre Liq': stats.moltenCopperCount,
                Ácido: stats.acidCount,
                Gas: stats.gasCount,
                Muro: stats.wallCount,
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
      {ioDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIoDialog(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={ioDialog === 'export' ? 'Exportar nivel o partida' : 'Importar nivel o partida'}
            className="w-full max-w-[440px] bg-[#181614] border border-[#3a342d] shadow-[0_22px_50px_rgba(0,0,0,0.75)] p-3 flex flex-col gap-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#f5efe4]">
                {ioDialog === 'export' ? 'Exportar' : 'Importar'}
              </h2>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setIoDialog(null)}
                className="w-7 h-7 flex items-center justify-center border border-[#302b25] bg-[#141311] text-[#9e9486] hover:border-[#e5a94c] hover:text-[#f5efe4] transition-colors"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {ioDialog === 'export' ? (
              <>
                <textarea
                  readOnly
                  value={exportText}
                  rows={5}
                  aria-label="Código exportado"
                  className="w-full p-2 bg-[#11100e] border border-[#2f2a24] font-mono text-[11px] text-[#e8e0d2] break-all resize-none focus:outline-none focus:border-[#e5a94c]"
                />

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono tabular-nums text-[#8d8477]">
                    {exportText.length} bytes
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCopyExport}
                      className="h-[32px] px-2.5 flex items-center gap-1.5 bg-[#141311] border border-[#302b25] text-xs text-[#f5efe4] hover:border-[#e5a94c] transition-colors"
                    >
                      {exportCopied ? (
                        <Check className="w-3.5 h-3.5 text-[#e5a94c]" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{exportCopied ? 'Copiado' : 'Copiar'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadExport}
                      className="h-[32px] px-3 flex items-center gap-1.5 bg-[#e5a94c] border border-[#e5a94c] text-xs font-medium text-[#17130d] hover:brightness-105 transition"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Descargar .txt</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,text/plain"
                  onChange={handleImportFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-[34px] px-3 flex items-center justify-center gap-1.5 bg-[#141311] border border-[#302b25] text-xs text-[#f5efe4] hover:border-[#e5a94c] transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Elegir archivo .txt</span>
                </button>

                <textarea
                  value={importText}
                  onChange={(e) => {
                    setImportText(e.target.value);
                    setImportError(null);
                    setImportNotice(null);
                  }}
                  rows={5}
                  placeholder="O pega aquí el código (ej. v1.32x32;...)"
                  aria-label="Código para importar"
                  className="w-full p-2 bg-[#11100e] border border-[#2f2a24] font-mono text-[11px] text-[#e8e0d2] placeholder:text-[#665e53] resize-none focus:outline-none focus:border-[#e5a94c]"
                />

                {importError && (
                  <p className="text-[11px] text-[#ef6b6b]">{importError}</p>
                )}
                {importNotice && (
                  <p className="text-[11px] text-[#e5a94c]">{importNotice}</p>
                )}

                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIoDialog(null)}
                    className="h-[32px] px-3 bg-[#141311] border border-[#302b25] text-xs text-[#c2c7cf] hover:border-[#525861] transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => applyImportText(importText)}
                    className="h-[32px] px-3 flex items-center gap-1.5 bg-[#e5a94c] border border-[#e5a94c] text-xs font-medium text-[#17130d] hover:brightness-105 transition"
                  >
                    <span>Cargar</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
