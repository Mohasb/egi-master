import { tx } from '../i18n';

/** Recorrido del dedo (px) para pasar de parado a la velocidad máxima. */
const SPEED_PX = 150;

/**
 * Carrete simulado (una mano):
 * - Mantener pulsado: la manivela gira y recoge a la velocidad elegida. Al soltar, se para.
 * - Mientras está pulsado, deslizar arriba/abajo sube o baja esa velocidad (se recuerda para la próxima vez).
 * - Nunca gira al revés por el dedo: el hilo solo sale por el freno (automático en la pelea) y entonces
 *   la bobina gira hacia atrás.
 * - Freno (solo en Lobo de Mar): deslizador vertical al lado del carrete; en la pelea queda bloqueado.
 *
 * Rendimiento: solo escribe en el DOM lo que cambia (transform, dashoffset y textos cacheados).
 * En la pelea, el anillo, la aguja y el centro los pinta FightHud (fightMode = true).
 */
export class ReelSpin {
  /** Velocidad elegida: 0..1 (nunca negativa). */
  private set = 0.45;
  private lastPos = 0.45;
  turns = 0;
  maxSpeed = 1.6;
  readonly minDrag = 0.3;
  readonly maxDrag = 2.5;
  drag: number;
  onDragChange: ((kg: number) => void) | null = null;
  onDragCommit: (() => void) | null = null;
  /** Flancos del dedo (para respuesta inmediata: sonido, vibración). */
  onPress: (() => void) | null = null;
  onRelease: (() => void) | null = null;
  /** Pelea: el anillo y el centro los dibuja FightHud. */
  fightMode = false;
  /** Pelea: el freno no se toca (solo se ve). */
  dragLocked = false;
  /** Hilo que suelta el freno (m/s): la bobina gira al revés. */
  slip = 0;
  private pressing = false;
  private pointer = -1;
  private y0 = 0;
  private v0 = 0;
  private el: Record<string, HTMLElement> = {};
  private spin = 0;
  private c = { spin: '', needle: '', arc: '', speed: '', state: '', pressing: false, fill: '', knob: '', val: '', slip: false, locked: false };

  constructor(private pad: HTMLElement, drag: number) {
    this.drag = drag;
    for (const id of ['reelSpool', 'reelSpeed', 'reelArc', 'reelNeedle', 'reelState', 'brakeV', 'brakeFill', 'brakeKnob', 'brakeVal'])
      this.el[id] = document.getElementById(id)!;
    pad.addEventListener('pointerdown', (e) => {
      pad.setPointerCapture(e.pointerId);
      this.pointer = e.pointerId;
      const was = this.pressing;
      this.pressing = true;
      this.y0 = e.clientY;
      this.v0 = this.set;
      e.preventDefault();
      if (!was) this.onPress?.();
    });
    pad.addEventListener('pointermove', (e) => {
      if (!this.pressing || e.pointerId !== this.pointer) return;
      const raw = this.v0 + (this.y0 - e.clientY) / SPEED_PX;
      this.set = Math.max(0, Math.min(1, raw));
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return;
      this.pressing = false;
      this.pointer = -1;
      // Una velocidad casi nula no se recuerda: la próxima vez vuelve a recoger como antes.
      if (this.set > 0.05) this.lastPos = this.set;
      else this.set = this.lastPos;
      this.onRelease?.();
    };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    // Freno vertical (Lobo de Mar): arriba más duro.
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
      if (this.dragLocked) return;
      bv.setPointerCapture(e.pointerId);
      bp = e.pointerId;
      setFromY(e.clientY);
      e.preventDefault();
    });
    bv.addEventListener('pointermove', (e) => e.pointerId === bp && !this.dragLocked && setFromY(e.clientY));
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
    const was = this.pressing;
    this.pressing = false;
    this.pointer = -1;
    if (was) this.onRelease?.();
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

  /** Muestra u oculta el freno (solo en Lobo de Mar). */
  set showBrake(v: boolean) {
    this.el.brakeV.classList.toggle('hidden', !v);
    document.body.classList.toggle('with-brake', v);
  }

  set slipping(v: boolean) {
    if (v === this.c.slip) return;
    this.c.slip = v;
    this.el.brakeV.classList.toggle('slipping', v);
    this.pad.classList.toggle('slipping', v);
  }

  private speedFor(v: number): number {
    return Math.pow(Math.max(0, v), 1.3) * this.maxSpeed;
  }

  /** Velocidad elegida normalizada para la pelea en Lobo de Mar (0,3..1). */
  get setNorm(): number {
    return Math.max(0.3, Math.min(1, this.set));
  }

  get speed(): number {
    return this.speedFor(this.value);
  }

  /** Velocidad que lleva marcada (aunque no esté pulsado). */
  get setSpeed(): number {
    return this.speedFor(this.set);
  }

  update(dt: number): number {
    const sp = this.speed;
    this.turns += (sp / 0.75) * dt;
    const E = this.el;
    const c = this.c;
    // La bobina gira con la manivela (más rápido cuanto más recoges) y al revés si el freno da hilo.
    this.spin = (this.spin + ((sp / 0.75) * 360 - this.slip * 900) * dt) % 360;
    const spin = `rotate(${this.spin.toFixed(1)}deg)`;
    if (spin !== c.spin) E.reelSpool.style.transform = c.spin = spin;
    if (!this.fightMode) {
      // Arco de velocidad: de parado (arriba) a máxima (derecha), la mitad derecha del arco de 240º.
      const needle = `rotate(${(this.set * 120).toFixed(1)}deg)`;
      if (needle !== c.needle) E.reelNeedle.style.transform = c.needle = needle;
      const arc = (100 - this.set * 100).toFixed(1);
      if (arc !== c.arc) E.reelArc.style.strokeDashoffset = c.arc = arc;
      const shown = this.speedFor(this.set);
      const t = shown < 0.05 ? '0' : shown.toFixed(1);
      if (t !== c.speed) E.reelSpeed.textContent = c.speed = t;
      const st = this.pressing ? tx('recogiendo', 'reeling') : tx('pulsa', 'hold');
      if (st !== c.state) E.reelState.textContent = c.state = st;
    } else c.needle = c.arc = c.speed = c.state = '';
    if (this.pressing !== c.pressing) this.pad.classList.toggle('pressing', (c.pressing = this.pressing));
    // Freno.
    const kb = (this.drag - this.minDrag) / (this.maxDrag - this.minDrag);
    const fill = `scaleY(${kb.toFixed(3)})`;
    if (fill !== c.fill) {
      E.brakeFill.style.transform = c.fill = fill;
      E.brakeKnob.style.bottom = `calc(${kb * 100}% - 9px)`;
    }
    const val = this.drag.toFixed(1);
    if (val !== c.val) E.brakeVal.textContent = c.val = val;
    if (this.dragLocked !== c.locked) E.brakeV.classList.toggle('locked', (c.locked = this.dragLocked));
    return sp;
  }

  /** Para FightHud: que vuelva a pintar todo al salir de la pelea. */
  invalidate() {
    this.c.needle = this.c.arc = this.c.speed = this.c.state = '';
  }
}

/** Deslizar hacia arriba: devuelve la potencia (0..1) según la velocidad del gesto. */
export class SwipeInput {
  /** power 0..1 y ángulo del gesto (rad, + a la derecha). */
  onSwipe: ((power: number, angle: number) => void) | null = null;
  /** Mientras se arrastra hacia arriba: ángulo para apuntar (null al soltar). */
  onAim: ((angle: number | null) => void) | null = null;
  private start: { x: number; y: number; t: number; id: number } | null = null;

  constructor(el: HTMLElement) {
    el.addEventListener('pointerdown', (e) => {
      // Captura: aunque el dedo (o el ratón) acabe encima de un rótulo o del bocadillo del capitán,
      // el gesto termina aquí. Sin esto, un lance que acababa sobre otro elemento no hacía nada.
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* algunos navegadores no dejan capturar en ciertos estados: el gesto sigue valiendo */
      }
      this.start = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.start || e.pointerId !== this.start.id) return;
      const dy = this.start.y - e.clientY;
      if (dy > 25) this.onAim?.(Math.atan2(e.clientX - this.start.x, dy));
    });
    const up = (e: PointerEvent) => {
      if (!this.start || e.pointerId !== this.start.id) return;
      this.onAim?.(null);
      const dy = this.start.y - e.clientY;
      const ang = Math.atan2(e.clientX - this.start.x, Math.max(1, dy));
      const dt = Math.max(16, performance.now() - this.start.t);
      this.start = null;
      if (dy < 40) return;
      const v = dy / dt; // px/ms
      this.onSwipe?.(Math.min(1, Math.max(0.15, v / 2.2)), ang);
    };
    el.addEventListener('pointerup', up);
    // Si se pierde la captura sin pointerup (p. ej. el sistema roba el gesto), no se queda colgado.
    el.addEventListener('pointercancel', () => {
      this.start = null;
      this.onAim?.(null);
    });
  }
}
