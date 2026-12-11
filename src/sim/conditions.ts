import { Rng, clamp, lerp, smoothstep } from './rng';
import { tx } from '../i18n';

export interface Conditions {
  time: Date;
  hour: number;
  month: number; // 0..11
  /** Elevación del sol en grados. */
  sunElevation: number;
  /** Azimut del sol en grados (0 = N, 90 = E). */
  sunAzimuth: number;
  /** 0 = pleno día, 1 = noche cerrada. */
  night: number;
  /** Peso del crepúsculo (máximo con el sol cerca del horizonte). */
  twilight: number;
  /** Fase lunar: 0 nueva, 0.5 llena. */
  moonPhase: number;
  moonIllum: number;
  /** Dirección DESDE la que sopla el viento (grados). */
  windFrom: number;
  windKn: number;
  cloud: number;
  /** Claridad del agua 0 (muy turbia) .. 1 (cristalina). */
  clarity: number;
  waterTempC: number;
  /** Corriente superficial: hacia dónde va (grados) y fuerza en nudos. */
  currentTo: number;
  currentKn: number;
}

const LAT = 39.4; // costa mediterránea ficticia a la latitud de Valencia
const RAD = Math.PI / 180;

export function sunPosition(t: Date): { elevation: number; azimuth: number } {
  const start = Date.UTC(t.getFullYear(), 0, 0);
  const doy = (t.getTime() - start) / 86400000;
  const decl = -23.44 * Math.cos(((2 * Math.PI) / 365) * (doy + 10));
  // Hora solar aproximada para una costa en longitud ~0º con horario CET/CEST.
  const offset = isSummerTime(t) ? 2 : 1;
  const solarHour = t.getHours() + t.getMinutes() / 60 + t.getSeconds() / 3600 - offset;
  const H = 15 * (solarHour - 12) * RAD;
  const phi = LAT * RAD;
  const d = decl * RAD;
  const sinEl = Math.sin(phi) * Math.sin(d) + Math.cos(phi) * Math.cos(d) * Math.cos(H);
  const el = Math.asin(sinEl);
  let az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(d) * Math.cos(phi)) / RAD + 180;
  az = (az + 360) % 360;
  return { elevation: el / RAD, azimuth: az };
}

function isSummerTime(t: Date): boolean {
  const m = t.getMonth();
  return m > 2 && m < 9;
}

/** Fase lunar (0 nueva, 0.5 llena) a partir de una luna nueva de referencia. */
export function moonPhase(t: Date): number {
  const ref = Date.UTC(2000, 0, 6, 18, 14);
  const synodic = 29.530588853;
  const days = (t.getTime() - ref) / 86400000;
  return (((days / synodic) % 1) + 1) % 1;
}

interface DayWeather {
  windFrom: number;
  windKn: number;
  cloud: number;
  currentTo: number;
  currentAmp: number;
}

/** Vientos típicos del Mediterráneo español con su probabilidad. */
const WINDS = [
  { name: 'Levante', from: 80, w: 3 },
  { name: 'Gregal', from: 45, w: 2 },
  { name: 'Tramontana', from: 0, w: 1.5 },
  { name: 'Mistral', from: 315, w: 1.5 },
  { name: 'Poniente', from: 270, w: 2.5 },
  { name: 'Lebeche', from: 225, w: 1.5 },
  { name: tx('Mediodía', 'South'), from: 180, w: 1 },
  { name: 'Siroco', from: 135, w: 1 },
];

export function windName(from: number): string {
  let best = WINDS[0];
  let bestD = 999;
  for (const w of WINDS) {
    const d = Math.abs(((from - w.from + 540) % 360) - 180);
    if (d < bestD) {
      bestD = d;
      best = w;
    }
  }
  return best.name;
}

function dayWeather(dayIndex: number, worldSeed: number): DayWeather {
  const rng = new Rng(dayIndex * 7919 + worldSeed);
  const total = WINDS.reduce((s, w) => s + w.w, 0);
  let r = rng.next() * total;
  let w = WINDS[0];
  for (const x of WINDS) {
    r -= x.w;
    if (r <= 0) {
      w = x;
      break;
    }
  }
  const calm = rng.chance(0.3);
  return {
    windFrom: (w.from + rng.range(-15, 15) + 360) % 360,
    windKn: calm ? rng.range(1, 6) : rng.range(6, 24),
    cloud: clamp(rng.next() * rng.next() * 1.4, 0, 1),
    // Corriente paralela a la costa (unos días casi nada, otros se nota).
    currentTo: rng.chance(0.5) ? 20 + rng.range(-25, 25) : 200 + rng.range(-25, 25),
    currentAmp: rng.chance(0.35) ? rng.range(0, 0.15) : rng.range(0.2, 1.1),
  };
}

export function computeConditions(t: Date, worldSeed = 1): Conditions {
  const { elevation, azimuth } = sunPosition(t);
  const hour = t.getHours() + t.getMinutes() / 60;
  const dayIndex = Math.floor(t.getTime() / 86400000);
  const frac = (t.getTime() / 86400000) % 1;
  const a = dayWeather(dayIndex, worldSeed);
  const b = dayWeather(dayIndex + 1, worldSeed);
  const prev = dayWeather(dayIndex - 1, worldSeed);
  // Interpolación suave entre días para que las condiciones cambien poco a poco.
  const k = smoothstep(0.6, 1.0, frac);
  const dirDiff = ((b.windFrom - a.windFrom + 540) % 360) - 180;
  const windFrom = (a.windFrom + dirDiff * k + 360) % 360;
  // Brisa térmica de día: algo más de viento por la tarde.
  const thermal = 3 * Math.max(0, Math.sin(((hour - 10) / 10) * Math.PI));
  const windKn = lerp(a.windKn, b.windKn, k) + thermal;
  const cloud = lerp(a.cloud, b.cloud, k);
  // El temporal de ayer enturbia el agua de hoy.
  const clarity = clamp(1 - Math.max(0, prev.windKn - 12) / 18 - Math.max(0, a.windKn - 16) / 25, 0.25, 1);
  const night = 1 - smoothstep(-10, 2, elevation);
  const twilight = Math.exp(-Math.pow((elevation + 2) / 6, 2));
  const phase = moonPhase(t);
  const month = t.getMonth();
  const waterTempC = 14 + 10 * Math.max(0, Math.sin(((month - 4) / 12) * 2 * Math.PI)) * 0.9 + (month >= 6 && month <= 9 ? 2 : 0);
  // La corriente va y viene en ciclos de unas 6 h (marea pequeña del Mediterráneo) y el viento la refuerza.
  const tide = Math.sin(((t.getTime() / 3600000) / 6.2) * Math.PI + dayIndex * 1.7);
  const amp = lerp(a.currentAmp, b.currentAmp, k);
  const cDiff = ((b.currentTo - a.currentTo + 540) % 360) - 180;
  const cBase = (a.currentTo + cDiff * k + 360) % 360;
  const strength = amp * (0.35 + 0.65 * Math.abs(tide)) + windKn * 0.012;
  const currentTo = (tide >= 0 ? cBase : cBase + 180) % 360;
  const currentKn = clamp(strength, 0, 1.5);
  return {
    time: t,
    currentTo,
    currentKn,
    hour,
    month,
    sunElevation: elevation,
    sunAzimuth: azimuth,
    night,
    twilight,
    moonPhase: phase,
    moonIllum: (1 - Math.cos(phase * 2 * Math.PI)) / 2,
    windFrom,
    windKn,
    cloud,
    clarity,
    waterTempC,
  };
}
