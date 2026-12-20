/**
 * Material que se compra una vez y se queda (líneas y bajos de la tienda). Lo de serie (sin precio)
 * ya es tuyo. Se guarda en SaveData.gear (opcional: las partidas viejas no lo tienen y no pierden nada).
 * Lógica pura, sin DOM.
 */
import { LINES, LEADERS, type MainLine, type Leader } from './tackle';

export type GearItem = MainLine | Leader;

export function gearDef(id: string): GearItem | undefined {
  return LINES.find((l) => l.id === id) ?? LEADERS.find((l) => l.id === id);
}

export function ownsGear(save: { gear?: string[] }, id: string): boolean {
  const g = gearDef(id);
  if (!g) return false;
  return !g.price || (save.gear ?? []).includes(id);
}

export type GearBuy = 'ok' | 'owned' | 'poor' | 'unknown';

/** Compra con doblones (no toca nada si no llega). */
export function buyGear(save: { gear?: string[]; doblones: number }, id: string): GearBuy {
  const g = gearDef(id);
  if (!g) return 'unknown';
  if (ownsGear(save, id)) return 'owned';
  const price = g.price ?? 0;
  if (save.doblones < price) return 'poor';
  save.doblones -= price;
  save.gear = [...(save.gear ?? []).filter((x) => x !== id), id];
  return 'ok';
}

export const ownedLines = (save: { gear?: string[] }) => LINES.filter((l) => ownsGear(save, l.id));
export const ownedLeaders = (save: { gear?: string[] }) => LEADERS.filter((l) => ownsGear(save, l.id));
