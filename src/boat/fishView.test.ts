import { describe, it, expect } from 'vitest';
import { hash1, squidLen, exciteLevel, mixHex, dayMix, creatureLen } from './fishView';

describe('vista de pesca (lógica pura)', () => {
  it('el ruido del fondo es estable y está en 0..1', () => {
    for (let i = -50; i < 50; i++) {
      const h = hash1(i);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
      expect(hash1(i)).toBe(h);
    }
  });

  it('el calamar grande se dibuja más grande, con tope', () => {
    expect(squidLen(400)).toBeGreaterThan(squidLen(100));
    expect(squidLen(5000)).toBe(squidLen(100000));
    expect(squidLen(-10)).toBe(squidLen(0));
  });

  it('la excitación se cuantiza a 9 niveles', () => {
    expect(exciteLevel(0)).toBe(0);
    expect(exciteLevel(1)).toBe(8);
    expect(exciteLevel(2)).toBe(8);
    expect(exciteLevel(-1)).toBe(0);
    expect(exciteLevel(0.5)).toBe(4);
  });

  it('cada especie con su tamaño: la sepiola diminuta, potas y pulpos grandes, siempre con tope', () => {
    expect(creatureLen('sepiola', 6)).toBeLessThan(creatureLen('alloteuthis', 14));
    expect(creatureLen('alloteuthis', 14)).toBeLessThan(creatureLen('loligo', 14));
    expect(creatureLen('todarodes', 1500)).toBeGreaterThan(creatureLen('loligo', 300));
    expect(creatureLen('octopus', 2000)).toBeGreaterThan(creatureLen('eledoneMoschata', 300));
    for (const sp of ['loligo', 'alloteuthis', 'sepia', 'octopus', 'todarodes', 'illex', 'eledoneCirrhosa', 'eledoneMoschata', 'sepiola'] as const) {
      expect(creatureLen(sp, 1e6)).toBeLessThanOrEqual(62);
      expect(creatureLen(sp, 0)).toBeGreaterThan(10);
    }
  });

  it('mezcla colores de la luz del día', () => {
    expect(mixHex('#000000', '#ffffff', 0)).toBe('rgb(0,0,0)');
    expect(mixHex('#000000', '#ffffff', 1)).toBe('rgb(255,255,255)');
    expect(mixHex('#ff0000', '#0000ff', 0.5)).toBe('rgb(128,0,128)');
    const p = ['#000000', '#808080', '#ffffff'] as const;
    expect(dayMix(p, 0)).toBe('rgb(0,0,0)');
    expect(dayMix(p, 0.5)).toBe('rgb(128,128,128)');
    expect(dayMix(p, 1)).toBe('rgb(255,255,255)');
  });
});
