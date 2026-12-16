import { describe, it, expect } from 'vitest';
import { CurrySim, CURRY_LINE, CURRY_SPEED, BRAZA, type CurryEvent } from './curry';
import { Rng } from '../sim/rng';

type Bot = (s: CurrySim) => void;

function run(s: CurrySim, secs: number, env = { boatSpeed: CURRY_SPEED, biteRate: 0 }, bot?: Bot, stopOn?: CurryEvent['type'][]) {
  const all: CurryEvent[] = [];
  for (let t = 0; t < secs; t += 1 / 60) {
    bot?.(s);
    const ev = s.update(1 / 60, env);
    all.push(...ev);
    if (stopOn && ev.some((e) => stopOn.includes(e.type))) break;
  }
  return all;
}

/**
 * Pescador que sabe: refila lo justo cuando va tenso (sin dejarlo flojo), recoge cuando afloja,
 * y entre medias recoge suave (o aguanta si el calamar está tirando).
 */
const good: Bot = (s) => {
  s.handOn = true;
  if (s.phase !== 'fight') return void (s.hand = 0);
  const t = s.tune;
  if (s.T > t.sweet[1]) s.hand = -2.2;
  else if (s.T < t.sweet[0]) s.hand = 1.4;
  else s.hand = s.mood === 'tira' || s.mood === 'aviso' ? -0.3 : 0.7;
};

function hooked(seed: number, arcade: boolean) {
  const s = new CurrySim(new Rng(seed));
  s.arcade = arcade;
  s.start();
  run(s, 30, { boatSpeed: CURRY_SPEED, biteRate: 50 }, (x) => (x.handOn = true), ['bite']);
  return s;
}

describe('curry: largar y picadas', () => {
  it('larga unas 15 brazas y se queda curricando', () => {
    const s = new CurrySim(new Rng(1));
    s.start();
    const ev = run(s, 15);
    expect(ev.some((e) => e.type === 'paid')).toBe(true);
    expect(s.phase).toBe('trolling');
    expect(s.L).toBeCloseTo(CURRY_LINE);
    expect(s.L / BRAZA).toBeCloseTo(15);
  });
  it('sin calamar no pica; con calamar y a buena marcha pica pronto', () => {
    const a = new CurrySim(new Rng(2));
    a.start();
    expect(run(a, 120).some((e) => e.type === 'bite')).toBe(false);
    const b = new CurrySim(new Rng(2));
    b.start();
    expect(run(b, 60, { boatSpeed: CURRY_SPEED, biteRate: 0.2 }).some((e) => e.type === 'bite')).toBe(true);
  });
  it('si el barco va muy rápido, el calamar no sigue el pajarito', () => {
    const s = new CurrySim(new Rng(3));
    s.start();
    expect(run(s, 120, { boatSpeed: 3.6, biteRate: 0.5 }).some((e) => e.type === 'bite')).toBe(false);
  });
});

describe('curry: pelea a mano', () => {
  it('refilando cuando tira y recogiendo cuando afloja, se saca casi siempre', () => {
    for (const arcade of [true, false]) {
      let landed = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const s = hooked(seed, arcade);
        expect(s.phase).toBe('fight');
        const ev = run(s, 180, { boatSpeed: CURRY_SPEED, biteRate: 0 }, good, ['surface', 'tear', 'unhooked']);
        if (ev.some((e) => e.type === 'surface')) {
          s.land();
          landed++;
        }
      }
      expect(landed).toBeGreaterThanOrEqual(arcade ? 11 : 9);
    }
  });
  it('tirando siempre a tope sin refilar, se raja', () => {
    let torn = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const s = hooked(seed, false);
      const ev = run(s, 120, { boatSpeed: CURRY_SPEED, biteRate: 0 }, (x) => ((x.handOn = true), (x.hand = 1.6)), ['surface', 'tear', 'unhooked']);
      if (ev.some((e) => e.type === 'tear')) torn++;
    }
    expect(torn).toBeGreaterThanOrEqual(6);
  });
  it('si se suelta el hilo, queda flojo y el calamar se escapa', () => {
    const s = hooked(4, true);
    const ev = run(s, 30, { boatSpeed: CURRY_SPEED, biteRate: 0 }, (x) => (x.handOn = false), ['surface', 'tear', 'unhooked']);
    expect(ev.some((e) => e.type === 'unhooked')).toBe(true);
  });
  it('con el barco rápido, sin refilar, la tensión se va a rojo', () => {
    const s = hooked(5, true);
    let maxT = 0;
    run(s, 4, { boatSpeed: 3.2, biteRate: 0 }, (x) => {
      x.handOn = true;
      x.hand = 0;
      maxT = Math.max(maxT, x.T);
    });
    expect(maxT).toBeGreaterThan(s.tune.good[1]);
  });
});
