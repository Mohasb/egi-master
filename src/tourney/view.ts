/**
 * Pantalla de Torneos (dentro de src/ui/features.ts): pestaña del torneo semanal online y pestaña de
 * torneos contra bots. El HTML sale síncrono y lo que viene de la nube se rellena después.
 */
import { tx, isEn, LOCALE } from '../i18n';
import type { SaveData } from '../save';
import { CAPTAIN, COIN, ICON } from '../ui/icons';
import { GAME } from '../config/game';
import * as fx from '../ui/fx/epic';
import { dayKey } from '../features/state';
import { BOTS, dailyBotRule, fmtScore, isoWeek, myRank, decodeChallenge, TIER_IDS, TIERS, weeklyPrize, weeklyTourney, type Tier, type Venue } from './logic';
import { activeRun, flushWeek, lastResult, payOut, quitRun, ruleName, runStandings, startRun, weekLocal } from './run';
import { claimPrizes, fetchChallengeBoard, fetchWeekBoard, signedIn, type CloudFail } from './cloud';
import { clearInvite, inviteChallenge, inviteWeekly, pendingInvite } from './invite';

export interface TourneyCtx {
  save: SaveData;
  rerender: () => void;
  close: () => void;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const coinN = (n: number) => `<span class="ft-coin">${COIN}<b>${n.toLocaleString(LOCALE)}</b></span>`;
const capName = () => tx(GAME.mentorName, GAME.mentorName.replace('Capitán', 'Captain'));
const capSay = (html: string) => `<div class="ft-cap"><div class="ft-capface">${CAPTAIN}</div><div class="ft-say"><b>${capName()}</b><p>${html}</p></div></div>`;
const venueName = (v: Venue | 'libre') => (v === 'costa' ? tx('Desde costa', 'From the shore') : v === 'barco' ? tx('En barco', 'By boat') : tx('Costa o barco', 'Shore or boat'));
const mm = (s: number) => `${Math.round(s / 60)} min`;

export const TOURNEY_TABS = (): [string, string, string][] => [
  ['week', tx('Semanal', 'Weekly'), ICON.globe],
  ['bots', tx('Contra bots', 'Vs bots'), ICON.trophy],
];

let pickVenue: Venue = 'costa';
let quitArmed = false;

/* ------------------------------------------------------------------ HTML */

export function tourneyHtml(sub: string, save: SaveData): string {
  return sub === 'bots' ? botsHtml(save) : weekHtml();
}

function weekHtml(): string {
  const wk = weeklyTourney(isoWeek(Date.now()));
  const mine = weekLocal();
  const num = wk.week.key.split('-W')[1];
  const say = capSay(
    tx(
      'Cada semana, un torneo para todos los calamareros del puerto. <b>Cada captura que vale suma sola</b>: tú pesca y yo apunto. Al cerrar el domingo, reparto el botín. Para salir en la clasificación necesitas tu cuenta.',
      'Every week, one tourney for every squid hunter in the harbour. <b>Every valid catch counts on its own</b>: you fish, I keep score. When it closes on Sunday, I share out the loot. You need your account to be on the board.',
    ),
  );
  return `${say}
    <div class="ft-card ft-hero tn-week">
      <small class="ft-kick">${tx('Torneo semanal', 'Weekly tourney')} · ${tx('semana', 'week')} ${num}</small>
      <b class="ft-herot">${esc(tx(wk.name[0], wk.name[1]))}</b>
      <span class="ft-herod">${ruleName(wk.rule.kind, wk.rule.cloth)}</span>
      <div class="ft-chips"><span>${venueName(wk.venue)}</span><span>${tx('Lunes a domingo (UTC)', 'Monday to Sunday (UTC)')}</span></div>
      <div class="ft-timer"><small>${tx('Cierra en', 'Closes in')}</small><b data-until="${wk.week.end}">--:--:--</b></div>
      <div class="ft-podium"><div class="p2"><i>2</i>${coinN(weeklyPrize(2))}</div><div class="p1"><i>1</i>${coinN(weeklyPrize(1))}</div><div class="p3"><i>3</i>${coinN(weeklyPrize(3))}</div></div>
      <div class="tn-mine">${tx('Tu marca', 'Your mark')}: <b>${fmtScore(wk.rule.kind, mine.score, isEn)}</b> <small>· ${mine.n} ${tx(mine.n === 1 ? 'captura válida' : 'capturas válidas', mine.n === 1 ? 'valid catch' : 'valid catches')}</small></div>
      <button class="ft-btn wide tn-invite" data-tn-invw>${ICON.send}${tx('Invitar a un amigo', 'Invite a friend')}</button>
    </div>
    <div data-tn-claim></div>
    <h4 class="ft-h4">${ICON.globe}${tx('Clasificación', 'Leaderboard')}</h4>
    <div class="tn-wboard" data-tn-board><p class="lb-note">${tx('Cargando...', 'Loading...')}</p></div>
    <p class="ft-note">${tx(
      `Premios: 1.º ${weeklyPrize(1)}, 2.º ${weeklyPrize(2)}, 3.º ${weeklyPrize(3)}, del 4.º al 10.º ${weeklyPrize(4)} y ${weeklyPrize(11)} por participar. Se cobran al abrir esta pantalla cuando cierra la semana. La nasa y la basura no cuentan.`,
      `Prizes: 1st ${weeklyPrize(1)}, 2nd ${weeklyPrize(2)}, 3rd ${weeklyPrize(3)}, 4th to 10th ${weeklyPrize(4)} and ${weeklyPrize(11)} for taking part. Collected when you open this screen after the week closes. Pots and rubbish do not count.`,
    )}</p>`;
}

function botsHtml(save: SaveData): string {
  const run = activeRun();
  const last = lastResult();
  const say = capSay(
    tx(
      'Torneos rápidos contra los de siempre: una partida, reloj en marcha y a ver quién saca más. <b>Solo corre el tiempo mientras pescas</b> en el sitio del torneo. Pagas la inscripción y el podio cobra.',
      'Quick tourneys against the usual crowd: one session, clock running, and may the best angler win. <b>Time only runs while you fish</b> at the tourney spot. Pay the entry fee; the podium gets paid.',
    ),
  );
  let main = '';
  const inv = pendingInvite();
  if (inv?.kind === 'challenge') {
    const c = inv.c;
    const d = TIERS[c.tier];
    const poor = save.doblones < d.entry;
    main += `<div class="ft-card tn-friend">
      <small class="ft-kick">${tx('Reto de un amigo', 'Challenge from a friend')}</small>
      <b class="tn-runt">${tx(d.name[0], d.name[1])}</b>
      <div class="ft-chips"><span>${venueName(c.venue)}</span><span>${ruleName(c.kind)}</span><span>${d.bots} ${tx('rivales', 'rivals')} · ${mm(d.durS)}</span></div>
      <p class="tn-mine">${tx('Los mismos rivales y las mismas capturas que tu amigo. A ver quién queda mejor.', 'Same rivals and same catches as your friend. Let us see who does better.')} <span class="tn-code">${esc(inv.code)}</span></p>
      ${run ? `<p class="tn-poor">${tx('Termina antes el torneo que tienes en marcha.', 'Finish your current tourney first.')}</p>` : `<button class="ft-btn amber wide" data-tn-join ${poor ? 'disabled' : ''}>${tx('Aceptar el reto', 'Accept the challenge')} · ${coinN(d.entry)}</button>${poor ? `<small class="tn-poor">${tx('No te llegan los doblones', 'Not enough doubloons')}</small>` : ''}`}
      <div data-tn-cboard="${esc(inv.code)}"></div>
    </div>`;
  }
  if (run) {
    const D = TIERS[run.tier].durS;
    const rows = runStandings(run);
    const rank = myRank(rows);
    main += `<div class="ft-card tn-run">
      <small class="ft-kick">${tx('Torneo en marcha', 'Tourney in progress')}</small>
      <b class="tn-runt">${tx(TIERS[run.tier].name[0], TIERS[run.tier].name[1])}</b>
      <div class="ft-chips"><span>${venueName(run.venue)}</span><span>${ruleName(run.kind)}</span></div>
      <span class="ft-bar"><i style="width:${Math.round((run.played / D) * 100)}%"></i></span>
      <p class="tn-mine">${tx('Vas', 'You are')} <b>${rank}.º</b> ${tx('de', 'of')} ${rows.length} · ${tx('quedan', 'left')} ${Math.ceil((D - run.played) / 60)} min</p>
      <div class="tn-acts"><button class="ft-btn amber" data-tn-go>${tx('¡A pescar!', "Let's fish!")}</button><button class="ft-btn ${quitArmed ? 'red' : ''}" data-tn-quit>${quitArmed ? tx('¿Seguro? Pierdes la inscripción', 'Sure? You lose the entry fee') : tx('Retirarse', 'Withdraw')}</button></div>
    </div>`;
  } else {
    const today = dayKey(new Date());
    main += `<div class="tn-venue" role="radiogroup">
        <button data-tn-venue="costa" class="${pickVenue === 'costa' ? 'on' : ''}">${tx('Desde costa', 'From the shore')}</button>
        <button data-tn-venue="barco" class="${pickVenue === 'barco' ? 'on' : ''}">${tx('En barco', 'By boat')}</button>
      </div>
      <div class="tn-tiers">${TIER_IDS.map((t) => {
        const d = TIERS[t];
        const rule = dailyBotRule(today, t);
        const poor = save.doblones < d.entry;
        return `<div class="ft-card tn-tier t-${t}">
          <div class="tn-tierh"><b>${tx(d.name[0], d.name[1])}</b><small>${tierLabel(t)}</small></div>
          <p>${ruleName(rule.kind)} · ${d.bots} ${tx('rivales', 'rivals')} · ${mm(d.durS)}</p>
          <div class="tn-prizes"><span><i>1</i>${coinN(d.prizes[0])}</span><span><i>2</i>${coinN(d.prizes[1])}</span><span><i>3</i>${coinN(d.prizes[2])}</span></div>
          <button class="ft-btn amber wide" data-tn-tier="${t}" ${poor ? 'disabled' : ''}>${tx('Inscribirme', 'Sign up')} · ${coinN(d.entry)}</button>
          ${poor ? `<small class="tn-poor">${tx('No te llegan los doblones', 'Not enough doubloons')}</small>` : ''}
        </div>`;
      }).join('')}</div>`;
  }
  const lastHtml = last
    ? `<h4 class="ft-h4">${ICON.medal}${tx('Último torneo', 'Last tourney')}</h4>
      <div class="ft-card tn-last"><b>${tx(TIERS[last.tier].name[0], TIERS[last.tier].name[1])}</b> · ${last.rank}.º ${tx('de', 'of')} ${last.total} ${last.prize ? `· ${coinN(last.prize)}` : ''}
      <small>${last.top.map((x, i) => `${i + 1}. ${esc(x.me ? tx('Tú', 'You') : x.name)} (${fmtScore(last.kind, x.score, isEn)})`).join(' · ')}</small>
      ${last.code ? `<button class="ft-btn wide tn-invite" data-tn-invc>${ICON.send}${tx('Retar a un amigo con este torneo', 'Challenge a friend to this tourney')}</button><div data-tn-cboard="${esc(last.code)}"></div>` : ''}</div>`
    : '';
  // Unos cuantos de los de siempre, para ir conociéndolos.
  const d = new Date().getDate();
  const regulars = [0, 1, 2, 3].map((i) => BOTS[(d + i * 3) % BOTS.length]);
  const crowd = `<h4 class="ft-h4">${ICON.crew}${tx('Hoy en el muelle', 'On the quay today')}</h4>
    <div class="ft-list">${regulars.map((b) => `<div class="ft-row"><span class="ft-av" style="--c:${b.c}">${esc(b.name.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '').charAt(0))}</span><span class="ft-rt"><b>${esc(b.name)}</b><small>${tx(b.bio[0], b.bio[1])}</small></span></div>`).join('')}</div>`;
  return say + main + lastHtml + crowd;
}

const tierLabel = (t: Tier) => (t === 'novato' ? tx('Novato', 'Rookie') : t === 'medio' ? tx('Medio', 'Mid') : tx('Leyenda', 'Legend'));

/* ------------------------------------------------------------------ eventos y nube */

export function bindTourney(body: HTMLElement, sub: string, ctx: TourneyCtx) {
  if (sub === 'bots') return bindBots(body, ctx);
  quitArmed = false;
  body.querySelector('[data-tn-invw]')?.addEventListener('click', () => void inviteWeekly().catch(() => undefined));
  void fillWeek(body, ctx.save);
}

function bindBots(body: HTMLElement, ctx: TourneyCtx) {
  body.querySelector('[data-tn-join]')?.addEventListener('click', () => {
    const inv = pendingInvite();
    if (inv?.kind !== 'challenge' || !startRun(inv.c.tier, inv.c.venue, inv.c.kind, inv.c.seed, true)) return;
    clearInvite();
    fx.banner({ title: tx('¡Reto aceptado!', 'Challenge accepted!'), kicker: tx(TIERS[inv.c.tier].name[0], TIERS[inv.c.tier].name[1]), kind: 'gold', ms: 1600 });
    setTimeout(() => go(inv.c.venue, ctx), 900);
  });
  body.querySelector('[data-tn-invc]')?.addEventListener('click', () => {
    const l = lastResult();
    if (l) void inviteChallenge(l).catch(() => undefined);
  });
  body.querySelectorAll<HTMLElement>('[data-tn-cboard]').forEach((h) => void fillChallenge(h));
  body.querySelectorAll<HTMLElement>('[data-tn-venue]').forEach((b) =>
    b.addEventListener('click', () => {
      pickVenue = b.dataset.tnVenue as Venue;
      ctx.rerender();
    }),
  );
  body.querySelectorAll<HTMLButtonElement>('[data-tn-tier]').forEach((b) =>
    b.addEventListener('click', () => {
      const t = b.dataset.tnTier as Tier;
      if (!startRun(t, pickVenue, dailyBotRule(dayKey(new Date()), t).kind)) return;
      fx.banner({ title: tx('¡Inscrito!', 'Signed up!'), kicker: tx(TIERS[t].name[0], TIERS[t].name[1]), sub: tx('Que empiece la tinta', 'Let the ink flow'), kind: 'gold', ms: 1600 });
      setTimeout(() => go(pickVenue, ctx), 900);
    }),
  );
  body.querySelector('[data-tn-go]')?.addEventListener('click', () => {
    const r = activeRun();
    if (r) go(r.venue, ctx);
  });
  body.querySelector('[data-tn-quit]')?.addEventListener('click', () => {
    if (!quitArmed) {
      quitArmed = true;
      return ctx.rerender();
    }
    quitArmed = false;
    quitRun();
    fx.quip(tx('Retirada a tiempo... es una retirada. Arrr.', 'A timely retreat... is still a retreat. Arrr.'), { mood: 'grumpy', force: true });
    ctx.rerender();
  });
}

/** Sale a pescar al sitio del torneo (como tocar Costa/Barco y ¡A Pescar! en el puerto). */
function go(v: Venue, ctx: TourneyCtx) {
  ctx.close();
  const m = document.querySelector<HTMLElement>(`.hb-mode[data-mode="${v}"]`);
  if (m && !m.classList.contains('on')) m.click();
  document.getElementById('hbPlay')?.click();
}

const failMsg = (why: CloudFail) =>
  why === 'nosession'
    ? tx('Entra con tu cuenta para salir en la clasificación y cobrar premios. Tu marca se guarda igualmente en este móvil.', 'Sign in to appear on the board and collect prizes. Your mark is kept on this phone anyway.')
    : why === 'missing'
      ? tx('El torneo online aún no está abierto en el puerto. Tu marca se guarda en este móvil y se subirá cuando lo esté.', 'The online tourney is not open in the harbour yet. Your mark is kept on this phone and will be uploaded when it is.')
      : tx('Ahora no hay conexión con el puerto. Tu marca se guarda y se subirá sola.', 'No connection to the harbour right now. Your mark is kept and will upload on its own.');

let claimedThisOpen = false;
async function fillWeek(body: HTMLElement, save: SaveData) {
  const host = body.querySelector<HTMLElement>('[data-tn-board]');
  if (!host) return;
  const wk = weeklyTourney(isoWeek(Date.now()));
  const user = await signedIn();
  if (!host.isConnected) return;
  if (!user) {
    host.innerHTML = `<p class="lb-note">${failMsg('nosession')}</p><button class="ft-btn amber wide" data-tn-acc>${tx('Entrar con mi cuenta', 'Sign in')}</button>`;
    host.querySelector('[data-tn-acc]')?.addEventListener('click', () => void import('../cloud/view').then((m) => m.openAccount()));
    return;
  }
  await flushWeek();
  if (!claimedThisOpen) {
    claimedThisOpen = true;
    void claim(body, save);
  }
  const r = await fetchWeekBoard(wk.week.key);
  if (!host.isConnected) return;
  if (!r.ok) {
    host.innerHTML = `<p class="lb-note">${failMsg(r.why)}</p>`;
    return;
  }
  const rows = r.data;
  const players = rows[0]?.players ?? 0;
  host.innerHTML = rows.length
    ? `<p class="lb-note">${players} ${tx(players === 1 ? 'participante' : 'participantes', players === 1 ? 'angler' : 'anglers')}</p><ol class="tn-wl">${rows
        .map((x) => `<li class="${x.is_me ? 'me' : ''} ${x.rank <= 3 ? `top${x.rank}` : ''}"><span class="lb-pos">${x.rank}</span><b>${esc(x.username)}</b><small>${x.catches}</small><span class="lb-v">${fmtScore(wk.rule.kind, x.score, isEn)}</span></li>`)
        .join('')}</ol>`
    : `<p class="lb-note">${tx('Nadie ha puntuado todavía esta semana. Primera captura válida, primer puesto.', 'Nobody has scored yet this week. First valid catch, first place.')}</p>`;
}

/** Premios de semanas cerradas (una vez por semana y cuenta: lo controla la base de datos). */
async function claim(body: HTMLElement, save: SaveData) {
  const r = await claimPrizes();
  if (!r.ok || !r.data?.length) {
    if (!r.ok) claimedThisOpen = false;
    return;
  }
  let total = 0;
  const lines = r.data.map((c) => {
    total += c.prize;
    return `<li>${tx('Semana', 'Week')} ${esc(c.week.split('-W')[1] ?? c.week)}: <b>${c.rank}.º</b> ${tx('de', 'of')} ${c.players} · ${coinN(c.prize)}</li>`;
  });
  payOut(total, tx('premio del torneo semanal', 'weekly tourney prize'));
  const best = Math.min(...r.data.map((c) => c.rank));
  fx.banner({ title: best === 1 ? tx('¡Campeón de la semana!', 'Champion of the week!') : tx('¡Botín del torneo!', 'Tourney loot!'), sub: `+${total.toLocaleString(LOCALE)} ${tx('doblones', 'doubloons')}`, kind: 'gold', rays: best <= 3, size: 'l', ms: 2400 });
  const host = body.querySelector<HTMLElement>('[data-tn-claim]');
  if (host?.isConnected) host.innerHTML = `<div class="ft-card tn-claim"><b>${tx('Premios cobrados', 'Prizes collected')}</b><ul>${lines.join('')}</ul></div>`;
  const coins = document.querySelector('#feat .ft-coins b');
  if (coins) coins.textContent = save.doblones.toLocaleString(LOCALE);
}

/** Quién ha jugado ese reto (con sesión). Sin sesión, sin red o sin tabla: no se enseña nada. */
async function fillChallenge(host: HTMLElement) {
  const code = host.dataset.tnCboard!;
  const r = await fetchChallengeBoard(code);
  if (!host.isConnected || !r.ok || !r.data.length) return;
  const kind = decodeChallenge(code)?.kind ?? 'weight';
  host.innerHTML = `<ol class="tn-wl">${r.data
    .map((x) => `<li class="${x.is_me ? 'me' : ''}"><span class="lb-pos">${x.rank}</span><b>${esc(x.username)}</b><small>${x.place}.º</small><span class="lb-v">${fmtScore(kind, x.score, isEn)}</span></li>`)
    .join('')}</ol>`;
}
