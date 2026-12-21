import { describe, it, expect } from 'vitest';
import { FishingSession, type SimEvent } from './fishing';
import { PORT_SPOT } from './spot';
import { computeConditions } from './conditions';
import { Rng } from './rng';
import { defaultTackle } from '../data/tackle';

const NIGHT = new Date(2026, 11, 10, 21, 0);

/** Barco fondeado sobre un fondo plano de 12 m, con el montaje de 3 jibioneras y plomo. */
function boatSession() {
  const spot = { ...PORT_SPOT, id: 'barco-test', kind: 'barco' as const, tipX: 0.6, tipH: 2.8, depth: () => 12, bottom: () => 'arena' as const, mixed: false };
  const s = new FishingSession(spot, defaultTackle(), { ...computeConditions(NIGHT), currentKn: 0 }, new Rng(3));
  s.assist = 0;
  s.bossChance = 0;
  s.sinkMul = 2.5;
  s.rigJigs = 3;
  s.spotBonus = 0;
  return s;
}

function run(s: FishingSession, secs: number, dt = 1 / 60) {
  const all: SimEvent[] = [];
  for (let t = 0; t < secs; t += dt) all.push(...s.update(dt));
  return all;
}

describe('barco fondeado: soltar hilo', () => {
  it('tras recoger unos metros, «Soltar» abre el carrete y el montaje vuelve al fondo', () => {
    const s = boatSession();
    s.dropRig();
    run(s, 20);
    expect(s.jig.y).toBeGreaterThan(11.5);
    // En el fondo no hace falta soltar.
    expect(s.canFreeSpool).toBe(false);
    expect(s.freeSpoolDown()).toBe(false);
    // Recoge unos metros: el hilo se acorta y ya no baja solo.
    s.setReel(1);
    run(s, 4);
    s.setReel(0);
    run(s, 3);
    expect(s.jig.y).toBeLessThan(10);
    expect(s.phase).toBe('fishing');
    expect(s.canFreeSpool).toBe(true);
    // Soltar: baja otra vez hasta el fondo y avisa al tocarlo.
    expect(s.freeSpoolDown()).toBe(true);
    expect(s.canFreeSpool).toBe(false);
    const ev = run(s, 12);
    expect(ev.some((e) => e.type === 'bottom')).toBe(true);
    expect(s.jig.y).toBeGreaterThan(11.5);
    // Al tocar fondo el carrete se cierra: recoger vuelve a subirlo.
    s.setReel(1);
    run(s, 2);
    expect(s.jig.y).toBeLessThan(11.5);
  });

  it('sin el montaje en el agua no hay nada que soltar', () => {
    const s = boatSession();
    expect(s.canFreeSpool).toBe(false);
    expect(s.freeSpoolDown()).toBe(false);
    expect(s.phase).toBe('idle');
  });
});
