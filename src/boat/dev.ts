// Banco de pruebas del modo barco: /src/boat/dev.html?mode=play|tall|wide
import { BoatMode } from './BoatMode';

const q = new URLSearchParams(location.search);
const canvas = document.createElement('canvas');
const slots = { full: document.getElementById('full')!, tall: document.getElementById('tall')!, wide: document.getElementById('wide')! };
const bar = document.getElementById('bar')!;
let mode = q.get('mode') ?? 'tall';
const quality = (q.get('q') === 'baja' ? 'baja' : 'alta') as 'alta' | 'baja';

function place(m: string) {
  mode = m;
  const slot = m === 'play' ? slots.full : m === 'wide' ? slots.wide : slots.tall;
  for (const s of Object.values(slots)) s.classList.toggle('hide', s !== slot);
  // Se MUEVE el mismo canvas (como hará la portada del juego).
  slot.appendChild(canvas);
  bar.classList.toggle('hide', m === 'play' && q.has('nobar'));
}

place(mode);
const t0 = performance.now();
const boat = new BoatMode(canvas, { attract: mode !== 'play', quality });
console.info(`[boat] creado en ${Math.round(performance.now() - t0)} ms`);
boat.onExit = () => {
  place('tall');
  boat.setAttract(true);
};
boat.start();
for (const b of bar.querySelectorAll('button')) {
  b.addEventListener('click', () => {
    const go = (b as HTMLElement).dataset.go!;
    place(go);
    boat.setAttract(go !== 'play');
  });
}
// Para las pruebas automáticas.
(window as unknown as { boat: BoatMode }).boat = boat;
