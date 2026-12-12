/** Ilustraciones de las tarjetas del menú principal (sin emojis, al estilo del juego). */

/** Pescador en las rocas al atardecer, con la caña y el starlite. */
export const SHORE_ART = `<svg viewBox="0 0 120 80" aria-hidden="true">
  <defs>
    <linearGradient id="haSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3d6b"/><stop offset="0.7" stop-color="#e88a5a"/><stop offset="1" stop-color="#ffc58a"/></linearGradient>
    <linearGradient id="haSea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b6f86"/><stop offset="1" stop-color="#0d3346"/></linearGradient>
  </defs>
  <rect width="120" height="46" fill="url(#haSky)"/>
  <circle cx="92" cy="40" r="9" fill="#ffd9a0"/>
  <rect y="44" width="120" height="36" fill="url(#haSea)"/>
  <path d="M0 80 L0 58 Q10 50 22 54 Q34 50 40 60 L44 80 Z" fill="#4a423a"/>
  <path d="M8 58 Q16 52 28 55" stroke="#6b6156" stroke-width="2" fill="none"/>
  <g fill="#1d2329"><circle cx="24" cy="38" r="3.2"/><path d="M20 42 h8 l2 12 h-12 z"/><path d="M28 44 l9 -3 l1 2 l-9 4 z"/></g>
  <path d="M36 42 L78 16" stroke="#222" stroke-width="1.2"/>
  <path d="M78 16 Q86 34 88 52" stroke="#e8f4e8" stroke-width="0.6" fill="none"/>
  <circle cx="87" cy="46" r="1.6" fill="#7dffb0"/><circle cx="87" cy="46" r="4.5" fill="#7dffb0" opacity="0.3"/>
</svg>`;

/** Barca de noche con su luz, la línea entrando en el agua y un calamar abajo. */
export const BOAT_ART = `<svg viewBox="0 0 120 80" aria-hidden="true">
  <defs>
    <linearGradient id="hbSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1630"/><stop offset="1" stop-color="#2e2a4e"/></linearGradient>
    <linearGradient id="hbSea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#12405a"/><stop offset="1" stop-color="#04131f"/></linearGradient>
    <radialGradient id="hbLamp"><stop offset="0" stop-color="#fff3c4" stop-opacity="0.95"/><stop offset="0.3" stop-color="#ffd27a" stop-opacity="0.45"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="120" height="40" fill="url(#hbSky)"/>
  <circle cx="98" cy="14" r="5" fill="#f4efe0"/>
  <rect y="38" width="120" height="42" fill="url(#hbSea)"/>
  <path d="M30 36 L100 36 L94 46 L38 46 Z" fill="#e9e4d8"/>
  <path d="M38 46 L94 46 L97 42 L35 42 Z" fill="#2c6aa0"/>
  <rect x="72" y="24" width="16" height="12" rx="1" fill="#f2efe6"/>
  <path d="M64 36 V14" stroke="#333" stroke-width="1.2"/>
  <circle cx="64" cy="14" r="16" fill="url(#hbLamp)"/><circle cx="64" cy="14" r="1.8" fill="#fff6d2"/>
  <g fill="#1d2329"><circle cx="48" cy="24" r="2.8"/><path d="M44 28 h8 l1.6 8 h-11 z"/></g>
  <path d="M52 29 L22 12" stroke="#222" stroke-width="1"/>
  <path d="M22 12 L28 66" stroke="#cfe8d8" stroke-width="0.5"/>
  <circle cx="27.4" cy="60" r="1.4" fill="#7dffb0"/>
  <g transform="translate(40 70) rotate(-25)"><path d="M0 0 C4 -2.6 11 -2.6 14 0 C11 2.6 4 2.6 0 0 Z" fill="#e7a6b7"/><path d="M0 0 l-6 -2 M0 0 l-7 0.6 M0 0 l-5.4 2.4" stroke="#e7a6b7" stroke-width="0.8"/></g>
</svg>`;
