import { describe, it, expect } from 'vitest';
import { catchReward, catchQuality, comboMul, MODE_MUL, QUALITY_MUL } from '../data/economy';
import { judgeCatch } from '../sim/reputation';
import { RECIPES, recipesFor, bestRecipe, type CatchX, type RecipeId } from '../data/recipes';
import { applyBuff, catchOffer, decideCatch, dishOfDay, ensureDish, sellValue, shouldInvite, type BuffMemo, type CookSave } from './cooking';
import { observe, snapOf } from './state';
import { ACHIEVEMENTS, syncAchievements } from './achievements';
import { readSave } from '../saveMigrate';
import type { SaveData } from '../save';

const DAY = new Date(2026, 11, 14, 11, 0);
const NIGHT = new Date(2026, 11, 14, 23, 0);
const sq = (weightG: number, extra: Partial<CatchX> = {}): CatchX => ({ species: 'loligo', weightG, mantleCm: 15, x: 20, depth: 4, time: DAY, ...extra });
const mk = (o: Partial<CookSave> = {}): CookSave => ({ catches: [], doblones: 100, reputation: 50, cleaned: 0, settings: { mode: 'arcade' }, ...o });
/** Fija el Plato del día de hoy a una receta concreta. */
const withDish = (s: CookSave, r: RecipeId, now = DAY) => {
  ensureDish(s, now).recipe = r;
  return s;
};

describe('lonja: modo, estrellas y combo', () => {
  it('Lobo de Mar, 3 estrellas y combo 5 = base × 1,5 × 1,25 × 1,25', () => {
    const base = 8 + Math.min(70, 400 / 10);
    expect(catchReward(400, true, false, false, { mode: 'realista', quality: 3, combo: 5 })).toBe(Math.round(base * 1.5 * 1.25 * 1.25));
    expect(MODE_MUL.realista).toEqual({ coins: 1.5, rep: 1.5 });
    expect(QUALITY_MUL[1]).toBe(0.7);
  });
  it('por defecto (Grumete, 2 estrellas, sin combo) paga como antes', () => {
    expect(catchReward(300, true, false)).toBe(38);
    expect(catchReward(5000, true, false)).toBe(78);
    expect(catchReward(5000, true, false, true)).toBe(300);
  });
  it('pequeño, ilegal o soltado da 0', () => {
    expect(catchReward(400, true, true, false, { mode: 'realista', quality: 3 })).toBe(0);
    expect(catchReward(400, false, false)).toBe(0);
  });
  it('combo con tope +25 % y estrellas desde clean/torn', () => {
    expect(comboMul(0)).toBe(1);
    expect(comboMul(3)).toBeCloseTo(1.15);
    expect(comboMul(20)).toBe(1.25);
    expect(catchQuality({ torn: true, clean: true })).toBe(1);
    expect(catchQuality({ clean: true })).toBe(3);
    expect(catchQuality({})).toBe(2);
  });
  it('sellValue lee quality/combo de la captura con valores por defecto', () => {
    expect(sellValue(sq(300), 'arcade')).toBe(38);
    expect(sellValue(sq(300, { quality: 3, combo: 2 }), 'realista')).toBe(Math.round(38 * 1.5 * 1.25 * 1.1));
    expect(sellValue(sq(300, { clean: true }), 'arcade')).toBe(Math.round(38 * 1.25));
    expect(sellValue(sq(50), 'realista')).toBe(0);
  });
});

describe('reputación por modo', () => {
  it('soltar en Lobo de Mar ×1,5 (redondeado), penalizaciones sin multiplicar', () => {
    expect(judgeCatch(sq(300), false, 'arcade').delta).toBe(2);
    expect(judgeCatch(sq(300), false, 'realista').delta).toBe(3);
    expect(judgeCatch(sq(300, { boss: true }), false, 'realista').delta).toBe(18);
    expect(judgeCatch(sq(50), true, 'arcade').delta).toBe(-4);
    expect(judgeCatch(sq(50), true, 'realista').delta).toBe(-4);
    expect(judgeCatch(sq(500, { species: 'octopus' }), true, 'realista').delta).toBe(-10);
  });
});

describe('recetario: condiciones', () => {
  const ids = (c: CatchX) => recipesFor(c).map((r) => r.id);
  it('9 recetas con ids únicos', () => {
    expect(RECIPES).toHaveLength(9);
    expect(new Set(RECIPES.map((r) => r.id)).size).toBe(9);
  });
  it('249 g = rabas; 250 g = plancha', () => {
    expect(ids(sq(249))).toContain('rabas');
    expect(ids(sq(249))).not.toContain('plancha');
    expect(ids(sq(250))).toContain('plancha');
    expect(ids(sq(250))).not.toContain('rabas');
    expect(ids(sq(79))).toEqual([]); // pequeño: no se cocina
  });
  it('de día o de noche', () => {
    expect(ids(sq(150, { time: DAY }))).toContain('romana');
    expect(ids(sq(150, { time: NIGHT }))).not.toContain('romana');
    expect(ids(sq(400, { time: NIGHT }))).toContain('arrozNegro');
    expect(ids(sq(399, { time: NIGHT }))).not.toContain('arrozNegro');
    expect(ids(sq(400, { time: DAY }))).not.toContain('arrozNegro');
  });
  it('calamarín, jefe, captura limpia, 800 g y bocadillo', () => {
    expect(ids(sq(20, { species: 'alloteuthis' }))).toEqual(expect.arrayContaining(['chipirones', 'bocadillo']));
    expect(ids(sq(20, { species: 'alloteuthis' }))).not.toContain('rabas');
    expect(ids(sq(9000, { boss: true }))).toContain('kraken');
    expect(ids(sq(9000))).not.toContain('kraken');
    expect(ids(sq(300, { quality: 3 }))).toContain('tinta');
    expect(ids(sq(300, { clean: true }))).toContain('tinta');
    expect(ids(sq(300))).not.toContain('tinta');
    expect(ids(sq(800))).toContain('relleno');
    expect(ids(sq(799))).not.toContain('relleno');
    expect(ids(sq(500, { species: 'octopus' }))).toEqual([]); // ilegal y no es calamar
  });
  it('receta por defecto: Plato del día, luego la nueva, luego la de más premio', () => {
    const list = recipesFor(sq(200));
    expect(bestRecipe(list, {}, 'bocadillo')!.id).toBe('bocadillo');
    expect(bestRecipe(list, { rabas: {} })!.id).not.toBe('rabas');
    const all = Object.fromEntries(list.map((r) => [r.id, {}]));
    expect(bestRecipe(list, all)!.id).toBe('romana'); // 200 g de día: romana 80 > rabas 60 > bocadillo 50
    expect(bestRecipe(recipesFor(sq(9000, { boss: true })), {})!.id).toBe('kraken');
  });
});

describe('decidir: soltar, lonja y cocina', () => {
  it('cocinar una receta nueva paga firstReward una sola vez y deja efecto', () => {
    const s = withDish(mk(), 'tinta');
    const a = decideCatch(s, sq(200), 'cook', 'rabas', DAY);
    expect(a).toMatchObject({ fate: 'cook', coins: 60, isNew: true, dish: false });
    expect(s.cookbook!.rabas).toMatchObject({ n: 1, bestG: 200 });
    expect(s.buff).toEqual({ kind: 'warnMul', value: 1.25, left: 5, recipe: 'rabas' });
    const b = decideCatch(s, sq(220), 'cook', 'rabas', DAY);
    expect(b.coins).toBe(0);
    expect(b.isNew).toBe(false);
    expect(s.cookbook!.rabas).toMatchObject({ n: 2, bestG: 220 });
  });
  it('el Plato del día paga 2× la lonja, +2 reputación y queda hecho', () => {
    const s = withDish(mk({ cookbook: { plancha: { n: 1, firstAt: 0, bestG: 300 } } }), 'plancha');
    const c = sq(300);
    const lonja = sellValue(c, 'arcade');
    const o = decideCatch(s, c, 'cook', 'plancha', DAY);
    expect(o.dish).toBe(true);
    expect(o.coins).toBe(2 * lonja);
    expect(o.rep.delta).toBe(2);
    expect(s.daily!.dish!.done).toBe(true);
    // Un segundo plato igual ya no paga el doble.
    expect(decideCatch(s, sq(300), 'cook', 'plancha', DAY).coins).toBe(0);
  });
  it('pequeño o ilegal: solo se puede soltar', () => {
    const s = mk();
    const off = catchOffer(s, sq(60), DAY);
    expect(off.small).toBe(true);
    expect(off.sell).toBe(0);
    expect(off.recipes).toEqual([]);
    const o = decideCatch(s, sq(60), 'sell', undefined, DAY);
    expect(o.fate).toBe('release');
    expect(o.coins).toBe(0);
    expect(o.rep.delta).toBe(3);
    expect(decideCatch(s, sq(60), 'cook', 'rabas', DAY).fate).toBe('release');
  });
  it('vender en Lobo de Mar con la ficha marcada (destino, modo y estrellas en la captura)', () => {
    const s = mk({ settings: { mode: 'realista' } });
    const c = sq(400, { clean: true, combo: 5 });
    const o = decideCatch(s, c, 'sell', undefined, DAY);
    expect(o.coins).toBe(catchReward(400, true, false, false, { mode: 'realista', quality: 3, combo: 5 }));
    expect(c).toMatchObject({ fate: 'sell', mode: 'realista', quality: 3 });
  });
  it('barriga llena: se gasta una por captura; la de lonja solo al vender', () => {
    const s = mk({ buff: { kind: 'repRelease', value: 1, left: 2, recipe: 'bocadillo' } });
    expect(decideCatch(s, sq(300), 'release', undefined, DAY).rep.delta).toBe(3);
    expect(s.buff!.left).toBe(1);
    decideCatch(s, sq(300), 'sell', undefined, DAY);
    expect(s.buff).toBeNull();
    s.buff = { kind: 'sellMul', value: 1.2, left: 3, recipe: 'plancha' };
    decideCatch(s, sq(300), 'release', undefined, DAY);
    expect(s.buff!.left).toBe(3);
    expect(decideCatch(s, sq(300), 'sell', undefined, DAY).coins).toBe(Math.round(38 * 1.2));
    expect(s.buff!.left).toBe(2);
  });
  it('Kraken a la gallega: mínimo 2 estrellas', () => {
    const s = mk({ buff: { kind: 'minStars', value: 2, left: 10, recipe: 'kraken' } });
    expect(catchOffer(s, sq(300, { torn: true }), DAY).stars).toBe(2);
  });
  it('récord personal por especie', () => {
    const s = mk();
    expect(catchOffer(s, sq(300), DAY).record).toEqual({ isRecord: true, prevG: 0 });
    decideCatch(s, sq(300), 'release', undefined, DAY);
    expect(catchOffer(s, sq(386), DAY).record).toEqual({ isRecord: true, prevG: 300 });
    expect(catchOffer(s, sq(200), DAY).record.isRecord).toBe(false);
  });
  it('el Plato del día es estable para la fecha', () => {
    expect(dishOfDay('2026-12-14')).toBe(dishOfDay('2026-12-14'));
    const s = mk();
    expect(ensureDish(s, DAY)).toEqual({ day: '2026-12-14', recipe: dishOfDay('2026-12-14'), done: false });
  });
});

describe('efectos sobre la sesión', () => {
  it('aplica los de pelea y no acumula sizeMul/spotBonus entre lances', () => {
    const t = { sizeMul: 1.3, spotBonus: 0.8 } as Parameters<typeof applyBuff>[0];
    const memo: BuffMemo = {};
    applyBuff(t, { kind: 'sizeMul', value: 1.1, left: 5, recipe: 'arrozNegro' }, memo);
    expect(t.sizeMul).toBeCloseTo(1.43);
    applyBuff(t, { kind: 'sizeMul', value: 1.1, left: 4, recipe: 'arrozNegro' }, memo);
    expect(t.sizeMul).toBeCloseTo(1.43);
    t.sizeMul = 1; // el juego lo recalcula al cambiar de puesto
    applyBuff(t, { kind: 'sizeMul', value: 1.1, left: 3, recipe: 'arrozNegro' }, memo);
    expect(t.sizeMul).toBeCloseTo(1.1);
    applyBuff(t, null, memo);
    expect(t.sizeMul).toBeCloseTo(1);
    expect(t.spotBonus).toBeCloseTo(0.8);
    applyBuff(t, { kind: 'warnMul', value: 1.25, left: 5, recipe: 'rabas' }, memo);
    expect(t).toMatchObject({ warnMul: 1.25, sweetWiden: 0, holdRegenMul: 1, energyDrainMul: 1 });
  });
});

describe('retos y logros con el destino', () => {
  it('cuenta las sueltas por destino (cocinar el Plato del día no es soltar)', () => {
    const s = withDish(mk(), 'rabas') as CookSave & { catches: CatchX[] };
    let snap = snapOf(s);
    const c1 = sq(200);
    const o = decideCatch(s, c1, 'cook', 'rabas', DAY);
    s.reputation += o.rep.delta;
    s.catches.push(c1);
    snap = observe(s, snap, DAY).snap;
    expect(s.daily!.prog.released).toBe(0);
    const c2 = sq(60);
    decideCatch(s, c2, 'release', undefined, DAY);
    s.catches.push(c2);
    observe(s, snap, DAY);
    expect(s.daily!.prog).toMatchObject({ released: 1, releasedSmall: 1 });
  });
  it('logros de cocina', () => {
    const s = mk({ cookbook: { kraken: { n: 1, firstAt: 0, bestG: 9000 } } });
    const { list } = syncAchievements(s);
    const got = (id: string) => list.find((x) => x.a.id === id)!.got;
    expect(got('chef1')).toBe(true);
    expect(got('krakenChef')).toBe(true);
    expect(got('cookbook')).toBe(false);
    expect(ACHIEVEMENTS.find((a) => a.id === 'cookbook')!.goal).toBe(9);
  });
});

describe('invitación del Capitán', () => {
  it('tras 10 capturas en Grumete con 60 % limpias, una sola vez', () => {
    const s = mk();
    const clean = (n: number, k: number) => Array.from({ length: n }, (_, i) => sq(300, { mode: 'arcade', clean: i < k }));
    s.catches = clean(9, 9);
    expect(shouldInvite(s)).toBe(false);
    s.catches = clean(10, 5);
    expect(shouldInvite(s)).toBe(false);
    s.catches = clean(10, 6);
    expect(shouldInvite(s)).toBe(true);
    s.flags = { proInvite: true };
    expect(shouldInvite(s)).toBe(false);
    s.flags = {};
    s.settings.mode = 'realista';
    expect(shouldInvite(s)).toBe(false);
  });
});

describe('guardado', () => {
  const defaults = () =>
    ({
      reputation: 50,
      catches: [],
      settings: { music: true, ambient: true, vibration: true, camera: 'tercera', controls: 'movimiento', quality: 'alta', mode: 'arcade', hand: 'derecha' },
      tackle: { jigId: 'yozuri-aurieq-rs-35', colorIdx: 0, lineId: 'pe08', leaderId: 'fc25', leaderLen: 2, drag: 0.5, starlite: 'verde' },
      tutorialDone: false,
      onboarded: false,
      calibThreshold: null,
      look: {},
      knowledge: {},
      doblones: 120,
      box: {},
      cleaned: 0,
    }) as unknown as SaveData;

  it('una partida antigua (sin cookbook, buff ni records) carga y juega', () => {
    const old = JSON.stringify({
      reputation: 62,
      doblones: 340,
      settings: { mode: 'realista' },
      tackle: { jigId: 'yozuri-aurieq-30', colorIdx: 0 },
      catches: [{ species: 'loligo', weightG: 310, mantleCm: 16, x: 22, depth: 4, time: '2026-11-02T20:30:00.000Z' }],
      tutorialDone: true,
      onboarded: true,
    });
    const s = readSave(old, defaults());
    expect(s.cookbook).toEqual({});
    expect(s.buff).toBeNull();
    expect(s.records).toEqual({});
    expect(s.flags).toEqual({});
    expect(s.settings.mode).toBe('realista');
    expect(s.settings.hand).toBe('derecha');
    expect(s.catches[0].time).toBeInstanceOf(Date);
    // Y se puede decidir una captura sobre ella.
    const o = decideCatch(s, sq(300), 'cook', undefined, DAY);
    expect(o.fate).toBe('cook');
    expect(s.cookbook).toBeTruthy();
  });
  it('conserva los campos nuevos y descarta un efecto agotado', () => {
    const raw = JSON.stringify({ cookbook: { rabas: { n: 2, firstAt: 1, bestG: 200 } }, buff: { kind: 'warnMul', value: 1.25, left: 0, recipe: 'rabas' }, records: { loligo: { weightG: 500, at: 1 } }, flags: { proInvite: true } });
    const s = readSave(raw, defaults());
    expect(s.cookbook!.rabas!.n).toBe(2);
    expect(s.buff).toBeNull();
    expect(s.records!.loligo!.weightG).toBe(500);
    expect(s.flags!.proInvite).toBe(true);
    expect(readSave(null, defaults()).doblones).toBe(120);
  });
});
