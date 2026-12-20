/**
 * Lobby de la salida con amigos: crear/unirse con código, compartir por WhatsApp, ver quién está,
 * elegir «mi propio barco» o «subir a bordo de X» y zarpar. Modal encima del puerto.
 */
import { tx } from '../../i18n';
import { OUTING_MAX, crewOf, normOutingCode, outingCodeOk, skipperOf } from './logic';
import { LIVERY_TAG } from './remote';
import type { OutingRoom } from './room';

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface LobbyHandlers {
  create(): void;
  join(code: string): void;
  leave(): void;
  share(): void;
  copy(): void;
  role(skipper: string | null): void;
  sail(): void;
  login(): void;
  close(): void;
}

export type LobbyView =
  | { k: 'login' }
  | { k: 'start'; err?: string; busy?: boolean; friends?: { u: string; n: string; code?: string }[] }
  | { k: 'room'; room: OutingRoom; note?: string };

const SHIP_SVG =
  '<svg viewBox="0 0 64 40" aria-hidden="true"><path d="M32 4v24" stroke="currentColor" stroke-width="2.4"/><path d="M33.5 6l15 18h-15z" fill="currentColor" opacity=".85"/><path d="M30.5 10L19 24h11.5z" fill="currentColor" opacity=".6"/><path d="M6 28h52l-7 9H13z" fill="currentColor"/></svg>';

export class Lobby {
  readonly el: HTMLDivElement;
  private view: LobbyView = { k: 'start' };
  private code = '';

  constructor(private h: LobbyHandlers) {
    const el = document.createElement('div');
    el.id = 'mpLobby';
    el.className = 'mp-lobby';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', tx('Salir con amigos', 'Fish with friends'));
    for (const ev of ['pointerdown', 'touchstart'] as const) el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.name !== 'code') return;
      const v = normOutingCode(t.value);
      if (v !== t.value) t.value = v;
      this.code = v;
      el.querySelector<HTMLButtonElement>('[data-a="join"]')!.disabled = !outingCodeOk(v);
    });
    el.addEventListener('submit', (e) => {
      e.preventDefault();
      if (outingCodeOk(this.code)) this.h.join(this.code);
    });
    this.el = el;
  }

  get open() {
    return this.el.isConnected;
  }

  show(v: LobbyView) {
    this.view = v;
    if (!this.el.isConnected) document.body.appendChild(this.el);
    this.paint();
  }

  hide() {
    this.el.remove();
  }

  /** Repinta (la sala ha cambiado). */
  refresh(note?: string) {
    if (!this.open) return;
    if (this.view.k === 'room' && note !== undefined) this.view.note = note;
    this.paint();
  }

  private paint() {
    const v = this.view;
    let body = '';
    if (v.k === 'login') {
      body = `<p class="mp-cap">${tx('Para salir a pescar con amigos necesitas tu cuenta: así te encuentran por tu nombre de usuario. Nadie ve tu email.', 'To fish with friends you need your account: that is how they find you by username. Nobody sees your email.')}</p>
        <button class="mp-btn amber wide" data-a="login">${tx('Entrar con mi cuenta', 'Sign in')}</button>`;
    } else if (v.k === 'start') {
      const fr = (v.friends ?? [])
        .filter((f) => f.code)
        .map((f) => `<button class="mp-row mp-frjoin" data-a="joinc" data-code="${esc(f.code!)}"><i class="mp-av">${esc(f.n.slice(0, 1).toUpperCase())}</i><span><b>${esc(f.n)}</b><small>${tx('está en una salida', 'is on a trip')} · ${esc(f.code!)}</small></span><em>${tx('Unirse', 'Join')}</em></button>`)
        .join('');
      body = `<p class="mp-cap">${tx('Mismo mar, mismos bancos de calamar y la misma hora para todos. Cada uno en su barco... o todos en el de uno, que sale más barato en gasoil.', 'Same sea, same squid schools and the same clock for everyone. Each in their own boat... or all in one, cheaper on diesel.')}</p>
        ${fr ? `<div class="mp-list">${fr}</div>` : ''}
        <button class="mp-btn amber wide" data-a="create" ${v.busy ? 'disabled' : ''}>${SHIP_SVG}<span>${tx('Crear salida', 'Start a trip')}</span></button>
        <form class="mp-join" autocomplete="off">
          <label>${tx('¿Te han pasado un código?', 'Got a code?')}</label>
          <div><input name="code" maxlength="5" inputmode="text" autocapitalize="characters" spellcheck="false" placeholder="ABCDE" value="${esc(this.code)}" aria-label="${tx('Código de la salida', 'Trip code')}"/><button type="submit" class="mp-btn" data-a="join" ${outingCodeOk(this.code) && !v.busy ? '' : 'disabled'}>${tx('Unirme', 'Join')}</button></div>
        </form>
        ${v.err ? `<p class="mp-err">${esc(v.err)}</p>` : ''}`;
    } else {
      const r = v.room;
      const me = r.me.u;
      const ms = r.members;
      const mySk = skipperOf(ms, me);
      const host = r.host;
      const rows = ms
        .map((m) => {
          const sk = skipperOf(ms, m.u);
          const skN = sk ? (r.member(sk)?.n ?? '') : '';
          const crew = crewOf(ms, m.u).length;
          const c = m.lv !== undefined ? LIVERY_TAG[m.lv % LIVERY_TAG.length] : '#8aa';
          const what = sk ? tx(`a bordo de ${esc(skN)}`, `aboard ${esc(skN)}'s boat`) : crew ? tx(`su barco · ${crew + 1} a bordo`, `own boat · ${crew + 1} aboard`) : tx('su propio barco', 'own boat');
          return `<div class="mp-row ${m.u === me ? 'me' : ''}"><i class="mp-av" style="--c:${c}">${esc(m.n.slice(0, 1).toUpperCase())}</i><span><b>${m.u === me ? tx('Tú', 'You') : esc(m.n)}${m.u === host ? ` <em class="mp-host">${tx('anfitrión', 'host')}</em>` : ''}</b><small>${what} · ${m.sea ? tx('en el mar', 'at sea') : tx('en el muelle', 'on the dock')}</small></span></div>`;
        })
        .join('');
      const skippers = ms.filter((m) => m.u !== me && m.r === 'own' && skipperOf(ms, m.u) === null && crewOf(ms, me).length === 0);
      const seg = `<div class="mp-seg" role="radiogroup">
          <button role="radio" class="${mySk ? '' : 'on'}" aria-checked="${!mySk}" data-a="own">${tx('Mi propio barco', 'My own boat')}</button>
          ${skippers.map((s) => `<button role="radio" class="${mySk === s.u ? 'on' : ''}" aria-checked="${mySk === s.u}" data-a="board" data-u="${esc(s.u)}">${tx('A bordo de', 'Aboard')} ${esc(s.n)}</button>`).join('')}
        </div>`;
      const st = r.status === 'ok' ? '' : r.status === 'joining' ? tx('Conectando con la salida…', 'Connecting to the trip…') : tx('Sin conexión. Reintentando…', 'Offline. Retrying…');
      const started = r.startAt !== null;
      body = `<div class="mp-code"><small>${tx('Código de la salida', 'Trip code')}</small><b>${r.code}</b><button class="mp-btn sm" data-a="copy">${tx('Copiar', 'Copy')}</button></div>
        <button class="mp-btn wa wide" data-a="share">${tx('Invitar por WhatsApp', 'Invite via WhatsApp')}</button>
        <h4>${tx('En la salida', 'On this trip')} · ${ms.length}/${OUTING_MAX}</h4>
        <div class="mp-list">${rows}</div>
        <h4>${tx('¿Cómo vas?', 'How are you going?')}</h4>
        ${seg}
        <p class="mp-hint">${mySk ? tx('El patrón lleva el timón y fondea. Tú pescas con tu caña y tus capturas son tuyas.', 'The skipper steers and anchors. You fish with your own rod and keep your catches.') : tx('Navegas tú. Los demás verán tu barco con tu nombre.', 'You steer. The others will see your boat with your name.')}</p>
        ${st ? `<p class="mp-err">${st}</p>` : ''}
        ${v.note ? `<p class="mp-note">${esc(v.note)}</p>` : ''}
        <button class="mp-btn amber wide big" data-a="sail" ${r.status === 'ok' ? '' : 'disabled'}>${SHIP_SVG}<span>${started ? tx('Zarpar (ya han salido)', 'Set sail (they are out)') : tx('Zarpar', 'Set sail')}</span></button>
        <button class="mp-link" data-a="leave">${tx('Salir de la salida', 'Leave the trip')}</button>`;
    }
    this.el.innerHTML = `<div class="mp-box">
      <button class="mp-x" data-a="close" aria-label="${tx('Cerrar', 'Close')}">×</button>
      <h2>${tx('Salir con amigos', 'Fish with friends')}</h2>
      ${body}
    </div>`;
  }

  private onClick(e: MouseEvent) {
    const t = e.target as HTMLElement;
    if (t === this.el) return this.h.close();
    const b = t.closest<HTMLElement>('[data-a]');
    if (!b || (b as HTMLButtonElement).disabled) return;
    const a = b.dataset.a;
    if (a === 'join' && b.tagName === 'BUTTON' && (b as HTMLButtonElement).type === 'submit') return; // lo lleva el submit
    e.preventDefault();
    switch (a) {
      case 'close':
        return this.h.close();
      case 'login':
        return this.h.login();
      case 'create':
        return this.h.create();
      case 'joinc':
        return this.h.join(b.dataset.code ?? '');
      case 'copy':
        return this.h.copy();
      case 'share':
        return this.h.share();
      case 'own':
        return this.h.role(null);
      case 'board':
        return this.h.role(b.dataset.u ?? null);
      case 'sail':
        return this.h.sail();
      case 'leave':
        return this.h.leave();
    }
  }
}
