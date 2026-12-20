/** Bandera de la tripulación dibujada en SVG: paño (color A), franja y escudo (color B) y emblema. */
import { EMBLEMS, FLAG_COLORS, type Emblem, type FlagDef } from './logic';

/** Emblemas en una caja de 24x24 (trazo; los marcados con relleno llevan también color). */
const EMB: Record<Emblem, { d: string; fill: boolean }> = {
  anchor: { d: '<circle cx="12" cy="5" r="2.3"/><path d="M12 7.5V20.5M7.5 11h9M4.5 14.5c1 4 4.2 6 7.5 6s6.5-2 7.5-6"/>', fill: false },
  squid: { d: '<path d="M12 2.2c3.2 2 4.8 5.2 4.8 8.8v3.3H7.2V11c0-3.6 1.6-6.8 4.8-8.8z"/><path d="M8.3 14.3v5.4M10.8 14.3v6.8M13.2 14.3v6.8M15.7 14.3v5.4" fill="none"/>', fill: true },
  skull: { d: '<path d="M12 3C7.6 3 5 5.8 5 9.6c0 2.4 1.1 4 2.6 4.9V18h8.8v-3.5c1.5-.9 2.6-2.5 2.6-4.9C19 5.8 16.4 3 12 3z"/><path d="M10 18v2.6M14 18v2.6" fill="none"/>', fill: true },
  star: { d: '<path d="M12 2.8l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17l-5.6 3 1.1-6.2L3 9.4l6.2-.9z"/>', fill: true },
  wave: { d: '<path d="M2.5 9.5c2.2-2.8 4.3-2.8 6.4 0s4.3 2.8 6.4 0 4.3-2.8 6.4 0M2.5 15.5c2.2-2.8 4.3-2.8 6.4 0s4.3 2.8 6.4 0 4.3-2.8 6.4 0"/>', fill: false },
  moon: { d: '<path d="M15 3a9 9 0 1 0 6 14.5A7.5 7.5 0 0 1 15 3z"/>', fill: true },
  jig: { d: '<path d="M4 12c3-4 9.5-5 14-3.2l3.2 3.2-3.2 3.2C13.5 17 7 16 4 12z"/><path d="M9.5 8.6l2-4 2 4M4 12l-2-2.6M4 12l-2 2.6M4 12H1.5" fill="none"/>', fill: true },
  trident: { d: '<path d="M12 21.5V7M6.5 3.5v4.2a5.5 5.5 0 0 0 11 0V3.5M12 2.5v5"/>', fill: false },
};

/** Claro u oscuro según el color de fondo (para que el emblema se vea). */
function dark(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
}

export function emblemSvg(e: number, color = '#f6ecd2', stroke = '#05070d'): string {
  const em = EMB[EMBLEMS[e] ?? 'anchor'];
  return `<g fill="${em.fill ? color : 'none'}" stroke="${em.fill ? stroke : color}" stroke-width="${em.fill ? 1.6 : 2.4}" stroke-linecap="round" stroke-linejoin="round">${em.d}</g>`;
}

/** Icono suelto del emblema (para el selector). */
export function emblemIcon(e: number): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${emblemSvg(e, '#f6ecd2', '#05070d')}</svg>`;
}

export function crewFlag(f: FlagDef, cls = 'cw-flag'): string {
  const a = FLAG_COLORS[f.a];
  const b = FLAG_COLORS[f.b];
  const onB = dark(b) ? '#f6ecd2' : '#05070d';
  const em = EMB[EMBLEMS[f.e] ?? 'anchor'];
  const emColor = em.fill ? (dark(b) ? '#f6ecd2' : '#fff7e0') : onB;
  return `<svg class="${cls}" viewBox="0 0 48 40" aria-hidden="true">
    <path d="M5 3h39l-6 12 6 12H5z" fill="${a}"/>
    <path d="M5 3h7v24H5z" fill="${b}"/>
    <path d="M5 3h39l-6 12 6 12H5z" fill="none" stroke="#05070d" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M12 3v24" stroke="#05070d" stroke-width="1.4"/>
    <circle cx="25" cy="15" r="9" fill="${b}" stroke="#05070d" stroke-width="2"/>
    <g transform="translate(17.8 7.8) scale(0.6)">${emblemSvg(f.e, emColor, '#05070d')}</g>
    <path d="M4 2v36" stroke="#05070d" stroke-width="3" stroke-linecap="round"/>
    <path d="M4 2v36" stroke="#b98a52" stroke-width="1.2" stroke-linecap="round"/>
  </svg>`;
}
