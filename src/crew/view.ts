/**
 * Pantalla «Tripulación» (dentro de Features): Clan, Amigos, Ranking y Chat, con datos reales de
 * Supabase (supabase/egi-crew.sql). Sin sesión invita a entrar con la cuenta; si el servidor aún no
 * tiene la Tripulación o no hay red, lo dice con buenas palabras.
 */
import './crew.css';
import { tx, LOCALE } from '../i18n';
import { GAME } from '../config/game';
import { CAPTAIN, ICON } from '../ui/icons';
import { SPECIES, type SpeciesId } from '../data/species';
import * as api from './api';
import { joinOuting, inviteFriend } from '../boat/mp';
import { S, onCrew, refreshCrew, refreshFriends, refreshRank, loadMessages, send, setChatVisible, isFishing, repaintBadges, pendingInvite, clearInvite, shareCrew, type CrewEvent } from './live';
import { crewFlag, emblemIcon } from './flag';
import {
  CREW_MAX,
  EMBLEMS,
  FLAG_COLORS,
  MSG_MAX,
  USERNAME_RE,
  ago,
  cleanCrewName,
  cleanMessage,
  cleanMotto,
  codeOk,
  errText,
  esc,
  flagOf,
  fmtKg,
  initial,
  nameColor,
  normCode,
  normUsername,
  type CrewErr,
  type FishingPresence,
} from './logic';

export type CrewSub = 'clan' | 'friends' | 'rank' | 'chat';

/* Estado de la pantalla que sobrevive a cambiar de pestaña. */
const draft = { name: '', motto: '', a: 0, b: 2, e: 0, open: true };
let creating = false;
let searchQ = '';
let hits: api.CrewHit[] | undefined;
let hitsErr: CrewErr | null = null;
let codeDraft = '';
let friendDraft = '';
let chatDraft = '';
let rankSeg: 'crews' | 'mine' = 'crews';
/** Vista que tiene el chat a la vista (para marcar leídos). */
let chatOwner: CrewView | null = null;

const captainName = () => tx(GAME.mentorName, GAME.mentorName.replace('Capitán', 'Captain'));
const capSay = (html: string) =>
  `<div class="ft-cap"><div class="ft-capface">${CAPTAIN}</div><div class="ft-say"><b>${captainName()}</b><p>${html}</p></div></div>`;
const avatar = (name: string, dot?: 'on' | 'off') =>
  `<span class="ft-av" style="--c:${nameColor(name)}">${esc(initial(name))}${dot ? `<i class="ft-dot ${dot}"></i>` : ''}</span>`;
const whereTxt = (f: FishingPresence) =>
  f.w === 'barco' ? tx('pescando en barco', 'fishing by boat') : f.p ? tx(`pescando en ${esc(f.p)}`, `fishing at ${esc(f.p)}`) : tx('pescando desde costa', 'fishing from the shore');
const speciesName = (id: string | null) => (id && SPECIES[id as SpeciesId] ? SPECIES[id as SpeciesId].common : tx('Calamar', 'Squid'));
const num = (n: number) => n.toLocaleString(LOCALE);
const pts = (n: number) => `${num(n)} ${tx('pts', 'pts')}`;
/** Botón de la salida en barco con amigos: unirse a la suya (si está en una) o invitarle a la mía. */
const mpBtn = (uid: string, name: string, code?: string) =>
  code
    ? `<button class="cw-link" data-act="mp-join" data-code="${esc(code)}">${tx('Unirse a su salida', 'Join their trip')}</button>`
    : `<button class="cw-link" data-act="mp-invite" data-uid="${esc(uid)}" data-name="${esc(name)}">${tx('Invitar a mi barco', 'Invite to my boat')}</button>`;
const retryCard = (k: CrewErr) => `<div class="ft-card cw-empty"><p>${errText(k)}</p><button class="ft-btn amber" data-act="retry">${tx('Reintentar', 'Retry')}</button></div>`;

function msgTime(iso: string): string {
  const d = new Date(iso);
  const hm = d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? hm : `${d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' })} ${hm}`;
}

/** Monta la pestaña pedida de la Tripulación dentro de `root`. */
export function mountCrew(root: HTMLElement, sub: CrewSub) {
  return new CrewView(root, sub);
}

class CrewView {
  private main: HTMLElement;
  private toastEl: HTMLElement;
  private toastT = 0;
  private busy = false;
  private off: () => void;
  private mo: MutationObserver;
  private gone = false;

  constructor(
    private root: HTMLElement,
    private sub: CrewSub,
  ) {
    root.classList.add('cw');
    root.innerHTML = `<div class="cw-toast" role="status" hidden></div><div class="cw-main"></div>`;
    this.toastEl = root.querySelector('.cw-toast')!;
    this.main = root.querySelector('.cw-main')!;
    root.addEventListener('click', (e) => void this.onClick(e));
    root.addEventListener('submit', (e) => void this.onSubmit(e));
    root.addEventListener('input', (e) => this.onInput(e));
    this.off = onCrew((ev) => this.onEvent(ev));
    const feat = document.getElementById('feat');
    this.mo = new MutationObserver(() => {
      if (!this.root.isConnected || feat?.classList.contains('hidden')) this.dispose();
    });
    if (feat) this.mo.observe(feat, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    if (sub === 'chat') {
      chatOwner = this;
      setChatVisible(true);
    }
    this.render();
    this.load();
    repaintBadges();
  }

  private dispose() {
    if (this.gone) return;
    this.gone = true;
    this.off();
    this.mo.disconnect();
    if (chatOwner === this) {
      chatOwner = null;
      setChatVisible(false);
    }
  }

  /** Lo que hay que pedir al servidor al abrir la pestaña. */
  private load() {
    if (!S.me) return;
    void refreshCrew().then(() => {
      if (this.sub === 'clan' && S.crew === null && hits === undefined) void this.search(searchQ);
    });
    if (this.sub === 'friends') void refreshFriends();
    if (this.sub === 'rank' || this.sub === 'clan') void refreshRank();
    if (this.sub === 'chat' && S.crew) void loadMessages();
  }

  private onEvent(ev: CrewEvent) {
    if (!this.root.isConnected) return this.dispose();
    if (ev === 'profile') {
      this.render();
      this.load();
      return;
    }
    if (ev === 'msgs') {
      if (this.sub === 'chat') this.paintMsgs();
      return;
    }
    if (ev === 'fishing') {
      if (this.sub === 'friends') this.paintFishing();
      else if ((this.sub === 'clan' || this.sub === 'rank') && S.crew) this.render();
      return;
    }
    if (ev === 'friends' && this.sub !== 'friends') return;
    if (ev === 'rank' && this.sub !== 'rank' && this.sub !== 'clan') return;
    this.render();
  }

  /* ------------------------------------------------------------------ pintar */
  private render() {
    // Si se está escribiendo, no se repinta (se perdería el foco); ya se verá al terminar.
    const focused = this.main.querySelector<HTMLInputElement>('input:focus');
    if (focused && focused.name !== 'm' && this.main.innerHTML) return;
    const y = this.scroller()?.scrollTop ?? 0;
    this.main.innerHTML = this.html();
    const sc = this.scroller();
    if (this.sub === 'chat') this.paintMsgs(true);
    else if (sc) sc.scrollTop = y;
  }

  private scroller() {
    return this.root.closest<HTMLElement>('.ft-body');
  }

  private html(): string {
    if (!S.me) return this.signIn();
    if (S.crew === undefined) {
      if (S.crewErr) return this.errorCard(S.crewErr);
      return capSay(tx('Pasando lista en cubierta…', 'Calling the roll on deck…')) + `<p class="ft-note">${tx('Cargando…', 'Loading…')}</p>`;
    }
    switch (this.sub) {
      case 'clan':
        return S.crew ? this.myCrew(S.crew) : this.noCrew();
      case 'friends':
        return this.friends();
      case 'rank':
        return this.ranking();
      case 'chat':
        return this.chat();
    }
  }

  private signIn(): string {
    const inv = pendingInvite();
    return `${capSay(
      inv
        ? tx(
            `¡Te han invitado a una tripulación (código <b>${esc(inv)}</b>)! Entra con tu cuenta y te subo a bordo en un periquete.`,
            `You have been invited to a crew (code <b>${esc(inv)}</b>)! Sign in and I will get you aboard in a jiffy.`,
          )
        : tx(
            'Un pescador solo es un náufrago con caña. Para enrolarte en una <b>tripulación</b>, hacer amigos y charlar en cubierta necesito saber quién eres: entra con tu cuenta.',
            'A lone angler is just a castaway with a rod. To join a <b>crew</b>, make friends and chat on deck I need to know who you are: sign in to your account.',
          ),
    )}
      <div class="ft-card cw-hero">
        <div class="cw-heroflag">${crewFlag({ a: 0, b: 2, e: 1 })}</div>
        <ul class="cw-feats">
          <li>${ICON.flag}<span>${tx('Funda tu tripulación con bandera propia o únete con un código', 'Found your crew with its own flag or join with a code')}</span></li>
          <li>${ICON.user}<span>${tx('Amigos y quién está pescando ahora', 'Friends and who is fishing right now')}</span></li>
          <li>${ICON.trophy}<span>${tx('Ranking semanal de tripulaciones', 'Weekly crew ranking')}</span></li>
          <li>${ICON.chat}<span>${tx('Chat de la tripulación en tiempo real', 'Real-time crew chat')}</span></li>
        </ul>
        <button class="ft-btn amber wide" data-act="login">${ICON.cloud}<span>${tx('Entrar con mi cuenta', 'Sign in')}</span></button>
        <p class="ft-note">${tx('La misma cuenta que <b>Pocopescas</b>. A los demás solo se les muestra tu nombre de usuario.', 'The same account as <b>Pocopescas</b>. Others only see your username.')}</p>
      </div>`;
  }

  private errorCard(k: CrewErr): string {
    const say =
      k === 'missing'
        ? tx('¡Rayos y centollas! El astillero aún no ha botado la Tripulación en el servidor. Vuelve en un rato, grumete.', 'Blistering barnacles! The shipyard has not launched the Crew on the server yet. Come back in a while, matey.')
        : k === 'offline'
          ? tx('Sin cobertura ni en la cofa. Cuando vuelva la red, aquí estará tu tripulación.', 'No signal even in the crow\'s nest. When the network is back, your crew will be here.')
          : tx('Se ha enredado el sedal. Prueba otra vez.', 'The line got tangled. Try again.');
    return capSay(say) + retryCard(k);
  }

  /* ---------------------------------------------------------------- Clan */
  /** Tarjeta de invitación recibida por enlace (?tripulacion=CODIGO). */
  private inviteCard(): string {
    const inv = pendingInvite();
    if (!inv) return '';
    if (S.crew) {
      if (S.crew.crew.code === inv) return '';
      return `<div class="ft-card cw-invite"><b>${tx('Invitación a otra tripulación', 'Invite to another crew')}</b><p>${tx(`Te han invitado con el código <b>${esc(inv)}</b>, pero ya estás en <b>${esc(S.crew.crew.name)}</b>. Abandona el barco primero si quieres cambiar.`, `You were invited with the code <b>${esc(inv)}</b>, but you are already in <b>${esc(S.crew.crew.name)}</b>. Abandon ship first if you want to switch.`)}</p><button class="ft-btn sm" data-act="drop-invite">${tx('Descartar', 'Dismiss')}</button></div>`;
    }
    return `<div class="ft-card cw-invite"><b>${tx('¡Te han invitado a bordo!', 'You have been invited aboard!')}</b><p>${tx(`Código de tripulación <b>${esc(inv)}</b>. ¿Te enrolas?`, `Crew code <b>${esc(inv)}</b>. Will you sign on?`)}</p><div class="ft-2btn"><button class="ft-btn" data-act="drop-invite">${tx('Ahora no', 'Not now')}</button><button class="ft-btn amber" data-act="accept-invite">${tx('Unirme', 'Join')}</button></div></div>`;
  }

  private noCrew(): string {
    const f = { a: draft.a, b: draft.b, e: draft.e };
    const swatches = (which: 'a' | 'b') =>
      FLAG_COLORS.map((c, i) => `<button type="button" class="cw-sw ${draft[which] === i ? 'on' : ''}" style="--c:${c}" data-act="pick-${which}" data-i="${i}" aria-label="${tx('Color', 'Colour')} ${i + 1}"></button>`).join('');
    const emblems = EMBLEMS.map((_, i) => `<button type="button" class="cw-emb ${draft.e === i ? 'on' : ''}" data-act="pick-e" data-i="${i}" aria-label="${tx('Emblema', 'Emblem')} ${i + 1}">${emblemIcon(i)}</button>`).join('');
    const form = creating
      ? `<form class="ft-card cw-create" data-form="create">
          <div class="cw-flagprev">${crewFlag(f)}</div>
          <label class="cw-lab">${tx('Nombre de la tripulación', 'Crew name')}<input name="name" maxlength="24" autocomplete="off" value="${esc(draft.name)}" placeholder="${tx('Los Tintaneros', 'The Ink Raiders')}"></label>
          <label class="cw-lab">${tx('Lema (opcional)', 'Motto (optional)')}<input name="motto" maxlength="60" autocomplete="off" value="${esc(draft.motto)}" placeholder="${tx('Del muelle a la leyenda', 'From the quay to legend')}"></label>
          <span class="cw-lab">${tx('Color de la bandera', 'Flag colour')}</span><div class="cw-sws">${swatches('a')}</div>
          <span class="cw-lab">${tx('Color del escudo', 'Badge colour')}</span><div class="cw-sws">${swatches('b')}</div>
          <span class="cw-lab">${tx('Emblema', 'Emblem')}</span><div class="cw-embs">${emblems}</div>
          <div class="ft-seg cw-seg"><button type="button" class="${draft.open ? 'on' : ''}" data-act="open" data-v="1">${tx('Abierta a todos', 'Open to all')}</button><button type="button" class="${draft.open ? '' : 'on'}" data-act="open" data-v="0">${tx('Solo con código', 'Code only')}</button></div>
          <div class="ft-2btn"><button type="button" class="ft-btn" data-act="new-crew">${tx('Cancelar', 'Cancel')}</button><button class="ft-btn amber">${ICON.flag}<span>${tx('Izar bandera', 'Raise the flag')}</span></button></div>
        </form>`
      : `<button class="ft-btn amber wide" data-act="new-crew">${ICON.flag}<span>${tx('Fundar mi tripulación', 'Found my crew')}</span></button>`;
    return `${capSay(
      tx(
        'Aún no tienes barco, grumete. <b>Funda tu tripulación</b> con bandera propia, súbete a una con su <b>código</b> o busca una abierta. Hasta 30 marineros por cubierta.',
        'You have no ship yet, matey. <b>Found your crew</b> with its own flag, hop aboard one with its <b>code</b> or find an open one. Up to 30 sailors per deck.',
      ),
    )}
      ${this.inviteCard()}
      ${form}
      <form class="ft-card cw-row2" data-form="code">
        <label class="cw-lab">${tx('Unirse con código', 'Join with a code')}<input name="code" maxlength="9" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABC123" value="${esc(codeDraft)}"></label>
        <button class="ft-btn amber">${tx('Unirse', 'Join')}</button>
      </form>
      <h4 class="ft-h4">${ICON.globe}${tx('Buscar tripulación', 'Find a crew')}</h4>
      <form class="cw-search" data-form="search" role="search">
        <input name="q" maxlength="24" autocomplete="off" placeholder="${tx('Nombre de la tripulación', 'Crew name')}" value="${esc(searchQ)}">
        <button class="ft-btn sm">${tx('Buscar', 'Search')}</button>
      </form>
      <div class="ft-list" data-hits>${this.hitsHtml()}</div>`;
  }

  private hitsHtml(): string {
    if (hitsErr) return `<p class="ft-note">${errText(hitsErr)}</p>`;
    if (!hits) return `<p class="ft-note">${tx('Buscando…', 'Searching…')}</p>`;
    if (!hits.length) return `<p class="ft-note">${searchQ ? tx('Ninguna tripulación con ese nombre.', 'No crew with that name.') : tx('Todavía no hay tripulaciones. ¡Funda la primera!', 'No crews yet. Found the first one!')}</p>`;
    return hits
      .map((h) => {
        const full = h.members >= CREW_MAX;
        const btn = full
          ? `<span class="cw-tag">${tx('Completa', 'Full')}</span>`
          : h.is_open
            ? `<button class="ft-btn sm amber" data-act="join" data-id="${esc(h.id)}">${tx('Unirse', 'Join')}</button>`
            : `<span class="cw-tag">${tx('Con código', 'Code only')}</span>`;
        return `<div class="ft-row">${crewFlag(flagOf(h), 'ft-flag cw-flag')}<span class="ft-rt"><b>${esc(h.name)}</b><small>${h.members}/${CREW_MAX} ${tx('miembros', 'members')}${h.motto ? ` · «${esc(h.motto)}»` : ''}</small></span>${btn}</div>`;
      })
      .join('');
  }

  private myCrew(c: api.MyCrew): string {
    const me = c.members.find((m) => m.is_me);
    const amCap = me?.role === 'captain';
    const cap = c.members.find((m) => m.role === 'captain');
    const tot = c.members.reduce((a, m) => ({ n: a.n + m.catches, g: a.g + m.grams, p: a.p + m.points }), { n: 0, g: 0, p: 0 });
    const rk = S.rank?.find((r) => r.is_mine);
    const fishingCount = c.members.filter((m) => !m.is_me && isFishing(m.user_id)).length;
    const rows = c.members
      .map((m) => {
        const fz = m.is_me ? null : isFishing(m.user_id);
        const role = m.role === 'captain' ? `<em class="cw-role">${tx('Al mando', 'In command')}</em>` : '';
        const line = fz ? `<span class="cw-live">${whereTxt(fz)}</span>` : `${tx('Rep.', 'Rep.')} ${m.rep ?? '—'} · ${m.catches} ${tx('calamares', 'squid')} · ${fmtKg(m.grams)}`;
        const acts =
          amCap && !m.is_me
            ? `<span class="cw-acts"><button class="cw-link" data-act="pass" data-uid="${esc(m.user_id)}" data-name="${esc(m.username)}">${tx('Pasar el mando', 'Hand over command')}</button><button class="cw-link red" data-act="kick" data-uid="${esc(m.user_id)}" data-name="${esc(m.username)}">${tx('Expulsar', 'Remove')}</button></span>`
            : '';
        return `<div class="ft-row cw-mem ${m.is_me ? 'me' : ''}">${avatar(m.username, m.is_me ? undefined : fz ? 'on' : 'off')}<span class="ft-rt"><b>${esc(m.username)}${m.is_me ? ` <i class="cw-you">${tx('tú', 'you')}</i>` : ''}${role}</b><small>${line}</small>${acts}</span><span class="ft-rv">${pts(m.points)}</span></div>`;
      })
      .join('');
    const say = amCap
      ? tx(
          `Estás al mando de <b>${esc(c.crew.name)}</b>. Invita a tu gente: cada calamar suma 10 puntos y cada 100 g, uno más. El lunes se cuentan las capturas... y las excusas.`,
          `You command <b>${esc(c.crew.name)}</b>. Invite your people: each squid scores 10 points and every 100 g one more. On Monday we count the catches... and the excuses.`,
        )
      : tx(
          `Bienvenido a bordo de <b>${esc(c.crew.name)}</b>. Cada calamar que saques suma para la tripulación: 10 puntos por pieza y 1 por cada 100 g.`,
          `Welcome aboard <b>${esc(c.crew.name)}</b>. Every squid you land counts for the crew: 10 points each and 1 per 100 g.`,
        );
    return `${capSay(say)}
      ${this.inviteCard()}
      <div class="ft-card ft-clan">
        <div class="ft-clanflag">${crewFlag(flagOf(c.crew), 'ft-flag cw-flag')}</div>
        <div class="ft-clanid"><b>${esc(c.crew.name)}</b>${c.crew.motto ? `<small>«${esc(c.crew.motto)}»</small>` : ''}
          <div class="ft-chips"><span>${c.members.length}/${CREW_MAX} ${tx('miembros', 'members')}</span>${rk ? `<span>#${rk.rank} ${tx('esta semana', 'this week')}</span>` : ''}${cap ? `<span>${tx('Al mando', 'Captain')}: ${esc(cap.username)}</span>` : ''}<span>${c.crew.is_open ? tx('Abierta', 'Open') : tx('Solo con código', 'Code only')}</span></div>
        </div>
      </div>
      <div class="ft-stats3"><div><b>${num(tot.p)}</b><small>${tx('puntos semana', 'week points')}</small></div><div><b>${num(tot.n)}</b><small>${tx('calamares', 'squid')}</small></div><div><b>${fmtKg(tot.g)}</b><small>${tx('peso', 'weight')}</small></div></div>
      <div class="ft-card ft-code cw-code"><span class="cw-codet"><small>${tx('Código de invitación', 'Invite code')}</small><b>${esc(c.crew.code)}</b></span><button class="ft-btn sm" data-act="copy-code">${tx('Copiar', 'Copy')}</button></div>
      <button class="ft-btn amber wide" data-act="invite">${ICON.send}<span>${tx('Invitar a la tripulación', 'Invite to the crew')}</span></button>
      <h4 class="ft-h4">${ICON.crew}${tx('Tripulantes', 'Crew members')}${fishingCount ? ` · <span class="cw-live">${fishingCount} ${tx('pescando', 'fishing')}</span>` : ''}</h4>
      <div class="ft-list">${rows}</div>
      <button class="ft-btn wide cw-leave" data-act="leave">${tx('Abandonar el barco', 'Abandon ship')}</button>`;
  }

  /* ---------------------------------------------------------------- Amigos */
  private friends(): string {
    const say = capSay(
      tx(
        'Añade amigos por su <b>nombre de usuario</b>. Aquí verás quién está pescando ahora mismo... y quién dice que pesca pero está en el sofá.',
        'Add friends by their <b>username</b>. Here you will see who is fishing right now... and who says they are fishing but is on the sofa.',
      ),
    );
    const add = `<form class="ft-card cw-row2" data-form="friend">
        <label class="cw-lab">${tx('Añadir amigo', 'Add a friend')}<input name="u" maxlength="21" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="${tx('nombre_de_usuario', 'username')}" value="${esc(friendDraft)}"></label>
        <button class="ft-btn amber">${tx('Enviar', 'Send')}</button>
      </form>
      <div class="ft-card ft-code cw-code"><span class="cw-codet"><small>${tx('Tu nombre de usuario', 'Your username')}</small><b>${esc(S.me!.username)}</b></span><button class="ft-btn sm" data-act="copy-user">${tx('Copiar', 'Copy')}</button></div>`;
    const live = `<h4 class="ft-h4">${ICON.wave}${tx('Pescando ahora', 'Fishing now')}</h4><div class="ft-list" data-fishing>${this.fishingHtml()}</div>`;
    if (S.friends === undefined) return say + live + add + (S.friendsErr ? retryCard(S.friendsErr) : `<p class="ft-note">${tx('Cargando…', 'Loading…')}</p>`);
    const inc = S.friends.filter((f) => f.status === 'incoming');
    const fr = S.friends.filter((f) => f.status === 'friend');
    const out = S.friends.filter((f) => f.status === 'outgoing');
    const incHtml = inc.length
      ? `<h4 class="ft-h4">${ICON.mail}${tx('Solicitudes', 'Requests')} · ${inc.length}</h4><div class="ft-list">${inc
          .map((f) => `<div class="ft-row cw-req">${avatar(f.username)}<span class="ft-rt"><b>${esc(f.username)}</b><small>${tx('quiere ser tu amigo', 'wants to be your friend')} · ${ago(Date.parse(f.since))}</small></span><span class="cw-btns"><button class="ft-btn sm amber" data-act="accept" data-uid="${esc(f.user_id)}">${tx('Aceptar', 'Accept')}</button><button class="ft-btn sm" data-act="reject" data-uid="${esc(f.user_id)}">${tx('Rechazar', 'Decline')}</button></span></div>`)
          .join('')}</div>`
      : '';
    const frHtml = `<h4 class="ft-h4">${ICON.user}${tx('Amigos', 'Friends')} · ${fr.length}</h4>${
      fr.length
        ? `<div class="ft-list">${fr
            .map((f) => {
              const fz = isFishing(f.user_id);
              const best = f.best_weight ? `${tx('Destacada', 'Highlight')}: ${speciesName(f.best_species)} ${fmtKg(f.best_weight)}${f.best_time ? ` · ${ago(Date.parse(f.best_time))}` : ''}` : tx('Aún sin capturas en la nube', 'No catches in the cloud yet');
              return `<div class="ft-row cw-fr">${avatar(f.username, fz ? 'on' : 'off')}<span class="ft-rt"><b>${esc(f.username)}</b><small>${fz ? `<span class="cw-live">${whereTxt(fz)}</span>` : `${tx('Rep.', 'Rep.')} ${f.rep ?? '—'}${f.crew_name ? ` · ${esc(f.crew_name)}` : ''}`}</small><small class="cw-best">${best}</small><span class="cw-acts">${mpBtn(f.user_id, f.username, fz?.o)}</span></span><button class="cw-link red" data-act="unfriend" data-uid="${esc(f.user_id)}" data-name="${esc(f.username)}">${tx('Quitar', 'Remove')}</button></div>`;
            })
            .join('')}</div>`
        : `<p class="ft-note">${tx('Aún no tienes amigos en el puerto. Pide su nombre de usuario a tus compañeros de pesca.', 'No friends in the harbour yet. Ask your fishing mates for their username.')}</p>`
    }`;
    const outHtml = out.length
      ? `<h4 class="ft-h4">${tx('Enviadas', 'Sent')} · ${out.length}</h4><div class="ft-list">${out
          .map((f) => `<div class="ft-row">${avatar(f.username)}<span class="ft-rt"><b>${esc(f.username)}</b><small>${tx('pendiente', 'pending')} · ${ago(Date.parse(f.since))}</small></span><button class="ft-btn sm" data-act="cancel" data-uid="${esc(f.user_id)}">${tx('Cancelar', 'Cancel')}</button></div>`)
          .join('')}</div>`
      : '';
    return say + live + incHtml + add + frHtml + outHtml;
  }

  private fishingHtml(): string {
    if (!S.fishing.length) return `<p class="ft-note">${tx('Ningún amigo ni compañero pescando ahora mismo. Buena ocasión para sacarles ventaja.', 'No friends or crewmates fishing right now. Good time to get ahead of them.')}</p>`;
    const crewIds = new Set((S.crew?.members ?? []).map((m) => m.user_id));
    return S.fishing
      .map((f) => `<div class="ft-row cw-fishrow">${avatar(f.n, 'on')}<span class="ft-rt"><b>${esc(f.n)}</b><small><span class="cw-live">${whereTxt(f)}</span></small></span>${f.o ? mpBtn(f.u, f.n, f.o) : `<span class="cw-tag">${crewIds.has(f.u) ? tx('Tripulación', 'Crew') : tx('Amigo', 'Friend')}</span>`}</div>`)
      .join('');
  }

  private paintFishing() {
    const el = this.main.querySelector<HTMLElement>('[data-fishing]');
    if (el) el.innerHTML = this.fishingHtml();
    // Los puntos verdes de la lista de amigos también cambian (render no repinta si se está escribiendo).
    this.render();
  }

  /* ---------------------------------------------------------------- Ranking */
  private ranking(): string {
    const say = capSay(
      tx(
        'Ranking de la semana: se reinicia cada <b>lunes</b>. Cada calamar, 10 puntos; cada 100 g, uno más. Las sardinas no puntúan, por mucho que insistas.',
        'This week\'s ranking: it resets every <b>Monday</b>. Each squid, 10 points; every 100 g, one more. Sardines do not count, however much you insist.',
      ),
    );
    const seg = `<div class="ft-seg cw-seg"><button class="${rankSeg === 'crews' ? 'on' : ''}" data-act="seg" data-v="crews">${tx('Tripulaciones', 'Crews')}</button><button class="${rankSeg === 'mine' ? 'on' : ''}" data-act="seg" data-v="mine">${tx('Mi tripulación', 'My crew')}</button></div>`;
    let list: string;
    if (rankSeg === 'crews') {
      if (S.rank === undefined) list = S.rankErr ? retryCard(S.rankErr) : `<p class="ft-note">${tx('Cargando…', 'Loading…')}</p>`;
      else if (!S.rank.length) list = `<p class="ft-note">${tx('Todavía no hay tripulaciones en el ranking.', 'No crews in the ranking yet.')}</p>`;
      else
        list = `<div class="ft-list ft-rank">${S.rank
          .map((r) => `<div class="ft-row ${r.is_mine ? 'me' : ''}"><span class="ft-pos ${r.rank <= 3 ? `p${r.rank}` : ''}">${r.rank}</span>${crewFlag(flagOf(r), 'ft-flag cw-flag')}<span class="ft-rt"><b>${esc(r.name)}</b><small>${r.members} ${tx('miembros', 'members')} · ${num(r.catches)} ${tx('calamares', 'squid')} · ${fmtKg(r.grams)}</small></span><span class="ft-rv">${pts(r.points)}</span></div>`)
          .join('')}</div>`;
    } else if (!S.crew) {
      list = `<div class="ft-card cw-empty"><p>${tx('No estás en ninguna tripulación.', 'You are not in a crew.')}</p><button class="ft-btn amber" data-act="go-clan">${tx('Buscar tripulación', 'Find a crew')}</button></div>`;
    } else {
      list = `<div class="ft-list ft-rank">${S.crew.members
        .map((m, i) => `<div class="ft-row ${m.is_me ? 'me' : ''}"><span class="ft-pos ${i < 3 ? `p${i + 1}` : ''}">${i + 1}</span>${avatar(m.username, m.is_me ? undefined : isFishing(m.user_id) ? 'on' : 'off')}<span class="ft-rt"><b>${esc(m.username)}</b><small>${m.catches} ${tx('calamares', 'squid')} · ${fmtKg(m.grams)}</small></span><span class="ft-rv">${pts(m.points)}</span></div>`)
        .join('')}</div>`;
    }
    return `${say}${seg}${list}<p class="ft-note">${tx('Cuentan las capturas guardadas en la nube desde el lunes a las 00:00 (hora de España).', 'Catches saved in the cloud since Monday 00:00 (Spain time) count.')}</p>`;
  }

  /* ---------------------------------------------------------------- Chat */
  private chat(): string {
    if (!S.crew)
      return `${capSay(tx('El chat es para la tripulación, y tú aún vas por libre. Súbete a un barco y hablamos.', 'The chat is for the crew, and you are still a free agent. Get on a ship and we will talk.'))}<div class="ft-card cw-empty"><p>${tx('Únete a una tripulación o funda la tuya para chatear.', 'Join a crew or found your own to chat.')}</p><button class="ft-btn amber" data-act="go-clan">${ICON.flag}<span>${tx('Ir a Clan', 'Go to Clan')}</span></button></div>`;
    return `${capSay(tx(`Chat de <b>${esc(S.crew.crew.name)}</b>. Lo que se dice en cubierta, se queda en cubierta.`, `<b>${esc(S.crew.crew.name)}</b> chat. What is said on deck stays on deck.`))}
      <div class="cw-msgs" aria-live="polite"></div>
      <form class="cw-send" data-form="chat">
        <input name="m" maxlength="${MSG_MAX}" autocomplete="off" enterkeyhint="send" placeholder="${tx('Escribe a tu tripulación…', 'Message your crew…')}" value="${esc(chatDraft)}">
        <button class="ft-btn sm amber" aria-label="${tx('Enviar', 'Send')}">${ICON.send}</button>
      </form>`;
  }

  private paintMsgs(force = false) {
    const box = this.main.querySelector<HTMLElement>('.cw-msgs');
    if (!box) return;
    const sc = this.scroller();
    const near = !sc || sc.scrollHeight - sc.scrollTop - sc.clientHeight < 140;
    if (!S.msgsLoaded) box.innerHTML = `<p class="ft-note">${tx('Cargando mensajes…', 'Loading messages…')}</p>`;
    else if (S.msgsErr && !S.msgs.length) box.innerHTML = `<p class="ft-note">${errText(S.msgsErr)}</p>`;
    else if (!S.msgs.length) box.innerHTML = `<p class="ft-note">${tx('Cubierta en silencio. Rompe el hielo: ¿dónde están entrando?', 'Silence on deck. Break the ice: where are they biting?')}</p>`;
    else {
      let prev: { u: string | null; t: number } | null = null;
      box.innerHTML = S.msgs
        .map((m) => {
          const mine = m.user_id === S.me?.id;
          const t = Date.parse(m.created_at);
          const same = !!prev && prev.u === m.user_id && t - prev.t < 5 * 60000;
          prev = { u: m.user_id, t };
          const name = m.username || 'pescador';
          return `<div class="ft-msg cw-msg ${mine ? 'me' : ''} ${same ? 'cont' : ''}">${mine ? '' : same ? '<span class="cw-avsp"></span>' : avatar(name)}<div class="ft-bub">${same ? '' : `<b style="color:${mine ? '#ffe08a' : nameColor(name)}">${mine ? tx('Tú', 'You') : esc(name)}</b>`}<p>${esc(m.body)}</p><small>${msgTime(m.created_at)}</small></div></div>`;
        })
        .join('');
    }
    if (sc && (force || near)) sc.scrollTop = sc.scrollHeight;
  }

  /* ---------------------------------------------------------------- acciones */
  private toast(msg: string, kind: 'ok' | 'bad' = 'ok') {
    clearTimeout(this.toastT);
    this.toastEl.textContent = msg;
    this.toastEl.className = `cw-toast ${kind}`;
    this.toastEl.hidden = false;
    this.toastT = window.setTimeout(() => (this.toastEl.hidden = true), 4200);
  }

  private async act(run: () => Promise<unknown>, ok?: string): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.root.classList.add('cw-busy');
    try {
      await run();
      if (ok) this.toast(ok, 'ok');
      return true;
    } catch (e) {
      this.toast(errText(e instanceof api.CrewError ? e.kind : 'unknown'), 'bad');
      return false;
    } finally {
      this.busy = false;
      this.root.classList.remove('cw-busy');
    }
  }

  private async search(q: string) {
    searchQ = q;
    hits = undefined;
    hitsErr = null;
    const paint = () => {
      const el = this.main.querySelector<HTMLElement>('[data-hits]');
      if (el) el.innerHTML = this.hitsHtml();
    };
    paint();
    try {
      hits = await api.searchCrews(q.trim());
    } catch (e) {
      hits = [];
      hitsErr = e instanceof api.CrewError ? e.kind : 'unknown';
    }
    if (this.root.isConnected) paint();
  }

  private confirm(html: string, okLabel: string, danger = false): Promise<boolean> {
    return new Promise((resolve) => {
      const el = document.createElement('div');
      el.className = 'cw-modal';
      el.innerHTML = `<div class="cw-dialog" role="dialog" aria-modal="true"><div class="ft-capface">${CAPTAIN}</div><p>${html}</p><div class="ft-2btn"><button class="ft-btn" data-v="0">${tx('Mejor no', 'Better not')}</button><button class="ft-btn ${danger ? 'cw-red' : 'amber'}" data-v="1">${okLabel}</button></div></div>`;
      const done = (v: boolean) => {
        el.remove();
        resolve(v);
      };
      el.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>('[data-v]');
        if (b) done(b.dataset.v === '1');
        else if (e.target === el) done(false);
      });
      (document.getElementById('feat') ?? document.body).append(el);
    });
  }

  private async copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      this.toast(tx('Copiado.', 'Copied.'));
    } catch {
      this.toast(text);
    }
  }

  private onInput(e: Event) {
    const t = e.target as HTMLInputElement;
    if (t.name === 'name') draft.name = t.value;
    else if (t.name === 'motto') draft.motto = t.value;
    else if (t.name === 'code') codeDraft = t.value;
    else if (t.name === 'u') friendDraft = t.value;
    else if (t.name === 'm') chatDraft = t.value;
    else if (t.name === 'q') searchQ = t.value;
  }

  private async onClick(e: Event) {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!b || !this.root.contains(b)) return;
    const act = b.dataset.act!;
    const uid = b.dataset.uid ?? '';
    const name = esc(b.dataset.name ?? '');
    switch (act) {
      case 'mp-join':
      case 'mp-invite':
        // Salida con amigos en barco (src/boat/mp).
        void (act === 'mp-join' ? joinOuting(b.dataset.code ?? '') : inviteFriend(uid, b.dataset.name ?? ''));
        return;
      case 'login':
        void import('../cloud/view').then((m) => m.openAccount());
        return;
      case 'retry':
        api.forgetMissing();
        S.crewErr = null;
        this.main.innerHTML = '';
        this.render();
        await Promise.all([refreshCrew(), refreshFriends(), refreshRank()]);
        if (S.crew === null && this.sub === 'clan') void this.search(searchQ);
        return;
      case 'new-crew':
        creating = !creating;
        this.main.innerHTML = '';
        this.render();
        if (creating) this.main.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
        return;
      case 'pick-a':
      case 'pick-b':
      case 'pick-e': {
        const k = act.slice(5) as 'a' | 'b' | 'e';
        draft[k] = Number(b.dataset.i) || 0;
        b.parentElement?.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        const prev = this.main.querySelector('.cw-flagprev');
        if (prev) prev.innerHTML = crewFlag({ a: draft.a, b: draft.b, e: draft.e });
        return;
      }
      case 'open':
        draft.open = b.dataset.v === '1';
        b.parentElement?.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        return;
      case 'join': {
        const id = b.dataset.id!;
        if (await this.act(() => api.joinCrew(id), tx('¡A bordo! Ya eres parte de la tripulación.', 'All aboard! You are part of the crew now.'))) await this.afterCrewChange();
        return;
      }
      case 'accept-invite': {
        const code = pendingInvite();
        if (!code) return;
        if (await this.act(() => api.joinByCode(code), tx('¡A bordo! Ya eres parte de la tripulación.', 'All aboard! You are part of the crew now.'))) {
          clearInvite();
          await this.afterCrewChange();
        } else if (!S.crew) {
          // Código que ya no vale: se descarta para no insistir.
          clearInvite();
          this.render();
        }
        return;
      }
      case 'drop-invite':
        clearInvite();
        this.main.innerHTML = '';
        this.render();
        return;
      case 'leave': {
        const c = S.crew;
        if (!c) return;
        const amCap = c.members.find((m) => m.is_me)?.role === 'captain';
        const msg =
          c.members.length <= 1
            ? tx('Eres el último a bordo: si te vas, la tripulación <b>se hunde</b> con su chat. ¿Seguro?', 'You are the last one aboard: if you leave, the crew <b>sinks</b> with its chat. Sure?')
            : amCap
              ? tx('Si abandonas el barco, el mando pasa al tripulante más veterano. ¿Seguro?', 'If you abandon ship, command passes to the longest-serving member. Sure?')
              : tx(`¿Abandonar <b>${esc(c.crew.name)}</b>? Podrás volver si te dan el código.`, `Abandon <b>${esc(c.crew.name)}</b>? You can come back with the code.`);
        if (!(await this.confirm(msg, tx('Abandonar', 'Abandon'), true))) return;
        if (await this.act(() => api.leaveCrew(), tx('Has desembarcado. El mar sigue ahí.', 'You have disembarked. The sea is still there.'))) {
          hits = undefined;
          await this.afterCrewChange();
          void this.search('');
        }
        return;
      }
      case 'kick':
        if (!(await this.confirm(tx(`¿Expulsar a <b>${name}</b> de la tripulación? Al agua... con cariño.`, `Remove <b>${name}</b> from the crew? Overboard... with love.`), tx('Expulsar', 'Remove'), true))) return;
        if (await this.act(() => api.kickMember(uid), tx('Tripulante expulsado.', 'Member removed.'))) await refreshCrew();
        return;
      case 'pass':
        if (!(await this.confirm(tx(`¿Pasar el mando a <b>${name}</b>? Tú seguirás como tripulante.`, `Hand over command to <b>${name}</b>? You will stay on as crew.`), tx('Pasar el mando', 'Hand over')))) return;
        if (await this.act(() => api.passCommand(uid), tx('Nuevo capitán al timón.', 'New captain at the helm.'))) await refreshCrew();
        return;
      case 'copy-code':
        if (S.crew) await this.copy(S.crew.crew.code);
        return;
      case 'invite':
        if (S.crew) {
          const r = await shareCrew(S.crew.crew, S.crew.members.length);
          if (r === 'failed') this.toast(tx('No se pudo compartir. Copia el código y pásalo a mano.', 'Could not share. Copy the code and send it by hand.'), 'bad');
        }
        return;
      case 'copy-user':
        if (S.me) await this.copy(S.me.username);
        return;
      case 'accept':
        if (await this.act(() => api.respondFriend(uid, true), tx('¡Nuevo amigo en el puerto!', 'New friend in the harbour!'))) await refreshFriends();
        return;
      case 'reject':
        if (await this.act(() => api.respondFriend(uid, false))) await refreshFriends();
        return;
      case 'cancel':
        if (await this.act(() => api.removeFriend(uid))) await refreshFriends();
        return;
      case 'unfriend':
        if (!(await this.confirm(tx(`¿Quitar a <b>${name}</b> de tus amigos?`, `Remove <b>${name}</b> from your friends?`), tx('Quitar', 'Remove'), true))) return;
        if (await this.act(() => api.removeFriend(uid))) await refreshFriends();
        return;
      case 'seg':
        rankSeg = b.dataset.v === 'mine' ? 'mine' : 'crews';
        this.render();
        return;
      case 'go-clan':
        document.querySelector<HTMLElement>('#feat .ft-tabs [data-sub="clan"]')?.click();
        return;
    }
  }

  private async afterCrewChange() {
    creating = false;
    this.main.innerHTML = '';
    await refreshCrew();
    void refreshRank();
  }

  private async onSubmit(e: Event) {
    e.preventDefault();
    const f = e.target as HTMLFormElement;
    const kind = f.dataset.form;
    const val = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | null)?.value ?? '';
    if (kind !== 'chat') (document.activeElement as HTMLElement | null)?.blur?.();
    if (kind === 'search') {
      void this.search(val('q'));
      return;
    }
    if (kind === 'create') {
      const n = cleanCrewName(val('name'));
      if (!n) return this.toast(errText('bad_name'), 'bad');
      const ok = await this.act(
        () => api.createCrew({ name: n, motto: cleanMotto(val('motto')), a: draft.a, b: draft.b, e: draft.e, open: draft.open }),
        tx(`¡Bandera izada! «${n}» ya surca los mares.`, `Flag raised! "${n}" now sails the seas.`),
      );
      if (ok) {
        draft.name = '';
        draft.motto = '';
        await this.afterCrewChange();
      }
      return;
    }
    if (kind === 'code') {
      const c = normCode(val('code'));
      if (!codeOk(c)) return this.toast(tx('El código tiene 6 letras y números (por ejemplo ABC123).', 'The code has 6 letters and numbers (for example ABC123).'), 'bad');
      if (await this.act(() => api.joinByCode(c), tx('¡A bordo! Ya eres parte de la tripulación.', 'All aboard! You are part of the crew now.'))) {
        codeDraft = '';
        await this.afterCrewChange();
      }
      return;
    }
    if (kind === 'friend') {
      const u = normUsername(val('u'));
      if (!USERNAME_RE.test(u)) return this.toast(tx('Nombre de usuario: 3 a 20 letras minúsculas, números o _.', 'Username: 3 to 20 lowercase letters, numbers or _.'), 'bad');
      if (u === S.me?.username.toLowerCase()) return this.toast(errText('self'), 'bad');
      let res = 'sent' as 'sent' | 'accepted';
      const ok = await this.act(async () => {
        res = await api.requestFriend(u);
      });
      if (ok) {
        friendDraft = '';
        this.toast(res === 'accepted' ? tx('¡Ya sois amigos! Te había buscado antes.', 'You are friends now! They had asked you first.') : tx('Solicitud enviada. Ahora a esperar, como con la caña.', 'Request sent. Now we wait, like with the rod.'));
        await refreshFriends();
      }
      return;
    }
    if (kind === 'chat') {
      const input = f.elements.namedItem('m') as HTMLInputElement;
      const m = cleanMessage(input.value);
      if (!m || this.busy) return;
      this.busy = true;
      input.value = '';
      chatDraft = '';
      try {
        await send(m);
      } catch (err) {
        input.value = m;
        chatDraft = m;
        this.toast(errText(err instanceof api.CrewError ? err.kind : 'unknown'), 'bad');
      } finally {
        this.busy = false;
        input.focus();
      }
    }
  }
}
