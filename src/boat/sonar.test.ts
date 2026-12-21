import { describe, it, expect } from 'vitest';
import { echoLevel, sonarRange, gridStep, visibleCols, ECHO_COLORS } from './sonar';

describe('sonda', () => {
  it('el color del eco sube con la intensidad (verde, amarillo, naranja, rojo)', () => {
    expect(echoLevel(0)).toBe(0);
    expect(echoLevel(0.3)).toBe(1);
    expect(echoLevel(0.5)).toBe(2);
    expect(echoLevel(0.9)).toBe(3);
    let prev = 0;
    for (let k = 0; k <= 1; k += 0.05) {
      const l = echoLevel(k);
      expect(l).toBeGreaterThanOrEqual(prev);
      expect(l).toBeLessThan(ECHO_COLORS.length);
      prev = l;
    }
  });

  it('la escala deja el fondo dentro y va a escalones de 5 m', () => {
    for (const d of [0, 1.8, 4.9, 8.5, 12, 23, 41]) {
      const r = sonarRange(d);
      expect(r % 5).toBe(0);
      expect(r).toBeGreaterThan(d);
      expect(r).toBeGreaterThanOrEqual(5);
    }
    expect(sonarRange(8.5)).toBe(10);
  });

  it('la rejilla tiene pocas marcas legibles', () => {
    for (const r of [5, 10, 15, 20, 30, 50, 80]) {
      const n = Math.floor(r / gridStep(r));
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(6);
    }
  });

  it('las columnas visibles dependen del ancho y no pasan del historial', () => {
    expect(visibleCols(90, 150)).toBeLessThan(visibleCols(350, 150));
    expect(visibleCols(2000, 150)).toBe(150);
    expect(visibleCols(10, 150)).toBeGreaterThanOrEqual(24);
  });
});

describe('sonda en una franja baja', () => {
  it('las marcas de la escala no se amontonan aunque el ecograma sea bajo', () => {
    for (const r of [5, 10, 15, 20, 30, 50]) {
      for (const px of [56, 70, 90, 140]) {
        const st = gridStep(r, px);
        expect((st / r) * px).toBeGreaterThanOrEqual(17);
        // Siempre queda al menos una marca dentro.
        expect(st).toBeLessThan(r);
      }
    }
  });
  it('con alto de sobra, el paso es el de siempre', () => {
    for (const r of [5, 10, 15, 20, 30, 50, 80]) expect(gridStep(r, 400)).toBe(gridStep(r));
  });
});
