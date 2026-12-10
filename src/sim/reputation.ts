import { SPECIES } from '../data/species';
import type { Catch } from './fishing';

export interface RepChange {
  delta: number;
  reason: string;
}

/** Valoración de quedarse o soltar una captura. */
export function judgeCatch(c: Catch, keep: boolean): RepChange {
  const sp = SPECIES[c.species];
  const illegal = sp.legal.kind === 'weight' && sp.legal.value !== undefined && c.weightG < sp.legal.value;
  const small = c.weightG < sp.goodPracticeMinG;
  if (keep) {
    if (illegal) return { delta: -10, reason: `Te has quedado un ${sp.common.toLowerCase()} por debajo de la talla legal` };
    if (small) return { delta: -4, reason: `${sp.common} muy pequeño: lo suyo era soltarlo` };
    return { delta: 0, reason: 'Captura para la cena' };
  }
  if (illegal || small) return { delta: 3, reason: 'Has soltado una pieza pequeña. Así da gusto.' };
  return { delta: 1, reason: 'Captura y suelta' };
}

export const LOST_JIG: RepChange = { delta: -1, reason: 'Una jibionera menos en el fondo del mar' };

export class Reputation {
  constructor(public value = 50) {}
  apply(ch: RepChange): number {
    this.value = Math.max(0, Math.min(100, this.value + ch.delta));
    return this.value;
  }
  get title(): string {
    const v = this.value;
    if (v >= 85) return 'Leyenda del muelle';
    if (v >= 70) return 'Pescador respetado';
    if (v >= 50) return 'Buen aficionado';
    if (v >= 30) return 'Novato con prisas';
    return 'Furtivo de escollera';
  }
}
