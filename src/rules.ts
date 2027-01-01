/**
 * ============================================================================
 *  REGLAS DE GENERACIÓN DE MINAS — único archivo a editar para balancear
 * ============================================================================
 *  Unidades: un "bloque" es un cuadrante de 5×5 px.
 *  %  = porcentaje de todos los bloques de la mina.
 *  Cada regla numérica es `base` + `porNivel` por cada nivel sobre el primero del bioma.
 *  `especiales` cambia un nivel concreto. Lo que no es aire, líquido, depósito ni
 *  planta se rellena con terreno, repartido según `terreno`.
 * ============================================================================
 */
import { ROCK, SAND, type PaintableMat } from './sandEngine';
import type { Biome } from './types';

export interface Escala {
  base: number;
  porNivel?: number;
}

export interface Especial {
  /** Bloques de lava en total: [mín, máx] */
  lava?: [number, number];
  /** Bloques de piedra suelta */
  piedra?: number;
  /** 0.5 = 50 % menos vegetación */
  factorPlantas?: number;
}

export interface Bioma {
  nombre: string;
  niveles: [number, number];
  terreno: Array<[PaintableMat, number]>;
  aire: Escala; // %
  agua: Escala; // %
  arena: Escala; // % de arena suelta
  plantas: Escala; // %
  piedra: Escala; // bloques
  lava: [number, number]; // bloques [mín, máx]
  especiales: Record<number, Especial>;
}

export const GENERAL = {
  /** px de material por bloque de partículas: [mín, máx] */
  particulasPorBloque: [10, 25] as [number, number],
  /** Cavernas garantizadas y conectadas entre sí */
  cavernas: { cantidad: 2, minBloques: 20 },
  anchoTunel: 2,
  /** Grupo horizontal de lava: [mín, máx] */
  grupoLava: [3, 5] as [number, number],
  /** Pozo de agua profundo (se llena con 25 px para conservar la profundidad) */
  pozo: { ancho: 3, profundidad: 5 },
};

export const BIOMAS: Record<Biome, Bioma> = {
  duna: {
    nombre: 'Duna',
    niveles: [0, 0],
    terreno: [[SAND, 100]],
    aire: { base: 65 },
    agua: { base: 7 },
    arena: { base: 18 },
    plantas: { base: 5 },
    piedra: { base: 0 },
    lava: [0, 0],
    especiales: {},
  },
  arena: {
    nombre: 'Arena',
    niveles: [1, 5],
    terreno: [[SAND, 85], [ROCK, 15]],
    aire: { base: 50, porNivel: -5 },
    agua: { base: 6 },
    arena: { base: 8 },
    plantas: { base: 5 },
    piedra: { base: 0 },
    lava: [0, 0],
    especiales: {
      5: { lava: [3, 5], piedra: 2, factorPlantas: 0.5 },
    },
  },
  roca: {
    nombre: 'Roca',
    niveles: [6, 10],
    terreno: [[ROCK, 85], [SAND, 15]],
    aire: { base: 35, porNivel: -2 },
    agua: { base: 4, porNivel: -0.5 },
    arena: { base: 3 },
    plantas: { base: 2, porNivel: -0.4 },
    piedra: { base: 10, porNivel: 3 },
    lava: [6, 12],
    especiales: {},
  },
};
