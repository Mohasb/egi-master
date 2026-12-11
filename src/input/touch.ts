import { MAX_LET_OUT } from '../sim/fishing';

/** Cuánto se mueve el mando por cada px de dedo (menos de 1 = menos sensible). */
const REEL_GAIN = 0.7;
const DRAG_GAIN = 0.45;

/**
 * Controles táctiles:
 * - Carrete: deslizador vertical RELATIVO: se arrastra desde donde pongas el dedo (no salta).
 *   Cuanto más arriba, más rápido recoges. Pescando o peleando, al soltar el dedo MANTIENE la
 *   velocidad (la línea sigue tensa mientras tocas el freno); un toque corto lo para.
 *   Por debajo del cero hay una zona para SOLTAR hilo, que sí vuelve sola a cero.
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
  /** Si es true, al soltar el dedo se mantiene la velocidad de recogida. */
  hold = false;
  private drag0 = { y: 0, pos: 0, t: 0, moved: false };
  private gauge: { root: HTMLElement; band: HTMLElement; needle: HTMLElement; txt: HTMLElement } | null = null;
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
      this.drag0 = { y: e.clientY, pos: this.centerFor(this.value), t: performance.now(), moved: false };
      e.preventDefault();
    });
    track.addEventListener('pointermove', (e) => {
      if (this.active && e.pointerId === this.pointer) this.setFrom(e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return;
      this.active = false;
      this.pointer = -1;
      // Toque corto sin arrastrar: parar el carrete.
      if (!this.drag0.moved && performance.now() - this.drag0.t < 300) this.value = 0;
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
    const dy = this.drag0.y - e.clientY;
    if (Math.abs(dy) > 6) this.drag0.moved = true;
    if (!this.drag0.moved) return;
    const c = this.drag0.pos + dy * REEL_GAIN;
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
    // Al soltar el dedo: la zona de soltar hilo vuelve a cero; recogiendo, solo si no hay que mantener.
    if (!this.active && (this.value < 0 || (this.value > 0 && !this.hold))) {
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
    // Velocidad fijada (sin dedo encima): anillo blanco.
    this.knob.classList.toggle('held', !this.active && this.hold && this.value > 0.02);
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
    this.updateGauge();
    this.turns += (sp / 0.75) * dt;
    return sp;
  }

  /** Medidor horizontal encima de los controles: franja buena y aguja de velocidad (el pulgar no lo tapa). */
  private updateGauge() {
    if (!this.gauge) {
      const root = document.getElementById('reelGauge');
      if (!root) return;
      this.gauge = { root, band: root.querySelector('.g-band')!, needle: root.querySelector('.g-needle')!, txt: root.querySelector('.g-txt')! };
    }
    const G = this.gauge;
    G.root.classList.toggle('hidden', !this.band);
    if (!this.band) return;
    // Escala: de soltar a tope (izquierda) a recoger a tope (derecha).
    const min = -MAX_LET_OUT;
    const max = this.maxSpeed;
    const pct = (v: number) => ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * 100;
    G.band.style.left = `${pct(this.bandShow.lo >= 0 ? Math.pow(this.bandShow.lo, 1.4) * max : this.bandShow.lo * MAX_LET_OUT)}%`;
    const hiV = this.bandShow.hi >= 0 ? Math.pow(this.bandShow.hi, 1.4) * max : this.bandShow.hi * MAX_LET_OUT;
    const loV = this.bandShow.lo >= 0 ? Math.pow(this.bandShow.lo, 1.4) * max : this.bandShow.lo * MAX_LET_OUT;
    G.band.style.width = `${Math.max(4, pct(hiV) - pct(loV))}%`;
    G.needle.style.left = `${pct(this.speed)}%`;
    const z = this.zone;
    G.root.dataset.zone = z === 1 ? 'over' : z === -1 ? 'under' : 'good';
    G.txt.textContent = z === 1 ? 'Más despacio' : z === -1 ? 'Recoge más' : 'Bien';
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
  private drag0 = { y: 0, v: 0 };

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
      this.drag0 = { y: e.clientY, v: this.value };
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
    // Relativo y suave: hay que mover bastante el dedo para cambiar mucho el freno.
    const dk = ((this.drag0.y - e.clientY) * DRAG_GAIN) / usable;
    const k0 = (this.drag0.v - this.min) / (this.max - this.min);
    const k = Math.max(0, Math.min(1, k0 + dk));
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
