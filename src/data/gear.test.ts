import { describe, expect, it } from 'vitest';
import { buyGear, ownsGear, ownedLines, ownedLeaders } from './gear';
import { LINES, LEADERS, JIGS } from './tackle';

describe('material de la tienda (líneas y bajos)', () => {
  it('lo de serie ya es tuyo; lo nuevo hay que comprarlo', () => {
    const s = { doblones: 0 } as { doblones: number; gear?: string[] };
    expect(ownsGear(s, 'pe08')).toBe(true);
    expect(ownsGear(s, 'pe06x8')).toBe(false);
    expect(ownedLines(s).map((l) => l.id)).toEqual(LINES.filter((l) => !l.price).map((l) => l.id));
    expect(ownedLeaders(s).length).toBe(LEADERS.filter((l) => !l.price).length);
  });

  it('comprar descuenta y se queda; sin doblones no', () => {
    const s = { doblones: 100 } as { doblones: number; gear?: string[] };
    expect(buyGear(s, 'pe06x8')).toBe('poor');
    expect(s.doblones).toBe(100);
    s.doblones = 1000;
    expect(buyGear(s, 'pe06x8')).toBe('ok');
    expect(s.doblones).toBe(1000 - LINES.find((l) => l.id === 'pe06x8')!.price!);
    expect(buyGear(s, 'pe06x8')).toBe('owned');
    expect(buyGear(s, 'nada')).toBe('unknown');
    expect(ownsGear(s, 'pe06x8')).toBe(true);
  });

  it('lo nuevo tiene sentido en el juego (lanza más, aguanta más o se ve menos)', () => {
    const x8 = LINES.find((l) => l.id === 'pe06x8')!;
    const pe06 = LINES.find((l) => l.id === 'pe06')!;
    expect(x8.cast).toBeGreaterThan(pe06.cast);
    expect(x8.breakKg).toBeGreaterThan(pe06.breakKg);
    expect(LEADERS.find((l) => l.id === 'fc22p')!.stealth).toBe(1);
    // Ids de jibioneras únicos (las nuevas no pisan a las de siempre).
    expect(new Set(JIGS.map((j) => j.id)).size).toBe(JIGS.length);
  });
});
