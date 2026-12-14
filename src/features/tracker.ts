/**
 * Vigía de la partida para Retos del día y Logros. El juego guarda cada captura en save.catches,
 * pero no dónde se pescó ni si se soltó. Este vigía mira el guardado cada poco (es el mismo objeto
 * que usa el juego) y, cuando aparece una captura nueva, apunta la zona actual y deduce si se soltó:
 * al soltar sube la reputación (+2 / +3 / +12) y no se cobra nada; al quedársela la reputación no
 * sube (0, -4, -10).
 */
import { writeSave, type SaveData } from '../save';
import { ensureDay, ensureStats, observe, snapOf } from './state';

let timer = 0;
/** Arranca el vigía (una sola vez). */
export function startTracker(save: SaveData, everyMs = 1500) {
  if (timer) return;
  let prev = snapOf(save);
  ensureDay(save);
  ensureStats(save);
  timer = window.setInterval(() => {
    const day = save.daily?.day;
    const r = observe(save, prev);
    prev = r.snap;
    if (r.changed || save.daily?.day !== day) writeSave(save);
  }, everyMs);
}
