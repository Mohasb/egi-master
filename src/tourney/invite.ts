/**
 * Invitaciones a torneos (por WhatsApp o lo que tenga el móvil): el torneo semanal y los retos entre
 * amigos (torneo contra bots con código). El enlace lleva ?torneo=<código>; al abrirlo, tras el
 * arranque, se abre la pantalla de Torneos con ese torneo listo para unirse.
 */
import { tx, isEn } from '../i18n';
import { decodeChallenge, fmtScore, isoWeek, TIERS, WEEKLY_CODE, weeklyTourney, type Challenge } from './logic';
import { ruleName, type BotResult } from './run';
import { consumeInvite, readInvite, shareInvite } from '../share';

const T = (p: readonly [string, string]) => tx(p[0], p[1]);
const ord = (n: number) => (isEn ? `${n}${['st', 'nd', 'rd'][n - 1] ?? 'th'}` : `${n}.º`);

type Stat = { label: string; value: string };
async function share(code: string, title: string, text: string, stats: Stat[], quote?: string) {
  await shareInvite({ kind: 'torneo', code, title, text, stats, quote });
}

/** «He quedado 2.º contra Tío Bartolo, ¿me superas?» */
export async function inviteChallenge(l: BotResult) {
  if (!l.code) return;
  const me = l.top.find((x) => x.me);
  const mark = me ? ` (${fmtScore(l.kind, me.score, isEn)})` : '';
  const rival = l.rival ?? 'Tío Bartolo';
  const text =
    l.rank === 1
      ? tx(`He ganado la ${T(TIERS[l.tier].name)}${mark} a ${rival} y compañía. Mismo torneo, mismos rivales: ¿me superas?`, `I won the ${T(TIERS[l.tier].name)}${mark} against ${rival} and co. Same tourney, same rivals: can you beat me?`)
      : tx(`He quedado ${ord(l.rank)} de ${l.total} contra ${rival} en la ${T(TIERS[l.tier].name)}${mark}. Mismo torneo, mismos rivales: ¿me superas?`, `I came ${ord(l.rank)} of ${l.total} against ${rival} in the ${T(TIERS[l.tier].name)}${mark}. Same tourney, same rivals: can you beat me?`);
  const stats: Stat[] = [
    { label: tx('Regla', 'Rule'), value: ruleName(l.kind) },
    { label: tx('Sitio', 'Spot'), value: l.venue === 'barco' ? tx('Barco', 'Boat') : tx('Costa', 'Shore') },
    { label: tx('Mi puesto', 'My place'), value: `${ord(l.rank)} / ${l.total}` },
  ];
  await share(l.code, T(TIERS[l.tier].name), text, stats, tx('Mismos rivales. Mismo mar. ¿Me superas?', 'Same rivals. Same sea. Can you beat me?'));
}

export async function inviteWeekly() {
  const w = weeklyTourney(isoWeek(Date.now()));
  await share(WEEKLY_CODE, T(w.name), tx(`Esta semana: ${T(w.name)}. Cada calamar cuenta. Te espero en la clasificación.`, `This week: ${T(w.name)}. Every squid counts. See you on the leaderboard.`), [
    { label: tx('Regla', 'Rule'), value: ruleName(w.rule.kind, w.rule.cloth) },
    { label: tx('Sitio', 'Spot'), value: w.venue === 'barco' ? tx('Barco', 'Boat') : w.venue === 'costa' ? tx('Costa', 'Shore') : tx('Costa o barco', 'Shore or boat') },
  ]);
}

/* ------------------------------------------------------------------ invitación recibida */

export type Pending = { kind: 'week' } | { kind: 'challenge'; c: Challenge; code: string };
let pending: Pending | null = null;
export const pendingInvite = () => pending;
export const clearInvite = () => (pending = null);

/** Lee la invitación del enlace y, cuando se llega al puerto, abre Torneos en su pestaña. */
export function watchInvite() {
  let code: string | null = null;
  try {
    const inv = readInvite();
    if (inv && inv.kind === 'torneo') {
      code = inv.code;
      consumeInvite();
    }
  } catch {
    return;
  }
  if (!code) return;
  if (code === WEEKLY_CODE) pending = { kind: 'week' };
  else {
    const c = decodeChallenge(code);
    if (!c) return;
    pending = { kind: 'challenge', c, code };
  }
  // Se espera al puerto (en el primer arranque, después de la bienvenida).
  const iv = window.setInterval(() => {
    const home = document.getElementById('home');
    if (!home || home.classList.contains('hidden') || !document.body.classList.contains('ready')) return;
    clearInterval(iv);
    setTimeout(() => {
      document.querySelector<HTMLElement>('[data-feat="tourney"]')?.click();
      if (pending?.kind === 'challenge') document.querySelector<HTMLElement>('#feat [data-sub="bots"]')?.click();
    }, 900);
  }, 500);
}
