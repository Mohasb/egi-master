/**
 * Lo que hay tirado en el fondo bajo el barco (basura, objetos raros y algún cofre) y la probabilidad de
 * engancharlo con el aparejo. Lógica pura (con Rng), sin dibujo.
 */
import { Rng } from './rng';
import { pickTrash, type TrashId } from '../data/economy';
import { pickRelic, type RelicId } from '../data/relics';

export interface BottomLoot {
  /** Clave estable (sitio + índice): lo ya sacado no vuelve a salir en la misma salida. */
  key: string;
  /** Distancia desde el barco (m) a lo largo de la vista. */
  x: number;
  trash?: TrashId;
  relic?: RelicId;
  /** Inclinación con la que quedó en el fondo (rad) y variante del dibujo (0..1). */
  tilt: number;
  v: number;
}

/** Reparto por pieza: cofre muy raro, objetos raros a veces, el resto basura. */
export const LOOT_P = { chest: 0.025, relic: 0.22 } as const;
/** Probabilidad de que haya algo justo bajo el costado (al alcance del montaje vertical). */
export const LOOT_NEAR_P = 0.45;
/** Alcance (m) del aparejo: en horizontal desde el objeto y en altura sobre el fondo. */
export const LOOT_REACH_X = 0.75;
export const LOOT_REACH_Y = 0.7;

/** ¿Qué hay en una pieza? (r 0..1 para la clase y otro para cuál). */
export function lootKind(r: number, r2: number): { trash?: TrashId; relic?: RelicId } {
  if (r < LOOT_P.chest) return { relic: 'cofre' };
  if (r < LOOT_P.chest + LOOT_P.relic) return { relic: pickRelic(r2) };
  return { trash: pickTrash(r2) };
}

/**
 * Siembra el fondo de un fondeo: de 2 a 4 piezas repartidas (pocas, sin saturar), a veces una bajo el costado.
 * `prefix` identifica el sitio (misma semilla y mismo sitio = mismas piezas).
 */
export function seedLoot(rng: Rng, maxX: number, prefix = ''): BottomLoot[] {
  const n = 2 + (rng.chance(0.5) ? 1 : 0) + (rng.chance(0.25) ? 1 : 0);
  const out: BottomLoot[] = [];
  const xs: number[] = [];
  for (let i = 0; i < n; i++) {
    let x = 0;
    if (i === 0 && rng.chance(LOOT_NEAR_P)) x = rng.range(0.4, 2.2);
    else {
      // Separadas al menos 2 m unas de otras.
      for (let k = 0; k < 8; k++) {
        x = rng.range(3, Math.max(4, maxX - 1));
        if (xs.every((o) => Math.abs(o - x) > 2)) break;
      }
    }
    xs.push(x);
    const kind = lootKind(rng.next(), rng.next());
    out.push({ key: `${prefix}:${i}`, x: Math.round(x * 100) / 100, ...kind, tilt: rng.range(-0.35, 0.35), v: rng.next() });
  }
  return out;
}

/**
 * Enganches por segundo con el aparejo junto a una pieza. Lo que más engancha es arrastrar por encima
 * recogiendo; moverlo cerca (tirones, caída) algo; quieto en el fondo, poquito.
 */
export function lootHookRate(o: { dx: number; above: number; dragging: boolean; moving: boolean; onBottom: boolean; assist: number }): number {
  if (Math.abs(o.dx) > LOOT_REACH_X || o.above > LOOT_REACH_Y) return 0;
  const near = 1 - Math.abs(o.dx) / LOOT_REACH_X;
  const base = o.dragging ? 1.1 : o.moving ? 0.4 : o.onBottom ? 0.03 : 0.08;
  return base * (0.4 + 0.6 * near) * (1 + 0.5 * o.assist);
}
