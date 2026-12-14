import { tx } from '../i18n';
import { MAP, heightAt } from './coast';
import { Sonar } from './sonar';
import { FishView } from './fishView';
import './boat.css';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

const MAP_Z0 = -170;
/** Flecha de volver (mismo trazo que los iconos del juego). */
const BACK_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12H5M11 5.5L4.5 12l6.5 6.5"/></svg>';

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
  onJerk: (() => void) | null = null;
  onLift: (() => void) | null = null;
  onKeep: (() => void) | null = null;

  private depthEl: HTMLElement;
  private speedEl: HTMLElement;
  private bottomEl: HTMLElement;
  private hint: HTMLElement;
  private anchorBtn: HTMLButtonElement;
  private sail: HTMLElement[] = [];
  private fish: HTMLDivElement;
  private castBtn: HTMLButtonElement;
  private jerkBtn: HTMLButtonElement;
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
    el('div', 'bm-tag', root, tx('Barco · en desarrollo', 'Boat · in development'));

    // Mapa pequeño de la costa.
    const map = el('div', 'bm-panel bm-map', root);
    this.mapCv = el('canvas', '', map);
    this.mapBase = this.renderMapBase();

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

    // Pesca fondeado.
    this.fish = el('div', 'bm-fish bm-hidden', root);
    const fv = el('div', 'bm-panel bm-fishview', this.fish);
    fv.appendChild(this.fishView.el);
    const bar = el('div', 'bm-fishbar', this.fish);
    this.castBtn = el('button', 'bm-btn bm-cta', bar, tx('Lanzar', 'Cast'));
    this.castBtn.addEventListener('click', () => {
      if (this.castMode === 'land') this.onLand?.();
      else if (this.castMode === 'snag') this.onBreak?.();
      else this.onCast?.();
    });
    this.jerkBtn = el('button', 'bm-btn', bar, tx('Tirón', 'Jerk'));
    this.jerkBtn.addEventListener('pointerdown', () => this.onJerk?.());
    const lift = el('button', 'bm-btn', bar, tx('Levar ancla', 'Lift anchor'));
    lift.addEventListener('click', () => this.onLift?.());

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
    this.ring.style.top = 'calc(100% - 110px - var(--sb))';
    this.ring.style.opacity = '0.55';
  }

  setVisible(on: boolean) {
    this.root.style.display = on ? '' : 'none';
  }

  setMode(mode: 'sail' | 'anchor') {
    for (const e of this.sail) e.classList.toggle('bm-hidden', mode !== 'sail');
    this.fish.classList.toggle('bm-hidden', mode !== 'anchor');
    this.root.classList.toggle('bm-anchored', mode === 'anchor');
    if (mode !== 'anchor') this.hideCard();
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
      this.castBtn.textContent = mode === 'land' ? tx('Salabre', 'Net it') : mode === 'snag' ? tx('Romper', 'Break off') : tx('Lanzar', 'Cast');
    }
    this.castBtn.disabled = mode === 'cast' && o.phase !== 'idle';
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

  showCatch(c: { species: string; weightG: number; mantleCm: number; depth: number }) {
    const card = this.card;
    card.innerHTML = '';
    el('h3', '', card, tx('Captura', 'Catch'));
    el('div', 'bm-sp', card, c.species);
    el('div', 'bm-w', card, c.weightG >= 1000 ? `${(c.weightG / 1000).toFixed(2)} kg` : `${Math.round(c.weightG)} g`);
    const at = tx(`a ${c.depth.toFixed(1)} m`, `at ${c.depth.toFixed(1)} m`);
    el('div', 'bm-meta', card, c.mantleCm > 0 ? `${tx('Manto', 'Mantle')} ${c.mantleCm.toFixed(0)} cm · ${at}` : at);
    const row = el('div', 'bm-row', card);
    const keep = el('button', 'bm-btn bm-cta', row, tx('Seguir pescando', 'Keep fishing'));
    keep.addEventListener('click', () => this.onKeep?.());
    const lift = el('button', 'bm-btn', row, tx('Levar ancla', 'Lift anchor'));
    lift.addEventListener('click', () => this.onLift?.());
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

  drawMap(x: number, z: number, heading: number, marks: { x: number; z: number }[]) {
    const ctx = this.mapCv.getContext('2d')!;
    const W = this.mapCv.width;
    const H = this.mapCv.height;
    ctx.drawImage(this.mapBase, 0, 0);
    const px = (xx: number) => ((xx - MAP.x0) / (MAP.x1 - MAP.x0)) * W;
    const pz = (zz: number) => ((MAP.z1 - zz) / (MAP.z1 - MAP_Z0)) * H;
    ctx.fillStyle = '#ffd23a';
    for (const m of marks) {
      ctx.beginPath();
      ctx.arc(px(m.x), pz(m.z), 2.2, 0, Math.PI * 2);
      ctx.fill();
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
