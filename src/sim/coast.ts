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
  /** Aún no se puede pescar aquí. */
  soon?: boolean;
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
  {
    id: 'playa-larga',
    name: tx('Playa Larga', 'Long Beach'),
    kind: 'playa',
    mx: 8,
    my: 112,
    soon: true,
    desc: tx('Pesca desde la arena, de noche y con el agua en calma.', 'Fishing from the sand, at night with calm water.'),
  },
  {
    id: 'bajo-faro',
    name: tx('Bajo del Faro', 'Lighthouse Shoal'),
    kind: 'barco',
    mx: 56,
    my: 40,
    soon: true,
    boat: tx('Pesca a fondo', 'Bottom fishing'),
    desc: tx('En barca, fondeado sobre el bajo: a fondo con jibionera pesada, calamar grande y sepia.', 'By boat, anchored over the shoal: bottom fishing with a heavy jig, big squid and cuttlefish.'),
  },
  {
    id: 'ruta-curri',
    name: tx('Ruta del curri', 'Trolling route'),
    kind: 'barco',
    mx: 26,
    my: 50,
    soon: true,
    boat: tx('Al curri', 'Trolling'),
    desc: tx('En barca, navegando despacio a lo largo de la costa con la jibionera al curri.', 'By boat, sailing slowly along the coast trolling the jig.'),
  },
  {
    id: 'fondeadero',
    name: tx('Fondeadero de la bahía', 'Bay anchorage'),
    kind: 'barco',
    mx: 82,
    my: 22,
    soon: true,
    boat: tx('Con volantín', 'Handline'),
    desc: tx('En barca de noche, con volantín y luz: como se ha hecho siempre.', 'By boat at night, with a handline and a lamp: the traditional way.'),
  },
];
