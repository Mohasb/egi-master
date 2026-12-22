/**
 * Pescar con amigos: lógica pura (sin DOM ni red) de la lista de jugadores conectados, el chat, las frases
 * rápidas y la vuelta a una salida tras recargar la página. Se prueba en social.test.ts.
 *
 * Solo viaja el nombre de usuario (nunca el email ni el nombre real).
 */
import { tx } from '../../i18n';

const clean = (s: unknown, max: number) =>
  String(s ?? '')
    .replace(/[<>&"'`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/* ------------------------------------------------------------------ jugadores conectados */

/** Dónde está: en el barco, pescando desde costa o en el puerto (menús). */
export type Where = 'barco' | 'costa' | 'puerto';
const WHERE = new Set<Where>(['barco', 'costa', 'puerto']);

/** Lo que cada jugador publica en la presencia del canal global «egi-lobby». */
export interface Player {
  /** id de la cuenta */
  u: string;
  /** nombre de usuario */
  n: string;
  w: Where;
  /** zona (nombre visible: «Bahía», «Cala Roja»...) */
  z?: string;
  /** código de la salida en la que está (en barco) */
  o?: string;
  /** cuántos van en su salida (él incluido) */
  k?: number;
  /** si va a bordo de otro: nombre del patrón */
  sk?: string;
  /** desde cuándo está así (ms) */
  t: number;
}

const CODE_RE = /^[A-HJKMNP-Z2-9]{5}$/;

export function cleanPlayer(raw: unknown): Player | null {
  const p = raw as Partial<Player> | null;
  if (!p || typeof p.u !== 'string' || !p.u || p.u.length > 64) return null;
  if (!WHERE.has(p.w as Where)) return null;
  const out: Player = { u: p.u, n: clean(p.n, 20) || 'pescador', w: p.w as Where, t: Math.max(0, Number(p.t) || 0) };
  const z = clean(p.z, 28);
  if (z) out.z = z;
  if (out.w === 'barco' && typeof p.o === 'string' && CODE_RE.test(p.o)) out.o = p.o;
  const k = Math.floor(Number(p.k));
  if (k >= 1 && k <= 6) out.k = k;
  const sk = clean(p.sk, 20);
  if (sk) out.sk = sk;
  return out;
}

const RANK: Record<Where, number> = { barco: 0, costa: 1, puerto: 2 };

/** Del estado de presencia a la lista (uno por cuenta, sin mí): primero los del barco, luego costa y puerto. */
export function playersFrom(state: Record<string, unknown[]>, me: string | null): Player[] {
  const out = new Map<string, Player>();
  for (const list of Object.values(state ?? {})) {
    for (const raw of list ?? []) {
      const p = cleanPlayer(raw);
      if (!p || p.u === me) continue;
      const prev = out.get(p.u);
      if (!prev || p.t >= prev.t) out.set(p.u, p);
    }
  }
  return [...out.values()].sort((a, b) => RANK[a.w] - RANK[b.w] || a.n.localeCompare(b.n));
}

/** ¿Se puede salir con él? (está en el mar en barco con su salida abierta y cabe uno más) */
export const joinable = (p: Player) => p.w === 'barco' && !!p.o && (p.k ?? 1) < 6;

export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return tx('ahora', 'now');
  const m = Math.round(s / 60);
  if (m < 60) return tx(`hace ${m} min`, `${m} min ago`);
  const h = Math.round(m / 60);
  return tx(`hace ${h} h`, `${h} h ago`);
}

/** Línea de estado de un jugador en la lista («En barco · Bahía · 2 a bordo · hace 5 min»). */
export function playerLine(p: Player, now = Date.now()): string {
  const parts: string[] = [];
  if (p.w === 'barco') parts.push(p.sk ? tx(`En el barco de ${p.sk}`, `On ${p.sk}'s boat`) : tx('En barco', 'By boat'));
  else if (p.w === 'costa') parts.push(tx('Desde costa', 'From the shore'));
  else parts.push(tx('En el puerto', 'In the harbour'));
  if (p.z) parts.push(p.z);
  if (p.w === 'barco' && (p.k ?? 1) > 1) parts.push(tx(`${p.k} en la salida`, `${p.k} on the trip`));
  if (p.t) parts.push(ago(p.t, now));
  return parts.join(' · ');
}

/** Código de la salida de cada jugador: fijo por cuenta (así el enlace de WhatsApp vale siempre). */
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function codeFor(uid: string): string {
  let h = 0x811c9dc5;
  let g = 0x1b873593;
  for (let i = 0; i < uid.length; i++) {
    h = Math.imul(h ^ uid.charCodeAt(i), 0x01000193) >>> 0;
    g = Math.imul(g ^ uid.charCodeAt(i), 0x5bd1e995) >>> 0;
  }
  let s = '';
  for (let i = 0; i < 5; i++) {
    const v = i < 3 ? h >>> (i * 9) : g >>> ((i - 3) * 11);
    s += ALPHA[(v & 0x1ff) % ALPHA.length];
  }
  return s;
}

/** Color estable del avatar de cada nombre. */
export function nameColor(name: string): string {
  const pal = ['#e86a5a', '#4fb38a', '#5a8fe8', '#c27ae0', '#e8b25a', '#2bb3c0', '#d45a9a', '#7fa83a'];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return pal[h % pal.length];
}

/* ------------------------------------------------------------------ chat */

export const CHAT_MAX = 140;
/** Mensajes que se guardan por conversación. */
export const CHAT_KEEP = 50;
/** Mínimo entre dos mensajes propios (ms): sin metralletas. */
export const CHAT_GAP = 900;

/** Un mensaje del chat (salida o canal de todos). */
export interface ChatMsg {
  t: 'txt';
  /** id único (emisor + hora + azar) */
  id: string;
  u: string;
  n: string;
  /** texto (ya limpio) */
  x: string;
  /** frase rápida (id): cada uno la lee en su idioma */
  k?: string;
  /** hora del emisor (ms) */
  at: number;
}

/** Frases rápidas: id, español, inglés. «les manetes tete» va tal cual en los dos idiomas. */
export const QUICK: readonly [string, string, string][] = [
  ['follow', '¡Sígueme, conozco un buen sitio!', 'Follow me, I know a good spot!'],
  ['here', 'Aquí pican, ven', 'They are biting here, come over'],
  ['on', '¡Llevo uno!', 'Fish on!'],
  ['double', '¡Doblete!', 'Double!'],
  ['manetes', 'les manetes tete', 'les manetes tete'],
  ['nothing', 'Nada por aquí, me muevo', 'Nothing here, moving on'],
  ['light', 'Enciende la luz', 'Turn on the light'],
  ['port', 'Vamos a puerto', 'Heading back to port'],
  ['where', '¿Dónde estás?', 'Where are you?'],
  ['wait', 'Espérame', 'Wait for me'],
  ['beast', '¡Menudo bicho!', 'What a beast!'],
  ['rocks', 'Cuidado con las rocas', 'Watch out for the rocks'],
  ['another', 'Ahí va otro', 'Here comes another'],
  ['aboard', '¿Me subo a tu barco?', 'Can I hop on your boat?'],
  ['coming', 'Voy para allá', 'On my way'],
  ['lost', 'Se me ha soltado...', 'It got away...'],
  ['day', 'Un día de pesca es un día ganado', 'A day fishing is a day well spent'],
  ['early', 'El que madruga coge calamar', 'The early bird catches the squid'],
  ['river', 'A río revuelto, ganancia de pescadores', 'Troubled waters make for good fishing'],
  ['patience', 'Paciencia, que el calamar es listo', 'Patience, squid are clever'],
  ['beer', 'El que menos saque paga las cervezas', 'Whoever lands the least buys the beers'],
];
const QUICK_BY = new Map(QUICK.map((q) => [q[0], q]));

/** Texto de una frase rápida en el idioma del que la lee. */
export function phraseText(k: string): string | null {
  const q = QUICK_BY.get(k);
  return q ? tx(q[1], q[2]) : null;
}

/** Texto que se pinta de un mensaje (la frase rápida, en mi idioma). */
export const chatText = (m: ChatMsg) => (m.k ? (phraseText(m.k) ?? m.x) : m.x);

/** Limpia el texto que escribe el jugador (o null si no queda nada). */
export function cleanText(s: string): string | null {
  const x = clean(s, CHAT_MAX);
  return x ? x : null;
}

/** Valida un mensaje recibido (nunca te fíes de un payload). */
export function cleanChat(raw: unknown): ChatMsg | null {
  const m = raw as Partial<ChatMsg> | null;
  if (!m || m.t !== 'txt' || typeof m.u !== 'string' || !m.u || m.u.length > 64) return null;
  if (typeof m.id !== 'string' || !/^[a-z0-9-]{4,40}$/i.test(m.id)) return null;
  const k = typeof m.k === 'string' && QUICK_BY.has(m.k) ? m.k : undefined;
  const x = cleanText(String(m.x ?? '')) ?? (k ? QUICK_BY.get(k)![1] : null);
  if (!x) return null;
  const at = Number(m.at);
  return { t: 'txt', id: m.id, u: m.u, n: clean(m.n, 20) || 'pescador', x, k, at: Number.isFinite(at) && at > 0 ? at : 0 };
}

/** Junta mensajes sin repetir (por id), ordenados por hora y con tope. */
export function mergeChat(a: ChatMsg[], b: ChatMsg[], keep = CHAT_KEEP): ChatMsg[] {
  const byId = new Map<string, ChatMsg>();
  for (const m of [...a, ...b]) if (!byId.has(m.id)) byId.set(m.id, m);
  return [...byId.values()].sort((x, y) => x.at - y.at || (x.id < y.id ? -1 : 1)).slice(-keep);
}

/** Mensaje nuevo mío (frase rápida o texto libre). */
export function makeChat(me: { u: string; n: string }, text: string, k?: string, now = Date.now(), rand: () => number = Math.random): ChatMsg | null {
  const x = cleanText(text);
  if (!x) return null;
  const id = `${now.toString(36)}-${Math.floor(rand() * 1e9).toString(36)}`;
  return { t: 'txt', id, u: me.u, n: me.n, x, k: k && QUICK_BY.has(k) ? k : undefined, at: now };
}

/** Sin leer: los de otros posteriores al último que vi. */
export function unread(list: ChatMsg[], seenAt: number, me: string | null): number {
  return list.filter((m) => m.at > seenAt && m.u !== me).length;
}

/** Hora corta de un mensaje (HH:MM). */
export function hhmm(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ volver tras recargar */

/** Lo que se guarda en el móvil mientras estás en una salida con más gente (para volver si recargas). */
export interface SavedOuting {
  /** código de la sala */
  c: string;
  /** a bordo de otro (id del patrón) o null = mi barco */
  s: string | null;
  /** nombre del anfitrión / patrón (para los avisos) */
  hn: string;
  /** mi barco: posición y rumbo */
  x: number;
  z: number;
  h: number;
  /** cuándo se guardó (ms) */
  t: number;
  /** mis capturas de la salida */
  cnt: number;
  g: number;
  b: number;
}

/** Hasta cuánto después de irse se intenta volver a la salida (ms). */
export const RESUME_TTL = 10 * 60 * 1000;
/** Lo que se espera a que aparezca alguien de la salida al volver (ms). */
export const RESUME_WAIT = 9000;
/** Lo que espera un tripulante a su patrón si se le cae la conexión o recarga (s). */
export const SKIPPER_GRACE = 45;

export function parseSaved(raw: string | null, now = Date.now()): SavedOuting | null {
  if (!raw) return null;
  let o: Partial<SavedOuting>;
  try {
    o = JSON.parse(raw) as Partial<SavedOuting>;
  } catch {
    return null;
  }
  if (!o || typeof o.c !== 'string' || !CODE_RE.test(o.c)) return null;
  const t = Number(o.t);
  if (!Number.isFinite(t) || now - t > RESUME_TTL || t - now > 60000) return null;
  const num = (v: unknown, lim: number) => {
    const n = Number(v);
    return Number.isFinite(n) && Math.abs(n) <= lim ? n : 0;
  };
  return {
    c: o.c,
    s: typeof o.s === 'string' && o.s.length <= 64 ? o.s : null,
    hn: clean(o.hn, 20),
    x: num(o.x, 1e5),
    z: num(o.z, 1e5),
    h: num(o.h, 1e4),
    t,
    cnt: Math.max(0, Math.floor(num(o.cnt, 999))),
    g: Math.max(0, num(o.g, 1e7)),
    b: Math.max(0, num(o.b, 25000)),
  };
}

/**
 * Al volver a la salida: ¿cómo voy? Si mi patrón sigue, a bordo; si se fue pero queda gente, en mi barco;
 * si no queda nadie, la salida ha terminado (null).
 */
export function resumeRole(saved: SavedOuting, others: { u: string; r: 'own' | 'aboard' }[]): { skipper: string | null } | null {
  if (!others.length) return null;
  if (saved.s && others.some((m) => m.u === saved.s)) return { skipper: saved.s };
  return { skipper: null };
}
