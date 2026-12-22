import { describe, it, expect } from 'vitest';
import { FishingSession, type SimEvent } from './fishing';
import { PORT_SPOT, type Spot } from './spot';
import { computeConditions } from './conditions';
import { Rng } from './rng';
import { defaultTackle } from '../data/tackle';
import type { Squid } from './squid';

const NIGHT = new Date(2026, 11, 10, 21, 0);
const DAY = new Date(2026, 11, 10, 13, 0);

/** Fondo plano de 12 m de arena bajo el barco. */
const BOAT: Spot = { ...PORT_SPOT, id: 'barco-test', kind: 'barco', tipX: 0.6, tipH: 2.8, depth: () => 12, bottom: () => 'arena', mixed: false, lights: [] };

interface Opts {
  rig?: number;
  school?: number;
  bonus?: number;
  reelSet?: number;
  t?: Date;
  arcade?: boolean;
}

/** Barco fondeado: baja el montaje, pone un banco alrededor y clava uno. */
function hooked(seed: number, o: Opts) {
  const s = new FishingSession(BOAT, defaultTackle(), { ...computeConditions(o.t ?? NIGHT), currentKn: 0 }, new Rng(seed));
  s.arcade = !!o.arcade;
  s.assist = o.arcade ? 1 : 0.35;
  s.bossChance = 0;
  s.sinkMul = 2.6;
  s.rigJigs = o.rig ?? 3;
  s.spotBonus = o.bonus ?? 2.2;
  s.dropRig();
  for (let i = 0; i < 600 && !s.onBottom; i++) s.update(1 / 30);
  const n = o.school ?? 7;
  for (let i = 0; i < n; i++) {
    const q = s.pop.spawnNear(s.jig.x + (i % 3) - 1, s.jig.y - 1 - (i % 4) * 0.5, 'loligo', 200, false);
    q.state = 'roam';
    q.interest = 0;
  }
  const main = s.pop.spawnNear(s.jig.x, s.jig.y, 'loligo', 250, false);
  (s as unknown as { startFight: (q: Squid, a: boolean) => void }).startFight(main, true);
  return s;
}

/** Pelea «de manual» (recoge cuando toca, suelta en las arrancadas) hasta el salabre. */
function fight(s: FishingSession, reelSet = 1, each?: (s: FishingSession) => void) {
  const ev: SimEvent[] = [];
  for (let i = 0; i < 60 * 120 && (s.phase === 'fight' || s.phase === 'landing'); i++) {
    if (s.phase === 'landing') {
      s.land('salabre');
      break;
    }
    s.reelSet = reelSet;
    s.reelHeld = s.fightCue > 0;
    ev.push(...s.update(1 / 60));
    each?.(s);
  }
  return ev;
}

function many(o: Opts, N = 150) {
  let multi = 0;
  let landed = 0;
  let mid = 0;
  for (let i = 0; i < N; i++) {
    const s = hooked(900 + i, o);
    const ev = fight(s, o.reelSet ?? 1);
    mid += ev.filter((e) => e.type === 'extraHooked').length;
    const c = s.pendingCatch;
    if (!c) continue;
    landed++;
    if (c.extra?.length) multi++;
  }
  return { multi: multi / Math.max(1, landed), mid };
}

describe('multi-enganche durante la subida (montaje de 3 jibioneras)', () => {
  it('con el banco cerca, durante la pelea a veces entra otro en una jibionera libre (y se ve en la captura)', { timeout: 60000 }, () => {
    let seen = 0;
    for (let i = 0; i < 80 && seen < 3; i++) {
      const s = hooked(300 + i, { reelSet: 0.4 });
      const before = s.extraHooked.length;
      const ev = fight(s, 0.4);
      const add = ev.filter((e) => e.type === 'extraHooked');
      const lost = ev.filter((e) => e.type === 'extraLost');
      if (!add.length || !s.pendingCatch) continue;
      seen++;
      // Lo que entra y lo que se suelta cuadra con la captura.
      expect(1 + (s.pendingCatch.extra?.length ?? 0)).toBe(1 + before + add.length - lost.length);
      for (const e of add) if (e.type === 'extraHooked') expect(e.count).toBeGreaterThanOrEqual(2);
      expect(s.pendingCatch.extra!.every((g) => g >= 40 && g <= 1400)).toBe(true);
    }
    expect(seen).toBeGreaterThanOrEqual(3);
  });

  it('no siempre: banco denso de noche con luz, subiendo despacio, entre un 30 y un 65 % de las capturas son dobles o triples', { timeout: 60000 }, () => {
    const r = many({ reelSet: 0.35 });
    expect(r.multi).toBeGreaterThan(0.3);
    expect(r.multi).toBeLessThan(0.65);
  });

  it('subiendo despacio entran más que recogiendo a tope', { timeout: 60000 }, () => {
    const slow = many({ reelSet: 0.35 });
    const fast = many({ reelSet: 1 });
    expect(slow.mid).toBeGreaterThan(fast.mid * 1.5);
  });

  it('con banco denso de noche entran bastantes más que de día con pocos calamares', { timeout: 60000 }, () => {
    const dense = many({ reelSet: 0.6 });
    const sparse = many({ reelSet: 0.6, school: 1, bonus: 0.8, t: DAY });
    expect(dense.multi).toBeGreaterThan(sparse.multi * 1.5);
    expect(sparse.multi).toBeLessThan(0.2);
  });

  it('con una sola jibionera (costa o lance con caña) nunca entra otro', { timeout: 60000 }, () => {
    for (let i = 0; i < 40; i++) {
      const s = hooked(50 + i, { rig: 1, reelSet: 0.35 });
      const ev = fight(s, 0.35);
      expect(ev.some((e) => e.type === 'extraHooked' || e.type === 'extraLost')).toBe(false);
      expect(s.extraHooked.length).toBe(0);
    }
  });

  it('el que entra suma peso y tirón; si tiras en rojo se suelta, se avisa y deja de contar', () => {
    const s = hooked(7, { school: 0 });
    const f = s.fight!;
    const W0 = f.W;
    const T0 = f.tearLimit;
    const q = s.pop.spawnNear(s.jig.x, s.jig.y - 1, 'loligo', 300, false);
    (s as unknown as { hookExtra: (f: unknown, q: Squid) => void }).hookExtra(f, q);
    expect(s.extraHooked).toEqual([300]);
    expect(f.W).toBeGreaterThan(W0);
    expect(f.tearLimit).toBeGreaterThan(T0);
    expect(s.extraFx).toMatchObject({ slot: 0, lost: false });
    // Tirando en rojo, el de arriba acaba soltándose (y huye: vuelve al agua).
    const ev: SimEvent[] = [];
    for (let i = 0; i < 60 * 30 && s.extraHooked.length && s.fight; i++) {
      s.fight.tau = 1.2;
      (s as unknown as { extrasHold: (f: unknown, dt: number, red: boolean, slack: boolean) => void }).extrasHold(s.fight, 1 / 60, true, false);
      ev.push(...s.update(0));
    }
    expect(s.extraHooked.length).toBe(0);
    const lost = ev.find((e) => e.type === 'extraLost');
    expect(lost).toMatchObject({ count: 1, weightG: 300 });
    expect(f.W).toBeCloseTo(W0, 5);
    expect(s.extraFx).toMatchObject({ slot: 0, lost: true });
    expect(s.pop.squids.some((x) => x.state === 'flee' && x.weightG === 300)).toBe(true);
  });

  it('si se suelta el de abajo pero hay otro clavado, la pelea sigue con ese', () => {
    const s = hooked(8, { school: 0 });
    const f = s.fight!;
    const q = s.pop.spawnNear(s.jig.x, s.jig.y - 1, 'loligo', 420, false);
    (s as unknown as { hookExtra: (f: unknown, q: Squid) => void }).hookExtra(f, q);
    const ev: SimEvent[] = [];
    const up = s.extraHooked.slice();
    expect(up).toContain(420);
    (s as unknown as { loseSquid: (k: 'tear' | 'unhooked') => void }).loseSquid('unhooked');
    ev.push(...s.update(0));
    expect(s.phase).toBe('fight');
    expect(s.fight?.squid.weightG).toBe(up[0]);
    expect(s.extraHooked).toEqual(up.slice(1));
    expect(ev.find((e) => e.type === 'extraLost')).toMatchObject({ main: true, count: up.length });
    expect(ev.some((e) => e.type === 'unhooked')).toBe(false);
  });

  it('el banco sigue al compañero clavado hacia arriba', () => {
    const s = hooked(11, { school: 6 });
    let follow = 0;
    fight(s, 1, (x) => {
      if (x.phase === 'fight') follow = Math.max(follow, x.pop.squids.filter((q) => q.escort).length);
    });
    expect(follow).toBeGreaterThanOrEqual(2);
    // Acabada la pelea, nadie sigue «escoltando».
    s.finishCatch();
    s.update(1 / 60);
    expect(s.pop.squids.some((q) => q.escort)).toBe(false);
  });
});
