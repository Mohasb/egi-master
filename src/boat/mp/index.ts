/**
 * Pescar con amigos (API pública).
 *
 *   initOuting({ launch, save }) — una vez al arrancar (main.ts). `launch()` abre el modo barco y devuelve el
 *                                  BoatMode (o null si no se pudo).
 *   boatSailed(boat)             — main.ts avisa de que se ha salido en barco con ¡A Pescar!.
 *   openOutingLobby()            — abre el panel «Pescar con amigos» (botón del puerto y pestaña Amigos).
 *
 * Cómo funciona (todo con Supabase Realtime, sin tablas):
 * - Canal global «egi-lobby»: cada jugador con sesión publica dónde está (barco, costa o puerto, zona, su
 *   salida y cuántos van). Es la lista «Pescando ahora» y el chat de todos.
 * - Cada jugador con sesión que sale en barco abre su salida («egi-outing-<código fijo de su cuenta>»). Solo,
 *   se juega igual que siempre (reloj libre y barcos de la IA). Los demás le ven en la lista y, al tocarle:
 *   «Subir a su barco» (él lleva el timón) o «Ir en mi barco» (mismo mar, misma hora, mismos bancos).
 * - Si se recarga la página o se sale y se vuelve, se retoma la salida (localStorage). Si al patrón se le cae
 *   la conexión, sus tripulantes le esperan SKIPPER_GRACE s antes de quedarse con su barca.
 *
 * Pruebas: ver net.ts (?debug&mpuser=<nombre>&mpnet=local&mplag=<ms>).
 */
import './mp.css';
import { tx } from '../../i18n';
import { normOutingCode, outingCodeOk, type Member } from './logic';
import { FriendsPanel, type PanelState } from './lobby';
import { OutingRoom } from './room';
import { LobbyNet } from './players';
import { ChatUI } from './chat';
import { MpLink } from './link';
import { codeFor, parseSaved, resumeRole, RESUME_WAIT, type Player, type Where } from './social';
import { keyFor, savedKey, transportFor, whoAmI, whoNow, type Who } from './net';
import type { BoatMpHooks, BoatMpApi } from './types';
import type { SaveData } from '../../save';
import { onProfile, signInGoogle } from '../../cloud/account';
import { shareInvite, readInvite, consumeInvite } from '../../share';
import { HARBOUR, ISLAND, inPort, seaDist } from '../coast';
import { COAST_PLACES, PLACES } from '../../sim/quay';

/** Lo que hace falta del modo barco (BoatMode lo cumple). */
export interface MpBoat {
  mp: BoatMpHooks | null;
  mpApi(): BoatMpApi;
}

let launch: (() => MpBoat | null) | null = null;
let save: SaveData | null = null;
let boat: MpBoat | null = null;
let room: OutingRoom | null = null;
let link: MpLink | null = null;
let offRoom: (() => void) | null = null;
let lobby: LobbyNet | null = null;
let lobbyWho: string | null = null;
let panel: FriendsPanel | null = null;
let chat: ChatUI | null = null;
let busy: string | null = null;
let panelErr: string | null = null;
let invite: { code: string; n: string } | null = null;
/** Cada intento de unirse/volver: si cambia, el anterior se abandona. */
let attempt = 0;

const $ = (id: string) => document.getElementById(id);
const visible = (id: string) => {
  const e = $(id);
  return !!e && !e.classList.contains('hidden');
};
const atSea = () => !!boat && visible('boatScreen');

/* ------------------------------------------------------------------ dónde estoy */

function boatZone(x: number, z: number): string {
  if (inPort(x, z) || Math.hypot(x - HARBOUR.x, z - HARBOUR.z) < 60) return tx('Puerto', 'Harbour');
  if (Math.hypot(x - ISLAND.x, z - ISLAND.z) < ISLAND.r + 70) return tx('La isla', 'The island');
  if (seaDist(x, z) > 230) return tx('Mar adentro', 'Open sea');
  if (x < -170) return tx('Poniente', 'West coast');
  if (x > 170) return tx('Levante', 'East coast');
  return tx('La bahía', 'The bay');
}

function where(): Where {
  if (atSea()) return 'barco';
  if (visible('home') || visible('start') || visible('loadScreen') || visible('setup') || visible('feat')) return 'puerto';
  return 'costa';
}

let since = Date.now();
let lastWhere: Where | null = null;
function trackMe() {
  if (!lobby) return;
  const w = where();
  if (w !== lastWhere) {
    lastWhere = w;
    since = Date.now();
  }
  let z: string | undefined;
  if (w === 'barco' && boat) {
    const p = boat.mpApi().pose;
    z = boatZone(p.x, p.z);
  }
  else if (w === 'costa') {
    const id = save?.placeId;
    z = id ? (PLACES.find((p) => p.id === id) ?? COAST_PLACES.find((p) => p.id === id))?.name : undefined;
  }
  const r = w === 'barco' && link ? room : null;
  const sk = r?.skipper ? r.member(r.skipper)?.n : undefined;
  lobby.track({ w, z, o: r?.code, k: r ? Math.max(1, r.members.length) : undefined, sk, t: since });
  chat?.setEnabled(w === 'barco' && !!link, w === 'puerto');
  if (w === 'barco' && link) chat?.attachBoat();
  else chat?.detachBoat();
}

/* ------------------------------------------------------------------ canal global */

async function ensureLobby() {
  const who = await whoAmI();
  if (!who) {
    if (lobby) {
      void lobby.close();
      lobby = null;
      lobbyWho = null;
    }
    chat?.setEnabled(false, false);
    refreshAll();
    return null;
  }
  if (lobby && lobbyWho === who.u) return lobby;
  if (lobby) void lobby.close();
  const l = new LobbyNet(who, transportFor('egi-lobby', who));
  lobby = l;
  lobbyWho = who.u;
  l.seed(chatUi().store.all);
  l.on((e) => {
    if (lobby !== l) return;
    if (e.k === 'chat') chatUi().incoming('all', e.m);
    else refreshAll();
  });
  l.open();
  trackMe();
  return l;
}

function refreshAll() {
  panel?.refresh();
  chat?.refresh();
}

/* ------------------------------------------------------------------ sala */

/** Entra en una sala (dejando la anterior). */
function enterRoom(code: string, who: Who): OutingRoom {
  if (room?.code === code && !room.isClosed) return room;
  void leave();
  const r = new OutingRoom(code, who, transportFor(`egi-outing-${code}`, who));
  r.chat = chatUi().savedRoom(code);
  room = r;
  offRoom = r.on((e) => {
    if (room !== r) return;
    if (e.k === 'full' && !link) {
      void leave();
      panelErr = tx('Esa salida está completa (6 como mucho).', 'That trip is full (6 max).');
      busy = null;
      refreshAll();
      return;
    }
    if (e.k === 'chat') return chatUi().incoming('room', e.m);
    if (e.k === 'members' || e.k === 'status' || e.k === 'joined' || e.k === 'left') {
      trackMe();
      refreshAll();
    }
  });
  r.open();
  return r;
}

/** Deja la salida (y suelta el barco del enlace, sin salir del mar). */
async function leave() {
  const r = room;
  room = null;
  offRoom?.();
  offRoom = null;
  const l = link;
  link = null;
  if (l) {
    if (boat?.mp === l) boat.mp = null;
    l.dispose();
  }
  trackMe();
  if (r) await r.close();
}

/** Espera a que la presencia de la sala diga quién hay (o se acabe el tiempo). */
function waitOthers(r: OutingRoom, ms: number): Promise<Member[]> {
  return new Promise((res) => {
    const others = () => r.members.filter((m) => m.u !== r.me.u);
    if (r.status === 'ok' && others().length) return res(others());
    const off = r.on((e) => {
      if ((e.k === 'members' || e.k === 'status') && r.status === 'ok' && others().length) {
        // Un instante más para que lleguen todos los de la primera sincronía.
        setTimeout(() => {
          off();
          clearTimeout(t);
          res(others());
        }, 250);
      }
    });
    const t = setTimeout(() => {
      off();
      res(others());
    }, ms);
  });
}

/** Engancha el barco a la sala (abre el barco si hace falta). */
function attach(r: OutingRoom, opts: { resume?: ReturnType<typeof parseSaved>; midTrip?: boolean } = {}): boolean {
  let b = atSea() ? boat : null;
  if (!b) {
    b = launch?.() ?? null;
    if (!b) return false;
    boat = b;
  }
  if (link) {
    if (b.mp === link) b.mp = null;
    const old = link;
    link = null;
    old.dispose();
  }
  const l = new MpLink(r, b.mpApi(), () => {
    // Al volver a puerto (o desmontarse el barco) se deja la salida.
    if (link !== l) return;
    link = null;
    boat = null;
    if (room === r) void leave();
    chat?.detachBoat();
    trackMe();
  });
  link = l;
  b.mp = l;
  l.begin({ resume: opts.resume ?? null, midTrip: opts.midTrip });
  trackMe();
  return true;
}

/** Salgo yo en barco (¡A Pescar! o «Zarpar y que se unan»): abro mi salida para que se puedan unir. */
async function hostMine(b: MpBoat) {
  const who = await whoAmI();
  if (!who || boat !== b || !atSea() || link) return;
  void ensureLobby();
  const r = enterRoom(codeFor(who.u), who);
  attach(r);
}

/** Unirse a la salida de un código (desde la lista o un enlace). */
async function joinCode(code: string, aboard: boolean, target?: { u: string; n: string }) {
  const who = await whoAmI();
  if (!who) return showPanel();
  const my = ++attempt;
  const name = target?.n ?? invite?.n ?? '';
  // Ya voy en esa salida: solo cambio de barco (subirme al suyo / volver al mío).
  if (link && room?.code === code) {
    room.setRole(aboard ? 'aboard' : 'own', aboard ? (target?.u ?? room.master?.u) : undefined);
    panel?.hide();
    return;
  }
  busy = aboard ? tx(`Subiendo al barco de ${name || 'tu amigo'}...`, `Boarding ${name || 'your friend'}'s boat...`) : tx(`Saliendo en tu barco hacia ${name || 'tu amigo'}...`, `Sailing your boat to ${name || 'your friend'}...`);
  panelErr = null;
  showPanel();
  const mid = atSea();
  if (room) await leave();
  const r = enterRoom(code, who);
  const others = await waitOthers(r, RESUME_WAIT);
  if (my !== attempt || room !== r) return;
  busy = null;
  if (!others.length) {
    void leave();
    panelErr = tx(`${name || 'Esa salida'} ya no está en el mar.`, `${name || 'That trip'} is no longer at sea.`);
    invite = null;
    refreshAll();
    return;
  }
  // A bordo de quién: el que he tocado (o el dueño de la salida, si vengo por un enlace).
  const sk = aboard ? (target?.u ?? others.find((m) => codeFor(m.u) === code)?.u ?? r.master?.u ?? others[0].u) : undefined;
  r.setRole(aboard ? 'aboard' : 'own', sk);
  invite = null;
  if (!attach(r, { midTrip: mid })) {
    void leave();
    panelErr = tx('Este móvil no ha podido abrir el barco.', 'This phone could not open the boat.');
    refreshAll();
    return;
  }
  panel?.hide();
}

/* ------------------------------------------------------------------ volver tras recargar */

let resumeEl: HTMLDivElement | null = null;
function resumeCard(text: string | null) {
  resumeEl?.remove();
  resumeEl = null;
  if (!text) return;
  const el = document.createElement('div');
  el.className = 'mp-invite mp-resume';
  el.innerHTML = `<p><i class="mp-spin"></i>${text}</p><div><button class="mp-btn sm" data-a="no">${tx('Cancelar', 'Cancel')}</button></div>`;
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.querySelector('[data-a=no]')!.addEventListener('click', () => {
    attempt++;
    try {
      localStorage.removeItem(savedKey());
    } catch {
      /* sin almacenamiento */
    }
    void leave();
    resumeCard(null);
  });
  document.body.appendChild(el);
  resumeEl = el;
}

let resumed = false;
async function tryResume() {
  if (resumed) return;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(savedKey());
  } catch {
    /* sin almacenamiento */
  }
  const sv = parseSaved(raw);
  if (!sv) return;
  const who = await whoAmI();
  if (!who || !visible('home') || atSea()) return;
  resumed = true;
  const my = ++attempt;
  resumeCard(tx(`Volviendo a la salida${sv.hn ? ` con <b>${sv.hn}</b>` : ''}...`, `Rejoining the trip${sv.hn ? ` with <b>${sv.hn}</b>` : ''}...`));
  const r = enterRoom(sv.c, who);
  const others = await waitOthers(r, RESUME_WAIT);
  if (my !== attempt || room !== r) return;
  resumeCard(null);
  const role = resumeRole(sv, others);
  if (!role) {
    void leave();
    try {
      localStorage.removeItem(savedKey());
    } catch {
      /* sin almacenamiento */
    }
    panelErr = tx(`La salida${sv.hn ? ` con ${sv.hn}` : ''} ha terminado: ya no queda nadie en el mar.`, `The trip${sv.hn ? ` with ${sv.hn}` : ''} is over: nobody is left at sea.`);
    showPanel();
    return;
  }
  r.setRole(role.skipper ? 'aboard' : 'own', role.skipper ?? undefined);
  if (!attach(r, { resume: sv })) void leave();
}

/* ------------------------------------------------------------------ panel y chat */

function panelState(): PanelState {
  const who = whoNow();
  const r = link ? room : null;
  return {
    login: !who,
    status: lobby?.status ?? 'joining',
    players: lobby?.players ?? [],
    atSea: atSea(),
    myCode: r?.code ?? null,
    myCount: r ? r.members.length : 1,
    busy,
    err: panelErr,
    invite,
  };
}

function showPanel() {
  panel ??= new FriendsPanel(
    {
      join: (p: Player, aboard) => {
        if (p.o) void joinCode(p.o, aboard, p);
      },
      joinCode: (code, aboard) => void joinCode(code, aboard),
      sail: () => {
        panel?.hide();
        const b = launch?.() ?? null;
        if (!b) {
          panelErr = tx('Este móvil no ha podido abrir el barco.', 'This phone could not open the boat.');
          return showPanel();
        }
        boat = b;
        void hostMine(b);
      },
      share: () => void share(),
      login: () => {
        signInGoogle().catch(() => void import('../../cloud/view').then((m) => m.openAccount()));
      },
      loginOther: () => {
        panel?.hide();
        void import('../../cloud/view').then((m) => m.openAccount());
      },
      chat: () => {
        panel?.hide();
        chatUi().openWin();
      },
      cancel: () => {
        attempt++;
        busy = null;
        if (!link) void leave();
        refreshAll();
      },
      close: () => {
        panel?.hide();
        panelErr = null;
      },
    },
    panelState,
  );
  panel.show();
  void ensureLobby();
}

function chatUi(): ChatUI {
  chat ??= new ChatUI({
    me: () => whoNow(),
    room: () => {
      const r = link ? room : null;
      if (!r || !r.together) return null;
      return { code: r.code, chat: r.chat, count: r.members.length, send: (m) => r.sendChat(m) };
    },
    all: () => (lobby ? { chat: lobby.chat, online: lobby.players.length + 1, send: (m) => lobby?.sendChat(m) } : null),
    people: () => showPanel(),
    login: () => showPanel(),
  });
  return chat;
}

async function share() {
  const who = await whoAmI();
  if (!who) return;
  const code = codeFor(who.u);
  void shareInvite({
    kind: 'salida',
    code,
    title: tx(`Pesca con ${who.n}`, `Fish with ${who.n}`),
    text: tx(`Sal a pescar calamar conmigo en Egi Master. Entra con tu cuenta, abre «Pescar con amigos» y búscame: soy ${who.n}.`, `Come squid fishing with me in Egi Master. Sign in, open "Fish with friends" and look for me: I am ${who.n}.`),
    stats: [{ label: tx('Jugador', 'Player'), value: who.n }],
  });
}

/* ------------------------------------------------------------------ API */

export function openOutingLobby() {
  panelErr = null;
  showPanel();
}

/** main.ts: se ha salido en barco con ¡A Pescar! (con sesión, se abre la salida para que se unan). */
export function boatSailed(b: MpBoat) {
  boat = b;
  void hostMine(b);
}

export const currentOutingCode = () => room?.code ?? null;

const PENDING_KEY = keyFor('egi-mp-pending');
export function initOuting(o: { launch: () => MpBoat | null; save?: SaveData }) {
  launch = o.launch;
  save = o.save ?? null;
  const ui = chatUi();
  ui.mountHome(document.querySelector('#home .hb-right'));
  ui.setEnabled(false, false);
  const btn = $('hbFriends');
  if (btn) {
    btn.querySelector('.hb-fric')!.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="8" r="3.2"/><circle cx="16.5" cy="9" r="2.6"/><path d="M2.5 19c.6-3.4 2.9-5.3 5.5-5.3s4.9 1.9 5.5 5.3zM13.6 19c-.2-1.6-.8-3-1.7-4 1.1-.9 2.4-1.3 3.6-1.3 2.3 0 4.2 1.6 4.7 5.3z"/></svg>';
    btn.addEventListener('click', () => openOutingLobby());
  }
  document.querySelectorAll<HTMLElement>('[data-friends]').forEach((b) => b.addEventListener('click', () => openOutingLobby()));

  // Dónde estoy (para la lista): al cambiar de pantalla y cada poco (zona del barco).
  const mo = new MutationObserver(() => trackMe());
  for (const id of ['boatScreen', 'home', 'start', 'loadScreen', 'setup', 'feat']) {
    const e = $(id);
    if (e) mo.observe(e, { attributes: true, attributeFilter: ['class'] });
  }
  setInterval(() => trackMe(), 15000);
  setInterval(() => paintTab(), 5000);

  // Con sesión: lista de conectados, chat y vuelta a la salida si se recargó.
  const onHome = (fn: () => void) => {
    const home = $('home');
    if (visible('home')) return void setTimeout(fn, 400);
    const m = new MutationObserver(() => {
      if (!visible('home')) return;
      m.disconnect();
      setTimeout(fn, 400);
    });
    if (home) m.observe(home, { attributes: true, attributeFilter: ['class'] });
  };
  const start = () => {
    void ensureLobby().then((l) => {
      trackMe();
      if (l) onHome(() => void tryResume());
    });
  };
  onProfile(() => start());
  start();

  // Invitación por enlace (?salida=CODIGO): en cuanto se ve el puerto, el panel con la invitación.
  const inv = readInvite();
  if (inv?.kind === 'salida') {
    consumeInvite();
    const code = normOutingCode(inv.code);
    if (outingCodeOk(code)) {
      try {
        localStorage.setItem(PENDING_KEY, JSON.stringify({ c: code, t: Date.now() }));
      } catch {
        /* sin almacenamiento */
      }
    }
  }
  const pending = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null') as { c?: string; t?: number } | null;
      if (!raw?.c || Date.now() - (raw.t ?? 0) > 36e5) return null;
      return raw.c;
    } catch {
      return null;
    }
  };
  onHome(() => {
    const c = pending();
    if (!c) return;
    void whoAmI().then((who) => {
      if (who) localStorage.removeItem(PENDING_KEY);
      // Quién invita: si está conectado, su nombre.
      const host = lobby?.players.find((p) => p.o === c);
      invite = who ? { code: c, n: host?.n ?? '' } : null;
      showPanel();
    });
  });

  // Cerrar la pestaña: aviso de que me voy. Volver del historial (bfcache): se recarga para reconectar.
  addEventListener('pagehide', () => {
    void room?.close();
    void lobby?.close();
  });
  addEventListener('pageshow', (e) => {
    if ((e as PageTransitionEvent).persisted) location.reload();
  });
}

/** Pestaña «Amigos» del puerto: cuántos hay en el mar y punto de no leídos. */
function paintTab() {
  const n = lobby?.players.filter((p) => p.w === 'barco').length ?? 0;
  const b = $('hbFriendsN');
  if (b) {
    b.textContent = n > 9 ? '9+' : String(n);
    b.classList.toggle('hidden', n <= 0);
  }
}

