import { Vector3 } from '@babylonjs/core';
import { TIME_SCALE } from './config/game';
import { computeConditions, windName, type Conditions } from './sim/conditions';
import { FishingSession, type SimEvent } from './sim/fishing';
import { PORT_SPOT } from './sim/spot';
import { Rng, clamp } from './sim/rng';
import { Reputation, judgeCatch, LOST_JIG } from './sim/reputation';
import { getJig, LINES, LEADERS, type Tackle } from './data/tackle';
import { CLOTH_HEX, BASE_HEX } from './ui/egiArt';
import { SPECIES } from './data/species';
import { World } from './render/world';
import { Angler, type RigView } from './render/angler';
import { VisorView } from './render/visor';
import { Knowledge } from './sim/knowledge';
import { GameAudio } from './audio/audio';
import { MotionInput } from './input/motion';
import { ReelSlider, DragSlider, SwipeInput } from './input/touch';
import { Hud } from './ui/hud';
import { Tutorial } from './ui/tutorial';
import { Menu, showCatchCard, showTrashCard } from './ui/menu';
import { TRASH, catchReward, jigKey, ownedKeys, parseKey } from './data/economy';
import { brandName } from './data/tackle';
import { writeSave, type SaveData } from './save';

const LATERAL = 0.24; // desplazamiento lateral de la caña respecto al pescador

type NpcState = 'wait' | 'cast' | 'sink' | 'retrieve' | 'lift' | 'fight' | 'land' | 'show' | 'rest';

/** Vecino de pesquera: lanza, deja caer, recoge a tirones, a veces clava y saca un calamar, y a ratos se sienta. */
interface Npc {
  angler: Angler;
  side: string;
  state: NpcState;
  t: number; // tiempo en el estado actual
  dur: number; // duración prevista del estado
  dist: number; // distancia del lance
  aim: number; // desvío lateral (m por m de distancia)
  z: number; // distancia actual de la jibionera
  hookAt: number; // momento de la recogida en que pica (-1 = no pica en este lance)
  nextJerk: number;
  turns: number;
}

export class Game {
  readonly world: World;
  readonly session: FishingSession;
  private hud = new Hud();
  private player: Angler;
  private npcs: Npc[] = [];
  private visor: VisorView;
  private reel: ReelSlider;
  private drag: DragSlider;
  /** Lo que el pescador sabe del fondo de este sitio. */
  readonly knowledge: Knowledge;
  private lastClickTurn = 0;
  /** «Recoger todo»: recogida rápida automática hasta tener la jibionera en la puntera. */
  private reelAll = false;
  private dragClicks = 0;
  private warnedMixed = false;
  private lastDangerT = -99;
  private rep: Reputation;
  private tutorial: Tutorial;
  private menu: Menu;
  private gameTime: Date;
  private cond: Conditions;
  private condT = 0;
  private rng = new Rng(Date.now() & 0xffff);
  /** Animación de sacar la captura: cómo se saca y cuándo empezó cada parte. */
  private landMethod: 'pulso' | 'salabre' = 'pulso';
  private netStart = -1;
  private resultStart = -1;
  /** Segundos sin tocar nada con la jibionera recogida (para sentarse en la caja). */
  private idleT = 0;
  private paused = false;
  /** El jugador ya ha pulsado «Empezar» (antes, el puerto solo se ve de fondo). */
  private started = false;
  private calibrating: ((raw: number) => void) | null = null;

  constructor(
    private save: SaveData,
    private audio: GameAudio,
    private motion: MotionInput,
    useMotion: boolean,
  ) {
    const now = new Date();
    // Empezamos al caer la tarde: el mejor momento y el más bonito.
    this.gameTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 5);
    this.cond = computeConditions(this.gameTime);
    this.world = new World(this.hud.scene, PORT_SPOT, save.settings.quality);
    this.session = new FishingSession(PORT_SPOT, this.buildTackle(), this.cond, new Rng(now.getTime() & 0xffffff));
    this.rep = new Reputation(save.reputation);

    const scene = this.world.scene;
    this.player = new Angler(scene, this.world, new Vector3(0, 2.25, -0.6), save.look, 'jugador');
    this.player.starliteColor = save.tackle.starlite;
    const c0 = this.session.tackle.color;
    this.player.setJigColors(CLOTH_HEX[c0.cloth], BASE_HEX[c0.base]);
    const npc = (a: Angler, side: string, aim: number, state: NpcState, t: number): Npc => ({ angler: a, side, state, t, dur: 3, dist: 25, aim, z: 0, hookAt: -1, nextJerk: 0, turns: 0 });
    this.npcs = [
      npc(new Angler(scene, this.world, new Vector3(-6.5, 2.25, -0.8), { skin: '#c68a64', jacket: '#556b2f', pants: '#2b2b33', cap: '#1d3557', boots: '#222', vest: '#3d4a52' }, 'vecinoIzq'), 'de la izquierda', -0.12, 'sink', 0),
      npc(new Angler(scene, this.world, new Vector3(8, 2.25, -0.8), { skin: '#e0b08c', jacket: '#8d2f2f', pants: '#3c3c44', cap: '#f4d35e', boots: '#333', vest: '#7a6a4f' }, 'vecinoDer'), 'de la derecha', 0.1, 'rest', 0),
    ];
    this.npcs[0].z = this.npcs[0].dist = 26;
    this.npcs[0].dur = 6;
    this.npcs[1].dur = 14;
    this.npcs[1].angler.starliteColor = 'amarillo';
    this.npcs[0].angler.setJigColors(CLOTH_HEX.rosa, BASE_HEX.dorado);
    this.npcs[1].angler.setJigColors(CLOTH_HEX.oliva, BASE_HEX.plata);
    document.addEventListener('pointerdown', () => (this.idleT = 0), true);

    this.visor = new VisorView(this.hud.visorCanvas);
    this.reel = new ReelSlider(this.hud.reel, this.hud.reelKnob, this.hud.reelFill, this.hud.reelSpeed);
    this.drag = new DragSlider(this.hud.drag, this.hud.dragKnob, this.hud.dragFill, this.hud.dragVal, save.tackle.drag);
    this.drag.onChange = (kg) => {
      this.save.tackle.drag = kg;
      this.session.tackle = { ...this.session.tackle, drag: kg };
      this.audio.click();
    };
    this.drag.onCommit = () => writeSave(this.save);
    this.knowledge = new Knowledge(PORT_SPOT, save.knowledge[PORT_SPOT.id]);
    save.knowledge[PORT_SPOT.id] = this.knowledge.data;
    for (const m of this.knowledge.data.marks) this.session.marks.push(m);

    this.tutorial = new Tutorial(
      this.hud,
      save.tutorialDone,
      () => ({ motion: this.useMotion, secPerMeter: this.session.tackle.jig.secPerMeter }),
      () => {
        this.save.tutorialDone = true;
        writeSave(this.save);
      },
    );

    this.menu = new Menu({
      save,
      onChange: () => this.applySettings(),
      onRecalibrate: () => void this.runCalibration(),
      onRestartTutorial: () => this.tutorial.restart(),
      onSkipHour: () => {
        this.gameTime = new Date(this.gameTime.getTime() + 3600_000);
        this.refreshConditions();
        this.hud.toast(`Son las ${this.gameTime.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`);
      },
      canChangeTackle: () => this.session.phase === 'idle',
      onBuy: (j, price) => {
        this.hud.toast(`Compras ${brandName(j.brand)} ${j.model} por ${price} doblones`, 'good', 2200);
        writeSave(this.save);
      },
    });
    document.getElementById('coins')!.addEventListener('click', () => this.menu.open('tienda'));

    this.useMotion = useMotion;
    this.bindInputs();
    this.applySettings();
    this.hud.setReputation(this.rep.value, this.rep.title);
    this.hud.setCoins(this.save.doblones);
    this.refreshConditions();
  }

  /** Doblones: suma, guarda y avisa. */
  private earn(n: number, why: string) {
    if (n <= 0) return;
    this.save.doblones += n;
    this.hud.setCoins(this.save.doblones);
    this.hud.toast(`+${n} doblones · ${why}`, 'good', 2200);
    writeSave(this.save);
  }

  /** Se pierde la jibionera montada: una menos en la caja; si se acaban, se monta otra. */
  private loseJig() {
    const t = this.save.tackle;
    const k = jigKey(t.jigId, t.colorIdx);
    const box = this.save.box;
    box[k] = Math.max(0, (box[k] ?? 1) - 1);
    if (box[k] === 0) {
      delete box[k];
      const next = ownedKeys(box)[0];
      if (next) {
        const { jigId, colorIdx } = parseKey(next);
        t.jigId = jigId;
        t.colorIdx = colorIdx;
        this.session.setTackle(this.buildTackle());
        this.hud.toast('No te quedan de esas: montas otra de la caja', 'warn', 2600);
      } else this.hud.toast('¡La caja está vacía! Compra jibioneras en la tienda', 'bad', 3200);
    }
    writeSave(this.save);
  }

  private hasJig(): boolean {
    const t = this.save.tackle;
    return (this.save.box[jigKey(t.jigId, t.colorIdx)] ?? 0) > 0;
  }

  /** Empieza la partida de verdad (tras la pantalla de inicio). */
  beginPlay() {
    this.started = true;
    this.hud.show();
  }

  toast(msg: string, kind: '' | 'good' | 'bad' | 'warn' = '', ms = 3000) {
    this.hud.toast(msg, kind, ms);
  }

  private _useMotion = false;
  get useMotion() {
    return this._useMotion && this.save.settings.controls === 'movimiento';
  }
  set useMotion(v: boolean) {
    this._useMotion = v;
    this.save.settings.controls = v ? 'movimiento' : 'tactil';
  }

  private buildTackle(): Tackle {
    const t = this.save.tackle;
    const jig = getJig(t.jigId);
    const color = jig.colors[Math.min(t.colorIdx, jig.colors.length - 1)];
    this.player?.setJigColors(CLOTH_HEX[color.cloth], BASE_HEX[color.base]);
    return {
      jig,
      color,
      line: LINES.find((l) => l.id === t.lineId) ?? LINES[1],
      leader: LEADERS.find((l) => l.id === t.leaderId) ?? LEADERS[1],
      leaderLen: t.leaderLen,
      drag: t.drag,
      starlite: t.starlite,
    };
  }

  /** Tras cambiar ajustes desde fuera (bienvenida). */
  refreshSettings() {
    this.applySettings();
  }

  private applySettings() {
    const st = this.save.settings;
    this.audio.musicOn = st.music;
    this.audio.ambientOn = st.ambient;
    this.audio.applyToggles();
    if (this.session.phase === 'idle') this.session.setTackle(this.buildTackle());
    else this.session.tackle = { ...this.session.tackle, drag: this.save.tackle.drag };
    this.player.starliteColor = this.save.tackle.starlite;
    // Arcade: todas las ayudas y una captura por lance. Realista: alguna ayuda leve, sin garantías.
    this.session.assist = st.mode === 'arcade' ? 1 : 0.35;
    this.session.arcade = st.mode === 'arcade';
    document.body.classList.toggle('zurdo', st.hand === 'izquierda');
    this.hud.setMotionMode(this.useMotion);
    writeSave(this.save);
  }

  // ---------------------------------------------------------------- entradas

  private bindInputs() {
    const s = this.session;
    this.motion.onPeak = (strength, raw) => {
      if (this.calibrating) {
        this.calibrating(raw);
        return;
      }
      if (!this.useMotion || this.paused || this.menu.isOpen) return;
      if (s.phase === 'idle') {
        if (!this.tutorial.allows('cast')) return;
        // Para lanzar hace falta un gesto claramente más fuerte que un tirón.
        if (raw > this.motion.threshold * 1.4) this.doCast(clamp(strength * 1.15, 0, 1));
      } else this.doJerk(strength);
    };

    const swipe = new SwipeInput(this.hud.scene);
    swipe.onSwipe = (power) => {
      if (this.paused || this.menu.isOpen) return;
      if (s.phase === 'idle') this.doCast(power);
      else this.doJerk(power);
    };

    this.hud.btnJerk.addEventListener('click', () => this.doJerk(0.65));
    this.hud.btnBreak.addEventListener('click', () => s.breakOff());
    this.hud.btnReelAll.addEventListener('click', () => {
      if (s.phase === 'fishing' && !s.snag && this.tutorial.allows('reel')) this.reelAll = true;
    });
    this.hud.onSkipHour = () => {
      this.gameTime = new Date(this.gameTime.getTime() + 3600_000);
      this.refreshConditions();
      this.hud.toast(`Son las ${this.gameTime.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`);
    };
    // Con la picada, tocar en CUALQUIER sitio clava (el dedo suele estar ya encima del carrete).
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!s.grabbed || s.phase !== 'fishing' || this.paused || this.menu.isOpen) return;
        if ((e.target as HTMLElement).closest('#topbar, .modal, #mentor .mentor-actions, #btnJerk')) return;
        this.doJerk(0.7);
      },
      true,
    );
    this.hud.btnMenu.addEventListener('click', () => this.menu.open());
    this.hud.btnCam.addEventListener('click', () => {
      this.save.settings.camera = this.save.settings.camera === 'tercera' ? 'primera' : 'tercera';
      writeSave(this.save);
    });
    this.hud.btnPulso.addEventListener('click', () => {
      if (!this.tutorial.allows('land')) return;
      this.landMethod = 'pulso';
      s.land('pulso');
    });
    this.hud.btnSalabre.addEventListener('click', () => {
      if (!this.tutorial.allows('land')) return;
      this.hud.setLanding(false);
      this.hud.toast('Bajando el salabre...');
      this.landMethod = 'salabre';
      this.netStart = performance.now();
      setTimeout(() => s.land('salabre'), 1600);
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.audio.ctx?.suspend();
      else void this.audio.ctx?.resume();
    });
  }

  private doCast(power: number) {
    if (!this.tutorial.allows('cast')) return;
    if (!this.hasJig() && this.save.tutorialDone) {
      // Sin jibioneras: si no hay ni para la más barata, el capitán presta una.
      if (!ownedKeys(this.save.box).length && this.save.doblones < 40) {
        this.save.box[jigKey('caperlan-ebi-s-30', 0)] = 1;
        this.save.tackle.jigId = 'caperlan-ebi-s-30';
        this.save.tackle.colorIdx = 0;
        this.session.setTackle(this.buildTackle());
        this.hud.mentor('¡Arrr, grumete sin blanca! Toma, te presto una jibionera. No la pierdas en las piedras...');
        setTimeout(() => this.hud.hideMentor(), 5000);
        writeSave(this.save);
      } else {
        this.hud.toast('No te quedan jibioneras de esas: elige otra en la caja o compra', 'warn', 2600);
        this.menu.open(ownedKeys(this.save.box).length ? 'caja' : 'tienda');
        return;
      }
    }
    if (this.session.doCast(power)) {
      this.player.castAnim();
      this.audio.cast();
    }
  }

  private doJerk(strength: number) {
    const s = this.session;
    if (s.phase !== 'fishing' && s.phase !== 'fight') return;
    if (!this.tutorial.allows('jerk')) return;
    s.jerk(strength);
    this.player.jerkAnim(strength);
    this.audio.jerk();
  }

  /** Calibración: 3 tirones de prueba para ajustar la sensibilidad. */
  async runCalibration(): Promise<void> {
    const screen = document.getElementById('calib')!;
    const dots = Array.from(document.querySelectorAll<HTMLElement>('#calibDots span'));
    const level = document.getElementById('calibLevel')!;
    dots.forEach((d) => d.classList.remove('on'));
    screen.classList.remove('hidden');
    this.paused = true;
    const old = this.motion.threshold;
    this.motion.threshold = 0.35;
    const peaks: number[] = [];
    const iv = setInterval(() => (level.style.width = `${Math.min(100, this.motion.level * 60)}%`), 50);
    await new Promise<void>((resolve) => {
      const finish = () => {
        this.calibrating = null;
        resolve();
      };
      this.calibrating = (raw) => {
        if (raw < 0.45) return;
        peaks.push(raw);
        dots[peaks.length - 1]?.classList.add('on');
        this.audio.tap();
        if (peaks.length >= 3) setTimeout(finish, 400);
      };
      document.getElementById('calibSkip')!.onclick = finish;
    });
    clearInterval(iv);
    if (peaks.length >= 2) {
      this.motion.calibrate(peaks);
      this.save.calibThreshold = this.motion.threshold;
      writeSave(this.save);
      this.hud.toast('Caña calibrada', 'good');
    } else this.motion.threshold = this.save.calibThreshold ?? old;
    screen.classList.add('hidden');
    this.paused = false;
  }

  // ---------------------------------------------------------------- bucle

  private refreshConditions() {
    this.cond = computeConditions(this.gameTime);
    this.session.cond = this.cond;
    this.hud.setClock(this.gameTime);
    this.hud.setWind(windName(this.cond.windFrom), this.cond.windKn, this.cond.windFrom, PORT_SPOT.facing);
    this.hud.setMoon(this.cond.moonPhase);
  }

  start() {
    const engine = this.world.engine;
    engine.runRenderLoop(() => {
      const dt = Math.min(0.05, engine.getDeltaTime() / 1000);
      this.frame(dt);
      this.world.render();
    });
  }

  private frame(dt: number) {
    const s = this.session;
    if (!this.paused) {
      this.gameTime = new Date(this.gameTime.getTime() + dt * 1000 * TIME_SCALE);
      this.condT += dt;
      if (this.condT > 1) {
        this.condT = 0;
        this.refreshConditions();
      }

      // Pescando o peleando, el carrete mantiene la velocidad al soltar el dedo (línea tensa).
      this.reel.hold = (s.phase === 'fishing' || s.phase === 'fight') && !s.snag;
      if (!this.tutorial.allows('reel') && this.reel.value > 0) this.reel.value = 0;
      let speed = this.reel.update(dt);
      // Recoger todo: rápido (sin aburrir) hasta que llega, se engancha o pica algo.
      if (this.reelAll) {
        if (s.phase !== 'fishing' || s.snag || s.grabbed || this.reel.value !== 0) this.reelAll = false;
        else {
          speed = 6;
          this.reel.turns += (speed / 0.75) * dt;
        }
      }
      s.setReel(this.menu.isOpen || !this.tutorial.allows('reel') ? 0 : speed);
      this.drag.render();
      // Clic del carrete al ritmo de la manivela.
      if (Math.abs(this.reel.turns - this.lastClickTurn) > 0.25) {
        this.lastClickTurn = this.reel.turns;
        this.audio.click();
      }
      // Lo que se aprende del fondo: la profundidad donde toca la jibionera.
      if (s.phase === 'fishing' && (s.onBottom || s.snag) && this.knowledge.revealDepth(s.jig.x)) this.saveKnowledgeSoon();
      this.warnDanger();

      // Subpasos fijos: la simulación no depende de los FPS.
      // El tutorial puede parar el tiempo (p. ej. en la picada, hasta que claves).
      const events: SimEvent[] = [];
      let left = dt * this.tutorial.timeScale;
      while (left > 1e-6) {
        const step = Math.min(1 / 60, left);
        events.push(...s.update(step));
        left -= step;
      }
      for (const e of events) this.handle(e);
      // Chicharra: un clic por cada ~1 cm de hilo que suelta el freno (rápido si el calamar tira y el freno va suave).
      this.dragClicks += (s.dragSlip * dt * this.tutorial.timeScale) / 0.011;
      let n = 0;
      while (this.dragClicks >= 1 && n++ < 6) {
        this.dragClicks -= 1;
        this.audio.dragClick();
      }
      if (this.dragClicks > 6) this.dragClicks = 0;
      if (this.started) this.tutorial.update(dt, s, events);
      this.updateNpcs(dt);
    }

    this.world.update(dt, this.cond);
    this.audio.update({ windKn: this.cond.windKn, night: this.cond.night, waveAmp: this.world.waveAmp });
    this.updateCamera(dt);
    // Si no hace nada con la jibionera recogida, se sienta en la caja a rebuscar.
    this.idleT = s.phase === 'idle' && Math.abs(this.reel.speed) < 0.01 ? this.idleT + dt : 0;
    this.player.setIdle(this.idleT > 9);
    this.player.update(dt, this.rigView(), this.cond.night);
    this.visor.draw(dt, s, this.knowledge);
    this.updateStatus();
  }

  private vibrate(pattern: number | number[]) {
    if (this.save.settings.vibration && 'vibrate' in navigator) navigator.vibrate(pattern);
  }

  private handle(e: SimEvent) {
    const h = this.hud;
    switch (e.type) {
      case 'cast':
        break;
      case 'castBreak':
        this.audio.snap();
        h.toast('¡Crack! Jibionera perdida', 'bad');
        this.applyRep(LOST_JIG);
        this.loseJig();
        break;
      case 'splash':
        this.audio.splash();
        break;
      case 'bottom': {
        this.vibrate(15);
        const known = this.knowledge.featureAt(e.x);
        if (known === 'roca') h.toast('Toca fondo en zona de piedras: ¡peligro de enroque!', 'warn', 2400);
        else if (known === 'posidonia') h.toast('Toca fondo en el alguero: ojo, se engancha y coge algas', 'warn', 2400);
        else h.toast('Toca fondo', '', 1400);
        if (this.session.spot.mixed && !this.warnedMixed) {
          this.warnedMixed = true;
          h.mentor('¡Ojo, grumete! Aquí el fondo es mixto: piedras y algueros, como los arrecifes de las Antillas. Si arrastras la jibionera por el fondo te vas a enrocar. Despega en cuanto toque y trabaja a media agua.');
          setTimeout(() => h.hideMentor(), 7000);
        }
        break;
      }
      case 'snag':
        this.audio.snap();
        this.vibrate([80, 40, 80]);
        h.toast(e.kind === 'roca' ? '¡Enrocada!' : '¡Enganchada en el alguero!', 'bad', 2000);
        this.knowledge.revealFeature(e.x, e.kind);
        this.saveKnowledgeSoon(true);
        break;
      case 'unsnag':
        this.vibrate(30);
        h.toast('¡Se ha soltado! Jibionera libre', 'good');
        break;
      case 'snagBreak':
        this.audio.snap();
        h.toast(e.kind === 'roca' ? 'Rota. La jibionera se queda en las piedras' : 'Rota en el alguero', 'bad', 2600);
        this.applyRep(LOST_JIG);
        this.loseJig();
        break;
      case 'weed':
        h.toast('Sale con algas: así no pesca. Recoge y límpiala', 'warn', 2600);
        this.knowledge.revealFeature(e.x, 'posidonia');
        this.saveKnowledgeSoon(true);
        break;
      case 'weedClean':
        h.toast('Le quitas las algas a la jibionera', '', 1800);
        break;
      case 'bite':
        this.audio.bite();
        h.flashBite();
        this.vibrate([60, 40, 60]);
        h.toast('¡PICADA!', 'big', 1200);
        break;
      case 'hooked':
        this.audio.hook();
        this.vibrate(120);
        this.player.setCatchModel(e.trash ?? 'squid', this.session.fight?.squid.weightG);
        if (e.trash) {
          h.toast('Algo pesa... pero no tira. ¿Basura del fondo?', 'warn', 2600);
          break;
        }
        h.toast(e.auto ? '¡Se ha clavado solo!' : '¡Clavado!', 'good');
        this.visor.ink(this.session.jig.x, this.session.jig.y);
        break;
      case 'missed':
        this.audio.lost();
        h.toast('Fallada...', 'bad');
        break;
      case 'dropped':
        h.toast('La ha soltado', 'bad');
        break;
      case 'jet':
        this.vibrate(30);
        break;
      case 'trashLost':
        h.toast('Se ha desprendido y vuelve al fondo', 'bad');
        break;
      case 'tear':
        this.audio.lost();
        h.toast('Se ha soltado: recogías muy rápido y se le ha roto un brazo', 'bad', 3200);
        break;
      case 'unhooked':
        this.audio.lost();
        h.toast('Se ha soltado: el hilo iba flojo y la jibionera no tiene muerte', 'bad', 3200);
        break;
      case 'lineBreak':
        this.audio.snap();
        h.toast('¡Se ha partido el bajo!', 'bad');
        this.applyRep(LOST_JIG);
        this.loseJig();
        break;
      case 'surface':
        h.setLanding(true);
        this.vibrate(40);
        break;
      case 'landFail':
        this.netStart = -1;
        this.player.setNet(null);
        h.setLanding(false);
        this.audio.lost();
        h.toast('Se ha soltado al sacarlo', 'bad');
        break;
      case 'landed': {
        h.setLanding(false);
        this.resultStart = performance.now();
        this.audio.landed();
        this.vibrate([30, 30, 80]);
        const c = e.catch;
        if (c.trash) {
          const t = TRASH[c.trash];
          h.toast(`Sale... ${t.name.toLowerCase()}`, '', 2000);
          setTimeout(() => {
            showTrashCard(c, () => {
              this.save.cleaned++;
              this.applyRep({ delta: 1, reason: 'puerto más limpio' });
              this.earn(t.reward, 'puerto más limpio');
              this.session.finishCatch();
              this.netStart = -1;
              this.player.setNet(null);
            });
          }, 1500);
          break;
        }
        h.toast(`${SPECIES[c.species].common} de ${c.weightG} g`, 'good');
        this.knowledge.addMark({ x: c.x, depth: c.depth, weightG: c.weightG, species: c.species });
        this.saveKnowledgeSoon(true);
        setTimeout(() => {
          showCatchCard(c, (keep) => {
            const ch = judgeCatch(c, keep);
            this.applyRep(ch);
            const sp = SPECIES[c.species];
            const small = c.weightG < sp.goodPracticeMinG || (sp.legal.kind === 'weight' && sp.legal.value !== undefined && c.weightG < sp.legal.value);
            this.earn(catchReward(c.weightG, keep, small), keep ? 'captura' : small ? 'buena práctica' : 'captura y suelta');
            this.save.catches.push(c);
            writeSave(this.save);
            this.session.finishCatch();
            this.netStart = -1;
            this.player.setNet(null);
            if (!keep) this.audio.splash();
          });
        }, 1500);
        break;
      }
      case 'retrieved':
        this.vibrate(10);
        break;
      case 'knot':
        if (this.session.phase === 'idle') {
          h.toast(e.outside ? 'Starlite fuera de la puntera' : 'Nudo dentro de las anillas', e.outside ? 'good' : 'bad', 1500);
          this.vibrate(e.outside ? 10 : [20, 30, 20]);
        }
        break;
    }
  }

  private knowledgeDirty = false;
  private saveKnowledgeSoon(now = false) {
    this.knowledgeDirty = true;
    if (now) this.flushKnowledge();
    else setTimeout(() => this.flushKnowledge(), 3000);
  }
  private flushKnowledge() {
    if (!this.knowledgeDirty) return;
    this.knowledgeDirty = false;
    writeSave(this.save);
  }

  /** Aviso de peligro: la jibionera baja hacia una zona de piedras/algas que ya conoces. */
  private warnDanger() {
    const s = this.session;
    if (s.phase !== 'fishing' || s.snag || s.onBottom) return;
    const f = this.knowledge.featureAt(s.jig.x);
    const d = this.knowledge.depthAt(s.jig.x);
    if (!f || d === null || d - s.jig.y > 1.2 || s.time - this.lastDangerT < 8) return;
    this.lastDangerT = s.time;
    this.hud.toast(f === 'roca' ? 'Cerca del fondo y hay piedras: ¡sube!' : 'Cerca del alguero: ¡sube!', 'warn', 2000);
    this.vibrate([15, 30, 15]);
  }

  private applyRep(ch: { delta: number; reason: string }) {
    const before = this.rep.title;
    this.rep.apply(ch);
    this.save.reputation = this.rep.value;
    writeSave(this.save);
    this.hud.setReputation(this.rep.value, this.rep.title);
    if (ch.delta !== 0) this.hud.toast(`${ch.delta > 0 ? '+' : ''}${ch.delta} reputación · ${ch.reason}`, ch.delta > 0 ? 'good' : 'bad', 3200);
    if (this.rep.title !== before) this.hud.toast(`Ahora eres: ${this.rep.title}`, ch.delta > 0 ? 'good' : 'bad', 3500);
  }

  // ---------------------------------------------------------------- vecinos

  private updateNpcs(dt: number) {
    const act = this.session.activity;
    for (const n of this.npcs) {
      n.t += dt;
      const a = n.angler;
      const tip = a.tip();
      const baseX = a.root.position.x + LATERAL;
      const surf = (z: number) => new Vector3(baseX + n.aim * z, 0, z);
      const next = (state: NpcState, dur: number) => {
        n.state = state;
        n.t = 0;
        n.dur = dur;
      };
      let end = surf(n.z);
      let jigInAir: Vector3 | null = null;
      let squid: Vector3 | null = null;
      let bend = 0.05;
      let slack = 0.15;
      const hang = tip.add(new Vector3(0, -1.1, 0));
      switch (n.state) {
        case 'rest':
          a.setIdle(true);
          jigInAir = hang;
          end = hang;
          if (n.t > n.dur) {
            a.setIdle(false);
            next('wait', 2.5);
          }
          break;
        case 'wait':
          jigInAir = hang;
          end = hang;
          if (n.t > n.dur && !a.seated) {
            n.dist = 18 + this.rng.next() * 18;
            a.castAnim();
            next('cast', 1.3);
          }
          break;
        case 'cast': {
          const k = clamp(n.t / n.dur, 0, 1);
          // La jibionera sale cuando la caña ya va hacia delante.
          const kk = clamp((k - 0.35) / 0.65, 0, 1);
          const target = surf(n.dist);
          end = Vector3.Lerp(hang, target, kk).add(new Vector3(0, Math.sin(kk * Math.PI) * 6, 0));
          jigInAir = end;
          if (k >= 1) {
            n.z = n.dist;
            next('sink', 5 + this.rng.next() * 4);
          }
          break;
        }
        case 'sink':
          // Dejando caer: hilo con comba.
          slack = 0.8 * (1 - n.t / n.dur);
          if (n.t > n.dur) {
            n.hookAt = this.rng.chance(0.18 + 0.4 * act) ? 2 + this.rng.next() * 12 : -1;
            n.nextJerk = 0.5;
            next('retrieve', 99);
          }
          break;
        case 'retrieve':
          // Recogida lenta con tirones de vez en cuando.
          n.z -= 0.22 * dt;
          n.turns += dt * 0.5;
          if (n.t > n.nextJerk) {
            a.jerkAnim(0.4 + this.rng.next() * 0.4);
            n.z -= 0.7;
            n.turns += 0.5;
            n.nextJerk = n.t + 3 + this.rng.next() * 3;
          }
          slack = clamp(0.4 - (n.t - n.nextJerk + 3) * 0.1, 0, 0.4);
          if (n.hookAt > 0 && n.t > n.hookAt) {
            a.jerkAnim(1);
            next('fight', 99);
          } else if (n.z < 3) next('lift', 1.2);
          break;
        case 'fight':
          // Calamar clavado: caña doblada y recogida a ritmo, con tirones del bicho.
          n.z -= 0.9 * dt;
          n.turns += dt * 1.6;
          bend = 0.5 + Math.sin(n.t * 5.5) * 0.12 + Math.max(0, Math.sin(n.t * 1.3)) * 0.15;
          end = surf(n.z).add(new Vector3(Math.sin(n.t * 2.1) * 0.6, 0, 0));
          slack = 0;
          if (n.z < 2.5) next('land', 1.6);
          break;
        case 'lift':
        case 'land': {
          // Saca la jibionera (o el calamar) del agua hasta la mano.
          const k = clamp(n.t / n.dur, 0, 1);
          const p = Vector3.Lerp(surf(Math.max(n.z, 2)), hang, k * k);
          end = p;
          bend = n.state === 'land' ? 0.35 : 0.1;
          n.turns += dt;
          if (n.state === 'land') squid = p;
          else jigInAir = p;
          if (k >= 1) {
            if (n.state === 'land') {
              this.hud.toast(`El vecino ${n.side} ha sacado un calamar`, '', 3000);
              next('show', 3.5);
            } else if (this.rng.chance(0.25)) next('rest', 12 + this.rng.next() * 20);
            else next('wait', 1.5 + this.rng.next() * 3);
          }
          break;
        }
        case 'show':
          squid = hang;
          end = hang;
          bend = 0.3;
          if (n.t > n.dur) next(this.rng.chance(0.35) ? 'rest' : 'wait', this.rng.next() * 15 + 3);
          break;
      }
      const d = Vector3.Distance(tip, end);
      const inAir = jigInAir !== null || squid !== null;
      const knot = d > 1.8 && !inAir ? end.add(tip.subtract(end).normalize().scale(1.8)) : null;
      a.update(dt, { end, slack, bend, knot, knotUnderwater: false, jigInAir, squidHanging: squid, reelTurns: n.turns, windSide: 0 }, this.cond.night);
    }
  }

  // ---------------------------------------------------------------- vista

  /** Donde chapotea la captura junto al muelle antes de sacarla. */
  private surfacePos(): Vector3 {
    return new Vector3(LATERAL, 0.12 + Math.sin(performance.now() / 300) * 0.05, this.session.tip.x + 2.2);
  }

  private simToWorld(x: number, depth: number): Vector3 {
    return new Vector3(LATERAL, -depth, x);
  }

  private rigView(): RigView {
    const s = this.session;
    const tip = this.player.tip();
    const lead = s.tackle.leaderLen;
    let end: Vector3;
    let knot: Vector3 | null = null;
    let knotUnder = false;
    let jigInAir: Vector3 | null = null;
    let squid: Vector3 | null = null;
    let bend = 0.05;
    let slack = 0;

    switch (s.phase) {
      case 'idle': {
        end = tip.add(new Vector3(0, -s.L, 0.05));
        jigInAir = end;
        if (s.knotOutside) knot = tip.add(new Vector3(0, -(s.L - lead), 0.02));
        break;
      }
      case 'casting': {
        end = this.simToWorld(s.jig.x, s.jig.y);
        jigInAir = end;
        const d = Vector3.Distance(tip, end);
        if (d > lead) knot = Vector3.Lerp(end, tip, lead / d);
        break;
      }
      case 'result': {
        // Sube la captura: a pulso, colgando de la caña con un arco; con salabre, dentro de la red.
        const hang = tip.add(new Vector3(0, -1.2, 0));
        const surf = this.surfacePos();
        const k = clamp((performance.now() - this.resultStart) / 1100, 0, 1);
        const e = k * k * (3 - 2 * k);
        if (this.landMethod === 'salabre' && k < 1) {
          const quay = new Vector3(LATERAL - 0.4, 2.7, 0.5);
          const hoop = Vector3.Lerp(surf, quay, e).add(new Vector3(0, Math.sin(Math.PI * e) * 0.6, 0));
          this.player.setNet(hoop);
          squid = hoop.add(new Vector3(0, 0.05, 0));
          bend = 0.15;
        } else {
          this.player.setNet(null);
          squid = Vector3.Lerp(surf, hang, e).add(new Vector3(0, Math.sin(Math.PI * e) * 0.7, 0));
          bend = 0.25 + (1 - e) * 0.45;
        }
        end = squid;
        break;
      }
      case 'landing': {
        squid = this.surfacePos();
        end = squid;
        bend = 0.45;
        // Salabre bajando hasta meterse debajo de la captura.
        if (this.netStart >= 0) {
          const k = clamp((performance.now() - this.netStart) / 1400, 0, 1);
          const e = k * k * (3 - 2 * k);
          this.player.setNet(Vector3.Lerp(squid.add(new Vector3(-0.6, 2.4, -1)), squid.add(new Vector3(0, -0.12, 0)), e));
        }
        const d = Vector3.Distance(tip, end);
        if (d > lead) knot = Vector3.Lerp(end, tip, lead / d);
        break;
      }
      default: {
        // En el agua: la línea visible acaba donde entra en el agua.
        const depth = Math.max(0, s.jig.y);
        const tH = s.spot.tipH;
        const k = tH / (tH + depth);
        const entryX = s.tip.x + (s.jig.x - s.tip.x) * k;
        end = this.simToWorld(entryX, 0);
        slack = s.slack;
        const dU = Math.hypot(s.jig.x - entryX, depth);
        if (lead <= dU) {
          knot = Vector3.Lerp(this.simToWorld(s.jig.x, depth), end, lead / Math.max(dU, 1e-3));
          knotUnder = true;
        } else {
          const above = Vector3.Distance(end, tip);
          knot = Vector3.Lerp(end, tip, clamp((lead - dU) / above, 0, 1));
        }
        if (s.phase === 'fight') bend = clamp(0.15 + s.tensionN * 0.85, 0, 1);
        else if (s.grabbed) bend = 0.25 + Math.sin(performance.now() / 40) * 0.08;
        else bend = 0.04 + (slack < 0.05 ? 0.06 : 0);
      }
    }
    const cross = Math.sin(((this.cond.windFrom - s.spot.facing) * Math.PI) / 180) * this.cond.windKn;
    return { end, slack, bend, knot, knotUnderwater: knotUnder, jigInAir, squidHanging: squid, reelTurns: this.reel.turns, windSide: -cross * 0.05 };
  }

  private camPos = new Vector3(1.0, 4.0, -2.7);
  private camTarget = new Vector3(0.15, -0.2, 14);

  private updateCamera(dt: number) {
    const s = this.session;
    const first = this.save.settings.camera === 'primera';
    this.player.setBodyVisible(!first);
    let pos: Vector3;
    let target: Vector3;
    if (first) {
      pos = new Vector3(0.0, 4.05, -0.75);
      const look = s.phase === 'fishing' || s.phase === 'fight' ? Math.max(8, s.jig.x) : 18;
      target = new Vector3(0.1, s.phase === 'landing' || s.phase === 'result' ? 1.0 : -0.6, look);
    } else {
      // Tercera persona cerca, por encima del hombro: se ve el pescador y sobre todo el agua.
      const zurdo = this.save.settings.hand === 'izquierda';
      // Si se sienta en la caja (a su izquierda), la cámara le acompaña un poco.
      pos = new Vector3((zurdo ? -1.25 : 1.25) - 0.45 * this.player.sitLevel, 5.3, -3.3);
      const look = s.phase === 'fishing' || s.phase === 'fight' ? clamp(s.jig.x * 0.55, 9, 20) : 14;
      target = new Vector3(0.15, s.phase === 'landing' || s.phase === 'result' ? 1.2 : -3.2, look);
    }
    const breathe = Math.sin(performance.now() / 1800) * 0.03;
    const k = 1 - Math.exp(-3 * dt);
    this.camPos = Vector3.Lerp(this.camPos, pos.add(new Vector3(0, breathe, 0)), k);
    this.camTarget = Vector3.Lerp(this.camTarget, target, k);
    this.world.camera.position.copyFrom(this.camPos);
    this.world.camera.setTarget(this.camTarget);
  }

  private updateStatus() {
    const s = this.session;
    let html = '';
    switch (s.phase) {
      case 'idle': {
        const k = s.knotToTip;
        if (k < 0) html = '<span class="bad">Nudo dentro de las anillas</span> · baja el carrete a «soltar»';
        else if (k > 1) html = `<span class="warn">Starlite a ${k.toFixed(1)} m de la puntera</span> · recoge un poco`;
        else html = `<span class="ok">Starlite a ${(k * 100).toFixed(0)} cm de la puntera</span> · ¡lanza!`;
        break;
      }
      case 'casting':
        html = 'Lanzando...';
        break;
      case 'fishing': {
        const parts: string[] = [];
        if (s.snag) parts.push(`<span class="bad">${s.snag.kind === 'roca' ? 'Enrocada' : 'En el alguero'}</span> · tirones, soltar hilo (carrete abajo) o romper`);
        else if (s.grabbed) parts.push('<span class="warn">¡La tiene! ¡Clava!</span>');
        else if (s.onBottom) parts.push('En el fondo');
        else if (s.reel > 0.05) parts.push(`Recogiendo ${s.reel.toFixed(1)} m/s${s.tooFastNow ? ' <span class="bad">(muy rápido)</span>' : ''}`);
        else parts.push(`Cayendo · ${Math.floor(s.fallT)} s`);
        if (s.slack > 1.2 && !s.snag) parts.push('<span class="warn">hilo flojo</span>');
        html = parts.join(' · ');
        break;
      }
      case 'fight': {
        const n = s.tensionN;
        const z = this.reel.zone;
        const jet = !!s.fight && s.fight.uTarget > 0.3;
        html =
          z === 1 || n > 0.9
            ? `<span class="bad">${jet ? '¡Estira! Para de recoger o abre el freno' : '¡Muy rápido, que se raja!'}</span>`
            : z === -1
              ? '<span class="bad">¡Hilo flojo! Recoge más</span>'
              : jet
                ? '<span class="warn">Estira: deja que tire</span>'
                : '<span class="ok">Tensión buena</span>';
        html += ` · ${Math.max(0, s.L - s.spot.tipH).toFixed(0)} m`;
        break;
      }
      case 'landing':
        html = 'En superficie';
        break;
      case 'result':
        html = '';
        break;
    }
    this.hud.setStatus(html);
    // En la pelea manda la franja verde del carrete; la barra solo sale enganchado (cuánto falta para que rompa).
    this.hud.setTension(s.snag ? s.snagTensionN : null);
    this.hud.btnBreak.classList.toggle('hidden', !s.snag);
    this.hud.btnReelAll.classList.toggle('hidden', s.phase !== 'fishing' || !!s.snag || s.grabbed || this.reelAll);
    this.hud.setStrikeHint(s.phase === 'fishing' && s.grabbed ? (this.useMotion ? '¡Tirón con el móvil para clavar!' : '¡Toca para clavar!') : null);
    // Con los sensores el tirón se da con el móvil: el botón sobra.
    this.hud.btnJerk.classList.toggle('hidden', this.useMotion || (s.phase !== 'fishing' && s.phase !== 'fight'));
    this.reel.setBand(s.fightBand());
    // El freno patina: lo indicamos en el propio deslizador.
    this.hud.dragWrap.classList.toggle('slipping', s.phase === 'fight' && !!s.fight && s.fight.T >= s.tackle.drag * 0.97);
  }
}
