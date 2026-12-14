/**
 * Marco de los minijuegos del Arcade: overlay a pantalla completa con su canvas, marcador,
 * pantalla de inicio (con el Capitán) y de resultado. Un solo requestAnimationFrame mientras está
 * abierto; al cerrar se para y se quita todo.
 */
import './arcade.css';
import { tx, LOCALE } from '../i18n';
import { GAME } from '../config/game';
import { CAPTAIN, COIN, ICON } from '../ui/icons';
import { writeSave, type SaveData } from '../save';
import * as L from './logic';
import { createGame, type ArcadeGame, type Frame } from './games';
import { HEART_SVG } from './art';

export type { ArcadeId } from './logic';
export const PLAYABLE: L.ArcadeId[] = L.ARCADE_IDS;

interface Info {
  name: string;
  how: string;
}
const INFO = (id: L.ArcadeId): Info =>
  ({
    ink: {
      name: tx('¡Esquiva el tintazo!', 'Dodge the ink!'),
      how: tx('Arrastra el dedo y que no te pille ni una gota de mi tinta, grumete.', 'Drag your finger and don\'t let a single drop of my ink catch you, deckhand.'),
    },
    runner: {
      name: tx('Carrera de calamares', 'Squid run'),
      how: tx('Arrastra el dedo para esquivar rocas y algueros, y zámpate las gambas.', 'Drag your finger to dodge rocks and weed beds, and gobble the shrimps.'),
    },
    reflex: {
      name: tx('Clavada de reflejos', 'Reflex strike'),
      how: tx('Toca cuando el starlite pique de verdad. Si clavas con la ola, lo pierdes.', 'Tap when the starlite really bites. Strike on a wave and you lose it.'),
    },
    clean: {
      name: tx('Limpia el puerto', 'Clean the harbour'),
      how: tx('Toca la basura antes de que se hunda. A los calamares, ni tocarlos.', 'Tap the rubbish before it sinks. Leave the squid alone.'),
    },
  })[id];

const captainName = () => tx(GAME.mentorName, GAME.mentorName.replace('Capitán', 'Captain'));
const fmt = (n: number) => n.toLocaleString(LOCALE);

/* ------------------------------------------------------------- récords */

export function loadRecords(): L.ArcadeRecords {
  try {
    return L.parseRecords(localStorage.getItem(L.RECORDS_KEY));
  } catch {
    return { best: {}, plays: {} };
  }
}
export const bestScore = (id: L.ArcadeId) => loadRecords().best[id] ?? 0;
function saveRecords(r: L.ArcadeRecords) {
  try {
    localStorage.setItem(L.RECORDS_KEY, JSON.stringify(r));
  } catch {
    /* sin almacenamiento */
  }
}

/* ----------------------------------------------------------- overlay */

export interface ArcadeOptions {
  save: SaveData;
  /** Al cerrar (por ejemplo, para refrescar récords y doblones de la pantalla de detrás). */
  onClose?: () => void;
}

let current: { close: () => void } | null = null;

export function openArcadeGame(id: L.ArcadeId, o: ArcadeOptions) {
  current?.close();
  const info = INFO(id);
  const root = document.createElement('div');
  root.className = `arc arc-${id}`;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', info.name);
  root.innerHTML = `
    <canvas class="arc-cv"></canvas>
    <div class="arc-safe" aria-hidden="true"></div>
    <header class="arc-hud">
      <button class="round-back arc-x" aria-label="${tx('Cerrar', 'Close')}">${ICON.arrow}</button>
      <div class="arc-lives"></div>
      <div class="arc-pill arc-time">${id === 'reflex' ? `<small>${tx('Ronda', 'Round')}</small>` : ICON.clock}<b></b></div>
      <div class="arc-pill arc-score"><small>${tx('Puntos', 'Score')}</small><b>0</b></div>
    </header>
    <div class="arc-go hidden" aria-hidden="true">${tx('¡Ya!', 'Go!')}</div>
    <div class="arc-panel"></div>`;
  document.body.appendChild(root);

  const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const cv = $<HTMLCanvasElement>('.arc-cv');
  const ctx = cv.getContext('2d')!;
  const panel = $('.arc-panel');
  const hud = $('.arc-hud');
  const timeEl = $('.arc-time b');
  const timePill = $('.arc-time');
  const scoreEl = $('.arc-score b');
  const livesEl = $('.arc-lives');
  const goEl = $('.arc-go');

  // El juego 3D se pausa con scene-covered: solo la quitamos al cerrar si la pusimos nosotros.
  const hadCovered = document.body.classList.contains('scene-covered');
  if (!hadCovered) document.body.classList.add('scene-covered');

  let game: ArcadeGame = createGame(id);
  let phase: 'start' | 'play' | 'result' = 'start';
  let raf = 0;
  let last = performance.now();
  let clock = 0;
  let goT = 0;
  let W = 0;
  let H = 0;
  let lastScore = -1;
  let lastTime = '';
  let lastLives = -1;

  const frame = (): Frame => {
    const s = $('.arc-safe').getBoundingClientRect();
    const hudH = hud.getBoundingClientRect().bottom;
    const top = Math.max(hudH + 6, s.top + 8);
    const left = s.left + 6;
    const right = s.right - 6;
    const bottom = s.bottom - 6;
    return { top, left, right, bottom, w: right - left, h: bottom - top };
  };
  const resize = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = root.clientWidth;
    H = root.clientHeight;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    cv.style.width = `${W}px`;
    cv.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    game.resize(frame());
  };

  const renderLives = () => {
    const n = game.lives;
    if (n === undefined || game.maxLives === undefined) {
      livesEl.innerHTML = '';
      return;
    }
    livesEl.innerHTML = Array.from({ length: game.maxLives }, (_, i) => `<i class="${i < n ? '' : 'off'}">${HEART_SVG}</i>`).join('');
  };
  const syncHud = () => {
    if (game.score !== lastScore) {
      lastScore = game.score;
      scoreEl.textContent = fmt(game.score);
    }
    const tt = game.hudTime();
    if (tt !== lastTime) {
      lastTime = tt;
      timeEl.textContent = tt;
      timePill.classList.toggle('hurry', phase === 'play' && game.hurry());
    }
    if ((game.lives ?? -1) !== lastLives) {
      if (lastLives > (game.lives ?? 0)) {
        livesEl.classList.remove('bump');
        void livesEl.offsetWidth;
        livesEl.classList.add('bump');
      }
      lastLives = game.lives ?? -1;
      renderLives();
    }
  };

  const showStart = () => {
    phase = 'start';
    const best = bestScore(id);
    root.classList.remove('playing');
    panel.className = 'arc-panel';
    panel.innerHTML = `
      <div class="arc-card">
        <span class="arc-dev">${tx('En desarrollo', 'In development')}</span>
        <h2>${info.name}</h2>
        <div class="arc-cap"><span class="arc-capface">${CAPTAIN}</span><p><b>${captainName()}</b>${info.how}</p></div>
        <div class="arc-meta"><span>${tx('Récord', 'Best')} <b>${best ? fmt(best) : '—'}</b></span><span>${tx('Hasta', 'Up to')} <b class="arc-coinv">${COIN}${L.MAX_COINS}</b></span></div>
        <button class="arc-play">${tx('Jugar', 'Play')}</button>
      </div>`;
    $('.arc-play').addEventListener('click', play);
  };

  const play = () => {
    game = createGame(id);
    game.resize(frame());
    phase = 'play';
    clock = 0;
    goT = 0.9;
    lastScore = -1;
    lastTime = '';
    lastLives = -1;
    root.classList.add('playing');
    panel.className = 'arc-panel hidden';
    panel.innerHTML = '';
    goEl.classList.remove('hidden');
    goEl.style.animation = 'none';
    void goEl.offsetWidth;
    goEl.style.animation = '';
    syncHud();
  };

  const finish = () => {
    phase = 'result';
    root.classList.remove('playing');
    const score = Math.max(0, Math.round(game.score));
    const { rec, newBest } = L.addResult(loadRecords(), id, score);
    saveRecords(rec);
    const coins = L.coinsFor(score);
    if (coins > 0) {
      o.save.doblones += coins;
      writeSave(o.save);
      document.dispatchEvent(new Event('menu-closed'));
    }
    const head =
      game.reason === 'lives' ? tx('¡Sin vidas!', 'Out of lives!') : game.reason === 'rounds' ? tx('¡Rondas terminadas!', 'All rounds done!') : tx('¡Tiempo!', 'Time!');
    panel.className = 'arc-panel';
    panel.innerHTML = `
      <div class="arc-card arc-res">
        <h2>${head}</h2>
        <div class="arc-big"><b>${fmt(score)}</b><small>${tx('puntos', 'points')}</small></div>
        ${newBest && score > 0 ? `<span class="arc-newbest">${tx('¡Nuevo récord!', 'New best!')}</span>` : `<div class="arc-meta"><span>${tx('Récord', 'Best')} <b>${fmt(rec.best[id] ?? 0)}</b></span></div>`}
        <div class="arc-earn">${COIN}<b>+${coins}</b><span>${tx('doblones', 'doubloons')}</span></div>
        <div class="arc-btns">
          <button class="arc-play arc-again">${tx('Repetir', 'Play again')}</button>
          <button class="arc-out">${tx('Salir', 'Exit')}</button>
        </div>
      </div>`;
    $('.arc-again').addEventListener('click', play);
    $('.arc-out').addEventListener('click', close);
  };

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt;
    if (phase === 'play') {
      game.update(dt);
      goT -= dt;
      if (goT <= 0 && !goEl.classList.contains('hidden')) goEl.classList.add('hidden');
      if (game.over) finish();
    }
    ctx.clearRect(0, 0, W, H);
    game.draw(ctx, now / 1000, phase !== 'start');
    syncHud();
  };

  // Entrada: dedo y ratón.
  let pid = -1;
  const pt = (e: PointerEvent): [number, number] => {
    const r = cv.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  cv.addEventListener('pointerdown', (e) => {
    if (phase !== 'play') return;
    e.preventDefault();
    pid = e.pointerId;
    try {
      cv.setPointerCapture(e.pointerId);
    } catch {
      /* puntero sintético */
    }
    game.down(...pt(e));
  });
  cv.addEventListener('pointermove', (e) => {
    if (phase !== 'play' || e.pointerId !== pid) return;
    game.move(...pt(e));
  });
  const up = (e: PointerEvent) => {
    if (e.pointerId !== pid) return;
    pid = -1;
    game.up();
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  // Teclado (escritorio). Esc cierra solo el minijuego, no la pantalla de detrás.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      close();
      return;
    }
    if (phase === 'play' && game.key) {
      game.key(e.key, e.type === 'keydown');
      if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault();
    } else if (e.type === 'keydown' && (e.key === 'Enter' || e.key === ' ') && phase !== 'play' && document.activeElement === document.body) {
      e.preventDefault();
      play();
    }
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  const ro = new ResizeObserver(resize);
  ro.observe(root);
  // Si la app pasa a segundo plano a mitad de partida, el reloj no corre.
  const onVis = () => {
    last = performance.now();
  };
  document.addEventListener('visibilitychange', onVis);

  function close() {
    cancelAnimationFrame(raf);
    raf = 0;
    ro.disconnect();
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKey, true);
    document.removeEventListener('visibilitychange', onVis);
    root.remove();
    if (!hadCovered) document.body.classList.remove('scene-covered');
    current = null;
    o.onClose?.();
  }
  current = { close };
  $('.arc-x').addEventListener('click', close);

  resize();
  showStart();
  syncHud();
  raf = requestAnimationFrame((n) => {
    last = n;
    loop(n);
  });
  return { close };
}
