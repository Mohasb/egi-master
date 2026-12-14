/**
 * Pantallas de vista previa de lo que viene (Tripulación, Torneos, Retos, Arcade, Mi zona, Perfil,
 * Buzón). Se ven como pantallas del juego terminado, con contenido de ejemplo atenuado y el sello
 * «Próximamente». El perfil sí enseña datos reales (reputación, doblones, capturas).
 */
import '../styles/features.css';
import { tx, LOCALE } from '../i18n';
import { GAME } from '../config/game';
import { CAPTAIN, COIN, ICON, moonIcon } from './icons';
import type { SaveData } from '../save';
import { SPECIES } from '../data/species';
import * as D from '../data/features';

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
const coinN = (n: number) => `<span class="ft-coin">${COIN}<b>${n.toLocaleString(LOCALE)}</b></span>`;
const SOON_TXT = () => tx('Próximamente', 'Coming soon');

/** El capitán explica qué será la pantalla. */
const capSay = (html: string) => `<div class="ft-cap"><div class="ft-capface">${CAPTAIN}</div><div class="ft-say"><b>${captainName()}</b><p>${html}</p></div></div>`;
/** Contenido de ejemplo, atenuado y con el sello encima. */
const soon = (inner: string, cls = '') =>
  `<section class="ft-prev ${cls}"><span class="ft-stamp">${SOON_TXT()}<small>${tx('vista previa', 'preview')}</small></span><div class="ft-demo" aria-hidden="true" inert>${inner}</div></section>`;
const secTitle = (icon: string, label: string, badge = true) => `<h3 class="ft-h3"><span class="ft-h3ic">${icon}</span>${label}${badge ? `<em class="ft-badge">${SOON_TXT()}</em>` : ''}</h3>`;
const avatar = (name: string, c: string, dot?: string) => `<span class="ft-av" style="--c:${c}">${name.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '').slice(0, 1).toUpperCase()}${dot ? `<i class="ft-dot ${dot}"></i>` : ''}</span>`;
const flagSvg = (a: string, b: string, c = '#e8eef2') =>
  `<svg class="ft-flag" viewBox="0 0 40 30" aria-hidden="true"><path d="M3 2v27" stroke="#05070d" stroke-width="2.4" stroke-linecap="round"/><path d="M4 3h31l-5 7 5 7H4z" fill="${a}" stroke="#05070d" stroke-width="2" stroke-linejoin="round"/><path d="M4 8.5h28.5" stroke="${b}" stroke-width="3"/><circle cx="15" cy="10" r="3.4" fill="${c}" stroke="#05070d" stroke-width="1.4"/></svg>`;
const bar = (p: number) => `<span class="ft-bar"><i style="width:${Math.round(Math.min(1, p) * 100)}%"></i></span>`;

/** Luna: fase real (0 nueva, 0.5 llena) a partir de una luna nueva de referencia. */
const SYN = 29.530588853;
const REF_NEW = Date.UTC(2000, 0, 6, 18, 14);
const moonPhase = (ms: number) => ((((ms - REF_NEW) / 86400000) % SYN) + SYN) % SYN / SYN;
function nextFullMoon(from = Date.now()): number {
  const ph = moonPhase(from);
  const days = ((0.5 - ph + 1) % 1) * SYN;
  return from + (days < 0.3 ? days + SYN : days) * 86400000;
}
const moonName = (p: number) => {
  const i = Math.round(p * 8) % 8;
  return [tx('Luna nueva', 'New moon'), tx('Creciente', 'Waxing crescent'), tx('Cuarto creciente', 'First quarter'), tx('Gibosa creciente', 'Waxing gibbous'), tx('Luna llena', 'Full moon'), tx('Gibosa menguante', 'Waning gibbous'), tx('Cuarto menguante', 'Last quarter'), tx('Menguante', 'Waning crescent')][i];
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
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
    duel: `<path d="M10 66L46 14M110 66L74 14" stroke="#3a2a22" stroke-width="4" stroke-linecap="round"/><path d="M46 14q4 20 2 36M74 14q-4 20-2 36" stroke="#e8eef2" stroke-width="1.4" fill="none"/><circle cx="48" cy="52" r="3" fill="#5dff8a"/><circle cx="72" cy="52" r="3" fill="#ff5a5a"/><g transform="translate(60 38)"><circle r="13" fill="#f2b33d" stroke="#05070d" stroke-width="2.5"/><text y="5" text-anchor="middle" font-size="13" font-weight="900" fill="#2a1606" font-family="Nunito, system-ui, sans-serif">VS</text></g>`,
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
        localStorage.setItem(MAIL_KEY, String(D.MAIL.length));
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
    this.updateTimers();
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
    document.getElementById('hbMailDot')?.classList.toggle('hidden', seen >= D.MAIL.length);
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
        return { icon: ICON.trophy, title: tx('Torneos', 'Tournaments'), body: () => this.tourney() };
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
    const say = capSay(
      tx(
        'Pronto podrás formar <b>tripulación</b>: un clan con nombre, bandera y ranking. Saldrás de pesca con tus amigos o con gente de todo el mundo, desde costa o en barco, y competiréis en vivo con marcador y chat.',
        'Soon you will be able to form a <b>crew</b>: a clan with a name, a flag and a ranking. Go fishing with friends or people from all over the world, from the shore or by boat, and compete live with a scoreboard and chat.',
      ),
    );
    let inner = '';
    if (s === 'clan') {
      const c = D.CLAN;
      inner = `
        <div class="ft-card ft-clan">
          <div class="ft-clanflag">${flagSvg(c.flag.a, c.flag.b, c.flag.c)}</div>
          <div class="ft-clanid"><b>${c.name}</b><small>«${t(c.motto)}»</small>
            <div class="ft-chips"><span>${tx('Nivel', 'Level')} ${c.level}</span><span>${c.members}/${c.max} ${tx('miembros', 'members')}</span><span>#${c.rank} ${tx('mundial', 'world')}</span></div>
          </div>
        </div>
        <div class="ft-stats3"><div><b>${c.weekKg.toLocaleString(LOCALE)} kg</b><small>${tx('esta semana', 'this week')}</small></div><div><b>128</b><small>${tx('capturas', 'catches')}</small></div><div><b>3</b><small>${tx('torneos ganados', 'tourneys won')}</small></div></div>
        <div class="ft-card ft-together"><b>${tx('Salir juntos de pesca', 'Go fishing together')}</b>
          <div class="ft-2btn"><button class="ft-btn">${ICON.anchor}<span>${tx('Desde costa', 'From the shore')}</span></button><button class="ft-btn">${ICON.wave}<span>${tx('En barco', 'By boat')}</span></button></div>
        </div>
        <h4 class="ft-h4">${tx('Miembros', 'Members')}</h4>
        <div class="ft-list">${D.CREW.map((m) => `<div class="ft-row">${avatar(m.name, m.c, m.online ? 'on' : 'off')}<span class="ft-rt"><b>${m.name}</b><small>${t(m.role)}</small></span><span class="ft-rv">${m.kg.toLocaleString(LOCALE)} kg</span></div>`).join('')}</div>
        <div class="ft-2btn"><button class="ft-btn amber">${tx('Crear clan', 'Create clan')}</button><button class="ft-btn">${tx('Buscar clan', 'Find a clan')}</button></div>`;
    } else if (s === 'friends') {
      const lab: Record<D.Friend['state'], string> = { fishing: 'on', boat: 'on', online: 'on', off: 'off' };
      inner = `
        <div class="ft-search">${ICON.user}<span>${tx('Buscar por nombre o código', 'Search by name or code')}</span></div>
        <div class="ft-card ft-code"><small>${tx('Tu código de amigo', 'Your friend code')}</small><b>EGI-4F7K</b><button class="ft-btn">${tx('Compartir', 'Share')}</button></div>
        <h4 class="ft-h4">${tx('Amigos', 'Friends')} · 4</h4>
        <div class="ft-list">${D.FRIENDS.map((f) => `<div class="ft-row">${avatar(f.name, f.c, lab[f.state])}<span class="ft-rt"><b>${f.name}</b><small>${t(f.status)}</small></span>${f.state === 'off' ? '' : `<button class="ft-btn sm amber">${tx('Unirse', 'Join')}</button>`}</div>`).join('')}</div>
        <div class="ft-card ft-world">${ICON.globe}<span><b>${tx('Pescar con gente de todo el mundo', 'Fish with people worldwide')}</b><small>${tx('1.284 pescadores en línea ahora', '1,284 anglers online now')}</small></span><button class="ft-btn sm amber">${tx('Buscar', 'Find')}</button></div>`;
    } else if (s === 'rank') {
      inner = `
        <div class="ft-seg"><span class="on">${tx('Mundial', 'World')}</span><span>${tx('Mi país', 'My country')}</span><span>${tx('Amigos', 'Friends')}</span></div>
        <div class="ft-list ft-rank">${D.RANKING.map((r, i) => `<div class="ft-row ${r.me ? 'me' : ''}"><span class="ft-pos ${i < 3 ? `p${i + 1}` : ''}">${r.me ? 23 : i + 1}</span>${flagSvg(r.flag[0], r.flag[1])}<span class="ft-rt"><b>${r.name}</b><small>${r.cc}</small></span><span class="ft-rv">${r.kg.toLocaleString(LOCALE)} kg</span></div>`).join('')}</div>
        <p class="ft-note">${tx('Se reinicia cada lunes. Premio para los 10 primeros clanes.', 'Resets every Monday. Prize for the top 10 clans.')}</p>`;
    } else {
      inner = `
        <div class="ft-chat">${D.CHAT.map((m) => `<div class="ft-msg ${m.me ? 'me' : ''}">${m.me ? '' : avatar(m.who, m.c)}<div class="ft-bub"><b style="color:${m.c}">${m.me ? tx('Tú', 'You') : m.who}</b><p>${t(m.t)}</p><small>${m.time}</small></div></div>`).join('')}</div>
        <div class="ft-input"><span>${tx('Escribe a tu tripulación...', 'Message your crew...')}</span><button class="ft-btn sm amber" aria-label="${tx('Enviar', 'Send')}">${ICON.send}</button></div>`;
    }
    return say + soon(inner);
  }

  /* ---------------------------------------------------------------- Torneos */
  private tourney() {
    const full = nextFullMoon();
    const fd = new Date(full);
    const day = (ms: number) => new Date(ms).toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric' });
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const cal = Array.from({ length: 7 }, (_, i) => {
      const ms = today.getTime() + i * 86400000;
      const d = new Date(ms);
      const isFull = Math.abs(ms + 43200000 - full) < 43200000;
      const ev = isFull ? 'full' : d.getDay() === 6 ? 'cup' : '';
      return `<div class="ft-day ${ev} ${i === 0 ? 'today' : ''}"><small>${d.toLocaleDateString(LOCALE, { weekday: 'short' })}</small><b>${d.getDate()}</b><span class="ft-moon">${moonIcon(moonPhase(ms + 43200000))}</span>${ev ? `<i>${ev === 'full' ? tx('Luna', 'Moon') : tx('Copa', 'Cup')}</i>` : ''}</div>`;
    }).join('');
    const icon: Record<D.Tourney['ic'], string> = { moon: ICON.clock, trophy: ICON.trophy, bolt: ICON.bolt, flag: ICON.flag };
    const say = capSay(
      tx(
        'Concursos con hora de salida y de llegada: el que más peso saque se lleva el botín en doblones. Con <b>material libre</b> pescas con tu caja; con <b>material igualado</b>, todos con la misma jibionera y solo cuenta la maña.',
        'Contests with a start and finish time: whoever lands the most weight takes the doubloons. With <b>free tackle</b> you use your own box; with <b>equal tackle</b> everyone gets the same jig and only skill counts.',
      ),
    );
    const inner = `
      <div class="ft-card ft-hero">
        <div class="ft-herobg">${moonIcon(0.5)}</div>
        <small class="ft-kick">${tx('Gran torneo', 'Big tourney')}</small>
        <b class="ft-herot">${tx('Torneo de Luna Llena', 'Full Moon Tourney')}</b>
        <span class="ft-herod">${cap(fd.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }))} · 21:00</span>
        <div class="ft-timer"><small>${tx('Empieza en', 'Starts in')}</small><b data-until="${full}">--:--:--</b></div>
        <div class="ft-chips"><span>${tx('Material igualado', 'Equal tackle')}</span><span>${tx('Nocturno', 'Night')}</span><span>187/256 ${tx('plazas', 'seats')}</span></div>
        <div class="ft-podium"><div class="p2"><i>2</i>${coinN(2500)}</div><div class="p1"><i>1</i>${coinN(5000)}</div><div class="p3"><i>3</i>${coinN(1000)}</div></div>
        <button class="ft-btn amber wide">${tx('Inscribirme', 'Sign up')} · ${tx('gratis', 'free')}</button>
      </div>
      <div class="ft-card ft-live"><div class="ft-liveh"><span class="ft-livedot"></span><b>${tx('EN VIVO', 'LIVE')}</b><span>${tx('Relámpago 15 min', '15-min Blitz')}</span><em>06:42</em></div>
        ${D.LIVE_BOARD.map((p, i) => `<div class="ft-row ${p.name === 'Tú' ? 'me' : ''}"><span class="ft-pos ${i < 3 ? `p${i + 1}` : ''}">${i + 1}</span>${avatar(p.name, p.c)}<span class="ft-rt"><b>${p.name === 'Tú' ? tx('Tú', 'You') : p.name}</b><small>${p.n} ${tx('piezas', 'catches')}</small></span><span class="ft-rv">${p.kg.toLocaleString(LOCALE, { minimumFractionDigits: 2 })} kg</span></div>`).join('')}
      </div>
      <h4 class="ft-h4">${ICON.calendar}${tx('Calendario', 'Calendar')}</h4>
      <div class="ft-cal">${cal}</div>
      <h4 class="ft-h4">${tx('Próximos torneos', 'Upcoming tourneys')}</h4>
      <div class="ft-list">${D.TOURNEYS.map((x) => `<div class="ft-row ft-tour"><span class="ft-tic2">${icon[x.ic]}</span><span class="ft-rt"><b>${t(x.name)}</b><small>${t(x.when)} · ${x.tackle === 'libre' ? tx('material libre', 'free tackle') : tx('material igualado', 'equal tackle')} · ${x.seats[0]}/${x.seats[1]}</small></span><span class="ft-rv">${coinN(x.prize)}</span></div>`).join('')}</div>
      <p class="ft-note">${tx('Próxima luna llena:', 'Next full moon:')} ${day(full)}</p>`;
    return say + soon(inner);
  }

  /* ---------------------------------------------------------------- Retos */
  private daily() {
    const mid = new Date();
    mid.setHours(24, 0, 0, 0);
    const say = capSay(
      tx(
        'Cada día te dejaré <b>tres encargos</b>. Cúmplelos y te pago en doblones. Si completas los tres, abres el cofre del día; si vienes muchos días seguidos, la racha da premio gordo.',
        'Every day I will leave you <b>three jobs</b>. Do them and I pay you in doubloons. Finish all three to open the daily chest; come back many days in a row and the streak pays big.',
      ),
    );
    const inner = `
      <div class="ft-renew">${ICON.clock}<span>${tx('Se renuevan en', 'New ones in')}</span><b data-until="${mid.getTime()}">--:--:--</b></div>
      <div class="ft-list">${D.DAILY.map((d) => `<div class="ft-card ft-task ${d.done >= d.goal ? 'done' : ''}"><span class="ft-tic2">${ICON.target}</span><span class="ft-rt"><b>${t(d.t)}</b>${bar(d.done / d.goal)}<small>${d.done}/${d.goal}</small></span><span class="ft-rv">${coinN(d.reward)}</span></div>`).join('')}</div>
      <div class="ft-card ft-chest"><span class="ft-chestic">${ICON.chest}</span><span class="ft-rt"><b>${tx('Cofre del día', 'Daily chest')}</b><small>${tx('Completa los 3 encargos', 'Finish all 3 jobs')}</small>${bar(1 / 3)}</span><span class="ft-rv">${coinN(300)}</span></div>
      <div class="ft-card ft-streak"><b>${tx('Racha', 'Streak')}: 4 ${tx('días', 'days')}</b><div class="ft-dots">${Array.from({ length: 7 }, (_, i) => `<i class="${i < 4 ? 'on' : ''} ${i === 6 ? 'big' : ''}">${i === 6 ? ICON.gift : i + 1}</i>`).join('')}</div></div>`;
    return say + soon(inner);
  }

  /* ---------------------------------------------------------------- Arcade */
  private arcade() {
    const say = capSay(
      tx(
        'En el <b>modo Arcade</b> el puerto se convierte en un salón de juegos: partidas cortas, récords y doblones para la caja. ¡A ver quién esquiva mi tinta!',
        'In <b>Arcade mode</b> the harbour turns into an amusement arcade: short rounds, high scores and doubloons for your box. Let\'s see who can dodge my ink!',
      ),
    );
    const inner = `<div class="ft-games">${D.MINIGAMES.map((g, i) => `<div class="ft-game ${i === 0 ? 'big' : ''}"><div class="ft-gart">${miniArt(g.id)}</div><div class="ft-gtxt"><b>${t(g.name)}</b><small>${t(g.desc)}</small><div class="ft-gfoot"><span>${tx('Récord', 'Best')}: —</span><button class="ft-btn sm amber">${tx('Jugar', 'Play')}</button></div></div></div>`).join('')}</div>`;
    return say + soon(inner);
  }

  /* ---------------------------------------------------------------- Mi zona */
  private zone() {
    const ph = moonPhase(Date.now());
    const say = capSay(
      tx(
        'Con <b>Mi zona</b> pescarás con el tiempo de verdad de tu costa: el viento, la luna y las mareas de hoy. Si en tu puerto sopla levante, aquí también. Así sabrás cuándo salir de verdad.',
        'With <b>My area</b> you will fish with the real weather on your coast: today\'s wind, moon and tides. If it\'s blowing easterly at your harbour, it will here too. You will know when to really go out.',
      ),
    );
    const hours = [
      ['15h', 0.25],
      ['18h', 0.45],
      ['20h', 0.85],
      ['22h', 1],
      ['00h', 0.7],
      ['03h', 0.4],
      ['06h', 0.6],
    ] as const;
    const inner = `
      <div class="ft-loc">${ICON.pin}<span class="ft-rt"><b>${tx('Tu costa', 'Your coast')}</b><small>${tx('Usa tu ubicación aproximada', 'Uses your approximate location')}</small></span><button class="ft-btn sm amber">${tx('Activar', 'Enable')}</button></div>
      <div class="ft-wx">
        <div class="ft-wxc"><span class="ft-wxic ft-arrow" style="--r:225deg">${ICON.arrow}</span><b>14 km/h</b><small>${tx('Viento NE', 'NE wind')}</small></div>
        <div class="ft-wxc"><span class="ft-wxic">${moonIcon(ph)}</span><b>${Math.round((0.5 - 0.5 * Math.cos(ph * Math.PI * 2)) * 100)} %</b><small>${moonName(ph)}</small></div>
        <div class="ft-wxc"><span class="ft-wxic">${ICON.wave}</span><b>0,4 m</b><small>${tx('Mar rizada', 'Slight sea')}</small></div>
        <div class="ft-wxc"><span class="ft-wxic ft-temp">17°</span><b>17 °C</b><small>${tx('Agua', 'Water')}</small></div>
      </div>
      <div class="ft-card ft-tide"><b>${tx('Mareas de hoy', "Today's tides")}</b>
        <svg viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden="true"><path d="M0 40 C25 40 30 10 55 10 S85 48 110 48 S140 12 165 12 S190 30 200 34 V60 H0z" fill="rgba(79,209,165,0.25)"/><path d="M0 40 C25 40 30 10 55 10 S85 48 110 48 S140 12 165 12 S190 30 200 34" stroke="#4fd1a5" stroke-width="2.5" fill="none"/><circle cx="128" cy="34" r="4.5" fill="#f2b33d" stroke="#05070d" stroke-width="2"/></svg>
        <div class="ft-tidel"><span>${tx('Pleamar', 'High')} 08:14</span><span>${tx('Bajamar', 'Low')} 14:32</span><span>${tx('Pleamar', 'High')} 20:47</span></div>
      </div>
      <div class="ft-card ft-index"><span class="ft-rt"><b>${tx('Índice calamar', 'Squid index')}</b><small>${tx('Mejor rato: 20:00 – 23:30', 'Best window: 20:00 – 23:30')}</small></span><span class="ft-stars">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= 4 ? 'on' : ''}"></i>`).join('')}</span></div>
      <div class="ft-hours">${hours.map(([h, v]) => `<div><i style="height:${Math.round(v * 100)}%"></i><small>${h}</small></div>`).join('')}</div>
      <div class="ft-card ft-switch"><span class="ft-rt"><b>${tx('Usar mi tiempo en la partida', 'Use my weather in the game')}</b><small>${tx('Datos meteorológicos: Open-Meteo', 'Weather data: Open-Meteo')}</small></span><span class="ft-sw"><i></i></span></div>`;
    return say + soon(inner);
  }

  /* ---------------------------------------------------------------- Perfil */
  private profile() {
    const sv = this.o.save;
    const st = this.o.stats() ?? { rep: sv.reputation, title: '', coins: sv.doblones };
    const c = sv.catches.filter((x) => !x.trash);
    const best = c.reduce((a, b) => Math.max(a, b.weightG), 0);
    const species = new Set(c.map((x) => x.species)).size;
    const total = Object.keys(SPECIES).length;
    const sw = (cols: string[], on = 0) => `<span class="ft-sws">${cols.map((x, i) => `<i class="${i === on ? 'on' : ''}" style="--c:${x}"></i>`).join('')}</span>`;
    return `<div class="ft-col">
      <div class="ft-card ft-me">
        <div class="ft-meav">${anglerSvg()}</div>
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
      ${secTitle(ICON.shirt, tx('Personalizar', 'Customise'))}
      ${soon(
        `<div class="ft-custom"><div class="ft-cav">${anglerSvg('#2c6fbb', '#e86a5a', '#3a2a22')}</div><div class="ft-copts">
          <div class="ft-copt"><span>${tx('Gorra', 'Cap')}</span>${sw(['#d8573f', '#2c6fbb', '#1f1d24', '#4fb38a'], 1)}</div>
          <div class="ft-copt"><span>${tx('Chaleco', 'Vest')}</span>${sw(['#f2b33d', '#e86a5a', '#4fb38a', '#e8eef2'], 1)}</div>
          <div class="ft-copt"><span>${tx('Ropa', 'Clothes')}</span>${sw(['#2c6fbb', '#3a2a22', '#5a6470', '#7a3b6b'], 1)}</div>
          <div class="ft-copt"><span>${tx('Caña', 'Rod')}</span>${sw(['#1f1d24', '#c0392b', '#2c6fbb', '#d9c27a'])}</div>
          <div class="ft-copt"><span>Starlite</span>${sw(['#5dff8a', '#ffe45c', '#ff5a5a', '#5ab8ff'])}</div>
        </div></div>`,
        'sm',
      )}

      ${secTitle(ICON.medal, tx('Logros', 'Achievements'))}
      ${soon(`<div class="ft-medals">${D.ACHIEVEMENTS.map((a, i) => `<div class="ft-medal ${i < 2 ? 'got' : ''}"><span>${ICON.medal}</span><b>${t(a.t)}</b><small>${t(a.d)}</small></div>`).join('')}</div>`, 'sm')}

      ${secTitle(ICON.globe, tx('Ranking mundial', 'World ranking'))}
      ${soon(`<div class="ft-card ft-wr"><span class="ft-pos big">#12.408</span><span class="ft-rt"><b>${tx('Top 38 % del mundo', 'Top 38% worldwide')}</b><small>${tx('Por peso total de la temporada', 'By total weight this season')}</small></span></div>`, 'sm')}

      ${secTitle(ICON.cloud, tx('Cuenta en la nube', 'Cloud account'))}
      <p class="ft-note left">${tx('Ahora tu partida se guarda <b>solo en este dispositivo</b>. Con una cuenta podrás seguir en otro móvil sin perder nada.', 'Right now your game is saved <b>only on this device</b>. With an account you will be able to carry on from another phone without losing anything.')}</p>
      ${soon(`<div class="ft-login"><button class="ft-btn">Google</button><button class="ft-btn">Apple</button><button class="ft-btn">${tx('Correo', 'Email')}</button></div>`, 'sm')}
      </div>`;
  }

  /* ---------------------------------------------------------------- Buzón */
  private mail() {
    const ic: Record<D.MailItem['ic'], string> = { gift: ICON.gift, crew: ICON.crew, trophy: ICON.trophy, anchor: ICON.anchor };
    const say = capSay(
      tx(
        'Aquí te llegarán las <b>novedades del puerto</b>: regalos, torneos que empiezan y lo nuevo de cada versión. Sin spam, palabra de pirata.',
        'This is where <b>harbour news</b> will arrive: gifts, tourneys starting and what\'s new in each version. No spam, pirate\'s honour.',
      ),
    );
    const inner = `<div class="ft-list">${D.MAIL.map((m) => `<div class="ft-card ft-mail ${m.gift ? 'gift' : ''}"><span class="ft-tic2">${ic[m.ic]}</span><span class="ft-rt"><b>${t(m.t)}</b><small>${t(m.p)}</small></span><span class="ft-mside"><small>${m.date}</small>${m.gift ? `<button class="ft-btn sm amber">${coinN(m.gift)}</button>` : ''}</span></div>`).join('')}</div>`;
    return say + soon(inner);
  }
}

export function initFeatures(o: FeatOptions) {
  return new Features(o);
}
