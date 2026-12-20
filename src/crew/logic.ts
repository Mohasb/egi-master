/**
 * Tripulación: lógica pura (sin red ni DOM), para poder probarla con Vitest.
 * Nombres, códigos, banderas, errores del servidor, chat, no leídos y «pescando ahora».
 */
import { tx } from '../i18n';

/** Máximo de miembros (lo mismo que comprueba supabase/egi-crew.sql). */
export const CREW_MAX = 30;
/** Mensajes que se guardan y se enseñan por tripulación. */
export const CHAT_KEEP = 100;
export const MSG_MAX = 500;

/* ------------------------------------------------------------------ bandera */
/** Colores de la bandera (el índice es lo que se guarda en la base de datos). */
export const FLAG_COLORS = ['#1d4e89', '#c8372d', '#f2b33d', '#2f9e62', '#6b3fa0', '#0b0f18', '#e8eef2', '#e86a2a', '#2bb3c0', '#d45a9a'] as const;
export const EMBLEMS = ['anchor', 'squid', 'skull', 'star', 'wave', 'moon', 'jig', 'trident'] as const;
export type Emblem = (typeof EMBLEMS)[number];
export interface FlagDef {
  a: number;
  b: number;
  e: number;
}
const clampIdx = (n: unknown, len: number, def: number) => {
  const v = Math.round(Number(n));
  return Number.isFinite(v) && v >= 0 && v < len ? v : def;
};
export function flagOf(r: { color_a?: unknown; color_b?: unknown; emblem?: unknown }): FlagDef {
  return { a: clampIdx(r.color_a, FLAG_COLORS.length, 0), b: clampIdx(r.color_b, FLAG_COLORS.length, 2), e: clampIdx(r.emblem, EMBLEMS.length, 0) };
}

/* ------------------------------------------------------------------ nombres */
/** Espacios de más fuera; devuelve el nombre limpio o null si no vale (3 a 24, sin < > ni controles). */
export function cleanCrewName(s: string): string | null {
  const n = s.replace(/\s+/g, ' ').trim();
  if (n.length < 3 || n.length > 24) return null;
  // eslint-disable-next-line no-control-regex
  if (/[<>\u0000-\u001f\u007f]/.test(n)) return null;
  return n;
}
export const cleanMotto = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 60);

/** Código de invitación: 6 letras/números en mayúsculas (se aceptan guiones y espacios al pegarlo). */
export function normCode(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}
export const codeOk = (s: string) => /^[A-HJ-NP-Z2-9]{6}$/.test(s);

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
export const normUsername = (s: string) => s.trim().replace(/^@/, '').toLowerCase();

/* ------------------------------------------------------------------ puntos */
/** 10 por calamar + 1 por cada 100 g (igual que en la base de datos). */
export const weekPoints = (catches: number, grams: number) => 10 * catches + Math.floor(grams / 100);

/** Inicio de la semana del ranking (lunes 00:00 hora de España) en ms. */
export function weekStart(now = Date.now()): number {
  // Hora de España sin depender del huso del dispositivo: se calcula el desfase con Intl.
  const off = madridOffsetMin(now);
  const local = new Date(now + off * 60000);
  const dow = (local.getUTCDay() + 6) % 7; // 0 = lunes
  const mid = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - dow);
  return mid - madridOffsetMin(mid) * 60000;
}
function madridOffsetMin(ms: number): number {
  try {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', timeZoneName: 'shortOffset' }).formatToParts(new Date(ms)).find((x) => x.type === 'timeZoneName')?.value ?? '';
    const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(p);
    if (!m) return 60;
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
  } catch {
    return 60;
  }
}

/* ------------------------------------------------------------------ errores */
export type CrewErr =
  | 'missing'
  | 'offline'
  | 'login'
  | 'already_in_crew'
  | 'bad_name'
  | 'name_taken'
  | 'crew_not_found'
  | 'code_not_found'
  | 'crew_full'
  | 'crew_closed'
  | 'not_captain'
  | 'not_member'
  | 'self'
  | 'user_not_found'
  | 'already_friends'
  | 'already_sent'
  | 'too_many'
  | 'unknown';
const KNOWN: CrewErr[] = ['login', 'already_in_crew', 'bad_name', 'name_taken', 'crew_not_found', 'code_not_found', 'crew_full', 'crew_closed', 'not_captain', 'not_member', 'self', 'user_not_found', 'already_friends', 'already_sent', 'too_many'];

/** Traduce un error de Supabase/PostgREST/red a un tipo conocido. */
export function errKind(e: unknown): CrewErr {
  if (!e) return 'unknown';
  const o = (typeof e === 'object' ? e : {}) as { message?: unknown; code?: unknown; status?: unknown; details?: unknown };
  const msg = String(o.message ?? (e instanceof Error ? e.message : e)).trim();
  const code = String(o.code ?? '');
  const hit = KNOWN.find((k) => msg === k);
  if (hit) return hit;
  // Función o tabla que no existe todavía (el dueño no ha ejecutado el SQL).
  if (/^PGRST20[25]$|^42P01$|^42883$/.test(code) || /could not find the (function|table)|does not exist|schema cache/i.test(msg)) return 'missing';
  if (/failed to fetch|network|load failed|fetch|timeout|offline/i.test(msg) || o.status === 0) return 'offline';
  if (/jwt|not authenticated|permission denied/i.test(msg) || code === '42501') return 'login';
  return 'unknown';
}

export function errText(k: CrewErr): string {
  switch (k) {
    case 'missing':
      return tx('La Tripulación aún no está abierta en el servidor. El Capitán está calafateando el casco: vuelve en un rato.', 'The Crew is not open on the server yet. The Captain is caulking the hull: come back in a while.');
    case 'offline':
      return tx('Sin conexión. Ni las gaviotas llevan mensajes ahora mismo: prueba de nuevo.', 'No connection. Not even the gulls are carrying messages right now: try again.');
    case 'login':
      return tx('Entra con tu cuenta para usar la Tripulación.', 'Sign in to use the Crew.');
    case 'already_in_crew':
      return tx('Ya estás en una tripulación. Sal primero si quieres cambiar de barco.', 'You are already in a crew. Leave it first to change ships.');
    case 'bad_name':
      return tx('El nombre debe tener de 3 a 24 caracteres.', 'The name must be 3 to 24 characters.');
    case 'name_taken':
      return tx('Ese nombre ya ondea en otro mástil. Elige otro.', 'That name already flies from another mast. Pick another.');
    case 'crew_not_found':
      return tx('Esa tripulación ya no existe.', 'That crew no longer exists.');
    case 'code_not_found':
      return tx('No hay ninguna tripulación con ese código.', 'There is no crew with that code.');
    case 'crew_full':
      return tx(`Tripulación completa (${CREW_MAX}). No cabe ni un grumete más.`, `Crew is full (${CREW_MAX}). Not even one more deckhand fits.`);
    case 'crew_closed':
      return tx('Esa tripulación solo admite con código de invitación.', 'That crew only accepts an invite code.');
    case 'not_captain':
      return tx('Solo el capitán puede hacer eso.', 'Only the captain can do that.');
    case 'not_member':
      return tx('Ese pescador ya no está en la tripulación.', 'That angler is no longer in the crew.');
    case 'self':
      return tx('Eso no se puede hacer contigo mismo.', 'You cannot do that to yourself.');
    case 'user_not_found':
      return tx('No hay ningún pescador con ese nombre de usuario.', 'There is no angler with that username.');
    case 'already_friends':
      return tx('Ya sois amigos.', 'You are already friends.');
    case 'already_sent':
      return tx('Ya le enviaste una solicitud. Paciencia de pescador.', 'You already sent a request. Angler\'s patience.');
    case 'too_many':
      return tx('Tienes demasiados amigos y solicitudes. Haz limpieza.', 'You have too many friends and requests. Tidy up.');
    default:
      return tx('Algo ha fallado. Prueba de nuevo.', 'Something went wrong. Try again.');
  }
}

/* ------------------------------------------------------------------ chat */
export interface ChatMsg {
  id: number;
  crew_id: string;
  user_id: string | null;
  username: string;
  body: string;
  created_at: string;
}

/** Junta mensajes sin repetir (por id), ordenados y con los últimos CHAT_KEEP. */
export function mergeMessages(have: ChatMsg[], add: ChatMsg[], keep = CHAT_KEEP): ChatMsg[] {
  const by = new Map<number, ChatMsg>();
  for (const m of have) by.set(Number(m.id), m);
  for (const m of add) if (m && Number.isFinite(Number(m.id))) by.set(Number(m.id), m);
  return [...by.values()].sort((a, b) => Number(a.id) - Number(b.id)).slice(-keep);
}

/** Mensajes de otros posteriores al último leído. */
export function unreadCount(msgs: ChatMsg[], lastRead: number, me: string | null): number {
  return msgs.filter((m) => Number(m.id) > lastRead && m.user_id !== me).length;
}
export const badgeText = (n: number) => (n <= 0 ? '' : n > 99 ? '99+' : String(n));

/** Mensaje listo para enviar (o null si está vacío). */
export function cleanMessage(s: string): string | null {
  const t = s.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t ? t.slice(0, MSG_MAX) : null;
}

/* ------------------------------------------------------------------ pescando ahora */
export type Where = 'costa' | 'barco';
export interface FishingPresence {
  /** id de la cuenta */
  u: string;
  /** nombre de usuario */
  n: string;
  w: Where;
  /** sitio (nombre visible) */
  p?: string;
  /** desde cuándo (ms) */
  t: number;
  /** código de la salida con amigos en la que está (si la hay; ver src/boat/mp) */
  o?: string;
}

/** ¿Qué está haciendo el jugador según las pantallas visibles? */
export function activityFrom(v: { boat: boolean; home: boolean; start: boolean; loading: boolean; setup: boolean }): Where | null {
  if (v.boat) return 'barco';
  if (v.home || v.start || v.loading || v.setup) return null;
  return 'costa';
}

/**
 * Del estado de presencia de Supabase (clave → lista de presencias) saca quién está pescando de entre
 * los conocidos (amigos y compañeros), sin repetir y sin contarme a mí.
 */
export function fishingNow(state: Record<string, unknown[]>, known: Set<string>, me: string | null): FishingPresence[] {
  const out = new Map<string, FishingPresence>();
  for (const list of Object.values(state ?? {})) {
    for (const raw of list ?? []) {
      const p = raw as Partial<FishingPresence>;
      if (!p || typeof p.u !== 'string' || p.u === me || !known.has(p.u)) continue;
      if (p.w !== 'costa' && p.w !== 'barco') continue;
      const prev = out.get(p.u);
      const item: FishingPresence = { u: p.u, n: String(p.n ?? '').slice(0, 24) || 'pescador', w: p.w, p: p.p ? String(p.p).slice(0, 40) : undefined, t: Number(p.t) || 0 };
      if (typeof p.o === 'string' && /^[A-Z0-9]{5}$/.test(p.o)) item.o = p.o;
      if (!prev || item.t > prev.t) out.set(p.u, item);
    }
  }
  return [...out.values()].sort((a, b) => a.n.localeCompare(b.n));
}

/* ------------------------------------------------------------------ formato */
export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return tx('ahora', 'now');
  const m = Math.round(s / 60);
  if (m < 60) return tx(`hace ${m} min`, `${m} min ago`);
  const h = Math.round(m / 60);
  if (h < 24) return tx(`hace ${h} h`, `${h} h ago`);
  const d = Math.round(h / 24);
  return tx(`hace ${d} d`, `${d} d ago`);
}
export const fmtKg = (g: number) => (g >= 1000 ? `${(g / 1000).toFixed(1)} kg` : `${Math.round(g)} g`);
export const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Inicial para el avatar. */
export const initial = (name: string) => (name.replace(/[^\p{L}\p{N}]/gu, '').charAt(0) || '?').toUpperCase();
/** Color estable para el avatar de cada nombre. */
export function nameColor(name: string): string {
  const pal = ['#e86a5a', '#4fb38a', '#5a8fe8', '#c27ae0', '#e8b25a', '#2bb3c0', '#d45a9a', '#7fa83a'];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return pal[h % pal.length];
}
