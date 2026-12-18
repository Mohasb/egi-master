import { describe, expect, it } from 'vitest';
import { makeRivals, occupied, stepRivals } from './rivals';
import { makeSchools } from './coast';
import { Rng } from '../sim/rng';

describe('barcos rivales', () => {
  it('van de banco en banco y sacan calamares', () => {
    const rng = new Rng(3);
    const schools = makeSchools(5);
    const rs = makeRivals({ x: 24, z: -30 }, rng);
    let anchoredAtSchool = 0;
    for (let t = 0; t < 1200; t += 0.1) {
      stepRivals(rs, schools, 0.1, rng, 1, -1);
      if (rs.some((r) => r.state === 'anchor' && r.target >= 0)) anchoredAtSchool++;
    }
    expect(anchoredAtSchool).toBeGreaterThan(1000);
    const total = rs.reduce((a, r) => a + r.catches, 0);
    expect(total).toBeGreaterThan(2);
    expect(total).toBeLessThan(40);
  });

  it('un banco con un rival fondeado está ocupado', () => {
    const rs = makeRivals({ x: 0, z: 0 }, new Rng(1));
    expect(occupied(rs, rs[0].x + 5, rs[0].z)).toBe(true);
    expect(occupied(rs, 500, 500)).toBe(false);
  });
});
