import { useState } from 'react';
import { Pickaxe, X } from 'lucide-react';
import { DEFAULT_GRID_HEIGHT, DEFAULT_GRID_WIDTH, MAX_GRID_SIZE, TILE_SIZE, type Biome } from './types';
import type { LevelData } from './levelCodec';
import { generateMine } from './generator';
import { BIOMAS } from './rules';

const MIN_MINE_SIZE = 80;
// En pantallas táctiles la mina se limita al tamaño predeterminado
const MAX_MINE_SIZE = window.matchMedia('(pointer: coarse)').matches ? DEFAULT_GRID_WIDTH : MAX_GRID_SIZE;
const FIELD = 'h-[26px] w-full px-1.5 bg-[#121110] border border-[#2b2620] text-xs text-[#f5efe4] focus:outline-none focus:border-[#e5a94c]';

export function MineGenerator({ onGenerate }: { onGenerate: (data: LevelData) => void }) {
  const [open, setOpen] = useState(false);
  const [biome, setBiome] = useState<Biome>('arena');
  const [level, setLevel] = useState(1);
  const [width, setWidth] = useState(String(DEFAULT_GRID_WIDTH));
  const [height, setHeight] = useState(String(DEFAULT_GRID_HEIGHT));
  const [seed, setSeed] = useState('');
  const [report, setReport] = useState('');
  const [first, last] = BIOMAS[biome].niveles;

  const size = (raw: string, fallback: number) => {
    const n = Number(raw) || fallback;
    return Math.round(Math.max(MIN_MINE_SIZE, Math.min(MAX_MINE_SIZE, n)) / TILE_SIZE) * TILE_SIZE;
  };

  const generate = () => {
    const used = seed.trim() === '' ? Math.floor(Math.random() * 1e6) : Number(seed) || 0;
    const w = size(width, DEFAULT_GRID_WIDTH);
    const h = size(height, DEFAULT_GRID_HEIGHT);
    setWidth(String(w));
    setHeight(String(h));
    const mine = generateMine({ biome, level, width: w, height: h, seed: used });
    onGenerate(mine.data);
    setReport(`Semilla ${used} · ${mine.report}`);
  };

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Generar mina"
        title="Generar mina"
        className={`w-[30px] h-[30px] flex items-center justify-center border transition-colors ${
          open ? 'bg-[#e5a94c] border-[#e5a94c] text-[#17130d]' : 'bg-[#181614] border-[#302b25] text-[#cfc6b8] hover:border-[#e5a94c]'
        }`}
      >
        <Pickaxe className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-50 w-60 p-2 flex flex-col gap-2 bg-[#181614] border border-[#2f2a24] text-xs text-[#cfc6b8]">
          <div className="flex justify-between items-center">
            <span>Generar mina</span>
            <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <label>
            Bioma
            <select
              className={FIELD}
              value={biome}
              onChange={(e) => {
                const next = e.target.value as Biome;
                setBiome(next);
                setLevel(BIOMAS[next].niveles[0]);
              }}
            >
              {Object.entries(BIOMAS).map(([id, b]) => (
                <option key={id} value={id}>{b.nombre} ({b.niveles[0]}–{b.niveles[1]})</option>
              ))}
            </select>
          </label>
          <label>
            Nivel
            <select className={FIELD} value={level} onChange={(e) => setLevel(Number(e.target.value))}>
              {Array.from({ length: last - first + 1 }, (_, i) => first + i).map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            <label>
              Ancho (px)
              <input className={FIELD} inputMode="numeric" value={width} onChange={(e) => setWidth(e.target.value)} />
            </label>
            <label>
              Alto (px)
              <input className={FIELD} inputMode="numeric" value={height} onChange={(e) => setHeight(e.target.value)} />
            </label>
          </div>
          <label>
            Semilla (vacía = aleatoria)
            <input className={FIELD} inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value)} />
          </label>
          <button type="button" onClick={generate} className="h-[28px] bg-[#e5a94c] text-[#17130d] font-semibold">
            Generar (reemplaza el mundo)
          </button>
          {report && <p className="text-[10px] font-mono text-[#7c7366]">{report}</p>}
        </div>
      )}
    </div>
  );
}
