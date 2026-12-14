import { describe, expect, it } from 'vitest';
import { forecastUrl, geocodeUrl, marineUrl, mergeWeather, parseForecast, parseGeocode, parseMarine, ZoneError, type HourPoint } from './api';
import { bestWindows, captainAdvice, lightPhase, pressureFactor, scoreHours, seaFactor, windFactor } from './squid';

const H = 3600000;
// 2026-06-10 00:00 UTC (luna casi llena no importa: los tests comparan horas del mismo día).
const T0 = Date.UTC(2026, 5, 10, 0, 0) / 1000;
const SUNRISE = T0 + 4.5 * 3600; // 04:30 UTC
const SUNSET = T0 + 19.5 * 3600; // 19:30 UTC

/** Respuesta de ejemplo de /v1/forecast (formato unixtime, 24 h). */
function forecastJson(over: Partial<Record<string, (i: number) => number>> = {}) {
  const n = 24;
  const f = (k: string, d: (i: number) => number) => Array.from({ length: n }, (_, i) => (over[k] ?? d)(i));
  return {
    latitude: 39.47,
    longitude: -0.38,
    utc_offset_seconds: 7200,
    timezone: 'Europe/Madrid',
    hourly: {
      time: f('time', (i) => T0 + i * 3600),
      temperature_2m: f('temperature_2m', () => 22),
      cloud_cover: f('cloud_cover', () => 20),
      pressure_msl: f('pressure_msl', () => 1016),
      wind_speed_10m: f('wind_speed_10m', () => 5),
      wind_direction_10m: f('wind_direction_10m', () => 90),
      wind_gusts_10m: f('wind_gusts_10m', () => 8),
    },
    daily: { time: [T0], sunrise: [SUNRISE], sunset: [SUNSET] },
  };
}
const marineJson = (wave = 0.2) => ({
  utc_offset_seconds: 7200,
  hourly: {
    time: Array.from({ length: 24 }, (_, i) => T0 + i * 3600),
    wave_height: Array.from({ length: 24 }, () => wave),
    wave_period: Array.from({ length: 24 }, () => 5),
    sea_surface_temperature: Array.from({ length: 24 }, () => 21.5),
  },
});
const weather = (fc = forecastJson(), sea: unknown = marineJson()) => mergeWeather(parseForecast(fc), parseMarine(sea), 0);

describe('Mi zona: URLs', () => {
  it('redondea la posición a 2 decimales y no manda nada más', () => {
    const u = new URL(forecastUrl(39.46987, -0.376543));
    expect(u.searchParams.get('latitude')).toBe('39.47');
    expect(u.searchParams.get('longitude')).toBe('-0.38');
    expect(u.searchParams.get('timezone')).toBe('auto');
    expect(u.searchParams.get('wind_speed_unit')).toBe('kn');
    expect(new URL(marineUrl(1.234, 5.678)).searchParams.get('latitude')).toBe('1.23');
    const g = new URL(geocodeUrl(' Dénia ', 'es'));
    expect(g.searchParams.get('name')).toBe('Dénia');
    expect(g.searchParams.get('count')).toBe('5');
  });
});

describe('Mi zona: parseo', () => {
  it('lee el pronóstico en horas (ms), sol y desfase', () => {
    const fc = parseForecast(forecastJson());
    expect(fc.hours).toHaveLength(24);
    expect(fc.hours[1].t).toBe((T0 + 3600) * 1000);
    expect(fc.hours[0]).toMatchObject({ windKn: 5, windDir: 90, gustKn: 8, cloud: 20, tempC: 22, pressure: 1016, waveM: null });
    expect(fc.utcOffset).toBe(7200);
    expect(fc.sunsets).toEqual([SUNSET * 1000]);
  });

  it('salta horas con huecos (null) y falla si no hay nada útil', () => {
    const j = forecastJson();
    (j.hourly.wind_speed_10m as (number | null)[])[3] = null;
    expect(parseForecast(j).hours).toHaveLength(23);
    expect(() => parseForecast({ error: true, reason: 'bad' })).toThrow(ZoneError);
    expect(() => parseForecast({ hourly: {} })).toThrow(ZoneError);
    expect(() => parseForecast('nope')).toThrow(ZoneError);
  });

  it('el mar es opcional: sin datos devuelve null', () => {
    expect(parseMarine({ error: true })).toBeNull();
    expect(parseMarine({ hourly: { time: [T0], wave_height: [null], sea_surface_temperature: [null] } })).toBeNull();
    const w = weather();
    expect(w.marine).toBe(true);
    expect(w.hours[5]).toMatchObject({ waveM: 0.2, wavePeriod: 5, seaTempC: 21.5 });
    const dry = weather(forecastJson(), { error: true });
    expect(dry.marine).toBe(false);
    expect(dry.hours[5].waveM).toBeNull();
  });

  it('geocodificación: nombre, coordenadas redondeadas y detalle', () => {
    const r = parseGeocode({
      results: [
        { name: 'Dénia', latitude: 38.84078, longitude: 0.10574, country: 'España', admin1: 'Comunidad Valenciana', admin2: 'Alicante' },
        { name: 'Sin coords' },
      ],
    });
    expect(r).toEqual([{ name: 'Dénia', lat: 38.84, lon: 0.11, detail: 'Alicante, Comunidad Valenciana' }]);
    expect(parseGeocode({ generationtime_ms: 1 })).toEqual([]);
  });
});

describe('Índice de calamar', () => {
  it('fases de luz alrededor del orto y el ocaso', () => {
    const sr = [SUNRISE * 1000];
    const ss = [SUNSET * 1000];
    expect(lightPhase(SUNSET * 1000 + 0.5 * H, sr, ss)).toBe('dusk');
    expect(lightPhase(SUNRISE * 1000 - H, sr, ss)).toBe('dawn');
    expect(lightPhase(T0 * 1000 + 12 * H, sr, ss)).toBe('day');
    expect(lightPhase(T0 * 1000 + 23 * H, sr, ss)).toBe('night');
    expect(lightPhase(T0 * 1000 + 1 * H, sr, ss)).toBe('night');
  });

  it('factores: viento suave y mar en calma puntúan al máximo', () => {
    expect(windFactor(5, 8)).toBe(1);
    expect(windFactor(10, 12)).toBeCloseTo(0.9);
    expect(windFactor(25, 35)).toBeLessThan(0.2);
    expect(seaFactor(0.2)).toBe(1);
    expect(seaFactor(1.5)).toBeCloseTo(0.5);
    expect(seaFactor(null)).toBe(0.9);
    expect(pressureFactor(0.4)).toBe(1);
    expect(pressureFactor(-5)).toBeLessThan(0.8);
  });

  it('el anochecer en calma es la mejor hora; el mediodía, de las peores', () => {
    const hs = scoreHours(weather());
    const dusk = hs.find((h) => h.t === (T0 + 20 * 3600) * 1000)!;
    const noon = hs.find((h) => h.t === (T0 + 12 * 3600) * 1000)!;
    expect(dusk.phase).toBe('dusk');
    expect(dusk.score).toBeGreaterThanOrEqual(92);
    expect(Math.max(...hs.map((h) => h.score))).toBe(dusk.score);
    expect(noon.score).toBeLessThan(35);
    for (const h of hs) expect(h.score).toBeGreaterThanOrEqual(0), expect(h.score).toBeLessThanOrEqual(100);
  });

  it('el viento fuerte y la mar gruesa hunden el índice', () => {
    const calm = scoreHours(weather());
    const rough = scoreHours(weather(forecastJson({ wind_speed_10m: () => 24, wind_gusts_10m: () => 34 }), marineJson(2.2)));
    const i = calm.findIndex((h) => h.phase === 'dusk');
    expect(rough[i].score).toBeLessThan(calm[i].score * 0.2);
  });

  it('mejores horas: 3 franjas de 2 h sin solaparse, ordenadas por hora', () => {
    const hs = scoreHours(weather());
    const best = bestWindows(hs, T0 * 1000, 24);
    expect(best).toHaveLength(3);
    for (let i = 1; i < best.length; i++) expect(best[i].start).toBeGreaterThanOrEqual(best[i - 1].end);
    for (const b of best) expect(b.end - b.start).toBe(2 * H);
    // La mejor franja cae en el anochecer.
    const top = [...best].sort((a, b) => b.score - a.score)[0];
    expect(lightPhase(top.start + H, [SUNRISE * 1000], [SUNSET * 1000])).toBe('dusk');
  });

  it('consejo del capitán: peso según el viento y color según la luz', () => {
    const base = scoreHours(weather());
    const dusk = base.find((h) => h.phase === 'dusk')!;
    const calm = captainAdvice(dusk);
    expect(calm.tips.join(' ')).toContain('2.5');
    expect(calm.tips.join(' ')).toMatch(/naranja|rosa/);
    const windy: (typeof base)[number] = { ...dusk, windKn: 15, gustKn: 18 };
    expect(captainAdvice(windy).tips.join(' ')).toContain('3.5');
    const storm: (typeof base)[number] = { ...dusk, windKn: 26, gustKn: 38, score: 5 };
    expect(captainAdvice(storm).head).toMatch(/casa/);
    const noonDay = base.find((h) => h.phase === 'day')!;
    expect(captainAdvice(noonDay).tips.join(' ')).toMatch(/naturales/);
    expect(captainAdvice(dusk, -3).tips.join(' ')).toMatch(/presión está bajando/);
  });

  it('las horas sin mar siguen puntuando', () => {
    const h: HourPoint[] = parseForecast(forecastJson()).hours;
    const s = scoreHours({ hours: h, sunrises: [SUNRISE * 1000], sunsets: [SUNSET * 1000] });
    expect(s.every((x) => Number.isFinite(x.score))).toBe(true);
  });
});
