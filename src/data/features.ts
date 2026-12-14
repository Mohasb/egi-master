/**
 * Datos de ejemplo para las pantallas de vista previa («Próximamente»): tripulación, torneos,
 * retos, minijuegos, Mi zona y buzón. Todo inventado: nombres y cifras de muestra, sin personas reales.
 * Cada texto va en los dos idiomas: [español, inglés].
 */
export type Bi = [string, string];

export interface CrewMember {
  name: string;
  role: Bi;
  kg: number;
  online: boolean;
  /** Color del avatar. */
  c: string;
}

export const CLAN = {
  name: 'Los Tintaneros',
  motto: ['Del muelle a la leyenda' , 'From the quay to legend'] as Bi,
  level: 7,
  members: 18,
  max: 30,
  weekKg: 41.6,
  rank: 23,
  flag: { a: '#1d4e89', b: '#f2b33d', c: '#e8eef2' },
};

export const CREW: CrewMember[] = [
  { name: 'Marea_Brava', role: ['Capitana', 'Captain'], kg: 9.4, online: true, c: '#e86a5a' },
  { name: 'ElPulpoPaco', role: ['Contramaestre', 'Bosun'], kg: 7.8, online: true, c: '#4fb38a' },
  { name: 'Nautilus77', role: ['Marinero', 'Sailor'], kg: 6.1, online: false, c: '#5a8fe8' },
  { name: 'Tinta_Fina', role: ['Marinera', 'Sailor'], kg: 5.5, online: true, c: '#c27ae0' },
  { name: 'GrumeteLuis', role: ['Grumete', 'Cabin boy'], kg: 3.2, online: false, c: '#e8b25a' },
];

export interface Friend {
  name: string;
  status: Bi;
  state: 'fishing' | 'boat' | 'online' | 'off';
  c: string;
}
export const FRIENDS: Friend[] = [
  { name: 'Calamarina', status: ['Pescando en la punta rocosa', 'Fishing at the rocky point'], state: 'fishing', c: '#e86a5a' },
  { name: 'BarbaAzul_92', status: ['En barco · a la deriva', 'By boat · drifting'], state: 'boat', c: '#5a8fe8' },
  { name: 'Sepiolo', status: ['En el puerto', 'In the harbour'], state: 'online', c: '#4fb38a' },
  { name: 'LaJibionera', status: ['Hace 2 h', '2 h ago'], state: 'off', c: '#c27ae0' },
];

export interface ClanRank {
  name: string;
  cc: string;
  kg: number;
  flag: [string, string];
  me?: boolean;
}
export const RANKING: ClanRank[] = [
  { name: 'Kraken Club', cc: 'JP', kg: 312.4, flag: ['#c0392b', '#f4ecd2'] },
  { name: 'Os Lulas', cc: 'PT', kg: 288.9, flag: ['#1e7a46', '#f2b33d'] },
  { name: 'Calamari Crew', cc: 'IT', kg: 251.3, flag: ['#2c6fbb', '#e8eef2'] },
  { name: 'Les Seiches', cc: 'FR', kg: 240.0, flag: ['#22355e', '#e86a5a'] },
  { name: 'Ink Raiders', cc: 'GB', kg: 226.7, flag: ['#3b2a6b', '#7fd1ff'] },
  { name: 'Los Tintaneros', cc: 'ES', kg: 41.6, flag: ['#1d4e89', '#f2b33d'], me: true },
];

export interface ChatMsg {
  who: string;
  c: string;
  t: Bi;
  me?: boolean;
  time: string;
}
export const CHAT: ChatMsg[] = [
  { who: 'Marea_Brava', c: '#e86a5a', t: ['¡Esta noche hay luna llena! ¿Quién se apunta al torneo?', 'Full moon tonight! Who is up for the tourney?'], time: '21:04' },
  { who: 'ElPulpoPaco', c: '#4fb38a', t: ['Están entrando en la farola del espigón, con naranja.', 'They are biting by the breakwater lamp, on orange.'], time: '21:06' },
  { who: 'Tú', c: '#f2b33d', t: ['¡Voy para allá con la barca!', 'Heading there by boat!'], me: true, time: '21:07' },
  { who: 'Tinta_Fina', c: '#c27ae0', t: ['Acabo de soltar uno de 400 g. Reputación +3', 'Just released a 400 g one. Reputation +3'], time: '21:09' },
];

export interface Tourney {
  name: Bi;
  when: Bi;
  tackle: 'libre' | 'igualado';
  prize: number;
  entry: number;
  seats: [number, number];
  ic: 'moon' | 'trophy' | 'bolt' | 'flag';
}
export const TOURNEYS: Tourney[] = [
  { name: ['Copa del Muelle', 'Quay Cup'], when: ['Sábado · 20:00', 'Saturday · 20:00'], tackle: 'libre', prize: 2500, entry: 100, seats: [64, 128], ic: 'trophy' },
  { name: ['Relámpago 15 min', '15-min Blitz'], when: ['Cada hora en punto', 'Every hour on the hour'], tackle: 'igualado', prize: 400, entry: 0, seats: [31, 50], ic: 'bolt' },
  { name: ['Liga de Tripulaciones', 'Crew League'], when: ['Toda la semana', 'All week'], tackle: 'libre', prize: 10000, entry: 0, seats: [212, 500], ic: 'flag' },
];

export const LIVE_BOARD: { name: string; kg: number; n: number; c: string }[] = [
  { name: 'Calamarina', kg: 2.84, n: 7, c: '#e86a5a' },
  { name: 'Kraken_Joe', kg: 2.51, n: 6, c: '#5a8fe8' },
  { name: 'Marea_Brava', kg: 2.12, n: 5, c: '#4fb38a' },
  { name: 'Tú', kg: 1.37, n: 3, c: '#f2b33d' },
];

export interface Daily {
  t: Bi;
  done: number;
  goal: number;
  reward: number;
}
export const DAILY: Daily[] = [
  { t: ['Saca 3 calamares con jibionera naranja', 'Land 3 squid with an orange jig'], done: 2, goal: 3, reward: 120 },
  { t: ['Suelta una pieza pequeña', 'Release a small one'], done: 0, goal: 1, reward: 80 },
  { t: ['Pesca en la punta rocosa al anochecer', 'Fish the rocky point at dusk'], done: 0, goal: 1, reward: 150 },
];

export interface MiniGame {
  id: 'ink' | 'runner' | 'reflex' | 'duel' | 'clean';
  name: Bi;
  desc: Bi;
}
export const MINIGAMES: MiniGame[] = [
  { id: 'ink', name: ['¡Esquiva el tintazo!', 'Dodge the ink!'], desc: ['El calamar dispara tinta: muévete a tiempo o acabas negro.', 'The squid shoots ink: move in time or end up black.'] },
  { id: 'runner', name: ['Carrera de calamares', 'Squid run'], desc: ['Nada a toda vela esquivando rocas y algueros.', 'Swim full speed dodging rocks and weed beds.'] },
  { id: 'reflex', name: ['Clavada de reflejos', 'Reflex strike'], desc: ['Toca justo cuando pique. Cada vez más rápido.', 'Tap right on the bite. Faster and faster.'] },
  { id: 'duel', name: ['Duelo con el vecino', 'Neighbour duel'], desc: ['Concurso relámpago contra el de la caña de al lado.', 'A quick contest against the rod next to you.'] },
  { id: 'clean', name: ['Limpia el puerto', 'Clean the harbour'], desc: ['Saca botellas, latas y redes antes de que se acabe el tiempo.', 'Pull out bottles, cans and nets before time runs out.'] },
];

export interface MailItem {
  t: Bi;
  p: Bi;
  date: string;
  gift?: number;
  ic: 'gift' | 'crew' | 'trophy' | 'anchor';
}
export const MAIL: MailItem[] = [
  { t: ['Regalo del capitán', "Captain's gift"], p: ['Por estar entre los primeros grumetes del puerto.', 'For being one of the first deckhands in the harbour.'], date: '14/12', gift: 200, ic: 'gift' },
  { t: ['Llega la Tripulación', 'The Crew is coming'], p: ['Clanes, amigos y chat para pescar juntos de todo el mundo.', 'Clans, friends and chat to fish together worldwide.'], date: '12/12', ic: 'crew' },
  { t: ['Torneo de luna llena', 'Full moon tourney'], p: ['La próxima luna llena, gran concurso nocturno con material igualado.', 'Next full moon, a big night contest with equal tackle.'], date: '10/12', ic: 'trophy' },
  { t: ['Nuevo: mapa de la costa', 'New: coast map'], p: ['Ya puedes elegir entre el puerto, la cala y la punta rocosa.', 'You can now choose the harbour, the cove or the rocky point.'], date: '02/12', ic: 'anchor' },
];

export const ACHIEVEMENTS: { t: Bi; d: Bi }[] = [
  { t: ['Primera tinta', 'First ink'], d: ['Tu primer calamar', 'Your first squid'] },
  { t: ['Mano de seda', 'Silk hands'], d: ['10 capturas sin romper', '10 catches, no break-offs'] },
  { t: ['Guardián del mar', 'Sea guardian'], d: ['Suelta 25 pequeños', 'Release 25 small ones'] },
  { t: ['Puerto limpio', 'Clean harbour'], d: ['Saca 20 piezas de basura', 'Remove 20 pieces of rubbish'] },
  { t: ['Cazador nocturno', 'Night hunter'], d: ['50 capturas de noche', '50 catches at night'] },
  { t: ['El Kraken', 'The Kraken'], d: ['Saca el calamar gigante', 'Land the giant squid'] },
];

/** Packs de la futura tienda de perlas (precios de muestra). */
export const PEARL_PACKS: { n: number; price: string; tag?: Bi }[] = [
  { n: 80, price: '0,99 €' },
  { n: 500, price: '4,99 €', tag: ['Popular', 'Popular'] },
  { n: 1200, price: '9,99 €', tag: ['+20 %', '+20%'] },
];
