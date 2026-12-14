/**
 * Mi zona en localStorage: el sitio (solo lat/lon con 2 decimales y el nombre) y una caché del
 * tiempo de 30 min para no pedirlo cada vez que se abre la pantalla.
 */
import { round2, type ZonePlace, type ZoneWeather } from './api';

export const ZONE_KEY = 'egging-game.zone.v1';
export const CACHE_KEY = 'egging-game.zone.cache.v1';
export const CACHE_MS = 30 * 60 * 1000;
/** Sin conexión se enseñan datos viejos hasta 12 h, avisando. */
export const STALE_MS = 12 * 60 * 60 * 1000;

export function loadPlace(): ZonePlace | null {
  try {
    const raw = localStorage.getItem(ZONE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<ZonePlace>;
    if (typeof p.lat !== 'number' || typeof p.lon !== 'number' || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) return null;
    return { lat: round2(p.lat), lon: round2(p.lon), name: typeof p.name === 'string' ? p.name.slice(0, 80) : '' };
  } catch {
    return null;
  }
}

export function savePlace(p: ZonePlace): ZonePlace {
  const clean: ZonePlace = { lat: round2(p.lat), lon: round2(p.lon), name: p.name.slice(0, 80) };
  try {
    localStorage.setItem(ZONE_KEY, JSON.stringify(clean));
    localStorage.removeItem(CACHE_KEY);
  } catch {
    /* sin almacenamiento: se usa solo en esta sesión */
  }
  return clean;
}

export function clearPlace() {
  try {
    localStorage.removeItem(ZONE_KEY);
    localStorage.removeItem(CACHE_KEY);
  } catch {
    /* nada */
  }
}

const samePlace = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => round2(a.lat) === round2(b.lat) && round2(a.lon) === round2(b.lon);

/** Tiempo guardado para ese sitio si no es más viejo que `maxAge`. */
export function loadCache(p: ZonePlace, maxAge = CACHE_MS, now = Date.now()): ZoneWeather | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as { lat: number; lon: number; data: ZoneWeather };
    if (!c?.data?.hours?.length || !samePlace(c, p)) return null;
    return now - c.data.fetchedAt <= maxAge ? c.data : null;
  } catch {
    return null;
  }
}

export function saveCache(p: ZonePlace, data: ZoneWeather) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ lat: p.lat, lon: p.lon, data }));
  } catch {
    /* lleno o sin almacenamiento */
  }
}
