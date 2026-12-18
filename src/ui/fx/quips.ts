/**
 * Frases del Capitán Tintanegra para los momentos buenos y los desastres (tono pirata, «arrr, grumete»).
 * Se elige una al azar sin repetir la última de cada grupo.
 */
import { tx } from '../../i18n';
import type { TrashId } from '../../data/economy';

const Q = {
  missed: [
    tx('¿Eso era clavar o saludar a las gaviotas, grumete?', 'Was that a strike or were you waving at the gulls, deckhand?'),
    tx('Se ha llevado la merienda y ni las gracias. Arrr.', 'It took the snack and did not even say thanks. Arrr.'),
    tx('Más lento que un galeón cargado de ron. ¡Clava cuando pique!', 'Slower than a galleon full of rum. Strike when it bites!'),
    tx('Ese calamar se lo va a contar a toda la familia.', 'That squid is going to tell the whole family about you.'),
  ],
  snag: [
    tx('¡Has pescado el fondo del mar! Enhorabuena, pesa un poco.', 'You caught the seabed! Congratulations, it is a bit heavy.'),
    tx('Las piedras también tienen hambre, por lo visto.', 'Seems the rocks are hungry too.'),
    tx('¡Por las barbas de Neptuno! Tirones suaves, que eso no es un calamar.', "By Neptune's beard! Gentle jerks, that is no squid."),
  ],
  lostJig: [
    tx('Otra jibionera para el museo del fondo. Ya tienen colección.', 'Another jig for the seabed museum. They have quite a collection.'),
    tx('Las sirenas te lo agradecen: les encantan los pendientes nuevos.', 'The mermaids thank you: they love new earrings.'),
    tx('Arrr... con lo que costó. Apúntalo en mi cuenta, que tú no tienes.', 'Arrr... and it cost a fortune. Put it on my tab, you have none.'),
  ],
  lineBreak: [
    tx('¡CLONC! El bajo ha sonado como mi rodilla por las mañanas.', 'SNAP! That leader sounded like my knee in the mornings.'),
    tx('Tirabas como para sacar un ancla, grumete. Suave con el freno.', 'You pulled like you were raising an anchor, deckhand. Easy on the drag.'),
  ],
  tear: [
    tx('Se ha ido... dejándote un brazo de recuerdo. Qué detalle.', 'It left... and gave you an arm as a souvenir. How thoughtful.'),
    tx('Cuando se encoge, ¡suelta! No es un pulso, es una pesca.', 'When it tenses, let go! It is fishing, not arm wrestling.'),
  ],
  dropped: [
    tx('Lo ha chupado y lo ha escupido. Ni el calamar quiere tu jibionera.', 'It tasted it and spat it out. Even the squid does not want your jig.'),
    tx('¡Clava, que no es un beso de despedida!', 'Strike! It is not a goodbye kiss!'),
  ],
  unhooked: [
    tx('Hilo flojo, calamar libre. Así es la vida del pirata.', 'Slack line, free squid. Such is the pirate life.'),
  ],
  inkFace: [
    tx('¡JA, JA! ¡Tintazo en toda la cara! Ahora sí pareces un Tintanegra.', 'HA HA! Ink right in the face! Now you look like a true Blackink.'),
    tx('Eso es un calamar enfadado. Sécate, que pareces un pulpo con gafas.', 'That is one angry squid. Wipe it off, you look like an octopus in glasses.'),
    tx('Tinta gratis para escribir tus memorias, grumete.', 'Free ink to write your memoirs, deckhand.'),
  ],
  idle: [
    tx('¿Pescamos o hemos venido a tomar el sol, grumete?', 'Are we fishing or did we come to sunbathe, deckhand?'),
    tx('Los calamares no vienen a domicilio. ¡Lanza!', 'Squid do not deliver. Cast!'),
    tx('Arrr, me estoy haciendo viejo aquí... más viejo, quiero decir.', 'Arrr, I am getting old here... older, I mean.'),
    tx('Desliza hacia arriba y ¡zas!, al agua. No tiene más misterio.', 'Swipe up and splash, into the water. That is all there is to it.'),
  ],
  hookedBig: [
    tx('¡Eso tira como un ballenato! ¡Aguanta, grumete!', 'That pulls like a baby whale! Hold on, deckhand!'),
    tx('¡Por todos los krakens! ¡Ese es grande!', 'By all the krakens! That one is big!'),
  ],
  combo: [
    tx('¡Así se lleva un freno! Me recuerdas a mí de joven. Más guapo yo.', 'That is how you work a drag! You remind me of myself. I was prettier.'),
    tx('¡Baila con él, grumete! ¡Que suene la chicharra!', 'Dance with it, deckhand! Let the ratchet sing!'),
  ],
  rankUp: [
    tx('¡Hasta el loro habla bien de ti!', 'Even the parrot speaks well of you!'),
    tx('En el muelle ya te saludan. Bueno, algunos.', 'People on the quay greet you now. Well, some do.'),
    tx('Sigue así y te dejo tocar mi parche.', 'Keep it up and I will let you touch my eyepatch.'),
  ],
  rankDown: [
    tx('Los vecinos ya esconden sus cubos cuando llegas...', 'The neighbours hide their buckets when you arrive...'),
    tx('Tu fama baja más rápido que una jibionera de 3.5.', 'Your fame sinks faster than a size 3.5 jig.'),
  ],
  releaseSmall: [
    tx('Vuelve con tu madre, chiquitín. Y dile que venga ella.', 'Go back to your mum, little one. And tell her to come.'),
    tx('Bien hecho. Ese no llegaba ni para una tapa.', 'Well done. That one was not even a bar snack.'),
  ],
  release: [
    tx('Al agua otra vez. El mar te lo apunta en la libreta.', 'Back in the water. The sea writes it in your book.'),
    tx('Generoso como un pirata jubilado. Me gusta.', 'Generous as a retired pirate. I like it.'),
  ],
  sell: [
    tx('¡Doblones! El sonido más bonito después de la chicharra.', 'Doubloons! The sweetest sound after the ratchet.'),
    tx('En la lonja ya preguntan por ti, grumete.', 'They are asking for you at the market, deckhand.'),
  ],
  sellTiny: [
    tx('¿Vendes ESO? En la lonja lo van a usar de llavero.', 'You are selling THAT? The market will use it as a keyring.'),
  ],
  record: [
    tx('¡RÉCORD! Esto hay que celebrarlo con ron... o con zumo, que eres menor de pirata.', 'A RECORD! Let us celebrate with rum... or juice, you are an underage pirate.'),
    tx('¡Este va a la pared de la taberna, grumete!', 'This one goes on the tavern wall, deckhand!'),
  ],
  kraken: [
    tx('¡EL KRAKEN! ¡Llevo cuarenta años esperando ver esto! ...Y no he traído la cámara.', 'THE KRAKEN! Forty years I waited to see this! ...And I forgot the camera.'),
  ],
  tutorialDone: [
    tx('Ya eres grumete oficial. No te emociones: el siguiente rango es «grumete con experiencia».', 'You are an official deckhand now. Do not get excited: the next rank is "experienced deckhand".'),
  ],
  neighbourLine: [
    tx('¡Que le has liado el hilo al vecino! Sonríe y disimula.', 'You tangled the neighbour\'s line! Smile and look innocent.'),
  ],
};

export type QuipKey = keyof typeof Q;
const last: Partial<Record<QuipKey, number>> = {};

export function line(k: QuipKey): string {
  const pool = Q[k];
  let i = Math.floor(Math.random() * pool.length);
  if (pool.length > 1 && i === last[k]) i = (i + 1) % pool.length;
  last[k] = i;
  return pool[i];
}

/** Lo que dice el Capitán de cada basura (y una descripción con guasa para la ficha). */
export const TRASH_JOKE: Record<TrashId, { cap: string; tag: string }> = {
  bota: {
    cap: tx('¡Una bota! Si sacas la otra, te las regalo para la boda.', 'A boot! Catch the other one and you have a wedding outfit.'),
    tag: tx('Talla 44, sin dueño, con inquilinos', 'Size 10, no owner, has tenants'),
  },
  lata: {
    cap: tx('Una lata. Al menos no es de sardinas, que se enfadarían los gatos.', 'A can. At least it is not sardines, the cats would be furious.'),
    tag: tx('Sabor original: óxido', 'Original flavour: rust'),
  },
  botella: {
    cap: tx('¿Lleva mensaje dentro? ...No. Qué decepción de mar.', 'Is there a message inside? ...No. What a disappointing sea.'),
    tag: tx('Mensaje dentro: ninguno', 'Message inside: none'),
  },
  bolsa: {
    cap: tx('Una bolsa menos para las tortugas. Hoy eres un héroe, grumete.', 'One less bag for the turtles. Today you are a hero, deckhand.'),
    tag: tx('Peligro para tortugas: neutralizado', 'Turtle threat: neutralised'),
  },
  neumatico: {
    cap: tx('¡Un neumático! Ahora solo te faltan otros tres y un coche.', 'A tyre! Now you only need three more and a car.'),
    tag: tx('Récord de la escollera en peso inútil', 'Breakwater record for useless weight'),
  },
};

/** Clase de la captura según su tamaño dentro de su especie (para el sello de la ficha). */
export function sizeClass(weightG: number, range: [number, number], small: boolean, boss?: boolean): { id: string; name: string } {
  if (boss) return { id: 'legend', name: tx('Leyenda', 'Legend') };
  const k = (weightG - range[0]) / Math.max(1, range[1] - range[0]);
  if (small || k < 0.06) return { id: 'tiny', name: tx('Tamaño llavero', 'Keyring size') };
  if (k < 0.22) return { id: 'snack', name: tx('Tapa de bar', 'Bar snack') };
  if (k < 0.45) return { id: 'meal', name: tx('Ración para dos', 'Dinner for two') };
  if (k < 0.7) return { id: 'beast', name: tx('Bestia del muelle', 'Quay beast') };
  return { id: 'monster', name: tx('Monstruo marino', 'Sea monster') };
}

/** Lo que comenta el Capitán en la ficha según la clase. */
export function cardQuip(cls: string): string {
  switch (cls) {
    case 'legend':
      return line('kraken');
    case 'tiny':
      return tx('Eso no es un calamar, es un aperitivo con ojos. Al agua, que crezca.', 'That is not a squid, it is a snack with eyes. Back it goes, let it grow.');
    case 'snack':
      return tx('Para una tapita con un chorro de limón... o para soltarlo y quedar bien.', 'Good for a little snack with lemon... or release it and look good.');
    case 'meal':
      return tx('¡Arrr, esto ya es una cena decente! Tú decides, grumete.', 'Arrr, now that is a proper dinner! Your call, deckhand.');
    case 'beast':
      return tx('¡Menuda bestia! Media escollera te está mirando con envidia.', 'What a beast! Half the breakwater is staring at you with envy.');
    default:
      return tx('¡POR TODOS LOS KRAKENS! Eso no cabe ni en mi sartén.', 'BY ALL THE KRAKENS! That will not even fit in my pan.');
  }
}
