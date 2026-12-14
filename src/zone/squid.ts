/**
 * Índice de calamar (0-100) por hora. Heurística sencilla y documentada, basada en lo que cuentan
 * los pescadores de egging; no es ciencia, es una guía:
 *
 *   índice = 100 × luz × viento × mar × luna × presión     (cada factor entre 0 y 1)
 *
 * - luz: el calamar caza en penumbra. Anochecer (1 h antes a 2 h después del ocaso) = 1;
 *   amanecer (1,5 h antes a 0,5 h después del orto) = 0,9; noche = 0,75; día = 0,25
 *   (+0,1 si está muy nublado, la luz baja ayuda).
 * - viento: hasta 8 kn = 1; de 8 a 12 kn baja a 0,8; de 12 a 20 kn baja a 0,3; más de 20 kn = 0,15.
 *   Rachas por encima de 20 kn restan un 15 % extra (la línea no se controla).
 * - mar (altura de ola): hasta 0,3 m = 1; a 0,8 m = 0,85; a 1,5 m = 0,5; desde 2,5 m = 0,2.
 *   Sin datos de mar, 0,9.
 * - luna: solo de noche. Con luz artificial (farolas del puerto, linterna) la luna nueva o creciente
 *   ayuda: factor = 1 − 0,15 × iluminación × oscuridad (de día no cuenta).
 * - presión: estable es mejor. Cambio en 3 h < 1 hPa = 1; hasta 3 hPa baja a 0,88; más = 0,78.
 *
 * Todo son funciones puras (sin red ni DOM) para poder probarlas.
 */
import { moonPhase } from '../sim/conditions';
import { tx } from '../i18n';
import type { HourPoint, ZoneWeather } from './api';

const H = 3600000;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** Interpolación lineal por tramos: puntos [x, y] ordenados por x. */
function pw(x: number, pts: [number, number][]): number {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x0, y0] = pts[i - 1];
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return pts[pts.length - 1][1];
}

export type LightPhase = 'dusk' | 'dawn' | 'night' | 'day';

/** Fase de luz de un instante según los ortos y ocasos conocidos. */
export function lightPhase(t: number, sunrises: number[], sunsets: number[]): LightPhase {
  if (sunsets.some((s) => t >= s - H && t <= s + 2 * H)) return 'dusk';
  if (sunrises.some((r) => t >= r - 1.5 * H && t <= r + 0.5 * H)) return 'dawn';
  // Último evento antes de t: si fue un ocaso, es de noche. Sin eventos previos, mira el siguiente.
  let last: { t: number; up: boolean } | null = null;
  let next: { t: number; up: boolean } | null = null;
  for (const r of sunrises) {
    if (r <= t && (!last || r > last.t)) last = { t: r, up: true };
    if (r > t && (!next || r < next.t)) next = { t: r, up: true };
  }
  for (const s of sunsets) {
    if (s <= t && (!last || s > last.t)) last = { t: s, up: false };
    if (s > t && (!next || s < next.t)) next = { t: s, up: false };
  }
  if (last) return last.up ? 'day' : 'night';
  if (next) return next.up ? 'night' : 'day';
  return 'day';
}

export const moonIllum = (t: number) => (1 - Math.cos(moonPhase(new Date(t)) * 2 * Math.PI)) / 2;

export interface IndexParts {
  light: number;
  wind: number;
  sea: number;
  moon: number;
  pressure: number;
}

export interface ScoredHour extends HourPoint {
  score: number;
  phase: LightPhase;
  parts: IndexParts;
}

export function lightFactor(phase: LightPhase, cloud: number): number {
  switch (phase) {
    case 'dusk':
      return 1;
    case 'dawn':
      return 0.9;
    case 'night':
      return 0.75;
    default:
      return 0.25 + (cloud >= 80 ? 0.1 : 0);
  }
}

export function windFactor(kn: number, gustKn: number): number {
  const base = pw(kn, [
    [8, 1],
    [12, 0.8],
    [20, 0.3],
    [20.01, 0.15],
  ]);
  return base * (gustKn > 20 ? 0.85 : 1);
}

export function seaFactor(waveM: number | null): number {
  if (waveM === null) return 0.9;
  return pw(waveM, [
    [0.3, 1],
    [0.8, 0.85],
    [1.5, 0.5],
    [2.5, 0.2],
  ]);
}

/** Luna: solo pesa de noche (oscuridad 1) y a medias en crepúsculo. */
export function moonFactor(illum: number, phase: LightPhase): number {
  const dark = phase === 'night' ? 1 : phase === 'day' ? 0 : 0.5;
  return 1 - 0.15 * clamp01(illum) * dark;
}

export function pressureFactor(delta3h: number | null): number {
  if (delta3h === null) return 1;
  return pw(Math.abs(delta3h), [
    [1, 1],
    [3, 0.88],
    [3.01, 0.78],
  ]);
}

/** Puntúa todas las horas. La presión compara con 3 h antes (si existe). */
export function scoreHours(w: Pick<ZoneWeather, 'hours' | 'sunrises' | 'sunsets'>): ScoredHour[] {
  const byT = new Map(w.hours.map((h) => [h.t, h]));
  return w.hours.map((h) => {
    const mid = h.t + H / 2;
    const phase = lightPhase(mid, w.sunrises, w.sunsets);
    const prev = byT.get(h.t - 3 * H);
    const parts: IndexParts = {
      light: lightFactor(phase, h.cloud),
      wind: windFactor(h.windKn, h.gustKn),
      sea: seaFactor(h.waveM),
      moon: moonFactor(moonIllum(mid), phase),
      pressure: pressureFactor(prev ? h.pressure - prev.pressure : null),
    };
    const score = Math.round(100 * parts.light * parts.wind * parts.sea * parts.moon * parts.pressure);
    return { ...h, score, phase, parts };
  });
}

export interface SquidWindow {
  start: number;
  end: number;
  score: number;
}

/**
 * Las `n` mejores franjas de `len` horas (media del índice) dentro de [from, from + spanH),
 * sin solaparse, ordenadas por hora.
 */
export function bestWindows(hours: ScoredHour[], from: number, spanH = 24, n = 3, len = 2): SquidWindow[] {
  const hs = hours.filter((h) => h.t + H > from && h.t < from + spanH * H).sort((a, b) => a.t - b.t);
  const cands: SquidWindow[] = [];
  for (let i = 0; i + len <= hs.length; i++) {
    const seg = hs.slice(i, i + len);
    // Solo horas seguidas.
    if (seg[len - 1].t - seg[0].t !== (len - 1) * H) continue;
    cands.push({ start: seg[0].t, end: seg[len - 1].t + H, score: Math.round(seg.reduce((a, h) => a + h.score, 0) / len) });
  }
  cands.sort((a, b) => b.score - a.score || a.start - b.start);
  const out: SquidWindow[] = [];
  for (const c of cands) {
    if (out.length >= n) break;
    if (out.some((o) => c.start < o.end && o.start < c.end)) continue;
    out.push(c);
  }
  return out.sort((a, b) => a.start - b.start);
}

export function scoreLabel(s: number): string {
  if (s >= 85) return tx('Excelente', 'Excellent');
  if (s >= 70) return tx('Muy bueno', 'Very good');
  if (s >= 50) return tx('Bueno', 'Good');
  if (s >= 30) return tx('Regular', 'Fair');
  return tx('Flojo', 'Poor');
}

export interface Advice {
  /** Frase corta del capitán. */
  head: string;
  /** Consejos concretos (HTML sencillo con <b>). */
  tips: string[];
}

/**
 * Consejo del capitán para una hora concreta (normalmente la mejor franja).
 * `pressDelta`: cambio de presión en las 3 h previas (hPa), o null.
 */
export function captainAdvice(h: ScoredHour, pressDelta: number | null = null): Advice {
  const tips: string[] = [];
  const illum = moonIllum(h.t + H / 2);
  const gust = Math.max(h.gustKn, h.windKn);

  let head: string;
  if (h.windKn > 20 || (h.waveM ?? 0) > 2) head = tx('Hoy el mar manda. Quédate en casa revisando la caja.', 'Today the sea is in charge. Stay home and check your box.');
  else if (h.score >= 70) head = tx('¡Buena pinta, marinero! Prepara la caña.', 'Looking good, sailor! Get the rod ready.');
  else if (h.score >= 45) head = tx('Se puede pescar. Elige bien la hora.', 'Fishable. Pick your hour well.');
  else head = tx('Día difícil. Si sales, busca abrigo y ten paciencia.', 'A tough day. If you go, find shelter and be patient.');

  // Peso de la jibionera según el viento.
  if (h.windKn < 6) tips.push(tx('Viento flojo: jibionera <b>2.5</b> ligera, caída lenta y tirones suaves.', 'Light wind: a light <b>2.5</b> jig, slow sink and soft jerks.'));
  else if (h.windKn < 12) tips.push(tx('Brisa moderada: una <b>3.0</b> estándar va bien.', 'Moderate breeze: a standard <b>3.0</b> works fine.'));
  else if (h.windKn <= 20) tips.push(tx('Viento fuerte: sube a <b>3.5</b> o ponle lastre extra para notar el fondo.', 'Strong wind: go up to a <b>3.5</b> or add extra weight to feel the bottom.'));
  else tips.push(tx('Más de 20 nudos: ni la <b>3.5</b> aguanta. Busca la cara de abrigo del espigón.', 'Over 20 knots: not even a <b>3.5</b> holds. Look for the sheltered side of the breakwater.'));
  if (gust > 20 && h.windKn <= 20) tips.push(tx(`Rachas de ${Math.round(gust)} nudos: línea corta y cuidado al lanzar.`, `Gusts of ${Math.round(gust)} knots: keep the line short and cast carefully.`));

  // Color según la luz.
  if (h.phase === 'day') {
    if (h.cloud < 40) tips.push(tx('Sol y agua clara: colores <b>naturales</b> (marrón, verde, gamba) y busca más fondo.', 'Sun and clear water: <b>natural</b> colours (brown, green, prawn) and fish deeper.'));
    else tips.push(tx('Día cubierto: prueba <b>naranja</b> o <b>rosa</b> con base dorada.', 'Overcast day: try <b>orange</b> or <b>pink</b> with a gold base.'));
  } else if (h.phase === 'dusk' || h.phase === 'dawn') {
    tips.push(tx('Hora mágica: <b>naranja</b> o <b>rosa</b> con base dorada, que se vean en la penumbra.', 'Magic hour: <b>orange</b> or <b>pink</b> with a gold base, easy to see in the half-light.'));
  } else if (illum > 0.6 && h.cloud < 60) {
    tips.push(tx('Noche con mucha luna: colores <b>naturales</b> o <b>mármol</b>; el calamar ve bien la silueta.', 'Bright moonlit night: <b>natural</b> or <b>marble</b> colours; squid see the silhouette well.'));
  } else {
    tips.push(tx('Noche oscura: <b>fosforescente</b> o <b>rojo</b>, y pesca cerca de las farolas del puerto.', 'Dark night: <b>glow</b> or <b>red</b>, and fish near the harbour lights.'));
  }

  // Mar.
  if (h.waveM !== null && h.waveM > 1) tips.push(tx('Mar movida: busca aguas tranquilas dentro del puerto y haz tirones más cortos.', 'Choppy sea: look for calm water inside the harbour and use shorter jerks.'));
  else if (h.waveM !== null && h.waveM <= 0.3) tips.push(tx('Mar en calma: deja planear la jibionera y vigila la línea, la picada es fina.', 'Calm sea: let the jig glide and watch the line, bites are subtle.'));

  // Presión.
  if (pressDelta !== null && pressDelta <= -2) tips.push(tx('La presión está bajando: el calamar puede ponerse remolón. Insiste en las horas buenas.', 'Pressure is dropping: squid may get lazy. Focus on the good hours.'));
  else if (pressDelta !== null && pressDelta >= 2) tips.push(tx('La presión sube rápido: tiempo cambiando, ojo al viento.', 'Pressure rising fast: the weather is changing, watch the wind.'));

  // Agua.
  if (h.seaTempC !== null && h.seaTempC < 14) tips.push(tx('Agua fría: recoge despacio y deja pausas largas.', 'Cold water: retrieve slowly and leave long pauses.'));
  else if (h.seaTempC !== null && h.seaTempC > 24) tips.push(tx('Agua caliente: el calamar se va al fondo; baja la jibionera.', 'Warm water: squid go deep; fish your jig lower.'));

  return { head, tips: tips.slice(0, 4) };
}

/** Cambio de presión en 3 h para una hora (o null). */
export function pressureDelta(hours: HourPoint[], t: number): number | null {
  const a = hours.find((h) => h.t === t);
  const b = hours.find((h) => h.t === t - 3 * H);
  return a && b ? a.pressure - b.pressure : null;
}
