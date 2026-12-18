import { Rng, clamp, smoothstep } from '../sim/rng';
import type { BottomType } from '../sim/spot';

/**
 * El tramo de costa para salir en barca (x = este, z = norte, metros).
 * La tierra queda al sur; hay una cala, una punta de acantilado, un puerto con faro y un islote.
 * Una sola función de altura sirve para pintar el mundo y para la sonda:
 *   h > 0 tierra (altura), h < 0 mar (−profundidad).
 */

export const MAP = { x0: -460, x1: 460, z0: -330, z1: 400 };
export const HARBOUR = { x: 30, z: 0 };
export const ISLAND = { x: -60, z: 150, r: 30 };

/** Ruido de valor suave (sin texturas): suma de senos desfasados. */
function n2(x: number, z: number): number {
  return (
    Math.sin(x * 0.031 + z * 0.017) * 0.5 +
    Math.sin(x * 0.013 - z * 0.029 + 1.7) * 0.35 +
    Math.sin(x * 0.071 + z * 0.053 + 4.1) * 0.15
  );
}

/** Línea de costa (z de la orilla para cada x). */
export function coastZ(x: number): number {
  let z = -100 + 26 * Math.sin(x * 0.011) + 15 * Math.sin(x * 0.027 + 1.3) + 6 * Math.sin(x * 0.07 + 0.4);
  // Punta de acantilado que sale al mar (este).
  z += 92 * Math.exp(-(((x - 190) / 34) ** 2));
  // Cala resguardada (oeste).
  z -= 48 * Math.exp(-(((x + 170) / 40) ** 2));
  // Puerto: la costa entra un poco y los espigones lo cierran.
  z -= 18 * Math.exp(-(((x - HARBOUR.x) / 26) ** 2));
  return z;
}

/** Distancia aproximada al mar (+) o a tierra (−) desde un punto. */
export function seaDist(x: number, z: number): number {
  const d = z - coastZ(x);
  const a = Math.atan2(z - ISLAND.z, x - ISLAND.x);
  const r = ISLAND.r * (1 + 0.18 * Math.sin(a * 3 + 0.6) + 0.1 * Math.sin(a * 5 + 2));
  const di = Math.hypot(x - ISLAND.x, z - ISLAND.z) - r;
  return Math.min(d, di);
}

/** 0 = playa, 1 = acantilado (cuánta pendiente tiene la costa ahí). */
export function cliffiness(x: number, z: number): number {
  const point = Math.exp(-(((x - 190) / 60) ** 2));
  const west = smoothstep(-300, -380, x);
  const island = Math.exp(-(((Math.hypot(x - ISLAND.x, z - ISLAND.z) - ISLAND.r) / 30) ** 2)) * 0.8;
  return clamp(point + west + island, 0, 1);
}

/** Bajos (fondos que suben): x, z, radio, profundidad mínima. */
const SHOALS = [
  { x: 80, z: 70, r: 26, min: 4.5 },
  { x: -210, z: 40, r: 30, min: 5 },
  { x: 260, z: 120, r: 22, min: 7 },
];

export function heightAt(x: number, z: number): number {
  const s = seaDist(x, z);
  const c = cliffiness(x, z);
  if (s < 0) {
    // Tierra: playa suave o acantilado, y lomas hacia dentro.
    const up = -s;
    const coastH = up * (0.07 + c * 0.9);
    const cliffTop = 4 + c * 14;
    const h = Math.min(coastH, cliffTop + up * 0.03) + 9 * smoothstep(20, 120, up) * (0.6 + 0.4 * n2(x, z));
    return 0.25 + h;
  }
  // Mar: más hondo cuanto más lejos, más rápido al pie de los acantilados.
  let d = s * (0.085 + c * 0.2) * smoothstep(0, 8, s + 2) + 2.5 * n2(x * 1.7, z * 1.7) * smoothstep(5, 40, s);
  d = Math.min(42, d);
  for (const b of SHOALS) {
    const k = Math.exp(-((Math.hypot(x - b.x, z - b.z) / b.r) ** 2));
    d = d * (1 - k) + Math.min(d, b.min) * k;
  }
  return -Math.max(0, d);
}

export function depthAt(x: number, z: number): number {
  return Math.max(0, -heightAt(x, z));
}

/** Tipo de fondo bajo el mar en un punto. */
export function bottomAt(x: number, z: number): BottomType {
  const s = seaDist(x, z);
  const d = depthAt(x, z);
  const c = cliffiness(x, z);
  const rn = n2(x * 2.3 + 40, z * 2.3 - 10);
  if ((c > 0.4 && s < 30) || rn > 0.62) return 'roca';
  for (const b of SHOALS) if (Math.hypot(x - b.x, z - b.z) < b.r * 0.55) return 'roca';
  const pn = n2(x * 1.3 - 70, z * 1.3 + 25);
  if (d > 3 && d < 22 && pn > 0.05) return 'posidonia';
  return 'arena';
}

/** Banco de calamares escondido (no se ve: solo la sonda lo delata). */
export interface SquidSchool {
  x: number;
  z: number;
  r: number;
  /** Lo activo que está (multiplica las picadas). */
  strength: number;
  /** Profundidad a la que nadan (fracción del fondo). */
  level: number;
}

/** Bancos junto a bordes de pradera y caídas de piedra (donde caza el calamar). */
export function makeSchools(seed = 5): SquidSchool[] {
  const rng = new Rng(seed);
  const out: SquidSchool[] = [];
  let tries = 0;
  while (out.length < 18 && tries++ < 4000) {
    const x = rng.range(MAP.x0 + 40, MAP.x1 - 40);
    const z = rng.range(-120, MAP.z1 - 40);
    const d = depthAt(x, z);
    if (d < 5 || d > 30) continue;
    const b = bottomAt(x, z);
    // ¿Hay borde (cambio de fondo) cerca?
    let edge = false;
    for (let a = 0; a < 6 && !edge; a++) {
      const bx = x + Math.cos(a) * 9;
      const bz = z + Math.sin(a) * 9;
      if (bottomAt(bx, bz) !== b) edge = true;
    }
    if (!edge && rng.chance(0.85)) continue;
    if (out.some((o) => Math.hypot(o.x - x, o.z - z) < 45)) continue;
    out.push({ x, z, r: rng.range(9, 16), strength: rng.range(0.8, 1.6), level: rng.range(0.45, 0.85) });
  }
  return out;
}

/** Ruta del piloto automático (portada): a lo largo de la costa, ida cerca y vuelta más afuera. */
export function attractRoute(): { x: number; z: number }[] {
  const pts: { x: number; z: number }[] = [];
  for (let x = -330; x <= 330; x += 30) pts.push({ x, z: safeZ(x, 42) });
  for (let x = 330; x >= -330; x -= 30) pts.push({ x, z: safeZ(x, 120) });
  return pts;
}

function safeZ(x: number, off: number): number {
  let z = coastZ(x) + off;
  // Que no pase por encima del islote.
  if (Math.hypot(x - ISLAND.x, z - ISLAND.z) < ISLAND.r + 30) z = ISLAND.z - ISLAND.r - 35;
  return z;
}

/** Amarre del puerto: de aquí sale cada salida y aquí se descarga la nevera. */
export function portSpot(): { x: number; z: number } {
  return { x: HARBOUR.x - 6, z: coastZ(HARBOUR.x) + 70 };
}

/** ¿Estás en el puerto (cerca del amarre)? */
export function inPort(x: number, z: number): boolean {
  const p = portSpot();
  return Math.hypot(x - p.x, z - p.z) < 45;
}

/** Nasas caladas (boyas naranjas) por la costa: piedra y bajos, donde entra el pulpo. */
export function potSpots(): { x: number; z: number }[] {
  const raw = [
    { x: 80, z: 70 },
    { x: -210, z: 40 },
    { x: 260, z: 120 },
    { x: -120, z: coastZ(-120) + 38 },
    { x: 140, z: coastZ(140) + 34 },
    { x: -320, z: coastZ(-320) + 40 },
  ];
  return raw.filter((p) => depthAt(p.x, p.z) >= 3 && p.x > MAP.x0 + 30 && p.x < MAP.x1 - 30);
}
