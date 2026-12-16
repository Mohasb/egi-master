import { Rng, clamp, smoothstep } from '../sim/rng';

/**
 * Pesca de calamar «al curry» (curricán lento pegado a costa):
 * - El barco va a una velocidad fija y lenta. Detrás, a unas 15 brazas, va el pajarito con la potera.
 * - Cuando pica, el calamar se clava solo con la marcha del barco. Se recoge A MANO el volantín
 *   (el hilo en la mano, sin caña ni carrete).
 * - Si el calamar tira o el barco va rápido, hay que REFILAR: dejar correr el hilo entre los dedos sin
 *   que llegue a quedar flojo. Flojo, se suelta (la potera no tiene muerte); demasiado tenso, se raja.
 *
 * Unidades: metros y segundos. La tensión va normalizada: 1 ≈ lo que aguanta la carne del calamar.
 */

/** Una braza ≈ 1,83 m. */
export const BRAZA = 1.83;
/** Hilo que se larga para el curry: unas 15 brazas. */
export const CURRY_LINE = 15 * BRAZA;
/** Velocidad del barco al curry (m/s): unos 2,3 nudos. */
export const CURRY_SPEED = 1.2;
/** Lo más rápido que se recoge a mano (m/s) y lo más rápido que se puede refilar. */
export const PULL_MAX = 1.6;
export const LET_MAX = 2.6;

export type CurryPhase = 'off' | 'paying' | 'trolling' | 'fight' | 'landing';
export type CurryMood = 'calma' | 'aviso' | 'tira' | 'cansado';

export type CurryEvent =
  | { type: 'paid' }
  | { type: 'bite'; weightG: number }
  | { type: 'warn' }
  | { type: 'run' }
  | { type: 'tired' }
  | { type: 'tear' }
  | { type: 'unhooked' }
  | { type: 'surface' }
  | { type: 'landed'; weightG: number; mantleCm: number }
  | { type: 'landFail' };

interface Tune {
  /** Franja buena y franja dorada de la tensión. */
  good: [number, number];
  sweet: [number, number];
  /** Segundos que aguanta en rojo o flojo antes de rajarse o soltarse. */
  redGrace: number;
  slackGrace: number;
  /** Aviso antes de cada tirón (s). */
  warn: number;
}

export const CURRY_TUNE: Record<'arcade' | 'experto', Tune> = {
  arcade: { good: [0.16, 0.92], sweet: [0.4, 0.74], redGrace: 0.9, slackGrace: 1.5, warn: 0.85 },
  experto: { good: [0.24, 0.84], sweet: [0.46, 0.68], redGrace: 0.45, slackGrace: 0.75, warn: 0.5 },
};

export interface CurryEnv {
  /** Velocidad del barco (m/s). */
  boatSpeed: number;
  /** Picadas por segundo donde va el pajarito (lo calcula el barco con los bancos y la costa). */
  biteRate: number;
}

export class CurrySim {
  phase: CurryPhase = 'off';
  arcade = true;
  /** Hilo fuera (m). */
  L = 0;
  /** Distancia del calamar a la mano (m), en la pelea. */
  X = 0;
  /** Tensión 0..~1,5. */
  T = 0;
  mood: CurryMood = 'calma';
  private moodT = 0;
  /** Energía del calamar 0..1. */
  E = 1;
  weightG = 0;
  /** Dedos en el hilo. Si se sueltan, el hilo corre libre. */
  handOn = false;
  /** Lo que hace la mano (m/s): + recoge, − refila. Lo escribe la interfaz cada frame. */
  hand = 0;
  /** Para la interfaz: cuánto falta (0..1) y tiempos en rojo / flojo (0..1 del margen). */
  progress = 0;
  redK = 0;
  slackK = 0;
  private redT = 0;
  private slackT = 0;
  private X0 = 0;
  private events: CurryEvent[] = [];

  constructor(private rng: Rng) {}

  get tune(): Tune {
    return this.arcade ? CURRY_TUNE.arcade : CURRY_TUNE.experto;
  }

  /** Qué pide el calamar ahora: refilar (−1), recoger (+1) o nada (0). */
  get cue(): -1 | 0 | 1 {
    if (this.phase !== 'fight') return 0;
    const t = this.tune;
    if (this.mood === 'aviso' || this.mood === 'tira' || this.T > t.good[1]) return -1;
    if (this.T < t.good[0]) return 1;
    return 0;
  }

  /** Echa el pajarito: se larga el hilo hasta las 15 brazas. */
  start() {
    if (this.phase !== 'off') return;
    this.phase = 'paying';
    this.L = 0;
    this.T = 0;
  }

  /** Recoge el aparejo y deja de pescar. */
  stop() {
    this.phase = 'off';
    this.L = 0;
    this.T = 0;
    this.hand = 0;
  }

  /** Subir el calamar a bordo (salabre) cuando ya está junto al barco. */
  land() {
    if (this.phase !== 'landing') return;
    const p = this.arcade ? 0.97 : clamp(0.95 - this.E * 0.4, 0.5, 0.95);
    if (this.rng.chance(p)) {
      const kg = this.weightG / 1000;
      const mantleCm = Math.round(10 + 22 * Math.cbrt(kg / 0.6));
      this.emit({ type: 'landed', weightG: this.weightG, mantleCm });
    } else this.emit({ type: 'landFail' });
    this.backToTrolling();
  }

  update(dt: number, env: CurryEnv): CurryEvent[] {
    switch (this.phase) {
      case 'paying':
        // Se larga el hilo a mano, rápido, hasta la marca.
        this.L = Math.min(CURRY_LINE, this.L + 3.2 * dt);
        if (this.L >= CURRY_LINE) {
          this.phase = 'trolling';
          this.emit({ type: 'paid' });
        }
        break;
      case 'trolling': {
        // Al calamar le gusta el pajarito despacio: muy rápido no lo sigue, parado no trabaja.
        const sf = this.speedFactor(env.boatSpeed);
        const rate = env.biteRate * sf * (this.arcade ? 1.6 : 1);
        if (this.rng.chance(1 - Math.exp(-rate * dt))) this.hook();
        break;
      }
      case 'fight':
        this.fight(dt, env);
        break;
      case 'landing':
        break;
    }
    const out = this.events;
    this.events = [];
    return out;
  }

  /** 0..1: lo bien que trabaja el pajarito a esa velocidad. */
  speedFactor(v: number): number {
    return smoothstep(0.25, 0.8, v) * (1 - smoothstep(2.0, 3.4, v));
  }

  private hook() {
    this.phase = 'fight';
    // Al curry salen calamares más grandes que desde costa.
    this.weightG = Math.round(clamp(420 * Math.exp(0.55 * this.rng.gauss()), 150, 2200));
    this.E = 1;
    this.X = this.L;
    this.X0 = this.L;
    this.T = 0.45;
    this.mood = 'calma';
    this.moodT = this.rng.range(1.2, 2.2);
    this.redT = 0;
    this.slackT = 0;
    this.emit({ type: 'bite', weightG: this.weightG });
  }

  private fight(dt: number, env: CurryEnv) {
    const t = this.tune;
    const W = this.weightG / 1000;
    // Estados del calamar: calma → aviso → tira → calma… hasta que se cansa.
    this.moodT -= dt;
    if (this.moodT <= 0) {
      if (this.mood === 'calma') {
        if (this.E < 0.18) {
          this.mood = 'cansado';
          this.moodT = 99;
          this.emit({ type: 'tired' });
        } else {
          this.mood = 'aviso';
          this.moodT = t.warn;
          this.emit({ type: 'warn' });
        }
      } else if (this.mood === 'aviso') {
        this.mood = 'tira';
        this.moodT = this.rng.range(1.0, 2.0) * (0.5 + 0.5 * this.E);
        this.emit({ type: 'run' });
      } else if (this.mood === 'tira') {
        this.mood = 'calma';
        this.moodT = this.rng.range(1.6, 3.2);
      }
    }
    // Lo que nada el calamar alejándose (m/s).
    const pull = this.mood === 'tira' ? (1.5 + 0.5 * Math.min(1.5, W)) * Math.sqrt(this.E) : this.mood === 'cansado' ? -0.1 : 0.12 * this.E;
    // Remolque: con el hilo tenso, el barco arrastra al calamar. Uno grande se deja arrastrar peor.
    const tow = 2.9 / (0.85 + 0.3 * W);
    this.X += (env.boatSpeed + pull - tow * this.T) * dt;
    this.X = Math.max(0.5, this.X);
    // La mano: recoge, aguanta o refila. Sin dedos, el hilo corre libre.
    if (!this.handOn) this.L += 3 * dt;
    else this.L -= clamp(this.hand, -LET_MAX, PULL_MAX) * dt;
    this.L = clamp(this.L, 0.5, CURRY_LINE * 2);
    // Tensión: estiramiento del hilo (el nailon da un poco de sí).
    const stretch = (this.X - this.L) / (0.05 * this.L + 0.6);
    this.T = clamp(stretch, 0, 1.6);
    // Se cansa más cuanto más se le aprieta (y mucho más tirando).
    this.E = Math.max(0, this.E - dt * (0.012 + 0.035 * this.T + (this.mood === 'tira' ? 0.03 : 0)) / (0.5 + 0.5 * W));
    // Rojo: se raja. Flojo: se suelta.
    if (this.T > t.good[1]) this.redT += dt;
    else this.redT = Math.max(0, this.redT - dt * 0.8);
    if (this.T < t.good[0]) this.slackT += dt;
    else this.slackT = Math.max(0, this.slackT - dt * 1.5);
    this.redK = clamp(this.redT / t.redGrace, 0, 1);
    this.slackK = clamp(this.slackT / t.slackGrace, 0, 1);
    this.progress = clamp(1 - (this.X - 2.5) / Math.max(1, this.X0 - 2.5), 0, 1);
    if (this.redT > t.redGrace) {
      this.emit({ type: 'tear' });
      this.backToTrolling();
      return;
    }
    if (this.slackT > t.slackGrace) {
      this.emit({ type: 'unhooked' });
      this.backToTrolling();
      return;
    }
    if (this.X <= 2.5) {
      this.phase = 'landing';
      this.T = 0.3;
      this.emit({ type: 'surface' });
    }
  }

  /** Tras perderlo o sacarlo: se vuelve a largar el hilo hasta las 15 brazas. */
  private backToTrolling() {
    this.phase = 'paying';
    this.L = Math.min(this.L, CURRY_LINE);
    this.T = 0;
    this.mood = 'calma';
    this.redK = this.slackK = 0;
    this.progress = 0;
  }

  private emit(e: CurryEvent) {
    this.events.push(e);
  }
}
