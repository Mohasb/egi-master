/**
 * Torneos en marcha: vigía de capturas (costa y barco), marca del torneo semanal, torneo contra bots
 * (tiempo de juego, marcador pequeño en pantalla, radio de los rivales) y podio final.
 *
 * Igual que el vigía de Retos (src/features/tracker.ts), mira save.catches cada poco: ahí apuntan sus
 * capturas tanto la costa como el barco (game.ts, catchFlow), así que no hace falta tocar el barco.
 */
import { tx, isEn } from '../i18n';
import { writeSave, type SaveData } from '../save';
import type { Catch } from '../sim/fishing';
import { getJig } from '../data/tackle';
import { CAPTAIN, COIN } from '../ui/icons';
import { GAME } from '../config/game';
import * as fx from '../ui/fx/epic';
import {
  accepts, addScore, botLine, botPrize, fmtScore, isoWeek, makeBots, myRank, podiumQuip, standings, TIERS, venueOf,
  weeklyTourney, encodeChallenge, type BotRunner, type Mark, type RuleKind, type Standing, type Tier, type Venue,
} from './logic';
import { submitChallenge, submitMark } from './cloud';
import { inviteChallenge, watchInvite } from './invite';
import './tourney.css';

/* ------------------------------------------------------------------ estado guardado */

export interface WeekLocal {
  key: string;
  kind: RuleKind;
  score: number;
  n: number;
  /** Última marca enviada a la nube. */
  sent: number;
  sentN: number;
}
export interface BotRun {
  seed: number;
  tier: Tier;
  venue: Venue;
  kind: RuleKind;
  realista: boolean;
  /** Segundos jugados (solo cuentan en el sitio del torneo). */
  played: number;
  me: Mark;
  started: number;
  /** Código para retar a un amigo con el mismo torneo (src/tourney/logic.ts, encodeChallenge). */
  code: string;
  /** Se entró con el código de un amigo. */
  friend?: boolean;
}
export interface BotResult {
  tier: Tier;
  venue: Venue;
  kind: RuleKind;
  rank: number;
  total: number;
  prize: number;
  top: { name: string; score: number; me: boolean }[];
  at: number;
  code?: string;
  /** Mejor rival (para el texto de la invitación). */
  rival?: string;
}
interface TState {
  week?: WeekLocal;
  run?: BotRun;
  last?: BotResult;
}

const KEY = 'egi.tourney.v1';
let st: TState = {};
function load() {
  try {
    st = JSON.parse(localStorage.getItem(KEY) ?? '{}') as TState;
  } catch {
    st = {};
  }
}
function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(st));
  } catch {
    /* sin almacenamiento */
  }
}

export const meName = () => tx('Tú', 'You');
const T = (p: readonly [string, string]) => tx(p[0], p[1]);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/* ------------------------------------------------------------------ semanal */

/** Marca local del torneo de esta semana (se crea vacía si ha cambiado la semana). */
export function weekLocal(now = Date.now()): WeekLocal {
  const w = weeklyTourney(isoWeek(now));
  if (!st.week || st.week.key !== w.week.key) {
    st.week = { key: w.week.key, kind: w.rule.kind, score: 0, n: 0, sent: 0, sentN: 0 };
    persist();
  }
  return st.week;
}

let sending = false;
/** Sube la marca si ha cambiado (sin sesión o sin red no pasa nada: se reintenta luego). */
export async function flushWeek() {
  const w = weekLocal();
  if (sending || (w.score <= w.sent && w.n <= w.sentN) || w.score <= 0) return;
  sending = true;
  const score = w.score;
  const n = w.n;
  const r = await submitMark(w.key, w.kind, score, n);
  sending = false;
  if (r.ok && st.week?.key === w.key) {
    st.week.sent = Math.max(st.week.sent, score);
    st.week.sentN = Math.max(st.week.sentN, n);
    persist();
  }
}

/* ------------------------------------------------------------------ bots */

let bots: BotRunner[] = [];
let botsSeed = -1;
function runBots(r: BotRun): BotRunner[] {
  if (botsSeed !== r.seed) {
    bots = makeBots(r.seed, r.tier, r.realista);
    botsSeed = r.seed;
  }
  return bots;
}

export const activeRun = () => st.run ?? null;
export const lastResult = () => st.last ?? null;
export function runStandings(r: BotRun, t = r.played): Standing[] {
  return standings(runBots(r), Math.min(t, TIERS[r.tier].durS), r.kind, r.me, meName());
}

let saveRef: SaveData | null = null;

/** Paga la inscripción y arranca un torneo contra bots. Devuelve false si no llega el dinero. */
export function startRun(tier: Tier, venue: Venue, kind: RuleKind, seed?: number, friend = false): boolean {
  const s = saveRef;
  if (!s || st.run) return false;
  const T0 = TIERS[tier];
  if (s.doblones < T0.entry) return false;
  s.doblones -= T0.entry;
  writeSave(s);
  const sd = seed ?? (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
  st.run = { seed: sd, tier, venue, kind, realista: s.settings.mode === 'realista', played: 0, me: { score: 0, n: 0 }, started: Date.now(), code: encodeChallenge({ tier, venue, kind, seed: sd }), friend };
  lastRank = 0;
  open = false;
  persist();
  refreshDot();
  return true;
}

/** Retirarse: se pierde la inscripción. */
export function quitRun() {
  st.run = undefined;
  persist();
  hideBoard();
  refreshDot();
}

/** Punto del botón del puerto: torneo a medias. */
export function refreshDot() {
  document.getElementById('hbTourneyDot')?.classList.toggle('hidden', !st.run);
}

/* ------------------------------------------------------------------ dónde se está jugando */

const $ = (id: string) => document.getElementById(id);
const shown = (id: string) => {
  const e = $(id);
  return !!e && !e.classList.contains('hidden');
};
/** Sitio donde se está pescando ahora mismo (null en el puerto, menús, mapas o pestaña oculta). */
export function venueNow(): Venue | null {
  if (document.hidden || shown('home') || shown('feat') || shown('start') || shown('setup') || shown('loadScreen')) return null;
  if (shown('boatScreen')) return 'barco';
  if (shown('hud') && !document.body.classList.contains('scene-covered') && !shown('menu')) return 'costa';
  return null;
}
const busy = () => document.body.classList.contains('fighting') || shown('catchCard') || document.body.classList.contains('boat-card');

/* ------------------------------------------------------------------ vigía */

let timer = 0;
const seen = new WeakSet<object>();
let lastTick = 0;
let lastSaved = 0;
let lastRank = 0;
let lastLine = 0;
let lastFlush = 0;

/** Arranca los torneos (una sola vez): vigía de capturas y marcador. */
export function startTourney(save: SaveData, everyMs = 500) {
  if (timer) return;
  saveRef = save;
  load();
  weekLocal();
  for (const c of save.catches) seen.add(c);
  lastTick = performance.now();
  refreshDot();
  timer = window.setInterval(() => tick(save), everyMs);
  watchInvite();
  // Al arrancar, si quedó una marca por subir (sin red la otra vez), se intenta.
  setTimeout(() => void flushWeek(), 8000);
  if (import.meta.env.DEV || location.search.includes('debug')) (window as unknown as { tourney: unknown }).tourney = { state: () => st, startRun, quitRun, finish: () => finishRun(), setPlayed: (s: number) => st.run && (st.run.played = s) };
}

function tick(save: SaveData) {
  const now = performance.now();
  const dt = Math.min(2, (now - lastTick) / 1000);
  lastTick = now;
  // Capturas nuevas (las más recientes van al final).
  const list = save.catches;
  const fresh: Catch[] = [];
  for (let i = list.length - 1; i >= 0 && fresh.length < 20; i--) {
    const c = list[i];
    if (seen.has(c)) break;
    seen.add(c);
    fresh.unshift(c);
  }
  for (const c of fresh) onCatch(c, save);

  const v = venueNow();
  const r = st.run;
  if (r) {
    const D = TIERS[r.tier].durS;
    if (v === r.venue && r.played < D) {
      const before = r.played;
      r.played = Math.min(D, r.played + dt);
      radio(r, before);
      if (now - lastSaved > 5000) {
        lastSaved = now;
        persist();
      }
    }
    if (r.played >= D && v === r.venue && !busy()) finishRun();
  }
  paintBoard(v);
  if (now - lastFlush > 60000) {
    lastFlush = now;
    void flushWeek();
  }
}

function onCatch(c: Catch, save: SaveData) {
  const t = new Date(c.time as unknown as string).getTime();
  const at = Number.isFinite(t) ? t : Date.now();
  // Semanal: tela de la jibionera montada (solo importa en costa).
  const wk = weeklyTourney(isoWeek(at));
  let cloth: string | null = null;
  try {
    cloth = getJig(save.tackle.jigId)?.colors[save.tackle.colorIdx]?.cloth ?? null;
  } catch {
    cloth = null;
  }
  const w = weekLocal();
  if (w.key === wk.week.key && accepts(wk.rule, wk.venue, c, cloth)) {
    w.score = addScore(wk.rule.kind, w.score, c.weightG);
    w.n++;
    persist();
    toast(tx(`Torneo semanal: ${fmtScore(wk.rule.kind, w.score, isEn)}`, `Weekly tourney: ${fmtScore(wk.rule.kind, w.score, isEn)}`));
    void flushWeek();
  }
  // Contra bots: cuenta si es del sitio del torneo (y sin basura ni nasa).
  const r = st.run;
  if (r && !c.trash && c.weightG > 0 && venueOf(c) === r.venue && (r.kind !== 'biggest' || accepts({ kind: 'biggest' }, 'libre', c))) {
    r.me = { score: addScore(r.kind, r.me.score, c.weightG), n: r.me.n + 1 };
    persist();
    bump();
  }
}

/** Radio de los rivales: cuando uno saca algo o te adelanta (como mucho una frase cada 10 s). */
function radio(r: BotRun, before: number) {
  const rows = runStandings(r);
  const rank = myRank(rows);
  const now = performance.now();
  if (lastRank && rank !== lastRank && now - lastLine > 4000) {
    const passer = rank > lastRank ? rows[rank - 2] : rows[rank];
    const b = bots.find((x) => x.def.name === passer?.name);
    if (b) {
      say(T(botLine(rank > lastRank ? 'overtake' : 'passed', b.def, Math.random())), rank > lastRank ? 'bad' : 'good');
      lastLine = now;
    }
  } else if (now - lastLine > 10000) {
    const hit = bots.find((b) => b.catches.some((c) => c.t > before && c.t <= r.played));
    if (hit) {
      say(T(botLine('catch', hit.def, Math.random())));
      lastLine = now;
    }
  }
  lastRank = rank;
}

/* ------------------------------------------------------------------ marcador en pantalla */

let board: HTMLElement | null = null;
let open = false;
let lineT = 0;

function ensureBoard(): HTMLElement {
  if (board?.isConnected) return board;
  board = document.createElement('div');
  board.id = 'tnBoard';
  board.className = 'tn-board hidden';
  board.setAttribute('role', 'button');
  board.innerHTML = '<div class="tn-bh"></div><ol class="tn-bl"></ol><p class="tn-line"></p>';
  board.addEventListener('click', () => {
    open = !open;
    paintBoard(venueNow());
  });
  document.body.appendChild(board);
  return board;
}
function hideBoard() {
  board?.classList.add('hidden');
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function paintBoard(v: Venue | null) {
  const r = st.run;
  if (!r || v !== r.venue) return hideBoard();
  const el = ensureBoard();
  el.classList.remove('hidden');
  el.classList.toggle('open', open);
  el.classList.toggle('boat', v === 'barco');
  const rows = runStandings(r);
  const rank = myRank(rows);
  const left = Math.max(0, TIERS[r.tier].durS - r.played);
  (el.querySelector('.tn-bh') as HTMLElement).innerHTML = `<b>${rank}.º</b><span>/${rows.length}</span><i class="${left < 30 ? 'hot' : ''}">${left > 0 ? mmss(left) : tx('¡Final!', 'Final!')}</i>`;
  const show = open ? rows : rows.slice(0, 3).concat(rank > 3 ? [rows[rank - 1]] : []);
  (el.querySelector('.tn-bl') as HTMLElement).innerHTML = show
    .map((x) => `<li class="${x.me ? 'me' : ''}"><em>${rows.indexOf(x) + 1}</em><span>${esc(x.name)}</span><b>${fmtScore(r.kind, x.score, isEn)}</b></li>`)
    .join('');
}

function bump() {
  board?.classList.remove('bump');
  void board?.offsetWidth;
  board?.classList.add('bump');
}

/** Frase de la radio bajo el marcador. */
function say(text: string, kind: '' | 'good' | 'bad' = '') {
  const el = ensureBoard().querySelector('.tn-line') as HTMLElement;
  el.textContent = text;
  el.className = `tn-line show ${kind}`;
  clearTimeout(lineT);
  lineT = window.setTimeout(() => el.classList.remove('show'), 4200);
}

let toastT = 0;
function toast(text: string) {
  let el = document.getElementById('tnToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'tnToast';
    el.className = 'tn-toast';
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = window.setTimeout(() => el!.classList.remove('show'), 2600);
}

/* ------------------------------------------------------------------ final y podio */

/** Cobra a través del juego (aviso y monedas); si no hay juego, directo a la partida. */
export function payOut(n: number, why: string) {
  if (n <= 0) return;
  const d = { n, why, done: false };
  window.dispatchEvent(new CustomEvent('egi-earn', { detail: d }));
  if (!d.done && saveRef) {
    saveRef.doblones += n;
    writeSave(saveRef);
  }
}

export function finishRun() {
  const r = st.run;
  if (!r) return;
  const rows = runStandings(r, TIERS[r.tier].durS);
  const rank = myRank(rows);
  const prize = botPrize(r.tier, rank);
  const rival = rows.find((x) => !x.me)?.name;
  st.last = { tier: r.tier, venue: r.venue, kind: r.kind, rank, total: rows.length, prize, top: rows.slice(0, 3).map((x) => ({ name: x.name, score: x.score, me: x.me })), at: Date.now(), code: r.code, rival };
  st.run = undefined;
  persist();
  hideBoard();
  refreshDot();
  showPodium(r, rows, rank, prize);
  // Reto entre amigos: con sesión, la marca se guarda por código (sin sesión o sin red no pasa nada).
  if (r.code && r.me.score > 0) void submitChallenge(r.code, r.me.score, r.me.n, rank);
  // Se cobra ya (aunque se cierre el juego con el podio delante).
  if (prize) payOut(prize, tx(`${rank}.º en el torneo`, `${rank}${['st', 'nd', 'rd'][rank - 1] ?? 'th'} in the tourney`));
}

function showPodium(r: BotRun, rows: Standing[], rank: number, prize: number) {
  document.getElementById('tnPodium')?.remove();
  const el = document.createElement('div');
  el.id = 'tnPodium';
  el.className = 'tn-podium';
  const step = (i: number) => {
    const x = rows[i];
    if (!x) return '<div class="tn-step empty"></div>';
    return `<div class="tn-step s${i + 1} ${x.me ? 'me' : ''}"><span class="tn-av" style="--c:${x.c}">${esc(x.name.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '').charAt(0).toUpperCase())}</span><b>${esc(x.name)}</b><small>${fmtScore(r.kind, x.score, isEn)}</small><i>${i + 1}</i></div>`;
  };
  const q = T(podiumQuip(rank, rows.length, Math.random()));
  const rest = rows.slice(3).map((x, i) => `<li class="${x.me ? 'me' : ''}"><em>${i + 4}</em><span>${esc(x.name)}</span><b>${fmtScore(r.kind, x.score, isEn)}</b></li>`).join('');
  const cap = tx(GAME.mentorName, GAME.mentorName.replace('Capitán', 'Captain'));
  el.innerHTML = `<div class="tn-pod">
    <small class="tn-kick">${T(TIERS[r.tier].name)} · ${ruleName(r.kind)}</small>
    <h2>${tx('¡Fin del torneo!', 'Tournament over!')}</h2>
    <div class="tn-steps">${step(1)}${step(0)}${step(2)}</div>
    <p class="tn-you">${tx('Tu puesto', 'Your place')}: <b>${rank}.º</b> ${tx('de', 'of')} ${rows.length}</p>
    <p class="tn-prize ${prize ? '' : 'none'}">${prize ? `${COIN}<b>+${prize.toLocaleString()}</b> ${tx('doblones', 'doubloons')}` : tx('Sin premio esta vez', 'No prize this time')}</p>
    <div class="tn-cap"><span class="tn-capface">${CAPTAIN}</span><p><small>${cap}</small>${q}</p></div>
    ${rest ? `<ol class="tn-rest">${rest}</ol>` : ''}
    <div class="tn-pbtns"><button class="tn-btn alt" id="tnPodInv">${tx('Retar a un amigo', 'Challenge a friend')}</button><button class="tn-btn" id="tnPodOk">${prize ? tx('¡Al cofre!', 'Into the chest!') : tx('¡Arrr! La próxima', 'Arrr! Next time')}</button></div>
  </div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  if (rank === 1) {
    fx.banner({ title: tx('¡CAMPEÓN!', 'CHAMPION!'), kicker: T(TIERS[r.tier].name), kind: 'gold', rays: true, size: 'l', ms: 2400, y: 18 });
    setTimeout(() => fx.burst(innerWidth / 2, innerHeight * 0.35, 'confetti', 30, 220), 300);
  } else if (rank <= 3) {
    setTimeout(() => fx.burst(innerWidth / 2, innerHeight * 0.35, 'star', 18, 160), 300);
  } else if (rank === rows.length) fx.shake(1);
  el.querySelector('#tnPodInv')!.addEventListener('click', () => {
    const l = st.last;
    if (l?.code) void inviteChallenge(l).catch(() => undefined);
  });
  el.querySelector('#tnPodOk')!.addEventListener('click', () => {
    el.classList.remove('in');
    setTimeout(() => el.remove(), 250);
  });
}

export function ruleName(kind: RuleKind, cloth?: string): string {
  switch (kind) {
    case 'biggest':
      return tx('El calamar más grande', 'Biggest squid');
    case 'weight':
      return tx('Más kilos', 'Most weight');
    case 'count':
      return tx('Más capturas', 'Most catches');
    case 'jig':
      return cloth === 'rosa' ? tx('Más capturas con jibionera rosa', 'Most catches on a pink jig') : tx('Más capturas con jibionera naranja', 'Most catches on an orange jig');
  }
}
