import { describe, it, expect } from 'vitest';
import { FishingSession, type SimEvent } from './fishing';
import { PORT_SPOT } from './spot';
import { computeConditions, moonPhase, sunPosition } from './conditions';
import { Rng } from './rng';
import { defaultTackle, getJig } from '../data/tackle';
import { judgeCatch } from './reputation';
import { Knowledge } from './knowledge';

const NIGHT = new Date(2026, 11, 10, 21, 0);
const NOON = new Date(2026, 11, 10, 13, 0);

/** Por defecto, modo realista (sin ayudas) para medir la simulación "pura". */
function session(t = NIGHT, seed = 1, assist = 0) {
  const s = new FishingSession(PORT_SPOT, defaultTackle(), computeConditions(t), new Rng(seed));
  s.assist = assist;
  // Sin corriente: depende de la hora absoluta y el resultado cambiaría según la zona horaria de la máquina.
  s.cond = { ...s.cond, currentKn: 0 };
  s.bossChance = 0; // el jefe tiene su propio test
  return s;
}

function run(s: FishingSession, secs: number, dt = 1 / 60, each?: (s: FishingSession, ev: SimEvent[]) => void) {
  const all: SimEvent[] = [];
  for (let t = 0; t < secs; t += dt) {
    const ev = s.update(dt);
    all.push(...ev);
    each?.(s, ev);
  }
  return all;
}

describe('condiciones', () => {
  it('el sol está más alto a mediodía que por la noche', () => {
    expect(sunPosition(NOON).elevation).toBeGreaterThan(20);
    expect(sunPosition(NIGHT).elevation).toBeLessThan(-20);
  });
  it('la fase lunar está entre 0 y 1', () => {
    const p = moonPhase(NIGHT);
    expect(p).toBeGreaterThanOrEqual(0);
    expect(p).toBeLessThan(1);
  });
  it('de noche hay más actividad de calamar que a mediodía', () => {
    expect(session(NIGHT).activity).toBeGreaterThan(session(NOON).activity * 1.8);
  });
});

describe('jibionera', () => {
  it('se hunde a la velocidad del modelo', () => {
    const s = session();
    s.tackle = { ...s.tackle, jig: getJig('yozuri-aurieq-rs-35') };
    s.doCast(1);
    run(s, 4);
    expect(s.phase).toBe('fishing');
    const y0 = s.jig.y;
    run(s, 3);
    // 3.0 s/m => ~1 m en 3 s
    expect(s.jig.y - y0).toBeGreaterThan(0.75);
    expect(s.jig.y - y0).toBeLessThan(1.1);
  });

  it('la shallow cae bastante más despacio', () => {
    const s = session();
    s.tackle = { ...s.tackle, jig: getJig('duo-egimasa-kai-shallow-30') };
    s.doCast(1);
    run(s, 4);
    const y0 = s.jig.y;
    run(s, 3);
    expect(s.jig.y - y0).toBeLessThan(0.55);
  });

  it('un tirón la levanta y con mucho hilo suelto no hace nada', () => {
    const s = session();
    s.doCast(1);
    run(s, 4);
    run(s, 6);
    const y0 = s.jig.y;
    s.jerk(0.8);
    run(s, 0.5);
    expect(s.jig.y).toBeLessThan(y0 - 0.5);

    const s2 = session();
    s2.doCast(1);
    run(s2, 4);
    s2.L += 4; // mucho hilo suelto
    const ev: SimEvent[] = [];
    s2.jerk(0.5);
    ev.push(...run(s2, 0.1));
    expect(s2.jig.y).toBeGreaterThanOrEqual(0);
  });

  it('con el nudo dentro de las anillas, lanzar puede romper', () => {
    let breaks = 0;
    for (let i = 0; i < 200; i++) {
      const s = session(NIGHT, i + 1);
      s.L = 1.0;
      s.doCast(1);
      if (s.phase === 'idle') breaks++;
    }
    expect(breaks).toBeGreaterThan(40);
    expect(breaks).toBeLessThan(110);
  });
});

/** Bot que pesca con un estilo concreto y cuenta picadas y capturas. */
function fishBot(style: 'egging' | 'lento' | 'rapido', seed: number, minutes = 20, opts: { assist?: number; reaction?: number } = {}) {
  const s = session(NIGHT, seed, opts.assist ?? 0);
  const reaction = opts.reaction ?? 0;
  let grabT = 0;
  let bites = 0;
  let landed = 0;
  let casts = 0;
  let nextJerk = 0;
  run(s, minutes * 60, 1 / 30, (s, ev) => {
    for (const e of ev) {
      if (e.type === 'bite') bites++;
      if (e.type === 'bite' && !s.grabbed) {/* auto clavado */}
    }
    // Un jugador humano tarda en reaccionar a la picada (y a veces no la ve).
    if (s.grabbed) {
      grabT += 1 / 30;
      if (grabT >= reaction) s.jerk(0.6);
    } else grabT = 0;
    if (s.snag) s.jerk(0.7);
    if (s.snag && s.snagTensionN > 0.5) s.breakOff();
    switch (s.phase) {
      case 'idle':
        s.setReel(0);
        if (s.L > s.tackle.leaderLen + 0.6) s.setReel(1.5);
        else {
          casts++;
          s.doCast(0.8);
        }
        break;
      case 'fishing':
        if (style === 'egging') {
          s.setReel(0);
          if (s.fallT > 6 || s.onBottom) {
            if (s.time >= nextJerk) {
              s.setReel(s.slack > 0.3 ? 2 : 0);
              s.jerk(0.6);
              nextJerk = s.time + 0.45;
              if (s.fallT < 1.5) nextJerk = s.time + 0.45;
            }
          }
          if (s.slack > 0.5) s.setReel(1.5);
        } else {
          s.setReel(style === 'lento' ? 0.5 : 1.6);
        }
        break;
      case 'fight': {
        // Un jugador atento sigue la franja verde del carrete.
        const b = s.fightZone();
        s.setReel(b ? (b.lo + b.hi) / 2 : 0.5);
        break;
      }
      case 'landing':
        s.land('salabre');
        break;
      case 'result':
        landed++;
        s.finishCatch();
        break;
    }
  });
  return { bites, landed, casts };
}

describe('comportamiento de los calamares', () => {
  it('recogiendo muy rápido casi no pican', () => {
    let fast = 0;
    let slow = 0;
    for (let seed = 1; seed <= 6; seed++) {
      fast += fishBot('rapido', seed, 10).bites;
      slow += fishBot('lento', seed, 10).bites;
    }
    expect(slow).toBeGreaterThan(fast * 2);
  });

  it('haciendo egging se pesca de forma razonable de noche', () => {
    let landed = 0;
    let casts = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const r = fishBot('egging', seed, 20);
      landed += r.landed;
      casts += r.casts;
    }
    // Un bot que lo hace todo perfecto, de noche en temporada: entre 1 captura cada ~3 y cada ~10 min (80 min en total).
    expect(landed).toBeGreaterThan(0);
    expect(landed).toBeGreaterThanOrEqual(8);
    expect(landed).toBeLessThanOrEqual(25);
    expect(casts).toBeGreaterThan(landed);
  });

  it('en modo iniciado un jugador lento de reflejos saca bastantes más', () => {
    let easy = 0;
    let real = 0;
    for (let seed = 1; seed <= 4; seed++) {
      easy += fishBot('egging', seed, 20, { assist: 1, reaction: 1.6 }).landed;
      real += fishBot('egging', seed, 20, { assist: 0, reaction: 1.6 }).landed;
    }
    // 80 min de juego: con ayuda, al menos uno cada ~8 min aunque clave tarde.
    expect(easy).toBeGreaterThanOrEqual(10);
    expect(easy).toBeGreaterThan(real * 1.5);
  });

  it('el calamar del tutorial pica en la siguiente caída', () => {
    const s = session(NIGHT, 7, 1);
    s.doCast(0.8);
    run(s, 4);
    run(s, 3);
    s.spawnTutorialSquid();
    s.jerk(0.6);
    let bite = false;
    run(s, 12, 1 / 60, (_s, ev) => {
      if (ev.some((e) => e.type === 'bite')) bite = true;
    });
    expect(bite).toBe(true);
  });
});

describe('reputación', () => {
  it('quedarse un calamar diminuto baja la reputación y soltarlo la sube', () => {
    const c = { species: 'loligo' as const, weightG: 50, mantleCm: 9, x: 10, depth: 3, time: NIGHT };
    expect(judgeCatch(c, true).delta).toBeLessThan(0);
    expect(judgeCatch(c, false).delta).toBeGreaterThan(0);
  });
  it('un pulpo de menos de 1 kg es ilegal', () => {
    const c = { species: 'octopus' as const, weightG: 800, mantleCm: 0, x: 10, depth: 3, time: NIGHT };
    expect(judgeCatch(c, true).delta).toBeLessThanOrEqual(-10);
  });
});

describe('pelea', () => {
  it('al clavar arranca y, con el freno suave, el freno suelta hilo (chicharra)', () => {
    const s = session(NIGHT, 5);
    s.tackle = { ...s.tackle, drag: 0.3 };
    s.doCast(0.9);
    run(s, 8);
    const sq = { id: 1, species: 'loligo' as const, x: s.jig.x, y: s.jig.y, vx: 0, vy: 0, homeX: 0, homeY: 0, wx: 0, wy: 0, wt: 0, weightG: 400, state: 'follow' as const, interest: 1, stateT: 0, aggression: 1, cooldown: 0, excite: 1, tooFastT: 0 };
    (s as unknown as { startFight: (q: typeof sq, a: boolean) => void }).startFight(sq, false);
    let maxSlip = 0;
    run(s, 0.6, 1 / 60, (x) => (maxSlip = Math.max(maxSlip, x.dragSlip)));
    expect(maxSlip).toBeGreaterThan(0.1);
  });

  function fight(weightG: number, reel: number | 'band' | 'sloppy', drag: number, seed: number, opts: { arcade?: boolean; boss?: boolean } = {}) {
    const s = session(NIGHT, seed);
    if (opts.arcade) s.assist = 1;
    s.bossChance = opts.boss ? 1 : 0;
    s.tackle = { ...s.tackle, drag };
    s.L = 2.3;
    s.doCast(0.9);
    run(s, 8);
    const sq = { id: 1, species: 'loligo' as const, x: s.jig.x, y: s.jig.y, vx: 0, vy: 0, homeX: 0, homeY: 0, wx: 0, wy: 0, wt: 0, weightG, state: 'follow' as const, interest: 1, stateT: 0, aggression: 1, cooldown: 0, excite: 1, tooFastT: 0 };
    s.pop.squids.push(sq);
    // Arcade se activa ahora: si no, en la caída ya saldría un calamar por su cuenta.
    s.arcade = !!opts.arcade;
    (s as unknown as { startFight: (q: typeof sq, a: boolean) => void }).startFight(sq, false);
    const ev: string[] = [];
    let lastT = -9;
    let sloppy = 0.5;
    let surfT = -1;
    const t0 = s.time;
    run(s, 200, 1 / 60, (x, e) => {
      const b = x.fightZone();
      const mid = b ? (b.lo + b.hi) / 2 : 0;
      // Torpe: reacciona tarde (cambia de velocidad solo cada segundo) y siempre recoge algo.
      if (reel === 'sloppy') {
        if (x.time - lastT > 1) ((lastT = x.time), (sloppy = Math.max(0.3, mid)));
        x.setReel(sloppy);
      } else x.setReel(reel === 'band' ? mid : reel);
      ev.push(...e.map((k) => k.type));
      if (e.some((k) => k.type === 'surface')) surfT = surfT < 0 ? x.time - t0 : surfT;
    });
    return { phase: s.phase, ev, surfT };
  }

  it('siguiendo la franja y con el freno suave se saca incluso uno grande', () => {
    for (const w of [80, 260, 400, 900]) for (const seed of [1, 2, 3]) expect(fight(w, 'band', 0.5, w + seed).ev).toContain('surface');
  });

  it('en Arcade, aunque se reaccione tarde, se sacan la mayoría', () => {
    let ok = 0;
    for (let i = 1; i <= 12; i++) if (fight(300, 'sloppy', 0.5, 40 + i, { arcade: true }).ev.includes('surface')) ok++;
    expect(ok).toBeGreaterThanOrEqual(9);
  });

  it('el calamar gigante (jefe) se puede sacar siguiendo la franja, pero cuesta más', () => {
    let ok = 0;
    let tBoss = 0;
    let tNormal = 0;
    for (const seed of [1, 2, 3, 4]) {
      const b = fight(300, 'band', 0.5, seed, { arcade: true, boss: true });
      expect(b.ev).toContain('bossInk');
      if (b.ev.includes('surface')) (ok++, (tBoss += b.surfT));
      tNormal += fight(300, 'band', 0.5, seed, { arcade: true }).surfT;
    }
    expect(ok).toBeGreaterThanOrEqual(3);
    expect(tBoss / ok).toBeGreaterThan((tNormal / 4) * 1.8);
  });

  it('recogiendo rápido sin parar en las arrancadas se rajan (aunque el freno sea suave)', () => {
    let tears = 0;
    for (let i = 1; i <= 10; i++) if (fight(200, 1.5, 0.5, i).ev.includes('tear')) tears++;
    expect(tears).toBeGreaterThanOrEqual(7);
  });

  it('en una arrancada hay que aflojar, y abrir el freno da más margen', () => {
    const band = (drag: number) => {
      const s = session(NIGHT, 3);
      s.tackle = { ...s.tackle, drag };
      s.doCast(0.9);
      run(s, 8);
      const sq = { id: 1, species: 'loligo' as const, x: s.jig.x, y: s.jig.y, vx: 0, vy: 0, homeX: 0, homeY: 0, wx: 0, wy: 0, wt: 0, weightG: 300, state: 'follow' as const, interest: 1, stateT: 0, aggression: 1, cooldown: 0, excite: 1, tooFastT: 0 };
      (s as unknown as { startFight: (q: typeof sq, a: boolean) => void }).startFight(sq, false);
      s.fight!.u = s.fight!.uTarget = -0.15; // se deja traer
      const calm = s.fightBand()!;
      s.fight!.u = s.fight!.uTarget = 0.5 + 0.9 * 0.3; // arrancada
      return { calm, jet: s.fightBand()! };
    };
    const tight = band(1.5);
    const soft = band(0.4);
    expect(tight.jet.hi).toBeLessThan(tight.calm.hi * 0.5);
    expect(soft.jet.hi).toBeGreaterThan(tight.jet.hi + 0.2);
  });

  it('recogiendo muy despacio el hilo se afloja y se suelta', () => {
    let lost = 0;
    for (let i = 1; i <= 10; i++) if (fight(300, 0.15, 0.5, i).ev.includes('unhooked')) lost++;
    expect(lost).toBeGreaterThanOrEqual(6);
  });

  it('con el freno a tope y recogiendo a lo bestia, se rajan', () => {
    let tears = 0;
    for (let i = 1; i <= 10; i++) if (fight(150, 2.2, 2.5, i).ev.includes('tear')) tears++;
    expect(tears).toBeGreaterThanOrEqual(5);
  });

  it('sin recoger el hilo se queda flojo y se sueltan', () => {
    let lost = 0;
    for (let i = 1; i <= 10; i++) if (fight(200, 0, 0.8, i).ev.includes('unhooked')) lost++;
    expect(lost).toBeGreaterThanOrEqual(6);
  });
});

describe('fondo y enroques', () => {
  /** Arrastra la jibionera despacio por el fondo empezando en x. */
  function drag(x0: number, seed: number) {
    const s = session(NIGHT, seed);
    s.phase = 'fishing';
    s.jig = { x: x0, y: PORT_SPOT.depth(x0) };
    s.L = Math.hypot(x0 - s.tip.x, s.jig.y - s.tip.y);
    s.onBottom = true;
    const ev: string[] = [];
    run(s, 6, 1 / 60, (x, e) => {
      x.setReel(x.snag ? 0 : 0.12);
      ev.push(...e.map((k) => k.type));
    });
    return ev;
  }

  it('arrastrando por piedras te acabas enrocando', () => {
    let snags = 0;
    for (let i = 1; i <= 10; i++) if (drag(38, i).includes('snag')) snags++;
    expect(snags).toBeGreaterThanOrEqual(6);
  });

  it('en arena no hay enroques', () => {
    for (let i = 1; i <= 10; i++) expect(drag(45, i)).not.toContain('snag');
  });

  it('enrocado, recoger a la fuerza acaba rompiendo y pierdes la jibionera', () => {
    const s = session(NIGHT, 3);
    s.phase = 'fishing';
    s.jig = { x: 38, y: PORT_SPOT.depth(38) };
    s.L = Math.hypot(38 - s.tip.x, s.jig.y - s.tip.y);
    (s as unknown as { snag: unknown }).snag = { kind: 'roca', x: 38, y: s.jig.y, T: 0, slackTryT: 0 };
    const ev: string[] = [];
    run(s, 10, 1 / 60, (x, e) => {
      x.setReel(1);
      ev.push(...e.map((k) => k.type));
    });
    expect(ev).toContain('snagBreak');
    expect(s.lostJigs).toBe(1);
  });

  it('el fondo se va descubriendo: al principio no se sabe nada', () => {
    const k = new Knowledge(PORT_SPOT);
    expect(k.depthAt(20)).toBeNull();
    expect(k.featureAt(37)).toBe('');
    k.revealDepth(20);
    expect(k.depthAt(20)).toBeCloseTo(PORT_SPOT.depth(20.25), 0);
    k.revealFeature(37, 'roca');
    expect(k.featureAt(37)).toBe('roca');
    // No inventa piedras donde no las hay.
    expect(k.featureAt(40)).toBe('');
  });
});

describe('puestos del puerto', () => {
  it('hay puestos en el muelle y en los dos espigones, por dentro y por fuera', async () => {
    const { PLACES } = await import('./quay');
    expect(PLACES.length).toBeGreaterThanOrEqual(30);
    for (const side of ['muelle', 'bahia', 'mar', 'punta']) expect(PLACES.some((p) => p.side === side)).toBe(true);
    expect(new Set(PLACES.map((p) => p.id)).size).toBe(PLACES.length);
  });

  it('la misma corriente y el mismo viento afectan distinto según el sitio', async () => {
    const { PLACES, placeInfo, placeSpot } = await import('./quay');
    const c = { ...computeConditions(new Date(2026, 9, 10, 20, 0)), currentKn: 0.6, currentTo: 20, windFrom: 270, windKn: 14 };
    const scores = PLACES.map((p) => placeInfo(p, c).score);
    expect(Math.max(...scores) - Math.min(...scores)).toBeGreaterThan(0.2);
    // Cada puesto mira a un sitio distinto: el viento de cara cambia.
    const facings = new Set(PLACES.map((p) => Math.round(placeSpot(p).facing)));
    expect(facings.size).toBeGreaterThan(3);
    // Fuera, calamares más grandes.
    expect(placeInfo(PLACES.find((p) => p.side === 'mar')!, c).sizeMul).toBeGreaterThan(1);
  });
});

describe('cabos y franja de pelea', () => {
  it('pasar la jibionera por el cabo de una boya la engancha', () => {
    let hits = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = session(NIGHT, seed);
      s.doCast(0.6);
      run(s, 3);
      s.ropes = [s.jig.x - 3];
      const ev: string[] = [];
      run(s, 25, 1 / 60, (x, e) => {
        x.setReel(0.5);
        for (const k of e) if (k.type === 'snag') ev.push(k.kind);
      });
      if (ev.includes('cabo')) hits++;
    }
    expect(hits).toBeGreaterThanOrEqual(3);
  });

  it('la franja de la barra se mueve: rápido si viene, despacio si arranca', () => {
    const s = session(NIGHT, 3);
    s.doCast(0.9);
    run(s, 8);
    const sq = { id: 1, species: 'loligo' as const, x: s.jig.x, y: s.jig.y, vx: 0, vy: 0, homeX: 0, homeY: 0, wx: 0, wy: 0, wt: 0, weightG: 300, state: 'follow' as const, interest: 1, stateT: 0, aggression: 1, cooldown: 0, excite: 1, tooFastT: 0 };
    (s as unknown as { startFight: (q: typeof sq, a: boolean) => void }).startFight(sq, false);
    const at = (u: number) => {
      s.fight!.u = s.fight!.uTarget = u;
      return s.fightZone()!;
    };
    const calm = at(-0.15);
    const coming = at(-0.6);
    const jet = at(1);
    expect(calm.lo).toBeGreaterThan(0.1);
    expect(coming.lo).toBeGreaterThan(calm.lo + 0.2);
    expect(jet.lo).toBe(0);
    expect(jet.hi).toBeLessThan(calm.hi);
    // Siempre es una franja (no toda la barra).
    for (const z of [calm, coming, jet]) expect(z.hi - z.lo).toBeLessThan(0.45);
  });
});
