import { MAX_LET_OUT } from '../sim/fishing';
import { tx } from '../i18n';

/** Recorrido del dedo (px) para pasar de parado a la velocidad máxima. */
const SPEED_PX = 150;

/**
 * Carrete simulado (una mano):
 * - Mantener pulsado: la manivela gira y recoge a la velocidad elegida. Al soltar, se para.
 * - Mientras está pulsado, deslizar arriba/abajo sube o baja esa velocidad (se recuerda para la próxima vez).
 *   Por debajo de cero, suelta hilo (gira al revés).
 * - Freno (solo en modo Realista): deslizador vertical al lado del carrete.
 */
export class ReelSpin {
  /** Velocidad elegida: 0..1 recogiendo, -1..0 soltando hilo. */
  private set = 0.45;
  private lastPos = 0.45;
  turns = 0;
  maxSpeed = 1.6;
  readonly minDrag = 0.3;
  readonly maxDrag = 2.5;
  drag: number;
  onDragChange: ((kg: number) => void) | null = null;
  onDragCommit: (() => void) | null = null;
  private pressing = false;
  private pointer = -1;
  private y0 = 0;
  private v0 = 0;
  private band: { lo: number; hi: number } | null = null;
  private el: Record<string, HTMLElement> = {};
  private spinAngle = 0;
  /** En la pelea no se suelta hilo con el carrete (lo hace el freno). */
  noLetOut = false;

  constructor(private pad: HTMLElement, drag: number) {
    this.drag = drag;
    for (const id of ['reelSpool', 'reelSpeed', 'reelArc', 'reelArcOut', 'reelNeedle', 'reelState', 'brakeV', 'brakeFill', 'brakeKnob', 'brakeVal'])
      this.el[id] = document.getElementById(id)!;
    pad.addEventListener('pointerdown', (e) => {
      pad.setPointerCapture(e.pointerId);
      this.pointer = e.pointerId;
      this.pressing = true;
      this.y0 = e.clientY;
      this.v0 = this.set;
      e.preventDefault();
    });
    pad.addEventListener('pointermove', (e) => {
      if (!this.pressing || e.pointerId !== this.pointer) return;
      // Por debajo de cero (soltar hilo) es mucho más sensible: el carrete está abajo y no hay sitio para deslizar.
      const raw = this.v0 + (this.y0 - e.clientY) / SPEED_PX;
      this.set = Math.max(this.noLetOut ? 0 : -1, Math.min(1, raw < 0 ? raw * 3.5 : raw));
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return;
      this.pressing = false;
      this.pointer = -1;
      // Soltar hilo no se recuerda: la próxima vez vuelve a recoger como antes.
      if (this.set > 0.05) this.lastPos = this.set;
      else this.set = this.lastPos;
    };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    // Freno vertical (Realista): arriba más duro.
    const bv = this.el.brakeV;
    const track = bv.querySelector('.bv-track') as HTMLElement;
    let bp = -1;
    const setFromY = (y: number) => {
      const r = track.getBoundingClientRect();
      const k = 1 - Math.max(0, Math.min(1, (y - r.top) / r.height));
      const kg = Math.round((this.minDrag + k * (this.maxDrag - this.minDrag)) * 10) / 10;
      if (kg !== this.drag) {
        this.drag = kg;
        this.onDragChange?.(kg);
      }
    };
    bv.addEventListener('pointerdown', (e) => {
      bv.setPointerCapture(e.pointerId);
      bp = e.pointerId;
      setFromY(e.clientY);
      e.preventDefault();
    });
    bv.addEventListener('pointermove', (e) => e.pointerId === bp && setFromY(e.clientY));
    const bEnd = (e: PointerEvent) => {
      if (e.pointerId !== bp) return;
      bp = -1;
      this.onDragCommit?.();
    };
    bv.addEventListener('pointerup', bEnd);
    bv.addEventListener('pointercancel', bEnd);
  }

  /** Para el carrete (p. ej. el tutorial no deja recoger todavía). */
  stop() {
    this.pressing = false;
    this.pointer = -1;
  }

  get active(): boolean {
    return this.pressing;
  }

  /** Lo que gira ahora: la velocidad elegida si está pulsado, si no 0. */
  get value(): number {
    return this.pressing ? this.set : 0;
  }

  setDrag(kg: number) {
    this.drag = Math.max(this.minDrag, Math.min(this.maxDrag, kg));
  }

  /** Muestra u oculta el freno (solo en Realista). */
  set showBrake(v: boolean) {
    this.el.brakeV.classList.toggle('hidden', !v);
    document.body.classList.toggle('with-brake', v);
  }

  set slipping(v: boolean) {
    this.el.brakeV.classList.toggle('slipping', v);
    this.pad.classList.toggle('slipping', v);
  }

  private speedFor(v: number): number {
    if (this.noLetOut && v < 0) return 0;
    return v >= 0 ? Math.pow(v, 1.3) * this.maxSpeed : v * MAX_LET_OUT;
  }

  get speed(): number {
    return this.speedFor(this.value);
  }

  /** Velocidad que lleva marcada (aunque no esté pulsado). */
  get setSpeed(): number {
    return this.speedFor(this.set);
  }

  setBand(band: { lo: number; hi: number } | null) {
    this.band = band;
  }

  get zone(): -1 | 0 | 1 {
    if (!this.band) return 0;
    const sp = this.speed;
    return sp < this.band.lo - 0.02 ? -1 : sp > this.band.hi + 0.02 ? 1 : 0;
  }

  update(dt: number): number {
    const sp = this.speed;
    this.turns += (sp / 0.75) * dt;
    const E = this.el;
    // La bobina gira con la manivela (más rápido cuanto más recoges, al revés si suelta).
    this.spinAngle = (this.turns * 360) % 360;
    E.reelSpool.style.transform = `rotate(${this.spinAngle}deg)`;
    // Arco de velocidad: de -soltar (izquierda) a máxima (derecha), 240º.
    const k = (this.set + 1) / 2;
    const ang = -120 + k * 240;
    E.reelNeedle.style.transform = `rotate(${ang}deg)`;
    E.reelArc.style.strokeDashoffset = `${100 - Math.max(0, this.set) * 100}`;
    E.reelArcOut.style.strokeDashoffset = `${100 - Math.max(0, -this.set) * 100}`;
    const shown = this.speedFor(this.set);
    E.reelSpeed.textContent = Math.abs(shown) < 0.05 ? '0' : (shown < 0 ? '−' : '') + Math.abs(shown).toFixed(1);
    E.reelState.textContent = this.set < -0.05 ? tx('soltar', 'let out') : this.pressing ? tx('recogiendo', 'reeling') : tx('pulsa', 'hold');
    this.pad.classList.toggle('pressing', this.pressing);
    this.pad.classList.toggle('out', this.set < -0.05);
    const z = this.zone;
    this.pad.classList.toggle('over', !!this.band && z === 1);
    this.pad.classList.toggle('under', !!this.band && z === -1);
    this.pad.classList.toggle('good', !!this.band && z === 0);
    // Freno.
    const kb = (this.drag - this.minDrag) / (this.maxDrag - this.minDrag);
    E.brakeFill.style.height = `${kb * 100}%`;
    E.brakeKnob.style.bottom = `calc(${kb * 100}% - 9px)`;
    E.brakeVal.textContent = `${this.drag.toFixed(1)}`;
    return sp;
  }
}

/** Barra de pelea arriba: zona buena de recogida que se mueve según tire el calamar, tu velocidad y el agarre. */
export class FightBar {
  private root = document.getElementById('fightBar')!;
  private bandEl = this.root.querySelector('.fb-band') as HTMLElement;
  private needle = this.root.querySelector('.fb-needle') as HTMLElement;
  private zeroEl = this.root.querySelector('.fb-zero') as HTMLElement;
  private holdEl = document.getElementById('fbHold')!;
  private progEl = document.getElementById('fbProg')!;
  private txt = document.getElementById('fbTxt')!;
  private nameEl = document.getElementById('fbName')!;
  private distEl = document.getElementById('fbDist')!;
  private show = { lo: 0, hi: 0 };

  constructor(private maxSpeed: number) {}

  update(dt: number, o: { band: { lo: number; hi: number } | null; speed: number; zone: -1 | 0 | 1; hold: number; progress: number; dist: number; name: string; boss: boolean }) {
    this.root.classList.toggle('hidden', !o.band);
    if (!o.band) return;
    const min = 0;
    const max = this.maxSpeed;
    const pct = (v: number) => ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * 100;
    const kk = 1 - Math.exp(-9 * dt);
    this.show.lo += (o.band.lo - this.show.lo) * kk;
    this.show.hi += (o.band.hi - this.show.hi) * kk;
    this.bandEl.style.left = `${pct(this.show.lo)}%`;
    this.bandEl.style.width = `${Math.max(6, pct(this.show.hi) - pct(this.show.lo))}%`;
    this.needle.style.left = `${pct(o.speed)}%`;
    this.zeroEl.style.left = `${pct(0)}%`;
    this.holdEl.style.width = `${Math.max(0, o.hold) * 100}%`;
    this.holdEl.classList.toggle('low', o.hold < 0.35);
    this.progEl.style.width = `${o.progress * 100}%`;
    this.root.dataset.zone = o.zone === 1 ? 'over' : o.zone === -1 ? 'under' : 'good';
    this.root.classList.toggle('boss', o.boss);
    this.txt.textContent = o.zone === 1 && o.band.lo < 0.02 ? tx('¡Estira! Deja de recoger', 'It is running! Stop reeling') : o.zone === 1 ? tx('¡Más despacio!', 'Slow down!') : o.zone === -1 ? tx('¡Recoge más!', 'Reel faster!') : tx('Bien', 'Good');
    this.nameEl.textContent = o.name;
    this.distEl.textContent = `${Math.max(0, o.dist).toFixed(0)} m`;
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
