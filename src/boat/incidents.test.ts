import { describe, expect, it } from 'vitest';
import { Storm, lureHit, makeNets, netDist, propellerHit } from './incidents';
import { depthAt } from './coast';
import { Rng } from '../sim/rng';

describe('imprevistos', () => {
  it('trasmallos pegados a costa y más afuera', () => {
    const nets = makeNets(11);
    expect(nets.filter((n) => n.shallow).length).toBe(4);
    expect(nets.filter((n) => !n.shallow).length).toBe(3);
  });

  it('la hélice se enreda pasando por encima de la red de costa, no lejos ni parado', () => {
    const n = makeNets(11).find((x) => x.shallow)!;
    const mx = (n.ax + n.bx) / 2;
    const mz = (n.az + n.bz) / 2;
    expect(netDist(n, mx, mz)).toBeLessThan(0.01);
    expect(propellerHit([n], mx, mz, 3)).toBe(n);
    expect(propellerHit([n], mx, mz, 0.2)).toBeNull();
    expect(propellerHit([n], mx + 40, mz + 40, 3)).toBeNull();
  });

  it('la potera se engancha en las redes con fondo', () => {
    const n = makeNets(11).find((x) => !x.shallow)!;
    const mx = (n.ax + n.bx) / 2;
    const mz = (n.az + n.bz) / 2;
    expect(depthAt(mx, mz)).toBeGreaterThan(6);
    expect(lureHit([n], mx, mz)).toBe(n);
  });

  it('la tormenta avisa, entra, da golpes de mar lejos del puerto y se va', () => {
    const s = new Storm(new Rng(1), 1);
    s.soon(1);
    const types: string[] = [];
    for (let t = 0; t < 300; t += 0.5) for (const e of s.update(0.5, true)) types.push(e.type);
    expect(types[0]).toBe('warn');
    expect(types).toContain('start');
    expect(types).toContain('wave');
    expect(types.at(-1)).toBe('end');
    expect(s.k).toBe(0);
  });
});
