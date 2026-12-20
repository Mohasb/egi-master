/**
 * Textos de las pantallas del puerto: fichas de los minijuegos del Arcade.
 * Cada texto va en los dos idiomas: [español, inglés].
 */
export type Bi = [string, string];

export interface MiniGame {
  id: 'ink' | 'runner' | 'reflex' | 'clean';
  name: Bi;
  desc: Bi;
}
export const MINIGAMES: MiniGame[] = [
  { id: 'ink', name: ['¡Esquiva el tintazo!', 'Dodge the ink!'], desc: ['El calamar dispara tinta: muévete a tiempo o acabas negro.', 'The squid shoots ink: move in time or end up black.'] },
  { id: 'runner', name: ['Carrera de calamares', 'Squid run'], desc: ['Nada a toda vela esquivando rocas y algueros.', 'Swim full speed dodging rocks and weed beds.'] },
  { id: 'reflex', name: ['Clavada de reflejos', 'Reflex strike'], desc: ['Toca justo cuando pique. Cada vez más rápido.', 'Tap right on the bite. Faster and faster.'] },
  { id: 'clean', name: ['Limpia el puerto', 'Clean the harbour'], desc: ['Saca botellas, latas y redes antes de que se acabe el tiempo.', 'Pull out bottles, cans and nets before time runs out.'] },
];
