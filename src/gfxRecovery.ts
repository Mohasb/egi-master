/**
 * Pérdida del contexto WebGL (en iPhone pasa cuando el sistema anda justo de memoria gráfica).
 *
 * Antes se recargaba la página al recuperarlo. En iPhone eso era peor: la página nueva arranca
 * mientras la memoria de la anterior aún no se ha liberado, vuelve a quedarse sin memoria y el juego
 * «se reinicia» una y otra vez. Ahora:
 * - Al perderlo se muestra «Recuperando gráficos…» y Babylon lo restaura solo (texturas, sombreadores).
 * - Si no vuelve en unos segundos, último recurso: recargar, pero liberando antes la GPU y NUNCA dos
 *   veces seguidas (sessionStorage): si ya se recargó hace poco, se ofrece un botón y decide el jugador.
 * - Si se pierde más de una vez, la próxima vez arranca con gráficos ligeros.
 */
import type { AbstractEngine } from '@babylonjs/core';
import { tx } from './i18n';
import { gfxIsManual, setGfxDowngraded } from './device';

const RELOAD_KEY = 'egging-game.reloadAt';
const LOST_KEY = 'egging-game.ctxLost';
/** Entre dos recargas automáticas, como mínimo (cualquier motivo: gráficos o nube). */
const GUARD_MS = 5 * 60_000;
/** Si el contexto no vuelve en este tiempo, se recurre a recargar. */
const RESTORE_WAIT_MS = 10_000;

const engines = new Set<AbstractEngine>();
const attached = new WeakSet<AbstractEngine>();
let leaving = false;
let overlay: HTMLElement | null = null;
let lostCount = 0;

function ss(k: string): string | null {
  try {
    return sessionStorage.getItem(k);
  } catch {
    return null;
  }
}
function ssSet(k: string, v: string) {
  try {
    sessionStorage.setItem(k, v);
  } catch {
    /* modo privado: sin memoria entre recargas → no se recarga sola (ver canAutoReload) */
  }
}

/** ¿Se puede recargar sin que lo pida el jugador? (no si ya se hizo hace poco o no hay sessionStorage). */
export function canAutoReload(): boolean {
  const v = ss(RELOAD_KEY);
  if (v === null) {
    // Sin sessionStorage no se puede llevar la cuenta: nunca recargar solo (evita bucles).
    try {
      sessionStorage.setItem('egging-game.ssTest', '1');
      sessionStorage.removeItem('egging-game.ssTest');
    } catch {
      return false;
    }
    return true;
  }
  return Date.now() - Number(v) > GUARD_MS;
}

/** Suelta la memoria gráfica de todas las escenas ya (sin esperar al recolector) antes de recargar. */
function releaseGpu() {
  leaving = true;
  for (const e of engines) {
    try {
      e.stopRenderLoop();
      const gl = (e as unknown as { _gl?: WebGLRenderingContext })._gl;
      e.dispose();
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      /* da igual: se va a recargar */
    }
  }
  engines.clear();
}

/**
 * Recarga la página de forma segura: libera antes la GPU y espera un momento (en iPhone, si la página
 * nueva arranca con la memoria de la vieja aún ocupada, se vuelve a cerrar). `force` = lo pidió el
 * jugador (botón): se salta la protección contra recargas seguidas.
 * Devuelve false si no se recarga (ya se recargó hace poco).
 */
export function safeReload(force = false): boolean {
  if (!force && !canAutoReload()) return false;
  ssSet(RELOAD_KEY, String(Date.now()));
  releaseGpu();
  setTimeout(() => location.reload(), 400);
  return true;
}

function showOverlay(withButton: boolean) {
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'gfxRecover';
    overlay.setAttribute('role', 'status');
    overlay.style.cssText =
      'position:fixed;left:50%;top:max(16px,env(safe-area-inset-top));transform:translateX(-50%);z-index:9999;display:flex;gap:10px;align-items:center;padding:10px 16px;border-radius:999px;background:rgba(8,22,34,.88);color:#fff;font:600 14px/1.2 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.35);pointer-events:auto';
    document.body.append(overlay);
  }
  overlay.innerHTML = `<span>${withButton ? tx('Los gráficos no se han recuperado.', 'Graphics did not recover.') : tx('Recuperando gráficos…', 'Recovering graphics…')}</span>`;
  if (withButton) {
    const b = document.createElement('button');
    b.textContent = tx('Recargar', 'Reload');
    b.style.cssText = 'border:0;border-radius:999px;padding:6px 12px;background:#ffb020;color:#1a1200;font:700 13px system-ui,sans-serif';
    b.onclick = () => safeReload(true);
    overlay.append(b);
  }
}
function hideOverlay() {
  overlay?.remove();
  overlay = null;
}

/**
 * Quita los «al recuperar el contexto, recarga la página» que haya puesto otro código en este motor
 * (p. ej. el de world.ts) sin tocar los de Babylon (la tabla BRDF del PBR se rehace con uno).
 */
export function dropReloadObservers(engine: AbstractEngine) {
  const obs = engine.onContextRestoredObservable;
  for (const o of [...obs.observers]) if (/location\.reload\(\)/.test(String(o.callback))) obs.remove(o);
}

/** Vigila la pérdida del contexto de este motor (una vez por motor). */
export function attachContextRecovery(engine: AbstractEngine) {
  dropReloadObservers(engine);
  engines.add(engine);
  if (attached.has(engine)) return;
  attached.add(engine);
  engine.onDisposeObservable.add(() => engines.delete(engine));
  let timer = 0;
  engine.onContextLostObservable.add(() => {
    if (leaving) return;
    lostCount++;
    const total = Number(ss(LOST_KEY) ?? 0) + 1;
    ssSet(LOST_KEY, String(total));
    // Segunda pérdida (en esta sesión del navegador, aunque se haya recargado): el móvil no da para
    // estos gráficos; la próxima vez, ligeros.
    if (total >= 2 && !gfxIsManual()) setGfxDowngraded();
    showOverlay(false);
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (leaving) return;
      if (!safeReload()) showOverlay(true);
    }, RESTORE_WAIT_MS);
  });
  engine.onContextRestoredObservable.add(() => {
    clearTimeout(timer);
    // Babylon ya ha rehecho texturas y sombreadores; se espera a que las escenas estén listas.
    const ready = engine.scenes.map((s) => s.whenReadyAsync().catch(() => undefined));
    void Promise.race([Promise.all(ready), new Promise((r) => setTimeout(r, 8000))]).then(() => {
      if (!leaving) hideOverlay();
    });
  });
}

/** Para pruebas: cuántas pérdidas de contexto ha habido en esta página. */
export const contextLosses = () => lostCount;
