import './style.css';
import { GAME, SAVE_KEY } from './config/game';
import { GameAudio } from './audio/audio';
import { MotionInput } from './input/motion';
import { loadSave, writeSave } from './save';
import { Game } from './game';
import { CAPTAIN, COIN, ICON } from './ui/icons';
import { BOAT_ART } from './ui/homeArt';
import { BoatMode } from './boat/BoatMode';
import { tx, isEn, translateDom, LOCALE } from './i18n';
import tipsData from './data/tips.json';
import { texturesReady, prefetchTextures } from './render/env/textures';
import { initFeatures } from './ui/features';
import { applyTesterPerks, setLiveSave } from './tester';
import { safeReload } from './gfxRecovery';
import { compactGeometry } from './memory';
import { autoQuality, slowNetwork, gfxIsManual, gfxDowngraded, setGfxDowngraded } from './device';

translateDom();

document.title = GAME.name;

// Partida bajada de la nube justo antes de recargar (src/cloud/sync.ts, adopt): se aplica ahora.
try {
  const pending = localStorage.getItem('egging-game.cloud.pending');
  if (pending) {
    localStorage.setItem(SAVE_KEY, pending);
    localStorage.removeItem('egging-game.cloud.pending');
  }
} catch {
  /* sin almacenamiento */
}
const save = loadSave();
// Calidad gráfica: la elige el juego según el dispositivo (PC altos, móvil medios, móvil justo o red
// lenta ligeros) hasta que el jugador la cambie a mano en Ajustes. Si el vigilante de fps vio que no
// tiraba, ligeros. Esto también corrige las partidas guardadas con «altos» en un móvil.
const auto = autoQuality();
if (!gfxIsManual()) save.settings.quality = gfxDowngraded() ? 'baja' : auto.quality;
applyTesterPerks(save);
writeSave(save);
// Modo tester activado desde la cuenta: se aplica en caliente a esta partida (sin recargar).
setLiveSave(save, () => {
  if (game && !$('home').classList.contains('hidden')) refreshHomeStats();
});
const audio = new GameAudio();
const motion = new MotionInput();
if (save.calibThreshold) motion.threshold = save.calibThreshold;

let game: Game | null = null;


const $ = (id: string) => document.getElementById(id)!;
const SCREENS = ['start', 'loadScreen', 'setup', 'home'];
function showScreen(id: string | null) {
  for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id);
  // Fuera de la portada, la escena del puerto vuelve a ocupar toda la pantalla.
  if (id !== 'start') demos.stop();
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
function showHome(first = false) {
  refreshHomeStats();
  showScreen('home');
  const scr = $('home');
  scr.classList.remove('enter');
  void scr.offsetWidth;
  scr.classList.add('enter');
  boatTo('home');
  captainSay(
    first
      ? tx('¡Arrr, grumete! ¿Cómo quieres pescar? Elige <b>Costa</b> o <b>Barco</b> y dale a ¡A Pescar!: te enseño sobre la marcha.', 'Arrr, deckhand! How do you want to fish? Pick <b>Shore</b> or <b>Boat</b> and hit Fish!: I will teach you as we go.')
      : greeting(),
    first ? 9000 : 5200,
    900,
  );
  if (first) document.querySelector('.hb-modes')?.classList.add('hb-pick');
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
  // Grumete (arcade) viene elegido por defecto; el resto hay que elegirlo.
  const picked: Record<string, string | undefined> = { mode: 'arcade' };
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
    // Primero se elige costa o barco en el puerto; cada estilo tiene su tutorial al entrar la primera vez.
    showHome(true);
  };
  showScreen('setup');
}

/** Tras «¡A Pescar!»: bienvenida la primera vez, tutorial si falta, o el menú principal. */
function enterGame() {
  if (!save.onboarded) showSetup();
  else showHome(!save.tutorialDone && !save.boat?.intro);
}

// ---- Pantalla de entrada: el logo en grande mientras carga, con los consejos del capitán y lo que se
// va preparando abajo del todo. Las animaciones son solo CSS (transform/opacity) para que sigan
// moviéndose aunque el hilo principal esté ocupado montando la escena.
let bootDone = false;
let loadProgress = 0;
const loadScreen = {
  timer: 0 as number | undefined,
  show() {
    showScreen('loadScreen');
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
    $('lsStep').textContent = tx('¡Listo! Zarpamos…', 'Ready! Setting sail…');
  },
  /** Funde la entrada con la portada (los vídeos de demostración y ¡A Pescar!). */
  leave() {
    const ls = $('loadScreen');
    $('start').classList.remove('hidden');
    demos.start();
    ls.classList.add('ls-out');
    setTimeout(() => {
      ls.classList.add('hidden');
      ls.classList.remove('ls-out');
      warming = false;
      updateCovered();
    }, 650);
  },
};

/**
 * Portada: vídeos cortos de demostración en lugar de escenas 3D en vivo (desde costa en 3ª y 1ª
 * persona, alternando, y en barco). Se piden solo cuando el juego ya está cargado; con conexión lenta
 * o ahorro de datos se quedan las imágenes fijas.
 */
const demos = {
  on: false,
  shoreIdx: 0,
  start() {
    if (this.on) return;
    this.on = true;
    if (slowNetwork()) return;
    const shore = [...document.querySelectorAll<HTMLVideoElement>('.sx-shore .sx-vid')];
    const boatV = document.querySelector<HTMLVideoElement>('.sx-boat .sx-vid')!;
    const view = $('sxView');
    const label = (i: number) => (view.textContent = i === 0 ? tx('3ª persona', '3rd person') : tx('1ª persona', '1st person'));
    const load = (v: HTMLVideoElement) => {
      if (!v.getAttribute('src')) {
        v.src = v.dataset.src!;
        v.preload = 'auto';
        // Fundido: el vídeo que empieza a sonar se muestra y su pareja (si la hay) se apaga.
        v.onplaying = () => {
          v.parentElement!.querySelectorAll('.sx-vid').forEach((x) => x.classList.toggle('on', x === v));
        };
      }
    };
    const playShore = (i: number) => {
      this.shoreIdx = i;
      const v = shore[i];
      load(v);
      load(shore[1 - i]);
      v.currentTime = 0;
      void v.play().catch(() => undefined);
      label(i);
    };
    shore.forEach((v, i) =>
      (v.onended = () => {
        if (this.on) playShore(1 - i);
      }),
    );
    playShore(this.shoreIdx);
    load(boatV);
    void boatV.play().catch(() => undefined);
  },
  stop() {
    if (!this.on) return;
    this.on = false;
    // Fuera de la portada los vídeos no se ven: se sueltan del todo (en iPhone cada vídeo
    // decodificado ocupa memoria). Si se vuelve a la portada, se piden otra vez.
    document.querySelectorAll<HTMLVideoElement>('.sx-vid').forEach((v) => {
      v.pause();
      v.onended = null;
      v.onplaying = null;
      v.removeAttribute('src');
      v.load();
    });
  },
};

/** Aviso del capitán abajo (gráficos ligeros, etc.), con un botón opcional. */
function notice(html: string, action?: { label: string; run: () => void }, ms = 9000) {
  document.getElementById('gfxNote')?.remove();
  const el = document.createElement('div');
  el.id = 'gfxNote';
  el.innerHTML = `<span class="gn-cap">${CAPTAIN}</span><p>${html}</p>`;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = (e) => {
      e.stopPropagation();
      action.run();
    };
    el.append(b);
  }
  el.onclick = () => el.remove();
  document.body.append(el);
  setTimeout(() => el.remove(), ms);
}

/**
 * Vigilante de fluidez: si el juego va a tirones (menos de ~22 fps dos ratos seguidos de 8 s con la
 * escena a la vista), se apunta bajar a gráficos ligeros y se ofrece recargar.
 */
function watchFps() {
  if (gfxIsManual() || save.settings.quality === 'baja') return;
  let frames = 0;
  let t0 = performance.now();
  let slow = 0;
  const tick = () => {
    const now = performance.now();
    const covered = document.hidden || document.body.classList.contains('scene-covered') || !$('boatScreen').classList.contains('hidden');
    if (covered) {
      frames = 0;
      t0 = now;
    } else {
      frames++;
      if (now - t0 >= 8000) {
        const fps = (frames * 1000) / (now - t0);
        slow = fps < 22 ? slow + 1 : 0;
        frames = 0;
        t0 = now;
        if (slow >= 2) {
          setGfxDowngraded();
          notice(tx('Arrr, tu móvil va justo con estos gráficos. Pasamos a <b>gráficos ligeros</b> para que vaya fluido.', 'Arrr, your phone is struggling. Switching to <b>light graphics</b> so it runs smoothly.'), { label: tx('Recargar', 'Reload'), run: () => safeReload(true) }, 20000);
          return;
        }
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

$('btnGo').addEventListener('click', () => {
  audio.start();
  if (bootDone) enterGame();
});
// Puerto: tocar una forma de pesca la elige; ¡A Pescar! sale con la elegida.
document.querySelectorAll<HTMLElement>('.hb-mode').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelector('.hb-modes')?.classList.remove('hb-pick');
    if (b.dataset.mode === homeMode) return $('hbPlay').click();
    setHomeMode(b.dataset.mode as 'costa' | 'barco');
  }),
);
$('hbPlay').addEventListener('click', () => {
  if (homeMode === 'costa') return void startFishing();
  if (!ensureBoat()) return openSoon('barco');
  showScreen(null);
  game!.suspend();
  // Picada y pelea idénticas a la costa: el barco usa el carrete y la pelea del juego.
  boat!.setKit(game!.boatKit());
  $('boatScreen').classList.remove('hidden');
  boatTo('play');
});
// Barco: el mismo lienzo se mueve entre la portada, la tarjeta del menú y la pantalla completa (prototipo).
let boatCanvas = $('boatCanvas') as HTMLCanvasElement;
function disposeBoat() {
  if (!boat) return;
  const old = boatCanvas;
  try {
    boat.dispose();
  } catch {
    /* ya estaba a medias */
  }
  boat = null;
  // Lienzo nuevo: el contexto WebGL del viejo se suelta ya (sin esperar al recolector de basura).
  const fresh = old.cloneNode(false) as HTMLCanvasElement;
  old.replaceWith(fresh);
  boatCanvas = fresh;
  try {
    (old.getContext('webgl2') ?? old.getContext('webgl'))?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    /* sin contexto */
  }
}
let boat: BoatMode | null = null;
/**
 * La barca es una segunda escena WebGL. En móvil no se crea hasta que se va a jugar en barco: dos
 * escenas a la vez son demasiada memoria para un teléfono (en iPhone llegaban a colgarlo).
 */
function ensureBoat(): BoatMode | null {
  if (boat) return boat;
  try {
    boat = new BoatMode(boatCanvas, { attract: true, quality: save.settings.quality === 'alta' ? 'alta' : 'baja' });
    if (import.meta.env.DEV || location.search.includes('debug')) (window as unknown as { boat: BoatMode }).boat = boat;
    boat.onExit = () => {
      $('boatScreen').classList.add('hidden');
      // Al volver al puerto, la escena del barco se desmonta entera (segunda escena WebGL: en iPhone,
      // dos a la vez agotan la memoria gráfica). Se vuelve a montar si se sale otra vez en barco.
      disposeBoat();
      game!.resume();
      showHome();
    };
  } catch {
    boat = null;
  }
  return boat;
}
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
// (Mientras la entrada se despide, se deja pintar detrás para calentar la escena: «warming».)
let warming = false;
const covers = ['start', 'coastMap', 'spotPicker', 'loadScreen', 'setup', 'feat'].map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
function updateCovered() {
  document.body.classList.toggle('scene-covered', covers.some((e) => !e.classList.contains('hidden') && !(warming && e.id === 'loadScreen')));
}
{
  const mo = new MutationObserver(updateCovered);
  for (const e of covers) mo.observe(e, { attributes: true, attributeFilter: ['class'] });
  updateCovered();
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
 * Arranque. Primero la entrada (logo y consejos); se monta el puerto detrás y, cuando está listo y
 * pintado, se pasa a la portada con los vídeos de demostración. La barca (segunda escena 3D) no se
 * monta hasta que se juega en barco.
 */
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
async function boot() {
  $('btnGoTxt').textContent = tx('¡A Pescar!', "Let's fish!");
  loadScreen.show();
  // Las texturas del puerto (pre-generadas) se descargan mientras se monta la escena. Mismo tamaño
  // que elige world.ts: 256 px con gráficos ligeros, 512 si no.
  prefetchTextures(save.settings.quality === 'baja' ? 256 : 512);
  if (!gfxIsManual() && save.settings.quality === 'baja') {
    $('lsGfx').innerHTML = auto.reason === 'red'
      ? tx('Conexión lenta: jugarás con <b>gráficos ligeros</b> hasta que mejore.', 'Slow connection: you will play with <b>light graphics</b> until it improves.')
      : tx('Tu dispositivo va justo: jugarás con <b>gráficos ligeros</b>. Puedes cambiarlo en Ajustes.', 'Your device is a bit slow: you will play with <b>light graphics</b>. You can change it in Settings.');
    $('lsGfx').hidden = false;
  }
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
  // Se deja pintar el puerto detrás de la entrada unos fotogramas (sombreadores y texturas ya en la
  // GPU) para que al aparecer no dé tirones.
  warming = true;
  updateCovered();
  for (let i = 0; i < 4; i++) await nextFrame();
  loadScreen.finish();
  await new Promise((r) => setTimeout(r, 350));
  document.body.classList.add('ready');
  bootDone = true;
  loadScreen.leave();
  watchFps();
  // Copias de los vértices en memoria, a la mitad o menos (ver memory.ts). Un rato después de arrancar,
  // para no sumarse al pico de memoria de los primeros fotogramas.
  setTimeout(() => compactGeometry(game!.world.scene), 3000);
  // Cuenta (común con Pocopescas): si hay sesión o se vuelve de Google, se recupera y se sincroniza.
  void import('./cloud/view').then((m) => m.bootCloud((html, action) => notice(html, action, action ? 30000 : 9000)));
}
// Pantallas de vista previa (tripulación, torneos, retos, arcade, Mi zona, perfil, buzón).
initFeatures({ save, stats: () => game?.stats ?? null, openMenu: (tab) => game?.openMenu(tab, true) });
void boot();
