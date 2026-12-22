/**
 * Panel «Pescar con amigos»: lista en directo de los jugadores conectados (con cuenta). Tocar a uno que
 * está en el mar da dos botones grandes: «Subir a su barco» o «Ir en mi barco». Y «Zarpar y que se unan»
 * para salir tú y aparecer en la lista. Sin códigos que copiar (el enlace de WhatsApp queda como extra).
 */
import { tx } from '../../i18n';
import { joinable, nameColor, playerLine, type Player } from './social';
import type { LinkStatus } from './transport';

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const initial = (n: string) => (n.replace(/[^\p{L}\p{N}]/gu, '').charAt(0) || '?').toUpperCase();

export interface PanelHandlers {
  join(p: Player, aboard: boolean): void;
  joinCode(code: string, aboard: boolean): void;
  sail(): void;
  share(): void;
  login(): void;
  loginOther(): void;
  chat(): void;
  cancel(): void;
  close(): void;
}

/** Lo que pinta el panel (se pide cada vez que repinta). */
export interface PanelState {
  /** sin sesión */
  login: boolean;
  status: LinkStatus;
  players: Player[];
  /** estoy en el mar (en barco) */
  atSea: boolean;
  /** código de la salida en la que estoy (para marcar a los que van conmigo) */
  myCode: string | null;
  /** cuántos van en mi salida (yo incluido) */
  myCount: number;
  /** conectando con la salida de alguien */
  busy: string | null;
  err: string | null;
  /** invitación por enlace: salida a la que unirse */
  invite: { code: string; n: string } | null;
}

const SHIP_SVG =
  '<svg viewBox="0 0 64 40" aria-hidden="true"><path d="M32 4v24" stroke="currentColor" stroke-width="2.4"/><path d="M33.5 6l15 18h-15z" fill="currentColor" opacity=".85"/><path d="M30.5 10L19 24h11.5z" fill="currentColor" opacity=".6"/><path d="M6 28h52l-7 9H13z" fill="currentColor"/></svg>';
const ABOARD_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="5.5" r="2.6"/><circle cx="15.5" cy="6.5" r="2.2"/><path d="M5.5 14c.4-2.7 1.8-4.6 3.5-4.6s3.1 1.9 3.5 4.6zM12.8 14c.3-2.3 1.4-3.8 2.7-3.8s2.4 1.5 2.7 3.8z"/><path d="M2 15h20l-3 5H5z"/></svg>';
const OWN_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 2v11"  stroke="currentColor" stroke-width="1.6"/><path d="M12 3l6 8h-6z"/><path d="M10 5l-4.5 6H10z" opacity=".7"/><path d="M2 14h20l-3 5H5z"/></svg>';
const CHAT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>';
const WA_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3z"/></svg>';

export class FriendsPanel {
  readonly el: HTMLDivElement;
  private open_ = false;
  private sel: string | null = null;
  private tick: ReturnType<typeof setInterval> | null = null;

  constructor(
    private h: PanelHandlers,
    private state: () => PanelState,
  ) {
    const el = document.createElement('div');
    el.id = 'mpLobby';
    el.className = 'mp-lobby';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', tx('Pescar con amigos', 'Fish with friends'));
    for (const ev of ['pointerdown', 'touchstart'] as const) el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    el.addEventListener('click', (e) => this.onClick(e));
    this.el = el;
  }

  get open() {
    return this.open_;
  }

  show() {
    this.open_ = true;
    if (!this.el.isConnected) document.body.appendChild(this.el);
    this.paint();
    if (this.tick) clearInterval(this.tick);
    // Los «hace 5 min» se refrescan solos.
    this.tick = setInterval(() => this.paint(), 20000);
  }

  hide() {
    this.open_ = false;
    this.sel = null;
    if (this.tick) clearInterval(this.tick);
    this.tick = null;
    this.el.remove();
  }

  refresh() {
    if (this.open_) this.paint();
  }

  private row(p: Player, st: PanelState): string {
    const withMe = !!st.myCode && p.o === st.myCode;
    const can = joinable(p) && !withMe && !st.busy;
    const on = this.sel === p.u;
    const badge = withMe ? `<em class="mp-with">${tx('Contigo', 'With you')}</em>` : p.w === 'barco' ? `<em class="mp-sea">${tx('En el mar', 'At sea')}</em>` : '';
    let more = '';
    if (on) {
      if (withMe) more = `<p class="mp-rowmsg">${tx('Ya vais en la misma salida.', 'You are already on the same trip.')}</p>`;
      else if (can)
        more = `<div class="mp-pick">
          <button class="mp-btn amber big" data-a="aboard" data-u="${esc(p.u)}">${ABOARD_SVG}<span><b>${tx('Subir a su barco', 'Hop on their boat')}</b><small>${tx('Él lleva el timón, tú pescas', 'They steer, you fish')}</small></span></button>
          <button class="mp-btn blue big" data-a="own" data-u="${esc(p.u)}">${OWN_SVG}<span><b>${tx('Ir en mi barco', 'Take my boat')}</b><small>${tx('Mismo mar, mismos bancos', 'Same sea, same schools')}</small></span></button>
        </div>`;
      else if (p.w === 'barco' && (p.k ?? 1) >= 6) more = `<p class="mp-rowmsg">${tx('Su salida está completa (6 como mucho).', 'Their trip is full (6 max).')}</p>`;
      else
        more = `<p class="mp-rowmsg">${p.w === 'costa' ? tx('Está pescando desde costa: ahí no hay barco al que subirse. Escríbele por el chat.', 'They are fishing from the shore: no boat to hop on. Send them a message.') : tx('Está en el puerto. Cuando salga en barco podrás uniros; mientras, escríbele.', 'They are in the harbour. When they sail you can join; meanwhile, message them.')}</p>
          <button class="mp-btn sm" data-a="chat">${CHAT_SVG}<span>${tx('Abrir el chat', 'Open chat')}</span></button>`;
    }
    return `<div class="mp-prow ${on ? 'on' : ''} w-${p.w}">
      <button class="mp-row" data-a="sel" data-u="${esc(p.u)}" aria-expanded="${on}">
        <i class="mp-av" style="--c:${nameColor(p.n)}">${esc(initial(p.n))}<s class="mp-live w-${p.w}"></s></i>
        <span><b>${esc(p.n)}</b><small>${esc(playerLine(p))}</small></span>${badge}
      </button>${more}</div>`;
  }

  private paint() {
    const st = this.state();
    let body = '';
    if (st.login) {
      body = `<p class="mp-cap">${tx('Para pescar con amigos hace falta <b>entrar con tu cuenta de Google</b>: así os veis en la lista por vuestro nombre de usuario y podéis hablar por el chat. Nadie ve tu email.', 'To fish with friends you need to <b>sign in with Google</b>: that way you see each other in the list by username and can chat. Nobody sees your email.')}</p>
        <button class="mp-btn amber wide big" data-a="login"><span>${tx('Entrar con Google', 'Sign in with Google')}</span></button>
        <button class="mp-link" data-a="login2">${tx('Otras formas de entrar', 'Other ways to sign in')}</button>`;
    } else if (st.busy) {
      body = `<div class="mp-busy"><i class="mp-spin"></i><p>${esc(st.busy)}</p></div><button class="mp-link" data-a="cancel">${tx('Cancelar', 'Cancel')}</button>`;
    } else {
      const others = st.players;
      const atSeaN = others.filter((p) => p.w === 'barco').length;
      const inv = st.invite
        ? `<div class="mp-invcard"><p>${tx(`<b>${esc(st.invite.n || 'Un amigo')}</b> te invita a su salida en barco`, `<b>${esc(st.invite.n || 'A friend')}</b> invites you on their boat trip`)}</p><div class="mp-pick">
            <button class="mp-btn amber big" data-a="invAboard">${ABOARD_SVG}<span><b>${tx('Subir a su barco', 'Hop on their boat')}</b></span></button>
            <button class="mp-btn blue big" data-a="invOwn">${OWN_SVG}<span><b>${tx('Ir en mi barco', 'Take my boat')}</b></span></button></div></div>`
        : '';
      const list = others.length
        ? others.map((p) => this.row(p, st)).join('')
        : `<div class="mp-empty"><p>${st.status === 'ok' ? tx('Ahora mismo no hay nadie más conectado. Zarpa tú: en cuanto entre alguien, te verá aquí y podrá unirse.', 'Nobody else is online right now. Set sail: as soon as someone comes in, they will see you here and can join.') : tx('Buscando quién está conectado...', 'Looking for who is online...')}</p></div>`;
      const net = st.status === 'ok' ? '' : `<p class="mp-err">${st.status === 'joining' ? tx('Conectando...', 'Connecting...') : tx('Sin conexión. Reintentando...', 'Offline. Retrying...')}</p>`;
      const me = st.atSea
        ? `<p class="mp-note">${st.myCount > 1 ? tx(`Vais ${st.myCount} en tu salida.`, `${st.myCount} of you on this trip.`) : tx('Estás en el mar: los demás te ven en su lista y pueden unirse a ti.', 'You are at sea: others see you in their list and can join you.')}</p>`
        : `<button class="mp-btn amber wide big" data-a="sail">${SHIP_SVG}<span>${tx('Zarpar y que se unan', 'Set sail and let them join')}</span></button>`;
      body = `${inv}<h4><span class="mp-livedot"></span>${tx('Pescando ahora', 'Fishing now')}<small>${others.length ? tx(`${others.length} conectados · ${atSeaN} en el mar`, `${others.length} online · ${atSeaN} at sea`) : ''}</small></h4>
        <div class="mp-list">${list}</div>
        ${net}
        ${st.err ? `<p class="mp-err">${esc(st.err)}</p>` : ''}
        ${me}
        <div class="mp-foot">
          <button class="mp-btn sm" data-a="chat">${CHAT_SVG}<span>${tx('Chat', 'Chat')}</span></button>
          <button class="mp-btn sm wa" data-a="share">${WA_SVG}<span>${tx('Invitar por WhatsApp', 'Invite via WhatsApp')}</span></button>
        </div>`;
    }
    const y = this.el.querySelector('.mp-box')?.scrollTop ?? 0;
    this.el.innerHTML = `<div class="mp-box">
      <button class="mp-x" data-a="close" aria-label="${tx('Cerrar', 'Close')}">×</button>
      <h2>${tx('Pescar con amigos', 'Fish with friends')}</h2>
      ${body}
    </div>`;
    const box = this.el.querySelector('.mp-box');
    if (box) box.scrollTop = y;
  }

  private onClick(e: MouseEvent) {
    const t = e.target as HTMLElement;
    if (t === this.el) return this.h.close();
    const b = t.closest<HTMLElement>('[data-a]');
    if (!b || (b as HTMLButtonElement).disabled) return;
    e.preventDefault();
    const st = this.state();
    const p = (u?: string) => st.players.find((x) => x.u === u) ?? null;
    switch (b.dataset.a) {
      case 'close':
        return this.h.close();
      case 'login':
        return this.h.login();
      case 'login2':
        return this.h.loginOther();
      case 'cancel':
        return this.h.cancel();
      case 'sail':
        return this.h.sail();
      case 'share':
        return this.h.share();
      case 'chat':
        return this.h.chat();
      case 'sel':
        this.sel = this.sel === b.dataset.u ? null : (b.dataset.u ?? null);
        return this.paint();
      case 'aboard':
      case 'own': {
        const pl = p(b.dataset.u);
        if (pl) this.h.join(pl, b.dataset.a === 'aboard');
        return;
      }
      case 'invAboard':
      case 'invOwn':
        if (st.invite) this.h.joinCode(st.invite.code, b.dataset.a === 'invAboard');
        return;
    }
  }
}
