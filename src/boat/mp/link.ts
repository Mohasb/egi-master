/**
 * Enlace entre la sala de la salida (OutingRoom) y el barco (BoatMode): manda mi posición, pinta los
 * barcos de los amigos, avisa de sus capturas, lleva el marcador y, si voy a bordo de otro, mueve mi
 * barco con el suyo (y fondeo/levo cuando él lo hace).
 */
import { tx, isEn } from '../../i18n';
import { SPECIES, type SpeciesId } from '../../data/species';
import type { Catch } from '../../sim/fishing';
import type { Score } from '../extras';
import { clockAt, crewOf, kg, outingSeed, pushApart, boatsAtSea, type Mode, type Member } from './logic';
import { RemoteBoats, LIVERY_TAG, type RemoteView } from './remote';
import type { OutingRoom, RoomEv } from './room';
import type { BoatMpApi, BoatMpHooks } from './types';

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Frases de radio cuando un amigo saca algo (con el Capitán Tintanegra de fondo). */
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
  private board: HTMLDivElement | null = null;
  private boardT = 0;
  private boardSig = '';
  /** Marcador abierto navegando / fondeado (fondeado va plegado: la vista del fondo ocupa arriba). */
  private boardOpen = false; // cerrado: chip compacto en la barra de arriba del HUD; se despliega al tocarlo
  private boardOpenAnchor = false;
  private off: (() => void) | null = null;
  private lastMode: Mode = 's';
  private fightSent = false;
  private clockT = 0;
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

  /** Empieza la salida: sin rivales de la IA, semilla y hora comunes, y a la mar. */
  begin() {
    const r = this.room;
    r.setLook(this.api.look());
    r.setSea(true);
    this.api.clearRivals();
    this.api.reseed(outingSeed(r.code));
    const st = r.startAt;
    if (st) this.api.setClock(clockAt(st, Date.now()));
    const host = document.body;
    this.remote = new RemoteBoats(this.api.scene, this.api.canvas, host);
    this.makeBoard(host);
    this.off = r.on((e) => this.onRoom(e));
    this.lastSkipper = r.skipper;
    document.body.classList.toggle('mp-crew', !!this.lastSkipper);
    const sk = this.lastSkipper ? r.member(this.lastSkipper) : null;
    setTimeout(() => {
      if (this.disposed) return;
      if (sk) this.api.say(tx(`A bordo del barco de <b>${esc(sk.n)}</b>. Aquí el timón lo lleva el patrón; tú, a lo tuyo: cuando fondee, baja el montaje o lanza.`, `Aboard <b>${esc(sk.n)}</b>'s boat. The skipper takes the helm; you mind your rod: when they anchor, drop the rig or cast.`), 6);
      else this.api.say(tx(`Salida con amigos <b>${r.code}</b>. Los bancos son los mismos para todos: el que llegue antes, pesca. Y nada de embestir a los colegas.`, `Outing with friends <b>${r.code}</b>. Same squid schools for everyone: first come, first served. And no ramming your mates.`), 6);
    }, 1200);
  }

  /* ---------------------------------------------------------------- ganchos de BoatMode */

  aboard(): boolean {
    return !!this.room.skipper;
  }

  helmBlocked(): boolean {
    const sk = this.room.skipper;
    if (!sk) return false;
    const now = performance.now();
    if (now - this.helmToastT > 2500) {
      this.helmToastT = now;
      const n = this.room.member(sk)?.n ?? tx('el patrón', 'the skipper');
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
    this.api.clearRivals();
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
    if (sk !== this.lastSkipper) {
      this.lastSkipper = sk;
      document.body.classList.toggle('mp-crew', !!sk);
    }
    // Mi barco: solo si lo llevo yo (los tripulantes van en el del patrón).
    if (!sk) {
      if (mode !== this.lastMode) {
        r.poseNow();
        if (mode === 'a') r.sendEvent('anchor');
        else if (this.lastMode === 'a') r.sendEvent('lift');
      }
      r.sendPose(p, mode);
    } else this.crewSync(sk);
    this.lastMode = mode;
    // Pelea: se avisa una vez (a los demás les sale «¡peleando!» en tu barco).
    const f = api.fighting();
    if (f && !this.fightSent) r.sendEvent('fight');
    this.fightSent = f;
    // Hora común (si alguien zarpó antes que yo, me pongo en su hora).
    this.clockT -= dt;
    if (this.clockT <= 0) {
      this.clockT = 5;
      const st = r.startAt;
      if (st) {
        const want = clockAt(st, Date.now());
        if (Math.abs(want - api.clock()) > 0.5) api.setClock(want);
      }
    }
    // Barcos de los amigos.
    const now = Date.now();
    const views: RemoteView[] = [];
    this.bumpCd = Math.max(0, this.bumpCd - dt);
    for (const m of boatsAtSea(r.members, r.me.u)) {
      if (m.u === sk) continue; // voy en ese barco: es el mío
      const v = r.tracks.get(m.u)?.sample(now);
      if (!v) continue;
      views.push({ u: m.u, n: m.n, lv: m.lv ?? 0, hull: m.hull, dc: m.dc, x: v.x, z: v.z, h: v.h, v: v.v, age: v.age, sub: this.sub(m, v.m, v.age) });
      // Sin atravesarse (los tripulantes no conducen: no chocan). Para chocar se usa su pose más actual
      // (extrapolada, sin el retardo de la interpolación): a 22 m/s el retardo serían 6 m de casco fantasma.
      if (!sk) this.collide(m, r.tracks.get(m.u)!.sample(now, 0) ?? v);
    }
    this.remote?.update(dt, views, p);
    this.boardT -= dt;
    if (this.boardT <= 0) {
      this.boardT = 0.5;
      this.paintBoard();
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
      api.radio(tx('Capitán Tintanegra', 'Captain Inkbeard'), tx(`${e.m.n} se une a la salida. Uno más para repartir el calamar.`, `${e.m.n} joins the outing. One more mouth for the squid.`));
    } else if (e.k === 'left') {
      if (e.m.u === this.lastSkipper) {
        // Mi patrón se ha ido: me quedo con mi barca donde estoy, con todas mis capturas.
        r.setRole('own');
        this.lastSkipper = null;
        document.body.classList.remove('mp-crew');
        api.banner(tx('¡EL PATRÓN SE HA IDO!', 'THE SKIPPER LEFT!'), tx('Tranquilo: tu barca venía a remolque. El timón es tuyo y las capturas, también.', 'Relax: your boat was in tow. The helm is yours, and so are your catches.'), 'blue');
      } else api.radio(tx('Capitán Tintanegra', 'Captain Inkbeard'), tx(`${e.m.n} ha vuelto a puerto. Más calamar para los demás.`, `${e.m.n} has gone back to port. More squid for the rest.`));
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
    const sig = `${open}|${r.status}|${list.map((t) => `${t.u}:${t.count}:${t.grams}:${t.gone ? 1 : 0}`).join(',')}|${r.members.map((m) => `${m.u}${m.r}${m.s ?? ''}${m.lv}`).join(',')}`;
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
    b.innerHTML = `<header><span class="mp-dot ${down ? 'down' : ''}"></span>${tx('Salida', 'Outing')} <b>${r.code}</b>${down ? `<small>${tx('sin conexión', 'offline')}</small>` : ''}</header>${open ? `<ol>${rows}</ol>` : `<p>${list.findIndex((t) => t.me) + 1}º · ${list.find((t) => t.me)?.count ?? 0}</p>`}`;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.off?.();
    this.remote?.dispose();
    this.remote = null;
    this.board?.remove();
    this.board = null;
    document.body.classList.remove('mp-crew');
    this.onDispose();
  }
}
