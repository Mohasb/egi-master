import type { Conditions } from './conditions';
import type { Spot } from './spot';
import { tx } from '../i18n';

/** Puestos donde se puede pescar en el muelle (x en metros a lo largo del muelle, + a la derecha). */
export interface QuayPlace {
  x: number;
  name: string;
}

export const QUAY_PLACES: QuayPlace[] = [
  { x: -5.6, name: tx('Farola de poniente', 'West lamp post') },
  { x: -3, name: tx('Los noráis', 'The bollards') },
  { x: 0.5, name: tx('Centro del muelle', 'Middle of the quay') },
  { x: 3.4, name: tx('Las escaleras', 'The steps') },
  { x: 5.6, name: tx('Farola de levante', 'East lamp post') },
];

/** Farolas del muelle (x) y punto donde la corriente forma la línea de espuma (x, z). */
export const QUAY_LAMPS = [-24, -8, 8, 24];
export const SEAM = { x: 2, z: 27 };

/** Dirección de la corriente en la escena (x a lo largo del muelle, z mar adentro). */
export function currentScene(c: Conditions, spot: Spot): { x: number; z: number } {
  const rel = ((c.currentTo - spot.facing) * Math.PI) / 180;
  return { x: Math.sin(rel), z: Math.cos(rel) };
}

export interface PlaceInfo {
  /** Multiplicador de actividad (≈0.7..1.4). */
  score: number;
  /** Pistas legibles para el jugador. */
  hints: string[];
}

/**
 * Lo bueno que es un puesto con estas condiciones:
 * - La corriente arrastra el pasto (pececillos) hacia un extremo del muelle y el calamar va detrás.
 * - De noche, la luz de las farolas concentra el pasto justo debajo.
 * - Frente a la línea de corriente (donde se juntan las aguas) suele haber más vida.
 */
export function placeInfo(x: number, c: Conditions, spot: Spot): PlaceInfo {
  const cur = currentScene(c, spot);
  const cross = cur.x * Math.min(1, c.currentKn / 0.8);
  const drift = 0.28 * cross * (x / 9);
  const lamp = c.night * 0.2 * Math.max(...QUAY_LAMPS.map((l) => Math.exp(-(((x - l) / 3.6) ** 2))));
  const seam = 0.1 * Math.exp(-(((x - SEAM.x) / 4) ** 2)) * Math.min(1, c.currentKn / 0.4);
  const score = Math.max(0.7, Math.min(1.4, 1 + drift + lamp + seam));
  const hints: string[] = [];
  if (drift > 0.08) hints.push(tx('La corriente empuja el pasto hacia aquí', 'The current pushes baitfish this way'));
  else if (drift < -0.08) hints.push(tx('La corriente se lleva el pasto hacia el otro lado', 'The current carries baitfish away from here'));
  if (lamp > 0.08) hints.push(tx('Bajo la farola: de noche se junta el pasto en la luz', 'Under the lamp: at night baitfish gather in the light'));
  else if (c.night > 0.5 && QUAY_LAMPS.some((l) => Math.abs(l - x) < 4)) hints.push(tx('Cerca de una farola', 'Close to a lamp post'));
  if (seam > 0.05) hints.push(tx('Frente a la línea de corriente', 'Facing the current seam'));
  if (!hints.length) hints.push(tx('Nada especial: agua tranquila', 'Nothing special: quiet water'));
  return { score, hints };
}
