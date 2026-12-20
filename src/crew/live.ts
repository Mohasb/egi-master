/**
 * Tripulación en vivo: estado compartido (mi tripulación, amigos, chat, ranking), chat en tiempo real
 * (Supabase Realtime, cambios de egi_crew_messages), «pescando ahora» (presencia de Realtime) y la
 * burbuja de no leídos de la pestaña del puerto.
 *
 * Solo se conecta si hay sesión: sin cuenta no se descarga Supabase ni se abre ningún canal.
 */
import './crew.css';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../cloud/client';
import { onProfile, profile } from '../cloud/account';
import type { Profile } from '../cloud/client';
import type { SaveData } from '../save';
import { COAST_PLACES, PLACES } from '../sim/quay';
import * as api from './api';
import { tx } from '../i18n';
import { consumeInvite, readInvite, shareInvite, type ShareResult } from '../share';
import { CREW_MAX, activityFrom, badgeText, codeOk, fishingNow, mergeMessages, normCode, unreadCount, type ChatMsg, type CrewErr, type FishingPresence, type Where } from './logic';

export type CrewEvent = 'profile' | 'crew' | 'friends' | 'msgs' | 'fishing' | 'rank';
type Listener = (ev: CrewEvent) => void;

interface State {
  me: Profile | null;
  /** undefined = sin cargar; null = sin tripulación. */
  crew: api.MyCrew | null | undefined;
  crewErr: CrewErr | null;
  friends: api.FriendRow[] | undefined;
  friendsErr: CrewErr | null;
  rank: api.CrewRank[] | undefined;
  rankErr: CrewErr | null;
  msgs: ChatMsg[];
  msgsErr: CrewErr | null;
  msgsLoaded: boolean;
  fishing: FishingPresence[];
  unread: number;
}
export const S: State = {
  me: null,
  crew: undefined,
  crewErr: null,
  friends: undefined,
  friendsErr: null,
  rank: undefined,
  rankErr: null,
  msgs: [],
  msgsErr: null,
  msgsLoaded: false,
  fishing: [],
  unread: 0,
};

const listeners = new Set<Listener>();
export function onCrew(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = (ev: CrewEvent) => listeners.forEach((fn) => fn(ev));

let save: SaveData | null = null;
let started = false;
/** El chat se está viendo ahora (se marca como leído al llegar). */
let chatVisible = false;

const READ_KEY = 'egging-game.crew.read.';
function lastRead(crewId: string): number {
  try {
    return Number(localStorage.getItem(READ_KEY + crewId) ?? 0) || 0;
  } catch {
    return 0;
  }
}
function setLastRead(crewId: string, id: number) {
  try {
    localStorage.setItem(READ_KEY + crewId, String(id));
  } catch {
    /* sin almacenamiento */
  }
}

/** Arranca una sola vez (desde la pantalla de Features). */
export function initCrewLive(sv: SaveData) {
  if (started) return;
  started = true;
  save = sv;
  onProfile((p) => void setProfile(p));
  if (profile()) void setProfile(profile());
  watchActivity();
  const inv = readInvite();
  watchInvite(inv?.kind === 'tripulacion' ? inv.code : null);
  paintBadge();
}

async function setProfile(p: Profile | null) {
  if (p?.id === S.me?.id) return;
  S.me = p;
  // Cambio de cuenta: todo a cero.
  S.crew = undefined;
  S.crewErr = null;
  S.friends = undefined;
  S.friendsErr = null;
  S.rank = undefined;
  S.msgs = [];
  S.msgsLoaded = false;
  S.fishing = [];
  S.unread = 0;
  await closeChat();
  await closePresence();
  paintBadge();
  emit('profile');
  if (!p) return;
  // En serie: si falta el SQL, la primera respuesta basta para no insistir (una sola petición fallida).
  await refreshCrew();
  await refreshFriends();
  void openPresence();
}

/* ------------------------------------------------------------------ cargas */
export async function refreshCrew(): Promise<void> {
  if (!S.me) return;
  try {
    const c = await api.fetchMyCrew();
    S.crew = c && c.crew ? { crew: c.crew, members: c.members ?? [] } : null;
    S.crewErr = null;
  } catch (e) {
    S.crewErr = e instanceof api.CrewError ? e.kind : 'unknown';
  }
  emit('crew');
  await syncChat();
  updateFishing();
}

export async function refreshFriends(): Promise<void> {
  if (!S.me) return;
  try {
    S.friends = await api.fetchFriends();
    S.friendsErr = null;
  } catch (e) {
    S.friendsErr = e instanceof api.CrewError ? e.kind : 'unknown';
  }
  emit('friends');
  updateFishing();
  paintBadge();
}

export async function refreshRank(): Promise<void> {
  if (!S.me) return;
  try {
    S.rank = await api.fetchCrewRanking();
    S.rankErr = null;
  } catch (e) {
    S.rankErr = e instanceof api.CrewError ? e.kind : 'unknown';
  }
  emit('rank');
}

/* ------------------------------------------------------------------ chat */
let chat: RealtimeChannel | null = null;
let chatCrew: string | null = null;

async function closeChat() {
  const ch = chat;
  chat = null;
  chatCrew = null;
  if (ch) {
    try {
      const sb = await supabase();
      await sb.removeChannel(ch);
    } catch {
      /* ya cerrado */
    }
  }
}

/** Abre (o cambia) la suscripción al chat de mi tripulación. */
async function syncChat() {
  const id = S.crew?.crew.id ?? null;
  if (id === chatCrew) return;
  await closeChat();
  S.msgs = [];
  S.msgsLoaded = false;
  S.unread = 0;
  paintBadge();
  if (!id) {
    emit('msgs');
    return;
  }
  chatCrew = id;
  try {
    const sb = await supabase();
    const ch = sb
      .channel(`egi-chat-${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'egi_crew_messages', filter: `crew_id=eq.${id}` }, (payload) => {
        if (chatCrew !== id) return;
        addMessages([payload.new as ChatMsg]);
      })
      .subscribe((status) => {
        // Al reconectar se recogen los que hayan llegado mientras tanto.
        if (status === 'SUBSCRIBED' && S.msgsLoaded) void loadMessages(id);
      });
    chat = ch;
  } catch {
    /* sin tiempo real: el chat se recarga al abrirlo */
  }
  await loadMessages(id);
}

export async function loadMessages(id = S.crew?.crew.id): Promise<void> {
  if (!id) return;
  try {
    const list = await api.fetchMessages(id);
    if (chatCrew !== id) return;
    S.msgs = mergeMessages(S.msgs, list);
    S.msgsErr = null;
  } catch (e) {
    S.msgsErr = e instanceof api.CrewError ? e.kind : 'unknown';
  }
  S.msgsLoaded = true;
  recount();
  emit('msgs');
}

function addMessages(list: ChatMsg[]) {
  S.msgs = mergeMessages(S.msgs, list);
  recount();
  emit('msgs');
}

function recount() {
  const id = S.crew?.crew.id;
  if (!id) {
    S.unread = 0;
  } else if (chatVisible && document.visibilityState !== 'hidden') {
    const last = S.msgs.at(-1);
    if (last) setLastRead(id, Number(last.id));
    S.unread = 0;
  } else {
    S.unread = unreadCount(S.msgs, lastRead(id), S.me?.id ?? null);
  }
  paintBadge();
}

export function setChatVisible(on: boolean) {
  chatVisible = on;
  recount();
}

export async function send(body: string): Promise<void> {
  const id = S.crew?.crew.id;
  if (!id) throw new api.CrewError('not_member');
  const m = await api.sendMessage(id, body);
  if (m) addMessages([m]);
}

/* ------------------------------------------------------------------ presencia */
let pres: RealtimeChannel | null = null;
let presJoined = false;
let where: Where | null = null;
let since = 0;

async function closePresence() {
  const ch = pres;
  pres = null;
  presJoined = false;
  if (ch) {
    try {
      const sb = await supabase();
      await sb.removeChannel(ch);
    } catch {
      /* ya cerrado */
    }
  }
}

async function openPresence() {
  const me = S.me;
  if (!me || pres || api.serverMissing()) return;
  try {
    const sb = await supabase();
    const ch = sb.channel('egi-fishing', { config: { presence: { key: me.id } } });
    ch.on('presence', { event: 'sync' }, () => updateFishing());
    ch.on('broadcast', { event: 'inv' }, (e: { payload?: { to?: unknown; from?: unknown; n?: unknown; code?: unknown } }) => {
      const p = e.payload;
      if (!p || p.to !== S.me?.id || typeof p.from !== 'string' || typeof p.code !== 'string' || !known().has(p.from)) return;
      const inv = { from: p.from, n: String(p.n ?? '').replace(/[<>&"'`]/g, '').slice(0, 20), code: p.code.slice(0, 8) };
      outingInviteFns.forEach((fn) => fn(inv));
    });
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        presJoined = true;
        void trackNow();
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        presJoined = false;
      }
    });
    pres = ch;
  } catch {
    pres = null;
  }
}

function placeName(): string | undefined {
  if (where !== 'costa') return undefined;
  const id = save?.placeId;
  if (!id) return undefined;
  return (PLACES.find((p) => p.id === id) ?? COAST_PLACES.find((p) => p.id === id))?.name;
}

async function trackNow() {
  if (!pres || !presJoined || !S.me) return;
  try {
    if (where) await pres.track({ u: S.me.id, n: S.me.username, w: where, p: placeName(), t: since, ...(outingTag && where === 'barco' ? { o: outingTag } : {}) });
    else await pres.untrack();
  } catch {
    /* sin conexión: se vuelve a intentar al cambiar de actividad */
  }
}

/** Ids de los que me interesan: compañeros de tripulación y amigos aceptados. */
function known(): Set<string> {
  const s = new Set<string>();
  for (const m of S.crew?.members ?? []) if (!m.is_me) s.add(m.user_id);
  for (const f of S.friends ?? []) if (f.status === 'friend') s.add(f.user_id);
  return s;
}

function updateFishing() {
  const state = pres ? (pres.presenceState() as Record<string, unknown[]>) : {};
  const next = fishingNow(state, known(), S.me?.id ?? null);
  const sig = (l: FishingPresence[]) => l.map((f) => `${f.u}:${f.w}:${f.p ?? ''}:${f.o ?? ''}`).join('|');
  if (sig(next) === sig(S.fishing)) return;
  S.fishing = next;
  emit('fishing');
}
export const isFishing = (uid: string) => S.fishing.find((f) => f.u === uid) ?? null;

/* ------------------------------------------------------------------ salida con amigos (src/boat/mp) */
let outingTag: string | null = null;
const outingInviteFns = new Set<(i: { from: string; n: string; code: string }) => void>();
/** Código de la salida con amigos en la que estoy (se ve en «Pescando ahora» para que se unan). */
export function setOutingTag(code: string | null) {
  if (code === outingTag) return;
  outingTag = code;
  void trackNow();
}
/** Invita a un amigo conectado a mi salida (le sale un aviso en el juego). Devuelve si se ha podido mandar. */
export function inviteToOuting(uid: string, code: string): boolean {
  if (!pres || !presJoined || !S.me) return false;
  pres.send({ type: 'broadcast', event: 'inv', payload: { to: uid, from: S.me.id, n: S.me.username, code } }).catch(() => undefined);
  return true;
}
export function onOutingInvite(fn: (i: { from: string; n: string; code: string }) => void): () => void {
  outingInviteFns.add(fn);
  return () => outingInviteFns.delete(fn);
}

/** Mira qué pantallas se ven para saber si el jugador está pescando (costa o barco). */
function watchActivity() {
  const ids = ['boatScreen', 'home', 'start', 'loadScreen', 'setup'];
  const els = ids.map((id) => document.getElementById(id));
  const vis = (i: number) => !!els[i] && !els[i]!.classList.contains('hidden');
  const check = () => {
    const w = activityFrom({ boat: vis(0), home: vis(1), start: vis(2), loading: vis(3), setup: vis(4) });
    if (w === where) return;
    where = w;
    since = w ? Date.now() : 0;
    void trackNow();
  };
  const mo = new MutationObserver(check);
  for (const e of els) if (e) mo.observe(e, { attributes: true, attributeFilter: ['class'] });
  check();
}

/* ------------------------------------------------------------------ burbujas */
function paintBadge() {
  const n = S.unread;
  const dot = document.getElementById('hbCrewDot');
  if (dot) {
    dot.textContent = badgeText(n);
    dot.classList.toggle('hidden', n <= 0);
  }
  const tab = document.querySelector<HTMLElement>('#feat .ft-tabs [data-sub="chat"]');
  if (tab) {
    let b = tab.querySelector<HTMLElement>('.cw-tabdot');
    if (!b) {
      b = document.createElement('i');
      b.className = 'cw-tabdot';
      tab.append(b);
    }
    b.textContent = badgeText(n);
    b.hidden = n <= 0;
  }
  const ftab = document.querySelector<HTMLElement>('#feat .ft-tabs [data-sub="friends"]');
  if (ftab) {
    const inc = (S.friends ?? []).filter((f) => f.status === 'incoming').length;
    let b = ftab.querySelector<HTMLElement>('.cw-tabdot');
    if (!b) {
      b = document.createElement('i');
      b.className = 'cw-tabdot';
      ftab.append(b);
    }
    b.textContent = badgeText(inc);
    b.hidden = inc <= 0;
  }
}
export const repaintBadges = paintBadge;

/* ------------------------------------------------------------------ invitaciones */
/**
 * Invitación por enlace (?tripulacion=CODIGO). Se guarda en el dispositivo para que sobreviva a
 * entrar con Google (la vuelta de Google llega sin la dirección original) y se ofrece en Clan.
 */
const INVITE_KEY = 'egging-game.crew.invite';
const INVITE_TTL = 3 * 864e5;
let invite: string | null = null;

export function pendingInvite(): string | null {
  return invite;
}
export function clearInvite() {
  invite = null;
  if (readInvite()?.kind === 'tripulacion') consumeInvite();
  try {
    localStorage.removeItem(INVITE_KEY);
  } catch {
    /* sin almacenamiento */
  }
}
function storeInvite(code: string) {
  invite = code;
  try {
    localStorage.setItem(INVITE_KEY, JSON.stringify({ c: code, t: Date.now() }));
  } catch {
    /* sin almacenamiento */
  }
}
function loadInvite() {
  try {
    const raw = JSON.parse(localStorage.getItem(INVITE_KEY) ?? 'null') as { c?: string; t?: number } | null;
    if (raw?.c && codeOk(raw.c) && Date.now() - (raw.t ?? 0) < INVITE_TTL) invite = raw.c;
    else if (raw) localStorage.removeItem(INVITE_KEY);
  } catch {
    /* sin almacenamiento */
  }
}

/** Recoge la invitación de la dirección y, en cuanto se ve el puerto, abre la Tripulación. */
function watchInvite(fromUrl: string | null) {
  loadInvite();
  const code = fromUrl ? normCode(fromUrl) : '';
  if (codeOk(code)) storeInvite(code);
  if (!fromUrl || !invite) return;
  const home = document.getElementById('home');
  if (!home) return;
  let done = false;
  const go = () => {
    if (done || home.classList.contains('hidden')) return;
    done = true;
    mo.disconnect();
    // Un instante para que el puerto termine de aparecer.
    setTimeout(() => document.querySelector<HTMLElement>('#home [data-feat="crew"]')?.click(), 700);
  };
  const mo = new MutationObserver(go);
  mo.observe(home, { attributes: true, attributeFilter: ['class'] });
  go();
}

/** Comparte la invitación (tarjeta + enlace ?tripulacion=CODIGO), por WhatsApp o lo que elija. */
export function shareCrew(c: { name: string; code: string; motto?: string }, members: number): Promise<ShareResult> {
  return shareInvite({
    kind: 'tripulacion',
    code: c.code,
    title: c.name,
    text: tx(`¡Súbete a mi tripulación «${c.name}» en Egi Master! Código ${c.code}`, `Join my crew "${c.name}" in Egi Master! Code ${c.code}`),
    stats: [
      { label: tx('Código', 'Code'), value: c.code },
      { label: tx('Tripulantes', 'Crew'), value: `${members}/${CREW_MAX}` },
    ],
    quote: c.motto || tx('Un pescador solo es un náufrago con caña. Ven a bordo.', 'A lone angler is just a castaway with a rod. Come aboard.'),
  });
}
