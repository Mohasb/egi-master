/**
 * Economía pirata: doblones que se ganan pescando bien y limpiando el puerto,
 * y la caja de jibioneras (lo que se pierde, se pierde y hay que volver a comprarlo).
 */
import { JIGS, type Tier } from './tackle';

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

/** Doblones por una captura: más si es grande; soltar uno pequeño también se premia. */
export function catchReward(weightG: number, keep: boolean, small: boolean): number {
  const base = Math.round(6 + Math.min(60, weightG / 12));
  if (small) return keep ? 0 : 8;
  return keep ? base : base + 4;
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
  bota: { id: 'bota', name: 'Bota de agua', weightG: 900, reward: 10, w: 2, text: 'Una bota de goma llena de arena. Alguien acabó el día descalzo.' },
  lata: { id: 'lata', name: 'Lata de refresco', weightG: 250, reward: 5, w: 4, text: 'Una lata oxidada. Al contenedor amarillo.' },
  botella: { id: 'botella', name: 'Botella de plástico', weightG: 350, reward: 6, w: 3, text: 'Una botella con algas pegadas. Al contenedor amarillo.' },
  bolsa: { id: 'bolsa', name: 'Bolsa de plástico', weightG: 450, reward: 8, w: 3, text: 'Una bolsa: las tortugas se la comen pensando que es una medusa. Bien sacada.' },
  neumatico: { id: 'neumatico', name: 'Neumático de defensa', weightG: 1600, reward: 20, w: 0.6, text: 'Una defensa de barca que se soltó del muelle. Pesa como un ancla.' },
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
