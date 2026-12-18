import type { ReelSpin } from '../input/touch';
import type { FightHud } from '../ui/fightHud';
import type { GameAudio } from '../audio/audio';
import type { Catch } from '../sim/fishing';
import type { BoatSave } from './progress';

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
  /**
   * La captura pasa por la misma ficha que en costa (Soltar, Lonja, Cocina), se cobra y se apunta en
   * el cuaderno con su método. En doblete o triplete los demás van directos a la lonja.
   */
  onCatch(c: Catch, done: () => void): void;
  /** Progreso del barco (astillero, encargos, tutorial) dentro de la partida guardada. */
  boatSave(): BoatSave;
  /** Doblones del jugador. */
  coins(): number;
  /** Cobra (con aviso) y guarda. */
  earn(n: number, why: string): void;
  /** Paga si llega; devuelve si se ha pagado. */
  spend(n: number): boolean;
  /** Guarda la partida. */
  persist(): void;
  /** Sube o baja la reputación (choques, buenas prácticas...) con aviso. */
  reputation(delta: number, why: string): void;
}
