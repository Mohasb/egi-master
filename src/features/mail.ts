/**
 * Buzón del puerto: cartas del Capitán Sparrow con las novedades de la versión y el regalo de
 * bienvenida (doblones, se cobra una sola vez por partida: queda apuntado en save.flags.mailGift).
 * ui/features.ts pinta el marco de la pantalla y llama a mailHtml/bindMail.
 */
import { tx, LOCALE } from '../i18n';
import { COIN, ICON } from '../ui/icons';
import { writeSave, type SaveData } from '../save';

type Bi = [string, string];
export interface MailItem {
  id: string;
  ic: 'gift' | 'anchor' | 'boat' | 'bolt' | 'cook' | 'target' | 'crew' | 'trophy' | 'light';
  t: Bi;
  p: Bi;
  /** Doblones de regalo (se cobran una vez). */
  gift?: number;
}

/** Regalo de bienvenida de la v1.0. */
export const WELCOME_GIFT = 300;

const ico = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const IC: Record<MailItem['ic'], string> = {
  gift: ICON.gift,
  anchor: ICON.anchor,
  crew: ICON.crew,
  trophy: ICON.trophy,
  bolt: ICON.bolt,
  boat: ico('<path d="M3 14h18l-2.5 5h-13z"/><path d="M12 14V3.5l6 8h-6"/>'),
  cook: ico('<path d="M4 12h16v2.5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M2.5 12h19M9 8.5c0-1.5 1-1.5 1-3M13 8.5c0-1.5 1-1.5 1-3"/>'),
  target: ico('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>'),
  light: ico('<path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>'),
};

/** Cartas de la v1.0, de la más nueva a la más vieja. */
export const MAIL: MailItem[] = [
  {
    id: 'v14-update',
    ic: 'boat',
    t: ['Pescar con amigos, por fin fácil (v1.4)', 'Fishing with friends, finally easy (v1.4)'],
    p: [
      'Grumete, soy yo, el de siempre, pero ahora me llamo <b>Capitán Sparrow</b>: lo de Tintanegra manchaba mucho las cartas. Novedades: al tocar <b>Salir con amigos</b> ves quién está pescando ahora mismo; lo tocas y eliges <b>subir a su barco</b> o <b>ir en el tuyo</b>. Si se te cierra el juego, al volver te recoloca en la salida. Los barcos de tus amigos llevan su nombre bien visible, nada de confundirlos con los bots, y si vas a bordo con alguien lo verás en cubierta. Hay <b>chat dentro del juego</b> con frases rápidas, «les manetes tete» incluida. La Tripulación se ha ido a pique: era un lío. Con la potera de fondo <b>pueden engancharse varios a la vez</b> mientras subes uno. Y los cofres ahora son <b>una sorpresa de verdad</b>: pocos y bien escondidos.',
      'Deckhand, it is me, same as ever, but my name is now <b>Captain Sparrow</b>: all that black ink kept smudging the letters. News: tap <b>Fish with friends</b> to see who is fishing right now; tap someone and choose to <b>board their boat</b> or <b>take your own</b>. If the game closes on you, you are put back in the outing when you return. Your friends\' boats carry their names in plain sight, no mixing them up with the bots, and if you sail with someone you will see them on deck. There is an <b>in-game chat</b> with quick phrases, «les manetes tete» included. The Crew has gone to the bottom: it was a mess. With the bottom rig <b>several can hook on at once</b> while you bring one up. And chests are now <b>a real surprise</b>: few and well hidden.',
    ],
  },
  {
    id: 'v13-update',
    ic: 'boat',
    t: ['¡Cofres en el fondo! (v1.3)', 'Chests on the seabed! (v1.3)'],
    p: [
      'Grumete, abre bien los ojos. La ventana de pesca y la sonda van ahora <b>una encima de otra</b>, y los botones ya no se pisan. Si ves bichos más adelante, mantén la <b>flechita junto al barco</b> y te acercas sin perder el fondeo. Si subes la potera y te arrepientes, toca <b>Soltar</b> y vuelve al fondo. Ahí abajo ya no solo hay calamares: <b>sepias, pulpos, potas</b> y compañía. Y entre la posidonia hay trastos raros y <b>cofres con doblones</b>. Arrástrales la potera por encima, a ver si muerden.',
      'Deckhand, keep your eyes peeled. The fishing window and the sonar now sit <b>one above the other</b>, and the buttons no longer step on each other. Spot critters further ahead? Hold the <b>little arrow by the boat</b> and close in without losing your anchorage. Reeled the jig up and regret it? Tap <b>Free spool</b> and it drops back to the bottom. Down there it is not only squid any more: <b>cuttlefish, octopus, flying squid</b> and friends. And among the seagrass lie odd relics and <b>chests full of doubloons</b>. Drag your jig over them and see if they bite.',
    ],
  },
  {
    id: 'v12-update',
    ic: 'boat',
    t: ['¡Sonda nueva y puerto a estrenar! (v1.2)', 'New sonar and a fresh harbour! (v1.2)'],
    p: [
      'Grumete, me quejé tanto de la pantalla de pesca del barco que el armador ha soltado los doblones. <b>Sonda nueva</b>: la profundidad, tu señuelo y los ecos de calamar se leen de un vistazo. <b>El fondo y los calamares</b> están pintados como Neptuno manda: rocas, posidonia y bichos con sus tentáculos. Y el puerto se ha lavado la cara: <b>fondo nuevo</b> y las dos tarjetas, barco y costa, del mismo tamaño, que ya parecía que una había comido más.',
      'Deckhand, I complained so much about the boat fishing screen that the owner opened the chest. <b>New sonar</b>: depth, your lure and squid echoes read at a glance. <b>The seabed and the squid</b> are painted the way Neptune intended: rocks, seagrass and critters with proper tentacles. And the harbour got a facelift: <b>a new background</b> and both cards, boat and shore, the same size, because one looked like it had eaten more.',
    ],
  },
  {
    id: 'v11-update',
    ic: 'boat',
    t: ['¡Novedades a bordo! (v1.1)', 'News on board! (v1.1)'],
    p: [
      'Grumete, he puesto el barco patas arriba. <b>El barco va primero</b> en el puerto. Ya puedes <b>salir con amigos</b>, cada uno en su barco por el mismo mar o subido al barco de otro. La pantalla de pesca en barco está ordenada, con botones de verdad. Los bancos se ven como un halo en el agua, aunque la sonda manda. Puedes moverte pescando con el propio mando del barco y <b>adelantar la hora</b>. En la tienda hay barcos nuevos, mejoras, decoraciones y <b>focos de colores</b>; el verde es el rey. Y se acabó el zoom loco en el móvil.',
      'Deckhand, I have turned the boat upside down. <b>The boat comes first</b> in the harbour. You can now <b>go out with friends</b>, each in your own boat on the same sea or aboard someone else\'s. The boat fishing screen is tidy, with proper buttons. Schools show as a glow on the water, but the sonar has the last word. You can move while fishing with the boat\'s own control and <b>skip time ahead</b>. The shop has new boats, upgrades, decorations and <b>coloured lamps</b>; green is king. And no more crazy zoom on the phone.',
    ],
  },
  {
    id: 'v1-gift',
    ic: 'gift',
    t: ['Regalo de bienvenida', 'Welcome gift'],
    p: [
      'Un cofre de doblones para tu primera caja de jibioneras. No te lo gastes todo en la taberna, que te conozco.',
      'A chest of doubloons for your first tackle box. Don\'t spend it all at the tavern, I know your sort.',
    ],
    gift: WELCOME_GIFT,
  },
  {
    id: 'v1-welcome',
    ic: 'anchor',
    t: ['¡Bienvenido a bordo, grumete!', 'Welcome aboard, deckhand!'],
    p: [
      'Aquí el Capitán Sparrow. Treinta años sacando calamares y aún me salpican la gorra de tinta. Te enseñaré todo lo que sé: lanzar, dar tirones, clavar a tiempo y, sobre todo, no enrocar mi mejor jibionera.',
      'Captain Sparrow here. Thirty years landing squid and they still splash ink on my cap. I will teach you all I know: casting, jerking, striking on time and, above all, not snagging my best jig.',
    ],
  },
  {
    id: 'v1-release',
    ic: 'anchor',
    t: ['Egi Master 1.0: ¡zarpamos!', 'Egi Master 1.0: we set sail!'],
    p: [
      'Se acabaron los ensayos en el muelle. La versión 1.0 está en el agua, con todo lo que te cuento en estas cartas. Que la luna te sea propicia.',
      'No more rehearsals on the quay. Version 1.0 is in the water, with everything I tell you in these letters. May the moon be kind to you.',
    ],
  },
  {
    id: 'v1-boat',
    ic: 'boat',
    t: ['El llaüt ya navega', 'The llaüt is afloat'],
    p: [
      'Mi viejo llaüt, recién calafateado. Sal a la bahía a fondo, a lance o al curri. Ojo con los rivales: hay patrones que no respetan ni a su madre, y un choque se paga en reputación.',
      'My old llaüt, freshly caulked. Head into the bay for bottom fishing, casting or trolling. Watch out for rivals: some skippers respect nobody, and a crash costs you reputation.',
    ],
  },
  {
    id: 'v1-storms',
    ic: 'bolt',
    t: ['Imprevistos y tormentas', 'Mishaps and storms'],
    p: [
      'El mar no avisa: motores que tosen, cabos liados y tormentas que se echan encima. Cuando el cielo se ponga negro, vuelve a puerto. Los héroes muertos no pescan.',
      'The sea gives no warning: coughing engines, tangled ropes and storms rolling in. When the sky turns black, head for port. Dead heroes catch nothing.',
    ],
  },
  {
    id: 'v1-move',
    ic: 'light',
    t: ['Muévete y enciende el foco', 'Move and switch on the lamp'],
    p: [
      'Si los calamares se quedan mirando desde lejos, no te quedes quieto: pescando desde el barco puedes moverte con el mando del barco. Y de noche enciende el foco: todo calamar a la vista acaba viniendo debajo del casco.',
      'If the squid just stare from afar, don\'t stand still: fishing from the boat you can move with the boat\'s own control. And at night switch on the lamp: every squid in sight ends up coming under the hull.',
    ],
  },
  {
    id: 'v1-cook',
    ic: 'cook',
    t: ['La cocina del Capitán', 'The Captain\'s galley'],
    p: [
      'Desde la ficha de captura puedes cocinar: rabas, a la plancha, en su tinta... Cada plato te llena la barriga y te da ventaja un rato. El plato del día paga el doble.',
      'From the catch card you can cook: fried rings, grilled, in its own ink... Each dish fills your belly and gives you an edge for a while. The dish of the day pays double.',
    ],
  },
  {
    id: 'v1-multi',
    ic: 'target',
    t: ['Dobletes y tripletes', 'Doubles and triples'],
    p: [
      'En el barco, con el montaje de varias jibioneras, pueden entrar dos o tres calamares a la vez. Si te pasa, invita a la ronda. Si no, invita igual.',
      'On the boat, with a multi-jig rig, two or three squid can bite at once. If it happens, buy a round. If not, buy one anyway.',
    ],
  },
  {
    id: 'v1-crew',
    ic: 'crew',
    t: ['Pesca con amigos', 'Fish with friends'],
    p: [
      'En «Amigos» ves quién está pescando ahora. Toca a uno que esté en el mar y elige: subirte a su barco o ir en el tuyo. Y con el bocadillo, chat sin salir del juego (con frases rápidas, les manetes tete incluida).',
      'In "Friends" you see who is fishing right now. Tap someone at sea and choose: hop on their boat or take yours. And the speech bubble opens the chat without leaving the game (with quick phrases, les manetes tete included).',
    ],
  },
  {
    id: 'v1-tourney',
    ic: 'trophy',
    t: ['Torneos semanales', 'Weekly tourneys'],
    p: [
      'Cada semana, torneo online: el que más peso saque se lleva la gloria. Y si no hay nadie despierto, compite contra mis bots, que pescan como grumetes con resaca.',
      'Every week, an online tourney: whoever lands the most weight takes the glory. And if nobody is awake, compete against my bots, who fish like hungover deckhands.',
    ],
  },
];

const t = (p: Bi) => tx(p[0], p[1]);
const coinN = (n: number) => `<span class="ft-coin">${COIN}<b>${n.toLocaleString(LOCALE)}</b></span>`;
const CHECK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

export const giftClaimed = (s: SaveData) => !!s.flags?.mailGift;

/** Cobra el regalo de bienvenida (una sola vez). Devuelve los doblones cobrados. */
export function claimMailGift(s: SaveData): number {
  if (giftClaimed(s)) return 0;
  (s.flags ??= {}).mailGift = true;
  s.doblones += WELCOME_GIFT;
  return WELCOME_GIFT;
}

export function mailHtml(s: SaveData): string {
  return `<div class="ft-list">${MAIL.map((m) => {
    const side = m.gift
      ? giftClaimed(s)
        ? `<span class="ft-paid">${CHECK}<small>${tx('Cobrado', 'Claimed')}</small></span>`
        : `<button class="ft-btn sm amber ft-claim" data-mail-gift>${tx('Cobrar', 'Claim')}${coinN(m.gift)}</button>`
      : '';
    return `<div class="ft-card ft-mail ${m.gift && !giftClaimed(s) ? 'gift' : ''}"><span class="ft-tic2">${IC[m.ic]}</span><span class="ft-rt"><b>${t(m.t)}</b><small>${t(m.p)}</small></span>${side ? `<span class="ft-mside">${side}</span>` : ''}</div>`;
  }).join('')}</div>`;
}

/** Botón de cobrar: guarda, actualiza los doblones de la cabecera y avisa al puerto. */
export function bindMail(root: HTMLElement, s: SaveData, rerender: () => void) {
  root.querySelector<HTMLButtonElement>('[data-mail-gift]')?.addEventListener('click', (e) => {
    const n = claimMailGift(s);
    if (!n) return;
    writeSave(s);
    const hc = root.closest('#feat')?.querySelector('.ft-coins b');
    if (hc) hc.textContent = s.doblones.toLocaleString(LOCALE);
    document.dispatchEvent(new Event('menu-closed'));
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    rerender();
    const pop = document.createElement('div');
    pop.className = 'ft-pop';
    pop.innerHTML = `${COIN}<b>+${n.toLocaleString(LOCALE)}</b>`;
    pop.style.left = `${r.left + r.width / 2}px`;
    pop.style.top = `${r.top}px`;
    document.body.appendChild(pop);
    setTimeout(() => pop.remove(), 1300);
  });
}
