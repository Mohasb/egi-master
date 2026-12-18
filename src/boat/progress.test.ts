import { describe, expect, it } from 'vitest';
import { applyEvent, claimable, dailyMissions, ensureBoat, freshBoat, refreshMissions, upgradePrice } from './progress';
import type { Catch } from '../sim/fishing';

const squid = (o: Partial<Catch> = {}): Catch => ({ species: 'loligo', weightG: 300, mantleCm: 15, x: 10, depth: 5, time: new Date(), ...o });

describe('progreso del barco', () => {
  it('tres encargos por día, iguales para el mismo día', () => {
    expect(dailyMissions('2026-12-18')).toEqual(dailyMissions('2026-12-18'));
    expect(dailyMissions('2026-12-18')).toHaveLength(3);
  });

  it('se renuevan al cambiar de día', () => {
    const b = freshBoat();
    expect(refreshMissions(b, new Date(2026, 11, 18))).toBe(true);
    expect(refreshMissions(b, new Date(2026, 11, 18, 23))).toBe(false);
    expect(refreshMissions(b, new Date(2026, 11, 19))).toBe(true);
    expect(b.prog).toEqual([0, 0, 0]);
  });

  it('cuenta capturas según el método y avisa al completar', () => {
    const b = freshBoat();
    b.missions = [
      { kind: 'squid', n: 3, reward: 50 },
      { kind: 'triple', n: 1, reward: 300 },
      { kind: 'curry', n: 1, reward: 100 },
    ];
    b.prog = [0, 0, 0];
    b.claimed = [false, false, false];
    expect(applyEvent(b, { type: 'catch', c: squid({ method: 'fondo' }), count: 3, night: false })).toEqual([0, 1]);
    expect(applyEvent(b, { type: 'catch', c: squid({ method: 'curry' }), count: 1, night: false })).toEqual([2]);
    expect(claimable(b)).toEqual([0, 1, 2]);
  });

  it('pulpo y sepia cuentan como captura a fondo, no como calamar', () => {
    const b = freshBoat();
    b.missions = [
      { kind: 'benthic', n: 1, reward: 1 },
      { kind: 'squid', n: 1, reward: 1 },
    ];
    b.prog = [0, 0];
    b.claimed = [false, false];
    applyEvent(b, { type: 'catch', c: squid({ species: 'octopus' }), count: 1, night: true });
    expect(b.prog).toEqual([1, 0]);
  });

  it('precios del astillero y partidas viejas', () => {
    const b = ensureBoat({});
    expect(upgradePrice(b, 'motor')).toBe(400);
    b.up.motor = 2;
    expect(upgradePrice(b, 'motor')).toBeNull();
  });
});
