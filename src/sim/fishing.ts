import { Rng, clamp } from './rng';
import { TRASH, pickTrash, type TrashId } from '../data/economy';
import type { Conditions } from './conditions';
import type { Spot, BottomType } from './spot';
import { SquidPopulation, type JigSense, type Squid, MAX_ATTACK_SPEED } from './squid';
import { speciesActivity, onshoreWind } from './activity';
import { colorMatch, type Tackle } from '../data/tackle';
import { SPECIES, mantleCmFromWeight, type SpeciesId } from '../data/species';

/**
 * Simulación de una sesión de egging desde costa (vista lateral 2D).
 * Coordenadas: x = distancia mar adentro desde el muelle (m); y = profundidad (m, positiva hacia abajo).
 * La puntera de la caña está en (tipX, -tipH).
 */

export type Phase = 'idle' | 'casting' | 'fishing' | 'fight' | 'landing' | 'result';
export type LandMethod = 'pulso' | 'salabre';

export interface Catch {
  species: SpeciesId;
  /** Si no es un cefalópodo sino basura del fondo (bota, lata...). */
  trash?: TrashId;
  weightG: number;
  mantleCm: number;
  x: number;
  depth: number;
  time: Date;
  /** Calamar gigante (jefe). */
  boss?: boolean;
}

export interface Mark {
  x: number;
  depth: number;
  weightG: number;
  species: SpeciesId;
}

export type SimEvent =
  | { type: 'cast'; distance: number }
  | { type: 'castBreak' }
  | { type: 'splash'; x: number }
  | { type: 'bottom'; x: number; kind: BottomType }
  | { type: 'jerk'; strength: number; effective: number }
  | { type: 'slackJerk' }
  | { type: 'bite'; weightG: number }
  | { type: 'hooked'; auto: boolean; trash?: TrashId; boss?: boolean }
  | { type: 'bossInk' }
  | { type: 'trashLost' }
  | { type: 'missed' }
  | { type: 'dropped' }
  | { type: 'tooFast' }
  | { type: 'spooked' }
  | { type: 'jet' }
  | { type: 'tear' }
  | { type: 'unhooked' }
  | { type: 'lineBreak' }
  | { type: 'surface' }
  | { type: 'landed'; catch: Catch }
  | { type: 'landFail' }
  | { type: 'retrieved' }
  | { type: 'knot'; outside: boolean }
  | { type: 'fightJerk' }
  | { type: 'snag'; kind: SnagKind; x: number }
  | { type: 'unsnag'; kind: SnagKind }
  | { type: 'snagBreak'; kind: SnagKind }
  | { type: 'weed'; x: number }
  | { type: 'weedClean' };

export type SnagKind = 'roca' | 'posidonia' | 'cabo';

interface Snag {
  kind: SnagKind;
  x: number;
  y: number;
  /** Tensión acumulada al tirar del enganche (kg). */
  T: number;
  slackTryT: number;
}

interface Vec {
  x: number;
  y: number;
}

interface Fight {
  squid: Squid;
  W: number; // kg
  u: number; // velocidad del calamar alejándose (m/s); negativa = viene hacia ti
  /** Hacia dónde va u: el calamar "avisa" antes de estirar (u sube en unas décimas). */
  uTarget: number;
  uT: number;
  T: number; // tensión (kg)
  slackT: number;
  overT: number;
  tearLimit: number;
  landT: number;
  /** Basura enganchada: peso muerto, ni corre ni se raja. */
  trash?: TrashId;
  /** Lo bien clavado que está (1 = firme, 0 = se suelta). Baja fuera de la franja buena y se recupera dentro. */
  hold: number;
  lastBad: 'tear' | 'unhooked';
  /** Calamar gigante (jefe): pelea más larga y dura. */
  boss?: boolean;
  /** Distancia al clavar (para las fases del jefe). */
  startL: number;
  inks: number;
}

const BASE_CAST = 42;
/** Velocidad máxima soltando hilo con el carrete abierto (m/s). */
export const MAX_LET_OUT = 1.5;
/** Parte del exceso de tensión que sigue llegando al calamar aunque el freno patine. */
const DRAG_LEAK = 0.5;

export class FishingSession {
  phase: Phase = 'idle';
  readonly tip: Vec;
  jig: Vec;
  vel: Vec = { x: 0, y: 0 };
  /** Línea fuera (m) desde la puntera hasta la jibionera. */
  L: number;
  reel = 0;
  time = 0;
  speed = 0;
  onBottom = false;
  lastJerkT = -99;
  /** Segundos de caída desde el amerizaje o el último tirón (para "contar"). */
  fallT = 0;
  private jerkTimes: number[] = [];
  private touchedBottom = false;
  private grab: { squid: Squid; until: number } | null = null;
  fight: Fight | null = null;
  cast: { t: number; dur: number; dist: number } | null = null;
  pendingCatch: Catch | null = null;
  trail: { x: number; y: number }[] = [];
  marks: Mark[] = [];
  lostJigs = 0;
  /** Enganche en el fondo (enroque o alguero). */
  snag: Snag | null = null;
  /** Cabos de fondeo que cruzan la línea de lance (distancia desde la orilla, m). Van de la superficie al fondo. */
  ropes: number[] = [];
  /** La jibionera lleva algas: casi no atrae hasta que la recojas y la limpies. */
  weed = false;
  private weedT = 0;
  readonly pop: SquidPopulation;
  private events: SimEvent[] = [];
  private knotWasOutside = true;
  /**
   * Ayuda al jugador (0 = realista, 1 = iniciado): más calamares interesados, más tiempo
   * para clavar, se clavan solos más a menudo con el hilo tenso y menos enganches.
   */
  assist = 1;
  /** Hilo que está soltando el freno ahora mismo (m/s), para el sonido de la chicharra. */
  dragSlip = 0;
  /** Modo Arcade: en cada lance aparece un calamar con ganas y, si no clavas a tiempo, se clava solo. */
  arcade = false;
  /** Lo bueno que es el sitio elegido en el muelle ahora mismo (≈0.7..1.4): más calamares y más grandes. */
  spotBonus = 1;
  /** Calamares más grandes (mar abierto). */
  sizeMul = 1;
  /** Probabilidad de que lo que se clave sea un calamar gigante (jefe). */
  bossChance = 0.035;
  private arcadeSpawned = false;
  /** Tutorial: cuando no es null, la pelea no puede rajar ni soltar al calamar. */
  forgiving = false;

  constructor(
    public spot: Spot,
    public tackle: Tackle,
    public cond: Conditions,
    private rng: Rng,
  ) {
    this.tip = { x: spot.tipX, y: -spot.tipH };
    this.L = spot.tipH - 0.3;
    this.jig = this.hangPos();
    this.pop = new SquidPopulation(rng);
    this.knotWasOutside = this.knotOutside;
  }

  // ---------------------------------------------------------------- consultas

  get slack(): number {
    return Math.max(0, this.L - this.dist());
  }

  /** ¿El nudo (y la starlite) está fuera de la puntera? */
  get knotOutside(): boolean {
    return this.L > this.tackle.leaderLen + 0.03;
  }

  /** Distancia entre el nudo y la puntera (m). Negativa = nudo dentro de las anillas. */
  get knotToTip(): number {
    return this.L - this.tackle.leaderLen;
  }

  get depthHere(): number {
    return this.spot.depth(this.jig.x);
  }

  get grabbed(): boolean {
    return this.grab !== null;
  }

  get activity(): number {
    return speciesActivity(SPECIES.loligo, this.cond, this.spot);
  }

  attraction(): number {
    const c = this.cond;
    const cm = colorMatch(this.tackle.color, { night: c.night, twilight: c.twilight, clarity: c.clarity, moonIllum: c.moonIllum, cloud: c.cloud });
    const rattle = this.tackle.jig.rattle ? (c.clarity < 0.6 || c.night > 0.5 ? 1.08 : 0.97) : 1;
    return this.tackle.jig.attraction * cm * this.tackle.leader.stealth * rattle * (this.weed ? 0.25 : 1);
  }

  private dist(): number {
    return Math.hypot(this.jig.x - this.tip.x, this.jig.y - this.tip.y);
  }

  private hangPos(): Vec {
    return { x: this.tip.x + 0.15, y: Math.min(0, this.tip.y + this.L) };
  }

  private emit(e: SimEvent) {
    this.events.push(e);
  }

  // ---------------------------------------------------------------- acciones

  setReel(speed: number) {
    // Negativo = soltando hilo (carrete abierto).
    this.reel = Math.max(-MAX_LET_OUT, speed);
  }

  /** Soltar hilo en reposo (para sacar el nudo de las anillas). */
  letOut(m: number) {
    if (this.snag) {
      this.trySlackFree();
      return;
    }
    if (this.phase !== 'idle') return;
    this.L = Math.min(this.spot.tipH - 0.3, this.L + m);
    this.jig = this.hangPos();
  }

  setTackle(t: Tackle) {
    if (this.phase === 'idle') this.tackle = t;
  }

  /** Desvío del lance respecto a la orientación del puesto (grados, + a la derecha). */
  aimDeg = 0;
  get facing(): number {
    return this.spot.facing + this.aimDeg;
  }

  /** Cancela el lance (cayó en las piedras o sobre otra línea): se recoge sin perder la jibionera. */
  abortCast() {
    if (this.phase === 'casting' || this.phase === 'fishing') this.toIdle();
  }

  /** Corriente en m/s a lo largo de la dirección de lance (+ = alejándose del muelle). */
  currentAlong(): number {
    const c = this.cond;
    if (!c.currentKn) return 0;
    return c.currentKn * 0.514 * Math.cos(((c.currentTo - this.facing) * Math.PI) / 180);
  }

  /** Lance con potencia 0..1. Devuelve false si no se puede lanzar ahora. */
  doCast(power: number): boolean {
    if (this.phase !== 'idle') return false;
    const lead = this.tackle.leaderLen;
    if (!this.knotOutside && this.rng.chance(0.35)) {
      // Nudo dentro de las anillas: al lanzar se engancha y revienta.
      this.lostJigs++;
      this.emit({ type: 'castBreak' });
      this.L = this.spot.tipH - 0.3;
      this.jig = this.hangPos();
      return true;
    }
    const hangF = this.L > lead + 0.8 ? 1 - Math.min(0.25, (this.L - lead - 0.8) * 0.12) : this.knotOutside ? 1 : 0.95;
    const diff = ((this.cond.windFrom - this.facing + 540) % 360) - 180;
    const head = this.cond.windKn * Math.cos((diff * Math.PI) / 180); // + = viento de cara
    const windF = clamp(1 - 0.012 * head, 0.7, 1.15);
    const t = this.tackle;
    const dist = clamp(BASE_CAST * t.jig.cast * t.line.cast * (0.3 + 0.7 * clamp(power, 0, 1)) * hangF * windF, 5, this.spot.maxCast);
    this.cast = { t: 0, dur: 0.7 + dist / 28, dist };
    this.phase = 'casting';
    this.emit({ type: 'cast', distance: dist });
    return true;
  }

  jerk(strength: number) {
    strength = clamp(strength, 0, 1);
    if (this.phase === 'fight' && this.fight) {
      // Un tirón con el calamar clavado: pico de tensión, se puede rajar.
      this.fight.T += 0.45 * this.fight.tearLimit * (0.5 + strength);
      this.emit({ type: 'fightJerk' });
      return;
    }
    if (this.phase !== 'fishing') return;
    if (this.snag) {
      this.jerkSnag(strength);
      return;
    }
    this.jerkTimes.push(this.time);
    this.jerkTimes = this.jerkTimes.filter((t) => this.time - t < 4);

    if (this.grab) {
      // Clavada.
      const p = this.forgiving ? 1 : 0.88 * this.tackle.jig.hooks * (strength > 0.25 ? 1 : 0.6);
      const sq = this.grab.squid;
      this.grab = null;
      if (this.rng.chance(p)) this.startFight(sq, false);
      else {
        this.pop.flee(sq);
        this.emit({ type: 'missed' });
      }
      return;
    }

    const pull = 0.5 + 1.5 * strength;
    const eff = pull - this.slack;
    if (eff <= 0.1) {
      this.emit({ type: 'slackJerk' });
    } else {
      const d = this.dist() || 1;
      const tx = (this.tip.x - this.jig.x) / d;
      const ty = (this.tip.y - this.jig.y) / d;
      let dx = tx * 0.55;
      let dy = ty * 0.55 - 0.45;
      const n = Math.hypot(dx, dy) || 1;
      dx /= n;
      dy /= n;
      const v0 = Math.min(eff * 3, 4.5);
      this.vel.x += dx * v0;
      this.vel.y += dy * v0;
      this.onBottom = false;
      this.emit({ type: 'jerk', strength, effective: eff });
    }
    this.lastJerkT = this.time;
    this.fallT = 0;
    this.touchedBottom = false;
    for (const e of this.pop.onJerk(strength, this.jerkTimes.length, this.jig.x, this.jig.y)) this.emit(e as SimEvent);
  }

  land(method: LandMethod) {
    if (this.phase !== 'landing' || !this.fight) return;
    const W = this.fight.W;
    const p = method === 'salabre' ? 0.96 : W <= 0.25 ? 0.97 : clamp(0.97 - (W - 0.25) * 0.9, 0.15, 0.97);
    const sq = this.fight.squid;
    const trash = this.fight.trash;
    const boss = this.fight.boss;
    this.pop.remove(sq);
    this.fight = null;
    if (this.rng.chance(p)) {
      const c: Catch = {
        trash,
        species: sq.species,
        weightG: sq.weightG,
        mantleCm: mantleCmFromWeight(sq.species, sq.weightG),
        x: this.lastHookX,
        depth: this.lastHookDepth,
        time: new Date(this.cond.time),
        boss,
      };
      this.pendingCatch = c;
      if (!trash) this.marks.push({ x: c.x, depth: c.depth, weightG: c.weightG, species: c.species });
      this.phase = 'result';
      this.emit({ type: 'landed', catch: c });
    } else {
      this.emit({ type: 'landFail' });
      this.toIdle();
    }
  }

  /** Cierra la ficha de captura (quedársela o soltarla ya se gestiona fuera). */
  finishCatch() {
    this.pendingCatch = null;
    this.toIdle();
  }

  private lastHookX = 0;
  private lastHookDepth = 0;

  private startFight(sq: Squid, auto: boolean) {
    sq.state = 'hooked';
    this.lastHookX = Math.round(this.jig.x * 10) / 10;
    this.lastHookDepth = Math.round(this.jig.y * 10) / 10;
    // La carne del calamar aguanta poco: si tiras de más, le arrancas un brazo o el manto.
    // Al notar el anzuelo, lo primero que hace es una arrancada: canta el freno.
    // De vez en cuando, lo que se clava es un calamar gigante: el jefe del puerto.
    const boss = !this.forgiving && !sq.tutorial && sq.species === 'loligo' && this.rng.chance(this.bossChance * this.spotBonus);
    let W = sq.weightG / 1000;
    if (boss) {
      sq.weightG = Math.round(this.rng.range(2600, 3900));
      W = sq.weightG / 1000;
    } else if (this.sizeMul !== 1 && !sq.tutorial && !this.forgiving) {
      sq.weightG = Math.round(sq.weightG * this.sizeMul);
      W = sq.weightG / 1000;
    }
    this.fight = {
      squid: sq,
      W,
      u: 0,
      uTarget: 0.5 + 0.9 * Math.min(W, 1.6),
      uT: this.rng.range(0.6, 1),
      T: 0.2,
      slackT: 0,
      overT: 0,
      tearLimit: (0.35 + 0.9 * W) * (1 + 0.1 * this.assist),
      landT: 0,
      hold: 1,
      lastBad: 'unhooked',
      boss,
      startL: this.L,
      inks: 0,
    };
    this.phase = 'fight';
    // En Arcade no hay que tocar el freno: se ajusta solo a lo que aguanta este calamar.
    if (this.arcade) this.tackle = { ...this.tackle, drag: Math.min(this.fight.tearLimit * 0.75, Math.min(this.tackle.leader.breakKg, this.tackle.line.breakKg) * 0.7) };
    this.emit({ type: 'hooked', auto, boss });
  }

  private hookTrash() {
    const id = pickTrash(this.rng.next());
    const t = TRASH[id];
    const W = t.weightG / 1000;
    const dummy: Squid = {
      id: -1, species: 'loligo', x: this.jig.x, y: this.jig.y, vx: 0, vy: 0, homeX: 0, homeY: 0, wx: 0, wy: 0, wt: 0,
      weightG: t.weightG, state: 'hooked', interest: 0, stateT: 0, aggression: 0, cooldown: 0, excite: 0, tooFastT: 0,
    };
    this.lastHookX = Math.round(this.jig.x * 10) / 10;
    this.lastHookDepth = Math.round(this.jig.y * 10) / 10;
    const lineBreak = Math.min(this.tackle.leader.breakKg, this.tackle.line.breakKg);
    // Peso muerto que se arrastra un poco: no estira, pero si tiras de más se desprende o rompe.
    this.fight = { squid: dummy, W, u: 0.05, uTarget: 0.05, uT: 1e9, T: 0.2, slackT: 0, overT: 0, tearLimit: Math.max(0.6, lineBreak * 0.5), landT: 0, trash: id, hold: 1, lastBad: 'unhooked', startL: this.L, inks: 0 };
    this.phase = 'fight';
    this.emit({ type: 'hooked', auto: true, trash: id });
  }

  /** Deja el aparejo recogido (al volver al inicio). */
  reset() {
    this.fight = null;
    this.snag = null;
    this.toIdle();
  }

  private toIdle() {
    this.phase = 'idle';
    this.dragSlip = 0;
    this.grab = null;
    this.snag = null;
    this.fight = null;
    this.L = this.spot.tipH - 0.3;
    this.jig = this.hangPos();
    this.vel = { x: 0, y: 0 };
    this.trail = [];
  }

  // ---------------------------------------------------------------- bucle

  update(dt: number): SimEvent[] {
    this.time += dt;
    const prev = { ...this.jig };

    const env = {
      spot: this.spot,
      activity: {
        loligo: speciesActivity(SPECIES.loligo, this.cond, this.spot) * this.spotBonus,
        alloteuthis: speciesActivity(SPECIES.alloteuthis, this.cond, this.spot) * this.cond.night * this.spotBonus,
      },
      night: this.cond.night,
      clarity: this.cond.clarity,
    };

    switch (this.phase) {
      case 'idle':
        if (this.reel !== 0) {
          this.L = clamp(this.L - this.reel * 0.5 * dt, 0.25, this.spot.tipH - 0.3);
          this.jig = this.hangPos();
        }
        break;
      case 'casting':
        this.updateCast(dt);
        break;
      case 'fishing':
        this.updateFishing(dt);
        break;
      case 'fight':
      case 'landing':
        this.updateFight(dt);
        break;
    }

    const knotOut = this.knotOutside;
    if (knotOut !== this.knotWasOutside && (this.phase === 'idle' || this.phase === 'fishing')) {
      this.emit({ type: 'knot', outside: knotOut });
    }
    this.knotWasOutside = knotOut;

    const inst = Math.hypot(this.jig.x - prev.x, this.jig.y - prev.y) / Math.max(dt, 1e-4);
    this.speed += (inst - this.speed) * (1 - Math.exp(-6 * dt));

    const sense: JigSense | null =
      this.phase === 'fishing' && !this.snag
        ? {
            x: this.jig.x,
            y: this.jig.y,
            speed: this.speed,
            sinceJerk: this.time - this.lastJerkT,
            falling: !this.onBottom && this.vel.y > 0.05,
            reeling: this.reel > 0.05,
            onBottom: this.onBottom,
            attraction: this.attraction(),
            assist: this.assist,
          }
        : null;

    for (const e of this.pop.update(dt, sense, env)) {
      if (e.type === 'bite') this.onBite(e.squid);
      else this.emit(e);
    }
    // Devolvemos también lo que emitieron las acciones (lance, tirón...) desde el último paso.
    const out = this.events;
    this.events = [];
    return out;
  }

  private updateCast(dt: number) {
    const c = this.cast!;
    c.t += dt;
    const k = Math.min(1, c.t / c.dur);
    this.jig = { x: this.tip.x + c.dist * k, y: this.tip.y * (1 - k) - 10 * k * (1 - k) };
    if (k >= 1) {
      this.phase = 'fishing';
      this.jig = { x: this.tip.x + c.dist, y: 0 };
      this.vel = { x: 0, y: 0 };
      const cross = Math.abs(Math.sin(((this.cond.windFrom - this.facing) * Math.PI) / 180)) * this.cond.windKn;
      this.L = this.dist() + 0.6 + cross * 0.05;
      this.fallT = 0;
      this.lastJerkT = -99;
      this.touchedBottom = false;
      this.trail = [];
      this.cast = null;
      this.arcadeSpawned = false;
      this.emit({ type: 'splash', x: this.jig.x });
    }
  }

  private updateFishing(dt: number) {
    const jig = this.tackle.jig;
    if (this.grab) {
      // El calamar sujeta la jibionera: la línea deja de caer.
      const sq = this.grab.squid;
      this.vel = { x: 0, y: 0 };
      if (this.reel > 0) this.L = Math.max(this.dist(), this.L - this.reel * dt);
      sq.x = this.jig.x + 0.15;
      sq.y = this.jig.y + 0.1;
      if (this.time > this.grab.until) {
        this.grab = null;
        // Con el hilo tenso, a veces se clava solo contra la corona de la jibionera (en Arcade, siempre).
        if (this.arcade || (this.slack < 0.3 && this.rng.chance(0.12 + 0.33 * this.assist))) {
          this.startFight(sq, true);
          return;
        }
        if (this.rng.chance(0.6)) {
          sq.state = 'follow';
          sq.interest = 0.5;
        } else this.pop.flee(sq);
        this.emit({ type: 'dropped' });
      }
      return;
    }

    if (this.snag) {
      this.updateSnag(dt);
      return;
    }
    // Arcade: un calamar decidido aparece en cuanto la jibionera lleva un poco cayendo.
    if (this.arcade && !this.arcadeSpawned && !this.forgiving && this.fallT > 1.5) {
      this.arcadeSpawned = true;
      const w = Math.round(clamp(170 * this.spotBonus * this.sizeMul * Math.exp(0.6 * this.rng.gauss()), 60, 1600));
      this.pop.spawnNear(this.jig.x, this.jig.y, 'loligo', w, false);
    }
    if (this.reel > 0) this.L = Math.max(this.spot.tipH, this.L - this.reel * dt);
    else if (this.reel < 0) this.L = Math.min(this.spot.maxCast + 30, this.L - this.reel * dt);
    this.fallT += dt;

    const sink = 1 / jig.secPerMeter;
    this.vel.x *= Math.exp(-3 * dt);
    this.vel.y *= Math.exp(-3 * dt);
    // Peso aparente con rozamiento: la velocidad terminal es justo la de hundimiento del modelo.
    if (!this.onBottom) {
      this.vel.y += 3 * sink * dt;
      // La corriente arrastra la jibionera (la componente hacia fuera/dentro del muelle).
      this.vel.x += 3 * this.currentAlong() * 0.5 * dt;
    }
    this.jig.x += this.vel.x * dt;
    this.jig.y += this.vel.y * dt;

    // Restricción de la línea: la jibionera no puede alejarse más que la línea que hay fuera.
    let d = this.dist();
    if (d > this.L) {
      const rx = (this.jig.x - this.tip.x) / d;
      const ry = (this.jig.y - this.tip.y) / d;
      this.jig.x = this.tip.x + rx * this.L;
      this.jig.y = this.tip.y + ry * this.L;
      const vr = this.vel.x * rx + this.vel.y * ry;
      if (vr > 0) {
        this.vel.x -= rx * vr;
        this.vel.y -= ry * vr;
      }
    }
    // Superficie.
    if (this.jig.y < 0) {
      this.jig.y = 0;
      if (this.vel.y < 0) this.vel.y = 0;
      d = this.dist();
      if (d > this.L) this.jig.x = this.tip.x + Math.sqrt(Math.max(0, this.L * this.L - this.tip.y * this.tip.y));
    }
    // Fondo.
    const depth = this.spot.depth(this.jig.x);
    if (this.jig.y >= depth) {
      this.jig.y = depth;
      if (this.vel.y > 0) this.vel.y = 0;
      this.vel.x *= Math.exp(-8 * dt);
      if (!this.onBottom && !this.touchedBottom) this.emit({ type: 'bottom', x: this.jig.x, kind: this.spot.bottom(this.jig.x) });
      this.onBottom = true;
      this.touchedBottom = true;
    } else if (this.jig.y < depth - 0.05) {
      this.onBottom = false;
    }

    this.checkSnag(dt);
    // Arrastrando por el fondo a veces sube basura (bota, lata, bolsa...).
    if (!this.snag && this.onBottom && this.reel > 0.05 && !this.forgiving && this.rng.chance(0.02 * (1 + 0.5 * this.assist) * dt)) {
      this.hookTrash();
      return;
    }

    this.trail.push({ x: this.jig.x, y: this.jig.y });
    if (this.trail.length > 900) this.trail.shift();

    if (this.jig.x < this.tip.x + 1.5 && this.jig.y <= 0.05) {
      this.toIdle();
      this.emit({ type: 'retrieved' });
      if (this.weed) {
        this.weed = false;
        this.emit({ type: 'weedClean' });
      }
    }
  }

  /** Probabilidad de engancharse al arrastrar o rozar el fondo de piedras o algas. */
  private checkSnag(dt: number) {
    // Un cabo de fondeo: si la jibionera pasa rozándolo a media agua, se lía.
    if (!this.forgiving && this.jig.y > 0.25 && this.speed > 0.03) {
      for (const r of this.ropes) {
        if (Math.abs(this.jig.x - r) < 0.45 && this.rng.chance(1.4 * (1 - 0.4 * this.assist) * dt)) {
          this.snag = { kind: 'cabo', x: this.jig.x, y: this.jig.y, T: 0, slackTryT: 0 };
          this.vel = { x: 0, y: 0 };
          this.emit({ type: 'snag', kind: 'cabo', x: this.jig.x });
          return;
        }
      }
    }
    const kind = this.spot.bottom(this.jig.x);
    if (kind === 'arena') {
      this.weedT = Math.max(0, this.weedT - dt);
      return;
    }
    const nearBottom = this.spot.depth(this.jig.x) - this.jig.y < 0.25;
    if (!nearBottom) return;
    // Lo peligroso es arrastrar pegado al fondo recogiendo; rozarlo al dar un tirón engancha poco.
    const dragging = this.onBottom && this.reel > 0.05;
    const moving = this.speed > 0.08;
    const perSec = (kind === 'roca' ? (dragging ? 0.35 : moving ? 0.06 : 0.01) : dragging ? 0.18 : moving ? 0.05 : 0.005) * (1 - 0.4 * this.assist);
    if (this.rng.chance(perSec * dt)) {
      this.snag = { kind, x: this.jig.x, y: this.jig.y, T: 0, slackTryT: 0 };
      this.vel = { x: 0, y: 0 };
      this.emit({ type: 'snag', kind, x: this.jig.x });
      return;
    }
    if (kind === 'posidonia' && dragging && !this.weed) {
      this.weedT += dt;
      if (this.weedT > 1.2) {
        this.weed = true;
        this.weedT = 0;
        this.emit({ type: 'weed', x: this.jig.x });
      }
    }
  }

  private updateSnag(dt: number) {
    const sn = this.snag!;
    this.jig.x = sn.x;
    this.jig.y = sn.y;
    sn.slackTryT = Math.max(0, sn.slackTryT - dt);
    // Recoger con la jibionera enganchada carga la caña hasta que algo cede.
    const d = this.dist();
    if (this.reel > 0) this.L = Math.max(d - 1.2, this.L - this.reel * dt);
    else if (this.reel < -0.1) this.trySlackFree();
    const stretch = Math.max(0, d - this.L);
    sn.T += ((stretch * 6) - sn.T) * (1 - Math.exp(-6 * dt));
    // En el alguero, tirando suave a veces sale con algas.
    if (sn.kind === 'posidonia' && sn.T > 0.8 && this.rng.chance(0.5 * dt)) {
      this.freeSnag();
      this.weed = true;
      this.emit({ type: 'weed', x: this.jig.x });
      return;
    }
    const breakKg = Math.min(this.tackle.leader.breakKg, this.tackle.line.breakKg);
    if (sn.T > breakKg) {
      this.loseToSnag();
    }
  }

  private jerkSnag(strength: number) {
    const sn = this.snag!;
    const p = sn.kind === 'posidonia' ? 0.15 + 0.4 * strength : sn.kind === 'cabo' ? 0.1 + 0.2 * strength : 0.06 + 0.12 * strength;
    if (this.rng.chance(p)) {
      this.freeSnag();
      if (sn.kind === 'posidonia') {
        this.weed = true;
        this.emit({ type: 'weed', x: this.jig.x });
      }
    } else {
      sn.T += 1 + 2 * strength;
    }
  }

  /** Truco de dar hilo: la jibionera cae hacia atrás y a veces se suelta de la piedra. */
  private trySlackFree() {
    const sn = this.snag!;
    if (sn.slackTryT > 0) return;
    sn.slackTryT = 2.5;
    this.L += 1.5;
    sn.T = 0;
    if (this.rng.chance(sn.kind === 'roca' ? 0.28 : 0.2)) this.freeSnag();
  }

  private freeSnag() {
    const kind = this.snag!.kind;
    this.snag = null;
    this.jig.y = Math.max(0, this.jig.y - 0.3);
    this.vel = { x: 0, y: -0.3 };
    this.onBottom = false;
    this.lastJerkT = this.time;
    this.emit({ type: 'unsnag', kind });
  }

  /** Romper a mano o porque ha cedido el bajo: se pierde la jibionera. */
  breakOff() {
    if (this.snag) this.loseToSnag();
  }

  private loseToSnag() {
    const kind = this.snag!.kind;
    this.snag = null;
    this.lostJigs++;
    this.weed = false;
    this.emit({ type: 'snagBreak', kind });
    this.toIdle();
  }

  /** Tensión normalizada del enganche respecto a la rotura (para la barra). */
  get snagTensionN(): number {
    if (!this.snag) return 0;
    return this.snag.T / Math.min(this.tackle.leader.breakKg, this.tackle.line.breakKg);
  }

  private onBite(sq: Squid) {
    if (this.phase !== 'fishing' || this.grab) {
      sq.state = 'follow';
      return;
    }
    this.emit({ type: 'bite', weightG: sq.weightG });
    const tight = this.slack < 0.1;
    if (this.reel > 0.1 && tight && this.rng.chance(0.55 * this.tackle.jig.hooks)) {
      this.startFight(sq, true);
      return;
    }
    const k = 1 + 0.7 * this.assist;
    this.grab = { squid: sq, until: this.time + this.rng.range(1.0, 1.8) * k };
  }

  /** Tutorial: ¿la tiene agarrada ahora mismo? (para pararlo todo y enseñar a clavar). */
  get grabLeft(): number {
    return this.grab ? this.grab.until - this.time : 0;
  }

  /** Tutorial: alarga la agarrada mientras el juego está "a cámara lenta". */
  holdGrab(dt: number) {
    if (this.grab) this.grab.until += dt;
  }

  /** Tutorial: coloca un calamar decidido junto a la jibionera. */
  spawnTutorialSquid() {
    const w = Math.round(clamp(230 * Math.exp(0.35 * this.rng.gauss()), 140, 520));
    this.pop.spawnNear(this.jig.x, this.jig.y, 'loligo', w);
  }

  /** Al acabar el tutorial se van los calamares de prácticas (eran más agresivos de lo normal). */
  clearTutorialSquids() {
    this.pop.squids = this.pop.squids.filter((q) => !q.tutorial || q.state === 'hooked');
  }

  private updateFight(dt: number) {
    const f = this.fight!;
    const W = f.W;
    const R = this.phase === 'landing' ? 0 : this.reel;

    f.uT -= dt;
    if (f.uT <= 0) {
      const r = this.rng.next();
      if (r < (f.boss ? 0.38 : 0.3)) {
        // Arrancada (chorro de agua): estira y saca hilo si el freno cede.
        f.uTarget = f.boss ? this.rng.range(1.2, 1.9) : 0.5 + 0.9 * W;
        f.uT = this.rng.range(0.7, 1.3);
        this.emit({ type: 'jet' });
      } else if (r < 0.55) {
        // Viene hacia ti: hay que recoger rápido o el hilo se afloja.
        f.uTarget = -0.6;
        f.uT = this.rng.range(1, 1.8);
      } else {
        // Se deja traer.
        f.uTarget = -0.15;
        f.uT = this.rng.range(1.2, 2.4);
      }
    }
    // El cambio no es instantáneo: da unas décimas para reaccionar.
    f.u += (f.uTarget - f.u) * (1 - Math.exp(-(f.uTarget > f.u ? 4 : 6) * dt));
    const u = this.phase === 'landing' ? Math.min(f.u, 0.3) : f.u;
    const { k, base } = this.fightParams(W);
    let target = base + (R + u) * k;
    let slip = 0;
    const drag = this.tackle.drag;
    if (target > drag) {
      // El freno suelta hilo, pero no del todo al instante: tirando a lo loco también se raja.
      slip = ((target - drag) / k) * 0.6;
      target = drag + (target - drag) * this.leak;
    }
    f.T += (target - f.T) * (1 - Math.exp(-8 * dt));
    this.dragSlip = this.phase === 'fight' ? slip : 0;

    if (this.phase === 'fight') {
      // En modo iniciado cada vuelta de manivela gana algo más de hilo: peleas más cortas en el móvil.
      // El jefe cuesta mucho más de acercar.
      const gain = (1 + 0.6 * this.assist) * (f.boss ? 0.75 : 1);
      this.L = Math.max(this.spot.tipH + 0.5, this.L + (-R * gain + slip) * dt);
      // Jefe: al ir acercándolo suelta tinta y pega una arrancada brutal (dos veces).
      if (f.boss && f.inks < 2 && this.L < f.startL * (f.inks === 0 ? 0.66 : 0.33)) {
        f.inks++;
        f.uTarget = 2.4;
        f.uT = 1.6;
        this.emit({ type: 'bossInk' });
        this.emit({ type: 'jet' });
      }
      const d = this.dist() || 1;
      const rx = (this.jig.x - this.tip.x) / d;
      const ry = (this.jig.y - this.tip.y) / d;
      this.jig.x = this.tip.x + rx * this.L;
      this.jig.y = this.tip.y + ry * this.L + u * 0.25 * dt;
      this.jig.y = clamp(this.jig.y, 0, this.spot.depth(this.jig.x) - 0.1);
      f.squid.x = this.jig.x;
      f.squid.y = this.jig.y;
    } else {
      f.landT += dt;
    }

    const lineBreak = Math.min(this.tackle.leader.breakKg, this.tackle.line.breakKg);
    if (this.forgiving) {
      // Tutorial: la tensión no rompe nada, solo se avisa.
      f.T = Math.min(f.T, f.tearLimit * 0.98);
      f.overT = 0;
      f.slackT = 0;
      f.hold = 1;
    }
    if (f.T > lineBreak) {
      this.pop.remove(f.squid);
      this.lostJigs++;
      this.emit({ type: 'lineBreak' });
      this.toIdle();
      return;
    }
    // Fuera de la franja buena se va soltando poco a poco (barra de agarre); dentro se recupera.
    // Demasiada tensión le raja un brazo; hilo flojo y la jibionera (sin muerte) se sale.
    // En la pelea manda la franja que ve el jugador (la que se mueve en la barra de arriba);
    // al sacarlo (salabre/cuchara), la tensión.
    const zone = this.phase === 'fight' ? this.fightZone() : null;
    const over = f.T > f.tearLimit || (!!zone && R > zone.hi + 0.03);
    const under = !f.trash && (zone ? R < zone.lo - 0.03 : f.T < this.looseT(W));
    f.overT = over ? f.overT + dt : 0;
    f.slackT = under ? f.slackT + dt : 0;
    if (over || under) {
      // Unas décimas de margen antes de empezar a perder agarre.
      const grace = over ? f.overT > 0.15 : f.slackT > 0.25;
      const drain = (this.arcade ? 0.2 : 0.38) * (1 - 0.3 * this.assist + 0.3) * (f.boss ? 1.15 : 1);
      if (grace) f.hold -= drain * dt;
      f.lastBad = over ? 'tear' : 'unhooked';
      if (f.hold <= 0) {
        this.loseSquid(f.lastBad);
        return;
      }
    } else f.hold = Math.min(1, f.hold + (f.boss ? 0.08 : 0.14) * dt);

    if (this.phase === 'landing' && f.landT > 12 && this.rng.chance(dt * 0.3)) {
      this.loseSquid('unhooked');
      return;
    }

    if (this.phase === 'fight' && this.L <= this.spot.tipH + 0.9) {
      this.phase = 'landing';
      this.jig.y = 0;
      this.emit({ type: 'surface' });
    }
  }

  private loseSquid(kind: 'tear' | 'unhooked') {
    const f = this.fight!;
    this.dragSlip = 0;
    this.pop.flee(f.squid);
    f.squid.state = 'flee';
    this.fight = null;
    this.emit(f.trash ? { type: 'trashLost' } : { type: kind });
    // La jibionera queda libre donde estaba: se sigue pescando.
    this.phase = 'fishing';
    this.vel = { x: 0, y: 0 };
    this.lastJerkT = -99;
    this.fallT = 0;
  }

  private fightParams(W: number) {
    return { k: 0.3 + 0.6 * W, base: 0.1 + 0.3 * W };
  }

  /** Por debajo de esta tensión el hilo va flojo. */
  private looseT(W: number): number {
    return this.fightParams(W).base + 0.08;
  }

  /**
   * Franja de velocidad de recogida (m/s) que mantiene el hilo tenso sin rajar al calamar,
   * según lo que esté haciendo ahora (y hacia dónde va). Sirve para pintarla en el carrete.
   */
  fightBand(): { lo: number; hi: number } | null {
    const b = this.rawBand();
    // En la pelea nunca se suelta hilo con el carrete: si estira, cede el freno y como mucho se para de recoger.
    return b && { lo: Math.max(0, b.lo), hi: Math.max(0.04, b.hi) };
  }

  /**
   * La franja buena que se pinta en la barra de pelea: una zona de anchura fija que se mueve
   * según lo que hace el calamar (viene hacia ti → recoge rápido; se deja traer → ritmo medio;
   * arrancada → casi parar). Siempre cae dentro de lo que aguanta el aparejo.
   */
  fightZone(): { lo: number; hi: number } | null {
    const f = this.fight;
    const b = this.rawBand();
    if (!f || !b) return null;
    const w = (this.arcade ? 0.36 : 0.28) * (f.boss ? 0.85 : 1);
    let lo = Math.max(0, b.lo + 0.03);
    let hi = lo + w;
    if (hi > b.hi) {
      hi = Math.max(b.hi, 0.14);
      lo = Math.max(0, hi - w);
    }
    return { lo, hi };
  }

  private rawBand(): { lo: number; hi: number } | null {
    const f = this.fight;
    if (!f || this.phase !== 'fight') return null;
    const { k, base } = this.fightParams(f.W);
    // Se usa lo que va a hacer (uTarget) para avisar un poco antes.
    const u = Math.max(f.u, f.uTarget);
    const lo = (this.looseT(f.W) - base) / k - Math.min(f.u, f.uTarget);
    const safe = f.tearLimit * 0.92;
    const drag = this.tackle.drag;
    const tgt = safe <= drag ? safe : drag + (safe - drag) / this.leak;
    const hi = (tgt - base) / k - u;
    return { lo, hi };
  }

  /** Lo que se escapa por el freno por encima de su tarado: en Arcade el freno es casi perfecto. */
  private get leak(): number {
    return this.arcade ? 0.15 : DRAG_LEAK;
  }

  /** Agarre del calamar en la pelea (1 firme, 0 se suelta). */
  get hookHold(): number {
    return this.fight ? this.fight.hold : 1;
  }

  /** Progreso de la pelea (0 recién clavado, 1 en la superficie). */
  get fightProgress(): number {
    const f = this.fight;
    if (!f) return 0;
    const end = this.spot.tipH + 0.9;
    return clamp(1 - (this.L - end) / Math.max(1, f.startL - end), 0, 1);
  }

  get isBoss(): boolean {
    return !!this.fight?.boss;
  }

  /** Tensión normalizada 0..1+ respecto a lo que aguanta el calamar (para la barra). */
  get tensionN(): number {
    return this.fight ? this.fight.T / this.fight.tearLimit : 0;
  }

  /** Recogida demasiado rápida para que el calamar pueda atacar. */
  get tooFastNow(): boolean {
    return this.phase === 'fishing' && this.reel > 0 && this.speed > MAX_ATTACK_SPEED;
  }

  /** Viento de cara efectivo en el spot. */
  get onshoreKn(): number {
    return onshoreWind(this.cond, this.spot);
  }
}
