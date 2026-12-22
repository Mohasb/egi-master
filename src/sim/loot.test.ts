import { describe, it, expect } from 'vitest';
import { FishingSession, type SimEvent } from './fishing';
import { PORT_SPOT, type Spot, type BottomType } from './spot';
import { computeConditions } from './conditions';
import { Rng } from './rng';
import { defaultTackle } from '../data/tackle';
import { SPECIES, type SpeciesId } from '../data/species';
import { RELICS, RELIC_ORDER, CHEST_RANGE, CHEST_JACKPOT, chestPrize, relicCoins, pickRelic, bottleNote } from '../data/relics';
import { seedLoot, lootHookRate, lootKind, LOOT_P, CHEST_X } from './loot';
import { SquidPopulation, boatSpecies, boatWeight, boatSpeciesWeights, BENTHIC } from './squid';

const NIGHT = new Date(2026, 11, 10, 22, 0);
const NOON = new Date(2026, 11, 10, 13, 0);

/** Fondo plano bajo el barco. */
function boatSpot(depth = 12, bottom: BottomType = 'arena'): Spot {
  return { ...PORT_SPOT, id: 'barco-test', kind: 'barco', tipX: 0.6, tipH: 2.8, maxCast: 22, depth: () => depth, bottom: () => bottom, mixed: false, hotspots: [], lights: [] };
}

function boatSession(o: { depth?: number; bottom?: BottomType; t?: Date; seed?: number } = {}) {
  const s = new FishingSession(boatSpot(o.depth, o.bottom), defaultTackle(), computeConditions(o.t ?? NIGHT), new Rng(o.seed ?? 7));
  s.cond = { ...s.cond, currentKn: 0 };
  s.assist = 0;
  s.bossChance = 0;
  s.rigJigs = 3;
  s.sinkMul = 2.6;
  return s;
}

function run(s: FishingSession, secs: number, dt = 1 / 60) {
  const all: SimEvent[] = [];
  for (let t = 0; t < secs; t += dt) all.push(...s.update(dt));
  return all;
}

describe('tesoros del fondo: premios', () => {
  it('el cofre da entre 50 y 400 doblones y, muy rara vez, un tesoro de 600 a 1000', () => {
    const r = new Rng(11);
    let jack = 0;
    let sum = 0;
    const N = 20000;
    for (let i = 0; i < N; i++) {
      const p = chestPrize(r.next(), r.next());
      if (p.jackpot) {
        jack++;
        expect(p.coins).toBeGreaterThanOrEqual(CHEST_JACKPOT[0]);
        expect(p.coins).toBeLessThanOrEqual(CHEST_JACKPOT[1]);
      } else {
        expect(p.coins).toBeGreaterThanOrEqual(CHEST_RANGE[0]);
        expect(p.coins).toBeLessThanOrEqual(CHEST_RANGE[1]);
        sum += p.coins;
      }
    }
    expect(jack / N).toBeGreaterThan(0.015);
    expect(jack / N).toBeLessThan(0.05);
    // Normalmente poco: la media del cofre normal queda por debajo del centro del rango.
    expect(sum / (N - jack)).toBeLessThan((CHEST_RANGE[0] + CHEST_RANGE[1]) / 2);
  });
  it('cada objeto raro paga dentro de su rango', () => {
    const r = new Rng(3);
    for (const id of RELIC_ORDER) {
      for (let i = 0; i < 200; i++) {
        const c = relicCoins(id, r.next(), r.next());
        const [a, b] = id === 'cofre' ? [CHEST_RANGE[0], CHEST_JACKPOT[1]] : RELICS[id].coins;
        expect(c).toBeGreaterThanOrEqual(a);
        expect(c).toBeLessThanOrEqual(b);
      }
    }
  });
  it('el sorteo de objetos raros nunca da un cofre y salen todos', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const id = pickRelic(i / 1000);
      expect(id).not.toBe('cofre');
      seen.add(id);
    }
    expect(seen.size).toBe(RELIC_ORDER.length - 1);
    expect(bottleNote(0.99).length).toBeGreaterThan(10);
  });
});

describe('tesoros del fondo: reparto en el fondo', () => {
  it('pocas piezas (0 a 2, a menudo nada), dentro de la vista y siempre igual con la misma semilla', () => {
    let empty = 0;
    for (let i = 0; i < 400; i++) {
      const a = seedLoot(new Rng(i + 1), 22, 'c');
      expect(a.length).toBeLessThanOrEqual(2);
      if (!a.length) empty++;
      for (const it of a) {
        expect(it.x).toBeGreaterThan(0.3);
        expect(it.x).toBeLessThan(22);
        expect(!!it.trash !== !!it.relic).toBe(true);
      }
      expect(seedLoot(new Rng(i + 1), 22, 'c')).toEqual(a);
    }
    // A menudo no hay nada en el fondo.
    expect(empty / 400).toBeGreaterThan(0.3);
    expect(empty / 400).toBeLessThan(0.65);
  });
  it('en muchos fondeos: un cofre cada 25-40 fondeos, un objeto raro cada 6-8 y poca basura', () => {
    const N = 20000;
    let chest = 0;
    let relic = 0;
    let pieces = 0;
    let chestNear = 0;
    for (let i = 0; i < N; i++) {
      const a = seedLoot(new Rng(1000 + i), 22, 'f');
      pieces += a.length;
      if (a.some((it) => it.relic === 'cofre')) chest++;
      if (a.some((it) => it.relic && it.relic !== 'cofre')) relic++;
      for (const it of a) if (it.relic === 'cofre' && it.x < CHEST_X[0]) chestNear++;
    }
    expect(N / chest).toBeGreaterThan(25);
    expect(N / chest).toBeLessThan(40);
    expect(N / relic).toBeGreaterThan(6);
    expect(N / relic).toBeLessThan(8.5);
    expect(pieces / N).toBeLessThan(1);
    // El cofre nunca cae al lado del barco: hay que ir a por él.
    expect(chestNear).toBe(0);
  });
  it('el cofre queda a la vista pero lejos del alcance del montaje vertical', () => {
    let seen = 0;
    for (let i = 0; i < 5000 && seen < 50; i++) {
      const a = seedLoot(new Rng(i + 7), 22, 'g');
      const c = a.find((it) => it.relic === 'cofre');
      if (!c) continue;
      seen++;
      expect(c.x).toBeGreaterThanOrEqual(CHEST_X[0]);
      expect(c.x).toBeLessThanOrEqual(CHEST_X[1]);
    }
    expect(seen).toBeGreaterThan(20);
  });
  it('el sorteo de una pieza suelta respeta el reparto relativo cofre/objeto/basura', () => {
    let chest = 0;
    let relic = 0;
    const N = 40000;
    const r = new Rng(5);
    for (let i = 0; i < N; i++) {
      const k = lootKind(r.next(), r.next());
      if (k.relic === 'cofre') chest++;
      else if (k.relic) relic++;
    }
    expect(chest / N).toBeCloseTo(LOOT_P.chest, 2);
    expect(relic / N).toBeCloseTo(LOOT_P.relic, 1);
  });
  it('se engancha arrastrando por encima; lejos, nunca; quieto, poco', () => {
    const base = { above: 0, onBottom: true, assist: 0 };
    expect(lootHookRate({ ...base, dx: 2, dragging: true, moving: true })).toBe(0);
    expect(lootHookRate({ ...base, dx: 0, above: 2, dragging: false, moving: true, onBottom: false })).toBe(0);
    const drag = lootHookRate({ ...base, dx: 0.1, dragging: true, moving: true });
    const move = lootHookRate({ ...base, dx: 0.1, dragging: false, moving: true });
    const still = lootHookRate({ ...base, dx: 0.1, dragging: false, moving: false });
    expect(drag).toBeGreaterThan(move);
    expect(move).toBeGreaterThan(still);
    expect(still).toBeGreaterThan(0);
  });
});

describe('especies en barco según el fondo, la profundidad y la hora', () => {
  const count = (bottom: BottomType, depth: number, night: number, N = 4000) => {
    const c = new Map<SpeciesId, number>();
    for (let i = 0; i < N; i++) {
      const sp = boatSpecies((i + 0.5) / N, bottom, depth, night);
      c.set(sp, (c.get(sp) ?? 0) + 1);
    }
    return c;
  };
  it('en piedra hay pulpo y nunca sepia; en arena, sepia y nunca pulpo común', () => {
    const roca = count('roca', 10, 1);
    expect(roca.get('octopus') ?? 0).toBeGreaterThan(0);
    expect(roca.get('sepia') ?? 0).toBe(0);
    expect(roca.get('sepiola') ?? 0).toBe(0);
    const arena = count('arena', 10, 1);
    expect(arena.get('sepia') ?? 0).toBeGreaterThan(0);
    expect(arena.get('octopus') ?? 0).toBe(0);
  });
  it('las potas: hondo y de noche; de día o con poco fondo, no hay pota grande', () => {
    expect(count('arena', 25, 1).get('todarodes') ?? 0).toBeGreaterThan(0);
    expect(count('arena', 25, 0).get('todarodes') ?? 0).toBe(0);
    expect(count('arena', 6, 1).get('todarodes') ?? 0).toBe(0);
    expect(count('arena', 6, 1).get('illex') ?? 0).toBe(0);
  });
  it('el calamar sigue mandando en todos los fondos', () => {
    for (const b of ['arena', 'roca', 'posidonia'] as const) {
      const w = boatSpeciesWeights(b, 20, 1);
      const tot = Object.values(w).reduce((a, x) => a + (x ?? 0), 0);
      expect((w.loligo ?? 0) / tot).toBeGreaterThan(0.5);
    }
  });
  it('los pesos salen dentro de lo que da cada especie', () => {
    const r = new Rng(9);
    for (const sp of Object.keys(SPECIES) as SpeciesId[]) {
      for (let i = 0; i < 300; i++) {
        const g = boatWeight(sp, r.gauss() * 2);
        expect(g).toBeGreaterThanOrEqual(Math.min(SPECIES[sp].weightG[0], 2));
        expect(g).toBeLessThanOrEqual(Math.max(SPECIES[sp].weightG[1], 4000));
      }
    }
  });
  it('la población del barco crea varias especies, los de fondo pegados a él y sin posiciones rotas', () => {
    const spot = boatSpot(14, 'arena');
    const pop = new SquidPopulation(new Rng(4));
    const seen = new Set<SpeciesId>();
    const env = { spot, activity: { loligo: 1, sepia: 1, eledoneMoschata: 1, eledoneCirrhosa: 1, sepiola: 1, illex: 1 }, night: 1, clarity: 1 };
    for (let k = 0; k < 400; k++) {
      pop.update(0.5, null, env);
      for (const q of pop.squids) {
        expect(Number.isFinite(q.x) && Number.isFinite(q.y)).toBe(true);
        seen.add(q.species);
        if (BENTHIC.has(q.species)) expect(spot.depth(q.x) - q.y).toBeLessThanOrEqual(2.3);
      }
      // Renovar: se van y vienen otros.
      if (k % 20 === 19) pop.squids = [];
    }
    expect(seen.has('loligo')).toBe(true);
    expect(seen.has('sepia')).toBe(true);
    expect(seen.size).toBeGreaterThanOrEqual(3);
  });
});

describe('pescar tesoros con el aparejo', () => {
  it('el montaje en el fondo, recogiendo por encima de un cofre, lo engancha y sale con su premio', () => {
    let got = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = boatSession({ seed });
      s.loot = [{ key: 't:0', x: 0.85, relic: 'cofre', tilt: 0, v: 0.5 }];
      s.dropRig();
      run(s, 20);
      expect(s.onBottom || s.phase === 'fight').toBe(true);
      // Recoger despacio arrastrando: lo engancha.
      let hooked = false;
      for (let t = 0; t < 10 && !hooked; t += 1 / 60) {
        s.setReel(0.1);
        s.jig.y = s.spot.depth(s.jig.x);
        s.onBottom = true;
        for (const e of s.update(1 / 60)) if (e.type === 'hooked' && e.relic === 'cofre') hooked = true;
      }
      if (!hooked) continue;
      expect(s.loot!.length).toBe(0);
      expect(s.fightView!.trash).toBe(true);
      // Peso muerto: se recoge hasta la superficie y se saca con el salabre.
      s.reelHeld = true;
      s.setReel(1);
      for (let t = 0; t < 60 && s.phase === 'fight'; t += 1 / 60) s.update(1 / 60);
      expect(s.phase).toBe('landing');
      const ev: SimEvent[] = [];
      s.land('salabre');
      ev.push(...s.update(1 / 60));
      const c = s.pendingCatch;
      if (!c) continue;
      got++;
      expect(c.relic).toBe('cofre');
      expect(c.trash).toBeUndefined();
      expect(c.relicCoins!).toBeGreaterThanOrEqual(CHEST_RANGE[0]);
      expect(c.relicCoins!).toBeLessThanOrEqual(CHEST_JACKPOT[1]);
      expect(s.lastLootKey).toBe('t:0');
      expect(s.marks.length).toBe(0);
    }
    // Algún intento se lo lleva antes un calamar que pica: basta con que la mayoría salga.
    expect(got).toBeGreaterThanOrEqual(6);
  });
  it('lejos de las piezas no sale basura al azar en barco', () => {
    const s = boatSession({ seed: 2 });
    s.loot = [{ key: 'x:0', x: 18, trash: 'bota', tilt: 0, v: 0 }];
    s.dropRig();
    let junk = 0;
    for (let t = 0; t < 120; t += 1 / 60) {
      s.setReel(s.onBottom ? 0.1 : 0);
      for (const e of s.update(1 / 60)) if (e.type === 'hooked' && (e.trash || e.relic)) junk++;
      if (s.phase !== 'fishing') break;
    }
    expect(junk).toBe(0);
  });
  it('si se suelta, la pieza vuelve al fondo', () => {
    const s = boatSession({ seed: 3 });
    s.loot = [{ key: 'y:0', x: 0.85, trash: 'neumatico', tilt: 0, v: 0 }];
    s.dropRig();
    run(s, 20);
    for (let t = 0; t < 15 && s.phase === 'fishing'; t += 1 / 60) {
      s.setReel(0.1);
      s.jig.y = s.spot.depth(s.jig.x);
      s.onBottom = true;
      s.update(1 / 60);
    }
    expect(s.phase).toBe('fight');
    expect(s.loot!.length).toBe(0);
    // Sin recoger un buen rato: se desprende y vuelve a quedar en el fondo.
    s.reelHeld = false;
    s.setReel(0);
    const ev = run(s, 10);
    expect(ev.some((e) => e.type === 'trashLost')).toBe(true);
    expect(s.loot!.length).toBe(1);
    expect(s.loot![0].key).toBe('y:0');
  });
});

describe('sesión de día en barco', () => {
  it('de día no aparecen potas grandes', () => {
    const s = boatSession({ depth: 30, t: NOON, seed: 5 });
    for (let i = 0; i < 600; i++) {
      s.update(0.5);
      expect(s.pop.squids.some((q) => q.species === 'todarodes')).toBe(false);
    }
  });
});
