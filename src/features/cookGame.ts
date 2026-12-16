/**
 * Minijuego de la Cocina del Capitán (lógica pura, sin DOM, para probarla con Vitest):
 * 1) Cortar: el cuchillo va y viene sobre el calamar; hay que tocar justo en cada una de las 3 marcas.
 * 2) Sartén: mantener pulsado sube el fuego y soltar lo baja; hay que tenerlo en la zona dorada hasta
 *    que esté hecho. A mitad hay que darle la vuelta a tiempo. Mucho fuego quema; poco, queda blando.
 */

export type CookPhase = 'cut' | 'fry' | 'done';
export type CookGrade = 'perfecto' | 'bien' | 'pasado';
export type CutHit = 'perfect' | 'good' | 'miss';

/** Marcas de corte (fracción del largo del calamar). */
export const CUT_MARKS = [0.22, 0.42, 0.62] as const;
/** Zona dorada del fuego. */
export const HEAT_ZONE: readonly [number, number] = [0.5, 0.78];
/** Por encima de esto se quema. */
export const BURN_AT = 0.9;
/** Ventana para darle la vuelta (s). */
export const FLIP_WINDOW = 1.4;

export type CookEvent = { type: 'cut'; hit: CutHit } | { type: 'fry' } | { type: 'flipNow' } | { type: 'flip'; ok: boolean } | { type: 'burning' } | { type: 'done'; grade: CookGrade; score: number };

export class CookGame {
  phase: CookPhase = 'cut';
  /** Cuchillo: posición 0..1 a lo largo del calamar. */
  knife = 0;
  private dir = 1;
  /** Velocidad del cuchillo (vueltas por segundo de un extremo a otro). */
  knifeSpeed = 0.55;
  cuts: { pos: number; hit: CutHit }[] = [];
  /** Fuego 0..1 y punto de cocción 0..1. */
  heat = 0.25;
  done = 0;
  holding = false;
  /** Segundos en zona, totales, quemándose; vuelta pendiente y si se dio a tiempo. */
  private inZone = 0;
  private fryT = 0;
  burn = 0;
  flipAsk = false;
  flipLeft = 0;
  flipped: boolean | null = null;
  score = 0;
  grade: CookGrade = 'bien';
  private events: CookEvent[] = [];
  private burnWarned = false;

  /** Marca más cercana aún sin cortar. */
  private nextMark(): number {
    let best: number = CUT_MARKS[0];
    let bd = Infinity;
    for (const m of CUT_MARKS) {
      if (this.cuts.some((c) => c.pos === m)) continue;
      const d = Math.abs(m - this.knife);
      if (d < bd) {
        bd = d;
        best = m;
      }
    }
    return best;
  }

  /** Toque: corta (fase de cortar) o da la vuelta (sartén, cuando lo pide). */
  tap() {
    if (this.phase === 'cut') {
      const m = this.nextMark();
      const d = Math.abs(m - this.knife);
      const hit: CutHit = d < 0.035 ? 'perfect' : d < 0.09 ? 'good' : 'miss';
      this.cuts.push({ pos: m, hit });
      this.emit({ type: 'cut', hit });
      // Cada corte el cuchillo va un poco más rápido.
      this.knifeSpeed *= 1.18;
      if (this.cuts.length >= CUT_MARKS.length) {
        this.phase = 'fry';
        this.emit({ type: 'fry' });
      }
    } else if (this.phase === 'fry' && this.flipAsk) {
      this.flipAsk = false;
      this.flipped = true;
      this.emit({ type: 'flip', ok: true });
    }
  }

  update(dt: number): CookEvent[] {
    if (this.phase === 'cut') {
      this.knife += this.dir * this.knifeSpeed * dt;
      if (this.knife > 1) {
        this.knife = 2 - this.knife;
        this.dir = -1;
      } else if (this.knife < 0) {
        this.knife = -this.knife;
        this.dir = 1;
      }
    } else if (this.phase === 'fry') {
      this.fryT += dt;
      this.heat += (this.holding ? 0.55 : -0.42) * dt;
      this.heat = Math.max(0, Math.min(1, this.heat));
      // Se hace más rápido con más fuego (con poco, casi no avanza).
      this.done += Math.max(0.02, this.heat) * 0.2 * dt;
      if (this.heat >= HEAT_ZONE[0] && this.heat <= HEAT_ZONE[1]) this.inZone += dt;
      if (this.heat > BURN_AT) {
        this.burn += dt;
        if (!this.burnWarned) {
          this.burnWarned = true;
          this.emit({ type: 'burning' });
        }
      } else this.burnWarned = false;
      if (this.flipped === null && !this.flipAsk && this.done >= 0.5) {
        this.flipAsk = true;
        this.flipLeft = FLIP_WINDOW;
        this.emit({ type: 'flipNow' });
      }
      if (this.flipAsk) {
        this.flipLeft -= dt;
        if (this.flipLeft <= 0) {
          this.flipAsk = false;
          this.flipped = false;
          this.emit({ type: 'flip', ok: false });
        }
      }
      if (this.done >= 1) this.finish();
    }
    const out = this.events;
    this.events = [];
    return out;
  }

  private finish() {
    this.phase = 'done';
    const cutScore = this.cuts.reduce((a, c) => a + (c.hit === 'perfect' ? 1 : c.hit === 'good' ? 0.65 : 0.15), 0) / CUT_MARKS.length;
    const zone = this.fryT > 0 ? this.inZone / this.fryT : 0;
    const fryScore = Math.max(0, Math.min(1, zone * 1.15) - this.burn * 0.25 - (this.flipped ? 0 : 0.25));
    this.score = Math.round((0.35 * cutScore + 0.65 * fryScore) * 100) / 100;
    this.grade = this.score >= 0.78 ? 'perfecto' : this.score >= 0.5 ? 'bien' : 'pasado';
    this.emit({ type: 'done', grade: this.grade, score: this.score });
  }

  private emit(e: CookEvent) {
    this.events.push(e);
  }
}

/** Propina del Capitán según cómo ha salido (doblones). Perfecto también alarga la «barriga llena». */
export function chefTip(grade: CookGrade, weightG: number): number {
  if (grade === 'perfecto') return Math.round(10 + Math.min(40, weightG / 20));
  if (grade === 'bien') return Math.round(4 + Math.min(12, weightG / 60));
  return 0;
}
