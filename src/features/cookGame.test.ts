import { describe, expect, it } from 'vitest';
import { CookGame, CUT_MARKS, HEAT_ZONE, chefTip } from './cookGame';

const DT = 1 / 60;

/** Bot: corta cuando el cuchillo pasa cerca de la marca y lleva el fuego a un objetivo. */
function play(opts: { cutTol: number; heatTarget: number; flip: boolean }) {
  const g = new CookGame();
  let t = 0;
  while (g.phase !== 'done' && t < 60) {
    if (g.phase === 'cut') {
      const pending = CUT_MARKS.filter((m) => !g.cuts.some((c) => c.pos === m));
      if (pending.some((m) => Math.abs(m - g.knife) < opts.cutTol)) g.tap();
    } else if (g.phase === 'fry') {
      g.holding = g.heat < opts.heatTarget;
      if (g.flipAsk && opts.flip) g.tap();
    }
    g.update(DT);
    t += DT;
  }
  return { g, t };
}

describe('minijuego de cocina', () => {
  it('un buen cocinero saca «perfecto» en menos de 20 s', () => {
    const { g, t } = play({ cutTol: 0.012, heatTarget: (HEAT_ZONE[0] + HEAT_ZONE[1]) / 2, flip: true });
    expect(g.cuts.every((c) => c.hit === 'perfect')).toBe(true);
    expect(g.flipped).toBe(true);
    expect(g.grade).toBe('perfecto');
    expect(t).toBeLessThan(20);
    expect(t).toBeGreaterThan(6);
  });

  it('a todo fuego se quema y sin darle la vuelta se pasa', () => {
    const { g } = play({ cutTol: 0.012, heatTarget: 1.1, flip: false });
    expect(g.burn).toBeGreaterThan(1);
    expect(g.grade).toBe('pasado');
  });

  it('cortes torcidos y fuego flojo dan como mucho «bien»', () => {
    const { g } = play({ cutTol: 0.2, heatTarget: 0.35, flip: true });
    expect(g.grade).not.toBe('perfecto');
  });

  it('la propina crece con la nota', () => {
    expect(chefTip('perfecto', 500)).toBeGreaterThan(chefTip('bien', 500));
    expect(chefTip('pasado', 500)).toBe(0);
  });
});
