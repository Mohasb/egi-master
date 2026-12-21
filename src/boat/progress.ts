/**
 * Progreso del barco (lógica pura, sin DOM): mejoras del astillero, encargos del puerto y la nevera de
 * la salida. Se guarda en SaveData.boat. Las salidas son de ida y vuelta: lo que se pesca va a la nevera
 * y, al volver a puerto, se cobran la nevera y los encargos cumplidos.
 */
import { tx } from '../i18n';
import type { Catch } from '../sim/fishing';

export type UpgradeId = 'motor' | 'sonda' | 'luz' | 'nevera';

export interface UpgradeDef {
  id: UpgradeId;
  name: () => string;
  /** Texto por nivel (0, 1, 2). */
  level: (() => string)[];
  /** Precio para subir al nivel 1 y al 2. */
  price: [number, number];
}

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'motor',
    name: () => tx('Motor', 'Engine'),
    level: [() => tx('Fueraborda viejo · 23 nudos', 'Old outboard · 23 knots'), () => tx('Motor nuevo · 29 nudos', 'New engine · 29 knots'), () => tx('Motor de regatas · 35 nudos', 'Racing engine · 35 knots')],
    price: [400, 1200],
  },
  {
    id: 'sonda',
    name: () => tx('Sonda', 'Sonar'),
    level: [() => tx('Sonda básica', 'Basic sonar'), () => tx('Sonda fina · ve el calamar antes', 'Fine sonar · spots squid sooner'), () => tx('Sonda HD · marca en el mapa todos los bancos', 'HD sonar · every school on the map')],
    price: [500, 1500],
  },
  {
    id: 'luz',
    name: () => tx('Foco de calamarero', 'Squid lamp'),
    level: [() => tx('Linterna de proa', 'Bow torch'), () => tx('Foco · +25 % de picadas de noche y minijuego de la luz', 'Lamp · +25% night bites and the light minigame'), () => tx('Foco grande · +50 % de picadas de noche', 'Big lamp · +50% night bites')],
    price: [600, 1600],
  },
  {
    id: 'nevera',
    name: () => tx('Nevera', 'Cool box'),
    level: [() => tx('Cubo · 6 piezas', 'Bucket · 6 pieces'), () => tx('Nevera · 10 piezas', 'Cool box · 10 pieces'), () => tx('Nevera grande · 16 piezas', 'Big cool box · 16 pieces')],
    price: [350, 1000],
  },
];

export const MAX_SPEED_BY_LEVEL = [12, 15, 18];
/** Umbral de la sonda para marcar calamar (más fino con mejor sonda). */
export const SONAR_THRESH = [0.25, 0.15, 0.1];
export const LAMP_NIGHT_MUL = [1, 1.25, 1.5];
export const COOLER_CAP = [6, 10, 16];
/** Doblones extra por pieza al descargar la nevera en el puerto (la lonja del puerto paga el hielo). */
export const COOLER_BONUS = 6;

export type MissionKind = 'squid' | 'bigSquid' | 'double' | 'triple' | 'curry' | 'cast' | 'rig' | 'night' | 'benthic' | 'pots' | 'clean';
export interface Mission {
  kind: MissionKind;
  /** Cuántas veces (o gramos para bigSquid). */
  n: number;
  /** Para bigSquid: peso mínimo. */
  g?: number;
  reward: number;
}

export interface BoatSave {
  up: Record<UpgradeId, number>;
  /** Encargos del día (semilla = día). */
  day: string;
  missions: Mission[];
  prog: number[];
  claimed: boolean[];
  /** Ya vio el tutorial del barco. */
  intro: boolean;
  /** Récords de salida. */
  bestOuting: number;
  outings: number;
  /** Tienda del barco: cascos, luces y decoraciones compradas y puestas (opcional; ver loadout.ts). */
  shop?: import('./loadout').BoatShop;
}

export function freshBoat(): BoatSave {
  return { up: { motor: 0, sonda: 0, luz: 0, nevera: 0 }, day: '', missions: [], prog: [], claimed: [], intro: false, bestOuting: 0, outings: 0 };
}

/** Normaliza partidas viejas o a medias. */
export function ensureBoat(s: { boat?: BoatSave }): BoatSave {
  const b = (s.boat ??= freshBoat());
  b.up = Object.assign({ motor: 0, sonda: 0, luz: 0, nevera: 0 }, b.up);
  b.missions ??= [];
  b.prog ??= [];
  b.claimed ??= [];
  b.bestOuting ??= 0;
  b.outings ??= 0;
  return b;
}

export const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

/** Tres encargos del puerto para el día (fáciles, medios y uno difícil). */
export function dailyMissions(day: string): Mission[] {
  let h = 0;
  for (const ch of day) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const r = seeded(h);
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length) % a.length];
  const easy: Mission[] = [
    { kind: 'squid', n: 3, reward: 60 },
    { kind: 'rig', n: 2, reward: 60 },
    { kind: 'cast', n: 2, reward: 70 },
    { kind: 'pots', n: 2, reward: 60 },
  ];
  const mid: Mission[] = [
    { kind: 'curry', n: 2, reward: 120 },
    { kind: 'night', n: 3, reward: 120 },
    { kind: 'double', n: 1, reward: 140 },
    { kind: 'bigSquid', n: 1, g: 500, reward: 130 },
    { kind: 'clean', n: 1, reward: 90 },
  ];
  const hard: Mission[] = [
    { kind: 'triple', n: 1, reward: 320 },
    { kind: 'benthic', n: 1, reward: 260 },
    { kind: 'bigSquid', n: 1, g: 900, reward: 300 },
    { kind: 'squid', n: 10, reward: 280 },
  ];
  return [pick(easy), pick(mid), pick(hard)];
}

/** Encargos del día al día: si ha cambiado el día, se renuevan. */
export function refreshMissions(b: BoatSave, now = new Date()) {
  const k = dayKey(now);
  if (b.day === k && b.missions.length) return false;
  b.day = k;
  b.missions = dailyMissions(k);
  b.prog = b.missions.map(() => 0);
  b.claimed = b.missions.map(() => false);
  return true;
}

export function missionText(m: Mission): string {
  switch (m.kind) {
    case 'squid':
      return tx(`Saca ${m.n} calamares`, `Catch ${m.n} squid`);
    case 'bigSquid':
      return tx(`Un calamar de más de ${m.g} g`, `A squid over ${m.g} g`);
    case 'double':
      return tx('Un doblete a fondo', 'A double on the rig');
    case 'triple':
      return tx('Un triplete a fondo', 'A triple on the rig');
    case 'curry':
      return tx(`${m.n} calamares al curry`, `${m.n} squid trolling`);
    case 'cast':
      return tx(`${m.n} calamares lanzando con caña`, `${m.n} squid casting`);
    case 'rig':
      return tx(`${m.n} calamares con el montaje a fondo`, `${m.n} squid on the bottom rig`);
    case 'night':
      return tx(`${m.n} calamares de noche`, `${m.n} squid at night`);
    case 'benthic':
      return tx('Una sepia o un pulpo a fondo', 'A cuttlefish or octopus on the bottom');
    case 'pots':
      return tx(`Vira ${m.n} nasas`, `Haul ${m.n} pots`);
    case 'clean':
      return tx('Saca basura del mar', 'Pull rubbish out of the sea');
  }
}

/** Lo que ha pasado en la salida y cuenta para los encargos. */
export type OutingEvent =
  | { type: 'catch'; c: Catch; count: number; night: boolean }
  | { type: 'pot' }
  | { type: 'trash' };

/** Suma un suceso a los encargos. Devuelve los índices que se acaban de completar. */
export function applyEvent(b: BoatSave, e: OutingEvent): number[] {
  const done: number[] = [];
  b.missions.forEach((m, i) => {
    if (b.claimed[i] || b.prog[i] >= m.n) return;
    let add = 0;
    if (e.type === 'pot' && m.kind === 'pots') add = 1;
    else if (e.type === 'trash' && m.kind === 'clean') add = 1;
    else if (e.type === 'catch') {
      const c = e.c;
      const squid = c.species === 'loligo' || c.species === 'alloteuthis' || c.species === 'illex' || c.species === 'todarodes';
      const n = e.count;
      if (m.kind === 'squid' && squid) add = n;
      else if (m.kind === 'bigSquid' && squid && c.weightG >= (m.g ?? 0)) add = 1;
      else if (m.kind === 'double' && n >= 2) add = 1;
      else if (m.kind === 'triple' && n >= 3) add = 1;
      else if (m.kind === 'curry' && c.method === 'curry') add = n;
      else if (m.kind === 'cast' && c.method === 'lance') add = n;
      else if (m.kind === 'rig' && c.method === 'fondo') add = n;
      else if (m.kind === 'night' && e.night) add = n;
      else if (m.kind === 'benthic' && (c.species === 'sepia' || c.species === 'octopus' || c.species === 'eledoneCirrhosa' || c.species === 'eledoneMoschata')) add = 1;
    }
    if (!add) return;
    b.prog[i] = Math.min(m.n, b.prog[i] + add);
    if (b.prog[i] >= m.n) done.push(i);
  });
  return done;
}

/** Encargos cumplidos y sin cobrar: se cobran al volver a puerto. */
export function claimable(b: BoatSave): number[] {
  return b.missions.map((m, i) => (!b.claimed[i] && b.prog[i] >= m.n ? i : -1)).filter((i) => i >= 0);
}

export function upgradePrice(b: BoatSave, id: UpgradeId): number | null {
  const lv = b.up[id];
  const def = UPGRADES.find((u) => u.id === id)!;
  return lv >= 2 ? null : def.price[lv];
}
