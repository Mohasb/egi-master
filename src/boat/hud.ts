import { tx } from '../i18n';
import { MAP, heightAt } from './coast';
import { Sonar } from './sonar';
import { FishView } from './fishView';
import { PULL_MAX, LET_MAX, BRAZA } from './curry';
import './boat.css';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

const MAP_Z0 = -170;
export type HudMode = 'sail' | 'anchor' | 'curry';
/** Recorrido del dedo (px/s) que equivale a 1 m/s de hilo. */
const HAND_PX = 170;
/** Al levantar el dedo para volver a agarrar (mano sobre mano), el hilo no corre hasta pasado esto (ms). */
const REGRIP_MS = 380;
/** Flecha de volver (mismo trazo que los iconos del juego). */
const BACK_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12H5M11 5.5L4.5 12l6.5 6.5"/></svg>';

/** Cosas extra que se pintan en el mapa (rivales, redes, nasas y el puerto). */
export interface MapExtras {
  rivals: { x: number; z: number }[];
  nets: { ax: number; az: number; bx: number; bz: number }[];
  pots: { x: number; z: number; done: boolean }[];
  port: { x: number; z: number } | null;
}

/** Interfaz del modo barco: botón de volver, mapa, sonda, joystick y controles de pesca. */
export class BoatHud {
  readonly root: HTMLDivElement;
  readonly sonar = new Sonar();
  readonly fishView = new FishView();
  /** Joystick: x a la derecha, y hacia arriba, módulo 0..1. */
  stick = { x: 0, y: 0, active: false };
  /** Velocidad pedida al carrete (0..1.4) mientras se toca la barra. */
  reel = 0;
  reelHeld = false;

  onBack: (() => void) | null = null;
  onAnchor: (() => void) | null = null;
  onCast: (() => void) | null = null;
  /** Lance con caña desde el barco: fuerza 0..1 (mantener carga, soltar lanza). */
  onThrow: ((power: number) => void) | null = null;
  onJerk: (() => void) | null = null;
  onLift: (() => void) | null = null;
  /** Fondeado: Avante (1) / Atrás (-1) con el motor al ralentí; `down` = pulsado o soltado. */
  onNudge: ((dir: -1 | 1, down: boolean) => void) | null = null;
  onKeep: (() => void) | null = null;
  onCurry: (() => void) | null = null;
  onCurryStop: (() => void) | null = null;
  onCurryLand: (() => void) | null = null;
  onCurrySpeed: ((d: number) => void) | null = null;
  /** Tocar la etiqueta de la hora abre el panel de la salida (encargos, nevera, marcador). */
  onTag: (() => void) | null = null;
  mode: HudMode = 'sail';

  private depthEl: HTMLElement;
  private sonAlert: HTMLElement;
  private tagEl: HTMLElement;
  private badgeEl: HTMLElement;
  private badgeTxt = '';
  private clockTxt = '';
  private speedEl: HTMLElement;
  private bottomEl: HTMLElement;
  private hint: HTMLElement;
  private anchorBtn: HTMLButtonElement;
  private sail: HTMLElement[] = [];
  private fish: HTMLDivElement;
  private castBtn: HTMLButtonElement;
  private throwBtn: HTMLButtonElement;
  private jerkBtn: HTMLButtonElement;
  private nudgeEl: HTMLDivElement;
  private nudgeBtns: HTMLButtonElement[] = [];
  private nudgeKey = '';
  private reelEl: HTMLDivElement;
  private reelFill: HTMLDivElement;
  private reelZone: HTMLDivElement;
  private reelTick: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private toastT = 0;
  private card: HTMLDivElement;
  private mapCv: HTMLCanvasElement;
  private mapBase: HTMLCanvasElement;
  private ring: HTMLDivElement;
  private knob: HTMLDivElement;
  private castMode: 'cast' | 'land' | 'snag' = 'cast';
  private onLand: (() => void) | null = null;
  private onBreak: (() => void) | null = null;
  private curryBtn: HTMLButtonElement;
  private curryBar: HTMLDivElement;
  private curryMain: HTMLButtonElement;
  private currySpd: HTMLElement;
  private hand: HTMLDivElement;
  private track: HTMLDivElement;
  private gZones: HTMLDivElement;
  private gNeedle: HTMLDivElement;
  private gRed: HTMLDivElement;
  private handInfo: HTMLElement;
  private cueEl: HTMLDivElement;
  private trackOff = 0;
  private hp = -1;
  private hY = 0;
  private hT = 0;
  private hMoveT = 0;
  private hUpT = -1e9;
  private hV = 0;
  private c = { zones: '', needle: '', red: '', info: '', cue: '', main: '', track: '' };
  private keys = new Set<string>();
  private kd = (e: KeyboardEvent) => this.keys.add(e.key.toLowerCase());
  private ku = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());

  constructor() {
    const root = el('div', 'bm-hud');
    this.root = root;
    const back = el('button', 'bm-btn bm-back', root);
    back.innerHTML = BACK_ICON;
    back.title = tx('Volver', 'Back');
    back.setAttribute('aria-label', back.title);
    back.addEventListener('click', () => this.onBack?.());
    const tag = el('button', 'bm-tag', root);
    this.tagEl = el('span', '', tag, tx('Barco', 'Boat'));
    this.badgeEl = el('i', 'bm-badge bm-hidden', tag);
    tag.title = tx('Encargos y marcador', 'Jobs and scoreboard');
    tag.addEventListener('click', () => this.onTag?.());

    // Mapa pequeño de la costa.
    const map = el('div', 'bm-panel bm-map', root);
    this.mapCv = el('canvas', '', map);
    this.mapBase = this.renderMapBase();
    // Tocar el mapa lo amplía (y otra vez lo recoge): ahí se ven bien las zonas de calamar.
    map.title = tx('Toca para ampliar el mapa', 'Tap to enlarge the map');
    map.addEventListener('click', () => map.classList.toggle('big'));

    // Sonda.
    const son = el('div', 'bm-panel bm-sonar', root);
    const head = el('div', 'bm-sonar-head', son);
    el('span', 'bm-title', head, tx('Sonda', 'Sonar'));
    const d = el('span', '', head);
    this.depthEl = el('b', '', d, '0.0');
    d.append(' m');
    const v = el('span', '', head);
    this.speedEl = el('b', '', v, '0.0');
    v.append(tx(' nudos', ' kn'));
    this.bottomEl = el('span', '', head, '');
    son.appendChild(this.sonar.el);
    this.sonAlert = el('div', 'bm-son-alert', son);

    // Joystick flotante en la mitad de abajo.
    const zone = el('div', 'bm-stickzone', root);
    this.ring = el('div', 'bm-ring', zone);
    this.knob = el('div', 'bm-knob', this.ring);
    this.placeRingIdle();
    let pid = -1;
    let cx = 0;
    let cy = 0;
    const R = 52;
    const move = (e: PointerEvent) => {
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const l = Math.hypot(dx, dy);
      if (l > R) {
        dx *= R / l;
        dy *= R / l;
      }
      this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const m = Math.min(1, l / R);
      const dead = 0.12;
      const k = m < dead ? 0 : (m - dead) / (1 - dead) / Math.max(1e-6, m);
      this.stick = { x: (dx / R) * k, y: (-dy / R) * k, active: true };
    };
    zone.addEventListener('pointerdown', (e) => {
      if (pid !== -1) return;
      pid = e.pointerId;
      zone.setPointerCapture(pid);
      const r = zone.getBoundingClientRect();
      cx = e.clientX;
      cy = e.clientY;
      this.ring.style.left = `${cx - r.left}px`;
      this.ring.style.top = `${cy - r.top}px`;
      this.ring.style.opacity = '1';
      move(e);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId === pid) move(e);
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      pid = -1;
      this.stick = { x: 0, y: 0, active: false };
      this.knob.style.transform = '';
      this.placeRingIdle();
    };
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
    this.sail.push(zone);

    this.hint = el('div', 'bm-hint', root, '');
    this.hint.style.opacity = '0';
    this.sail.push(this.hint);
    this.anchorBtn = el('button', 'bm-btn bm-cta bm-anchor bm-off', root, tx('Fondear y pescar', 'Anchor & fish'));
    this.anchorBtn.addEventListener('click', () => this.onAnchor?.());
    this.sail.push(this.anchorBtn);
    this.curryBtn = el('button', 'bm-btn bm-curry-btn bm-off', root, tx('Pescar al curry', 'Troll for squid'));
    this.curryBtn.addEventListener('click', () => this.onCurry?.());
    this.sail.push(this.curryBtn);

    // Pesca fondeado.
    this.fish = el('div', 'bm-fish bm-hidden', root);
    const fv = el('div', 'bm-panel bm-fishview', this.fish);
    fv.appendChild(this.fishView.el);
    const bar = el('div', 'bm-fishbar', this.fish);
    this.castBtn = el('button', 'bm-btn bm-cta', bar, tx('Bajar montaje', 'Drop rig'));
    this.castBtn.addEventListener('click', () => {
      if (this.castMode === 'land') this.onLand?.();
      else if (this.castMode === 'snag') this.onBreak?.();
      else this.onCast?.();
    });
    // Lanzar con la caña: mantener carga la fuerza (sube y baja), soltar lanza.
    this.throwBtn = el('button', 'bm-btn bm-throw', bar, tx('Lanzar caña', 'Cast'));
    this.throwBtn.title = tx('Mantén para cargar y suelta para lanzar', 'Hold to charge, release to cast');
    let charging = false;
    let t0 = 0;
    const power = () => 0.5 - 0.5 * Math.cos(((performance.now() - t0) / 1000) * 2.4);
    // Mientras carga, el botón dice cuánta fuerza lleva (y a tope, se pone nervioso).
    const word = (p: number) => (p > 0.86 ? tx('¡A TOPE!', 'FULL POWER!') : p > 0.5 ? tx('Fuerte...', 'Strong...') : tx('Flojito...', 'Gentle...'));
    const paint = () => {
      if (!charging) return;
      const p = power();
      this.throwBtn.style.setProperty('--pw', `${(p * 100).toFixed(1)}%`);
      const w = word(p);
      if (this.throwBtn.textContent !== w) this.throwBtn.textContent = w;
      this.throwBtn.classList.toggle('bm-max', p > 0.86);
      requestAnimationFrame(paint);
    };
    this.throwBtn.addEventListener('pointerdown', (e) => {
      if (this.throwBtn.disabled) return;
      e.preventDefault();
      this.throwBtn.setPointerCapture?.(e.pointerId);
      charging = true;
      t0 = performance.now();
      this.throwBtn.classList.add('charging');
      this.throwBtn.textContent = tx('Suelta para lanzar', 'Release to cast');
      paint();
    });
    const release = (fire: boolean) => {
      if (!charging) return;
      charging = false;
      const pw = power();
      this.throwBtn.classList.remove('charging', 'bm-max');
      this.throwBtn.style.removeProperty('--pw');
      this.throwBtn.textContent = tx('Lanzar caña', 'Cast');
      if (fire) this.onThrow?.(Math.max(0.15, pw));
    };
    this.throwBtn.addEventListener('pointerup', () => release(true));
    this.throwBtn.addEventListener('pointercancel', () => release(false));
    this.jerkBtn = el('button', 'bm-btn', bar, tx('Tirón', 'Jerk'));
    this.jerkBtn.addEventListener('pointerdown', () => this.onJerk?.());
    const lift = el('button', 'bm-btn', bar, tx('Levar ancla', 'Lift anchor'));
    lift.addEventListener('click', () => this.onLift?.());

    // Moverse pescando: Avante / Atrás al ralentí (mantener mueve; un toque, unos metros).
    this.nudgeEl = el('div', 'bm-nudge', this.fish);
    const mkNudge = (dir: -1 | 1, label: string, path: string) => {
      const b = el('button', 'bm-btn bm-nudge-btn', this.nudgeEl);
      b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg><span></span>`;
      b.querySelector('span')!.textContent = label;
      b.title = tx('Mantén para mover el barco despacio', 'Hold to move the boat slowly');
      let pid = -1;
      b.addEventListener('pointerdown', (e) => {
        if (b.disabled) return;
        e.preventDefault();
        pid = e.pointerId;
        b.setPointerCapture?.(pid);
        b.classList.add('bm-press');
        this.onNudge?.(dir, true);
      });
      const up = (e: PointerEvent) => {
        if (e.pointerId !== pid) return;
        pid = -1;
        b.classList.remove('bm-press');
        this.onNudge?.(dir, false);
      };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      this.nudgeBtns.push(b);
    };
    el('div', 'bm-nudge-lbl', this.nudgeEl, tx('Motor', 'Engine'));
    mkNudge(1, tx('Avante', 'Ahead'), 'M6 15l6-6 6 6');
    mkNudge(-1, tx('Atrás', 'Astern'), 'M6 9l6 6 6-6');

    this.reelEl = el('div', 'bm-panel bm-reel', this.fish);
    this.reelZone = el('div', 'bm-reel-zone bm-hidden', this.reelEl);
    this.reelFill = el('div', 'bm-reel-fill', this.reelEl);
    el('div', 'bm-reel-lbl', this.reelEl, tx('Carrete', 'Reel'));
    this.reelTick = el('div', 'bm-reel-tick', this.reelEl, '0.0');
    let rp = -1;
    const reelAt = (e: PointerEvent) => {
      const r = this.reelEl.getBoundingClientRect();
      const f = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      this.reel = f * 1.4;
    };
    this.reelEl.addEventListener('pointerdown', (e) => {
      rp = e.pointerId;
      this.reelEl.setPointerCapture(rp);
      this.reelHeld = true;
      reelAt(e);
    });
    this.reelEl.addEventListener('pointermove', (e) => {
      if (e.pointerId === rp) reelAt(e);
    });
    const rup = (e: PointerEvent) => {
      if (e.pointerId !== rp) return;
      rp = -1;
      this.reelHeld = false;
      this.reel = 0;
    };
    this.reelEl.addEventListener('pointerup', rup);
    this.reelEl.addEventListener('pointercancel', rup);

    // Curry: barra (velocidad, recoger / salabre) y el volantín (el hilo en la mano).
    this.curryBar = el('div', 'bm-currybar bm-hidden', root);
    const minus = el('button', 'bm-btn bm-spd', this.curryBar, '−');
    minus.addEventListener('click', () => this.onCurrySpeed?.(-1));
    this.currySpd = el('span', 'bm-spd-v', this.curryBar, '2.3 kn');
    const plus = el('button', 'bm-btn bm-spd', this.curryBar, '+');
    plus.addEventListener('click', () => this.onCurrySpeed?.(1));
    this.curryMain = el('button', 'bm-btn bm-curry-main', this.curryBar, tx('Recoger', 'Reel in'));
    this.curryMain.addEventListener('click', () => (this.c.main === 'land' ? this.onCurryLand?.() : this.onCurryStop?.()));
    this.hand = el('div', 'bm-panel bm-hand bm-hidden', root);
    el('div', 'bm-hand-lbl', this.hand, tx('Volantín', 'Handline'));
    const gauge = el('div', 'bm-gauge', this.hand);
    this.gZones = el('div', 'bm-gauge-zones', gauge);
    this.gRed = el('div', 'bm-gauge-red', gauge);
    this.gNeedle = el('div', 'bm-gauge-needle', gauge);
    this.track = el('div', 'bm-hand-track', this.hand);
    el('i', 'bm-hand-grip', this.track);
    this.handInfo = el('div', 'bm-hand-info', this.hand, '');
    el('div', 'bm-hand-help', this.hand, tx('↓ recoge · ↑ refila', '↓ pull · ↑ let out'));
    this.cueEl = el('div', 'bm-cue', root, '');
    const hdown = (e: PointerEvent) => {
      if (this.hp !== -1) return;
      this.hp = e.pointerId;
      this.hand.setPointerCapture(e.pointerId);
      this.hY = e.clientY;
      this.hT = e.timeStamp;
      this.hMoveT = performance.now();
      this.hV = 0;
      this.hand.classList.add('bm-grip');
      e.preventDefault();
    };
    const hmove = (e: PointerEvent) => {
      if (e.pointerId !== this.hp) return;
      const dtm = (e.timeStamp - this.hT) / 1000;
      if (dtm <= 0) return;
      // Abajo = recoger (+), arriba = refilar (−).
      const v = (e.clientY - this.hY) / dtm / HAND_PX;
      this.hV = this.hV * 0.4 + Math.max(-LET_MAX, Math.min(PULL_MAX, v)) * 0.6;
      this.hY = e.clientY;
      this.hT = e.timeStamp;
      this.hMoveT = performance.now();
    };
    const hup = (e: PointerEvent) => {
      if (e.pointerId !== this.hp) return;
      this.hp = -1;
      this.hUpT = performance.now();
      this.hV = 0;
      this.hand.classList.remove('bm-grip');
    };
    this.hand.addEventListener('pointerdown', hdown);
    this.hand.addEventListener('pointermove', hmove);
    this.hand.addEventListener('pointerup', hup);
    this.hand.addEventListener('pointercancel', hup);

    this.toastEl = el('div', 'bm-toast', this.fish);
    this.card = el('div', 'bm-panel bm-card bm-hidden', this.fish);

    window.addEventListener('keydown', this.kd);
    window.addEventListener('keyup', this.ku);
    document.body.appendChild(root);
  }

  /** Teclado (para probar en PC): flechas/WASD como joystick, espacio = tirón. */
  keyStick(): { x: number; y: number } | null {
    const k = this.keys;
    const x = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
    const y = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0);
    if (!x && !y) return null;
    const l = Math.hypot(x, y);
    return { x: x / l, y: y / l };
  }

  keyReel(): boolean {
    return this.keys.has('r');
  }

  private placeRingIdle() {
    this.ring.style.left = 'calc(96px + var(--sl))';
    this.ring.style.top = this.mode === 'curry' ? 'calc(100% - 150px - var(--sb))' : 'calc(100% - 110px - var(--sb))';
    this.ring.style.opacity = '0.55';
  }

  setVisible(on: boolean) {
    this.root.style.display = on ? '' : 'none';
  }

  setMode(mode: HudMode) {
    this.mode = mode;
    for (const e of this.sail) e.classList.toggle('bm-hidden', mode === 'anchor' || (mode === 'curry' && (e === this.anchorBtn || e === this.curryBtn)));
    this.fish.classList.toggle('bm-hidden', mode === 'sail');
    this.root.classList.toggle('bm-anchored', mode === 'anchor');
    this.root.classList.toggle('bm-curry', mode === 'curry');
    this.curryBar.classList.toggle('bm-hidden', mode !== 'curry');
    this.hand.classList.toggle('bm-hidden', mode !== 'curry');
    if (mode !== 'curry') this.setCue('');
    this.hideCard();
    this.placeRingIdle();
  }

  /** Con el carrete de la costa (kit): se oculta el carrete propio del prototipo. */
  setKit(on: boolean) {
    this.root.classList.toggle('bm-kit', on);
  }

  setCurryable(on: boolean) {
    this.curryBtn.classList.toggle('bm-off', !on);
  }

  /** El hilo en la mano: dedos puestos y velocidad (m/s, + recoge, − refila). */
  handInput(): { on: boolean; speed: number } {
    const k = this.keys;
    if (k.has('r') || k.has('f') || k.has('g')) return { on: true, speed: k.has('r') ? 1 : k.has('f') ? -1.6 : 0 };
    const now = performance.now();
    if (this.hp !== -1) {
      // Dedo quieto: se aguanta el hilo (la velocidad cae a 0 enseguida).
      if (now - this.hMoveT > 90) this.hV *= 0.5;
      return { on: true, speed: this.hV };
    }
    return { on: now - this.hUpT < REGRIP_MS, speed: 0 };
  }

  /** Estado del curry: tensión con sus zonas, aviso grande, brazas y botón principal. */
  curryView(o: {
    phase: string;
    T: number;
    good: readonly [number, number];
    sweet: readonly [number, number];
    cue: -1 | 0 | 1;
    L: number;
    lineV: number;
    redK: number;
    slackK: number;
    knots: number;
    dt: number;
  }) {
    const c = this.c;
    const TMAX = 1.2;
    const p = (t: number) => ((Math.max(0, Math.min(TMAX, t)) / TMAX) * 100).toFixed(1);
    const zones = `linear-gradient(0deg, var(--z-slack) 0 ${p(o.good[0])}%, var(--z-good) ${p(o.good[0])}% ${p(o.sweet[0])}%, var(--z-sweet) ${p(o.sweet[0])}% ${p(o.sweet[1])}%, var(--z-good) ${p(o.sweet[1])}% ${p(o.good[1])}%, var(--z-red) ${p(o.good[1])}% 100%)`;
    if (zones !== c.zones) this.gZones.style.background = c.zones = zones;
    const fighting = o.phase === 'fight';
    const needle = fighting ? `${p(o.T)}%` : '-10%';
    if (needle !== c.needle) this.gNeedle.style.bottom = c.needle = needle;
    const red = fighting ? (Math.max(o.redK, o.slackK) > 0.05 ? (o.redK > o.slackK ? 'r' : 's') + Math.round(Math.max(o.redK, o.slackK) * 10) : '') : '';
    if (red !== c.red) {
      c.red = red;
      this.gRed.className = 'bm-gauge-red' + (red ? (red[0] === 'r' ? ' bm-on-red' : ' bm-on-slack') : '');
      this.gRed.style.opacity = red ? String(0.25 + 0.075 * Number(red.slice(1))) : '0';
    }
    const info = `${(o.L / BRAZA).toFixed(0)} br`;
    if (info !== c.info) this.handInfo.textContent = c.info = info;
    // El hilo del volantín se desliza al recoger o refilar.
    this.trackOff += o.lineV * o.dt * 60;
    const tr = `${this.trackOff.toFixed(0)}px`;
    if (tr !== c.track) this.track.style.backgroundPositionY = c.track = tr;
    this.setCue(fighting ? (o.cue < 0 ? 'let' : o.cue > 0 ? 'pull' : 'hold') : '');
    const main = o.phase === 'landing' ? 'land' : 'stop';
    if (main !== c.main) {
      c.main = main;
      this.curryMain.textContent = main === 'land' ? tx('Salabre', 'Net it') : tx('Recoger', 'Reel in');
      this.curryMain.classList.toggle('bm-cta', main === 'land');
    }
    const spd = `${o.knots.toFixed(1)} kn`;
    if (this.currySpd.textContent !== spd) this.currySpd.textContent = spd;
  }

  private setCue(k: '' | 'let' | 'pull' | 'hold') {
    if (k === this.c.cue) return;
    this.c.cue = k;
    this.cueEl.className = 'bm-cue' + (k ? ' bm-on bm-cue-' + k : '');
    this.cueEl.textContent = k === 'let' ? tx('¡REFILA!', 'LET IT RUN!') : k === 'pull' ? tx('¡RECOGE!', 'PULL IN!') : k === 'hold' ? tx('Aguanta', 'Hold') : '';
  }

  readouts(depth: number, knots: number, bottom: string) {
    this.depthEl.textContent = depth.toFixed(1);
    this.speedEl.textContent = knots.toFixed(1);
    this.bottomEl.textContent = bottom;
  }

  setHint(text: string | null) {
    if (text) this.hint.textContent = text;
    this.hint.style.opacity = text ? '1' : '0';
  }

  /** Hora de la salida en la etiqueta de arriba (con la fase del día). */
  setClock(min: number) {
    const h = Math.floor(min / 60);
    const m = Math.floor(min % 60);
    const phase = h < 19 || (h === 19 && m < 30) ? tx('tarde', 'afternoon') : h < 21 ? tx('hora buena', 'prime time') : tx('noche', 'night');
    const t = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} · ${phase}`;
    if (t === this.clockTxt) return;
    this.clockTxt = t;
    this.tagEl.textContent = t;
  }

  /** Insignia en la etiqueta: encargos hechos por cobrar (vacío la quita). */
  setBadge(t: string) {
    if (t === this.badgeTxt) return;
    this.badgeTxt = t;
    this.badgeEl.textContent = t;
    this.badgeEl.classList.toggle('bm-hidden', !t);
  }

  /** Rótulo «¡BANCO!» que salta encima de la sonda al entrar en calamar. */
  sonarAlert(text: string) {
    const a = this.sonAlert;
    a.textContent = text;
    a.classList.remove('bm-on');
    void a.offsetWidth;
    a.classList.add('bm-on');
  }

  setAnchorable(on: boolean) {
    this.anchorBtn.classList.toggle('bm-off', !on);
  }

  /** Estado de los botones de pesca según la fase. */
  fishControls(o: { phase: string; snag: boolean; onLand: () => void; onBreak: () => void; zone: { lo: number; hi: number } | null }) {
    this.onLand = o.onLand;
    this.onBreak = o.onBreak;
    let mode: 'cast' | 'land' | 'snag' = 'cast';
    if (o.snag) mode = 'snag';
    else if (o.phase === 'landing') mode = 'land';
    if (mode !== this.castMode) {
      this.castMode = mode;
      this.castBtn.textContent = mode === 'land' ? tx('Salabre', 'Net it') : mode === 'snag' ? tx('Romper', 'Break off') : tx('Bajar montaje', 'Drop rig');
    }
    this.castBtn.disabled = mode === 'cast' && o.phase !== 'idle';
    const canThrow = mode === 'cast' && o.phase === 'idle';
    if (this.throwBtn.hidden === canThrow) this.throwBtn.hidden = !canThrow;
    this.castBtn.style.opacity = this.castBtn.disabled ? '0.45' : '1';
    const canJerk = o.phase === 'fishing' || o.phase === 'fight';
    this.jerkBtn.disabled = !canJerk;
    this.jerkBtn.style.opacity = canJerk ? '1' : '0.45';
    const H = 1.4;
    this.reelFill.style.height = `${(this.reel / H) * 100}%`;
    this.reelTick.textContent = this.reel.toFixed(1);
    if (o.zone) {
      this.reelZone.classList.remove('bm-hidden');
      const lo = Math.min(H, o.zone.lo);
      const hi = Math.min(H, o.zone.hi);
      this.reelZone.style.bottom = `${(lo / H) * 100}%`;
      this.reelZone.style.height = `${Math.max(4, ((hi - lo) / H) * 100)}%`;
      this.reelZone.style.top = 'auto';
    } else this.reelZone.classList.add('bm-hidden');
  }

  /** Botones de moverse fondeado: si se pueden usar y hacia dónde va el barco ahora (para iluminarlos). */
  nudgeState(enabled: boolean, moving: -1 | 0 | 1) {
    const key = `${enabled}|${moving}`;
    if (key === this.nudgeKey) return;
    this.nudgeKey = key;
    this.nudgeEl.classList.toggle('bm-dim', !enabled);
    this.nudgeBtns[0].classList.toggle('bm-on', moving === 1);
    this.nudgeBtns[1].classList.toggle('bm-on', moving === -1);
  }

  toast(text: string, secs = 1.6) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('bm-on');
    this.toastT = secs;
  }

  tick(dt: number) {
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) this.toastEl.classList.remove('bm-on');
    }
  }

  showCatch(c: { species: string; weightG: number; mantleCm: number; depth: number; count?: number; points?: number; total?: number }) {
    const card = this.card;
    card.innerHTML = '';
    const n = c.count ?? 1;
    el('h3', '', card, n >= 3 ? tx('¡Triplete!', 'Triple!') : n === 2 ? tx('¡Doblete!', 'Double!') : tx('Captura', 'Catch'));
    el('div', 'bm-sp', card, n > 1 ? `${n} × ${c.species}` : c.species);
    el('div', 'bm-w', card, c.weightG >= 1000 ? `${(c.weightG / 1000).toFixed(2)} kg` : `${Math.round(c.weightG)} g`);
    const at = tx(`a ${c.depth.toFixed(1)} m`, `at ${c.depth.toFixed(1)} m`);
    el('div', 'bm-meta', card, c.mantleCm > 0 ? `${tx('Manto', 'Mantle')} ${c.mantleCm.toFixed(0)} cm · ${at}` : at);
    if (c.points) {
      const pts = el('div', 'bm-pts', card);
      el('b', '', pts, `+${c.points}`);
      pts.append(` ${tx('puntos', 'points')}${n > 1 ? ` (×${n})` : ''} · ${tx('total', 'total')} ${c.total ?? c.points}`);
    }
    const row = el('div', 'bm-row', card);
    const keep = el('button', 'bm-btn bm-cta', row, tx('Seguir pescando', 'Keep fishing'));
    keep.addEventListener('click', () => this.onKeep?.());
    const curry = this.mode === 'curry';
    const lift = el('button', 'bm-btn', row, curry ? tx('Recoger', 'Reel in') : tx('Levar ancla', 'Lift anchor'));
    lift.addEventListener('click', () => (curry ? this.onCurryStop?.() : this.onLift?.()));
    card.classList.remove('bm-hidden');
    this.toastEl.classList.remove('bm-on');
  }

  hideCard() {
    this.card.classList.add('bm-hidden');
  }

  private renderMapBase(): HTMLCanvasElement {
    const W = 180;
    const H = Math.round((W * (MAP.z1 - MAP_Z0)) / (MAP.x1 - MAP.x0));
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(W, H);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const x = MAP.x0 + ((i + 0.5) / W) * (MAP.x1 - MAP.x0);
        const z = MAP.z1 - ((j + 0.5) / H) * (MAP.z1 - MAP_Z0);
        const h = heightAt(x, z);
        let r: number, g: number, b: number;
        if (h > 0.05) {
          const k = Math.min(1, h / 30);
          r = 196 - 60 * k;
          g = 176 - 40 * k;
          b = 120 - 30 * k;
        } else {
          const d = Math.min(1, -h / 30);
          r = 70 - 60 * d;
          g = 190 - 120 * d;
          b = 205 - 75 * d;
        }
        const o = (j * W + i) * 4;
        img.data[o] = r;
        img.data[o + 1] = g;
        img.data[o + 2] = b;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.mapCv.width = W;
    this.mapCv.height = H;
    const mapH = (96 * H) / W + 6;
    this.mapCv.parentElement!.style.height = `${mapH}px`;
    // La sonda se coloca debajo del mapa en vertical.
    this.root.style.setProperty('--bm-map-h', `${Math.ceil(mapH)}px`);
    return cv;
  }

  private mapCtx: CanvasRenderingContext2D | null = null;
  private heat: HTMLCanvasElement | null = null;

  /**
   * Zonas con más probabilidad de calamar: manchas doradas suaves (exageradas para que se vean en el
   * mapa pequeño). Se pinta una vez en un lienzo aparte y luego es un solo drawImage.
   */
  setHeat(zones: { x: number; z: number; r: number; k: number }[]) {
    const W = this.mapBase.width;
    const H = this.mapBase.height;
    const cv = this.heat ?? document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    const sx = W / (MAP.x1 - MAP.x0);
    for (const zn of zones) {
      if (zn.k <= 0.02) continue;
      const cx = ((zn.x - MAP.x0) / (MAP.x1 - MAP.x0)) * W;
      const cy = ((MAP.z1 - zn.z) / (MAP.z1 - MAP_Z0)) * H;
      const R = Math.max(7, zn.r * sx * 2.6);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      const a = Math.min(1, 0.6 + 0.4 * zn.k);
      g.addColorStop(0, `rgba(255,224,110,${a})`);
      g.addColorStop(0.4, `rgba(255,160,40,${a * 0.75})`);
      g.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();
    }
    this.heat = cv;
  }

  drawMap(x: number, z: number, heading: number, marks: { x: number; z: number }[], more?: MapExtras) {
    const ctx = (this.mapCtx ??= this.mapCv.getContext('2d')!);
    const W = this.mapCv.width;
    const H = this.mapCv.height;
    ctx.drawImage(this.mapBase, 0, 0);
    if (this.heat) {
      // Late un poco para que se note que es «vivo».
      ctx.globalAlpha = 0.75 + 0.25 * Math.sin(performance.now() / 600);
      ctx.drawImage(this.heat, 0, 0);
      ctx.globalAlpha = 1;
    }
    const px = (xx: number) => ((xx - MAP.x0) / (MAP.x1 - MAP.x0)) * W;
    const pz = (zz: number) => ((MAP.z1 - zz) / (MAP.z1 - MAP_Z0)) * H;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0b1c2b';
    ctx.lineWidth = 1;
    for (const m of marks) {
      ctx.beginPath();
      ctx.arc(px(m.x), pz(m.z), 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (more) {
      // Trasmallos: raya roja discontinua entre sus dos boyas.
      ctx.save();
      ctx.strokeStyle = '#ff5a4a';
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 2]);
      for (const n of more.nets) {
        ctx.beginPath();
        ctx.moveTo(px(n.ax), pz(n.az));
        ctx.lineTo(px(n.bx), pz(n.bz));
        ctx.stroke();
      }
      ctx.restore();
      // Nasas: cuadradito amarillo (gris si ya se ha virado).
      for (const q of more.pots) {
        ctx.fillStyle = q.done ? '#7d8a93' : '#ffd84a';
        ctx.fillRect(px(q.x) - 2.5, pz(q.z) - 2.5, 5, 5);
        ctx.strokeRect(px(q.x) - 2.5, pz(q.z) - 2.5, 5, 5);
      }
      // Puerto: ancla dorada (un círculo con P).
      if (more.port) {
        const cx = px(more.port.x);
        const cy = pz(more.port.z);
        ctx.fillStyle = '#0b1c2b';
        ctx.strokeStyle = '#ffd56a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffd56a';
        ctx.font = 'bold 8px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('P', cx, cy + 0.5);
      }
      // Los otros calamareros: puntos azules.
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#0b1c2b';
      for (const r of more.rivals) {
        ctx.fillStyle = '#5fb8ff';
        ctx.beginPath();
        ctx.arc(px(r.x), pz(r.z), 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.translate(px(x), pz(z));
    ctx.rotate(heading);
    ctx.fillStyle = '#ff8a3d';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  dispose() {
    window.removeEventListener('keydown', this.kd);
    window.removeEventListener('keyup', this.ku);
    this.root.remove();
  }
}
