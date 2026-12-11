import './style.css';
import { GAME } from './config/game';
import { GameAudio } from './audio/audio';
import { MotionInput } from './input/motion';
import { loadSave, writeSave } from './save';
import { Game } from './game';
import tipsData from './data/tips.json';
import { CAPTAIN } from './ui/icons';
import { tx, isEn, translateDom } from './i18n';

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

async function begin(wantMotion: boolean) {
  audio.start();
  // Pantalla completa donde el navegador lo permite (Android). En iPhone: «Añadir a pantalla de inicio».
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else el.webkitRequestFullscreen?.();
  } catch {
    /* no soportado */
  }
  let useMotion = false;
  if (wantMotion) {
    const st = await motion.request();
    useMotion = st === 'concedido';
    if (!useMotion) {
      const why = st === 'denegado' ? tx('No se ha dado permiso al sensor de movimiento.', 'Motion sensor permission was not granted.') : tx('Este dispositivo no tiene sensor de movimiento.', 'This device has no motion sensor.');
      setTimeout(() => game?.toast(`${why} ${tx('Usando controles táctiles.', 'Using touch controls.')}`, 'bad', 4500), 800);
    }
  }
  save.settings.controls = useMotion ? 'movimiento' : 'tactil';
  writeSave(save);
  document.getElementById('start')!.classList.add('hidden');
  game!.useMotion = useMotion;
  game!.beginPlay();
  if (useMotion && !save.calibThreshold) await game!.runCalibration();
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

/** Bienvenida (solo la primera vez): mano y modo de juego. Se puede cambiar luego en Ajustes. */
function onboard(then: () => void) {
  if (save.onboarded) return then();
  const scr = document.getElementById('onboard')!;
  const go = document.getElementById('onboardGo') as HTMLButtonElement;
  document.getElementById('onboardCaptain')!.innerHTML = CAPTAIN;
  const picked: { hand?: string; mode?: string } = {};
  scr.querySelectorAll<HTMLElement>('[data-choice]').forEach((row) =>
    row.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
      b.addEventListener('click', () => {
        row.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        picked[row.dataset.choice as 'hand' | 'mode'] = b.dataset.v;
        go.disabled = !(picked.hand && picked.mode);
      }),
    ),
  );
  go.onclick = () => {
    save.settings.hand = picked.hand as 'izquierda' | 'derecha';
    save.settings.mode = picked.mode as 'arcade' | 'realista';
    save.onboarded = true;
    writeSave(save);
    game?.refreshSettings();
    scr.classList.add('hidden');
    then();
  };
  document.getElementById('start')!.classList.add('hidden');
  scr.classList.remove('hidden');
}

document.getElementById('btnStartMotion')!.addEventListener('click', () => onboard(() => void begin(true)));
document.getElementById('btnStartTouch')!.addEventListener('click', () => onboard(() => void begin(false)));
