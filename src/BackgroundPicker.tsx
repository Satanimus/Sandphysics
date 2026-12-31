import { useEffect, useRef, useState } from 'react';

export type RGB = [number, number, number];

interface BackgroundPickerProps {
  value: RGB;
  onChange: (value: RGB) => void;
  /** Activado: color liso en vez del fondo de caverna */
  flat: boolean;
  onFlatChange: (flat: boolean) => void;
}

const toHex = (c: RGB) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v) || 0));

export function BackgroundPicker({ value, onChange, flat, onFlatChange }: BackgroundPickerProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  // Último color elegido: conserva el tono al bajar el brillo hasta 0
  const baseRef = useRef<RGB>(value);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const choose = (next: RGB) => {
    baseRef.current = next;
    onChange(next);
  };

  const setBrightness = (level: number) => {
    const base = baseRef.current;
    const max = Math.max(...base);
    onChange(max === 0 ? [level, level, level] : (base.map((v) => clamp((v * level) / max)) as RGB));
  };

  return (
    <div ref={wrapRef} className="relative flex items-center gap-1.5 text-xs font-mono">
      <input
        type="checkbox"
        checked={flat}
        onChange={(e) => onFlatChange(e.target.checked)}
        aria-label="Usar color de fondo liso"
        title="Usar color de fondo liso"
        className="w-3.5 h-3.5 accent-[#e5a94c] cursor-pointer"
      />
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="h-[30px] px-2 flex items-center gap-1.5 bg-[#181614] border border-[#302b25] hover:border-[#e5a94c] text-[#f5efe4] transition-colors"
      >
        <span className="w-3.5 h-3.5 border border-[#8d8477]" style={{ backgroundColor: toHex(value) }} />
        Fondo
      </button>

      {open && (
        <div className="absolute z-30 top-full left-0 mt-1 w-48 p-2 flex flex-col gap-2 bg-[#181614] border border-[#3a342d] shadow-lg">
          <div className="flex gap-1">
            {(['R', 'G', 'B'] as const).map((channel, k) => (
              <label key={channel} className="flex-1 flex flex-col items-center text-[10px] text-[#8d8477]">
                {channel}
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={255}
                  value={value[k]}
                  onChange={(e) => {
                    const next: RGB = [...value];
                    next[k] = clamp(Number(e.target.value));
                    choose(next);
                  }}
                  className="w-full bg-[#121110] border border-[#2f2a24] py-0.5 text-center text-xs text-[#f2ece1]"
                />
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2 text-[10px] text-[#8d8477]">
            Brillo
            <input
              type="range"
              min={0}
              max={255}
              value={Math.max(...value)}
              onChange={(e) => setBrightness(Number(e.target.value))}
              className="sand-range flex-1 min-w-0"
            />
          </label>
          <input
            type="color"
            aria-label="Elegir color de fondo"
            value={toHex(value)}
            onChange={(e) => {
              const n = parseInt(e.target.value.slice(1), 16);
              choose([n >> 16, (n >> 8) & 255, n & 255]);
            }}
            className="w-full h-6 cursor-pointer bg-transparent"
          />
        </div>
      )}
    </div>
  );
}
