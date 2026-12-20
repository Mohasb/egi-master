import { describe, expect, it } from 'vitest';
import {
  accepts, addScore, botMark, botPrize, BOTS, dailyBotRule, fmtScore, isoWeek, makeBots, myRank, podiumQuip, prevWeek,
  standings, TIER_IDS, TIERS, weeklyPrize, weeklyTourney, botLine,
} from './logic';

const U = (y: number, m: number, d: number, h = 12) => Date.UTC(y, m - 1, d, h);

describe('semana ISO', () => {
  it('coincide con el calendario ISO (y con Postgres IYYY-IW)', () => {
    expect(isoWeek(U(2026, 12, 20)).key).toBe('2026-W51'); // domingo
    expect(isoWeek(U(2026, 12, 14, 0)).key).toBe('2026-W51'); // lunes 00:00
    expect(isoWeek(U(2026, 12, 13, 23)).key).toBe('2026-W50');
    expect(isoWeek(U(2021, 1, 3)).key).toBe('2020-W53');
    expect(isoWeek(U(2024, 12, 30)).key).toBe('2025-W01');
    expect(isoWeek(U(2026, 1, 1)).key).toBe('2026-W01');
  });
  it('va de lunes a lunes en UTC', () => {
    const w = isoWeek(U(2026, 12, 17));
    expect(new Date(w.start).toISOString()).toBe('2026-12-14T00:00:00.000Z');
    expect(w.end - w.start).toBe(7 * 864e5);
    expect(prevWeek(w).key).toBe('2026-W50');
  });
});

describe('torneo semanal', () => {
  it('es igual para todos en la misma semana y cambia entre semanas', () => {
    const a = weeklyTourney(isoWeek(U(2026, 12, 15)));
    const b = weeklyTourney(isoWeek(U(2026, 12, 19)));
    expect(a).toEqual(b);
    const keys = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const t = weeklyTourney(isoWeek(U(2026, 1, 5) + i * 7 * 864e5));
      keys.add(t.venue + t.rule.kind);
      if (t.rule.kind === 'jig') {
        expect(t.venue).toBe('costa');
        expect(['naranja', 'rosa']).toContain(t.rule.cloth);
      }
      expect(t.name[0].length).toBeGreaterThan(5);
    }
    expect(keys.size).toBeGreaterThan(4);
  });

  it('solo cuentan capturas válidas del sitio y la regla', () => {
    const sq = { species: 'loligo' as const, weightG: 400, method: 'costa' as const };
    expect(accepts({ kind: 'weight' }, 'costa', sq)).toBe(true);
    expect(accepts({ kind: 'weight' }, 'barco', sq)).toBe(false);
    expect(accepts({ kind: 'weight' }, 'libre', { ...sq, method: 'fondo' })).toBe(true);
    expect(accepts({ kind: 'weight' }, 'barco', { ...sq, method: 'curry' })).toBe(true);
    expect(accepts({ kind: 'count' }, 'libre', { ...sq, method: 'nasa' })).toBe(false);
    expect(accepts({ kind: 'count' }, 'libre', { ...sq, trash: 'bota' as never })).toBe(false);
    expect(accepts({ kind: 'biggest' }, 'libre', { ...sq, species: 'octopus' })).toBe(false);
    expect(accepts({ kind: 'count' }, 'libre', { ...sq, species: 'octopus' })).toBe(true);
    expect(accepts({ kind: 'jig', cloth: 'rosa' }, 'costa', sq, 'rosa')).toBe(true);
    expect(accepts({ kind: 'jig', cloth: 'rosa' }, 'costa', sq, 'naranja')).toBe(false);
  });

  it('puntúa por regla', () => {
    expect(addScore('biggest', 300, 250)).toBe(300);
    expect(addScore('biggest', 300, 512.4)).toBe(512);
    expect(addScore('weight', 300, 250)).toBe(550);
    expect(addScore('count', 3, 250)).toBe(4);
    expect(addScore('jig', 0, 250)).toBe(1);
    expect(fmtScore('weight', 2550)).toBe('2,55 kg');
    expect(fmtScore('biggest', 640)).toBe('640 g');
    expect(fmtScore('count', 7)).toBe('7');
  });

  it('premia por puesto', () => {
    expect([1, 2, 3, 4, 10, 11, 0].map(weeklyPrize)).toEqual([3000, 2000, 1200, 500, 500, 150, 0]);
  });
});

describe('torneos contra bots', () => {
  it('los bots son deterministas, distintos y del número de la categoría', () => {
    for (const t of TIER_IDS) {
      const a = makeBots(42, t);
      expect(a).toEqual(makeBots(42, t));
      expect(a).toHaveLength(TIERS[t].bots);
      expect(new Set(a.map((b) => b.def.name)).size).toBe(a.length);
      for (const b of a) for (let i = 1; i < b.catches.length; i++) expect(b.catches[i].t).toBeGreaterThanOrEqual(b.catches[i - 1].t);
    }
    expect(BOTS.length).toBeGreaterThanOrEqual(10);
  });

  it('puntuaciones creíbles: más altas en leyenda que en novato', () => {
    const avg = (t: 'novato' | 'leyenda') => {
      let n = 0;
      let k = 0;
      for (let s = 1; s <= 200; s++) for (const b of makeBots(s, t)) (n += b.catches.length), k++;
      return n / k;
    };
    const nov = avg('novato');
    const ley = avg('leyenda');
    expect(nov).toBeGreaterThan(1);
    expect(nov).toBeLessThan(4.5);
    expect(ley).toBeGreaterThan(nov * 2);
    expect(ley).toBeLessThan(14);
    // Lobo de Mar: más despacio.
    let r = 0;
    let a = 0;
    for (let s = 1; s <= 200; s++) {
      r += makeBots(s, 'medio', true).reduce((x, b) => x + b.catches.length, 0);
      a += makeBots(s, 'medio').reduce((x, b) => x + b.catches.length, 0);
    }
    expect(r).toBeLessThan(a);
  });

  it('las marcas avanzan con el tiempo y nunca bajan', () => {
    const [b] = makeBots(7, 'leyenda');
    let prev = -1;
    for (let t = 0; t <= TIERS.leyenda.durS; t += 15) {
      const m = botMark(b, t, 'weight');
      expect(m.score).toBeGreaterThanOrEqual(prev);
      prev = m.score;
    }
    expect(botMark(b, 0, 'count').n).toBe(b.catches.filter((c) => c.t <= 0).length);
  });

  it('clasificación, empates a tu favor y premios del podio', () => {
    const bots = makeBots(3, 'novato');
    const top = Math.max(...bots.map((b) => botMark(b, 300, 'count').score));
    const rows = standings(bots, 300, 'count', { score: top, n: top }, 'Tú');
    expect(myRank(rows)).toBe(1);
    const last = standings(bots, 300, 'count', { score: -1, n: 0 }, 'Tú');
    expect(myRank(last)).toBe(last.length);
    expect(botPrize('medio', 1)).toBe(TIERS.medio.prizes[0]);
    expect(botPrize('medio', 4)).toBe(0);
    for (const t of TIER_IDS) expect(TIERS[t].prizes[0]).toBeGreaterThan(TIERS[t].entry * 3);
  });

  it('regla del día por categoría y frases', () => {
    expect(dailyBotRule('2026-12-20', 'medio')).toEqual(dailyBotRule('2026-12-20', 'medio'));
    expect(['weight', 'count', 'biggest']).toContain(dailyBotRule('2026-12-21', 'leyenda').kind);
    expect(botLine('catch', BOTS[0], 0.5)[0]).toContain('Tío Bartolo');
    expect(podiumQuip(1, 6, 0.1)[0]).toMatch(/Campeón|estatua/);
    expect(podiumQuip(6, 6, 0.1)[0]).toMatch(/Último|calamares/);
  });
});

import { decodeChallenge, encodeChallenge } from './logic';
describe('retos entre amigos', () => {
  it('el código lleva categoría, sitio, regla y semilla, ida y vuelta', () => {
    const c = { tier: 'leyenda' as const, venue: 'barco' as const, kind: 'biggest' as const, seed: 4294967295 };
    const code = encodeChallenge(c);
    expect(code).toMatch(/^lbb[0-9a-z]+$/);
    expect(decodeChallenge(code)).toEqual(c);
    expect(decodeChallenge(encodeChallenge({ tier: 'novato', venue: 'costa', kind: 'count', seed: 12345 }))).toEqual({ tier: 'novato', venue: 'costa', kind: 'count', seed: 12345 });
    expect(decodeChallenge('xyz')).toBeNull();
    expect(decodeChallenge('ncw')).toBeNull();
    expect(decodeChallenge("ncw1'; drop")).toBeNull();
    expect(decodeChallenge(null)).toBeNull();
  });
  it('mismo código, mismos rivales', () => {
    const c = decodeChallenge('mcw3f2a')!;
    expect(makeBots(c.seed, c.tier)).toEqual(makeBots(c.seed, c.tier));
  });
});
