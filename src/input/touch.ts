import { MAX_LET_OUT } from '../sim/fishing';

/**
 * Controles táctiles:
 * - Carrete: deslizador vertical. Cuanto más arriba, más rápido recoges. Al soltarlo vuelve a cero
 *   (así las pausas del egging son instantáneas). Por debajo del cero hay una zona para
 *   SOLTAR hilo (carrete abierto): cuanto más abajo, más rápido sale.
 * - Deslizar hacia arriba en la escena: lance (en reposo) o tirón (pescando). Alternativa al acelerómetro.
 */
export class ReelSlider {
  /** Posición del deslizador: 0..1 recogiendo, -1..0 soltando hilo. */
  value = 0;
  /** Vueltas acumuladas de la manivela (para animar el carrete 3D y los clics). */
  turns = 0;
  /** Velocidad máxima de recogida (m/s). */
  maxSpeed = 1.6;
  /** Parte del recorrido reservada a la zona de soltar. */
  outFrac = 0.2;
  private active = false;
  private pointer = -1;
  private band: { lo: number; hi: number } | null = null;
  private bandShow = { lo: 0, hi: 0 };
  private bandEl: HTMLElement | null = null;
  private outEl: HTMLElement | null = null;

  constructor(
    private track: HTMLElement,
    private knob: HTMLElement,
    private fill: HTMLElement,
    private label: HTMLElement,
  ) {
    track.addEventListener('pointerdown', (e) => {
      track.setPointerCapture(e.pointerId);
      this.pointer = e.pointerId;
      this.active = true;
      this.setFrom(e);
      e.preventDefault();
    });
    track.addEventListener('pointermove', (e) => {
      if (this.active && e.pointerId === this.pointer) this.setFrom(e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return;
      this.active = false;
      this.pointer = -1;
    };
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
  }

  /** Medidas del recorrido en px desde abajo (centro del mando). */
  private geo() {
    const r = this.track.getBoundingClientRect();
    const knobH = this.knob.offsetHeight;
    const pad = 5;
    const Z = Math.round(r.height * this.outFrac);
    const zero = pad + knobH / 2 + Z;
    const U = Math.max(1, r.height - pad - knobH / 2 - zero);
    return { r, knobH, pad, Z, zero, U };
  }

  private centerFor(v: number) {
    const g = this.geo();
    return v >= 0 ? g.zero + v * g.U : g.zero + v * g.Z;
  }

  private setFrom(e: PointerEvent) {
    const g = this.geo();
    const c = g.r.bottom - e.clientY;
    const v = c >= g.zero ? (c - g.zero) / g.U : (c - g.zero) / g.Z;
    this.value = Math.max(-1, Math.min(1, v));
  }

  /** Metros por segundo: positivo recogiendo (curva suave), negativo soltando hilo. */
  get speed(): number {
    return this.value >= 0 ? Math.pow(this.value, 1.4) * this.maxSpeed : this.value * MAX_LET_OUT;
  }

  /** Franja buena de velocidad (m/s) durante la pelea; null para ocultarla. */
  setBand(band: { lo: number; hi: number } | null) {
    this.band = band;
  }

  /** Posición del deslizador (-1..1) que da esta velocidad. */
  valueFor(speed: number): number {
    if (speed < 0) return Math.max(-1, speed / MAX_LET_OUT);
    return Math.pow(Math.min(1, speed / this.maxSpeed), 1 / 1.4);
  }

  /** -1 por debajo de la franja (flojo), 0 dentro, 1 por encima (se raja). */
  get zone(): -1 | 0 | 1 {
    if (!this.band) return 0;
    const sp = this.speed;
    return sp < this.band.lo - 0.02 ? -1 : sp > this.band.hi + 0.02 ? 1 : 0;
  }

  update(dt: number): number {
    if (!this.bandEl) this.bandEl = this.track.querySelector('#reelBand');
    if (!this.outEl) this.outEl = this.track.querySelector('#reelOut');
    // Al soltar el dedo vuelve al cero, venga de arriba o de abajo.
    if (!this.active && this.value !== 0) {
      this.value = this.value > 0 ? Math.max(0, this.value - dt * 6) : Math.min(0, this.value + dt * 6);
    }
    const g = this.geo();
    const c = this.centerFor(this.value);
    this.knob.style.transform = `translateY(${-(c - (g.pad + g.knobH / 2))}px)`;
    this.fill.style.bottom = `${g.zero}px`;
    this.fill.style.height = `${Math.max(0, c - g.zero)}px`;
    if (this.outEl) {
      this.outEl.style.height = `${g.zero - g.knobH / 2 + 2}px`;
      this.outEl.classList.toggle('on', this.value < -0.05);
    }
    const sp = this.speed;
    this.label.textContent = sp < -0.05 ? `−${(-sp).toFixed(1)}` : sp < 0.05 ? '0' : sp.toFixed(1);
    this.knob.classList.toggle('out', sp < -0.05);
    // Franja verde: se mueve suave para que dé tiempo a seguirla.
    if (this.bandEl) {
      this.bandEl.classList.toggle('hidden', !this.band);
      if (this.band) {
        const k = 1 - Math.exp(-10 * dt);
        this.bandShow.lo += (this.valueFor(this.band.lo) - this.bandShow.lo) * k;
        this.bandShow.hi += (this.valueFor(this.band.hi) - this.bandShow.hi) * k;
        const lo = this.centerFor(this.bandShow.lo) - g.knobH / 2;
        const hi = this.centerFor(this.bandShow.hi) + g.knobH / 2;
        this.bandEl.style.bottom = `${Math.max(0, lo)}px`;
        this.bandEl.style.height = `${Math.max(6, Math.min(g.r.height, hi) - Math.max(0, lo))}px`;
      }
      const z = this.zone;
      this.knob.classList.toggle('over', z === 1);
      this.knob.classList.toggle('under', z === -1);
      this.knob.classList.toggle('good', !!this.band && z === 0);
    }
    this.turns += (sp / 0.75) * dt;
    return sp;
  }
}

/**
 * Freno del carrete: deslizador vertical pequeño junto al de recoger. Se queda donde lo dejas.
 * Se puede tocar en mitad de la pelea sin soltar el pulgar del todo.
 */
export class DragSlider {
  readonly min = 0.3;
  readonly max = 2.5;
  enabled = true;
  onChange: ((kg: number) => void) | null = null;
  onCommit: (() => void) | null = null;
  private pointer = -1;

  constructor(
    private track: HTMLElement,
    private knob: HTMLElement,
    private fill: HTMLElement,
    private label: HTMLElement,
    public value: number,
  ) {
    track.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      track.setPointerCapture(e.pointerId);
      this.pointer = e.pointerId;
      this.setFrom(e);
      e.preventDefault();
    });
    track.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.pointer) this.setFrom(e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return;
      this.pointer = -1;
      this.onCommit?.();
    };
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
    requestAnimationFrame(() => this.render());
  }

  set(kg: number) {
    this.value = Math.max(this.min, Math.min(this.max, kg));
    this.render();
  }

  private setFrom(e: PointerEvent) {
    const r = this.track.getBoundingClientRect();
    const knobH = this.knob.offsetHeight;
    const usable = Math.max(1, r.height - knobH - 6);
    const k = Math.max(0, Math.min(1, (r.bottom - 3 - knobH / 2 - e.clientY) / usable));
    const kg = Math.round((this.min + k * (this.max - this.min)) * 10) / 10;
    if (kg !== this.value) {
      this.value = kg;
      this.render();
      this.onChange?.(kg);
    }
  }

  render() {
    const r = this.track.getBoundingClientRect();
    const knobH = this.knob.offsetHeight;
    const usable = Math.max(0, r.height - knobH - 6);
    const k = (this.value - this.min) / (this.max - this.min);
    this.knob.style.transform = `translateY(${-k * usable}px)`;
    this.fill.style.height = `${k * 100}%`;
    this.label.textContent = this.value.toFixed(1);
  }
}

/** Deslizar hacia arriba: devuelve la potencia (0..1) según la velocidad del gesto. */
export class SwipeInput {
  onSwipe: ((power: number) => void) | null = null;
  private start: { x: number; y: number; t: number } | null = null;

  constructor(el: HTMLElement) {
    el.addEventListener('pointerdown', (e) => {
      this.start = { x: e.clientX, y: e.clientY, t: performance.now() };
    });
    el.addEventListener('pointerup', (e) => {
      if (!this.start) return;
      const dy = this.start.y - e.clientY;
      const dt = Math.max(16, performance.now() - this.start.t);
      this.start = null;
      if (dy < 40) return;
      const v = dy / dt; // px/ms
      this.onSwipe?.(Math.min(1, Math.max(0.15, v / 2.2)));
    });
    el.addEventListener('pointercancel', () => (this.start = null));
  }
}
