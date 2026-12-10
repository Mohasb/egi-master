/**
 * Especies de cefalópodos del Mediterráneo.
 * La normativa es orientativa y DEBE revisarse: varía por comunidad autónoma y cambia con el tiempo.
 */
export type SpeciesId =
  | 'loligo'
  | 'alloteuthis'
  | 'sepia'
  | 'octopus'
  | 'todarodes'
  | 'illex'
  | 'eledoneCirrhosa'
  | 'eledoneMoschata'
  | 'sepiola';

export interface LegalSize {
  kind: 'none' | 'weight';
  value?: number; // gramos
  note: string;
}

export interface Species {
  id: SpeciesId;
  common: string;
  latin: string;
  shore: boolean;
  boat: boolean;
  habitat: string;
  /** Rango de peso habitual en gramos. */
  weightG: [number, number];
  /** Peso mediano en costa. */
  medianG: number;
  legal: LegalSize;
  /** Por debajo de este peso la buena práctica es soltarlo (afecta a la reputación). */
  goodPracticeMinG: number;
  /** Actividad relativa por mes (ene..dic) desde costa. */
  seasonShore: number[];
  info: string;
  /** Disponible en la versión actual del juego. */
  enabled: boolean;
}

export const SPECIES: Record<SpeciesId, Species> = {
  loligo: {
    id: 'loligo',
    common: 'Calamar',
    latin: 'Loligo vulgaris',
    shore: true,
    boat: true,
    habitat: 'Puertos, escolleras y fondos mixtos. De noche se acerca a las luces a cazar pasto.',
    weightG: [40, 1500],
    medianG: 180,
    legal: { kind: 'none', note: 'Sin talla mínima estatal fijada (RD 560/1995 la deja «por determinar»). Consulta la normativa de tu comunidad.' },
    goodPracticeMinG: 80,
    seasonShore: [1, 1, 0.9, 0.6, 0.45, 0.3, 0.25, 0.3, 0.45, 0.8, 1, 1],
    info: 'Ataca sobre todo cuando la jibionera cae planeando tras los tirones. Muy activo al atardecer y de noche.',
    enabled: true,
  },
  alloteuthis: {
    id: 'alloteuthis',
    common: 'Chipirón',
    latin: 'Alloteuthis media',
    shore: true,
    boat: true,
    habitat: 'Bancos cerca de la superficie bajo las luces del puerto.',
    weightG: [6, 35],
    medianG: 14,
    legal: { kind: 'none', note: 'Sin talla mínima estatal.' },
    goodPracticeMinG: 0,
    seasonShore: [0.8, 0.8, 0.7, 0.5, 0.4, 0.4, 0.4, 0.5, 0.6, 0.8, 0.9, 0.9],
    info: 'Especie pequeña por naturaleza. No confundir con un calamar joven.',
    enabled: true,
  },
  sepia: {
    id: 'sepia',
    common: 'Sepia',
    latin: 'Sepia officinalis',
    shore: true,
    boat: true,
    habitat: 'Fondos de arena y posidonia. Siempre pegada al fondo; en primavera entra a poca profundidad.',
    weightG: [80, 2500],
    medianG: 450,
    legal: { kind: 'none', note: 'Revisa la normativa autonómica: algunas comunidades fijan peso mínimo.' },
    goodPracticeMinG: 150,
    seasonShore: [0.3, 0.5, 0.9, 1, 1, 0.7, 0.4, 0.3, 0.3, 0.4, 0.4, 0.3],
    info: 'Solo se pesca trabajando la jibionera junto al fondo. Desde barco es rarísima salvo pescando a fondo.',
    enabled: false,
  },
  octopus: {
    id: 'octopus',
    common: 'Pulpo',
    latin: 'Octopus vulgaris',
    shore: true,
    boat: true,
    habitat: 'Roca y piedras con huecos.',
    weightG: [200, 4000],
    medianG: 900,
    legal: { kind: 'weight', value: 1000, note: '1 kg en el Mediterráneo (RD 936/2025), salvo aguas de Baleares. Veda en septiembre en aguas interiores de Andalucía.' },
    goodPracticeMinG: 1000,
    seasonShore: [0.8, 0.8, 0.8, 0.8, 0.9, 1, 1, 1, 0.4, 0.8, 0.8, 0.8],
    info: 'Se agarra al fondo: hay que despegarlo con decisión y sin dar hilo.',
    enabled: false,
  },
  todarodes: {
    id: 'todarodes',
    common: 'Pota',
    latin: 'Todarodes sagittatus',
    shore: false,
    boat: true,
    habitat: 'Aguas profundas; sube de noche hacia las luces del barco.',
    weightG: [200, 2500],
    medianG: 600,
    legal: { kind: 'none', note: 'Sin talla mínima estatal.' },
    goodPracticeMinG: 0,
    seasonShore: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    info: 'Pesca nocturna desde barco con poteras.',
    enabled: false,
  },
  illex: {
    id: 'illex',
    common: 'Pota voladora',
    latin: 'Illex coindetii',
    shore: false,
    boat: true,
    habitat: 'Plataforma y talud, de noche más arriba.',
    weightG: [60, 600],
    medianG: 180,
    legal: { kind: 'none', note: 'Sin talla mínima estatal.' },
    goodPracticeMinG: 0,
    seasonShore: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    info: 'Muy parecida al calamar; se distingue por la forma de las aletas.',
    enabled: false,
  },
  eledoneCirrhosa: {
    id: 'eledoneCirrhosa',
    common: 'Pulpo blanco',
    latin: 'Eledone cirrhosa',
    shore: true,
    boat: true,
    habitat: 'Fondos blandos algo profundos.',
    weightG: [100, 1000],
    medianG: 300,
    legal: { kind: 'none', note: 'Revisa la normativa autonómica.' },
    goodPracticeMinG: 150,
    seasonShore: [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2],
    info: 'Una sola fila de ventosas en cada brazo.',
    enabled: false,
  },
  eledoneMoschata: {
    id: 'eledoneMoschata',
    common: 'Pulpo almizclado',
    latin: 'Eledone moschata',
    shore: true,
    boat: true,
    habitat: 'Arena y fango.',
    weightG: [100, 900],
    medianG: 280,
    legal: { kind: 'none', note: 'Revisa la normativa autonómica.' },
    goodPracticeMinG: 150,
    seasonShore: [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2],
    info: 'Huele a almizcle; manchas oscuras sobre fondo grisáceo.',
    enabled: false,
  },
  sepiola: {
    id: 'sepiola',
    common: 'Sepiola (canana)',
    latin: 'Sepiola spp.',
    shore: true,
    boat: false,
    habitat: 'Se entierra en la arena de día.',
    weightG: [2, 15],
    medianG: 6,
    legal: { kind: 'none', note: 'Sin talla mínima estatal.' },
    goodPracticeMinG: 0,
    seasonShore: [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1],
    info: 'Rarísima con jibionera: pieza de colección.',
    enabled: false,
  },
};

/** Longitud de manto (cm) aproximada a partir del peso, para calamares. */
export function mantleCmFromWeight(id: SpeciesId, weightG: number): number {
  const k = id === 'alloteuthis' ? 0.12 : 0.35;
  const exp = id === 'alloteuthis' ? 2.0 : 2.15;
  return Math.round(Math.pow(weightG / k, 1 / exp) * 10) / 10;
}
