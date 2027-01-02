import type { FilterElement } from './types';

export interface PixelSprite {
  art: readonly string[];
  palette: Record<string, string>;
}

// Gota estándar 15×15 (misma escala de píxel que los lingotes 15×9).
// 'O' = contorno exterior superior/lateral, 'K' = contorno inferior
// (separado para que la obsidiana líquida mantenga un borde visible en UI oscura).
const DROP_ART: readonly string[] = [
  '.......O.......',
  '......OTO......',
  '.....OTTMO.....',
  '....OHTMMMO....',
  '...OHTMMMMSO...',
  '...OHWMMMMSO...',
  '..OHWMMMMMMSO..',
  '..OHWMMMMMMSO..',
  '..OHMMMMMMSSO..',
  '..OMHMMMMMSSO..',
  '..OMHTMMMMSSO..',
  '...OMTMMMDSO...',
  '....ODDDDDO....',
  '.....KKKKK.....',
  '...............',
];

const DROP_OIL_ART: readonly string[] = [
  '.......O.......',
  '......OTO......',
  '.....OTTMO.....',
  '....OHTMMMO....',
  '...OHTMMGMSO...',
  '...OHWMMGGSO...',
  '..OHWMMMMGSSO..',
  '..OHWMMMMMSSO..',
  '..OHMMMMMMGSO..',
  '..OMHMMMMMGSO..',
  '..OMHTMMGGSSO..',
  '...OMTMMMDDO...',
  '....ODDDDDO....',
  '.....KKKKK.....',
  '...............',
];

const DROP_ACID_ART: readonly string[] = [
  '.......O.......',
  '......OTO......',
  '.....OTWMO.....',
  '....OHTMMMO....',
  '...OHTMMWMSO...',
  '...OHWMMMMSO...',
  '..OHWMMMMMMSO..',
  '..OHMMWMMWMSO..',
  '..OHMMMMMMSSO..',
  '..OMHMWMMMSSO..',
  '..OMHTMMMMSSO..',
  '...OMTMMMDSO...',
  '....ODDDDDO....',
  '.....KKKKK.....',
  '...............',
];

const DROP_MUD_ART: readonly string[] = [
  '.......O.......',
  '......OTO......',
  '.....OTMMO.....',
  '....OHTSMMO....',
  '...OHTMMMMSO...',
  '...OHWMMDSMO...',
  '..OHWMMMMMMSO..',
  '..OHMDSMMSMSO..',
  '..OMMMMMSMSMO..',
  '..OMHMMMMMSSO..',
  '..OMHTMMMDSSO..',
  '...OMDMMMDDO...',
  '....ODDDDDO....',
  '.....KKKKK.....',
  '...............',
];

const DROP_OBSIDIAN_ART: readonly string[] = [
  '.......O.......',
  '......OTO......',
  '.....OMHMO.....',
  '....OMMTMMO....',
  '...OMTHMMMSO...',
  '...OMWMMMMSO...',
  '..OMHWMMMMSSO..',
  '..OMMHMMTHSSO..',
  '..OMMMTTMMSSO..',
  '..OMMHHMMHSSO..',
  '..OSTMMMHHSSO..',
  '...OSTMMMSSK...',
  '....KSSSSSK....',
  '.....KKKKK.....',
  '...............',
];

// Lava: gota con corte superior en forma de llama.
const DROP_LAVA_ART: readonly string[] = [
  '.......O.......',
  '......OTO......',
  '......OTMO.....',
  '.......OMMO....',
  '...O...OMMMO...',
  '..OTO.OMMMMSO..',
  '..OMMOOMHMMSO..',
  '.OMMMOHHWMMSO..',
  '.OMMMMHWWMMSO..',
  '.OMMMMHWWWMMSO.',
  '.OSMMMHWWWMMSO.',
  '..OSMMHWWMMDO..',
  '...OSSMMMDDO...',
  '....ODDDDDO....',
  '.....OOOOO.....',
];

// Nube pixel art 15×15 para gases.
const CLOUD_STEAM_ART: readonly string[] = [
  '...............',
  '...............',
  '.....OOOOO.....',
  '....OHHHHHO....',
  '...OHWWHHHMO...',
  '.OOOHWWMMMMOO..',
  'OHHWHMMMMMMHHO.',
  'OHWMMMMMMMMMMMO',
  'OHMMMMMMMMMMMSO',
  '.OSSSSSSSSSSSO.',
  '..ODDDDDDDDDO..',
  '...OOOOOOOOO...',
  '...............',
  '...............',
  '...............',
];

const CLOUD_GAS_ART: readonly string[] = [
  '...............',
  '...............',
  '.....OOOOO.....',
  '....OHHHHHO....',
  '...OHWWHHHMO...',
  '.OOOHWWMMMSOO..',
  'OHHWHMMMMMMHHO.',
  'OHWMMMWMMMMMWMO',
  'OHMMMMMMMMMSMSO',
  '.OSSSSWSSSSSSO.',
  '..ODDDDDDDDDO..',
  '...OOOOOOOOO...',
  '...............',
  '...............',
  '...............',
];

// Sólidos tipo roca / mineral (carbón, roca, oro, cuarzo, hierro, cobre, obsidiana).
const ROCK_ART: readonly string[] = [
  '...............',
  '...............',
  '....OOOOOO.....',
  '...OHHTTTMO....',
  '..OHTTMMSMMOO..',
  '..OTMMLTVMMMMO.',
  '.OHMMMVWMMSSMO.',
  '.OMMTMMMMSVSSO.',
  'OHMMVWMSSMSSDSO',
  'OMMMVMMMSDSVDSO',
  'OMMSSMMDDDDDWDO',
  '.OSSDDDDDDDDDO.',
  '..KKKKKKKKKKK..',
  '...............',
  '...............',
];

const ORE_ART: readonly string[] = [
  '...............',
  '...............',
  '....OOOOOO.....',
  '...OHHTTTMO....',
  '..OHHWTMSMMOO..',
  '..OTWMMTTMMMMO.',
  '.OHMMMMMMMSSMO.',
  '.OHMTMMMMSSTSO.',
  'OMMMHWMSSMSSDSO',
  'OMMMMHMMSSDSSDO',
  'OMSSMMMDDDDDSDO',
  '.OSSDDDDDDDDDO.',
  '..KKKKKKKKKKK..',
  '...............',
  '...............',
];

const COAL_ART: readonly string[] = [
  '...............',
  '...............',
  '....OOOOOO.....',
  '...OHHTTTMO....',
  '..OHTTMSMMMOO..',
  '..OTMMSHMMSSMO.',
  '.OHMMSSMHHSSMO.',
  '.OMMSSMMMMSSSO.',
  'OMMMHTMMMSSDSDO',
  'OMMSHMMMMSSDSDO',
  'OMSSSSMMDDDSSDO',
  '.OSSDDDDDDDDDO.',
  '..KKKKKKKKKKK..',
  '...............',
  '...............',
];

const QUARTZ_ART: readonly string[] = [
  '...............',
  '...............',
  '....OOOOOO.....',
  '...OWWSTHMO....',
  '..OWWSTMMWWO...',
  '..OHTSMTWWMOO..',
  '.OWWSMMTWMMMSO.',
  '.OHWSMTWMMMTSO.',
  'OWWMMTMMMWMTSDO',
  'OMWMTMMMHTMSSDO',
  'OMSSMMMDDDDSSDO',
  '.OSSDDDDDDDDDO.',
  '..KKKKKKKKKKK..',
  '...............',
  '...............',
];

const OBSIDIAN_ART: readonly string[] = [
  '...............',
  '...............',
  '....OOOOOO.....',
  '...OMMTHHMO....',
  '..OMTHWMMTMOO..',
  '..OMTWMMTTMMMO.',
  '.OMMTTMMMMSSMO.',
  '.OMMMHWMMSSTSO.',
  'OMMMMTMMMSSTSKO',
  'OMSSMMHTMSSTSKO',
  'OSSSSMMHSSSKSKO',
  '.KSSSKSSSSSSKK.',
  '..KKKKKKKKKKK..',
  '...............',
  '...............',
];

// Sólidos tipo montículo sólido abajo + 3 partículas circulares simétricas arriba (arena, compost, abono, abono seco).
const MOUND_GRAINS_ART: readonly string[] = [
  '................',
  '.......OO.......',
  '......OHMO......',
  '..OO..OMSO..OO..',
  '.OHMO..OO..OHMO.',
  '.OMSO......OMSO.',
  '..OO........OO..',
  '................',
  '.....OOOOOO.....',
  '...OOHHTTTWOO...',
  '..OHTWMMMMMTMO..',
  '.OHTMMMTMMMMTMO.',
  '.OMMTMMWMMMMSSO.',
  '.OMSSMMMMMMDDSO.',
  '..ODDDDDDDDDDO..',
  '...KKKKKKKKKK...',
];

// Sólidos solo granulados: patrón ordenado en flor de 7 partículas circulares (1 centro + 6 alrededor).
const GRAINS_SNOW_ART: readonly string[] = [
  '.......OO.......',
  '......OHMO......',
  '......OMSO......',
  '..OO...OO...OO..',
  '.OHMO......OHMO.',
  '.OMSO......OMSO.',
  '..OO...OO...OO..',
  '......OWHO......',
  '......OHMO......',
  '..OO...OO...OO..',
  '.OHMO......OHMO.',
  '.OMSO......OMSO.',
  '..OO...OO...OO..',
  '......OHMO......',
  '......OMSO......',
  '.......OO.......',
];

const GRAINS_MIX_ART: readonly string[] = [
  '.......OO.......',
  '......OYYO......',
  '......OyyO......',
  '..OO...OO...OO..',
  '.OCCO......OPPO.',
  '.OccO......OppO.',
  '..OO...OO...OO..',
  '......OWWO......',
  '......OwwO......',
  '..OO...OO...OO..',
  '.OVVO......ORRO.',
  '.OvvO......OrrO.',
  '..OO...OO...OO..',
  '......OGGO......',
  '......OggO......',
  '.......OO.......',
];

const GRAINS_LEAVES_ART: readonly string[] = [
  '.......OO.......',
  '......OHTO......',
  '......OTMO......',
  '..OO...OO...OO..',
  '.OHTO......OTMO.',
  '.OMSO......OMSO.',
  '..OO...OO...OO..',
  '......OHHO......',
  '......OTMO......',
  '..OO...OO...OO..',
  '.OTMO......OHTO.',
  '.OMSO......OMSO.',
  '..OO...OO...OO..',
  '......OTMO......',
  '......OMSO......',
  '.......OO.......',
];

export const ELEMENT_PIXEL_SPRITES: Partial<Record<FilterElement, PixelSprite>> = {
  // Sólidos — forma de roca / mineral
  rock: {
    art: ROCK_ART,
    palette: {
      O: '#161310',
      K: '#161310',
      H: '#9e9892',
      T: '#7f7973',
      M: '#625c56',
      S: '#4b3e33',
      D: '#382c22',
      L: '#b8b0a8',
      V: '#c97d3f',
      W: '#ebaa68',
    },
  },
  coal: {
    art: COAL_ART,
    palette: {
      O: '#0c0c0e',
      K: '#2c2c34',
      H: '#8e8e9c',
      T: '#686876',
      M: '#40404a',
      S: '#2a2a32',
      D: '#1c1c22',
    },
  },
  gold: {
    art: ORE_ART,
    palette: {
      O: '#1e1202',
      K: '#1e1202',
      W: '#fff8c4',
      H: '#ffe464',
      T: '#f5c62c',
      M: '#dfa418',
      S: '#b0780c',
      D: '#7e5206',
    },
  },
  quartz: {
    art: QUARTZ_ART,
    palette: {
      O: '#22182e',
      K: '#22182e',
      W: '#ffffff',
      H: '#f4eefc',
      T: '#e2d8f0',
      M: '#c6bad6',
      S: '#9e90b2',
      D: '#7a6b90',
    },
  },
  iron: {
    art: ORE_ART,
    palette: {
      O: '#10141a',
      K: '#10141a',
      W: '#e8eef6',
      H: '#c0cad6',
      T: '#9aa4b4',
      M: '#7a8494',
      S: '#586170',
      D: '#3e4652',
    },
  },
  copper: {
    art: ORE_ART,
    palette: {
      O: '#1e0d04',
      K: '#1e0d04',
      W: '#ffdfc0',
      H: '#f4aa72',
      T: '#dc8648',
      M: '#be6630',
      S: '#92461e',
      D: '#682e12',
    },
  },
  obsidian: {
    art: OBSIDIAN_ART,
    palette: {
      O: '#200b10',
      // Borde inferior más visible para no perderse en la interfaz oscura.
      K: '#6e222e',
      W: '#f29aa8',
      H: '#b84056',
      T: '#86283a',
      M: '#34131c',
      S: '#4a1b26',
      D: '#260e14',
    },
  },

  // Sólidos — sólido abajo + granulado flotando arriba
  sand: {
    art: MOUND_GRAINS_ART,
    palette: {
      O: '#1e1406',
      K: '#1e1406',
      W: '#fff0b0',
      H: '#fad976',
      T: '#ecc152',
      M: '#d6a434',
      S: '#b07e1c',
      D: '#885e10',
    },
  },
  compost: {
    art: MOUND_GRAINS_ART,
    palette: {
      O: '#0c1a0a',
      K: '#0c1a0a',
      W: '#9ae086',
      H: '#69b858',
      T: '#4f9444',
      M: '#3a7531',
      S: '#295622',
      D: '#1c3e16',
    },
  },
  fertilizer: {
    art: MOUND_GRAINS_ART,
    palette: {
      O: '#160e06',
      K: '#160e06',
      W: '#c29668',
      H: '#966c42',
      T: '#7c542e',
      M: '#603f22',
      S: '#472e18',
      D: '#332010',
    },
  },
  dry_fertilizer: {
    art: MOUND_GRAINS_ART,
    palette: {
      O: '#1c160e',
      K: '#1c160e',
      W: '#f5e6cc',
      H: '#d9c09c',
      T: '#c4a984',
      M: '#aa8f6c',
      S: '#8a7254',
      D: '#6e5940',
    },
  },

  // Sólidos — solo granulado en flor ordenada
  snow: {
    art: GRAINS_SNOW_ART,
    palette: {
      O: '#142030',
      W: '#ffffff',
      H: '#f0f7ff',
      M: '#d2e4f5',
      S: '#9dbad6',
    },
  },
  mix: {
    art: GRAINS_MIX_ART,
    palette: {
      O: '#141018',
      Y: '#ffe866',
      y: '#e6b822',
      C: '#70f0ff',
      c: '#2cc8eb',
      P: '#ff7ad0',
      p: '#e846ac',
      W: '#ffffff',
      w: '#d6e0f0',
      V: '#be90ff',
      v: '#8f52eb',
      G: '#88fcc0',
      g: '#38d48c',
      R: '#ff9e7d',
      r: '#e66842',
    },
  },
  leaves: {
    art: GRAINS_LEAVES_ART,
    palette: {
      O: '#0e1e0a',
      H: '#96e074',
      T: '#6cc052',
      M: '#489436',
      S: '#2d6822',
    },
  },

  // Líquidos
  water: {
    art: DROP_ART,
    palette: {
      O: '#0a1828',
      K: '#0a1828',
      W: '#ffffff',
      H: '#a8e6ff',
      T: '#6cc8ff',
      M: '#2e94e8',
      S: '#1a66b8',
      D: '#12468a',
    },
  },
  oil: {
    art: DROP_OIL_ART,
    palette: {
      O: '#0a0510',
      K: '#1e0e30',
      W: '#f0d4ff',
      H: '#bd7ef7',
      T: '#9450de',
      M: '#381858',
      G: '#6d34a8',
      S: '#24103a',
      D: '#180a28',
    },
  },
  lava: {
    art: DROP_LAVA_ART,
    palette: {
      O: '#160602',
      W: '#fff4b8',
      H: '#ffbe2e',
      T: '#ff9e2c',
      M: '#f25818',
      S: '#c42c0c',
      D: '#8e1c08',
    },
  },
  molten_gold: {
    art: DROP_ART,
    palette: {
      O: '#1c1002',
      K: '#1c1002',
      W: '#fffbe0',
      H: '#fff08a',
      T: '#ffe04c',
      M: '#f2b81c',
      S: '#c9820a',
      D: '#9e5d06',
    },
  },
  molten_quartz: {
    art: DROP_ART,
    palette: {
      O: '#1e0e18',
      K: '#1e0e18',
      W: '#ffffff',
      H: '#ffeaf2',
      T: '#fad0e0',
      M: '#e8a0ba',
      S: '#c47292',
      D: '#9e5272',
    },
  },
  molten_iron: {
    art: DROP_ART,
    palette: {
      O: '#160804',
      K: '#160804',
      W: '#ffccb0',
      H: '#e87644',
      T: '#cc5628',
      M: '#9a3a1e',
      S: '#6e2412',
      D: '#4e160a',
    },
  },
  molten_copper: {
    art: DROP_ART,
    palette: {
      O: '#1c0c04',
      K: '#1c0c04',
      W: '#fff4e2',
      H: '#ffe2b8',
      T: '#ffc682',
      M: '#f09848',
      S: '#c46824',
      D: '#964814',
    },
  },
  molten_obsidian: {
    art: DROP_OBSIDIAN_ART,
    palette: {
      O: '#240c10',
      // Borde inferior más visible para que no se pierda sobre la interfaz oscura.
      K: '#7d2830',
      W: '#ffc49c',
      H: '#f45440',
      T: '#cc2e34',
      M: '#44141c',
      S: '#641a24',
      D: '#82242e',
    },
  },
  acid: {
    art: DROP_ACID_ART,
    palette: {
      O: '#0e1a04',
      K: '#0e1a04',
      W: '#f6ffb8',
      H: '#d8ff58',
      T: '#c0f02c',
      M: '#96d018',
      S: '#649c0c',
      D: '#447006',
    },
  },
  mud: {
    art: DROP_MUD_ART,
    palette: {
      O: '#140b06',
      K: '#140b06',
      W: '#e0b892',
      H: '#c08c62',
      T: '#a47248',
      M: '#825432',
      S: '#5e3a20',
      D: '#442814',
    },
  },

  // Gases
  steam: {
    art: CLOUD_STEAM_ART,
    palette: {
      O: '#121a22',
      W: '#ffffff',
      H: '#f4f9fc',
      M: '#d4e0ea',
      S: '#a0b4c6',
      D: '#768ba0',
    },
  },
  gas: {
    art: CLOUD_GAS_ART,
    palette: {
      O: '#101a04',
      W: '#f8ffc8',
      H: '#dcff72',
      M: '#a8e030',
      S: '#74aa18',
      D: '#507c0c',
    },
  },
};

const cachedElementCanvases = new Map<FilterElement, HTMLCanvasElement>();

export function getElementSpriteCanvas(element: FilterElement): HTMLCanvasElement | null {
  const sprite = ELEMENT_PIXEL_SPRITES[element];
  if (!sprite) return null;
  const cached = cachedElementCanvases.get(element);
  if (cached) return cached;
  const h = sprite.art.length;
  const w = sprite.art[0].length;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  for (let y = 0; y < h; y++) {
    const row = sprite.art[y];
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      if (ch === '.') continue;
      const fill = sprite.palette[ch];
      if (!fill) continue;
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  cachedElementCanvases.set(element, canvas);
  return canvas;
}

// === Iconos pixel art 15×15 para la fila de herramientas (el lingote se mantiene aparte) ===

function shiftHexColor(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clamp(((num >> 16) & 255) + amount);
  const g = clamp(((num >> 8) & 255) + amount);
  const b = clamp((num & 255) + amount);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

const HAND_ART: readonly string[] = [
  '........OO......',
  '.......OWWO.....',
  '.....OOOWWOOO...',
  '....OWWOWWOWWO..',
  '....OWWOWWOWWOO.',
  '....OWWOWWOWWOWO',
  '....OWWOWWOWWOWO',
  '.OO.OWWOWWOWWOWO',
  'OWWOOWWOWWOWWOWO',
  'OWWWOWWWWWWWWWWO',
  '.OWWWWWWWWWWWWWO',
  '..OWWWWWWWWWWWWO',
  '...OWWWWWWWWWWWO',
  '...OWWWWWWWWWWO.',
  '....OOOOOOOOOO..',
  '................',
];

const DRILL_ART: readonly string[] = [
  '................',
  '................',
  '................',
  '...........OO...',
  '.........OOHHO..',
  '......OOOWHHO...',
  '....OOWWWSSHO...',
  '...OWWSSHHHO....',
  '..OOSWWHSSMO....',
  '.OCCSSSHHSO.....',
  'OCCCBHSSMMO.....',
  'OCCKBBHMSO......',
  '.OBBKBBMMO......',
  '..OBBKbbO.......',
  '...OBbbO........',
  '....OOO.........',
];

const SELECTOR_ART: readonly string[] = [
  '...............',
  '.HHH.HH.HH.HHH.',
  '.H...........H.',
  '.H...........H.',
  '...............',
  '.H...........H.',
  '.H...........H.',
  '...............',
  '.H...........H.',
  '.H...........H.',
  '...............',
  '.H...........H.',
  '.H...........H.',
  '.HHH.HH.HH.HHH.',
  '...............',
];

const PLANT_ART: readonly string[] = [
  '......OOO......',
  '......OHO.OOO..',
  '......OHMOPWPO.',
  '.OOO..OHMOpppO.',
  'OHHMO.OHO.OOO..',
  'OHTMMOOHMO.....',
  '.OOMTOOHMO.OOO.',
  '...OO.OHMOOHHMO',
  '......OHMOMTHOO',
  '......OHMOOOMOO',
  '......OHO..OO..',
  '......OHO......',
  '......OMO......',
  '......ODO......',
  '......OOO......',
];

const ERASER_ART: readonly string[] = [
  '...............',
  '........OOOO...',
  '.......OHHCCO..',
  '......OHAABCCO.',
  '.....OHAABBCCO.',
  '....OHAABBbbO..',
  '...OAaaBBbbO...',
  '..OaaMBBbbO....',
  '..OMMBBbbO.....',
  '...OOOOOO......',
  '...............',
  '.OOOOOO.OOOOOO.',
  '.OAAAAO.OBBBBO.',
  '.OOOOOO.OOOOOO.',
  '...............',
];

const TERRAIN_ART: readonly string[] = [
  '.OOOOOOOOOOOOO.',
  'OHHHHHHHHHHHHTO',
  'OHHBBBBBBBBBTSO',
  'OHBMMMMMMMWMBSO',
  'OHBMMTMMMMMMBSO',
  'OHBMMMMMDMMMBSO',
  'OHBMMMMMMTMMBSO',
  'OHBMWTMMMMMMBSO',
  'OHBMMMMMDMMMBSO',
  'OHBMMTMMMMMMBSO',
  'OHBMMMMMMWMMBSO',
  'OHBTTTTTTTTTDSO',
  'OTSSSSSSSSSSDSO',
  'ODDDDDDDDDDDDDO',
  '.KKKKKKKKKKKKK.',
];

export const TOOL_PIXEL_SPRITES: Partial<Record<'hand' | 'drill' | 'selector' | 'plant', PixelSprite>> = {
  hand: {
    art: HAND_ART,
    palette: {
      O: '#111111',
      W: '#f8f8f8',
    },
  },
  drill: {
    art: DRILL_ART,
    palette: {
      O: '#0c0f14',
      W: '#d8f0f2',
      H: '#9ec4ca',
      M: '#627885',
      S: '#1e2634',
      C: '#9ca8b8',
      B: '#6c7785',
      K: '#4e5662',
      b: '#444c57',
    },
  },
  selector: {
    art: SELECTOR_ART,
    palette: {
      H: '#7dd3fc',
    },
  },
  plant: {
    art: PLANT_ART,
    palette: {
      O: '#0e1c0a',
      P: '#f472f8',
      W: '#ffe6ff',
      p: '#c942ce',
      H: '#7cd864',
      T: '#50ab3c',
      M: '#3a822c',
      D: '#24561c',
    },
  },
};

export function getEraserPixelSprite(leftColor: string, rightColor: string): PixelSprite {
  return {
    art: ERASER_ART,
    palette: {
      O: '#121010',
      M: '#1c1a18',
      H: shiftHexColor(leftColor, 85),
      A: leftColor,
      a: shiftHexColor(leftColor, -55),
      C: shiftHexColor(rightColor, 85),
      B: rightColor,
      b: shiftHexColor(rightColor, -55),
    },
  };
}

export function getTerrainPixelSprite(baseColor: string): PixelSprite {
  const clean = baseColor.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  const lum = (((num >> 16) & 255) * 299 + ((num >> 8) & 255) * 587 + (num & 255) * 114) / 1000;
  // Si el elemento base es muy oscuro (ej. obsidiana), iluminamos levemente el borde inferior
  // para que el bloque no se confunda con el fondo oscuro de la interfaz.
  const bottomOutline = lum < 65 ? shiftHexColor(baseColor, 40) : '#18130c';
  return {
    art: TERRAIN_ART,
    palette: {
      O: '#18130c',
      K: bottomOutline,
      W: shiftHexColor(baseColor, 78),
      H: shiftHexColor(baseColor, 52),
      B: shiftHexColor(baseColor, 26),
      M: baseColor,
      T: shiftHexColor(baseColor, -24),
      S: shiftHexColor(baseColor, -48),
      D: shiftHexColor(baseColor, -72),
    },
  };
}

