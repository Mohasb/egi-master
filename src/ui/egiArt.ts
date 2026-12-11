import type { Base, Cloth } from '../data/tackle';

/** Colores de tela y de fondo reflectante de las jibioneras. */
export const CLOTH_HEX: Record<Cloth, string> = {
  naranja: '#ff7a1f', rosa: '#ff6fa8', oliva: '#7d8b3a', marron: '#8a5a2b', rojo: '#d92b2b', azul: '#2f7de1', morado: '#8a3fc9', blanco: '#f1efe8', verde: '#3fae5a',
};
export const BASE_HEX: Record<Base, string> = {
  dorado: '#ffd24a', plata: '#dfe6ee', rojo: '#ff3b3b', arcoiris: '#9ef0ff', marmol: '#e8d9ff', keimura: '#b6a6ff', fosforescente: '#c8ff9e',
};

/**
 * Perfil de una jibionera (egi) de lado, cabeza a la izquierda, en una caja de 104×36.
 * Mismos trazos para el SVG del menú y para el canvas del visor.
 */
const P = {
  body: 'M8 18 C10 10 22 7.5 34 8 L80 10 C88 11 92 14 93 18 C92 22 88 25 80 26 L34 28 C22 28.5 10 26 8 18 Z',
  back: 'M28 8.6 L80 10.4 C87 11.3 91 13.6 92.4 16.4 L30 13.6 C26 12.6 25 10 28 8.6 Z',
  belly: 'M24 20.5 L84 21.2 C88 21.6 90 22.4 91 23 C88 24.6 85 25.6 80 26 L34 27.6 C28 27.2 25 24.5 24 20.5 Z',
  nose: 'M1 16.6 L9 15 L9 21 L1 19.4 Z',
  sinker: 'M9 22 C12 30.5 25 32 32 27.5 L29.5 23.5 C22 25 15 24.5 9 22 Z',
  fin1: 'M31 22.5 C36 30 43 34.5 51 34 C46 30 41 26 37 22.5 Z',
  fin2: 'M36 22.5 C42 29 48 32 55 31.5 C51 28 46 25 42 22.5 Z',
  stripes: 'M40 11 L36 25 M50 11.5 L46 25.5 M60 12 L56 25.6 M70 12.4 L66 25.4',
};

/** Pinchos de la corona (dos filas) como segmentos [x1,y1,x2,y2]. */
const PINS: number[][] = [];
for (let i = -3; i <= 3; i++) {
  PINS.push([94, 18 + i * 1.4, 102, 18 + i * 3.4]);
  PINS.push([94, 18 + i * 1.2 + 0.6, 99, 18 + i * 2.2 + 0.6]);
}

const shade = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(Math.min(255, Math.max(0, v * k))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
};

/** Dibujo SVG de la jibionera para menús y tarjetas. */
export function egiSvg(cloth: Cloth, base: Base, cls = 'egi-art'): string {
  const c = CLOTH_HEX[cloth];
  const b = BASE_HEX[base];
  const id = `g${cloth}${base}`;
  return `<svg class="${cls}" viewBox="0 0 104 36" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${b}"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.9"/><stop offset="1" stop-color="${b}"/>
    </linearGradient></defs>
    <g stroke="#cfd3d8" stroke-width="0.8" stroke-linecap="round">${PINS.map(([a, bb, cc, d]) => `<line x1="${a}" y1="${bb}" x2="${cc}" y2="${d}"/>`).join('')}</g>
    <rect x="91.5" y="15" width="3.6" height="6" rx="1" fill="#9aa0a8"/>
    <path d="${P.fin2}" fill="${shade(c, 0.75)}"/>
    <path d="${P.body}" fill="${c}"/>
    <path d="${P.belly}" fill="url(#${id})" opacity="0.95"/>
    <path d="${P.stripes}" stroke="${shade(c, 0.7)}" stroke-width="1.4" opacity="0.55"/>
    <path d="${P.back}" fill="${shade(c, 0.55)}" opacity="0.75"/>
    <path d="${P.fin1}" fill="${shade(c, 0.85)}"/>
    <path d="${P.sinker}" fill="#6b7078"/>
    <path d="${P.nose}" fill="#8b9098"/>
    <circle cx="17" cy="15.2" r="4" fill="#f5f5f0"/><circle cx="17" cy="15.2" r="2.7" fill="#111"/><circle cx="16" cy="14.2" r="0.9" fill="#fff"/>
  </svg>`;
}

let cache: Record<keyof typeof P, Path2D> | null = null;

/** Dibuja la jibionera en un canvas: centrada en (0,0), cabeza hacia -x, largo `len` px. */
export function drawEgi(ctx: CanvasRenderingContext2D, len: number, cloth: Cloth, base: Base) {
  if (!cache) cache = Object.fromEntries(Object.entries(P).map(([k, d]) => [k, new Path2D(d)])) as Record<keyof typeof P, Path2D>;
  const c = CLOTH_HEX[cloth];
  const k = len / 100;
  ctx.save();
  ctx.scale(k, k);
  ctx.translate(-52, -18);
  ctx.strokeStyle = '#d5d9de';
  ctx.lineWidth = Math.max(0.8, 1 / k);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const [a, b, cc, d] of PINS) {
    ctx.moveTo(a, b);
    ctx.lineTo(cc, d);
  }
  ctx.stroke();
  ctx.fillStyle = shade(c, 0.75);
  ctx.fill(cache.fin2);
  ctx.fillStyle = c;
  ctx.fill(cache.body);
  ctx.fillStyle = BASE_HEX[base];
  ctx.fill(cache.belly);
  ctx.globalAlpha = 0.75;
  ctx.fillStyle = shade(c, 0.55);
  ctx.fill(cache.back);
  ctx.globalAlpha = 1;
  ctx.fillStyle = shade(c, 0.85);
  ctx.fill(cache.fin1);
  ctx.fillStyle = '#6b7078';
  ctx.fill(cache.sinker);
  ctx.fillStyle = '#f5f5f0';
  ctx.beginPath();
  ctx.arc(17, 15.2, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111';
  ctx.beginPath();
  ctx.arc(17, 15.2, 2.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
