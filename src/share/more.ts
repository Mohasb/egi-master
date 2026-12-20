/**
 * Tarjetas de compartir para logros y para el resumen de una salida en barco.
 */
import { tx } from '../i18n';
import { GAME } from '../config/game';
import type { ShareSpec } from './index';
import { GAME_URL, fmtWeight, shareFileName } from './text';

export interface AchShare {
  title: string;
  desc: string;
  tier: 'bronze' | 'silver' | 'gold';
  /** Medalla dibujada (SVG). */
  art: string;
  username?: string;
  /** Logros conseguidos y totales. */
  got?: number;
  total?: number;
}

export function achievementText(title: string, url = GAME_URL): string {
  return tx(`¡He conseguido el logro «${title}» en ${GAME.name}! ¿Te atreves? ${url}`, `I unlocked the «${title}» achievement in ${GAME.name}! Dare to try? ${url}`);
}

export function achievementShareSpec(a: AchShare): ShareSpec {
  const user = a.username?.trim();
  const tierName = a.tier === 'gold' ? tx('Oro', 'Gold') : a.tier === 'silver' ? tx('Plata', 'Silver') : tx('Bronce', 'Bronze');
  return {
    theme: a.tier === 'gold' ? 'gold' : 'sea',
    ribbon: tx('Logro', 'Achievement'),
    art: a.art,
    rays: true,
    kicker: user ? tx(`Logro de @${user}`, `Unlocked by @${user}`) : tx('Logro conseguido', 'Achievement unlocked'),
    title: a.title,
    subtitle: a.desc,
    big: tierName,
    stats: a.got !== undefined && a.total ? [{ label: tx('Logros', 'Achievements'), value: `${a.got}/${a.total}` }, { label: tx('Medalla', 'Medal'), value: tierName }] : undefined,
    quote: tx('Una medalla más para el pecho. Pronto no podrá ni andar.', 'One more medal for the chest. Soon they will not be able to walk.'),
    cta: tx('¿Te atreves? Juega gratis', 'Dare to try? Play free'),
    text: achievementText(a.title),
    filename: shareFileName(['egi-master', 'logro', a.title]),
  };
}

export interface TripShare {
  /** Piezas sacadas en la salida. */
  count: number;
  /** Peso total (g), si se sabe. */
  totalG?: number;
  /** Mayor pieza (g). */
  bestG?: number;
  /** Doblones cobrados. */
  coins?: number;
  /** Puesto contra los otros barcos (1 = el mejor) y cuántos barcos. */
  rank?: number;
  of?: number;
  /** Título de la salida (el del resumen). */
  title?: string;
  username?: string;
  /** Dibujo (SVG) para el centro. */
  art?: string;
}

export function tripText(t: TripShare, url = GAME_URL): string {
  if (!t.count) return tx(`Hoy el mar no ha querido nada conmigo en ${GAME.name}. Mañana me desquito. ${url}`, `The sea wanted nothing to do with me today in ${GAME.name}. Tomorrow I get even. ${url}`);
  const pz = tx(`${t.count} ${t.count === 1 ? 'pieza' : 'piezas'}`, `${t.count} ${t.count === 1 ? 'catch' : 'catches'}`);
  const best = t.bestG ? tx(`, la mayor de ${fmtWeight(t.bestG)}`, `, the biggest ${fmtWeight(t.bestG)}`) : '';
  const win = t.rank === 1 ? tx(' y primero de la flota', ' and first in the fleet') : '';
  return tx(`Vuelta a puerto en barco: ${pz}${best}${win}. ¿Me superas? ${url}`, `Back in port: ${pz}${best}${win}. Can you beat it? ${url}`);
}

export function tripShareSpec(t: TripShare): ShareSpec {
  const user = t.username?.trim();
  const stats = [{ label: tx('Piezas', 'Catches'), value: String(t.count) }];
  if (t.bestG) stats.push({ label: tx('Mayor pieza', 'Biggest'), value: fmtWeight(t.bestG) });
  if (t.totalG) stats.push({ label: tx('Peso total', 'Total weight'), value: fmtWeight(t.totalG) });
  if (t.rank && t.of) stats.push({ label: tx('Puesto', 'Place'), value: `${t.rank}/${t.of}` });
  if (t.coins) stats.push({ label: tx('Doblones', 'Doubloons'), value: t.coins.toLocaleString() });
  const good = t.rank === 1 || (t.bestG ?? 0) >= 1000;
  return {
    theme: good ? 'gold' : 'sea',
    ribbon: tx('Salida en barco', 'Boat trip'),
    art: t.art,
    rays: good,
    kicker: user ? tx(`La salida de @${user}`, `@${user}'s trip`) : tx('Vuelta a puerto', 'Back in port'),
    title: t.title || tx('Vuelta a puerto', 'Back in port'),
    big: t.totalG ? fmtWeight(t.totalG) : t.count ? tx(`${t.count} ${t.count === 1 ? 'pieza' : 'piezas'}`, `${t.count} ${t.count === 1 ? 'catch' : 'catches'}`) : tx('Sin pesca', 'No catch'),
    stats,
    quote: t.count ? tx('Arrr, hoy cenamos calamar. Y mañana. Y pasado.', 'Arrr, squid for dinner tonight. And tomorrow. And the day after.') : tx('Hay días de pesca y días de paseo en barco.', 'Some days you fish, some days you just go boating.'),
    text: tripText(t),
    filename: shareFileName(['egi-master', 'salida', t.count]),
  };
}
