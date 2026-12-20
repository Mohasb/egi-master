import { describe, it, expect } from 'vitest';
import { idleSteer, nudgeSpeed, NUDGE_V, IDLE_TURN } from './nudge';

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
