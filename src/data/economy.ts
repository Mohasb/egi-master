/**
 * Economía pirata: doblones que se ganan pescando bien y limpiando el puerto,
 * y la caja de jibioneras (lo que se pierde, se pierde y hay que volver a comprarlo).
 */
import { JIGS, type Tier } from './tackle';
import { tx } from '../i18n';

/** Precio de una jibionera en doblones según su gama. Las buenas cuestan muchísimo. */
export const PRICE: Record<Tier, number> = { inicio: 40, estandar: 180, premium: 1500 };

export const START_DOBLONES = 120;

/** Clave de la caja: modelo y color. */
export const jigKey = (jigId: string, colorIdx: number) => `${jigId}#${colorIdx}`;
export const parseKey = (k: string) => {
  const [jigId, c] = k.split('#');
  return { jigId, colorIdx: Number(c) || 0 };
};

/** Caja inicial: unas baratas y un par de la que viene montada. */
export function starterBox(): Record<string, number> {
  return {
    [jigKey('caperlan-ebi-s-30', 0)]: 3,
    [jigKey('yozuri-aurieq-30', 0)]: 2,
    [jigKey('yozuri-aurieq-rs-35', 0)]: 2,
  };
}

/** Modo de juego (misma clave que settings.mode). Copia local para no importar save.ts (motor 3D). */
export type EcoMode = 'arcade' | 'realista';
export type Stars = 1 | 2 | 3;

/** Lobo de Mar (realista) paga más: ×1,5 doblones en la lonja y ×1,5 de reputación al soltar. */
export const MODE_MUL: Record<EcoMode, { coins: number; rep: number }> = { arcade: { coins: 1, rep: 1 }, realista: { coins: 1.5, rep: 1.5 } };
/** Multiplicador de lonja por estrellas de calidad. */
export const QUALITY_MUL: Record<Stars, number> = { 1: 0.7, 2: 1.0, 3: 1.25 };
/** Combo de sueltas perfectas: +5 % por punto, hasta +25 %. */
export const comboMul = (combo: number) => 1 + Math.min(0.25, 0.05 * Math.max(0, combo));

/** Estrellas: 3 = limpia (nunca rojo ni flojo, sin brazo roto); 2 = normal; 1 = brazo arrancado. */
export function catchQuality(c: { torn?: boolean; clean?: boolean }): Stars {
  return c.torn ? 1 : c.clean ? 3 : 2;
}

/**
 * Doblones por una captura vendida en la lonja (más cuanto más pesa), por modo, estrellas y combo.
 * Soltarla no da doblones, da reputación (y la reputación abarata la tienda).
 * Uno pequeño o ilegal no se puede vender: 0.
 */
export function catchReward(
  weightG: number,
  keep: boolean,
  small: boolean,
  boss = false,
  o: { mode?: EcoMode; quality?: Stars; combo?: number } = {},
): number {
  if (!keep || small) return 0;
  const base = boss ? 300 : 8 + Math.min(70, weightG / 10);
  return Math.round(base * MODE_MUL[o.mode ?? 'arcade'].coins * QUALITY_MUL[o.quality ?? 2] * comboMul(o.combo ?? 0));
}

/** Descuento (o recargo) de la tienda según la reputación: en el puerto todos se conocen. */
export function repDiscount(rep: number): number {
  if (rep >= 85) return 0.25;
  if (rep >= 70) return 0.15;
  if (rep >= 50) return 0;
  if (rep >= 30) return -0.1;
  return -0.25;
}

export function priceFor(tier: keyof typeof PRICE, rep: number): number {
  return Math.round(PRICE[tier] * (1 - repDiscount(rep)));
}

export type TrashId = 'bota' | 'lata' | 'botella' | 'bolsa' | 'neumatico';

export interface TrashItem {
  id: TrashId;
  name: string;
  /** Peso aparente dentro del agua (g): lo que se nota en la caña. */
  weightG: number;
  reward: number;
  /** Probabilidad relativa de salir. */
  w: number;
  text: string;
}

export const TRASH: Record<TrashId, TrashItem> = {
  bota: { id: 'bota', name: tx('Bota de agua', 'Rubber boot'), weightG: 900, reward: 10, w: 2, text: tx('Una bota de goma llena de arena. Alguien acabó el día descalzo.', 'A rubber boot full of sand. Someone went home barefoot.') },
  lata: { id: 'lata', name: tx('Lata de refresco', 'Soda can'), weightG: 250, reward: 5, w: 4, text: tx('Una lata oxidada. Al contenedor amarillo.', 'A rusty can. Into the recycling bin.') },
  botella: { id: 'botella', name: tx('Botella de plástico', 'Plastic bottle'), weightG: 350, reward: 6, w: 3, text: tx('Una botella con algas pegadas. Al contenedor amarillo.', 'A bottle covered in weed. Into the recycling bin.') },
  bolsa: { id: 'bolsa', name: tx('Bolsa de plástico', 'Plastic bag'), weightG: 450, reward: 8, w: 3, text: tx('Una bolsa: las tortugas se la comen pensando que es una medusa. Bien sacada.', 'A bag: turtles eat them thinking they are jellyfish. Good riddance.') },
  neumatico: { id: 'neumatico', name: tx('Neumático de defensa', 'Fender tyre'), weightG: 1600, reward: 20, w: 0.6, text: tx('Una defensa de barca que se soltó del muelle. Pesa como un ancla.', 'A boat fender that came loose from the quay. Heavy as an anchor.') },
};

export function pickTrash(r: number): TrashId {
  const list = Object.values(TRASH);
  let x = r * list.reduce((s, t) => s + t.w, 0);
  for (const t of list) {
    x -= t.w;
    if (x <= 0) return t.id;
  }
  return 'lata';
}

/** Jibioneras con existencias, en el orden del catálogo. */
export function ownedKeys(box: Record<string, number>): string[] {
  const order = new Map(JIGS.map((j, i) => [j.id, i]));
  return Object.keys(box)
    .filter((k) => box[k] > 0 && order.has(parseKey(k).jigId))
    .sort((a, b) => (order.get(parseKey(a).jigId)! - order.get(parseKey(b).jigId)!) || parseKey(a).colorIdx - parseKey(b).colorIdx);
}
