import type { BoatSave } from './boat/progress';
import { SAVE_KEY } from './config/game';
import type { Catch } from './sim/fishing';
import type { StarliteColor } from './data/tackle';
import { DEFAULT_LOOK, type AnglerLook } from './render/angler';
import type { Quality } from './render/world';
import type { KnowledgeData } from './sim/knowledge';
import { START_DOBLONES, starterBox } from './data/economy';
import type { AchState, DailyState, FeatStats } from './features/state';
import type { Buff, Cookbook, Records } from './features/cooking';
import { readSave } from './saveMigrate';
import type { RelicId } from './data/relics';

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
  /** Recetario del Capitán: receta → veces cocinada, primera vez y mayor pieza. */
  cookbook?: Cookbook;
  /** Efecto «barriga llena» activo (uno solo) o null. */
  buff?: Buff | null;
  /** Récord personal por especie (y del Kraken). */
  records?: Records;
  /** Avisos de una sola vez (invitación del Capitán a Lobo de Mar) y regalo del buzón ya cobrado. */
  flags?: { proInvite?: boolean; mailGift?: boolean };
  /** Líneas y bajos comprados en la tienda (src/data/gear.ts); lo de serie no hace falta apuntarlo. */
  gear?: string[];
  /** Barco: mejoras del astillero, encargos del puerto y tutorial (src/boat/progress.ts). */
  boat?: BoatSave;
  /** Vitrina de tesoros del fondo (barco): objeto raro o cofre → veces sacado. Partidas viejas: no está. */
  relics?: Partial<Record<RelicId, number>>;
  /** Doblones que han dado los cofres en total (para la vitrina). */
  chestCoins?: number;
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
    return readSave(localStorage.getItem(SAVE_KEY), d);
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
