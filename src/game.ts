import { Vector3, Matrix, MeshBuilder, StandardMaterial, Color3, type Mesh } from '@babylonjs/core';
import { IS_MOBILE } from './device';
import { attachContextRecovery } from './gfxRecovery';
import { TIME_SCALE } from './config/game';
import { computeConditions, windName, type Conditions } from './sim/conditions';
import { FishingSession, FIGHT_TUNE, type SimEvent, type SnagKind, type Catch } from './sim/fishing';
import { PORT_SPOT } from './sim/spot';
import { Rng, clamp } from './sim/rng';
import { Reputation, LOST_JIG } from './sim/reputation';
import { getJig, LINES, LEADERS, type Tackle } from './data/tackle';
import { CLOTH_HEX, BASE_HEX } from './ui/egiArt';
import { SPECIES } from './data/species';
import { World } from './render/world';
import { Angler, type RigView } from './render/angler';
import { VisorView } from './render/visor';
import { Knowledge } from './sim/knowledge';
import { GameAudio } from './audio/audio';
import { MotionInput } from './input/motion';
import { ReelSpin, SwipeInput } from './input/touch';
import { FightHud, type FightHudCtx } from './ui/fightHud';
import type { BoatKit } from './boat/kit';
import { ensureBoat } from './boat/progress';
import { SpotPicker } from './ui/spotPicker';
import { placeInfo, placeSpot, DEFAULT_PLACE, inHarbour, type Place } from './sim/quay';
import { CoastMap } from './ui/coastMap';
import type { SceneKind } from './render/world';
import { Hud } from './ui/hud';
import { Tutorial } from './ui/tutorial';
import { Menu, showCatchCard, showTrashCard, showRelicCard } from './ui/menu';
import { TRASH, jigKey, ownedKeys, parseKey } from './data/economy';
import { applyBuff, catchOffer, decideCatch, shouldInvite, type BuffMemo } from './features/cooking';
import { showProInvite, syncBuffChip } from './ui/catchCard';
import { brandName } from './data/tackle';
import { writeSave, type SaveData } from './save';
import { tx, LOCALE } from './i18n';
import { ICON } from './ui/icons';
import * as fx from './ui/fx/epic';
import { line as capLine, sizeClass } from './ui/fx/quips';
import { isUndersize } from './data/recipes';

const LATERAL = 0.24; // desplazamiento lateral de la caña respecto al pescador
/** Dónde está el pescador al empezar; se mueve por el muelle entre los vecinos. */
const STAND = new Vector3(0, 2.25, -0.6);
const SNAG_TXT = {
  snag: (k: SnagKind) => (k === 'roca' ? tx('¡Enrocada!', 'Snagged on a rock!') : k === 'cabo' ? tx('¡Liada en el cabo de una boya!', 'Tangled on a mooring rope!') : tx('¡Enganchada en el alguero!', 'Caught in the weed!')),
  lost: (k: SnagKind) => (k === 'roca' ? tx('Rota. La jibionera se queda en las piedras', 'Broken. The jig stays on the rocks') : k === 'cabo' ? tx('Rota. La jibionera se queda en el cabo', 'Broken. The jig stays on the rope') : tx('Rota en el alguero', 'Broken in the weed')),
  state: (k: SnagKind) => (k === 'roca' ? tx('Enrocada', 'Snagged') : k === 'cabo' ? tx('En el cabo', 'On the rope') : tx('En el alguero', 'In the weed')),
};

const AIM_MAX = 0.85;
/** Distancia a la que se dibuja la marca de apuntar. */
const AIM_PREVIEW_M = 24;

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
  private waveReply = 0;
  /** Posición a lo largo del muelle y dirección de lance (rad, + derecha). */
  /** Puesto donde está pescando (muelle o espigones). */
  private spotPlace: Place = DEFAULT_PLACE;
  private aim = 0;
  private aimView = 0;
  private aimPreview: number | null = null;
  private aimMarker!: Mesh;
  private fightHud!: FightHud;
  private fhCtx: FightHudCtx = { arcade: true, reelSet: 1, pressing: false, perfectWin: 0.3 };
  /** Pausa de impacto (s reales con el tiempo parado), cámara lenta puntual y «punch» de cámara. */
  private hitStop = 0;
  private slowK = 1;
  private slowT = 0;
  private camPunch = 0;
  private baseFov = 0;
  /** Pulso de vibración y crujido mientras la tensión está en rojo. */
  private redPulse = 0;
  private picker = new SpotPicker();
  private coastMap = new CoastMap();
  /** Portada y menú principal: el pescador pesca solo de fondo (sin simulación ni HUD). */
  demo = true;
  private demoNpc!: Npc;
  /** Se pide volver al menú principal. */
  onHome: (() => void) | null = null;
  private aimMat!: StandardMaterial;
  private visor: VisorView;
  private reel: ReelSpin;
  /** Lo que el pescador sabe del fondo de este sitio. */
  knowledge: Knowledge;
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
  /** El Capitán ya ha protestado por estar parado (una vez por rato sin lanzar). */
  private idleQuip = false;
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
    // Contexto WebGL perdido: se recupera sin recargar la página (ver gfxRecovery.ts).
    attachContextRecovery(this.world.engine);
    // En la portada pesca en el muelle; al empezar se elige sitio.
    const p0 = this.spotPlace;
    const sp0 = placeSpot(p0);
    this.session = new FishingSession(sp0, this.buildTackle(), this.cond, new Rng(now.getTime() & 0xffffff));
    this.rep = new Reputation(save.reputation);

    const scene = this.world.scene;
    this.player = new Angler(scene, this.world, new Vector3(p0.x, STAND.y, p0.z), save.look, 'jugador');
    this.player.starliteColor = save.tackle.starlite;
    const c0 = this.session.tackle.color;
    this.player.setJigColors(CLOTH_HEX[c0.cloth], BASE_HEX[c0.base]);
    const npc = (a: Angler, side: string, aim: number, state: NpcState, t: number): Npc => ({ angler: a, side, state, t, dur: 3, dist: 25, aim, z: 0, hookAt: -1, nextJerk: 0, turns: 0 });
    this.npcs = [
      npc(new Angler(scene, this.world, new Vector3(-11, 2.25, -0.8), { skin: '#c68a64', jacket: '#556b2f', pants: '#2b2b33', cap: '#1d3557', boots: '#222', vest: '#3d4a52' }, 'vecinoIzq'), tx('de la izquierda', 'on the left'), -0.12, 'sink', 0),
      npc(new Angler(scene, this.world, new Vector3(12.5, 2.25, -0.8), { skin: '#e0b08c', jacket: '#8d2f2f', pants: '#3c3c44', cap: '#f4d35e', boots: '#333', vest: '#7a6a4f' }, 'vecinoDer'), tx('de la derecha', 'on the right'), 0.1, 'rest', 0),
    ];
    this.npcs[0].z = this.npcs[0].dist = 26;
    // El propio jugador, en la portada, pesca solo como un vecino más.
    this.demoNpc = npc(this.player, '', 0.03, 'wait', 0);
    this.demoNpc.dur = 1.2;
    // Marca en el agua mientras se apunta el lance (roja si va a piedras o a la línea de un vecino).
    this.aimMarker = MeshBuilder.CreateTorus('aim', { diameter: 2.2, thickness: 0.18, tessellation: 40 }, scene);
    this.aimMat = new StandardMaterial('aimMat', scene);
    this.aimMat.disableLighting = true;
    this.aimMat.emissiveColor = new Color3(1, 0.85, 0.4);
    this.aimMat.alpha = 0.8;
    this.aimMarker.material = this.aimMat;
    this.aimMarker.isPickable = false;
    this.aimMarker.setEnabled(false);
    this.npcs[0].dur = 6;
    this.npcs[1].dur = 14;
    this.npcs[1].angler.starliteColor = 'amarillo';
    this.npcs[0].angler.setJigColors(CLOTH_HEX.rosa, BASE_HEX.dorado);
    this.npcs[1].angler.setJigColors(CLOTH_HEX.oliva, BASE_HEX.plata);
    document.addEventListener('pointerdown', () => (this.idleT = 0), true);

    this.visor = new VisorView(this.hud.visorCanvas);
    this.reel = new ReelSpin(this.hud.reel, save.tackle.drag);
    this.fightHud = new FightHud();
    this.reel.onDragChange = (kg) => {
      this.vibrate(6);
      this.save.tackle.drag = kg;
      this.session.tackle = { ...this.session.tackle, drag: kg };
      this.audio.click();
    };
    this.reel.onDragCommit = () => writeSave(this.save);
    this.knowledge = new Knowledge(sp0, save.knowledge[sp0.id]);
    save.knowledge[sp0.id] = this.knowledge.data;
    for (const m of this.knowledge.data.marks) this.session.marks.push(m);

    this.tutorial = new Tutorial(
      this.hud,
      save.tutorialDone,
      () => ({ motion: this.useMotion, secPerMeter: this.session.tackle.jig.secPerMeter }),
      (skipped) => {
        this.save.tutorialDone = true;
        writeSave(this.save);
        if (!skipped) {
          // Graduación: rótulo, confeti y fanfarria.
          fx.banner({ kicker: tx('Tutorial completado', 'Tutorial complete'), title: tx('¡Grumete graduado!', 'Deckhand graduated!'), kind: 'gold', rays: true, ms: 2600 });
          fx.burst(innerWidth / 2, innerHeight * 0.4, 'confetti', 26, 200);
          this.audio.fanfare();
          setTimeout(() => fx.quip(capLine('tutorialDone'), { force: true, mood: 'proud' }), 2400);
        }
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
        this.hud.toast(tx(`Son las ${this.gameTime.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`, `It's ${this.gameTime.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })}`));
      },
      canChangeTackle: () => this.session.phase === 'idle',
      onHome: () => this.toHome(),
      toast: (m) => this.hud.toast(m, 'warn', 1800),
      onBuy: (j, price) => {
        this.hud.toast(tx(`Compras ${brandName(j.brand)} ${j.model} por ${price} doblones`, `You buy ${brandName(j.brand)} ${j.model} for ${price} doubloons`), 'good', 2200);
        writeSave(this.save);
      },
    });
    document.getElementById('coins')!.addEventListener('click', () => this.menu.open('tienda'));

    this.useMotion = useMotion;
    this.bindInputs();
    this.applySettings();
    this.hud.setReputation(this.rep.value, this.rep.title);
    this.hud.setCoins(this.save.doblones);
    syncBuffChip(this.save.buff);
    this.refreshConditions();
    // Premios que llegan de fuera de la partida (torneos, src/tourney): cobro con aviso y monedas.
    window.addEventListener('egi-earn', (e) => {
      const d = (e as CustomEvent<{ n: number; why: string; done?: boolean }>).detail;
      if (!d || d.done) return;
      d.done = true;
      this.earn(d.n, d.why);
    });
  }

  /** WP3: lo último que escribió el efecto de cocina en sizeMul/spotBonus (para no acumularlo). */
  private buffMemo: BuffMemo = {};
  /** WP3: aplica el efecto «barriga llena» activo a la sesión (se llama en cada lance). */
  private applyCookBuff() {
    applyBuff(this.session as unknown as Parameters<typeof applyBuff>[0], this.save.buff, this.buffMemo);
  }

  /** WP3: invitación del Capitán a Lobo de Mar (una vez, tras 10 capturas en Grumete con 60 % limpias). */
  private maybeProInvite() {
    if (this.tutorial.active || !shouldInvite(this.save)) return;
    (this.save.flags ??= {}).proInvite = true;
    writeSave(this.save);
    showProInvite(
      () => {
        if (this.session.phase !== 'idle') return this.hud.toast(tx('Recoge antes', 'Reel in first'), 'warn', 1800);
        this.save.settings.mode = 'realista';
        this.applySettings();
        this.hud.toast(tx('Modo Lobo de Mar: la lonja paga ×1,5', 'Sea Dog mode: the market pays ×1.5'), 'good', 2600);
      },
      () => {},
    );
  }

  /** Doblones: suma, guarda y avisa. */
  private earn(n: number, why: string) {
    if (n <= 0) return;
    this.save.doblones += n;
    this.hud.setCoins(this.save.doblones);
    fx.coinFly(n);
    this.hud.toast(tx(`+${n} doblones · ${why}`, `+${n} doubloons · ${why}`), 'good', 2200);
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
        this.hud.toast(tx('No te quedan de esas: montas otra de la caja', 'None of those left: you tie on another from the box'), 'warn', 2600);
      } else this.hud.toast(tx('¡La caja está vacía! Compra jibioneras en la tienda', 'Your box is empty! Buy jigs in the shop'), 'bad', 3200);
    }
    writeSave(this.save);
  }

  private hasJig(): boolean {
    const t = this.save.tackle;
    return (this.save.box[jigKey(t.jigId, t.colorIdx)] ?? 0) > 0;
  }

  /** Empieza la partida de verdad (desde el menú principal o tras la bienvenida). */
  beginPlay() {
    this.demo = false;
    this.started = true;
    this.player.setIdle(false);
    this.hud.show();
    this.hud.setReputation(this.rep.value, this.rep.title);
    this.hud.setCoins(this.save.doblones);
    // Primera vez desde el puerto (Costa): el tutorial empieza siempre desde el principio,
    // aunque se hubiera dejado a medias al volver al menú.
    if (!this.save.tutorialDone) this.tutorial.restart();
    this.idleQuip = false;
    // Antes de empezar, el mapa de la costa para elegir sitio (no en el tutorial, que ya tiene bastante).
    if (this.save.tutorialDone) this.openCoastMap(true);
  }

  /** Vuelve al menú principal: se recoge el aparejo y el pescador se queda pescando solo de fondo. */
  toHome() {
    this.session.reset();
    this.picker.close();
    this.coastMap.close();
    this.menu.close();
    this.hud.hide();
    this.paused = false;
    this.started = false;
    this.demo = true;
    this.reelAll = false;
    this.reel.stop();
    document.body.classList.remove('fighting', 'boss-fight');
    fx.clearFx();
    this.applyPlace(DEFAULT_PLACE, false);
    this.demoNpc.state = 'wait';
    this.demoNpc.t = 0;
    this.demoNpc.dur = 1;
    this.onHome?.();
  }

  /** Reputación y doblones para el menú principal. */
  get stats() {
    return { rep: this.rep.value, title: this.rep.title, coins: this.save.doblones };
  }

  openMenu(tab: 'caja' | 'tienda' | 'opciones' | 'cuaderno', fromHome = false) {
    this.menu.open(tab, fromHome);
  }

  /** Mapa de la costa: puerto, cala, punta (y lo que vendrá: playa y barco). */
  openCoastMap(atStart = false) {
    if (this.session.phase !== 'idle' || this.coastMap.isOpen) return;
    this.paused = true;
    this.coastMap.open({
      cond: this.cond,
      current: inHarbour(this.spotPlace) ? 'puerto' : this.spotPlace.id,
      backLabel: atStart ? tx('Inicio', 'Home') : undefined,
      onPick: (cs) => {
        if (cs.kind === 'puerto') this.openSpotPicker(true);
        else if (cs.place) {
          this.paused = false;
          this.moveTo(cs.place);
        }
      },
      onClose: () => {
        this.paused = false;
        if (atStart) this.toHome();
      },
    });
  }

  /** Vista aérea del puerto: el jugador elige en qué puesto del muelle se pone. */
  openSpotPicker(fromMap = false) {
    if (this.session.phase !== 'idle' || this.picker.isOpen) return;
    this.paused = true;
    this.picker.open({
      cond: this.cond,
      npcs: this.npcs.map((n) => n.angler.root.position.x),
      current: this.spotPlace,
      onMap: () => this.openCoastMap(),
      onBack: fromMap ? () => this.openCoastMap() : undefined,
      onPick: (p) => {
        this.paused = false;
        this.moveTo(p);
      },
      onClose: () => (this.paused = false),
    });
  }

  /** Se cambia de puesto con un fundido (sin animación de andar). */
  private moveTo(p: Place) {
    const fade = document.getElementById('fade')!;
    fade.classList.add('on');
    setTimeout(() => {
      this.applyPlace(p, true);
      fade.classList.remove('on');
    }, 350);
  }

  /** Pone al pescador en un puesto (y cambia de escenario si hace falta). */
  private applyPlace(p: Place, announce: boolean) {
    {
      const kind: SceneKind = p.side === 'cala' ? 'cala' : p.side === 'roca' ? 'punta' : 'puerto';
      this.spotPlace = p;
      this.aim = this.aimView = 0;
      this.world.setScene(kind, kind === 'puerto' ? PORT_SPOT : placeSpot(p));
      for (const n of this.npcs) n.angler.root.setEnabled(kind === 'puerto');
      this.player.root.position.set(p.x, STAND.y, p.z);
      // Cada puesto es un spot distinto para la simulación (orientación, fondo, exposición)
      // y se va descubriendo su fondo por separado.
      const sp = placeSpot(p);
      this.session.spot = sp;
      this.flushKnowledge();
      this.knowledge = new Knowledge(sp, this.save.knowledge[sp.id]);
      this.save.knowledge[sp.id] = this.knowledge.data;
      this.session.marks = [...this.knowledge.data.marks];
      this.save.placeId = p.id;
      writeSave(this.save);
      this.refreshConditions();
      this.snapCam = true;
      if (announce) this.hud.toast(p.name, '', 1800);
    }
  }

  private updateSpotBonus() {
    const info = placeInfo(this.spotPlace, this.cond);
    this.session.spotBonus = info.score;
    this.session.sizeMul = info.sizeMul;
    this.session.bossChance = 0.035 * (info.sizeMul > 1 ? 1.5 : 1);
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
    // El freno solo se toca en Realista; en Arcade se ajusta solo.
    this.reel.showBrake = st.mode === 'realista';
    // La etiqueta del carrete solo habla de velocidad en Lobo de Mar.
    document.body.classList.toggle('lobo', st.mode === 'realista');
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
    swipe.onAim = (a) => {
      this.aimPreview = a !== null && s.phase === 'idle' && !this.paused && !this.menu.isOpen ? clamp(a, -AIM_MAX, AIM_MAX) : null;
    };
    swipe.onSwipe = (power, ang) => {
      if (this.paused || this.menu.isOpen) return;
      if (s.phase === 'idle') {
        // El lance sale hacia donde apunta el gesto.
        if (this.tutorial.allows('cast')) this.aim = clamp(ang, -AIM_MAX, AIM_MAX);
        this.doCast(power);
      } else this.doJerk(power);
    };
    // Cambiar de sitio (vista aérea) y cambiar los controles de lado sin entrar en Ajustes.
    this.hud.btnSpot.querySelector('.sp-ic')!.innerHTML = ICON.map;
    this.hud.btnSpot.addEventListener('click', () => (inHarbour(this.spotPlace) ? this.openSpotPicker() : this.openCoastMap()));
    this.hud.btnSide.innerHTML = ICON.swap;
    this.hud.btnSide.addEventListener('click', () => {
      this.save.settings.hand = this.save.settings.hand === 'izquierda' ? 'derecha' : 'izquierda';
      this.applySettings();
      this.hud.toast(this.save.settings.hand === 'izquierda' ? tx('Controles a la izquierda', 'Controls on the left') : tx('Controles a la derecha', 'Controls on the right'), '', 1400);
    });

    this.hud.btnJerk.addEventListener('click', () => this.doJerk(0.65));
    this.hud.btnBreak.addEventListener('click', () => s.breakOff());
    this.hud.btnReelAll.addEventListener('click', () => {
      if (s.phase === 'fishing' && !s.snag && this.tutorial.allows('reel')) this.reelAll = true;
    });
    this.hud.onSkipHour = () => {
      this.gameTime = new Date(this.gameTime.getTime() + 3600_000);
      this.refreshConditions();
      this.hud.toast(tx(`Son las ${this.gameTime.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`, `It's ${this.gameTime.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })}`));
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
      // El Kraken no se saca a pulso: solo con el salabre.
      if (s.isBoss) return this.hud.toast(tx('¡Con el Kraken, salabre obligatorio!', 'With the Kraken, the landing net is a must!'), 'warn', 2000);
      this.landMethod = 'pulso';
      s.land('pulso');
    });
    this.hud.btnSalabre.addEventListener('click', () => {
      if (!this.tutorial.allows('land')) return;
      this.hud.setLanding(false);
      this.hud.toast(tx('Bajando el salabre...', 'Lowering the landing net...'));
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
        this.hud.mentor(tx('¡Arrr, grumete sin blanca! Toma, te presto una jibionera. No la pierdas en las piedras...', "Arrr, penniless deckhand! Here, I'll lend you a jig. Don't lose it on the rocks..."));
        setTimeout(() => this.hud.hideMentor(), 5000);
        writeSave(this.save);
      } else {
        this.hud.toast(tx('No te quedan jibioneras de esas: elige otra en la caja o compra', 'No jigs of that kind left: pick another from the box or buy one'), 'warn', 2600);
        this.menu.open(ownedKeys(this.save.box).length ? 'caja' : 'tienda');
        return;
      }
    }
    this.session.aimDeg = (this.aim * 180) / Math.PI;
    if (this.session.doCast(power)) {
      this.player.castAnim();
      this.audio.cast();
    }
  }

  private doJerk(strength: number) {
    const s = this.session;
    // Con el calamar clavado el tirón no hace nada (solo se pelea con el carrete).
    if (s.phase !== 'fishing') return;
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
      this.hud.toast(tx('Caña calibrada', 'Rod calibrated'), 'good');
    } else this.motion.threshold = this.save.calibThreshold ?? old;
    screen.classList.add('hidden');
    this.paused = false;
  }

  // ---------------------------------------------------------------- bucle

  private refreshConditions() {
    this.cond = computeConditions(this.gameTime);
    this.session.cond = this.cond;
    this.hud.setClock(this.gameTime);
    this.hud.setWind(windName(this.cond.windFrom), this.cond.windKn, this.cond.windFrom, this.session.spot.facing);
    this.hud.setMoon(this.cond.moonPhase);
    if (this.spotPlace) this.updateSpotBonus();
  }

  /** Lo que el barco toma prestado de la costa: carrete, pelea, picada y sonidos (ver boat/kit.ts). */
  /** Ficha de captura (Soltar, Lonja, Cocina) y su cobro: la usan la costa y el barco. */
  private catchFlow(c: Catch, done: () => void) {
    c.method ??= 'costa';
    c.mode ??= this.save.settings.mode;
    // Sitio y jibionera (para el cuaderno y la tarjeta de compartir). En barco no hay puesto de costa.
    if (c.method === 'costa') {
      c.spot ??= this.spotPlace.name;
      const tk = this.session.tackle;
      c.jig ??= `${brandName(tk.jig.brand)} ${tk.jig.model} ${tk.jig.size.toFixed(1)} · ${tk.color.name}`;
    }
    showCatchCard(c, {
      offer: catchOffer(this.save, c),
      cookbook: this.save.cookbook ?? {},
      onSizzle: () => (this.audio as unknown as { sizzle?: () => void }).sizzle?.(),
      seen: this.save.catches.length,
      sfx: (k) => {
        if (k === 'stamp') this.audio.stamp();
        else if (k === 'fanfare') this.audio.fanfare();
        else if (k === 'coins') this.audio.coins();
        else this.audio.splash();
      },
      onDecide: (fate, recipe) => {
        const out = decideCatch(this.save, c, fate, recipe);
        if (out.rep.delta) this.applyRep(out.rep);
        const why =
          out.fate === 'sell' ? (c.boss ? tx('el Kraken, vendido en la lonja', 'the Kraken, sold at the market') : tx('vendido en la lonja', 'sold at the fish market'))
          : out.dish ? tx('Plato del día', 'dish of the day')
          : tx('receta nueva', 'new recipe');
        if (out.coins > 0) this.earn(out.coins, why);
        this.save.catches.push(c);
        writeSave(this.save);
        syncBuffChip(this.save.buff);
        return out;
      },
      onCookBonus: (coins, perfect) => {
        if (coins > 0) this.earn(coins, tx('propina del Capitán', "the Captain's tip"));
        if (perfect && this.save.buff) this.save.buff.left += 1;
        writeSave(this.save);
        syncBuffChip(this.save.buff);
      },
      onDone: () => done(),
    });
  }

  boatKit(): BoatKit {
    return {
      reel: this.reel,
      fightHud: this.fightHud,
      audio: this.audio,
      arcade: this.save.settings.mode === 'arcade',
      strikeHint: (t, k) => this.hud.setStrikeHint(t, k),
      flashBite: () => this.hud.flashBite(),
      vibrate: (p) => this.vibrate(p),
      onCatch: (c, done) => this.boatCatch(c, done),
      boatSave: () => ensureBoat(this.save),
      coins: () => this.save.doblones,
      earn: (n, why) => this.earn(n, why),
      spend: (n) => {
        if (this.save.doblones < n) return false;
        this.save.doblones -= n;
        this.hud.setCoins(this.save.doblones);
        writeSave(this.save);
        return true;
      },
      persist: () => writeSave(this.save),
      reputation: (delta, why) => this.applyRep({ delta, reason: why }),
    };
  }

  /** Captura hecha en barco: ficha de costa por encima de la pantalla del barco. */
  private boatCatch(c: Catch, done: () => void) {
    document.body.classList.add('boat-card');
    const finish = () => {
      document.body.classList.remove('boat-card');
      done();
    };
    if (c.relic) {
      // Tesoro del fondo: doblones (cofre o anticuario) y a la vitrina del cuaderno. No es una captura.
      const id = c.relic;
      const relics = (this.save.relics ??= {});
      const nth = (relics[id] ?? 0) + 1;
      showRelicCard(c, nth, () => {
        relics[id] = nth;
        const coins = c.relicCoins ?? 0;
        if (id === 'cofre') this.save.chestCoins = (this.save.chestCoins ?? 0) + coins;
        if (coins > 0) this.earn(coins, id === 'cofre' ? tx('cofre del fondo', 'sunken chest') : tx('tesoro del fondo', 'sunken treasure'));
        writeSave(this.save);
        finish();
      });
      return;
    }
    if (c.trash) {
      const t = TRASH[c.trash];
      showTrashCard(c, () => {
        this.save.cleaned++;
        this.applyRep({ delta: 1, reason: tx('mar más limpio', 'cleaner sea') });
        this.earn(t.reward, tx('mar más limpio', 'cleaner sea'));
        writeSave(this.save);
        finish();
      });
      return;
    }
    // Doblete o triplete: los otros calamares van directos a la lonja (y al cuaderno).
    const extra = c.extra ?? [];
    if (extra.length) {
      let coins = 0;
      for (const g of extra) {
        const x: Catch = { ...c, weightG: g, mantleCm: +(c.mantleCm * Math.cbrt(g / Math.max(1, c.weightG))).toFixed(1), extra: undefined, combo: 0 };
        coins += catchOffer(this.save, x).sell;
        this.save.catches.push(x);
      }
      if (coins > 0) this.earn(coins, extra.length > 1 ? tx('dos calamares más a la lonja', 'two more squid to the market') : tx('el otro calamar, a la lonja', 'the other squid, to the market'));
    }
    this.catchFlow({ ...c, extra: undefined }, finish);
  }

  /** Para el render del puerto (mientras se juega en barco). */
  suspend() {
    this.suspended = true;
    this.syncLoop();
  }

  resume() {
    this.suspended = false;
    this.syncLoop();
  }

  private suspended = false;
  private loopOn = false;
  private loopWatch = false;
  /** Último toque/gesto del jugador (para subir a 60 fps mientras maneja la caña). */
  private lastInput = 0;
  private loopLast = 0;
  private loopAcc = 0;
  private readonly loopFn = () => this.loopTick();

  start() {
    void this.world.whenReady();
    this.suspended = false;
    if (!this.loopWatch) {
      this.loopWatch = true;
      // Página oculta, o el puerto tapado por una pantalla opaca (mapa, selector de puesto, carga):
      // el bucle de dibujo se PARA del todo (ni siquiera se despierta en cada refresco de pantalla).
      // El lienzo conserva la última imagen.
      document.addEventListener('visibilitychange', () => this.syncLoop());
      new MutationObserver(() => this.syncLoop()).observe(document.body, { attributes: true, attributeFilter: ['class'] });
      const touched = () => (this.lastInput = performance.now());
      for (const ev of ['pointerdown', 'pointermove', 'touchmove']) window.addEventListener(ev, touched, { passive: true, capture: true });
    }
    this.syncLoop();
  }

  private syncLoop() {
    const engine = this.world.engine;
    // «home-on»: el puerto (menú principal) se ve con su propia imagen de fondo; la costa no hace falta.
    const want = !this.suspended && !document.hidden && !document.body.classList.contains('scene-covered') && !document.body.classList.contains('home-on');
    if (want === this.loopOn) return;
    this.loopOn = want;
    if (want) {
      this.loopLast = performance.now();
      this.loopAcc = 0;
      engine.runRenderLoop(this.loopFn);
    } else engine.stopRenderLoop(this.loopFn);
  }

  /**
   * Fotogramas por segundo. Como mucho 60 (en pantallas de 90/120 Hz el móvil trabajaría el doble y se
   * calentaría). En móvil, 30 cuando no pasa nada rápido (portada, puerto, menús, esperando con la
   * jibionera quieta) y 60 al lanzar, al pelear, al sacar y mientras el jugador toca o da tirones.
   * Con gráficos ligeros, siempre 30.
   */
  private fpsCap(now: number): number {
    if (!IS_MOBILE) return 61;
    if (this.demo || this.paused || this.save.settings.quality === 'baja' || this.menu.isOpen) return 31;
    const ph = this.session.phase;
    const fast = ph === 'casting' || ph === 'fight' || ph === 'landing' || this.reel.active || this.hitStop > 0 || this.slowT > 0 || now - this.lastInput < 2500;
    return fast ? 61 : 31;
  }

  private loopTick() {
    // Mientras carga (detrás de la cortina de la portada) no se dibuja: así los shaders y las
    // texturas se preparan antes, sin pelearse con fotogramas que nadie ve.
    const now = performance.now();
    this.loopAcc += now - this.loopLast;
    this.loopLast = now;
    if (!this.world.ready) return;
    if (this.loopAcc < 1000 / this.fpsCap(now)) return;
    const dt = Math.min(0.05, this.loopAcc / 1000);
    this.loopAcc = 0;
    this.frame(dt);
    this.world.render();
  }

  private frame(dt: number) {
    const s = this.session;
    // Pausa de impacto (tiempo parado) y cámara lenta puntual: afectan a la simulación y a lo que se ve.
    let fxK = 1;
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      fxK = 0;
    } else if (this.slowT > 0) {
      this.slowT -= dt;
      fxK = this.slowK;
    }
    const vdt = this.demo ? dt : dt * Math.max(0.05, fxK);
    if (!this.paused) {
      this.gameTime = new Date(this.gameTime.getTime() + dt * 1000 * TIME_SCALE);
      this.condT += dt;
      if (this.condT > 1) {
        this.condT = 0;
        this.refreshConditions();
      }
      if (!this.demo) {

      if (!this.tutorial.allows('reel') && this.reel.active) this.reel.stop();
      let speed = this.reel.update(dt);
      // Recoger todo: rápido (sin aburrir) hasta que llega, se engancha o pica algo.
      if (this.reelAll) {
        if (s.phase !== 'fishing' || s.snag || s.grabbed || this.reel.active) this.reelAll = false;
        else {
          speed = 6;
          this.reel.turns += (speed / 0.75) * dt;
        }
      }
      const canReel = !this.menu.isOpen && this.tutorial.allows('reel');
      s.setReel(canReel ? speed : 0);
      // Pelea: lo que cuenta es si el dedo está puesto (y en Lobo de Mar, la velocidad elegida).
      s.reelHeld = canReel && this.reel.active;
      s.reelSet = this.reel.setNorm;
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
      // Red de seguridad de la pelea (Arcade): cámara lenta un instante.
      const timeK = this.tutorial.timeScale * s.slowMo * fxK;
      let left = dt * timeK;
      while (left > 1e-6) {
        const step = Math.min(1 / 60, left);
        events.push(...s.update(step));
        left -= step;
      }
      for (const e of events) this.handle(e);
      // Chicharra: un clic por cada ~1 cm de hilo que suelta el freno (rápido si el calamar tira y el freno va suave).
      this.dragClicks += (s.dragSlip * dt * timeK) / 0.011;
      let n = 0;
      while (this.dragClicks >= 1 && n++ < 6) {
        this.dragClicks -= 1;
        this.audio.dragClick();
      }
      if (this.dragClicks > 6) this.dragClicks = 0;
      if (this.started) this.tutorial.update(dt, s, events);
      }
      this.updateNpcs(dt);
    }

    this.world.update(vdt, this.cond);
    this.audio.update({ windKn: this.cond.windKn, night: this.cond.night, waveAmp: this.world.waveAmp });
    this.updateCamera(dt);
    // Si no hace nada con la jibionera recogida, se sienta en la caja a rebuscar.
    this.idleT = s.phase === 'idle' && Math.abs(this.reel.speed) < 0.01 ? this.idleT + dt : 0;
    this.updateMove(dt);
    if (this.demo) this.driveNpc(this.demoNpc, dt, true);
    else {
      this.player.setIdle(this.idleT > 9);
      this.player.update(vdt, this.rigView(), this.cond.night);
      // Mucho rato sin lanzar: el Capitán protesta (una vez por cada rato parado).
      if (this.idleT < 1) this.idleQuip = false;
      else if (!this.idleQuip && this.idleT > 32 && this.started && !this.paused && !this.menu.isOpen && !this.tutorial.active && document.getElementById('catchCard')?.classList.contains('hidden') && !document.body.classList.contains('scene-covered')) {
        this.idleQuip = true;
        fx.quip(capLine('idle'), { mood: 'grumpy' });
      }
    }
    // Si saluda al vecino, el vecino le devuelve el saludo.
    if (this.player.actKind === 'wave') {
      this.waveReply += dt;
      if (this.waveReply > 0.9 && this.waveReply - dt <= 0.9) this.npcs[0]?.angler.wave(1);
    } else this.waveReply = 0;
    this.visor.draw(dt, s, this.knowledge);
    this.updateStatus(dt);
  }

  private vibrate(pattern: number | number[]) {
    if (this.save.settings.vibration && 'vibrate' in navigator) navigator.vibrate(pattern);
  }

  private handle(e: SimEvent) {
    const h = this.hud;
    this.fightHud.onEvent(e);
    switch (e.type) {
      case 'cast':
        this.applyCookBuff(); // WP3: efecto «barriga llena» para este lance y su pelea
        break;
      case 'splash':
        this.audio.splash();
        this.checkLanding(e.x);
        break;
      case 'bottom': {
        this.vibrate(15);
        const known = this.knowledge.featureAt(e.x);
        if (known === 'roca') h.toast(tx('Toca fondo en zona de piedras: ¡peligro de enroque!', 'Bottom on rocks: risk of snagging!'), 'warn', 2400);
        else if (known === 'posidonia') h.toast(tx('Toca fondo en el alguero: ojo, se engancha y coge algas', 'Bottom in the weed bed: careful, it snags and picks up weed'), 'warn', 2400);
        else h.toast(tx('Toca fondo', 'Bottom'), '', 1400);
        if (this.session.spot.mixed && !this.warnedMixed) {
          this.warnedMixed = true;
          h.mentor(tx('¡Ojo, grumete! Aquí el fondo es mixto: piedras y algueros, como los arrecifes de las Antillas. Si arrastras la jibionera por el fondo te vas a enrocar. Despega en cuanto toque y trabaja a media agua.', 'Careful, deckhand! The bottom here is mixed: rocks and weed beds, like the reefs of the Antilles. Drag the jig along the bottom and you will snag. Lift it as soon as it touches and work mid-water.'));
          setTimeout(() => h.hideMentor(), 7000);
        }
        break;
      }
      case 'snag':
        this.audio.snap();
        this.vibrate([80, 40, 80]);
        h.toast(SNAG_TXT.snag(e.kind), 'bad', 2000);
        if (!this.tutorial.active) fx.quip(capLine('snag'), { mood: 'laugh', gap: 25000 });
        this.knowledge.revealFeature(e.x, e.kind);
        this.saveKnowledgeSoon(true);
        break;
      case 'unsnag':
        this.vibrate(30);
        h.toast(tx('¡Se ha soltado! Jibionera libre', 'It came free! Jig saved'), 'good');
        break;
      case 'snagBreak':
        this.audio.snap();
        h.toast(SNAG_TXT.lost(e.kind), 'bad', 2600);
        this.audio.sadTrombone();
        fx.quip(capLine('lostJig'), { mood: 'grumpy', force: true });
        this.applyRep(LOST_JIG);
        this.loseJig();
        break;
      case 'weed':
        h.toast(tx('Sale con algas: así no pesca. Recoge y límpiala', 'It comes up with weed: it will not fish like that. Reel in and clean it'), 'warn', 2600);
        this.knowledge.revealFeature(e.x, 'posidonia');
        this.saveKnowledgeSoon(true);
        break;
      case 'weedClean':
        h.toast(tx('Le quitas las algas a la jibionera', 'You clean the weed off the jig'), '', 1800);
        break;
      case 'bite':
        this.audio.bite();
        h.flashBite();
        this.vibrate([60, 40, 60]);
        // Rótulo rápido en vez de un aviso que se queda encima de la pelea.
        fx.pop(tx('¡Picada!', 'Bite!'), 'orange', 24);
        break;
      case 'hooked':
        this.audio.hook();
        this.vibrate(120);
        // Pausa de impacto y «punch» de cámara (no con basura: no tira).
        if (!e.trash) {
          this.hitStop = 0.08;
          this.camPunch = 1;
        }
        this.player.setCatchModel(e.trash ?? 'squid', this.session.fight?.squid.weightG);
        if (e.trash) {
          h.toast(tx('Algo pesa... pero no tira. ¿Basura del fondo?', 'Something heavy... but it does not pull. Rubbish from the bottom?'), 'warn', 2600);
          break;
        }
        if (e.boss) {
          // Jefe: aviso a pantalla completa, temblor y vibración larga.
          const b = document.getElementById('bossBanner')!;
          b.classList.remove('hidden', 'show');
          void b.offsetWidth;
          b.classList.add('show');
          setTimeout(() => b.classList.add('hidden'), 2600);
          fx.shake(3);
          fx.flash('red', 0.5);
          this.vibrate([200, 80, 200, 80, 300]);
          this.player.setCatchModel('squid', this.session.fight?.squid.weightG);
        } else {
          // Pantalla limpia para la pelea: fuera los avisos de antes y un rótulo que se va solo.
          h.clearToasts();
          const n = e.count ?? 1;
          if (n > 1) {
            fx.banner({ kicker: tx('¡Dos calamares a la vez!', 'Two squid at once!'), title: n > 2 ? tx('¡Triplete!', 'Hat-trick!') : tx('¡Doblete!', 'Double!'), kind: 'gold', rays: true, ms: 1500 });
            fx.shake(1);
          } else fx.pop(e.auto ? tx('¡Se ha clavado solo!', 'It hooked itself!') : tx('¡Clavado!', 'Hooked!'), 'green', 24);
          // Si es de los grandes de su especie, el Capitán se emociona.
          const w = this.session.fight?.squid.weightG ?? 0;
          const sp = e.species ? SPECIES[e.species] : null;
          if (sp && !this.tutorial.active && w > sp.weightG[0] + (sp.weightG[1] - sp.weightG[0]) * 0.55) {
            fx.shake(2);
            setTimeout(() => fx.quip(capLine('hookedBig'), { mood: 'proud', force: true, ms: 2600 }), 900);
          }
        }
        this.visor.ink(this.session.jig.x, this.session.jig.y);
        break;
      case 'bossInk': {
        // Nube de tinta que tapa la pantalla un momento y arrancada brutal.
        const inkEl = document.getElementById('inkFx')!;
        inkEl.classList.remove('on');
        void inkEl.offsetWidth;
        inkEl.classList.add('on');
        fx.burst(innerWidth / 2, innerHeight * 0.5, 'ink', 16, 220);
        h.toast(tx('¡Tinta! No lo ves: escucha los avisos', 'Ink! You cannot see it: listen for the warnings'), 'bad', 2400);
        this.vibrate([80, 40, 160]);
        this.audio.ink();
        break;
      }
      case 'missed':
        this.audio.lost();
        h.toast(tx('Fallada...', 'Missed...'), 'bad');
        if (!this.tutorial.active) fx.quip(capLine('missed'), { mood: 'laugh', gap: 20000 });
        break;
      case 'dropped':
        h.toast(tx('La ha soltado', 'It let go'), 'bad');
        break;
      case 'jet':
        this.vibrate(30);
        break;
      // Pelea: el anillo, la silueta, el rótulo y el combo los pinta FightHud; aquí, sonido y vibración.
      // Sin vibración (iOS) cada aviso se entiende igual: suena distinto y se ve.
      case 'warn':
        if (e.kind === 'jet') {
          this.audio.warnJet();
          this.vibrate(25);
        } else {
          this.audio.warnCome();
          this.vibrate([10, 30, 10]);
        }
        break;
      case 'perfect':
        this.audio.perfect(e.combo);
        this.vibrate(e.strike ? [30, 20, 120] : 15);
        break;
      case 'tornArm':
        this.audio.tornArm();
        this.vibrate([80, 40, 80]);
        h.toast(tx('¡Le has arrancado un brazo! Suéltalo en las arrancadas', 'You tore off an arm! Let go when it runs'), 'bad', 2600);
        break;
      case 'exhausted':
        this.audio.exhausted();
        this.vibrate([20, 20, 20, 20, 60]);
        break;
      case 'bossPhase':
        if (e.n === 3) {
          this.audio.fury();
          this.vibrate([60, 30, 60, 30, 120]);
          fx.shake(3);
          fx.flash('red', 0.45);
          fx.banner({ kicker: tx('Ojo, doble arrancada', 'Watch out, double run'), title: tx('¡Furia final!', 'Final fury!'), kind: 'red', ms: 1600, size: 's', y: 22 });
        }
        break;
      case 'rescue':
        this.vibrate([40, 30, 40]);
        if (e.cue === 'jet') this.audio.warnJet();
        else this.audio.warnCome();
        break;
      case 'trashLost':
        h.toast(tx('Se ha desprendido y vuelve al fondo', 'It came off and sinks back'), 'bad');
        break;
      case 'tear':
        this.audio.lost();
        this.audio.sadTrombone();
        h.toast(tx('Se ha rajado. Suelta el carrete en las arrancadas', 'It tore free. Let go of the reel when it runs'), 'bad', 3200);
        break;
      case 'unhooked':
        this.audio.lost();
        h.toast(tx('Hilo flojo: la jibionera no tiene muerte. Recoge cuando se deje traer', 'Slack line: a jig has no barb. Reel when it comes easy'), 'bad', 3200);
        break;
      case 'lineBreak':
        this.audio.snap();
        h.toast(tx('¡Se ha partido el bajo!', 'The leader snapped!'), 'bad');
        this.audio.sadTrombone();
        fx.shake(1);
        this.applyRep(LOST_JIG);
        this.loseJig();
        break;
      case 'surface': {
        const f = this.session.fight;
        const boss = !!f?.boss;
        // Grumete: se resalta la opción aconsejada. Con el Kraken, solo salabre.
        const recommend = this.session.arcade && f && !f.trash ? (boss || f.W > 0.35 ? 'salabre' : 'pulso') : null;
        h.setLanding(true, { boss, recommend });
        if (boss) h.toast(tx('¡Arriba! Con el Kraken, salabre obligatorio', 'Up it comes! With the Kraken, use the landing net'), 'warn', 2600);
        this.vibrate([30, 30, 80]);
        // Cámara lenta al salir del agua.
        this.slowK = 0.4;
        this.slowT = boss ? 0.8 : 0.4;
        break;
      }
      case 'landFail':
        this.netStart = -1;
        this.player.setNet(null);
        h.setLanding(false);
        this.audio.lost();
        h.toast(tx('Se ha soltado al sacarlo', 'It fell off while landing'), 'bad');
        break;
      case 'landed': {
        h.setLanding(false);
        this.resultStart = performance.now();
        this.audio.landed();
        this.vibrate([30, 30, 80]);
        const c = e.catch;
        if (c.trash) {
          const t = TRASH[c.trash];
          fx.banner({ kicker: tx('Sale del agua...', 'Up comes...'), title: t.name, sub: tx('¿Esto se come?', 'Is this edible?'), kind: 'blue', size: 's', ms: 1500 });
          fx.burst(innerWidth / 2, innerHeight * 0.45, 'drop', 12, 120);
          setTimeout(() => {
            showTrashCard(c, () => {
              this.save.cleaned++;
              this.applyRep({ delta: 1, reason: tx('puerto más limpio', 'cleaner harbour') });
              this.earn(t.reward, tx('puerto más limpio', 'cleaner harbour'));
              this.session.finishCatch();
              this.netStart = -1;
              this.player.setNet(null);
            });
          }, 1500);
          break;
        }
        // Con tintazo en la cara, la ficha espera un poco para que se lea la gracia del Capitán.
        const inked = this.landedFx(c);
        this.knowledge.addMark({ x: c.x, depth: c.depth, weightG: c.weightG, species: c.species });
        this.saveKnowledgeSoon(true);
        setTimeout(() => {
          // WP3: tres destinos (Soltar, Lonja, Cocina). Lo cobrado se suma al decidir; la partida
          // sigue al cerrar la ficha (tras la tarjeta de cocina, si se ha cocinado).
          this.catchFlow(c, () => {
            this.session.finishCatch();
            this.netStart = -1;
            this.player.setNet(null);
            this.maybeProInvite();
          });
        }, inked ? 2700 : 1500);
        break;
      }
      case 'retrieved':
        this.vibrate(10);
        break;
    }
  }

  /**
   * Captura fuera del agua: rótulo con su clase («Tapa de bar», «Monstruo marino»...), peso, gotas y
   * temblor según el tamaño. Con el Kraken, todo a lo grande. Y a veces, tintazo en la cara al sacarlo a pulso.
   */
  private landedFx(c: Catch): boolean {
    const sp = SPECIES[c.species];
    const cls = sizeClass(c.weightG, sp.weightG, isUndersize(c), c.boss);
    const cx = innerWidth / 2;
    const cy = innerHeight * 0.42;
    if (c.boss) {
      fx.banner({ kicker: tx('Captura legendaria', 'Legendary catch'), title: tx('¡Kraken derrotado!', 'Kraken defeated!'), sub: `${c.weightG.toLocaleString(LOCALE)} g`, kind: 'gold', rays: true, size: 'l', ms: 2400 });
      fx.flash('gold', 0.6);
      fx.shake(3);
      fx.burst(cx, cy, 'confetti', 30, 230);
      fx.burst(cx, cy, 'star', 14, 160);
      this.audio.fanfare(true);
      return false;
    }
    const epic = cls.id === 'beast' || cls.id === 'monster';
    fx.banner({ kicker: cls.name, title: `${c.weightG.toLocaleString(LOCALE)} g`, sub: sp.common, kind: cls.id === 'tiny' ? 'blue' : epic ? 'gold' : 'green', rays: epic, size: cls.id === 'monster' ? 'l' : 'm', ms: 1450 });
    fx.burst(cx, cy, 'drop', epic ? 18 : 10, epic ? 170 : 120);
    if (epic) {
      fx.burst(cx, cy, 'star', 12, 150);
      fx.shake(cls.id === 'monster' ? 2 : 1);
      this.audio.fanfare();
    }
    // Tintazo: los calamares sacados a pulso a veces disparan tinta a la cara (para reírse un rato).
    if (this.landMethod === 'pulso' && !this.tutorial.active && Math.random() < 0.3) {
      setTimeout(() => {
        fx.inkSplat();
        this.audio.splat();
        this.vibrate([20, 20, 60]);
        fx.quip(capLine('inkFace'), { mood: 'laugh', force: true });
      }, 350);
      return true;
    }
    return false;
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
    this.hud.toast(f === 'roca' ? tx('Cerca del fondo y hay piedras: ¡sube!', 'Close to the bottom and there are rocks: lift!') : tx('Cerca del alguero: ¡sube!', 'Close to the weed bed: lift!'), 'warn', 2000);
    this.vibrate([15, 30, 15]);
  }

  private applyRep(ch: { delta: number; reason: string }) {
    const before = this.rep.title;
    this.rep.apply(ch);
    this.save.reputation = this.rep.value;
    writeSave(this.save);
    this.hud.setReputation(this.rep.value, this.rep.title);
    if (ch.delta !== 0) this.hud.toast(tx(`${ch.delta > 0 ? '+' : ''}${ch.delta} reputación · ${ch.reason}`, `${ch.delta > 0 ? '+' : ''}${ch.delta} reputation · ${ch.reason}`), ch.delta > 0 ? 'good' : 'bad', 3200);
    if (this.rep.title !== before) {
      // Cambio de rango: rótulo grande (ascenso con fanfarria; degradado, con trombón) y el Capitán opina.
      const up = ch.delta > 0;
      setTimeout(() => {
        fx.banner({ kicker: up ? tx('¡Ascenso!', 'Promoted!') : tx('Degradado', 'Demoted'), title: this.rep.title, sub: tx('en el muelle ya te llaman así', 'that is what the quay calls you now'), kind: up ? 'gold' : 'red', rays: up, ms: 2400 });
        if (up) {
          fx.burst(innerWidth / 2, innerHeight * 0.4, 'confetti', 22, 190);
          this.audio.fanfare();
        } else this.audio.sadTrombone();
        setTimeout(() => fx.quip(capLine(up ? 'rankUp' : 'rankDown'), { mood: up ? 'proud' : 'grumpy', force: true }), 1800);
      }, 700);
    }
  }

  // ---------------------------------------------------------------- vecinos

  private updateNpcs(dt: number) {
    // Los vecinos están en el muelle del puerto.
    if (this.world.sceneKind !== 'puerto') return;
    for (const n of this.npcs) this.driveNpc(n, dt, false);
  }

  /** Un pescador que pesca solo (los vecinos, y el jugador en la portada). quiet: sin avisos. */
  private driveNpc(n: Npc, dt: number, quiet: boolean) {
    const act = quiet ? 1.2 : this.session.activity;
    {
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
              if (!quiet) this.hud.toast(tx(`El vecino ${n.side} ha sacado un calamar`, `The angler ${n.side} has landed a squid`), '', 3000);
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
    return this.place(new Vector3(LATERAL, 0.12 + Math.sin(performance.now() / 300) * 0.05, this.session.tip.x + 2.2));
  }

  /** De la escena «canónica» (pescador en x=0 mirando a +z) a su posición y orientación reales. */
  private place(v: Vector3): Vector3 {
    const p = this.spotPlace;
    const r = v.subtract(new Vector3(0, 0, STAND.z));
    return Vector3.TransformCoordinates(r, Matrix.RotationY(p.yaw + this.aimView)).addInPlace(new Vector3(p.x, 0, p.z));
  }

  private simToWorld(x: number, depth: number): Vector3 {
    return this.place(new Vector3(LATERAL, -depth, x));
  }

  /** Línea de un vecino en el agua (de su puntera a donde está su jibionera), si la tiene. */
  private npcLine(n: Npc): [Vector3, Vector3] | null {
    if (!['sink', 'retrieve', 'fight'].includes(n.state)) return null;
    const bx = n.angler.root.position.x + LATERAL;
    return [new Vector3(bx, 0, 0), new Vector3(bx + n.aim * n.z, 0, n.z)];
  }

  /** ¿Un lance a este punto cae en piedras o cruza la línea de un vecino? */
  private landingProblem(p: Vector3): { kind: 'rocks' } | { kind: 'cross'; npc: Npc } | null {
    if (this.world.rocksAt(p.x, p.z)) return { kind: 'rocks' };
    const o = this.place(new Vector3(LATERAL, 0, 0));
    if (this.world.sceneKind !== 'puerto') return null;
    for (const n of this.npcs) {
      const l = this.npcLine(n);
      if (!l) continue;
      const near = Math.hypot(p.x - l[1].x, p.z - l[1].z) < 4;
      if (near || segmentsCross(o.x, o.z, p.x, p.z, l[0].x, l[0].z, l[1].x, l[1].z)) return { kind: 'cross', npc: n };
    }
    return null;
  }

  private checkLanding(simX: number) {
    const s = this.session;
    if (!this.save.tutorialDone) return;
    const prob = this.landingProblem(this.simToWorld(simX, 0));
    if (!prob) return;
    s.abortCast();
    this.reelAll = false;
    this.vibrate([30, 40, 30]);
    if (prob.kind === 'rocks') {
      this.hud.toast(tx('¡A las piedras! La sacas de milagro, sin perderla', 'Onto the rocks! You free it by a miracle'), 'bad', 3000);
      this.applyRep({ delta: -3, reason: tx('lance a las piedras', 'cast onto the rocks') });
    } else {
      const n = prob.npc;
      n.angler.wave(n.angler.root.position.x < this.spotPlace.x ? 1 : -1);
      this.hud.toast(tx(`Vecino ${n.side}: «¡Eh, que me cruzas la línea!»`, `Neighbour: "Hey, you're crossing my line!"`), 'bad', 3200);
      this.applyRep({ delta: -4, reason: tx('cruzar la línea de otro', "crossing someone's line") });
      fx.quip(capLine('neighbourLine'), { mood: 'laugh', gap: 15000 });
    }
  }

  /** Andar por el muelle y apuntar (solo con la jibionera recogida). */
  /** Cabos de fondeo que cruzan la línea de lance desde este puesto y con esta puntería (en distancia de la simulación). */
  private updateRopes() {
    const p = this.spotPlace;
    const a = p.yaw + this.aimView;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const out: number[] = [];
    for (const r of this.world.ropes) {
      const dx = r.x - p.x;
      const dz = r.z - p.z;
      const lx = dx * ca - dz * sa;
      const lz = dx * sa + dz * ca + STAND.z;
      if (Math.abs(lx - LATERAL) < 1.1 && lz > 2) out.push(lz);
    }
    this.session.ropes = out;
  }

  private updateMove(dt: number) {
    const s = this.session;
    const canMove = s.phase === 'idle' && !this.paused && !this.menu.isOpen && this.save.tutorialDone;
    const want = s.phase === 'idle' && this.aimPreview !== null ? this.aimPreview : this.aim;
    this.aimView += (want - this.aimView) * Math.min(1, dt * 10);
    this.player.yaw = this.spotPlace.yaw + this.aimView;
    this.world.setFocus(this.spotPlace.x, this.spotPlace.z, this.player.yaw);
    this.updateRopes();
    this.hud.btnSpot.classList.toggle('hidden', !canMove);
    // Marca de apuntar.
    const show = this.aimPreview !== null && s.phase === 'idle';
    this.aimMarker.setEnabled(show);
    if (show) {
      const p = this.simToWorld(AIM_PREVIEW_M, 0);
      p.y = 0.08;
      this.aimMarker.position.copyFrom(p);
      const bad = !!this.landingProblem(p);
      this.aimMat.emissiveColor.set(bad ? 1 : 1, bad ? 0.3 : 0.85, bad ? 0.25 : 0.4);
      const k = 1 + Math.sin(performance.now() / 160) * 0.08;
      this.aimMarker.scaling.set(k, 1, k);
    }
  }

  private rigView(): RigView {
    const s = this.session;
    const tip = this.player.tip();
    const lead = s.tackle.leaderLen;
    let end: Vector3;
    let knot: Vector3 | null = null;
    let knotUnder = false;
    let knotVis = 0;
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
          const quay = this.place(new Vector3(LATERAL - 0.4, 2.7, 0.5));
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
          // Se ve el starlite en el agua cuando ya está cerca (y no muy hondo): ya casi está.
          const near = s.jig.x - s.tip.x;
          knotVis = clamp(1 - (near - 6) / 10, 0, 1) * clamp(1.25 - depth / 8, 0.4, 1);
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
    return { end, slack, bend, knot, knotUnderwater: knotUnder, knotVis, jigInAir, squidHanging: squid, reelTurns: this.reel.turns, windSide: -cross * 0.05 };
  }

  private camPos = new Vector3(1.0, 4.0, -2.7);
  /** Al cambiar de sitio (con fundido) la cámara salta directamente. */
  private snapCam = false;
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
      // Pelea: cámara más baja y cerca, mirando a donde está el calamar (más tensión).
      if (s.phase === 'fight') {
        pos = new Vector3((zurdo ? -0.85 : 0.85), 4.3, -2.2);
        target = new Vector3(0.1, -1.5, clamp(s.jig.x * 0.7, 8, 24));
      }
    }
    pos = this.place(pos);
    target = this.place(target);
    const breathe = Math.sin(performance.now() / 1800) * 0.03;
    const k = this.snapCam ? 1 : 1 - Math.exp(-3 * dt);
    this.snapCam = false;
    this.camPos = Vector3.Lerp(this.camPos, pos.add(new Vector3(0, breathe, 0)), k);
    this.camTarget = Vector3.Lerp(this.camTarget, target, k);
    this.world.camera.position.copyFrom(this.camPos);
    this.world.camera.setTarget(this.camTarget);
    // «Punch» al clavar: FOV −3 % y vuelta en 200 ms.
    if (this.camPunch > 0) {
      const cam = this.world.camera;
      if (!this.baseFov) this.baseFov = cam.fov;
      this.camPunch = Math.max(0, this.camPunch - dt / 0.2);
      cam.fov = this.baseFov * (1 - 0.03 * this.camPunch);
      if (this.camPunch === 0) this.baseFov = 0;
    }
  }

  private lastFightT = '';
  private updateStatus(dt = 1 / 60) {
    const s = this.session;
    let html = '';
    switch (s.phase) {
      case 'idle':
        // La starlite se coloca sola a un palmo de la puntera.
        html = tx('<span class="ok">Starlite a un palmo</span> · ¡lanza!', '<span class="ok">Starlite a hand span out</span> · cast!');
        break;
      case 'casting':
        html = tx('Lanzando...', 'Casting...');
        break;
      case 'fishing': {
        const parts: string[] = [];
        if (s.snag) parts.push(`<span class="bad">${SNAG_TXT.state(s.snag.kind)}</span> · ${tx('tirones, deja de recoger o rompe', 'jerk, stop reeling or break off')}`);
        else if (s.grabbed) parts.push(tx('<span class="warn">¡La tiene! ¡Clava!</span>', '<span class="warn">It has it! Strike!</span>'));
        else if (s.onBottom) parts.push(tx('En el fondo', 'On the bottom'));
        else if (s.reel > 0.05) parts.push(tx(`Recogiendo ${s.reel.toFixed(1)} m/s${s.tooFastNow ? ' <span class="bad">(muy rápido)</span>' : ''}`, `Reeling ${s.reel.toFixed(1)} m/s${s.tooFastNow ? ' <span class="bad">(too fast)</span>' : ''}`));
        else parts.push(tx(`Cayendo · ${Math.floor(s.fallT)} s`, `Sinking · ${Math.floor(s.fallT)} s`));
        if (s.slack > 1.2 && !s.snag) parts.push(tx('<span class="warn">hilo flojo</span>', '<span class="warn">slack line</span>'));
        html = parts.join(' · ');
        break;
      }
      case 'fight': {
        const v = s.fightView;
        if (!v) break;
        const st = v.state;
        html =
          v.tau > v.good[1]
            ? `<span class="bad">${st === 'arrancada' || st === 'avisoJet' ? tx('¡Estira! Suelta el carrete', 'It is running! Let go of the reel') : tx('¡Demasiada tensión, que se raja!', 'Too much tension, it will tear!')}</span>`
            : v.tau < v.good[0] && !v.trash
              ? tx('<span class="bad">¡Hilo flojo! Recoge</span>', '<span class="bad">Slack line! Reel in</span>')
              : st === 'avisoJet'
                ? tx('<span class="warn">Se encoge: ¡suelta!</span>', '<span class="warn">It tenses up: let go!</span>')
                : st === 'arrancada'
                  ? tx('<span class="warn">Estira: deja que cante el freno</span>', '<span class="warn">Running: let the drag sing</span>')
                  : st === 'avisoViene'
                    ? tx('<span class="warn">Se gira: ¡recoge!</span>', '<span class="warn">It turns: reel in!</span>')
                    : st === 'agotado'
                      ? tx('<span class="ok">¡Agotado! ¡Ahora!</span>', '<span class="ok">Exhausted! Now!</span>')
                      : tx('<span class="ok">Tensión buena</span>', '<span class="ok">Good tension</span>');
        html += ` · ${v.distM.toFixed(0)} m`;
        break;
      }
      case 'landing':
        html = tx('En superficie', 'At the surface');
        break;
      case 'result':
        html = '';
        break;
    }
    this.hud.setStatus(html);
    // Enganchado: barra de cuánto falta para que rompa. En la pelea manda el anillo del carrete.
    this.hud.setTension(s.snag ? s.snagTensionN : null);
    this.hud.btnBreak.classList.toggle('hidden', !s.snag);
    this.hud.btnReelAll.classList.toggle('hidden', s.phase !== 'fishing' || !!s.snag || s.grabbed || this.reelAll);
    // Picada: anillo que se cierra (dorado = ventana de clavada perfecta).
    const strikeK = s.grabT / s.perfectStrikeWin;
    this.hud.setStrikeHint(
      s.phase === 'fishing' && s.grabbed
        ? this.useMotion
          ? tx('¡Tirón con el móvil para clavar!', 'Jerk the phone to strike!')
          : s.arcade && strikeK < 1
            ? tx('¡Toca ya: clavada perfecta!', 'Tap now: perfect strike!')
            : tx('¡Toca para clavar!', 'Tap to strike!')
        : null,
      strikeK,
    );
    // Con los sensores el tirón se da con el móvil: el botón sobra.
    // En la pelea tampoco: con el calamar clavado el tirón no hace nada.
    this.hud.btnJerk.classList.toggle('hidden', this.useMotion || s.phase !== 'fishing');
    // El freno patina (la bobina gira al revés) y en la pelea no se toca.
    this.reel.slipping = s.phase === 'fight' && s.dragSlip > 0;
    this.reel.slip = s.phase === 'fight' ? s.dragSlip : 0;
    this.reel.dragLocked = s.phase === 'fight' || s.phase === 'landing';
    // Pelea: anillo de tensión, cabecera con la silueta, rótulo y combo. Pantalla limpia.
    const f = s.fight;
    const v = s.phase === 'fight' ? s.fightView : null;
    const fighting = !!v && !!f && !f.trash;
    document.body.classList.toggle('fighting', fighting);
    document.body.classList.toggle('boss-fight', fighting && !!f?.boss);
    if (this.reel.fightMode && !v) this.reel.invalidate();
    this.reel.fightMode = !!v;
    const ctx = this.fhCtx;
    ctx.arcade = s.arcade;
    ctx.reelSet = this.reel.setNorm;
    ctx.pressing = this.reel.active;
    ctx.perfectWin = (s.arcade ? FIGHT_TUNE.arcade : FIGHT_TUNE.experto).perfectWin;
    this.fightHud.update(dt, v, ctx);
    // En rojo: pulso de vibración y crujido cada 300 ms (el aviso no depende solo de la vista).
    if (v && !v.trash && v.tau > v.good[1]) {
      this.redPulse -= dt;
      if (this.redPulse <= 0) {
        this.redPulse = 0.3;
        this.vibrate(40);
        this.audio.creak();
      }
    } else this.redPulse = 0;
    // Tensión que se nota en los bordes de la pantalla: solo se enciende en peligro (τ por encima de 0,8).
    const ft = fighting ? clamp((s.tensionN - 0.8) / 0.4, 0, 1).toFixed(2) : '0';
    if (ft !== this.lastFightT) document.body.style.setProperty('--fight-t', (this.lastFightT = ft));
  }
}

/** ¿Se cortan los segmentos AB y CD (en el plano)? */
function segmentsCross(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): boolean {
  const o = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  const d1 = o(cx, cz, dx, dz, ax, az);
  const d2 = o(cx, cz, dx, dz, bx, bz);
  const d3 = o(ax, az, bx, bz, cx, cz);
  const d4 = o(ax, az, bx, bz, dx, dz);
  return d1 * d2 < 0 && d3 * d4 < 0;
}
