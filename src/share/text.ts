/**
 * Textos y datos para compartir (lógica pura, con tests): formato de peso, mensaje para WhatsApp,
 * enlaces de invitación y datos de la tarjeta de una captura.
 */
import { tx, isEn, LOCALE } from '../i18n';
import { GAME } from '../config/game';
import type { CatchMethod } from '../sim/fishing';
import type { SpeciesId } from '../data/species';

/** URL pública del juego (la de game.config.json, con barra final). */
export const GAME_URL = GAME.url.endsWith('/') ? GAME.url : GAME.url + '/';

export type InviteKind = 'torneo' | 'tripulacion' | 'salida';
export interface Invite {
  kind: InviteKind;
  code: string;
}
const INVITE_KINDS: InviteKind[] = ['torneo', 'tripulacion', 'salida'];
/** Códigos válidos en un enlace: letras, números, guion y guion bajo (máx. 64). */
const CODE_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** Enlace de invitación: https://.../egi-master/?torneo=<id> o ?tripulacion=<codigo>. */
export function inviteUrl(kind: InviteKind, code: string, base = GAME_URL): string {
  return `${base}?${kind}=${encodeURIComponent(code)}`;
}

/** Lee una invitación de la query (?torneo=... o ?tripulacion=...). Null si no hay o el código no vale. */
export function parseInvite(search: string): Invite | null {
  const q = new URLSearchParams(search);
  for (const kind of INVITE_KINDS) {
    const code = q.get(kind)?.trim();
    if (code && CODE_RE.test(code)) return { kind, code };
  }
  return null;
}

/** Quita de la query los parámetros de invitación y deja el resto igual. */
export function stripInvite(search: string): string {
  const q = new URLSearchParams(search);
  for (const k of INVITE_KINDS) q.delete(k);
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** Peso legible: «850 g» o «1,24 kg» (en inglés, «1.24 kg»). */
export function fmtWeight(g: number, locale = LOCALE): string {
  if (g < 1000) return `${Math.round(g).toLocaleString(locale)} g`;
  const kg = g / 1000;
  return `${kg.toLocaleString(locale, { minimumFractionDigits: kg >= 10 ? 1 : 2, maximumFractionDigits: kg >= 10 ? 1 : 2 })} kg`;
}

/** Nombre del método de pesca. */
export function methodName(m: CatchMethod | undefined): string {
  switch (m) {
    case 'fondo':
      return tx('Barco · a fondo', 'Boat · bottom rig');
    case 'lance':
      return tx('Barco · lanzando', 'Boat · casting');
    case 'curry':
      return tx('Barco · al curri', 'Boat · trolling');
    case 'nasa':
      return tx('Barco · nasa', 'Boat · pot');
    default:
      return tx('Desde costa', 'From the shore');
  }
}
export const fromBoat = (m: CatchMethod | undefined) => !!m && m !== 'costa';

const FEM: Partial<Record<SpeciesId, true>> = { sepia: true, todarodes: true, illex: true, sepiola: true };
/** «un calamar», «una sepia» (en inglés, «a squid»). Sin lo que va entre paréntesis. */
export function withArticle(id: SpeciesId, common: string): string {
  const n = common.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  if (isEn) return `${/^[aeiou]/i.test(n) ? 'an' : 'a'} ${n.toLowerCase()}`;
  return `${FEM[id] ? 'una' : 'un'} ${n.toLowerCase()}`;
}

export interface CatchShareInfo {
  species: SpeciesId;
  common: string;
  weightG: number;
  /** Sitio (nombre ya traducido). */
  place?: string;
  method?: CatchMethod;
  boss?: boolean;
  /** Pesos de los otros calamares del doblete o triplete. */
  extra?: number[];
  record?: boolean;
}

/** Cuántos a la vez: 1 normal, 2 doblete, 3 triplete. */
export const multiCount = (c: { extra?: number[] }) => 1 + (c.extra?.length ?? 0);
export function multiName(n: number): string {
  return n >= 3 ? tx('Triplete', 'Triple') : n === 2 ? tx('Doblete', 'Double') : '';
}

/**
 * «en la Punta de las Rocas», «en el puerto» (los puestos del puerto, «Muelle · puesto 4», se
 * resumen en «el puerto»). En inglés, «at Rocky Point», «at the harbour».
 */
export function placePhrase(place: string): string {
  const p = place.trim();
  if (p.includes('·') || /^(punta del faro|green lighthouse|red lighthouse)/i.test(p)) return tx(' en el puerto', ' at the harbour');
  if (isEn) return ` at ${p}`;
  if (/^(cala|punta|playa|escollera|bocana)\b/i.test(p)) return ` en la ${p}`;
  if (/^(puerto|muelle|espigón|faro)\b/i.test(p)) return ` en el ${p.charAt(0).toLowerCase()}${p.slice(1)}`;
  return ` en ${p}`;
}

/** Mensaje para acompañar la imagen (WhatsApp y compañía). Sin emojis. Incluye la URL al final. */
export function catchShareText(c: CatchShareInfo, url = GAME_URL): string {
  const w = fmtWeight(c.weightG);
  const where = c.place ? placePhrase(c.place) : fromBoat(c.method) ? tx(' en barco', ' from the boat') : '';
  const n = multiCount(c);
  let msg: string;
  if (c.boss) msg = tx(`¡He sacado el Kraken del puerto${where === ' en el puerto' ? '' : where}! ${w} de leyenda. ¿Te atreves?`, `I landed the Harbour Kraken${where === ' at the harbour' ? '' : where}! ${w} of pure legend. Dare to try?`);
  else if (n > 1) {
    const total = fmtWeight(c.weightG + (c.extra ?? []).reduce((a, b) => a + b, 0));
    msg = tx(`¡${multiName(n)}${where}! ${n} de golpe, ${total} en total. ¿Me superas?`, `${multiName(n)}${where}! ${n} at once, ${total} in total. Can you beat that?`);
  } else if (c.record) msg = tx(`¡Récord personal! He sacado ${withArticle(c.species, c.common)} de ${w}${where}. ¿Me superas?`, `Personal best! I caught ${withArticle(c.species, c.common)} of ${w}${where}. Can you beat it?`);
  else msg = tx(`¡He sacado ${withArticle(c.species, c.common)} de ${w}${where}! ¿Me superas?`, `I caught ${withArticle(c.species, c.common)} of ${w}${where}! Can you beat it?`);
  return `${msg} ${url}`;
}

/** Texto de una invitación a torneo o tripulación, con el enlace. */
export function inviteText(kind: InviteKind, code: string, text?: string): string {
  const url = inviteUrl(kind, code);
  const def =
    kind === 'torneo'
      ? tx(`Te reto al torneo de ${GAME.name}. Entra y a ver quién saca el calamar más gordo:`, `I challenge you to the ${GAME.name} tournament. Join and let us see who lands the biggest squid:`)
      : kind === 'salida'
        ? tx(`Sal a pescar calamar en barco conmigo en ${GAME.name}. Código ${code}:`, `Come squid fishing by boat with me in ${GAME.name}. Code ${code}:`)
        : tx(`Únete a mi tripulación en ${GAME.name}. Código ${code}:`, `Join my crew in ${GAME.name}. Code ${code}:`);
  return `${text ?? def} ${url}`;
}

/** Enlace de WhatsApp con el texto ya escrito. */
export const waLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/** Fecha y hora cortas: «20 dic 2026 · 21:40». */
export function fmtWhen(d: Date | string | number, locale = LOCALE): string {
  const t = new Date(d);
  if (isNaN(t.getTime())) return '';
  const day = t.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '');
  const hm = t.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return `${day} · ${hm}`;
}

/** Nombre de archivo seguro: «egi-master-calamar-1240g.jpg». */
export function shareFileName(parts: (string | number | undefined)[], ext = 'jpg'): string {
  const slug = parts
    .filter((p) => p !== undefined && p !== '')
    .map((p) =>
      String(p)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, ''),
    )
    .filter(Boolean)
    .join('-');
  return `${slug || 'captura'}.${ext}`;
}
