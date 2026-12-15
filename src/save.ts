import { SAVE_KEY } from './config/game';
import type { Catch } from './sim/fishing';
import type { StarliteColor } from './data/tackle';
import { DEFAULT_LOOK, type AnglerLook } from './render/angler';
import type { Quality } from './render/world';
import type { KnowledgeData } from './sim/knowledge';
import { START_DOBLONES, jigKey, starterBox } from './data/economy';
import type { AchState, DailyState, FeatStats } from './features/state';

export interface Settings {
  music: boolean;
  ambient: boolean;
  vibration: boolean;
  camera: 'tercera' | 'primera';
  controls: 'movimiento' | 'tactil';
  quality: Quality;
  /** Arcade: acción, una captura por lance, minijuegos. Realista: como en el muelle de verdad. */
  mode: GameMode;
  /** Mano con la que se juega: los controles van a ese lado. */
  hand: 'derecha' | 'izquierda';
  /** Idioma elegido (si no, el del navegador). */
  lang?: 'es' | 'en';
}

export type GameMode = 'arcade' | 'realista';

export interface SaveData {
  reputation: number;
  catches: Catch[];
  settings: Settings;
  tackle: { jigId: string; colorIdx: number; lineId: string; leaderId: string; leaderLen: number; drag: number; starlite: StarliteColor };
  tutorialDone: boolean;
  /** Ya ha elegido mano y modo en la bienvenida. */
  onboarded: boolean;
  calibThreshold: number | null;
  look: AnglerLook;
  /** Lo que sabes de cada sitio (fondo, piedras, algueros, marcas). */
  knowledge: Record<string, KnowledgeData>;
  /** Doblones de pirata. */
  doblones: number;
  /** Caja de jibioneras: "modelo#color" → unidades. */
  box: Record<string, number>;
  /** Basura sacada del agua (para la limpieza del puerto). */
  cleaned: number;
  /** Último puesto de pesca elegido. */
  placeId?: string;
  /** Retos del día en curso (src/features). Partidas viejas: se crea al vuelo. */
  daily?: DailyState;
  /** Contadores que no salen de las capturas: sueltas, zonas pescadas (src/features). */
  fstats?: FeatStats;
  /** Logros: id → 'got' (conseguido) o 'claimed' (recompensa cobrada). */
  achievements?: Record<string, AchState>;
  /** Cuándo se guardó por última vez (ms). Sirve para decidir entre la partida local y la de la nube. */
  savedAt?: number;
}

function defaults(): SaveData {
  const lowEnd = (navigator.hardwareConcurrency ?? 8) <= 4;
  return {
    reputation: 50,
    catches: [],
    settings: { music: true, ambient: true, vibration: true, camera: 'tercera', controls: 'movimiento', quality: lowEnd ? 'baja' : 'alta', mode: 'arcade', hand: 'derecha' },
    tackle: { jigId: 'yozuri-aurieq-rs-35', colorIdx: 0, lineId: 'pe08', leaderId: 'fc25', leaderLen: 2.0, drag: 0.5, starlite: 'verde' },
    tutorialDone: false,
    onboarded: false,
    calibThreshold: null,
    look: { ...DEFAULT_LOOK },
    knowledge: {},
    doblones: START_DOBLONES,
    box: starterBox(),
    cleaned: 0,
  };
}

export function loadSave(): SaveData {
  const d = defaults();
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<SaveData>;
    return {
      ...d,
      ...s,
      settings: { ...d.settings, ...(s.settings ?? {}) },
      tackle: { ...d.tackle, ...(s.tackle ?? {}) },
      look: { ...d.look, ...(s.look ?? {}) },
      knowledge: s.knowledge ?? {},
      // Partidas de antes de la caja: la inicial más la jibionera que llevaba montada.
      box: s.box ?? { ...d.box, ...(s.tackle ? { [jigKey(s.tackle.jigId, s.tackle.colorIdx)]: 2 } : {}) },
      catches: (s.catches ?? []).map((c) => ({ ...c, time: new Date(c.time) })),
    };
  } catch {
    return d;
  }
}

export function writeSave(s: SaveData) {
  s.savedAt = Date.now();
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ ...s, catches: s.catches.slice(-300) }));
  } catch {
    /* almacenamiento lleno o modo privado: se juega sin guardar */
  }
  // Aviso para la copia en la nube (src/cloud/sync.ts), si hay sesión.
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('save-written'));
}
