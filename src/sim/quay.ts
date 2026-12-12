import type { Conditions } from './conditions';
import { PORT_SPOT, type Spot, type BottomType } from './spot';
import { onshoreWind } from './activity';
import { tx } from '../i18n';

/**
 * Puestos de pesca por todo el puerto: el muelle (mirando a la dársena) y los dos espigones,
 * el del faro verde (izquierda) y el del faro rojo (derecha), por dentro (bahía) y por fuera (mar abierto).
 * Coordenadas de la escena: x a lo largo del muelle (+ derecha), z mar adentro desde el muelle.
 */

export type PlaceSide = 'muelle' | 'bahia' | 'mar' | 'punta' | 'cala' | 'roca';

export interface Place {
  id: string;
  name: string;
  side: PlaceSide;
  /** Dónde se pone el pescador (centro de los pies). */
  x: number;
  z: number;
  /** Hacia dónde mira (rad; 0 = mar adentro desde el muelle, + hacia la derecha). */
  yaw: number;
  /** Rumbo de brújula al que mira (sitios de costa fuera del puerto). */
  bearing?: number;
}

/** Sitios de costa fuera del puerto: cada uno es su propio escenario. */
export const COAST_PLACES: Place[] = [
  { id: 'cala-posidonia', name: tx('Cala de la Posidonia', 'Seagrass Cove'), side: 'cala', x: 0, z: -0.6, yaw: 0, bearing: 160 },
  { id: 'punta-rocas', name: tx('Punta de las Rocas', 'Rocky Point'), side: 'roca', x: 0, z: -0.6, yaw: 0, bearing: 235 },
];

/** ¿Este puesto es del puerto (muelle o espigones)? */
export function inHarbour(p: Place): boolean {
  return p.side !== 'cala' && p.side !== 'roca';
}

/** Ejes de los espigones (polilíneas) y faros en sus puntas. */
export const ARMS: { id: 'verde' | 'roja'; pts: [number, number][]; light: { x: number; z: number } }[] = [
  { id: 'verde', pts: [[-48, 0], [-40, 110], [-10, 125]], light: { x: -12, z: 124 } },
  { id: 'roja', pts: [[70, 0], [55, 135], [30, 140]], light: { x: 32, z: 139 } },
];
/** Medio ancho del paseo de los espigones. */
export const WALK_HALF = 2.6;
/** Farolas del muelle (x) y punto donde la corriente forma la línea de espuma (x, z). */
export const QUAY_LAMPS = [-24, -8, 8, 24];
export const SEAM = { x: 2, z: 27 };
/** Puestos del muelle (dejando sitio a los vecinos, que están en -11 y 12.5). */
const QUAY_XS = [-38, -28, -19, -2, 21, 31, 41, 51, 60];
const BAY_CENTER = { x: 10, z: 70 };

function buildPlaces(): Place[] {
  const out: Place[] = [];
  QUAY_XS.forEach((x, i) => {
    out.push({
      // El puesto central conserva el id antiguo: así no se pierde lo aprendido del fondo.
      id: x === -2 ? PORT_SPOT.id : `muelle-${i + 1}`,
      name: tx(`Muelle · puesto ${i + 1}`, `Quay · spot ${i + 1}`),
      side: 'muelle',
      x,
      z: -0.6,
      yaw: 0,
    });
  });
  for (const arm of ARMS) {
    const armName = arm.id === 'verde' ? tx('Espigón del faro verde', 'Green lighthouse pier') : tx('Espigón del faro rojo', 'Red lighthouse pier');
    let nBay = 0;
    let nSea = 0;
    arm.pts.slice(0, -1).forEach((a, si) => {
      const b = arm.pts[si + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      // Normal hacia la bahía.
      let nx = dz / len;
      let nz = -dx / len;
      const mx = (a[0] + b[0]) / 2;
      const mz = (a[1] + b[1]) / 2;
      if (nx * (BAY_CENTER.x - mx) + nz * (BAY_CENTER.z - mz) < 0) {
        nx = -nx;
        nz = -nz;
      }
      // Tramo largo: cuatro puestos por dentro y cuatro por fuera; tramo de la punta: menos.
      const long = len > 60;
      const tsBay = long ? [0.2, 0.42, 0.64, 0.86] : [0.4];
      const tsSea = long ? [0.3, 0.52, 0.74, 0.95] : [0.35, 0.7];
      for (const t of tsBay) {
        nBay++;
        out.push({
          id: `${arm.id}-bahia-${nBay}`,
          name: `${armName} · ${tx('dentro', 'inside')} ${nBay}`,
          side: 'bahia',
          x: a[0] + dx * t + nx * (WALK_HALF - 0.8),
          z: a[1] + dz * t + nz * (WALK_HALF - 0.8),
          yaw: Math.atan2(nx, nz),
        });
      }
      for (const t of tsSea) {
        nSea++;
        const punta = !long && t > 0.6;
        out.push({
          id: `${arm.id}-${punta ? 'punta' : 'mar'}-${nSea}`,
          name: punta
            ? arm.id === 'verde'
              ? tx('Punta del faro verde', 'Green lighthouse point')
              : tx('Punta del faro rojo', 'Red lighthouse point')
            : `${armName} · ${tx('mar abierto', 'open sea')} ${nSea}`,
          side: punta ? 'punta' : 'mar',
          x: a[0] + dx * t - nx * (WALK_HALF - 0.8),
          z: a[1] + dz * t - nz * (WALK_HALF - 0.8),
          yaw: Math.atan2(-nx, -nz),
        });
      }
    });
  }
  return out;
}

export const PLACES: Place[] = buildPlaces();
export const DEFAULT_PLACE = PLACES.find((p) => p.id === PORT_SPOT.id)!;

/** Distancia de un punto (x, z) al eje de un espigón. */
export function distToArm(x: number, z: number): number {
  let best = Infinity;
  for (const arm of ARMS) {
    for (let i = 0; i < arm.pts.length - 1; i++) {
      const [ax, az] = arm.pts[i];
      const [bx, bz] = arm.pts[i + 1];
      const vx = bx - ax;
      const vz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
      best = Math.min(best, Math.hypot(x - (ax + vx * t), z - (az + vz * t)));
    }
  }
  return best;
}

function zones(list: [number, number, BottomType][]) {
  return (x: number): BottomType => {
    for (const [a, b, t] of list) if (x >= a && x < b) return t;
    return 'arena';
  };
}

const cache = new Map<string, Spot>();

/**
 * El "spot" de la simulación para cada puesto: hacia dónde mira (el mismo viento y la misma corriente
 * afectan distinto según el sitio), cuánto le da el viento, la profundidad y el fondo.
 */
export function placeSpot(p: Place): Spot {
  const hit = cache.get(p.id);
  if (hit) return hit;
  const facing = p.bearing ?? (PORT_SPOT.facing + (p.yaw * 180) / Math.PI + 360) % 360;
  let s: Spot;
  if (p.side === 'cala') {
    s = {
      ...PORT_SPOT,
      id: p.id,
      name: p.name,
      facing,
      exposure: 0.25,
      maxCast: 55,
      depth: (x) => Math.min(9, Math.max(1.8, 2 + 0.13 * x + 0.3 * Math.sin(x * 0.5))),
      bottom: zones([
        [0, 4, 'roca'],
        [8, 26, 'posidonia'],
        [32, 46, 'posidonia'],
      ]),
      lights: [],
      hotspots: [4, 8, 26, 32, 46],
      description: tx('Cala resguardada con grandes praderas de posidonia: el calamar entra a cazar al atardecer.', 'Sheltered cove with big seagrass meadows: squid come in to hunt at dusk.'),
    };
  } else if (p.side === 'roca') {
    s = {
      ...PORT_SPOT,
      id: p.id,
      name: p.name,
      facing,
      exposure: 0.95,
      depth: (x) => Math.min(26, Math.max(4, 4.5 + 0.38 * x + 0.7 * Math.sin(x * 0.27))),
      bottom: zones([
        [0, 14, 'roca'],
        [20, 40, 'posidonia'],
        [46, 50, 'roca'],
      ]),
      lights: [],
      hotspots: [14, 20, 40, 46],
      description: tx('Punta expuesta con mucho fondo y corriente: piezas grandes, pero el mar manda.', 'Exposed point with deep water and current: big squid, but the sea is in charge.'),
    };
  } else if (p.side === 'muelle') {
    const nearLamp = QUAY_LAMPS.some((l) => Math.abs(l - p.x) < 6);
    s = { ...PORT_SPOT, id: p.id, name: p.name, lights: nearLamp ? PORT_SPOT.lights : [{ x: 3, radius: 4 }] };
  } else if (p.side === 'bahia') {
    s = {
      ...PORT_SPOT,
      id: p.id,
      name: p.name,
      facing,
      exposure: 0.45,
      depth: (x) => Math.min(12, Math.max(3, 3.2 + 0.17 * x + 0.4 * Math.sin(x * 0.4))),
      bottom: zones([
        [0, 7, 'roca'],
        [12, 22, 'posidonia'],
        [30, 34, 'roca'],
      ]),
      lights: [],
      hotspots: [7, 12, 22, 30, 34],
      description: tx('Por dentro del espigón: agua tranquila, pie de escollera y algueros.', 'Inside the pier: calm water, rocks at the foot and weed beds.'),
    };
  } else {
    s = {
      ...PORT_SPOT,
      id: p.id,
      name: p.name,
      facing,
      exposure: p.side === 'punta' ? 1 : 0.85,
      depth: (x) => Math.min(24, Math.max(5, 5.5 + 0.3 * x + 0.6 * Math.sin(x * 0.3))),
      bottom: zones([
        [0, 10, 'roca'],
        [15, 38, 'posidonia'],
        [44, 48, 'roca'],
      ]),
      lights: [],
      hotspots: [10, 15, 38, 44],
      description: tx('Mar abierto: más fondo y calamares más grandes, pero el viento y las olas mandan.', 'Open sea: deeper water and bigger squid, but wind and waves rule.'),
    };
  }
  cache.set(p.id, s);
  return s;
}

/** Dirección de la corriente en la escena (x a lo largo del muelle, z mar adentro). */
export function currentScene(c: Conditions, spot: Spot = PORT_SPOT): { x: number; z: number } {
  const rel = ((c.currentTo - spot.facing) * Math.PI) / 180;
  return { x: Math.sin(rel), z: Math.cos(rel) };
}

export interface PlaceInfo {
  /** Multiplicador de actividad (≈0.65..1.5). */
  score: number;
  /** Lo apetecible que se ve el sitio teniendo en cuenta también el viento (para pintar el pasto). */
  overall: number;
  /** Calamares más grandes (mar abierto). */
  sizeMul: number;
  hints: string[];
}

/**
 * Lo bueno que es un puesto con estas condiciones:
 * - Si la corriente empuja el agua contra tu orilla, arrastra el pasto hacia ti; si se lo lleva, se va.
 * - De noche, la luz de las farolas del muelle concentra el pasto.
 * - En las puntas pasa mucha corriente y calamar de paso.
 * - Fuera hay más fondo y piezas mayores, pero el viento de cara lo estropea (cuenta en la simulación).
 */
export function placeInfo(p: Place, c: Conditions): PlaceInfo {
  const cur = currentScene(c);
  // Hacia dónde mira, en el marco del puerto (los sitios de costa tienen su propio rumbo).
  const ang = ((placeSpot(p).facing - PORT_SPOT.facing) * Math.PI) / 180;
  const nx = Math.sin(ang);
  const nz = Math.cos(ang);
  // > 0: el agua viene hacia tu orilla.
  const toward = -(cur.x * nx + cur.z * nz) * Math.min(1, c.currentKn / 0.6);
  const hints: string[] = [];
  let score = 1;
  if (toward > 0.25) {
    score += 0.25 * toward;
    hints.push(tx('La corriente empuja el pasto hacia tu orilla', 'The current pushes baitfish towards your bank'));
  } else if (toward < -0.25) {
    score += 0.12 * toward;
    hints.push(tx('La corriente se lleva el pasto mar adentro', 'The current carries baitfish away'));
  }
  if (p.side === 'muelle') {
    const lamp = c.night * 0.22 * Math.max(...QUAY_LAMPS.map((l) => Math.exp(-(((p.x - l) / 5) ** 2))));
    score += lamp;
    if (lamp > 0.08) hints.push(tx('Junto a una farola: de noche el pasto se junta en la luz', 'Next to a lamp post: at night baitfish gather in the light'));
    const seam = 0.1 * Math.exp(-(((p.x - SEAM.x) / 6) ** 2)) * Math.min(1, c.currentKn / 0.4);
    score += seam;
    if (seam > 0.05) hints.push(tx('Frente a la línea de corriente', 'Facing the current seam'));
  }
  if (p.side === 'cala') {
    score += 0.1 * c.twilight;
    hints.push(tx('Praderas de posidonia: el calamar entra a cazar, ojo con engancharte', 'Seagrass meadows: squid come in to hunt, careful not to snag'));
  }
  if (p.side === 'punta' || p.side === 'roca') {
    const k = Math.min(1, c.currentKn / 0.5);
    score += 0.18 * k;
    hints.push(k > 0.4 ? tx('Punta con corriente: calamar de paso', 'Point with current: squid passing through') : tx('Punta del espigón, poca corriente ahora', 'Pier point, little current right now'));
  }
  const wind = onshoreWind(c, placeSpot(p));
  const windF = wind > 15 ? 0.5 : wind > 10 ? 0.78 : 1;
  if (wind > 10) hints.push(tx(`Viento de cara (${wind.toFixed(0)} kn): lances cortos y menos actividad`, `Headwind (${wind.toFixed(0)} kn): shorter casts and less activity`));
  else if (c.windKn > 9 && wind < 6) hints.push(tx('Resguardado del viento', 'Sheltered from the wind'));
  const sizeMul = p.side === 'mar' || p.side === 'punta' || p.side === 'roca' ? 1.3 : 1;
  if (sizeMul > 1) hints.push(tx('Mar abierto: más fondo y calamares más grandes', 'Open sea: deeper and bigger squid'));
  if (!hints.length) hints.push(tx('Nada especial: agua tranquila', 'Nothing special: quiet water'));
  score = Math.max(0.65, Math.min(1.5, score));
  return { score, overall: score * windF * (sizeMul > 1 ? 1.08 : 1), sizeMul, hints };
}
