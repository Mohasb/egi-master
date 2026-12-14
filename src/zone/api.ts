/**
 * Mi zona: peticiones a Open-Meteo (gratis, sin clave) y parseo de sus respuestas.
 * Solo se envían latitud/longitud redondeadas a 2 decimales (unos 1 km) o el texto buscado.
 * Las horas llegan en segundos Unix (timeformat=unixtime) y se muestran en la hora local de la zona
 * con utc_offset_seconds, sin depender del huso del dispositivo.
 */

export interface ZonePlace {
  lat: number;
  lon: number;
  /** Nombre visible; vacío = «tu ubicación» (no se hace geocodificación inversa). */
  name: string;
}

export interface HourPoint {
  /** Inicio de la hora, ms Unix. */
  t: number;
  windKn: number;
  /** Dirección DESDE la que sopla (grados). */
  windDir: number;
  gustKn: number;
  cloud: number; // %
  tempC: number;
  pressure: number; // hPa (nivel del mar)
  waveM: number | null;
  wavePeriod: number | null;
  seaTempC: number | null;
}

export interface ZoneWeather {
  fetchedAt: number;
  /** Desfase de la zona respecto a UTC, en segundos. */
  utcOffset: number;
  tz: string;
  hours: HourPoint[];
  /** Ortos y ocasos (ms Unix). */
  sunrises: number[];
  sunsets: number[];
  /** Hay datos de mar (oleaje). */
  marine: boolean;
}

export interface GeoResult {
  name: string;
  lat: number;
  lon: number;
  /** Provincia/región y país, para distinguir homónimos. */
  detail: string;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const MARINE = 'https://marine-api.open-meteo.com/v1/marine';
const GEOCODE = 'https://geocoding-api.open-meteo.com/v1/search';

export function forecastUrl(lat: number, lon: number): string {
  const q = new URLSearchParams({
    latitude: round2(lat).toFixed(2),
    longitude: round2(lon).toFixed(2),
    hourly: 'temperature_2m,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    daily: 'sunrise,sunset',
    wind_speed_unit: 'kn',
    timezone: 'auto',
    timeformat: 'unixtime',
    forecast_days: '3',
  });
  return `${FORECAST}?${q}`;
}

export function marineUrl(lat: number, lon: number): string {
  const q = new URLSearchParams({
    latitude: round2(lat).toFixed(2),
    longitude: round2(lon).toFixed(2),
    hourly: 'wave_height,wave_period,sea_surface_temperature',
    timezone: 'auto',
    timeformat: 'unixtime',
    forecast_days: '3',
  });
  return `${MARINE}?${q}`;
}

export function geocodeUrl(name: string, lang: 'es' | 'en'): string {
  const q = new URLSearchParams({ name: name.trim(), count: '5', language: lang, format: 'json' });
  return `${GEOCODE}?${q}`;
}

/* ------------------------------------------------------------------ parseo */

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const arr = (o: unknown, k: string): unknown[] | null => (isObj(o) && Array.isArray(o[k]) ? (o[k] as unknown[]) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Error con mensaje legible para el jugador (la vista decide el texto). */
export class ZoneError extends Error {
  constructor(public kind: 'offline' | 'http' | 'parse' | 'denied' | 'nogeo') {
    super(kind);
  }
}

/** Respuesta de /v1/forecast → horas (sin mar) + sol. Lanza ZoneError('parse') si no cuadra. */
export function parseForecast(raw: unknown): Omit<ZoneWeather, 'fetchedAt' | 'marine'> {
  if (!isObj(raw) || raw.error) throw new ZoneError('parse');
  const h = raw.hourly;
  const time = arr(h, 'time');
  const ws = arr(h, 'wind_speed_10m');
  const wd = arr(h, 'wind_direction_10m');
  const wg = arr(h, 'wind_gusts_10m');
  const cc = arr(h, 'cloud_cover');
  const tt = arr(h, 'temperature_2m');
  const pp = arr(h, 'pressure_msl');
  if (!time || !ws || !wd || !tt || !pp) throw new ZoneError('parse');
  const hours: HourPoint[] = [];
  for (let i = 0; i < time.length; i++) {
    const t = num(time[i]);
    const w = num(ws[i]);
    const d = num(wd[i]);
    const temp = num(tt[i]);
    const p = num(pp[i]);
    if (t === null || w === null || d === null || temp === null || p === null) continue;
    hours.push({
      t: t * 1000,
      windKn: w,
      windDir: d,
      gustKn: num(wg?.[i]) ?? w,
      cloud: num(cc?.[i]) ?? 0,
      tempC: temp,
      pressure: p,
      waveM: null,
      wavePeriod: null,
      seaTempC: null,
    });
  }
  if (!hours.length) throw new ZoneError('parse');
  const sr = arr(raw.daily, 'sunrise') ?? [];
  const ss = arr(raw.daily, 'sunset') ?? [];
  const ms = (a: unknown[]) => a.map(num).filter((x): x is number => x !== null).map((x) => x * 1000);
  return {
    utcOffset: num(raw.utc_offset_seconds) ?? 0,
    tz: typeof raw.timezone === 'string' ? raw.timezone : 'UTC',
    hours,
    sunrises: ms(sr),
    sunsets: ms(ss),
  };
}

export interface MarineHour {
  waveM: number | null;
  wavePeriod: number | null;
  seaTempC: number | null;
}

/** Respuesta de /v1/marine → mapa hora(ms) → datos de mar. Devuelve null si no hay datos útiles (zona de interior). */
export function parseMarine(raw: unknown): Map<number, MarineHour> | null {
  if (!isObj(raw) || raw.error) return null;
  const h = raw.hourly;
  const time = arr(h, 'time');
  if (!time) return null;
  const wh = arr(h, 'wave_height');
  const wp = arr(h, 'wave_period');
  const st = arr(h, 'sea_surface_temperature');
  const out = new Map<number, MarineHour>();
  let any = false;
  for (let i = 0; i < time.length; i++) {
    const t = num(time[i]);
    if (t === null) continue;
    const m: MarineHour = { waveM: num(wh?.[i]), wavePeriod: num(wp?.[i]), seaTempC: num(st?.[i]) };
    if (m.waveM !== null || m.seaTempC !== null) any = true;
    out.set(t * 1000, m);
  }
  return any ? out : null;
}

/** Junta tiempo y mar. */
export function mergeWeather(fc: Omit<ZoneWeather, 'fetchedAt' | 'marine'>, sea: Map<number, MarineHour> | null, fetchedAt: number): ZoneWeather {
  const hours = fc.hours.map((h) => {
    const m = sea?.get(h.t);
    return m ? { ...h, ...m } : h;
  });
  return { ...fc, hours, fetchedAt, marine: !!sea };
}

/** Respuesta de la geocodificación → lista de sitios. */
export function parseGeocode(raw: unknown): GeoResult[] {
  const res = arr(raw, 'results');
  if (!res) return [];
  const out: GeoResult[] = [];
  for (const r of res) {
    if (!isObj(r)) continue;
    const lat = num(r.latitude);
    const lon = num(r.longitude);
    if (lat === null || lon === null || typeof r.name !== 'string') continue;
    const detail = [r.admin2, r.admin1, r.country].filter((x): x is string => typeof x === 'string' && x !== r.name);
    out.push({ name: r.name, lat: round2(lat), lon: round2(lon), detail: [...new Set(detail)].slice(0, 2).join(', ') });
  }
  return out;
}

/* ------------------------------------------------------------------ red */

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  let r: Response;
  try {
    r = await fetch(url, { signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ZoneError('offline');
  }
  if (!r.ok) throw new ZoneError('http');
  try {
    return await r.json();
  } catch {
    throw new ZoneError('parse');
  }
}

export async function fetchZoneWeather(p: ZonePlace, signal?: AbortSignal): Promise<ZoneWeather> {
  // El mar es opcional: si falla (interior, red), se sigue con el tiempo.
  const [fc, sea] = await Promise.all([
    getJson(forecastUrl(p.lat, p.lon), signal).then(parseForecast),
    getJson(marineUrl(p.lat, p.lon), signal).then(parseMarine, () => null),
  ]);
  return mergeWeather(fc, sea, Date.now());
}

export async function searchPlaces(name: string, lang: 'es' | 'en', signal?: AbortSignal): Promise<GeoResult[]> {
  return parseGeocode(await getJson(geocodeUrl(name, lang), signal));
}
