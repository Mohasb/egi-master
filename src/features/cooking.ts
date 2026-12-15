/**
 * Después de la captura (diseño, sección 5): Soltar, Lonja o Cocina del Capitán.
 * Lógica pura sobre el guardado (sin DOM ni motor 3D) para probarla con Vitest: qué paga cada
 * destino según el modo, las estrellas y el combo; recetario, «barriga llena», Plato del día,
 * récords personales y la invitación del Capitán a Lobo de Mar.
 * El que llama (game.ts) suma los doblones y la reputación que devuelve `decideCatch`.
 */
import { catchReward, type EcoMode, type Stars } from '../data/economy';
import { judgeCatch, type RepChange } from '../sim/reputation';
import { RECIPE, DISH_POOL, bestRecipe, isUndersize, recipesFor, starsOf, type BuffKind, type CatchX, type Recipe, type RecipeId } from '../data/recipes';
import { ensureDay, type DailyState } from './state';
import { seeded } from './daily';
import { tx } from '../i18n';
import type { SpeciesId } from '../data/species';

export type Fate = 'release' | 'sell' | 'cook';

export interface CookEntry {
  n: number;
  firstAt: number;
  bestG: number;
}
export type Cookbook = Partial<Record<RecipeId, CookEntry>>;
/** Efecto activo de la cocina: uno solo; si cocinas otro, se sustituye. */
export interface Buff {
  kind: BuffKind;
  value: number;
  left: number;
  recipe: RecipeId;
}
export interface Dish {
  day: string;
  recipe: RecipeId;
  done: boolean;
}
export type Records = Partial<Record<SpeciesId | 'boss', { weightG: number; at: number }>>;

/** Lo que usa este módulo del guardado (SaveData lo cumple). */
export interface CookSave {
  catches: CatchX[];
  doblones: number;
  reputation: number;
  cleaned: number;
  settings: { mode: EcoMode };
  daily?: DailyState & { dish?: Dish };
  cookbook?: Cookbook;
  buff?: Buff | null;
  records?: Records;
  flags?: { proInvite?: boolean };
}

/* ------------------------------------------------------------------ Plato del día */

/** Receta que pide el Capitán un día (AAAA-MM-DD): la misma para todos los jugadores. */
export function dishOfDay(day: string): RecipeId {
  const r = seeded(`egi-dish:${day}`);
  return DISH_POOL[Math.floor(r() * DISH_POOL.length) % DISH_POOL.length];
}

/** Plato del día de hoy (se crea al vuelo y se renueva con el día). */
export function ensureDish(s: CookSave, now = new Date()): Dish {
  const d = ensureDay(s, now) as DailyState & { dish?: Dish };
  if (!d.dish || d.dish.day !== d.day) d.dish = { day: d.day, recipe: dishOfDay(d.day), done: false };
  return d.dish;
}

/* ------------------------------------------------------------------ valor de la captura */

/** Estrellas finales: las del combate, con el mínimo que da el efecto «Kraken a la gallega». */
export function finalStars(c: CatchX, buff?: Buff | null): Stars {
  const st = starsOf(c);
  return buff?.kind === 'minStars' && st < buff.value ? (buff.value as Stars) : st;
}

/** Lo que vale vender en la lonja (0 si es pequeño o ilegal), con el efecto «plancha» si está activo. */
export function sellValue(c: CatchX, mode: EcoMode, buff?: Buff | null): number {
  const base = catchReward(c.weightG, true, isUndersize(c), c.boss, { mode, quality: finalStars(c, buff), combo: c.combo ?? 0 });
  return buff?.kind === 'sellMul' && base > 0 ? Math.round(base * buff.value) : base;
}

/** Reputación al soltar: la del juicio (×1,5 en Lobo de Mar) más el efecto «bocadillo». */
export function releaseRep(c: CatchX, mode: EcoMode, buff?: Buff | null): RepChange {
  const r = judgeCatch(c, false, mode);
  return buff?.kind === 'repRelease' ? { delta: r.delta + buff.value, reason: r.reason } : r;
}

/** Récord personal de la especie (o del Kraken) antes de esta captura. */
export function recordInfo(s: CookSave, c: CatchX): { isRecord: boolean; prevG: number } {
  const k = c.boss ? 'boss' : c.species;
  const prev = s.records?.[k]?.weightG ?? 0;
  return { isRecord: c.weightG > prev, prevG: prev };
}

/** Todo lo que necesita la ficha de captura para pintar los tres destinos. */
export interface CatchOffer {
  stars: Stars;
  combo: number;
  clean: boolean;
  small: boolean;
  mode: EcoMode;
  sell: number;
  release: RepChange;
  recipes: Recipe[];
  /** Receta propuesta por defecto. */
  recipe: Recipe | null;
  dish: Dish;
  /** Cocinar la receta propuesta completa el Plato del día. */
  isDish: boolean;
  /** La receta propuesta aún no está en el recetario. */
  isNew: boolean;
  record: { isRecord: boolean; prevG: number };
  buff: Buff | null;
}

export function catchOffer(s: CookSave, c: CatchX, now = new Date()): CatchOffer {
  const mode = c.mode ?? s.settings.mode;
  const buff = s.buff ?? null;
  const dish = ensureDish(s, now);
  const small = isUndersize(c);
  const recipes = small ? [] : recipesFor(c);
  const recipe = bestRecipe(recipes, s.cookbook ?? {}, dish.done ? null : dish.recipe);
  const stars = finalStars(c, buff);
  return {
    stars,
    combo: c.combo ?? 0,
    clean: stars === 3 && !c.torn,
    small,
    mode,
    sell: sellValue(c, mode, buff),
    release: releaseRep(c, mode, buff),
    recipes,
    recipe,
    dish,
    isDish: !!recipe && !dish.done && recipe.id === dish.recipe,
    isNew: !!recipe && !s.cookbook?.[recipe.id],
    record: recordInfo(s, c),
    buff,
  };
}

/* ------------------------------------------------------------------ decisión */

export interface Outcome {
  fate: Fate;
  coins: number;
  rep: RepChange;
  /** Receta cocinada (si fate === 'cook'). */
  recipe?: Recipe;
  /** Primera vez que se cocina: pago único. */
  isNew: boolean;
  /** Cocinada como Plato del día. */
  dish: boolean;
  /** Efecto que queda activo tras la decisión. */
  buff: Buff | null;
  /** Doblones por partes, para el mensaje de la cocina. */
  firstCoins: number;
  dishCoins: number;
}

/**
 * Aplica la decisión del jugador sobre el guardado: destino y datos en la captura, recetario,
 * efecto, Plato del día y récord. NO suma doblones ni reputación (los devuelve) ni empuja la
 * captura a save.catches: eso lo hace game.ts para que el marcador y los toasts se actualicen.
 * Pequeño o ilegal: solo se puede soltar (cualquier otro destino se convierte en soltar).
 */
export function decideCatch(s: CookSave, c: CatchX, fate: Fate, recipeId?: RecipeId, now = new Date()): Outcome {
  const off = catchOffer(s, c, now);
  if (off.small) fate = 'release';
  let recipe: Recipe | undefined;
  if (fate === 'cook') {
    recipe = (recipeId && off.recipes.find((r) => r.id === recipeId)) || off.recipe || undefined;
    if (!recipe) fate = 'sell';
  }
  c.mode = off.mode;
  c.quality = off.stars;
  c.fate = fate;
  if (recipe) c.recipe = recipe.id;

  // Récord personal (sea cual sea el destino).
  const rk = c.boss ? 'boss' : c.species;
  if (off.record.isRecord) (s.records ??= {})[rk] = { weightG: c.weightG, at: now.getTime() };

  // El efecto activo se gasta en esta captura (la lonja «plancha» solo al vender).
  let buff = s.buff ?? null;
  if (buff && (buff.kind !== 'sellMul' || fate === 'sell')) {
    buff = { ...buff, left: buff.left - 1 };
    if (buff.left <= 0) buff = null;
  }

  let coins = 0;
  let firstCoins = 0;
  let dishCoins = 0;
  let isNew = false;
  let dish = false;
  let rep: RepChange;
  if (fate === 'release') rep = off.release;
  else if (fate === 'sell') {
    coins = off.sell;
    rep = judgeCatch(c, true, off.mode);
  } else {
    const r = recipe!;
    const book = (s.cookbook ??= {});
    const e = book[r.id];
    isNew = !e;
    if (isNew) firstCoins = r.firstReward;
    book[r.id] = { n: (e?.n ?? 0) + 1, firstAt: e?.firstAt ?? now.getTime(), bestG: Math.max(e?.bestG ?? 0, c.weightG) };
    if (!off.dish.done && off.dish.recipe === r.id) {
      dish = true;
      off.dish.done = true;
      // El Plato del día paga el doble de la lonja (sin el efecto de venta) y +2 de reputación.
      dishCoins = 2 * catchReward(c.weightG, true, false, c.boss, { mode: off.mode, quality: off.stars, combo: c.combo ?? 0 });
    }
    coins = firstCoins + dishCoins;
    rep = dish ? { delta: 2, reason: tx('El Capitán se relame con el Plato del día', 'The Captain licks his lips at the dish of the day') } : judgeCatch(c, true, off.mode);
    buff = { kind: r.buff.kind, value: r.buff.value, left: r.buff.uses, recipe: r.id };
  }
  s.buff = buff;
  return { fate, coins, rep, recipe, isNew, dish, buff, firstCoins, dishCoins };
}

/* ------------------------------------------------------------------ efectos sobre la sesión */

/** Campos de FishingSession que tocan los efectos (los de la pelea los añade el WP1). */
export interface BuffTarget {
  warnMul?: number;
  sweetWiden?: number;
  holdRegenMul?: number;
  energyDrainMul?: number;
  sizeMul: number;
  spotBonus: number;
}
/** Lo último que escribió applyBuff en sizeMul/spotBonus, para no multiplicar dos veces. */
export interface BuffMemo {
  size?: { base: number; out: number };
  spot?: { base: number; out: number };
}

/**
 * Aplica el efecto activo a la sesión (o lo quita si no hay). Se llama en cada lance.
 * sizeMul y spotBonus los recalcula el juego según el puesto: si el valor ha cambiado desde la
 * última escritura se toma como base nueva; si no, se parte de la base guardada.
 */
export function applyBuff(t: BuffTarget, buff: Buff | null | undefined, memo: BuffMemo): void {
  const k = buff?.kind;
  t.warnMul = k === 'warnMul' ? buff!.value : 1;
  t.sweetWiden = k === 'sweetWiden' ? buff!.value : 0;
  t.holdRegenMul = k === 'holdRegen' ? buff!.value : 1;
  t.energyDrainMul = k === 'energyDrain' ? buff!.value : 1;
  const mul = (cur: number, m: BuffMemo['size'], f: number) => {
    const base = m && m.out === cur ? m.base : cur;
    return { base, out: base * f };
  };
  memo.size = mul(t.sizeMul, memo.size, k === 'sizeMul' ? buff!.value : 1);
  t.sizeMul = memo.size.out;
  memo.spot = mul(t.spotBonus, memo.spot, k === 'spotBonus' ? buff!.value : 1);
  t.spotBonus = memo.spot.out;
}

/* ------------------------------------------------------------------ invitación a Lobo de Mar */

/**
 * ¿La captura fue limpia? Usa `clean` o las estrellas del combate (WP1).
 * HOOK WP1: si la captura no trae ni `clean` ni estrellas (combate antiguo), se toma como
 * aproximación que haya sido de buen tamaño. Cuando el WP1 rellene `clean`, esta rama deja de usarse.
 */
export function wasClean(c: CatchX): boolean {
  if (c.clean !== undefined) return c.clean && !c.torn;
  if (c.quality !== undefined || c.stars !== undefined) return starsOf(c) === 3;
  return !isUndersize(c); // HOOK WP1: aproximación sin datos de combate
}

/** Tras 10 capturas en Grumete con al menos un 60 % limpias, el Capitán invita (una sola vez). */
export function shouldInvite(s: CookSave): boolean {
  if (s.flags?.proInvite || s.settings.mode !== 'arcade') return false;
  const list = s.catches.filter((c) => !c.trash && c.mode === 'arcade');
  if (list.length < 10) return false;
  return list.filter(wasClean).length / list.length >= 0.6;
}

export { RECIPE };
