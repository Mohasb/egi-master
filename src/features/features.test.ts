import { describe, it, expect } from 'vitest';
import type { Catch } from '../sim/fishing';
import { dailyTasks, taskDone, taskComplete, claimTask, claimChest, seeded, CHEST_REWARD, STREAK_REWARD } from './daily';
import { ACHIEVEMENTS, syncAchievements, claimAchievement } from './achievements';
import { dayKey, ensureDay, emptyProg, observe, snapOf, prevDay, type FeatSave } from './state';

const DAY = new Date(2026, 11, 14, 10, 0);
const NIGHT = new Date(2026, 11, 14, 22, 0);
const sq = (weightG: number, time = DAY, extra: Partial<Catch> = {}): Catch => ({ species: 'loligo', weightG, mantleCm: 15, x: 10, depth: 3, time, ...extra });
const mk = (o: Partial<FeatSave> = {}): FeatSave => ({ catches: [], cleaned: 0, reputation: 50, doblones: 100, ...o });

describe('retos del día', () => {
  it('la semilla es estable', () => {
    const a = seeded('2026-12-14');
    const b = seeded('2026-12-14');
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('mismos 3 retos para la misma fecha y distintos otros días', () => {
    const a = dailyTasks('2026-12-14');
    expect(a).toHaveLength(3);
    expect(dailyTasks('2026-12-14')).toEqual(a);
    const sigs = new Set(Array.from({ length: 30 }, (_, i) => JSON.stringify(dailyTasks(dayKey(new Date(2026, 0, 1 + i))))));
    expect(sigs.size).toBeGreaterThan(20);
  });

  it('nunca repite grupo y los objetivos son razonables', () => {
    for (let i = 0; i < 365; i++) {
      const ts = dailyTasks(dayKey(new Date(2026, 0, 1 + i)));
      expect(ts).toHaveLength(3);
      const kinds = ts.map((x) => x.kind);
      expect(new Set(kinds).size).toBe(3);
      expect(kinds.includes('squid') && kinds.includes('catches')).toBe(false);
      expect(kinds.includes('release') && kinds.includes('releaseSmall')).toBe(false);
      for (const x of ts) {
        expect(x.goal).toBeGreaterThan(0);
        expect(x.reward).toBeGreaterThan(0);
        expect(x.t[0].length).toBeGreaterThan(5);
        if (x.kind === 'squid') expect(x.goal).toBeLessThanOrEqual(5);
        if (x.kind === 'big') expect(x.goal).toBeLessThanOrEqual(500);
      }
    }
  });

  it('el progreso sale del estado del día', () => {
    const p = { ...emptyProg(), squid: 2, maxSquidG: 320, zones: ['cala' as const] };
    expect(taskDone({ kind: 'squid', goal: 3, reward: 1, t: ['', ''] }, p)).toBe(2);
    expect(taskComplete({ kind: 'big', goal: 300, reward: 1, t: ['', ''] }, p)).toBe(true);
    expect(taskComplete({ kind: 'big', goal: 400, reward: 1, t: ['', ''] }, p)).toBe(false);
    expect(taskComplete({ kind: 'zone', zone: 'cala', goal: 1, reward: 1, t: ['', ''] }, p)).toBe(true);
    expect(taskComplete({ kind: 'zone', zone: 'punta', goal: 1, reward: 1, t: ['', ''] }, p)).toBe(false);
  });

  it('el vigía apunta capturas, noche, zona, basura y deduce las sueltas', () => {
    const s = mk({ placeId: 'cala-posidonia' });
    let snap = snapOf(s);
    // Se la queda (cobra, reputación igual).
    s.catches.push(sq(350, NIGHT));
    s.doblones += 43;
    snap = observe(s, snap, DAY).snap;
    expect(s.daily!.prog).toMatchObject({ squid: 1, catches: 1, night: 1, maxSquidG: 350, released: 0, zones: ['cala'] });
    // Suelta una pequeña (+3 de reputación, sin cobrar).
    s.catches.push(sq(60));
    s.reputation += 3;
    snap = observe(s, snap, DAY).snap;
    expect(s.daily!.prog).toMatchObject({ released: 1, releasedSmall: 1, squid: 2 });
    // Se queda una pequeña (-4).
    s.catches.push(sq(60));
    s.reputation -= 4;
    snap = observe(s, snap, DAY).snap;
    expect(s.daily!.prog.released).toBe(1);
    // Basura.
    s.cleaned += 2;
    snap = observe(s, snap, DAY).snap;
    expect(s.daily!.prog.trash).toBe(2);
    expect(s.fstats).toMatchObject({ released: 1, releasedSmall: 1, squid: 3, zones: ['cala'] });
    // Con la reputación al 100, soltar no la sube: se deduce porque no se cobra.
    s.reputation = 100;
    snap = snapOf(s);
    s.catches.push(sq(300));
    snap = observe(s, snap, DAY).snap;
    expect(s.daily!.prog.released).toBe(2);
  });

  it('cobrar: solo cumplidos, una vez; cofre con los tres y racha', () => {
    const s = mk();
    const d = ensureDay(s, DAY);
    const ts = dailyTasks(d.day);
    expect(claimTask(s, 0, DAY)).toBe(0);
    // Cumple todo a lo bruto.
    Object.assign(d.prog, { squid: 9, catches: 9, maxSquidG: 999, night: 9, released: 9, releasedSmall: 9, trash: 9, zones: ['puerto', 'cala', 'punta'] });
    expect(claimChest(s, DAY)).toBe(0);
    let total = 0;
    for (let i = 0; i < 3; i++) total += claimTask(s, i, DAY);
    expect(total).toBe(ts.reduce((a, b) => a + b.reward, 0));
    expect(claimTask(s, 0, DAY)).toBe(0);
    expect(claimChest(s, DAY)).toBe(CHEST_REWARD);
    expect(claimChest(s, DAY)).toBe(0);
    expect(s.doblones).toBe(100 + total + CHEST_REWARD);
    expect(s.daily!.streak).toBe(1);
    // Al día siguiente: retos nuevos, racha viva.
    const next = new Date(2026, 11, 15, 9);
    const d2 = ensureDay(s, next);
    expect(d2.day).toBe('2026-12-15');
    expect(d2.claimed).toEqual([]);
    expect(d2.streak).toBe(1);
    // Si se salta un día, la racha se pierde.
    s.daily!.lastChest = prevDay(prevDay('2026-12-17'));
    expect(ensureDay(s, new Date(2026, 11, 17, 9)).streak).toBe(0);
  });

  it('el séptimo cofre seguido paga el premio gordo', () => {
    const s = mk();
    for (let i = 0; i < 7; i++) {
      const now = new Date(2026, 11, 1 + i, 12);
      const d = ensureDay(s, now);
      d.claimed = [0, 1, 2];
      const r = claimChest(s, now);
      expect(r).toBe(i === 6 ? STREAK_REWARD : CHEST_REWARD);
    }
    expect(s.daily!.streak).toBe(7);
  });
});

describe('logros', () => {
  it('partida vacía: nada conseguido', () => {
    const { list } = syncAchievements(mk());
    expect(list).toHaveLength(ACHIEVEMENTS.length);
    expect(list.filter((x) => x.got)).toHaveLength(0);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
  });

  it('se calculan del guardado', () => {
    const catches = [
      ...Array.from({ length: 12 }, () => sq(200, NIGHT)),
      sq(1100),
      sq(900, DAY, { boss: true }),
      sq(40, DAY, { species: 'alloteuthis' }),
    ];
    const s = mk({ catches, cleaned: 10, reputation: 86, fstats: { released: 3, releasedSmall: 4, squid: 0, zones: ['puerto', 'cala'] } });
    const { list, changed } = syncAchievements(s);
    const got = (id: string) => list.find((x) => x.a.id === id)!;
    expect(changed).toBe(true);
    for (const id of ['first', 'squid10', 'kilo', 'kraken', 'trash10', 'legend', 'species']) expect(got(id).got, id).toBe(true);
    for (const id of ['squid50', 'squid100', 'release10', 'zones', 'night20']) expect(got(id).got, id).toBe(false);
    expect(got('squid50').v).toBe(15);
    expect(got('release10').v).toBe(4);
    expect(got('zones').v).toBe(2);
    expect(got('night20').v).toBe(12);
  });

  it('un logro conseguido no se pierde y se cobra una sola vez', () => {
    const s = mk({ reputation: 90 });
    syncAchievements(s);
    s.reputation = 60;
    const it0 = syncAchievements(s).list.find((x) => x.a.id === 'legend')!;
    expect(it0.got).toBe(true);
    const before = s.doblones;
    expect(claimAchievement(s, 'legend')).toBe(it0.a.reward);
    expect(claimAchievement(s, 'legend')).toBe(0);
    expect(claimAchievement(s, 'kraken')).toBe(0);
    expect(s.doblones).toBe(before + it0.a.reward);
  });
});
