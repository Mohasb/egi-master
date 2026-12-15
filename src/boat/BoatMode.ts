import { BoatScene, type BoatPose, type CamMode } from './scene';
import { BoatHud } from './hud';
import { MAP, HARBOUR, coastZ, depthAt, bottomAt, makeSchools, attractRoute, type SquidSchool } from './coast';
import { FishingSession, type SimEvent } from '../sim/fishing';
import type { Spot, BottomType } from '../sim/spot';
import { computeConditions } from '../sim/conditions';
import { defaultTackle } from '../data/tackle';
import { SPECIES } from '../data/species';
import { TRASH } from '../data/economy';
import { Rng, clamp } from '../sim/rng';
import { tx } from '../i18n';

/** Zona del indicador del carrete en la pelea: soltar (en cero) o recoger. */
const CUE_LETGO = { lo: 0, hi: 0.05 };
const CUE_REEL = { lo: 0.3, hi: 1.4 };
const MAX_SPEED = 7; // m/s (unos 13.5 nudos)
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
  private mode: 'sail' | 'anchor' = 'sail';
  private schools: SquidSchool[];
  private route = attractRoute();
  private routeI = 0;
  private pingT = 0;
  private mapT = 0;
  private session: FishingSession | null = null;
  private anchorAt = { x: 0, z: 0, side: 0 };
  private catches: { x: number; z: number }[] = [];
  private rng = new Rng(Date.now() % 100000);
  private night = false;
  private casts = 0;
  private bites = 0;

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
    if (!opts.attract) this.makeHud();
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
      this.hud?.setVisible(false);
      this.placeOnRoute();
    } else {
      this.makeHud();
      this.hud!.setVisible(true);
      this.pose.speed = 0;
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
    h.onJerk = () => this.session?.jerk(0.7);
    h.onKeep = () => {
      this.session?.finishCatch();
      h.hideCard();
    };
    h.setMode('sail');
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
    const cam: CamMode = this.attract ? 'attract' : this.mode === 'anchor' ? 'anchor' : 'sail';
    this.bs.update(dt, this.pose, cam, this.snapCam);
    this.snapCam = false;
    this.bs.scene.render();
  }

  private step(dt: number) {
    const p = this.pose;
    if (this.attract) this.autopilot(dt);
    else if (this.mode === 'sail') this.drive(dt);
    else {
      p.speed *= Math.exp(-2 * dt);
      this.fishStep(dt);
    }
    this.integrate(dt);
    if (!this.attract && this.hud) this.hudStep(dt);
  }

  /** Joystick → rumbo deseado (norte arriba) y gas. */
  private drive(dt: number) {
    const p = this.pose;
    const h = this.hud!;
    const k = h.keyStick();
    const sx = k ? k.x : h.stick.x;
    const sy = k ? k.y : h.stick.y;
    const m = Math.min(1, Math.hypot(sx, sy));
    if (m > 0.05) {
      const want = Math.atan2(sx, sy);
      let diff = want - p.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      const rate = 1.3 * (0.35 + 0.65 * Math.min(1, Math.abs(p.speed) / 3));
      const turn = clamp(diff, -rate * dt, rate * dt);
      p.heading += turn;
      p.roll = p.roll + (clamp(-turn / dt / 1.3, -1, 1) * 0.08 - p.roll) * Math.min(1, dt * 3);
      // Si hay que girar mucho, se frena un poco (no se acelera de lado).
      const align = Math.max(0.15, Math.cos(diff));
      const target = MAX_SPEED * m * align;
      const a = target > p.speed ? 1.6 : 2.2;
      p.speed += clamp(target - p.speed, -a * dt, a * dt);
    } else {
      p.roll *= Math.exp(-3 * dt);
      p.speed *= Math.exp(-0.45 * dt); // inercia: se va parando solo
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
      const sc = this.schoolAt(p.x, p.z);
      if (sc.infl > 0.25) h.setHint(slow ? tx('Calamar en la sonda: fondea aquí', 'Squid on the sonar: anchor here') : tx('¡Calamar en la sonda! Para el barco', 'Squid on the sonar! Stop the boat'));
      else if (slow && !okDepth) h.setHint(tx('Muy poco fondo para fondear', 'Too shallow to anchor'));
      else if (Math.abs(p.speed) > 0.3 || !slow) h.setHint(null);
      else h.setHint(tx('Busca manchas de calamar en la sonda', 'Look for squid marks on the sonar'));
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
    const t = new Date();
    t.setHours(20, 15, 0, 0); // al caer la tarde: la hora buena
    const cond = computeConditions(t);
    this.night = cond.night > 0.5;
    const s = new FishingSession(spot, defaultTackle(), cond, this.rng);
    // Cuantos más calamares haya bajo el barco (según la sonda), más picadas.
    let infl = 0;
    for (const sc of this.schools) infl += sc.strength * Math.exp(-((Math.hypot(sc.x - ax, sc.z - az) / sc.r) ** 2));
    s.spotBonus = 0.35 + 1.4 * infl;
    s.arcade = infl > 0.35;
    s.assist = 1;
    s.bossChance = 0;
    this.session = s;
    this.casts = 0;
    this.bites = 0;
    const h = this.hud!;
    h.setMode('anchor');
    h.setHint(null);
    h.toast(tx('Fondeado. Lanza y deja bajar el jig', 'Anchored. Cast and let the jig sink'), 2.2);
  }

  private liftAnchor() {
    if (this.mode !== 'anchor') return;
    this.session?.reset();
    this.session = null;
    this.mode = 'sail';
    this.hud?.setMode('sail');
  }

  private cast() {
    const s = this.session;
    if (!s || s.phase !== 'idle') return;
    s.doCast(0.55);
    this.casts++;
  }

  private fishStep(dt: number) {
    const s = this.session;
    const h = this.hud;
    if (!s || !h) return;
    const reel = h.keyReel() ? 0.6 : h.reelHeld ? h.reel : 0;
    s.setReel(reel);
    // Pelea nueva: mantener recoge, soltar deja que el freno dé hilo solo.
    s.reelHeld = h.keyReel() || h.reelHeld;
    const ev = s.update(dt);
    for (const e of ev) this.onEvent(e);
    h.fishControls({
      phase: s.phase,
      snag: !!s.snag,
      onLand: () => s.land('salabre'),
      onBreak: () => s.breakOff(),
      // Qué pide el calamar: soltar (zona en cero) o recoger.
      zone: s.fightCue < 0 ? CUE_LETGO : s.fightCue > 0 ? CUE_REEL : null,
    });
    h.fishView.draw(s, dt, this.night);
  }

  private onEvent(e: SimEvent) {
    const h = this.hud!;
    const T = (es: string, en: string, secs?: number) => h.toast(tx(es, en), secs);
    switch (e.type) {
      case 'bottom':
        return T('Toca fondo: recoge y da tirones', 'On the bottom: reel and jerk', 1.4);
      case 'bite':
        this.bites++;
        return T('¡Toque!', 'Bite!', 0.9);
      case 'hooked':
        return e.trash ? T('Algo pesa...', 'Something heavy...') : T('¡Clavado! Mantén para recoger y suelta cuando estire', 'Hooked! Hold to reel, let go when it runs', 2);
      case 'missed':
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
        const c = e.catch;
        const name = c.trash ? TRASH[c.trash].name : SPECIES[c.species].common;
        if (!c.trash) this.catches.push({ x: this.anchorAt.x, z: this.anchorAt.z });
        h.showCatch({ species: name, weightG: c.weightG, mantleCm: c.trash ? 0 : c.mantleCm, depth: Math.max(0, c.depth) });
        return;
      }
    }
  }
}
