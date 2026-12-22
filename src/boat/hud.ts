import { tx } from '../i18n';
import { MAP, heightAt } from './coast';
import { Sonar } from './sonar';
import { FishView } from './fishView';
import { PULL_MAX, LET_MAX, BRAZA } from './curry';
import { BI, type BoatIcon } from './ui/icons';
import './boat.css';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

const MAP_Z0 = -170;
/** Radio (m) que abarca el minimapa alrededor del barco. */
const MINI_R = 190;
export type HudMode = 'sail' | 'anchor' | 'curry';
/** Recorrido del dedo (px/s) que equivale a 1 m/s de hilo. */
const HAND_PX = 170;
/** Al levantar el dedo para volver a agarrar (mano sobre mano), el hilo no corre hasta pasado esto (ms). */
const REGRIP_MS = 380;

/** Cosas extra que se pintan en el mapa (rivales, redes, nasas y el puerto). */
export interface MapExtras {
  rivals: { x: number; z: number }[];
  nets: { ax: number; az: number; bx: number; bz: number }[];
  pots: { x: number; z: number; done: boolean }[];
  port: { x: number; z: number } | null;
  /** Barcos de los amigos (salida con amigos): otro color que los de la IA; el marcado como destino, con línea. */
  friends?: { x: number; z: number; n: string; pin: boolean }[];
}

/** Color de cada botón según el tipo de acción. */
type Tone = 'orange' | 'blue' | 'teal' | 'gold' | 'green' | 'red' | 'slate';
/** Cómo responde: al tocar (click), al apretar (pointerdown, para el tirón) o mantener y soltar (lance). */
type Kind = 'tap' | 'down' | 'hold';

/** Un botón de la botonera: icono dibujado, rótulo corto, color y si está disponible. */
interface BtnSpec {
  id: string;
  icon: BoatIcon;
  label: string;
  tone: Tone;
  kind?: Kind;
  /** Por qué no se puede ahora (lo dice al tocarlo); vacío = disponible. */
  why?: string;
  /** Llama la atención (latido suave). */
  hot?: boolean;
  /** Anillo de progreso 0..1 (foco encendido o enfriándose); undefined = sin anillo. */
  ring?: number;
  /** Color del anillo y del brillo (foco: el color de la luz). */
  glow?: string;
}

/** Estado del foco para su botón. */
export interface LampUi {
  show: boolean;
  /** 0..1 lo que queda encendido (0 = apagado). */
  on: number;
  /** 0..1 lo que falta para poder volver a encenderlo (0 = listo). */
  cool: number;
  /** Foco del astillero (si no, linterna de proa). */
  big: boolean;
  /** Ya es buena hora (al caer la tarde): el botón llama la atención. */
  hot: boolean;
  /** Color de la luz (css). */
  color: string;
}

/** Estado de «pasar el tiempo». */
export interface WarpUi {
  /** Por qué no se puede ahora (vacío = se puede). */
  why: string;
  /** Minutos que quedan hasta la noche cerrada. */
  room: number;
  /** Se está adelantando ahora mismo. */
  active: boolean;
}

/**
 * Interfaz del modo barco, ordenada por zonas:
 *  - Arriba: volver, la hora (toca para pasar el tiempo) y la nevera (encargos y marcador).
 *  - Debajo, un solo panel de instrumentos: la sonda (y, fondeado o al curry, la vista bajo el barco),
 *    y a su lado un minimapa pequeño de navegación (navegando).
 *  - Una línea de estado (pistas y avisos) bajo los instrumentos.
 *  - Abajo: el mando del barco (joystick) a un lado y al otro la botonera de acciones según el momento,
 *    con botones de juego (icono, color por tipo, relieve) — un botón grande y los secundarios encima.
 * Las zonas de calamar ya no van en un mapa: se ven como halos en el agua (escena 3D).
 */
export class BoatHud {
  readonly root: HTMLDivElement;
  readonly sonar = new Sonar();
  readonly fishView = new FishView();
  /** Joystick: x a la derecha, y hacia arriba, módulo 0..1. */
  stick = { x: 0, y: 0, active: false };
  /** Velocidad pedida al carrete (0..1.4) mientras se toca la barra (prototipo sin kit). */
  reel = 0;
  reelHeld = false;
  /** Flechas de la ventana de pesca (mantener pulsada): 1 = hacia la derecha de la vista, -1 = hacia la izquierda. */
  slideDir: -1 | 0 | 1 = 0;

  onBack: (() => void) | null = null;
  onAnchor: (() => void) | null = null;
  onCast: (() => void) | null = null;
  /** Lance con caña desde el barco: fuerza 0..1 (mantener carga, soltar lanza). */
  onThrow: ((power: number) => void) | null = null;
  onJerk: (() => void) | null = null;
  onLift: (() => void) | null = null;
  onLamp: (() => void) | null = null;
  /** Abrir el carrete para que el montaje vuelva a bajar al fondo. */
  onSpool: (() => void) | null = null;
  onKeep: (() => void) | null = null;
  onCurry: (() => void) | null = null;
  onCurryStop: (() => void) | null = null;
  onCurryLand: (() => void) | null = null;
  onCurrySpeed: ((d: number) => void) | null = null;
  /** Pasar el tiempo (minutos). */
  onWarp: ((min: number) => void) | null = null;
  /** La nevera de arriba abre el panel de la salida (encargos, nevera, marcador). */
  onTag: (() => void) | null = null;
  mode: HudMode = 'sail';

  // ----- arriba
  private clockEl: HTMLButtonElement;
  private clockT: HTMLElement;
  private clockP: HTMLElement;
  private clockTxt = '';
  private coolEl: HTMLElement;
  private coolTxt = '';
  private badgeEl: HTMLElement;
  private badgeTxt = '';
  private timePop: HTMLDivElement;
  private warpBtns: HTMLButtonElement[] = [];
  private warpWhy: HTMLElement;
  private warpKey = '';
  private warp: WarpUi = { why: '', room: 0, active: false };

  // ----- instrumentos
  private inst: HTMLDivElement;
  private depthEl: HTMLElement;
  private speedEl: HTMLElement;
  private bottomEl: HTMLElement;
  private tempEl: HTMLElement;
  private bottomKey = '';
  private sonAlert: HTMLElement;
  private mini: HTMLButtonElement;
  private mapCv: HTMLCanvasElement;
  private mapBase: HTMLCanvasElement;
  private bigMap: HTMLDivElement;
  private bigCv: HTMLCanvasElement;
  private lastMap: { x: number; z: number; heading: number; marks: { x: number; z: number }[]; more?: MapExtras } | null = null;

  // ----- estado y avisos
  private hint: HTMLElement;
  private hintTxt = '';
  private toastEl: HTMLDivElement;
  private toastT = 0;

  // ----- mando
  private zone: HTMLDivElement;
  private ring: HTMLDivElement;
  private knob: HTMLDivElement;

  // ----- botonera
  private dock: HTMLDivElement;
  private slots: HTMLButtonElement[] = [];
  private specs: (BtnSpec | null)[] = [];
  private dockKey = '';
  private anchorable = false;
  private anchorWhy = '';
  private curryable = false;
  private ctx: { key: string; label: string; cb: (() => void) | null; gold: boolean } | null = null;
  private lampUi: LampUi = { show: false, on: 0, cool: 0, big: false, hot: false, color: '#ffe08a' };
  private fish = { phase: 'idle', snag: false, spool: false };
  private arrows: HTMLButtonElement[] = [];
  private slideKey = '';
  private onLand: (() => void) | null = null;
  private onBreak: (() => void) | null = null;
  private charge = { on: false, t0: 0, slot: -1 };

  // ----- curry y prototipo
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
  private reelEl: HTMLDivElement;
  private reelFill: HTMLDivElement;
  private reelZone: HTMLDivElement;
  private reelTick: HTMLDivElement;
  private card: HTMLDivElement;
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
    const root = el('div', 'bm-hud bm-m-sail');
    this.root = root;

    // ---------------------------------------------------------------- arriba
    const top = el('div', 'bm-top', root);
    const back = el('button', 'bm-rb bm-back', top);
    back.innerHTML = BI.back;
    back.title = tx('Volver', 'Back');
    back.setAttribute('aria-label', back.title);
    back.addEventListener('click', () => this.onBack?.());

    this.clockEl = el('button', 'bm-clock', top);
    this.clockEl.innerHTML = `<i class="bm-clock-ic">${BI.clock}</i>`;
    const ct = el('span', 'bm-clock-txt', this.clockEl);
    this.clockT = el('b', '', ct, '19:00');
    this.clockP = el('small', '', ct, tx('tarde', 'afternoon'));
    const ff = el('i', 'bm-clock-ff', this.clockEl);
    ff.innerHTML = BI.ffwd;
    this.clockEl.title = tx('Pasar el tiempo', 'Pass time');
    this.clockEl.addEventListener('click', () => this.toggleTime());

    // Hueco del marcador de la salida con amigos (el de mp se muda aquí cuando aparece).
    this.mpSlot = el('div', 'bm-top-sp bm-top-mp', top);
    const cool = el('button', 'bm-chip bm-coolchip', top);
    cool.innerHTML = `<i class="bm-chip-ic">${BI.cooler}</i>`;
    this.coolEl = el('b', '', cool, '0/6');
    this.badgeEl = el('i', 'bm-badge bm-hidden', cool);
    cool.title = tx('Nevera, encargos y marcador', 'Cool box, jobs and scoreboard');
    cool.setAttribute('aria-label', cool.title);
    cool.addEventListener('click', () => {
      this.timePop.classList.add('bm-hidden');
      this.onTag?.();
    });

    // Pasar el tiempo: se elige cuánto (como el reloj de la costa).
    this.timePop = el('div', 'bm-panel bm-timepop bm-hidden', root);
    el('h4', '', this.timePop, tx('Pasar el tiempo', 'Pass time'));
    el('p', 'bm-note', this.timePop, tx('El calamar se mueve con la hora y al anochecer pica más.', 'Squid move with the hour and bite more after dusk.'));
    const row = el('div', 'bm-tp-row', this.timePop);
    for (const [min, label] of [
      [30, '+30 min'],
      [60, tx('+1 hora', '+1 hour')],
    ] as const) {
      const b = el('button', 'bm-gb bm-gb-md bm-t-gold bm-tp-btn', row);
      b.innerHTML = `<span class="bm-gb-ic">${BI.ffwd}</span><span class="bm-gb-lb">${label}</span>`;
      b.addEventListener('click', () => {
        if (b.getAttribute('aria-disabled') === 'true') return;
        this.timePop.classList.add('bm-hidden');
        this.onWarp?.(min);
      });
      this.warpBtns.push(b);
    }
    this.warpWhy = el('p', 'bm-tp-why', this.timePop, '');

    // ---------------------------------------------------------------- instrumentos
    this.inst = el('div', 'bm-inst', root);
    const panel = el('div', 'bm-panel bm-instp', this.inst);
    const fp = el('div', 'bm-fishpane', panel);
    fp.appendChild(this.fishView.el);
    // Flechas junto al barco dibujado: mantener pulsada arrima el barco hacia lo que se ve a la derecha de la
    // ventana (o lo aparta hacia la izquierda), al ralentí, y al soltar se vuelve a fondear.
    for (const dir of [1, -1] as const) {
      const a = el('button', `bm-fv-arrow bm-hidden ${dir > 0 ? 'bm-fv-fwd' : 'bm-fv-back'}`, fp);
      a.innerHTML = dir > 0 ? BI.chevR : BI.chevL;
      a.title = dir > 0 ? tx('Arrimar el barco hacia la derecha (mantén pulsado)', 'Move the boat to the right (hold)') : tx('Apartar el barco hacia la izquierda (mantén pulsado)', 'Move the boat to the left (hold)');
      a.setAttribute('aria-label', a.title);
      let ap = -1;
      a.addEventListener('pointerdown', (e) => {
        if (ap !== -1) return;
        ap = e.pointerId;
        a.setPointerCapture?.(ap);
        e.preventDefault();
        this.slideDir = dir;
        a.classList.add('bm-press');
      });
      const up = (e: PointerEvent) => {
        if (e.pointerId !== ap) return;
        ap = -1;
        if (this.slideDir === dir) this.slideDir = 0;
        a.classList.remove('bm-press');
      };
      a.addEventListener('pointerup', up);
      a.addEventListener('pointercancel', up);
      a.addEventListener('contextmenu', (e) => e.preventDefault());
      this.arrows.push(a);
    }
    const son = el('div', 'bm-sonar', panel);
    son.appendChild(this.sonar.el);
    // Lecturas: bloque a la izquierda de la franja de la sonda (profundidad grande; navegando, la velocidad;
    // fondeado y al curry, el tipo de fondo con su color y la temperatura del agua).
    const rd = el('div', 'bm-read', son);
    const kr = el('span', 'bm-read-k', rd);
    el('span', '', kr, tx('Fondo', 'Depth'));
    this.tempEl = el('span', 'bm-read-t', kr, '');
    const d = el('span', 'bm-read-d', rd);
    this.depthEl = el('b', '', d, '0.0');
    el('small', '', d, ' m');
    const v = el('span', 'bm-read-v', rd);
    this.speedEl = el('b', '', v, '0.0');
    v.append(tx(' nudos', ' kn'));
    this.bottomEl = el('span', 'bm-read-b', rd, '');
    el('span', 'bm-son-tag', son, tx('Sonda', 'Sonar'));
    this.sonAlert = el('div', 'bm-son-alert', son);

    // Minimapa de navegación: pequeño, alrededor del barco y con el norte arriba. Tocar lo amplía.
    this.mini = el('button', 'bm-mini', this.inst);
    this.mapCv = el('canvas', '', this.mini);
    this.mapCv.width = this.mapCv.height = 176;
    el('i', 'bm-mini-n', this.mini, 'N');
    this.mini.title = tx('Mapa de la costa', 'Coast map');
    this.mini.setAttribute('aria-label', this.mini.title);
    this.mapBase = this.renderMapBase();
    this.bigMap = el('div', 'bm-bigmap bm-hidden', root);
    const bmp = el('div', 'bm-panel bm-bigmap-p', this.bigMap);
    el('h4', '', bmp, tx('Costa', 'Coast'));
    this.bigCv = el('canvas', '', bmp);
    this.bigCv.width = this.mapBase.width;
    this.bigCv.height = this.mapBase.height;
    const lg = el('div', 'bm-bigmap-lg', bmp);
    lg.innerHTML = `<span><i class="k-me"></i>${tx('Tú', 'You')}</span><span><i class="k-port"></i>${tx('Puerto', 'Port')}</span><span><i class="k-boat"></i>${tx('Barcos (IA)', 'Boats (AI)')}</span><span><i class="k-friend"></i>${tx('Amigos', 'Friends')}</span><span><i class="k-net"></i>${tx('Trasmallo', 'Gill net')}</span><span><i class="k-pot"></i>${tx('Nasa', 'Pot')}</span>`;
    const close = el('button', 'bm-rb bm-bigmap-x', bmp);
    close.innerHTML = BI.close;
    close.setAttribute('aria-label', tx('Cerrar', 'Close'));
    this.mini.addEventListener('click', () => {
      this.bigMap.classList.remove('bm-hidden');
      this.paintBig();
    });
    this.bigMap.addEventListener('click', () => this.bigMap.classList.add('bm-hidden'));

    // ---------------------------------------------------------------- estado
    const st = el('div', 'bm-status', root);
    this.hint = el('div', 'bm-hint', st, '');
    this.toastEl = el('div', 'bm-toast', st);

    // ---------------------------------------------------------------- mando del barco
    this.zone = el('div', 'bm-stickzone', root);
    this.ring = el('div', 'bm-ring', this.zone);
    this.knob = el('div', 'bm-knob', this.ring);
    this.knob.innerHTML = BI.helm;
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
    this.zone.addEventListener('pointerdown', (e) => {
      if (pid !== -1) return;
      pid = e.pointerId;
      this.zone.setPointerCapture(pid);
      const r = this.zone.getBoundingClientRect();
      cx = e.clientX;
      cy = e.clientY;
      this.ring.style.left = `${cx - r.left}px`;
      this.ring.style.top = `${cy - r.top}px`;
      this.ring.style.right = 'auto';
      this.ring.style.bottom = 'auto';
      this.ring.classList.add('bm-live');
      move(e);
    });
    this.zone.addEventListener('pointermove', (e) => {
      if (e.pointerId === pid) move(e);
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      pid = -1;
      this.stick = { x: 0, y: 0, active: false };
      this.knob.style.transform = '';
      this.ring.classList.remove('bm-live');
      this.placeRingIdle();
    };
    this.zone.addEventListener('pointerup', up);
    this.zone.addEventListener('pointercancel', up);

    // ---------------------------------------------------------------- botonera
    this.dock = el('div', 'bm-dock', root);
    for (let i = 0; i < 4; i++) {
      const b = el('button', i === 0 ? 'bm-gb bm-gb-xl' : 'bm-gb bm-gb-md', this.dock);
      b.dataset.slot = String(i);
      b.innerHTML = '<span class="bm-gb-ic"></span><span class="bm-gb-lb"></span>';
      this.wireSlot(b, i);
      this.slots.push(b);
      this.specs.push(null);
    }

    // ---------------------------------------------------------------- curry: velocidad, recoger y volantín
    this.curryBar = el('div', 'bm-currybar bm-hidden', root);
    const spd = el('div', 'bm-spdbox', this.curryBar);
    const minus = el('button', 'bm-gb bm-gb-sm bm-t-slate', spd);
    minus.innerHTML = `<span class="bm-gb-ic">${BI.minus}</span>`;
    minus.setAttribute('aria-label', tx('Más despacio', 'Slower'));
    minus.addEventListener('click', () => this.onCurrySpeed?.(-1));
    this.currySpd = el('span', 'bm-spd-v', spd, '2.3 kn');
    const plus = el('button', 'bm-gb bm-gb-sm bm-t-slate', spd);
    plus.innerHTML = `<span class="bm-gb-ic">${BI.plus}</span>`;
    plus.setAttribute('aria-label', tx('Más deprisa', 'Faster'));
    plus.addEventListener('click', () => this.onCurrySpeed?.(1));
    this.curryMain = el('button', 'bm-gb bm-gb-xl bm-t-slate bm-curry-main', this.curryBar);
    this.curryMain.innerHTML = `<span class="bm-gb-ic">${BI.reel}</span><span class="bm-gb-lb">${tx('Recoger', 'Reel in')}</span>`;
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

    // Carrete propio (solo el prototipo sin el carrete de la costa).
    this.reelEl = el('div', 'bm-panel bm-reel bm-hidden', root);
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

    this.card = el('div', 'bm-panel bm-card bm-hidden', root);

    window.addEventListener('keydown', this.kd);
    window.addEventListener('keyup', this.ku);
    document.body.appendChild(root);
    // Dónde acaban los instrumentos (para colocar avisos de otras piezas debajo, sin pisarlos).
    const place = () => {
      const b = Math.round(this.inst.getBoundingClientRect().bottom);
      if (b > 0) document.body.style.setProperty('--bm-inst-b', `${b}px`);
    };
    new ResizeObserver(place).observe(this.inst);
    this.renderDock();
  }

  // ---------------------------------------------------------------- botonera

  /** Cada hueco de la botonera escucha una vez y hace lo que diga su botón de ahora. */
  private wireSlot(b: HTMLButtonElement, i: number) {
    const power = () => 0.5 - 0.5 * Math.cos(((performance.now() - this.charge.t0) / 1000) * 2.4);
    const word = (p: number) => (p > 0.86 ? tx('¡A tope!', 'Full!') : p > 0.5 ? tx('Fuerte', 'Strong') : tx('Flojito', 'Gentle'));
    const lb = () => b.querySelector<HTMLElement>('.bm-gb-lb')!;
    const paint = () => {
      if (!this.charge.on || this.charge.slot !== i) return;
      const p = power();
      b.style.setProperty('--pw', p.toFixed(3));
      const w = word(p);
      if (lb().textContent !== w) lb().textContent = w;
      b.classList.toggle('bm-max', p > 0.86);
      requestAnimationFrame(paint);
    };
    const release = (fire: boolean) => {
      if (!this.charge.on || this.charge.slot !== i) return;
      this.charge.on = false;
      const pw = power();
      b.classList.remove('bm-charging', 'bm-max');
      b.style.removeProperty('--pw');
      const s = this.specs[i];
      if (s) lb().textContent = s.label;
      if (fire) this.onThrow?.(Math.max(0.15, pw));
    };
    b.addEventListener('pointerdown', (e) => {
      const s = this.specs[i];
      if (!s || s.why) return;
      if (s.kind === 'down') {
        e.preventDefault();
        this.act(s.id);
      } else if (s.kind === 'hold') {
        e.preventDefault();
        b.setPointerCapture?.(e.pointerId);
        this.charge = { on: true, t0: performance.now(), slot: i };
        b.classList.add('bm-charging');
        lb().textContent = tx('Suelta', 'Release');
        paint();
      }
    });
    b.addEventListener('pointerup', () => release(true));
    b.addEventListener('pointercancel', () => release(false));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      const s = this.specs[i];
      if (!s) return;
      if (s.why) return this.toast(s.why, 1.8);
      if (!s.kind || s.kind === 'tap') this.act(s.id);
    });
  }

  private act(id: string) {
    switch (id) {
      case 'anchor':
        return this.onAnchor?.();
      case 'curry':
        return this.onCurry?.();
      case 'rig':
        return this.onCast?.();
      case 'jerk':
        return this.onJerk?.();
      case 'lift':
        return this.onLift?.();
      case 'lamp':
        return this.onLamp?.();
      case 'land':
        return this.onLand?.();
      case 'cut':
        return this.onBreak?.();
      case 'spool':
        return this.onSpool?.();
      case 'ctx':
        return this.ctx?.cb?.();
    }
  }

  /** Los botones que tocan ahora, según el modo y la fase de la pesca. */
  private dockSpecs(): (BtnSpec | null)[] {
    const out: (BtnSpec | null)[] = [null, null, null, null];
    const ctx = this.ctx;
    const ctxBtn = (): BtnSpec | null => (ctx ? { id: 'ctx', icon: ctxIcon(ctx.key), label: ctx.label, tone: ctx.gold ? 'gold' : 'blue', hot: ctx.gold } : null);
    // Grumete a bordo de un amigo: el timón, el ancla y el curry son del patrón.
    const crew = document.body.classList.contains('mp-crew');
    if (this.mode === 'sail') {
      if (crew) {
        out[0] = ctxBtn();
        return out;
      }
      out[0] = { id: 'anchor', icon: 'anchor', label: tx('Fondear', 'Anchor'), tone: 'orange', why: this.anchorable ? '' : this.anchorWhy };
      const sec = [ctxBtn(), this.curryable ? ({ id: 'curry', icon: 'troll', label: tx('Curry', 'Troll'), tone: 'teal' } as BtnSpec) : null].filter((s): s is BtnSpec => !!s);
      sec.forEach((s, i) => (out[i + 1] = s));
      return out;
    }
    if (this.mode !== 'anchor') return out;
    const ph = this.fish.phase;
    const L = this.lampUi;
    const lamp: BtnSpec | null = L.show
      ? {
          id: 'lamp',
          icon: 'lamp',
          label: L.on > 0 ? tx('Luz', 'Lit') : L.cool > 0 ? tx('Enfría', 'Cooling') : L.big ? tx('Foco', 'Lamp') : tx('Linterna', 'Torch'),
          tone: 'gold',
          why: L.on > 0 ? tx('El foco ya está encendido: espera a que lleguen los bancos', 'The lamp is already on: wait for the schools') : L.cool > 0 ? tx('El foco se está enfriando', 'The lamp is cooling down') : '',
          hot: L.hot && L.on <= 0 && L.cool <= 0,
          ring: L.on > 0 ? L.on : L.cool > 0 ? 1 - L.cool : undefined,
          glow: L.color,
        }
      : null;
    const lift: BtnSpec | null = crew ? null : { id: 'lift', icon: 'anchorUp', label: tx('Levar', 'Lift'), tone: 'slate' };
    if (this.fish.snag) {
      out[0] = { id: 'cut', icon: 'cut', label: tx('Romper', 'Break'), tone: 'red', hot: true };
      out[1] = lift;
    } else if (ph === 'landing') {
      out[0] = { id: 'land', icon: 'net', label: tx('Salabre', 'Net it'), tone: 'green', hot: true };
    } else if (ph === 'idle') {
      out[0] = { id: 'rig', icon: 'rig', label: tx('Bajar', 'Drop'), tone: 'orange' };
      out[1] = { id: 'rod', icon: 'rod', label: tx('Lanzar', 'Cast'), tone: 'blue', kind: 'hold' };
      out[2] = lamp;
      out[3] = lift;
    } else if (ph === 'fishing' || ph === 'casting') {
      out[0] = { id: 'jerk', icon: 'jerk', label: tx('Tirón', 'Jerk'), tone: 'blue', kind: 'down', why: ph === 'casting' ? tx('Espera a que caiga', 'Wait for it to land') : '' };
      out[1] = lamp;
      out[2] = lift;
      // Aparejo despegado del fondo: abrir el carrete para que vuelva a bajar.
      if (ph === 'fishing' && this.fish.spool) out[3] = { id: 'spool', icon: 'spool', label: tx('Soltar', 'Free spool'), tone: 'teal' };
    }
    // En la pelea (y con la ficha de captura) no hay botones: manda el carrete.
    return out;
  }

  /**
   * Flechas de la ventana de pesca: `show` las enseña (fondeado, sin pelea y con el timón en tu mano) y `hot`
   * hace latir la de la derecha (hay calamares a la vista más allá de lo que alcanza el aparejo).
   */
  setSlideUi(show: boolean, hot: boolean) {
    const key = `${show ? 1 : 0}${hot ? 1 : 0}`;
    if (key === this.slideKey) return;
    this.slideKey = key;
    for (const a of this.arrows) a.classList.toggle('bm-hidden', !show);
    this.arrows[0]?.classList.toggle('bm-hot', show && hot);
    if (!show) {
      this.slideDir = 0;
      for (const a of this.arrows) a.classList.remove('bm-press');
    }
  }

  /** Repinta la botonera solo si ha cambiado algo. */
  private renderDock() {
    const specs = this.dockSpecs();
    const key = specs.map((s) => (s ? `${s.id}|${s.label}|${s.tone}|${s.why ? 1 : 0}|${s.hot ? 1 : 0}|${s.ring === undefined ? '' : s.ring.toFixed(2)}|${s.glow ?? ''}|${s.icon}` : '-')).join(';');
    if (key === this.dockKey) return;
    this.dockKey = key;
    specs.forEach((s, i) => {
      const b = this.slots[i];
      const prev = this.specs[i];
      this.specs[i] = s;
      if (!s) {
        b.classList.add('bm-gone');
        return;
      }
      // Si se estaba cargando un lance y el botón cambia, se cancela.
      if (this.charge.on && this.charge.slot === i && (!prev || prev.id !== s.id)) {
        this.charge.on = false;
        b.classList.remove('bm-charging', 'bm-max');
      }
      b.classList.remove('bm-gone');
      b.className = `${i === 0 ? 'bm-gb bm-gb-xl' : 'bm-gb bm-gb-md'} bm-t-${s.tone}${s.why ? ' bm-dis' : ''}${s.hot ? ' bm-hot' : ''}${s.ring !== undefined ? ' bm-ringed' : ''}${this.charge.on && this.charge.slot === i ? ' bm-charging' : ''}`;
      b.setAttribute('aria-disabled', s.why ? 'true' : 'false');
      b.setAttribute('aria-label', s.label);
      if (!prev || prev.icon !== s.icon) b.querySelector('.bm-gb-ic')!.innerHTML = BI[s.icon];
      if (!(this.charge.on && this.charge.slot === i)) b.querySelector('.bm-gb-lb')!.textContent = s.label;
      if (s.ring !== undefined) b.style.setProperty('--ring', s.ring.toFixed(3));
      else b.style.removeProperty('--ring');
      if (s.glow) b.style.setProperty('--glow', s.glow);
      else b.style.removeProperty('--glow');
    });
  }

  // ---------------------------------------------------------------- teclado (PC)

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

  /** El mando en reposo: abajo, del lado contrario a la botonera (zurdos, al revés). */
  private placeRingIdle() {
    const s = this.ring.style;
    s.left = s.top = s.right = s.bottom = '';
  }

  setVisible(on: boolean) {
    this.root.style.display = on ? '' : 'none';
    if (!on) {
      this.timePop.classList.add('bm-hidden');
      this.bigMap.classList.add('bm-hidden');
    }
  }

  setMode(mode: HudMode) {
    this.mode = mode;
    this.root.classList.remove('bm-m-sail', 'bm-m-anchor', 'bm-m-curry');
    this.root.classList.add('bm-m-' + mode);
    this.root.classList.toggle('bm-anchored', mode === 'anchor');
    this.root.classList.toggle('bm-curry', mode === 'curry');
    this.curryBar.classList.toggle('bm-hidden', mode !== 'curry');
    this.hand.classList.toggle('bm-hidden', mode !== 'curry');
    this.reelEl.classList.toggle('bm-hidden', mode !== 'anchor' || this.root.classList.contains('bm-kit'));
    if (mode !== 'curry') this.setCue('');
    this.sonar.clear();
    this.hideCard();
    this.bigMap.classList.add('bm-hidden');
    this.fish = { phase: 'idle', snag: false, spool: false };
    this.slideDir = 0;
    this.setSlideUi(false, false);
    this.renderDock();
    this.placeRingIdle();
  }

  /** Con el carrete de la costa (kit): se oculta el carrete propio del prototipo. */
  setKit(on: boolean) {
    this.root.classList.toggle('bm-kit', on);
    this.reelEl.classList.toggle('bm-hidden', on || this.mode !== 'anchor');
  }

  setCurryable(on: boolean) {
    if (on === this.curryable) return;
    this.curryable = on;
    this.renderDock();
  }

  /** ¿Se puede fondear ahora? Si no, por qué (lo dice al tocar el botón). */
  setAnchorable(on: boolean, why = '') {
    if (on === this.anchorable && why === this.anchorWhy) return;
    this.anchorable = on;
    this.anchorWhy = on ? '' : why || tx('Para el barco para fondear', 'Stop the boat to anchor');
    this.renderDock();
  }

  /** Acción según dónde estás (descargar, astillero, nasa, soltar la potera); null la quita. */
  setAction(key: string | null, label = '', cb: (() => void) | null = null, gold = false) {
    if (!key) {
      if (this.ctx) {
        this.ctx = null;
        this.renderDock();
      }
      return;
    }
    if (this.ctx && this.ctx.key === key && this.ctx.label === label && this.ctx.gold === gold) {
      this.ctx.cb = cb;
      return;
    }
    this.ctx = { key, label, cb, gold };
    this.renderDock();
  }

  /** Botón del foco (fondeado): listo, encendido (lo que queda) o enfriándose. */
  setLamp(l: LampUi) {
    const q = (k: number) => Math.round(k * 40) / 40;
    const n = { ...l, on: q(l.on), cool: q(l.cool) };
    const o = this.lampUi;
    if (n.show === o.show && n.on === o.on && n.cool === o.cool && n.big === o.big && n.hot === o.hot && n.color === o.color) return;
    this.lampUi = n;
    this.renderDock();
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
      const land = main === 'land';
      this.curryMain.className = `bm-gb bm-gb-xl bm-curry-main ${land ? 'bm-t-green bm-hot' : 'bm-t-slate'}`;
      this.curryMain.innerHTML = `<span class="bm-gb-ic">${land ? BI.net : BI.reel}</span><span class="bm-gb-lb">${land ? tx('Salabre', 'Net it') : tx('Recoger', 'Reel in')}</span>`;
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

  /** Lecturas de la sonda: profundidad del fondo, velocidad, tipo de fondo (con su color) y temperatura del agua. */
  readouts(depth: number, knots: number, bottom: string, bottomKey = '', tempC: number | null = null) {
    const d = depth.toFixed(1);
    if (this.depthEl.textContent !== d) this.depthEl.textContent = d;
    const k = knots.toFixed(1);
    if (this.speedEl.textContent !== k) this.speedEl.textContent = k;
    if (this.bottomEl.textContent !== bottom) this.bottomEl.textContent = bottom;
    if (bottomKey !== this.bottomKey) {
      this.bottomKey = bottomKey;
      this.bottomEl.className = 'bm-read-b' + (bottomKey ? ' bm-bt-' + bottomKey : '');
    }
    const t = tempC === null ? '' : `${Math.round(tempC)}°C`;
    if (this.tempEl.textContent !== t) this.tempEl.textContent = t;
  }

  setHint(text: string | null) {
    const t = text ?? '';
    if (t === this.hintTxt) return;
    this.hintTxt = t;
    if (t) this.hint.textContent = t;
    this.hint.classList.toggle('bm-on', !!t);
  }

  /** Hora de la salida (y la fase del día) en el reloj de arriba. */
  setClock(min: number) {
    const h = Math.floor(min / 60);
    const m = Math.floor(min % 60);
    const t = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    if (t === this.clockTxt) return;
    this.clockTxt = t;
    this.clockT.textContent = t;
    const phase = h < 19 || (h === 19 && m < 30) ? tx('tarde', 'afternoon') : h < 21 ? tx('hora buena', 'prime time') : tx('noche', 'night');
    if (this.clockP.textContent !== phase) this.clockP.textContent = phase;
    this.clockEl.dataset.phase = h < 19 || (h === 19 && m < 30) ? 'day' : h < 21 ? 'dusk' : 'night';
  }

  /** Pasar el tiempo: si se puede (y por qué no) y si está pasando ahora. */
  setWarp(w: WarpUi) {
    const key = `${w.why}|${Math.min(60, Math.floor(w.room))}|${w.active}`;
    this.warp = w;
    if (key === this.warpKey) return;
    this.warpKey = key;
    this.clockEl.classList.toggle('bm-warping', w.active);
    // Bloqueado (salida con amigos, pelea...): el botón se ve apagado y el panel dice por qué.
    this.clockEl.classList.toggle('bm-warp-off', !!w.why && !w.active);
    this.root.classList.toggle('bm-warp', w.active);
    const mins = [30, 60];
    this.warpBtns.forEach((b, i) => {
      const off = !!w.why || w.active || w.room < Math.min(mins[i], 10);
      b.setAttribute('aria-disabled', off ? 'true' : 'false');
      b.classList.toggle('bm-dis', off);
    });
    this.warpWhy.textContent = w.active ? tx('Pasando el tiempo...', 'Passing time...') : w.why || (w.room < 60 ? tx(`Ya casi es noche cerrada: quedan ${Math.floor(w.room)} min de salida`, `It is almost full night: ${Math.floor(w.room)} min left`) : '');
  }

  private toggleTime() {
    const open = this.timePop.classList.contains('bm-hidden');
    this.timePop.classList.toggle('bm-hidden', !open);
    if (open) this.setWarp(this.warp);
  }

  /** Nevera en la barra de arriba (piezas / capacidad). */
  setCooler(n: number, cap: number) {
    const t = `${n}/${cap}`;
    if (t === this.coolTxt) return;
    this.coolTxt = t;
    this.coolEl.textContent = t;
    this.coolEl.parentElement!.classList.toggle('bm-full', n >= cap);
  }

  /** Insignia en la nevera: encargos hechos por cobrar (vacío la quita). */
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

  /** Estado de la pesca fondeado (para la botonera y el carrete del prototipo). */
  fishControls(o: { phase: string; snag: boolean; spool?: boolean; onLand: () => void; onBreak: () => void; zone: { lo: number; hi: number } | null }) {
    this.onLand = o.onLand;
    this.onBreak = o.onBreak;
    const spool = !!o.spool;
    if (o.phase !== this.fish.phase || o.snag !== this.fish.snag || spool !== this.fish.spool) {
      this.fish = { phase: o.phase, snag: o.snag, spool };
      this.renderDock();
    }
    if (this.root.classList.contains('bm-kit')) return;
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

  toast(text: string, secs = 1.6) {
    this.toastEl.textContent = text;
    this.toastEl.classList.remove('bm-on');
    void this.toastEl.offsetWidth;
    this.toastEl.classList.add('bm-on');
    this.root.classList.add('bm-toasting');
    this.toastT = secs;
  }

  tick(dt: number) {
    this.mpT -= dt;
    if (this.mpT <= 0) {
      this.mpT = 0.5;
      // Marcador y botón del chat de la salida con amigos (src/boat/mp) se mudan aquí cuando aparecen.
      for (const sel of ['.mp-board', '.mp-chatbtn']) {
        const b = document.querySelector(sel);
        if (b && b.parentElement !== this.mpSlot) this.mpSlot.appendChild(b);
      }
      // El grumete no lleva timón: el mando, el ancla y el curry desaparecen.
      const crew = document.body.classList.contains('mp-crew');
      if (crew !== this.crew) {
        this.crew = crew;
        this.root.classList.toggle('bm-crew', crew);
        this.renderDock();
      }
    }
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) {
        this.toastEl.classList.remove('bm-on');
        this.root.classList.remove('bm-toasting');
      }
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

  // ---------------------------------------------------------------- mapa

  /** Relieve de la costa (una vez): tierra en ocres y el mar más oscuro cuanto más hondo. */
  private renderMapBase(): HTMLCanvasElement {
    const W = 360;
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
          r = 214 - 70 * k;
          g = 190 - 50 * k;
          b = 128 - 36 * k;
        } else {
          const d = Math.min(1, -h / 30);
          r = 64 - 52 * d;
          g = 182 - 118 * d;
          b = 200 - 72 * d;
        }
        const o = (j * W + i) * 4;
        img.data[o] = r;
        img.data[o + 1] = g;
        img.data[o + 2] = b;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return cv;
  }

  private mapCtx: CanvasRenderingContext2D | null = null;
  private mpSlot!: HTMLElement;
  private mpT = 0;
  private crew = false;

  /** Minimapa alrededor del barco (y el mapa grande si está abierto). */
  drawMap(x: number, z: number, heading: number, marks: { x: number; z: number }[], more?: MapExtras) {
    this.lastMap = { x, z, heading, marks, more };
    if (!this.bigMap.classList.contains('bm-hidden')) this.paintBig();
    if (this.mode !== 'sail' || this.mini.offsetParent === null) return;
    const ctx = (this.mapCtx ??= this.mapCv.getContext('2d')!);
    const S = this.mapCv.width;
    const B = this.mapBase;
    // Metros → píxeles del relieve y del minimapa.
    const bx = ((x - MAP.x0) / (MAP.x1 - MAP.x0)) * B.width;
    const by = ((MAP.z1 - z) / (MAP.z1 - MAP_Z0)) * B.height;
    const rb = (MINI_R / (MAP.x1 - MAP.x0)) * B.width;
    ctx.save();
    const k = S / (2 * MINI_R);
    const P = (xx: number, zz: number): [number, number] => [S / 2 + (xx - x) * k, S / 2 - (zz - z) * k];
    // Fuera del relieve: mar abierto al norte, tierra al sur (la costa).
    ctx.fillStyle = '#0c4080';
    ctx.fillRect(0, 0, S, S);
    const south = P(x, MAP_Z0)[1];
    if (south < S) {
      ctx.fillStyle = '#c9ad74';
      ctx.fillRect(0, south, S, S - south);
    }
    ctx.drawImage(B, bx - rb, by - rb, rb * 2, rb * 2, 0, 0, S, S);
    this.marks(ctx, P, marks, more, 1.4);
    // El barco en el centro.
    ctx.translate(S / 2, S / 2);
    ctx.rotate(heading);
    this.arrow(ctx, 1.5);
    ctx.restore();
  }

  private paintBig() {
    const m = this.lastMap;
    const cv = this.bigCv;
    const ctx = cv.getContext('2d')!;
    ctx.drawImage(this.mapBase, 0, 0);
    if (!m) return;
    const W = cv.width;
    const H = cv.height;
    const P = (xx: number, zz: number): [number, number] => [((xx - MAP.x0) / (MAP.x1 - MAP.x0)) * W, ((MAP.z1 - zz) / (MAP.z1 - MAP_Z0)) * H];
    this.marks(ctx, P, m.marks, m.more, 1);
    ctx.save();
    const [px, py] = P(m.x, m.z);
    ctx.translate(px, py);
    ctx.rotate(m.heading);
    this.arrow(ctx, 1.2);
    ctx.restore();
  }

  /** Capturas, trasmallos, nasas, puerto y los otros barcos. */
  private marks(ctx: CanvasRenderingContext2D, P: (x: number, z: number) => [number, number], marks: { x: number; z: number }[], more: MapExtras | undefined, s: number) {
    ctx.lineWidth = 1.2 * s;
    ctx.strokeStyle = '#0b1c2b';
    ctx.fillStyle = '#ffffff';
    for (const mk of marks) {
      const [a, b] = P(mk.x, mk.z);
      ctx.beginPath();
      ctx.arc(a, b, 2.4 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (!more) return;
    ctx.save();
    ctx.strokeStyle = '#ff5a4a';
    ctx.lineWidth = 2 * s;
    ctx.setLineDash([3 * s, 2 * s]);
    for (const n of more.nets) {
      const [a, b] = P(n.ax, n.az);
      const [c, d] = P(n.bx, n.bz);
      ctx.beginPath();
      ctx.moveTo(a, b);
      ctx.lineTo(c, d);
      ctx.stroke();
    }
    ctx.restore();
    ctx.lineWidth = 1.2 * s;
    ctx.strokeStyle = '#0b1c2b';
    for (const q of more.pots) {
      const [a, b] = P(q.x, q.z);
      ctx.fillStyle = q.done ? '#7d8a93' : '#ffd84a';
      ctx.fillRect(a - 2.5 * s, b - 2.5 * s, 5 * s, 5 * s);
      ctx.strokeRect(a - 2.5 * s, b - 2.5 * s, 5 * s, 5 * s);
    }
    if (more.port) {
      const [a, b] = P(more.port.x, more.port.z);
      ctx.fillStyle = '#0b1c2b';
      ctx.strokeStyle = '#ffd56a';
      ctx.lineWidth = 1.5 * s;
      ctx.beginPath();
      ctx.arc(a, b, 5.5 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffd56a';
      ctx.font = `bold ${8 * s}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('P', a, b + 0.5);
    }
    ctx.lineWidth = 1.2 * s;
    ctx.strokeStyle = '#0b1c2b';
    for (const r of more.rivals) {
      const [a, b] = P(r.x, r.z);
      ctx.fillStyle = '#5fb8ff';
      ctx.beginPath();
      ctx.arc(a, b, 3.2 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Amigos: rombo verde con borde blanco (los de la IA son círculos azules). El destino, con línea.
    for (const f of more.friends ?? []) {
      const [a, b] = P(f.x, f.z);
      if (f.pin && this.lastMap) {
        const [ma, mb] = P(this.lastMap.x, this.lastMap.z);
        ctx.save();
        ctx.strokeStyle = '#3fdc7e';
        ctx.lineWidth = 1.6 * s;
        ctx.setLineDash([4 * s, 3 * s]);
        ctx.beginPath();
        ctx.moveTo(ma, mb);
        ctx.lineTo(a, b);
        ctx.stroke();
        ctx.restore();
      }
      const r = (f.pin ? 5.4 : 4.4) * s;
      ctx.fillStyle = '#3fdc7e';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5 * s;
      ctx.beginPath();
      ctx.moveTo(a, b - r);
      ctx.lineTo(a + r, b);
      ctx.lineTo(a, b + r);
      ctx.lineTo(a - r, b);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  private arrow(ctx: CanvasRenderingContext2D, s: number) {
    ctx.fillStyle = '#ff8a3d';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.moveTo(0, -8 * s);
    ctx.lineTo(5 * s, 6 * s);
    ctx.lineTo(0, 3 * s);
    ctx.lineTo(-5 * s, 6 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  dispose() {
    window.removeEventListener('keydown', this.kd);
    window.removeEventListener('keyup', this.ku);
    this.root.remove();
  }
}

/** Icono de la acción según dónde estás. */
function ctxIcon(key: string): BoatIcon {
  if (key.startsWith('pot')) return 'pot';
  if (key === 'unload') return 'unload';
  if (key === 'yard') return 'wrench';
  if (key === 'snag') return 'hook';
  if (key === 'lamp' || key === 'torch') return 'lamp';
  return 'anchor';
}
