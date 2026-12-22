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
    // Potencia 0,69: la misma distancia que antes daba potencia 1 con la starlite colgando lejos
    // (ese recorte por «starlite mal colocada» ya no existe: ahora siempre está a un palmo).
    s.doCast(0.69);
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

  // Antes: «con el nudo dentro de las anillas, lanzar puede romper». Se ha quitado esa mecánica
  // (diseno-pesca-costa.md §3): la starlite se coloca sola a un palmo y ningún lance revienta.
  it('la starlite queda sola a un palmo de la puntera y el lance nunca revienta', () => {
    for (let i = 0; i < 200; i++) {
      const s = session(NIGHT, i + 1);
      expect(s.knotOutside).toBe(true);
      // En reposo el carrete no mueve la línea (ni recogiendo ni «soltando»).
      s.setReel(1.5);
      run(s, 1);
      s.setReel(-1.5);
      run(s, 1);
      expect(s.phase).toBe('idle');
      expect(s.knotOutside).toBe(true);
      expect(s.knotToTip).toBeCloseTo(0.35, 5);
      const ev: SimEvent[] = [];
      s.doCast(1);
      ev.push(...run(s, 0.2));
      expect(s.phase).toBe('casting');
      expect(ev.map((e) => e.type)).not.toContain('castBreak');
      expect(s.lostJigs).toBe(0);
    }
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
      case 'fight':
        // Un jugador atento: suelta cuando el calamar va a arrancar y recoge el resto del tiempo.
        s.reelHeld = s.fightCue > 0;
        s.setReel(s.reelHeld ? 1 : 0);
        break;
      case 'landing':
        s.reelHeld = false;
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
  // La pelea nueva (avisos, mantener/soltar, energía, calidad) se prueba a fondo con bots en fight.test.ts.
  // Aquí quedan las comprobaciones básicas que ya había, adaptadas al modelo nuevo (ya no hay franja de
  // velocidad ni se suelta hilo con el carrete).
  it('al clavar arranca y el freno suelta hilo solo (chicharra)', () => {
    const s = session(NIGHT, 5);
    s.tackle = { ...s.tackle, drag: 0.3 };
    s.doCast(0.9);
    run(s, 8);
    const sq = { id: 1, species: 'loligo' as const, x: s.jig.x, y: s.jig.y, vx: 0, vy: 0, homeX: 0, homeY: 0, wx: 0, wy: 0, wt: 0, weightG: 400, state: 'follow' as const, interest: 1, stateT: 0, aggression: 1, cooldown: 0, excite: 1, tooFastT: 0 };
    (s as unknown as { startFight: (q: typeof sq, a: boolean) => void }).startFight(sq, false);
    expect(s.fightView!.state).toBe('avisoJet');
    let maxSlip = 0;
    const L0 = s.L;
    run(s, 1.0, 1 / 60, (x) => (maxSlip = Math.max(maxSlip, x.dragSlip)));
    expect(maxSlip).toBeGreaterThan(0.1);
    expect(s.L).toBeGreaterThan(L0);
  });

  function fight(weightG: number, how: 'cue' | 'always' | 'never', drag: number, seed: number, opts: { arcade?: boolean; boss?: boolean } = {}) {
    const s = session(NIGHT, seed);
    if (opts.arcade) s.assist = 1;
    s.bossChance = opts.boss ? 1 : 0;
    s.tackle = { ...s.tackle, drag };
    s.doCast(0.9);
    run(s, 8);
    const sq = { id: 1, species: 'loligo' as const, x: s.jig.x, y: s.jig.y, vx: 0, vy: 0, homeX: 0, homeY: 0, wx: 0, wy: 0, wt: 0, weightG, state: 'follow' as const, interest: 1, stateT: 0, aggression: 1, cooldown: 0, excite: 1, tooFastT: 0 };
    s.pop.squids.push(sq);
    // Arcade se activa ahora: si no, en la caída ya saldría un calamar por su cuenta.
    s.arcade = !!opts.arcade;
    (s as unknown as { startFight: (q: typeof sq, a: boolean) => void }).startFight(sq, false);
    const ev: string[] = [];
    let surfT = -1;
    const t0 = s.time;
    run(s, 200, 1 / 60, (x, e) => {
      x.reelHeld = how === 'always' || (how === 'cue' && x.fightCue > 0);
      x.setReel(x.reelHeld ? 1 : 0);
      ev.push(...e.map((k) => k.type));
      if (e.some((k) => k.type === 'surface')) surfT = surfT < 0 ? x.time - t0 : surfT;
    });
    return { phase: s.phase, ev, surfT };
  }

  it('soltando en las arrancadas y recogiendo el resto se saca incluso uno grande', () => {
    for (const w of [80, 260, 400, 900]) for (const seed of [1, 2, 3]) expect(fight(w, 'cue', 0.5, w + seed).ev).toContain('surface');
  });

  it('el calamar gigante (jefe) se puede sacar, pero cuesta mucho más', () => {
    let ok = 0;
    let tBoss = 0;
    let tNormal = 0;
    for (const seed of [1, 2, 3, 4]) {
      const b = fight(300, 'cue', 0.5, seed, { arcade: true, boss: true });
      expect(b.ev).toContain('bossInk');
      if (b.ev.includes('surface')) (ok++, (tBoss += b.surfT));
      tNormal += fight(300, 'cue', 0.5, seed, { arcade: true }).surfT;
    }
    expect(ok).toBeGreaterThanOrEqual(3);
    expect(tBoss / ok).toBeGreaterThan((tNormal / 4) * 1.8);
  });

  it('recogiendo sin parar en las arrancadas se rajan (aunque el freno sea suave)', () => {
    let tears = 0;
    for (let i = 1; i <= 10; i++) if (fight(200, 'always', 0.3, i).ev.includes('tear')) tears++;
    expect(tears).toBeGreaterThanOrEqual(7);
  });

  it('con el freno a tope y recogiendo a lo bestia, se rajan o se parte el bajo', () => {
    let lost = 0;
    for (let i = 1; i <= 10; i++) {
      const ev = fight(150, 'always', 2.5, i).ev;
      if (ev.includes('tear') || ev.includes('lineBreak')) lost++;
    }
    expect(lost).toBeGreaterThanOrEqual(8);
  });

  it('sin recoger el hilo se queda flojo y se sueltan', () => {
    let lost = 0;
    for (let i = 1; i <= 10; i++) if (fight(200, 'never', 0.8, i).ev.includes('unhooked')) lost++;
    expect(lost).toBeGreaterThanOrEqual(9);
  });

  it('con el calamar clavado el tirón no hace nada (ni sube la tensión ni emite fightJerk)', () => {
    const s = session(NIGHT, 3);
    s.doCast(0.9);
    run(s, 8);
    const sq = { id: 1, species: 'loligo' as const, x: s.jig.x, y: s.jig.y, vx: 0, vy: 0, homeX: 0, homeY: 0, wx: 0, wy: 0, wt: 0, weightG: 300, state: 'follow' as const, interest: 1, stateT: 0, aggression: 1, cooldown: 0, excite: 1, tooFastT: 0 };
    (s as unknown as { startFight: (q: typeof sq, a: boolean) => void }).startFight(sq, false);
    const tau = s.tensionN;
    s.jerk(1);
    expect(s.tensionN).toBe(tau);
    expect(run(s, 0.05).map((e) => e.type)).not.toContain('fightJerk');
  });
});

describe('sin soltar hilo a mano', () => {
  it('setReel nunca admite negativos', () => {
    const s = session();
    s.setReel(-1);
    expect(s.reel).toBe(0);
    s.setReel(-99);
    expect(s.reel).toBe(0);
  });

  it('pescando, un carrete «negativo» no saca hilo', () => {
    const s = session(NIGHT, 2);
    s.doCast(0.8);
    run(s, 4);
    run(s, 3);
    const L0 = s.L;
    run(s, 2, 1 / 60, (x) => x.setReel(-1.5));
    expect(s.L).toBeLessThanOrEqual(L0 + 1e-9);
  });

  it('ya no existen letOut ni MAX_LET_OUT', async () => {
    const mod = await import('./fishing');
    expect((mod as Record<string, unknown>).MAX_LET_OUT).toBeUndefined();
    expect('letOut' in session()).toBe(false);
  });

  it('ningún código del juego suelta hilo con el carrete', () => {
    const files = import.meta.glob(['../input/touch.ts', '../game.ts', './fishing.ts', '../ui/tutorial.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(files)).toHaveLength(4);
    for (const [f, src] of Object.entries(files)) expect(src, f).not.toMatch(/letOut\(|MAX_LET_OUT|noLetOut|reelArcOut/);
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
    (s as unknown as { snag: unknown }).snag = { kind: 'roca', x: 38, y: s.jig.y, T: 0, slackTryT: 0, noReelT: 0, fails: 0 };
    const ev: string[] = [];
    run(s, 10, 1 / 60, (x, e) => {
      x.setReel(1);
      ev.push(...e.map((k) => k.type));
    });
    expect(ev).toContain('snagBreak');
    expect(s.lostJigs).toBe(1);
  });

  it('enrocado, sin recoger 1,2 s el hilo se destensa solo (L +1,5 m) y a veces se suelta', () => {
    let freed = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = session(NIGHT, seed);
      s.phase = 'fishing';
      s.jig = { x: 38, y: PORT_SPOT.depth(38) };
      s.L = Math.hypot(38 - s.tip.x, s.jig.y - s.tip.y);
      (s as unknown as { snag: unknown }).snag = { kind: 'roca', x: 38, y: s.jig.y, T: 0, slackTryT: 0, noReelT: 0, fails: 0 };
      const L0 = s.L;
      const ev = run(s, 1.1, 1 / 60, (x) => x.setReel(0)).map((e) => e.type);
      expect(s.L).toBe(L0);
      ev.push(...run(s, 0.2, 1 / 60, (x) => x.setReel(0)).map((e) => e.type));
      expect(s.L).toBeCloseTo(L0 + 1.5, 5);
      if (ev.includes('unsnag')) freed++;
    }
    expect(freed).toBeGreaterThan(2);
    expect(freed).toBeLessThan(20);
  });

  it('en Arcade, a partir del segundo tirón fallido, cada tirón ayuda más', () => {
    const tries = (arcade: boolean) => {
      let total = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const s = session(NIGHT, seed);
        s.arcade = arcade;
        s.phase = 'fishing';
        s.jig = { x: 38, y: PORT_SPOT.depth(38) };
        s.L = Math.hypot(38 - s.tip.x, s.jig.y - s.tip.y);
        (s as unknown as { snag: unknown }).snag = { kind: 'roca', x: 38, y: s.jig.y, T: 0, slackTryT: 0, noReelT: 0, fails: 0 };
        let n = 0;
        while (s.snag && n < 40) {
          s.jerk(0.5);
          (s.snag as unknown as { T: number } | null) && ((s.snag as unknown as { T: number }).T = 0);
          n++;
        }
        total += n;
      }
      return total / 40;
    };
    expect(tries(true)).toBeLessThan(tries(false) * 0.6);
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

  // Antes: «la franja de la barra se mueve». La franja de velocidad desaparece (diseno-pesca-costa.md §2.7):
  // ahora la pelea pide «soltar» en el aviso y la arrancada y «recoger» en lo demás (fightCue / fightView).
  it('la pelea pide soltar en el aviso de arrancada y en la arrancada, y recoger cuando viene', () => {
    const s = session(NIGHT, 3);
    s.doCast(0.9);
    run(s, 8);
    const sq = { id: 1, species: 'loligo' as const, x: s.jig.x, y: s.jig.y, vx: 0, vy: 0, homeX: 0, homeY: 0, wx: 0, wy: 0, wt: 0, weightG: 300, state: 'follow' as const, interest: 1, stateT: 0, aggression: 1, cooldown: 0, excite: 1, tooFastT: 0 };
    (s as unknown as { startFight: (q: typeof sq, a: boolean) => void }).startFight(sq, false);
    const seen = new Map<string, number>();
    run(s, 25, 1 / 60, (x) => {
      const v = x.fightView;
      if (!v || x.phase !== 'fight') return;
      x.reelHeld = x.fightCue > 0;
      seen.set(v.state, x.fightCue);
    });
    expect(seen.get('avisoJet')).toBe(-1);
    expect(seen.get('arrancada')).toBe(-1);
    for (const st of ['calma', 'avisoViene', 'viene']) if (seen.has(st)) expect(seen.get(st)).toBe(1);
  });
});

describe('montaje de barco (3 jibioneras y plomo)', () => {
  /** Fondo plano de 12 m bajo el barco. */
  function boatSession() {
    const s = session();
    s.spot = { ...PORT_SPOT, id: 'barco-test', kind: 'barco', tipX: 0.6, tipH: 2.8, depth: () => 12, bottom: () => 'arena', mixed: false };
    // El extremo de la caña se fija al construir: una sesión nueva con ese sitio.
    const b = new FishingSession(s.spot, s.tackle, s.cond, new Rng(3));
    b.assist = 0;
    b.bossChance = 0;
    b.sinkMul = 2.5;
    b.rigJigs = 3;
    return b;
  }
  it('baja en vertical con el carrete abierto hasta tocar fondo, sin lanzar', () => {
    const s = boatSession();
    expect(s.dropRig()).toBe(true);
    expect(s.phase).toBe('fishing');
    const ev = run(s, 20);
    expect(ev.some((e) => e.type === 'bottom')).toBe(true);
    expect(s.jig.y).toBeGreaterThan(11.5);
    // Cae junto al costado: apenas se separa del barco.
    expect(Math.abs(s.jig.x - s.tip.x)).toBeLessThan(2.5);
  });
  it('con plomo baja bastante más rápido que una jibionera sola', () => {
    const a = boatSession();
    const b = boatSession();
    b.sinkMul = 1;
    a.dropRig();
    b.dropRig();
    run(a, 4);
    run(b, 4);
    expect(a.jig.y).toBeGreaterThan(b.jig.y * 1.8);
  });
  it('tres jibioneras atraen más que una', () => {
    const a = boatSession();
    a.rigJigs = 1;
    const one = a.attraction();
    a.rigJigs = 3;
    const one3 = a.attraction();
    a.rigJigs = 1;
    expect(one3).toBeGreaterThan(one * 1.3);
    expect(a.attraction()).toBeCloseTo(one);
  });
});

describe('dobletes y tripletes (montaje de 3 jibioneras)', () => {
  function hookMany(rigJigs: number, n = 300) {
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const s = new FishingSession(PORT_SPOT, defaultTackle(), computeConditions(NIGHT), new Rng(100 + i));
      s.bossChance = 0;
      s.rigJigs = rigJigs;
      s.spotBonus = 1.4;
      s.pop.spawnNear(5, 3, 'loligo', 300, false);
      const sq = s.pop.squids[s.pop.squids.length - 1];
      (s as unknown as { startFight: (q: typeof sq, a: boolean) => void }).startFight(sq, true);
      counts[1 + s.extraHooked.length]++;
    }
    return counts;
  }
  it('con una sola jibionera nunca hay dobletes', () => {
    expect(hookMany(1)[1]).toBe(300);
  });
  it('con tres, a veces entran dos a la vez al clavar y, más raro, tres (el resto entra durante la subida)', () => {
    const c = hookMany(3);
    expect(c[2]).toBeGreaterThan(20);
    expect(c[2]).toBeLessThan(90);
    expect(c[3]).toBeGreaterThanOrEqual(1);
    expect(c[3]).toBeLessThan(c[2]);
    expect(c[1]).toBeGreaterThan(c[2]);
  });
});
