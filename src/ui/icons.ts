/**
 * Iconos dibujados (SVG) con el estilo del juego: trazo redondeado y grueso, colores planos.
 * Sustituyen a los emojis, que cambian según el móvil y no pegan con el juego.
 */

const svg = (body: string, vb = '0 0 24 24') =>
  `<svg viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICON = {
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  camera: svg('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3.2"/>'),
  clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  forward: svg('<path d="M5 6l6 6-6 6M13 6l6 6-6 6"/>'),
  reelIn: svg('<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2"/><path d="M12 4.5V2M19.5 12H22"/><path d="M16 4.8l1.6-1.6"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  /** Cofre (caja de jibioneras). */
  chest: svg('<path d="M3.5 10.5h17V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19z"/><path d="M3.5 10.5V8a4 4 0 0 1 4-4h9a4 4 0 0 1 4 4v2.5"/><rect x="10" y="9" width="4" height="4.5" rx="1"/><path d="M8 4.3v6.2M16 4.3v6.2"/>'),
  /** Tienda (toldo). */
  shop: svg('<path d="M4 9.5h16l-1.6-5H5.6z"/><path d="M4 9.5c0 1.4 1.1 2.5 2.7 2.5S9.3 10.9 9.3 9.5c0 1.4 1.2 2.5 2.7 2.5s2.7-1.1 2.7-2.5c0 1.4 1.1 2.5 2.6 2.5S20 10.9 20 9.5"/><path d="M5.5 12v8h13v-8M10 20v-4.5h4V20"/>'),
  /** Engranaje (opciones). */
  gear: svg('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M21.2 12h-2.6M5.4 12H2.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3L5.5 5.5"/><circle cx="12" cy="12" r="6.4"/>'),
  /** Cuaderno de bitácora. */
  book: svg('<path d="M5 4.5h11.5a2 2 0 0 1 2 2v13H7a2 2 0 0 1-2-2z"/><path d="M5 17.5a2 2 0 0 1 2-2h11.5M9 8.5h6M9 11.5h4"/>'),
  arrow: svg('<path d="M12 20V5M6 10.5L12 4.5l6 6"/>'),
  swap: svg('<path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4"/>'),
  map: svg('<path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>'),
  box: svg('<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M3 12h18M9 8V5.5h6V8M10 12v2h4v-2"/>'),
  /** Mano que señala (tutorial), rellena. */
  hand: `<svg viewBox="0 0 40 48" aria-hidden="true"><path d="M14 4c2.2 0 4 1.8 4 4v13l1.2-.4c2-.6 4 .4 4.6 2.3l.2.7 1-.3c2-.5 4 .6 4.5 2.6l.2.8.6-.1c2.1-.3 4 1.2 4.3 3.3.5 4.2.2 8-1 11.2C35.8 45 31.5 47 26 47h-4.5c-4.6 0-8.2-2.4-10.4-6.3L4.5 29.4c-1-1.8-.4-4.1 1.4-5.1 1.6-.9 3.6-.5 4.7.9l-.6-.8V8c0-2.2 1.8-4 4-4z" fill="#fff6dc" stroke="#2a2420" stroke-width="2.4" stroke-linejoin="round"/><path d="M18 21v6M23.5 23.5V29M29.3 26.4v4" stroke="#2a2420" stroke-width="2" stroke-linecap="round"/></svg>`,
  /** Trofeo (torneos). */
  trophy: svg('<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5"/><path d="M12 14v3.5M8.5 20.5h7M9.5 17.5h5v3h-5z"/>'),
  /** Diana (retos del día). */
  target: svg('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="0.8"/>'),
  /** Ancla (puerto, el menú principal). */
  anchor: svg('<circle cx="12" cy="5" r="2"/><path d="M12 7v14M8 10.5h8M4.5 13.5c0 4 3.5 7.5 7.5 7.5s7.5-3.5 7.5-7.5M4.5 13.5l-1.5 1.5M4.5 13.5l1.8 1"/><path d="M19.5 13.5l1.5 1.5M19.5 13.5l-1.8 1"/>'),
  /** Tripulación (multijugador). */
  crew: svg('<circle cx="9" cy="8.5" r="3"/><circle cx="16.5" cy="9.5" r="2.4"/><path d="M3.5 19.5c0-3.3 2.5-5.5 5.5-5.5s5.5 2.2 5.5 5.5M14.5 14.4c.6-.3 1.3-.4 2-.4 2.4 0 4 1.8 4 4.5"/>'),
  /** Candado. */
  lock: svg('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2.5"/>'),
  plus: svg('<path d="M12 6v12M6 12h12"/>'),
};

/** Doblón de oro (moneda pirata). */
export const COIN = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#f2b632" stroke="#8a5a12" stroke-width="1.6"/><circle cx="12" cy="12" r="6.6" fill="none" stroke="#b8801c" stroke-width="1.4"/><path d="M12 7.6v8.8M7.6 12h8.8" stroke="#8a5a12" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="12" r="1.6" fill="#ffe08a"/><path d="M6 7.5a8 8 0 0 1 3-2.4" stroke="#fff3c4" stroke-width="1.4" stroke-linecap="round" fill="none"/></svg>`;

/** Luna dibujada según la fase (0 nueva, 0.5 llena): un disco de sombra que se desliza. */
let moonId = 0;
export function moonIcon(phase: number): string {
  const illum = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2); // 0..1
  const dir = phase < 0.5 ? -1 : 1; // creciente: la sombra se va hacia la izquierda
  const dx = dir * illum * 19;
  const id = `moonclip${moonId++}`;
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><defs><clipPath id="${id}"><circle cx="12" cy="12" r="9"/></clipPath></defs><circle cx="12" cy="12" r="9" fill="#f4ecd2"/><circle cx="${(12 + dx).toFixed(2)}" cy="12" r="9.4" fill="#1b2733" opacity="0.9" clip-path="url(#${id})"/><circle cx="12" cy="12" r="9" stroke="#0b1a26" stroke-width="1.2" fill="none"/></svg>`;
}

/** El capitán pirata (mentor): cara con sombrero, parche y barba. */
export const CAPTAIN = `<svg viewBox="0 0 64 64" aria-hidden="true">
  <circle cx="32" cy="34" r="17" fill="#e7b58f" stroke="#2a2420" stroke-width="2.5"/>
  <path d="M15 37c2 12 9 18 17 18s15-6 17-18c-3 3-6 4-9 4H24c-3 0-6-1-9-4z" fill="#3a2a22" stroke="#2a2420" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M25 44c4 2 10 2 14 0" stroke="#e7b58f" stroke-width="2.5" stroke-linecap="round"/>
  <path d="M8 24c6-12 42-12 48 0-6 3-15 4-24 4S14 27 8 24z" fill="#1f1d24" stroke="#2a2420" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M18 18c2-8 26-8 28 0" fill="#1f1d24" stroke="#2a2420" stroke-width="2.5"/>
  <circle cx="32" cy="18" r="3.2" fill="#f4ecd2"/>
  <path d="M30.5 16.5l3 3M33.5 16.5l-3 3" stroke="#1f1d24" stroke-width="1.2"/>
  <path d="M16 30l34 -3" stroke="#1f1d24" stroke-width="2"/>
  <ellipse cx="25" cy="33" rx="4.5" ry="4" fill="#1f1d24"/>
  <circle cx="39" cy="33" r="2.4" fill="#1f1d24"/>
  <path d="M28 39c2 1 6 1 8 0" stroke="#2a2420" stroke-width="2" stroke-linecap="round"/>
  <circle cx="49" cy="38" r="2.2" fill="none" stroke="#e9b949" stroke-width="2"/>
</svg>`;
