/**
 * Retos del día: tres encargos del Capitán generados de forma determinista a partir de la fecha
 * (semilla = AAAA-MM-DD), así todos los jugadores tienen los mismos el mismo día.
 * El progreso sale de DailyState.prog, que va llenando el vigía (tracker.ts).
 */
import { ensureDay, prevDay, type DayProg, type FeatSave, type Zone } from './state';

export type Bi = [string, string];
export type TaskKind = 'squid' | 'catches' | 'big' | 'night' | 'trash' | 'releaseSmall' | 'release' | 'zone';

export interface DailyTask {
  kind: TaskKind;
  /** Objetivo: número de piezas, o gramos en 'big'. En 'zone', 1. */
  goal: number;
  zone?: Zone;
  reward: number;
  t: Bi;
}

/** Recompensa del cofre del día (al completar los tres) y del cofre grande de la racha de 7 días. */
export const CHEST_REWARD = 200;
export const STREAK_DAYS = 7;
export const STREAK_REWARD = 600;
export const chestReward = (streakAfter: number) => (streakAfter > 0 && streakAfter % STREAK_DAYS === 0 ? STREAK_REWARD : CHEST_REWARD);

/** Generador pseudoaleatorio pequeño y estable (mulberry32) con semilla de texto. */
export function seeded(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ZONE_NAME: Record<Zone, Bi> = {
  puerto: ['el puerto', 'the harbour'],
  cala: ['la Cala de la Posidonia', 'Seagrass Cove'],
  punta: ['la Punta de las Rocas', 'Rocky Point'],
};

/** Plantillas: grupo (no se repite en el mismo día), peso de sorteo y constructor a partir del azar. */
const TEMPLATES: { kind: TaskKind; group: string; w: number; make: (r: () => number) => DailyTask }[] = [
  {
    kind: 'squid',
    group: 'count',
    w: 3,
    make: (r) => {
      const n = 2 + Math.floor(r() * 4);
      return { kind: 'squid', goal: n, reward: 40 + n * 20, t: [`Saca ${n} calamares`, `Land ${n} squid`] };
    },
  },
  {
    kind: 'catches',
    group: 'count',
    w: 2,
    make: (r) => {
      const n = 3 + Math.floor(r() * 4);
      return { kind: 'catches', goal: n, reward: 30 + n * 18, t: [`Saca ${n} piezas, de lo que sea`, `Land ${n} catches of any kind`] };
    },
  },
  {
    kind: 'big',
    group: 'big',
    w: 3,
    make: (r) => {
      const g = [200, 250, 300, 400, 500][Math.floor(r() * 5)];
      return { kind: 'big', goal: g, reward: 60 + Math.round(g / 4), t: [`Saca un calamar de ${g} g o más`, `Land a squid of ${g} g or more`] };
    },
  },
  {
    kind: 'night',
    group: 'time',
    w: 2,
    make: (r) => {
      const n = 1 + Math.floor(r() * 3);
      return { kind: 'night', goal: n, reward: 60 + n * 30, t: [n === 1 ? 'Saca una pieza de noche' : `Saca ${n} piezas de noche`, n === 1 ? 'Land a catch at night' : `Land ${n} catches at night`] };
    },
  },
  {
    kind: 'trash',
    group: 'trash',
    w: 2,
    make: (r) => {
      const n = 1 + Math.floor(r() * 2);
      return { kind: 'trash', goal: n, reward: 70 + n * 30, t: [n === 1 ? 'Saca basura del fondo' : `Saca basura del fondo ${n} veces`, n === 1 ? 'Pull some rubbish off the bottom' : `Pull rubbish off the bottom ${n} times`] };
    },
  },
  {
    kind: 'releaseSmall',
    group: 'release',
    w: 2,
    make: (r) => {
      const n = 1 + Math.floor(r() * 2);
      return { kind: 'releaseSmall', goal: n, reward: 70 + n * 30, t: [n === 1 ? 'Suelta una pieza pequeña' : `Suelta ${n} piezas pequeñas`, n === 1 ? 'Release a small one' : `Release ${n} small ones`] };
    },
  },
  {
    kind: 'release',
    group: 'release',
    w: 1,
    make: (r) => {
      const n = 1 + Math.floor(r() * 2);
      return { kind: 'release', goal: n, reward: 50 + n * 25, t: [n === 1 ? 'Devuelve una captura al agua' : `Devuelve ${n} capturas al agua`, n === 1 ? 'Release a catch' : `Release ${n} catches`] };
    },
  },
  {
    kind: 'zone',
    group: 'zone',
    w: 3,
    make: (r) => {
      const z: Zone = r() < 0.5 ? 'cala' : 'punta';
      const [es, en] = ZONE_NAME[z];
      return { kind: 'zone', goal: 1, zone: z, reward: 120, t: [`Saca algo en ${es}`, `Land something at ${en}`] };
    },
  },
];

/** Los tres retos de un día (AAAA-MM-DD). Siempre los mismos para la misma fecha. */
export function dailyTasks(day: string): DailyTask[] {
  const r = seeded(`egi-daily:${day}`);
  const pool = [...TEMPLATES];
  const out: DailyTask[] = [];
  while (out.length < 3 && pool.length) {
    const total = pool.reduce((a, b) => a + b.w, 0);
    let x = r() * total;
    let i = 0;
    while (i < pool.length - 1 && x >= pool[i].w) x -= pool[i++].w;
    const tpl = pool[i];
    out.push(tpl.make(r));
    for (let j = pool.length - 1; j >= 0; j--) if (pool[j].group === tpl.group) pool.splice(j, 1);
  }
  return out;
}

/** Progreso actual de un reto (0..goal). En 'big' es el mayor peso del día. */
export function taskDone(task: DailyTask, p: DayProg): number {
  const v =
    task.kind === 'squid' ? p.squid
    : task.kind === 'catches' ? p.catches
    : task.kind === 'big' ? p.maxSquidG
    : task.kind === 'night' ? p.night
    : task.kind === 'trash' ? p.trash
    : task.kind === 'releaseSmall' ? p.releasedSmall
    : task.kind === 'release' ? p.released
    : task.zone && p.zones.includes(task.zone) ? 1 : 0;
  return Math.min(task.goal, v);
}

export const taskComplete = (task: DailyTask, p: DayProg) => taskDone(task, p) >= task.goal;

/** Cobra un reto cumplido. Devuelve los doblones cobrados (0 si no se puede). */
export function claimTask(s: FeatSave, i: number, now = new Date()): number {
  const d = ensureDay(s, now);
  const task = dailyTasks(d.day)[i];
  if (!task || d.claimed.includes(i) || !taskComplete(task, d.prog)) return 0;
  d.claimed.push(i);
  s.doblones += task.reward;
  return task.reward;
}

/** Abre el cofre del día si los tres retos están cobrados. Suma la racha. */
export function claimChest(s: FeatSave, now = new Date()): number {
  const d = ensureDay(s, now);
  if (d.chest || d.claimed.length < 3) return 0;
  d.streak = d.lastChest === prevDay(d.day) ? d.streak + 1 : 1;
  d.lastChest = d.day;
  d.chest = true;
  const r = chestReward(d.streak);
  s.doblones += r;
  return r;
}
