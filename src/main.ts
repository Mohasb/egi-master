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
import { blockZoom } from './noZoom';
import { initOuting, boatSailed } from './boat/mp';

translateDom();
blockZoom();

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
const SCREENS = ['loadScreen', 'setup', 'home'];
function showScreen(id: string | null) {
  for (const s of SCREENS) {
    // La entrada se despide con un fundido (loadScreen.leave): se deja visible encima hasta que acaba.
    if (s === 'loadScreen' && $(s).classList.contains('ls-out')) continue;
    $(s).classList.toggle('hidden', s !== id);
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
// El barco es la forma de pesca principal: viene elegida salvo que el jugador saliera la última vez
// desde costa (se recuerda en este móvil al tocar ¡A Pescar!).
const HOME_MODE_KEY = 'egging-game.homeMode';
let homeMode: 'costa' | 'barco' = 'barco';
try {
  if (localStorage.getItem(HOME_MODE_KEY) === 'costa') homeMode = 'costa';
} catch {
  /* sin almacenamiento */
}
function rememberHomeMode() {
  try {
    localStorage.setItem(HOME_MODE_KEY, homeMode);
  } catch {
    /* sin almacenamiento */
  }
}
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
      ? tx('¡Arrr, grumete! Te he dejado el <b>Barco</b> listo, que es donde más tinta se saca. Si prefieres <b>Costa</b>, tócala. Dale a ¡A Pescar!: te enseño sobre la marcha.', 'Arrr, deckhand! I have the <b>Boat</b> ready for you: that is where the ink flows. Prefer the <b>Shore</b>? Tap it. Hit Fish!: I will teach you as we go.')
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

/** Aviso del capitán si el barco no puede zarpar (no se pudo crear su escena 3D en este dispositivo). */
type SoonKind = 'barco';
const SOON: Record<SoonKind, { t: [string, string]; p: [string, string]; li: [string, string][] }> = {
  barco: {
    t: ['El llaüt no arranca', 'The llaüt won\'t start'],
    p: ['Este móvil no ha podido preparar la escena del barco. Prueba esto y vuelve a intentarlo:', 'This phone could not set up the boat scene. Try this and have another go:'],
    li: [
      ['Cierra otras apps y pestañas abiertas.', 'Close other apps and open tabs.'],
      ['En <b>Ajustes</b>, pon los gráficos en calidad <b>baja</b>.', 'In <b>Settings</b>, set graphics quality to <b>low</b>.'],
      ['Mientras tanto, desde costa se pesca igual de bien.', 'Meanwhile, fishing from the shore works just as well.'],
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
  $('soonArt').innerHTML = BOAT_ART;
  $('soonArt').hidden = false;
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

/** Al acabar de cargar: bienvenida la primera vez y, si no, el puerto (con el capitán si falta el tutorial). */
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
  /** Funde la entrada con lo siguiente: la bienvenida la primera vez y, si no, el puerto. */
  leave() {
    const ls = $('loadScreen');
    ls.classList.add('ls-out');
    enterGame();
    setTimeout(() => {
      ls.classList.add('hidden');
      ls.classList.remove('ls-out');
      warming = false;
      updateCovered();
    }, 650);
  },
};

/**
 * Vídeos de las tarjetas del puerto (barco y costa en 3ª persona). Se piden solo cuando el puerto se
 * ve, se pausan si algo lo tapa o la pestaña se oculta y se sueltan del todo al salir a pescar (en
 * iPhone cada vídeo decodificado ocupa memoria). Con conexión lenta o ahorro de datos se quedan las
 * imágenes fijas.
 */
const homeVids = {
  list: [...document.querySelectorAll<HTMLVideoElement>('#home .hb-vid')],
  sync() {
    const home = $('home');
    const shown = !home.classList.contains('hidden');
    const play = shown && bootDone && !document.hidden && !document.body.classList.contains('scene-covered') && !slowNetwork();
    for (const v of this.list) {
      if (play) {
        if (!v.getAttribute('src')) {
          v.muted = true;
          v.src = v.dataset.src!;
          v.preload = 'auto';
          v.onplaying = () => v.classList.add('on');
        }
        if (v.paused) void v.play().catch(() => undefined);
      } else if (!shown && v.getAttribute('src')) {
        v.pause();
        v.onplaying = null;
        v.classList.remove('on');
        v.removeAttribute('src');
        v.load();
      } else if (!v.paused) v.pause();
    }
  },
};
{
  const mo = new MutationObserver(() => homeVids.sync());
  mo.observe($('home'), { attributes: true, attributeFilter: ['class'] });
  mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', () => homeVids.sync());
}

/**
 * El audio solo puede arrancar con un gesto: el primer toque en cualquier sitio (bienvenida, puerto…)
 * lo pone en marcha (y de paso los vídeos del puerto, si el navegador no los dejó arrancar solos).
 */
{
  const unlock = () => {
    audio.start();
    // Si el navegador no dejó arrancar los vídeos solos (ahorro de batería en iPhone), con el toque sí.
    homeVids.sync();
    for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) document.removeEventListener(ev, unlock, true);
  };
  for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(ev, unlock, true);
}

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
    const covered = document.hidden || document.body.classList.contains('scene-covered') || document.body.classList.contains('home-on') || !$('boatScreen').classList.contains('hidden');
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

// Puerto: tocar una forma de pesca la elige; ¡A Pescar! sale con la elegida.
document.querySelectorAll<HTMLElement>('.hb-mode').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelector('.hb-modes')?.classList.remove('hb-pick');
    if (b.dataset.mode === homeMode) return $('hbPlay').click();
    setHomeMode(b.dataset.mode as 'costa' | 'barco');
  }),
);
$('hbPlay').addEventListener('click', () => {
  rememberHomeMode();
  if (homeMode === 'costa') return void startFishing();
  const b = launchBoat();
  if (!b) return openSoon('barco');
  // Con sesión, la salida queda abierta para que los amigos se unan (src/boat/mp).
  boatSailed(b);
});
/** Abre el modo barco a pantalla completa (lo usan ¡A Pescar! y la salida con amigos). */
function launchBoat(): BoatMode | null {
  if (!game || !ensureBoat()) return null;
  showScreen(null);
  game.suspend();
  // Picada y pelea idénticas a la costa: el barco usa el carrete y la pelea del juego.
  boat!.setKit(game.boatKit());
  $('boatScreen').classList.remove('hidden');
  boatTo('play');
  return boat;
}
// Salida con amigos en barco (src/boat/mp): botón del puerto, invitaciones y lobby.
initOuting({ launch: launchBoat, save });
// Barco: su lienzo vive en la pantalla del barco (se cambia por uno nuevo al desmontar la escena).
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
function boatTo(where: 'home' | 'play') {
  if (!boat) return;
  // En el puerto la tarjeta del barco es una imagen fija: dos escenas WebGL a la vez en un móvil
  // son lentas y, en iPhone, pueden perder el contexto (lienzo en negro).
  if (where === 'home') {
    boat.setAttract(true); // oculta el HUD del barco (joystick incluido)
    boat.stop();
    return;
  }
  $('boatScreen').prepend(boatCanvas);
  boat.setAttract(false);
  boat.start();
}
$('soonOk').addEventListener('click', () => $('soonPop').classList.add('hidden'));
$('soonX').addEventListener('click', () => $('soonPop').classList.add('hidden'));
$('soonX').innerHTML = ICON.close;
setHomeMode(homeMode);

// Pantallas opacas: mientras se ven, el puerto 3D no se dibuja (el lienzo conserva la última imagen).
// (Mientras la entrada se despide, se deja pintar detrás para calentar la escena: «warming».)
// El puerto (menú principal) tiene su propio fondo (imagen nocturna del barco): mientras se ve, la escena
// de costa tampoco se dibuja (clase «home-on»; aparte de «scene-covered», que también pausa los vídeos de
// las tarjetas del puerto).
let warming = false;
const covers = ['coastMap', 'spotPicker', 'loadScreen', 'setup', 'feat'].map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
function updateCovered() {
  document.body.classList.toggle('scene-covered', covers.some((e) => !e.classList.contains('hidden') && !(warming && e.id === 'loadScreen')));
  document.body.classList.toggle('home-on', !$('home').classList.contains('hidden'));
}
{
  const mo = new MutationObserver(updateCovered);
  for (const e of [...covers, $('home')]) mo.observe(e, { attributes: true, attributeFilter: ['class'] });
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
 * pintado, se pasa directo al puerto (o a la bienvenida la primera vez). La barca (segunda escena 3D)
 * no se monta hasta que se juega en barco.
 */
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
async function boot() {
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
// Pantallas del puerto (tripulación, torneos, retos, arcade, Mi zona, perfil, buzón).
initFeatures({ save, stats: () => game?.stats ?? null, openMenu: (tab) => game?.openMenu(tab, true) });
void boot();
