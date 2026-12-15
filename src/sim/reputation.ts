import { SPECIES } from '../data/species';
import type { Catch } from './fishing';
import { tx } from '../i18n';
import { MODE_MUL, type EcoMode } from '../data/economy';

export interface RepChange {
  delta: number;
  reason: string;
}

/**
 * Valoración de quedarse o soltar una captura. En Lobo de Mar los deltas positivos (soltar) se
 * multiplican por MODE_MUL.rep; las penalizaciones no, para no castigar el doble al experto.
 */
export function judgeCatch(c: Catch, keep: boolean, mode: EcoMode = 'arcade'): RepChange {
  const r = judgeRaw(c, keep);
  return r.delta > 0 ? { ...r, delta: Math.round(r.delta * MODE_MUL[mode].rep) } : r;
}

function judgeRaw(c: Catch, keep: boolean): RepChange {
  const sp = SPECIES[c.species];
  const illegal = sp.legal.kind === 'weight' && sp.legal.value !== undefined && c.weightG < sp.legal.value;
  const small = c.weightG < sp.goodPracticeMinG;
  if (keep) {
    if (illegal) return { delta: -10, reason: tx(`Te has quedado un ${sp.common.toLowerCase()} por debajo de la talla legal`, `You kept a ${sp.common.toLowerCase()} below the legal size`) };
    if (small) return { delta: -4, reason: tx(`${sp.common} muy pequeño: lo suyo era soltarlo`, `Very small ${sp.common.toLowerCase()}: it should have gone back`) };
    return { delta: 0, reason: tx('Captura para la cena', 'Dinner sorted') };
  }
  if (c.boss) return { delta: 12, reason: tx('¡Has soltado al Kraken del puerto! Todo el muelle aplaude', 'You released the Harbour Kraken! The whole quay applauds') };
  if (illegal || small) return { delta: 3, reason: tx('Has soltado una pieza pequeña. Así da gusto.', 'You released a small one. Well done.') };
  return { delta: 2, reason: tx('Captura y suelta', 'Catch and release') };
}

export const LOST_JIG: RepChange = { delta: -1, reason: tx('Una jibionera menos en el fondo del mar', 'One more jig on the seabed') };

export class Reputation {
  constructor(public value = 50) {}
  apply(ch: RepChange): number {
    this.value = Math.max(0, Math.min(100, this.value + ch.delta));
    return this.value;
  }
  get title(): string {
    const v = this.value;
    if (v >= 85) return tx('Leyenda del muelle', 'Legend of the quay');
    if (v >= 70) return tx('Pescador respetado', 'Respected angler');
    if (v >= 50) return tx('Buen aficionado', 'Keen angler');
    if (v >= 30) return tx('Novato con prisas', 'Hasty rookie');
    return tx('Furtivo de escollera', 'Breakwater poacher');
  }
}
