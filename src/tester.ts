/**
 * Modo tester: algunas cuentas (las que estén en la tabla egi_testers de Supabase) tienen todo
 * desbloqueado para probar el juego: doblones de sobra y todas las jibioneras en la caja.
 * La marca se guarda en el dispositivo al entrar con la cuenta y se quita al cerrar sesión.
 */
import { JIGS } from './data/tackle';
import { jigKey } from './data/economy';
import type { SaveData } from './save';

const KEY = 'egging-game.tester';
const COINS = 999_999;

export function isTester(): boolean {
  try {
    return !!localStorage.getItem(KEY);
  } catch {
    return false;
  }
}
/** Devuelve true si ha cambiado (hay que recargar para aplicarlo). */
export function setTester(uid: string | null): boolean {
  const before = localStorage.getItem(KEY);
  if (uid) localStorage.setItem(KEY, uid);
  else localStorage.removeItem(KEY);
  return before !== (uid ?? null);
}

/** Rellena la partida con todo (se llama al arrancar si es tester). */
export function applyTesterPerks(s: SaveData): void {
  if (!isTester()) return;
  s.doblones = Math.max(s.doblones, COINS);
  for (const j of JIGS) j.colors.forEach((_, ci) => (s.box[jigKey(j.id, ci)] = Math.max(s.box[jigKey(j.id, ci)] ?? 0, 99)));
}
