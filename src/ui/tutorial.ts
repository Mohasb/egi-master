import type { Hud } from './hud';
import { ICON } from './icons';
import { tx } from '../i18n';
import type { FishingSession, SimEvent } from '../sim/fishing';

/**
 * Tutorial guiado: el mentor lleva de la mano. Cada paso señala el control que hay que usar
 * (los demás se apagan), espera a que lo hagas y, si te equivocas, te corrige en el momento.
 * El primer calamar está garantizado: aparece uno decidido y, al picar, el tiempo se para
 * hasta que clavas.
 */

export type TutAction = 'reel' | 'cast' | 'jerk' | 'land' | 'drag';
type Hand = 'tap' | 'up' | 'hold' | 'down' | 'swipe';

export interface TutorialCtx {
  motion: boolean;
  secPerMeter: number;
}

interface Ctl {
  s: FishingSession;
  ev: SimEvent[];
  c: TutorialCtx;
  /** Segundos en este paso. */
  t: number;
  /** Datos libres del paso. */
  d: Record<string, number>;
}

interface Step {
  id: string;
  text: (k: Ctl) => string;
  /** Elementos a señalar (ids del DOM) y gesto de la mano. */
  focus?: (k: Ctl) => { ids: string[]; hand?: Hand } | null;
  allow?: TutAction[] | ((k: Ctl) => TutAction[]);
  /** Devuelve el id del siguiente paso, 'next' o null para seguir aquí. */
  check?: (k: Ctl) => string | null;
  enter?: (k: Ctl) => void;
  /** El tiempo de la simulación (1 normal, 0 parado). */
  timeScale?: number | ((k: Ctl) => number);
  /** Paso de lectura: se avanza tocando el bocadillo. */
  tap?: boolean;
}

/** Mano elegida en Ajustes (game.ts marca el body con .zurdo según save.settings.hand). */
const leftHanded = () => document.body.classList.contains('zurdo');

const has = (k: Ctl, type: SimEvent['type']) => k.ev.some((e) => e.type === type);

const STEPS: Step[] = [
  {
    id: 'intro',
    text: () =>
      tx(`¡Arrr, grumete! Bienvenido a bordo de este muelle. Hoy vamos a robarle al mar su tesoro más tierno: <b>calamares</b>, ¡por todos los krakens! Yo mando y tú obedeces. Todo se maneja con <b>una mano</b>, el pulgar abajo a la ${leftHanded() ? 'izquierda' : 'derecha'}, que la otra es para el ron.`, `Arrr, deckhand! Welcome aboard this quay. Today we rob the sea of its most tender treasure: <b>squid</b>, by all the krakens! I give the orders and you obey. Everything works with <b>one hand</b>, thumb at the bottom ${leftHanded() ? 'left' : 'right'}; the other one is for the rum.`),
    tap: true,
    allow: [],
  },
  {
    id: 'rig',
    text: () =>
      tx('Te he dejado la <b>starlite</b> (la lucecita verde) <b>a un palmo de la puntera</b>, grumete. Así sale bien el lance. El <b>carrete</b> es para recoger: mientras lo mantienes pulsado, recoge; al soltarlo, se para.', 'I have left the <b>starlite</b> (the little green light) <b>a hand span from the rod tip</b> for you, deckhand. That way the cast goes out clean. The <b>reel</b> is for winding in: hold it to reel, let go and it stops.'),
    focus: () => ({ ids: ['reel'] }),
    tap: true,
    allow: [],
  },
  {
    id: 'cast',
    text: (k) =>
      k.c.motion
        ? tx('¡Así me gusta, marinero! Ahora <b>lanza</b>: agarra el móvil como si fuera la caña y haz un movimiento firme hacia delante. ¡Que llegue hasta Tortuga!', 'That is the spirit, sailor! Now <b>cast</b>: hold the phone like a rod and make a firm forward motion. Send it all the way to Tortuga!')
        : tx('¡Así me gusta, marinero! Ahora <b>lanza</b>: desliza el dedo hacia arriba por la pantalla, rápido y largo. Si lo inclinas, el lance sale hacia ese lado. ¡Que llegue hasta Tortuga!', 'That is the spirit, sailor! Now <b>cast</b>: swipe up the screen, fast and long. Tilt the swipe and the cast goes that way. Send it all the way to Tortuga!'),
    focus: (k) => (k.c.motion ? null : { ids: ['scene'], hand: 'swipe' }),
    allow: ['cast'],
    check: (k) => (k.s.phase === 'casting' || k.s.phase === 'fishing' ? 'next' : null),
  },
  {
    id: 'count',
    text: (k) => {
      if (k.s.phase === 'casting') return tx('¡Allá va, al fondo del mar!', 'There it goes, to the bottom of the sea!');
      const n = Math.floor(k.s.fallT);
      return tx(`Quieto como un mástil y <b>cuenta</b>, que un buen pirata sabe dónde está su botín. Esta jibionera baja a ${k.c.secPerMeter.toFixed(1)} s por metro. Mira el visor de abajo.<br><b style="font-size:1.4em">${n}...</b>`, `Still as a mast, and <b>count</b>: a good pirate knows where his loot is. This jig sinks at ${k.c.secPerMeter.toFixed(1)} s per metre. Watch the viewer below.<br><b style="font-size:1.4em">${n}...</b>`);
    },
    focus: () => ({ ids: ['visor'] }),
    allow: [],
    check: (k) => (k.s.phase === 'fishing' && (k.s.fallT > 7 || k.s.onBottom) ? 'next' : null),
  },
  {
    id: 'slack',
    text: () => tx('¡Ese cabo cuelga como la vela de un barco fantasma! Pulsa un momento el carrete para <b>tensarlo</b>, sin pasarte.', 'That line hangs like the sail of a ghost ship! Hold the reel for a moment to <b>tighten it</b>, not too much.'),
    focus: () => ({ ids: ['reel'], hand: 'hold' }),
    allow: ['reel'],
    enter: (k) => {
      k.d.skip = k.s.slack < 0.4 ? 1 : 0;
    },
    check: (k) => (k.d.skip || k.s.slack < 0.25 ? 'next' : null),
  },
  {
    id: 'jerk',
    text: (k) =>
      tx(`¡Dale vida a ese señuelo! <b>${k.c.motion ? 'Dos tirones secos subiendo el móvil' : 'Toca Tirón dos veces'}</b>, uno detrás de otro. Que salte como una gamba huyendo de un pirata.`, `Bring that lure to life! <b>${k.c.motion ? 'Two sharp jerks lifting the phone' : 'Tap Jerk twice'}</b>, one after the other. Make it leap like a prawn fleeing a pirate.`),
    focus: (k) => (k.c.motion ? null : { ids: ['btnJerk'], hand: 'tap' }),
    allow: ['jerk', 'reel'],
    enter: (k) => (k.d.jerks = 0),
    check: (k) => {
      k.d.jerks += k.ev.filter((e) => e.type === 'jerk').length;
      if (has(k, 'slackJerk')) return 'slack';
      return k.d.jerks >= 2 ? 'next' : null;
    },
  },
  {
    id: 'pause',
    text: () => tx('¡Y ahora <b>quieto</b>, por mis barbas! Suelta el carrete y deja que planee. El calamar casi siempre ataca mientras cae... ¡Arrr, mira, ya se acerca uno!', 'And now <b>stay still</b>, by my beard! Let go of the reel and let it glide. Squid nearly always strike while it sinks... Arrr, look, one is coming!'),
    allow: [],
    enter: (k) => k.s.spawnTutorialSquid(),
    check: (k) => {
      if (k.s.phase === 'fight') return 'fight';
      if (k.s.grabbed) return 'strike';
      // Si tarda, otro par de tirones.
      return k.t > 9 ? 'jerk' : null;
    },
  },
  {
    id: 'strike',
    text: (k) => tx(`<b style="font-size:1.25em">¡AL ABORDAJE! ¡Clava!</b><br>${k.c.motion ? 'Un tirón seco con el móvil' : '<b>Toca en cualquier sitio</b> de la pantalla'} ahora, ¡que la tiene agarrada!`, `<b style="font-size:1.25em">BOARD HER! Strike!</b><br>${k.c.motion ? 'A sharp jerk with the phone' : '<b>Tap anywhere</b> on the screen'} now, it is holding the jig!`),
    focus: (k) => (k.c.motion ? null : { ids: ['scene'], hand: 'tap' }),
    allow: ['jerk'],
    timeScale: 0,
    check: (k) => (k.s.phase === 'fight' ? 'fight' : has(k, 'missed') || (!k.s.grabbed && k.s.phase === 'fishing') ? 'missed' : null),
  },
  {
    id: 'missed',
    text: () => tx('¡Maldito bicho, se ha escapado! Hasta al mejor pirata se le escapa un botín. Otra vez: tirones y pausa.', 'Cursed beast, it got away! Even the best pirate loses some loot. Again: jerks and pause.'),
    tap: true,
    allow: [],
    check: () => null,
  },
  {
    id: 'fight',
    text: () =>
      tx('¡Clavado, arrr! Mira el <b>anillo del carrete</b>: <b>mantén el dedo para recoger</b>. Cuando el calamar <b>se encoja</b> y el anillo se ponga <b>rojo</b>, ¡<b>suéltalo</b>!: el freno le dará hilo solo. Si <b>se gira</b> hacia ti, ¡recoge rápido!', 'Hooked, arrr! Watch the <b>ring on the reel</b>: <b>keep your thumb on it to reel in</b>. When the squid <b>tenses up</b> and the ring turns <b>red</b>, <b>let go!</b>: the drag gives it line by itself. If it <b>turns</b> towards you, reel in fast!'),
    focus: () => ({ ids: ['reel', 'fightBar'], hand: 'hold' }),
    allow: ['reel', 'drag'],
    // El primer aviso de arrancada con el dedo puesto para el tiempo justo cuando el anillo se pone
    // dorado (ventana de la suelta perfecta), para enseñar a soltar.
    check: (k) => {
      if (k.s.phase === 'landing') return 'land';
      const v = k.s.fightView;
      return v?.state === 'avisoJet' && k.s.reelHeld && v.warnLeft <= (k.s.arcade ? 0.25 : 0.15) ? 'fightLetGo' : null;
    },
  },
  {
    // El primer aviso de arrancada para el tiempo hasta que levantes el dedo (como en la picada).
    id: 'fightLetGo',
    text: () =>
      tx('<b style="font-size:1.25em">¡Se encoge! ¡SUELTA!</b><br>Mira la silueta de arriba: se aplasta y se pone roja. El anillo de fuera del carrete se ha puesto <b>dorado</b>: va a salir disparado. <b>Levanta el dedo ahora</b> y deja que cante el freno.', '<b style="font-size:1.25em">It tenses up! LET GO!</b><br>Look at the silhouette at the top: it squashes and turns red. The outer ring of the reel has turned <b>gold</b>: it is about to shoot off. <b>Lift your thumb now</b> and let the drag sing.'),
    focus: () => ({ ids: ['reel', 'fightBar'] }),
    allow: ['reel', 'drag'],
    timeScale: 0,
    check: (k) => (!k.s.reelHeld ? 'fightOn' : null),
  },
  {
    id: 'fightOn',
    text: () =>
      tx('¡Eso es, grumete! ¿Oyes la chicharra? El freno le da hilo. Cuando se calme, <b>vuelve a poner el dedo</b>. Suelta siempre cuando el anillo se ponga <b>dorado</b>: ¡<b>suelta perfecta</b>, combo y lo cansas antes! Y si se gira hacia ti (azul), recoge.', 'That is it, deckhand! Hear the ratchet? The drag gives it line. When it calms down, <b>put your thumb back</b>. Always let go when the ring turns <b>gold</b>: a <b>perfect release</b>, combo, and it tires faster! And if it turns towards you (blue), reel in.'),
    focus: () => ({ ids: ['reel', 'fightBar'], hand: 'hold' }),
    allow: ['reel', 'drag'],
    check: (k) => (k.s.phase === 'landing' ? 'next' : null),
  },
  {
    id: 'land',
    text: () => tx('¡Tierra a la vista! Lo tienes arriba. Con un ejemplar así, mejor con el <b>salabre</b>: a pulso se te puede ir por la borda.', 'Land ho! It is at the surface. With one this size, better use the <b>landing net</b>: lifting by hand you could lose it overboard.'),
    focus: () => ({ ids: ['btnSalabre'], hand: 'tap' }),
    allow: ['land'],
    check: (k) => (k.s.phase === 'result' ? 'next' : k.s.phase === 'fishing' || k.s.phase === 'idle' ? 'missed' : null),
  },
  {
    id: 'card',
    text: () => tx('¡Tu primer botín, grumete! Mira su ficha. Tú decides si va a la bodega o de vuelta al mar... pero en el muelle todo el mundo se fija, y un pirata vive de su reputación.', 'Your first loot, deckhand! Look at its card. You decide whether it goes in the hold or back to the sea... but everyone on the quay is watching, and a pirate lives on his reputation.'),
    allow: [],
    check: (k) => (k.s.phase === 'idle' ? 'next' : null),
  },
  {
    id: 'end',
    text: () =>
      tx('Ya conoces el código: <b>lanzar, contar, tirones y pausa</b>. También vale recoger despacio y constante, pero si vas rápido no le da tiempo a cazar. El fondo lo irás descubriendo como un mapa del tesoro: piedras y algueros salen en el visor cuando te enganches. También puedes andar por el muelle y apuntar el lance, pero ojo con las piedras y con los vecinos. ¡Buena caza, arrr!', 'Now you know the code: <b>cast, count, jerks and pause</b>. A slow steady retrieve also works, but go fast and it has no time to hunt. You will discover the bottom like a treasure map: rocks and weed beds show up in the viewer when you snag. You can also walk along the quay and aim your cast, but mind the rocks and your neighbours. Good hunting, arrr!'),
    tap: true,
    allow: [],
  },
];

/** Consejos que pueden salir fuera del tutorial (una vez cada cierto tiempo). */
const HINTS: Partial<Record<SimEvent['type'], string>> = {
  slackJerk: tx('¡Arrr, ese cabo va flojo! El tirón no le llega a la jibionera. Recoge lo que sobra antes.', 'Arrr, that line is slack! The jerk never reaches the jig. Take up the slack first.'),
  tooFast: tx('Te seguía uno, marinero, pero recoges como si te persiguiera la Armada. Así no le da tiempo a cazar.', 'One was following you, sailor, but you reel as if the Navy were chasing you. It has no time to hunt.'),
  dropped: tx('¡La ha cogido y la ha soltado, por todos los demonios! En cuanto notes la picada, ¡clava!', 'It grabbed it and let go, by all the devils! The moment you feel the bite, strike!'),
  tornArm: tx('Le has arrancado un brazo: cuando se encoja, suelta el carrete y deja que cante el freno.', 'You tore off an arm: when it tenses up, let go of the reel and let the drag sing.'),
  rescue: tx('¡Por los pelos! Mira el anillo del carrete: rojo, suelta; si se queda sin color, recoge.', 'That was close! Watch the ring on the reel: red, let go; if it fades, reel in.'),
  tear: tx('¡Se ha rajado! Si sigues recogiendo en la arrancada, la carne no aguanta. Suelta el carrete cuando se encoja.', 'It tore free! Keep reeling through a run and the flesh gives way. Let go of the reel when it tenses up.'),
  unhooked: tx('Se ha soltado: el cabo se quedó flojo. La jibionera no tiene muerte, grumete: siempre tenso.', 'It fell off: the line went slack. A jig has no barb, deckhand: always keep it tight.'),
  spooked: tx('¡Tanto tirón lo ha espantado como a un loro en una tormenta! Deja pausas, que es cuando ataca.', 'So much jerking scared it off like a parrot in a storm! Leave pauses, that is when it strikes.'),
  lineBreak: tx('¡Se ha partido el bajo! Revisa ese freno, marinero de agua dulce.', 'The leader snapped! Check that drag, landlubber.'),
};

export class Tutorial {
  private idx = 0;
  private stepT = 0;
  private data: Record<string, number> = {};
  private entered = false;
  private lastText = '';
  private hintT: Record<string, number> = {};
  private t = 0;
  private focused: HTMLElement[] = [];
  private hand: HTMLElement;
  private handKind: Hand | undefined;
  private lastS: FishingSession | null = null;
  active: boolean;

  constructor(
    private hud: Hud,
    done: boolean,
    private ctx: () => TutorialCtx,
    private onFinish: (skipped: boolean) => void,
  ) {
    this.active = !done;
    hud.onSkipTutorial = () => this.finish(true);
    this.hand = document.createElement('div');
    this.hand.id = 'tutHand';
    this.hand.innerHTML = ICON.hand;
    this.hand.className = 'hidden';
    document.getElementById('hud')!.appendChild(this.hand);
  }

  /** Tiempo de la simulación (0 = parado esperando a que hagas algo). */
  get timeScale(): number {
    if (!this.active) return 1;
    const ts = STEPS[this.idx]?.timeScale ?? 1;
    return typeof ts === 'number' ? ts : this.lastS ? ts(this.ctl(this.lastS)) : 1;
  }

  /** ¿Se permite ahora esta acción? Fuera del tutorial, todo. */
  allows(a: TutAction): boolean {
    if (!this.active) return true;
    const st = STEPS[this.idx];
    if (!st?.allow) return true;
    const list = typeof st.allow === 'function' ? st.allow(this.ctl(null)) : st.allow;
    return list.includes(a);
  }

  restart() {
    this.idx = 0;
    this.entered = false;
    this.active = true;
  }

  private finish(skipped = false) {
    if (!this.active) return;
    this.active = false;
    this.lastS?.clearTutorialSquids();
    this.clearFocus();
    this.hud.hideMentor();
    this.hud.root.classList.remove('tut-lock');
    this.onFinish(skipped);
  }

  private ctl(s: FishingSession | null, ev: SimEvent[] = []): Ctl {
    return { s: s as FishingSession, ev, c: this.ctx(), t: this.stepT, d: this.data };
  }

  update(dt: number, s: FishingSession, ev: SimEvent[]) {
    this.t += dt;
    s.forgiving = this.active;
    this.lastS = s;
    if (!this.active) {
      for (const e of ev) {
        const hint = HINTS[e.type];
        if (hint && this.t - (this.hintT[e.type] ?? -999) > 40) {
          this.hintT[e.type] = this.t;
          this.hud.mentor(hint);
          setTimeout(() => this.hud.hideMentor(), 6000);
        }
      }
      return;
    }

    const st = STEPS[this.idx];
    if (!st) return this.finish();
    const k = this.ctl(s, ev);
    if (!this.entered) {
      this.entered = true;
      this.stepT = 0;
      this.data = {};
      k.d = this.data;
      k.t = 0;
      st.enter?.(k);
      this.lastText = '';
    }
    this.stepT += dt;

    // Texto (se refresca si cambia, p. ej. la cuenta).
    const text = st.text(k);
    if (text !== this.lastText || !this.hud.mentorVisible) {
      this.lastText = text;
      this.hud.mentor(text, st.tap ? () => this.goNext(st) : undefined, { button: st.tap ? tx('¡Arrr!', 'Arrr!') : '', skippable: true });
    }

    // Foco: resalta el control y apaga los demás.
    this.applyFocus(st.focus?.(k) ?? null);
    this.hud.root.classList.add('tut-lock');

    const next = st.check?.(k);
    if (next) this.go(next);
  }

  private goNext(st: Step) {
    if (st.id === 'missed') return this.go(this.lastS?.phase === 'fishing' ? 'jerk' : 'cast');
    this.go('next');
  }

  private go(id: string) {
    this.idx = id === 'next' ? this.idx + 1 : Math.max(0, STEPS.findIndex((x) => x.id === id));
    this.entered = false;
    if (this.idx >= STEPS.length) this.finish();
  }

  private applyFocus(f: { ids: string[]; hand?: Hand } | null) {
    const els = (f?.ids ?? []).map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const same = els.length === this.focused.length && els.every((e, i) => e === this.focused[i]);
    if (!same) {
      this.clearFocus();
      this.focused = els;
      els.forEach((e) => e.classList.add('tut-focus'));
    }
    const target = els.find((e) => e.id !== 'tension' && e.getClientRects().length > 0);
    if (!f?.hand || !target) {
      this.hand.classList.add('hidden');
      return;
    }
    const r = target.getBoundingClientRect();
    this.hand.classList.remove('hidden');
    if (this.handKind !== f.hand) {
      this.handKind = f.hand;
      this.hand.className = `hand-${f.hand}`;
    }
    const x = f.hand === 'swipe' ? window.innerWidth * 0.45 : r.left + r.width / 2;
    const y = f.hand === 'swipe' ? window.innerHeight * 0.62 : f.hand === 'hold' ? r.bottom - 40 : f.hand === 'down' ? r.bottom - 80 : r.top + r.height / 2;
    this.hand.style.left = `${x}px`;
    this.hand.style.top = `${y}px`;
  }

  private clearFocus() {
    this.focused.forEach((e) => e.classList.remove('tut-focus'));
    this.focused = [];
    this.hand.className = 'hidden';
    this.handKind = undefined;
  }
}
