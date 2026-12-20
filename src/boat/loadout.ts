/**
 * EQUIPO DEL BARCO DEL JUGADOR — CONTRATO (lo usan el HUD, la escena, el multijugador y la tienda).
 *
 *   getLoadout(save) → {
 *     hull: string,                       // id del casco: 'llaut' | 'mallorqui' | 'lancha' | 'cabina' | 'leyenda'
 *     stats: {
 *       speed: number,      // velocidad punta final (casco + motor del astillero), misma unidad que
 *                           //   MAX_SPEED_BY_LEVEL (12 = llaüt de serie ≈ 23 nudos)
 *       turn: number,       // multiplicador del ritmo de giro (1 = llaüt de serie)
 *       stability: number,  // estabilidad: divide el efecto del temporal y las olas (1 = de serie)
 *       hold: number,       // piezas que caben en la nevera/bodega (casco + nevera del astillero; 6 de serie)
 *       sonar: number,      // nivel de sonda final 0..3 (casco + sonda del astillero; 0 de serie).
 *                           //   Umbral: SONAR_THRESH_BY_LEVEL[sonar]; con sonar >= 2 se ven todos los bancos.
 *     },
 *     light: {
 *       id: string,                       // 'blanca' | 'amarilla' | 'azul' | 'morada' | 'verde'
 *       color: [r, g, b],                 // 0..1, color del foco (bombillas, halo, agua, vista submarina)
 *       range: number,                    // MULTIPLICADOR del alcance del foco (LAMP_RANGE[nivel] × range); 1 = blanca
 *       pull: number,                     // MULTIPLICADOR del ritmo con que arrima los bancos; 1 = blanca
 *     },
 *     decor: string[],                    // decoraciones puestas: siempre una 'paint-*' y una 'flag-*';
 *                                         //   opcionales 'pet-*' y 'extra-*' (ver catalog.ts)
 *   }
 *
 * Sin compras (partida vieja o nueva) devuelve exactamente lo de antes: llaüt, blanca, pintura clásica y
 * banderín, con las estadísticas de las mejoras del astillero que ya tuviera.
 * `save` puede ser la partida entera (SaveData) o solo `{ boat }` (lo que tiene BoatMode).
 *
 * Además: estado de la tienda del barco (en save.boat.shop, opcional) y comprar/equipar, todo puro.
 */
import type { BoatSave } from './progress';
import {
  HULLS,
  LIGHTS,
  DECOR,
  hullDef,
  lightDef,
  decorDef,
  MOTOR_BONUS,
  NEVERA_BONUS,
  SONAR_MAX,
  type DecorSlot,
} from './catalog';

export interface Loadout {
  hull: string;
  stats: { speed: number; turn: number; stability: number; hold: number; sonar: number };
  light: { id: string; color: [number, number, number]; range: number; pull: number };
  decor: string[];
}

/** Lo comprado y lo puesto (dentro de BoatSave, opcional: las partidas viejas no lo tienen). */
export interface BoatShop {
  hull: string;
  hulls: string[];
  light: string;
  lights: string[];
  /** Decoraciones compradas. */
  decorOwned: string[];
  /** Decoraciones puestas. */
  decor: string[];
}

export const DEFAULT_DECOR = ['paint-clasico', 'flag-banderin'];

export function freshShop(): BoatShop {
  return { hull: 'llaut', hulls: ['llaut'], light: 'blanca', lights: ['blanca'], decorOwned: [...DEFAULT_DECOR], decor: [...DEFAULT_DECOR] };
}

const uniq = (a: unknown): string[] => (Array.isArray(a) ? [...new Set(a.filter((x): x is string => typeof x === 'string'))] : []);

/** Normaliza (sin escribir) lo que haya guardado: ids desconocidos fuera, lo gratis siempre tuyo. */
export function readShop(b: { shop?: Partial<BoatShop> } | undefined | null): BoatShop {
  const s = (b?.shop ?? {}) as Partial<BoatShop>;
  const hulls = uniq(['llaut', ...uniq(s.hulls)]).filter((id) => HULLS.some((h) => h.id === id));
  const lights = uniq(['blanca', ...uniq(s.lights)]).filter((id) => LIGHTS.some((l) => l.id === id));
  const decorOwned = uniq([...DEFAULT_DECOR, ...uniq(s.decorOwned)]).filter((id) => !!decorDef(id));
  const hull = typeof s.hull === 'string' && hulls.includes(s.hull) ? s.hull : 'llaut';
  const light = typeof s.light === 'string' && lights.includes(s.light) ? s.light : 'blanca';
  // Puestas: solo las compradas y una por hueco (pintura, bandera, mascota); si falta pintura o bandera, la de serie.
  const decor: string[] = [];
  const taken = new Set<DecorSlot>();
  for (const id of uniq(s.decor)) {
    const d = decorDef(id);
    if (!d || !decorOwned.includes(id)) continue;
    if (d.slot !== 'extra') {
      if (taken.has(d.slot)) continue;
      taken.add(d.slot);
    }
    decor.push(id);
  }
  if (!taken.has('paint')) decor.unshift('paint-clasico');
  if (!taken.has('flag')) decor.splice(1, 0, 'flag-banderin');
  return { hull, hulls, light, lights, decorOwned, decor };
}

/** Igual que readShop pero lo deja escrito en la partida (para comprar y equipar). */
export function ensureShop(b: BoatSave): BoatShop {
  b.shop = readShop(b);
  return b.shop;
}

const lvl = (n: unknown) => Math.max(0, Math.min(2, Math.round(Number(n) || 0)));

/** Estadísticas finales de un casco con las mejoras del astillero encima. */
export function statsFor(hull: string, up?: Partial<Record<'motor' | 'sonda' | 'luz' | 'nevera', number>> | null): Loadout['stats'] {
  const h = hullDef(hull);
  const u = up ?? {};
  return {
    speed: h.stats.speed + MOTOR_BONUS[lvl(u.motor)],
    turn: h.stats.turn,
    stability: h.stats.stability,
    hold: h.stats.hold + NEVERA_BONUS[lvl(u.nevera)],
    sonar: Math.min(SONAR_MAX, h.stats.sonar + lvl(u.sonda)),
  };
}

/** EL CONTRATO: ver la cabecera. */
export function getLoadout(save: { boat?: BoatSave | null } | null | undefined): Loadout {
  const b = save?.boat ?? null;
  const shop = readShop(b);
  const h = hullDef(shop.hull);
  const L = lightDef(shop.light);
  return {
    hull: h.id,
    stats: statsFor(h.id, b?.up),
    light: { id: L.id, color: [...L.color] as [number, number, number], range: L.range, pull: L.pull },
    decor: [...shop.decor],
  };
}

// ------------------------------------------------------------------ comprar y equipar

export type ShopKind = 'hull' | 'light' | 'decor';
export type BuyResult = 'ok' | 'owned' | 'poor' | 'unknown';

export function priceOf(kind: ShopKind, id: string): number | null {
  if (kind === 'hull') return HULLS.find((h) => h.id === id)?.price ?? null;
  if (kind === 'light') return LIGHTS.find((l) => l.id === id)?.price ?? null;
  return DECOR.find((d) => d.id === id)?.price ?? null;
}

export function owns(shop: BoatShop, kind: ShopKind, id: string): boolean {
  return (kind === 'hull' ? shop.hulls : kind === 'light' ? shop.lights : shop.decorOwned).includes(id);
}

export function isEquipped(shop: BoatShop, kind: ShopKind, id: string): boolean {
  return kind === 'hull' ? shop.hull === id : kind === 'light' ? shop.light === id : shop.decor.includes(id);
}

/** Pone (o, si es un extra ya puesto, quita) algo comprado. Devuelve si ha cambiado algo. */
export function equip(shop: BoatShop, kind: ShopKind, id: string): boolean {
  if (!owns(shop, kind, id)) return false;
  if (kind === 'hull') {
    if (shop.hull === id) return false;
    shop.hull = id;
    return true;
  }
  if (kind === 'light') {
    if (shop.light === id) return false;
    shop.light = id;
    return true;
  }
  const d = decorDef(id)!;
  if (d.slot === 'extra') {
    shop.decor = shop.decor.includes(id) ? shop.decor.filter((x) => x !== id) : [...shop.decor, id];
    return true;
  }
  if (shop.decor.includes(id)) {
    // La mascota se puede quitar; pintura y bandera siempre hay una.
    if (d.slot !== 'pet') return false;
    shop.decor = shop.decor.filter((x) => x !== id);
    return true;
  }
  shop.decor = [...shop.decor.filter((x) => decorDef(x)?.slot !== d.slot), id];
  return true;
}

/**
 * Compra con doblones y lo pone. `wallet` = { doblones } (la partida). No toca nada si no llega.
 */
export function buy(wallet: { doblones: number }, shop: BoatShop, kind: ShopKind, id: string): BuyResult {
  const price = priceOf(kind, id);
  if (price === null) return 'unknown';
  if (owns(shop, kind, id)) return 'owned';
  if (wallet.doblones < price) return 'poor';
  wallet.doblones -= price;
  if (kind === 'hull') shop.hulls.push(id);
  else if (kind === 'light') shop.lights.push(id);
  else shop.decorOwned.push(id);
  equip(shop, kind, id);
  return 'ok';
}
