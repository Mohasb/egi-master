/**
 * Compartir (WhatsApp, Telegram, redes...): tarjeta-imagen + texto + enlace al juego, e invitaciones.
 *
 * ===== API ESTABLE (la usan torneos, tripulación, logros, cuaderno) =====
 *
 *   import { shareCard, shareInvite, readInvite, inviteUrl, shareButton, type CardSpec } from '../share';
 *
 *   shareCard(spec: CardSpec & { text: string; filename?: string }): Promise<ShareResult>
 *     Dibuja la tarjeta (1080×1350 JPEG, ver CardSpec en ./card.ts: title, big, stats, art (SVG), quote,
 *     ribbon, stamp, theme 'sea'|'gold'|'kraken', url...) y la comparte con Web Share nivel 2.
 *     `text` es el mensaje (incluye tú la URL al final si quieres que vaya en el texto; si no la lleva,
 *     se añade `spec.url` o la del juego). Llamar DENTRO de un click (gesto del usuario).
 *
 *   shareInvite({ kind: 'torneo' | 'tripulacion', code, title, text?, stats?, quote? }): Promise<ShareResult>
 *     Invitación con tarjeta y enlace https://mohasb.github.io/egi-master/?torneo=<code> (o ?tripulacion=<code>).
 *     `title`: nombre del torneo o de la tripulación. `text`: mensaje opcional (se le añade el enlace).
 *
 *   readInvite(): { kind: 'torneo' | 'tripulacion'; code: string } | null
 *     Invitación con la que se ha abierto el juego. La primera llamada lee la query y la quita de la
 *     barra (history.replaceState); las siguientes devuelven lo mismo. Usa consumeInvite() cuando ya la
 *     hayas atendido para que no salga otra vez.
 *
 *   consumeInvite(): void   — olvida la invitación leída.
 *   inviteUrl(kind, code): string
 *   shareButton(label?, getSpec: () => ShareSpec, opts?): HTMLButtonElement
 *     Botón «Compartir» listo (icono + texto). Prepara la imagen por adelantado (al crearlo, con un
 *     pequeño retraso) para que al pulsar se comparta al momento (Safari exige el gesto del usuario).
 *
 *   delegateShare(root, attr, getSpec: (key) => ShareSpec | null): () => void
 *   shareChip(attr, key, label?, iconOnly?): string   — botón pequeño (HTML) para listas, con delegateShare.
 *   catchShareSpec(catch, ctx) en ./catch.ts — la tarjeta de una captura.
 *
 *   type ShareResult = 'shared' | 'text' | 'sheet' | 'cancelled' | 'failed'
 *     shared: se compartió con imagen. text: solo texto + enlace. sheet: se abrió la hoja propia
 *     (escritorio: descargar imagen, WhatsApp web, copiar). cancelled: el usuario cerró el menú.
 *
 * Flujo: canShare({files}) → share({files, text}); si no se pueden archivos → share({text, url});
 * sin Web Share (escritorio) o si el navegador lo rechaza → hoja propia con vista previa, «Descargar»,
 * «WhatsApp» (wa.me) y «Copiar texto». Nada pausa ni bloquea el juego: es un modal encima.
 */
import { tx } from '../i18n';
import { cardFile, type CardSpec } from './card';
import { GAME_URL, inviteUrl, inviteText, parseInvite, stripInvite, waLink, type Invite, type InviteKind } from './text';
import './share.css';

export type { CardSpec, CardTheme } from './card';
export type { Invite, InviteKind } from './text';
export { inviteUrl, GAME_URL } from './text';

/** Web Share puede no existir (escritorio, Firefox). */
type Nav = { share?: (d: ShareData) => Promise<void>; canShare?: (d: ShareData) => boolean };

export type ShareResult = 'shared' | 'text' | 'sheet' | 'cancelled' | 'failed';
export interface ShareSpec extends CardSpec {
  /** Mensaje que acompaña a la imagen. */
  text: string;
  /** Nombre del archivo (sin ruta), p. ej. «egi-master-calamar.jpg». */
  filename?: string;
}

/** Icono de compartir (tres nodos), sin emojis. */
export const SHARE_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" class="sh-ic"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 10.5l6.8-4M8.6 13.5l6.8 4" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

/** Texto con la URL al final (si no la lleva ya). */
function withUrl(text: string, url: string) {
  return text.includes(url) ? text : `${text} ${url}`;
}

/** Una tarjeta preparada: la imagen se dibuja una vez y se reutiliza. */
export interface Prepared {
  spec: ShareSpec;
  file: Promise<File | null>;
  /** Archivo ya listo (si lo está). */
  ready: File | null;
  share(): Promise<ShareResult>;
}

export function prepareShare(spec: ShareSpec): Prepared {
  const p: Prepared = {
    spec,
    ready: null,
    file: cardFile(spec, spec.filename ?? 'egi-master.jpg')
      .then((f) => (p.ready = f))
      .catch((e) => {
        console.warn('[share] no se pudo dibujar la tarjeta', e);
        return null;
      }),
    share: () => doShare(p),
  };
  return p;
}

/** Hay un menú de compartir abierto (caduca a los 20 s por si el navegador nunca responde). */
let busyAt = 0;
if (typeof document !== 'undefined') {
  // Al volver de WhatsApp (u otra app) se libera todo aunque el navegador no haya contestado.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    setTimeout(() => {
      busyAt = 0;
      document.querySelectorAll('.sh-btn.busy').forEach((b) => b.classList.remove('busy'));
    }, 800);
  });
}
async function doShare(p: Prepared): Promise<ShareResult> {
  if (busyAt && performance.now() - busyAt < 20000) return 'cancelled';
  busyAt = performance.now();
  try {
    const url = p.spec.url ?? GAME_URL;
    const text = withUrl(p.spec.text, url);
    const nav = navigator as unknown as Nav;
    // Si la imagen ya está, se llama a share sin esperar nada (conserva el gesto del usuario en Safari).
    const file = p.ready ?? (await p.file);
    if (file && nav.share && nav.canShare?.({ files: [file] })) {
      try {
        // Con archivos, muchas apps (WhatsApp) ignoran `url`: va dentro del texto.
        await nav.share({ files: [file], text, title: p.spec.title });
        return 'shared';
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return 'cancelled';
        // NotAllowedError (se perdió el gesto) u otro: la hoja propia deja volver a intentarlo.
        return sheet(p, text, file);
      }
    }
    if (nav.share && isTouch()) {
      try {
        await nav.share({ text: withoutUrl(text, url), url, title: p.spec.title });
        return 'text';
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return 'cancelled';
      }
    }
    return sheet(p, text, file);
  } catch (e) {
    console.warn('[share]', e);
    return 'failed';
  } finally {
    busyAt = 0;
  }
}

const withoutUrl = (text: string, url: string) => text.replace(url, '').trim();
const isTouch = () => matchMedia('(pointer: coarse)').matches;

/** Comparte una tarjeta (dibujo + texto + enlace). Llamar dentro de un click. */
export function shareCard(spec: ShareSpec): Promise<ShareResult> {
  return prepareShare(spec).share();
}

/** Hoja propia: vista previa, compartir (si se puede), WhatsApp, descargar y copiar. */
function sheet(p: Prepared, text: string, file: File | null): Promise<ShareResult> {
  return new Promise((resolve) => {
    document.getElementById('shareSheet')?.remove();
    const el = document.createElement('div');
    el.id = 'shareSheet';
    el.className = 'sh-sheet';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', tx('Compartir', 'Share'));
    const src = file ? URL.createObjectURL(file) : '';
    const nav = navigator as unknown as Nav;
    const canFiles = !!(file && nav.share && nav.canShare?.({ files: [file] }));
    el.innerHTML = `<div class="sh-box">
      <button class="sh-x" aria-label="${tx('Cerrar', 'Close')}">×</button>
      <b class="sh-h">${tx('Compartir', 'Share')}</b>
      ${src ? `<img class="sh-img" alt="${tx('Tarjeta para compartir', 'Card to share')}" src="${src}"/>` : ''}
      <div class="sh-acts">
        ${canFiles ? `<button class="sh-go gold" data-a="share">${SHARE_ICON}${tx('Compartir imagen', 'Share image')}</button>` : ''}
        <a class="sh-go wa" data-a="wa" href="${waLink(text)}" target="_blank" rel="noopener">${tx('WhatsApp', 'WhatsApp')}</a>
        ${src ? `<a class="sh-go" data-a="dl" href="${src}" download="${file!.name}">${tx('Descargar imagen', 'Download image')}</a>` : ''}
        <button class="sh-go" data-a="copy">${tx('Copiar texto y enlace', 'Copy text and link')}</button>
      </div>
      <small class="sh-tip">${src ? tx('En el ordenador: descarga la imagen y adjúntala en WhatsApp con el texto.', 'On a computer: download the image and attach it in WhatsApp with the text.') : ''}</small>
    </div>`;
    document.body.appendChild(el);
    let result: ShareResult = 'sheet';
    const close = () => {
      el.remove();
      if (src) setTimeout(() => URL.revokeObjectURL(src), 60000);
      document.removeEventListener('keydown', onKey);
      resolve(result);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    // Que los toques no lleguen al juego ni a la ficha de debajo.
    for (const ev of ['pointerdown', 'pointerup', 'click', 'touchstart'] as const) el.addEventListener(ev, (e) => e.stopPropagation());
    el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === el || t.closest('.sh-x')) return close();
      const a = t.closest<HTMLElement>('[data-a]')?.dataset.a;
      if (a === 'share' && file) {
        nav.share!({ files: [file], text, title: p.spec.title }).then(
          () => {
            result = 'shared';
            close();
          },
          () => undefined,
        );
      } else if (a === 'copy') {
        void copyText(text).then((ok) => {
          const b = el.querySelector<HTMLElement>('[data-a="copy"]');
          if (b) b.textContent = ok ? tx('Copiado', 'Copied') : tx('No se ha podido copiar', 'Could not copy');
        });
      }
    });
  });
}

async function copyText(t: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = t;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      /* nada */
    }
    ta.remove();
    return ok;
  }
}

/**
 * Botón «Compartir» con la imagen preparada de antemano. getSpec se llama una vez (al preparar).
 * opts.delay: ms antes de empezar a dibujar (para no estorbar animaciones de entrada). Por defecto 700.
 */
export function shareButton(getSpec: () => ShareSpec, opts: { label?: string; className?: string; delay?: number; onResult?: (r: ShareResult) => void } = {}): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `sh-btn ${opts.className ?? ''}`.trim();
  b.innerHTML = `${SHARE_ICON}<span>${opts.label ?? tx('Compartir', 'Share')}</span>`;
  b.setAttribute('aria-label', opts.label ?? tx('Compartir', 'Share'));
  let prep: Prepared | null = null;
  const ensure = () => (prep ??= prepareShare(getSpec()));
  const t = setTimeout(() => {
    if (b.isConnected) ensure();
  }, opts.delay ?? 700);
  // Al empezar a tocar ya se dibuja (por si el retraso no ha llegado).
  b.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    ensure();
  });
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    clearTimeout(t);
    b.classList.add('busy');
    void ensure()
      .share()
      .then((r) => opts.onResult?.(r))
      .finally(() => b.classList.remove('busy'));
  });
  return b;
}

/**
 * Botones de compartir en una lista (cuaderno, logros): un solo oyente en `root` para todos los
 * elementos con el atributo `data-<attr>="<clave>"`. La imagen se prepara al empezar a tocar y se
 * comparte al soltar. Devuelve una función para quitar los oyentes.
 */
export function delegateShare(root: HTMLElement, attr: string, getSpec: (key: string) => ShareSpec | null, onResult?: (r: ShareResult) => void): () => void {
  const cache = new Map<string, Prepared>();
  const sel = `[data-${attr}]`;
  const keyOf = (e: Event) => (e.target as HTMLElement | null)?.closest<HTMLElement>(sel);
  const prep = (k: string) => {
    let p = cache.get(k);
    if (!p) {
      const spec = getSpec(k);
      if (!spec) return null;
      p = prepareShare(spec);
      cache.set(k, p);
    }
    return p;
  };
  const down = (e: PointerEvent) => {
    const b = keyOf(e);
    if (!b) return;
    e.stopPropagation();
    prep(b.getAttribute(`data-${attr}`)!);
  };
  const click = (e: MouseEvent) => {
    const b = keyOf(e);
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const p = prep(b.getAttribute(`data-${attr}`)!);
    if (!p) return;
    b.classList.add('busy');
    void p
      .share()
      .then((r) => onResult?.(r))
      .finally(() => b.classList.remove('busy'));
  };
  root.addEventListener('pointerdown', down);
  root.addEventListener('click', click);
  return () => {
    root.removeEventListener('pointerdown', down);
    root.removeEventListener('click', click);
  };
}

/** Botón pequeño para listas (usar con delegateShare): `<button data-<attr>="clave">`. */
export const shareChip = (attr: string, key: string, label = tx('Compartir', 'Share'), iconOnly = true) =>
  `<button type="button" class="sh-btn sm${iconOnly ? ' icon-only' : ''}" data-${attr}="${key}" aria-label="${label}" title="${label}">${SHARE_ICON}<span>${label}</span></button>`;

/* ---------- Invitaciones ---------- */

let invite: Invite | null | undefined;

/** Invitación con la que se abrió el juego (?torneo=... / ?tripulacion=...). Limpia la URL la primera vez. */
export function readInvite(): Invite | null {
  if (invite !== undefined) return invite;
  invite = null;
  try {
    invite = parseInvite(location.search);
    if (invite) history.replaceState(history.state, '', location.pathname + stripInvite(location.search) + location.hash);
  } catch {
    /* sin location (tests) */
  }
  return invite;
}

/** Olvida la invitación ya atendida. */
export function consumeInvite() {
  invite = null;
}

export interface InviteOpts {
  kind: InviteKind;
  code: string;
  /** Nombre del torneo o de la tripulación. */
  title: string;
  /** Mensaje (se le añade el enlace). */
  text?: string;
  /** Datos extra para la tarjeta (fechas, miembros...). */
  stats?: { label: string; value: string }[];
  quote?: string;
}

/** Comparte una invitación con su tarjeta y el enlace directo. Llamar dentro de un click. */
export function shareInvite(o: InviteOpts): Promise<ShareResult> {
  return shareCard(inviteSpec(o));
}

/** La tarjeta de una invitación (por si quieres un shareButton). */
export function inviteSpec(o: InviteOpts): ShareSpec {
  const url = inviteUrl(o.kind, o.code);
  const torneo = o.kind === 'torneo';
  if (o.kind === 'salida')
    return {
      theme: 'sea',
      ribbon: tx('Salida en barco', 'Boat trip'),
      art: SHIP,
      rays: true,
      kicker: tx('Sal a pescar conmigo', 'Come fishing with me'),
      title: o.title,
      big: o.code,
      subtitle: tx('Código de la salida', 'Outing code'),
      stats: o.stats,
      quote: o.quote ?? tx('Mismo mar, mismos bancos. El que menos saque, paga las cervezas.', 'Same sea, same schools. Whoever lands the least buys the beers.'),
      cta: tx('Toca el enlace y zarpa', 'Tap the link and set sail'),
      url,
      text: inviteText(o.kind, o.code, o.text),
      filename: 'egi-master-salida.jpg',
    };
  return {
    theme: torneo ? 'gold' : 'sea',
    ribbon: torneo ? tx('Torneo', 'Tournament') : tx('Tripulación', 'Crew'),
    art: torneo ? TROPHY : SHIP,
    rays: true,
    kicker: torneo ? tx('Te reto a pescar', 'I challenge you') : tx('Únete a la tripulación', 'Join the crew'),
    title: o.title,
    big: torneo ? undefined : o.code,
    subtitle: torneo ? tx('Gana el que saque el calamar más gordo', 'Biggest squid wins') : tx('Código de la tripulación', 'Crew code'),
    stats: o.stats,
    quote: o.quote ?? (torneo ? tx('Arrr, a ver si pescas tanto como hablas, grumete.', 'Arrr, let us see if you fish as much as you talk, deckhand.') : tx('Un barco sin tripulación es una bañera con pretensiones.', 'A ship without a crew is just a bathtub with ambitions.')),
    cta: tx('Toca el enlace y entra', 'Tap the link to join'),
    url,
    text: inviteText(o.kind, o.code, o.text),
    filename: `egi-master-${o.kind}.jpg`,
  };
}

const TROPHY =
  '<svg viewBox="0 0 120 100"><path d="M34 12h52v18c0 22-12 36-26 36S34 52 34 30z" fill="#f4c95d" stroke="#8a5a10" stroke-width="3"/><path d="M34 20H18c0 16 8 24 20 26M86 20h16c0 16-8 24-20 26" fill="none" stroke="#f4c95d" stroke-width="6"/><rect x="52" y="64" width="16" height="14" fill="#d9a23a"/><rect x="38" y="78" width="44" height="12" rx="3" fill="#8a5a10"/><path d="M60 24l4 8 9 1-7 6 2 9-8-5-8 5 2-9-7-6 9-1z" fill="#fff6d0"/></svg>';
const SHIP =
  '<svg viewBox="0 0 120 90"><path d="M60 8v52" stroke="#5a3a22" stroke-width="4"/><path d="M62 12l34 40H62z" fill="#f3e3c2" stroke="#b49a6a" stroke-width="2"/><path d="M58 18L30 52h28z" fill="#e8d4a8" stroke="#b49a6a" stroke-width="2"/><path d="M60 8l18 6-18 6z" fill="#d1433b"/><path d="M14 60h92l-14 20H28z" fill="#7a4a26" stroke="#3d2412" stroke-width="3"/><path d="M8 84q13-6 26 0t26 0 26 0 26 0" stroke="#7fd0ff" stroke-width="4" fill="none"/></svg>';
