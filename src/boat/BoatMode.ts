import { BoatScene, type BoatPose, type CamMode } from './scene';
import { BoatHud } from './hud';
import { MAP, HARBOUR, coastZ, depthAt, bottomAt, seaDist, makeSchools, attractRoute, portSpot, inPort, potSpots, type SquidSchool } from './coast';
import { BoatExtras, type Score } from './extras';
import { freshBoat, refreshMissions, applyEvent, claimable, missionText, upgradePrice, LAMP_NIGHT_MUL, COOLER_BONUS, type BoatSave, type OutingEvent, type UpgradeId } from './progress';
import { makeRivals, stepRivals, occupied, type Rival } from './rivals';
import { playLamp, playPot, playProp, rollPot } from './minigames';
import { makeNets, propellerHit, lureHit, Storm } from './incidents';
import type { TrashId } from '../data/economy';
import { FishingSession, FIGHT_TUNE, type SimEvent, type Catch } from '../sim/fishing';
import type { FightHudCtx } from '../ui/fightHud';
import { CurrySim, type CurryEvent } from './curry';
import type { BoatKit } from './kit';
import type { Profile } from './fishView';
import type { Spot, BottomType } from '../sim/spot';
import { computeConditions } from '../sim/conditions';
import { defaultTackle } from '../data/tackle';
import { SPECIES } from '../data/species';
import { TRASH } from '../data/economy';
import { RELICS } from '../data/relics';
import { seedLoot } from '../sim/loot';
import { Rng, clamp, smoothstep as smooth } from '../sim/rng';
import { tx } from '../i18n';
import { BoatFx } from './ui/fx';
import { quip, radioLine, outingTitle, type QuipKind, type RadioKind } from './ui/quips';
import { LampPull, lampDark, LAMP_ON_S, LAMP_COOL_S } from './lampPull';
import { getLoadout, type Loadout } from './loadout';
import { SONAR_THRESH_BY_LEVEL, SONAR_ALL_SCHOOLS } from './catalog';
import { idleSteer, dragJig, nudgeSpeed, viewToWorld, squidAhead, NUDGE_MIN_DEPTH } from './nudge';
import { planHalos, haloSpots, driftOffset, clockStep, warpRoom, type HaloPlan } from './halos';
import type { BoatMpApi, BoatMpHooks } from './mp/types';

/** Zona del indicador del carrete en la pelea: soltar (en cero) o recoger. */
const CUE_LETGO = { lo: 0, hi: 0.05 };
const CUE_REEL = { lo: 0.3, hi: 1.4 };
/** Velocidades del curry que se pueden elegir (nudos). */
const CURRY_KN = [1.6, 2.0, 2.3, 2.7, 3.1, 3.5];
const KN = 1.944;
/** Tope del calamar que cuenta bajo el barco (con varios bancos arrimados por el foco no se dispara). */
const INFL_MAX = 1.8;
/** Lo que cuesta cada salida de un imprevisto (doblones). */
const COST_TOW = 120;
const COST_DIVER = 60;
const COST_JIG = 25;

const BOTTOM_NAME: Record<BottomType, () => string> = {
  arena: () => tx('Arena', 'Sand'),
  roca: () => tx('Piedra', 'Rock'),
  posidonia: () => tx('Posidonia', 'Seagrass'),
};

/**
 * Modo barco (prototipo): navegar por la costa mirando la sonda, fondear donde hay calamar y pescar.
 * También sirve de "portada" animada (attract): el barquito recorre la costa solo.
 */
export class BoatMode {
  onExit: (() => void) | null = null;

  private canvas: HTMLCanvasElement;
  private quality: 'alta' | 'baja';
  private attract: boolean;
  private bs: BoatScene;
  private hud: BoatHud | null = null;
  private running = false;
  private visible = true;
  private sized = true;
  private ro: ResizeObserver;
  private io: IntersectionObserver | null = null;
  private last = 0;
  private acc = 0;
  private snapCam = true;

  private pose: BoatPose;
  private mode: 'sail' | 'anchor' | 'curry' = 'sail';
  private kit: BoatKit | null = null;
  private fhCtx: FightHudCtx = { arcade: true, reelSet: 1, pressing: false, perfectWin: 0.3 };
  private lastClickTurn = 0;
  private dragClicks = 0;
  private hudWasHidden = false;
  private curry: CurrySim;
  private curryKn = 2;
  private letClicks = 0;
  private curryProf: Profile;
  /** Con la picada, tocar en cualquier sitio clava (como en costa). */
  private onTap = (e: PointerEvent) => {
    const s = this.session;
    if (this.mode !== 'anchor' || !s || !s.grabbed || s.phase !== 'fishing') return;
    if (this.busy || (e.target as HTMLElement).closest('.bm-top, .bm-dock, .bm-card, .bm-goals, .bm-say, .bm-timepop, .bm-bigmap, .bm-layer, .bm-radio')) return;
    this.doJerk(0.7);
  };
  private schools: SquidSchool[];
  private route = attractRoute();
  private routeI = 0;
  private pingT = 0;
  private mapT = 0;
  private session: FishingSession | null = null;
  private anchorAt = { x: 0, z: 0, side: 0 };
  private inflT = 0;
  private lastInfl = 0;
  private quietT = 0;
  private emptyWarned = false;
  private catches: { x: number; z: number }[] = [];
  private rng = new Rng(Date.now() % 100000);
  private night = false;
  /** Temperatura del agua de la salida (°C), para la sonda. */
  private waterC: number | null = null;
  private casts = 0;
  private bites = 0;
  /** Puntos de la salida en barco (dobletes y tripletes valen más). */
  private points = 0;

  // ----- la salida: encargos, nevera, rivales, nasas, foco, tutorial e imprevistos
  private extras: BoatExtras | null = null;
  /** Capa por encima del HUD de la costa (carrete) para modales y minijuegos. */
  private layer: HTMLDivElement | null = null;
  private localSave: BoatSave | null = null;
  /** Calamares en la nevera (se cobran frescos al descargar en puerto). */
  private cooler = 0;
  private coolerWarned = false;
  /** Piezas de la salida para el marcador contra los otros barcos. */
  private outingN = 0;
  private rivals: Rival[] = [];
  private nets = makeNets();
  private pots = potSpots();
  private potDone = new Set<number>();
  private storm = new Storm(this.rng);
  private flashT = 0;
  private stormT = 0;
  /** Foco encendido: segundos que quedan y multiplicador de picadas. */
  private lampT = 0;
  private lampMul = 1;
  /** El foco arrima los bancos que hay a la vista hasta debajo del barco (con enfriamiento). */
  private lampPull!: LampPull;
  /** Moverse pescando: dirección pedida (1 avante, -1 atrás), si se mantiene pulsado y lo mínimo de un toque. */
  /** Moviéndose fondeado con el timón (para no ofrecer el foco mientras tanto). */
  private nudgeHeld = false;
  private nudgeWarnT = 0;
  /** Metros movidos desde que se paró el barco (para el aviso de «fondeado otra vez») y en el último paso. */
  private nudgeRun = 0;
  private stepMoved = 0;
  private nudgeSaid = false;
  /** Velocidad de costado (m/s) con las flechas de la ventana de pesca: + hacia la derecha de la vista. */
  private slideV = 0;
  private slideUiT = 0;
  /** Minijuego o modal abierto: no se conduce ni se evalúan acciones. */
  private busy = false;
  /** Hélice enredada en un trasmallo: el motor no tira. */
  private stuck = false;
  /** Segundos sin poder volver a enredarse (para salir de encima de la red). */
  private netGrace = 0;
  /** Potera del curry enganchada en un trasmallo: dónde y cuánto queda para darla por perdida. */
  private snag: { x: number; z: number; t: number } | null = null;
  private actT = 0;
  private goalsKey = '';
  private sonarOn = false;
  private engT = 0;
  /** Paso del tutorial del barco (-1 = sin tutorial). */
  private tut = -1;
  private tutT = 0;

  // ----- momentos épicos y risas (rótulos, confeti, frases del Capitán y radio de los rivales)
  private fx: BoatFx | null = null;
  /** Capturas seguidas sin que se escape ninguna. */
  private streak = 0;
  /** Pieza más grande de la salida (g). */
  private bestW = 0;
  /** Esperas para no agobiar: frases del Capitán, radio y frase de estar parado. */
  private quipCd = 0;
  private radioCd = 20;
  private idleT = 0;
  private rivalSeen: number[] = [];
  private duskSaid = false;
  private nightSaid = false;

  constructor(canvas: HTMLCanvasElement, opts: { attract: boolean; quality: 'alta' | 'baja' }) {
    this.canvas = canvas;
    this.quality = opts.quality;
    this.attract = opts.attract;
    this.bs = new BoatScene(canvas, opts.quality, opts.attract);
    this.schools = makeSchools(5);
    this.schoolBase = this.schools.map((s) => ({ x: s.x, z: s.z }));
    this.lampPull = new LampPull(this.schools);
    const z0 = coastZ(HARBOUR.x) + 70;
    this.pose = { x: HARBOUR.x - 6, z: z0, heading: 0, speed: 0, roll: 0 };
    if (opts.attract) this.placeOnRoute();

    this.ro = new ResizeObserver(() => this.onResize());
    this.ro.observe(canvas);
    if (typeof IntersectionObserver !== 'undefined') {
      this.io = new IntersectionObserver((ents) => {
        for (const e of ents) this.visible = e.isIntersecting;
      });
      this.io.observe(canvas);
    }
    this.onResize();
    this.curry = new CurrySim(this.rng);
    // Perfil del fondo detrás del barco (para la vista lateral del curry).
    this.curryProf = {
      depth: (x) => Math.max(0.6, depthAt(this.pose.x - Math.sin(this.pose.heading) * x, this.pose.z - Math.cos(this.pose.heading) * x)),
      bottom: (x) => bottomAt(this.pose.x - Math.sin(this.pose.heading) * x, this.pose.z - Math.cos(this.pose.heading) * x),
    };
    document.addEventListener('pointerdown', this.onTap, true);
    // Al cerrar la tienda o la caja (también desde el barco), el casco y la luz comprados se ponen ya.
    document.addEventListener('menu-closed', this.onMenuClosed);
    if (!opts.attract) {
      this.makeHud();
      this.newOuting();
    }
  }

  private onMenuClosed = () => {
    if (!this.attract) this.refreshLoadout();
  };

  /** Carrete, pelea y picada de la costa (ver kit.ts). Sin kit, se usan los controles propios. */
  setKit(kit: BoatKit | null) {
    this.kit = kit;
    this.hud?.setKit(!!kit);
    this.paintHeat();
  }

  /** Bancos ya vistos en la sonda. */
  private seen = new Set<number>();
  /** Halos en el agua (dónde PUEDE haber calamar, ver halos.ts): plan de la salida y cada cuánto se repintan. */
  private haloPlan: HaloPlan | null = null;
  private haloKey = '';
  private haloSeed = 1;
  private haloT = 0;
  /** Sitio de origen de cada banco (derivan con la hora alrededor de aquí). */
  private schoolBase: { x: number; z: number }[] = [];
  private driftT = 0;
  /** Pasar el tiempo: hora a la que se quiere llegar (null = el reloj va normal). */
  private warpTo: number | null = null;

  /**
   * Halos de calamar en el agua: siempre aproximados y con zonas vacías. Grumete y una sonda mejor dan halos
   * más precisos y menos zonas vacías. Solo se vuelve a sortear si cambia la precisión (o en cada salida).
   */
  private paintHeat() {
    if (this.attract) return;
    const arcade = this.kit ? this.kit.arcade : true;
    const precision = Math.min(1, (arcade ? 0.5 : 0) + 0.5 * Math.min(1, this.lo.stats.sonar / Math.max(1, SONAR_ALL_SCHOOLS)));
    const key = `${this.haloSeed}|${precision.toFixed(2)}`;
    if (key === this.haloKey && this.haloPlan) return;
    this.haloKey = key;
    this.haloPlan = planHalos(
      this.schoolBase.map((b, i) => ({ x: b.x, z: b.z, r: this.schools[i].r })),
      this.haloSeed,
      precision,
      (x, z) => {
        const d = depthAt(x, z);
        return d > 5 && d < 28;
      },
      { x0: MAP.x0 + 40, x1: MAP.x1 - 40, z0: -120, z1: MAP.z1 - 40 },
    );
    this.haloT = 0;
  }

  /** Pinta los halos más cercanos en el agua y mueve los bancos con la hora (deriva). */
  private haloStep(dt: number) {
    const p = this.pose;
    this.driftT -= dt;
    if (this.driftT <= 0) {
      this.driftT = 0.5;
      this.schoolBase.forEach((b, i) => {
        const o = driftOffset(i, this.clockMin);
        this.lampPull.setHome(i, b.x + o.dx, b.z + o.dz);
      });
    }
    this.haloT -= dt;
    if (this.haloT > 0 || !this.haloPlan) return;
    this.haloT = 0.25;
    this.bs.setHalos(haloSpots(this.schools, this.haloPlan, p.x, p.z));
  }

  // ---------------------------------------------------------------- salida

  /** Progreso del barco (en la partida guardada; sin kit, uno local para el prototipo). */
  private get save(): BoatSave {
    return this.kit?.boatSave() ?? (this.localSave ??= freshBoat());
  }

  private persist() {
    this.kit?.persist();
  }

  /** Equipo del barco (casco, luz y decoraciones de la tienda + astillero). Ver loadout.ts. */
  private lo: Loadout = getLoadout(null);

  /** Vuelve a leer el equipo y lo pone en la escena (casco y decoraciones). */
  private refreshLoadout() {
    this.lo = getLoadout({ boat: this.save });
    this.bs.setPlayerLoadout(this.lo.hull, this.lo.decor);
    this.bs.setLampColor(this.lo.light.color);
  }

  private maxSpeed() {
    return this.lo.stats.speed * (1 - (0.3 * this.storm.k) / this.lo.stats.stability);
  }

  private sonarThr() {
    return SONAR_THRESH_BY_LEVEL[this.lo.stats.sonar] ?? SONAR_THRESH_BY_LEVEL[0];
  }

  private coolerCap() {
    return this.lo.stats.hold;
  }

  /** Lo que multiplica las picadas además del calamar: tormenta, foco y la luz del barco de noche. */
  private biteMul() {
    const night = this.duskK() > 0.6 ? LAMP_NIGHT_MUL[this.save.up.luz] : 1;
    return this.storm.biteMul() * (this.lampT > 0 ? this.lampMul : 1) * night;
  }

  /** Empieza una salida: a media tarde, nevera vacía, rivales en el puerto y quizá tormenta. */
  private newOuting() {
    this.refreshLoadout();
    this.clockMin = 19 * 60;
    this.cooler = 0;
    this.coolerWarned = false;
    this.outingN = 0;
    this.points = 0;
    this.catches = [];
    this.rivals = makeRivals(portSpot(), this.rng);
    this.potDone.clear();
    this.storm = new Storm(this.rng);
    this.bs.setStorm(0);
    this.hud?.root.classList.remove('bm-rain');
    this.lampT = 0;
    this.warpTo = null;
    // Los bancos, donde les toca a esta hora (derivan con el reloj), y halos nuevos para la salida.
    this.schoolBase.forEach((b, i) => {
      const o = driftOffset(i, this.clockMin);
      this.lampPull.setHome(i, b.x + o.dx, b.z + o.dz);
    });
    this.lampPull.reset(this.schools);
    this.haloSeed = 1 + Math.floor(this.rng.range(0, 1e6));
    this.paintHeat();
    this.bumps = 0;
    this.snag = null;
    this.stuck = false;
    this.streak = 0;
    this.bestW = 0;
    this.idleT = 0;
    this.radioCd = 25;
    this.rivalSeen = this.rivals.map((r) => r.catches);
    this.duskSaid = false;
    this.nightSaid = false;
    refreshMissions(this.save);
    this.updBadge();
    this.goalsKey = '';
    this.mp?.outing();
  }

  private score(): Score[] {
    if (this.mp?.together()) return this.mp.score(this.outingN);
    return [{ name: tx('Tú', 'You'), n: this.outingN, me: true }, ...this.rivals.map((r) => ({ name: r.name, n: r.catches }))];
  }

  private updBadge() {
    const n = claimable(this.save).length;
    this.hud?.setBadge(n ? String(n) : '');
  }

  /** Suma a los encargos y avisa (el Capitán) de los que se acaban de cumplir. */
  private event(e: OutingEvent) {
    const b = this.save;
    const done = applyEvent(b, e);
    if (done.length) {
      const m = b.missions[done[0]];
      this.extras?.sayIt(`${tx('¡Encargo cumplido!', 'Job done!')} <b>${missionText(m)}</b>. ${tx('Se cobra al volver a puerto.', 'Get paid back in port.')}`, { secs: 4.5 });
      this.kit?.audio.coins();
      this.kit?.vibrate([20, 40, 20]);
    }
    this.persist();
    this.updBadge();
    this.goalsKey = '';
  }

  // ----- risas y momentos épicos

  /** El Capitán suelta una frase (si no está hablando ya, no hay tutorial ni estás en plena pelea). */
  private capt(kind: QuipKind, o: { secs?: number; chance?: number; force?: boolean; pre?: string } = {}) {
    const x = this.extras;
    if (!x || this.tut >= 0 || this.attract) return;
    if (!o.force && (this.quipCd > 0 || x.saying || this.fighting())) return;
    if (o.chance !== undefined && Math.random() > o.chance) return;
    this.quipCd = 14;
    x.sayIt(`${o.pre ? o.pre + ' ' : ''}${quip(kind)}`, { secs: o.secs ?? 4.5 });
  }

  private fighting() {
    return this.session?.phase === 'fight' || this.curry.phase === 'fight';
  }

  /** Un rival habla por la radio (canal 16). */
  private radio(kind: RadioKind, r: Rival, delay = 0) {
    const line = radioLine(kind, r.name, r.catches);
    if (!line) return;
    this.radioCd = 40;
    const go = () => {
      if (this.attract || !this.fx) return;
      this.fx.radio(r.name, line);
      this.kit?.audio.radioBlip();
    };
    if (delay) setTimeout(go, delay);
    else go();
  }

  /** Frases sueltas: parado mucho rato, la hora buena, la noche y la radio de los rivales. */
  private funStep(dt: number) {
    if (this.busy || this.tut >= 0) {
      this.idleT = 0;
      return;
    }
    const p = this.pose;
    const still = this.mode === 'sail' ? Math.abs(p.speed) < 0.3 && !this.hud?.stick.active : this.mode === 'anchor' && this.session?.phase === 'idle';
    this.idleT = still ? this.idleT + dt : 0;
    if (this.idleT > (this.mode === 'anchor' ? 20 : 30)) {
      this.idleT = 0;
      this.capt(this.mode === 'anchor' ? 'idleAnchor' : 'idle');
    }
    const hr = this.clockMin / 60;
    if (!this.duskSaid && hr >= 19.5) {
      this.duskSaid = true;
      if (!this.fighting()) this.fx?.bannerIt(tx('¡HORA BUENA!', 'PRIME TIME!'), { sub: quip('dusk'), small: true, secs: 3.4 });
    }
    if (!this.nightSaid && hr >= 21) {
      this.nightSaid = true;
      this.capt('night', { force: !this.fighting() && !this.extras?.saying, secs: 4 });
    }
    // Radio: cuando un rival saca uno, a veces lo cuenta (picándote).
    this.rivals.forEach((r, i) => {
      if (r.catches > (this.rivalSeen[i] ?? 0) && this.radioCd <= 0 && !this.fighting() && Math.random() < 0.7) this.radio('catch', r);
      this.rivalSeen[i] = r.catches;
    });
  }

  /** Captura buena: racha, pieza de la salida y puntos que suben. */
  private cheer(weightG: number, n: number, pts: number) {
    const fx = this.fx;
    if (!fx) return;
    this.streak += n;
    if (pts) fx.float(`+${pts}`);
    const big = weightG >= 700;
    const record = weightG > this.bestW && this.bestW > 0 && weightG >= 350;
    this.bestW = Math.max(this.bestW, weightG);
    // La pieza sale del agua; si es buena, el patrón lo celebra en cubierta.
    this.bs.splash(this.pose.x, this.pose.z, n > 1 || big ? 1.3 : 0.8);
    if (n > 1 || big || record) this.bs.celebrate();
    if (n > 1) {
      // Ya hubo rótulo al clavar: el Capitán remata al cerrar la ficha.
      this.pendingQuip = n >= 3 ? 'triple' : 'double';
      return;
    }
    if (big) {
      fx.bannerIt(tx('¡BICHARRACO!', 'MONSTER!'), { sub: quip('big'), tone: 'gold', secs: 2.4 });
      fx.confetti('gold', 28);
      fx.shake(0.35);
      this.kit?.audio.fanfare(false);
    } else if (record) {
      fx.bannerIt(tx('¡PIEZA DE LA SALIDA!', 'BIGGEST TONIGHT!'), { tone: 'green', small: true, secs: 2 });
    } else if (this.streak === 3 || this.streak === 5 || this.streak === 8 || (this.streak > 8 && this.streak % 5 === 0)) {
      fx.bannerIt(tx(`¡RACHA ×${this.streak}!`, `STREAK ×${this.streak}!`), { sub: quip('streak'), tone: 'green', small: true, secs: 2.4 });
      this.kit?.audio.fanfare(false);
    }
  }

  /** Frase que espera a que se cierre la ficha de captura (si no, quedaría tapada). */
  private pendingQuip: QuipKind | null = null;

  private flushQuip() {
    const q = this.pendingQuip;
    this.pendingQuip = null;
    if (q) setTimeout(() => this.capt(q, { force: q !== 'trash', chance: q === 'trash' ? 0.7 : undefined }), 350);
  }

  /** Se ha escapado: se rompe la racha y, a veces, el Capitán consuela (a su manera). */
  private boo(kind: QuipKind) {
    // Perder una racha larga: trombón triste (para reírse un poco).
    if (this.streak >= 3) this.kit?.audio.sadTrombone();
    this.streak = 0;
    setTimeout(() => this.capt(kind, { chance: 0.6 }), 1200);
  }

  /** Captura de la salida (no basura): nevera, marcador y encargos. */
  private onBoatCatch(c: Catch, count: number) {
    if (c.trash) return this.event({ type: 'trash' });
    // Objeto raro o cofre: no es pescado (ni nevera ni encargos).
    if (c.relic) return;
    this.outingN += count;
    const cap = this.coolerCap();
    this.cooler = Math.min(cap, this.cooler + count);
    if (this.cooler >= cap && !this.coolerWarned) {
      this.coolerWarned = true;
      setTimeout(() => {
        this.fx?.bannerIt(tx('¡NEVERA LLENA!', 'COOL BOX FULL!'), { tone: 'blue', small: true, secs: 2.2 });
        this.extras?.sayIt(quip('cooler'), { secs: 5.5 });
      }, 2600);
    }
    this.event({ type: 'catch', c, count, night: this.duskK() > 0.6 });
    this.mp?.caught(c, count);
  }

  /** Descargar en puerto: la nevera se paga fresca, se cobran encargos y se ve el marcador. */
  private unload() {
    const b = this.save;
    const lines: { label: string; coins: number }[] = [];
    if (this.cooler > 0) lines.push({ label: `${tx('Nevera', 'Cool box')}: ${this.cooler} ${tx('frescos', 'fresh')}`, coins: this.cooler * COOLER_BONUS });
    for (const i of claimable(b)) {
      lines.push({ label: missionText(b.missions[i]), coins: b.missions[i].reward });
      b.claimed[i] = true;
    }
    if (!lines.length) lines.push({ label: tx('Sin capturas esta vez', 'Nothing this time'), coins: 0 });
    const total = lines.reduce((a, l) => a + l.coins, 0);
    if (total > 0) {
      this.kit?.earn(total, tx('descarga en puerto', 'unloading in port'));
      this.kit?.audio.coins();
    }
    const prevBest = b.bestOuting;
    b.outings++;
    b.bestOuting = Math.max(b.bestOuting, this.outingN);
    this.persist();
    this.busy = true;
    this.hud?.setAction(null);
    this.extras?.hideSay();
    this.fx?.clear();
    const score = this.score();
    const rank = this.mp?.together() ? 1 + score.findIndex((s) => s.me) : 1 + this.rivals.filter((r) => r.catches > this.outingN).length;
    const t = outingTitle({ rank, of: score.length, n: this.outingN, bumps: this.bumps, best: prevBest });
    if (rank === 1 && this.outingN > 0) {
      setTimeout(() => {
        this.fx?.confetti('gold', 70);
        this.kit?.audio.fanfare(true);
      }, 900);
    }
    this.extras?.showSummary(lines, score, { title: t.title, line: t.line, rank, biggest: this.bestW, bumps: this.bumps, coins: () => this.kit?.audio.coins() }, () => {
      this.busy = false;
      this.newOuting();
      this.extras?.sayIt(tx('Nueva salida. Los encargos están en la nevera de arriba', 'New outing. Jobs are in the cool box up top'), { secs: 4 });
    });
  }

  private openShipyard() {
    const b = this.save;
    this.extras?.toggleGoals(false);
    this.extras?.openShipyard(
      b,
      () => this.kit?.coins() ?? 0,
      (id: UpgradeId) => {
        const price = upgradePrice(b, id);
        if (price === null || !this.kit?.spend(price)) return false;
        b.up[id]++;
        this.persist();
        this.refreshLoadout();
        this.kit?.audio.coins();
        this.paintHeat();
        return true;
      },
    );
  }

  /** Botón de acción según dónde estás. Se evalúa unas pocas veces por segundo. */
  private actionStep() {
    const h = this.hud;
    if (!h) return;
    if (this.busy || this.stuck) return h.setAction(null);
    const p = this.pose;
    const slow = Math.abs(p.speed) < 1.6;
    if (this.snag && Math.hypot(this.snag.x - p.x, this.snag.z - p.z) < 14 && slow && this.mode === 'sail')
      return h.setAction('snag', tx('Soltar potera', 'Free jig'), () => this.freeJig(), true);
    if (this.mode === 'sail' && inPort(p.x, p.z) && Math.abs(p.speed) < 2.5) {
      if (this.cooler > 0 || claimable(this.save).length) return h.setAction('unload', tx('Descargar', 'Unload'), () => this.unload(), true);
      return h.setAction('yard', tx('Astillero', 'Shipyard'), () => this.openShipyard());
    }
    if (this.mode === 'sail' && slow) {
      const i = this.pots.findIndex((q, j) => !this.potDone.has(j) && Math.hypot(q.x - p.x, q.z - p.z) < 13);
      if (i >= 0) return h.setAction(`pot${i}`, tx('Virar nasa', 'Haul pot'), () => this.haulPot(i), true);
    }
    // El foco ya no va aquí: tiene su propio botón fondeado (ver lampUi).
    h.setAction(null);
  }

  /** Botón del foco (fondeado): listo, encendido (lo que queda) o enfriándose, con el color de la luz. */
  private lampUi() {
    const h = this.hud;
    if (!h) return;
    const s = this.session;
    const L = this.lampPull;
    const c = this.lo.light.color;
    const css = `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;
    h.setLamp({
      show: this.mode === 'anchor' && !!s && !this.nudgeHeld,
      on: L.on > 0 ? L.on / LAMP_ON_S : 0,
      cool: L.on <= 0 && L.cool > 0 ? L.cool / LAMP_COOL_S : 0,
      big: this.save.up.luz >= 1,
      hot: this.duskK() > 0.45,
      color: css,
    });
  }

  private vib = (p: number | number[]) => this.kit?.vibrate(p);

  /** Virar una nasa: minijuego de ritmo y lo que salga (pulpo, basura, morralla o nada). */
  private haulPot(i: number) {
    if (this.busy || !this.layer) return;
    this.busy = true;
    this.hud?.setAction(null);
    this.pose.speed = 0;
    playPot(this.layer, this.rng, this.vib, (g) => this.kit?.audio.haul(g)).then((won) => {
      this.busy = false;
      const h = this.hud;
      if (!h) return;
      if (!won) return h.toast(tx('Se te ha escurrido el cabo: la nasa vuelve al fondo. Prueba otra vez', 'The rope slipped: the pot sank again. Try again'), 3);
      this.potDone.add(i);
      this.event({ type: 'pot' });
      const q = this.pots[i];
      const loot = rollPot(this.rng, this.duskK());
      const k = this.kit;
      if (loot.kind === 'octopus') {
        const c: Catch = { species: 'octopus', weightG: loot.weightG, mantleCm: Math.round(8 + loot.weightG / 160), x: 0, depth: depthAt(q.x, q.z), time: new Date(), method: 'nasa', clean: true, quality: 2 };
        this.catches.push({ x: q.x, z: q.z });
        this.onBoatCatch(c, 1);
        this.fx?.bannerIt(tx('¡PULPO A BORDO!', 'OCTOPUS ON BOARD!'), { sub: tx('Ocho brazos y todos quieren abrazarte', 'Eight arms and all of them want a hug'), tone: 'green', small: true, secs: 2.4 });
        if (k) setTimeout(() => k.onCatch(c, () => {}), 700);
      } else if (loot.kind === 'trash') {
        const ids: TrashId[] = ['bota', 'lata', 'botella', 'bolsa', 'neumatico'];
        const t = ids[Math.floor(this.rng.range(0, ids.length)) % ids.length];
        const c: Catch = { species: 'loligo', trash: t, weightG: 0, mantleCm: 0, x: 0, depth: depthAt(q.x, q.z), time: new Date(), method: 'nasa' };
        this.event({ type: 'trash' });
        h.toast(tx('Basura en la nasa: al contenedor del puerto', 'Junk in the pot: into the harbour bin'), 2.2);
        if (k) setTimeout(() => k.onCatch(c, () => {}), 700);
      } else if (loot.kind === 'morralla') {
        k?.earn(loot.coins, tx('morralla de la nasa', 'pot bycatch'));
        h.toast(tx('Morralla para la lonja', 'Bycatch for the market'), 2);
      } else h.toast(tx('La nasa está vacía', 'The pot is empty'), 2);
    });
  }

  /**
   * Foco de calamarero: los bancos que hay a la vista se van arrimando hasta quedarse debajo del barco
   * (de noche mucho más que de día). Con el foco del astillero hay minijuego: según la nota, se arriman
   * antes y pican más. Con la linterna de proa, sin minijuego y solo un banco.
   */
  private lamp() {
    if (this.busy || !this.layer || this.mode !== 'anchor' || !this.lampPull.ready) return;
    this.hud?.setAction(null);
    const lv = this.save.up.luz;
    const go = (sc: number) => {
      const p = this.pose;
      const dark = lampDark(this.duskK());
      const n = this.lampPull.light(this.schools, p.x, p.z, { level: lv, power: sc, dark, range: this.lo.light.range, pull: this.lo.light.pull });
      this.lampMul = 1 + 0.8 * sc * dark;
      this.lampT = this.lampPull.on;
      if (this.session && n > 0) this.session.arcadeSpawn = true;
      this.inflT = 0;
      this.kit?.audio.creak();
      this.kit?.vibrate([20, 30, 20]);
      const day = dark < 0.5;
      const title = lv >= 1 ? tx('¡FOCO ENCENDIDO!', 'LAMP ON!') : tx('¡LINTERNA ENCENDIDA!', 'TORCH ON!');
      const sub =
        n <= 0
          ? tx('No hay ningún banco a la vista. Muévete hacia los halos dorados del agua', 'No school in sight. Move towards the golden halos on the water')
          : n === 1
            ? tx('Un banco ha visto la luz y viene hacia el barco', 'A school has seen the light and is coming to the boat')
            : tx(`${n} bancos han visto la luz y vienen hacia el barco`, `${n} schools have seen the light and are coming to the boat`);
      this.fx?.bannerIt(title, { sub, small: true, secs: 2.8, tone: n > 0 ? 'gold' : 'blue' });
      this.quipCd = 0;
      setTimeout(() => !this.fighting() && this.capt(n <= 0 ? 'lampNone' : day ? 'lampDay' : 'lampOn', { force: true, secs: 5 }), 2900);
      this.paintHeat();
    };
    // La linterna de proa (sin foco del astillero) luce poco: sin minijuego y con nota baja.
    if (lv < 1) return go(0.35);
    this.busy = true;
    playLamp(this.layer, this.rng, (p) => this.kit?.vibrate(p)).then((sc) => {
      this.busy = false;
      if (this.mode === 'anchor') go(sc);
    });
  }

  /** Sucesos del foco: el banco llega, se espanta, se apaga o ya se puede volver a encender. */
  private lampStep(dt: number) {
    const p = this.pose;
    const L = this.lampPull;
    for (const e of L.step(dt, this.schools, p.x, p.z, this.stepMoved)) {
      if (e.type === 'arrived') {
        this.kit?.audio.tap();
        this.kit?.vibrate([15, 40, 15]);
        this.hud?.sonarAlert(tx('¡BAJO EL BARCO!', 'UNDER THE BOAT!'));
        if (!this.fighting()) this.fx?.bannerIt(tx('¡CALAMAR BAJO EL BARCO!', 'SQUID UNDER THE BOAT!'), { sub: quip('lampArrived'), tone: 'green', small: true, secs: 3 });
      } else if (e.type === 'spooked') {
        this.lampT = 0;
        this.kit?.audio.lost();
        if (!this.fighting()) this.fx?.bannerIt(tx('¡ESPANTADOS!', 'SPOOKED!'), { sub: quip('lampSpooked'), tone: 'red', small: true, secs: 3 });
      } else if (e.type === 'off') {
        this.lampT = 0;
        if (this.mode === 'anchor') this.hud?.toast(tx(`El foco se ha calentado: déjalo enfriar un poco y los bancos vuelven a su sitio`, `The lamp has overheated: let it cool down; the schools drift back home`), 3.5);
      } else if (e.type === 'ready') {
        if (this.mode === 'anchor' && this.session?.phase !== 'fight') this.hud?.toast(tx('El foco ya se ha enfriado: puedes volver a encenderlo', 'The lamp has cooled down: you can light it again'), 2.6);
      }
    }
    if (L.on > 0) this.lampT = L.on;
    this.bs.setLamp(this.mode !== 'sail' || L.on > 0, L.on > 0 ? 1 : 0);
    const fv = this.hud?.fishView;
    if (fv) {
      fv.lamp += ((L.on > 0 ? 1 : 0) - fv.lamp) * Math.min(1, dt * 1.5);
      fv.lampColor = this.lo.light.color;
      fv.dusk = this.duskK();
      fv.pull = L.on > 0 && L.pulled.size ? L.progress(this.schools, p.x, p.z) : -1;
    }
    this.lampUi();
  }

  // ----- imprevistos

  /** Hélice enredada en un trasmallo: rescate (remolque), buzo o limpiarla tú. */
  private propellerStuck() {
    this.stuck = true;
    this.pose.speed = 0;
    if (this.mode === 'curry') this.stopCurry();
    this.kit?.audio.lost();
    this.kit?.vibrate([80, 40, 140]);
    this.hud?.setAction(null);
    this.offerProp(tx('Has pasado por encima de un trasmallo pegado a costa y la red se ha liado en la hélice. El motor no tira.', 'You ran over a gill net close to shore and it wrapped around the propeller. The engine is dead.'));
  }

  private offerProp(text: string) {
    const coins = this.kit?.coins() ?? 0;
    this.busy = true;
    this.extras?.choose(tx('¡Hélice enredada!', 'Propeller fouled!'), text, [
      {
        label: `${tx('Llamar a rescate (remolque a puerto)', 'Call for a tow (back to port)')} · ${COST_TOW}`,
        cb: () => {
          this.kit?.spend(Math.min(COST_TOW, this.kit.coins()));
          this.tow();
        },
      },
      {
        label: `${tx('Que la limpie un buzo', 'Pay a diver to clear it')} · ${COST_DIVER}`,
        disabled: coins < COST_DIVER,
        cb: () => {
          this.kit?.spend(COST_DIVER);
          this.freeProp(tx('El buzo ha cortado la red: hélice limpia', 'The diver cut the net away: propeller clear'));
        },
      },
      {
        label: tx('Limpiarla yo (a pulmón)', 'Clear it myself (free dive)'),
        cls: 'bm-cta',
        cb: () => {
          playProp(this.layer!, this.rng, this.vib).then((ok) => {
            if (ok) {
              this.freeProp(tx('¡Hélice limpia! Buen trabajo, grumete', 'Propeller clear! Well done, deckhand'));
              this.event({ type: 'trash' });
            } else this.offerProp(tx('Te has quedado sin aire y aún quedan hilos. ¿Qué hacemos?', 'You ran out of air and there are strands left. What now?'));
          });
        },
      },
    ]);
  }

  private freeProp(msg: string) {
    this.stuck = false;
    this.busy = false;
    this.netGrace = 8;
    this.extras?.sayIt(msg, { secs: 3.5 });
  }

  private tow() {
    const p = this.pose;
    const port = portSpot();
    p.x = port.x;
    p.z = port.z;
    p.speed = 0;
    p.heading = 0;
    this.snapCam = true;
    this.stuck = false;
    this.busy = false;
    this.netGrace = 4;
    this.extras?.sayIt(tx('Te han remolcado a puerto y la hélice ya está limpia. Ojo con las boyas rojas pegadas a costa', 'You were towed back to port and the propeller is clear. Watch out for the red buoys close to shore'), { secs: 5 });
  }

  /** Potera del curry en un trasmallo: hay que volver hasta ella a soltarla. */
  private lureSnagged(x: number, z: number) {
    this.stopCurry();
    this.snag = { x, z, t: 60 };
    this.kit?.audio.snap();
    this.kit?.vibrate([60, 30, 60]);
    this.extras?.sayIt(tx('¡La potera se ha enganchado en un trasmallo! Da la vuelta y acércate despacio a la red para soltarla', 'The jig snagged a gill net! Turn back and ease up to the net to free it'), { secs: 6 });
  }

  private freeJig() {
    if (!this.snag) return;
    this.snag = null;
    this.hud?.setAction(null);
    if (this.rng.chance(0.65)) {
      this.kit?.audio.hook();
      this.hud?.toast(tx('¡Potera recuperada!', 'Jig recovered!'), 2.2);
    } else this.loseJig();
  }

  private loseJig() {
    this.snag = null;
    this.kit?.spend(Math.min(COST_JIG, this.kit.coins()));
    this.kit?.audio.lost();
    this.hud?.toast(tx(`Potera perdida en la red (−${COST_JIG} doblones)`, `Jig lost in the net (−${COST_JIG} coins)`), 3);
  }

  private stormStep(dt: number) {
    const p = this.pose;
    const port = portSpot();
    const far = Math.hypot(p.x - port.x, p.z - port.z) > 200;
    const h = this.hud!;
    for (const e of this.storm.update(dt, far)) {
      if (e.type === 'warn') {
        this.kit?.audio.thunder();
        this.extras?.sayIt(tx('Se está poniendo feo: viene tormenta. Si estás lejos, vuelve a puerto; si no, aguanta y pica menos', 'The weather is turning: a storm is coming. If you are far out, head back to port'), { secs: 6 });
      } else if (e.type === 'start') {
        h.root.classList.add('bm-rain');
        this.kit?.audio.thunder();
        this.fx?.bannerIt(tx('¡TORMENTA!', 'STORM!'), { sub: tx('El calamar se va al fondo y el barco va peor', 'Squid go deep and the boat handles worse'), tone: 'blue', secs: 2.8 });
        this.fx?.shake(0.4);
        setTimeout(() => this.capt('storm', { force: !this.fighting() }), 3000);
      } else if (e.type === 'wave') {
        this.kit?.audio.wave();
        this.kit?.vibrate([120, 60, 120]);
        this.fx?.shake(0.55);
        if (this.cooler > 0 && !inPort(p.x, p.z)) {
          this.cooler--;
          this.fx?.float(tx('−1 nevera', '−1 cool box'), 'blue');
          h.toast(tx('¡Golpe de mar! Se ha llevado un calamar de la nevera', 'A wave hit! It washed a squid out of the cool box'), 3);
        } else h.toast(tx('¡Golpe de mar!', 'A big wave!'), 1.6);
        this.waveKick = 1;
      } else if (e.type === 'end') {
        h.root.classList.remove('bm-rain');
        this.extras?.sayIt(tx('Ha pasado la tormenta. A pescar', 'The storm has passed. Back to fishing'), { secs: 3.5 });
      }
    }
    this.bs.setStorm(this.storm.k);
    // Relámpagos sueltos mientras dura.
    if (this.storm.phase === 'storm') {
      this.flashT -= dt;
      if (this.flashT <= 0) {
        this.flashT = this.rng.range(6, 14);
        h.root.classList.remove('bm-flash');
        void h.root.offsetWidth;
        h.root.classList.add('bm-flash');
        setTimeout(() => this.kit?.audio.thunder(), 500 + this.rng.range(0, 900));
      }
    }
    this.stormT += dt;
    this.waveKick *= Math.exp(-1.5 * dt);
  }

  private waveKick = 0;

  /** Balanceo extra por la tormenta y los golpes de mar (solo para pintar). */
  private stormRoll() {
    const k = this.storm.k / this.lo.stats.stability;
    return Math.sin(this.stormT * 1.6) * 0.07 * k + Math.sin(this.stormT * 2.7) * 0.03 * k + this.waveKick * 0.12 * Math.sin(this.stormT * 6);
  }

  // ----- tutorial

  private tutorialStep(dt: number) {
    if (this.tut < 0 || !this.extras || this.busy) return;
    const x = this.extras;
    const p = this.pose;
    this.tutT += dt;
    const next = (text: string, secs = 999) => {
      this.tut++;
      this.tutT = 0;
      x.sayIt(text, { secs });
    };
    switch (this.tut) {
      case 0:
        if (this.tutT > 0.8) next(tx('¡A bordo, grumete! Arrastra el dedo por el agua para llevar el barco: el timón sale donde toques', 'Welcome aboard, deckhand! Drag on the water to steer: the helm appears where you touch'));
        return;
      case 1:
        if (Math.abs(p.speed) > 2) next(tx('Los halos dorados del agua (y las gaviotas) son sitios donde PUEDE haber calamar. Pasa por encima y mira la sonda: ella manda', 'Golden halos on the water (and gulls) are spots where there MAY be squid. Go over one and watch the sonar: it has the last word'));
        return;
      case 2:
        if (this.schoolAt(p.x, p.z).infl > this.sonarThr()) next(tx('¡La sonda marca calamar! Suelta el timón para parar y pulsa el ancla', 'Squid on the sonar! Let go of the helm to stop and tap the anchor'));
        return;
      case 3:
        if (this.mode === 'anchor') next(tx('Bajar suelta el montaje de 3 jibioneras; mantén Lanzar para la caña. Da tirones y, cuando toque, toca para clavar. Si el calamar queda un poco más allá, mueve el barco con el mismo timón (va al ralentí y fondea solo al soltar). Al anochecer, enciende el foco', 'Drop sends down the 3-jig rig; hold Cast for the rod. Jerk it and tap to strike on a bite. If the squid is a bit further, move with the same helm (idle speed, it anchors again when you let go). At dusk, light the lamp'), 16);
        return;
      case 4:
        if (this.tutT > 14 || this.outingN > 0) {
          next(tx('Arriba: la nevera abre los encargos y el marcador, y la hora sirve para pasar el tiempo. Ojo con los trasmallos (rayas rojas) y las tormentas', 'Up top: the cool box opens jobs and the scoreboard, and the clock passes time. Beware of gill nets (red lines) and storms'), 8);
          this.save.intro = true;
          this.persist();
          this.tut = -1;
        }
        return;
    }
  }

  // ----- pasar el tiempo

  /** Por qué no se puede pasar el tiempo ahora (vacío = se puede). */
  private warpBlock(): string {
    if (this.busy) return tx('Ahora no', 'Not now');
    if (this.mp?.together()) return tx('En la salida con amigos el reloj es el mismo para todos', 'On a trip with friends everyone shares the same clock');
    if (this.stuck) return tx('Primero arregla la hélice', 'Fix the propeller first');
    const s = this.session;
    if (this.fighting() || s?.phase === 'landing' || this.curry.phase === 'landing') return tx('Ahora no: ¡tienes un calamar!', 'Not now: you have a squid on!');
    if (s?.grabbed) return tx('¡Está tocando! Clava primero', 'It is biting! Strike first');
    if (warpRoom(this.clockMin) < 5) return tx('Ya es noche cerrada: toca volver a puerto', 'It is full night: time to head back to port');
    return '';
  }

  /** Pasa `min` minutos de golpe (en unos segundos): la luz cambia, los bancos derivan y el foco luce más de noche. */
  private warp(min: number) {
    if (this.warpTo !== null || this.attract) return;
    const why = this.warpBlock();
    if (why) return this.hud?.toast(why, 2);
    const room = warpRoom(this.clockMin);
    if (room <= 0) return;
    this.warpTo = this.clockMin + Math.min(min, room);
    this.kit?.audio.tap();
    this.kit?.vibrate(15);
  }

  /** Fin de pasar el tiempo: se dice la hora (y el Capitán, si toca). */
  private warpDone() {
    const h = Math.floor(this.clockMin / 60);
    const m = Math.floor(this.clockMin % 60);
    const t = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    this.hud?.toast(tx(`Son las ${t}`, `It's ${t}`), 1.8);
    // Al pasar el tiempo los bancos se han movido: los halos se repintan ya.
    this.haloT = 0;
  }

  /** Depuración y pruebas: fuerza una tormenta pronto. */
  debugStorm() {
    this.storm.soon(1);
  }

  // ---------------------------------------------------------------- API

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.bs.engine.runRenderLoop(() => this.frame());
  }

  /** Cuando la escena del barco ya tiene todo compilado y se puede mostrar. */
  whenReady(): Promise<void> {
    return this.bs.scene.whenReadyAsync();
  }

  stop() {
    this.running = false;
    this.bs.engine.stopRenderLoop();
  }

  dispose() {
    this.stop();
    this.releaseKit();
    document.removeEventListener('pointerdown', this.onTap, true);
    document.removeEventListener('menu-closed', this.onMenuClosed);
    this.ro.disconnect();
    this.io?.disconnect();
    this.kit?.audio.engine(0);
    this.hud?.dispose();
    this.hud = null;
    this.fx?.clear();
    this.fx = null;
    this.layer?.remove();
    this.layer = null;
    this.extras = null;
    this.mp?.dispose();
    this.mp = null;
    this.bs.dispose();
  }

  // ---------------------------------------------------------------- salida con amigos (src/boat/mp)

  /** Salida con amigos en curso (null = en solitario, con los rivales de la IA). */
  mp: BoatMpHooks | null = null;

  /** Lo que puede tocar la salida con amigos (ver mp/types.ts). */
  mpApi(): BoatMpApi {
    return {
      pose: this.pose,
      scene: this.bs,
      canvas: this.canvas,
      mode: () => this.mode,
      fighting: () => this.fighting(),
      busy: () => this.busy,
      clock: () => this.clockMin,
      setClock: (m) => {
        this.clockMin = clamp(m, 0, 23.5 * 60);
      },
      clearRivals: () => {
        this.rivals = [];
        this.rivalSeen = [];
        this.bs.setRivals([]);
      },
      reseed: (seed) => {
        this.rng = new Rng(seed);
        this.storm = new Storm(this.rng);
        this.bs.setStorm(0);
        // Los mismos halos de calamar para todos (la precisión sigue dependiendo de la sonda de cada uno).
        this.haloSeed = 1 + (seed % 1000000);
        this.paintHeat();
      },
      anchor: () => this.dropAnchor(),
      lift: () => {
        if (this.mode === 'curry') this.stopCurry();
        this.liftAnchor();
      },
      radio: (who, text) => {
        this.fx?.radio(who, text);
        this.kit?.audio.radioBlip();
      },
      banner: (title, sub, tone) => this.fx?.bannerIt(title, { sub, tone, secs: 2.6, small: true }),
      say: (html, secs) => this.extras?.sayIt(html, { secs: secs ?? 4.5 }),
      toast: (text, secs) => this.hud?.toast(text, secs),
      bump: (k, x, z) => {
        this.kit?.audio.bump(k);
        this.kit?.vibrate([90, 40, 160]);
        this.fx?.shake(0.4 + 0.5 * k);
        this.bs.bump(k, x, z);
      },
      look: () => ({ hull: this.lo.hull, decor: [...this.lo.decor], light: this.lo.light.id }),
      layer: () => this.layer,
      teleport: (x, z, heading) => {
        this.pose.x = x;
        this.pose.z = z;
        this.pose.heading = heading;
        this.pose.speed = 0;
        this.snapCam = true;
      },
    };
  }

  setAttract(on: boolean) {
    if (on === this.attract) return;
    this.attract = on;
    this.bs.setLight(on, this.quality);
    if (on) {
      this.liftAnchor();
      this.stopCurry();
      this.lampPull.reset(this.schools);
      this.lampT = 0;
      this.bs.setLamp(false);
      this.bs.setHalos([]);
      this.warpTo = null;
      this.hud?.setVisible(false);
      this.extras?.hideSay();
      this.extras?.toggleGoals(false);
      this.fx?.clear();
      if (this.layer) this.layer.innerHTML = '';
      this.busy = false;
      this.stuck = false;
      this.kit?.audio.engine(0);
      this.bs.setStorm(0);
      this.placeOnRoute();
    } else {
      this.makeHud();
      this.hud!.setVisible(true);
      this.pose.speed = 0;
      // Cada salida empieza a media tarde (y con nevera vacía, rivales y encargos del día).
      this.newOuting();
      if (this.kit && !this.save.intro) {
        this.tut = 0;
        this.tutT = 0;
      }
    }
    this.snapCam = true;
  }

  // ---------------------------------------------------------------- interno

  private makeHud() {
    if (this.hud) return;
    const h = new BoatHud();
    this.hud = h;
    h.onBack = () => this.onExit?.();
    h.onAnchor = () => this.mp?.helmBlocked() || this.dropAnchor();
    h.onLift = () => this.mp?.helmBlocked() || this.liftAnchor();
    h.onCast = () => this.cast();
    h.onLamp = () => this.lamp();
    h.onWarp = (min) => this.warp(min);
    h.onThrow = (pw) => this.throwCast(pw);
    h.onJerk = () => this.doJerk(0.7);
    h.onSpool = () => {
      if (this.session?.freeSpoolDown()) h.toast(tx('Carrete abierto: el montaje baja hasta el fondo', 'Spool open: the rig sinks to the bottom'), 1.8);
    };
    h.onKeep = () => {
      this.session?.finishCatch();
      h.hideCard();
    };
    h.onCurry = () => this.mp?.helmBlocked() || this.startCurry();
    h.onCurryStop = () => this.stopCurry();
    h.onCurryLand = () => this.curry.land();
    h.onCurrySpeed = (d) => {
      this.curryKn = clamp(this.curryKn + d, 0, CURRY_KN.length - 1);
    };
    h.setKit(!!this.kit);
    h.setMode('sail');
    const layer = document.createElement('div');
    layer.className = 'bm-hud bm-layer';
    document.body.appendChild(layer);
    this.layer = layer;
    this.extras = new BoatExtras(h.root, layer);
    this.fx = new BoatFx(layer, h.root, () => [this.canvas, h.root]);
    h.onTag = () => {
      this.extras?.toggleGoals();
      this.goalsKey = '';
    };
    this.paintHeat();
  }

  private onResize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.sized = w > 0 && h > 0;
    if (this.sized) this.bs.resize();
  }

  private placeOnRoute() {
    // Empieza en el punto de la ruta más cercano (o el primero) apuntando al siguiente.
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < this.route.length; i++) {
      const d = Math.hypot(this.route[i].x - this.pose.x, this.route[i].z - this.pose.z);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (bd > 60) {
      const p = this.route[best];
      this.pose.x = p.x;
      this.pose.z = p.z;
    }
    this.routeI = (best + 1) % this.route.length;
    const n = this.route[this.routeI];
    this.pose.heading = Math.atan2(n.x - this.pose.x, n.z - this.pose.z);
    this.pose.speed = 4.5;
    this.snapCam = true;
  }

  private frame() {
    const now = performance.now();
    let dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.running) return;
    // Sin tamaño, oculta o fuera de pantalla: no se pinta (ni se gasta batería).
    if (!this.sized || !this.visible || document.hidden || !this.canvas.isConnected) return;
    // Portada: unos 30 FPS bastan. Jugando, 60 como mucho (en pantallas de 120 Hz sobra).
    this.acc += dt;
    if (this.acc < (this.attract ? 1 / 31 : 1 / 61)) return;
    dt = Math.min(0.1, this.acc);
    this.acc = 0;
    this.step(dt);
    this.bs.setTroll(this.mode === 'curry' && this.curry.phase !== 'off' ? (this.curry.phase === 'fight' ? this.curry.X : this.curry.L) : 0);
    const cam: CamMode = this.attract ? 'attract' : this.mode === 'anchor' ? 'anchor' : 'sail';
    const sr = this.attract ? 0 : this.stormRoll();
    this.pose.roll += sr;
    this.bs.update(dt, this.pose, cam, this.snapCam);
    this.pose.roll -= sr;
    this.snapCam = false;
    this.bs.scene.render();
  }

  /** Reloj de la salida (minutos del día): empieza a media tarde y avanza hacia el ocaso y la noche. */
  private clockMin = 19 * 60;
  private gullT = 0;

  /** 0 = tarde, 0,5 = ocaso (hacia las 20:00), 1 = noche cerrada. */
  private duskK(): number {
    return clamp((this.clockMin / 60 - 18.5) / 3, 0, 1);
  }

  private step(dt: number) {
    const p = this.pose;
    if (this.attract) this.bs.setDusk(0.3);
    else {
      // Un minuto de juego cada 4 s: de las 19:00 a la noche cerrada en unos 10 minutos.
      const c = clockStep(this.clockMin, dt, this.warpTo);
      this.clockMin = c.min;
      if (this.warpTo !== null && c.target === null) this.warpDone();
      this.warpTo = c.target;
      this.bs.setDusk(this.duskK());
      this.hud?.setClock(this.clockMin);
    }
    // Gaviotas sobre los bancos fuertes más cercanos (la pista del mar).
    this.gullT -= dt;
    if (this.gullT <= 0) {
      this.gullT = 1;
      const near = this.schools
        .filter((sc) => sc.strength > 0.6 && Math.hypot(sc.x - p.x, sc.z - p.z) < 260)
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))
        .slice(0, 3);
      this.bs.setGullSpots(near);
    }
    if (!this.attract) this.outingStep(dt);
    // Tripulante a bordo de un amigo: el barco va con el del patrón (no se conduce).
    const crew = !this.attract && !!this.mp?.aboard();
    if (this.attract) this.autopilot(dt);
    else if (crew) {
      this.mp!.follow(dt);
      if (this.mode === 'anchor') this.fishStep(dt);
    } else if (this.stuck || this.busy) {
      p.speed *= Math.exp(-3 * dt);
      p.roll *= Math.exp(-3 * dt);
      if (this.mode === 'anchor') this.fishStep(dt);
    } else if (this.mode === 'sail') this.drive(dt);
    else if (this.mode === 'curry') {
      this.drive(dt, CURRY_KN[this.curryKn] / KN);
      this.curryStep(dt);
    } else {
      this.nudgeStep(dt);
      this.slideStep(dt);
      this.fishStep(dt);
    }
    if (crew || this.stuck || this.busy || this.mode !== 'anchor') this.slideV = 0;
    const x0 = p.x;
    const z0 = p.z;
    if (!crew) this.integrate(dt);
    if (this.slideV !== 0) this.slideMove(dt);
    this.stepMoved = Math.hypot(p.x - x0, p.z - z0);
    if (this.mode === 'anchor') this.afterNudge(this.stepMoved, p.speed !== 0 ? p.speed : this.slideV);
    if (!this.attract) this.mp?.step(dt);
    if (!this.attract && this.hud) this.hudStep(dt);
  }

  /** Todo lo de la salida que no es navegar ni pescar: rivales, tormenta, imprevistos, encargos. */
  private outingStep(dt: number) {
    const p = this.pose;
    this.extras?.tick(dt);
    this.fx?.tick(dt);
    this.quipCd = Math.max(0, this.quipCd - dt);
    this.radioCd = Math.max(0, this.radioCd - dt);
    this.funStep(dt);
    // Rivales: no van al banco donde estás fondeado.
    let taken = -1;
    if (this.mode === 'anchor') {
      const sc = this.schoolAt(this.anchorAt.x, this.anchorAt.z);
      if (sc.nearest && sc.infl > 0.3) taken = this.schools.indexOf(sc.nearest);
    }
    stepRivals(this.rivals, this.schools, dt, this.rng, this.duskK(), taken);
    this.bs.setRivals(this.rivals);
    this.stormStep(dt);
    this.lampStep(dt);
    this.netGrace = Math.max(0, this.netGrace - dt);
    // La hélice (popa) pasando por encima de un trasmallo con poco fondo.
    if (!this.stuck && !this.busy && this.netGrace <= 0 && (this.mode === 'sail' || this.mode === 'curry')) {
      const sx = p.x - Math.sin(p.heading) * 3;
      const sz = p.z - Math.cos(p.heading) * 3;
      if (propellerHit(this.nets, sx, sz, Math.abs(p.speed))) this.propellerStuck();
    }
    if (this.snag) {
      this.snag.t -= dt;
      if (this.snag.t <= 0) this.loseJig();
    }
    // Motor: más ronco y más alto cuanto más rápido.
    this.engT -= dt;
    if (this.engT <= 0) {
      this.engT = 0.1;
      const on = ((this.mode === 'sail' || this.mode === 'curry') && !this.stuck) || (this.mode === 'anchor' && (Math.abs(p.speed) > 0.05 || Math.abs(this.slideV) > 0.05));
      this.kit?.audio.engine(on ? 0.12 + 0.88 * Math.min(1, Math.abs(p.speed) / this.maxSpeed()) : 0);
    }
    this.actT -= dt;
    if (this.actT <= 0) {
      this.actT = 0.25;
      this.actionStep();
      if (this.extras?.goalsOpen) {
        const key = `${this.cooler}|${this.outingN}|${this.rivals.map((r) => r.catches).join(',')}|${this.save.prog.join(',')}|${this.save.claimed.join(',')}|${inPort(p.x, p.z)}`;
        if (key !== this.goalsKey) {
          this.goalsKey = key;
          this.extras.paintGoals(this.save, { n: this.cooler, cap: this.coolerCap() }, this.score(), inPort(p.x, p.z), () => this.openShipyard());
        }
      }
    }
    this.tutorialStep(dt);
  }

  /**
   * Joystick → rumbo deseado (norte arriba) y gas. Con `fixed` (curry) la marcha es fija y lenta:
   * el joystick solo marca el rumbo.
   */
  private drive(dt: number, fixed?: number) {
    const p = this.pose;
    const h = this.hud!;
    const k = h.keyStick();
    const sx = k ? k.x : h.stick.x;
    const sy = k ? k.y : h.stick.y;
    const m = Math.min(1, Math.hypot(sx, sy));
    if (fixed !== undefined) {
      if (m > 0.25) {
        let diff = Math.atan2(sx, sy) - p.heading;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        const turn = clamp(diff, -0.5 * dt, 0.5 * dt);
        p.heading += turn;
        p.roll = p.roll + (clamp(-turn / dt / 0.5, -1, 1) * 0.05 - p.roll) * Math.min(1, dt * 3);
      } else p.roll *= Math.exp(-3 * dt);
      p.speed += clamp(fixed - p.speed, -1.5 * dt, 1.5 * dt);
      return;
    }
    if (m > 0.05) {
      const want = Math.atan2(sx, sy);
      let diff = want - p.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      const rate = 1.7 * this.lo.stats.turn * (0.35 + 0.65 * Math.min(1, Math.abs(p.speed) / 3));
      const turn = clamp(diff, -rate * dt, rate * dt);
      p.heading += turn;
      p.roll = p.roll + (clamp(-turn / dt / 1.3, -1, 1) * 0.08 - p.roll) * Math.min(1, dt * 3);
      // Si hay que girar mucho, se frena un poco (no se acelera de lado).
      const align = Math.max(0.15, Math.cos(diff));
      const target = this.maxSpeed() * m * align;
      const a = target > p.speed ? 3.4 : 4;
      p.speed += clamp(target - p.speed, -a * dt, a * dt);
    } else {
      p.roll *= Math.exp(-3 * dt);
      p.speed *= Math.exp(-0.6 * dt); // inercia: se va parando solo
      if (p.speed < 0.05) p.speed = 0;
    }
  }

  private autopilot(dt: number) {
    const p = this.pose;
    let t = this.route[this.routeI];
    if (Math.hypot(t.x - p.x, t.z - p.z) < 24) {
      this.routeI = (this.routeI + 1) % this.route.length;
      t = this.route[this.routeI];
    }
    let diff = Math.atan2(t.x - p.x, t.z - p.z) - p.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const turn = clamp(diff * 0.6, -0.32, 0.32) * dt;
    p.heading += turn;
    p.roll += (clamp(-turn / dt, -1, 1) * 0.12 - p.roll) * Math.min(1, dt * 2);
    p.speed += (4.8 - p.speed) * Math.min(1, dt * 0.5);
  }

  private integrate(dt: number) {
    const p = this.pose;
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    const nx = p.x + fx * p.speed * dt;
    const nz = p.z + fz * p.speed * dt;
    // No se puede ir a tierra: la proa mira el fondo 3 m por delante.
    const bowD = depthAt(nx + fx * 3.2, nz + fz * 3.2);
    if (bowD < 1.0 && p.speed > 0) {
      p.speed = -Math.min(1.2, p.speed * 0.3);
      if (this.attract) p.heading += 0.6;
      else this.hud?.setHint(tx('¡Cuidado, poca agua!', 'Careful, shallow water!'));
      return;
    }
    p.x = clamp(nx, MAP.x0 + 25, MAP.x1 - 25);
    p.z = clamp(nz, MAP.z0 + 25, MAP.z1 - 25);
    // Marcha atrás (tras un golpe) se frena sola; fondeado, la manda el ralentí.
    if (p.speed < 0 && this.mode !== 'anchor') p.speed = Math.min(0, p.speed + 1.5 * dt);
    if (!this.attract) this.collide(dt);
  }

  private bumpCd = 0;
  private bumps = 0;

  /**
   * Los barcos no se atraviesan: si te acercas demasiado a un rival, los cascos se empujan. Si vas
   * rápido es un choque: golpe, vibración, el rival se lleva un empujón y baja tu reputación (en el
   * puerto todo se sabe).
   */
  private collide(dt: number) {
    this.bumpCd = Math.max(0, this.bumpCd - dt);
    const p = this.pose;
    const R = 7.5; // suma de los dos «radios» de casco
    for (const r of this.rivals) {
      const dx = p.x - r.x;
      const dz = p.z - r.z;
      const d = Math.hypot(dx, dz);
      if (d >= R || d < 1e-3) continue;
      const nx = dx / d;
      const nz = dz / d;
      // Velocidad con la que se cierra la distancia (la tuya hacia él más la suya hacia ti).
      const vx = Math.sin(p.heading) * p.speed - Math.sin(r.heading) * r.speed;
      const vz = Math.cos(p.heading) * p.speed - Math.cos(r.heading) * r.speed;
      const closing = -(vx * nx + vz * nz);
      // Separar: cada uno la mitad (fondeado, el rival casi no se mueve).
      const push = R - d;
      const share = r.state === 'anchor' ? 0.85 : 0.5;
      p.x += nx * push * share;
      p.z += nz * push * share;
      r.x -= nx * push * (1 - share);
      r.z -= nz * push * (1 - share);
      if (closing > 0.4) {
        p.speed = -Math.min(2.5, closing * 0.4);
        p.roll += clamp(closing * 0.04, 0, 0.25) * (Math.random() < 0.5 ? -1 : 1);
        this.waveKick = Math.max(this.waveKick, clamp(closing / 8, 0.2, 1));
      }
      // Solo cuenta como culpa tuya si eres tú quien va hacia él.
      const mine = -(Math.sin(p.heading) * p.speed * nx + Math.cos(p.heading) * p.speed * nz);
      if (closing > 1.6 && mine > 1.2 && this.bumpCd <= 0) this.crash(r, closing);
    }
  }

  private crash(r: Rival, v: number) {
    this.bumpCd = 3;
    this.bumps++;
    const k = clamp(v / 10, 0.3, 1);
    this.kit?.audio.bump(k);
    this.kit?.vibrate([90, 40, 160]);
    // El rival se aparta del susto (y se apunta el agravio).
    r.speed = 0;
    if (r.state === 'anchor') r.stay = Math.max(r.stay, 20);
    const loss = Math.round(2 + 6 * k);
    const name = tx(`¡${r.name} te está mentando a toda la familia por la radio!`, `${r.name} is cursing your whole family over the radio!`);
    const line = this.bumps >= 3 ? tx('Tercer choque. Ya te llaman «el Torpedo» en el bar del puerto.', 'Third crash. They call you "the Torpedo" at the harbour bar now.') : this.bumps === 1 ? name : quip('crash');
    // El Capitán, cuando el rótulo ya se ha ido.
    setTimeout(() => this.extras?.sayIt(`<b>¡PUM!</b> ${line} <em>−${loss} ${tx('reputación', 'reputation')}</em>`, { secs: 4.5 }), 1900);
    this.quipCd = 10;
    this.streak = 0;
    // Rótulo, sacudida y, al rato, el rival por la radio (muy ofendido).
    this.fx?.bannerIt(this.bumps >= 3 ? tx('¡TORPEDO!', 'TORPEDO!') : tx('¡PUM!', 'BONK!'), { sub: tx(`Choque con ${r.name} · −${loss} reputación`, `Crashed into ${r.name} · −${loss} reputation`), tone: 'red', secs: 2.2 });
    this.fx?.shake(0.5 + 0.5 * k);
    this.bs.bump(k, (this.pose.x + r.x) / 2, (this.pose.z + r.z) / 2);
    this.radio('crash', r, 2400);
    this.kit?.reputation(-loss, tx(`choque con ${r.name}`, `crash with ${r.name}`));
  }

  /** Lo que hay debajo del barco ahora mismo (para la sonda y para pescar). */
  private schoolAt(x: number, z: number): { infl: number; nearest: SquidSchool | null } {
    let infl = 0;
    let nearest: SquidSchool | null = null;
    let nd = Infinity;
    for (const s of this.schools) {
      const d = Math.hypot(s.x - x, s.z - z);
      infl += s.strength * Math.exp(-((d / s.r) ** 2));
      if (d < nd) {
        nd = d;
        nearest = s;
      }
    }
    return { infl, nearest };
  }

  private hudStep(dt: number) {
    const h = this.hud!;
    const p = this.pose;
    h.tick(dt);
    this.haloStep(dt);
    h.setCooler(this.cooler, this.coolerCap());
    h.setWarp({ why: this.warpBlock(), room: warpRoom(this.clockMin), active: this.warpTo !== null });
    const depth = depthAt(p.x, p.z);
    const bottom = bottomAt(p.x, p.z);
    // Temperatura del agua: la de las condiciones del día (depende del mes); se calcula una vez por salida.
    if (this.waterC === null) this.waterC = computeConditions(new Date()).waterTempC;
    h.readouts(depth, Math.abs(p.speed) * KN, BOTTOM_NAME[bottom](), bottom, this.waterC);
    // Un ping más a menudo cuanto más rápido vas (la sonda "corre" con el barco).
    this.pingT -= dt;
    if (this.pingT <= 0) {
      this.pingT = this.mode === 'anchor' ? 0.25 : clamp(0.9 / (Math.abs(p.speed) + 1.5), 0.08, 0.4);
      const sc = this.schoolAt(p.x, p.z);
      const thr = this.sonarThr();
      const on = sc.infl > thr;
      // Ping (sonido y vibración corta) al entrar en calamar.
      if (on && !this.sonarOn && this.mode === 'sail') {
        this.kit?.audio.tap();
        this.kit?.vibrate(12);
        h.sonarAlert(sc.infl > 0.9 ? tx('¡BANCAZO!', 'BIG SCHOOL!') : tx('¡BANCO!', 'SCHOOL!'));
      }
      this.sonarOn = on;
      if (on && sc.nearest) {
        const i = this.schools.indexOf(sc.nearest);
        if (!this.seen.has(i)) {
          this.seen.add(i);
          this.paintHeat();
        }
      }
      const fish = bottom === 'posidonia' ? 0.6 : bottom === 'roca' ? 0.5 : 0.15;
      const jig = this.session && this.session.phase !== 'idle' ? Math.max(0, this.session.jig.y) : null;
      h.sonar.push({
        depth,
        bottom,
        fish,
        squid: on && sc.nearest ? { level: sc.nearest.level, strength: Math.min(1, sc.infl) } : null,
        jig,
      });
      h.sonar.draw();
    }
    this.mapT -= dt;
    if (this.mapT <= 0) {
      this.mapT = 0.15;
      h.drawMap(p.x, p.z, p.heading, this.catches, {
        rivals: this.rivals,
        nets: this.nets,
        pots: this.pots.map((q, i) => ({ x: q.x, z: q.z, done: this.potDone.has(i) })),
        port: portSpot(),
        friends: this.mp?.mapFriends(),
      });
    }
    if (this.busy) h.setHint(null);
    else if (this.mode === 'sail') {
      const slow = Math.abs(p.speed) < 0.6;
      const okDepth = depth >= 3;
      h.setAnchorable(slow && okDepth && !this.stuck, !okDepth ? tx('Muy poco fondo para fondear', 'Too shallow to anchor') : this.stuck ? tx('Con la hélice enredada, no', 'Not with a fouled propeller') : tx('Frena del todo para fondear (suelta el timón)', 'Stop completely to anchor (let go of the helm)'));
      // El curry se hace pegado a costa y despacio.
      const sd = seaDist(p.x, p.z);
      h.setCurryable(Math.abs(p.speed) < 3 && depth >= 2.5 && sd < 140);
      const sc = this.schoolAt(p.x, p.z);
      if (this.stuck) h.setHint(null);
      else if (this.snag) h.setHint(tx(`Vuelve a la red a soltar la potera (${Math.ceil(this.snag.t)} s)`, `Go back to the net to free the jig (${Math.ceil(this.snag.t)} s)`));
      else if (sc.infl > this.sonarThr()) h.setHint(slow ? tx('Calamar en la sonda: fondea aquí', 'Squid on the sonar: anchor here') : tx('¡Calamar en la sonda! Suelta el timón para parar', 'Squid on the sonar! Let go of the helm to stop'));
      else if (slow && !okDepth) h.setHint(tx('Muy poco fondo para fondear', 'Too shallow to anchor'));
      else if (Math.abs(p.speed) > 0.3 || !slow) h.setHint(null);
      else h.setHint(tx('Busca los halos dorados del agua y confirma con la sonda', 'Find the golden halos on the water and check the sonar'));
    } else if (this.mode === 'curry') {
      const sd = seaDist(p.x, p.z);
      if (this.curry.phase === 'trolling' || this.curry.phase === 'paying')
        h.setHint(
          sd > 110
            ? tx('Muy lejos de la costa: acércate (curry pegado a costa)', 'Too far from the shore: get closer')
            : depth < 2.5
              ? tx('¡Poco fondo! Abre un poco', 'Shallow! Steer out a bit')
              : CURRY_KN[this.curryKn] > 3.2
                ? tx('Vas rápido: el calamar no sigue el pajarito', 'Too fast: squid will not follow the lure')
                : null,
        );
      else h.setHint(null);
    }
  }

  // ---------------------------------------------------------------- pesca

  private dropAnchor() {
    if (this.mode !== 'sail') return;
    const p = this.pose;
    this.mode = 'anchor';
    p.speed = 0;
    // Se pesca por estribor: el perfil del fondo se mide en esa dirección.
    const side = p.heading + Math.PI / 2;
    this.anchorAt = { x: p.x, z: p.z, side };
    const ax = p.x;
    const az = p.z;
    // El perfil sigue al barco (al moverse fondeado con el timón, el fondo de la vista cambia; también si gira).
    const at = this.anchorAt;
    const depth = (x: number) => Math.max(1.2, depthAt(at.x + Math.sin(at.side) * x, at.z + Math.cos(at.side) * x));
    const bottom = (x: number): BottomType => bottomAt(at.x + Math.sin(at.side) * x, at.z + Math.cos(at.side) * x);
    const spot: Spot = {
      id: 'barco-proto',
      name: tx('Barco', 'Boat'),
      kind: 'barco',
      facing: ((side * 180) / Math.PI + 360) % 360,
      exposure: 0.5,
      maxCast: 22,
      tipX: 0.6,
      tipH: 2.8,
      depth,
      bottom,
      lights: [],
      hotspots: [],
      mixed: true,
      description: '',
    };
    // La hora de la salida: al caer la tarde y de noche pica más (la hora buena).
    const t = new Date();
    t.setHours(Math.floor(this.clockMin / 60), Math.floor(this.clockMin % 60), 0, 0);
    const cond = computeConditions(t);
    this.night = cond.night > 0.5;
    const s = new FishingSession(spot, defaultTackle(), cond, this.rng);
    // Cuantos más calamares haya bajo el barco (según la sonda), más picadas.
    let infl = Math.min(INFL_MAX, this.schoolAt(ax, az).infl);
    if (occupied(this.rivals, ax, az)) infl *= 0.6;
    s.spotBonus = (0.35 + 1.4 * infl) * this.biteMul();
    // Mismo modo que en costa (Arcade o Lobo de Mar). El calamar «regalado» de Arcade, solo si hay calamar debajo.
    const arcade = this.kit ? this.kit.arcade : true;
    s.arcade = arcade;
    s.arcadeSpawn = infl > 0.3;
    s.assist = arcade ? 1 : 0.35;
    s.bossChance = 0;
    // Montaje de barco: 3 jibioneras y un plomo al final. Pegado al fondo, a veces entra sepia o pulpo.
    s.rigJigs = 3;
    s.sinkMul = 2.6;
    s.benthic = 0.12;
    this.seedLoot(s);
    this.nudgeHeld = false;
    this.slideV = 0;
    this.nudgeRun = 0;
    // Ceremonia del ancla: cadena, chapuzón y un par de vibraciones.
    this.kit?.audio.creak();
    setTimeout(() => this.kit?.audio.splash(), 350);
    this.kit?.vibrate([30, 60, 30]);
    this.fx?.anchorDrop();
    setTimeout(() => this.bs.splash(p.x, p.z, 1.2), 700);
    this.session = s;
    this.casts = 0;
    this.bites = 0;
    this.inflT = 0;
    this.lastInfl = infl;
    this.quietT = 0;
    this.emptyWarned = false;
    const h = this.hud!;
    h.setMode('anchor');
    h.setHint(null);
    this.useKit();
    // Si la sonda no marcaba nada, se dice ya (después de la ceremonia del ancla).
    if (infl < 0.12) {
      this.emptyWarned = true;
      setTimeout(() => this.mode === 'anchor' && h.toast(tx('Capitán: la sonda no marca calamar aquí. Lanza lejos, muévete con el timón o busca otro halo', 'Captain: the sonar shows no squid here. Cast far, move with the helm or try another halo'), 4.5), 1400);
    } else setTimeout(() => this.mode === 'anchor' && this.session?.phase === 'idle' && h.toast(tx('Baja el montaje (3 jibioneras y plomo) o lanza con la caña', 'Drop the rig (3 jigs and a sinker) or cast with the rod'), 2.6), 1400);
  }

  /** Piezas del fondo ya sacadas en esta salida (no vuelven a salir). */
  private lootTaken = new Set<string>();

  /**
   * Siembra lo que hay en el fondo bajo el barco (basura, objetos raros, algún cofre). Sale del sitio
   * (casillas de 25 m) y del día: moverse un metro no cambia nada (no se pueden «farmear» cofres) y lo ya
   * sacado no vuelve a aparecer en la misma salida.
   */
  private seedLoot(s: FishingSession) {
    const at = this.anchorAt;
    const cx = Math.floor(at.x / 25);
    const cz = Math.floor(at.z / 25);
    const day = Math.floor(Date.now() / 86400000);
    const cell = `${cx},${cz}`;
    const seed = (Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ Math.imul(day, 83492791)) >>> 0;
    s.loot = seedLoot(new Rng(seed), s.spot.maxCast, cell).filter((it) => !this.lootTaken.has(it.key));
  }

  private liftAnchor() {
    if (this.mode !== 'anchor') return;
    this.session?.reset();
    this.session = null;
    this.mode = 'sail';
    this.nudgeHeld = false;
    this.slideV = 0;
    this.nudgeRun = 0;
    this.releaseKit();
    this.hud?.setMode('sail');
  }

  /** Muestra el carrete y la pelea de la costa encima del barco. */
  private useKit() {
    const k = this.kit;
    if (!k) return;
    const hudEl = document.getElementById('hud');
    if (hudEl) {
      this.hudWasHidden = hudEl.classList.contains('hidden');
      hudEl.classList.remove('hidden');
    }
    document.body.classList.add('boat-kit');
    k.reel.stop();
    k.reel.invalidate();
  }

  private releaseKit() {
    const k = this.kit;
    if (!k || !document.body.classList.contains('boat-kit')) return;
    k.reel.stop();
    k.reel.fightMode = false;
    k.reel.slipping = false;
    k.reel.dragLocked = false;
    k.reel.invalidate();
    k.fightHud.update(0, null, this.fhCtx);
    k.strikeHint(null);
    document.body.classList.remove('boat-kit', 'fighting', 'boss-fight');
    if (this.hudWasHidden) document.getElementById('hud')?.classList.add('hidden');
  }

  /** Lance con caña desde el barco: una sola jibionera, como en costa, hacia el costado. */
  private throwCast(power: number) {
    const s = this.session;
    if (!s || s.phase !== 'idle') return;
    s.rigJigs = 1;
    s.sinkMul = 1;
    s.benthic = 0.05;
    if (s.doCast(power)) {
      this.casts++;
      this.kit?.audio.cast?.();
    }
  }

  /** Calamar alrededor de la jibionera (según dónde ha caído): manda en las picadas. */
  private jigInfl(): number {
    const s = this.session;
    const a = this.anchorAt;
    if (!s) return 0;
    const x = Math.max(0, s.jig.x);
    // El calamar del banco ronda también el barco (y su luz): cuenta lo que hay debajo y donde cae el jig.
    const here = this.schoolAt(a.x, a.z).infl;
    const there = this.schoolAt(a.x + Math.sin(a.side) * x, a.z + Math.cos(a.side) * x).infl;
    return Math.min(INFL_MAX, Math.max(here * 0.85, there));
  }

  // ----- moverse pescando (ralentí con el ancla a la pendura)

  /** Por qué no se puede mover ahora (o null si se puede). */
  private nudgeBlock(dir: number, toward = this.pose.heading): string | null {
    const s = this.session;
    if (!s) return '';
    if (s.phase === 'fight' || s.phase === 'landing' || s.phase === 'result' || s.grabbed) return tx('Ahora no: ¡tienes un calamar!', 'Not now: you have a squid on!');
    if (s.snag) return tx('Primero suelta el enganche', 'Free the snag first');
    if (s.phase === 'casting') return '';
    if (dir === 0) return null;
    const p = this.pose;
    const f = dir >= 0 ? 4 : -3.5;
    if (depthAt(p.x + Math.sin(toward) * f, p.z + Math.cos(toward) * f) < NUDGE_MIN_DEPTH) return tx('Muy poco fondo por ahí', 'Too shallow that way');
    return null;
  }

  /**
   * Moverse pescando con el propio timón del barco (el mismo mando que al navegar): motor al ralentí y el
   * ancla a la pendura. Al soltar, para y se vuelve a fondear solo (ver afterNudge).
   */
  private nudgeStep(dt: number) {
    const p = this.pose;
    const h = this.hud;
    this.nudgeWarnT = Math.max(0, this.nudgeWarnT - dt);
    const key = h?.keyStick();
    let sx = key ? key.x : (h?.stick.x ?? 0);
    let sy = key ? key.y : (h?.stick.y ?? 0);
    if (this.busy) sx = sy = 0;
    let r = idleSteer(p.heading, p.speed, sx, sy, dt);
    if (r.dir !== 0) {
      const why = this.nudgeBlock(r.dir);
      if (why !== null) {
        if (why && this.nudgeWarnT <= 0) {
          this.nudgeWarnT = 2.5;
          h?.toast(why, 1.8);
        }
        r = idleSteer(p.heading, p.speed, 0, 0, dt);
      } else if (!this.nudgeSaid) {
        this.nudgeSaid = true;
        h?.toast(tx('Motor al ralentí y ancla a la pendura: al soltar el timón se vuelve a fondear solo', 'Engine idling, anchor aweigh: let go of the helm and it anchors again'), 3);
      }
    }
    const turn = r.heading - p.heading;
    p.heading = r.heading;
    p.speed = r.speed;
    p.roll = p.roll + (clamp(-turn / Math.max(1e-3, dt) / 1.2, -1, 1) * 0.04 - p.roll) * Math.min(1, dt * 3);
    this.nudgeHeld = r.dir !== 0 || Math.abs(p.speed) > 0.05;
  }

  /**
   * Flechas de la ventana de pesca: mientras se mantiene una, el barco se arrima de costado (al ralentí, con la
   * hélice de proa) hacia lo que se ve a la derecha de la ventana, o se aparta hacia la izquierda. Misma
   * mecánica que con el timón: el ancla a la pendura, al soltar se vuelve a fondear y moverse mucho espanta.
   */
  private slideStep(dt: number) {
    const h = this.hud;
    let dir: -1 | 0 | 1 = h && !this.busy && !this.stuck && !this.mp?.aboard() ? h.slideDir : 0;
    if (dir !== 0) {
      const why = this.nudgeBlock(dir, this.anchorAt.side);
      if (why !== null) {
        if (why && this.nudgeWarnT <= 0) {
          this.nudgeWarnT = 2.5;
          h?.toast(why, 1.8);
        }
        dir = 0;
      } else if (!this.nudgeSaid) {
        this.nudgeSaid = true;
        h?.toast(tx('Motor al ralentí y ancla a la pendura: al soltar la flecha se vuelve a fondear solo', 'Engine idling, anchor aweigh: let go of the arrow and it anchors again'), 3);
      }
    }
    this.slideV = nudgeSpeed(this.slideV, dir, dt);
    if (Math.abs(this.slideV) < 1e-3 && dir === 0) this.slideV = 0;
    if (this.slideV !== 0) this.nudgeHeld = true;
  }

  /** Mueve el barco de costado; lo que se ve en la ventana se queda en su sitio del mar (se acerca o se aleja). */
  private slideMove(dt: number) {
    const d = this.slideV * dt;
    const w = viewToWorld(this.anchorAt.side, d);
    this.pose.x += w.dx;
    this.pose.z += w.dz;
    const s = this.session;
    if (!s) return;
    for (const q of s.pop.squids) {
      if (q.state === 'hooked') continue;
      q.x -= d;
      q.homeX -= d;
    }
  }

  /** Tras moverse: el ancla y el perfil siguen al barco, el aparejo se arrastra y, al parar, se fondea otra vez. */
  private afterNudge(moved: number, speed: number) {
    const p = this.pose;
    this.anchorAt.x = p.x;
    this.anchorAt.z = p.z;
    // Se sigue pescando por estribor aunque el barco gire.
    this.anchorAt.side = p.heading + Math.PI / 2;
    const s = this.session;
    if (moved > 1e-4 && Math.abs(speed) > 0.01) {
      this.nudgeRun += moved;
      if (s && s.phase === 'fishing' && !s.grabbed && !s.snag) {
        const j = dragJig(s.jig, { tipX: s.tip.x, depth: s.spot.depth(s.jig.x), rod: s.rigJigs === 1 }, moved);
        s.jig.x = j.x;
        s.jig.y = j.y;
      }
      this.inflT = Math.min(this.inflT, 0.2);
    } else if (speed === 0 && this.nudgeRun > 0.8) {
      // Parado: el ancla vuelve a agarrar.
      const m = this.nudgeRun;
      this.nudgeRun = 0;
      if (s && !s.fight) this.seedLoot(s);
      this.kit?.audio.creak();
      this.kit?.vibrate(18);
      this.hud?.toast(tx(`Fondeado otra vez (${m.toFixed(0)} m más allá)`, `Anchored again (${m.toFixed(0)} m further)`), 1.8);
    }
  }

  private cast() {
    const s = this.session;
    if (!s || s.phase !== 'idle') return;
    s.rigJigs = 3;
    s.sinkMul = 2.6;
    s.benthic = 0.12;
    if (s.dropRig()) {
      this.casts++;
      this.kit?.audio.splash();
    }
  }

  private doJerk(strength: number) {
    const s = this.session;
    if (!s || s.phase !== 'fishing') return;
    s.jerk(strength);
    this.kit?.audio.jerk();
  }

  // ---------------------------------------------------------------- curry

  private startCurry() {
    if (this.mode !== 'sail' || !this.hud) return;
    if (this.snag) return this.hud.toast(tx('Antes recupera la potera enganchada en la red', 'First free the jig snagged in the net'), 2.4);
    this.mode = 'curry';
    this.curryKn = 2;
    this.curry.arcade = this.kit ? this.kit.arcade : true;
    this.curry.start();
    this.hud.setMode('curry');
    this.hud.toast(tx('Al curry: largando 15 brazas de hilo...', 'Trolling: paying out 15 fathoms of line...'), 2.4);
  }

  private stopCurry() {
    if (this.mode !== 'curry') return;
    this.curry.stop();
    this.mode = 'sail';
    this.hud?.setMode('sail');
  }

  /** Picadas por segundo donde va el pajarito: bancos de calamar y cercanía a la costa. */
  private curryBiteRate(): number {
    const p = this.pose;
    const back = this.curry.L * 0.95;
    const lx = p.x - Math.sin(p.heading) * back;
    const lz = p.z - Math.cos(p.heading) * back;
    const sc = this.schoolAt(lx, lz);
    const sd = seaDist(lx, lz);
    const d = depthAt(lx, lz);
    // Pegado a costa: lo mejor entre 10 y 70 m de la orilla, y con 3 a 18 m de fondo.
    const coast = smooth(4, 14, sd) * (1 - smooth(70, 140, sd)) * smooth(2, 4, d) * (1 - smooth(18, 28, d));
    return (0.02 + 0.07 * Math.min(1.6, sc.infl)) * coast * this.biteMul();
  }

  private curryStep(dt: number) {
    const c = this.curry;
    const h = this.hud;
    if (!h) return;
    const hand = h.handInput();
    c.handOn = hand.on;
    c.hand = hand.speed;
    const L0 = c.L;
    const ev = c.update(dt, { boatSpeed: Math.max(0, this.pose.speed), biteRate: this.curryBiteRate() });
    for (const e of ev) this.onCurryEvent(e);
    // Con fondo, la potera puede engancharse en un trasmallo calado más afuera.
    if (c.phase === 'trolling' && this.netGrace <= 0) {
      const p = this.pose;
      const back = c.L * 0.95;
      const lx = p.x - Math.sin(p.heading) * back;
      const lz = p.z - Math.cos(p.heading) * back;
      if (lureHit(this.nets, lx, lz)) return this.lureSnagged(lx, lz);
    }
    const lineV = (L0 - c.L) / Math.max(1e-3, dt);
    // Chicharra de los dedos: un clic por cada palmo de hilo que corre al refilar.
    if (c.phase === 'fight' && lineV < -0.2 && this.kit) {
      this.letClicks += (-lineV * dt) / 0.2;
      if (this.letClicks >= 1) {
        this.letClicks = 0;
        this.kit.audio.dragClick();
      }
    }
    const t = c.tune;
    h.curryView({
      phase: c.phase,
      T: c.T,
      good: t.good,
      sweet: t.sweet,
      cue: c.cue,
      L: c.phase === 'fight' ? c.L : c.L,
      lineV,
      redK: c.redK,
      slackK: c.slackK,
      knots: CURRY_KN[this.curryKn],
      dt,
    });
    h.fishView.drawCurry(c, this.curryProf, dt, this.night);
    // Vibración suave mientras va en rojo.
    if (c.phase === 'fight' && c.T > t.good[1] && this.kit) {
      this.redPulse -= dt;
      if (this.redPulse <= 0) {
        this.redPulse = 0.3;
        this.kit.vibrate(30);
      }
    }
  }

  private redPulse = 0;

  private onCurryEvent(e: CurryEvent) {
    const h = this.hud!;
    const k = this.kit;
    const T = (es: string, en: string, secs?: number) => h.toast(tx(es, en), secs);
    switch (e.type) {
      case 'paid':
        return T('Pajarito a 15 brazas. A curricar pegado a costa', 'Lure 15 fathoms back. Troll along the shore', 2.2);
      case 'bite':
        k?.audio.bite();
        k?.flashBite();
        k?.vibrate([60, 40, 90]);
        return T('¡Pica! Hilo en la mano: recoge y refila si tira', 'Bite! Line in hand: pull, and let it run if it pulls', 2.4);
      case 'warn':
        k?.audio.warnJet();
        return;
      case 'run':
        return;
      case 'tired':
        k?.audio.warnCome();
        return T('¡Cansado! Recoge sin parar', 'Tired! Keep pulling', 1.6);
      case 'tear':
        k?.audio.lost();
        k?.vibrate([80, 40, 80]);
        this.boo('tear');
        return T('¡Se ha rajado! Demasiada tensión: hay que refilar', 'Torn off! Too much tension: let line run', 2.6);
      case 'unhooked':
        k?.audio.lost();
        this.boo('miss');
        return T('Se ha soltado: el hilo quedó flojo', 'It came off: the line went slack', 2.4);
      case 'surface':
        k?.audio.hook();
        return T('¡Arriba! Usa el salabre', 'At the surface! Use the net', 2.2);
      case 'landFail':
        k?.audio.lost();
        return T('Se ha escapado del salabre', 'It escaped the net', 2);
      case 'landed': {
        k?.audio.landed();
        this.catches.push({ x: this.pose.x, z: this.pose.z });
        const pts = Math.round(e.weightG / 10);
        this.points += pts;
        this.cheer(e.weightG, 1, pts);
        if (k) {
          T(`+${pts} ${tx('puntos', 'points')} · ${tx('total', 'total')} ${this.points}`, `+${pts} points · total ${this.points}`, 2.2);
          const cat: Catch = { species: 'loligo', weightG: e.weightG, mantleCm: e.mantleCm, x: this.curry.L, depth: 0, time: new Date(), method: 'curry', clean: true, quality: 2 };
          this.onBoatCatch(cat, 1);
          setTimeout(() => k.onCatch(cat, () => this.flushQuip()), 900);
          return;
        }
        h.showCatch({ species: SPECIES.loligo.common, weightG: e.weightG, mantleCm: e.mantleCm, depth: 0, count: 1, points: pts, total: this.points });
        return;
      }
    }
  }

  private fishStep(dt: number) {
    const s = this.session;
    const h = this.hud;
    if (!s || !h) return;
    const k = this.kit;
    if (k) {
      // El carrete de la costa: mantener recoge (y deslizar cambia la velocidad).
      const speed = k.reel.update(dt);
      s.setReel(speed);
      s.reelHeld = k.reel.active;
      s.reelSet = k.reel.setNorm;
      if (Math.abs(k.reel.turns - this.lastClickTurn) > 0.25) {
        this.lastClickTurn = k.reel.turns;
        k.audio.click();
      }
    } else {
      const reel = h.keyReel() ? 0.6 : h.reelHeld ? h.reel : 0;
      s.setReel(reel);
      s.reelHeld = h.keyReel() || h.reelHeld;
    }
    // Las picadas dependen del calamar que haya donde está la jibionera (lance o montaje).
    this.inflT -= dt;
    if (this.inflT <= 0) {
      this.inflT = 0.5;
      let infl = this.jigInfl();
      // Un rival fondeado en el mismo banco se lleva parte del calamar.
      if (occupied(this.rivals, this.anchorAt.x, this.anchorAt.z)) infl *= 0.6;
      s.spotBonus = (0.35 + 1.4 * infl) * this.biteMul();
      s.arcadeSpawn = infl > 0.3 || (this.lampT > 0 && this.lampPull.pulled.size > 0);
      // De noche, en un banco muy fuerte, puede subir el Kraken.
      s.bossChance = this.duskK() > 0.6 && infl > 1 ? 0.05 : 0;
      this.lastInfl = infl;
    }
    // Sin calamar: el Capitán avisa de que hay que moverse (y de dónde mirar).
    if (s.phase === 'fishing' && !s.grabbed) this.quietT += dt;
    if (!this.emptyWarned && this.quietT > 16 && this.lastInfl < 0.25) {
      this.emptyWarned = true;
      h.toast(tx('Capitán: aquí no hay calamar, grumete. Muévete con el timón o leva y prueba en otro halo', 'Captain: no squid here, deckhand. Move with the helm or lift anchor and try another halo'), 4.5);
    }
    // Subpasos fijos (y la cámara lenta de la red de seguridad de Arcade), como en costa.
    const ev: SimEvent[] = [];
    let left = dt * s.slowMo;
    while (left > 1e-6) {
      const st = Math.min(1 / 60, left);
      ev.push(...s.update(st));
      left -= st;
    }
    for (const e of ev) {
      k?.fightHud.onEvent(e);
      this.onEvent(e);
    }
    const crew = !!this.mp?.aboard();
    h.fishControls({
      phase: s.phase,
      snag: !!s.snag,
      spool: s.canFreeSpool,
      onLand: () => s.land('salabre'),
      onBreak: () => s.breakOff(),
      zone: k ? null : s.fightCue < 0 ? CUE_LETGO : s.fightCue > 0 ? CUE_REEL : null,
    });
    // Flechas de la ventana: sin pelea ni enganche y con el barco en tu mano; la de la derecha late si se ven
    // calamares más allá de lo que alcanza el aparejo.
    this.slideUiT -= dt;
    if (this.slideUiT <= 0) {
      this.slideUiT = 0.25;
      const show = !crew && !this.busy && !this.stuck && (s.phase === 'idle' || s.phase === 'fishing' || s.phase === 'casting') && !s.grabbed && !s.snag;
      const xs: number[] = [];
      if (show) for (const q of s.pop.squids) if (q.state !== 'hooked') xs.push(q.x);
      h.setSlideUi(show, show && squidAhead(xs, s.jig.x, Math.max(14, s.jig.x + 6)));
    }
    if (k) {
      // Chicharra del freno.
      this.dragClicks += (s.dragSlip * dt * s.slowMo) / 0.011;
      let n = 0;
      while (this.dragClicks >= 1 && n++ < 6) {
        this.dragClicks -= 1;
        k.audio.dragClick();
      }
      if (this.dragClicks > 6) this.dragClicks = 0;
      k.reel.slipping = s.phase === 'fight' && s.dragSlip > 0;
      k.reel.slip = s.phase === 'fight' ? s.dragSlip : 0;
      k.reel.dragLocked = s.phase === 'fight' || s.phase === 'landing';
      const f = s.fight;
      const v = s.phase === 'fight' ? s.fightView : null;
      const fighting = !!v && !!f && !f.trash;
      document.body.classList.toggle('fighting', fighting);
      document.body.classList.toggle('boss-fight', fighting && !!f?.boss);
      if (k.reel.fightMode && !v) k.reel.invalidate();
      k.reel.fightMode = !!v;
      const ctx = this.fhCtx;
      ctx.arcade = s.arcade;
      ctx.reelSet = k.reel.setNorm;
      ctx.pressing = k.reel.active;
      ctx.perfectWin = (s.arcade ? FIGHT_TUNE.arcade : FIGHT_TUNE.experto).perfectWin;
      k.fightHud.update(dt, v, ctx);
      const strikeK = s.grabT / s.perfectStrikeWin;
      k.strikeHint(
        s.phase === 'fishing' && s.grabbed
          ? s.arcade && strikeK < 1
            ? tx('¡Toca ya: clavada perfecta!', 'Tap now: perfect strike!')
            : tx('¡Toca para clavar!', 'Tap to strike!')
          : null,
        strikeK,
      );
    }
    h.fishView.draw(s, dt, this.night);
  }

  private onEvent(e: SimEvent) {
    const h = this.hud!;
    const T = (es: string, en: string, secs?: number) => h.toast(tx(es, en), secs);
    const k = this.kit;
    switch (e.type) {
      case 'bottom':
        k?.vibrate(15);
        return T('Toca fondo: despega un poco y da tirones', 'On the bottom: lift a little and jerk', 1.6);
      case 'bite':
        this.bites++;
        this.quietT = 0;
        k?.audio.bite();
        k?.flashBite();
        k?.vibrate(40);
        return T('¡Toque!', 'Bite!', 0.9);
      case 'hooked':
        k?.audio.hook();
        if (e.trash || e.relic) return T('Algo pesa... ¡y no se mueve!', 'Something heavy... and it is not moving!', 2);
        if (e.boss) {
          // El Kraken: rótulo morado, temblor fuerte y tinta por todas partes.
          this.fx?.bannerIt(tx('¡EL KRAKEN!', 'THE KRAKEN!'), { sub: quip('kraken'), tone: 'kraken', secs: 3.2 });
          this.fx?.confetti('kraken', 40);
          this.fx?.shake(1);
          k?.audio.fanfare(true);
          return;
        }
        if (e.species === 'octopus') return T('¡Un pulpo agarrado al fondo! Tira sin parar', 'An octopus clinging to the bottom! Keep pulling', 2.4);
        if (e.species === 'sepia') return T('¡Sepia! Pegada al fondo', 'Cuttlefish! Right off the bottom', 2.2);
        if (e.species === 'eledoneCirrhosa' || e.species === 'eledoneMoschata') return T('¡Pulpo de fango! Despégalo del fondo', 'A mud octopus! Lift it off the bottom', 2.2);
        if (e.species === 'sepiola') return T('¡Una sepiola! Diminuta y rarísima', 'A bobtail squid! Tiny and very rare', 2.2);
        if (e.species === 'todarodes' && (e.count ?? 1) < 2) return T('¡POTA! Sube de lo hondo y tira como un toro', 'FLYING SQUID! Up from the deep and pulling like a bull', 2.4);
        if (e.species === 'illex' && (e.count ?? 1) < 2) return T('¡Pota voladora! Rápida como un rayo', 'Flying squid! Quick as lightning', 2.2);
        if ((e.count ?? 1) >= 2) {
          const three = (e.count ?? 1) >= 3;
          this.fx?.bannerIt(three ? tx('¡TRIPLETE!', 'TRIPLE!') : tx('¡DOBLETE!', 'DOUBLE!'), {
            sub: three ? tx('¡Uno en cada jibionera!', 'One on every jig!') : tx('¡Dos calamares a la vez!', 'Two squid at once!'),
            tone: 'gold',
            secs: 2.6,
          });
          this.fx?.confetti('gold', three ? 64 : 36);
          this.fx?.shake(three ? 0.7 : 0.4);
          k?.audio.fanfare(three);
          // Algún rival lo ha visto (y le escuece).
          const r = this.rivals[Math.floor(Math.random() * this.rivals.length)];
          if (r && this.radioCd <= 0 && Math.random() < 0.6) this.radio('tease', r, 5200);
          return;
        }
        return T('¡Clavado! Mantén para recoger y suelta cuando estire', 'Hooked! Hold to reel, let go when it runs', 2);
      case 'extraHooked': {
        // En plena subida entra otro del banco en una jibionera libre.
        const three = e.count >= 3;
        k?.audio.hook();
        k?.vibrate([25, 40, 25]);
        this.fx?.bannerIt(three ? tx('¡TRIPLETE!', 'TRIPLE!') : tx('¡DOBLETE!', 'DOUBLE!'), {
          sub: three ? tx('¡Y otro más! Sube suave', 'And another! Reel gently') : tx('¡Otro clavado arriba! Sube suave', 'Another one up top! Reel gently'),
          tone: 'gold',
          small: true,
          secs: 2.4,
        });
        this.fx?.shake(three ? 0.5 : 0.3);
        return;
      }
      case 'extraLost':
        k?.audio.lost();
        k?.vibrate(30);
        if (e.main) return T(e.count >= 2 ? 'Se ha soltado el de abajo... ¡pero quedan otros dos!' : 'Se ha soltado el de abajo... ¡pero queda otro!', e.count >= 2 ? 'The bottom one came off... but two are still on!' : 'The bottom one came off... but one is still on!', 2.4);
        return T(e.count >= 2 ? 'Se ha soltado uno de arriba. Quedan dos' : 'Se ha soltado el de arriba. Sigue el tuyo', e.count >= 2 ? 'One of the top ones came off. Two left' : 'The top one came off. Yours is still on', 2.2);
      case 'missed':
        k?.audio.lost();
        this.boo('miss');
        return T('Ha soltado', 'Missed');
      case 'tooFast':
        return T('Demasiado rápido: no te sigue', 'Too fast: it will not follow');
      case 'tear':
        this.boo('tear');
        return T('¡Se ha rajado!', 'Torn off!');
      case 'unhooked':
        this.boo('miss');
        return T('Se ha soltado', 'Came unhooked');
      case 'lineBreak':
        this.boo('tear');
        this.fx?.shake(0.3);
        return T('¡Rotura!', 'Line break!');
      case 'surface':
        return T('¡Arriba! Usa el salabre', 'Surface! Use the net', 2.4);
      case 'landFail':
        return T('Se ha escapado del salabre', 'It escaped the net');
      case 'snag':
        return T('Enganchado en el fondo', 'Snagged on the bottom', 2);
      case 'snagBreak':
        return T('Jig perdido en el fondo', 'Jig lost on the bottom');
      case 'unsnag':
        return T('¡Liberado!', 'Free!');
      case 'weed':
        return T('Hierba en el jig', 'Weed on the jig');
      case 'retrieved':
        if (this.casts >= 2 && this.bites === 0 && this.session && this.session.spotBonus < 0.7) return T('Aquí no hay calamar. Busca manchas en la sonda', 'No squid here. Find marks on the sonar', 2.6);
        return;
      case 'landed': {
        k?.audio.landed();
        const c = e.catch;
        // Lo sacado del fondo (basura, objeto raro, cofre) ya no vuelve a salir en esta salida.
        if (this.session?.lastLootKey) {
          this.lootTaken.add(this.session.lastLootKey);
          this.session.lastLootKey = null;
        }
        const junk = !!(c.trash || c.relic);
        const name = c.relic ? RELICS[c.relic].name : c.trash ? TRASH[c.trash].name : SPECIES[c.species].common;
        if (!junk) this.catches.push({ x: this.anchorAt.x, z: this.anchorAt.z });
        const n = 1 + (c.extra?.length ?? 0);
        const total = c.weightG + (c.extra ?? []).reduce((a, b) => a + b, 0);
        // Puntos: un punto cada 10 g; el doblete vale doble y el triplete, triple.
        const pts = junk ? 0 : Math.round((total / 10) * n);
        this.points += pts;
        if (c.trash) this.pendingQuip = 'trash';
        else if (c.relic) {
          // Del fondo sale algo raro: rótulo (y fiesta si es un cofre).
          const chest = c.relic === 'cofre';
          this.fx?.bannerIt(chest ? tx('¡UN COFRE!', 'A CHEST!') : tx('¡RELIQUIA DEL FONDO!', 'SUNKEN RELIC!'), { sub: name, tone: 'gold', small: !chest, secs: 2.4 });
          if (chest) {
            this.fx?.confetti('gold', 40);
            this.fx?.shake(0.4);
            k?.audio.fanfare(false);
          }
        } else this.cheer(c.weightG, n, pts);
        if (k) {
          // Misma ficha que en costa (Soltar, Lonja, Cocina) y al cuaderno con su método.
          c.method = this.session && this.session.rigJigs > 1 ? 'fondo' : 'lance';
          this.onBoatCatch(c, n);
          if (pts) T(`+${pts} ${tx('puntos', 'points')}${n > 1 ? ` (×${n})` : ''} · ${tx('total', 'total')} ${this.points}`, `+${pts} points${n > 1 ? ` (×${n})` : ''} · total ${this.points}`, 2.2);
          setTimeout(
            () =>
              k.onCatch(c, () => {
                this.session?.finishCatch();
                this.flushQuip();
              }),
            900,
          );
          return;
        }
        h.showCatch({ species: name, weightG: total, mantleCm: junk || n > 1 ? 0 : c.mantleCm, depth: Math.max(0, c.depth), count: n, points: pts, total: this.points });
        return;
      }
    }
  }
}
