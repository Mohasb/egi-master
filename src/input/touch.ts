import { MAX_LET_OUT } from '../sim/fishing';
import { tx } from '../i18n';

/** Cuánto se mueve el carrete por cada px de dedo (menos de 1 = menos sensible). */
const REEL_GAIN = 0.85;
/** Zona muerta horizontal antes de tocar el freno (px) y kg por px a partir de ahí. */
const BRAKE_DEAD = 22;
const BRAKE_KG_PX = 0.011;

/**
 * Mando único del carrete (una mano):
 * - Arriba/abajo desde donde pongas el dedo: recoger (más arriba, más rápido) o soltar hilo.
 *   Al levantar el dedo vuelve a cero: las pausas del egging son instantáneas.
 * - Izquierda/derecha: aflojar o apretar el freno (con zona muerta, para no tocarlo sin querer).
 */
export class ReelPad {
  /** Posición del carrete: 0..1 recogiendo, -1..0 soltando hilo. */
  value = 0;
  turns = 0;
  maxSpeed = 1.6;
  outFrac = 0.2;
  readonly minDrag = 0.3;
  readonly maxDrag = 2.5;
  drag: number;
  onDragChange: ((kg: number) => void) | null = null;
  onDragCommit: (() => void) | null = null;
  private active = false;
  private pointer = -1;
  private g0 = { x: 0, y: 0, pos: 0, drag: 0 };
  private dx = 0;
  private band: { lo: number; hi: number } | null = null;
  private bandShow = { lo: 0, hi: 0 };
  private el: Record<string, HTMLElement> = {};
  private gauge: { root: HTMLElement; band: HTMLElement; needle: HTMLElement; txt: HTMLElement } | null = null;

  constructor(private pad: HTMLElement, drag: number) {
    this.drag = drag;
    for (const id of ['reelKnob', 'reelFill', 'reelSpeed', 'reelBand', 'reelOut', 'brakeFill', 'brakeVal', 'brake'])
      this.el[id] = document.getElementById(id)!;
    pad.addEventListener('pointerdown', (e) => {
      pad.setPointerCapture(e.pointerId);
      this.pointer = e.pointerId;
      this.active = true;
      this.g0 = { x: e.clientX, y: e.clientY, pos: this.centerFor(this.value), drag: this.drag };
      this.dx = 0;
      e.preventDefault();
    });
    pad.addEventListener('pointermove', (e) => {
      if (!this.active || e.pointerId !== this.pointer) return;
      const g = this.geo();
      // Vertical: carrete.
      const c = this.g0.pos + (this.g0.y - e.clientY) * REEL_GAIN;
      const v = c >= g.zero ? (c - g.zero) / g.U : (c - g.zero) / g.Z;
      this.value = Math.max(-1, Math.min(1, v));
      // Horizontal: freno.
      const dx = e.clientX - this.g0.x;
      this.dx = dx;
      const eff = Math.sign(dx) * Math.max(0, Math.abs(dx) - BRAKE_DEAD);
      const kg = Math.round(Math.max(this.minDrag, Math.min(this.maxDrag, this.g0.drag + eff * BRAKE_KG_PX)) * 10) / 10;
      if (kg !== this.drag) {
        this.drag = kg;
        this.onDragChange?.(kg);
      }
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return;
      this.active = false;
      this.pointer = -1;
      this.dx = 0;
      if (this.drag !== this.g0.drag) this.onDragCommit?.();
    };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
  }

  setDrag(kg: number) {
    this.drag = Math.max(this.minDrag, Math.min(this.maxDrag, kg));
  }

  /** Está el freno soltando hilo (se marca en la barra). */
  set slipping(v: boolean) {
    this.el.brake.classList.toggle('slipping', v);
  }

  private geo() {
    const r = this.pad.getBoundingClientRect();
    const knobH = this.el.reelKnob.offsetHeight;
    const top = this.el.brake.offsetHeight + 8;
    const pad = 6;
    const H = r.height - top;
    const Z = Math.round(H * this.outFrac);
    const zero = pad + knobH / 2 + Z;
    const U = Math.max(1, H - pad - knobH / 2 - zero);
    return { r, knobH, pad, Z, zero, U, H };
  }

  private centerFor(v: number) {
    const g = this.geo();
    return v >= 0 ? g.zero + v * g.U : g.zero + v * g.Z;
  }

  get speed(): number {
    return this.value >= 0 ? Math.pow(this.value, 1.4) * this.maxSpeed : this.value * MAX_LET_OUT;
  }

  setBand(band: { lo: number; hi: number } | null) {
    this.band = band;
  }

  valueFor(speed: number): number {
    if (speed < 0) return Math.max(-1, speed / MAX_LET_OUT);
    return Math.pow(Math.min(1, speed / this.maxSpeed), 1 / 1.4);
  }

  get zone(): -1 | 0 | 1 {
    if (!this.band) return 0;
    const sp = this.speed;
    return sp < this.band.lo - 0.02 ? -1 : sp > this.band.hi + 0.02 ? 1 : 0;
  }

  update(dt: number): number {
    // Sin dedo vuelve a cero, venga de arriba o de abajo.
    if (!this.active && this.value !== 0) {
      this.value = this.value > 0 ? Math.max(0, this.value - dt * 6) : Math.min(0, this.value + dt * 6);
    }
    const g = this.geo();
    const c = this.centerFor(this.value);
    const E = this.el;
    const shift = Math.max(-26, Math.min(26, this.dx * 0.5));
    E.reelKnob.style.transform = `translate(${shift}px, ${-(c - (g.pad + g.knobH / 2))}px)`;
    E.reelFill.style.bottom = `${g.zero}px`;
    E.reelFill.style.height = `${Math.max(0, c - g.zero)}px`;
    E.reelOut.style.height = `${g.zero - g.knobH / 2 + 2}px`;
    E.reelOut.classList.toggle('on', this.value < -0.05);
    const sp = this.speed;
    E.reelSpeed.textContent = sp < -0.05 ? `−${(-sp).toFixed(1)}` : sp < 0.05 ? '0' : sp.toFixed(1);
    E.reelKnob.classList.toggle('out', sp < -0.05);
    // Freno.
    const k = (this.drag - this.minDrag) / (this.maxDrag - this.minDrag);
    E.brakeFill.style.width = `${k * 100}%`;
    E.brakeVal.textContent = `${this.drag.toFixed(1)} kg`;
    E.brake.classList.toggle('touching', this.active && Math.abs(this.dx) > BRAKE_DEAD);
    // Franja buena.
    E.reelBand.classList.toggle('hidden', !this.band);
    if (this.band) {
      const kk = 1 - Math.exp(-10 * dt);
      this.bandShow.lo += (this.valueFor(this.band.lo) - this.bandShow.lo) * kk;
      this.bandShow.hi += (this.valueFor(this.band.hi) - this.bandShow.hi) * kk;
      const lo = this.centerFor(this.bandShow.lo) - g.knobH / 2;
      const hi = this.centerFor(this.bandShow.hi) + g.knobH / 2;
      E.reelBand.style.bottom = `${Math.max(0, lo)}px`;
      E.reelBand.style.height = `${Math.max(6, Math.min(g.H, hi) - Math.max(0, lo))}px`;
    }
    const z = this.zone;
    E.reelKnob.classList.toggle('over', z === 1);
    E.reelKnob.classList.toggle('under', z === -1);
    E.reelKnob.classList.toggle('good', !!this.band && z === 0);
    this.updateGauge();
    this.turns += (sp / 0.75) * dt;
    return sp;
  }

  private updateGauge() {
    if (!this.gauge) {
      const root = document.getElementById('reelGauge');
      if (!root) return;
      this.gauge = { root, band: root.querySelector('.g-band')!, needle: root.querySelector('.g-needle')!, txt: root.querySelector('.g-txt')! };
    }
    const G = this.gauge;
    G.root.classList.toggle('hidden', !this.band);
    if (!this.band) return;
    const min = -MAX_LET_OUT;
    const max = this.maxSpeed;
    const toV = (x: number) => (x >= 0 ? Math.pow(x, 1.4) * max : x * MAX_LET_OUT);
    const pct = (v: number) => ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * 100;
    const loV = toV(this.bandShow.lo);
    const hiV = toV(this.bandShow.hi);
    G.band.style.left = `${pct(loV)}%`;
    G.band.style.width = `${Math.max(4, pct(hiV) - pct(loV))}%`;
    G.needle.style.left = `${pct(this.speed)}%`;
    const z = this.zone;
    G.root.dataset.zone = z === 1 ? 'over' : z === -1 ? 'under' : 'good';
    G.txt.textContent = z === 1 ? tx('Más despacio', 'Slow down') : z === -1 ? tx('Recoge más', 'Reel faster') : tx('Bien', 'Good');
  }
}

/** Deslizar hacia arriba: devuelve la potencia (0..1) según la velocidad del gesto. */
export class SwipeInput {
  /** power 0..1 y ángulo del gesto (rad, + a la derecha). */
  onSwipe: ((power: number, angle: number) => void) | null = null;
  /** Mientras se arrastra hacia arriba: ángulo para apuntar (null al soltar). */
  onAim: ((angle: number | null) => void) | null = null;
  private start: { x: number; y: number; t: number } | null = null;

  constructor(el: HTMLElement) {
    el.addEventListener('pointerdown', (e) => {
      this.start = { x: e.clientX, y: e.clientY, t: performance.now() };
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.start) return;
      const dy = this.start.y - e.clientY;
      if (dy > 25) this.onAim?.(Math.atan2(e.clientX - this.start.x, dy));
    });
    el.addEventListener('pointerup', (e) => {
      if (!this.start) return;
      this.onAim?.(null);
      const dy = this.start.y - e.clientY;
      const ang = Math.atan2(e.clientX - this.start.x, Math.max(1, dy));
      const dt = Math.max(16, performance.now() - this.start.t);
      this.start = null;
      if (dy < 40) return;
      const v = dy / dt; // px/ms
      this.onSwipe?.(Math.min(1, Math.max(0.15, v / 2.2)), ang);
    });
    el.addEventListener('pointercancel', () => {
      this.start = null;
      this.onAim?.(null);
    });
  }
}
