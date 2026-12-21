/**
 * Tesoros del fondo: objetos raros y cofres que se ven en el fondo bajo el barco y que se pueden enganchar
 * con el aparejo al arrastrarlo por encima. Los objetos raros van a la vitrina (cuaderno) y el anticuario
 * del puerto paga algo por verlos; el cofre trae doblones (casi siempre pocos, muy de vez en cuando un buen pellizco).
 */
import { tx } from '../i18n';

export type RelicId = 'cofre' | 'anfora' | 'ancla' | 'mensaje' | 'casco' | 'brujula' | 'catalejo';

export interface Relic {
  id: RelicId;
  name: string;
  /** Subtítulo de la ficha (con gracia). */
  tag: string;
  text: string;
  /** Peso aparente dentro del agua (g): lo que se nota en la caña al subirlo. */
  weightG: number;
  /** Doblones que paga el anticuario (el cofre va aparte: chestPrize). */
  coins: readonly [number, number];
  /** Probabilidad relativa entre los objetos raros (el cofre no entra en este sorteo). */
  w: number;
  /** Tamaño aproximado (m) para dibujarlo en el fondo. */
  sizeM: number;
}

export const RELICS: Record<RelicId, Relic> = {
  cofre: {
    id: 'cofre', name: tx('Cofre del fondo', 'Sunken chest'), tag: tx('Tachuelas, verdín y algo que tintinea', 'Studs, slime and something that jingles'),
    text: tx('Un cofre de madera con herrajes comidos por el salitre. Pesa como un remordimiento.', 'A wooden chest with salt-eaten fittings. Heavy as a bad conscience.'),
    weightG: 2600, coins: [50, 400], w: 0, sizeM: 0.7,
  },
  anfora: {
    id: 'anfora', name: tx('Ánfora antigua', 'Ancient amphora'), tag: tx('Vino de hace dos mil años (ya no se puede beber)', 'Two-thousand-year-old wine (no longer drinkable)'),
    text: tx('Barro cocido, dos asas y un pulpo de inquilino que se ha mudado ofendido.', 'Fired clay, two handles and an octopus tenant who moved out in a huff.'),
    weightG: 1800, coins: [70, 130], w: 2, sizeM: 0.65,
  },
  ancla: {
    id: 'ancla', name: tx('Ancla vieja', 'Old anchor'), tag: tx('De cuando los barcos tenían bigote', 'From when ships had moustaches'),
    text: tx('Hierro forjado, una uña doblada y más caracolillos que un paseo marítimo.', 'Wrought iron, one bent fluke and more barnacles than a seaside promenade.'),
    weightG: 2400, coins: [40, 80], w: 2.5, sizeM: 0.85,
  },
  mensaje: {
    id: 'mensaje', name: tx('Botella con mensaje', 'Message in a bottle'), tag: tx('Correo marítimo, entrega con retraso', 'Sea mail, delivered a little late'),
    text: tx('Cristal verde, tapón de corcho y un papel enrollado dentro.', 'Green glass, a cork stopper and a rolled-up note inside.'),
    weightG: 500, coins: [25, 50], w: 3, sizeM: 0.32,
  },
  casco: {
    id: 'casco', name: tx('Casco de buzo', 'Diving helmet'), tag: tx('Latón, tornillos y cero sentido del humor', 'Brass, bolts and zero sense of humour'),
    text: tx('Un casco de escafandra con tres ojos de buey. Dentro vive un cangrejo que no paga alquiler.', 'A hard-hat diving helmet with three portholes. A crab lives inside rent-free.'),
    weightG: 2100, coins: [90, 160], w: 1, sizeM: 0.5,
  },
  brujula: {
    id: 'brujula', name: tx('Brújula de latón', 'Brass compass'), tag: tx('Apunta al norte... más o menos', 'Points north... ish'),
    text: tx('La aguja todavía tiembla. El Capitán jura que señala hacia su taberna favorita.', 'The needle still twitches. The Captain swears it points to the best tavern in port.'),
    weightG: 350, coins: [45, 90], w: 1.6, sizeM: 0.26,
  },
  catalejo: {
    id: 'catalejo', name: tx('Catalejo pirata', 'Pirate spyglass'), tag: tx('Para ver tierra antes que nadie', 'To spot land before anyone else'),
    text: tx('Tres tramos de latón y una lente rayada. Si miras por él, todo parece más épico.', 'Three brass sections and a scratched lens. Look through it and everything seems more epic.'),
    weightG: 600, coins: [60, 110], w: 1.3, sizeM: 0.45,
  },
};

/** Orden de la vitrina del cuaderno. */
export const RELIC_ORDER: readonly RelicId[] = ['cofre', 'anfora', 'ancla', 'mensaje', 'casco', 'brujula', 'catalejo'];

/** Premio del cofre: normalmente 50..400 (más a menudo poco) y, rarísimo, un tesoro de 600..1000. */
export const CHEST_RANGE = [50, 400] as const;
export const CHEST_JACKPOT = [600, 1000] as const;
export const CHEST_JACKPOT_P = 0.03;

/** Doblones de un cofre a partir de dos números 0..1. */
export function chestPrize(r1: number, r2: number): { coins: number; jackpot: boolean } {
  if (r1 < CHEST_JACKPOT_P) {
    const [a, b] = CHEST_JACKPOT;
    return { coins: Math.round((a + (b - a) * r2) / 10) * 10, jackpot: true };
  }
  const [a, b] = CHEST_RANGE;
  // Sesgado hacia abajo (media ≈ 160): el cofre gordo de verdad es el jackpot.
  return { coins: Math.round((a + (b - a) * Math.pow(r2, 1.6)) / 5) * 5, jackpot: false };
}

/** Doblones por un objeto raro (o por el cofre). */
export function relicCoins(id: RelicId, r1: number, r2: number): number {
  if (id === 'cofre') return chestPrize(r1, r2).coins;
  const [a, b] = RELICS[id].coins;
  return Math.round(a + (b - a) * r2);
}

/** Sorteo de un objeto raro (sin el cofre) con r 0..1. */
export function pickRelic(r: number): RelicId {
  const list = RELIC_ORDER.filter((id) => RELICS[id].w > 0);
  let x = r * list.reduce((s, id) => s + RELICS[id].w, 0);
  for (const id of list) {
    x -= RELICS[id].w;
    if (x <= 0) return id;
  }
  return 'ancla';
}

/** Lo que pone el papel de la botella (se elige con un número 0..1). */
const NOTES: readonly [string, string][] = [
  ['«Si lees esto, el calamar grande está en la tercera piedra. Firmado: un pirata generoso.»', '"If you read this, the big squid is by the third rock. Signed: a generous pirate."'],
  ['«Querida madre: el mar es precioso y el cocinero, un desastre. Manda chorizo.»', '"Dear mother: the sea is beautiful and the cook is a disaster. Send sausage."'],
  ['«Lista de la compra: ron, cuerda, más ron, jibioneras naranjas.»', '"Shopping list: rum, rope, more rum, orange jigs."'],
  ['«A quien la encuentre: no os fiéis del loro. Sabe demasiado.»', '"To whoever finds this: never trust the parrot. It knows too much."'],
  ['«Día 43 sin picar. He empezado a hablar con el plomo. Me contesta.»', '"Day 43 without a bite. I have started talking to the sinker. It answers."'],
];
export function bottleNote(r: number): string {
  const n = NOTES[Math.min(NOTES.length - 1, Math.floor(r * NOTES.length))];
  return tx(n[0], n[1]);
}
