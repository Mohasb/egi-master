/**
 * Catálogo del barco en la tienda (lógica pura, sin motor 3D): cascos, luces del foco y decoraciones.
 * Todo se paga con doblones del juego. Los precios NO llevan el descuento de reputación (eso es para la
 * tienda de jibioneras del muelle): en el astillero, un barco vale lo que vale.
 *
 * Cómo se suma con el astillero (src/boat/progress.ts):
 *  - El casco da la base: velocidad, giro, estabilidad, bodega y sonda.
 *  - Las mejoras del astillero (motor, sonda, nevera) se SUMAN encima, sea cual sea el casco
 *    (motor +3/+6 de velocidad, nevera +4/+10 piezas, sonda +1/+2 niveles). Al cambiar de casco no se
 *    pierden: el motor y la nevera se pasan al barco nuevo.
 *  - El foco del astillero (luz) sigue siendo la lámpara (minijuego y cuántos bancos arrima); la luz
 *    comprada en la tienda es la bombilla: multiplica el alcance y la fuerza con que arrima.
 */
import { tx } from '../i18n';

export type HullId = 'llaut' | 'mallorqui' | 'lancha' | 'cabina' | 'leyenda';

export interface HullStats {
  /** Velocidad punta (misma unidad que MAX_SPEED_BY_LEVEL: 12 ≈ 23 nudos). */
  speed: number;
  /** Giro: multiplica el ritmo de giro (1 = llaüt). */
  turn: number;
  /** Estabilidad: divide el efecto del temporal y las olas (1 = llaüt; 2 = la mitad). */
  stability: number;
  /** Bodega / nevera: piezas que caben. */
  hold: number;
  /** Nivel de sonda de serie (0 = básica … 3 = la mejor). */
  sonar: number;
}

export interface HullDef {
  id: HullId;
  name: () => string;
  desc: () => string;
  price: number;
  /** Eslora para la ficha (m). */
  length: number;
  stats: HullStats;
}

export const HULLS: HullDef[] = [
  {
    id: 'llaut',
    name: () => tx('Llaüt del abuelo', "Grandpa's llaüt"),
    desc: () => tx('El de toda la vida: madera, una timonera y mucho cariño. Huele a gasoil y a calamar frito.', 'The classic: wood, a tiny wheelhouse and a lot of love. Smells of diesel and fried squid.'),
    price: 0,
    length: 6.4,
    stats: { speed: 12, turn: 1, stability: 1, hold: 6, sonar: 0 },
  },
  {
    id: 'mallorqui',
    name: () => tx('Llaüt mallorquín restaurado', 'Restored Majorcan llaüt'),
    desc: () => tx('Más eslora, madera barnizada y su vela latina recogida. El Capitán dice que así navegaba su bisabuela.', 'Longer, varnished wood and a furled lateen sail. The Captain says his great-grandmother sailed one.'),
    price: 1800,
    length: 7.6,
    stats: { speed: 13, turn: 1.05, stability: 1.2, hold: 8, sonar: 0 },
  },
  {
    id: 'lancha',
    name: () => tx('Lancha de pesca', 'Fishing launch'),
    desc: () => tx('Popa recta, consola central con toldo y un fueraborda que ruge. Gira como una sepia nerviosa.', 'Flat transom, centre console with a T-top and a roaring outboard. Turns like a nervous cuttlefish.'),
    price: 4500,
    length: 7.2,
    stats: { speed: 14.5, turn: 1.3, stability: 1.25, hold: 9, sonar: 1 },
  },
  {
    id: 'cabina',
    name: () => tx('Cabinada Tramontana', 'Tramontana cruiser'),
    desc: () => tx('Cabina de verdad, flybridge y bodega para una boda. Con temporal, ni se despeina.', 'A real cabin, a flybridge and a hold big enough for a wedding. Storms barely ruffle it.'),
    price: 9500,
    length: 8.8,
    stats: { speed: 15, turn: 1.3, stability: 1.5, hold: 12, sonar: 1 },
  },
  {
    id: 'leyenda',
    name: () => tx('La Tintanegra (barco leyenda)', 'The Tintanegra (legend ship)'),
    desc: () => tx('Calamarero de altura con una ristra de focos de proa a popa. Dicen que el Kraken le pide autógrafos.', 'A deep-sea squid jigger with a string of lamps bow to stern. They say the Kraken asks it for autographs.'),
    price: 19000,
    length: 10.4,
    stats: { speed: 16, turn: 1.4, stability: 1.8, hold: 16, sonar: 2 },
  },
];

export type LightId = 'blanca' | 'amarilla' | 'azul' | 'morada' | 'verde';

export interface LightDef {
  id: LightId;
  name: () => string;
  desc: () => string;
  price: number;
  /** Color de la luz (0..1). */
  color: [number, number, number];
  /** Multiplica el alcance del foco (LAMP_RANGE). */
  range: number;
  /** Multiplica lo rápido que arrima los bancos (y un poco las picadas con el foco). */
  pull: number;
}

export const LIGHTS: LightDef[] = [
  { id: 'blanca', name: () => tx('Bombilla blanca', 'White bulb'), desc: () => tx('La de serie. Alumbra, que no es poco.', 'The stock one. It lights things up, which is something.'), price: 0, color: [1, 0.85, 0.55], range: 1, pull: 1 },
  { id: 'amarilla', name: () => tx('Luz amarilla', 'Yellow light'), desc: () => tx('Cálida como una tarde de agosto. Los calamares se arriman un poco antes.', 'Warm as an August evening. Squid come over a bit sooner.'), price: 700, color: [1, 0.8, 0.22], range: 1.12, pull: 1.12 },
  { id: 'azul', name: () => tx('Luz azul', 'Blue light'), desc: () => tx('Se cuela más hondo en el agua. Llega más lejos y arrima con más ganas.', 'Gets deeper into the water. Reaches further and pulls harder.'), price: 1600, color: [0.35, 0.62, 1], range: 1.25, pull: 1.25 },
  { id: 'morada', name: () => tx('Luz morada', 'Purple light'), desc: () => tx('Ambiente de discoteca submarina. Los calamares no saben bailar, pero vienen.', 'Underwater disco vibes. Squid cannot dance, but they show up.'), price: 3200, color: [0.72, 0.38, 1], range: 1.4, pull: 1.4 },
  { id: 'verde', name: () => tx('Luz verde', 'Green light'), desc: () => tx('La de los calamareros de verdad: la que más alcanza y la que más atrae. El Capitán la guarda bajo llave.', 'What real squid boats use: the longest reach and the strongest pull. The Captain keeps his under lock and key.'), price: 6500, color: [0.3, 1, 0.45], range: 1.6, pull: 1.65 },
];

/** Huecos de decoración: de pintura, bandera y mascota se lleva una; los extras se encienden por separado. */
export type DecorSlot = 'paint' | 'flag' | 'pet' | 'extra';

export interface DecorDef {
  id: string;
  slot: DecorSlot;
  name: () => string;
  desc: () => string;
  price: number;
  /** Colores para la ficha (muestra). */
  swatch: string[];
}

export const DECOR: DecorDef[] = [
  { id: 'paint-clasico', slot: 'paint', name: () => tx('Pintura clásica', 'Classic paint'), desc: () => tx('Blanco y azul de puerto. Nunca falla.', 'Harbour white and blue. Never fails.'), price: 0, swatch: ['#f5f0e4', '#1e6fb8', '#b9372b'] },
  { id: 'paint-sol', slot: 'paint', name: () => tx('Amarillo sol', 'Sunshine yellow'), desc: () => tx('Se ve desde la luna. Y desde la lonja.', 'Visible from the moon. And from the fish market.'), price: 250, swatch: ['#f1c33b', '#2a6db0', '#b9372b'] },
  { id: 'paint-menta', slot: 'paint', name: () => tx('Verde menta', 'Mint green'), desc: () => tx('Fresquito, como un granizado en la popa.', 'Cool, like a slushie on the stern.'), price: 300, swatch: ['#bfe8d2', '#1f8a6a', '#7d3e24'] },
  { id: 'paint-granate', slot: 'paint', name: () => tx('Granate y crema', 'Maroon and cream'), desc: () => tx('Elegante. El Capitán se quita el sombrero (y le cae agua).', 'Elegant. The Captain doffs his hat (and water pours out).'), price: 350, swatch: ['#7a1f2b', '#efe3c2', '#1c2738'] },
  { id: 'paint-chicle', slot: 'paint', name: () => tx('Rosa chicle', 'Bubblegum pink'), desc: () => tx('Los rivales se ríen... hasta que ven tu nevera.', 'Rivals laugh... until they see your cool box.'), price: 400, swatch: ['#ffb3cf', '#e0447a', '#2f7fb5'] },
  { id: 'paint-negro', slot: 'paint', name: () => tx('Negro y oro', 'Black and gold'), desc: () => tx('Casco negro, franja dorada. Pinta de pirata con cuenta en el banco.', 'Black hull, gold stripe. A pirate with a bank account.'), price: 900, swatch: ['#1b1d22', '#d9b45a', '#8c1f1f'] },

  { id: 'flag-banderin', slot: 'flag', name: () => tx('Banderín del puerto', 'Harbour pennant'), desc: () => tx('El triangulito de siempre en el tope del mástil.', 'The usual little triangle at the masthead.'), price: 0, swatch: ['#f2c230'] },
  { id: 'flag-cuadros', slot: 'flag', name: () => tx('Bandera a cuadros', 'Chequered flag'), desc: () => tx('Por si alguien duda de quién llega antes al calamar.', 'In case anyone doubts who reaches the squid first.'), price: 300, swatch: ['#111111', '#f6f3ec'] },
  { id: 'flag-pirata', slot: 'flag', name: () => tx('Bandera pirata del Capitán', "The Captain's pirate flag"), desc: () => tx('Calavera y tibias. Te la presta el Capitán Tintanegra si prometes no devolverla.', 'Skull and bones. Captain Tintanegra lends it if you promise never to return it.'), price: 600, swatch: ['#111111', '#f6f3ec'] },

  { id: 'pet-gato', slot: 'pet', name: () => tx('Gato de a bordo', 'Ship cat'), desc: () => tx('Duerme en la proa y vigila cada calamar. Cobra en raspas.', 'Sleeps on the bow and watches every squid. Paid in fish bones.'), price: 400, swatch: ['#e08a3c', '#f6f3ec'] },
  { id: 'pet-loro', slot: 'pet', name: () => tx('Loro pirata', 'Pirate parrot'), desc: () => tx('Repite «¡calamar!» cada vez que picas. Y cuando no, también.', 'Squawks "squid!" every time you get a bite. And when you do not.'), price: 650, swatch: ['#2fb34a', '#e2402f', '#f2c230'] },

  { id: 'extra-flotadores', slot: 'extra', name: () => tx('Flotadores de colores', 'Coloured floats'), desc: () => tx('Boyas de corcho colgando de la borda. Ni flotan mejor, pero qué bonitas.', 'Cork buoys hanging off the rail. They do not float better, but look at them.'), price: 200, swatch: ['#f08a2c', '#f2c230', '#e2402f'] },
  { id: 'extra-empavesado', slot: 'extra', name: () => tx('Empavesado de fiestas', 'Festive bunting'), desc: () => tx('Banderines de señales de proa a popa, como el día de la Virgen del Carmen.', 'Signal pennants bow to stern, like on the fishermen’s feast day.'), price: 350, swatch: ['#e2402f', '#f2c230', '#2f78c4', '#2fb34a'] },
  { id: 'extra-luces', slot: 'extra', name: () => tx('Luces de cadena', 'String lights'), desc: () => tx('Bombillitas de verbena en la borda. De noche, tu barco es la fiesta del puerto.', 'Fairground bulbs along the rail. At night your boat is the harbour party.'), price: 600, swatch: ['#ffd23a', '#ff5aa5', '#3ad1ff'] },
];

export const hullDef = (id: string): HullDef => HULLS.find((h) => h.id === id) ?? HULLS[0];
export const lightDef = (id: string): LightDef => LIGHTS.find((l) => l.id === id) ?? LIGHTS[0];
export const decorDef = (id: string): DecorDef | undefined => DECOR.find((d) => d.id === id);

/** Lo que dan las mejoras del astillero encima de cualquier casco (por nivel 0, 1, 2). */
export const MOTOR_BONUS = [0, 3, 6];
export const NEVERA_BONUS = [0, 4, 10];
/** Umbral de la sonda para marcar calamar por nivel de sonda (más fino con mejor sonda). */
export const SONAR_THRESH_BY_LEVEL = [0.25, 0.15, 0.1, 0.07];
export const SONAR_MAX = 3;
/** Con este nivel de sonda se marcan en el mapa todos los bancos (también en Lobo de Mar). */
export const SONAR_ALL_SCHOOLS = 2;

/** Topes de las barras de la ficha (lo del mejor casco con todo mejorado). */
export const STAT_MAX: HullStats = { speed: 22, turn: 1.4, stability: 1.8, hold: 26, sonar: 3 };

/** Colores de un casco (mismos campos que Livery en gfx/llaut.ts). */
export interface HullColors {
  top: string;
  band: string;
  boot: string;
  bottom: string;
  rail: string;
  inner: string;
  cabin: string;
  roof: string;
  flag: string;
  deck?: string;
}

/** Colores de serie de cada casco (con la pintura clásica). */
export const HULL_COLORS: Record<HullId, HullColors> = {
  llaut: { top: '#f5f0e4', band: '#1e6fb8', boot: '#f2c230', bottom: '#b9372b', rail: '#a8693a', inner: '#dfe9ec', cabin: '#f8f4ea', roof: '#1e6fb8', flag: '#f2c230' },
  mallorqui: { top: '#c08048', band: '#f5f0e4', boot: '#f5f0e4', bottom: '#b9372b', rail: '#7a4a26', inner: '#e9dcc0', cabin: '#f5f0e4', roof: '#a8693a', flag: '#f2c230' },
  lancha: { top: '#f7f7f4', band: '#1d3557', boot: '#e63946', bottom: '#1d3557', rail: '#c0c4c8', inner: '#eef1f3', cabin: '#f7f7f4', roof: '#1d3557', flag: '#e63946', deck: '#e4e0d6' },
  cabina: { top: '#f7f7f4', band: '#2a9d8f', boot: '#f7f7f4', bottom: '#22313f', rail: '#c0c4c8', inner: '#eef1f3', cabin: '#f7f7f4', roof: '#eceae2', flag: '#2a9d8f', deck: '#d9cdb4' },
  leyenda: { top: '#1b1d22', band: '#d9b45a', boot: '#d9b45a', bottom: '#8c1f1f', rail: '#d9b45a', inner: '#e9e4d8', cabin: '#f2eee4', roof: '#8c1f1f', flag: '#d9b45a' },
};

/** Pinturas de la tienda: se ponen encima de los colores del casco. */
export const PAINT_COLORS: Record<string, Partial<HullColors>> = {
  'paint-clasico': {},
  'paint-sol': { top: '#f1c33b', band: '#2a6db0', roof: '#2a6db0', boot: '#f7f2e8', bottom: '#b9372b', flag: '#b9372b' },
  'paint-menta': { top: '#bfe8d2', band: '#1f8a6a', roof: '#1f8a6a', boot: '#f7f2e8', bottom: '#7d3e24', flag: '#1f8a6a' },
  'paint-granate': { top: '#7a1f2b', band: '#efe3c2', roof: '#7a1f2b', boot: '#efe3c2', bottom: '#1c2738', cabin: '#efe3c2', flag: '#efe3c2' },
  'paint-chicle': { top: '#ffb3cf', band: '#e0447a', roof: '#e0447a', boot: '#2f7fb5', bottom: '#2f7fb5', flag: '#e0447a' },
  'paint-negro': { top: '#1b1d22', band: '#d9b45a', roof: '#1b1d22', boot: '#d9b45a', bottom: '#8c1f1f', rail: '#d9b45a', flag: '#d9b45a' },
};

/** Colores finales de un casco con una pintura. */
export function hullColors(hull: string, paint: string): HullColors {
  return { ...HULL_COLORS[hullDef(hull).id], ...(PAINT_COLORS[paint] ?? {}) };
}
