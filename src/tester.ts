/**
 * Modo tester: algunas cuentas (las que estén en la tabla egi_testers de Supabase) tienen todo
 * desbloqueado para probar el juego: doblones de sobra y todas las jibioneras en la caja.
 * La marca se guarda en el dispositivo al entrar con la cuenta y se quita al cerrar sesión.
 */
import { JIGS } from './data/tackle';
import { jigKey } from './data/economy';
import { writeSave, type SaveData } from './save';

const KEY = 'egging-game.tester';
const COINS = 999_999;

export function isTester(): boolean {
  try {
    return !!localStorage.getItem(KEY);
  } catch {
    return false;
  }
}
/** Devuelve true si ha cambiado (el desbloqueo se aplica en caliente con applyTesterLive). */
export function setTester(uid: string | null): boolean {
  const before = localStorage.getItem(KEY);
  if (uid) localStorage.setItem(KEY, uid);
  else localStorage.removeItem(KEY);
  return before !== (uid ?? null);
}

let live: { save: SaveData; refresh: () => void } | null = null;
/** La partida en curso (main.ts): para aplicar el modo tester sin recargar la página. */
export function setLiveSave(save: SaveData, refresh: () => void) {
  live = { save, refresh };
}
/** Aplica el desbloqueo a la partida en curso, la guarda y refresca lo que se ve (sin recargar). */
export function applyTesterLive(): void {
  if (!live || !isTester()) return;
  applyTesterPerks(live.save);
  writeSave(live.save);
  live.refresh();
}

/** Rellena la partida con todo (se llama al arrancar si es tester). */
export function applyTesterPerks(s: SaveData): void {
  if (!isTester()) return;
  s.doblones = Math.max(s.doblones, COINS);
  for (const j of JIGS) j.colors.forEach((_, ci) => (s.box[jigKey(j.id, ci)] = Math.max(s.box[jigKey(j.id, ci)] ?? 0, 99)));
}
