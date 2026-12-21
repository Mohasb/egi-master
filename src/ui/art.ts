/**
 * Láminas dibujadas (SVG) de las especies y de la basura que puede salir del fondo.
 * Estilo plano con contorno suave, como el resto de dibujos del juego. Caja 120×60.
 */
import type { SpeciesId } from '../data/species';
import type { TrashId } from '../data/economy';
import type { RelicId } from '../data/relics';

const wrap = (body: string, cls = 'art') => `<svg class="${cls}" viewBox="0 0 120 60" aria-hidden="true">${body}</svg>`;
const OUT = 'stroke="#2a1c1c" stroke-opacity="0.35" stroke-width="1.2" stroke-linejoin="round"';

/** Calamar de perfil: manto hacia la derecha, brazos a la izquierda. */
function squid(o: { body: string; spots: string; len: number; fin: 'rombo' | 'largo' | 'flecha'; tail?: number }) {
  const L = o.len; // largo del manto
  const x0 = 42;
  const x1 = x0 + L;
  const tail = o.tail ?? 0;
  const mantle = `M${x0} 24 C${x0 + L * 0.3} 20 ${x1 - 8} 25 ${x1 + tail} 30 C${x1 - 8} 35 ${x0 + L * 0.3} 40 ${x0} 36 Z`;
  let fin = '';
  if (o.fin === 'rombo') fin = `M${x1 - L * 0.42} 30 L${x1 - L * 0.18} 15 L${x1 + tail} 30 L${x1 - L * 0.18} 45 Z`;
  if (o.fin === 'largo') fin = `M${x1 - L * 0.25} 30 L${x1 - L * 0.08} 21 L${x1 + tail} 30 L${x1 - L * 0.08} 39 Z`;
  if (o.fin === 'flecha') fin = `M${x1 - L * 0.3} 30 L${x1 - L * 0.12} 13 L${x1 + tail} 30 L${x1 - L * 0.12} 47 Z`;
  const arms = [-6, -3, 0, 3, 6]
    .map((dy, i) => `<path d="M${x0} ${30 + dy * 0.6} C${x0 - 10} ${30 + dy} ${x0 - 18} ${30 + dy * 1.4} ${x0 - 26 + (i % 2) * 4} ${30 + dy * 1.8}" stroke="${o.body}" stroke-width="${2.6 - Math.abs(dy) * 0.12}" fill="none" stroke-linecap="round"/>`)
    .join('');
  // Dos tentáculos largos con maza.
  const tent = `<path d="M${x0} 31 C${x0 - 16} 34 ${x0 - 28} 40 ${x0 - 36} 41" stroke="${o.body}" stroke-width="1.3" fill="none"/><ellipse cx="${x0 - 37}" cy="41" rx="3.2" ry="1.6" fill="${o.body}"/>`;
  const dots = Array.from({ length: 14 }, (_, i) => `<circle cx="${x0 + 6 + ((i * 37) % Math.round(L - 10))}" cy="${25 + ((i * 13) % 10)}" r="${0.8 + (i % 3) * 0.4}" fill="${o.spots}" opacity="0.7"/>`).join('');
  return wrap(`${tent}${arms}<path d="${fin}" fill="${o.body}" opacity="0.85" ${OUT}/><path d="${mantle}" fill="${o.body}" ${OUT}/>${dots}
    <ellipse cx="${x0 - 2}" cy="30" rx="6" ry="5.4" fill="${o.body}" ${OUT}/><circle cx="${x0 - 3}" cy="28.6" r="2.8" fill="#f4f1e6"/><circle cx="${x0 - 3.4}" cy="28.6" r="1.7" fill="#111"/>`);
}

function sepia(body: string, stripes: string) {
  const zebra = Array.from({ length: 7 }, (_, i) => `<path d="M${52 + i * 6} 20 q2 10 0 20" stroke="${stripes}" stroke-width="1.6" fill="none" opacity="0.6"/>`).join('');
  const arms = [-4, -2, 0, 2, 4].map((dy) => `<path d="M38 ${30 + dy} C30 ${30 + dy * 1.4} 24 ${30 + dy * 1.8} 18 ${31 + dy * 2.2}" stroke="${body}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`).join('');
  return wrap(`${arms}<ellipse cx="66" cy="30" rx="31" ry="14" fill="${body}" opacity="0.7" ${OUT}/><ellipse cx="66" cy="30" rx="28" ry="11.5" fill="${body}" ${OUT}/>${zebra}
    <ellipse cx="38" cy="30" rx="6.5" ry="6" fill="${body}" ${OUT}/><circle cx="37" cy="28.4" r="3" fill="#f4f1e6"/><path d="M35.4 28.6 q1.6 1.4 3.2 0" stroke="#111" stroke-width="1.4" fill="none"/>`);
}

function octopus(body: string, spot: string, suckers: string) {
  const arms = Array.from({ length: 6 }, (_, i) => {
    const a = -0.2 + i * 0.5;
    const ex = 60 + Math.cos(a) * 44;
    const ey = 44 + Math.sin(a) * 8;
    return `<path d="M60 36 C${60 + Math.cos(a) * 18} ${46 + i} ${ex - 6} ${ey + 8} ${ex} ${ey} q3 -4 -1 -6" stroke="${body}" stroke-width="${4 - i * 0.2}" fill="none" stroke-linecap="round"/>`;
  }).join('');
  const sk = Array.from({ length: 10 }, (_, i) => `<circle cx="${30 + i * 6.5}" cy="${49 + Math.sin(i) * 2}" r="1" fill="${suckers}"/>`).join('');
  const spots = Array.from({ length: 8 }, (_, i) => `<circle cx="${50 + ((i * 7) % 22)}" cy="${12 + ((i * 5) % 14)}" r="1.6" fill="${spot}" opacity="0.6"/>`).join('');
  return wrap(`${arms}${sk}<path d="M46 34 C40 20 48 6 62 6 C76 6 82 20 74 34 Z" fill="${body}" ${OUT}/>${spots}
    <circle cx="54" cy="31" r="3" fill="#f4f1e6"/><rect x="52.4" y="30.4" width="3.2" height="1.2" fill="#111"/><circle cx="66" cy="31" r="3" fill="#f4f1e6"/><rect x="64.4" y="30.4" width="3.2" height="1.2" fill="#111"/>`);
}

function sepiola() {
  return wrap(`<path d="M44 31 C36 32 30 35 24 37" stroke="#d9a7a0" stroke-width="2" fill="none"/><path d="M44 29 C36 28 30 26 25 23" stroke="#d9a7a0" stroke-width="2" fill="none"/>
    <ellipse cx="62" cy="21" rx="7" ry="5" fill="#e9b7ae" ${OUT}/><ellipse cx="62" cy="39" rx="7" ry="5" fill="#e9b7ae" ${OUT}/>
    <ellipse cx="60" cy="30" rx="16" ry="11" fill="#f0c4ba" ${OUT}/>${Array.from({ length: 9 }, (_, i) => `<circle cx="${52 + (i * 5) % 18}" cy="${24 + (i * 7) % 12}" r="1.1" fill="#8a3b33" opacity="0.6"/>`).join('')}
    <circle cx="46" cy="28" r="3.4" fill="#f4f1e6"/><circle cx="45.6" cy="28" r="2" fill="#111"/>`);
}

export function speciesArt(id: SpeciesId): string {
  switch (id) {
    case 'loligo':
      return squid({ body: '#e8b8ac', spots: '#9a3b34', len: 52, fin: 'rombo' });
    case 'alloteuthis':
      return squid({ body: '#efc8bd', spots: '#a2493f', len: 42, fin: 'largo', tail: 12 });
    case 'todarodes':
      return squid({ body: '#c9756a', spots: '#6e231d', len: 50, fin: 'flecha' });
    case 'illex':
      return squid({ body: '#d48b7e', spots: '#7a2c24', len: 46, fin: 'flecha' });
    case 'sepia':
      return sepia('#b9a58a', '#5a4630');
    case 'octopus':
      return octopus('#b0766a', '#6d3a32', '#f0d7cf');
    case 'eledoneCirrhosa':
      return octopus('#d4936f', '#9a4b2c', '#f6e2d4');
    case 'eledoneMoschata':
      return octopus('#a89f8c', '#3c3528', '#eee6d6');
    case 'sepiola':
      return sepiola();
  }
}

/** Monedas de oro (montón) para el cofre abierto. */
function coinsPile(cx: number, cy: number): string {
  const c: string[] = [];
  const P = [[-16, 2], [-8, -2], [0, -5], [8, -2], [16, 2], [-12, 6], [-4, 3], [4, 3], [12, 6], [-6, -8], [6, -8], [0, -12]];
  for (const [dx, dy] of P) c.push(`<ellipse cx="${cx + dx}" cy="${cy + dy}" rx="5" ry="2.6" fill="#ffd24a" stroke="#8a5a10" stroke-width="0.9"/>`);
  return c.join('') + `<circle cx="${cx - 4}" cy="${cy - 10}" r="1.4" fill="#fff"/><circle cx="${cx + 10}" cy="${cy - 4}" r="1" fill="#fff"/>`;
}

/** Láminas de los tesoros del fondo (objetos raros y cofre; `open` = cofre abierto con el oro). */
export function relicArt(id: RelicId, open = false): string {
  switch (id) {
    case 'cofre':
      return open
        ? wrap(`<path d="M30 26 L38 4 L82 4 L90 26 Z" fill="#6b3f1c" ${OUT}/><path d="M36 22 L42 8 M60 4 V24 M84 22 L78 8" stroke="#3a3a40" stroke-width="3"/>
          ${coinsPile(60, 28)}
          <rect x="30" y="28" width="60" height="26" rx="2" fill="#7a4a22" ${OUT}/><path d="M30 36 H90 M30 45 H90" stroke="#5a3415" stroke-width="1.4"/>
          <rect x="30" y="28" width="6" height="26" fill="#3a3a40"/><rect x="84" y="28" width="6" height="26" fill="#3a3a40"/><rect x="56" y="28" width="8" height="10" rx="1.5" fill="#e0b040" stroke="#5a3a10" stroke-width="1"/>
          <circle cx="33" cy="32" r="1.2" fill="#e0b040"/><circle cx="87" cy="32" r="1.2" fill="#e0b040"/><circle cx="33" cy="50" r="1.2" fill="#e0b040"/><circle cx="87" cy="50" r="1.2" fill="#e0b040"/>`)
        : wrap(`<path d="M30 30 C30 12 90 12 90 30 Z" fill="#6b3f1c" ${OUT}/><path d="M36 30 C36 18 44 15 44 15 M60 13 V30 M84 30 C84 18 76 15 76 15" stroke="#3a3a40" stroke-width="3" fill="none"/>
          <rect x="30" y="29" width="60" height="25" rx="2" fill="#7a4a22" ${OUT}/><path d="M30 37 H90 M30 46 H90" stroke="#5a3415" stroke-width="1.4"/>
          <rect x="30" y="29" width="6" height="25" fill="#3a3a40"/><rect x="84" y="29" width="6" height="25" fill="#3a3a40"/>
          <rect x="55" y="26" width="10" height="12" rx="2" fill="#e0b040" stroke="#5a3a10" stroke-width="1"/><circle cx="60" cy="31" r="1.6" fill="#3a2508"/><rect x="59.3" y="31" width="1.4" height="4" fill="#3a2508"/>
          <circle cx="33" cy="33" r="1.2" fill="#e0b040"/><circle cx="87" cy="33" r="1.2" fill="#e0b040"/><circle cx="33" cy="50" r="1.2" fill="#e0b040"/><circle cx="87" cy="50" r="1.2" fill="#e0b040"/>
          <path d="M34 54 q-4-10 2-16" stroke="#3f7a4d" stroke-width="2.4" fill="none"/><path d="M88 54 q5-8 0-14" stroke="#5c9a3a" stroke-width="2" fill="none"/>`);
    case 'anfora':
      return wrap(`<g transform="rotate(-18 60 30)"><path d="M22 30 C22 20 34 16 50 17 L74 20 C84 21 92 26 98 30 C92 34 84 39 74 40 L50 43 C34 44 22 40 22 30 Z" fill="#c0703f" ${OUT}/>
        <path d="M98 30 L104 30" stroke="#a35a2e" stroke-width="5"/><rect x="104" y="26" width="5" height="8" rx="1.5" fill="#b3632f" ${OUT}/>
        <path d="M86 22 C90 12 98 14 98 22" stroke="#a35a2e" stroke-width="3" fill="none"/><path d="M86 38 C90 48 98 46 98 38" stroke="#a35a2e" stroke-width="3" fill="none"/>
        <path d="M22 30 L12 30" stroke="#a35a2e" stroke-width="4" stroke-linecap="round"/><path d="M36 24 H76" stroke="#e39a63" stroke-width="2" opacity="0.7"/>
        <path d="M44 34 h30" stroke="#8a4520" stroke-width="1.4" opacity="0.6"/><circle cx="40" cy="36" r="2.2" fill="#e8e0cc" stroke="#7d7462" stroke-width="0.8"/><circle cx="46" cy="38" r="1.6" fill="#e8e0cc" stroke="#7d7462" stroke-width="0.8"/><circle cx="64" cy="22" r="1.8" fill="#e8e0cc" stroke="#7d7462" stroke-width="0.8"/></g>`);
    case 'ancla':
      return wrap(`<g transform="rotate(-12 60 30)"><circle cx="60" cy="7" r="4.5" fill="none" stroke="#4a5560" stroke-width="3"/><rect x="44" y="12" width="32" height="5" rx="2" fill="#5b4632" ${OUT}/>
        <rect x="57.5" y="11" width="5" height="38" fill="#4a5560" ${OUT}/><path d="M34 36 C36 52 52 56 60 50 C68 56 84 52 86 36" stroke="#4a5560" stroke-width="5" fill="none" stroke-linecap="round"/>
        <path d="M30 34 L38 32 L36 41 Z" fill="#4a5560" ${OUT}/><path d="M90 34 L82 32 L84 41 Z" fill="#4a5560" ${OUT}/>
        <circle cx="59" cy="28" r="2" fill="#a0522d" opacity="0.7"/><circle cx="44" cy="48" r="2.4" fill="#a0522d" opacity="0.6"/><circle cx="76" cy="47" r="1.8" fill="#a0522d" opacity="0.6"/>
        <circle cx="63" cy="40" r="2" fill="#e8e0cc" stroke="#7d7462" stroke-width="0.8"/><circle cx="66" cy="43" r="1.4" fill="#e8e0cc" stroke="#7d7462" stroke-width="0.8"/></g>`);
    case 'mensaje':
      return wrap(`<g transform="rotate(-10 60 30)"><path d="M26 22 h44 c6 0 10 3 14 6 h8 v4 h-8 c-4 3-8 6-14 6 H26 c-3 0-5-2-5-5 v-6 c0-3 2-5 5-5z" fill="#3f8f5c" opacity="0.75" ${OUT}/>
        <rect x="92" y="25.5" width="8" height="9" rx="1.5" fill="#b98b55" stroke="#6d4b25" stroke-width="1"/>
        <rect x="32" y="25" width="36" height="10" rx="5" fill="#f3e3b5" stroke="#b89a5a" stroke-width="1"/><path d="M48 25 v10" stroke="#c0392b" stroke-width="2"/>
        <path d="M30 24 h34" stroke="#fff" stroke-width="2" opacity="0.6"/></g>`);
    case 'casco':
      return wrap(`<path d="M30 52 C30 44 40 40 60 40 C80 40 90 44 90 52 Z" fill="#b8862f" ${OUT}/>
        <circle cx="60" cy="27" r="20" fill="#c9973a" ${OUT}/><path d="M44 16 C50 9 66 8 74 14" stroke="#f0cf7a" stroke-width="3" fill="none" opacity="0.7"/>
        <circle cx="60" cy="29" r="9" fill="#6fb6c9" stroke="#7a5a1c" stroke-width="3"/><path d="M53 29 h14 M60 22 v14" stroke="#7a5a1c" stroke-width="1.6"/>
        <circle cx="41" cy="28" r="4.5" fill="#6fb6c9" stroke="#7a5a1c" stroke-width="2.2"/><circle cx="79" cy="28" r="4.5" fill="#6fb6c9" stroke="#7a5a1c" stroke-width="2.2"/>
        <circle cx="36" cy="47" r="1.6" fill="#7a5a1c"/><circle cx="48" cy="44" r="1.6" fill="#7a5a1c"/><circle cx="72" cy="44" r="1.6" fill="#7a5a1c"/><circle cx="84" cy="47" r="1.6" fill="#7a5a1c"/>
        <path d="M78 46 l5-4 l3 3" stroke="#c0392b" stroke-width="2" fill="none"/><circle cx="85" cy="40" r="2.4" fill="#d9483b"/>`);
    case 'brujula':
      return wrap(`<circle cx="60" cy="31" r="23" fill="#b8862f" ${OUT}/><circle cx="60" cy="31" r="18" fill="#f6ecd2" stroke="#7a5a1c" stroke-width="1.5"/>
        <rect x="56" y="4" width="8" height="6" rx="2" fill="#b8862f" ${OUT}/>
        <path d="M60 15 v4 M60 43 v4 M44 31 h4 M72 31 h4" stroke="#7a5a1c" stroke-width="1.6"/>
        <path d="M60 18 L64 31 L56 31 Z" fill="#c0392b"/><path d="M60 44 L64 31 L56 31 Z" fill="#2b5d8a"/><circle cx="60" cy="31" r="2" fill="#3a2508"/>
        <text x="60" y="25" font-size="5" font-weight="900" text-anchor="middle" fill="#7a5a1c">N</text>`);
    case 'catalejo':
      return wrap(`<g transform="rotate(-16 60 30)"><rect x="14" y="24" width="30" height="12" rx="2" fill="#6b3f1c" ${OUT}/><path d="M20 24 v12 M26 24 v12 M32 24 v12 M38 24 v12" stroke="#4a2a12" stroke-width="1.2"/>
        <rect x="44" y="25.5" width="28" height="9" rx="1.5" fill="#c9973a" ${OUT}/><rect x="72" y="27" width="24" height="6" rx="1.5" fill="#d8aa4a" ${OUT}/>
        <rect x="42" y="23.5" width="4" height="13" rx="1" fill="#e0b040"/><rect x="70" y="25" width="4" height="10" rx="1" fill="#e0b040"/>
        <ellipse cx="13" cy="30" rx="2" ry="6" fill="#6fb6c9" stroke="#7a5a1c" stroke-width="1.4"/><path d="M48 27.5 h20" stroke="#fff" stroke-width="1.4" opacity="0.5"/></g>`);
  }
}

export function trashArt(id: TrashId): string {
  switch (id) {
    case 'bota':
      return wrap(`<path d="M44 8 h18 v30 c0 4 4 6 10 7 l10 2 c4 1 6 4 6 8 v2 H40 c-2 0-3-1-3-3 V12 c0-2 3-4 7-4z" fill="#2f5d3a" ${OUT}/><path d="M38 52 H88" stroke="#1d2b20" stroke-width="3"/><path d="M44 14h18" stroke="#3f7a4d" stroke-width="2"/><path d="M50 30 q6 4 2 9" stroke="#6b8f4a" stroke-width="2" fill="none"/>`);
    case 'lata':
      return wrap(`<g transform="rotate(-14 60 30)"><rect x="40" y="18" width="40" height="24" rx="4" fill="#c8402f" ${OUT}/><rect x="40" y="18" width="4" height="24" fill="#d9d9d9"/><rect x="76" y="18" width="4" height="24" fill="#d9d9d9"/><path d="M48 26 h20" stroke="#f3e3c8" stroke-width="3"/><circle cx="62" cy="35" r="3" fill="#8a5a2b" opacity="0.6"/></g>`);
    case 'botella':
      return wrap(`<g transform="rotate(-8 60 30)"><path d="M30 22 h44 c6 0 10 3 14 6 h8 v4 h-8 c-4 3-8 6-14 6 H30 c-3 0-5-2-5-5 v-6 c0-3 2-5 5-5z" fill="#bfe3ec" opacity="0.85" ${OUT}/><rect x="96" y="26" width="6" height="8" rx="1" fill="#2f7de1"/><path d="M36 24 h30" stroke="#fff" stroke-width="2" opacity="0.7"/><path d="M40 34 q8 6 4 12" stroke="#3f7a4d" stroke-width="2" fill="none"/></g>`);
    case 'bolsa':
      return wrap(`<path d="M42 16 c6-6 10 4 8 8 c8-2 16-2 22 0 c-2-4 2-14 8-8 c4 6 2 30 -2 36 c-10 4-26 4-36 0 c-4-6-6-30 0-36z" fill="#eef2f4" opacity="0.9" ${OUT}/><path d="M50 30 q10 6 20 0" stroke="#9fb3bf" stroke-width="1.6" fill="none"/><path d="M48 40 q12 4 24 0" stroke="#9fb3bf" stroke-width="1.4" fill="none"/>`);
    case 'neumatico':
      return wrap(`<circle cx="60" cy="30" r="24" fill="#2a2a2e" ${OUT}/><circle cx="60" cy="30" r="11" fill="#0d1a22"/><circle cx="60" cy="30" r="17" fill="none" stroke="#45454b" stroke-width="2" stroke-dasharray="4 4"/><path d="M40 16 q8 -6 14 -2" stroke="#3f7a4d" stroke-width="3" fill="none"/>`);
  }
}
