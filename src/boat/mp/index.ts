/**
 * Salida con amigos en barco (API pública).
 *
 *   initOuting({ launch })   — una vez al arrancar (main.ts). `launch()` abre el modo barco y devuelve
 *                              el BoatMode (o null si no se pudo).
 *   openOutingLobby(code?)   — abre el lobby (botón «Salir con amigos» del puerto).
 *   joinOuting(code)         — unirse a la salida de un amigo (Tripulación > Amigos).
 *   inviteFriend(uid, name)  — invitar a un amigo conectado a mi salida (le sale un aviso).
 *
 * Transporte: Supabase Realtime (broadcast + presence) en el canal «egi-outing-<código>», sin tablas.
 * Pruebas: `?debug&mpuser=<nombre>` entra sin cuenta (cliente anónimo) y `&mpnet=local` usa
 * BroadcastChannel entre pestañas (sin red). `&mplag=<ms>` simula latencia (solo con mpnet=local).
 */
import './mp.css';
import { tx } from '../../i18n';
import { makeCode, normOutingCode, outingCodeOk } from './logic';
import { Lobby } from './lobby';
import { OutingRoom } from './room';
import { localTransport, supabaseTransport, type Transport } from './transport';
import type { BoatMpApi, BoatMpHooks } from './types';
import type { MpLink } from './link';
import { initAccount, onProfile, profile } from '../../cloud/account';
import { cloudHint, supabase, SUPABASE_URL, SUPABASE_KEY } from '../../cloud/client';
import { S as crewS, setOutingTag, inviteToOuting, onOutingInvite } from '../../crew/live';
import { shareInvite, readInvite, consumeInvite } from '../../share';

/** Lo que hace falta del modo barco (BoatMode lo cumple). */
export interface MpBoat {
  mp: BoatMpHooks | null;
  mpApi(): BoatMpApi;
}

interface Who {
  u: string;
  n: string;
  /** cuenta de pruebas (sin sesión): cliente anónimo de Supabase */
  test?: boolean;
}

let launch: (() => MpBoat | null) | null = null;
let room: OutingRoom | null = null;
let link: MpLink | null = null;
let lobby: Lobby | null = null;
let offRoom: (() => void) | null = null;

const params = () => new URLSearchParams(location.search);
const debugOn = () => import.meta.env.DEV || params().has('debug');

/** Quién soy: la cuenta (solo el nombre de usuario) o el jugador de pruebas de ?debug&mpuser=. */
async function whoAmI(): Promise<Who | null> {
  const fake = debugOn() ? params().get('mpuser') : null;
  if (fake) {
    const n = fake.replace(/[^a-z0-9_]/gi, '').slice(0, 20) || 'grumete';
    let id = sessionStorage.getItem('egi-mp-test-id');
    if (!id) sessionStorage.setItem('egi-mp-test-id', (id = `t-${n}-${Math.random().toString(36).slice(2, 8)}`));
    return { u: id, n, test: true };
  }
  try {
    let p = profile();
    if (!p && cloudHint()) p = await initAccount();
    return p ? { u: p.id, n: p.username } : null;
  } catch {
    return null;
  }
}

let anon: Promise<import('@supabase/supabase-js').SupabaseClient> | null = null;
function transportFor(code: string, who: Who): Transport {
  const q = params();
  if (debugOn() && q.get('mpnet') === 'local') return localTransport(code, who.u, Number(q.get('mplag')) || 0);
  if (who.test) {
    // Jugador de pruebas: cliente anónimo aparte (sin tocar la sesión guardada del navegador).
    anon ??= import('@supabase/supabase-js')
      .then(({ createClient }) => createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'egi-mp-anon' } }))
      .catch((e: unknown) => {
        anon = null; // sin red: se vuelve a intentar en el siguiente reintento
        throw e;
      });
    return supabaseTransport(code, who.u, () => anon!);
  }
  return supabaseTransport(code, who.u, supabase);
}

/* ------------------------------------------------------------------ sala */

const PENDING_KEY = 'egi-mp-pending';
async function enter(code: string): Promise<OutingRoom | null> {
  const who = await whoAmI();
  if (!who) {
    // Se recuerda la salida para después de entrar (la vuelta de Google recarga la página).
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify({ c: code, t: Date.now() }));
    } catch {
      /* sin almacenamiento */
    }
    ui().show({ k: 'login' });
    return null;
  }
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    /* sin almacenamiento */
  }
  if (room?.code === code) return room;
  await leave();
  const r = new OutingRoom(code, who, transportFor(code, who));
  room = r;
  offRoom = r.on((e) => {
    if (e.k === 'full') {
      void leave();
      ui().show({ k: 'start', err: tx('Esa salida está completa (6 como mucho). Crea la tuya.', 'That trip is full (6 max). Start your own.') });
      return;
    }
    if (e.k === 'members' || e.k === 'status') lobby?.refresh();
  });
  r.open();
  void tagPresence(code);
  return r;
}

async function leave() {
  const r = room;
  room = null;
  offRoom?.();
  offRoom = null;
  const l = link;
  link = null;
  l?.dispose();
  void tagPresence(null);
  if (r) await r.close();
}

/** Que los amigos vean en «Pescando ahora» que estoy en una salida (para unirse). */
function tagPresence(code: string | null) {
  try {
    setOutingTag(code);
  } catch {
    /* sin tripulación */
  }
}

/* ------------------------------------------------------------------ lobby */

function ui(): Lobby {
  lobby ??= new Lobby({
    create: () => void create(),
    join: (c) => void joinOuting(c),
    leave: () => {
      void leave();
      void showStart();
    },
    share: () => void share(),
    copy: () => void copy(),
    role: (sk) => {
      if (!room) return;
      room.setRole(sk ? 'aboard' : 'own', sk ?? undefined);
      lobby?.refresh();
    },
    sail: () => sail(),
    login: () => {
      lobby?.hide();
      void import('../../cloud/view').then((m) => m.openAccount());
    },
    close: () => {
      lobby?.hide();
      // Cerrar el lobby sin zarpar: se sale de la sala (no se queda nadie «en el muelle» para siempre).
      if (room && !link) void leave();
    },
  });
  return lobby;
}

function friendsOut(): { u: string; n: string; code?: string }[] {
  return crewS.fishing.filter((f) => f.o).map((f) => ({ u: f.u, n: f.n, code: f.o }));
}

async function showStart(err?: string) {
  const who = await whoAmI();
  if (!who) return ui().show({ k: 'login' });
  ui().show({ k: 'start', err, friends: friendsOut() });
}

async function create() {
  ui().show({ k: 'start', busy: true });
  const r = await enter(makeCode());
  if (r) ui().show({ k: 'room', room: r });
}

async function share() {
  if (!room) return;
  void shareInvite({
    kind: 'salida',
    code: room.code,
    title: tx('Salida de calamar', 'Squid trip'),
    text: tx(`Sal a pescar calamar en barco conmigo en Egi Master. Código ${room.code}`, `Come squid fishing by boat with me in Egi Master. Code ${room.code}`),
    stats: [
      { label: tx('Código', 'Code'), value: room.code },
      { label: tx('A bordo', 'Aboard'), value: `${room.members.length}/6` },
    ],
  });
}

async function copy() {
  if (!room) return;
  try {
    await navigator.clipboard.writeText(room.code);
    lobby?.refresh(tx('Código copiado', 'Code copied'));
  } catch {
    lobby?.refresh(tx('No se ha podido copiar', 'Could not copy'));
  }
}

/** Zarpar: abre el modo barco y lo engancha a la sala. */
function sail() {
  const r = room;
  if (!r || !launch) return;
  const boat = launch();
  if (!boat) {
    lobby?.refresh(tx('Este móvil no ha podido abrir el barco.', 'This phone could not open the boat.'));
    return;
  }
  lobby?.hide();
  void import('./link').then(({ MpLink }) => {
    if (room !== r) return;
    const l = new MpLink(r, boat.mpApi(), () => {
      // Al salir del barco (volver al puerto) se deja la salida.
      if (link === l) {
        link = null;
        if (room === r) void leave();
      }
    });
    link = l;
    boat.mp = l;
    l.begin();
  });
}

/* ------------------------------------------------------------------ API */

export async function openOutingLobby(code?: string) {
  if (code) return joinOuting(code);
  if (room && !link) return ui().show({ k: 'room', room });
  return showStart();
}

export async function joinOuting(code: string) {
  const c = normOutingCode(code);
  if (!outingCodeOk(c)) return showStart(tx('Ese código no vale. Son 5 letras y números.', 'That code is not valid. It is 5 letters and numbers.'));
  // Estoy pescando en otra: primero se vuelve a puerto.
  if (link && room?.code !== c) return showStart(tx('Ya estás en una salida. Vuelve a puerto para cambiar.', 'You are already on a trip. Go back to port to switch.'));
  // Cierra Tripulación si estaba abierta.
  document.querySelector<HTMLElement>('#feat:not(.hidden) .ft-close, #feat:not(.hidden) [data-act="close"]')?.click();
  ui().show({ k: 'start', busy: true });
  const r = await enter(c);
  if (r) ui().show({ k: 'room', room: r });
}

export async function inviteFriend(uid: string, name: string) {
  if (!room) {
    const r = await enter(makeCode());
    if (!r) return;
  }
  const r = room!;
  let sent = false;
  try {
    sent = inviteToOuting(uid, r.code);
  } catch {
    /* sin presencia */
  }
  document.querySelector<HTMLElement>('#feat:not(.hidden) .ft-close, #feat:not(.hidden) [data-act="close"]')?.click();
  ui().show({ k: 'room', room: r, note: sent ? tx(`Invitación enviada a ${name}. Si no la ve, mándale el enlace.`, `Invite sent to ${name}. If they do not see it, send them the link.`) : tx(`${name} no está conectado: mándale el enlace por WhatsApp.`, `${name} is not online: send them the link via WhatsApp.`) });
}

export const currentOutingCode = () => room?.code ?? null;

/** Aviso de invitación de un amigo (en el puerto o donde esté). */
function inviteCard(i: { n: string; code: string }) {
  if (room?.code === i.code) return;
  document.getElementById('mpInvite')?.remove();
  const el = document.createElement('div');
  el.id = 'mpInvite';
  el.className = 'mp-invite';
  el.innerHTML = `<p><b>${i.n.replace(/[<>&"'`]/g, '')}</b> ${tx('te invita a su salida en barco', 'invites you on their boat trip')}</p><div><button class="mp-btn sm" data-a="no">${tx('Ahora no', 'Not now')}</button><button class="mp-btn sm amber" data-a="yes">${tx('Unirme', 'Join')}</button></div>`;
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (!a) return;
    el.remove();
    if (a === 'yes') void joinOuting(i.code);
  });
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 30000);
}

export function initOuting(o: { launch: () => MpBoat | null }) {
  launch = o.launch;
  const btn = document.getElementById('hbFriends');
  if (btn) {
    btn.querySelector('.hb-fric')!.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="8" r="3.2"/><circle cx="16.5" cy="9" r="2.6"/><path d="M2.5 19c.6-3.4 2.9-5.3 5.5-5.3s4.9 1.9 5.5 5.3zM13.6 19c-.2-1.6-.8-3-1.7-4 1.1-.9 2.4-1.3 3.6-1.3 2.3 0 4.2 1.6 4.7 5.3z"/></svg>';
    btn.addEventListener('click', () => void openOutingLobby());
  }
  // Invitación por enlace (?salida=CODIGO): en cuanto se ve el puerto, se abre el lobby.
  {
    const inv = readInvite();
    if (inv?.kind !== 'salida') return finishInit();
    consumeInvite();
    const home = document.getElementById('home');
    const go = () => {
      if (!home || home.classList.contains('hidden')) return false;
      setTimeout(() => void joinOuting(inv.code), 600);
      return true;
    };
    if (go()) return finishInit();
    const mo = new MutationObserver(() => go() && mo.disconnect());
    if (home) mo.observe(home, { attributes: true, attributeFilter: ['class'] });
  }
  finishInit();
}

let inited = false;
function finishInit() {
  if (inited) return;
  inited = true;
  onOutingInvite((i) => inviteCard(i));
  // Venía a una salida y tuvo que entrar con su cuenta: en cuanto hay sesión, se une.
  onProfile((p) => {
    if (!p || room) return;
    try {
      const raw = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null') as { c?: string; t?: number } | null;
      localStorage.removeItem(PENDING_KEY);
      if (raw?.c && Date.now() - (raw.t ?? 0) < 36e5) setTimeout(() => void joinOuting(raw.c!), 800);
    } catch {
      /* sin almacenamiento */
    }
  });
  // Cerrar la pestaña: aviso de que me voy (los demás no esperan a que caduque la presencia).
  addEventListener('pagehide', () => void room?.close());
}
