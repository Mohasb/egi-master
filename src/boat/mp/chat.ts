/**
 * Chat dentro del juego: ventanita compacta que se abre sin salir (botón de bocadillo en el barco y en el
 * puerto), con los mensajes recientes, campo de texto, «Frases» rápidas de pesca, nombre y hora, punto de
 * no leídos y burbuja breve con los que llegan si está cerrada.
 *
 * Dos conversaciones: la de la salida (si vas con más gente) y la de todos los conectados. Todo por
 * Realtime broadcast (sin tablas): se guardan en el móvil los últimos mensajes y, al entrar, el que lleva
 * más rato conectado te pasa los recientes.
 */
import { tx } from '../../i18n';
import { keyFor } from './net';
import { CHAT_GAP, CHAT_MAX, QUICK, chatText, hhmm, makeChat, mergeChat, nameColor, unread, type ChatMsg } from './social';

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export type Scope = 'room' | 'all';

/** De dónde salen los mensajes (lo da index.ts: el canal global y, si la hay, la sala de la salida). */
export interface ChatSource {
  me(): { u: string; n: string } | null;
  /** la salida con más gente (null = no hay) */
  room(): { code: string; chat: ChatMsg[]; count: number; send(m: ChatMsg): void } | null;
  all(): { chat: ChatMsg[]; online: number; send(m: ChatMsg): void } | null;
  people(): void;
  login(): void;
}

export const CHAT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3.5h16a2.5 2.5 0 0 1 2.5 2.5v9a2.5 2.5 0 0 1-2.5 2.5h-7.6L7 21.6v-4.1H4A2.5 2.5 0 0 1 1.5 15V6A2.5 2.5 0 0 1 4 3.5z"/><circle cx="7.5" cy="10.5" r="1.4" fill="#10273a"/><circle cx="12" cy="10.5" r="1.4" fill="#10273a"/><circle cx="16.5" cy="10.5" r="1.4" fill="#10273a"/></svg>';
const SEND_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5 21 3l-6.5 18-3-7.5z"/></svg>';
const PEOPLE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="8" r="3.2"/><circle cx="16.5" cy="9" r="2.6"/><path d="M2.5 19c.6-3.4 2.9-5.3 5.5-5.3s4.9 1.9 5.5 5.3zM13.6 19c-.2-1.6-.8-3-1.7-4 1.1-.9 2.4-1.3 3.6-1.3 2.3 0 4.2 1.6 4.7 5.3z"/></svg>';

const STORE = 'egi-chat-v1';
const STORE_TTL = 12 * 3600 * 1000;

interface Stored {
  all: ChatMsg[];
  room: { code: string; list: ChatMsg[] } | null;
  seen: { all: number; room: number };
}

function load(): Stored {
  const empty: Stored = { all: [], room: null, seen: { all: 0, room: 0 } };
  try {
    const raw = JSON.parse(localStorage.getItem(keyFor(STORE)) ?? 'null') as Stored | null;
    if (!raw) return empty;
    const fresh = (l: unknown) => (Array.isArray(l) ? (l as ChatMsg[]).filter((m) => m && typeof m.id === 'string' && Date.now() - (m.at || 0) < STORE_TTL) : []);
    return { all: fresh(raw.all), room: raw.room?.code ? { code: raw.room.code, list: fresh(raw.room.list) } : null, seen: { all: Number(raw.seen?.all) || 0, room: Number(raw.seen?.room) || 0 } };
  } catch {
    return empty;
  }
}

export class ChatUI {
  /** Botón del barco (el HUD lo muda a la barra de arriba). */
  readonly boatBtn: HTMLButtonElement;
  private homeBtn: HTMLButtonElement | null = null;
  private win: HTMLDivElement;
  private bub: HTMLDivElement;
  private bubT: ReturnType<typeof setTimeout> | null = null;
  private scope: Scope = 'all';
  private quick = false;
  private lastSend = 0;
  private draft = '';
  store: Stored = load();

  constructor(private src: ChatSource) {
    this.boatBtn = this.makeBtn('mp-chatbtn');
    this.win = document.createElement('div');
    this.win.className = 'mp-chat';
    this.win.hidden = true;
    this.win.setAttribute('role', 'dialog');
    this.win.setAttribute('aria-label', 'Chat');
    for (const ev of ['pointerdown', 'touchstart', 'keydown', 'keyup'] as const) this.win.addEventListener(ev, (e) => e.stopPropagation(), { passive: ev.startsWith('touch') || ev.startsWith('pointer') });
    this.win.addEventListener('click', (e) => this.onClick(e));
    this.win.addEventListener('submit', (e) => {
      e.preventDefault();
      this.sendText();
    });
    this.win.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.name === 'msg') this.draft = t.value;
    });
    this.bub = document.createElement('div');
    this.bub.className = 'mp-chatbub';
    this.bub.hidden = true;
    this.bub.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.bub.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openWin();
    });
    document.body.append(this.win, this.bub);
  }

  private makeBtn(cls: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = cls;
    b.type = 'button';
    b.title = 'Chat';
    b.setAttribute('aria-label', 'Chat');
    b.innerHTML = `<i class="mp-chatic">${CHAT_SVG}</i><b class="mp-chatdot" hidden></b>`;
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggle();
    });
    return b;
  }

  /** Botón del puerto (columna derecha, bajo «Mi zona»). */
  mountHome(aside: Element | null) {
    if (!aside || this.homeBtn) return;
    const b = document.createElement('button');
    b.className = 'hb-side-btn hb-chat';
    b.id = 'hbChat';
    b.innerHTML = `<span class="hb-sic">${CHAT_SVG}</span><span>Chat</span><i class="mp-chatdot" hidden></i>`;
    b.addEventListener('click', () => this.toggle());
    aside.appendChild(b);
    this.homeBtn = b;
  }

  /** Muestra u oculta los botones (sin sesión no hay chat). */
  setEnabled(boat: boolean, home: boolean) {
    this.boatBtn.hidden = !boat;
    if (this.homeBtn) this.homeBtn.hidden = !home;
    if (!boat && !home) this.close();
  }
  attachBoat() {
    if (!this.boatBtn.isConnected) document.body.appendChild(this.boatBtn);
  }
  detachBoat() {
    this.boatBtn.remove();
  }

  get isOpen() {
    return !this.win.hidden;
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.openWin();
  }

  openWin(scope?: Scope) {
    if (!this.src.me()) return this.src.login();
    this.scope = scope ?? (this.src.room() ? 'room' : 'all');
    this.win.hidden = false;
    this.bub.hidden = true;
    document.body.classList.add('mp-chat-open');
    this.paint(true);
  }

  close() {
    this.win.hidden = true;
    this.quick = false;
    document.body.classList.remove('mp-chat-open');
  }

  private list(scope: Scope): ChatMsg[] {
    if (scope === 'room') return this.src.room()?.chat ?? [];
    return this.src.all()?.chat ?? this.store.all;
  }

  /** Ha llegado un mensaje (de la sala o de todos). */
  incoming(scope: Scope, m: ChatMsg) {
    this.save();
    if (this.isOpen && this.scope === scope) {
      this.paint(true);
      return;
    }
    this.dots();
    if (this.isOpen) {
      this.paint(false);
      return;
    }
    // Burbuja breve (solo si el chat está cerrado).
    this.bub.innerHTML = `<b style="color:${nameColor(m.n)}">${esc(m.n)}</b><span>${esc(chatText(m))}</span>`;
    this.bub.classList.toggle('room', scope === 'room');
    this.bub.hidden = false;
    this.bub.classList.remove('in');
    void this.bub.offsetWidth;
    this.bub.classList.add('in');
    if (this.bubT) clearTimeout(this.bubT);
    this.bubT = setTimeout(() => (this.bub.hidden = true), 4200);
  }

  /** Repinta el punto de no leídos (y la ventana si está abierta). */
  refresh() {
    this.dots();
    if (this.isOpen) this.paint(false);
  }

  private unreadOf(scope: Scope): number {
    const me = this.src.me()?.u ?? null;
    if (scope === 'room' && !this.src.room()) return 0;
    return unread(this.list(scope), this.store.seen[scope], me);
  }

  private dots() {
    const n = this.unreadOf('room') + this.unreadOf('all');
    for (const b of [this.boatBtn, this.homeBtn]) {
      const d = b?.querySelector<HTMLElement>('.mp-chatdot');
      if (!d) continue;
      d.hidden = n <= 0;
      d.textContent = n > 9 ? '9+' : String(n);
    }
  }

  private markSeen() {
    const l = this.list(this.scope);
    const last = l.at(-1)?.at ?? 0;
    if (last > this.store.seen[this.scope]) {
      this.store.seen[this.scope] = last;
      this.save();
    }
  }

  save() {
    const room = this.src.room();
    const all = this.src.all();
    if (all) this.store.all = mergeChat(this.store.all, all.chat);
    if (room) this.store.room = { code: room.code, list: mergeChat(this.store.room?.code === room.code ? this.store.room.list : [], room.chat) };
    try {
      localStorage.setItem(keyFor(STORE), JSON.stringify(this.store));
    } catch {
      /* sin almacenamiento */
    }
  }

  /** Lo guardado de una sala (para no perder la conversación al recargar). */
  savedRoom(code: string): ChatMsg[] {
    return this.store.room?.code === code ? this.store.room.list : [];
  }

  private paint(scrollEnd: boolean) {
    if (this.win.hidden) return;
    const room = this.src.room();
    if (this.scope === 'room' && !room) this.scope = 'all';
    const me = this.src.me();
    const list = this.list(this.scope);
    this.markSeen();
    this.dots();
    const tabs = room
      ? `<div class="mp-chtabs" role="tablist">
          <button role="tab" data-c="scope" data-s="room" class="${this.scope === 'room' ? 'on' : ''}">${tx('Salida', 'Trip')} <small>${room.count}</small>${this.unreadOf('room') ? '<i></i>' : ''}</button>
          <button role="tab" data-c="scope" data-s="all" class="${this.scope === 'all' ? 'on' : ''}">${tx('Todos', 'Everyone')}${this.unreadOf('all') ? '<i></i>' : ''}</button>
        </div>`
      : `<span class="mp-chtitle">${tx('Chat de todos', 'Everyone chat')} <small>${tx(`${this.src.all()?.online ?? 0} conectados`, `${this.src.all()?.online ?? 0} online`)}</small></span>`;
    let prevU = '';
    const rows = list.length
      ? list
          .map((m) => {
            const mine = m.u === me?.u;
            const head = m.u !== prevU && !mine ? `<b style="color:${nameColor(m.n)}">${esc(m.n)}</b>` : '';
            prevU = m.u;
            return `<li class="${mine ? 'me' : ''}${m.k ? ' q' : ''}">${head}<p>${esc(chatText(m))}<time>${hhmm(m.at)}</time></p></li>`;
          })
          .join('')
      : `<li class="mp-chempty">${this.scope === 'room' ? tx('Aquí habla la gente de tu salida. Prueba con una frase rápida.', 'Your trip mates talk here. Try a quick phrase.') : tx('Aquí hablan todos los conectados. Saluda o usa una frase rápida.', 'Everyone online talks here. Say hi or use a quick phrase.')}</li>`;
    const quick = this.quick
      ? `<div class="mp-quick">${QUICK.map(([k, es, en]) => `<button data-c="q" data-k="${k}">${esc(tx(es, en))}</button>`).join('')}</div>`
      : '';
    this.win.innerHTML = `<header>${tabs}<button class="mp-chx" data-c="people" title="${tx('Pescando ahora', 'Fishing now')}" aria-label="${tx('Pescando ahora', 'Fishing now')}">${PEOPLE_SVG}</button><button class="mp-chx" data-c="close" aria-label="${tx('Cerrar', 'Close')}">×</button></header>
      <ul class="mp-chlist ${this.quick ? 'short' : ''}">${rows}</ul>
      ${quick}
      <form class="mp-chform" autocomplete="off">
        <button type="button" class="mp-chq ${this.quick ? 'on' : ''}" data-c="quick">${tx('Frases', 'Phrases')}</button>
        <input name="msg" maxlength="${CHAT_MAX}" enterkeyhint="send" placeholder="${tx('Escribe...', 'Type...')}" value="${esc(this.draft)}" aria-label="${tx('Mensaje', 'Message')}"/>
        <button type="submit" class="mp-chsend" aria-label="${tx('Enviar', 'Send')}">${SEND_SVG}</button>
      </form>`;
    const ul = this.win.querySelector('.mp-chlist');
    if (ul && scrollEnd) ul.scrollTop = ul.scrollHeight;
  }

  private send(text: string, k?: string) {
    const me = this.src.me();
    if (!me) return;
    const now = Date.now();
    if (now - this.lastSend < CHAT_GAP) return;
    const m = makeChat(me, text, k, now);
    if (!m) return;
    this.lastSend = now;
    const room = this.scope === 'room' ? this.src.room() : null;
    if (room) room.send(m);
    else this.src.all()?.send(m);
    this.save();
    this.paint(true);
  }

  private sendText() {
    const inp = this.win.querySelector<HTMLInputElement>('input[name=msg]');
    const v = inp?.value ?? '';
    if (!v.trim()) return;
    this.draft = '';
    this.send(v);
    this.win.querySelector<HTMLInputElement>('input[name=msg]')?.focus();
  }

  private onClick(e: MouseEvent) {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-c]');
    if (!b) return;
    e.preventDefault();
    switch (b.dataset.c) {
      case 'close':
        return this.close();
      case 'people':
        this.close();
        return this.src.people();
      case 'scope':
        this.scope = b.dataset.s === 'room' ? 'room' : 'all';
        return this.paint(true);
      case 'quick':
        this.quick = !this.quick;
        return this.paint(true);
      case 'q': {
        const q = QUICK.find((x) => x[0] === b.dataset.k);
        if (!q) return;
        this.quick = false;
        return this.send(tx(q[1], q[2]), q[0]);
      }
    }
  }
}
