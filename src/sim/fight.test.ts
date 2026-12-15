import { describe, it, expect } from 'vitest';
import { FishingSession, type FightState, type FightView, type SimEvent } from './fishing';
import { PORT_SPOT } from './spot';
import { computeConditions } from './conditions';
import { Rng } from './rng';
import { defaultTackle } from '../data/tackle';
import type { Squid } from './squid';

/**
 * Bots de pelea (WP1 de docs/diseno-pesca-costa.md, sección 7): simulan a 60 Hz cientos de peleas
 * con estrategias sencillas y comprueban las tasas de victoria y duraciones objetivo de cada modo.
 */

const NIGHT = new Date(2026, 11, 10, 21, 0);
const DT = 1 / 60;
const SEEDS = 300;

type Mode = 'arcade' | 'experto';
/** Decide si el dedo está puesto. `seen` es el estado que el bot percibe (con retraso, si lo tiene). */
type Policy = (v: FightView, seen: FightState) => boolean;

/** Ideal: suelta en el aviso de arrancada (y durante ella); en lo demás, dedo puesto. */
const ideal: Policy = (_v, st) => st !== 'avisoJet' && st !== 'arrancada';
const always: Policy = () => true;
const never: Policy = () => false;
/** Reactivo: no lee los avisos; suelta cuando VE la arrancada y vuelve a poner el dedo cuando acaba (con su retraso). */
const reactive: Policy = (_v, st) => st !== 'arrancada';

interface Result {
  win: boolean;
  lost: 'tear' | 'unhooked' | 'lineBreak' | 'timeout' | null;
  secs: number;
  torn: boolean;
  clean: boolean;
  combo: number;
  events: SimEvent['type'][];
}

function setup(mode: Mode, seed: number, weightG: number, distM: number, boss = false, drag?: number) {
  const s = new FishingSession(PORT_SPOT, defaultTackle(), computeConditions(NIGHT), new Rng(seed * 7919 + 13));
  if (drag !== undefined) s.tackle = { ...s.tackle, drag };
  s.cond = { ...s.cond, currentKn: 0 };
  s.arcade = mode === 'arcade';
  s.assist = s.arcade ? 1 : 0.35;
  s.bossChance = boss ? 1 : 0;
  s.spotBonus = 1;
  // Jibionera a distM de la orilla, a media agua.
  s.phase = 'fishing';
  const x = s.tip.x + distM;
  s.jig = { x, y: Math.min(3, PORT_SPOT.depth(x) - 0.5) };
  s.L = Math.hypot(s.jig.x - s.tip.x, s.jig.y - s.tip.y);
  const sq: Squid = { id: 1, species: 'loligo', x, y: s.jig.y, vx: 0, vy: 0, homeX: 0, homeY: 0, wx: 0, wy: 0, wt: 0, weightG, state: 'follow', interest: 1, stateT: 0, aggression: 1, cooldown: 0, excite: 1, tooFastT: 0 };
  s.pop.squids.push(sq);
  (s as unknown as { startFight: (q: Squid, a: boolean) => void }).startFight(sq, true);
  return s;
}

/** Una pelea completa con un bot. delay = retraso de reacción (s). */
function fight(mode: Mode, policy: Policy, seed: number, o: { weightG?: number; distM?: number; boss?: boolean; delay?: number; reelSet?: number } = {}): Result {
  const rng = new Rng(seed * 31 + 7);
  const weightG = o.weightG ?? Math.round(150 + rng.next() * 1050);
  const distM = o.distM ?? 15 + rng.next() * 25;
  const s = setup(mode, seed, weightG, distM, o.boss);
  s.reelSet = o.reelSet ?? 1;
  const lag = Math.round((o.delay ?? 0) / DT);
  const hist: FightState[] = [];
  const events: SimEvent['type'][] = [];
  let t = 0;
  let torn = false;
  let clean = true;
  let combo = 0;
  while (t < 240) {
    const v = s.fightView;
    if (!v) break;
    hist.push(v.state);
    const seen = hist[Math.max(0, hist.length - 1 - lag)];
    s.reelHeld = policy(v, seen);
    s.setReel(s.reelHeld ? 1 : 0);
    torn = v.torn;
    clean = v.clean;
    const ev = s.update(DT);
    for (const e of ev) {
      events.push(e.type);
      if (e.type === 'perfect') combo = Math.max(combo, e.combo);
    }
    t += DT;
    if (s.phase === 'landing') return { win: true, lost: null, secs: t, torn: s.fightView!.torn, clean: s.fightView!.clean, combo, events };
    if (ev.some((e) => e.type === 'tear' || e.type === 'unhooked' || e.type === 'lineBreak')) {
      const k = ev.find((e) => e.type === 'tear' || e.type === 'unhooked' || e.type === 'lineBreak')!.type as Result['lost'];
      return { win: false, lost: k, secs: t, torn, clean, combo, events };
    }
  }
  return { win: false, lost: 'timeout', secs: t, torn, clean, combo, events };
}

function stats(mode: Mode, policy: Policy, o: Parameters<typeof fight>[3] = {}, n = SEEDS) {
  const rs: Result[] = [];
  for (let i = 1; i <= n; i++) rs.push(fight(mode, policy, i, o));
  const wins = rs.filter((r) => r.win);
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const lost: Record<string, number> = {};
  for (const r of rs) if (r.lost) lost[r.lost] = (lost[r.lost] ?? 0) + 1;
  return {
    winRate: wins.length / rs.length,
    avgSecs: avg(wins.map((r) => r.secs)),
    tornInWins: wins.length ? wins.filter((r) => r.torn).length / wins.length : 0,
    cleanInWins: wins.length ? wins.filter((r) => r.clean).length / wins.length : 0,
    lost,
  };
}

const show = (name: string, r: ReturnType<typeof stats>) =>
  console.log(`${name.padEnd(28)} win ${(r.winRate * 100).toFixed(1)}%  avg ${r.avgSecs.toFixed(1)} s  torn ${(r.tornInWins * 100).toFixed(0)}%  clean ${(r.cleanInWins * 100).toFixed(0)}%  ${JSON.stringify(r.lost)}`);

/** FIGHT_STATS=1 npm test -- src/sim/fight.test.ts --silent=false imprime la tabla. */
const PRINT = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.FIGHT_STATS;
const report = (name: string, r: ReturnType<typeof stats>) => {
  if (PRINT) show(name, r);
  return r;
};

describe('pelea nueva: bots (300 semillas, 60 Hz)', () => {
  it('Arcade, bot ideal: gana ≥98 % y la pelea dura de media 8 a 15 s (0,15–1,2 kg, 15–40 m)', () => {
    const r = report('arcade ideal', stats('arcade', ideal));
    expect(r.winRate).toBeGreaterThanOrEqual(0.98);
    expect(r.avgSecs).toBeGreaterThanOrEqual(8);
    expect(r.avgSecs).toBeLessThanOrEqual(15);
    // Referencias del documento: 0,3 kg a 30 m ≈ 10–13 s; 1 kg ≈ 13–16 s.
    const small = report('arcade 0,3 kg 30 m', stats('arcade', ideal, { weightG: 300, distM: 30 }, 60));
    const big = report('arcade 1 kg 30 m', stats('arcade', ideal, { weightG: 1000, distM: 30 }, 60));
    expect(small.avgSecs).toBeGreaterThanOrEqual(9);
    expect(small.avgSecs).toBeLessThanOrEqual(13.5);
    expect(big.avgSecs).toBeGreaterThan(small.avgSecs);
    expect(big.avgSecs).toBeLessThanOrEqual(16.5);
  }, 60000);

  it('Lobo de Mar, bot ideal: gana ≥90 % con una media de 15 a 30 s', () => {
    const r = report('lobo ideal', stats('experto', ideal));
    expect(r.winRate).toBeGreaterThanOrEqual(0.9);
    expect(r.avgSecs).toBeGreaterThanOrEqual(15);
    expect(r.avgSecs).toBeLessThanOrEqual(30);
  }, 60000);

  it('Kraken: Arcade gana ≥85 % en 30–45 s; Lobo de Mar dura 45–70 s', () => {
    const a = report('kraken arcade ideal', stats('arcade', ideal, { boss: true }, 100));
    expect(a.winRate).toBeGreaterThanOrEqual(0.85);
    expect(a.avgSecs).toBeGreaterThanOrEqual(30);
    expect(a.avgSecs).toBeLessThanOrEqual(45);
    const l = report('kraken lobo ideal', stats('experto', ideal, { boss: true }, 100));
    expect(l.winRate).toBeGreaterThanOrEqual(0.8);
    expect(l.avgSecs).toBeGreaterThanOrEqual(45);
    expect(l.avgSecs).toBeLessThanOrEqual(70);
  }, 60000);

  it('bot «siempre pulsado»: en Arcade gana 40–85 % y casi siempre con un brazo arrancado; en Lobo de Mar <15 %', () => {
    const a = report('arcade siempre', stats('arcade', always));
    expect(a.winRate).toBeGreaterThanOrEqual(0.4);
    expect(a.winRate).toBeLessThanOrEqual(0.85);
    expect(a.tornInWins).toBeGreaterThanOrEqual(0.7);
    const l = report('lobo siempre', stats('experto', always));
    expect(l.winRate).toBeLessThan(0.15);
  }, 60000);

  it('bot «nunca pulsa»: pierde siempre por hilo flojo', () => {
    for (const m of ['arcade', 'experto'] as const) {
      const r = report(`${m} nunca`, stats(m, never));
      expect(r.winRate).toBe(0);
      expect(r.lost.unhooked).toBe(SEEDS);
    }
  }, 60000);

  it('bot que reacciona con 0,35 s de retraso: Arcade ≥90 %; Lobo de Mar 50–80 %', () => {
    // No lee los avisos: reacciona a la arrancada cuando la VE, 0,35 s tarde (y vuelve tarde a recoger).
    const a = report('arcade reactivo 0,35 s', stats('arcade', reactive, { delay: 0.35 }));
    expect(a.winRate).toBeGreaterThanOrEqual(0.9);
    const l = report('lobo reactivo 0,35 s', stats('experto', reactive, { delay: 0.35 }));
    expect(l.winRate).toBeGreaterThanOrEqual(0.5);
    expect(l.winRate).toBeLessThanOrEqual(0.8);
    // Si además lee los avisos (con el mismo retraso), le da tiempo de sobra.
    expect(stats('experto', ideal, { delay: 0.35 }, 100).winRate).toBeGreaterThanOrEqual(0.9);
  }, 60000);

  it('soltar en la ventana final del aviso es «perfecta»: suma combo y la captura sale limpia', () => {
    const perfect: Policy = (v, st) => (st === 'arrancada' ? false : st === 'avisoJet' ? v.warnLeft > 0.12 : true);
    const r = report('lobo perfecto', stats('experto', perfect, {}, 100));
    expect(r.winRate).toBeGreaterThanOrEqual(0.95);
    expect(r.cleanInWins).toBeGreaterThanOrEqual(0.9);
    const one = fight('experto', perfect, 3);
    expect(one.combo).toBeGreaterThanOrEqual(2);
    expect(one.events).toContain('perfect');
    // Las sueltas perfectas cansan al calamar: la pelea es más corta que soltando pronto.
    expect(r.avgSecs).toBeLessThan(stats('experto', ideal, {}, 100).avgSecs);
  }, 60000);
});

describe('pelea nueva: reglas', () => {
  it('la primera tras clavar siempre es un aviso de arrancada, con el aviso largo del modo', () => {
    for (const m of ['arcade', 'experto'] as const) {
      const s = setup(m, 1, 300, 25);
      const v = s.fightView!;
      expect(v.state).toBe('avisoJet');
      expect(v.warnLeft).toBeCloseTo(m === 'arcade' ? 1.0 : 0.55, 5);
    }
  });

  it('emite los eventos del contrato: warn, jet, perfect, tornArm, exhausted', () => {
    const seen = new Set<string>();
    for (let i = 1; i <= 20; i++) {
      for (const e of fight('arcade', ideal, i).events) seen.add(e);
      for (const e of fight('arcade', always, i).events) seen.add(e);
      for (const e of fight('experto', (v, st) => (st === 'arrancada' ? false : st === 'avisoJet' ? v.warnLeft > 0.12 : true), i).events) seen.add(e);
    }
    for (const t of ['warn', 'jet', 'perfect', 'tornArm', 'exhausted']) expect(seen).toContain(t);
    for (const t of ['knot', 'castBreak', 'fightJerk']) expect(seen).not.toContain(t);
  }, 30000);

  it('el jefe pasa por las tres fases (tinta al 33 %, furia al 66 %)', () => {
    const r = fight('arcade', ideal, 5, { boss: true });
    expect(r.win).toBe(true);
    expect(r.events).toContain('bossInk');
    expect(r.events.filter((e) => e === 'bossPhase')).toHaveLength(2);
  });

  it('red de seguridad en Arcade: una sola vez por pelea, con cámara lenta', () => {
    let rescues = 0;
    let fights = 0;
    for (let i = 1; i <= 40; i++) {
      const s = setup('arcade', i, 400, 30);
      let n = 0;
      let slow = false;
      for (let t = 0; t < 60 && s.fightView; t += DT) {
        s.reelHeld = true;
        for (const e of s.update(DT)) if (e.type === 'rescue') n++;
        if (s.slowMo < 1) slow = true;
      }
      expect(n).toBeLessThanOrEqual(1);
      if (n) expect(slow).toBe(true);
      rescues += n;
      fights++;
    }
    expect(rescues).toBeGreaterThan(0);
    expect(fights).toBe(40);
    // En Lobo de Mar no hay red.
    for (let i = 1; i <= 10; i++) expect(fight('experto', always, i).events).not.toContain('rescue');
  });

  it('Arcade no rompe la línea; Lobo de Mar con el freno a tope y recogiendo en las arrancadas, sí', () => {
    for (let i = 1; i <= 50; i++) expect(fight('arcade', always, i).events).not.toContain('lineBreak');
    let breaks = 0;
    for (let i = 1; i <= 30; i++) {
      const s0 = setup('experto', i, 200, 30, false, 2.5);
      let lost = false;
      for (let t = 0; t < 60 && s0.fightView && !lost; t += DT) {
        s0.reelHeld = true;
        if (s0.update(DT).some((e) => e.type === 'lineBreak')) lost = true;
      }
      if (lost) breaks++;
    }
    expect(breaks).toBeGreaterThanOrEqual(10);
  });

  it('en Lobo de Mar un freno suave da más margen al recoger en la arrancada (τ más baja)', () => {
    const tauIn = (drag: number) => {
      const s = setup('experto', 2, 600, 30, false, drag);
      let max = 0;
      for (let t = 0; t < 3 && s.fightView; t += DT) {
        s.reelHeld = true;
        s.update(DT);
        const v = s.fightView;
        if (v?.state === 'arrancada') max = Math.max(max, v.tau);
      }
      return max;
    };
    expect(tauIn(0.3)).toBeLessThan(tauIn(1.5) - 0.1);
  });

  it('el tutorial (forgiving) nunca pierde, ni con el bot que nunca pulsa ni con el que siempre pulsa', () => {
    for (const p of [never, always, ideal]) {
      for (let i = 1; i <= 15; i++) {
        const s = setup('arcade', i, 300, 25);
        s.forgiving = true;
        let lost = false;
        for (let t = 0; t < 30 && s.phase === 'fight'; t += DT) {
          const v = s.fightView!;
          s.reelHeld = p(v, v.state);
          if (s.update(DT).some((e) => e.type === 'tear' || e.type === 'unhooked' || e.type === 'lineBreak' || e.type === 'tornArm')) lost = true;
          expect(s.fightView ? s.fightView.tau : 0).toBeLessThanOrEqual(0.98 + 1e-9);
        }
        expect(lost).toBe(false);
      }
    }
  });

  it('fightView devuelve siempre el mismo objeto (sin basura por frame) y null fuera de la pelea', () => {
    const s = setup('arcade', 1, 300, 25);
    const a = s.fightView;
    s.update(DT);
    expect(s.fightView).toBe(a);
    s.reset();
    expect(s.fightView).toBeNull();
  });

  it('la captura lleva calidad, limpia, brazo, combo, clavada perfecta y modo', () => {
    const s = setup('experto', 4, 300, 20);
    let c: import('./fishing').Catch | null = null;
    for (let t = 0; t < 90 && !c; t += DT) {
      const v = s.fightView;
      if (v) s.reelHeld = v.state === 'arrancada' ? false : v.state === 'avisoJet' ? v.warnLeft > 0.12 : true;
      if (s.phase === 'landing') s.land('salabre');
      for (const e of s.update(DT)) if (e.type === 'landed') c = e.catch;
    }
    expect(c).not.toBeNull();
    expect(c!.mode).toBe('realista');
    expect(c!.quality).toBe(3);
    expect(c!.clean).toBe(true);
    expect(c!.torn).toBe(false);
    expect(c!.combo).toBeGreaterThanOrEqual(1);
    expect(c!.perfectStrike).toBe(false);
  });
});
