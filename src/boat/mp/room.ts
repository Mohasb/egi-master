/**
 * Sala de una salida con amigos: quién está (presencia), sus barcos (pistas interpoladas), el marcador
 * y los avisos. Sin DOM: la usan el lobby y el enlace con el barco, y se prueba con el transporte en memoria.
 */
import { Track, addCatch, cleanMember, cleanMsg, emptyTally, fits, hostOf, masterOf, membersFrom, order, outingStart, pickLivery, ranking, shouldSend, skipperOf, type CatchMsg, type EventMsg, type Member, type Mode, type Role, type Tally } from './logic';
import { cleanChat, mergeChat, type ChatMsg } from './social';
import type { LinkStatus, Transport } from './transport';

export type RoomEv =
  | { k: 'members' }
  | { k: 'status'; s: LinkStatus }
  | { k: 'joined'; m: Member }
  | { k: 'left'; m: Member }
  | { k: 'catch'; m: CatchMsg; who: Member | null }
  | { k: 'event'; m: EventMsg; who: Member | null }
  | { k: 'chat'; m: ChatMsg }
  | { k: 'full' };

/** Número de libreas distintas para los barcos de los amigos. */
export const LIVERIES = 6;

export class OutingRoom {
  members: Member[] = [];
  readonly tracks = new Map<string, Track>();
  readonly tallies = new Map<string, Tally>();
  status: LinkStatus = 'joining';
  me: Member;
  private listeners = new Set<(e: RoomEv) => void>();
  private q: number;
  private lastSent: { x: number; z: number; h: number; v: number; m: Mode; at: number } | null = null;
  private closed = false;
  private trackT: ReturnType<typeof setTimeout> | null = null;
  /** Chat de la salida (lo que ha llegado desde que entré, más lo que me pasen al entrar). */
  chat: ChatMsg[] = [];
  private askedHist = false;

  constructor(
    readonly code: string,
    who: { u: string; n: string },
    private transport: Transport,
    private now: () => number = () => Date.now(),
  ) {
    this.me = { u: who.u, n: who.n, at: now(), r: 'own', sea: false };
    this.members = [{ ...this.me }];
    this.q = now();
    this.tallies.set(who.u, emptyTally(who.u, who.n, true));
  }

  on(fn: (e: RoomEv) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit(e: RoomEv) {
    for (const fn of [...this.listeners]) {
      try {
        fn(e);
      } catch (err) {
        console.warn('[salida]', err);
      }
    }
  }

  open() {
    this.transport.open({
      msg: (raw) => this.onMsg(raw),
      presence: (st) => this.onPresence(st),
      status: (s) => {
        if (this.closed) return;
        this.status = s;
        this.emit({ k: 'status', s });
      },
    });
    this.publish();
  }

  /* ---------------------------------------------------------------- presencia */
  private onPresence(st: Record<string, unknown[]>) {
    if (this.closed) return;
    const prev = new Map(this.members.map((m) => [m.u, m]));
    let list = membersFrom(st);
    // Yo siempre estoy (aunque el servidor aún no me haya devuelto).
    if (!list.some((m) => m.u === this.me.u)) list = membersFrom({ ...st, __me: [this.me] });
    this.members = list;
    for (const m of list) {
      if (m.u === this.me.u) continue;
      if (!this.tallies.has(m.u)) this.tallies.set(m.u, emptyTally(m.u, m.n));
      const t = this.tallies.get(m.u)!;
      t.n = m.n;
      t.gone = false;
      if (!prev.has(m.u)) this.emit({ k: 'joined', m });
    }
    for (const [u, m] of prev) {
      if (u === this.me.u || list.some((x) => x.u === u)) continue;
      this.tracks.delete(u);
      const t = this.tallies.get(u);
      if (t) t.gone = true;
      this.emit({ k: 'left', m });
    }
    // Librea: la primera libre (si dos eligen la misma a la vez, cede el que llegó después).
    const clash = list.some((m) => m.u !== this.me.u && m.lv === this.me.lv && m.at <= this.me.at);
    if (this.me.lv === undefined || clash) {
      this.me.lv = pickLivery(list, this.me.u, LIVERIES);
      this.publish();
    }
    if (!fits(list, this.me.u)) this.emit({ k: 'full' });
    // Al entrar donde ya hay gente: que me pasen los mensajes recientes del chat.
    if (!this.askedHist && list.length > 1 && this.status === 'ok') {
      this.askedHist = true;
      this.transport.send({ t: 'hq', u: this.me.u });
    }
    this.emit({ k: 'members' });
  }

  /** Publica mi estado en la presencia (agrupado: varios cambios seguidos, un solo envío). */
  private publish() {
    if (this.closed || this.trackT) return;
    this.trackT = setTimeout(() => {
      this.trackT = null;
      if (!this.closed) this.transport.track({ ...this.me });
    }, 0);
  }

  get host(): string | null {
    return hostOf(this.members);
  }
  get isHost(): boolean {
    return this.host === this.me.u;
  }
  member(u: string): Member | null {
    return this.members.find((m) => m.u === u) ?? null;
  }
  /** Patrón del barco en el que voy (null = llevo el mío). */
  get skipper(): string | null {
    return skipperOf(this.members, this.me.u);
  }
  /** Hora de salida común (ms) o null si nadie ha zarpado. */
  get startAt(): number | null {
    const ms = this.members.some((m) => m.u === this.me.u) ? this.members : [...this.members, this.me];
    return masterOf(ms)?.go ?? outingStart(ms);
  }
  /** El que manda en el reloj y en el mar (ver masterOf). */
  get master(): Member | null {
    return masterOf(this.members.some((m) => m.u === this.me.u) ? this.members : [...this.members, this.me]);
  }
  get isMaster(): boolean {
    return this.master?.u === this.me.u;
  }
  /** Hay alguien más en la salida. */
  get together(): boolean {
    return this.members.some((m) => m.u !== this.me.u);
  }

  setRole(r: Role, skipper?: string) {
    this.me.r = r;
    this.me.s = r === 'aboard' ? skipper : undefined;
    this.syncMe();
    this.publish();
  }
  setSea(sea: boolean, go?: number) {
    this.me.sea = sea;
    if (go) this.me.go = go;
    else if (sea && !this.me.go) this.me.go = this.startAt ?? this.now();
    this.syncMe();
    this.publish();
  }
  /** Mi «hora de salida» (el reloj que llevo). Solo se publica si cambia de verdad. */
  setGo(go: number) {
    if (this.me.go && Math.abs(this.me.go - go) < 1500) return;
    this.me.go = go;
    this.syncMe();
    this.publish();
  }
  /** La semilla del mar que uso. */
  setSeed(sd: number) {
    if (this.me.sd === sd) return;
    this.me.sd = sd;
    this.syncMe();
    this.publish();
  }
  /** Mi barco tal cual (casco, decoraciones y luz de la tienda), para que los demás lo vean igual. */
  setLook(look: { hull: string; decor: string[]; light: string }) {
    this.me.hull = look.hull;
    this.me.dc = look.decor.slice(0, 8);
    this.me.li = look.light;
    this.publish();
  }
  /** Refleja mis cambios en la lista local sin esperar a la red. */
  private syncMe() {
    const i = this.members.findIndex((m) => m.u === this.me.u);
    if (i >= 0) this.members[i] = { ...this.me };
    this.emit({ k: 'members' });
  }

  /* ---------------------------------------------------------------- mensajes */
  private onMsg(raw: unknown) {
    if (this.closed) return;
    const m = cleanMsg(raw);
    if (!m || m.u === this.me.u) return;
    const who = this.member(m.u);
    if (m.t === 'p') {
      let tr = this.tracks.get(m.u);
      if (!tr) this.tracks.set(m.u, (tr = new Track()));
      // Recarga del emisor (secuencia nueva por detrás): se empieza de cero.
      if (m.q < tr.lastQ - 5000) tr.reset();
      tr.push({ ts: m.ts, q: m.q, x: m.x, z: m.z, h: m.h, v: m.v, m: m.m }, this.now());
      return;
    }
    if (m.t === 'c') {
      if (!this.tallies.has(m.u)) this.tallies.set(m.u, emptyTally(m.u, who?.n ?? m.n));
      addCatch(this.tallies.get(m.u)!, m.w, m.k);
      this.emit({ k: 'catch', m, who });
      return;
    }
    if (m.t === 'txt') {
      const c = cleanChat(m);
      if (!c || this.chat.some((x) => x.id === c.id)) return;
      this.chat = mergeChat(this.chat, [c]);
      this.emit({ k: 'chat', m: c });
      return;
    }
    if (m.t === 'hq') {
      // Contesta solo uno: el más antiguo de la sala que no sea el que pregunta.
      const first = order(this.members).find((x) => x.u !== m.u);
      if (first?.u === this.me.u && this.chat.length) this.transport.send({ t: 'hr', u: this.me.u, to: m.u, l: this.chat.slice(-30) });
      return;
    }
    if (m.t === 'hr') {
      if (m.to !== this.me.u) return;
      const got = m.l.map(cleanChat).filter((c): c is ChatMsg => !!c && !this.chat.some((x) => x.id === c.id));
      if (!got.length) return;
      this.chat = mergeChat(this.chat, got);
      for (const c of got) this.emit({ k: 'chat', m: c });
      return;
    }
    if (m.e === 'bye') {
      // Se va: se le quita ya (sin esperar a que caduque la presencia).
      const gone = this.member(m.u);
      if (gone) {
        this.members = this.members.filter((x) => x.u !== m.u);
        this.tracks.delete(m.u);
        const t = this.tallies.get(m.u);
        if (t) t.gone = true;
        this.emit({ k: 'left', m: gone });
        this.emit({ k: 'members' });
      }
      return;
    }
    if (m.e === 'bump' && m.to && m.to !== this.me.u) return;
    this.emit({ k: 'event', m, who });
  }

  /** Mi posición (se manda solo si toca: ~4,5 Hz navegando, 1 Hz parado). */
  sendPose(p: { x: number; z: number; heading: number; speed: number }, mode: Mode) {
    // Solo, no se gasta red (en cuanto entra alguien, se manda la primera al momento).
    if (this.status !== 'ok' || !this.together) {
      this.lastSent = null;
      return;
    }
    const t = this.now();
    const cur = { x: p.x, z: p.z, h: p.heading, v: p.speed, m: mode };
    if (!shouldSend(this.lastSent, cur, t)) return;
    this.lastSent = { ...cur, at: t };
    const r2 = (v: number) => Math.round(v * 100) / 100;
    this.transport.send({ t: 'p', u: this.me.u, q: ++this.q, ts: t, x: r2(p.x), z: r2(p.z), h: Math.round(p.heading * 1000) / 1000, v: r2(p.speed), m: mode });
  }

  /** Fuerza el siguiente envío de posición (tras fondear, levar...). */
  poseNow() {
    this.lastSent = null;
  }

  sendCatch(species: string, weightG: number, count: number) {
    addCatch(this.tallies.get(this.me.u)!, weightG, count);
    this.transport.send({ t: 'c', u: this.me.u, n: this.me.n, sp: species, w: Math.round(weightG), k: count });
    this.emit({ k: 'members' });
  }

  /** Vuelta tras recargar: mis capturas de la salida siguen contando. */
  restoreTally(count: number, grams: number, best: number) {
    const t = this.tallies.get(this.me.u)!;
    t.count = Math.max(t.count, count);
    t.grams = Math.max(t.grams, grams);
    t.best = Math.max(t.best, best);
  }

  /** Mensaje mío al chat de la salida. */
  sendChat(c: ChatMsg) {
    this.chat = mergeChat(this.chat, [c]);
    this.transport.send(c);
  }

  sendEvent(e: EventMsg['e'], to?: string) {
    this.transport.send({ t: 'e', u: this.me.u, e, to });
  }

  /** Marcador de la salida (los que se han ido se quedan, marcados). */
  board(): Tally[] {
    return ranking([...this.tallies.values()]);
  }

  async close() {
    if (this.closed) return;
    try {
      this.sendEvent('bye');
    } catch {
      /* sin red */
    }
    this.closed = true;
    if (this.trackT) clearTimeout(this.trackT);
    this.listeners.clear();
    await this.transport.close();
  }
  get isClosed() {
    return this.closed;
  }
}

export { cleanMember };
