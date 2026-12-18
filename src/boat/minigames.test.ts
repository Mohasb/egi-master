import { describe, expect, it } from 'vitest';
import { LampGame, PotGame, rollPot } from './minigames';
import { Rng } from '../sim/rng';

describe('minijuegos del barco', () => {
  it('foco: seguir al banco lo sube; dejar la luz quieta lejos, no', () => {
    const good = new LampGame(new Rng(4));
    while (!good.done) {
      good.aim = good.sx;
      good.update(1 / 30);
    }
    const bad = new LampGame(new Rng(4));
    while (!bad.done) {
      bad.aim = bad.sx > 0.5 ? 0 : 1;
      bad.update(1 / 30);
    }
    expect(good.score()).toBeGreaterThan(0.7);
    expect(bad.score()).toBeLessThan(0.25);
  });

  it('nasa: tocar en la zona la sube; tocar a lo loco, no', () => {
    const g = new PotGame(new Rng(2));
    while (!g.done) {
      if (Math.abs(g.mark - g.zc) < g.zw * 0.6) g.tap();
      g.update(1 / 60);
    }
    expect(g.won).toBe(true);
    const b = new PotGame(new Rng(2));
    let k = 0;
    while (!b.done) {
      if (k++ % 7 === 0) b.tap();
      b.update(1 / 60);
    }
    expect(b.won).toBe(false);
  });

  it('el botín de la nasa es variado', () => {
    const rng = new Rng(9);
    const kinds = new Set(Array.from({ length: 200 }, () => rollPot(rng, 0).kind));
    expect(kinds.size).toBe(4);
  });
});

import { PropGame } from './minigames';
describe('hélice', () => {
  it('cortar cruzando todos los hilos la limpia; sin cortar, se acaba el aire', () => {
    const g = new PropGame(new Rng(5));
    for (let i = 0; i < 40 && !g.done; i++) {
      const a = (i / 40) * Math.PI;
      g.slash(0.5 - Math.cos(a) * 0.05, 0.5 - Math.sin(a) * 0.05, 0.5 + Math.cos(a + 1.57) * 0.5, 0.5 + Math.sin(a + 1.57) * 0.5);
      g.slash(0.1, 0.1 + i * 0.02, 0.9, 0.12 + i * 0.02);
      g.slash(0.1 + i * 0.02, 0.1, 0.12 + i * 0.02, 0.9);
    }
    expect(g.won).toBe(true);
    const b = new PropGame(new Rng(5));
    for (let t = 0; t < 20; t += 0.1) b.update(0.1);
    expect(b.done && !b.won).toBe(true);
  });
});
