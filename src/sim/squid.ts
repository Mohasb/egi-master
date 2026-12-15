import { Rng, clamp } from './rng';
import type { SpeciesId } from '../data/species';
import { lampLight, type Spot } from './spot';

export type SquidState = 'roam' | 'follow' | 'grab' | 'hooked' | 'flee';

export interface Squid {
  id: number;
  species: SpeciesId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  homeX: number;
  homeY: number;
  wx: number;
  wy: number;
  wt: number;
  weightG: number;
  state: SquidState;
  interest: number;
  stateT: number;
  aggression: number;
  cooldown: number;
  /** 0..1 para el color (cromatóforos): se oscurece al excitarse. */
  excite: number;
  tooFastT: number;
  /** Calamar "de prácticas" del tutorial: desaparece al acabarlo. */
  tutorial?: boolean;
}

/** Lo que el cefalópodo percibe de la jibionera. */
export interface JigSense {
  x: number;
  y: number;
  speed: number;
  sinceJerk: number;
  falling: boolean;
  reeling: boolean;
  onBottom: boolean;
  attraction: number;
  /** Ayuda al jugador 0..1. */
  assist?: number;
}

export interface PopEnv {
  spot: Spot;
  /** Actividad por especie. */
  activity: Partial<Record<SpeciesId, number>>;
  night: number;
  clarity: number;
}

export type PopEvent = { type: 'bite'; squid: Squid } | { type: 'tooFast' } | { type: 'spooked' };

/** Velocidad máxima a la que la jibionera todavía puede ser atacada. */
export const MAX_ATTACK_SPEED = 0.6;
/**
 * Ajuste (WP2): de día y al atardecer el interés nunca superaba el olvido y en Lobo de Mar no picaba nada
 * en 10 min de buena pesca. Con este suelo de actividad (solo para despertar el interés) y un olvido más
 * lento cuando hay poca actividad (de noche no cambia nada), de día pica poco (1 cada 2-4 min) y al anochecer y de noche, cada ~1 min. La cantidad de calamares
 * y la probabilidad de ataque siguen dependiendo de la actividad real.
 */
const INTEREST_ACT_FLOOR = 0.45;
const INTEREST_DECAY = 0.045;

export class SquidPopulation {
  squids: Squid[] = [];
  private nextId = 1;
  private spawnT = 0;
  private lastTooFast = -99;
  private time = 0;

  constructor(private rng: Rng) {}

  targetCount(env: PopEnv): number {
    const a = (env.activity.loligo ?? 0) + (env.activity.alloteuthis ?? 0) * 0.3;
    return Math.round(clamp(2 + 5 * a, 1, 9));
  }

  private spawn(env: PopEnv): void {
    const r = this.rng;
    const spot = env.spot;
    // De noche la mitad caza en el borde de la luz de las farolas; el resto, junto a piedras y algueros.
    const nearLights = env.night > 0.5 && r.chance(0.5);
    const edge = !nearLights && r.chance(0.55);
    const x = nearLights ? r.range(4, 18) : edge ? r.pick(spot.hotspots) + r.range(-2, 2) : r.range(6, spot.maxCast);
    const d = spot.depth(x);
    const y = nearLights ? r.range(0.8, Math.min(4.5, d - 0.5)) : env.night > 0.5 ? d * r.range(0.25, 0.85) : d * r.range(0.6, 0.95);
    const species: SpeciesId = nearLights && r.chance(0.22) && (env.activity.alloteuthis ?? 0) > 0 ? 'alloteuthis' : 'loligo';
    const weightG =
      species === 'loligo'
        ? Math.round(clamp(160 * Math.exp(0.7 * r.gauss()), 40, 1500))
        : Math.round(clamp(14 * Math.exp(0.35 * r.gauss()), 6, 35));
    const small = species === 'loligo' && weightG < 120;
    this.squids.push({
      id: this.nextId++,
      species,
      x,
      y,
      vx: 0,
      vy: 0,
      homeX: x,
      homeY: y,
      wx: x,
      wy: y,
      wt: 0,
      weightG,
      state: 'roam',
      interest: 0,
      stateT: 0,
      aggression: r.range(0.65, 1.15) * (small ? 1.2 : 1),
      cooldown: 0,
      excite: 0,
      tooFastT: 0,
    });
  }

  /** Avisa de un tirón: los muy bruscos o seguidos pueden espantar a los que siguen. */
  onJerk(strength: number, jerkBurst: number, jx: number, jy: number): PopEvent[] {
    const ev: PopEvent[] = [];
    for (const s of this.squids) {
      if (s.state !== 'follow') continue;
      const d = Math.hypot(s.x - jx, s.y - jy);
      if (d > 1.6) continue;
      const p = (strength > 0.9 ? 0.18 : 0) + (jerkBurst >= 6 ? 0.25 : 0);
      if (p > 0 && this.rng.chance(p)) {
        this.flee(s);
        ev.push({ type: 'spooked' });
      } else {
        s.excite = Math.min(1, s.excite + 0.3);
      }
    }
    return ev;
  }

  /** Tutorial: un calamar ya interesado justo detrás de la jibionera. */
  spawnNear(x: number, y: number, species: SpeciesId, weightG: number, tutorial = true): Squid {
    // Solo uno a la vez: si ya hay uno de prácticas, se recoloca.
    const old = tutorial ? this.squids.find((q) => q.tutorial && q.state !== 'hooked') : undefined;
    if (old) this.remove(old);
    const s: Squid = {
      tutorial,
      id: this.nextId++, species, x: x + 1.2, y: y + 0.6, vx: 0, vy: 0, homeX: x, homeY: y, wx: x, wy: y, wt: 5,
      weightG, state: 'follow', interest: 1.2, stateT: 0, aggression: 1.4, cooldown: 0, excite: 0.6, tooFastT: 0,
    };
    this.squids.push(s);
    return s;
  }

  flee(s: Squid): void {
    s.state = 'flee';
    s.stateT = 0;
    s.interest = 0;
  }

  remove(s: Squid): void {
    this.squids = this.squids.filter((x) => x !== s);
  }

  update(dt: number, jig: JigSense | null, env: PopEnv): PopEvent[] {
    this.time += dt;
    const ev: PopEvent[] = [];
    const r = this.rng;
    const spot = env.spot;
    const target = this.targetCount(env);

    this.spawnT -= dt;
    if (this.squids.length < target && this.spawnT <= 0) {
      this.spawn(env);
      this.spawnT = r.range(1, 4);
    } else if (this.squids.length > target + 1) {
      const idle = this.squids.filter((s) => s.state === 'roam');
      if (idle.length) this.remove(idle[Math.floor(r.next() * idle.length)]);
    }

    for (const s of this.squids) {
      if (s.state === 'hooked' || s.state === 'grab') continue;
      s.stateT += dt;
      s.cooldown = Math.max(0, s.cooldown - dt);
      const act = (env.activity[s.species] ?? 0) * (env.night > 0.5 ? 0.6 + 0.8 * lampLight(spot, s.x, s.y) : 1);

      let tx = s.wx;
      let ty = s.wy;
      let maxV = 0.25;

      if (s.state === 'roam') {
        s.wt -= dt;
        if (s.wt <= 0) {
          s.wx = s.homeX + r.range(-3, 3);
          s.wy = s.homeY + r.range(-1, 1);
          s.wt = r.range(2, 6);
        }
        s.excite = Math.max(0, s.excite - dt * 0.2);
      }

      if (jig && s.state !== 'flee' && s.cooldown <= 0) {
        const dx = jig.x - s.x;
        const dy = jig.y - s.y;
        const dist = Math.hypot(dx, dy);
        const light = lampLight(spot, jig.x, jig.y);
        const vis = env.clarity * (env.night > 0.5 ? 0.35 + 0.65 * light : 1);
        const detectR = (1.5 + 4 * vis) * jig.attraction;
        const stim =
          jig.sinceJerk < 1.5 ? 1 : jig.falling ? 0.6 : jig.reeling ? (jig.speed < 0.9 ? 0.5 : 0.25) : jig.onBottom ? 0.08 : 0.35;

        const help = 1 + 0.8 * (jig.assist ?? 0);
        if (dist < detectR * (1 + 0.3 * (jig.assist ?? 0))) {
          s.interest += dt * stim * 0.12 * help * s.aggression * Math.max(act, INTEREST_ACT_FLOOR) * jig.attraction;
        } else {
          s.interest -= dt * (s.state === 'follow' ? 0.3 : 0.05);
        }
        s.interest = clamp(s.interest - dt * INTEREST_DECAY * clamp(act / 0.6, 0.5, 1) / help, 0, 1.5);

        if (s.state === 'roam' && s.interest > 0.45) {
          s.state = 'follow';
          s.stateT = 0;
        }

        if (s.state === 'follow') {
          s.excite = Math.min(1, s.excite + dt * 0.3);
          // Se coloca detrás y algo por debajo de la jibionera.
          tx = jig.x + 0.35;
          ty = jig.y + 0.3;
          maxV = dist < 1.2 ? 1.25 : 0.8;

          if (dist < 0.75) {
            if (jig.speed > MAX_ATTACK_SPEED) {
              s.tooFastT += dt;
              if (s.tooFastT > 2.5) {
                s.interest -= 0.2;
                s.tooFastT = 0;
                if (this.time - this.lastTooFast > 10) {
                  this.lastTooFast = this.time;
                  ev.push({ type: 'tooFast' });
                }
              }
            } else {
              s.tooFastT = Math.max(0, s.tooFastT - dt);
              const fall = jig.falling && jig.sinceJerk > 0.3 ? 1.1 : 0;
              const steady = jig.reeling ? 0.45 * (1 - jig.speed / MAX_ATTACK_SPEED) : 0;
              const still = jig.onBottom ? 0.04 : 0.15;
              const p = 0.6 * help * Math.max(fall, steady, still) * s.aggression * Math.min(1.3, act + 0.2);
              if (r.chance(p * dt)) {
                s.state = 'grab';
                s.stateT = 0;
                s.excite = 1;
                ev.push({ type: 'bite', squid: s });
                continue;
              }
            }
          }
          if (s.interest < 0.15) {
            s.state = 'roam';
            s.cooldown = 6;
          }
        }
      }

      if (s.state === 'flee') {
        const away = jig ? Math.sign(s.x - jig.x) || 1 : 1;
        tx = s.x + away * 3;
        ty = s.y + 1;
        maxV = 1.6;
        if (s.stateT > 2.5) {
          s.state = 'roam';
          s.cooldown = 15;
          s.homeX = s.x;
          s.homeY = s.y;
        }
      }

      // Movimiento con dirección suave.
      const ddx = tx - s.x;
      const ddy = ty - s.y;
      const dd = Math.hypot(ddx, ddy) || 1;
      const v = Math.min(maxV, dd * 1.5);
      const k = 1 - Math.exp(-4 * dt);
      s.vx += ((ddx / dd) * v - s.vx) * k;
      s.vy += ((ddy / dd) * v - s.vy) * k;
      s.x = clamp(s.x + s.vx * dt, 0.5, spot.maxCast + 10);
      s.y = clamp(s.y + s.vy * dt, 0.3, spot.depth(s.x) - 0.15);
    }
    return ev;
  }
}
