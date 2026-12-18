/**
 * Imprevistos de la salida en barco (lógica pura):
 *  - Trasmallos: redes caladas con una boya en cada extremo. Al curry, con fondo, la potera se puede
 *    enganchar en la red (hay que volver atrás a soltarla). Pegado a costa, con poco fondo, si pasas
 *    por encima se enreda la hélice: remolque a puerto, que la limpie un buzo o limpiarla tú.
 *  - Tormentas: se anuncian, entran, pican menos, el barco va peor y un golpe de mar puede llevarse
 *    piezas de la nevera si te pilla lejos del puerto.
 */
import { MAP, HARBOUR, coastZ, depthAt, seaDist } from './coast';
import { Rng, clamp } from '../sim/rng';

export interface Net {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Calado en la costa (poco fondo: peligro para la hélice). */
  shallow: boolean;
}

/** Trasmallos calados: unos pegados a costa y otros más afuera, lejos de la bocana del puerto. */
export function makeNets(seed = 11): Net[] {
  const rng = new Rng(seed);
  const out: Net[] = [];
  let tries = 0;
  const want = (shallow: boolean) => out.filter((n) => n.shallow === shallow).length;
  while ((want(true) < 4 || want(false) < 3) && tries++ < 3000) {
    const shallow = want(true) < 4;
    const x = rng.range(MAP.x0 + 60, MAP.x1 - 60);
    if (Math.abs(x - HARBOUR.x) < 70) continue;
    const off = shallow ? rng.range(18, 45) : rng.range(70, 170);
    const z = coastZ(x) + off;
    const d = depthAt(x, z);
    if (shallow ? d < 2.5 || d > 7 : d < 9 || d > 30) continue;
    if (seaDist(x, z) < 12) continue;
    // Paralelo a la costa (más o menos), de 40 a 70 m.
    const len = rng.range(40, 70);
    const ang = Math.atan2(coastZ(x + 10) - coastZ(x - 10), 20) + rng.range(-0.3, 0.3);
    const ax = x - (Math.cos(ang) * len) / 2;
    const az = z - (Math.sin(ang) * len) / 2;
    const bx = x + (Math.cos(ang) * len) / 2;
    const bz = z + (Math.sin(ang) * len) / 2;
    if (depthAt(ax, az) < 2 || depthAt(bx, bz) < 2) continue;
    if (out.some((n) => Math.hypot((n.ax + n.bx) / 2 - x, (n.az + n.bz) / 2 - z) < 90)) continue;
    out.push({ ax, az, bx, bz, shallow });
  }
  return out;
}

/** Distancia de un punto a la red (segmento). */
export function netDist(n: Net, x: number, z: number): number {
  const vx = n.bx - n.ax;
  const vz = n.bz - n.az;
  const t = clamp(((x - n.ax) * vx + (z - n.az) * vz) / (vx * vx + vz * vz || 1), 0, 1);
  return Math.hypot(x - (n.ax + vx * t), z - (n.az + vz * t));
}

/** ¿Pasa el barco por encima de una red con poco fondo? (la hélice se enreda). */
export function propellerHit(nets: Net[], x: number, z: number, speed: number): Net | null {
  if (Math.abs(speed) < 0.8) return null;
  for (const n of nets) if (depthAt(x, z) < 8 && netDist(n, x, z) < 2.2) return n;
  return null;
}

/** ¿El pajarito (la potera) cruza una red con fondo? */
export function lureHit(nets: Net[], x: number, z: number): Net | null {
  for (const n of nets) if (depthAt(x, z) >= 6 && netDist(n, x, z) < 2.6) return n;
  return null;
}

// ---------------------------------------------------------------- tormenta

export type StormEvent = { type: 'warn' } | { type: 'start' } | { type: 'wave' } | { type: 'end' };

export class Storm {
  /** Segundos de salida hasta el aviso (o Infinity si hoy no hay tormenta). */
  private at: number;
  private t = 0;
  /** 0 = calma, 1 = lo peor. */
  k = 0;
  phase: 'calm' | 'warn' | 'storm' | 'over' = 'calm';
  private left = 0;
  private waveT = 0;
  constructor(private rng: Rng, chance = 0.55) {
    this.at = rng.chance(chance) ? rng.range(200, 480) : Infinity;
  }
  /** Fuerza una tormenta pronto (pruebas y depuración). */
  soon(s = 2) {
    this.at = this.t + s;
    this.phase = 'calm';
  }
  update(dt: number, farFromPort: boolean): StormEvent[] {
    const ev: StormEvent[] = [];
    this.t += dt;
    if (this.phase === 'calm' && this.t >= this.at) {
      this.phase = 'warn';
      this.left = 45;
      ev.push({ type: 'warn' });
    } else if (this.phase === 'warn') {
      this.left -= dt;
      this.k = clamp(0.25 * (1 - this.left / 45), 0, 0.25);
      if (this.left <= 0) {
        this.phase = 'storm';
        this.left = this.rng.range(70, 110);
        this.waveT = this.rng.range(15, 30);
        ev.push({ type: 'start' });
      }
    } else if (this.phase === 'storm') {
      this.left -= dt;
      this.k = clamp(this.k + dt * 0.25, 0, this.left < 15 ? this.left / 15 : 1);
      this.waveT -= dt;
      if (this.waveT <= 0) {
        this.waveT = this.rng.range(25, 40);
        if (farFromPort) ev.push({ type: 'wave' });
      }
      if (this.left <= 0) {
        this.phase = 'over';
        this.k = 0;
        ev.push({ type: 'end' });
      }
    }
    return ev;
  }
  /** Multiplicador de picadas: con tormenta el calamar se va al fondo. */
  biteMul() {
    return 1 - 0.65 * this.k;
  }
}
