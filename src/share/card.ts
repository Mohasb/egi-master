/**
 * Dibuja la tarjeta para compartir (1080×1350, vertical, como un post) en un canvas 2D:
 * logo, lámina, nombre, cifra grande, datos, frase del Capitán y la dirección del juego.
 * Todo con dibujos propios (SVG del juego) y sin emojis, para que se vea igual en todas partes.
 */
import { CAPTAIN } from '../ui/icons';
import { tx } from '../i18n';
import { GAME_URL } from './text';

export type CardTheme = 'sea' | 'gold' | 'kraken';

/** Lo que sale en la tarjeta (API pública: la usan torneos, tripulación, logros...). */
export interface CardSpec {
  /** Paleta: mar (normal), oro (récord, logro, pieza gorda) o kraken (leyenda). */
  theme?: CardTheme;
  /** Banda arriba en grande: «DOBLETE», «LOGRO», «TORNEO»... */
  ribbon?: string;
  /** Dibujo SVG (cadena con <svg ...>) para el centro. */
  art?: string;
  /** Proporción ancho/alto del dibujo (por defecto la del viewBox). */
  artAspect?: number;
  /** Rayos de luz detrás del dibujo. */
  rays?: boolean;
  /** Sello girado sobre el dibujo: «Monstruo marino». */
  stamp?: string;
  /** Línea pequeña sobre el título. */
  kicker?: string;
  title: string;
  /** Debajo del título (nombre científico, descripción corta). */
  subtitle?: string;
  /** Cifra grande: «1,24 kg», «ABC123»... */
  big?: string;
  /** Hasta 6 datos en dos columnas. */
  stats?: { label: string; value: string }[];
  /** Frase del Capitán Tintanegra. */
  quote?: string;
  /** Llamada al pie: «¿Me superas? Juega gratis». */
  cta?: string;
  /** Enlace que se muestra al pie (por defecto, el del juego). */
  url?: string;
}

export const CARD_W = 1080;
export const CARD_H = 1350;
const FONT = "Nunito, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const f = (w: number, px: number, italic = false) => `${italic ? 'italic ' : ''}${w} ${px}px ${FONT}`;

const THEMES: Record<CardTheme, { top: string; mid: string; bot: string; accent: string; glow: string; ribbon: string; ribbonInk: string }> = {
  sea: { top: '#061520', mid: '#0f3a56', bot: '#071722', accent: '#f4c95d', glow: 'rgba(120,200,255,0.28)', ribbon: '#1f6f99', ribbonInk: '#ffffff' },
  gold: { top: '#160f05', mid: '#4a3410', bot: '#0b1a26', accent: '#ffd970', glow: 'rgba(255,205,90,0.38)', ribbon: '#e2a92b', ribbonInk: '#2b1a04' },
  kraken: { top: '#10041a', mid: '#4a0f3a', bot: '#0b1a26', accent: '#ff9db8', glow: 'rgba(255,90,150,0.35)', ribbon: '#b0174f', ribbonInk: '#ffffff' },
};

/** Carga un SVG (cadena) como imagen con el tamaño pedido. */
export function svgImage(svg: string, w: number, h: number): Promise<HTMLImageElement> {
  let s = svg.trim().replace(/^<svg\b([^>]*)>/, (_m, attrs: string) => {
    const a = attrs.replace(/\s(width|height|class|aria-hidden)="[^"]*"/g, '');
    return `<svg${a.includes('xmlns=') ? '' : ' xmlns="http://www.w3.org/2000/svg"'}${a} width="${Math.round(w)}" height="${Math.round(h)}">`;
  });
  s = s.replace(/currentColor/g, '#f4e9d0');
  return loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s));
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('img'));
    im.src = src;
  });
}

let logoP: Promise<HTMLImageElement | null> | null = null;
/** Logo del juego (public/brand/logo.svg, relativo a la página para que valga en /egi-master/). */
function logo(): Promise<HTMLImageElement | null> {
  logoP ??= loadImg(new URL('brand/logo.svg', document.baseURI).href).catch(() => null);
  return logoP;
}

/** Proporción del viewBox de un SVG. */
export function svgAspect(svg: string): number {
  const m = /viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(svg);
  return m ? Number(m[1]) / Number(m[2]) || 1 : 1;
}

function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** Ajusta el tamaño de letra para que quepa en maxW (entre min y px). */
function fitFont(c: CanvasRenderingContext2D, text: string, weight: number, px: number, maxW: number, min = 18, italic = false): number {
  let s = px;
  c.font = f(weight, s, italic);
  while (s > min && c.measureText(text).width > maxW) {
    s -= 2;
    c.font = f(weight, s, italic);
  }
  return s;
}

/** Recorta con «...» si no cabe. */
function ellipsis(c: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (c.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && c.measureText(t + '...').width > maxW) t = t.slice(0, -1);
  return t.trimEnd() + '...';
}

/** Parte en líneas (máx. n; la última con «...»). */
function wrap(c: CanvasRenderingContext2D, text: string, maxW: number, n: number): string[] {
  const words = text.split(/\s+/);
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (c.measureText(t).width <= maxW || !cur) cur = t;
    else {
      out.push(cur);
      cur = w;
    }
  }
  if (cur) out.push(cur);
  if (out.length > n) {
    const keep = out.slice(0, n);
    keep[n - 1] = ellipsis(c, out.slice(n - 1).join(' '), maxW);
    return keep;
  }
  return out;
}

/** Número pseudoaleatorio fijo (las burbujas salen siempre igual). */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Pinta la tarjeta y devuelve el canvas. */
export async function drawCard(spec: CardSpec): Promise<HTMLCanvasElement> {
  const W = CARD_W, H = CARD_H;
  const th = THEMES[spec.theme ?? 'sea'];
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  const aspect = spec.artAspect ?? (spec.art ? svgAspect(spec.art) : 2);
  // Hueco del dibujo.
  // Hueco del dibujo: entre el logo y los textos (se calcula de abajo arriba, ver más abajo).
  const footY = H - 110;
  const nStats = Math.ceil(Math.min(6, spec.stats?.length ?? 0) / 2);
  const textTop = footY - (spec.quote ? 112 : 0) - (nStats ? 14 + nStats * 68 + 16 + 30 : 10) - (spec.big ? 112 : 0) - (spec.subtitle ? 48 : 0) - 74 - (spec.kicker ? 34 : -14);
  const artTop = 250;
  const artBox = { x: 70, y: artTop, w: W - 140, h: Math.max(160, textTop - 20 - artTop) };
  let aw = artBox.w, ah = aw / aspect;
  if (ah > artBox.h) {
    ah = artBox.h;
    aw = ah * aspect;
  }
  const [lg, art, cap] = await Promise.all([
    logo(),
    spec.art ? svgImage(spec.art, aw * 1.5, ah * 1.5).catch(() => null) : Promise.resolve(null),
    svgImage(CAPTAIN, 160, 160).catch(() => null),
  ]);

  // Fondo: degradado de mar, rayos desde arriba y burbujas.
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, th.top);
  g.addColorStop(0.45, th.mid);
  g.addColorStop(1, th.bot);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 6; i++) {
    const x = 80 + i * 190;
    const lgR = c.createLinearGradient(0, 0, 0, H * 0.8);
    lgR.addColorStop(0, 'rgba(255,255,255,0.07)');
    lgR.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = lgR;
    c.beginPath();
    c.moveTo(x - 40, 0);
    c.lineTo(x + 40, 0);
    c.lineTo(x + 160 - i * 30, H * 0.8);
    c.lineTo(x + 20 - i * 30, H * 0.8);
    c.closePath();
    c.fill();
  }
  c.restore();
  const r = rng(spec.title.length * 97 + (spec.big?.length ?? 0) * 13);
  c.strokeStyle = 'rgba(200,235,255,0.18)';
  c.lineWidth = 2;
  for (let i = 0; i < 26; i++) {
    c.beginPath();
    c.arc(r() * W, 220 + r() * (H - 420), 3 + r() * 12, 0, Math.PI * 2);
    c.stroke();
  }
  // Marco.
  c.strokeStyle = th.accent;
  c.globalAlpha = 0.55;
  c.lineWidth = 4;
  rr(c, 18, 18, W - 36, H - 36, 36);
  c.stroke();
  c.globalAlpha = 1;

  // Logo arriba.
  if (lg) {
    const lw = 280, lh = (lw * (lg.naturalHeight || 824)) / (lg.naturalWidth || 1032);
    c.drawImage(lg, (W - lw) / 2, 22, lw, lh);
  } else {
    c.fillStyle = '#fff';
    c.font = f(900, 80);
    c.textAlign = 'center';
    c.fillText('Egi Master', W / 2, 140);
  }

  // Banda (DOBLETE, LOGRO...).
  if (spec.ribbon) {
    c.font = f(900, 44);
    const tw = Math.min(W - 200, c.measureText(spec.ribbon.toUpperCase()).width + 90);
    c.save();
    c.translate(W - 70 - tw / 2, artTop + 52);
    c.rotate(-0.05);
    c.fillStyle = th.ribbon;
    c.shadowColor = 'rgba(0,0,0,.45)';
    c.shadowBlur = 18;
    rr(c, -tw / 2, -38, tw, 76, 14);
    c.fill();
    c.shadowBlur = 0;
    c.fillStyle = th.ribbonInk;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(ellipsis(c, spec.ribbon.toUpperCase(), tw - 40), 0, 3);
    c.restore();
  }

  // Dibujo con resplandor (y rayos si es pieza gorda).
  const cx = W / 2, cy = artBox.y + artBox.h / 2;
  const rg = c.createRadialGradient(cx, cy, 20, cx, cy, artBox.w * 0.55);
  rg.addColorStop(0, th.glow);
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = rg;
  c.fillRect(0, artBox.y - 80, W, artBox.h + 160);
  if (spec.rays) {
    c.save();
    c.translate(cx, cy);
    c.fillStyle = th.accent;
    c.globalAlpha = 0.13;
    for (let i = 0; i < 16; i++) {
      c.rotate((Math.PI * 2) / 16);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(-40, -560);
      c.lineTo(40, -560);
      c.closePath();
      c.fill();
    }
    c.restore();
  }
  if (art) {
    c.save();
    c.shadowColor = 'rgba(0,0,0,.5)';
    c.shadowBlur = 30;
    c.shadowOffsetY = 14;
    c.drawImage(art, cx - aw / 2, cy - ah / 2, aw, ah);
    c.restore();
  }

  // Sello girado con la clase («Monstruo marino»).
  if (spec.stamp) {
    c.save();
    c.translate(W - 250, artBox.y + artBox.h - 62);
    c.rotate(-0.16);
    const sz = fitFont(c, spec.stamp.toUpperCase(), 900, 40, 380, 24);
    const sw = c.measureText(spec.stamp.toUpperCase()).width + 56;
    c.strokeStyle = '#ff5a4e';
    c.fillStyle = 'rgba(40,6,6,0.55)';
    c.lineWidth = 6;
    rr(c, -sw / 2, -sz * 0.95, sw, sz * 1.9, 14);
    c.fill();
    c.stroke();
    c.lineWidth = 2;
    rr(c, -sw / 2 + 9, -sz * 0.95 + 9, sw - 18, sz * 1.9 - 18, 8);
    c.stroke();
    c.fillStyle = '#ff7a6e';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(spec.stamp.toUpperCase(), 0, 3);
    c.restore();
  }

  // Textos, de abajo arriba: pie, frase, datos, cifra, subtítulo, título y antetítulo.
  const stats = (spec.stats ?? []).slice(0, 6);
  const rowH = 68;
  const rows = Math.ceil(stats.length / 2);
  const statsH = rows ? rows * rowH + 16 : 0;
  const qTop = spec.quote ? footY - 112 : footY;
  const statsTop = qTop - (statsH ? 14 + statsH : 0);
  let yb = statsTop - (statsH ? 30 : 10);
  const bigY = spec.big ? yb : 0;
  if (spec.big) yb -= 112;
  const subY = spec.subtitle ? yb : 0;
  if (spec.subtitle) yb -= 48;
  const titleY = yb;
  yb -= 74;
  const kickY = spec.kicker ? yb : 0;

  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  if (spec.kicker) {
    c.fillStyle = th.accent;
    fitFont(c, spec.kicker.toUpperCase(), 800, 30, W - 160);
    c.fillText(spec.kicker.toUpperCase(), cx, kickY);
  }
  c.fillStyle = '#ffffff';
  c.shadowColor = 'rgba(0,0,0,.5)';
  c.shadowBlur = 12;
  fitFont(c, spec.title, 900, 76, W - 140, 40);
  c.fillText(ellipsis(c, spec.title, W - 140), cx, titleY);
  c.shadowBlur = 0;
  if (spec.subtitle) {
    c.fillStyle = '#a9c4d4';
    fitFont(c, spec.subtitle, 600, 32, W - 160, 22, true);
    c.fillText(ellipsis(c, spec.subtitle, W - 160), cx, subY);
  }
  if (spec.big) {
    c.fillStyle = th.accent;
    c.shadowColor = 'rgba(0,0,0,.55)';
    c.shadowBlur = 20;
    c.shadowOffsetY = 6;
    fitFont(c, spec.big, 900, 120, W - 160, 50);
    c.fillText(spec.big, cx, bigY);
    c.shadowBlur = 0;
    c.shadowOffsetY = 0;
  }

  // Datos en dos columnas sobre un panel oscuro.
  if (stats.length) {
    const top = statsTop;
    c.fillStyle = 'rgba(0,0,0,0.30)';
    rr(c, 60, top, W - 120, statsH, 26);
    c.fill();
    const colW = (W - 120) / 2;
    stats.forEach((s, i) => {
      const x = 60 + (i % 2) * colW + 34;
      const yy = top + 8 + Math.floor(i / 2) * rowH;
      c.textAlign = 'left';
      c.fillStyle = '#86a8bd';
      c.font = f(800, 21);
      c.fillText(ellipsis(c, s.label.toUpperCase(), colW - 56), x, yy + 26);
      c.fillStyle = '#ffffff';
      fitFont(c, s.value, 800, 30, colW - 56, 22);
      c.fillText(ellipsis(c, s.value, colW - 56), x, yy + 59);
    });
    if (stats.length > 1) {
      c.strokeStyle = 'rgba(255,255,255,0.10)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(W / 2, top + 14);
      c.lineTo(W / 2, top + statsH - 14);
      c.stroke();
    }
  }

  // Frase del Capitán con su cara.
  if (spec.quote) {
    const qc = qTop + 50;
    if (cap) {
      c.save();
      c.beginPath();
      c.arc(112, qc, 46, 0, Math.PI * 2);
      c.fillStyle = '#f3e3c2';
      c.fill();
      c.clip();
      c.drawImage(cap, 66, qc - 46, 92, 92);
      c.restore();
      c.strokeStyle = th.accent;
      c.lineWidth = 4;
      c.beginPath();
      c.arc(112, qc, 46, 0, Math.PI * 2);
      c.stroke();
    }
    c.textAlign = 'left';
    c.fillStyle = '#f3e3c2';
    c.font = f(700, 28, true);
    const lines = wrap(c, `«${spec.quote}»`, W - 260, 2);
    const ly = qc - (lines.length * 34 + 24) / 2 + 26;
    lines.forEach((l, i) => c.fillText(l, 180, ly + i * 34));
    c.fillStyle = th.accent;
    c.font = f(800, 19);
    c.fillText(tx('CAPITÁN TINTANEGRA', 'CAPTAIN BLACKINK'), 180, ly + lines.length * 34);
  }

  // Pie: llamada y dirección del juego.
  c.fillStyle = 'rgba(0,0,0,0.42)';
  rr(c, 40, footY, W - 80, 84, 22);
  c.fill();
  c.textAlign = 'left';
  c.fillStyle = '#ffffff';
  const cta = spec.cta ?? tx('¿Me superas? Juega gratis', 'Can you beat it? Play free');
  c.font = f(900, 32);
  const urlTxt = (spec.url ?? GAME_URL).replace(/^https?:\/\//, '').replace(/\/$/, '');
  const ctaW = Math.min(c.measureText(cta).width, 470);
  c.fillText(ellipsis(c, cta, 470), 74, footY + 53);
  c.textAlign = 'right';
  c.fillStyle = th.accent;
  fitFont(c, urlTxt, 800, 30, W - 80 - 74 - ctaW - 60, 18);
  c.fillText(urlTxt, W - 74, footY + 53);
  return cv;
}

/** Tarjeta como archivo JPEG (lo que mejor traga WhatsApp). */
export async function cardFile(spec: CardSpec, name: string): Promise<File> {
  const cv = await drawCard(spec);
  const blob = await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('blob'))), 'image/jpeg', 0.9));
  return new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() });
}
