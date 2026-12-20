import { describe, it, expect } from 'vitest';
import { planHalos, haloSpots, driftOffset, clockStep, warpRoom, MAX_HALOS, DRIFT_M, WARP_RATE, CLOCK_END } from './halos';

const AREA = { x0: -400, x1: 400, z0: -100, z1: 350 };
const schools = [
  { x: 0, z: 0, r: 12 },
  { x: 120, z: 40, r: 10 },
  { x: -150, z: 200, r: 15 },
];
const water = (x: number, z: number) => z > -80 && Math.abs(x) < 390;

describe('halos', () => {
  it('no marcan el centro exacto del banco y son más grandes que él', () => {
    const plan = planHalos(schools, 3, 0, water, AREA);
    plan.offs.forEach((o, i) => {
      const d = Math.hypot(o.dx, o.dz);
      expect(d).toBeGreaterThan(schools[i].r * 0.2);
      expect(o.grow).toBeGreaterThan(1.3);
    });
  });

  it('hay zonas vacías lejos de los bancos, menos con más precisión', () => {
    const lobo = planHalos(schools, 3, 0, water, AREA);
    const grumete = planHalos(schools, 3, 1, water, AREA);
    expect(lobo.decoys.length).toBeGreaterThan(grumete.decoys.length);
    expect(grumete.decoys.length).toBeGreaterThan(0);
    for (const d of lobo.decoys) for (const s of schools) expect(Math.hypot(d.x - s.x, d.z - s.z)).toBeGreaterThanOrEqual(50);
  });

  it('el brillo no depende de la fuerza del banco y está acotado', () => {
    const plan = planHalos(schools, 9, 0.5, water, AREA);
    for (const o of plan.offs) {
      expect(o.k).toBeGreaterThanOrEqual(0.55);
      expect(o.k).toBeLessThanOrEqual(1);
    }
  });

  it('solo pinta los más cercanos y siguen al banco si se mueve', () => {
    const plan = planHalos(schools, 1, 0, water, AREA);
    const a = haloSpots(schools, plan, 0, 0);
    expect(a.length).toBeLessThanOrEqual(MAX_HALOS);
    const moved = schools.map((s) => ({ ...s }));
    moved[0].x += 30;
    const b = haloSpots(moved, plan, 0, 0);
    const h0 = a.find((h) => Math.abs(h.x - (schools[0].x + plan.offs[0].dx)) < 1e-6);
    const h1 = b.find((h) => Math.abs(h.x - (moved[0].x + plan.offs[0].dx)) < 1e-6);
    expect(h0).toBeTruthy();
    expect(h1).toBeTruthy();
    expect(haloSpots(schools, plan, 5000, 5000).length).toBe(0);
  });

  it('la deriva es suave y acotada', () => {
    for (let i = 0; i < 6; i++) {
      const a = driftOffset(i, 19 * 60);
      const b = driftOffset(i, 19 * 60 + 1);
      expect(Math.hypot(a.dx, a.dz)).toBeLessThanOrEqual(DRIFT_M * 1.3);
      expect(Math.hypot(b.dx - a.dx, b.dz - a.dz)).toBeLessThan(1.5);
    }
    // En una hora el banco se ha movido de verdad.
    const a = driftOffset(2, 19 * 60);
    const b = driftOffset(2, 20 * 60);
    expect(Math.hypot(b.dx - a.dx, b.dz - a.dz)).toBeGreaterThan(5);
  });
});

describe('pasar el tiempo', () => {
  it('sin adelantar, un minuto cada 4 s', () => {
    const r = clockStep(1200, 4, null);
    expect(r.min).toBeCloseTo(1201);
    expect(r.target).toBeNull();
  });

  it('adelanta rápido hasta la hora pedida y para', () => {
    let st = { min: 1200, target: 1260 as number | null };
    let t = 0;
    while (st.target !== null && t < 10) {
      st = clockStep(st.min, 0.1, st.target);
      t += 0.1;
    }
    expect(st.min).toBeCloseTo(1260);
    expect(t).toBeLessThan(60 / WARP_RATE + 0.3);
  });

  it('no pasa de la noche cerrada', () => {
    const r = clockStep(CLOCK_END - 10, 5, CLOCK_END + 60);
    expect(r.min).toBe(CLOCK_END);
    expect(r.target).toBeNull();
    expect(warpRoom(CLOCK_END)).toBe(0);
    expect(warpRoom(CLOCK_END - 30)).toBe(30);
  });
});
