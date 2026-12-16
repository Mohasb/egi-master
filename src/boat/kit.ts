import type { ReelSpin } from '../input/touch';
import type { FightHud } from '../ui/fightHud';
import type { GameAudio } from '../audio/audio';

/**
 * Piezas de la pesca desde costa que reutiliza el barco, para que la picada y la pelea sean
 * exactamente las mismas: el carrete (y su anillo de tensión), la cabecera de la pelea con la silueta
 * del calamar, el anillo de la picada y los sonidos.
 */
export interface BoatKit {
  reel: ReelSpin;
  fightHud: FightHud;
  audio: GameAudio;
  /** Modo Arcade (por defecto) o Lobo de Mar, el mismo que en costa. */
  arcade: boolean;
  strikeHint(text: string | null, k?: number): void;
  flashBite(): void;
  vibrate(p: number | number[]): void;
}
