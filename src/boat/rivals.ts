/**
 * Otros calamareros de la salida: navegan de banco en banco, fondean un rato y van sacando calamares.
 * Sirven de marcador (competir sin multijugador) y ocupan bancos: donde hay uno fondeado, a ti te
 * entra menos. Lógica pura para poder probarla.
 */
import { depthAt, type SquidSchool } from './coast';
import { Rng, clamp } from '../sim/rng';

export interface Rival {
  name: string;
  x: number;
  z: number;
  heading: number;
  speed: number;
  /** Banco al que va (índice) o -1. */
  target: number;
  state: 'sail' | 'anchor';
  /** Segundos que le quedan fondeado. */
  stay: number;
  catches: number;
  /** Acumulador de picadas (cuando pasa de 1, saca uno). */
  acc: number;
}

export const RIVAL_NAMES = ['Tío Bartolo', 'La Morena'];

export function makeRivals(start: { x: number; z: number }, rng: Rng): Rival[] {
  return RIVAL_NAMES.map((name, i) => ({ name, x: start.x + (i ? 14 : -14), z: start.z + 6, heading: 0, speed: 0, target: -1, state: 'anchor' as const, stay: 4 + i * 6 + rng.range(0, 4), catches: 0, acc: 0 }));
}

/**
 * Un paso de los rivales. `night` 0..1 (pica más de noche), `taken` = bancos donde estás tú fondeado
 * (no van al mismo).
 */
export function stepRivals(rs: Rival[], schools: SquidSchool[], dt: number, rng: Rng, night: number, taken: number) {
  for (const r of rs) {
    if (r.state === 'anchor') {
      r.speed = 0;
      r.stay -= dt;
      const sc = schools[r.target];
      if (sc) {
        // Pican menos que tú si pescas bien: unas 2-3 por cada 10 minutos de juego en un buen banco.
        r.acc += dt * 0.0045 * sc.strength * (0.6 + 0.8 * night);
        if (r.acc >= 1) {
          r.acc -= 1;
          r.catches++;
        }
      }
      if (r.stay <= 0) {
        // Otro banco: uno fuerte, que no sea el tuyo ni el del otro rival.
        const busy = new Set(rs.map((o) => o.target));
        const opts = schools.map((s, i) => ({ s, i })).filter(({ s, i }) => s.strength > 0.9 && i !== taken && !busy.has(i));
        const pick = opts.length ? opts[Math.floor(rng.range(0, opts.length)) % opts.length] : null;
        r.target = pick ? pick.i : -1;
        r.state = 'sail';
      }
      continue;
    }
    const sc = schools[r.target];
    if (!sc) {
      r.state = 'anchor';
      r.stay = 10;
      continue;
    }
    const dx = sc.x - r.x;
    const dz = sc.z - r.z;
    const d = Math.hypot(dx, dz);
    if (d < 4) {
      r.state = 'anchor';
      r.stay = rng.range(70, 150);
      continue;
    }
    let diff = Math.atan2(dx, dz) - r.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    r.heading += clamp(diff, -0.8 * dt, 0.8 * dt);
    // Poca agua delante (islote, punta): rodea girando a babor.
    if (depthAt(r.x + Math.sin(r.heading) * 12, r.z + Math.cos(r.heading) * 12) < 2.5) r.heading -= 1.4 * dt;
    const want = d < 30 ? 2.5 : 7;
    r.speed += clamp(want - r.speed, -3 * dt, 2 * dt);
    r.x += Math.sin(r.heading) * r.speed * dt;
    r.z += Math.cos(r.heading) * r.speed * dt;
  }
}

/** ¿Hay un rival fondeado cerca de este punto? (el banco está ocupado). */
export function occupied(rs: Rival[], x: number, z: number, r = 25): boolean {
  return rs.some((o) => o.state === 'anchor' && Math.hypot(o.x - x, o.z - z) < r);
}
