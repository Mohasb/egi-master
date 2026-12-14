/**
 * Lógica pura de los minijuegos del Arcade (sin DOM ni canvas): azar con semilla, colisiones,
 * puntuación, recompensas y generación de obstáculos. Todo lo que se puede probar con Vitest.
 */

export type ArcadeId = 'ink' | 'runner' | 'reflex' | 'clean';
export const ARCADE_IDS: ArcadeId[] = ['ink', 'runner', 'reflex', 'clean'];

/* ------------------------------------------------------------------ azar */

/** Generador pseudoaleatorio con semilla (mulberry32): misma semilla, misma partida. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const range = (r: () => number, a: number, b: number) => a + (b - a) * r();
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/* ------------------------------------------------------------ colisiones */

export function circleHit(ax: number, ay: number, ar: number, bx: number, by: number, br: number): boolean {
  const dx = ax - bx;
  const dy = ay - by;
  const r = ar + br;
  return dx * dx + dy * dy < r * r;
}

/** Círculo contra rectángulo alineado (x, y = esquina superior izquierda). */
export function circleRectHit(cx: number, cy: number, r: number, x: number, y: number, w: number, h: number): boolean {
  const nx = clamp(cx, x, x + w);
  const ny = clamp(cy, y, y + h);
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}

/* ------------------------------------------------------------ recompensa */

export const MAX_COINS = 60;
/** Doblones por partida: puntos / 10, como mucho 60. */
export const coinsFor = (score: number) => clamp(Math.floor(Math.max(0, score) / 10), 0, MAX_COINS);

/* ---------------------------------------------------------------- récords */

export const RECORDS_KEY = 'egging-game.arcade.v1';
export interface ArcadeRecords {
  best: Partial<Record<ArcadeId, number>>;
  plays: Partial<Record<ArcadeId, number>>;
}
export function parseRecords(raw: string | null): ArcadeRecords {
  try {
    const o = raw ? (JSON.parse(raw) as Partial<ArcadeRecords>) : {};
    return { best: { ...(o.best ?? {}) }, plays: { ...(o.plays ?? {}) } };
  } catch {
    return { best: {}, plays: {} };
  }
}
/** Apunta una partida; devuelve si es récord nuevo (sin mutar la entrada). */
export function addResult(rec: ArcadeRecords, id: ArcadeId, score: number): { rec: ArcadeRecords; newBest: boolean } {
  const prev = rec.best[id] ?? 0;
  const newBest = score > prev;
  return {
    rec: { best: { ...rec.best, [id]: Math.max(prev, score) }, plays: { ...rec.plays, [id]: (rec.plays[id] ?? 0) + 1 } },
    newBest,
  };
}

/* ------------------------------------------------- Esquiva el tintazo */

export const INK_TIME = 45;
export const INK_LIVES = 3;
/** Segundos entre chorros de tinta: empieza tranquilo y se acelera. */
export const inkInterval = (t: number) => Math.max(0.32, 1.05 - t * 0.017);
/** Velocidad de caída (fracción de la altura por segundo). */
export const inkSpeed = (t: number) => 0.32 + t * 0.011;
/** Puntos: 5 por segundo aguantado y 2 por cada nube esquivada. */
export const inkScore = (seconds: number, dodged: number) => Math.floor(seconds * 5) + dodged * 2;

export interface InkDrop {
  /** Posición horizontal 0..1. */
  u: number;
  /** Radio en fracción del lado corto. */
  r: number;
  /** Multiplicador de velocidad. */
  k: number;
  /** Movimiento lateral (fracción por segundo). */
  drift: number;
}
export function makeInk(r: () => number, t: number): InkDrop {
  const big = r() < Math.min(0.35, 0.1 + t * 0.006);
  return { u: range(r, 0.06, 0.94), r: big ? range(r, 0.085, 0.11) : range(r, 0.045, 0.068), k: range(r, 0.85, 1.25), drift: t > 15 ? range(r, -0.08, 0.08) : 0 };
}

/* ------------------------------------------------- Carrera de calamares */

export const RUN_TIME = 45;
export const RUN_LIVES = 3;
/** Velocidad de avance en «largos de pantalla» por segundo: va subiendo. */
export const runSpeed = (t: number) => 0.42 + t * 0.012;
/** Puntos: 1 por cada 10 % de pantalla recorrida y 15 por gamba. */
export const runScore = (dist: number, shrimps: number) => Math.floor(dist * 10) + shrimps * 15;

export type RunKind = 'rock' | 'weed' | 'shrimp';
export interface RunItem {
  kind: RunKind;
  /** Centro transversal 0..1 (posición a lo ancho del carril). */
  u: number;
  /** Medio ancho transversal (fracción) para algueros; radio para rocas y gambas. */
  half: number;
  /** Distancia a lo largo del recorrido (en largos de pantalla) en la que aparece. */
  d: number;
  /** Semilla de dibujo. */
  s: number;
}
/** Hueco libre mínimo que se deja en cada fila (fracción del ancho). */
export const RUN_GAP = 0.3;

/** Intervalos [a, b] que ocupan los obstáculos (no las gambas) de una fila. */
export function blocked(row: RunItem[]): [number, number][] {
  return row
    .filter((o) => o.kind !== 'shrimp')
    .map((o) => [clamp(o.u - o.half, 0, 1), clamp(o.u + o.half, 0, 1)] as [number, number])
    .sort((a, b) => a[0] - b[0]);
}
/** Mayor hueco libre de una fila. */
export function largestGap(row: RunItem[]): number {
  let best = 0;
  let x = 0;
  for (const [a, b] of blocked(row)) {
    best = Math.max(best, a - x);
    x = Math.max(x, b);
  }
  return Math.max(best, 1 - x);
}

/**
 * Genera una fila de obstáculos a la distancia d, con dificultad 0..1. Siempre deja un hueco de
 * al menos RUN_GAP y a menudo pone una gamba en él.
 */
export function makeRunRow(r: () => number, d: number, diff: number): RunItem[] {
  const row: RunItem[] = [];
  const gapW = range(r, RUN_GAP + 0.06, 0.5 - diff * 0.12);
  const gapC = range(r, gapW / 2, 1 - gapW / 2);
  const g0 = gapC - gapW / 2;
  const g1 = gapC + gapW / 2;
  const fill = (a: number, b: number) => {
    let x = a;
    while (b - x > 0.08) {
      if (r() < 0.32 - diff * 0.12) {
        x += range(r, 0.06, 0.16); // hueco pequeño entre piedras
        continue;
      }
      if (r() < 0.4) {
        const w = Math.min(b - x, range(r, 0.16, 0.34));
        row.push({ kind: 'weed', u: x + w / 2, half: w / 2, d, s: r() });
        x += w;
      } else {
        const rad = Math.min((b - x) / 2, range(r, 0.06, 0.1));
        if (rad < 0.04) break;
        row.push({ kind: 'rock', u: x + rad, half: rad, d: d + range(r, -0.03, 0.03), s: r() });
        x += rad * 2;
      }
    }
  };
  fill(0, g0);
  fill(g1, 1);
  if (r() < 0.55) row.push({ kind: 'shrimp', u: gapC, half: 0.035, d, s: r() });
  return row;
}

/** Recorrido completo con semilla: filas cada cierto tramo, más juntas según avanza. */
export function makeRunCourse(seed: number, length: number): RunItem[] {
  const r = rng(seed);
  const out: RunItem[] = [];
  let d = 1.1;
  while (d < length) {
    const diff = clamp(d / 28, 0, 1);
    out.push(...makeRunRow(r, d, diff));
    // Gambas sueltas entre filas.
    if (r() < 0.35) out.push({ kind: 'shrimp', u: range(r, 0.1, 0.9), half: 0.035, d: d + 0.27, s: r() });
    d += range(r, 0.62, 0.8) - diff * 0.18;
  }
  return out;
}

/* ------------------------------------------------- Clavada de reflejos */

export const REFLEX_ROUNDS = 8;
export interface ReflexRound {
  /** Espera hasta la picada de verdad (s). */
  wait: number;
  /** Momentos de falsos avisos (s desde el inicio de la ronda), todos antes de la picada. */
  fakes: number[];
  /** Ventana para clavar (s): se estrecha ronda a ronda. */
  window: number;
}
export function reflexWindow(i: number) {
  return Math.max(0.36, 0.95 - i * 0.075);
}
export function makeReflexRounds(seed: number, n = REFLEX_ROUNDS): ReflexRound[] {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const wait = range(r, 1.4, 3.4);
    const nf = i < 1 ? 0 : r() < 0.35 + i * 0.06 ? (r() < 0.3 && i > 3 ? 2 : 1) : 0;
    const fakes: number[] = [];
    for (let k = 0; k < nf; k++) fakes.push(range(r, 0.5, wait - 0.55));
    fakes.sort((a, b) => a - b);
    return { wait, fakes: fakes.filter((f, k) => k === 0 || f - fakes[k - 1] > 0.5), window: reflexWindow(i) };
  });
}
/** Puntos de una ronda según el tiempo de reacción (s): 0 si llega tarde. */
export function reflexPoints(rt: number, window: number): number {
  if (rt < 0 || rt > window) return 0;
  return Math.round(15 + 85 * (1 - rt / window));
}
/** Cómo de buena fue la clavada. */
export function reflexGrade(rt: number, window: number): 'perfect' | 'good' | 'late' | 'miss' {
  if (rt < 0 || rt > window) return 'miss';
  const f = rt / window;
  return f < 0.4 ? 'perfect' : f < 0.75 ? 'good' : 'late';
}

/* ------------------------------------------------- Limpia el puerto */

export const CLEAN_TIME = 40;
export type TrashKind = 'bottle' | 'can' | 'bag' | 'net' | 'squid';
export const TRASH_POINTS: Record<TrashKind, number> = { bottle: 10, can: 10, bag: 12, net: 20, squid: -15 };
export interface Trash {
  kind: TrashKind;
  u: number;
  v: number;
  /** Segundos a flote antes de hundirse. */
  life: number;
  /** Deriva horizontal (fracción por segundo). */
  vx: number;
  s: number;
}
export const cleanInterval = (t: number) => Math.max(0.42, 1.0 - t * 0.016);
export function makeTrash(r: () => number, t: number): Trash {
  const x = r();
  const kind: TrashKind = x < 0.14 ? 'squid' : x < 0.4 ? 'bottle' : x < 0.65 ? 'can' : x < 0.86 ? 'bag' : 'net';
  return { kind, u: range(r, 0.1, 0.9), v: range(r, 0.3, 0.88), life: Math.max(1.5, range(r, 3.2, 4.4) - t * 0.04), vx: range(r, -0.04, 0.04), s: r() };
}
/** Multiplicador de racha: +10 % por cada pieza seguida, hasta x2. */
export const comboMult = (combo: number) => Math.min(2, 1 + Math.max(0, combo - 1) * 0.1);
