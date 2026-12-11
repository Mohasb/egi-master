import { RIG } from '../config/game';
import { tx } from '../i18n';

export type BottomType = 'roca' | 'arena' | 'posidonia';

export interface LightPool {
  /** Distancia desde el muelle (m) y anchura del halo bajo el agua. */
  x: number;
  radius: number;
}

export interface Spot {
  id: string;
  name: string;
  kind: 'costa' | 'barco';
  /** Rumbo hacia el que mira el pescador (grados). Sirve para saber si el viento es de cara. */
  facing: number;
  /** Cuánto le afecta el viento/oleaje (0 = totalmente resguardado, 1 = expuesto). */
  exposure: number;
  maxCast: number;
  tipX: number;
  tipH: number;
  depth(x: number): number;
  bottom(x: number): BottomType;
  lights: LightPool[];
  /** Bordes de piedras y algueros: donde más se arrima el calamar a cazar. */
  hotspots: number[];
  /** Fondo mixto (piedras/algas): hay peligro de enroque. */
  mixed: boolean;
  description: string;
}

const PORT_BOTTOM: [number, number, BottomType][] = [
  [0, 6, 'roca'], // pie de la escollera del muelle
  [14, 19, 'roca'],
  [26, 35, 'posidonia'],
  [35, 39, 'roca'],
  [48, 57, 'posidonia'],
];

/** Dársena del puerto, de noche con farolas. Primer spot del prototipo. */
export const PORT_SPOT: Spot = {
  id: 'puerto-darsena',
  name: tx('Puerto · Dársena de las farolas', 'Harbour · Lamp-post basin'),
  kind: 'costa',
  facing: 200,
  exposure: 0.35,
  maxCast: 60,
  tipX: RIG.tipForward,
  tipH: RIG.tipHeight,
  depth(x: number) {
    const base = 3.5 + 0.16 * x;
    const bumps = 0.5 * Math.sin(x * 0.35) + 0.3 * Math.sin(x * 0.9 + 1.3);
    return Math.min(11, Math.max(2.5, base + bumps * Math.min(1, x / 10)));
  },
  // Fondo mixto: escollera, piedras sueltas, arena y manchas de alguero (posidonia).
  bottom(x: number) {
    for (const [a, b, t] of PORT_BOTTOM) if (x >= a && x < b) return t;
    return 'arena';
  },
  lights: [
    { x: 4, radius: 9 },
    { x: 10, radius: 7 },
  ],
  mixed: true,
  hotspots: [6, 14, 19, 26, 35, 39, 48, 57],
  description: tx('Agua resguardada y farolas que atraen el pasto. Fondo mixto con piedras y algueros: ojo con los enroques.', 'Sheltered water and street lamps that draw in baitfish. Mixed bottom with rocks and weed beds: watch out for snags.'),
};

/** ¿Cuánta luz de farola hay en un punto (0..1)? Solo cuenta de noche. */
export function lampLight(spot: Spot, x: number, depth: number): number {
  let l = 0;
  for (const p of spot.lights) {
    const d = Math.hypot(x - p.x, depth * 1.4);
    l = Math.max(l, Math.max(0, 1 - d / p.radius));
  }
  return l;
}
