import { COAST_PLACES, type Place } from './quay';
import { tx } from '../i18n';

export type CoastKind = 'puerto' | 'cala' | 'punta' | 'playa' | 'barco';

/** Un sitio del mapa de la costa. */
export interface CoastSpot {
  id: string;
  name: string;
  kind: CoastKind;
  /** Posición en el mapa (0..100 a lo ancho, 0..140 de arriba abajo). */
  mx: number;
  my: number;
  desc: string;
  /** Puesto donde se pesca (solo cala y punta; el puerto tiene su propia vista con 31 puestos). */
  place?: Place;
  /** Modalidad de barco. */
  boat?: string;
}

const cala = COAST_PLACES.find((p) => p.side === 'cala')!;
const punta = COAST_PLACES.find((p) => p.side === 'roca')!;

export const COAST_SPOTS: CoastSpot[] = [
  {
    id: 'puerto',
    name: tx('Puerto de las Farolas', 'Lamp-post Harbour'),
    kind: 'puerto',
    mx: 52,
    my: 92,
    desc: tx('Muelle con farolas y dos espigones (faro verde y faro rojo): 31 puestos, por dentro y por fuera.', 'Quay with street lamps and two piers (green and red lighthouse): 31 spots, inside and outside.'),
  },
  {
    id: cala.id,
    name: cala.name,
    kind: 'cala',
    mx: 20,
    my: 84,
    place: cala,
    desc: tx('Cala resguardada con grandes praderas de posidonia. Agua tranquila; el calamar entra a cazar al atardecer.', 'Sheltered cove with big seagrass meadows. Calm water; squid come in to hunt at dusk.'),
  },
  {
    id: punta.id,
    name: punta.name,
    kind: 'punta',
    mx: 84,
    my: 74,
    place: punta,
    desc: tx('Punta expuesta con mucho fondo y corriente. Calamares más grandes, pero el viento y las olas mandan.', 'Exposed point with deep water and current. Bigger squid, but wind and waves are in charge.'),
  },
];
