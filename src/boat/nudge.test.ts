import { describe, it, expect } from 'vitest';
import { idleSteer, nudgeSpeed, NUDGE_V, IDLE_TURN, viewToWorld, worldToView, squidAhead } from './nudge';

const run = (h: number, v: number, sx: number, sy: number, secs: number) => {
  let st = { heading: h, speed: v, dir: 0 as -1 | 0 | 1 };
  for (let t = 0; t < secs; t += 1 / 60) st = idleSteer(st.heading, st.speed, sx, sy, 1 / 60);
  return st;
};

describe('moverse pescando con el mando del barco', () => {
  it('mando hacia la proa: avanza al ralentí, sin pasarse', () => {
    const st = run(0, 0, 0, 1, 5);
    expect(st.speed).toBeCloseTo(NUDGE_V, 3);
    expect(st.heading).toBeCloseTo(0, 6);
    expect(st.dir).toBe(1);
  });

  it('mando hacia la popa: marcha atrás sin dar la vuelta', () => {
    const st = run(0, 0, 0, -1, 5);
    expect(st.speed).toBeLessThan(0);
    expect(st.speed).toBeGreaterThanOrEqual(-NUDGE_V);
    expect(st.heading).toBeCloseTo(0, 6);
    expect(st.dir).toBe(-1);
  });

  it('mando de costado: gira despacio hacia allí', () => {
    const st = run(0, 0, 1, 0, 1);
    expect(st.heading).toBeGreaterThan(0);
    expect(st.heading).toBeLessThanOrEqual(IDLE_TURN * 1.01);
    const st2 = run(0, 0, 1, 0, 12);
    expect(st2.heading).toBeCloseTo(Math.PI / 2, 2);
  });

  it('soltar el mando: para solo (igual que el ralentí)', () => {
    const st = run(0, NUDGE_V, 0, 0, 4);
    expect(st.speed).toBe(0);
    expect(st.dir).toBe(0);
    expect(idleSteer(0, 0.5, 0.05, 0.05, 0.1).speed).toBeCloseTo(nudgeSpeed(0.5, 0, 0.1));
  });
});

describe('flechas de la ventana de pesca', () => {
  it('la derecha de la ventana es el costado de estribor (rumbo + 90°)', () => {
    // Barco al norte (rumbo 0): la ventana mira al este (+x).
    const e = viewToWorld(Math.PI / 2, 5);
    expect(e.dx).toBeCloseTo(5, 6);
    expect(e.dz).toBeCloseTo(0, 6);
    // Barco al este: la ventana mira al sur (-z).
    const s = viewToWorld(Math.PI, 2);
    expect(s.dx).toBeCloseTo(0, 6);
    expect(s.dz).toBeCloseTo(-2, 6);
    // Hacia la izquierda, al revés.
    expect(viewToWorld(Math.PI / 2, -3).dx).toBeCloseTo(-3, 6);
  });

  it('ida y vuelta: lo que se mueve el barco en el mundo es lo que se mueve en la ventana', () => {
    for (const side of [0, 0.7, 2.1, -1.3]) {
      const w = viewToWorld(side, 4.2);
      expect(worldToView(side, w.dx, w.dz)).toBeCloseTo(4.2, 6);
      // Avanzar por la proa no mueve nada en la ventana.
      const bow = side - Math.PI / 2;
      expect(worldToView(side, Math.sin(bow) * 3, Math.cos(bow) * 3)).toBeCloseTo(0, 6);
    }
  });

  it('avisa de los calamares que se ven más allá del aparejo, no de los que ya están a tiro', () => {
    expect(squidAhead([2, 3], 1, 14)).toBe(false);
    expect(squidAhead([2, 9], 1, 14)).toBe(true);
    // Fuera de la ventana no cuentan.
    expect(squidAhead([30], 1, 14)).toBe(false);
    // Con el aparejo lanzado lejos, lo que queda cerca de él no está «más allá».
    expect(squidAhead([12], 10, 16)).toBe(false);
  });
});
