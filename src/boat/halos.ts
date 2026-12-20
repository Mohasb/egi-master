/**
 * Halos en el agua: dónde PUEDE que haya calamar. Se pintan en la propia escena (shader del agua), por
 * donde va el barco, en vez de en un mapa aparte. No aseguran nada:
 *  - Cada halo de un banco de verdad está desplazado (no marca el centro) y es más grande que el banco.
 *  - Hay halos «vacíos» (zonas con buena pinta donde hoy no hay nada).
 *  - El brillo no dice cuánto calamar hay (es al azar por halo, no la fuerza del banco).
 * La sonda es la que confirma: hay que pasar por encima y mirar.
 * Además, los bancos se mueven despacio con la hora (deriva), y los halos van con ellos.
 * Lógica pura para poder probarla.
 */
import { Rng } from '../sim/rng';

export interface HaloSchool {
  x: number;
  z: number;
  r: number;
}

/** Un halo: centro, radio (m) y brillo 0..1. */
export interface Halo {
  x: number;
  z: number;
  r: number;
  k: number;
}

/** Halos que caben en el shader del agua (los más cercanos al barco). */
export const MAX_HALOS = 8;
/** Distancia (m) a la que se dejan de pintar. */
export const HALO_RANGE = 320;
/** Deriva de los bancos con la hora: amplitud (m) y periodo base (minutos de juego). */
export const DRIFT_M = 14;
export const DRIFT_MIN = 110;

/** Lo que hace falta para pintar los halos de una salida (se sortea al empezar cada salida). */
export interface HaloPlan {
  /** Desplazamiento del halo respecto a su banco (m) y su brillo. */
  offs: { dx: number; dz: number; k: number; grow: number }[];
  /** Zonas vacías (con pinta de calamar, pero sin nada). */
  decoys: Halo[];
}

/**
 * Sortea la salida: desplazamientos de los halos y zonas vacías. `precision` 0..1 (Grumete y mejor sonda,
 * más precisos y con menos zonas vacías). `water(x, z)` dice si un punto vale para una zona vacía
 * (fondo de pesca: ni tierra ni mar demasiado hondo).
 */
export function planHalos(
  schools: readonly HaloSchool[],
  seed: number,
  precision: number,
  water: (x: number, z: number) => boolean,
  area: { x0: number; x1: number; z0: number; z1: number },
): HaloPlan {
  const rng = new Rng(seed);
  const p = Math.max(0, Math.min(1, precision));
  const offs = schools.map((s) => {
    const a = rng.range(0, Math.PI * 2);
    const d = s.r * rng.range(0.25, 0.75 - 0.35 * p);
    return { dx: Math.cos(a) * d, dz: Math.sin(a) * d, k: rng.range(0.55, 1), grow: rng.range(1.7, 2.3) - 0.3 * p };
  });
  const want = Math.round(7 - 4 * p);
  const decoys: Halo[] = [];
  let tries = 0;
  while (decoys.length < want && tries++ < 3000) {
    const x = rng.range(area.x0, area.x1);
    const z = rng.range(area.z0, area.z1);
    if (!water(x, z)) continue;
    // Lejos de los bancos de verdad y de las otras zonas vacías (si no, no despistan).
    if (schools.some((s) => Math.hypot(s.x - x, s.z - z) < 50)) continue;
    if (decoys.some((d) => Math.hypot(d.x - x, d.z - z) < 60)) continue;
    decoys.push({ x, z, r: rng.range(18, 30), k: rng.range(0.55, 1) });
  }
  return { offs, decoys };
}

/** Los halos a pintar ahora: los de los bancos (donde estén) y las zonas vacías, los más cercanos al barco. */
export function haloSpots(schools: readonly HaloSchool[], plan: HaloPlan, bx: number, bz: number, max = MAX_HALOS, range = HALO_RANGE): Halo[] {
  const all: (Halo & { d: number })[] = [];
  schools.forEach((s, i) => {
    const o = plan.offs[i];
    if (!o) return;
    const x = s.x + o.dx;
    const z = s.z + o.dz;
    all.push({ x, z, r: s.r * o.grow, k: o.k, d: Math.hypot(x - bx, z - bz) });
  });
  for (const h of plan.decoys) all.push({ ...h, d: Math.hypot(h.x - bx, h.z - bz) });
  return all
    .filter((h) => h.d < range)
    .sort((a, b) => a.d - b.d)
    .slice(0, max)
    .map(({ x, z, r, k }) => ({ x, z, r, k }));
}

/** Deriva lenta de un banco con la hora (desplazamiento desde su sitio de origen, m). */
export function driftOffset(i: number, clockMin: number): { dx: number; dz: number } {
  const w = (Math.PI * 2) / (DRIFT_MIN * (0.8 + 0.13 * (i % 4)));
  const ph = i * 2.399;
  const t = clockMin * w + ph;
  return { dx: Math.cos(t) * DRIFT_M, dz: Math.sin(t * 0.83 + ph) * DRIFT_M * 0.8 };
}

// ---------------------------------------------------------------- pasar el tiempo

/** Minutos de juego por segundo real mientras se pasa el tiempo (una hora en unos 2,5 s). */
export const WARP_RATE = 24;
/** Última hora de la salida (minutos del día): a partir de aquí ya no se adelanta. */
export const CLOCK_END = 23.5 * 60;

/** Cuánto se puede adelantar ahora (minutos), con el tope de la noche. */
export function warpRoom(clockMin: number): number {
  return Math.max(0, CLOCK_END - clockMin);
}

/** Un paso del reloj: normal (1 minuto cada 4 s) o pasando el tiempo hasta `target`. */
export function clockStep(clockMin: number, dt: number, target: number | null): { min: number; target: number | null } {
  if (target !== null && target > clockMin) {
    const min = Math.min(target, clockMin + dt * WARP_RATE, CLOCK_END);
    return { min, target: min >= target || min >= CLOCK_END ? null : target };
  }
  return { min: Math.min(CLOCK_END, clockMin + dt / 4), target: null };
}
