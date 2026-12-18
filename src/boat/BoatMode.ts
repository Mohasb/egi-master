import { BoatScene, type BoatPose, type CamMode } from './scene';
import { BoatHud } from './hud';
import { MAP, HARBOUR, coastZ, depthAt, bottomAt, seaDist, makeSchools, attractRoute, type SquidSchool } from './coast';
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
import { Rng, clamp, smoothstep as smooth } from '../sim/rng';
import { tx } from '../i18n';

/** Zona del indicador del carrete en la pelea: soltar (en cero) o recoger. */
const CUE_LETGO = { lo: 0, hi: 0.05 };
const CUE_REEL = { lo: 0.3, hi: 1.4 };
/** Velocidades del curry que se pueden elegir (nudos). */
const CURRY_KN = [1.6, 2.0, 2.3, 2.7, 3.1, 3.5];
const MAX_SPEED = 12; // m/s (unos 23 nudos: el mapa se cruza en algo más de un minuto)
const KN = 1.944;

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
    if ((e.target as HTMLElement).closest('.bm-back, .bm-card')) return;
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
  private casts = 0;
  private bites = 0;
  /** Puntos de la salida en barco (dobletes y tripletes valen más). */
  private points = 0;

  constructor(canvas: HTMLCanvasElement, opts: { attract: boolean; quality: 'alta' | 'baja' }) {
    this.canvas = canvas;
    this.quality = opts.quality;
    this.attract = opts.attract;
    this.bs = new BoatScene(canvas, opts.quality, opts.attract);
    this.schools = makeSchools(5);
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
    if (!opts.attract) this.makeHud();
  }

  /** Carrete, pelea y picada de la costa (ver kit.ts). Sin kit, se usan los controles propios. */
  setKit(kit: BoatKit | null) {
    this.kit = kit;
    this.hud?.setKit(!!kit);
    this.paintHeat();
  }

  /** Bancos ya vistos en la sonda (en Lobo de Mar solo se marcan esos en el mapa). */
  private seen = new Set<number>();

  /** Zonas de calamar en el mapa: en Arcade todas; en Lobo de Mar, las que ya has pasado con la sonda. */
  private paintHeat() {
    const h = this.hud;
    if (!h) return;
    const all = this.kit ? this.kit.arcade : true;
    h.setHeat(this.schools.map((sc, i) => ({ x: sc.x, z: sc.z, r: sc.r, k: all || this.seen.has(i) ? sc.strength / 1.6 : 0 })));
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
    this.ro.disconnect();
    this.io?.disconnect();
    this.hud?.dispose();
    this.hud = null;
    this.bs.dispose();
  }

  setAttract(on: boolean) {
    if (on === this.attract) return;
    this.attract = on;
    this.bs.setLight(on, this.quality);
    if (on) {
      this.liftAnchor();
      this.stopCurry();
      this.hud?.setVisible(false);
      this.placeOnRoute();
    } else {
      this.makeHud();
      this.hud!.setVisible(true);
      this.pose.speed = 0;
      // Cada salida empieza a media tarde.
      this.clockMin = 19 * 60;
    }
    this.snapCam = true;
  }

  // ---------------------------------------------------------------- interno

  private makeHud() {
    if (this.hud) return;
    const h = new BoatHud();
    this.hud = h;
    h.onBack = () => this.onExit?.();
    h.onAnchor = () => this.dropAnchor();
    h.onLift = () => this.liftAnchor();
    h.onCast = () => this.cast();
    h.onThrow = (pw) => this.throwCast(pw);
    h.onJerk = () => this.doJerk(0.7);
    h.onKeep = () => {
      this.session?.finishCatch();
      h.hideCard();
    };
    h.onCurry = () => this.startCurry();
    h.onCurryStop = () => this.stopCurry();
    h.onCurryLand = () => this.curry.land();
    h.onCurrySpeed = (d) => {
      this.curryKn = clamp(this.curryKn + d, 0, CURRY_KN.length - 1);
    };
    h.setKit(!!this.kit);
    h.setMode('sail');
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
    this.bs.update(dt, this.pose, cam, this.snapCam);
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
      this.clockMin = Math.min(23.5 * 60, this.clockMin + dt / 4);
      this.bs.setDusk(this.duskK());
      this.bs.setLamp(this.mode !== 'sail');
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
    if (this.attract) this.autopilot(dt);
    else if (this.mode === 'sail') this.drive(dt);
    else if (this.mode === 'curry') {
      this.drive(dt, CURRY_KN[this.curryKn] / KN);
      this.curryStep(dt);
    } else {
      p.speed *= Math.exp(-2 * dt);
      this.fishStep(dt);
    }
    this.integrate(dt);
    if (!this.attract && this.hud) this.hudStep(dt);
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
      const rate = 1.7 * (0.35 + 0.65 * Math.min(1, Math.abs(p.speed) / 3));
      const turn = clamp(diff, -rate * dt, rate * dt);
      p.heading += turn;
      p.roll = p.roll + (clamp(-turn / dt / 1.3, -1, 1) * 0.08 - p.roll) * Math.min(1, dt * 3);
      // Si hay que girar mucho, se frena un poco (no se acelera de lado).
      const align = Math.max(0.15, Math.cos(diff));
      const target = MAX_SPEED * m * align;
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
    if (p.speed < 0) p.speed = Math.min(0, p.speed + 1.5 * dt);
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
    const depth = depthAt(p.x, p.z);
    const bottom = bottomAt(p.x, p.z);
    h.readouts(depth, Math.abs(p.speed) * KN, BOTTOM_NAME[bottom]());
    // Un ping más a menudo cuanto más rápido vas (la sonda "corre" con el barco).
    this.pingT -= dt;
    if (this.pingT <= 0) {
      this.pingT = this.mode === 'anchor' ? 0.25 : clamp(0.9 / (Math.abs(p.speed) + 1.5), 0.08, 0.4);
      const sc = this.schoolAt(p.x, p.z);
      if (sc.infl > 0.25 && sc.nearest) {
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
        squid: sc.infl > 0.25 && sc.nearest ? { level: sc.nearest.level, strength: Math.min(1, sc.infl) } : null,
        jig,
      });
    }
    h.sonar.draw();
    this.mapT -= dt;
    if (this.mapT <= 0) {
      this.mapT = 0.15;
      h.drawMap(p.x, p.z, p.heading, this.catches);
    }
    if (this.mode === 'sail') {
      const slow = Math.abs(p.speed) < 0.6;
      const okDepth = depth >= 3;
      h.setAnchorable(slow && okDepth);
      // El curry se hace pegado a costa y despacio.
      const sd = seaDist(p.x, p.z);
      h.setCurryable(Math.abs(p.speed) < 3 && depth >= 2.5 && sd < 140);
      const sc = this.schoolAt(p.x, p.z);
      if (sc.infl > 0.25) h.setHint(slow ? tx('Calamar en la sonda: fondea aquí', 'Squid on the sonar: anchor here') : tx('¡Calamar en la sonda! Para el barco', 'Squid on the sonar! Stop the boat'));
      else if (slow && !okDepth) h.setHint(tx('Muy poco fondo para fondear', 'Too shallow to anchor'));
      else if (Math.abs(p.speed) > 0.3 || !slow) h.setHint(null);
      else h.setHint(tx('Ve a las zonas doradas del mapa (o donde vuelan las gaviotas) y mira la sonda; o pesca al curry pegado a costa', 'Head for the golden patches on the map (or where the gulls circle) and watch the sonar; or troll close to the shore'));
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
    const sx = Math.sin(side);
    const sz = Math.cos(side);
    const ax = p.x;
    const az = p.z;
    const depth = (x: number) => Math.max(1.2, depthAt(ax + sx * x, az + sz * x));
    const bottom = (x: number): BottomType => bottomAt(ax + sx * x, az + sz * x);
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
    let infl = 0;
    for (const sc of this.schools) infl += sc.strength * Math.exp(-((Math.hypot(sc.x - ax, sc.z - az) / sc.r) ** 2));
    s.spotBonus = 0.35 + 1.4 * infl;
    // Mismo modo que en costa (Arcade o Lobo de Mar). El calamar «regalado» de Arcade, solo si hay calamar debajo.
    const arcade = this.kit ? this.kit.arcade : true;
    s.arcade = arcade;
    s.arcadeSpawn = infl > 0.3;
    s.assist = arcade ? 1 : 0.35;
    s.bossChance = 0;
    // Montaje de barco: 3 jibioneras y un plomo al final.
    s.rigJigs = 3;
    s.sinkMul = 2.6;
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
    // Si la sonda no marcaba nada, se dice ya: no hace falta esperar para saberlo.
    if (infl < 0.12) {
      this.emptyWarned = true;
      h.toast(tx('Capitán: la sonda no marca calamar aquí. Prueba a lanzar lejos o busca las manchas doradas del mapa', 'Captain: the sonar shows no squid here. Try a long cast or look for the golden patches on the map'), 4.5);
    } else h.toast(tx('Fondeado. Baja el montaje (3 jibioneras y plomo) o lanza con la caña', 'Anchored. Drop the rig (3 jigs and a sinker) or cast with the rod'), 2.6);
  }

  private liftAnchor() {
    if (this.mode !== 'anchor') return;
    this.session?.reset();
    this.session = null;
    this.mode = 'sail';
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
    return Math.max(here * 0.85, there);
  }

  private cast() {
    const s = this.session;
    if (!s || s.phase !== 'idle') return;
    s.rigJigs = 3;
    s.sinkMul = 2.6;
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
    return (0.02 + 0.07 * Math.min(1.6, sc.infl)) * coast;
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
        return T('¡Se ha rajado! Demasiada tensión: hay que refilar', 'Torn off! Too much tension: let line run', 2.6);
      case 'unhooked':
        k?.audio.lost();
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
        if (k) {
          T(`+${pts} ${tx('puntos', 'points')} · ${tx('total', 'total')} ${this.points}`, `+${pts} points · total ${this.points}`, 2.2);
          const cat: Catch = { species: 'loligo', weightG: e.weightG, mantleCm: e.mantleCm, x: this.curry.L, depth: 0, time: new Date(), method: 'curry', clean: true, quality: 2 };
          setTimeout(() => k.onCatch(cat, () => {}), 900);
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
      const infl = this.jigInfl();
      s.spotBonus = 0.35 + 1.4 * infl;
      s.arcadeSpawn = infl > 0.3;
      this.lastInfl = infl;
    }
    // Sin calamar: el Capitán avisa de que hay que moverse (y de dónde mirar).
    if (s.phase === 'fishing' && !s.grabbed) this.quietT += dt;
    if (!this.emptyWarned && this.quietT > 16 && this.lastInfl < 0.25) {
      this.emptyWarned = true;
      h.toast(tx('Capitán: aquí no hay calamar, grumete. Leva ancla y busca las manchas doradas del mapa o la sonda', 'Captain: no squid here, deckhand. Lift anchor and look for the golden patches on the map or the sonar'), 4.5);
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
    h.fishControls({
      phase: s.phase,
      snag: !!s.snag,
      onLand: () => s.land('salabre'),
      onBreak: () => s.breakOff(),
      zone: k ? null : s.fightCue < 0 ? CUE_LETGO : s.fightCue > 0 ? CUE_REEL : null,
    });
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
        if (e.trash) return T('Algo pesa...', 'Something heavy...');
        if ((e.count ?? 1) >= 3) return T('¡¡TRIPLETE!! Uno en cada jibionera', 'TRIPLE! One on every jig', 2.4);
        if ((e.count ?? 1) === 2) return T('¡DOBLETE! Dos calamares a la vez', 'DOUBLE! Two squid at once', 2.4);
        return T('¡Clavado! Mantén para recoger y suelta cuando estire', 'Hooked! Hold to reel, let go when it runs', 2);
      case 'missed':
        k?.audio.lost();
        return T('Ha soltado', 'Missed');
      case 'tooFast':
        return T('Demasiado rápido: no te sigue', 'Too fast: it will not follow');
      case 'tear':
        return T('¡Se ha rajado!', 'Torn off!');
      case 'unhooked':
        return T('Se ha soltado', 'Came unhooked');
      case 'lineBreak':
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
        const name = c.trash ? TRASH[c.trash].name : SPECIES[c.species].common;
        if (!c.trash) this.catches.push({ x: this.anchorAt.x, z: this.anchorAt.z });
        const n = 1 + (c.extra?.length ?? 0);
        const total = c.weightG + (c.extra ?? []).reduce((a, b) => a + b, 0);
        // Puntos: un punto cada 10 g; el doblete vale doble y el triplete, triple.
        const pts = c.trash ? 0 : Math.round((total / 10) * n);
        this.points += pts;
        if (k) {
          // Misma ficha que en costa (Soltar, Lonja, Cocina) y al cuaderno con su método.
          c.method = this.session && this.session.rigJigs > 1 ? 'fondo' : 'lance';
          if (pts) T(`+${pts} ${tx('puntos', 'points')}${n > 1 ? ` (×${n})` : ''} · ${tx('total', 'total')} ${this.points}`, `+${pts} points${n > 1 ? ` (×${n})` : ''} · total ${this.points}`, 2.2);
          setTimeout(() => k.onCatch(c, () => this.session?.finishCatch()), 900);
          return;
        }
        h.showCatch({ species: name, weightG: total, mantleCm: c.trash || n > 1 ? 0 : c.mantleCm, depth: Math.max(0, c.depth), count: n, points: pts, total: this.points });
        return;
      }
    }
  }
}
