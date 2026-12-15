/**
 * Estado de Retos del día, Logros y contadores extra que se guarda en la partida (campos opcionales
 * de SaveData: las partidas antiguas no los tienen y se crean al vuelo).
 * Sin dependencias del motor 3D para poder probarlo con Vitest.
 */
import type { Catch } from '../sim/fishing';
import { SPECIES } from '../data/species';
import type { RecipeId } from '../data/recipes';

/** Zonas de pesca: el puerto (muelle y espigones), la Cala y la Punta. */
export type Zone = 'puerto' | 'cala' | 'punta';
export const ZONES: Zone[] = ['puerto', 'cala', 'punta'];

/** Progreso de un día (se reinicia a medianoche). */
export interface DayProg {
  /** Calamares y chipirones. */
  squid: number;
  /** Cualquier captura (sin contar basura). */
  catches: number;
  /** Mayor calamar del día (g). */
  maxSquidG: number;
  /** Capturas de noche (hora de la partida). */
  night: number;
  /** Devueltas al agua (deducido al guardarse la captura). */
  released: number;
  /** Pequeñas devueltas al agua. */
  releasedSmall: number;
  /** Basura sacada del fondo. */
  trash: number;
  /** Zonas donde has sacado algo hoy. */
  zones: Zone[];
}

export interface DailyState {
  /** Día AAAA-MM-DD (hora local). */
  day: string;
  prog: DayProg;
  /** Índices de retos ya cobrados. */
  claimed: number[];
  /** Cofre del día abierto. */
  chest: boolean;
  /** Días seguidos abriendo el cofre. */
  streak: number;
  /** Último día en que se abrió el cofre. */
  lastChest?: string;
  /** Plato del día que pide el Capitán (src/features/cooking.ts). */
  dish?: { day: string; recipe: RecipeId; done: boolean };
}

/** Contadores de toda la partida que no se pueden sacar de save.catches. */
export interface FeatStats {
  released: number;
  releasedSmall: number;
  /** Calamares contados desde que existe el contador (save.catches se recorta a 300). */
  squid: number;
  zones: Zone[];
}

export type AchState = 'got' | 'claimed';

/** Lo mínimo de la partida que usan estas funciones (SaveData lo cumple). */
export interface FeatSave {
  catches: Catch[];
  cleaned: number;
  reputation: number;
  doblones: number;
  placeId?: string;
  daily?: DailyState;
  fstats?: FeatStats;
  achievements?: Record<string, AchState>;
  /** Recetario del Capitán (src/features/cooking.ts). */
  cookbook?: Partial<Record<RecipeId, { n: number }>>;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Clave del día en hora local: AAAA-MM-DD. */
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Día anterior a una clave AAAA-MM-DD. */
export function prevDay(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d - 1, 12));
}
/** Próxima medianoche local (ms). */
export function nextMidnight(now = new Date()): number {
  const m = new Date(now);
  m.setHours(24, 0, 0, 0);
  return m.getTime();
}

export const emptyProg = (): DayProg => ({ squid: 0, catches: 0, maxSquidG: 0, night: 0, released: 0, releasedSmall: 0, trash: 0, zones: [] });
export const emptyStats = (): FeatStats => ({ released: 0, releasedSmall: 0, squid: 0, zones: [] });

/** Asegura el estado del día de hoy (y lo renueva si ha cambiado el día). */
export function ensureDay(s: FeatSave, now = new Date()): DailyState {
  const day = dayKey(now);
  const old = s.daily;
  if (old && old.day === day) {
    old.prog = { ...emptyProg(), ...old.prog };
    old.claimed ??= [];
    return old;
  }
  // La racha se mantiene si ayer (o hoy) se abrió el cofre.
  const keep = old?.lastChest === prevDay(day) || old?.lastChest === day;
  s.daily = { day, prog: emptyProg(), claimed: [], chest: false, streak: keep ? old!.streak : 0, lastChest: old?.lastChest };
  return s.daily;
}

export function ensureStats(s: FeatSave): FeatStats {
  s.fstats = { ...emptyStats(), ...(s.fstats ?? {}) };
  return s.fstats;
}

/** Zona de un puesto de pesca (ids de src/sim/quay.ts). */
export function zoneOf(placeId?: string): Zone {
  if (placeId === 'cala-posidonia') return 'cala';
  if (placeId === 'punta-rocas') return 'punta';
  return 'puerto';
}

export const isSquid = (c: Catch) => !c.trash && (c.species === 'loligo' || c.species === 'alloteuthis');
/** De noche según la hora de la partida (la que lleva la captura). */
export const isNight = (c: Catch) => {
  const h = new Date(c.time).getHours();
  return h >= 21 || h < 6;
};
/** Pequeña: por debajo de la buena práctica o de la talla legal (como en la reputación). */
export function isSmall(c: Catch) {
  const sp = SPECIES[c.species];
  if (!sp) return false;
  return c.weightG < sp.goodPracticeMinG || (sp.legal.kind === 'weight' && sp.legal.value !== undefined && c.weightG < sp.legal.value);
}

/* ---- vigía: ver tracker.ts */
export interface Snap {
  n: number;
  cleaned: number;
  rep: number;
  coins: number;
}

export const snapOf = (s: FeatSave): Snap => ({ n: s.catches.length, cleaned: s.cleaned, rep: s.reputation, coins: s.doblones });

/**
 * Apunta lo que ha pasado desde la última foto. Devuelve la foto nueva y si ha cambiado algo.
 * Función pura sobre el guardado (sin temporizadores) para poder probarla.
 */
export function observe(s: FeatSave, prev: Snap, now = new Date()): { snap: Snap; changed: boolean } {
  const snap = snapOf(s);
  const d = ensureDay(s, now);
  const st = ensureStats(s);
  let changed = false;
  if (snap.n < prev.n) return { snap, changed };
  const fresh = s.catches.slice(prev.n).filter((c) => !c.trash);
  const zone = zoneOf(s.placeId);
  for (const c of fresh) {
    const p = d.prog;
    p.catches++;
    if (isSquid(c)) {
      p.squid++;
      st.squid++;
      p.maxSquidG = Math.max(p.maxSquidG, c.weightG);
    }
    if (isNight(c)) p.night++;
    if (!p.zones.includes(zone)) p.zones.push(zone);
    if (!st.zones.includes(zone)) st.zones.push(zone);
    changed = true;
  }
  // Capturas que traen su destino (ficha de tres opciones): se cuenta directamente.
  const withFate = fresh.filter((c) => (c as { fate?: string }).fate !== undefined);
  for (const c of withFate) {
    if ((c as { fate?: string }).fate !== 'release') continue;
    d.prog.released++;
    st.released++;
    if (isSmall(c)) {
      d.prog.releasedSmall++;
      st.releasedSmall++;
    }
  }
  // Partidas viejas (sin destino): solo se deduce si se soltó cuando hay una única captura nueva.
  if (!withFate.length && fresh.length === 1 && snap.n === prev.n + 1) {
    const dRep = snap.rep - prev.rep;
    const dCoins = snap.coins - prev.coins;
    // Reputación al 100: soltar no sube nada, pero tampoco se cobra (quedársela da doblones o baja la reputación).
    const released = dRep > 0 || (dRep === 0 && prev.rep >= 100 && dCoins <= 0);
    if (released) {
      d.prog.released++;
      st.released++;
      if (isSmall(fresh[0])) {
        d.prog.releasedSmall++;
        st.releasedSmall++;
      }
    }
  }
  if (snap.cleaned > prev.cleaned) {
    d.prog.trash += snap.cleaned - prev.cleaned;
    changed = true;
  }
  return { snap, changed };
}
