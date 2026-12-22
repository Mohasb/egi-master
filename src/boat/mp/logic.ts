/**
 * Salida con amigos: lógica pura (sin DOM ni red) para poder probarla.
 *
 * - Códigos de salida y semilla común (misma semilla = mismo mar, misma tormenta, misma hora).
 * - Interpolación/extrapolación de los barcos remotos a partir de muestras a 4-6 Hz.
 * - Miembros de la sala: anfitrión, cupo (6), quién es patrón y quién va a bordo de quién.
 * - Marcador de la salida y avisos (capturas, choques sin penalización).
 */
import { cleanChat } from './social';

/** Como mucho, 6 por salida (barcos o tripulantes). */
export const OUTING_MAX = 6;
/** Letras sin confusiones (sin 0/O, 1/I/L). */
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LEN = 5;
export const OUTING_CODE_RE = /^[A-HJKMNP-Z2-9]{5}$/;

export function makeCode(rand: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < CODE_LEN; i++) s += ALPHA[Math.floor(rand() * ALPHA.length) % ALPHA.length];
  return s;
}

/** Normaliza lo que escribe el jugador (minúsculas, espacios, guiones). */
export function normOutingCode(s: string): string {
  return String(s ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, CODE_LEN);
}
export const outingCodeOk = (s: string) => OUTING_CODE_RE.test(s);

/** Semilla de la salida a partir del código (FNV-1a): todos los del mismo código, el mismo mar. */
export function outingSeed(code: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < code.length; i++) {
    h ^= code.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 99991) + 1;
}

/** Hora de la salida (minutos del día): empieza a las 19:00 y avanza 1 min cada 4 s, hasta las 23:30. */
export const CLOCK_START = 19 * 60;
export const CLOCK_END = 23.5 * 60;
export function clockAt(startAt: number, now: number): number {
  const min = CLOCK_START + Math.max(0, now - startAt) / 4000;
  return Math.min(CLOCK_END, min);
}
/** Al revés: la «hora de salida» (ms) que da esta hora del reloj ahora (para que los demás se pongan en mi hora). */
export function goFromClock(clockMin: number, now: number): number {
  return Math.round(now - Math.max(0, clockMin - CLOCK_START) * 4000);
}

/* ------------------------------------------------------------------ miembros */

export type Role = 'own' | 'aboard';

/** Lo que cada uno publica en la presencia de la sala (solo nombre de usuario, nunca email ni nombre real). */
export interface Member {
  /** id de la cuenta */
  u: string;
  /** nombre de usuario */
  n: string;
  /** cuándo entró en la sala (ms) */
  at: number;
  /** su propio barco o a bordo de otro */
  r: Role;
  /** si va a bordo: id del patrón */
  s?: string;
  /** ya ha zarpado */
  sea: boolean;
  /** hora de salida de la salida (ms) que conoce (la del primero que zarpó) */
  go?: number;
  /** librea / casco del barco (índice) */
  lv?: number;
  /** casco equipado (id de la tienda, si lo hay) */
  hull?: string;
  /** decoraciones puestas (ids de la tienda) */
  dc?: string[];
  /** luz del barco (id de la tienda) */
  li?: string;
  /** semilla del mar que usa (halos y tormenta; todos usan la del que manda) */
  sd?: number;
}

const ROLE_OK = new Set<Role>(['own', 'aboard']);
/** Ids de la tienda (casco, decoraciones, luz): minúsculas, números y guiones. */
const ID_RE = /^[a-z0-9-]{1,24}$/;

/** Limpia lo que llega por la red (nunca te fíes de un payload). */
export function cleanMember(raw: unknown): Member | null {
  const p = raw as Partial<Member> | null;
  if (!p || typeof p.u !== 'string' || !p.u || p.u.length > 64) return null;
  const n = String(p.n ?? '')
    .replace(/[<>&"'`]/g, '')
    .slice(0, 20);
  return {
    u: p.u,
    n: n || 'pescador',
    at: Number(p.at) || 0,
    r: ROLE_OK.has(p.r as Role) ? (p.r as Role) : 'own',
    s: typeof p.s === 'string' && p.s.length <= 64 ? p.s : undefined,
    sea: !!p.sea,
    go: Number(p.go) > 0 ? Number(p.go) : undefined,
    lv: Number.isFinite(Number(p.lv)) ? Math.abs(Math.floor(Number(p.lv))) % 16 : undefined,
    hull: typeof p.hull === 'string' && ID_RE.test(p.hull) ? p.hull : undefined,
    dc: Array.isArray(p.dc) ? p.dc.filter((d): d is string => typeof d === 'string' && ID_RE.test(d)).slice(0, 8) : undefined,
    li: typeof p.li === 'string' && ID_RE.test(p.li) ? p.li : undefined,
    sd: Number.isInteger(Number(p.sd)) && Number(p.sd) > 0 && Number(p.sd) < 2 ** 31 ? Number(p.sd) : undefined,
  };
}

/** De un estado de presencia ({clave: [metas]}) a la lista de miembros (uno por cuenta, el más reciente). */
export function membersFrom(state: Record<string, unknown[]>): Member[] {
  const out = new Map<string, Member>();
  for (const list of Object.values(state ?? {})) {
    for (const raw of list ?? []) {
      const m = cleanMember(raw);
      if (!m) continue;
      const prev = out.get(m.u);
      if (!prev || m.at >= prev.at) out.set(m.u, m);
    }
  }
  return order([...out.values()]);
}

/** Por orden de llegada (empate: por id). */
export function order(ms: Member[]): Member[] {
  return ms.slice().sort((a, b) => a.at - b.at || (a.u < b.u ? -1 : a.u > b.u ? 1 : 0));
}

/** El anfitrión es el que lleva más rato en la sala (si se va, pasa al siguiente). */
export function hostOf(ms: Member[]): string | null {
  return order(ms)[0]?.u ?? null;
}

/** ¿Cabe este jugador? Los 6 primeros en llegar; el séptimo se queda en el muelle. */
export function fits(ms: Member[], me: string): boolean {
  const i = order(ms).findIndex((m) => m.u === me);
  return i >= 0 && i < OUTING_MAX;
}

/**
 * Patrón efectivo de un jugador: el barco al que va subido, si ese jugador sigue en la sala y lleva su
 * propio barco. Sin cadenas: si «el patrón» va a su vez a bordo de otro, se sube al de ese otro.
 */
export function skipperOf(ms: Member[], uid: string): string | null {
  const byId = new Map(ms.map((m) => [m.u, m]));
  let cur = byId.get(uid);
  const seen = new Set<string>();
  while (cur && cur.r === 'aboard' && cur.s && !seen.has(cur.u)) {
    seen.add(cur.u);
    const next = byId.get(cur.s);
    if (!next || next.u === uid) return null;
    if (next.r === 'own') return next.u;
    cur = next;
  }
  return null;
}

/** Quién va a bordo de cada patrón. */
export function crewOf(ms: Member[], skipper: string): Member[] {
  return ms.filter((m) => m.u !== skipper && skipperOf(ms, m.u) === skipper);
}

/** Barcos que se ven en el mar: los que llevan su propio barco y ya han zarpado. */
export function boatsAtSea(ms: Member[], me: string): Member[] {
  return ms.filter((m) => m.u !== me && m.r === 'own' && m.sea);
}

/** Hora de salida común: la del primero que zarpó (la más temprana que se conozca). */
export function outingStart(ms: Member[]): number | null {
  let best: number | null = null;
  for (const m of ms) if (m.go && (best === null || m.go < best)) best = m.go;
  return best;
}

/**
 * El que manda en el reloj y el mar de la salida: el que lleva más rato en la sala de entre los que ya
 * están en el mar (si no hay nadie en el mar, el anfitrión). Si se va, pasa al siguiente.
 */
export function masterOf(ms: Member[]): Member | null {
  const sea = order(ms).filter((m) => m.sea && m.go);
  return sea[0] ?? order(ms)[0] ?? null;
}

/** Librea libre para un jugador nuevo (la primera que nadie usa). */
export function pickLivery(ms: Member[], me: string, n: number): number {
  const used = new Set(ms.filter((m) => m.u !== me && m.lv !== undefined).map((m) => m.lv!));
  for (let i = 0; i < n; i++) if (!used.has(i)) return i;
  return ms.length % n;
}

/* ------------------------------------------------------------------ marcador */

export interface Tally {
  u: string;
  n: string;
  /** piezas */
  count: number;
  /** gramos en total */
  grams: number;
  /** la más gorda (g) */
  best: number;
  me?: boolean;
  /** se ha ido de la salida (se queda en el marcador) */
  gone?: boolean;
}

export function emptyTally(u: string, n: string, me = false): Tally {
  return { u, n, count: 0, grams: 0, best: 0, me };
}

/** Suma una captura (sin trampas: pesos absurdos o negativos no cuentan). */
export function addCatch(t: Tally, weightG: number, count = 1): Tally {
  const w = Number.isFinite(weightG) ? Math.max(0, Math.min(25000, weightG)) : 0;
  const c = Number.isFinite(count) ? Math.max(1, Math.min(3, Math.floor(count))) : 1;
  t.count += c;
  t.grams += w * c;
  t.best = Math.max(t.best, w);
  return t;
}

/** Orden del marcador: más piezas; empate, más kilos; luego la más gorda; luego el nombre. */
export function ranking(ts: Tally[]): Tally[] {
  return ts.slice().sort((a, b) => b.count - a.count || b.grams - a.grams || b.best - a.best || a.n.localeCompare(b.n));
}

/** Puesto (1 = primero) de un jugador en el marcador. */
export function rankOf(ts: Tally[], u: string): number {
  return ranking(ts).findIndex((t) => t.u === u) + 1;
}

/* ------------------------------------------------------------------ mensajes */

export type Mode = 's' | 'a' | 'c';

/** Posición de un barco (a 4-6 Hz navegando; a 1 Hz parado). */
export interface PoseMsg {
  t: 'p';
  u: string;
  /** número de secuencia */
  q: number;
  /** hora del emisor (ms) */
  ts: number;
  x: number;
  z: number;
  h: number;
  v: number;
  m: Mode;
}
export interface CatchMsg {
  t: 'c';
  u: string;
  n: string;
  sp: string;
  w: number;
  k: number;
}
export interface EventMsg {
  t: 'e';
  u: string;
  /** fondea, leva, pelea, se va, embiste a otro */
  e: 'anchor' | 'lift' | 'fight' | 'bye' | 'bump';
  /** a quién va dirigido (embestida) */
  to?: string;
}
/** Chat de la salida: un mensaje (ver social.ts), o pedir / mandar los mensajes recientes al entrar. */
export interface TextMsg {
  t: 'txt';
  id: string;
  u: string;
  n: string;
  x: string;
  k?: string;
  at: number;
}
export interface HistQ {
  t: 'hq';
  u: string;
}
export interface HistR {
  t: 'hr';
  u: string;
  to: string;
  l: unknown[];
}
export type Msg = PoseMsg | CatchMsg | EventMsg | TextMsg | HistQ | HistR;

const fin = (v: unknown, lim: number) => {
  const n = Number(v);
  return Number.isFinite(n) && Math.abs(n) <= lim ? n : null;
};

/** Valida un mensaje recibido. Null si no vale. */
export function cleanMsg(raw: unknown): Msg | null {
  const m = raw as Record<string, unknown> | null;
  if (!m || typeof m.u !== 'string' || !m.u || m.u.length > 64) return null;
  if (m.t === 'p') {
    const x = fin(m.x, 1e5);
    const z = fin(m.z, 1e5);
    const h = fin(m.h, 1e4);
    const v = fin(m.v, 100);
    const q = fin(m.q, 1e15);
    const ts = fin(m.ts, 1e15);
    if (x === null || z === null || h === null || v === null || q === null || ts === null) return null;
    const mode: Mode = m.m === 'a' || m.m === 'c' ? m.m : 's';
    return { t: 'p', u: m.u, q, ts, x, z, h, v, m: mode };
  }
  if (m.t === 'c') {
    const w = fin(m.w, 25000);
    if (w === null || w < 0) return null;
    return { t: 'c', u: m.u, n: String(m.n ?? '').replace(/[<>&"'`]/g, '').slice(0, 20) || 'pescador', sp: String(m.sp ?? '').slice(0, 24), w, k: Math.max(1, Math.min(3, Math.floor(Number(m.k) || 1))) };
  }
  if (m.t === 'e') {
    const ok = ['anchor', 'lift', 'fight', 'bye', 'bump'];
    if (typeof m.e !== 'string' || !ok.includes(m.e)) return null;
    return { t: 'e', u: m.u, e: m.e as EventMsg['e'], to: typeof m.to === 'string' ? m.to.slice(0, 64) : undefined };
  }
  if (m.t === 'txt') {
    const c = cleanChat(m);
    return c ? { ...c } : null;
  }
  if (m.t === 'hq') return { t: 'hq', u: m.u };
  if (m.t === 'hr') {
    if (typeof m.to !== 'string' || !Array.isArray(m.l)) return null;
    return { t: 'hr', u: m.u, to: m.to.slice(0, 64), l: m.l.slice(0, 60) };
  }
  return null;
}

/** Cada cuánto se manda la posición (s): rápido navegando, despacio parado. */
export function sendEvery(speed: number, mode: Mode): number {
  if (mode === 'a' && Math.abs(speed) < 0.05) return 1;
  if (Math.abs(speed) < 0.05) return 1;
  return 0.22; // ~4,5 Hz
}

/** ¿Merece la pena mandar ya? (ha pasado el intervalo, o ha cambiado mucho el rumbo/la marcha). */
export function shouldSend(last: { x: number; z: number; h: number; v: number; m: Mode; at: number } | null, cur: { x: number; z: number; h: number; v: number; m: Mode }, now: number): boolean {
  if (!last) return true;
  const dt = (now - last.at) / 1000;
  if (cur.m !== last.m) return true;
  if (dt >= sendEvery(cur.v, cur.m)) return true;
  if (dt < 0.12) return false;
  const dh = Math.abs(angDiff(cur.h, last.h));
  return dh > 0.35 || Math.abs(cur.v - last.v) > 1.5;
}

/* ------------------------------------------------------------------ interpolación */

export interface Sample {
  /** hora del emisor (ms) */
  ts: number;
  q: number;
  x: number;
  z: number;
  h: number;
  v: number;
  m: Mode;
}
export interface View {
  x: number;
  z: number;
  h: number;
  v: number;
  m: Mode;
  /** segundos desde la última muestra (sin noticias = «sin cobertura») */
  age: number;
}

export function angDiff(a: number, b: number): number {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

/**
 * Barco remoto: guarda las últimas muestras y da la posición «un poco en el pasado» (retardo fijo) para
 * interpolar entre dos muestras reales. Si se acaban las muestras (lag, paquete perdido), extrapola con
 * rumbo y velocidad durante un máximo de `maxExtrap` s y luego se queda quieto. El reloj del emisor se
 * traduce al local con el menor desfase visto (así el jitter de la red no hace temblar el barco).
 */
export class Track {
  samples: Sample[] = [];
  /** recibido - enviado (ms), el mínimo visto (se relaja despacio por si cambia la ruta). */
  private offset: number | null = null;
  private lastRecv = 0;
  lastQ = -1;
  constructor(
    public delay = 280,
    public maxExtrap = 1.2,
  ) {}

  push(s: Sample, recvAt: number): boolean {
    if (s.q <= this.lastQ) return false; // repetido o desordenado
    // Reinicio del emisor (recarga): secuencia muy por detrás; se acepta y se limpia.
    this.lastQ = s.q;
    const off = recvAt - s.ts;
    if (this.offset === null || off < this.offset) this.offset = off;
    else this.offset += Math.min(off - this.offset, (recvAt - this.lastRecv) * 0.02);
    this.lastRecv = recvAt;
    const last = this.samples.at(-1);
    // Salto grande (teletransporte, reconexión): sin interpolar a través del salto.
    if (last && Math.hypot(s.x - last.x, s.z - last.z) > 60) this.samples = [];
    this.samples.push(s);
    if (this.samples.length > 10) this.samples.shift();
    return true;
  }

  /** Reinicia (el emisor ha recargado: secuencia nueva). */
  reset() {
    this.samples = [];
    this.offset = null;
    this.lastQ = -1;
  }

  get empty() {
    return this.samples.length === 0;
  }

  /** Pose a pintar ahora. `delay` 0 = lo más actual (extrapolado): para los choques. */
  sample(now: number, delay = this.delay): View | null {
    const S = this.samples;
    if (!S.length || this.offset === null) return null;
    const age = Math.max(0, (now - this.lastRecv) / 1000);
    // Tiempo a pintar, en el reloj del emisor.
    const t = now - this.offset - delay;
    if (S.length === 1 || t <= S[0].ts) {
      const a = t <= S[0].ts ? S[0] : S[S.length - 1];
      return { x: a.x, z: a.z, h: a.h, v: a.v, m: a.m, age };
    }
    for (let i = S.length - 1; i > 0; i--) {
      const a = S[i - 1];
      const b = S[i];
      if (t >= a.ts && t <= b.ts) {
        const k = b.ts > a.ts ? (t - a.ts) / (b.ts - a.ts) : 1;
        return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, h: a.h + angDiff(b.h, a.h) * k, v: a.v + (b.v - a.v) * k, m: k < 0.5 ? a.m : b.m, age };
      }
    }
    // Pasado de la última: extrapolar (rumbo y velocidad) un rato.
    const b = S[S.length - 1];
    const ex = Math.min(this.maxExtrap, (t - b.ts) / 1000);
    const v = b.m === 'a' ? 0 : b.v;
    return { x: b.x + Math.sin(b.h) * v * ex, z: b.z + Math.cos(b.h) * v * ex, h: b.h, v: ex >= this.maxExtrap ? 0 : v, m: b.m, age };
  }
}

/* ------------------------------------------------------------------ choques */

/** Suma de «radios» de dos cascos (m). */
export const HULL_R = 7.5;

/**
 * Separa mi barco de otro (el otro se separa solo en su móvil). Devuelve cuánto se ha empujado y la
 * velocidad de acercamiento (para saber si es un roce o una embestida).
 */
export function pushApart(me: { x: number; z: number; heading: number; speed: number }, o: { x: number; z: number; h: number; v: number }, R = HULL_R): { push: number; closing: number; mine: number } {
  const dx = me.x - o.x;
  const dz = me.z - o.z;
  const d = Math.hypot(dx, dz);
  if (d >= R || d < 1e-3) return { push: 0, closing: 0, mine: 0 };
  const nx = dx / d;
  const nz = dz / d;
  const vx = Math.sin(me.heading) * me.speed - Math.sin(o.h) * o.v;
  const vz = Math.cos(me.heading) * me.speed - Math.cos(o.h) * o.v;
  const closing = -(vx * nx + vz * nz);
  const mine = -(Math.sin(me.heading) * me.speed * nx + Math.cos(me.heading) * me.speed * nz);
  // Cada móvil aparta su barco algo más de la mitad: entre los dos, sin atravesarse.
  const push = (R - d) * 0.6;
  me.x += nx * push;
  me.z += nz * push;
  return { push, closing, mine };
}

/* ------------------------------------------------------------------ textos */

export function kg(g: number, en = false): string {
  if (g < 1000) return `${Math.round(g)} g`;
  const s = (g / 1000).toFixed(g >= 10000 ? 1 : 2);
  return `${en ? s : s.replace('.', ',')} kg`;
}
