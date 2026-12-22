import { Rng, clamp } from './rng';
import { TRASH, pickTrash, type TrashId } from '../data/economy';
import type { Conditions } from './conditions';
import type { Spot, BottomType } from './spot';
import { SquidPopulation, type JigSense, type Squid, MAX_ATTACK_SPEED, SQUIDLIKE } from './squid';
import { RELICS, relicCoins, type RelicId } from '../data/relics';
import { lootHookRate, type BottomLoot } from './loot';
import { speciesActivity, onshoreWind } from './activity';
import { colorMatch, type Tackle } from '../data/tackle';
import { SPECIES, mantleCmFromWeight, type SpeciesId } from '../data/species';
import type { GameMode } from '../save';

/**
 * Simulación de una sesión de egging desde costa (vista lateral 2D).
 * Coordenadas: x = distancia mar adentro desde el muelle (m); y = profundidad (m, positiva hacia abajo).
 * La puntera de la caña está en (tipX, -tipH).
 *
 * Regla de oro: el carrete nunca gira al revés. El hilo solo sale por el freno (automático, en la
 * pelea), por la caída de la jibionera o al destensar un enganche.
 */

export type Phase = 'idle' | 'casting' | 'fishing' | 'fight' | 'landing' | 'result';
export type LandMethod = 'pulso' | 'salabre';

export interface Catch {
  species: SpeciesId;
  /** Si no es un cefalópodo sino basura del fondo (bota, lata...). */
  trash?: TrashId;
  /** Objeto raro o cofre sacado del fondo (barco). No es un cefalópodo: no va a las capturas. */
  relic?: RelicId;
  /** Doblones que trae (cofre) o que paga el anticuario (objeto raro). */
  relicCoins?: number;
  weightG: number;
  mantleCm: number;
  x: number;
  depth: number;
  time: Date;
  /** Calamar gigante (jefe). */
  boss?: boolean;
  /** Estrellas: 3 = limpia (nunca rojo ni flojo, sin brazo arrancado); 2 = normal; 1 = brazo arrancado. */
  quality?: 1 | 2 | 3;
  clean?: boolean;
  torn?: boolean;
  /** Mejor combo de sueltas perfectas de la pelea. */
  combo?: number;
  /** Montaje de barco: pesos (g) de los otros calamares clavados a la vez (doblete o triplete). */
  extra?: number[];
  perfectStrike?: boolean;
  mode?: GameMode;
  /** Cómo se pescó: desde costa, en barco a fondo (montaje), en barco lanzando la caña o al curry. */
  method?: CatchMethod;
  /** Sitio donde se pescó (nombre ya traducido, para el cuaderno y la tarjeta de compartir). */
  spot?: string;
  /** Jibionera con la que se pescó (marca, modelo, tamaño y color). */
  jig?: string;
}

export type CatchMethod = 'costa' | 'fondo' | 'lance' | 'curry' | 'nasa';

export interface Mark {
  x: number;
  depth: number;
  weightG: number;
  species: SpeciesId;
}

export type SimEvent =
  | { type: 'cast'; distance: number }
  | { type: 'splash'; x: number }
  | { type: 'bottom'; x: number; kind: BottomType }
  | { type: 'jerk'; strength: number; effective: number }
  | { type: 'slackJerk' }
  | { type: 'bite'; weightG: number }
  | { type: 'hooked'; auto: boolean; trash?: TrashId; relic?: RelicId; boss?: boolean; count?: number; species?: SpeciesId }
  | { type: 'bossInk' }
  | { type: 'trashLost' }
  | { type: 'missed' }
  | { type: 'dropped' }
  | { type: 'tooFast' }
  | { type: 'spooked' }
  /** Empieza una arrancada (chorro): el freno da hilo. */
  | { type: 'jet' }
  /** Se ha perdido el calamar por exceso de tensión sostenida (agarre a 0 en rojo). */
  | { type: 'tear' }
  | { type: 'unhooked' }
  | { type: 'lineBreak' }
  | { type: 'surface' }
  | { type: 'landed'; catch: Catch }
  | { type: 'landFail' }
  | { type: 'retrieved' }
  | { type: 'snag'; kind: SnagKind; x: number }
  | { type: 'unsnag'; kind: SnagKind }
  | { type: 'snagBreak'; kind: SnagKind }
  | { type: 'weed'; x: number }
  | { type: 'weedClean' }
  // ---- Pelea nueva (contrato WP1 → WP2/WP3) ----
  /** Aviso (telegraph) antes de un movimiento: 'jet' = se encoge (¡suelta!), 'come' = se gira hacia ti (¡recoge!). */
  | { type: 'warn'; kind: 'jet' | 'come' }
  /** Suelta/agarre perfecto (o clavada perfecta si strike). combo = combo actual tras sumar. */
  | { type: 'perfect'; combo: number; strike?: boolean }
  /** Brazo arrancado: no se pierde el calamar, baja la calidad. */
  | { type: 'tornArm' }
  /** El calamar está agotado: ¡ahora, recoge! */
  | { type: 'exhausted' }
  /** Fases del jefe (la 1 empieza al clavar). */
  | { type: 'bossPhase'; n: 2 | 3 }
  /** Red de seguridad (solo Arcade, una vez por pelea): cámara lenta y rótulo con la acción correcta. */
  | { type: 'rescue'; cue: 'jet' | 'come' }
  /** Montaje de varias jibioneras: en plena pelea otro calamar del banco se ha clavado en una jibionera libre. count = total clavados ahora. */
  | { type: 'extraHooked'; count: number; weightG: number; species: SpeciesId }
  /**
   * Montaje: se ha soltado uno de los calamares clavados, pero la pelea sigue con los demás.
   * main = era el de la jibionera de abajo (el que se clavó primero). count = los que quedan.
   */
  | { type: 'extraLost'; count: number; weightG: number; main?: boolean };

export type SnagKind = 'roca' | 'posidonia' | 'cabo';

interface Snag {
  kind: SnagKind;
  x: number;
  y: number;
  /** Tensión acumulada al tirar del enganche (kg). */
  T: number;
  slackTryT: number;
  /** Segundos seguidos sin recoger (a los 1,2 s el hilo se destensa solo). */
  noReelT: number;
  /** Tirones fallidos (en Arcade cada uno ayuda más). */
  fails: number;
}

interface Vec {
  x: number;
  y: number;
}

// ---------------------------------------------------------------- pelea

export type FightState = 'calma' | 'avisoJet' | 'arrancada' | 'avisoViene' | 'viene' | 'agotado' | 'tinta';

/** Lo que la interfaz necesita para pintar la pelea (WP2). Se devuelve SIEMPRE el mismo objeto (sin basura por frame). */
export interface FightView {
  state: FightState;
  /** Segundos que quedan de aviso (0 si no es un aviso). */
  warnLeft: number;
  /** Duración total del aviso actual (0 si no es un aviso). Extra al contrato: para dibujar la cuenta atrás. */
  warnDur: number;
  /** Tensión normalizada (1 = lo que aguanta la carne del calamar). */
  tau: number;
  good: [number, number];
  sweet: [number, number];
  /** Agarre 0..1 (a 0 se pierde). */
  hold: number;
  /** Energía del calamar 0..1. */
  energy: number;
  /** 0 recién clavado, 1 en la superficie. */
  progress: number;
  distM: number;
  combo: number;
  clean: boolean;
  torn: boolean;
  boss: boolean;
  bossPhase: 0 | 1 | 2 | 3;
  trash: boolean;
  /** Tesoro del fondo enganchado (cofre o reliquia): la barra de la pelea lo anuncia. */
  relic?: RelicId;
  /** Peso estimado (redondeado y con error) para el suspense en Lobo de Mar. */
  estG: number;
  /** Extra al contrato: la red de seguridad está activa (cámara lenta y rótulo). */
  rescue: boolean;
  /** Extra al contrato: el dedo está puesto (lo que el sim ha leído este frame). */
  held: boolean;
}

export interface FightTune {
  warn: number;
  firstWarn: number;
  good: readonly [number, number];
  sweet: readonly [number, number];
  holdTime: number;
  redGrace: number;
  redDrain: number;
  slackGrace: number;
  slackDrain: number;
  riseRate: number;
  jetOut: number;
  perfectWin: number;
  tearAt: number;
  lineBreak: boolean;
  /** Variación aleatoria del aviso (±, fracción). */
  warnJitter: number;
  /** Con un brazo ya arrancado, segundos acumulados por encima de τ=1 a los que se raja del todo. */
  tearLose: number;
}

/** Parámetros de la pelea por modo (Arcade = Grumete; experto = Lobo de Mar). */
export const FIGHT_TUNE: Readonly<Record<'arcade' | 'experto', FightTune>> = {
  arcade: {
    warn: 0.65, firstWarn: 1.0,
    good: [0.2, 0.95], sweet: [0.4, 0.8],
    holdTime: 6.0,
    redGrace: 0.3, redDrain: 0.35,
    slackGrace: 0.8, slackDrain: 0.22,
    riseRate: 3,
    jetOut: 1.4,
    perfectWin: 0.3,
    tearAt: 0.6,
    lineBreak: false,
    warnJitter: 0,
    tearLose: 1.8,
  },
  experto: {
    warn: 0.4, firstWarn: 0.55,
    good: [0.25, 0.9], sweet: [0.5, 0.75],
    holdTime: 10.0,
    redGrace: 0.15, redDrain: 0.5,
    slackGrace: 0.35, slackDrain: 0.4,
    riseRate: 8,
    jetOut: 1.8,
    perfectWin: 0.18,
    tearAt: 0.4,
    lineBreak: true,
    warnJitter: 0,
    tearLose: 2.4,
  },
};

/** Tensión objetivo τt por estado: [dedo puesto, dedo levantado]. */
export const FIGHT_TAU: Readonly<Record<FightState | 'basura', readonly [number, number]>> = {
  calma: [0.62, 0.15],
  avisoJet: [0.7, 0.2],
  arrancada: [1.15, 0.6],
  avisoViene: [0.55, 0.1],
  viene: [0.48, 0.02],
  agotado: [0.55, 0.15],
  // Tinta (jefe): se esconde en la nube y se deja traer, pero no se ve venir lo siguiente.
  tinta: [0.62, 0.15],
  basura: [0.5, 0.3],
};

interface Fight {
  squid: Squid;
  W: number; // kg
  T: number; // tensión (kg) = tau * tearLimit (curvatura de la caña)
  tearLimit: number;
  /** Lo que aguantaba antes de arrancarle un brazo (para el freno en Lobo de Mar). */
  limit0: number;
  /** Freno relativo a lo que aguanta (fijado al clavar: en la pelea el freno no se toca). */
  dragN: number;
  landT: number;
  /** Basura enganchada: peso muerto, ni corre ni se raja. */
  trash?: TrashId;
  /** Objeto raro o cofre enganchado: peso muerto como la basura. */
  relic?: RelicId;
  /** La pieza del fondo que se ha enganchado (vuelve a su sitio si se suelta). */
  loot?: BottomLoot;
  /** Lo bien clavado que está (1 = firme, 0 = se suelta). */
  hold: number;
  lastBad: 'tear' | 'unhooked';
  boss?: boolean;
  /** Distancia al clavar (para el progreso y las fases del jefe). */
  startL: number;
  /** Metros a recoger desde que se clavó. */
  dist0: number;
  inks: number;
  state: FightState;
  /** Tiempo que queda en el estado. */
  stateT: number;
  /** Tiempo que lleva en el estado. */
  stateEl: number;
  warnDur: number;
  /** Energía 0..1. */
  E: number;
  tau: number;
  combo: number;
  bestCombo: number;
  clean: boolean;
  torn: boolean;
  /** Tensión objetivo ×1/0,85 tras arrancarle un brazo (la carne aguanta menos). */
  fragile: number;
  overAcc: number;
  breakT: number;
  first: boolean;
  redT: number;
  slackT: number;
  prevH: boolean;
  perfectDone: boolean;
  perfectStrike: boolean;
  bossPhase: 0 | 1 | 2 | 3;
  /** Jefe, fase 2: alterna avisos. */
  swirl: number;
  /** Arrancadas encadenadas que quedan (doble arrancada del jefe). */
  chain: number;
  rescueUsed: boolean;
  rescueT: number;
  estG: number;
  good: [number, number];
  sweet: [number, number];
  /** Basura: segundos sin recoger. */
  idleT: number;
}

const BASE_CAST = 42;
/** Cámara lenta de la red de seguridad (Arcade). */
const RESCUE_DUR = 0.6;
const RESCUE_SCALE = 0.5;
/** Lo que suma al tirón cada calamar extra del montaje (fracción de su peso: tiran desordenados). */
const EXTRA_PULL = 0.7;
/**
 * Banco sobre el montaje durante la pelea (barco, 3 jibioneras). Los compañeros del calamar clavado lo siguen
 * hacia arriba y, si alguno llega a una jibionera libre, puede atacarla y clavarse.
 * Ritmo de ataque por segundo del más cercano (antes de multiplicar por banco, noche y luz, ritmo de subida...).
 */
const SCHOOL_ATTACK = 0.011;
/** Distancia (m) a una jibionera libre a la que un calamar del banco puede atacarla. */
const SCHOOL_REACH = 1.3;
/** Distancia (m) a la que el banco ve subir al compañero clavado y lo sigue. */
export const SCHOOL_ESCORT_R = 5;
/** Separación (m) entre jibioneras del montaje (la vista usa la misma). */
export const RIG_GAP_M = 0.9;

/** Jefe: recoge más despacio y sus arrancadas sacan menos hilo por segundo (pero duran más). */
const BOSS_REEL = 0.65;
const BOSS_JET = 0.4;

export class FishingSession {
  phase: Phase = 'idle';
  readonly tip: Vec;
  jig: Vec;
  vel: Vec = { x: 0, y: 0 };
  /** Línea fuera (m) desde la puntera hasta la jibionera. */
  L: number;
  /** Velocidad de recogida (m/s, nunca negativa). */
  reel = 0;
  /** El carrete está pulsado (lo escribe game.ts cada frame). Si nadie lo escribe, vale `reel > 0`. */
  reelHeld = false;
  /** Velocidad elegida con el pulgar en Lobo de Mar, 0,3..1 (en Arcade se ignora). */
  reelSet = 1;
  /** Efectos (recetas / jibionera): avisos más largos, zona dorada más ancha, agarre y energía. */
  warnMul = 1;
  sweetWiden = 0;
  holdRegenMul = 1;
  energyDrainMul = 1;
  time = 0;
  speed = 0;
  onBottom = false;
  lastJerkT = -99;
  /** Segundos de caída desde el amerizaje o el último tirón (para "contar"). */
  fallT = 0;
  private jerkTimes: number[] = [];
  private touchedBottom = false;
  private grab: { squid: Squid; until: number; t0: number } | null = null;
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
  /**
   * Montaje de barco: 3 jibioneras en línea y un plomo al final. Se deja caer en vertical (sin lanzar):
   * el plomo lo hunde más rápido y tres jibioneras atraen más que una.
   */
  rigJigs = 1;
  /** Calamares que se han clavado además del primero en las otras jibioneras del montaje (pesos en g). */
  extraHooked: number[] = [];
  /**
   * Último calamar extra que ha entrado (lost = false) o que se ha soltado (lost = true) en el montaje, para que
   * la vista lo marque: t = tiempo de la sesión, slot = jibionera (0 = la del medio, 1 = la de arriba, -1 = la de abajo).
   */
  extraFx: { t: number; slot: number; lost: boolean } | null = null;
  sinkMul = 1;
  /** Carrete abierto mientras baja el montaje: sale hilo solo hasta tocar fondo o recoger. */
  private freeSpool = false;
  /** Probabilidad de que lo que se clave sea un calamar gigante (jefe). */
  bossChance = 0.035;
  /**
   * Barco a fondo: con la jibionera pegada al fondo, a veces lo que entra es una sepia (arena,
   * posidonia) o un pulpo (piedra). Probabilidad por picada; null = nunca (costa).
   */
  benthic: number | null = null;
  /**
   * Barco: piezas que hay en el fondo a la vista (basura, objetos raros, cofres). Se enganchan al pasar el
   * aparejo por encima. null = no hay fondo a la vista (costa): ahí la basura sale al azar arrastrando.
   */
  loot: BottomLoot[] | null = null;
  /** Clave de la última pieza del fondo sacada (para no volver a sembrarla). */
  lastLootKey: string | null = null;
  private arcadeSpawned = false;
  /** Arcade: si aparece el calamar «regalado» en cada lance (en barco, solo si hay calamar debajo). */
  arcadeSpawn = true;
  /** Tutorial: cuando no es null, la pelea no puede rajar ni soltar al calamar. */
  forgiving = false;
  private view: FightView = {
    state: 'calma', warnLeft: 0, warnDur: 0, tau: 0, good: [0, 1], sweet: [0, 1], hold: 1, energy: 1, progress: 0, distM: 0,
    combo: 0, clean: true, torn: false, boss: false, bossPhase: 0, trash: false, estG: 0, rescue: false, held: false,
  };

  constructor(
    public spot: Spot,
    public tackle: Tackle,
    public cond: Conditions,
    private rng: Rng,
  ) {
    this.tip = { x: spot.tipX, y: -spot.tipH };
    this.L = this.rigL();
    this.jig = this.hangPos();
    this.pop = new SquidPopulation(rng);
  }

  // ---------------------------------------------------------------- consultas

  get slack(): number {
    return Math.max(0, this.L - this.dist());
  }

  /** ¿El nudo (y la starlite) está fuera de la puntera? Siempre: la starlite se coloca sola a un palmo. */
  get knotOutside(): boolean {
    return this.L > this.tackle.leaderLen + 0.03;
  }

  /** Distancia entre el nudo y la puntera (m). */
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
    // Tres jibioneras no atraen el triple: es más color y más movimiento en la columna de agua.
    const rig = this.rigJigs > 1 ? 1 + 0.25 * (this.rigJigs - 1) : 1;
    return this.tackle.jig.attraction * cm * this.tackle.leader.stealth * rattle * rig * (this.weed ? 0.25 : 1);
  }

  private dist(): number {
    return Math.hypot(this.jig.x - this.tip.x, this.jig.y - this.tip.y);
  }

  /** Línea fuera en reposo: la starlite (el nudo) a un palmo de la puntera. */
  private rigL(): number {
    return this.tackle.leaderLen + 0.35;
  }

  private hangPos(): Vec {
    return { x: this.tip.x + 0.15, y: Math.min(0, this.tip.y + this.L) };
  }

  private emit(e: SimEvent) {
    this.events.push(e);
  }

  private get tune(): FightTune {
    return this.arcade ? FIGHT_TUNE.arcade : FIGHT_TUNE.experto;
  }

  // ---------------------------------------------------------------- acciones

  /** Velocidad de recogida (m/s). El carrete nunca gira al revés: los negativos se quedan en 0. */
  setReel(speed: number) {
    this.reel = Math.max(0, speed);
  }

  setTackle(t: Tackle) {
    if (this.phase !== 'idle') return;
    this.tackle = t;
    this.L = this.rigL();
    this.jig = this.hangPos();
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
    // La starlite está siempre a un palmo: no hay nudo en las anillas ni lances que revientan.
    const diff = ((this.cond.windFrom - this.facing + 540) % 360) - 180;
    const head = this.cond.windKn * Math.cos((diff * Math.PI) / 180); // + = viento de cara
    const windF = clamp(1 - 0.012 * head, 0.7, 1.15);
    const t = this.tackle;
    const dist = clamp(BASE_CAST * t.jig.cast * t.line.cast * (0.3 + 0.7 * clamp(power, 0, 1)) * windF, 5, this.spot.maxCast);
    this.cast = { t: 0, dur: 0.7 + dist / 28, dist };
    this.phase = 'casting';
    this.emit({ type: 'cast', distance: dist });
    return true;
  }

  /**
   * Barco fondeado: el montaje baja en vertical junto al costado, con el carrete abierto, hasta el fondo.
   * Devuelve false si no se puede ahora.
   */
  dropRig(): boolean {
    if (this.phase !== 'idle') return false;
    this.phase = 'fishing';
    this.jig = { x: this.tip.x + 0.25, y: 0.1 };
    this.vel = { x: 0, y: 0.5 };
    this.L = this.dist() + 0.3;
    this.freeSpool = true;
    this.fallT = 0;
    this.lastJerkT = -99;
    this.touchedBottom = false;
    this.onBottom = false;
    this.trail = [];
    this.arcadeSpawned = false;
    this.emit({ type: 'splash', x: this.jig.x });
    return true;
  }

  /**
   * Barco fondeado: ¿se puede abrir el carrete para que el montaje vuelva a bajar? Solo pescando, sin nada
   * clavado ni enganchado, con el carrete cerrado y el aparejo despegado del fondo más de medio metro.
   */
  get canFreeSpool(): boolean {
    if (this.phase !== 'fishing' || this.freeSpool || this.grab || this.snag) return false;
    return this.spot.depth(this.jig.x) - this.jig.y > 0.5;
  }

  /**
   * Abre el carrete (barco fondeado): el montaje vuelve a bajar solo hasta el fondo, como al principio.
   * Al tocar fondo o al recoger se cierra otra vez. Devuelve false si no se puede ahora.
   */
  freeSpoolDown(): boolean {
    if (!this.canFreeSpool) return false;
    this.freeSpool = true;
    this.L = Math.max(this.L, this.dist() + 0.3);
    this.fallT = 0;
    this.touchedBottom = false;
    this.onBottom = false;
    return true;
  }

  jerk(strength: number) {
    strength = clamp(strength, 0, 1);
    // Con el calamar clavado el tirón no hace nada (el botón está oculto en la pelea).
    if (this.phase !== 'fishing') return;
    if (this.snag) {
      this.jerkSnag(strength);
      return;
    }
    this.jerkTimes.push(this.time);
    this.jerkTimes = this.jerkTimes.filter((t) => this.time - t < 4);

    if (this.grab) {
      // Clavada. En Arcade siempre entra (si no tocas, se clava solo); en Lobo de Mar puede fallar.
      const p = this.forgiving || this.arcade ? 1 : 0.88 * this.tackle.jig.hooks * (strength > 0.25 ? 1 : 0.6);
      const sq = this.grab.squid;
      const perfect = this.time - this.grab.t0 <= (this.arcade ? 0.45 : 0.3);
      this.grab = null;
      if (this.rng.chance(p)) this.startFight(sq, false, perfect ? 'perfect' : 'late');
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
    const f = this.fight;
    const W = f.W;
    const p = method === 'salabre' ? 0.96 : W <= 0.25 ? 0.97 : clamp(0.97 - (W - 0.25) * 0.9, 0.15, 0.97);
    const sq = f.squid;
    const trash = f.trash;
    const relic = f.relic;
    const boss = f.boss;
    this.pop.remove(sq);
    this.fight = null;
    if (this.rng.chance(p)) {
      if (f.loot) this.lastLootKey = f.loot.key;
      const c: Catch = {
        trash,
        relic,
        relicCoins: relic ? relicCoins(relic, this.rng.next(), this.rng.next()) : undefined,
        species: sq.species,
        weightG: sq.weightG,
        mantleCm: mantleCmFromWeight(sq.species, sq.weightG),
        x: this.lastHookX,
        depth: this.lastHookDepth,
        time: new Date(this.cond.time),
        boss,
        quality: f.torn ? 1 : f.clean ? 3 : 2,
        clean: f.clean && !f.torn,
        torn: f.torn,
        combo: f.bestCombo,
        perfectStrike: f.perfectStrike,
        mode: this.arcade ? 'arcade' : 'realista',
        extra: this.extraHooked.length ? this.extraHooked.slice() : undefined,
      };
      this.pendingCatch = c;
      if (!trash && !relic) this.marks.push({ x: c.x, depth: c.depth, weightG: c.weightG, species: c.species });
      this.phase = 'result';
      this.emit({ type: 'landed', catch: c });
    } else {
      this.dropLoot(f, this.tip.x + 1);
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
  /** Momento (tiempo de la sesión) en que se clavó el de la pelea. */
  private hookT = 0;
  private lastHookDepth = 0;

  private newFight(sq: Squid, W: number, tearLimit: number, extra: Partial<Fight> = {}): Fight {
    const P = this.tune;
    const end = this.spot.tipH + 0.9;
    const f: Fight = {
      squid: sq,
      W,
      T: 0.5 * tearLimit,
      tearLimit,
      limit0: tearLimit,
      dragN: this.arcade ? 0.75 : this.tackle.drag / tearLimit,
      landT: 0,
      hold: 1,
      lastBad: 'unhooked',
      startL: this.L,
      dist0: Math.max(4, this.L - end),
      inks: 0,
      state: 'calma',
      stateT: 0,
      stateEl: 0,
      warnDur: 0,
      E: 1,
      tau: 0.5,
      combo: 0,
      bestCombo: 0,
      clean: true,
      torn: false,
      fragile: 1,
      overAcc: 0,
      breakT: 0,
      first: true,
      redT: 0,
      slackT: 0,
      prevH: this.reelHeld || this.reel > 0.02,
      perfectDone: false,
      perfectStrike: false,
      bossPhase: 0,
      swirl: 0,
      chain: 0,
      rescueUsed: false,
      rescueT: 0,
      estG: sq.weightG,
      good: [P.good[0], P.good[1]],
      sweet: [P.sweet[0], P.sweet[1]],
      idleT: 0,
      ...extra,
    };
    // Zona dorada: las recetas la ensanchan; la del jefe es un 15 % más estrecha.
    let s0 = P.sweet[0] - this.sweetWiden;
    let s1 = P.sweet[1] + this.sweetWiden;
    if (f.boss) {
      const c = (s0 + s1) / 2;
      const h = ((s1 - s0) / 2) * 0.85;
      s0 = c - h;
      s1 = c + h;
    }
    f.sweet[0] = Math.max(f.good[0], s0);
    f.sweet[1] = Math.min(f.good[1], s1);
    return f;
  }

  private startFight(sq: Squid, auto: boolean, strike: 'auto' | 'perfect' | 'late' = 'auto') {
    sq.state = 'hooked';
    this.hookT = this.time;
    this.lastHookX = Math.round(this.jig.x * 10) / 10;
    this.lastHookDepth = Math.round(this.jig.y * 10) / 10;
    // De vez en cuando, lo que se clava es un calamar gigante: el jefe del puerto.
    const boss = !this.forgiving && !sq.tutorial && sq.species === 'loligo' && this.rng.chance(this.bossChance * this.spotBonus);
    let W = sq.weightG / 1000;
    // Montaje de varias jibioneras: a veces entran otros calamares del banco en las demás a la vez (doblete,
    // triplete). Solo calamares y potas (van en banco); el peso, dentro de lo que da su especie. Lo normal es que
    // entren después, durante la subida (ver schoolOnRig): aquí solo los que atacan justo a la vez.
    this.extraHooked = [];
    this.extraFx = null;
    if (this.rigJigs > 1 && !boss && !sq.tutorial && !this.forgiving && SQUIDLIKE.has(sq.species)) {
      const p = clamp(0.05 + 0.12 * (this.spotBonus - 0.5), 0.03, 0.2);
      const [lo, hi] = SPECIES[sq.species].weightG;
      for (let k = 1; k < this.rigJigs; k++) {
        if (!this.rng.chance(k === 1 ? p : p * 0.55)) break;
        this.extraHooked.push(Math.round(clamp(sq.weightG * this.rng.range(0.6, 1.3), Math.max(lo, sq.species === 'loligo' ? 60 : lo), Math.min(hi, 1400))));
      }
    }
    // Junto al fondo, en barco: sepia en arena o pradera, pulpo en piedra. Con la población de barco
    // (sepias y pulpos de verdad en el fondo) ya no hace falta: lo que se clava es lo que se ve.
    if (!boss && this.benthic && this.spot.kind !== 'barco' && !sq.tutorial && this.jig.y > this.spot.depth(this.jig.x) - 1.3 && this.rng.chance(this.benthic)) {
      const rock = this.spot.bottom(this.jig.x) === 'roca';
      sq.species = rock ? 'octopus' : 'sepia';
      sq.weightG = Math.round(rock ? this.rng.range(600, 2800) : this.rng.range(250, 1500));
      W = sq.weightG / 1000;
      this.extraHooked = [];
    }
    if (boss) {
      sq.weightG = Math.round(this.rng.range(2600, 3900));
      W = sq.weightG / 1000;
    } else if (this.sizeMul !== 1 && !sq.tutorial && !this.forgiving) {
      sq.weightG = Math.round(sq.weightG * this.sizeMul);
      W = sq.weightG / 1000;
    }
    // La carne del calamar aguanta poco: si tiras de más, le arrancas un brazo o el manto.
    // Con doblete o triplete tiran más entre todos (y aguantan más juntos).
    for (const g of this.extraHooked) W += (g / 1000) * EXTRA_PULL;
    const tearLimit = (0.35 + 0.9 * W) * (1 + 0.1 * this.assist);
    // Peso estimado (Lobo de Mar): redondeado a 50 g y con un ±20 % de error.
    const est = Math.max(50, Math.round((sq.weightG * this.rng.range(0.8, 1.2)) / 50) * 50);
    const f = this.newFight(sq, W, tearLimit, { boss, estG: est, bossPhase: boss ? 1 : 0 });
    if (strike === 'perfect') {
      f.E = 0.85;
      f.combo = f.bestCombo = 1;
      f.perfectStrike = true;
    } else if (strike === 'late' && !this.arcade) f.hold = 0.8;
    this.fight = f;
    this.phase = 'fight';
    // En Arcade no hay que tocar el freno: se ajusta solo a lo que aguanta este calamar.
    if (this.arcade) this.tackle = { ...this.tackle, drag: Math.min(tearLimit * 0.75, Math.min(this.tackle.leader.breakKg, this.tackle.line.breakKg) * 0.7) };
    this.emit({ type: 'hooked', auto, boss, count: 1 + this.extraHooked.length, species: sq.species });
    if (strike === 'perfect') this.emit({ type: 'perfect', combo: 1, strike: true });
    // Al notar el anzuelo, lo primero que hace SIEMPRE es una arrancada (avisada).
    this.nextFightState(f, this.tune);
  }

  /** Barco: pieza del fondo al alcance del aparejo (o null). */
  private nearLoot(): BottomLoot | null {
    const list = this.loot;
    if (!list || !list.length) return null;
    let best: BottomLoot | null = null;
    for (const it of list) if (!best || Math.abs(it.x - this.jig.x) < Math.abs(best.x - this.jig.x)) best = it;
    return best;
  }

  /** Engancha una pieza del fondo (basura, objeto raro o cofre): peso muerto, como la basura. */
  private hookLoot(it: BottomLoot) {
    this.loot = this.loot!.filter((o) => o !== it);
    if (it.trash) return this.hookTrash(it.trash, it);
    const r = RELICS[it.relic!];
    const W = r.weightG / 1000;
    const dummy: Squid = {
      id: -1, species: 'loligo', x: this.jig.x, y: this.jig.y, vx: 0, vy: 0, homeX: 0, homeY: 0, wx: 0, wy: 0, wt: 0,
      weightG: r.weightG, state: 'hooked', interest: 0, stateT: 0, aggression: 0, cooldown: 0, excite: 0, tooFastT: 0,
    };
    this.lastHookX = Math.round(this.jig.x * 10) / 10;
    this.lastHookDepth = Math.round(this.jig.y * 10) / 10;
    const lineBreak = Math.min(this.tackle.leader.breakKg, this.tackle.line.breakKg);
    this.extraHooked = [];
    this.fight = this.newFight(dummy, W, Math.max(0.6, lineBreak * 0.5), { relic: r.id, loot: it, first: false, stateT: 1e9, estG: r.weightG });
    this.phase = 'fight';
    this.emit({ type: 'hooked', auto: true, relic: r.id });
  }

  /** La pieza enganchada se suelta: vuelve al fondo donde cae. */
  private dropLoot(f: Fight, x: number) {
    if (!f.loot || !this.loot) return;
    this.loot.push({ ...f.loot, x: Math.max(0.4, Math.round(x * 100) / 100) });
  }

  private hookTrash(pick?: TrashId, loot?: BottomLoot) {
    const id = pick ?? pickTrash(this.rng.next());
    const t = TRASH[id];
    const W = t.weightG / 1000;
    const dummy: Squid = {
      id: -1, species: 'loligo', x: this.jig.x, y: this.jig.y, vx: 0, vy: 0, homeX: 0, homeY: 0, wx: 0, wy: 0, wt: 0,
      weightG: t.weightG, state: 'hooked', interest: 0, stateT: 0, aggression: 0, cooldown: 0, excite: 0, tooFastT: 0,
    };
    this.lastHookX = Math.round(this.jig.x * 10) / 10;
    this.lastHookDepth = Math.round(this.jig.y * 10) / 10;
    const lineBreak = Math.min(this.tackle.leader.breakKg, this.tackle.line.breakKg);
    // Peso muerto que se arrastra: no estira ni se raja; si lo dejas mucho rato flojo, se desprende.
    this.fight = this.newFight(dummy, W, Math.max(0.6, lineBreak * 0.5), { trash: id, loot, first: false, stateT: 1e9, estG: t.weightG });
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
    this.extraHooked = [];
    this.freeSpool = false;
    this.dragSlip = 0;
    this.grab = null;
    this.snag = null;
    this.fight = null;
    // La starlite queda sola a un palmo de la puntera, lista para lanzar.
    this.L = this.rigL();
    this.jig = this.hangPos();
    this.vel = { x: 0, y: 0 };
    this.trail = [];
  }

  // ---------------------------------------------------------------- bucle

  update(dt: number): SimEvent[] {
    this.time += dt;
    const px = this.jig.x;
    const py = this.jig.y;

    const lol = speciesActivity(SPECIES.loligo, this.cond, this.spot) * this.spotBonus;
    const env = {
      spot: this.spot,
      activity: {
        loligo: lol,
        alloteuthis: speciesActivity(SPECIES.alloteuthis, this.cond, this.spot) * this.cond.night * this.spotBonus,
        // En barco salen más especies (según el fondo y la hora, ver squid.ts): pican al ritmo del calamar.
        ...(this.spot.kind === 'barco' ? { sepia: lol, octopus: lol, eledoneCirrhosa: lol, eledoneMoschata: lol, sepiola: lol, todarodes: lol, illex: lol } : {}),
      },
      night: this.cond.night,
      clarity: this.cond.clarity,
    };

    // El banco solo sigue al montaje mientras haya pelea (lo vuelve a poner updateFight).
    this.pop.escort = null;
    switch (this.phase) {
      // En reposo el carrete no mueve la línea: la starlite ya está colocada.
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

    const inst = Math.hypot(this.jig.x - px, this.jig.y - py) / Math.max(dt, 1e-4);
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
    if (this.arcade && this.arcadeSpawn && !this.arcadeSpawned && !this.forgiving && this.fallT > 1.5) {
      this.arcadeSpawned = true;
      const w = Math.round(clamp(170 * this.spotBonus * this.sizeMul * Math.exp(0.6 * this.rng.gauss()), 60, 1600));
      this.pop.spawnNear(this.jig.x, this.jig.y, 'loligo', w, false);
    }
    if (this.reel > 0) {
      this.freeSpool = false;
      this.L = Math.max(this.spot.tipH, this.L - this.reel * dt);
    }
    this.fallT += dt;

    const sink = this.sinkMul / jig.secPerMeter;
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

    // Carrete abierto (montaje bajando): la línea sale sola detrás del plomo.
    if (this.freeSpool) {
      if (this.onBottom || this.grab) this.freeSpool = false;
      else this.L = Math.max(this.L, this.dist() + 0.3);
    }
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
    if (this.loot) {
      // Barco: solo lo que se ve en el fondo, al pasar el aparejo por encima o junto a ello.
      const it = !this.snag && !this.forgiving ? this.nearLoot() : null;
      if (it) {
        const above = this.spot.depth(this.jig.x) - this.jig.y;
        const rate = lootHookRate({ dx: this.jig.x - it.x, above, dragging: this.onBottom && this.reel > 0.05, moving: this.speed > 0.08, onBottom: this.onBottom, assist: this.assist });
        if (rate > 0 && this.rng.chance(rate * dt)) {
          this.hookLoot(it);
          return;
        }
      }
    } else if (!this.snag && this.onBottom && this.reel > 0.05 && !this.forgiving && this.rng.chance(0.02 * (1 + 0.5 * this.assist) * dt)) {
      this.hookTrash();
      return;
    }

    this.trail.push({ x: this.jig.x, y: this.jig.y });
    if (this.trail.length > 900) this.trail.shift();

    if (this.jig.x < this.tip.x + 1.5 && this.jig.y <= 0.05 && !this.freeSpool) {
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
          this.setSnag('cabo');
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
      this.setSnag(kind);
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

  private setSnag(kind: SnagKind) {
    this.snag = { kind, x: this.jig.x, y: this.jig.y, T: 0, slackTryT: 0, noReelT: 0, fails: 0 };
    this.vel = { x: 0, y: 0 };
    this.emit({ type: 'snag', kind, x: this.jig.x });
  }

  private updateSnag(dt: number) {
    const sn = this.snag!;
    this.jig.x = sn.x;
    this.jig.y = sn.y;
    sn.slackTryT = Math.max(0, sn.slackTryT - dt);
    // Recoger con la jibionera enganchada carga la caña hasta que algo cede.
    const d = this.dist();
    if (this.reel > 0.05) {
      sn.noReelT = 0;
      this.L = Math.max(d - 1.2, this.L - this.reel * dt);
    } else {
      // Sin recoger un rato: bajas la caña y el hilo se destensa solo (a veces se suelta).
      sn.noReelT = (sn.noReelT ?? 0) + dt;
      if (sn.noReelT > 1.2) {
        this.trySlackFree();
        if (!this.snag) return;
      }
    }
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
    let p = sn.kind === 'posidonia' ? 0.15 + 0.4 * strength : sn.kind === 'cabo' ? 0.1 + 0.2 * strength : 0.06 + 0.12 * strength;
    // Arcade: a partir del segundo tirón fallido, cada uno suma un 15 % más.
    const fails = sn.fails ?? 0;
    if (this.arcade && fails >= 2) p += 0.15 * (fails - 1);
    if (this.rng.chance(p)) {
      this.freeSnag();
      if (sn.kind === 'posidonia') {
        this.weed = true;
        this.emit({ type: 'weed', x: this.jig.x });
      }
    } else {
      sn.fails = fails + 1;
      sn.T += 1 + 2 * strength;
    }
  }

  /** Destensado automático: la jibionera cae hacia atrás y a veces se suelta de la piedra. */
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
    this.grab = { squid: sq, until: this.time + this.rng.range(1.0, 1.8) * k, t0: this.time };
  }

  /** Tutorial: ¿la tiene agarrada ahora mismo? (para pararlo todo y enseñar a clavar). */
  get grabLeft(): number {
    return this.grab ? this.grab.until - this.time : 0;
  }

  /** Segundos desde la picada (para el anillo de clavada perfecta). */
  get grabT(): number {
    return this.grab ? this.time - this.grab.t0 : 0;
  }

  /** Ventana de clavada perfecta (s) en el modo actual. */
  get perfectStrikeWin(): number {
    return this.arcade ? 0.45 : 0.3;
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

  // ---------------------------------------------------------------- pelea

  private warnDuration(base: number): number {
    const P = this.tune;
    const j = P.warnJitter ? this.rng.range(1 - P.warnJitter, 1 + P.warnJitter) : 1;
    return base * j * this.warnMul;
  }

  private enterState(f: Fight, st: FightState, dur: number) {
    f.state = st;
    f.stateT = dur;
    f.stateEl = 0;
    f.warnDur = 0;
    f.perfectDone = false;
    if (st === 'arrancada') this.emit({ type: 'jet' });
  }

  private enterWarn(f: Fight, kind: 'jet' | 'come', dur: number) {
    this.enterState(f, kind === 'jet' ? 'avisoJet' : 'avisoViene', dur);
    f.warnDur = dur;
    this.emit({ type: 'warn', kind });
  }

  /** Siguiente estado del calamar al acabar el actual. */
  private nextFightState(f: Fight, P: FightTune) {
    const r = this.rng;
    if (f.state === 'agotado') {
      f.stateT = 1e9;
      return;
    }
    // La primera tras clavar SIEMPRE es una arrancada (realista y didáctico).
    if (f.first) {
      f.first = false;
      return this.enterWarn(f, 'jet', this.warnDuration(P.firstWarn));
    }
    if (f.state === 'avisoJet') return this.enterState(f, 'arrancada', r.range(0.7, 1.2) * (0.6 + 0.4 * f.E) * (f.boss ? 1.4 : 1));
    if (f.state === 'avisoViene') return this.enterState(f, 'viene', r.range(0.8, 1.4));
    // Tras la tinta, la arrancada brutal.
    if (f.state === 'tinta') return this.enterWarn(f, 'jet', this.warnDuration(P.warn));
    // Cadena de arrancadas (furia final del jefe): calma corta y otra.
    if (f.state === 'arrancada' && f.chain > 0) {
      f.chain--;
      f.swirl = -1;
      return this.enterState(f, 'calma', this.arcade ? 0.8 : 0.4);
    }
    if (f.state === 'calma' && f.swirl === -1) {
      f.swirl = 0;
      return this.enterWarn(f, 'jet', this.warnDuration(P.warn));
    }
    // Tras una arrancada, en Arcade, siempre hay al menos 0,8 s de calma (y el jefe también respira).
    if (f.state === 'arrancada' && this.arcade) return this.enterState(f, 'calma', r.range(0.8, 1.6));
    if (f.state === 'arrancada' && f.boss && f.bossPhase !== 2) return this.enterState(f, 'calma', r.range(0.6, 1.2));
    // Jefe, fase 2: remolino (alterna viene y arrancada con calmas cortas).
    if (f.boss && f.bossPhase === 2) {
      if (f.state === 'calma') {
        f.swirl++;
        return f.swirl % 2 ? this.enterWarn(f, 'come', this.warnDuration(P.warn * 0.8)) : this.enterWarn(f, 'jet', this.warnDuration(P.warn));
      }
      return this.enterState(f, 'calma', this.arcade ? r.range(0.8, 1.2) : 0.5);
    }
    const pJet = (0.25 + 0.35 * f.E) * (f.boss ? 1.3 : 1);
    const x = r.next();
    if (x < pJet) return this.enterWarn(f, 'jet', this.warnDuration(P.warn));
    if (x < pJet + 0.22) return this.enterWarn(f, 'come', this.warnDuration(P.warn * 0.8));
    return this.enterState(f, 'calma', r.range(1.2, 2.4));
  }

  /** Flanco del dedo: suelta perfecta (al final del aviso de arrancada) o agarre perfecto (al final del aviso de que viene). */
  private onReelEdge(f: Fight, held: boolean, P: FightTune) {
    if (f.trash || f.relic || f.perfectDone) return;
    if (!held) {
      const ok = (f.state === 'avisoJet' && f.stateT <= P.perfectWin) || (f.state === 'arrancada' && f.stateEl <= 0.12);
      if (!ok) return;
      f.perfectDone = true;
      f.E = Math.max(0, f.E - 0.12 * this.energyDrainMul);
    } else {
      if (!(f.state === 'avisoViene' && f.stateT <= P.perfectWin)) return;
      f.perfectDone = true;
      f.E = Math.max(0, f.E - 0.06 * this.energyDrainMul);
    }
    f.combo++;
    f.bestCombo = Math.max(f.bestCombo, f.combo);
    this.emit({ type: 'perfect', combo: f.combo });
  }

  private tearArm(f: Fight) {
    f.torn = true;
    f.tearLimit *= 0.85;
    f.fragile = 1 / 0.85;
    f.clean = false;
    f.combo = 0;
    this.emit({ type: 'tornArm' });
  }

  private updateFight(dt: number) {
    const f = this.fight!;
    if (this.phase === 'landing') {
      // En la superficie, esperando el salabre o a pulso.
      f.landT += dt;
      f.tau += (0.5 - f.tau) * (1 - Math.exp(-6 * dt));
      f.T = f.tau * f.tearLimit;
      this.dragSlip = 0;
      f.rescueT = 0;
      // El banco sube detrás hasta la superficie (ya no atacan: el montaje está fuera del agua).
      if (this.schoolOn(f)) this.pop.escort = { x: this.jig.x, y: Math.max(0.6, this.jig.y + 0.8), species: f.squid.species };
      if (f.landT > 12 && this.rng.chance(dt * 0.3)) this.loseSquid('unhooked');
      return;
    }
    const P = this.tune;
    const H = this.reelHeld || this.reel > 0.02;
    const s = this.arcade ? 1 : clamp(this.reelSet, 0.3, 1);
    if (H !== f.prevH) {
      this.onReelEdge(f, H, P);
      f.prevH = H;
    }

    // 1) Máquina de estados.
    if (!(f.trash || f.relic)) {
      f.stateT -= dt;
      f.stateEl += dt;
      if (f.stateT <= 0) this.nextFightState(f, P);
      // Fases del jefe según lo que se ha acercado.
      if (f.boss) {
        const prog = this.fightProgress;
        if (f.bossPhase === 1 && prog >= 0.33) {
          f.bossPhase = 2;
          f.inks++;
          f.swirl = 0;
          this.emit({ type: 'bossInk' });
          this.emit({ type: 'bossPhase', n: 2 });
          this.enterState(f, 'tinta', 2.5);
        } else if (f.bossPhase === 2 && prog >= 0.66) {
          f.bossPhase = 3;
          this.emit({ type: 'bossPhase', n: 3 });
          // Furia final: doble arrancada.
          f.chain = 1;
          this.enterWarn(f, 'jet', this.warnDuration(P.warn));
        }
      }
    }

    // 2) Tensión (normalizada).
    const row = FIGHT_TAU[(f.trash || f.relic) ? 'basura' : f.state];
    let tt = H ? row[0] : row[1];
    const dragN = f.dragN;
    if (H && !this.arcade && !(f.trash || f.relic)) {
      tt *= 0.55 + 0.65 * s;
      // Recoger en plena arrancada en Lobo de Mar: el freno decide cuánto sufre la carne.
      if (f.state === 'arrancada') tt = clamp(0.8 + 0.5 * dragN, 0.9, 1.3);
    }
    tt *= f.fragile;
    if (this.forgiving) tt = Math.min(tt, 0.98);
    const rate = tt > f.tau ? (tt > 1 ? P.riseRate : 8) : 10;
    f.tau += (tt - f.tau) * (1 - Math.exp(-rate * dt));
    f.T = f.tau * f.tearLimit;

    // 3) Hilo: recoger y freno automático.
    const W = Math.min(f.W, 1.5);
    const vIn = (f.dist0 / (P.holdTime * (0.8 + 0.4 * W))) * (f.boss ? BOSS_REEL : 1) * (f.state === 'agotado' ? 1.5 : 1);
    let dL = 0;
    if (H && f.state !== 'arrancada') dL -= vIn * s;
    if (f.state === 'arrancada') {
      // En Lobo de Mar el freno decide cuánto hilo sale (al jefe le da igual el freno: tira siempre fuerte).
      const brake = this.arcade ? 1 : f.boss ? 0.8 : 1.3 - Math.min(1, dragN);
      const out = P.jetOut * (0.4 + 0.6 * f.E) * brake * (f.boss ? BOSS_JET : 1);
      dL += H ? out * 0.35 : out;
      this.dragSlip = out;
    } else this.dragSlip = 0;
    this.L = clamp(this.L + dL * dt, this.spot.tipH + 0.5, this.spot.maxCast + 30);
    const d = this.dist() || 1;
    const rx = (this.jig.x - this.tip.x) / d;
    const ry = (this.jig.y - this.tip.y) / d;
    const sink = f.state === 'arrancada' ? 0.25 : f.state === 'viene' ? -0.15 : 0;
    this.jig.x = this.tip.x + rx * this.L;
    this.jig.y = clamp(this.tip.y + ry * this.L + sink * dt, 0, this.spot.depth(this.jig.x) - 0.1);
    f.squid.x = this.jig.x;
    f.squid.y = this.jig.y;
    // 3b) Montaje de barco: el banco sigue al compañero clavado y puede entrar otro en una jibionera libre.
    if (this.schoolOn(f)) this.schoolOnRig(f, dt);

    // 4) Energía del calamar: se cansa en la zona dorada.
    const inSweet = f.tau >= f.sweet[0] && f.tau <= f.sweet[1];
    if (inSweet && !(f.trash || f.relic)) f.E -= (0.06 / (0.6 + W)) * (f.boss ? 0.5 : 1) * this.energyDrainMul * dt;
    if (f.bossPhase === 1) f.E = Math.max(f.E, 0.6);
    f.E = Math.max(0, f.E);
    if (!(f.trash || f.relic) && f.E <= 0.18 && f.state !== 'agotado' && f.state !== 'arrancada' && f.state !== 'tinta' && f.chain === 0 && (!f.boss || f.bossPhase === 3)) {
      this.enterState(f, 'agotado', 1e9);
      this.emit({ type: 'exhausted' });
    }

    // 5) Agarre, zonas y castigos.
    const red = f.tau > f.good[1];
    let slack = !(f.trash || f.relic) && f.tau < f.good[0];
    if (f.trash || f.relic) {
      // La basura no se raja: solo se desprende si la dejas mucho rato sin recoger.
      f.idleT = H ? 0 : f.idleT + dt;
      slack = f.idleT > 6;
    }
    f.redT = red ? f.redT + dt : 0;
    f.slackT = slack ? f.slackT + dt : 0;
    const paused = f.rescueT > 0;
    if (red && f.redT > P.redGrace && !paused) {
      f.hold -= P.redDrain * (f.boss ? 1.15 : 1) * (f.torn ? 1.3 : 1) * dt;
      f.lastBad = 'tear';
    }
    if (slack && f.slackT > P.slackGrace && !paused) {
      f.hold -= P.slackDrain * dt;
      f.lastBad = 'unhooked';
    }
    if (!red && !slack) f.hold = Math.min(1, f.hold + (f.boss ? 0.08 : 0.14) * this.holdRegenMul * dt);
    // Los de las otras jibioneras van clavados por menos brazos: tirones y flojos los sueltan antes.
    if (this.extraHooked.length && !this.forgiving) this.extrasHold(f, dt, red, slack);
    // La captura limpia y el combo se pierden al entrar en rojo o en flojo (con unas centésimas de margen).
    if ((red && f.redT > 0.1) || (slack && f.slackT > 0.15)) {
      f.clean = false;
      f.combo = 0;
    }
    if (f.tau > 1) {
      f.overAcc += dt;
      if (!f.torn && f.overAcc > P.tearAt && !this.forgiving) this.tearArm(f);
      else if (f.torn && f.overAcc > P.tearLose && !this.forgiving) return this.loseSquid('tear');
    }
    if (P.lineBreak && f.tau > 1.25) {
      f.breakT += dt;
      if (f.breakT > 0.5 && !this.forgiving) return this.lineBreak();
    } else f.breakT = 0;
    // Red de seguridad (Arcade): una vez por pelea, cámara lenta y rótulo con lo que hay que hacer.
    if (f.rescueT > 0) f.rescueT -= dt;
    if (this.arcade && !(f.trash || f.relic) && !f.rescueUsed && (f.hold < 0.25 || (f.torn && f.overAcc > P.tearLose - 0.5))) {
      f.rescueUsed = true;
      f.rescueT = RESCUE_DUR;
      const jetty = red || f.state === 'avisoJet' || f.state === 'arrancada';
      this.emit({ type: 'rescue', cue: jetty ? 'jet' : 'come' });
    }
    if (this.forgiving) {
      // Tutorial: la tensión no rompe nada, solo se avisa.
      f.hold = 1;
    }
    if (f.hold <= 0) return this.loseSquid(f.lastBad);

    // 6) Superficie.
    if (this.L <= this.spot.tipH + 0.9) {
      this.phase = 'landing';
      this.jig.y = 0;
      this.dragSlip = 0;
      this.emit({ type: 'surface' });
    }
  }

  /** ¿Puede el banco entrar en el montaje en esta pelea? (barco, varias jibioneras, calamar o pota normal). */
  private schoolOn(f: Fight): boolean {
    return this.rigJigs > 1 && !f.boss && !f.trash && !f.relic && !f.squid.tutorial && !this.forgiving && SQUIDLIKE.has(f.squid.species);
  }

  /**
   * Pelea con el montaje de barco: los compañeros del calamar clavado (misma especie, cerca) lo siguen hacia
   * arriba y, si uno llega a una jibionera libre, a veces la ataca y se clava también. Pasa más con banco denso,
   * de noche con luz y subiendo despacio; tirando fuerte (tensión en rojo) o recogiendo rápido, casi nunca.
   */
  private schoolOnRig(f: Fight, dt: number) {
    const sp = f.squid.species;
    // El banco sigue al montaje por la mitad de arriba (las jibioneras libres).
    const ux = this.tip.x - this.jig.x;
    const uy = this.tip.y - this.jig.y;
    const un = Math.hypot(ux, uy) || 1;
    const midX = this.jig.x + (ux / un) * RIG_GAP_M * 1.5;
    const midY = this.jig.y + (uy / un) * RIG_GAP_M * 1.5;
    this.pop.escort = { x: midX, y: midY, species: sp };
    const free = this.rigJigs - 1 - this.extraHooked.length;
    if (free <= 0 || this.phase !== 'fight') return;
    // Jibioneras libres: las de encima de la de abajo (una o dos), separadas RIG_GAP_M hacia la puntera.
    let best: Squid | null = null;
    let bestD = Infinity;
    let near = 0;
    for (const q of this.pop.squids) {
      if (q === f.squid || q.species !== sp || q.state === 'hooked' || q.state === 'flee' || q.state === 'grab') continue;
      const dc = Math.hypot(q.x - midX, q.y - midY);
      if (dc < SCHOOL_ESCORT_R) near++;
      for (let k = this.extraHooked.length + 1; k < this.rigJigs; k++) {
        const d = Math.hypot(q.x - (this.jig.x + (ux / un) * RIG_GAP_M * k), q.y - (this.jig.y + (uy / un) * RIG_GAP_M * k));
        if (d < bestD) {
          bestD = d;
          best = q;
        }
      }
    }
    if (!best || bestD > SCHOOL_REACH) return;
    // Banco: cuantos más alrededor, más competencia por la jibionera (y más ganas).
    const dens = clamp(0.5 + 0.25 * near, 0.75, 1.75);
    // Ganas del sitio: spotBonus ya incluye la sonda (banco debajo) y el foco encendido de noche.
    const act = clamp(this.spotBonus, 0.3, 1.6) * (0.7 + 0.5 * this.cond.night);
    // Subiendo despacio (o parado en una arrancada) lo alcanzan; recogiendo rápido, casi no.
    const v = this.speed;
    const pace = v <= 0.5 ? 1 : clamp(1 - (v - 0.5) * 0.9, 0.2, 1);
    // Con el rato el banco se cansa de seguir (y una pelea eterna no llena todas las jibioneras).
    const tired = Math.exp(-(this.time - this.hookT) / 30);
    // Tirando fuerte, el montaje da sacudidas y espanta; en plena arrancada también.
    const strain = f.tau > f.good[1] ? 0.3 : f.state === 'arrancada' ? 0.6 : 1;
    const second = this.extraHooked.length ? 0.6 : 1;
    const rate = SCHOOL_ATTACK * act * dens * pace * tired * strain * second * best.aggression * (1 + 0.3 * this.assist);
    if (this.rng.chance(rate * dt)) this.hookExtra(f, best);
  }

  /** Un calamar del banco se clava en una jibionera libre del montaje en plena pelea. */
  private hookExtra(f: Fight, q: Squid) {
    const [lo, hi] = SPECIES[q.species].weightG;
    const g = Math.round(clamp(q.weightG * this.sizeMul, lo, Math.min(hi, 1400)));
    this.pop.remove(q);
    const slot = this.extraHooked.length;
    this.extraHooked.push(g);
    this.addPull(f, g, 1);
    // Se nota: un tirón seco en la puntera y la barra de tensión salta un poco.
    f.tau = Math.min(f.good[1] * 0.98, f.tau + 0.12);
    f.estG += Math.max(50, Math.round(g / 50) * 50);
    this.extraFx = { t: this.time, slot, lost: false };
    this.emit({ type: 'extraHooked', count: 1 + this.extraHooked.length, weightG: g, species: q.species });
  }

  /** Suma (dir 1) o resta (dir -1) el tirón de un calamar extra al de la pelea. */
  private addPull(f: Fight, g: number, dir: 1 | -1) {
    const dW = dir * (g / 1000) * EXTRA_PULL;
    f.W = Math.max(0.02, f.W + dW);
    f.tearLimit = Math.max(0.2, f.tearLimit + 0.9 * dW * (1 + 0.1 * this.assist) * (f.torn ? 0.85 : 1));
    f.T = f.tau * f.tearLimit;
    if (this.arcade) this.tackle = { ...this.tackle, drag: Math.min(f.tearLimit * 0.75, Math.min(this.tackle.leader.breakKg, this.tackle.line.breakKg) * 0.7) };
  }

  /** Los calamares de las otras jibioneras se pueden soltar: sobre todo con tirones (rojo) o con el hilo flojo. */
  private extrasHold(f: Fight, dt: number, red: boolean, slack: boolean) {
    const perS = red ? 0.2 : slack ? 0.03 : f.state === 'arrancada' ? 0.03 : 0.006;
    for (let i = this.extraHooked.length - 1; i >= 0; i--) {
      if (!this.rng.chance(perS * dt)) continue;
      const g = this.extraHooked[i];
      this.extraHooked.splice(i, 1);
      this.addPull(f, g, -1);
      f.estG = Math.max(50, f.estG - Math.round(g / 50) * 50);
      this.releaseExtra(g, f.squid.species, i);
      this.emit({ type: 'extraLost', count: 1 + this.extraHooked.length, weightG: g });
    }
  }

  /** El calamar que se suelta del montaje huye soltando tinta desde su jibionera. */
  private releaseExtra(g: number, species: SpeciesId, slot: number) {
    const k = slot + 1;
    const d = this.dist() || 1;
    const x = this.jig.x + ((this.tip.x - this.jig.x) / d) * RIG_GAP_M * k;
    const y = Math.max(0.3, this.jig.y + ((this.tip.y - this.jig.y) / d) * RIG_GAP_M * k);
    const q = this.pop.spawnNear(x, y, species, g, false);
    q.x = x + 0.2;
    q.y = y;
    q.excite = 1;
    q.escort = false;
    this.pop.flee(q);
    this.extraFx = { t: this.time, slot, lost: true };
  }

  /** Se suelta el de la jibionera de abajo, pero arriba queda otro: la pelea sigue con él. */
  private promoteExtra(f: Fight) {
    const old = f.squid;
    this.pop.flee(old);
    old.state = 'flee';
    const g = this.extraHooked.shift()!;
    // El que sigue clavado pasa a ser el de la pelea (en la vista, ahora cuelga de la jibionera de abajo).
    const q = this.pop.spawnNear(this.jig.x, this.jig.y, old.species, g, false);
    q.state = 'hooked';
    q.x = this.jig.x;
    q.y = this.jig.y;
    q.excite = 0.8;
    f.squid = q;
    f.W = g / 1000 + this.extraHooked.reduce((a, b) => a + (b / 1000) * EXTRA_PULL, 0);
    f.tearLimit = (0.35 + 0.9 * f.W) * (1 + 0.1 * this.assist);
    f.T = (f.tau = Math.min(f.tau, 0.6)) * f.tearLimit;
    f.hold = Math.max(f.hold, 0.6);
    f.torn = false;
    f.fragile = 1;
    f.overAcc = 0;
    f.redT = 0;
    f.slackT = 0;
    f.estG = Math.max(50, Math.round(g / 50) * 50 + this.extraHooked.reduce((a, b) => a + Math.round(b / 50) * 50, 0));
    if (this.arcade) this.tackle = { ...this.tackle, drag: Math.min(f.tearLimit * 0.75, Math.min(this.tackle.leader.breakKg, this.tackle.line.breakKg) * 0.7) };
    this.extraFx = { t: this.time, slot: -1, lost: true };
    this.emit({ type: 'extraLost', count: 1 + this.extraHooked.length, weightG: old.weightG, main: true });
  }

  private lineBreak() {
    const f = this.fight!;
    this.pop.remove(f.squid);
    this.lostJigs++;
    this.dropLoot(f, this.jig.x);
    this.emit({ type: 'lineBreak' });
    this.toIdle();
  }

  private loseSquid(kind: 'tear' | 'unhooked') {
    const f = this.fight!;
    // Montaje: si se suelta el de abajo pero hay otro clavado arriba, la pelea sigue con ese.
    if (!(f.trash || f.relic) && this.extraHooked.length) return this.promoteExtra(f);
    this.dragSlip = 0;
    this.pop.flee(f.squid);
    f.squid.state = 'flee';
    this.fight = null;
    this.dropLoot(f, this.jig.x);
    this.emit(f.trash || f.relic ? { type: 'trashLost' } : { type: kind });
    // La jibionera queda libre donde estaba: se sigue pescando.
    this.phase = 'fishing';
    this.vel = { x: 0, y: 0 };
    this.lastJerkT = -99;
    this.fallT = 0;
  }

  /** Estado de la pelea para la interfaz (null fuera de la pelea). Mismo objeto en cada llamada. */
  get fightView(): FightView | null {
    const f = this.fight;
    if (!f || (this.phase !== 'fight' && this.phase !== 'landing')) return null;
    const v = this.view;
    const warn = f.state === 'avisoJet' || f.state === 'avisoViene';
    v.state = f.state;
    v.warnLeft = warn ? Math.max(0, f.stateT) : 0;
    v.warnDur = warn ? f.warnDur : 0;
    v.tau = f.tau;
    v.good[0] = f.good[0];
    v.good[1] = f.good[1];
    v.sweet[0] = f.sweet[0];
    v.sweet[1] = f.sweet[1];
    v.hold = Math.max(0, f.hold);
    v.energy = f.E;
    v.progress = this.fightProgress;
    v.distM = Math.max(0, this.L - this.spot.tipH);
    v.combo = f.combo;
    v.clean = f.clean && !f.torn;
    v.torn = f.torn;
    v.boss = !!f.boss;
    v.bossPhase = f.bossPhase;
    v.trash = !!(f.trash || f.relic);
    v.relic = f.relic;
    v.estG = f.estG;
    v.rescue = f.rescueT > 0;
    v.held = f.prevH;
    return v;
  }

  /** Multiplicador de tiempo que pide la simulación (cámara lenta de la red de seguridad). */
  get slowMo(): number {
    return this.fight && this.fight.rescueT > 0 ? RESCUE_SCALE : 1;
  }

  /** ¿Qué hay que hacer ahora? 1 = recoger (mantener), -1 = soltar, 0 = sin pelea. */
  get fightCue(): -1 | 0 | 1 {
    const f = this.fight;
    if (!f || this.phase !== 'fight') return 0;
    return !(f.trash || f.relic) && (f.state === 'avisoJet' || f.state === 'arrancada') ? -1 : 1;
  }

  /** Agarre del calamar en la pelea (1 firme, 0 se suelta). */
  get hookHold(): number {
    return this.fight ? Math.max(0, this.fight.hold) : 1;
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

  /** Pieza del fondo enganchada ahora mismo (para dibujarla colgando del aparejo), o null. */
  get hookedLoot(): { trash?: TrashId; relic?: RelicId; v: number } | null {
    const f = this.fight;
    if (!f || !(f.trash || f.relic)) return null;
    return f.loot ?? { trash: f.trash, relic: f.relic, v: 0.5 };
  }

  /** Tensión normalizada 0..1+ respecto a lo que aguanta el calamar (τ). */
  get tensionN(): number {
    return this.fight ? this.fight.tau : 0;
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
