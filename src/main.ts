import './style.css';
import { GAME } from './config/game';
import { GameAudio } from './audio/audio';
import { MotionInput } from './input/motion';
import { loadSave, writeSave } from './save';
import { Game } from './game';
import { CAPTAIN, COIN, ICON } from './ui/icons';
import { BOAT_ART } from './ui/homeArt';
import { BoatMode } from './boat/BoatMode';
import { tx, isEn, translateDom, LOCALE } from './i18n';
import tipsData from './data/tips.json';
import { texturesReady, startTextureWorkers } from './render/env/textures';
import { initFeatures } from './ui/features';

translateDom();

document.title = GAME.name;

const save = loadSave();
const audio = new GameAudio();
const motion = new MotionInput();
if (save.calibThreshold) motion.threshold = save.calibThreshold;

let game: Game | null = null;


const $ = (id: string) => document.getElementById(id)!;
const SCREENS = ['start', 'loadScreen', 'setup', 'home'];
function showScreen(id: string | null) {
  for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id);
  // Fuera de la portada, la escena del puerto vuelve a ocupar toda la pantalla.
  if (id !== 'start') document.body.classList.remove('on-start');
}

/** Pantalla completa donde el navegador lo permite (Android). En iPhone: «Añadir a pantalla de inicio». */
async function goFullscreen() {
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  try {
    if (document.fullscreenElement) return;
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else el.webkitRequestFullscreen?.();
  } catch {
    /* no soportado */
  }
}

let motionAsked = false;
/** Pide el sensor de movimiento si se juega con él (tiene que ser al tocar un botón). */
async function prepareMotion(): Promise<boolean> {
  if (save.settings.controls !== 'movimiento') return false;
  if (motionAsked) return game!.useMotion;
  motionAsked = true;
  const st = await motion.request();
  const ok = st === 'concedido';
  if (!ok) {
    const why = st === 'denegado' ? tx('No se ha dado permiso al sensor de movimiento.', 'Motion sensor permission was not granted.') : tx('Este dispositivo no tiene sensor de movimiento.', 'This device has no motion sensor.');
    setTimeout(() => game?.toast(`${why} ${tx('Usando controles táctiles.', 'Using touch controls.')}`, 'bad', 4500), 800);
  }
  return ok;
}

/** A pescar de verdad: se oculta el menú y empieza la partida (o el tutorial la primera vez). */
async function startFishing() {
  const useMotion = await prepareMotion();
  game!.useMotion = useMotion;
  writeSave(save);
  showScreen(null);
  boat?.stop();
  game!.beginPlay();
  if (useMotion && !save.calibThreshold) await game!.runCalibration();
}

/** Menú principal (el «puerto»): reputación y doblones arriba, elegir costa o barco y ¡A Pescar! */
let homeMode: 'costa' | 'barco' = 'costa';
function showHome() {
  refreshHomeStats();
  showScreen('home');
  const scr = $('home');
  scr.classList.remove('enter');
  void scr.offsetWidth;
  scr.classList.add('enter');
  boatTo('home');
  captainSay(greeting(), 5200, 900);
}

function refreshHomeStats() {
  const st = game!.stats;
  $('hbRep').textContent = String(st.rep);
  ($('hbRing') as HTMLElement).style.setProperty('--p', String(st.rep / 100));
  $('hbTitle').textContent = st.title;
  $('hbCoinVal').textContent = st.coins.toLocaleString(LOCALE);
}
document.addEventListener('menu-closed', () => {
  if (game && !$('home').classList.contains('hidden')) refreshHomeStats();
});

function setHomeMode(m: 'costa' | 'barco') {
  homeMode = m;
  document.querySelectorAll<HTMLElement>('.hb-mode').forEach((b) => {
    const on = b.dataset.mode === m;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });
}

/** El capitán habla desde el puerto: saludo al llegar y un consejo cada vez que lo tocas. */
let sayTimer = 0;
function captainSay(html: string, ms = 6000, delay = 0) {
  clearTimeout(sayTimer);
  const el = $('hbSay');
  sayTimer = window.setTimeout(() => {
    $('hbSayTxt').innerHTML = html;
    el.classList.remove('hidden', 'show');
    void el.offsetWidth;
    el.classList.add('show');
    sayTimer = window.setTimeout(() => el.classList.remove('show'), ms);
  }, delay);
}
function greeting() {
  const h = new Date().getHours();
  const es = h < 7 || h >= 20 ? ['¡Arrr! Noche cerrada: los calamares rondan las farolas.', 'Buena noche para la tinta, grumete. ¿Zarpamos?'] : h < 13 ? ['¡Buenos días, grumete! El mar está en calma.', 'Mañana tranquila. Prepara la caja y al muelle.'] : ['Al atardecer entran a cazar. ¡No te lo pierdas!', 'La tarde cae y la tinta llama. ¡A pescar!'];
  const en = h < 7 || h >= 20 ? ['Arrr! Dark night: squid are circling the lamps.', 'Good night for ink, matey. Shall we sail?'] : h < 13 ? ['Morning, matey! The sea is calm.', 'Quiet morning. Pack your box and hit the quay.'] : ['They come in to hunt at dusk. Don\'t miss it!', 'Evening falls and the ink calls. Let\'s fish!'];
  const list = isEn ? en : es;
  return list[Math.floor(Math.random() * list.length)];
}

/** Ventana de «Próximamente» del capitán: lo que viene (multijugador, torneos, retos, barco). */
type SoonKind = 'tripulacion' | 'torneo' | 'retos' | 'barco';
const SOON: Record<SoonKind, { t: [string, string]; p: [string, string]; li: [string, string][] }> = {
  tripulacion: {
    t: ['Tripulación: pesca online', 'Crew: online fishing'],
    p: ['Pronto podrás formar tripulación y salir a pescar con gente de todo el mundo o con tus amigos:', 'Soon you will be able to form a crew and fish with people from all over the world or with your friends:'],
    li: [
      ['<b>Tu clan</b>: tripulación con nombre, bandera y ranking.', '<b>Your clan</b>: a crew with a name, a flag and a ranking.'],
      ['<b>De pesca juntos</b>, desde costa o en barco, en la misma escena.', '<b>Fishing together</b>, from the shore or by boat, in the same scene.'],
      ['<b>Competiciones en vivo</b> con marcador en tiempo real.', '<b>Live competitions</b> with a real-time scoreboard.'],
      ['<b>Chat</b> para picar a los rivales y avisar de dónde entran.', '<b>Chat</b> to tease rivals and share where they are biting.'],
    ],
  },
  torneo: {
    t: ['Torneos', 'Tournaments'],
    p: ['Concursos con hora de salida y de llegada. El que más peso saque, se lleva el botín.', 'Contests with a start and end time. Whoever lands the most weight takes the loot.'],
    li: [
      ['<b>Torneo de luna llena</b>: de noche y con premio gordo.', '<b>Full moon tourney</b>: at night, with a big prize.'],
      ['<b>Material libre o igualado</b>: tu caja o la misma para todos.', '<b>Free or equal tackle</b>: your box or the same for everyone.'],
    ],
  },
  retos: {
    t: ['Retos del día', 'Daily challenges'],
    p: ['Cada día, tres encargos del capitán con doblones de recompensa.', 'Every day, three jobs from the captain with doubloons as a reward.'],
    li: [
      ['Saca 3 calamares con jibionera naranja.', 'Land 3 squid with an orange jig.'],
      ['Suelta una pieza pequeña.', 'Release a small one.'],
      ['Pesca en la punta rocosa al anochecer.', 'Fish the rocky point at dusk.'],
    ],
  },
  barco: {
    t: ['Pesca en barco', 'Boat fishing'],
    p: ['Pronto podrás salir en barca y pescar de tres formas:', 'Soon you will be able to go out by boat and fish in three ways:'],
    li: [
      ['A <b>fondo</b>: fondeado sobre un bajo, con jibionera pesada.', '<b>Bottom fishing</b>: anchored over a shoal, with a heavy jig.'],
      ['Con <b>volantín</b>: de noche, con luz y la línea en la mano.', '<b>Handline</b>: at night, with a lamp and the line in your hand.'],
      ['Al <b>curri</b>: navegando despacio a lo largo de la costa.', '<b>Trolling</b>: sailing slowly along the coast.'],
    ],
  },
};
function openSoon(kind: SoonKind) {
  const d = SOON[kind];
  const t = (p: [string, string]) => tx(p[0], p[1]);
  $('soonCap').innerHTML = CAPTAIN;
  $('soonTitle').textContent = t(d.t);
  $('soonText').textContent = t(d.p);
  $('soonList').innerHTML = d.li.map((x) => `<li>${t(x)}</li>`).join('');
  $('soonArt').innerHTML = kind === 'barco' ? BOAT_ART : '';
  $('soonArt').hidden = kind !== 'barco';
  $('soonPop').classList.remove('hidden');
}

/** Bienvenida (solo la primera vez): controles, mano y modo de juego. Se puede cambiar luego en Ajustes. */
function showSetup() {
  const scr = $('setup');
  const go = $('setupGo') as HTMLButtonElement;
  $('setupCaptain').innerHTML = CAPTAIN;
  const picked: Record<string, string | undefined> = {};
  const ready = () => (go.disabled = !(picked.controls && picked.hand && picked.mode));
  scr.querySelectorAll<HTMLElement>('[data-choice]').forEach((row) =>
    row.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
      b.addEventListener('click', () => {
        row.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        picked[row.dataset.choice!] = b.dataset.v;
        ready();
      }),
    ),
  );
  go.onclick = () => {
    save.settings.controls = picked.controls as 'movimiento' | 'tactil';
    save.settings.hand = picked.hand as 'izquierda' | 'derecha';
    save.settings.mode = picked.mode as 'arcade' | 'realista';
    save.onboarded = true;
    writeSave(save);
    game?.refreshSettings();
    // La primera vez, directo al tutorial; si no, al menú principal.
    if (!save.tutorialDone) void startFishing();
    else showHome();
  };
  showScreen('setup');
}

/** Tras «¡A Pescar!»: bienvenida la primera vez, tutorial si falta, o el menú principal. */
function enterGame() {
  if (!save.onboarded) showSetup();
  else if (!save.tutorialDone) void startFishing();
  else showHome();
}

// ---- Pantalla intermedia de carga: consejos del capitán y mensajes de lo que se va preparando.
let bootDone = false;
let wantsIn = false;
let loadProgress = 0;
const loadScreen = {
  timer: 0 as number | undefined,
  show() {
    showScreen('loadScreen');
    boat?.stop();
    const tips = isEn ? tipsData.tips_en : tipsData.tips;
    const steps = isEn ? tipsData.steps_en : tipsData.steps;
    $('lsCaptain').innerHTML = CAPTAIN;
    const dots = $('lsDots');
    dots.innerHTML = tips.map(() => '<i></i>').join('');
    let i = Math.floor(Math.random() * tips.length);
    let k = Math.floor(Math.random() * steps.length);
    const txt = $('lsTipTxt');
    const showTip = (fade = true) => {
      txt.classList.toggle('out', fade);
      setTimeout(() => {
        txt.innerHTML = tips[i];
        $('lsTipN').textContent = `${i + 1}/${tips.length}`;
        dots.querySelectorAll('i').forEach((d, j) => d.classList.toggle('on', j === i));
        txt.classList.remove('out');
      }, fade ? 200 : 0);
    };
    showTip(false);
    $('lsTip').onclick = () => {
      i = (i + 1) % tips.length;
      showTip();
    };
    $('lsStep').textContent = steps[k];
    let t = 0;
    const t0 = performance.now();
    this.timer = window.setInterval(() => {
      t++;
      // Avance: lo que dicen las fases reales, y entre medias se acerca despacio a la siguiente.
      const s = (performance.now() - t0) / 1000;
      const shown = Math.min(0.99, Math.max(loadProgress, loadProgress + (1 - loadProgress) * (1 - Math.exp(-s / 12)) * 0.6));
      ($('lsFill') as HTMLElement).style.transform = `scaleX(${shown})`;
      $('lsPct').textContent = `${Math.round(shown * 100)}%`;
      if (t % 12 === 0) $('lsStep').textContent = steps[(k = (k + 1) % steps.length)];
      if (t % 70 === 0) $('lsTip').click();
    }, 150);
  },
  finish() {
    clearInterval(this.timer);
    ($('lsFill') as HTMLElement).style.transform = 'scaleX(1)';
    $('lsPct').textContent = '100%';
    $('lsStep').textContent = tx('¡Listo! A pescar…', 'Ready! Let\'s fish…');
  },
};

$('btnGo').addEventListener('click', () => {
  audio.start();
  void goFullscreen();
  if (bootDone) return enterGame();
  if (wantsIn) return;
  wantsIn = true;
  loadScreen.show();
});
// Puerto: tocar una forma de pesca la elige; ¡A Pescar! sale con la elegida.
document.querySelectorAll<HTMLElement>('.hb-mode').forEach((b) =>
  b.addEventListener('click', () => {
    if (b.dataset.mode === homeMode) return $('hbPlay').click();
    setHomeMode(b.dataset.mode as 'costa' | 'barco');
  }),
);
$('hbPlay').addEventListener('click', () => {
  void goFullscreen();
  if (homeMode === 'costa') return void startFishing();
  if (!boat) return openSoon('barco');
  showScreen(null);
  game!.suspend();
  $('boatScreen').classList.remove('hidden');
  boatTo('play');
});
// Barco: el mismo lienzo se mueve entre la portada, la tarjeta del menú y la pantalla completa (prototipo).
const boatCanvas = $('boatCanvas') as HTMLCanvasElement;
let boat: BoatMode | null = null;
function boatTo(where: 'start' | 'home' | 'play') {
  if (!boat) return;
  // En el puerto la tarjeta del barco es una imagen fija: dos escenas WebGL a la vez en un móvil
  // son lentas y, en iPhone, pueden perder el contexto (lienzo en negro).
  if (where === 'home') {
    boat.setAttract(true); // oculta el HUD del barco (joystick incluido)
    boat.stop();
    return;
  }
  const host = where === 'start' ? document.querySelector('.sx-boat')! : $('boatScreen');
  host.prepend(boatCanvas);
  boat.setAttract(where !== 'play');
  boat.start();
}
$('soonOk').addEventListener('click', () => $('soonPop').classList.add('hidden'));
$('soonX').addEventListener('click', () => $('soonPop').classList.add('hidden'));
$('soonX').innerHTML = ICON.close;
$('homeBoatArt').innerHTML = '<img src="./poster-boat.jpg" alt="" />';

// Pantallas opacas: mientras se ven, el puerto 3D no se dibuja (el lienzo conserva la última imagen).
{
  const covers = ['coastMap', 'spotPicker', 'loadScreen', 'setup', 'feat'].map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
  const check = () => document.body.classList.toggle('scene-covered', covers.some((e) => !e.classList.contains('hidden')));
  const mo = new MutationObserver(check);
  for (const e of covers) mo.observe(e, { attributes: true, attributeFilter: ['class'] });
  check();
}
$('soonPop').addEventListener('click', (e) => {
  if (e.target === $('soonPop')) $('soonPop').classList.add('hidden');
});
document.querySelectorAll<HTMLElement>('[data-soon]').forEach((b) => b.addEventListener('click', () => openSoon(b.dataset.soon as SoonKind)));
document.querySelectorAll<HTMLButtonElement>('[data-home]').forEach((b) =>
  b.addEventListener('click', () => game!.openMenu(b.dataset.home as 'caja' | 'tienda' | 'opciones' | 'cuaderno', true)),
);
// Iconos del puerto.
document.querySelectorAll<HTMLElement>('#home [data-ic]').forEach((el) => (el.innerHTML = ICON[el.dataset.ic as keyof typeof ICON]));
$('hbCoinIc').innerHTML = COIN;
$('hbPlus').innerHTML = ICON.plus;
$('hbGear').innerHTML = ICON.gear;
$('hbCapFace').innerHTML = CAPTAIN;
{
  const tips = isEn ? tipsData.tips_en : tipsData.tips;
  let k = Math.floor(Math.random() * tips.length);
  $('hbCaptainBtn').addEventListener('click', () => captainSay(tips[(k = (k + 1) % tips.length)], 9000));
  $('hbSay').addEventListener('click', () => $('hbSay').classList.remove('show'));
}

/**
 * Arranque. La portada ya se ve (es la pantalla de carga): se monta el puerto y la barca, y cada
 * mitad aparece cuando su escena está lista. El botón se activa cuando se puede jugar.
 */
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
async function boot() {
  const startEl = $('start');
  $('btnGoTxt').textContent = tx('¡A Pescar!', "Let's fish!");
  startTextureWorkers();
  await nextFrame();
  await nextFrame();
  // Puerto (lo más pesado): la partida arranca detrás, en modo demostración.
  performance.mark('boot:world0');
  game = new Game(save, audio, motion, false);
  performance.mark('boot:world1');
  loadProgress = 0.45;
  game.onHome = showHome;
  game.start();
  // Modo depuración: ?debug expone el juego en la consola (window.game).
  if (import.meta.env.DEV || location.search.includes('debug')) (window as unknown as { game: Game }).game = game;
  await nextFrame();
  // Barca.
  try {
    boat = new BoatMode(boatCanvas, { attract: true, quality: save.settings.quality === 'alta' ? 'alta' : 'baja' });
    performance.mark('boot:boat1');
    boat.onExit = () => {
      $('boatScreen').classList.add('hidden');
      game!.resume();
      showHome();
    };
    boat.start();
    document.body.classList.add('boat-live');
    void boat.whenReady().then(() => {
      performance.mark('boot:boatReady');
      startEl.classList.add('boat-ready');
    });
  } catch {
    boat = null;
    startEl.classList.add('boat-ready');
  }
  loadProgress = 0.55;
  await Promise.all([
    game.world.whenReady().then(() => {
      performance.mark('boot:sceneReady');
      loadProgress += 0.2;
    }),
    texturesReady().then(() => {
      performance.mark('boot:texReady');
      loadProgress += 0.2;
    }),
  ]);
  // Un par de fotogramas más para que lo recién subido (texturas) ya esté pintado.
  await nextFrame();
  await nextFrame();
  document.body.classList.add('ready');
  startEl.classList.add('shore-ready');
  bootDone = true;
  if (wantsIn) {
    loadScreen.finish();
    setTimeout(enterGame, 450);
  }
}
// Pantallas de vista previa (tripulación, torneos, retos, arcade, Mi zona, perfil, buzón).
initFeatures({ save, stats: () => game?.stats ?? null, openMenu: (tab) => game?.openMenu(tab, true) });
void boot();
