/**
 * Torneos: lógica pura (sin DOM ni motor 3D) para poder probarla con Vitest.
 *
 * - Torneo semanal online: uno por semana ISO (lunes 00:00 a domingo 23:59, hora UTC, igual para
 *   todos). La semana es la semilla: sitio, regla y nombre salen de ella.
 * - Torneos contra bots: una partida corta contra pescadores inventados cuyas capturas se simulan
 *   de antemano con una semilla (avanzan con tu tiempo de juego).
 */
import { Rng } from '../sim/rng';
import type { Catch } from '../sim/fishing';

export type Bi = readonly [string, string];
export type Venue = 'costa' | 'barco';
/** Dónde cuenta: costa, barco o cualquiera. */
export type WeekVenue = Venue | 'libre';
export type RuleKind = 'biggest' | 'weight' | 'count' | 'jig';
/** Colores de tela que hay en la caja de inicio (todos pueden jugar la regla de jibionera). */
export type JigCloth = 'naranja' | 'rosa';

export interface Rule {
  kind: RuleKind;
  cloth?: JigCloth;
}

const DAY = 864e5;
const pad = (n: number) => String(n).padStart(2, '0');

/** Semilla numérica de un texto (FNV-1a). */
export function hashStr(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/* ------------------------------------------------------------------ semanas */

export interface WeekInfo {
  /** «2026-W51» (mismo formato que to_char(..., 'IYYY-"W"IW') de Postgres). */
  key: string;
  /** Lunes 00:00 UTC (ms). */
  start: number;
  /** Lunes siguiente 00:00 UTC (ms): el torneo cierra justo ahí. */
  end: number;
}

/** Semana ISO (en UTC) que contiene el instante `ms`. */
export function isoWeek(ms: number): WeekInfo {
  const d = new Date(ms);
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const dow = (new Date(midnight).getUTCDay() + 6) % 7; // lunes = 0
  const start = midnight - dow * DAY;
  const thursday = new Date(start + 3 * DAY);
  const year = thursday.getUTCFullYear();
  const jan4 = Date.UTC(year, 0, 4);
  const w1 = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY;
  const week = 1 + Math.round((start - w1) / (7 * DAY));
  return { key: `${year}-W${pad(week)}`, start, end: start + 7 * DAY };
}

/** Semana anterior a una dada. */
export const prevWeek = (w: WeekInfo): WeekInfo => isoWeek(w.start - 1);

/* ------------------------------------------------------------------ torneo semanal */

export interface WeeklyTourney {
  week: WeekInfo;
  venue: WeekVenue;
  rule: Rule;
  name: Bi;
}

const VENUE_NAME: Record<WeekVenue, Bi> = {
  costa: ['del Muelle', 'of the Quay'],
  barco: ['de Altura', 'of the High Seas'],
  libre: ['de los Siete Mares', 'of the Seven Seas'],
};
const RULE_NAME: Record<RuleKind, Bi> = {
  biggest: ['Copa del Calamar Gordo', 'Fat Squid Cup'],
  weight: ['Gran Kilada', 'Great Weigh-In'],
  count: ['Maratón de la Tinta', 'Ink Marathon'],
  jig: ['Trofeo', 'Trophy'],
};
const CLOTH_NAME: Record<JigCloth, Bi> = {
  naranja: ['Naranja Mecánica', 'Clockwork Orange'],
  rosa: ['Pantera Rosa', 'Pink Panther'],
};

/** El torneo de la semana: igual para todos, sale solo de la clave de la semana. */
export function weeklyTourney(week: WeekInfo): WeeklyTourney {
  const rng = new Rng(hashStr('egi-week-' + week.key));
  const venue = rng.pick<WeekVenue>(['costa', 'barco', 'libre']);
  // La regla de jibionera solo en costa: en barco se pesca con el montaje del barco.
  const kinds: RuleKind[] = venue === 'costa' ? ['biggest', 'weight', 'count', 'jig'] : ['biggest', 'weight', 'count'];
  const kind = rng.pick(kinds);
  const rule: Rule = kind === 'jig' ? { kind, cloth: rng.pick<JigCloth>(['naranja', 'rosa']) } : { kind };
  const name: Bi =
    kind === 'jig'
      ? [`${RULE_NAME.jig[0]} ${CLOTH_NAME[rule.cloth!][0]}`, `${CLOTH_NAME[rule.cloth!][1]} ${RULE_NAME.jig[1]}`]
      : [`${RULE_NAME[kind][0]} ${VENUE_NAME[venue][0]}`, `${RULE_NAME[kind][1]} ${VENUE_NAME[venue][1]}`];
  return { week, venue, rule, name };
}

/* ------------------------------------------------------------------ capturas y puntos */

const SQUID = new Set(['loligo', 'alloteuthis', 'todarodes', 'illex']);
export const isSquidCatch = (c: Pick<Catch, 'species' | 'trash'>) => !c.trash && SQUID.has(c.species);

/** ¿La captura se hizo en ese sitio? (la nasa no cuenta: no es pesca con caña). */
export function venueOf(c: Pick<Catch, 'method'>): Venue | null {
  const m = c.method ?? 'costa';
  if (m === 'nasa') return null;
  return m === 'costa' ? 'costa' : 'barco';
}

/**
 * ¿Suma para el torneo? `cloth` = tela de la jibionera montada al hacer la captura (solo costa).
 */
export function accepts(rule: Rule, venue: WeekVenue, c: Pick<Catch, 'species' | 'trash' | 'method' | 'weightG'>, cloth?: string | null): boolean {
  if (c.trash || !(c.weightG > 0)) return false;
  const v = venueOf(c);
  if (!v) return false;
  if (venue !== 'libre' && v !== venue) return false;
  if (rule.kind === 'biggest') return isSquidCatch(c);
  if (rule.kind === 'jig') return v === 'costa' && !!rule.cloth && cloth === rule.cloth;
  return true;
}

/** Nueva marca tras una captura válida. */
export function addScore(kind: RuleKind, score: number, weightG: number): number {
  if (kind === 'biggest') return Math.max(score, Math.round(weightG));
  if (kind === 'weight') return score + Math.round(weightG);
  return score + 1;
}

/** Topes razonables (los mismos que valida la base de datos). */
export const MAX_SCORE: Record<RuleKind, number> = { biggest: 60000, weight: 2_000_000, count: 3000, jig: 3000 };

/* ------------------------------------------------------------------ premios semanales */

/** Doblones por puesto (mismo reparto que egi_tourney_claim en supabase/egi-tourney.sql). */
export function weeklyPrize(rank: number): number {
  if (rank < 1) return 0;
  if (rank === 1) return 3000;
  if (rank === 2) return 2000;
  if (rank === 3) return 1200;
  if (rank <= 10) return 500;
  return 150;
}

/* ------------------------------------------------------------------ torneos contra bots */

export type Tier = 'novato' | 'medio' | 'leyenda';
export const TIER_IDS: Tier[] = ['novato', 'medio', 'leyenda'];

export interface TierDef {
  name: Bi;
  /** Inscripción en doblones. */
  entry: number;
  /** Número de bots rivales. */
  bots: number;
  /** Duración en segundos de juego. */
  durS: number;
  /** Premios del 1.º, 2.º y 3.º. */
  prizes: [number, number, number];
  /** Calamares por minuto de un bot normal de esta categoría. */
  rate: number;
  /** Peso medio de sus capturas (g). */
  meanG: number;
}

export const TIERS: Record<Tier, TierDef> = {
  novato: { name: ['Copa Grumete', 'Deckhand Cup'], entry: 60, bots: 5, durS: 300, prizes: [400, 220, 120], rate: 0.35, meanG: 200 },
  medio: { name: ['Liga del Puerto', 'Harbour League'], entry: 250, bots: 7, durS: 420, prizes: [1200, 700, 400], rate: 0.55, meanG: 280 },
  leyenda: { name: ['Gran Desafío de Leyenda', 'Grand Legend Challenge'], entry: 800, bots: 9, durS: 540, prizes: [3500, 2000, 1200], rate: 0.8, meanG: 380 },
};

/** Forma de pescar de cada bot. */
export type Style = 'steady' | 'fast' | 'late' | 'streaky' | 'big' | 'lucky';

export interface BotDef {
  name: string;
  style: Style;
  /** Cómo es, en una línea. */
  bio: Bi;
  /** Color del avatar. */
  c: string;
}

export const BOTS: BotDef[] = [
  { name: 'Tío Bartolo', style: 'steady', c: '#d8573f', bio: ['Cuarenta años en el muelle. Dice que inventó la jibionera.', 'Forty years on the quay. Claims he invented the squid jig.'] },
  { name: 'La Morena', style: 'fast', c: '#7a3fd8', bio: ['Sale como un cohete. Luego se toma un café.', 'Starts like a rocket. Then stops for coffee.'] },
  { name: 'Doña Remedios', style: 'steady', c: '#4fb38a', bio: ['Ochenta y dos años, termo de caldo y cero piedad.', 'Eighty-two, a flask of broth and zero mercy.'] },
  { name: 'Paco «El Sonda»', style: 'big', c: '#2c6fbb', bio: ['Pocos, pero gordos. Siempre gordos.', 'Few, but fat. Always fat.'] },
  { name: 'El Rubio de Benidorm', style: 'late', c: '#f2b33d', bio: ['Habla más que pesca. Hasta el último minuto.', 'Talks more than he fishes. Until the final minute.'] },
  { name: 'Chema Doblete', style: 'streaky', c: '#e86a5a', bio: ['O no saca nada o saca tres seguidos.', 'Either nothing or three in a row.'] },
  { name: 'Lola la Lancera', style: 'fast', c: '#c27ae0', bio: ['Lanza tan lejos que a veces pesca en el pueblo de al lado.', 'Casts so far she sometimes fishes in the next town.'] },
  { name: 'El Sobrino del Capitán', style: 'lucky', c: '#5ce1b9', bio: ['No sabe ni montar el bajo. Pero la suerte le quiere.', 'Cannot even tie a leader. But luck loves him.'] },
  { name: 'Kevin Streamer', style: 'streaky', c: '#ff6b8b', bio: ['Retransmite cada lance en directo. Tiene tres seguidores.', 'Streams every cast live. He has three followers.'] },
  { name: 'Don Anselmo', style: 'big', c: '#8a6a3a', bio: ['Pesca con corbata. Solo acepta calamares de buena familia.', 'Fishes in a tie. Only accepts squid from good families.'] },
  { name: 'El Mudo', style: 'steady', c: '#55606e', bio: ['No ha dicho una palabra en treinta años. Ni falta que hace.', 'Has not said a word in thirty years. No need.'] },
  { name: 'Pepa Potera', style: 'late', c: '#3fa35a', bio: ['Se guarda la jibionera buena para el final.', 'Saves her best jig for the end.'] },
  { name: 'Manolo Tintas', style: 'lucky', c: '#0b0f18', bio: ['Siempre acaba manchado de tinta. Siempre.', 'Always ends up covered in ink. Always.'] },
  { name: 'Sardinilla', style: 'fast', c: '#7ab8ff', bio: ['Tiene doce años y ya te ha ganado dos veces.', 'Twelve years old and has beaten you twice already.'] },
];

export interface BotCatch {
  /** Segundo de juego en el que la saca. */
  t: number;
  g: number;
}

export interface BotRunner {
  def: BotDef;
  catches: BotCatch[];
}

/** Intensidad relativa (0..~2) de cada estilo según el avance de la partida (0..1). */
export function styleShape(style: Style, x: number, phase = 0): number {
  switch (style) {
    case 'fast':
      return 1.6 - 1.2 * x;
    case 'late':
      return 0.45 + 1.6 * x * x;
    case 'streaky':
      return Math.sin((x * 3 + phase) * Math.PI * 2) > 0.2 ? 1.9 : 0.25;
    case 'big':
      return 0.65;
    default:
      return 1;
  }
}

/**
 * Rivales de un torneo y todas sus capturas, simuladas de antemano con la semilla (siempre igual para
 * la misma semilla). `realista`: en Lobo de Mar los bots van algo más despacio, como tú.
 */
export function makeBots(seed: number, tier: Tier, realista = false): BotRunner[] {
  const T = TIERS[tier];
  const rng = new Rng(seed);
  const pool = [...BOTS];
  const out: BotRunner[] = [];
  for (let i = 0; i < T.bots && pool.length; i++) {
    const def = pool.splice(Math.floor(rng.next() * pool.length), 1)[0];
    const skill = rng.range(0.75, 1.25) * (def.style === 'lucky' ? rng.range(0.5, 1.6) : 1);
    const perS = (T.rate / 60) * skill * (realista ? 0.75 : 1);
    const big = def.style === 'big' ? 1.6 : 1;
    const phase = rng.next();
    const catches: BotCatch[] = [];
    // Proceso de Poisson con intensidad variable (aclarado): máximo 2 × la media.
    const lamMax = perS * 2;
    let t = 0;
    for (let guard = 0; guard < 500; guard++) {
      t += -Math.log(Math.max(1e-9, rng.next())) / lamMax;
      if (t >= T.durS) break;
      if (rng.next() * 2 > styleShape(def.style, t / T.durS, phase)) continue;
      const g = Math.round(Math.min(2500, Math.max(40, T.meanG * big * Math.exp(0.45 * rng.gauss() - 0.1))));
      catches.push({ t: Math.round(t * 10) / 10, g });
    }
    out.push({ def, catches });
  }
  return out;
}

export interface Mark {
  score: number;
  n: number;
}

/** Marca de un bot a los `t` segundos según la regla. */
export function botMark(b: BotRunner, t: number, kind: RuleKind): Mark {
  let score = 0;
  let n = 0;
  for (const c of b.catches) {
    if (c.t > t) break;
    n++;
    score = addScore(kind, score, c.g);
  }
  return { score, n };
}

export interface Standing {
  name: string;
  c: string;
  score: number;
  n: number;
  me: boolean;
}

/** Clasificación: de más a menos; si empatas con un bot, vas tú delante. */
export function standings(bots: BotRunner[], t: number, kind: RuleKind, me: Mark, meName: string): Standing[] {
  const rows: Standing[] = bots.map((b) => ({ name: b.def.name, c: b.def.c, ...botMark(b, t, kind), me: false }));
  rows.push({ name: meName, c: '#f2b33d', score: me.score, n: me.n, me: true });
  return rows.sort((a, b) => b.score - a.score || Number(b.me) - Number(a.me) || b.n - a.n);
}

/** Puesto (1..) del jugador. */
export const myRank = (rows: Standing[]) => rows.findIndex((r) => r.me) + 1;

/** Premio del torneo contra bots según el puesto (solo el podio cobra). */
export function botPrize(tier: Tier, rank: number): number {
  return rank >= 1 && rank <= 3 ? TIERS[tier].prizes[rank - 1] : 0;
}

/** Regla del día de cada categoría (igual para todo el día; cambia a medianoche). */
export function dailyBotRule(dayKey: string, tier: Tier): Rule {
  const rng = new Rng(hashStr(`egi-bots-${dayKey}-${tier}`));
  return { kind: rng.pick<RuleKind>(['weight', 'count', 'biggest']) };
}

/** Puntos en texto: gramos, kilos o piezas. */
export function fmtScore(kind: RuleKind, v: number, en = false): string {
  if (kind === 'count' || kind === 'jig') return String(v);
  if (kind === 'weight' && v >= 1000) return `${(v / 1000).toFixed(2).replace('.', en ? '.' : ',')} kg`;
  return `${Math.round(v)} g`;
}

/* ------------------------------------------------------------------ radio de los bots */

const LINES: Record<'catch' | 'overtake' | 'passed', Partial<Record<Style, Bi[]>> & { any: Bi[] }> = {
  catch: {
    any: [
      ['¡Otro pa la nevera!', 'Another one for the cool box!'],
      ['Este va directo a la plancha.', 'This one goes straight to the grill.'],
      ['¿Lo has visto? ¿Lo has visto? Dime que lo has visto.', 'Did you see it? Did you see it? Tell me you saw it.'],
    ],
    steady: [['Uno más. Despacito y con buena letra.', 'One more. Slow and steady.']],
    fast: [['¡Y van...! He perdido la cuenta.', 'And that makes... I lost count.']],
    big: [['Este pesa más que mi suegra. Con perdón.', 'This one weighs more than my mother-in-law. No offence.']],
    lucky: [['¡Ni sé cómo ha pasado!', 'I have no idea how that happened!']],
    late: [['Ahora empieza lo bueno, grumetes.', 'Now the good part starts, deckhands.']],
    streaky: [['¡Racha! ¡Que nadie me hable!', 'Hot streak! Nobody talk to me!']],
  },
  overtake: {
    any: [
      ['Perdona, ¿te adelanto por la izquierda?', 'Excuse me, may I pass on the left?'],
      ['Adiós, adiós. Te saludo desde arriba.', 'Bye, bye. Waving at you from above.'],
      ['Nada personal, grumete. Bueno, un poco sí.', 'Nothing personal, deckhand. Well, a little.'],
    ],
  },
  passed: {
    any: [
      ['¡Eh! ¡Ese calamar era mío!', 'Hey! That squid was mine!'],
      ['Suerte de principiante. Seguro.', 'Beginner\'s luck. Surely.'],
      ['Me ha entrado arena en la jibionera, que conste.', 'For the record, I got sand in my jig.'],
    ],
  },
};

/** Frase de radio de un bot (con su nombre delante). */
export function botLine(kind: 'catch' | 'overtake' | 'passed', b: BotDef, rnd: number): Bi {
  const own = LINES[kind][b.style] ?? [];
  const list = [...own, ...LINES[kind].any];
  const l = list[Math.floor(rnd * list.length) % list.length];
  return [`${b.name}: ${l[0]}`, `${b.name}: ${l[1]}`];
}

/** Lo que dice el Capitán Tintanegra en el podio, según tu puesto. */
export function podiumQuip(rank: number, total: number, rnd: number): Bi {
  const pick = (l: Bi[]) => l[Math.floor(rnd * l.length) % l.length];
  if (rank === 1)
    return pick([
      ['¡Arrr! ¡Campeón! Esta noche invito yo. Bueno, invitas tú, que tienes el premio.', 'Arrr! Champion! Drinks are on me tonight. Well, on you, you have the prize.'],
      ['Que preparen la estatua en el puerto. Con el calamar en la mano.', 'Have them build a statue in the harbour. Squid in hand.'],
    ]);
  if (rank <= 3)
    return pick([
      ['¡Al podio, grumete! El oro para la próxima, que hoy el sol te daba en los ojos.', 'On the podium, deckhand! Gold next time, the sun was in your eyes today.'],
      ['Medalla y doblones. Tu madre estaría orgullosa. Tu jibionera, más.', 'A medal and doubloons. Your mother would be proud. Your jig, even more.'],
    ]);
  if (rank === total)
    return pick([
      ['Último... pero el más guapo del muelle. Eso no te lo quita nadie.', 'Last... but the best-looking on the quay. Nobody can take that away.'],
      ['Los calamares te mandan saludos. Dicen que has sido muy respetuoso con ellos.', 'The squid send their regards. They say you were very respectful.'],
    ]);
  return pick([
    ['En mitad de la tabla, como el queso del bocadillo. Se puede mejorar.', 'Mid-table, like the cheese in a sandwich. Room to improve.'],
    ['Ni tan mal, grumete. La próxima vez, menos mirar a las gaviotas.', 'Not bad, deckhand. Next time, less gull-watching.'],
  ]);
}

/* ------------------------------------------------------------------ retos entre amigos */

/** Torneo contra bots compartible: con el mismo código, mismos rivales, sitio y regla. */
export interface Challenge {
  tier: Tier;
  venue: Venue;
  kind: RuleKind;
  seed: number;
}

const TIER_C: Record<Tier, string> = { novato: 'n', medio: 'm', leyenda: 'l' };
const VENUE_C: Record<Venue, string> = { costa: 'c', barco: 'b' };
const KIND_C: Partial<Record<RuleKind, string>> = { weight: 'w', count: 'c', biggest: 'b' };
const inv = <K extends string>(o: Partial<Record<K, string>>, ch: string) => (Object.keys(o) as K[]).find((k) => o[k] === ch);

/** Código corto: categoría, sitio, regla y semilla en base 36 (p. ej. «ncw1k9xq2»). */
export function encodeChallenge(c: Challenge): string {
  return `${TIER_C[c.tier]}${VENUE_C[c.venue]}${KIND_C[c.kind] ?? 'w'}${(c.seed >>> 0).toString(36)}`;
}

export function decodeChallenge(code: string | null | undefined): Challenge | null {
  const m = /^([nml])([cb])([wcb])([0-9a-z]{1,7})$/.exec((code ?? '').trim().toLowerCase());
  if (!m) return null;
  const seed = parseInt(m[4], 36);
  if (!Number.isFinite(seed) || seed > 0xffffffff) return null;
  return { tier: inv(TIER_C, m[1])!, venue: inv(VENUE_C, m[2])!, kind: inv(KIND_C, m[3])!, seed };
}

/** Código de invitación al torneo semanal. */
export const WEEKLY_CODE = 'semana';
