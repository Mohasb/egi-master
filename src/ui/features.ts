/**
 * Pantallas del puerto a pantalla entera (#feat): Tripulación, Torneos, Retos, Arcade, Mi zona,
 * Perfil y Buzón. Cabecera común (volver, título, doblones) y el cuerpo de cada una.
 */
import '../styles/features.css';
import { tx, LOCALE } from '../i18n';
import { GAME } from '../config/game';
import { CAPTAIN, COIN, ICON } from './icons';
import type { SaveData } from '../save';
import { SPECIES } from '../data/species';
import * as D from '../data/features';
// Retos del día, Logros y Personalizar.
import { startTracker } from '../features/tracker';
// Torneos: semanal online y contra bots (src/tourney).
import { startTourney } from '../tourney/run';
import { bindTourney, tourneyHtml, TOURNEY_TABS } from '../tourney/view';
import { achievementsHtml, bindDaily, bindProfile, customizeHtml, dailyHtml, featTitle, lookBust } from '../features/view';
// Buzón: cartas del Capitán y regalo de bienvenida.
import { MAIL, bindMail, giftClaimed, mailHtml } from '../features/mail';
// Mi zona: tiempo real de la costa del jugador.
import { mountZone } from '../zone/view';
// Arcade: minijuegos.
import { openArcadeGame, bestScore, PLAYABLE, type ArcadeId } from '../arcade';
// Tripulación: clanes, amigos, ranking y chat (Supabase).
import { mountCrew, type CrewSub } from '../crew/view';
import { initCrewLive } from '../crew/live';

export type FeatId = 'crew' | 'tourney' | 'daily' | 'arcade' | 'zone' | 'profile' | 'mail';
type MenuTab = 'caja' | 'tienda' | 'opciones' | 'cuaderno';

export interface FeatOptions {
  save: SaveData;
  /** Reputación, título y doblones del juego (null hasta que arranca). */
  stats: () => { rep: number; title: string; coins: number } | null;
  openMenu: (tab: MenuTab) => void;
}

const t = (p: D.Bi) => tx(p[0], p[1]);
const MAIL_KEY = 'egging-game.mail.seen';
const captainName = () => tx(GAME.mentorName, GAME.mentorName.replace('Capitán', 'Captain'));

/** El capitán explica qué será la pantalla. */
const capSay = (html: string) => `<div class="ft-cap"><div class="ft-capface">${CAPTAIN}</div><div class="ft-say"><b>${captainName()}</b><p>${html}</p></div></div>`;
const bar = (p: number) => `<span class="ft-bar"><i style="width:${Math.round(Math.min(1, p) * 100)}%"></i></span>`;

const pad = (n: number) => String(n).padStart(2, '0');
function countdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const hms = `${pad(Math.floor((s % 86400) / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  return d ? `${d}${tx('d', 'd')} ${hms}` : hms;
}

/** Pescador del perfil (dibujo sencillo con gorra, chaleco y ropa de colores). */
export function anglerSvg(cap = '#d8573f', vest = '#f2b33d', shirt = '#2c6fbb') {
  return `<svg viewBox="0 0 80 80" aria-hidden="true">
    <path d="M14 80c0-16 11-26 26-26s26 10 26 26z" fill="${shirt}" stroke="#05070d" stroke-width="2.5"/>
    <path d="M24 58c4-3 9-4 16-4s12 1 16 4l-3 22H27z" fill="${vest}" stroke="#05070d" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M40 55v25M33 64h-6M53 64h-6" stroke="#05070d" stroke-width="2"/>
    <circle cx="40" cy="36" r="15" fill="#e7b58f" stroke="#05070d" stroke-width="2.5"/>
    <path d="M25 33c0-10 6-16 15-16s15 6 15 16z" fill="${cap}" stroke="#05070d" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M52 31c6 0 10 1 12 3-4 2-9 2-14 1z" fill="${cap}" stroke="#05070d" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="35" cy="38" r="1.8" fill="#05070d"/><circle cx="45" cy="38" r="1.8" fill="#05070d"/>
    <path d="M35 44c3 2 7 2 10 0" stroke="#05070d" stroke-width="2" fill="none" stroke-linecap="round"/>
  </svg>`;
}

/** Ilustraciones de los minijuegos. */
function miniArt(id: D.MiniGame['id']) {
  const sea = `<defs><linearGradient id="mg-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a8bb0"/><stop offset="1" stop-color="#0c3550"/></linearGradient></defs><rect width="120" height="70" fill="url(#mg-${id})"/>`;
  const squid = (x: number, y: number, r = 0, s = 1, c = '#f0b0a0') =>
    `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})"><path d="M-14 0c0-6 6-9 14-9 6 0 10 4 14 9-4 5-8 9-14 9-8 0-14-3-14-9z" fill="${c}" stroke="#05070d" stroke-width="2"/><path d="M14 0l12-5M14 0l13 0M14 0l12 5" stroke="#05070d" stroke-width="2" stroke-linecap="round"/><circle cx="6" cy="-2" r="2" fill="#05070d"/></g>`;
  const body: Record<D.MiniGame['id'], string> = {
    ink: `${squid(88, 40, 180)}<path d="M20 22c8-10 22-6 24 4 10-2 14 10 6 16 6 8-4 18-14 12-6 8-20 4-20-6-10-2-10-16 4-26z" fill="#0b0f18" stroke="#05070d" stroke-width="2"/><circle cx="58" cy="20" r="3.5" fill="#0b0f18"/><circle cx="62" cy="54" r="2.6" fill="#0b0f18"/><circle cx="50" cy="12" r="2" fill="#0b0f18"/><path d="M30 34l3 3M38 30l-2 4" stroke="#55606e" stroke-width="2" stroke-linecap="round"/>`,
    runner: `<path d="M0 62h120v8H0z" fill="#c9a46a"/><path d="M8 62l8-16 10 6 6 10z" fill="#6b6f76" stroke="#05070d" stroke-width="2" stroke-linejoin="round"/><path d="M86 62l7-22 8 8 9 14z" fill="#7a7f86" stroke="#05070d" stroke-width="2" stroke-linejoin="round"/><path d="M58 62c-2-10 4-16 0-26M64 62c2-8-2-14 2-22M52 62c0-6-4-10-2-16" stroke="#3fa35a" stroke-width="3" fill="none" stroke-linecap="round"/>${squid(36, 28, 0, 0.9)}<path d="M8 28h10M4 34h12M10 22h6" stroke="#bfe8f5" stroke-width="2" stroke-linecap="round"/>`,
    reflex: `<circle cx="60" cy="35" r="24" fill="#f4ecd2" stroke="#05070d" stroke-width="2.5"/><circle cx="60" cy="35" r="15" fill="#e86a5a" stroke="#05070d" stroke-width="2"/><circle cx="60" cy="35" r="6" fill="#f4ecd2" stroke="#05070d" stroke-width="2"/><path d="M60 35L60 14" stroke="#05070d" stroke-width="3" stroke-linecap="round"/><path d="M60 11a24 24 0 0 1 22 14" stroke="#f2b33d" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M14 20l10 10M106 20l-10 10M14 50l10-10M106 50l-10-10" stroke="#ffe08a" stroke-width="3" stroke-linecap="round"/>`,
    clean: `<path d="M0 60c20-6 40 2 60-2s40-6 60 0v12H0z" fill="#c9a46a"/><g transform="rotate(-25 34 42)"><rect x="26" y="30" width="14" height="26" rx="4" fill="#7fc8a9" stroke="#05070d" stroke-width="2" opacity="0.95"/><rect x="30" y="24" width="6" height="8" fill="#7fc8a9" stroke="#05070d" stroke-width="2"/></g><rect x="66" y="44" width="16" height="14" rx="2" fill="#d4d8dc" stroke="#05070d" stroke-width="2"/><path d="M66 49h16" stroke="#e86a5a" stroke-width="3"/><path d="M90 20l6 30M86 34h14" stroke="#e8eef2" stroke-width="1.2" opacity="0.8"/><path d="M92 16v8" stroke="#05070d" stroke-width="2"/><path d="M88 20q4 8 8 0" stroke="#e8eef2" stroke-width="2" fill="none"/>`,
  };
  return `<svg viewBox="0 0 120 70" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${sea}${body[id]}</svg>`;
}

export class Features {
  private el: HTMLElement;
  private cur: FeatId = 'crew';
  private sub = '';
  private tick = 0;

  constructor(private o: FeatOptions) {
    this.el = document.getElementById('feat')!;
    document.querySelectorAll<HTMLElement>('[data-feat]').forEach((b) =>
      b.addEventListener('click', () => this.open(b.dataset.feat as FeatId)),
    );
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen) this.close();
    });
    this.refreshMailDot();
    startTracker(o.save);
    initCrewLive(o.save);
    startTourney(o.save);
  }

  get isOpen() {
    return !this.el.classList.contains('hidden');
  }

  open(id: FeatId, sub?: string) {
    this.cur = id;
    const def = this.def(id);
    this.sub = sub ?? def.tabs?.[0][0] ?? '';
    const coins = this.o.stats()?.coins ?? this.o.save.doblones;
    this.el.className = `screen ft-${id}`;
    this.el.innerHTML = `
      <header class="ft-head">
        <button class="round-back" id="ftBack" aria-label="${tx('Volver', 'Back')}">${ICON.arrow}</button>
        <div class="ft-title"><span class="ft-hic">${def.icon}</span><h1>${def.title}</h1></div>
        <span class="ft-coins">${COIN}<b>${coins.toLocaleString(LOCALE)}</b></span>
      </header>
      ${def.tabs ? `<nav class="ft-tabs">${def.tabs.map(([k, l, ic]) => `<button data-sub="${k}" class="${k === this.sub ? 'on' : ''}"><span class="ft-tic">${ic}</span><span>${l}</span></button>`).join('')}</nav>` : ''}
      <div class="ft-body" id="ftBody"></div>`;
    this.el.querySelector('#ftBack')!.addEventListener('click', () => this.close());
    this.el.querySelectorAll<HTMLButtonElement>('[data-sub]').forEach((b) =>
      b.addEventListener('click', () => {
        if (b.dataset.sub === this.sub) return;
        this.sub = b.dataset.sub!;
        this.el.querySelectorAll('[data-sub]').forEach((x) => x.classList.toggle('on', x === b));
        this.renderBody();
      }),
    );
    this.renderBody();
    this.el.classList.remove('hidden');
    if (id === 'mail') {
      try {
        localStorage.setItem(MAIL_KEY, String(MAIL.length));
      } catch {
        /* sin almacenamiento */
      }
      this.refreshMailDot();
    }
    clearInterval(this.tick);
    this.tick = window.setInterval(() => this.updateTimers(), 1000);
    this.updateTimers();
  }

  close() {
    clearInterval(this.tick);
    this.el.classList.add('hidden');
    this.el.innerHTML = '';
  }

  private renderBody() {
    const body = this.el.querySelector('#ftBody') as HTMLElement;
    body.innerHTML = this.def(this.cur).body(this.sub);
    body.scrollTop = 0;
    body.querySelector('[data-go-log]')?.addEventListener('click', () => {
      this.close();
      this.o.openMenu('cuaderno');
    });
    body.querySelector('[data-account]')?.addEventListener('click', () => void import('../cloud/view').then((m) => m.openAccount()));
    const lb = body.querySelector<HTMLElement>('[data-lb]');
    if (lb) void import('../cloud/leaderboard').then((m) => m.mountLeaderboard(lb, this.o.save.catches));
    this.bindLive(body);
    this.updateTimers();
  }

  /** Retos y Perfil: botones de reclamar y colores del pescador (src/features/view.ts). */
  private bindLive(body: HTMLElement) {
    if (this.cur === 'tourney')
      return bindTourney(body, this.sub, {
        save: this.o.save,
        close: () => this.close(),
        rerender: () => {
          const y = body.scrollTop;
          this.renderBody();
          body.scrollTop = y;
        },
      });
    if (this.cur === 'mail')
      return bindMail(body, this.o.save, () => {
        this.renderBody();
        this.refreshMailDot();
      });
    if (this.cur !== 'daily' && this.cur !== 'profile') return;
    const ctx = {
      save: this.o.save,
      rerender: () => {
        const y = body.scrollTop;
        this.renderBody();
        body.scrollTop = y;
      },
    };
    if (this.cur === 'daily') bindDaily(body, ctx);
    else
      bindProfile(body, ctx, (l) => {
        const av = body.querySelector('.ft-meav');
        if (av) av.innerHTML = lookBust(l);
      });
  }

  private updateTimers() {
    const now = Date.now();
    this.el.querySelectorAll<HTMLElement>('[data-until]').forEach((e) => (e.textContent = countdown(Number(e.dataset.until) - now)));
  }

  private refreshMailDot() {
    let seen = 0;
    try {
      seen = Number(localStorage.getItem(MAIL_KEY) ?? 0);
    } catch {
      /* sin almacenamiento */
    }
    // Punto rojo: cartas sin leer o el regalo de bienvenida sin cobrar.
    document.getElementById('hbMailDot')?.classList.toggle('hidden', seen >= MAIL.length && giftClaimed(this.o.save));
  }

  private def(id: FeatId): { icon: string; title: string; tabs?: [string, string, string][]; body: (sub: string) => string } {
    switch (id) {
      case 'crew':
        return {
          icon: ICON.crew,
          title: tx('Tripulación', 'Crew'),
          tabs: [
            ['clan', tx('Clan', 'Clan'), ICON.flag],
            ['friends', tx('Amigos', 'Friends'), ICON.user],
            ['rank', tx('Ranking', 'Ranking'), ICON.globe],
            ['chat', 'Chat', ICON.chat],
          ],
          body: (s) => this.crew(s),
        };
      case 'tourney':
        return { icon: ICON.trophy, title: tx('Torneos', 'Tournaments'), tabs: TOURNEY_TABS(), body: (s) => tourneyHtml(s, this.o.save) };
      case 'daily':
        return { icon: ICON.target, title: tx('Retos del día', 'Daily challenges'), body: () => this.daily() };
      case 'arcade':
        return { icon: ICON.joystick, title: tx('Minijuegos', 'Minigames'), body: () => this.arcade() };
      case 'zone':
        return { icon: ICON.pin, title: tx('Mi zona', 'My area'), body: () => this.zone() };
      case 'profile':
        return { icon: ICON.user, title: tx('Perfil', 'Profile'), body: () => this.profile() };
      case 'mail':
        return { icon: ICON.mail, title: tx('Buzón', 'Mailbox'), body: () => this.mail() };
    }
  }

  /* ---------------------------------------------------------------- Tripulación */
  private crew(s: string) {
    // Tripulación real (src/crew): se monta en cuanto el HTML está en el cuerpo.
    queueMicrotask(() => {
      const root = this.el.querySelector<HTMLElement>('#cwRoot');
      if (root) mountCrew(root, s as CrewSub);
    });
    return '<div id="cwRoot"></div>';
  }

  /* ---------------------------------------------------------------- Retos */
  private daily() {
    const say = capSay(
      tx(
        'Cada día te dejo <b>tres encargos</b>. Cúmplelos y te pago en doblones. Si cobras los tres, abres el cofre del día; si lo abres siete días seguidos, el séptimo da premio gordo.',
        'Every day I leave you <b>three jobs</b>. Do them and I pay you in doubloons. Claim all three to open the daily chest; open it seven days in a row and the seventh pays big.',
      ),
    );
    return say + dailyHtml(this.o.save);
  }

  /* ---------------------------------------------------------------- Arcade */
  private arcade() {
    const say = capSay(
      tx(
        'En el <b>modo Arcade</b> el puerto se convierte en un salón de juegos: partidas cortas, récords y doblones para la caja. ¡A ver quién esquiva mi tinta!',
        'In <b>Arcade mode</b> the harbour turns into an amusement arcade: short rounds, high scores and doubloons for your box. Let\'s see who can dodge my ink!',
      ),
    );
    const games = D.MINIGAMES.filter((g) => (PLAYABLE as string[]).includes(g.id));
    const card = (g: D.MiniGame) => {
      const best = bestScore(g.id as ArcadeId);
      return `<div class="ft-game arc-live"><div class="ft-gart">${miniArt(g.id)}</div><div class="ft-gtxt"><b>${t(g.name)}</b><small>${t(g.desc)}</small><div class="ft-gfoot"><span>${tx('Récord', 'Best')}: ${best ? best.toLocaleString(LOCALE) : '—'}</span><button class="ft-btn sm amber" data-arcade="${g.id}">${tx('Jugar', 'Play')}</button></div></div></div>`;
    };
    queueMicrotask(() =>
      this.el.querySelectorAll<HTMLButtonElement>('[data-arcade]').forEach((b) =>
        b.addEventListener('click', () =>
          openArcadeGame(b.dataset.arcade as ArcadeId, {
            save: this.o.save,
            onClose: () => {
              const c = this.el.querySelector('.ft-coins b');
              if (c) c.textContent = this.o.save.doblones.toLocaleString(LOCALE);
              if (this.isOpen && this.cur === 'arcade') this.renderBody();
            },
          }),
        ),
      ),
    );
    return `${say}<div class="ft-games arc-games">${games.map(card).join('')}</div>`;
  }

  /* ---------------------------------------------------------------- Mi zona */
  private zone() {
    // Vista en src/zone: se monta en cuanto el HTML está en el cuerpo.
    queueMicrotask(() => {
      const root = this.el.querySelector<HTMLElement>('#znRoot');
      if (root) mountZone(root, this.el.querySelector<HTMLElement>('#ftBody > .ft-cap .ft-say p'));
    });
    return capSay('') + '<div class="zn" id="znRoot"></div>';
  }

  /* ---------------------------------------------------------------- Perfil */
  private profile() {
    const sv = this.o.save;
    const st = this.o.stats() ?? { rep: sv.reputation, title: '', coins: sv.doblones };
    const c = sv.catches.filter((x) => !x.trash);
    const best = c.reduce((a, b) => Math.max(a, b.weightG), 0);
    const species = new Set(c.map((x) => x.species)).size;
    const total = Object.keys(SPECIES).length;
    return `<div class="ft-col">
      <div class="ft-card ft-me">
        <div class="ft-meav">${lookBust(sv.look)}</div>
        <div class="ft-meid">
          <small>${tx('Pescador', 'Angler')}</small>
          <b>${st.title}</b>
          <div class="ft-merep"><span class="hb-ring ft-ring" style="--p:${st.rep / 100}"><b>${st.rep}</b></span><span><small>${tx('Reputación', 'Reputation')}</small>${bar(st.rep / 100)}</span></div>
        </div>
      </div>
      <div class="ft-stats4">
        <div>${COIN}<b>${st.coins.toLocaleString(LOCALE)}</b><small>${tx('doblones', 'doubloons')}</small></div>
        <div><b>${c.length}</b><small>${tx('capturas', 'catches')}</small></div>
        <div><b>${best ? `${best} g` : '—'}</b><small>${tx('mayor pieza', 'biggest')}</small></div>
        <div><b>${species}/${total}</b><small>${tx('especies', 'species')}</small></div>
        <div><b>${sv.cleaned}</b><small>${tx('basura sacada', 'rubbish removed')}</small></div>
      </div>
      <button class="ft-btn wide" data-go-log>${ICON.book}<span>${tx('Abrir el cuaderno', 'Open the logbook')}</span></button>
      </div><div class="ft-col">
      ${featTitle(ICON.shirt, tx('Personalizar', 'Customise'))}
      ${customizeHtml(sv)}

      ${featTitle(ICON.medal, tx('Logros', 'Achievements'))}
      ${achievementsHtml(sv)}

      ${featTitle(ICON.globe, tx('Clasificación', 'Leaderboard'))}
      <div class="ft-card lb" data-lb></div>

      ${featTitle(ICON.cloud, tx('Cuenta en la nube', 'Cloud account'))}
      <p class="ft-note left">${tx('Entra con <b>Google</b> o con tu email y tu partida se guardará en la nube: podrás seguir en otro móvil sin perder nada. La misma cuenta vale para <b>Pocopescas</b>.', 'Sign in with <b>Google</b> or your email and your game will be saved in the cloud: carry on from another phone without losing anything. The same account works in <b>Pocopescas</b>.')}</p>
      <button class="ft-btn amber wide" data-account>${ICON.cloud}<span>${tx('Tu cuenta', 'Your account')}</span></button>
      </div>`;
  }

  /* ---------------------------------------------------------------- Buzón */
  private mail() {
    const say = capSay(
      tx(
        'Aquí te dejo las <b>novedades del puerto</b>: regalos y lo nuevo de cada versión. Sin spam, palabra de pirata.',
        'This is where I leave you the <b>harbour news</b>: gifts and what\'s new in each version. No spam, pirate\'s honour.',
      ),
    );
    return say + mailHtml(this.o.save);
  }
}

export function initFeatures(o: FeatOptions) {
  return new Features(o);
}
