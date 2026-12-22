/**
 * Enlace entre la sala de la salida (OutingRoom) y el barco (BoatMode): manda mi posición, pinta los
 * barcos de los amigos, avisa de sus capturas, lleva el marcador y, si voy a bordo de otro, mueve mi
 * barco con el suyo (y fondeo/levo cuando él lo hace).
 */
import { tx, isEn } from '../../i18n';
import { SPECIES, type SpeciesId } from '../../data/species';
import type { Catch } from '../../sim/fishing';
import type { Score } from '../extras';
import { CLOCK_END, clockAt, crewOf, goFromClock, kg, outingSeed, pushApart, boatsAtSea, type Mode, type Member } from './logic';
import { RemoteBoats, LIVERY_TAG, type RemoteView } from './remote';
import { Mates, type MateView } from './mates';
import { SKIPPER_GRACE, type SavedOuting } from './social';
import { savedKey } from './net';
import type { OutingRoom, RoomEv } from './room';
import type { BoatMpApi, BoatMpHooks } from './types';


export interface BeginOpts {
  /** Vuelta a la salida tras recargar: posición y capturas que llevaba. */
  resume?: SavedOuting | null;
  /** Ya estaba en el mar (cambio de salida sin volver a puerto): ni posición ni hora nuevas. */
  midTrip?: boolean;
}

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Frases de radio cuando un amigo saca algo (con el Capitán Sparrow de fondo). */
function catchLine(name: string, sp: string, w: number, k: number): string {
  const what = SPECIES[sp as SpeciesId]?.common ?? tx('un bicho', 'a critter');
  const peso = kg(w, isEn);
  if (k >= 3) return tx(`¡${name} ha sacado un TRIPLETE! (${what}, ${peso} el gordo). Esto ya es personal.`, `${name} landed a TRIPLE! (${what}, ${peso} the big one). This is personal now.`);
  if (k === 2) return tx(`${name} ha sacado un doblete de ${what.toLowerCase()}. ${peso} el mayor.`, `${name} landed a double: ${what.toLowerCase()}, ${peso} the biggest.`);
  if (w >= 900) return tx(`¡${name} ha sacado ${peso} de ${what.toLowerCase()}! El Capitán dice que eso no cabe en tu nevera.`, `${name} landed ${peso} of ${what.toLowerCase()}! The Captain says that would not fit in your cool box.`);
  if (w < 120) return tx(`${name} ha sacado ${peso}. Un chipirón de bolsillo, pero cuenta.`, `${name} landed ${peso}. A pocket squid, but it counts.`);
  return tx(`${name} ha sacado ${peso} (${what.toLowerCase()}).`, `${name} landed ${peso} (${what.toLowerCase()}).`);
}

const modeOf = (m: 'sail' | 'anchor' | 'curry'): Mode => (m === 'anchor' ? 'a' : m === 'curry' ? 'c' : 's');

export class MpLink implements BoatMpHooks {
  private remote: RemoteBoats | null = null;
  private mates: Mates | null = null;
  /** Patrón que se ha quedado sin conexión (o ha recargado): se le espera un rato antes de soltar amarras. */
  private waitSk: { u: string; n: string; until: number } | null = null;
  /** Amigo marcado como destino («Ir hacia»). */
  private pinned: string | null = null;
  private saveT = 0;
  private masterT = 0;
  private wasTogether = false;
  private board: HTMLDivElement | null = null;
  private boardT = 0;
  private boardSig = '';
  /** Marcador abierto navegando / fondeado (fondeado va plegado: la vista del fondo ocupa arriba). */
  private boardOpen = false; // cerrado: chip compacto en la barra de arriba del HUD; se despliega al tocarlo
  private boardOpenAnchor = false;
  private off: (() => void) | null = null;
  private lastMode: Mode = 's';
  private fightSent = false;
  private bumpCd = 0;
  /** Último patrón al que he seguido (para saber si se ha ido). */
  private lastSkipper: string | null = null;
  private helmToastT = 0;
  /** Momento hasta el que el barco de cada amigo dice «¡peleando!». */
  private fightUntil = new Map<string, number>();
  private disposed = false;

  constructor(
    readonly room: OutingRoom,
    private api: BoatMpApi,
    private onDispose: () => void,
  ) {}

  /**
   * Empieza (o retoma) la salida: misma semilla y hora que el que manda, y a la mar. Los barcos de la IA se
   * quedan (no llevan etiqueta ni rombo: así se distinguen de los amigos).
   */
  begin(o: BeginOpts = {}) {
    const r = this.room;
    const api = this.api;
    const now = Date.now();
    r.setLook(api.look());
    const m = r.master;
    const other = m && m.u !== r.me.u && m.go ? m : null;
    if (other) {
      // Me uno a los que ya están: su hora y su mar.
      r.setSea(true, other.go);
      api.setClock(clockAt(other.go!, now));
      const sd = other.sd ?? outingSeed(r.code);
      api.reseed(sd);
      r.setSeed(sd);
    } else {
      // Mando yo: mi hora (la que llevo) y, si la salida es nueva, un mar nuevo.
      r.setSea(true, goFromClock(api.clock(), now));
      const sd = o.midTrip && r.me.sd ? r.me.sd : 1 + Math.floor(Math.random() * 2e9);
      if (!o.midTrip) api.reseed(sd);
      r.setSeed(sd);
    }
    if (o.resume) {
      api.teleport(o.resume.x, o.resume.z, o.resume.h);
      r.restoreTally(o.resume.cnt, o.resume.g, o.resume.b);
    }
    const host = document.body;
    this.remote = new RemoteBoats(api.scene, api.canvas, host);
    this.remote.onPick = (u) => this.pick(u);
    this.mates = new Mates(api.scene, api.canvas, host);
    this.makeBoard(host);
    this.off = r.on((e) => this.onRoom(e));
    this.lastSkipper = r.skipper;
    this.wasTogether = r.together;
    document.body.classList.toggle('mp-crew', !!this.lastSkipper);
    const sk = this.lastSkipper ? r.member(this.lastSkipper) : null;
    setTimeout(() => {
      if (this.disposed || !r.together) return;
      if (sk) api.say(tx(`A bordo del barco de <b>${esc(sk.n)}</b>. Aquí el timón lo lleva el patrón; tú, a lo tuyo: cuando fondee, baja el montaje o lanza.`, `Aboard <b>${esc(sk.n)}</b>'s boat. The skipper takes the helm; you mind your rod: when they anchor, drop the rig or cast.`), 6);
      else api.say(tx('Pescando con amigos: sus barcos llevan <b>etiqueta verde</b> y un rombo de luz encima. Los demás son de la IA. Toca la flecha de un amigo para ir hacia él.', 'Fishing with friends: their boats have a <b>green tag</b> and a glowing diamond above. The rest are AI. Tap a friend\'s arrow to head their way.'), 7);
    }, 1200);
  }

  /** Tocar a un amigo (etiqueta o flecha del borde): se marca como destino; otra vez, se desmarca. */
  private pick(u: string) {
    const m = this.room.member(u);
    if (!m) return;
    if (this.pinned === u) {
      this.pinned = null;
      this.api.toast(tx('Destino quitado', 'Destination cleared'), 1.6);
    } else {
      this.pinned = u;
      this.api.toast(tx(`Rumbo a ${m.n}: sigue la flecha verde`, `Heading to ${m.n}: follow the green arrow`), 2.4);
    }
  }

  /** Amigos en el minimapa (el marcado como destino, resaltado). */
  mapFriends(): { x: number; z: number; n: string; pin: boolean }[] {
    return this.remote?.positions() ?? [];
  }

  together(): boolean {
    return this.room.together;
  }

  /* ---------------------------------------------------------------- ganchos de BoatMode */

  aboard(): boolean {
    return !!this.room.skipper || !!this.waitSk;
  }

  helmBlocked(): boolean {
    const sk = this.room.skipper ?? this.waitSk?.u;
    if (!sk) return false;
    const now = performance.now();
    if (now - this.helmToastT > 2500) {
      this.helmToastT = now;
      const n = this.room.member(sk)?.n ?? this.waitSk?.n ?? tx('el patrón', 'the skipper');
      this.api.toast(tx(`El timón es de ${n}. Tú pesca, grumete`, `${n} has the helm. You fish, deckhand`), 2.2);
    }
    return true;
  }

  follow(dt: number) {
    const sk = this.room.skipper;
    const p = this.api.pose;
    const v = sk ? this.room.tracks.get(sk)?.sample(Date.now()) : null;
    if (!v) {
      // El patrón aún no ha zarpado (o no llegan sus datos): quieto donde estás.
      p.speed *= Math.exp(-3 * dt);
      p.roll *= Math.exp(-3 * dt);
      return;
    }
    // Suave: sin tirones aunque llegue una muestra tarde.
    const k = Math.min(1, dt * 12);
    const d = Math.hypot(v.x - p.x, v.z - p.z);
    if (d > 40) {
      p.x = v.x;
      p.z = v.z;
      p.heading = v.h;
    } else {
      p.x += (v.x - p.x) * k;
      p.z += (v.z - p.z) * k;
      p.heading += Math.atan2(Math.sin(v.h - p.heading), Math.cos(v.h - p.heading)) * k;
    }
    p.speed = v.v;
    p.roll *= Math.exp(-3 * dt);
  }

  caught(c: Catch, count: number) {
    if (c.trash) return;
    this.room.sendCatch(c.species, c.weightG, count);
    this.boardSig = '';
  }

  outing() {
    /* los barcos de la IA se quedan */
  }

  score(_myCount: number): Score[] {
    return this.room.board().map((t) => ({ name: t.me ? tx('Tú', 'You') : t.gone ? `${t.n} (${tx('en puerto', 'in port')})` : t.n, n: t.count, me: t.me }));
  }

  step(dt: number) {
    if (this.disposed) return;
    const r = this.room;
    const api = this.api;
    const p = api.pose;
    const mode = modeOf(api.mode());
    const sk = r.skipper;
    this.skipperWatch(sk);
    if (sk !== this.lastSkipper) {
      this.lastSkipper = sk;
      document.body.classList.toggle('mp-crew', !!sk || !!this.waitSk);
    }
    // Mi barco: solo si lo llevo yo (los tripulantes van en el del patrón).
    if (!sk && !this.waitSk) {
      if (mode !== this.lastMode) {
        r.poseNow();
        if (mode === 'a') r.sendEvent('anchor');
        else if (this.lastMode === 'a') r.sendEvent('lift');
      }
      r.sendPose(p, mode);
    } else if (sk) this.crewSync(sk);
    this.lastMode = mode;
    // Pelea: se avisa una vez (a los demás les sale «¡peleando!» en tu barco).
    const f = api.fighting();
    if (f && !this.fightSent) r.sendEvent('fight');
    this.fightSent = f;
    // Hora y mar comunes: manda el que lleva más rato en el mar (masterOf). Si mando yo, publico mi hora
    // (solo se mueve si he pasado el tiempo estando solo); si no, me pongo en la suya y en su mar.
    this.masterT -= dt;
    if (this.masterT <= 0) {
      this.masterT = 2;
      const m = r.master;
      if (m?.u === r.me.u) {
        if (api.clock() < CLOCK_END - 0.2) r.setGo(goFromClock(api.clock(), Date.now()));
      } else if (m) {
        if (m.go) {
          r.setGo(m.go);
          const want = clockAt(m.go, Date.now());
          if (Math.abs(want - api.clock()) > 0.5) api.setClock(want);
        }
        if (m.sd && m.sd !== r.me.sd) {
          api.reseed(m.sd);
          r.setSeed(m.sd);
        }
      }
    }
    // Guarda la salida (si hay más gente) para volver a ella si se recarga la página.
    this.saveT -= dt;
    if (this.saveT <= 0) {
      this.saveT = 3;
      this.persist();
    }
    if (r.together !== this.wasTogether) {
      this.wasTogether = r.together;
      this.boardSig = '';
    }
    // Barcos de los amigos.
    const now = Date.now();
    const views: RemoteView[] = [];
    this.bumpCd = Math.max(0, this.bumpCd - dt);
    for (const m of boatsAtSea(r.members, r.me.u)) {
      if (m.u === sk) continue; // voy en ese barco: es el mío
      const v = r.tracks.get(m.u)?.sample(now);
      if (!v) continue;
      const crew = crewOf(r.members, m.u)
        .filter((c) => c.u !== r.me.u)
        .map((c) => c.lv ?? 0);
      views.push({ u: m.u, n: m.n, lv: m.lv ?? 0, hull: m.hull, dc: m.dc, x: v.x, z: v.z, h: v.h, v: v.v, age: v.age, sub: this.sub(m, v.m, v.age), crew, pin: this.pinned === m.u });
      // Sin atravesarse (los tripulantes no conducen: no chocan). Para chocar se usa su pose más actual
      // (extrapolada, sin el retardo de la interpolación): a 22 m/s el retardo serían 6 m de casco fantasma.
      if (!sk && !this.waitSk) this.collide(m, r.tracks.get(m.u)!.sample(now, 0) ?? v);
    }
    if (this.pinned && !views.some((v) => v.u === this.pinned)) this.pinned = null;
    this.remote?.update(dt, views, p);
    this.mates?.update(dt, this.aboardMine(), api.mode() === 'anchor');
    this.boardT -= dt;
    if (this.boardT <= 0) {
      this.boardT = 0.5;
      this.paintBoard();
    }
  }

  /** Quién va conmigo en mi barco (o en el del patrón en el que voy), sin mí: se dibujan en cubierta. */
  private aboardMine(): MateView[] {
    const r = this.room;
    const sk = r.skipper;
    const boatOf = sk ?? r.me.u;
    const out: MateView[] = [];
    if (sk) {
      const m = r.member(sk);
      if (m) out.push({ u: m.u, n: m.n, lv: m.lv ?? 0, skipper: true });
    }
    for (const c of crewOf(r.members, boatOf)) if (c.u !== r.me.u) out.push({ u: c.u, n: c.n, lv: c.lv ?? 0 });
    return out;
  }

  /** Mi patrón ha desaparecido: se le espera SKIPPER_GRACE s (recarga, túnel, pantalla bloqueada) antes de soltarse. */
  private skipperWatch(sk: string | null) {
    const r = this.room;
    if (sk) {
      if (this.waitSk) {
        this.api.toast(tx(`${this.waitSk.n} ha vuelto. Seguimos`, `${this.waitSk.n} is back. Carry on`), 2.4);
        this.waitSk = null;
      }
      return;
    }
    if (this.waitSk) {
      if (Date.now() < this.waitSk.until) return;
      const n = this.waitSk.n;
      this.waitSk = null;
      r.setRole('own');
      document.body.classList.remove('mp-crew');
      this.api.banner(tx('¡EL PATRÓN NO VUELVE!', 'THE SKIPPER IS GONE!'), tx(`${n} no da señales. Tranquilo: tu barca venía a remolque. El timón es tuyo y las capturas, también.`, `${n} is not answering. Relax: your boat was in tow. The helm is yours, and so are your catches.`), 'blue');
      return;
    }
    const was = this.lastSkipper;
    if (was && r.me.r === 'aboard' && r.me.s === was) {
      const n = r.tallies.get(was)?.n ?? tx('el patrón', 'the skipper');
      this.waitSk = { u: was, n, until: Date.now() + SKIPPER_GRACE * 1000 };
      this.api.toast(tx(`${n} se ha quedado sin cobertura. Le esperamos un poco...`, `${n} lost signal. Waiting for them a bit...`), 3.5);
    }
  }

  /** Guarda (o borra) la salida en el móvil para poder volver si se recarga. */
  private persist() {
    const r = this.room;
    try {
      if (!r.together && !this.waitSk) {
        localStorage.removeItem(savedKey());
        return;
      }
      const p = this.api.pose;
      const t = r.tallies.get(r.me.u);
      const skU = r.me.r === 'aboard' ? (r.me.s ?? null) : null;
      const hn = (skU ? r.member(skU)?.n : r.master?.u !== r.me.u ? r.master?.n : r.members.find((m) => m.u !== r.me.u)?.n) ?? '';
      const sv: SavedOuting = { c: r.code, s: skU, hn, x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10, h: Math.round(p.heading * 100) / 100, t: Date.now(), cnt: t?.count ?? 0, g: t?.grams ?? 0, b: t?.best ?? 0 };
      localStorage.setItem(savedKey(), JSON.stringify(sv));
    } catch {
      /* sin almacenamiento */
    }
  }

  /** Texto bajo el nombre del barco de un amigo. */
  private sub(m: Member, mode: Mode, age: number): string {
    if (age > 6) return tx('sin cobertura', 'no signal');
    const t = this.room.tallies.get(m.u);
    const parts: string[] = [];
    if ((this.fightUntil.get(m.u) ?? 0) > performance.now()) parts.push(tx('¡peleando!', 'fighting!'));
    else if (mode === 'a') parts.push(tx('fondeado', 'anchored'));
    if (t?.count) parts.push(`${t.count} ${tx('pzs', 'pcs')}`);
    const crew = crewOf(this.room.members, m.u).length;
    if (crew) parts.push(`+${crew} ${tx('a bordo', 'aboard')}`);
    return parts.join(' · ');
  }

  private collide(m: Member, v: { x: number; z: number; h: number; v: number }) {
    const p = this.api.pose;
    const res = pushApart(p, v);
    if (!res.push) return;
    if (res.closing > 0.4) p.speed = -Math.min(2.5, res.closing * 0.4);
    if (res.closing > 1.6 && res.mine > 1.2 && this.bumpCd <= 0) {
      this.bumpCd = 3;
      const k = Math.min(1, Math.max(0.3, res.closing / 10));
      this.api.bump(k, (p.x + v.x) / 2, (p.z + v.z) / 2);
      this.api.banner(tx('¡PUM!', 'BONK!'), tx(`Has embestido a ${m.n}. Sin multa: entre amigos se paga en cervezas`, `You rammed ${m.n}. No fine: between friends it is paid in beers`), 'red');
      this.room.sendEvent('bump', m.u);
    }
  }

  /** Tripulante: fondeo y levo cuando lo hace el patrón (sin cortar una pelea). */
  private crewSync(sk: string) {
    const api = this.api;
    const v = this.room.tracks.get(sk)?.sample(Date.now());
    if (!v || api.busy()) return;
    const mine = api.mode();
    if (v.m === 'a' && mine !== 'anchor' && Math.abs(v.v) < 0.6) {
      api.anchor();
      api.toast(tx('El patrón ha fondeado: ¡a pescar!', 'The skipper has anchored: fish away!'), 2.4);
    } else if (v.m !== 'a' && mine === 'anchor' && !api.fighting()) {
      api.lift();
      api.toast(tx('El patrón leva el ancla. Recoge, que nos vamos', 'The skipper is weighing anchor. Reel in, we are off'), 2.4);
    }
  }

  /* ---------------------------------------------------------------- avisos de la sala */

  private onRoom(e: RoomEv) {
    const api = this.api;
    const r = this.room;
    if (e.k === 'catch') {
      const name = e.who?.n ?? e.m.n;
      const aboard = r.skipper === e.m.u || crewOf(r.members, r.me.u).some((m) => m.u === e.m.u);
      api.radio(esc(name) + (aboard ? ` <small>(${tx('a bordo', 'aboard')})</small>` : ''), catchLine(name, e.m.sp, e.m.w, e.m.k));
      this.boardSig = '';
    } else if (e.k === 'joined') {
      if (this.waitSk?.u === e.m.u) return;
      const mine = e.m.r === 'aboard' && e.m.s === r.me.u;
      api.radio(tx('Capitán Sparrow', 'Captain Sparrow'), mine ? tx(`¡${e.m.n} se ha subido a tu barco! Hazle sitio en la borda.`, `${e.m.n} hopped aboard your boat! Make room at the rail.`) : tx(`${e.m.n} se une a la salida. Uno más para repartir el calamar.`, `${e.m.n} joins the outing. One more mouth for the squid.`));
      this.persist();
    } else if (e.k === 'left') {
      // Mi patrón: se le espera (skipperWatch). Los demás: aviso por radio.
      if (e.m.u !== this.lastSkipper) api.radio(tx('Capitán Sparrow', 'Captain Sparrow'), tx(`${e.m.n} ha vuelto a puerto (o se ha quedado sin cobertura).`, `${e.m.n} went back to port (or lost signal).`));
      this.boardSig = '';
    } else if (e.k === 'event') {
      if (e.m.e === 'fight') this.fightUntil.set(e.m.u, performance.now() + 9000);
      if (e.m.e === 'bump' && e.m.to === r.me.u) {
        const n = e.who?.n ?? tx('Un amigo', 'A friend');
        const p = api.pose;
        api.bump(0.6, p.x, p.z);
        api.banner(tx('¡PUM!', 'BONK!'), tx(`${n} ha embestido tu barco. Ahora le debes una cerveza… o él a ti`, `${n} rammed your boat. Now you owe them a beer… or they owe you`), 'red');
      }
    } else if (e.k === 'status') this.boardSig = '';
  }

  /* ---------------------------------------------------------------- marcador */

  private makeBoard(host: HTMLElement) {
    const b = document.createElement('div');
    b.className = 'mp-board';
    b.setAttribute('role', 'button');
    b.setAttribute('aria-label', tx('Marcador de la salida', 'Outing scoreboard'));
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.api.mode() === 'anchor') this.boardOpenAnchor = !this.boardOpenAnchor;
      else this.boardOpen = !this.boardOpen;
      this.boardSig = '';
      this.paintBoard();
    });
    host.appendChild(b);
    this.board = b;
    this.paintBoard();
  }

  private paintBoard() {
    const b = this.board;
    if (!b) return;
    const r = this.room;
    const list = r.board();
    const open = this.api.mode() === 'anchor' ? this.boardOpenAnchor : this.boardOpen;
    const sig = `${open}|${r.together}|${r.status}|${list.map((t) => `${t.u}:${t.count}:${t.grams}:${t.gone ? 1 : 0}`).join(',')}|${r.members.map((m) => `${m.u}${m.r}${m.s ?? ''}${m.lv}`).join(',')}`;
    if (sig === this.boardSig) return;
    this.boardSig = sig;
    const down = r.status !== 'ok';
    const lvOf = (u: string) => r.member(u)?.lv ?? (u === r.me.u ? r.me.lv : undefined);
    const rows = list
      .map((t, i) => {
        const lv = lvOf(t.u);
        const c = t.me ? '#f2c230' : lv !== undefined ? LIVERY_TAG[lv % LIVERY_TAG.length] : '#8aa';
        const aboard = r.member(t.u)?.r === 'aboard';
        return `<li class="${t.me ? 'me' : ''}${t.gone ? ' gone' : ''}"><i style="--c:${c}">${i + 1}</i><span>${t.me ? tx('Tú', 'You') : esc(t.n)}${aboard ? `<em>${tx('a bordo', 'aboard')}</em>` : ''}</span><b>${t.count}</b><small>${t.grams ? kg(t.grams, isEn) : ''}</small></li>`;
      })
      .join('');
    b.classList.toggle('closed', !open);
    b.classList.toggle('mp-solo', !r.together);
    b.innerHTML = `<header><span class="mp-dot ${down ? 'down' : ''}"></span>${tx('Salida', 'Outing')} <b>${r.code}</b>${down ? `<small>${tx('sin conexión', 'offline')}</small>` : ''}</header>${open ? `<ol>${rows}</ol>` : `<p>${list.findIndex((t) => t.me) + 1}º · ${list.find((t) => t.me)?.count ?? 0}</p>`}`;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.off?.();
    this.remote?.dispose();
    this.remote = null;
    this.mates?.dispose();
    this.mates = null;
    this.board?.remove();
    this.board = null;
    document.body.classList.remove('mp-crew');
    try {
      localStorage.removeItem(savedKey());
    } catch {
      /* sin almacenamiento */
    }
    this.onDispose();
  }
}
