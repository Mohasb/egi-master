/**
 * Qué gráficos aguanta este dispositivo. En PC, altos; en móviles, medios (mismo aspecto, sin
 * cascadas de sombra ni HDR); en móviles justos o con conexión lenta, ligeros.
 */
import type { Quality } from './render/world';

type NavExtra = Navigator & { deviceMemory?: number; connection?: { effectiveType?: string; saveData?: boolean } };
const nav = navigator as NavExtra;

export const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const IS_MOBILE = IS_IOS || /Android|Mobi/i.test(navigator.userAgent) || (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);

/** Conexión lenta o ahorro de datos (no existe en iPhone: allí no se sabe y se da por buena). */
export function slowNetwork(): boolean {
  const c = nav.connection;
  if (!c) return false;
  return !!c.saveData || c.effectiveType === 'slow-2g' || c.effectiveType === '2g' || c.effectiveType === '3g';
}

/** Móvil con poca memoria o pocos núcleos (Android lo dice; iPhone no). */
export function weakDevice(): boolean {
  if (!IS_MOBILE) return false;
  const mem = nav.deviceMemory;
  if (mem !== undefined && mem <= 3) return true;
  if (!IS_IOS && (navigator.hardwareConcurrency ?? 8) <= 4) return true;
  return false;
}

export function autoQuality(): { quality: Quality; reason: 'pc' | 'movil' | 'justo' | 'red' } {
  if (!IS_MOBILE) return { quality: 'alta', reason: 'pc' };
  if (weakDevice()) return { quality: 'baja', reason: 'justo' };
  if (slowNetwork()) return { quality: 'baja', reason: 'red' };
  return { quality: 'media', reason: 'movil' };
}

/** La calidad la elige el juego hasta que el jugador la cambie en Ajustes. */
const KEY = 'egging-game.gfx.v2';
export function gfxIsManual(): boolean {
  return localStorage.getItem(KEY) === 'manual';
}
export function setGfxManual() {
  localStorage.setItem(KEY, 'manual');
}
/** Bajada automática pedida por el vigilante de fps (se aplica al recargar). */
const DOWN = 'egging-game.gfx.down';
export function gfxDowngraded(): boolean {
  return localStorage.getItem(DOWN) === '1';
}
export function setGfxDowngraded() {
  localStorage.setItem(DOWN, '1');
}
