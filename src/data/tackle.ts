import { tx, isEn } from '../i18n';
/**
 * Material de pesca.
 * Marcas y modelos reales: el juego es de uso interno. Si se publica, basta con cambiar
 * `brand` y `model` aquí (o activar BRAND_ALIASES) sin tocar nada más.
 * Velocidades de hundimiento, pesos y valores de juego son APROXIMADOS: revisarlos con el grupo.
 */

export type JigType = 'normal' | 'shallow' | 'deep' | 'tiprun';
export type Tier = 'inicio' | 'estandar' | 'premium';

/** Color de la tela (lo que ve el calamar con luz). */
export type Cloth = 'naranja' | 'rosa' | 'oliva' | 'marron' | 'rojo' | 'azul' | 'morado' | 'blanco' | 'verde';
/** Fondo o cinta interior (lo que refleja la luz). */
export type Base = 'dorado' | 'plata' | 'rojo' | 'arcoiris' | 'marmol' | 'keimura' | 'fosforescente';

export interface JigColor {
  cloth: Cloth;
  base: Base;
  name: string;
}

export interface Jig {
  id: string;
  brand: string;
  model: string;
  size: number; // tamaño japonés: 2.5, 3.0, 3.5...
  weightG: number;
  type: JigType;
  /** Segundos que tarda en bajar un metro en caída libre. */
  secPerMeter: number;
  rattle: boolean;
  /** Atracción base (1 = referencia). */
  attraction: number;
  /** Factor de distancia de lance. */
  cast: number;
  /** Calidad de la corona de pinchos (prob. de clavar). */
  hooks: number;
  tier: Tier;
  colors: JigColor[];
}

/** Para publicar sin marcas reales: rellena y activa USE_BRAND_ALIASES. */
export const USE_BRAND_ALIASES = true;
export const BRAND_ALIASES: Record<string, string> = {
  Yamashita: 'Yamashito',
  Shimano: 'Shinamo',
  Daiwa: 'Diawa',
  DTD: 'DID',
  'Yo-Zuri': 'Yo-Suri',
  Duel: 'Duol',
  DUO: 'DOU',
  Tsuriken: 'Tsuriko',
  Caperlan: 'Caperlon',
  'Valley Hill': 'Valey Hill',
};
export const brandName = (b: string) => (USE_BRAND_ALIASES ? BRAND_ALIASES[b] ?? b : b);

/** Nombres de colores en inglés (los modelos y marcas no se traducen). */
const COLOR_EN: Record<string, string> = {
  Azul: 'Blue', Plata: 'Silver', Marrón: 'Brown', Dorado: 'Gold', Morado: 'Purple', Mármol: 'Marble', Rojo: 'Red', Naranja: 'Orange',
  Fosfo: 'Glow', Oliva: 'Olive', Rosa: 'Pink', Arcoíris: 'Rainbow', Sardina: 'Sardine', Verde: 'Green', 'Flash dorado': 'Gold flash', Verdel: 'Mackerel',
};
const colorName = (name: string) => (isEn ? name.split('/').map((p) => COLOR_EN[p] ?? p).join('/') : name);
const C = (cloth: Cloth, base: Base, name: string): JigColor => ({ cloth, base, name: colorName(name) });

export const JIGS: Jig[] = [
  // ---- Inicio ----
  { id: 'caperlan-ebi-s-30', brand: 'Caperlan', model: 'Ebi S', size: 3.0, weightG: 14, type: 'normal', secPerMeter: 3.6, rattle: false, attraction: 0.82, cast: 0.9, hooks: 0.8, tier: 'inicio',
    colors: [C('naranja', 'dorado', 'Naranja/Dorado'), C('rosa', 'plata', 'Rosa/Plata')] },
  { id: 'yozuri-aurieq-30', brand: 'Yo-Zuri', model: 'Aurie-Q', size: 3.0, weightG: 15, type: 'normal', secPerMeter: 3.4, rattle: false, attraction: 0.92, cast: 0.95, hooks: 0.88, tier: 'inicio',
    colors: [C('rosa', 'dorado', 'Rosa/Dorado'), C('oliva', 'plata', 'Oliva/Plata')] },

  // ---- Estándar ----
  { id: 'yozuri-aurieq-rs-35', brand: 'Yo-Zuri', model: 'Aurie-Q RS', size: 3.5, weightG: 20, type: 'normal', secPerMeter: 3.0, rattle: true, attraction: 1.0, cast: 1.0, hooks: 0.9, tier: 'estandar',
    colors: [C('naranja', 'rojo', 'Naranja/Rojo'), C('morado', 'marmol', 'Morado/Mármol')] },
  { id: 'dtd-oita-30', brand: 'DTD', model: 'Original Oita', size: 3.0, weightG: 15.5, type: 'normal', secPerMeter: 3.3, rattle: false, attraction: 1.0, cast: 0.97, hooks: 0.92, tier: 'estandar',
    colors: [C('marron', 'dorado', 'Marrón/Dorado'), C('naranja', 'fosforescente', 'Naranja/Fosfo')] },
  { id: 'dtd-wounded-fish-30', brand: 'DTD', model: 'Wounded Fish', size: 3.0, weightG: 15, type: 'normal', secPerMeter: 3.2, rattle: false, attraction: 1.02, cast: 0.97, hooks: 0.92, tier: 'estandar',
    colors: [C('azul', 'plata', 'Sardina'), C('verde', 'arcoiris', 'Verdel')] },
  { id: 'dtd-ballistic-25', brand: 'DTD', model: 'Ballistic', size: 2.5, weightG: 11, type: 'normal', secPerMeter: 4.0, rattle: false, attraction: 0.98, cast: 0.88, hooks: 0.9, tier: 'estandar',
    colors: [C('rosa', 'keimura', 'Rosa/Keimura')] },
  { id: 'duo-egimasa-kai-shallow-30', brand: 'DUO', model: 'Egimasa Kai Shallow', size: 3.0, weightG: 14, type: 'shallow', secPerMeter: 6.5, rattle: false, attraction: 1.02, cast: 0.95, hooks: 0.92, tier: 'estandar',
    colors: [C('oliva', 'dorado', 'Oliva/Dorado'), C('rosa', 'marmol', 'Rosa/Mármol')] },
  { id: 'duo-egimasa-kai-35', brand: 'DUO', model: 'Egimasa Kai', size: 3.5, weightG: 20, type: 'normal', secPerMeter: 3.1, rattle: false, attraction: 1.03, cast: 1.02, hooks: 0.93, tier: 'estandar',
    colors: [C('naranja', 'dorado', 'Naranja/Dorado')] },
  { id: 'duo-egimasa-kai-deep-35', brand: 'DUO', model: 'Egimasa Kai Deep', size: 3.5, weightG: 23, type: 'deep', secPerMeter: 2.1, rattle: false, attraction: 1.0, cast: 1.05, hooks: 0.93, tier: 'estandar',
    colors: [C('rojo', 'rojo', 'Rojo/Rojo')] },
  { id: 'tsuriken-egista-light-shallow-22', brand: 'Tsuriken', model: 'Egista Light Shallow', size: 2.2, weightG: 8, type: 'shallow', secPerMeter: 7.4, rattle: false, attraction: 0.97, cast: 0.8, hooks: 0.9, tier: 'estandar',
    colors: [C('rosa', 'plata', 'Rosa/Plata')] },
  { id: 'duel-ezq-magnet-tg-30', brand: 'Duel', model: 'EZ-Q Magnet Tungsten', size: 3.0, weightG: 17, type: 'deep', secPerMeter: 2.4, rattle: false, attraction: 1.0, cast: 1.08, hooks: 0.92, tier: 'estandar',
    colors: [C('naranja', 'keimura', 'Naranja/Keimura')] },

  { id: 'yamashita-egi-q-live-35', brand: 'Yamashita', model: 'Egi-Q Live', size: 3.5, weightG: 20, type: 'normal', secPerMeter: 3.0, rattle: false, attraction: 1.06, cast: 1.03, hooks: 0.94, tier: 'estandar',
    colors: [C('verde', 'keimura', 'Verde/Keimura'), C('azul', 'fosforescente', 'Azul/Fosfo')] },
  { id: 'duel-ezq-cast-rattle-30', brand: 'Duel', model: 'EZ-Q Cast Rattle', size: 3.0, weightG: 16, type: 'normal', secPerMeter: 3.2, rattle: true, attraction: 1.05, cast: 1.06, hooks: 0.93, tier: 'estandar',
    colors: [C('rosa', 'fosforescente', 'Rosa/Fosfo'), C('marron', 'plata', 'Marrón/Plata')] },

  // ---- Premium (pescan más y llegan más lejos) ----
  { id: 'yamashita-egioh-k-35', brand: 'Yamashita', model: 'Egi-Oh K', size: 3.5, weightG: 20, type: 'normal', secPerMeter: 3.0, rattle: false, attraction: 1.18, cast: 1.1, hooks: 0.97, tier: 'premium',
    colors: [C('naranja', 'keimura', 'Naranja/Keimura'), C('marron', 'dorado', 'Marrón/Dorado'), C('rosa', 'marmol', 'Rosa/Mármol')] },
  { id: 'yamashita-egioh-k-shallow-35', brand: 'Yamashita', model: 'Egi-Oh K Shallow', size: 3.5, weightG: 18, type: 'shallow', secPerMeter: 6.0, rattle: false, attraction: 1.16, cast: 1.08, hooks: 0.97, tier: 'premium',
    colors: [C('oliva', 'dorado', 'Oliva/Dorado')] },
  { id: 'yamashita-egi-sutte-25', brand: 'Yamashita', model: 'Egi Sutte', size: 2.5, weightG: 10, type: 'normal', secPerMeter: 4.2, rattle: false, attraction: 1.12, cast: 0.92, hooks: 0.96, tier: 'premium',
    colors: [C('rosa', 'arcoiris', 'Rosa/Arcoíris')] },
  { id: 'yamashita-naory-rf-35', brand: 'Yamashita', model: 'Naory RF', size: 3.5, weightG: 20, type: 'normal', secPerMeter: 3.1, rattle: true, attraction: 1.17, cast: 1.08, hooks: 0.97, tier: 'premium',
    colors: [C('morado', 'rojo', 'Morado/Rojo')] },
  { id: 'daiwa-emeraldas-peak-35', brand: 'Daiwa', model: 'Emeraldas Peak', size: 3.5, weightG: 20.5, type: 'normal', secPerMeter: 3.0, rattle: false, attraction: 1.17, cast: 1.12, hooks: 0.97, tier: 'premium',
    colors: [C('naranja', 'dorado', 'Naranja/Dorado'), C('azul', 'plata', 'Azul/Plata')] },
  { id: 'daiwa-emeraldas-nude-35', brand: 'Daiwa', model: 'Emeraldas Nude', size: 3.5, weightG: 20, type: 'normal', secPerMeter: 3.2, rattle: false, attraction: 1.15, cast: 1.1, hooks: 0.96, tier: 'premium',
    colors: [C('blanco', 'keimura', 'Nude Keimura')] },
  { id: 'daiwa-emeraldas-stay-35', brand: 'Daiwa', model: 'Emeraldas Stay', size: 3.5, weightG: 21, type: 'normal', secPerMeter: 2.9, rattle: true, attraction: 1.15, cast: 1.1, hooks: 0.96, tier: 'premium',
    colors: [C('rosa', 'dorado', 'Rosa/Dorado')] },
  { id: 'shimano-sephia-clinch-fb-35', brand: 'Shimano', model: 'Sephia Clinch Flash Boost', size: 3.5, weightG: 19.5, type: 'normal', secPerMeter: 3.0, rattle: false, attraction: 1.18, cast: 1.12, hooks: 0.97, tier: 'premium',
    colors: [C('naranja', 'plata', 'Naranja/Flash'), C('verde', 'dorado', 'Verde/Flash dorado')] },
  { id: 'shimano-sephia-clinch-jb-35', brand: 'Shimano', model: 'Sephia Clinch Jet Boost', size: 3.5, weightG: 21, type: 'normal', secPerMeter: 2.8, rattle: false, attraction: 1.16, cast: 1.15, hooks: 0.97, tier: 'premium',
    colors: [C('rosa', 'keimura', 'Rosa/Keimura')] },

  { id: 'daiwa-emeraldas-rattle-35', brand: 'Daiwa', model: 'Emeraldas Rattle Type S', size: 3.5, weightG: 21, type: 'normal', secPerMeter: 3.0, rattle: true, attraction: 1.2, cast: 1.12, hooks: 0.97, tier: 'premium',
    colors: [C('morado', 'keimura', 'Morado/Keimura'), C('rojo', 'fosforescente', 'Rojo/Fosfo')] },
  { id: 'yamashita-egioh-k-deep-35', brand: 'Yamashita', model: 'Egi-Oh K Deep', size: 3.5, weightG: 24, type: 'deep', secPerMeter: 2.0, rattle: false, attraction: 1.16, cast: 1.12, hooks: 0.97, tier: 'premium',
    colors: [C('naranja', 'marmol', 'Naranja/Mármol')] },

  // ---- Tip run (barco, fases siguientes) ----
  { id: 'yamashita-egioh-tr-35', brand: 'Yamashita', model: 'Egi-Oh TR', size: 3.5, weightG: 30, type: 'tiprun', secPerMeter: 1.5, rattle: false, attraction: 1.15, cast: 1.0, hooks: 0.97, tier: 'premium',
    colors: [C('rojo', 'rojo', 'Rojo/Rojo')] },
  { id: 'shimano-sephia-tr-clinch-35', brand: 'Shimano', model: 'Sephia TR Clinch Flash Boost', size: 3.5, weightG: 30, type: 'tiprun', secPerMeter: 1.5, rattle: false, attraction: 1.15, cast: 1.0, hooks: 0.97, tier: 'premium',
    colors: [C('naranja', 'dorado', 'Naranja/Dorado')] },
  { id: 'yozuri-egi-ebi-q-tr-35', brand: 'Yo-Zuri', model: 'Egi Ebi Q TR', size: 3.5, weightG: 30, type: 'tiprun', secPerMeter: 1.6, rattle: false, attraction: 1.0, cast: 1.0, hooks: 0.9, tier: 'estandar',
    colors: [C('rosa', 'dorado', 'Rosa/Dorado')] },
  { id: 'tsuriken-egista-tr-35', brand: 'Tsuriken', model: 'Egista TR', size: 3.5, weightG: 30, type: 'tiprun', secPerMeter: 1.6, rattle: false, attraction: 1.0, cast: 1.0, hooks: 0.9, tier: 'estandar',
    colors: [C('naranja', 'rojo', 'Naranja/Rojo')] },
  { id: 'valleyhill-squid-seeker-30', brand: 'Valley Hill', model: 'Squid Seeker', size: 3.0, weightG: 30, type: 'tiprun', secPerMeter: 1.6, rattle: false, attraction: 1.04, cast: 1.0, hooks: 0.93, tier: 'estandar',
    colors: [C('morado', 'marmol', 'Morado/Mármol')] },
];

export interface MainLine {
  id: string;
  name: string;
  pe: number;
  breakKg: number;
  cast: number;
  multicolor: boolean;
  /** Precio en la tienda (doblones). Sin precio: de serie, ya la tienes. */
  price?: number;
  /** Frase de la tienda. */
  desc?: string;
}

export const LINES: MainLine[] = [
  { id: 'pe06', name: tx('Trenzado PE 0.6 multicolor', 'PE 0.6 multicolour braid'), pe: 0.6, breakKg: 5.4, cast: 1.05, multicolor: true },
  { id: 'pe08', name: tx('Trenzado PE 0.8 multicolor', 'PE 0.8 multicolour braid'), pe: 0.8, breakKg: 7.0, cast: 1.0, multicolor: true },
  { id: 'pe10', name: tx('Trenzado PE 1.0 verde', 'PE 1.0 green braid'), pe: 1.0, breakKg: 8.6, cast: 0.95, multicolor: false },
  { id: 'pe06x8', name: tx('Trenzado PE 0.6 X8 de competición', 'PE 0.6 X8 tournament braid'), pe: 0.6, breakKg: 6.4, cast: 1.1, multicolor: true, price: 450,
    desc: tx('Ocho hilos, finísimo y fuerte: la jibionera vuela más lejos sin perder resistencia.', 'Eight strands, very thin and strong: the jig flies further without losing strength.') },
  { id: 'pe12', name: tx('Trenzado PE 1.2 antienganches', 'PE 1.2 snag-proof braid'), pe: 1.2, breakKg: 10.4, cast: 0.9, multicolor: false, price: 300,
    desc: tx('Gordo como un cabo de amarre: lanza menos, pero las piedras ya no te roban tantas jibioneras.', 'Thick as a mooring line: casts shorter, but rocks steal fewer jigs.') },
];

export interface Leader {
  id: string;
  name: string;
  material: 'fluorocarbono' | 'nailon';
  breakKg: number;
  /** Penalización por visibilidad (1 = invisible). */
  stealth: number;
  /** Precio en la tienda (doblones). Sin precio: de serie, ya lo tienes. */
  price?: number;
  desc?: string;
}

export const LEADERS: Leader[] = [
  { id: 'fc20', name: tx('Fluorocarbono #2 (0.235 mm)', 'Fluorocarbon #2 (0.235 mm)'), material: 'fluorocarbono', breakKg: 3.6, stealth: 1.0 },
  { id: 'fc25', name: tx('Fluorocarbono #2.5 (0.26 mm)', 'Fluorocarbon #2.5 (0.26 mm)'), material: 'fluorocarbono', breakKg: 4.5, stealth: 0.98 },
  { id: 'fc30', name: tx('Fluorocarbono #3 (0.285 mm)', 'Fluorocarbon #3 (0.285 mm)'), material: 'fluorocarbono', breakKg: 5.4, stealth: 0.95 },
  { id: 'ny25', name: tx('Nailon #2.5 (0.26 mm)', 'Nylon #2.5 (0.26 mm)'), material: 'nailon', breakKg: 4.2, stealth: 0.9 },
  { id: 'fc22p', name: tx('Fluorocarbono invisible #2.2 (0.25 mm)', 'Invisible fluorocarbon #2.2 (0.25 mm)'), material: 'fluorocarbono', breakKg: 4.6, stealth: 1.0, price: 380,
    desc: tx('Ni el calamar más listo lo ve, y aguanta como uno del #2.5. El Capitán lo llama «hilo fantasma».', 'Even the smartest squid cannot see it, and it holds like a #2.5. The Captain calls it "ghost line".') },
  { id: 'fc35', name: tx('Fluorocarbono #3.5 (0.31 mm)', 'Fluorocarbon #3.5 (0.31 mm)'), material: 'fluorocarbono', breakKg: 6.4, stealth: 0.92, price: 220,
    desc: tx('Para pescar entre piedras y algas: resiste mucho, aunque se ve un poco más.', 'For fishing among rocks and weed: very strong, though a bit more visible.') },
];

export type StarliteColor = 'verde' | 'amarillo' | 'rojo' | 'azul';

export interface Tackle {
  jig: Jig;
  color: JigColor;
  line: MainLine;
  leader: Leader;
  leaderLen: number; // metros
  drag: number; // kg
  starlite: StarliteColor;
}

export function getJig(id: string): Jig {
  return JIGS.find((j) => j.id === id) ?? JIGS[0];
}

export function defaultTackle(): Tackle {
  const jig = getJig('yozuri-aurieq-rs-35');
  return { jig, color: jig.colors[0], line: LINES[1], leader: LEADERS[1], leaderLen: 2.0, drag: 0.5, starlite: 'verde' };
}

/**
 * Lo bien que encaja un color con las condiciones (reglas clásicas del eging):
 * - Fondo dorado: aguas turbias y días nublados, todoterreno.
 * - Plata/arcoíris: agua clara y sol.
 * - Rojo: noche cerrada y profundidad.
 * - Mármol: noches con luna.
 * - Keimura (UV): amanecer, atardecer y agua turbia.
 * - Fosforescente: noche sin luna.
 * - Telas naranja/rosa: noche y agua turbia. Oliva/marrón: agua clara y día.
 */
export function colorMatch(color: JigColor, c: { night: number; twilight: number; clarity: number; moonIllum: number; cloud: number }): number {
  const day = Math.max(0, 1 - c.night - c.twilight);
  const turbid = 1 - c.clarity;
  let base = 0;
  switch (color.base) {
    case 'dorado': base = 0.6 + 0.4 * Math.max(turbid, c.cloud); break;
    case 'plata': base = 0.4 + 0.6 * day * c.clarity; break;
    case 'arcoiris': base = 0.4 + 0.6 * day * c.clarity; break;
    case 'rojo': base = 0.4 + 0.6 * c.night * (1 - c.moonIllum * 0.5); break;
    case 'marmol': base = 0.4 + 0.6 * c.night * c.moonIllum; break;
    case 'keimura': base = 0.45 + 0.55 * Math.max(c.twilight * 1.2, turbid); break;
    case 'fosforescente': base = 0.35 + 0.65 * c.night * (1 - c.moonIllum); break;
  }
  let cloth = 0;
  switch (color.cloth) {
    case 'naranja': case 'rosa': cloth = 0.6 + 0.4 * Math.max(c.night, turbid); break;
    case 'oliva': case 'marron': case 'verde': cloth = 0.6 + 0.4 * day * c.clarity; break;
    case 'rojo': case 'morado': cloth = 0.6 + 0.4 * c.night; break;
    case 'azul': case 'blanco': cloth = 0.6 + 0.4 * (day + c.twilight) * c.clarity; break;
  }
  // 0.75 .. 1.25 aprox.
  return 0.55 + 0.35 * base + 0.35 * cloth;
}
