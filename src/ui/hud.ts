import { GAME } from '../config/game';
import { tx, LOCALE } from '../i18n';
import { ICON, CAPTAIN, COIN, moonIcon } from './icons';
import { hideQuip } from './fx/epic';
import '../styles/play.css';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Acceso a los elementos del HUD. */
export class Hud {
  readonly root = $('hud');
  readonly reel = $('reel');
  readonly visor = $('visor');
  readonly visorCanvas = $<HTMLCanvasElement>('visorCanvas');
  readonly btnBreak = $<HTMLButtonElement>('btnBreak');
  readonly scene = $<HTMLCanvasElement>('scene');
  readonly btnJerk = $<HTMLButtonElement>('btnJerk');
  readonly btnMenu = $<HTMLButtonElement>('btnMenu');
  readonly btnCam = $<HTMLButtonElement>('btnCam');
  readonly btnTime = $<HTMLButtonElement>('btnTime');
  readonly btnReelAll = $<HTMLButtonElement>('btnReelAll');
  readonly btnSpot = $<HTMLButtonElement>('btnSpot');
  readonly btnSide = $<HTMLButtonElement>('btnSide');
  private timePop = $('timePop');
  onSkipHour: (() => void) | null = null;
  private moonKey = -1;
  readonly btnPulso = $<HTMLButtonElement>('btnPulso');
  readonly btnSalabre = $<HTMLButtonElement>('btnSalabre');
  private status = $('status');
  private toasts = $('toasts');
  private tension = $('tension');
  private tensionFill = $('tensionFill');
  private bite = $('biteFlash');
  private mentorBox = $('mentor');
  private mentorText = $('mentorText');
  private mentorNext = $<HTMLButtonElement>('mentorNext');
  private mentorSkip = $<HTMLButtonElement>('mentorSkip');
  private mentorCb: (() => void) | null = null;
  onSkipTutorial: (() => void) | null = null;
  private lastStatus = '';

  constructor() {
    $('mentorName').textContent = tx(GAME.mentorName, GAME.mentorName.replace('Capitán', 'Captain'));
    $('mentorAvatar').innerHTML = CAPTAIN;
    this.btnMenu.innerHTML = ICON.menu;
    $('windArrow').innerHTML = ICON.arrow;
    $('coinIcon').innerHTML = COIN;
    this.btnCam.innerHTML = ICON.camera;
    this.btnTime.innerHTML = ICON.clock + '<span class="badge-plus">+1h</span>';
    // Pasar el tiempo: primero explica qué hace, luego confirma.
    this.btnTime.addEventListener('click', () => this.timePop.classList.toggle('hidden'));
    $('timeCancel').addEventListener('click', () => this.timePop.classList.add('hidden'));
    $('timeOk').addEventListener('click', () => {
      this.timePop.classList.add('hidden');
      this.onSkipHour?.();
    });
    this.visor.addEventListener('click', () => this.visor.classList.toggle('big'));
    // Los mensajes de estado van justo debajo del panel de arriba (nivel y doblones), sin pisarlo.
    const top = $('topbar');
    const place = () => document.body.style.setProperty('--top-b', `${Math.round(top.getBoundingClientRect().bottom)}px`);
    new ResizeObserver(place).observe(top);
    window.addEventListener('resize', place);
    this.mentorNext.addEventListener('click', () => {
      const cb = this.mentorCb;
      this.hideMentor();
      cb?.();
    });
    // Con una mano: tocar el bocadillo entero equivale a «Vale».
    this.mentorBox.addEventListener('click', (e) => {
      if (e.target === this.mentorSkip || e.target === this.mentorNext) return;
      if (this.mentorCb && !this.mentorNext.classList.contains('hidden')) this.mentorNext.click();
    });
    this.mentorSkip.addEventListener('click', () => {
      this.hideMentor();
      this.onSkipTutorial?.();
    });
  }

  show() {
    this.root.classList.remove('hidden');
  }

  hide() {
    this.root.classList.add('hidden');
    this.hideMentor();
  }

  setClock(d: Date) {
    $('clock').textContent = d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
    const h = d.getHours() + d.getMinutes() / 60;
    $('dayPhase').textContent =
      h < 6 || h >= 21.5 ? tx('Noche', 'Night') : h < 8 ? tx('Amanecer', 'Dawn') : h < 18 ? tx('Día', 'Day') : tx('Atardecer', 'Dusk');
  }

  /** windFrom: grados desde donde sopla; facing: hacia dónde mira el pescador. */
  setWind(name: string, kn: number, windFrom: number, facing: number) {
    // La flecha apunta hacia donde va el viento, relativo a la vista (arriba = mar adentro).
    const rel = (windFrom + 180 - facing + 360) % 360;
    $('windArrow').style.transform = `rotate(${rel}deg)`;
    $('windTxt').innerHTML = `<b>${Math.round(kn)}</b><i>kn</i><small>${name}</small>`;
  }

  setMoon(phase: number) {
    const key = Math.round(phase * 16);
    if (key === this.moonKey) return;
    this.moonKey = key;
    $('moon').innerHTML = moonIcon(phase);
  }

  private coinShown = -1;
  private coinTok = 0;
  setCoins(n: number) {
    if (n === this.coinShown) return;
    const from = this.coinShown;
    const up = from >= 0 && n > from;
    this.coinShown = n;
    // Al ganar, el número sube contando (solo cambia el texto de una etiqueta pequeña).
    const el = $('coinVal');
    const tok = ++this.coinTok;
    if (up) {
      const t0 = performance.now();
      const tick = (t: number) => {
        if (tok !== this.coinTok) return;
        const k = Math.min(1, (t - t0) / 700);
        el.textContent = Math.round(from + (n - from) * (1 - (1 - k) ** 3)).toLocaleString(LOCALE);
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } else el.textContent = n.toLocaleString(LOCALE);
    if (up) {
      const el = $('coins');
      el.classList.remove('gain');
      void el.offsetWidth;
      el.classList.add('gain');
    }
  }

  setReputation(value: number, title: string) {
    $('repFill').style.width = `${value}%`;
    $('repFill').style.background = `hsl(${Math.round(value * 1.3)}, 75%, 55%)`;
    $('repTitle').textContent = title;
    $('repVal').textContent = `${Math.round(value)}`;
  }

  setStatus(html: string) {
    if (html === this.lastStatus) return;
    this.lastStatus = html;
    this.status.innerHTML = html;
    this.status.classList.toggle('hidden', html === '');
  }

  toast(msg: string, kind: '' | 'good' | 'bad' | 'big' | 'warn' = '', ms = 2600) {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = msg;
    this.toasts.appendChild(el);
    while (this.toasts.children.length > 3) this.toasts.firstChild?.remove();
    setTimeout(() => el.remove(), ms);
  }

  /** Quita los avisos que haya (al empezar la pelea, para dejar la pantalla limpia). */
  clearToasts() {
    this.toasts.replaceChildren();
  }

  setTension(n: number | null) {
    this.tension.classList.toggle('hidden', n === null);
    if (n !== null) this.tensionFill.style.height = `${Math.min(100, n * 100)}%`;
  }

  /**
   * Botones para sacarlo. Con el Kraken solo vale el salabre («A pulso» se oculta).
   * recommend: en Grumete se resalta la opción aconsejada (salabre si pesa o si es el jefe).
   */
  setLanding(on: boolean, o: { boss?: boolean; recommend?: 'pulso' | 'salabre' | null } = {}) {
    this.btnPulso.classList.toggle('hidden', !on || !!o.boss);
    this.btnSalabre.classList.toggle('hidden', !on);
    this.btnPulso.classList.toggle('rec', on && o.recommend === 'pulso');
    this.btnSalabre.classList.toggle('rec', on && o.recommend === 'salabre');
  }

  private strikeEl = $('strikeHint');
  private strikeTxt = $('strikeTxt');
  private strikeRing = $('strikeRing');
  private strikeLast = { text: '' as string | null, ring: '', late: false };
  /**
   * Aviso de picada con un anillo que se cierra sobre la diana: mientras se cierra (dorado) es la
   * ventana de clavada perfecta. k = tiempo desde la picada / ventana (>= 1: ya pasó).
   */
  setStrikeHint(text: string | null, k = 1) {
    const L = this.strikeLast;
    if (text !== L.text) {
      this.strikeEl.classList.toggle('hidden', text === null);
      if (text !== null) this.strikeTxt.textContent = text;
      L.text = text;
    }
    if (text === null) return;
    const late = k >= 1;
    if (late !== L.late) this.strikeEl.classList.toggle('late', (L.late = late));
    if (!late) {
      const ring = `scale(${(1 + 0.85 * (1 - k)).toFixed(2)})`;
      if (ring !== L.ring) this.strikeRing.style.transform = L.ring = ring;
    }
  }

  flashBite() {
    this.bite.classList.add('on');
    setTimeout(() => this.bite.classList.remove('on'), 160);
  }

  mentor(text: string, then?: () => void, opts: { button?: string; skippable?: boolean } = {}) {
    this.mentorText.innerHTML = text;
    this.mentorNext.textContent = opts.button ?? tx('¡Arrr!', 'Arrr!');
    this.mentorNext.classList.toggle('hidden', opts.button === '');
    this.mentorSkip.classList.toggle('hidden', !opts.skippable);
    this.mentorCb = then ?? null;
    this.mentorBox.classList.remove('hidden');
    // El bocadillo grande manda: fuera el comentario pequeño del Capitán si lo hay.
    hideQuip();
  }

  hideMentor() {
    this.mentorBox.classList.add('hidden');
    this.mentorCb = null;
  }

  get mentorVisible() {
    return !this.mentorBox.classList.contains('hidden');
  }


  setMotionMode(on: boolean) {
    this.btnJerk.classList.toggle('small', on);
  }
}
