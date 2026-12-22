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

/**
 * Probabilidades POR FONDEO (no por pieza): el cofre es una sorpresa rara (≈1 de cada 33 fondeos) y los objetos
 * raros, algo especial (≈1 de cada 7). La basura, de 0 a 2 piezas (a menudo nada). Nunca más de 2 piezas.
 */
export const LOOT_P = { chest: 0.03, relic: 0.14 } as const;
/** Reparto de la basura por fondeo: P(0 piezas), P(1 pieza); el resto, 2. */
export const LOOT_JUNK_P = [0.55, 0.33] as const;
/** Máximo de piezas a la vista en un fondeo. */
export const LOOT_MAX = 2;
/** Probabilidad de que una basura quede justo bajo el costado (al alcance del montaje vertical). */
export const LOOT_NEAR_P = 0.3;
/** El cofre nunca cae al lado: entre estos metros del barco (a la vista, pero hay que ir a por él). */
export const CHEST_X: readonly [number, number] = [5, 12];
/** Alcance (m) del aparejo: en horizontal desde el objeto y en altura sobre el fondo. */
export const LOOT_REACH_X = 0.75;
export const LOOT_REACH_Y = 0.7;

/** ¿Qué hay en una pieza suelta? (r 0..1 para la clase y otro para cuál): reparto relativo cofre/objeto/basura. */
export function lootKind(r: number, r2: number): { trash?: TrashId; relic?: RelicId } {
  if (r < LOOT_P.chest) return { relic: 'cofre' };
  if (r < LOOT_P.chest + LOOT_P.relic) return { relic: pickRelic(r2) };
  return { trash: pickTrash(r2) };
}

/**
 * Siembra el fondo de un fondeo: casi siempre poco o nada (0 a 2 piezas). Muy de vez en cuando un cofre (lejos
 * del costado: hay que moverse o lanzar para sacarlo) y, a veces, un objeto raro. La basura, a veces bajo el costado.
 * `prefix` identifica el sitio (misma semilla y mismo sitio = mismas piezas).
 */
export function seedLoot(rng: Rng, maxX: number, prefix = ''): BottomLoot[] {
  const chest = rng.chance(LOOT_P.chest);
  const relic = rng.chance(LOOT_P.relic);
  const j = rng.next();
  const junk = j < LOOT_JUNK_P[0] ? 0 : j < LOOT_JUNK_P[0] + LOOT_JUNK_P[1] ? 1 : 2;
  const kinds: { trash?: TrashId; relic?: RelicId }[] = [];
  if (chest) kinds.push({ relic: 'cofre' });
  if (relic) kinds.push({ relic: pickRelic(rng.next()) });
  for (let i = 0; i < junk; i++) kinds.push({ trash: pickTrash(rng.next()) });
  const out: BottomLoot[] = [];
  const xs: number[] = [];
  const top = Math.max(4, maxX - 1);
  for (let i = 0; i < Math.min(LOOT_MAX, kinds.length); i++) {
    const kind = kinds[i];
    const isChest = kind.relic === 'cofre';
    let x = 0;
    if (kind.trash && !xs.some((o) => o < 2.5) && rng.chance(LOOT_NEAR_P)) x = rng.range(0.4, 2.2);
    else {
      // Separadas al menos 2 m unas de otras; el cofre, siempre a unos metros del barco.
      const [a, b] = isChest ? [CHEST_X[0], Math.min(CHEST_X[1], top)] : [3, top];
      for (let k = 0; k < 8; k++) {
        x = rng.range(a, Math.max(a + 0.5, b));
        if (xs.every((o) => Math.abs(o - x) > 2)) break;
      }
    }
    xs.push(x);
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
