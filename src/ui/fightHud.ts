import { tx } from '../i18n';
import type { FightView, FightState, SimEvent } from '../sim/fishing';
import * as fx from './fx/epic';

/** Títulos de las rachas de sueltas perfectas (cuanto más larga, más exagerado). */
const COMBO_TITLES: Record<number, () => string> = {
  3: () => tx('¡Imparable!', 'Unstoppable!'),
  5: () => tx('¡Maestro del freno!', 'Drag master!'),
  8: () => tx('¡Leyenda del carrete!', 'Reel legend!'),
  12: () => tx('¡Dios de los mares!', 'Sea god!'),
};

/**
 * Interfaz de la pelea (sustituye a la barra de arriba con la rayita blanca):
 * - Anillo de tensión en el propio carrete (zonas flojo/verde/dorado/rojo, relleno y aguja),
 *   con la cuenta atrás de cada aviso alrededor (se vuelve dorada en la ventana de la suelta perfecta).
 * - Cabecera pequeña con la silueta del calamar, que AVISA: se encoge antes de una arrancada y se gira
 *   antes de venir. Metros, energía en 5 segmentos, agarre y progreso.
 * - Rótulo grande «¡SUELTA!» / «¡RECOGE!» (Grumete y red de seguridad) y «¡AGOTADO! ¡AHORA!».
 * - Combo y «¡Perfecto!» junto al carrete.
 *
 * Rendimiento (iPhone): ningún objeto nuevo por frame; solo se escribe en el DOM lo que cambia
 * (clases, transform, dashoffset y textos cacheados). Animaciones de transform/opacity.
 */

type Zone = 'slack' | 'good' | 'sweet' | 'red';
type Cue = '' | 'jet' | 'come' | 'tired';

const $ = (id: string) => document.getElementById(id)!;
/** Rango del anillo: τ de 0 a 1,2 ocupa los 240º. */
const TAU_MAX = 1.2;

const POSE: Record<FightState, string> = {
  calma: 'relax',
  avisoJet: 'crouch',
  arrancada: 'jet',
  avisoViene: 'turn',
  viene: 'come',
  agotado: 'tired',
  tinta: 'ink',
};

export interface FightHudCtx {
  arcade: boolean;
  /** Velocidad elegida con el pulgar (Lobo de Mar), 0,3..1. */
  reelSet: number;
  /** El dedo está en el carrete. */
  pressing: boolean;
  /** Ventana de suelta perfecta (s) del modo actual. */
  perfectWin: number;
}

export class FightHud {
  private root = $('fightBar');
  private reel = $('reel');
  private nameEl = $('fbName');
  private estEl = $('fhEst');
  private distEl = $('fbDist');
  private enEls = Array.from($('fhEn').children) as HTMLElement[];
  private enL = $('fhEnL');
  private holdEl = $('fbHold');
  private progEl = $('fbProg');
  private pose = this.root.querySelector('.fh-pose') as HTMLElement;
  private cue = $('fightCue');
  private cueTxt = $('fightCueTxt');
  private cueSub = $('fightCueSub');
  private combo = $('fightCombo');
  private comboN = $('fightComboN');
  private pop = $('fightPop');
  private warnRing = $('reelWarnRing');
  private tauArc = $('reelTau');
  private needle = $('reelNeedle');
  private spdArc = $('reelSpd');
  private center = $('reelSpeed');
  private centerState = $('reelState');
  private inkFx = $('inkFx');
  private zones = ['rzSlack', 'rzGood1', 'rzSweet', 'rzGood2', 'rzRed'].map($);
  private armFly: HTMLElement;
  private shown = false;
  private exhaustedT = 0;
  private setShowT = 0;
  private lastSet = -1;
  /** Últimos valores escritos (para no tocar el DOM si no cambian). */
  private c = {
    root: '', zonesKey: '', tau: '', needle: '', zone: '' as Zone | '', ring: '', ringOff: '', spd: '',
    name: '', est: '', dist: '', en: -1, enL: '', hold: '', holdLv: '', prog: '', cue: '' as Cue, cueRescue: false, combo: 0,
    center: '', state: '', ink: false,
  };

  constructor() {
    this.armFly = document.createElement('i');
    this.armFly.className = 'fh-armfly';
    $('fhSq').appendChild(this.armFly);
  }

  /** Clases propias en el carrete (ReelSpin pone las suyas: pressing, slipping). */
  private flags: Record<string, boolean> = {};
  private flag(cls: string, on: boolean) {
    if (this.flags[cls] === on) return;
    this.flags[cls] = on;
    this.reel.classList.toggle(cls, on);
  }

  get visible() {
    return this.shown;
  }

  update(dt: number, v: FightView | null, o: FightHudCtx) {
    if (!v) {
      if (this.shown) this.hide();
      return;
    }
    this.shown = true;
    const c = this.c;
    if (this.exhaustedT > 0) this.exhaustedT -= dt;

    // ---- Anillo del carrete: zonas (solo cuando cambian), relleno y aguja.
    const key = `${v.good[0]}|${v.good[1]}|${v.sweet[0]}|${v.sweet[1]}`;
    if (key !== c.zonesKey) {
      c.zonesKey = key;
      const p = (t: number) => (Math.max(0, Math.min(TAU_MAX, t)) / TAU_MAX) * 100;
      const seg = (el: HTMLElement, a: number, b: number) => {
        el.style.strokeDasharray = `${Math.max(0, p(b) - p(a)).toFixed(2)} 200`;
        el.style.strokeDashoffset = `${(-p(a)).toFixed(2)}`;
      };
      seg(this.zones[0], 0, v.good[0]);
      seg(this.zones[1], v.good[0], v.sweet[0]);
      seg(this.zones[2], v.sweet[0], v.sweet[1]);
      seg(this.zones[3], v.sweet[1], v.good[1]);
      seg(this.zones[4], v.good[1], TAU_MAX);
    }
    const k = Math.max(0, Math.min(1, v.tau / TAU_MAX));
    const tau = (100 - k * 100).toFixed(1);
    if (tau !== c.tau) this.tauArc.style.strokeDashoffset = c.tau = tau;
    const nd = `rotate(${(-120 + k * 240).toFixed(1)}deg)`;
    if (nd !== c.needle) this.needle.style.transform = c.needle = nd;
    const zone: Zone = v.tau > v.good[1] ? 'red' : v.tau < v.good[0] && !v.trash ? 'slack' : v.tau >= v.sweet[0] && v.tau <= v.sweet[1] ? 'sweet' : 'good';
    if (zone !== c.zone) this.reel.dataset.z = c.zone = zone;

    // ---- Avisos. En la fase de tinta del Kraken no se ven (solo sonido y vibración).
    const inked = v.boss && v.bossPhase === 2;
    const warn = v.state === 'avisoJet' ? 'jet' : v.state === 'avisoViene' ? 'come' : '';
    const showWarn = inked ? '' : warn;
    this.flag('fight', true);
    this.flag('lobo', !o.arcade);
    this.flag('warn-jet', showWarn === 'jet');
    this.flag('warn-come', showWarn === 'come');
    this.flag('rescue', v.rescue);
    this.flag('tired', v.state === 'agotado');
    // Cuenta atrás del aviso: se vacía y se pone dorada en la ventana de la suelta (o agarre) perfecta.
    if (showWarn && v.warnDur > 0) {
      const left = Math.max(0, v.warnLeft);
      const off = (100 - (left / v.warnDur) * 100).toFixed(1);
      if (off !== c.ringOff) this.warnRing.style.strokeDashoffset = c.ringOff = off;
      const ring = `warn-ring on ${warn}${left <= o.perfectWin ? ' gold' : ''}`;
      if (ring !== c.ring) this.warnRing.setAttribute('class', (c.ring = ring));
    } else if (c.ring !== 'warn-ring') this.warnRing.setAttribute('class', (c.ring = 'warn-ring'));

    // ---- Velocidad del pulgar (Lobo de Mar).
    if (!o.arcade) {
      const spd = (100 - ((o.reelSet - 0.3) / 0.7) * 100).toFixed(1);
      if (spd !== c.spd) this.spdArc.style.strokeDashoffset = c.spd = spd;
      if (Math.abs(o.reelSet - this.lastSet) > 0.01) {
        if (this.lastSet >= 0 && o.pressing) this.setShowT = 0.9;
        this.lastSet = o.reelSet;
      }
      if (this.setShowT > 0) this.setShowT -= dt;
    }

    // ---- Centro del carrete: metros y qué hacer.
    const m = `${Math.round(v.distM)} m`;
    if (m !== c.center) this.center.textContent = c.center = m;
    const jetty = v.state === 'avisoJet' || v.state === 'arrancada';
    const st =
      !o.arcade && this.setShowT > 0 ? `${tx('vel.', 'speed')} ${Math.round(o.reelSet * 100)}%`
      : zone === 'red' ? tx('¡suelta!', 'let go!')
      : zone === 'slack' ? tx('¡recoge!', 'reel!')
      : jetty && !inked ? (o.pressing ? tx('suelta', 'let go') : tx('freno', 'drag'))
      : zone === 'sweet' ? tx('¡bien!', 'nice!')
      : o.pressing ? tx('recoge', 'reel') : tx('pulsa', 'hold');
    if (st !== c.state) this.centerState.textContent = c.state = st;

    // ---- Cabecera.
    const pose = v.trash ? 'trash' : inked && v.state !== 'agotado' ? 'ink' : POSE[v.state];
    const rootCls = `pose-${pose}${v.boss ? ' boss' : ''}${inked ? ' inked' : ''}${v.boss && v.bossPhase === 3 ? ' fury' : ''}${v.torn ? ' torn' : ''}${v.trash ? ' trash' : ''}`;
    if (rootCls !== c.root) {
      c.root = rootCls;
      this.root.className = rootCls;
    }
    const name = v.relic === 'cofre' ? tx('¿Un cofre?!', 'A chest?!') : v.relic ? tx('¿Algo antiguo?', 'Something old?') : v.trash ? tx('¿Basura?', 'Rubbish?') : v.boss ? tx('Kraken', 'Kraken') : o.arcade ? tx('Calamar', 'Squid') : '¿?';
    if (name !== c.name) this.nameEl.textContent = c.name = name;
    const est = !o.arcade && !v.boss && !v.trash ? `~${v.estG} g` : '';
    if (est !== c.est) this.estEl.textContent = c.est = est;
    if (m !== c.dist) this.distEl.textContent = c.dist = m;
    const en = v.state === 'agotado' ? 0 : Math.max(0, Math.min(5, Math.ceil(v.energy * 5 - 0.001)));
    if (en !== c.en) {
      c.en = en;
      for (let i = 0; i < 5; i++) this.enEls[i].className = i < en ? (en <= 1 ? 'on low' : en <= 2 ? 'on mid' : 'on') : '';
    }
    const enL = v.state === 'agotado' ? tx('¡AGOTADO!', 'EXHAUSTED!') : tx('energía', 'energy');
    if (enL !== c.enL) {
      this.enL.textContent = c.enL = enL;
      this.enL.classList.toggle('tired', v.state === 'agotado');
    }
    const hold = `scaleX(${Math.max(0, v.hold).toFixed(2)})`;
    if (hold !== c.hold) this.holdEl.style.transform = c.hold = hold;
    const lv = v.hold < 0.3 ? 'low' : v.hold < 0.6 ? 'mid' : '';
    if (lv !== c.holdLv) this.holdEl.className = c.holdLv = lv;
    const prog = `scaleX(${v.progress.toFixed(3)})`;
    if (prog !== c.prog) this.progEl.style.transform = c.prog = prog;

    // ---- Nube de tinta del Kraken: oscurece la pantalla mientras dura.
    const ink = v.state === 'tinta';
    if (ink !== c.ink) this.inkFx.classList.toggle('hold', (c.ink = ink));

    // ---- Rótulo de acción.
    let cue: Cue = '';
    if (this.exhaustedT > 0) cue = 'tired';
    else if ((o.arcade || v.rescue) && !v.trash) {
      if (v.state === 'avisoJet' || (v.state === 'arrancada' && o.pressing) || (zone === 'red' && v.rescue)) cue = 'jet';
      else if (v.state === 'avisoViene' || (v.state === 'viene' && !o.pressing) || (zone === 'slack' && !o.pressing && v.state !== 'arrancada')) cue = 'come';
    }
    if (cue !== c.cue || v.rescue !== c.cueRescue) {
      const appear = cue !== c.cue && cue !== '';
      c.cue = cue;
      c.cueRescue = v.rescue;
      this.cue.className = cue ? `cue-${cue}${v.rescue ? ' rescue' : ''}` : 'hidden';
      if (cue === 'jet') {
        this.cueTxt.textContent = tx('¡SUELTA!', 'LET GO!');
        this.cueSub.textContent = tx('levanta el dedo', 'lift your thumb');
      } else if (cue === 'come') {
        this.cueTxt.textContent = tx('¡RECOGE!', 'REEL IN!');
        this.cueSub.textContent = tx('pon el dedo', 'thumb on the reel');
      } else if (cue === 'tired') {
        this.cueTxt.textContent = tx('¡AGOTADO! ¡AHORA!', 'EXHAUSTED! NOW!');
        this.cueSub.textContent = tx('mantén hasta sacarlo', 'hold until it is up');
      }
      if (appear) this.cueTxt.animate([{ transform: 'scale(0.75)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }], { duration: 160, easing: 'ease-out' });
    }

    // ---- Combo.
    if (v.combo !== c.combo) {
      const up = v.combo > c.combo;
      c.combo = v.combo;
      this.combo.classList.toggle('hidden', v.combo < 1);
      // En racha (x3 o más) el combo «arde».
      this.combo.classList.toggle('hot', v.combo >= 3);
      if (v.combo >= 1) {
        this.comboN.textContent = `x${v.combo}`;
        if (up) this.combo.animate([{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 180, easing: 'ease-out' });
      }
    }
  }

  /** Eventos que dan un golpe visual puntual. */
  onEvent(e: SimEvent) {
    switch (e.type) {
      case 'perfect': {
        if (e.strike) {
          // Clavada perfecta: rótulo dorado con rayos, destello y estrellas (pisa al «¡Clavado!»).
          fx.banner({ kicker: tx('En el momento justo', 'Spot on'), title: tx('¡Clavada perfecta!', 'Perfect strike!'), kind: 'gold', rays: true, ms: 1300, size: 's', y: 22 });
          fx.flash('gold', 0.35);
          fx.burst(innerWidth / 2, innerHeight * 0.27, 'star', 14, 150);
          break;
        }
        this.popText(e.combo >= 3 ? tx(`¡Perfecto! x${e.combo}`, `Perfect! x${e.combo}`) : tx('¡Perfecto!', 'Perfect!'), 'gold');
        // Rachas de sueltas perfectas: cada hito, un título más exagerado.
        const title = COMBO_TITLES[e.combo];
        if (title) {
          fx.banner({ kicker: `${tx('Combo', 'Combo')} x${e.combo}`, title: title(), kind: e.combo >= 8 ? 'red' : 'gold', ms: 1200, size: 's', y: 20, rays: e.combo >= 5 });
          const [x, y] = fx.centerOf(this.combo);
          fx.burst(x, y, 'star', 8 + Math.min(10, e.combo), 90);
          if (e.combo >= 5) fx.shake(1);
        }
        break;
      }
      case 'tornArm':
        this.popText(tx('¡Brazo arrancado!', 'Arm torn off!'), 'bad');
        this.armFly.animate(
          [
            { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
            { transform: 'translate(-26px, 18px) rotate(-160deg)', opacity: 0 },
          ],
          { duration: 700, easing: 'cubic-bezier(.2,.7,.4,1)' },
        );
        this.pose.animate([{ transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }], { duration: 240 });
        break;
      case 'exhausted': {
        this.exhaustedT = 1.8;
        const [x, y] = fx.centerOf(this.pose);
        fx.burst(x, y, 'bubble', 10, 60);
        break;
      }
      case 'rescue':
        this.popText(tx('¡Cuidado!', 'Careful!'), 'bad');
        break;
    }
  }

  private popText(t: string, kind: 'gold' | 'bad') {
    const p = this.pop;
    p.textContent = t;
    p.className = kind;
    p.getAnimations().forEach((a) => a.cancel());
    p.animate(
      [
        { transform: 'translateY(6px) scale(0.7)', opacity: 0 },
        { transform: 'translateY(-6px) scale(1.08)', opacity: 1, offset: 0.18 },
        { transform: 'translateY(-14px) scale(1)', opacity: 1, offset: 0.7 },
        { transform: 'translateY(-30px) scale(0.96)', opacity: 0 },
      ],
      { duration: 900, easing: 'ease-out', fill: 'forwards' },
    );
  }

  private hide() {
    this.shown = false;
    this.root.className = 'hidden';
    this.cue.className = 'hidden';
    this.combo.classList.add('hidden');
    this.inkFx.classList.remove('hold');
    for (const k of Object.keys(this.flags)) this.flag(k, false);
    delete this.reel.dataset.z;
    this.warnRing.setAttribute('class', 'warn-ring');
    this.exhaustedT = 0;
    this.lastSet = -1;
    const c = this.c;
    c.root = c.zonesKey = c.tau = c.needle = c.zone = c.ring = c.ringOff = c.spd = '';
    c.name = c.est = c.dist = c.enL = c.hold = c.holdLv = c.prog = c.center = c.state = '';
    c.en = -1;
    c.cue = '';
    c.combo = 0;
    c.ink = false;
  }
}
