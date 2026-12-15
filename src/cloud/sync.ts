/**
 * Partida en la nube (tabla egi_saves, una fila por jugador).
 *
 * Para decidir qué partida vale se compara el CONTENIDO (no la hora del móvil):
 * - Este dispositivo recuerda cómo estaba la partida la última vez que sincronizó («huella»).
 * - Si la nube cambió desde entonces (se jugó en otro móvil) y aquí no, se baja la de la nube.
 * - Si aquí cambió y en la nube no, se sube.
 * - Si cambiaron las dos, o es la primera vez en este dispositivo y las dos tienen progreso, se
 *   pregunta al jugador cuál quiere.
 * Los ajustes (gráficos, controles, mano, calibración) son de cada dispositivo y no viajan.
 */
import { SAVE_KEY } from '../config/game';
import { supabase } from './client';
import { profile } from './account';
import { safeReload } from '../gfxRecovery';

const META = 'egging-game.cloud.v1';
/** Partida de la nube pendiente de aplicar al arrancar (main.ts la pasa a la partida antes de cargarla). */
export const PENDING = 'egging-game.cloud.pending';
type Meta = { uid: string; print: string; at: number };
type Raw = Record<string, unknown> & { savedAt?: number; settings?: unknown; calibThreshold?: unknown; doblones?: number; catches?: unknown[]; reputation?: number; tutorialDone?: boolean };

export type SyncState = { kind: 'off' } | { kind: 'busy' } | { kind: 'ok'; at: number } | { kind: 'error'; msg: string };
let state: SyncState = { kind: 'off' };
const subs = new Set<(s: SyncState) => void>();
export const syncState = () => state;
export function onSync(fn: (s: SyncState) => void) {
  subs.add(fn);
  return () => subs.delete(fn);
}
function setState(s: SyncState) {
  state = s;
  subs.forEach((f) => f(s));
}

function readLocal(): Raw | null {
  try {
    const r = localStorage.getItem(SAVE_KEY);
    return r ? (JSON.parse(r) as Raw) : null;
  } catch {
    return null;
  }
}
function readMeta(): Meta | null {
  try {
    return JSON.parse(localStorage.getItem(META) ?? 'null') as Meta | null;
  } catch {
    return null;
  }
}

/** JSON con las claves ordenadas (la base de datos las devuelve en otro orden). */
function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}';
  }
  return JSON.stringify(v ?? null);
}

/** Huella del progreso (sin ajustes ni fechas). */
function print(d: Raw | null): string {
  if (!d) return '';
  const { savedAt: _a, settings: _s, calibThreshold: _c, ...rest } = d;
  const json = stable(rest);
  let h = 2166136261;
  for (let i = 0; i < json.length; i++) h = Math.imul(h ^ json.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36) + ':' + json.length;
}

/** ¿Partida sin nada jugado? (recién instalado: se puede sustituir sin preguntar). */
function fresh(d: Raw | null): boolean {
  return !d || (!d.tutorialDone && !(d.catches?.length ?? 0));
}

/** Resumen para la pregunta «¿cuál quieres?». */
export function summary(d: Raw) {
  return { coins: d.doblones ?? 0, catches: (d.catches ?? []).filter((c) => !(c as { trash?: boolean }).trash).length, rep: d.reputation ?? 0, at: d.savedAt ?? 0 };
}

export type Choice = (local: ReturnType<typeof summary>, cloud: ReturnType<typeof summary>) => Promise<'local' | 'cloud'>;

/**
 * Se ha bajado la partida de la nube pero aún no se ha recargado (ya hubo una recarga hace poco):
 * mientras tanto no se sube nada, para no pisar la de la nube con la que sigue en memoria.
 */
let held = false;
let onHeld: (() => void) | null = null;
/** Qué hacer si la partida de la nube no se puede aplicar ya (aviso con botón «Recargar»). */
export function onAdoptHeld(fn: () => void) {
  onHeld = fn;
}

/**
 * Pone la partida de la nube en este dispositivo (respetando sus ajustes) y recarga. La recarga es
 * «segura» (suelta antes la memoria gráfica) y nunca dos veces seguidas: si ya se recargó hace poco,
 * se avisa al jugador y recarga él cuando quiera (evita cualquier bucle de recargas).
 */
function adopt(remote: Raw, uid: string) {
  const local = readLocal();
  const merged = { ...remote, settings: local?.settings ?? remote.settings, calibThreshold: local?.calibThreshold ?? null };
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(merged));
    // Copia aparte: la partida que sigue en memoria hasta recargar podría volver a guardarse encima.
    localStorage.setItem(PENDING, JSON.stringify(merged));
    localStorage.setItem(META, JSON.stringify({ uid, print: print(merged), at: Date.now() } satisfies Meta));
    sessionStorage.setItem('egging-game.cloud.adopted', '1');
  } catch {
    // Sin almacenamiento no hay forma de aplicarla tras recargar: se sigue con la de aquí.
    return setState({ kind: 'error', msg: 'storage' });
  }
  held = true;
  if (!safeReload()) {
    setState({ kind: 'ok', at: Date.now() });
    onHeld?.();
  }
}

async function push(uid: string, local: Raw) {
  const sb = await supabase();
  const { error } = await sb.from('egi_saves').upsert({ user_id: uid, data: local });
  if (error) throw error;
  localStorage.setItem(META, JSON.stringify({ uid, print: print(local), at: Date.now() } satisfies Meta));
}

/** Sincroniza ahora. `ask` se usa si hay que elegir entre dos partidas con progreso. */
export async function syncNow(ask: Choice): Promise<void> {
  if (held) return;
  const p = profile();
  if (!p) return setState({ kind: 'off' });
  setState({ kind: 'busy' });
  try {
    const sb = await supabase();
    const { data, error } = await sb.from('egi_saves').select('data').eq('user_id', p.id).maybeSingle();
    if (error) throw error;
    const remote = (data?.data as Raw | undefined) ?? null;
    const local = readLocal();
    const meta = readMeta();
    const lp = print(local);
    const rp = print(remote);
    if (!remote) {
      if (local) await push(p.id, local);
    } else if (lp === rp) {
      localStorage.setItem(META, JSON.stringify({ uid: p.id, print: lp, at: Date.now() } satisfies Meta));
    } else if (meta?.uid === p.id) {
      const localChanged = lp !== meta.print;
      const remoteChanged = rp !== meta.print;
      if (remoteChanged && !localChanged) return adopt(remote, p.id);
      if (localChanged && !remoteChanged) await push(p.id, local!);
      else if ((await ask(summary(local ?? {}), summary(remote))) === 'cloud') return adopt(remote, p.id);
      else await push(p.id, local!);
    } else if (fresh(local)) {
      return adopt(remote, p.id);
    } else if ((await ask(summary(local!), summary(remote))) === 'cloud') {
      return adopt(remote, p.id);
    } else {
      await push(p.id, local!);
    }
    setState({ kind: 'ok', at: Date.now() });
  } catch (e) {
    setState({ kind: 'error', msg: e instanceof Error ? e.message : String(e) });
  }
}

/** Tras cada guardado, se sube a los pocos segundos (y al salir de la app, enseguida). */
let timer = 0;
let auto = false;
export function startAutoSync() {
  if (auto) return;
  auto = true;
  const flush = async () => {
    clearTimeout(timer);
    const p = profile();
    const local = readLocal();
    const meta = readMeta();
    if (held || !p || !local || meta?.uid !== p.id || print(local) === meta.print) return;
    setState({ kind: 'busy' });
    try {
      await push(p.id, local);
      setState({ kind: 'ok', at: Date.now() });
    } catch (e) {
      setState({ kind: 'error', msg: e instanceof Error ? e.message : String(e) });
    }
  };
  window.addEventListener('save-written', () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => void flush(), 5000);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void flush();
  });
}

/** Al cerrar sesión, este dispositivo se queda con su partida pero deja de estar ligado a la cuenta. */
export function forgetLink() {
  localStorage.removeItem(META);
  setState({ kind: 'off' });
}
