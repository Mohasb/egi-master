/**
 * Recetario del Capitán Tintanegra (diseño, sección 5.3): 9 recetas que se desbloquean cocinando
 * un calamar que cumple su condición. Cada plato da un efecto temporal («barriga llena») para las
 * siguientes capturas. Sin dependencias del motor 3D: se prueba con Vitest.
 */
import { tx } from '../i18n';
import { SPECIES } from './species';
import { catchQuality, type EcoMode, type Stars } from './economy';
import type { Catch } from '../sim/fishing';

/**
 * Campos de la captura que rellena el WP1 (nuevo combate) y el WP3 (destino). Se declaran aquí,
 * opcionales, para no tocar src/sim/fishing.ts; se leen siempre con valores por defecto.
 */
export type CatchX = Catch & {
  /** Estrellas de calidad (1 a 3). */
  quality?: Stars;
  /** Alias tolerado por si llega con otro nombre (no está en el contrato del diseño). */
  stars?: Stars;
  /** Captura limpia: nunca rojo ni flojo. */
  clean?: boolean;
  /** Se le arrancó un brazo en la pelea. */
  torn?: boolean;
  /** Sueltas perfectas encadenadas. */
  combo?: number;
  /** Clavada perfecta. */
  perfectStrike?: boolean;
  mode?: EcoMode;
  fate?: 'release' | 'sell' | 'cook';
  recipe?: RecipeId;
};

export type RecipeId = 'rabas' | 'plancha' | 'romana' | 'bocadillo' | 'chipirones' | 'tinta' | 'arrozNegro' | 'relleno' | 'kraken';
export type BuffKind = 'warnMul' | 'sellMul' | 'holdRegen' | 'repRelease' | 'sweetWiden' | 'energyDrain' | 'sizeMul' | 'spotBonus' | 'minStars';

export interface Recipe {
  id: RecipeId;
  name: string;
  /** Color de la lámina del recetario. */
  art: string;
  firstReward: number;
  match: (c: CatchX) => boolean;
  buff: { kind: BuffKind; value: number; uses: number };
  /** Condición, en corto. */
  text: string;
  /** Efecto, en corto (para la ficha y el recetario). */
  effect: string;
}

/** Estrellas de una captura: las que trae del combate o, si no, las que salen de clean/torn. */
export const starsOf = (c: CatchX): Stars => c.quality ?? c.stars ?? catchQuality(c);
export const isNightCatch = (c: Catch) => {
  const h = new Date(c.time).getHours();
  return h >= 21 || h < 6;
};
const squid = (c: Catch) => !c.trash && (c.species === 'loligo' || c.species === 'alloteuthis');
/** Pequeño o por debajo de la talla legal (lo mismo que la ficha y la reputación). */
export function isUndersize(c: Catch): boolean {
  const sp = SPECIES[c.species];
  if (!sp) return false;
  return c.weightG < sp.goodPracticeMinG || (sp.legal.kind === 'weight' && sp.legal.value !== undefined && c.weightG < sp.legal.value);
}

export const RECIPES: Recipe[] = [
  {
    id: 'rabas', name: tx('Rabas del Tintanegra', "Tintanegra's squid rings"), art: '#f2c46b', firstReward: 60,
    match: (c) => c.species === 'loligo' && !c.boss && c.weightG >= 80 && c.weightG < 250,
    buff: { kind: 'warnMul', value: 1.25, uses: 5 },
    text: tx('Calamar común de 80 a 250 g', 'Common squid, 80 to 250 g'),
    effect: tx('Avisos de pelea más largos', 'Longer fight warnings'),
  },
  {
    id: 'plancha', name: tx('Calamar a la plancha', 'Grilled squid'), art: '#d9915a', firstReward: 80,
    match: (c) => squid(c) && !c.boss && c.weightG >= 250 && c.weightG <= 600,
    buff: { kind: 'sellMul', value: 1.2, uses: 3 },
    text: tx('Calamar de 250 a 600 g', 'Squid of 250 to 600 g'),
    effect: tx('Próximas ventas en lonja +20 %', 'Next market sales +20%'),
  },
  {
    id: 'romana', name: tx('Calamares a la romana', 'Fried squid'), art: '#ffd98a', firstReward: 80,
    match: (c) => squid(c) && c.weightG >= 150 && !isNightCatch(c),
    buff: { kind: 'holdRegen', value: 1.5, uses: 5 },
    text: tx('150 g o más, de día', '150 g or more, by day'),
    effect: tx('El agarre se recupera +50 %', 'Grip recovers +50%'),
  },
  {
    id: 'bocadillo', name: tx('Bocadillo de calamares', 'Squid sandwich'), art: '#e0a85c', firstReward: 50,
    match: (c) => squid(c),
    buff: { kind: 'repRelease', value: 1, uses: 5 },
    text: tx('Cualquier calamar legal', 'Any legal squid'),
    effect: tx('+1 reputación extra al soltar', '+1 extra reputation on release'),
  },
  {
    id: 'chipirones', name: tx('Chipirones encebollados', 'Little squid with onions'), art: '#c9a46e', firstReward: 70,
    match: (c) => c.species === 'alloteuthis',
    buff: { kind: 'sweetWiden', value: 0.05, uses: 5 },
    text: tx('Calamarín (Alloteuthis)', 'Little squid (Alloteuthis)'),
    effect: tx('Zona dorada más ancha', 'Wider golden zone'),
  },
  {
    id: 'tinta', name: tx('Calamares en su tinta', 'Squid in its own ink'), art: '#3a3550', firstReward: 120,
    match: (c) => squid(c) && starsOf(c) === 3,
    buff: { kind: 'energyDrain', value: 1.3, uses: 5 },
    text: tx('Captura limpia (3 estrellas)', 'Clean catch (3 stars)'),
    effect: tx('Se cansa +30 % en la zona dorada', 'Tires +30% in the golden zone'),
  },
  {
    id: 'arrozNegro', name: tx('Arroz negro', 'Black rice'), art: '#4a4440', firstReward: 120,
    match: (c) => squid(c) && c.weightG >= 400 && isNightCatch(c),
    buff: { kind: 'sizeMul', value: 1.1, uses: 5 },
    text: tx('400 g o más, de noche', '400 g or more, at night'),
    effect: tx('Calamares un 10 % más grandes', 'Squid 10% bigger'),
  },
  {
    id: 'relleno', name: tx('Calamar relleno', 'Stuffed squid'), art: '#b86b4b', firstReward: 150,
    match: (c) => squid(c) && c.weightG >= 800,
    buff: { kind: 'spotBonus', value: 1.15, uses: 5 },
    text: tx('800 g o más', '800 g or more'),
    effect: tx('Más picadas (+15 %)', 'More bites (+15%)'),
  },
  {
    id: 'kraken', name: tx('Kraken a la gallega', 'Galician-style Kraken'), art: '#9b5cc9', firstReward: 500,
    match: (c) => !!c.boss,
    buff: { kind: 'minStars', value: 2, uses: 10 },
    text: tx('El Kraken del puerto', 'The Harbour Kraken'),
    effect: tx('Mínimo 2 estrellas por captura', 'At least 2 stars per catch'),
  },
];

export const RECIPE: Record<RecipeId, Recipe> = Object.fromEntries(RECIPES.map((r) => [r.id, r])) as Record<RecipeId, Recipe>;

/** Recetas que cumple una captura (ninguna si es basura, pequeña o ilegal). */
export function recipesFor(c: CatchX): Recipe[] {
  if (c.trash || isUndersize(c)) return [];
  return RECIPES.filter((r) => r.match(c));
}

/** Receta por defecto: Plato del día, después la primera no desbloqueada, después la de más premio. */
export function bestRecipe(list: Recipe[], cookbook: Partial<Record<RecipeId, unknown>> = {}, dish?: RecipeId | null): Recipe | null {
  if (!list.length) return null;
  const d = dish ? list.find((r) => r.id === dish) : undefined;
  if (d) return d;
  const top = (l: Recipe[]) => l.reduce((a, b) => (b.firstReward > a.firstReward ? b : a));
  // Entre las no desbloqueadas, la de más premio (así el Kraken va a «Kraken a la gallega»).
  const fresh = list.filter((r) => !cookbook[r.id]);
  return top(fresh.length ? fresh : list);
}

/** Recetas que puede pedir el Capitán como Plato del día (las que se pueden sacar cualquier día). */
export const DISH_POOL: RecipeId[] = ['rabas', 'plancha', 'romana', 'bocadillo', 'chipirones', 'tinta', 'arrozNegro'];

/** Ilustración pequeña del plato: sartén con el guiso del color de la receta. */
export function recipeArt(r: Recipe, locked = false): string {
  const f = locked ? '#2c3a46' : r.art;
  const rim = locked ? '#3c4b57' : '#e9e2d0';
  const rings = r.id === 'rabas' || r.id === 'romana' || r.id === 'bocadillo';
  const bits = rings
    ? `<circle cx="27" cy="27" r="5" fill="none" stroke="${f}" stroke-width="3.2"/><circle cx="38" cy="25" r="5" fill="none" stroke="${f}" stroke-width="3.2"/><circle cx="33" cy="34" r="5" fill="none" stroke="${f}" stroke-width="3.2"/>`
    : `<ellipse cx="32" cy="29" rx="13" ry="7.5" fill="${f}"/><path d="M22 33 q-3 6 -1 9 M27 35 q-1 6 1 8 M37 35 q1 6 -1 8 M42 33 q3 6 1 9" stroke="${f}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
  return `<svg viewBox="0 0 64 48" aria-hidden="true"><path d="M50 30 h12" stroke="#2a1a10" stroke-width="5" stroke-linecap="round"/><ellipse cx="32" cy="30" rx="22" ry="13" fill="#1d2329" stroke="${rim}" stroke-width="2.4"/>${bits}</svg>`;
}
