/**
 * Tienda del puerto, secciones nuevas: material (líneas y bajos), barcos (cascos), mejoras del astillero,
 * luces del foco y decoraciones. La sección de jibioneras sigue en menu.ts. Todo con doblones del juego.
 * Fichas con dibujo, barras comparadas (la marca fina es lo que llevas puesto) y comprar / equipar.
 */
import { tx, LOCALE } from '../i18n';
import { COIN, ICON } from './icons';
import type { SaveData } from '../save';
import { HULLS, LIGHTS, DECOR, STAT_MAX, SONAR_THRESH_BY_LEVEL, hullColors, type HullColors, type DecorDef } from '../boat/catalog';
import { ensureShop, buy, equip, owns, isEquipped, statsFor, getLoadout, type ShopKind } from '../boat/loadout';
import { ensureBoat, UPGRADES, upgradePrice, type UpgradeId } from '../boat/progress';
import { LINES, LEADERS } from '../data/tackle';
import { buyGear, ownsGear, type GearItem } from '../data/gear';
import '../styles/shop.css';

export type ShopSec = 'jigs' | 'gear' | 'hulls' | 'yard' | 'lights' | 'decor';

export const SHOP_SECS: { id: ShopSec; label: () => string }[] = [
  { id: 'hulls', label: () => tx('Barcos', 'Boats') },
  { id: 'lights', label: () => tx('Luces', 'Lights') },
  { id: 'yard', label: () => tx('Mejoras', 'Upgrades') },
  { id: 'decor', label: () => tx('Decoración', 'Decor') },
  { id: 'jigs', label: () => tx('Jibioneras', 'Jigs') },
  { id: 'gear', label: () => tx('Líneas y bajos', 'Lines & leaders') },
];

export function shopNav(cur: ShopSec): string {
  return `<nav class="shop-nav" role="tablist">${SHOP_SECS.map((s) => `<button data-shopsec="${s.id}" class="${s.id === cur ? 'on' : ''}" role="tab" aria-selected="${s.id === cur}">${s.label()}</button>`).join('')}</nav>`;
}

const fmt = (n: number) => n.toLocaleString(LOCALE);
const KN = 1.944;

/** Botón de acción de una ficha. */
function action(o: { owned: boolean; equipped: boolean; price: number; coins: number; data: string; removable?: boolean; free?: boolean }) {
  if (o.equipped) {
    if (o.removable) return `<button class="sc-act off" data-act="equip" ${o.data}>${tx('Quitar', 'Remove')}</button>`;
    return `<button class="sc-act on" disabled>${tx('Equipado', 'Equipped')}</button>`;
  }
  if (o.owned) return `<button class="sc-act eq" data-act="equip" ${o.data}>${tx('Equipar', 'Equip')}</button>`;
  const can = o.coins >= o.price;
  return `<button class="sc-act buy ${can ? '' : 'locked'}" data-act="buy" ${o.data} ${can ? '' : 'disabled'}><span class="by-l">${can ? tx('Comprar', 'Buy') : ICON.lock}</span><span class="by-p">${COIN}<b>${fmt(o.price)}</b></span></button>`;
}

/** Barra de una estadística: relleno = esta ficha; marca fina = lo que llevas puesto. */
function bar(label: string, v: number, max: number, text: string, cur?: number) {
  const p = Math.max(4, Math.min(100, (v / max) * 100));
  const c = cur === undefined ? '' : `<u style="left:${Math.min(100, (cur / max) * 100).toFixed(1)}%"></u>`;
  const better = cur !== undefined && v > cur + 1e-6 ? ' up' : cur !== undefined && v < cur - 1e-6 ? ' down' : '';
  return `<div class="sbar${better}"><span>${label}</span><i><b style="width:${p.toFixed(1)}%"></b>${c}</i><em>${text}</em></div>`;
}

// ------------------------------------------------------------------ dibujos

/** Silueta de perfil de cada casco con sus colores (proa a la derecha). */
export function hullArt(id: string, c: HullColors, flag = 'banderin'): string {
  const W = 46; // flotación
  type P = { x0: number; x1: number; s0: number; s1: number; transom: boolean; keel: number };
  const P: Record<string, P> = {
    llaut: { x0: 20, x1: 100, s0: 34, s1: 27, transom: false, keel: 52 },
    mallorqui: { x0: 12, x1: 108, s0: 33, s1: 24, transom: false, keel: 53 },
    lancha: { x0: 16, x1: 104, s0: 35, s1: 28, transom: true, keel: 51 },
    cabina: { x0: 10, x1: 108, s0: 32, s1: 25, transom: true, keel: 53 },
    leyenda: { x0: 6, x1: 114, s0: 31, s1: 20, transom: true, keel: 54 },
  };
  const p = P[id] ?? P.llaut;
  const mid = (p.x0 + p.x1) / 2;
  const sMid = (p.s0 + p.s1) / 2 + 3;
  const hull = `M${p.x0},${p.s0} Q${mid},${sMid + 2} ${p.x1},${p.s1} Q${p.x1 - 4},${p.keel - 4} ${p.x1 - 14},${p.keel} L${p.x0 + 10},${p.keel} ${p.transom ? `L${p.x0 + 2},${p.keel - 3} Z` : `Q${p.x0 - 2},${p.s0 + 8} ${p.x0},${p.s0} Z`}`;
  const band = `M${p.x0},${p.s0} Q${mid},${sMid + 2} ${p.x1},${p.s1} L${p.x1 - 0.5},${p.s1 + 3.5} Q${mid},${sMid + 5.5} ${p.x0 + 0.5},${p.s0 + 3.5} Z`;
  let top = '';
  const mast = (x: number, y0: number, y1: number) => `<path d="M${x},${y0}V${y1}" stroke="#efeae0" stroke-width="1.6"/>`;
  const lamps = (xs: number[], y: number) => xs.map((x) => `<circle cx="${x}" cy="${y}" r="1.7" fill="#fff6c8" stroke="#3a3f45" stroke-width=".6"/>`).join('');
  const flagSvg = (x: number, y: number) =>
    flag === 'pirata'
      ? `<rect x="${x - 9}" y="${y}" width="9" height="6" fill="#141416"/><circle cx="${x - 4.5}" cy="${y + 2.6}" r="1.4" fill="#f6f3ec"/>`
      : flag === 'cuadros'
        ? `<rect x="${x - 8}" y="${y}" width="8" height="5.4" fill="#f6f3ec"/><path d="M${x - 8},${y}h2.7v2.7h-2.7zM${x - 2.7},${y}h2.7v2.7h-2.7zM${x - 5.3},${y + 2.7}h2.7v2.7h-2.7z" fill="#141416"/>`
        : `<path d="M${x},${y} L${x - 9},${y + 2} L${x},${y + 4} Z" fill="${c.flag}"/>`;
  if (id === 'llaut' || id === 'mallorqui') {
    const cx = id === 'llaut' ? 46 : 40;
    const cw = id === 'llaut' ? 20 : 22;
    top += `<rect x="${cx}" y="${sMid - 15}" width="${cw}" height="14" rx="3" fill="${c.cabin}" stroke="#05070d" stroke-width="1"/><rect x="${cx - 1.5}" y="${sMid - 17}" width="${cw + 3}" height="3" rx="1.5" fill="${c.roof}"/><rect x="${cx + cw - 9}" y="${sMid - 12}" width="6" height="5" rx="1" fill="#2a4656"/>`;
    top += mast(cx + cw - 4, sMid - 17, sMid - 34) + `<path d="M${cx + cw - 11},${sMid - 30}h14" stroke="#efeae0" stroke-width="1.2"/>` + lamps([cx + cw - 10, cx + cw - 4, cx + cw + 2], sMid - 28) + flagSvg(cx + cw - 4, sMid - 36);
    if (id === 'mallorqui') top += `<path d="M104,${p.s1 + 2} L44,4" stroke="${c.rail}" stroke-width="1.6"/><path d="M98,${p.s1} Q74,8 50,6" stroke="#efe6cf" stroke-width="4" stroke-linecap="round" fill="none"/>`;
  } else if (id === 'lancha') {
    top += `<rect x="52" y="${sMid - 13}" width="12" height="12" rx="2" fill="${c.cabin}" stroke="#05070d" stroke-width="1"/><path d="M60,${sMid - 13} l5,-4" stroke="#2a4656" stroke-width="2"/>`;
    top += `<path d="M46,${sMid - 1}V${sMid - 26}M68,${sMid - 1}V${sMid - 26}" stroke="#d5d9dd" stroke-width="1.4"/><rect x="42" y="${sMid - 29}" width="30" height="3.5" rx="1.5" fill="${c.roof}" stroke="#05070d" stroke-width=".8"/>`;
    top += lamps([62, 67, 72], sMid - 31) + mast(44, sMid - 29, sMid - 40) + flagSvg(44, sMid - 42);
    top += `<rect x="${p.x0 - 9}" y="${p.s0 - 6}" width="9" height="11" rx="3" fill="#f2f2ee" stroke="#05070d" stroke-width="1"/><rect x="${p.x0 - 6}" y="${p.s0 + 5}" width="3" height="12" fill="#2b2d31"/>`;
  } else if (id === 'cabina') {
    top += `<path d="M44,${sMid - 1} V${sMid - 17} H80 L90,${sMid - 1} Z" fill="${c.cabin}" stroke="#05070d" stroke-width="1"/><rect x="48" y="${sMid - 13}" width="30" height="5" rx="2" fill="#2a4656"/><path d="M46,${sMid - 17}H88" stroke="${c.band}" stroke-width="2"/>`;
    top += `<path d="M50,${sMid - 17}V${sMid - 25}H74V${sMid - 17}" stroke="#d5d9dd" stroke-width="1.2" fill="none"/><path d="M52,${sMid - 17} Q56,${sMid - 40} 62,${sMid - 40} Q66,${sMid - 40} 66,${sMid - 17}" stroke="#f2f2ee" stroke-width="2" fill="none"/>`;
    top += lamps([56, 61, 66], sMid - 35) + mast(70, sMid - 40, sMid - 47) + flagSvg(70, sMid - 49);
    top += `<rect x="${p.x0 - 8}" y="${p.s0 + 8}" width="10" height="2" fill="#c99a62"/>`;
  } else if (id === 'leyenda') {
    top += `<rect x="16" y="${sMid - 21}" width="22" height="19" rx="3" fill="${c.cabin}" stroke="#05070d" stroke-width="1"/><rect x="14" y="${sMid - 23}" width="26" height="3.5" rx="1.5" fill="${c.roof}"/><rect x="28" y="${sMid - 17}" width="8" height="5" rx="1" fill="#2a4656"/>`;
    top += mast(27, sMid - 23, sMid - 44) + mast(96, p.s1 + 2, sMid - 44) + `<path d="M27,${sMid - 43} Q61,${sMid - 36} 96,${sMid - 43}" stroke="#2b2b2e" stroke-width=".8" fill="none"/>`;
    const xs: number[] = [];
    for (let i = 0; i < 9; i++) xs.push(31 + i * 7.6);
    top += xs.map((x) => `<circle cx="${x}" cy="${sMid - 40 + 3.4 * Math.sin((Math.PI * (x - 27)) / 69)}" r="1.7" fill="#fff6c8" stroke="#3a3f45" stroke-width=".6"/>`).join('') + flagSvg(96, sMid - 47);
  }
  return `<svg class="hull-art" viewBox="0 -18 120 82" aria-hidden="true">
    <path d="M0,${W} H120 V64 H0 Z" fill="#1a5c80"/>
    ${top}
    <path d="${hull}" fill="${c.top}" stroke="#05070d" stroke-width="1.2" stroke-linejoin="round"/>
    <clipPath id="hc-${id}"><path d="${hull}"/></clipPath>
    <g clip-path="url(#hc-${id})"><rect x="0" y="${W - 2}" width="120" height="2" fill="${c.boot}"/><rect x="0" y="${W}" width="120" height="20" fill="${c.bottom}"/></g>
    <path d="${band}" fill="${c.band}"/>
    <path d="M0,${W + 1} q8,-2 16,0 t16,0 t16,0 t16,0 t16,0 t16,0 t16,0 t16,0" stroke="#7fc4e0" stroke-width="1.2" fill="none" opacity=".7"/>
  </svg>`;
}

/** Bombilla brillando con el color de la luz. */
function bulbArt(rgb: [number, number, number], id: string) {
  const c = `rgb(${rgb.map((v) => Math.round(v * 255)).join(',')})`;
  return `<svg class="bulb-art" viewBox="0 0 64 64" aria-hidden="true">
    <defs><radialGradient id="bg-${id}"><stop offset="0" stop-color="${c}" stop-opacity=".95"/><stop offset=".45" stop-color="${c}" stop-opacity=".45"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs>
    <rect width="64" height="64" rx="12" fill="#06121c"/>
    <circle cx="32" cy="30" r="30" fill="url(#bg-${id})"/>
    <path d="M24 12h16l-2 8H26z" fill="#3a3f45" stroke="#05070d" stroke-width="1.2"/>
    <circle cx="32" cy="30" r="10" fill="#fff" stroke="${c}" stroke-width="3"/>
    <path d="M10 50q6-3 11 0t11 0 11 0 11 0" stroke="${c}" stroke-width="2" fill="none" opacity=".8"/>
  </svg>`;
}

const BOX = (body: string) => `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="12" fill="#0b2133"/>${body}</svg>`;

/** Bandera grande en su asta. */
function flagArt(kind: string) {
  const pole = '<path d="M14 8V58" stroke="#efeae0" stroke-width="3" stroke-linecap="round"/><circle cx="14" cy="8" r="3" fill="#d9b45a"/>';
  if (kind === 'pirata')
    return BOX(`${pole}<path d="M15 12h36v26H15z" fill="#141416" stroke="#05070d" stroke-width="1.5"/><circle cx="33" cy="22" r="6" fill="#f6f3ec"/><rect x="30" y="26" width="6" height="4" rx="1" fill="#f6f3ec"/><circle cx="31" cy="22" r="1.6" fill="#141416"/><circle cx="35" cy="22" r="1.6" fill="#141416"/><path d="M23 30l20 6M43 30l-20 6" stroke="#f6f3ec" stroke-width="2.4" stroke-linecap="round"/>`);
  if (kind === 'cuadros') {
    let q = '';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) q += `<rect x="${15 + c * 6}" y="${12 + r * 6.5}" width="6" height="6.5" fill="${(r + c) % 2 ? '#f6f3ec' : '#141416'}"/>`;
    return BOX(`${pole}${q}<rect x="15" y="12" width="36" height="26" fill="none" stroke="#05070d" stroke-width="1.5"/>`);
  }
  return BOX(`${pole}<path d="M15 12L50 20L15 28Z" fill="#f2c230" stroke="#05070d" stroke-width="1.5"/>`);
}

const DECOR_ART: Record<string, string> = {
  'pet-gato': BOX('<ellipse cx="34" cy="44" rx="18" ry="10" fill="#e08a3c" stroke="#05070d" stroke-width="1.5"/><circle cx="22" cy="34" r="10" fill="#e08a3c" stroke="#05070d" stroke-width="1.5"/><path d="M14 28l2-10 6 7M30 28l-2-10-6 7" fill="#e08a3c" stroke="#05070d" stroke-width="1.5"/><path d="M18 34q2 2 4 0M23 34q2 2 4 0" stroke="#05070d" stroke-width="1.4" fill="none"/><path d="M50 44q8-4 4-12" stroke="#c46f28" stroke-width="4" fill="none" stroke-linecap="round"/>'),
  'pet-loro': BOX('<path d="M32 56L30 46" stroke="#2f78c4" stroke-width="6" stroke-linecap="round"/><ellipse cx="32" cy="36" rx="10" ry="14" fill="#2fb34a" stroke="#05070d" stroke-width="1.5"/><circle cx="32" cy="20" r="9" fill="#e2402f" stroke="#05070d" stroke-width="1.5"/><path d="M38 20l8 3-7 3z" fill="#f2c230" stroke="#05070d" stroke-width="1.2"/><circle cx="34" cy="18" r="1.8" fill="#05070d"/><path d="M12 58h40" stroke="#8b5a34" stroke-width="3"/>'),
  'extra-flotadores': BOX('<path d="M6 16h52" stroke="#dccb9a" stroke-width="2"/>' + [14, 32, 50].map((x, i) => `<path d="M${x} 16v10" stroke="#dccb9a" stroke-width="1.5"/><circle cx="${x}" cy="34" r="8" fill="${['#f08a2c', '#f2c230', '#e2402f'][i]}" stroke="#05070d" stroke-width="1.5"/>`).join('')),
  'extra-empavesado': BOX('<path d="M4 14q28 16 56 0" stroke="#dccb9a" stroke-width="1.6" fill="none"/>' + [8, 18, 28, 38, 48].map((x, i) => { const y = 14 + 16 * Math.sin((Math.PI * (x + 3)) / 64) * 0.9; return `<path d="M${x} ${y}h8l-4 12z" fill="${['#e2402f', '#f2c230', '#2f78c4', '#2fb34a', '#f6f3ec'][i]}" stroke="#05070d" stroke-width="1"/>`; }).join('')),
  'extra-luces': BOX('<path d="M4 20q28 18 56 0" stroke="#3a3f45" stroke-width="1.6" fill="none"/>' + [10, 21, 32, 43, 54].map((x, i) => { const y = 22 + 14 * Math.sin((Math.PI * (x - 4)) / 56) * 0.8; const c = ['#ffd23a', '#ff5aa5', '#3ad1ff', '#7cff5a', '#ff8a2a'][i]; return `<circle cx="${x}" cy="${y + 5}" r="9" fill="${c}" opacity=".25"/><circle cx="${x}" cy="${y + 5}" r="4" fill="${c}" stroke="#05070d" stroke-width="1"/>`; }).join('')),
};

function decorArt(d: DecorDef, hull: string) {
  if (d.slot === 'paint') return hullArt(hull, hullColors(hull, d.id));
  if (d.slot === 'flag') return flagArt(d.id.slice(5));
  return DECOR_ART[d.id] ?? `<div class="dswatch">${d.swatch.map((c) => `<i style="background:${c}"></i>`).join('')}</div>`;
}

/** Línea o bajo: dos rayas con su grosor. */
function lineArt(g: GearItem) {
  const isLine = 'pe' in g;
  const w = isLine ? 1 + (g as { pe: number }).pe * 2.2 : 1 + (g.breakKg / 6.4) * 3;
  const c = isLine ? ((g as { multicolor: boolean }).multicolor ? 'url(#mc)' : '#3fbf6a') : 'rgba(220,240,255,.75)';
  return `<svg class="line-art" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="mc" x1="0" x2="1"><stop offset="0" stop-color="#e2402f"/><stop offset=".25" stop-color="#f2c230"/><stop offset=".5" stop-color="#2fb34a"/><stop offset=".75" stop-color="#2f78c4"/><stop offset="1" stop-color="#b34ad1"/></linearGradient></defs>
    <rect width="64" height="64" rx="12" fill="#0b2133"/>
    <circle cx="32" cy="32" r="20" fill="none" stroke="${c}" stroke-width="${(w * 2.6).toFixed(1)}" opacity=".9"/>
    <circle cx="32" cy="32" r="8" fill="#0b2133" stroke="#05070d" stroke-width="2"/></svg>`;
}

// ------------------------------------------------------------------ secciones

export interface ShopCtx {
  save: SaveData;
  /** Algo ha cambiado (guardar y repintar), con aviso opcional. */
  done: (msg?: string) => void;
}

function card(o: { art: string; name: string; tag?: string; desc: string; body?: string; act: string; cls?: string }) {
  return `<article class="scard ${o.cls ?? ''}">
    <div class="sc-art">${o.art}</div>
    <div class="sc-main"><b class="sc-name">${o.name}</b>${o.tag ? `<span class="sc-tag">${o.tag}</span>` : ''}${o.desc ? `<p class="sc-desc">${o.desc}</p>` : ''}</div>
    ${o.body ? `<div class="sc-body">${o.body}</div>` : ''}
    <div class="sc-foot">${o.act}</div>
  </article>`;
}

function hullsHtml(sv: SaveData) {
  const b = ensureBoat(sv);
  const shop = ensureShop(b);
  const cur = statsFor(shop.hull, b.up);
  const paint = shop.decor.find((d) => d.startsWith('paint-')) ?? 'paint-clasico';
  const flag = (shop.decor.find((d) => d.startsWith('flag-')) ?? 'flag-banderin').slice(5);
  return `<p class="legal">${tx('Las mejoras del astillero (motor, sonda y nevera) se suman a cualquier casco: si cambias de barco, te las llevas puestas. La marca fina de cada barra es tu barco de ahora.', 'Shipyard upgrades (engine, sonar and cool box) add to any hull: switch boats and they come along. The thin mark on each bar is your current boat.')}</p>
  <div class="scards">${HULLS.map((h) => {
    const st = statsFor(h.id, b.up);
    const body = `<div class="sbars">
      ${bar(tx('Velocidad', 'Speed'), st.speed, STAT_MAX.speed, `${Math.round(st.speed * KN)} kn`, cur.speed)}
      ${bar(tx('Giro', 'Turning'), st.turn, STAT_MAX.turn, `×${st.turn.toFixed(2)}`, cur.turn)}
      ${bar(tx('Estabilidad', 'Stability'), st.stability, STAT_MAX.stability, `×${st.stability.toFixed(1)}`, cur.stability)}
      ${bar(tx('Bodega', 'Hold'), st.hold, STAT_MAX.hold, `${st.hold}`, cur.hold)}
      ${bar(tx('Sonda', 'Sonar'), st.sonar + 1, STAT_MAX.sonar + 1, `${tx('nivel', 'lvl')} ${st.sonar + 1}`, cur.sonar + 1)}
    </div>`;
    return card({
      art: hullArt(h.id, hullColors(h.id, paint), flag),
      name: h.name(),
      tag: `${h.length.toFixed(1)} m`,
      desc: h.desc(),
      body,
      cls: isEquipped(shop, 'hull', h.id) ? 'equipped' : '',
      act: action({ owned: owns(shop, 'hull', h.id), equipped: isEquipped(shop, 'hull', h.id), price: h.price, coins: sv.doblones, data: `data-k="hull" data-id="${h.id}"` }),
    });
  }).join('')}</div>`;
}

function lightsHtml(sv: SaveData) {
  const b = ensureBoat(sv);
  const shop = ensureShop(b);
  const L = getLoadout({ boat: b }).light;
  const maxR = LIGHTS[LIGHTS.length - 1].range;
  const maxP = LIGHTS[LIGHTS.length - 1].pull;
  return `<p class="legal">${tx('La bombilla del foco del barco. Cuanto mejor la luz, desde más lejos la ven los calamares y antes se arriman. La <b>verde</b> es la reina. El foco del astillero (en Mejoras) decide cuántos bancos arrimas.', 'The bulb in your boat lamp. The better the light, the further squid see it and the sooner they come over. <b>Green</b> is queen. The shipyard lamp (in Upgrades) decides how many schools you pull.')}</p>
  <div class="scards">${LIGHTS.map((l) =>
    card({
      art: bulbArt(l.color, l.id),
      name: l.name(),
      desc: l.desc(),
      body: `<div class="sbars">${bar(tx('Alcance', 'Reach'), l.range, maxR, `+${Math.round((l.range - 1) * 100)} %`, L.range)}${bar(tx('Atracción', 'Pull'), l.pull, maxP, `+${Math.round((l.pull - 1) * 100)} %`, L.pull)}</div>`,
      cls: isEquipped(shop, 'light', l.id) ? 'equipped' : '',
      act: action({ owned: owns(shop, 'light', l.id), equipped: isEquipped(shop, 'light', l.id), price: l.price, coins: sv.doblones, data: `data-k="light" data-id="${l.id}"` }),
    }),
  ).join('')}</div>`;
}

const UP_ART: Record<UpgradeId, string> = {
  motor: `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="12" fill="#0b2133"/><rect x="20" y="12" width="24" height="22" rx="7" fill="#f2f2ee" stroke="#05070d" stroke-width="2"/><rect x="20" y="22" width="24" height="5" fill="#1e6fb8"/><rect x="29" y="34" width="6" height="18" fill="#2b2d31"/><ellipse cx="32" cy="53" rx="9" ry="3" fill="#55595e"/></svg>`,
  sonda: `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="12" fill="#0b2133"/><rect x="10" y="12" width="44" height="34" rx="5" fill="#05070d" stroke="#3a4c5c" stroke-width="2"/><path d="M14 40q8-10 16-4t20-8" stroke="#f2c230" stroke-width="2.4" fill="none"/><circle cx="34" cy="26" r="3" fill="#ff5a5a"/><circle cx="42" cy="22" r="2.4" fill="#ff8a3d"/><rect x="26" y="48" width="12" height="6" fill="#3a4c5c"/></svg>`,
  luz: `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="12" fill="#0b2133"/><path d="M12 20h40" stroke="#efeae0" stroke-width="3"/><path d="M32 20V60" stroke="#efeae0" stroke-width="3"/>${[18, 32, 46].map((x) => `<path d="M${x - 6} 24h12l-3 6h-6z" fill="#3a3f45"/><circle cx="${x}" cy="33" r="4" fill="#fff6c8"/>`).join('')}</svg>`,
  nevera: `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="12" fill="#0b2133"/><rect x="12" y="22" width="40" height="28" rx="5" fill="#f4f4f0" stroke="#05070d" stroke-width="2"/><rect x="10" y="16" width="44" height="9" rx="3" fill="#2f78c4" stroke="#05070d" stroke-width="2"/></svg>`,
};

function yardHtml(sv: SaveData) {
  const b = ensureBoat(sv);
  return `<p class="legal">${tx('El astillero del puerto: lo mismo que en el muelle del barco. Se suma a cualquier casco.', 'The harbour shipyard: same as at the boat quay. It adds to any hull.')}</p>
  <div class="scards">${UPGRADES.map((u) => {
    const lv = b.up[u.id];
    const price = upgradePrice(b, u.id);
    const pips = `<div class="pips">${[0, 1, 2].map((i) => `<i class="${i <= lv ? 'on' : ''}"></i>`).join('')}</div>`;
    const body = `${pips}<p class="sc-lv"><b>${tx('Ahora', 'Now')}:</b> ${u.level[lv]()}</p>${price !== null ? `<p class="sc-lv next"><b>${tx('Siguiente', 'Next')}:</b> ${u.level[lv + 1]()}</p>` : ''}`;
    const act =
      price === null
        ? `<button class="sc-act on" disabled>${tx('Al máximo', 'Maxed out')}</button>`
        : action({ owned: false, equipped: false, price, coins: sv.doblones, data: `data-k="yard" data-id="${u.id}"` });
    return card({ art: UP_ART[u.id], name: u.name(), desc: '', body, act });
  }).join('')}</div>
  <p class="legal">${tx('Sonda de nivel', 'Sonar level')} 1–4: ${tx('umbral', 'threshold')} ${SONAR_THRESH_BY_LEVEL.map((x) => x.toFixed(2)).join(' · ')}. ${tx('Desde el nivel 3 se ven todos los bancos en el mapa.', 'From level 3 every school shows on the map.')}</p>`;
}

const SLOT_LABEL = { paint: () => tx('Pintura del casco', 'Hull paint'), flag: () => tx('Bandera', 'Flag'), pet: () => tx('Mascota de a bordo', 'Ship mascot'), extra: () => tx('Adornos (se pueden llevar todos)', 'Trimmings (wear them all)') };

function decorHtml(sv: SaveData) {
  const b = ensureBoat(sv);
  const shop = ensureShop(b);
  const slots = ['paint', 'flag', 'pet', 'extra'] as const;
  return `<p class="legal">${tx('Puro estilo: no pescan más, pero los rivales te miran con envidia. Se ven en el barco.', 'Pure style: they do not catch more, but rivals stare with envy. They show on your boat.')}</p>
  ${slots
    .map(
      (sl) => `<h3>${SLOT_LABEL[sl]()}</h3><div class="scards mini">${DECOR.filter((d) => d.slot === sl)
        .map((d) =>
          card({
            art: decorArt(d, shop.hull),
            name: d.name(),
            desc: d.desc(),
            cls: isEquipped(shop, 'decor', d.id) ? 'equipped' : '',
            act: action({ owned: owns(shop, 'decor', d.id), equipped: isEquipped(shop, 'decor', d.id), price: d.price, coins: sv.doblones, data: `data-k="decor" data-id="${d.id}"`, removable: d.slot === 'pet' || d.slot === 'extra' }),
          }),
        )
        .join('')}</div>`,
    )
    .join('')}`;
}

function gearHtml(sv: SaveData) {
  const t = sv.tackle;
  const one = (g: GearItem, kind: 'line' | 'leader') => {
    const owned = ownsGear(sv, g.id);
    const eq = kind === 'line' ? t.lineId === g.id : t.leaderId === g.id;
    const isLine = kind === 'line';
    const body = `<div class="sbars">
      ${bar(tx('Resistencia', 'Strength'), g.breakKg, 10.5, `${g.breakKg.toFixed(1)} kg`)}
      ${isLine ? bar(tx('Lance', 'Casting'), (g as { cast: number }).cast, 1.1, `×${(g as { cast: number }).cast.toFixed(2)}`) : bar(tx('Invisible', 'Stealth'), (g as { stealth: number }).stealth, 1, `${Math.round((g as { stealth: number }).stealth * 100)} %`)}
    </div>`;
    return card({
      art: lineArt(g),
      name: g.name,
      tag: g.price ? undefined : tx('De serie', 'Stock'),
      desc: g.desc ?? (isLine ? tx('Línea madre de serie.', 'Stock main line.') : tx('Bajo de serie.', 'Stock leader.')),
      body,
      cls: eq ? 'equipped' : '',
      act: action({ owned, equipped: eq, price: g.price ?? 0, coins: sv.doblones, data: `data-k="${kind}" data-id="${g.id}"` }),
    });
  };
  return `<p class="legal">${tx('Se compran una vez y son tuyas para siempre. Se montan aquí o en la <b>Caja</b>. La resistencia es lo que aguanta antes de partir; el lance, lo lejos que llega la jibionera; lo invisible, lo que se fía el calamar.', 'Buy once, keep forever. Rig them here or in the <b>Tackle</b> tab. Strength is how much it holds before snapping; casting, how far the jig flies; stealth, how much the squid trusts it.')}</p>
  <h3>${tx('Línea madre', 'Main line')}</h3><div class="scards mini">${LINES.map((g) => one(g, 'line')).join('')}</div>
  <h3>${tx('Bajo de línea', 'Leader')}</h3><div class="scards mini">${LEADERS.map((g) => one(g, 'leader')).join('')}</div>`;
}

/**
 * Pinta una sección (que no sea la de jibioneras) y engancha sus botones.
 * `canChangeTackle`: con la jibionera en el agua no se cambia de línea ni de bajo (sí se compra).
 */
export function renderShopSection(body: HTMLElement, sec: Exclude<ShopSec, 'jigs'>, ctx: ShopCtx, canChangeTackle = true) {
  const sv = ctx.save;
  const html = sec === 'hulls' ? hullsHtml(sv) : sec === 'lights' ? lightsHtml(sv) : sec === 'yard' ? yardHtml(sv) : sec === 'decor' ? decorHtml(sv) : gearHtml(sv);
  body.insertAdjacentHTML('beforeend', `<div class="shop-sec sec-${sec}">${html}</div>`);
  body.querySelectorAll<HTMLButtonElement>('.shop-sec [data-act]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const k = btn.dataset.k!;
      const id = btn.dataset.id!;
      const act = btn.dataset.act!;
      if (k === 'line' || k === 'leader') {
        if (act === 'buy') {
          const r = buyGear(sv, id);
          if (r !== 'ok') return;
        }
        if (!canChangeTackle) return ctx.done(act === 'buy' ? tx('Comprado. Recoge la jibionera para montarlo', 'Bought. Reel in to rig it') : tx('Recoge primero la jibionera', 'Reel in first'));
        if (k === 'line') sv.tackle.lineId = id;
        else sv.tackle.leaderId = id;
        return ctx.done(act === 'buy' ? tx('Comprado y montado', 'Bought and rigged') : undefined);
      }
      const b = ensureBoat(sv);
      if (k === 'yard') {
        const u = id as UpgradeId;
        const price = upgradePrice(b, u);
        if (price === null || sv.doblones < price) return;
        sv.doblones -= price;
        b.up[u]++;
        return ctx.done(tx('Mejora instalada en el astillero', 'Upgrade fitted at the shipyard'));
      }
      const shop = ensureShop(b);
      const kind = k as ShopKind;
      if (act === 'buy') {
        if (buy(sv, shop, kind, id) !== 'ok') return;
        return ctx.done(kind === 'hull' ? tx('¡Barco nuevo! Te espera en el muelle', 'New boat! It is waiting at the quay') : tx('Comprado y puesto', 'Bought and fitted'));
      }
      if (equip(shop, kind, id)) ctx.done();
    }),
  );
}
