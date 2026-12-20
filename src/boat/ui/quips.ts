/**
 * Frases del barco: el Capitán Tintanegra (tono pirata, «arrr, grumete», nunca ofensivo) y la radio de
 * los otros calamareros (Tío Bartolo y La Morena), que se pican contigo por el canal 16.
 * Cada lista es una bolsa: no repite frase hasta haberlas dicho todas.
 */
import { tx } from '../../i18n';

type Pair = readonly [string, string];

const POOLS = {
  /** Parado mucho rato navegando. */
  idle: [
    ['¿Vamos a pescar o a tomar el sol, grumete? El calamar no se pesca solo.', 'Are we fishing or sunbathing, deckhand? Squid do not catch themselves.'],
    ['Arrr... en mis tiempos ya llevaríamos la nevera llena. Sin sonda. Y sin dientes.', 'Arrr... in my day the cool box would be full by now. No sonar. And no teeth.'],
    ['Mira las gaviotas: ellas saben dónde está el calamar. Y eso que no tienen carnet de patrón.', 'Watch the gulls: they know where the squid are. And they do not even have a skipper licence.'],
    ['Si te quedas aquí parado, Tío Bartolo se lleva todos los calamares. Y luego lo cuenta en el bar.', 'If you just sit here, Uncle Bartolo will take every squid. Then brag about it at the bar.'],
    ['Las manchas doradas del mapa no son queso, grumete. Son calamar.', 'The golden patches on the map are not cheese, deckhand. They are squid.'],
    ['El mar no espera. Bueno, el mar sí espera. Pero el calamar no.', 'The sea waits for no one. Well, the sea does. The squid do not.'],
  ],
  /** Fondeado sin bajar el aparejo. */
  idleAnchor: [
    ['Baja el montaje, grumete: el calamar no va a subir a bordo a pedirlo.', 'Drop the rig, deckhand: the squid will not climb aboard to ask for it.'],
    ['¿Estamos fondeados para pescar o para ver el atardecer? Las dos cosas valen, pero una paga.', 'Did we anchor to fish or to watch the sunset? Both are fine, but only one pays.'],
  ],
  /** Se ha soltado o ha fallado la clavada. */
  miss: [
    ['¡Arrr! Se ha soltado. Ese calamar va a ir contando por ahí que se te ha escapado.', 'Arrr! It got away. That squid will tell all its friends.'],
    ['Tranquilo, grumete. A mí se me escapó uno en el 82 y todavía sueño con él.', 'Easy, deckhand. One got away from me in 82 and I still dream about it.'],
    ['Ese era pequeño. Muy pequeño. Diminuto. (Era enorme.)', 'That one was small. Tiny. Minuscule. (It was huge.)'],
    ['Clava con más alegría, que parece que le pides permiso.', 'Strike like you mean it, you look like you are asking for permission.'],
    ['No pasa nada: el mar está lleno de calamares. Y de excusas.', 'No worries: the sea is full of squid. And of excuses.'],
  ],
  /** Rajado o hilo roto: demasiada fuerza. */
  tear: [
    ['¡Lo has arrancado! Suavecito, grumete: es un calamar, no un ancla.', 'You ripped it off! Gently, deckhand: it is a squid, not an anchor.'],
    ['Demasiada fuerza. El calamar te ha dejado un brazo de recuerdo y se ha ido a urgencias.', 'Too much force. The squid left you an arm as a souvenir and went to hospital.'],
    ['¡Crac! Eso ha sonado a hilo roto y a orgullo roto. Las dos cosas se arreglan.', 'Snap! That sounded like a broken line and a broken ego. Both can be fixed.'],
  ],
  double: [
    ['¡Dos de golpe! Los calamares vienen en pareja, como los calcetines.', 'Two at once! Squid come in pairs, like socks.'],
    ['¡Arrr, esto ya es otra cosa! Sigue así y te hago una estatua en el puerto.', 'Arrr, now we are talking! Keep it up and I will build you a statue in the harbour.'],
    ['¡Doblete! Se habían puesto de acuerdo para morder a la vez.', 'Double! They agreed to bite together.'],
  ],
  triple: [
    ['¡Por las barbas de Neptuno! ¡Uno en cada jibionera!', 'By Neptune’s beard! One on every jig!'],
    ['¡TRIPLETE! Esto hay que contarlo en el bar. Exagerando un poco, como manda la tradición.', 'TRIPLE! We must tell this at the bar. Exaggerating a bit, as tradition demands.'],
    ['Cuarenta años en la mar y se me acaba de caer una lagrimita. Es la brisa. Es la brisa.', 'Forty years at sea and a tear just fell. It is the breeze. Just the breeze.'],
  ],
  kraken: [
    ['¡Que no cunda el pánico! (Yo ya me he escondido en el camarote.)', 'Do not panic! (I am already hiding in the cabin.)'],
    ['¡Es el bicho de las leyendas! ¡Aguanta y no le mires a los ojos!', 'It is the beast from the legends! Hold on and do not look it in the eye!'],
  ],
  big: [
    ['¡Menudo bicharraco! Ese no cabe en la sartén.', 'What a beast! That one will not fit in the pan.'],
    ['¡Eso no es un calamar, es una alfombra!', 'That is not a squid, that is a rug!'],
    ['¡Pedazo de calamar! Habrá que pedirle el carnet de identidad.', 'What a squid! We should check its ID.'],
  ],
  cooler: [
    ['¡La nevera ya no cierra! Me he tenido que sentar encima. Vuelve a puerto a descargar (o amplíala en el astillero).', 'The cool box will not close! I had to sit on it. Head back to port to unload (or upgrade it at the shipyard).'],
    ['Nevera llena, grumete. Un calamar más y empiezo a guardarlos en mi sombrero.', 'Cool box full, deckhand. One more squid and I start keeping them in my hat.'],
  ],
  storm: [
    ['¡Agárrate al timón y a tus doblones!', 'Hold on to the wheel and to your coins!'],
    ['Esto se mueve más que la verbena del puerto.', 'This is rocking more than the harbour fiesta.'],
    ['Tranquilo: he pasado tormentas peores. Una vez. Creo.', 'Relax: I have seen worse storms. Once. I think.'],
  ],
  trash: [
    ['Una bota. Si sale la otra, ya tienes par.', 'A boot. If the other one turns up, you have a pair.'],
    ['Basura fuera del mar: la lonja no la paga, pero los peces te lo agradecen.', 'Junk out of the sea: the market will not pay, but the fish say thanks.'],
  ],
  streak: [
    ['¡Estás en racha, grumete! No toques nada. Ni respires.', 'You are on a roll, deckhand! Touch nothing. Do not even breathe.'],
    ['¡Uno detrás de otro! Los calamares hacen cola para conocerte.', 'One after another! The squid are queueing up to meet you.'],
  ],
  dusk: [
    ['¡Se pone el sol! Hora buena, grumete: ahora el calamar se vuelve loco.', 'Sunset! Prime time, deckhand: now the squid go crazy.'],
  ],
  night: [
    ['Ya es de noche. Si tienes foco, enciéndelo y verás qué fiesta.', 'Night has fallen. If you have a lamp, light it and watch the party.'],
  ],
  /** Foco encendido y algún banco viene. */
  lampOn: [
    ['¡Arrr! Ni las polillas en la verbena del puerto. Tú baja el montaje y deja que vengan solos.', 'Arrr! Not even moths at the harbour fiesta. Drop the rig and let them come to you.'],
    ['Mira la sonda, grumete: van a venir como si hubiéramos abierto una churrería.', 'Watch the sonar, deckhand: they will come as if we had opened a doughnut stand.'],
    ['Luz encendida. Ahora quietecito: si mueves mucho el barco, se espantan.', 'Lamp on. Now keep still: move the boat too much and they will scatter.'],
  ],
  /** Foco encendido de día: casi no hace nada. */
  lampDay: [
    ['¿Un foco a pleno sol? Es como encender una vela en un incendio. Algo hará, pero espera a que oscurezca.', 'A lamp in broad daylight? Like lighting a candle in a bonfire. It helps a bit, but wait for dark.'],
    ['De día el calamar ve la luz igual que tú ves las estrellas a mediodía. Pero bueno, alguno vendrá.', 'By day squid see the lamp like you see stars at noon. Still, a few might come.'],
  ],
  /** Foco encendido sin ningún banco a la vista. */
  lampNone: [
    ['Le estás dando luz a las sardinas, grumete. Aquí no hay calamar ni para un bocadillo.', 'You are lighting up the sardines, deckhand. No squid here, not even for a sandwich.'],
    ['Precioso. Muy romántico. Cero calamares. Acércate a las manchas doradas antes de encender.', 'Lovely. Very romantic. Zero squid. Get closer to the golden patches before lighting up.'],
  ],
  /** El banco ha llegado debajo del barco. */
  lampArrived: [
    ['¡Ya los tienes debajo! Han venido a la luz como yo a la paella de los domingos.', 'They are right under you! Came to the light like I go to Sunday paella.'],
    ['¡La sonda se ha puesto dorada! Baja el montaje antes de que se arrepientan.', 'The sonar has gone gold! Drop the rig before they change their minds.'],
  ],
  /** Te has movido mucho con el foco encendido. */
  lampSpooked: [
    ['¡Los has espantado! Con la luz encendida, el barco quieto como una estatua.', 'You scared them off! With the lamp on, keep the boat still as a statue.'],
    ['Han visto el barco moverse y han huido. Yo también huiría, con lo que conduces.', 'They saw the boat move and fled. I would too, the way you drive.'],
  ],
  crash: [
    ['¡Que esto no son los autos de choque, grumete!', 'This is not the bumper cars, deckhand!'],
    ['Eso ha sonado caro. Mañana lo sabrá todo el puerto.', 'That sounded expensive. By tomorrow the whole harbour will know.'],
    ['¡Has espantado a todos los calamares en cinco millas!', 'You scared off every squid within five miles!'],
    ['¿Quién te ha enseñado a aparcar, un pulpo con hipo?', 'Who taught you to park, an octopus with hiccups?'],
    ['La próxima vez avisa y me pongo el casco.', 'Next time warn me and I will put my helmet on.'],
  ],
} satisfies Record<string, readonly Pair[]>;

export type QuipKind = keyof typeof POOLS;

/** Lo que dicen los rivales por radio. `{n}` = calamares que llevan. */
const RADIO = {
  catch: {
    'Tío Bartolo': [
      ['¡Otro calamar pa’l caldero! ¿Tú cuántos llevas, chaval? Ah, ya, ya...', 'Another squid for the pot! How many have you got, kid? Oh, right...'],
      ['Este calamar es tan grande que lleva matrícula propia. Ya van {n}.', 'This squid is so big it has its own number plate. That makes {n}.'],
      ['Calamar a bordo. Y van {n}. Mi abuela pescaba más, pero mi abuela era una máquina.', 'Squid aboard. That makes {n}. My granny caught more, but she was a machine.'],
    ],
    'La Morena': [
      ['Otro más. Tranqui, grumete, que te dejo alguno... o no.', 'Another one. Relax, deckhand, I will leave you some... or not.'],
      ['Este banco es mío, cariño. Bueno, del mar. Pero hoy es mío. Llevo {n}.', 'This school is mine, darling. Well, the sea’s. But today it is mine. I have {n}.'],
      ['¡Otro! Avisadme cuando empecéis a pescar los demás.', 'Another! Let me know when the rest of you start fishing.'],
    ],
  },
  crash: {
    'Tío Bartolo': [
      ['¡A todos los barcos: hay un loco suelto con un barco! ¡Que alguien llame a los guardacostas... o a mi madre!', 'To all boats: there is a madman loose with a boat! Someone call the coastguard... or my mother!'],
      ['¡Me has despeinado la gorra! Y no tengo pelo, ¡imagínate el golpe!', 'You knocked my cap sideways! And I am bald, imagine the hit!'],
    ],
    'La Morena': [
      ['¿Quién te dio el carnet, una tómbola?', 'Who gave you your licence, a raffle?'],
      ['Cariño, el mar es muy grande. No hace falta que vengas a saludarme así.', 'Darling, the sea is huge. No need to say hello like that.'],
    ],
  },
  tease: {
    'Tío Bartolo': [['¿Un doblete? Bah, suerte de principiante.', 'A double? Bah, beginner’s luck.']],
    'La Morena': [['Vaya, vaya... el grumete se espabila.', 'Well, well... the deckhand is waking up.']],
  },
} as const;

export type RadioKind = keyof typeof RADIO;

const bags = new Map<string, number[]>();

function pickIdx(key: string, n: number): number {
  let bag = bags.get(key);
  if (!bag || !bag.length) {
    bag = Array.from({ length: n }, (_, i) => i);
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    bags.set(key, bag);
  }
  return bag.pop()!;
}

/** Una frase del Capitán (sin repetir hasta agotar la lista). */
export function quip(kind: QuipKind): string {
  const p = POOLS[kind];
  const [es, en] = p[pickIdx(kind, p.length)];
  return tx(es, en);
}

/** Lo que dice un rival por radio (si no hay frases para él, null). */
export function radioLine(kind: RadioKind, who: string, n = 0): string | null {
  const byWho = RADIO[kind] as Record<string, readonly Pair[]>;
  const p = byWho[who];
  if (!p) return null;
  const [es, en] = p[pickIdx(`${kind}|${who}`, p.length)];
  return tx(es, en).replace('{n}', String(n));
}

/** Título de la salida para el resumen en puerto (y la frase con que lo entrega el Capitán). */
export function outingTitle(o: { rank: number; of: number; n: number; bumps: number; best: number }): { title: string; line: string } {
  if (o.bumps >= 3) return { title: tx('El Torpedo del Puerto', 'The Harbour Torpedo'), line: tx('Más choques que calamares. El seguro ya no te coge el teléfono.', 'More crashes than squid. The insurance company has stopped answering.') };
  if (o.n === 0) return { title: tx('Turista con Gorra', 'Tourist in a Cap'), line: tx('Hoy no ha habido suerte, pero qué bien te sienta el salitre.', 'No luck today, but the sea air suits you.') };
  if (o.rank === 1 && o.n >= 10) return { title: tx('Leyenda de los Siete Mares', 'Legend of the Seven Seas'), line: tx('¡Arrr! Esta noche invito yo. Bueno, invitas tú, que has cobrado.', 'Arrr! Drinks are on me tonight. Well, on you: you got paid.') };
  if (o.rank === 1) return { title: tx('Terror de los Calamares', 'Terror of the Squid'), line: tx('Has dejado a Bartolo y a la Morena mirando el horizonte. ¡Bien hecho!', 'You left Bartolo and La Morena staring at the horizon. Well done!') };
  if (o.rank === o.of) return { title: tx('Grumete en Prácticas', 'Deckhand in Training'), line: tx('Los otros han pescado más, pero tú has aprendido más. Eso me lo invento, pero suena bien.', 'The others caught more, but you learned more. I made that up, but it sounds nice.') };
  if (o.n > o.best && o.best > 0) return { title: tx('Récord Personal', 'Personal Best'), line: tx('¡Tu mejor salida hasta hoy! Mañana, a por más.', 'Your best outing yet! Tomorrow, even more.') };
  return { title: tx('Calamarero Honrado', 'Honest Squid Fisher'), line: tx('Una buena salida. La nevera fresca y el barco entero: así me gusta.', 'A solid outing. Fresh catch and the boat in one piece: just how I like it.') };
}
