/**
 * Canal global «egi-lobby»: quién está conectado ahora (presencia) y el chat de todos (broadcast).
 * Sin DOM: lo usan el panel de amigos y el chat, y se prueba con el transporte en memoria.
 */
import { cleanChat, mergeChat, playersFrom, type ChatMsg, type Player } from './social';
import type { LinkStatus, Transport } from './transport';

export type LobbyEv = { k: 'players' } | { k: 'status'; s: LinkStatus } | { k: 'chat'; m: ChatMsg };

export class LobbyNet {
  players: Player[] = [];
  chat: ChatMsg[] = [];
  status: LinkStatus = 'joining';
  private me: Player | null = null;
  private listeners = new Set<(e: LobbyEv) => void>();
  private closed = false;
  private askedHist = false;
  private trackT: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly who: { u: string; n: string },
    private transport: Transport,
  ) {}

  on(fn: (e: LobbyEv) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit(e: LobbyEv) {
    for (const fn of [...this.listeners]) {
      try {
        fn(e);
      } catch (err) {
        console.warn('[amigos]', err);
      }
    }
  }

  open() {
    this.transport.open({
      msg: (raw) => this.onMsg(raw),
      presence: (st) => {
        if (this.closed) return;
        this.players = playersFrom(st, this.who.u);
        if (!this.askedHist && this.players.length && this.status === 'ok') {
          this.askedHist = true;
          this.transport.send({ t: 'hq', u: this.who.u });
        }
        this.emit({ k: 'players' });
      },
      status: (s) => {
        if (this.closed) return;
        this.status = s;
        if (s === 'ok') this.askedHist = false;
        this.emit({ k: 'status', s });
      },
    });
  }

  /** Lo que se ve de mí en la lista (agrupado: varios cambios seguidos, un solo envío). */
  track(p: Omit<Player, 'u' | 'n'>) {
    const next: Player = { u: this.who.u, n: this.who.n, ...p };
    if (this.me && JSON.stringify(this.me) === JSON.stringify(next)) return;
    this.me = next;
    if (this.trackT || this.closed) return;
    this.trackT = setTimeout(() => {
      this.trackT = null;
      if (!this.closed && this.me) this.transport.track({ ...this.me });
    }, 250);
  }

  get mine(): Player | null {
    return this.me;
  }

  player(u: string): Player | null {
    return this.players.find((p) => p.u === u) ?? null;
  }

  private onMsg(raw: unknown) {
    if (this.closed) return;
    const m = raw as { t?: unknown; u?: unknown; to?: unknown; l?: unknown } | null;
    if (!m || typeof m.u !== 'string' || m.u === this.who.u) return;
    if (m.t === 'txt') {
      const c = cleanChat(m);
      if (!c || this.chat.some((x) => x.id === c.id)) return;
      this.chat = mergeChat(this.chat, [c]);
      this.emit({ k: 'chat', m: c });
    } else if (m.t === 'hq') {
      // Contesta uno solo: el de id más bajo de los conectados (sin contar al que pregunta).
      const ids = [this.who.u, ...this.players.map((p) => p.u)].filter((u) => u !== m.u).sort();
      if (ids[0] === this.who.u && this.chat.length) this.transport.send({ t: 'hr', u: this.who.u, to: m.u, l: this.chat.slice(-30) });
    } else if (m.t === 'hr' && m.to === this.who.u && Array.isArray(m.l)) {
      const got = m.l
        .slice(0, 60)
        .map(cleanChat)
        .filter((c): c is ChatMsg => !!c && !this.chat.some((x) => x.id === c.id));
      if (!got.length) return;
      this.chat = mergeChat(this.chat, got);
      for (const c of got) this.emit({ k: 'chat', m: c });
    }
  }

  /** Recupera mensajes guardados en el móvil (sin avisar como nuevos). */
  seed(list: ChatMsg[]) {
    this.chat = mergeChat(this.chat, list);
  }

  sendChat(c: ChatMsg) {
    this.chat = mergeChat(this.chat, [c]);
    this.transport.send(c);
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    if (this.trackT) clearTimeout(this.trackT);
    this.listeners.clear();
    await this.transport.close();
  }
}
