import './style.css';
import { GAME } from './config/game';
import { GameAudio } from './audio/audio';
import { MotionInput } from './input/motion';
import { loadSave, writeSave } from './save';
import { Game } from './game';
import tipsData from './data/tips.json';
import { CAPTAIN, COIN } from './ui/icons';
import { SHORE_ART, BOAT_ART } from './ui/homeArt';
import { BoatMode } from './boat/BoatMode';
import { tx, isEn, translateDom, LOCALE } from './i18n';

translateDom();

document.title = `${GAME.name} · ${tx(GAME.tagline, 'Mediterranean egging')}`;

const save = loadSave();
const audio = new GameAudio();
const motion = new MotionInput();
if (save.calibThreshold) motion.threshold = save.calibThreshold;

let game: Game | null = null;

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
if (isIOS && !standalone) document.getElementById('iosHint')!.hidden = false;

const $ = (id: string) => document.getElementById(id)!;
const SCREENS = ['start', 'setup', 'home'];
function showScreen(id: string | null) {
  for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id);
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

/** Menú principal: pescar desde costa, en barco (próximamente), caja, tienda, cuaderno y ajustes. */
function showHome() {
  const st = game!.stats;
  $('homeRep').innerHTML = `<b>${st.rep}</b>${st.title}`;
  $('homeCoins').innerHTML = `${COIN}<b>${st.coins.toLocaleString(LOCALE)}</b>`;
  showScreen('home');
  boatTo('home');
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

// El juego arranca detrás de la pantalla de inicio para que se vea el puerto.
game = new Game(save, audio, motion, false);
game.start();
// Fuera la pantalla de carga cuando la escena ya está pintada.
// Se deja al menos un par de segundos para que dé tiempo a leer el consejo.
const MIN_BOOT_MS = 2600;
game.world.scene.executeWhenReady(() => {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => setTimeout(() => {
      for (const t of (window as unknown as { __bootTimers?: number[] }).__bootTimers ?? []) clearInterval(t);
      document.body.classList.add('ready');
      const boot = document.getElementById('boot')!;
      boot.classList.add('out');
      setTimeout(() => boot.remove(), 600);
    }, Math.max(0, MIN_BOOT_MS - performance.now()))),
  );
});
// Modo depuración: ?debug expone el juego en la consola (window.game).
if (import.meta.env.DEV || location.search.includes('debug')) (window as unknown as { game: Game }).game = game;

// Consejos en la pantalla de inicio: van pasando solos y con un toque pasas al siguiente.
{
  const tips = isEn ? tipsData.tips_en : tipsData.tips;
  const el = document.getElementById('startTip')!;
  const n = document.getElementById('startTipN')!;
  const dots = document.getElementById('startTipDots')!;
  dots.innerHTML = tips.map(() => '<i></i>').join('');
  let i = Math.floor(Math.random() * tips.length);
  const show = (fade = true) => {
    el.style.opacity = fade ? '0' : '1';
    setTimeout(() => {
      el.innerHTML = tips[i];
      n.textContent = `${i + 1}/${tips.length}`;
      dots.querySelectorAll('i').forEach((d, k) => d.classList.toggle('on', k === i));
      el.style.opacity = '1';
    }, fade ? 220 : 0);
  };
  show(false);
  let timer = setInterval(() => ((i = (i + 1) % tips.length), show()), 7000);
  document.getElementById('startTips')!.addEventListener('click', () => {
    i = (i + 1) % tips.length;
    show();
    clearInterval(timer);
    timer = setInterval(() => ((i = (i + 1) % tips.length), show()), 7000);
  });
}

$('btnGo').addEventListener('click', () => {
  audio.start();
  void goFullscreen();
  if (!save.onboarded) showSetup();
  else if (!save.tutorialDone) void startFishing();
  else showHome();
});
$('homeShore').addEventListener('click', () => {
  void goFullscreen();
  void startFishing();
});
// Barco: el mismo lienzo se mueve entre la portada (cuña), la tarjeta del menú y la pantalla completa (prototipo).
const boatCanvas = $('boatCanvas') as HTMLCanvasElement;
let boat: BoatMode | null = null;
try {
  boat = new BoatMode(boatCanvas, { attract: true, quality: save.settings.quality === 'alta' ? 'alta' : 'baja' });
  boat.start();
  document.body.classList.add('boat-live');
} catch {
  boat = null;
}
function boatTo(where: 'start' | 'home' | 'play') {
  if (!boat) return;
  const host = where === 'start' ? document.querySelector('.st-boat')! : where === 'home' ? $('homeBoatArt') : $('boatScreen');
  host.prepend(boatCanvas);
  boat.setAttract(where !== 'play');
  boat.start();
}
if (boat)
  boat.onExit = () => {
    $('boatScreen').classList.add('hidden');
    game!.resume();
    showHome();
  };
$('homeBoat').addEventListener('click', () => {
  if (!boat) return $('soonPop').classList.remove('hidden');
  void goFullscreen();
  showScreen(null);
  game!.suspend();
  $('boatScreen').classList.remove('hidden');
  boatTo('play');
});
$('soonOk').addEventListener('click', () => $('soonPop').classList.add('hidden'));
$('soonPop').addEventListener('click', (e) => {
  if (e.target === $('soonPop')) $('soonPop').classList.add('hidden');
});
document.querySelectorAll<HTMLButtonElement>('[data-home]').forEach((b) =>
  b.addEventListener('click', () => game!.openMenu(b.dataset.home as 'caja' | 'tienda' | 'opciones' | 'cuaderno', true)),
);
game.onHome = showHome;
$('homeShoreArt').innerHTML = SHORE_ART;
if (!boat) $('homeBoatArt').innerHTML = BOAT_ART;
$('soonArt').innerHTML = BOAT_ART;
