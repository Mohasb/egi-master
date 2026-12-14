/**
 * Dibujos en canvas de los minijuegos, con el estilo del juego: contorno oscuro, colores planos,
 * ámbar para lo bueno y calamares carmesí.
 */

export const INK = '#05070d';
export const AMBER = '#f2b33d';
export const CRIMSON = '#c8283c';
export const FONT = "900 {s}px Nunito, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
export const font = (s: number) => FONT.replace('{s}', String(Math.round(s)));

type C = CanvasRenderingContext2D;

/** Fondo de mar nocturno (degradado + reflejos). */
export function seaNight(ctx: C, w: number, h: number, t: number, top = '#123b5c', bottom = '#06162a') {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Rayos de luz suaves.
  ctx.save();
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = '#bfe8f5';
  for (let i = 0; i < 4; i++) {
    const x = ((i * 0.31 + 0.1) * w + Math.sin(t * 0.3 + i) * 30) % (w + 100);
    ctx.beginPath();
    ctx.moveTo(x - 30, 0);
    ctx.lineTo(x + 30, 0);
    ctx.lineTo(x + 140, h);
    ctx.lineTo(x + 40, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Burbujitas que suben (deterministas a partir del tiempo). */
export function bubbles(ctx: C, w: number, h: number, t: number, n = 18, speed = 40) {
  ctx.save();
  ctx.strokeStyle = 'rgba(191,232,245,0.35)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < n; i++) {
    const s = (i * 9301 + 49297) % 233280 / 233280;
    const x = (s * w + Math.sin(t * 1.3 + i) * 8) % w;
    const y = h - (((t * speed * (0.6 + s) + i * 97) % (h + 40)) - 20);
    const r = 2 + s * 4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Calamar visto desde arriba, con la cabeza (manto) hacia `ang` (radianes, 0 = derecha).
 * `size` = largo del manto.
 */
export function squid(ctx: C, x: number, y: number, size: number, ang: number, t: number, color = CRIMSON, mood: 'ok' | 'hit' | 'happy' = 'ok') {
  const s = size;
  const lw = Math.max(1.6, s * 0.06);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Tentáculos (detrás).
  ctx.strokeStyle = INK;
  for (let i = -3; i <= 3; i++) {
    const wob = Math.sin(t * 8 + i * 1.3) * s * 0.08;
    ctx.lineWidth = lw * 2.3;
    ctx.beginPath();
    ctx.moveTo(-s * 0.35, i * s * 0.05);
    ctx.quadraticCurveTo(-s * 0.7, i * s * 0.09 + wob, -s * (0.95 + Math.abs(i) * 0.02), i * s * 0.12 - wob);
    ctx.stroke();
  }
  for (let i = -3; i <= 3; i++) {
    const wob = Math.sin(t * 8 + i * 1.3) * s * 0.08;
    ctx.strokeStyle = shade(color, 0.85);
    ctx.lineWidth = lw * 1.1;
    ctx.beginPath();
    ctx.moveTo(-s * 0.35, i * s * 0.05);
    ctx.quadraticCurveTo(-s * 0.7, i * s * 0.09 + wob, -s * (0.95 + Math.abs(i) * 0.02), i * s * 0.12 - wob);
    ctx.stroke();
  }
  // Aletas.
  const fin = Math.sin(t * 6) * s * 0.04;
  ctx.fillStyle = shade(color, 0.8);
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(s * 0.62, 0);
  ctx.quadraticCurveTo(s * 0.3, -s * 0.38 - fin, s * 0.05, -s * 0.16);
  ctx.lineTo(s * 0.05, s * 0.16);
  ctx.quadraticCurveTo(s * 0.3, s * 0.38 + fin, s * 0.62, 0);
  ctx.fill();
  ctx.stroke();
  // Manto.
  ctx.beginPath();
  ctx.moveTo(s * 0.72, 0);
  ctx.bezierCurveTo(s * 0.55, -s * 0.2, -s * 0.2, -s * 0.22, -s * 0.36, -s * 0.15);
  ctx.quadraticCurveTo(-s * 0.46, 0, -s * 0.36, s * 0.15);
  ctx.bezierCurveTo(-s * 0.2, s * 0.22, s * 0.55, s * 0.2, s * 0.72, 0);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.stroke();
  // Manchitas (cromatóforos).
  ctx.fillStyle = shade(color, 0.7);
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.arc(s * (0.45 - i * 0.12), ((i % 3) - 1) * s * 0.07, s * 0.025, 0, Math.PI * 2);
    ctx.fill();
  }
  // Brillo.
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = lw * 0.9;
  ctx.beginPath();
  ctx.moveTo(s * 0.5, -s * 0.08);
  ctx.quadraticCurveTo(s * 0.2, -s * 0.15, -s * 0.1, -s * 0.13);
  ctx.stroke();
  // Ojos.
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#fff6dc';
    ctx.strokeStyle = INK;
    ctx.lineWidth = lw * 0.8;
    ctx.beginPath();
    ctx.arc(-s * 0.3, side * s * 0.14, s * 0.075, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    if (mood === 'hit') {
      ctx.lineWidth = lw * 0.7;
      ctx.beginPath();
      ctx.moveTo(-s * 0.34, side * s * 0.14 - s * 0.04);
      ctx.lineTo(-s * 0.26, side * s * 0.14 + s * 0.04);
      ctx.moveTo(-s * 0.26, side * s * 0.14 - s * 0.04);
      ctx.lineTo(-s * 0.34, side * s * 0.14 + s * 0.04);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(-s * 0.31, side * s * 0.14, s * 0.035, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Aclara (>1) u oscurece (<1) un color #rrggbb. */
export function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k > 1 ? v + (255 - v) * (k - 1) : v * k)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** Roca del fondo (polígono irregular con su semilla). */
export function rock(ctx: C, x: number, y: number, r: number, seed: number) {
  const n = 8;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + seed;
    const k = 0.82 + (((Math.sin(seed * 97 + i * 12.9898) * 43758.5453) % 1) + 1) % 1 * 0.26;
    const px = Math.cos(a) * r * k;
    const py = Math.sin(a) * r * k;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const g = ctx.createLinearGradient(-r, -r, r, r);
  g.addColorStop(0, '#8a9099');
  g.addColorStop(1, '#4a4f58');
  ctx.fillStyle = g;
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, r * 0.09);
  ctx.lineJoin = 'round';
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = Math.max(1.5, r * 0.07);
  ctx.beginPath();
  ctx.arc(-r * 0.15, -r * 0.15, r * 0.5, Math.PI * 1.05, Math.PI * 1.55);
  ctx.stroke();
  ctx.fillStyle = 'rgba(63,163,90,0.55)';
  ctx.beginPath();
  ctx.arc(r * 0.3, r * 0.25, r * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Alguero: mancha de algas. Se dibuja en un sistema local en el que x va a lo ancho del carril
 * y las algas se mecen hacia -y (contra la corriente).
 */
export function weed(ctx: C, x0: number, x1: number, y: number, depth: number, t: number, seed: number) {
  ctx.save();
  ctx.lineCap = 'round';
  // Base.
  ctx.fillStyle = '#1d4a2c';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse((x0 + x1) / 2, y, (x1 - x0) / 2, depth / 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  const n = Math.max(3, Math.round((x1 - x0) / 11));
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const fx = x0 + ((i + 0.5) / n) * (x1 - x0);
      const len = depth * (0.9 + ((i * 7 + seed * 13) % 5) * 0.12);
      const sway = Math.sin(t * 2.4 + i * 0.9 + seed * 6) * len * 0.35;
      ctx.strokeStyle = pass === 0 ? INK : i % 2 ? '#3fa35a' : '#58c06f';
      ctx.lineWidth = pass === 0 ? 7 : 3.8;
      ctx.beginPath();
      ctx.moveTo(fx, y + depth * 0.25);
      ctx.quadraticCurveTo(fx + sway, y - len * 0.5, fx - sway * 0.5, y - len);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Gamba (premio). */
export function shrimp(ctx: C, x: number, y: number, s: number, t: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(t * 4) * 0.2);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 1.6);
  glow.addColorStop(0, 'rgba(255,224,138,0.45)');
  glow.addColorStop(1, 'rgba(255,224,138,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, s * 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, s * 0.14);
  ctx.fillStyle = '#ff9a6a';
  ctx.beginPath();
  ctx.arc(0, 0, s * 0.7, Math.PI * 0.85, Math.PI * 2.2);
  ctx.arc(0, 0, s * 0.28, Math.PI * 2.2, Math.PI * 0.85, true);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Cola.
  ctx.beginPath();
  ctx.moveTo(-s * 0.62, s * 0.25);
  ctx.lineTo(-s * 0.95, s * 0.55);
  ctx.lineTo(-s * 0.45, s * 0.6);
  ctx.closePath();
  ctx.fillStyle = '#ff7f50';
  ctx.fill();
  ctx.stroke();
  // Antenas y ojo.
  ctx.lineWidth = Math.max(1, s * 0.07);
  ctx.beginPath();
  ctx.moveTo(s * 0.62, s * 0.1);
  ctx.quadraticCurveTo(s * 1.1, -s * 0.3, s * 1.2, s * 0.4);
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(s * 0.45, -s * 0.15, s * 0.09, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Nube de tinta (borde ondulado). */
export function inkCloud(ctx: C, x: number, y: number, r: number, t: number, seed: number) {
  ctx.save();
  ctx.translate(x, y);
  const n = 9;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + Math.sin(t * 5 + i * 2.1 + seed * 10) * 0.08 + Math.sin(i * 3.7 + seed * 20) * 0.1;
    const px = Math.cos(a) * r * k;
    const py = Math.sin(a) * r * k;
    if (i === 0) ctx.moveTo(px, py);
    else {
      const am = ((i - 0.5) / n) * Math.PI * 2;
      ctx.quadraticCurveTo(Math.cos(am) * r * 1.25, Math.sin(am) * r * 1.25, px, py);
    }
  }
  ctx.closePath();
  ctx.fillStyle = '#0b0f18';
  ctx.strokeStyle = 'rgba(85,96,110,0.9)';
  ctx.lineWidth = Math.max(1.5, r * 0.07);
  ctx.fill();
  ctx.stroke();
  // Brillos.
  ctx.fillStyle = 'rgba(120,140,170,0.35)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.3, -r * 0.35, r * 0.25, r * 0.12, -0.5, 0, Math.PI * 2);
  ctx.fill();
  // Gotitas detrás (estela hacia arriba).
  ctx.fillStyle = '#0b0f18';
  for (let i = 1; i <= 3; i++) {
    ctx.beginPath();
    ctx.arc(Math.sin(seed * 9 + i) * r * 0.4, -r - i * r * 0.35, r * (0.22 - i * 0.05), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Pescador visto de frente (busto), para «Esquiva el tintazo». */
export function angler(ctx: C, x: number, y: number, s: number, inked: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const lw = Math.max(2, s * 0.06);
  ctx.strokeStyle = INK;
  ctx.lineWidth = lw;
  // Cuerpo con chaleco.
  ctx.fillStyle = '#2c6fbb';
  ctx.beginPath();
  ctx.moveTo(-s * 0.62, s * 0.62);
  ctx.quadraticCurveTo(-s * 0.6, s * 0.1, 0, s * 0.08);
  ctx.quadraticCurveTo(s * 0.6, s * 0.1, s * 0.62, s * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.moveTo(-s * 0.34, s * 0.62);
  ctx.lineTo(-s * 0.3, s * 0.14);
  ctx.lineTo(s * 0.3, s * 0.14);
  ctx.lineTo(s * 0.34, s * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, s * 0.14);
  ctx.lineTo(0, s * 0.62);
  ctx.stroke();
  // Cara.
  ctx.fillStyle = '#e7b58f';
  ctx.beginPath();
  ctx.arc(0, -s * 0.18, s * 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Gorra.
  ctx.fillStyle = '#d8573f';
  ctx.beginPath();
  ctx.moveTo(-s * 0.31, -s * 0.22);
  ctx.quadraticCurveTo(-s * 0.3, -s * 0.52, 0, -s * 0.53);
  ctx.quadraticCurveTo(s * 0.3, -s * 0.52, s * 0.31, -s * 0.22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-s * 0.32, -s * 0.24);
  ctx.quadraticCurveTo(0, -s * 0.12, s * 0.42, -s * 0.24);
  ctx.stroke();
  // Ojos y boca.
  ctx.fillStyle = INK;
  for (const sd of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(sd * s * 0.1, -s * 0.12, s * 0.035, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineWidth = lw * 0.8;
  ctx.beginPath();
  if (inked > 0) ctx.arc(0, -s * 0.0, s * 0.06, 0, Math.PI * 2);
  else ctx.arc(0, -s * 0.06, s * 0.08, 0.2, Math.PI - 0.2);
  ctx.stroke();
  // Manchas de tinta.
  if (inked > 0) {
    ctx.globalAlpha = Math.min(1, inked);
    ctx.fillStyle = '#0b0f18';
    ctx.beginPath();
    ctx.arc(-s * 0.12, -s * 0.2, s * 0.16, 0, Math.PI * 2);
    ctx.arc(s * 0.14, -s * 0.05, s * 0.12, 0, Math.PI * 2);
    ctx.arc(s * 0.05, s * 0.3, s * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Texto con contorno oscuro (rótulos flotantes). */
export function label(ctx: C, txt: string, x: number, y: number, size: number, fill = '#fff', alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = font(size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(3, size * 0.2);
  ctx.strokeText(txt, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(txt, x, y);
  ctx.restore();
}

/** Basura flotante y calamar (para «Limpia el puerto»). */
export function trash(ctx: C, kind: string, x: number, y: number, s: number, t: number, seed: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(t * 1.6 + seed * 9) * 0.25 + seed * 2);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, s * 0.08);
  if (kind === 'bottle') {
    ctx.fillStyle = 'rgba(127,200,169,0.95)';
    ctx.beginPath();
    ctx.roundRect(-s * 0.22, -s * 0.35, s * 0.44, s * 0.8, s * 0.12);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(-s * 0.1, -s * 0.58, s * 0.2, s * 0.25, s * 0.04);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e86a5a';
    ctx.fillRect(-s * 0.2, -s * 0.05, s * 0.4, s * 0.18);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.moveTo(-s * 0.1, -s * 0.28);
    ctx.lineTo(-s * 0.1, -s * 0.12);
    ctx.stroke();
  } else if (kind === 'can') {
    ctx.fillStyle = '#d4d8dc';
    ctx.beginPath();
    ctx.roundRect(-s * 0.26, -s * 0.36, s * 0.52, s * 0.72, s * 0.08);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2c6fbb';
    ctx.fillRect(-s * 0.24, -s * 0.12, s * 0.48, s * 0.24);
    ctx.beginPath();
    ctx.moveTo(-s * 0.26, -s * 0.24);
    ctx.lineTo(s * 0.26, -s * 0.24);
    ctx.stroke();
  } else if (kind === 'bag') {
    // Bolsa de plástico: asas arriba y cuerpo arrugado.
    ctx.fillStyle = 'rgba(232,238,242,0.9)';
    ctx.beginPath();
    ctx.ellipse(-s * 0.17, -s * 0.3, s * 0.1, s * 0.15, 0, 0, Math.PI * 2);
    ctx.moveTo(s * 0.27, -s * 0.3);
    ctx.ellipse(s * 0.17, -s * 0.3, s * 0.1, s * 0.15, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.32, -s * 0.18);
    ctx.lineTo(s * 0.32, -s * 0.18);
    ctx.quadraticCurveTo(s * 0.46, s * 0.15, s * 0.36, s * 0.42);
    ctx.quadraticCurveTo(0, s * 0.5, -s * 0.36, s * 0.42);
    ctx.quadraticCurveTo(-s * 0.46, s * 0.15, -s * 0.32, -s * 0.18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(5,7,13,0.35)';
    ctx.lineWidth = Math.max(1.2, s * 0.04);
    ctx.beginPath();
    ctx.moveTo(-s * 0.15, -s * 0.05);
    ctx.lineTo(-s * 0.05, s * 0.3);
    ctx.moveTo(s * 0.14, 0);
    ctx.lineTo(s * 0.2, s * 0.25);
    ctx.stroke();
    ctx.fillStyle = '#e86a5a';
    ctx.fillRect(-s * 0.12, s * 0.05, s * 0.24, s * 0.12);
  } else if (kind === 'net') {
    ctx.fillStyle = 'rgba(242,179,61,0.25)';
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.5, s * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = Math.max(1.2, s * 0.04);
    for (let i = -4; i <= 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * s * 0.13 - s * 0.5, -s * 0.5);
      ctx.lineTo(i * s * 0.13 + s * 0.5, s * 0.5);
      ctx.moveTo(i * s * 0.13 + s * 0.5, -s * 0.5);
      ctx.lineTo(i * s * 0.13 - s * 0.5, s * 0.5);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = '#e8eef2';
    ctx.beginPath();
    ctx.arc(s * 0.42, -s * 0.18, s * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** Ondas en la superficie del agua (vista cenital del puerto). */
export function ripples(ctx: C, w: number, h: number, t: number) {
  ctx.save();
  ctx.strokeStyle = 'rgba(191,232,245,0.13)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const s = ((i * 7919) % 1000) / 1000;
    const x = ((s * 1.7 + t * 0.012 * (1 + s)) % 1) * (w + 80) - 40;
    const y = ((i * 0.618) % 1) * h;
    const L = 18 + s * 30;
    ctx.beginPath();
    ctx.moveTo(x - L, y);
    ctx.quadraticCurveTo(x, y - 5 - Math.sin(t * 2 + i) * 3, x + L, y);
    ctx.stroke();
  }
  ctx.restore();
}

/** Corazón de vida (para el marcador). */
export const HEART_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-8-4.9-8-10.6C4 7.1 6 5 8.5 5c1.6 0 2.8.8 3.5 2 .7-1.2 1.9-2 3.5-2C18 5 20 7.1 20 9.9c0 5.7-8 10.6-8 10.6z" fill="#e86a5a" stroke="#05070d" stroke-width="2.2" stroke-linejoin="round"/><path d="M8 8.5c-1 .3-1.6 1.1-1.7 2.1" stroke="rgba(255,255,255,0.6)" stroke-width="1.6" stroke-linecap="round" fill="none"/></svg>`;
