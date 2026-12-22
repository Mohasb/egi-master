/**
 * Contrato entre el modo barco (BoatMode) y la salida con amigos (src/boat/mp). BoatMode solo conoce
 * estos dos tipos: así los ganchos en BoatMode.ts son pocos y no hay dependencias circulares.
 */
import type { BoatScene, BoatPose } from '../scene';
import type { Score } from '../extras';
import type { Catch } from '../../sim/fishing';

/** Lo que BoatMode deja hacer a la salida con amigos. */
export interface BoatMpApi {
  /** Pose del barco (la misma referencia que usa el juego: se puede escribir). */
  pose: BoatPose;
  scene: BoatScene;
  canvas: HTMLCanvasElement;
  mode(): 'sail' | 'anchor' | 'curry';
  /** Pelea en curso (no se leva el ancla en mitad de una pelea). */
  fighting(): boolean;
  /** Hay un minijuego o modal encima. */
  busy(): boolean;
  clock(): number;
  setClock(min: number): void;
  /** Quita los barcos de la IA (en la salida con amigos, los rivales son ellos). */
  clearRivals(): void;
  /** Semilla común de la salida (tormenta e imprevistos iguales para todos al empezar). */
  reseed(seed: number): void;
  /** Fondear / levar a la orden del patrón (para los tripulantes). */
  anchor(): void;
  lift(): void;
  /** Avisos con el estilo del juego. */
  radio(who: string, text: string): void;
  banner(title: string, sub?: string, tone?: 'gold' | 'green' | 'red' | 'blue'): void;
  say(html: string, secs?: number): void;
  toast(text: string, secs?: number): void;
  /** Golpe entre barcos (sacudida, ruido, vibración) sin tocar la reputación. */
  bump(k: number, x: number, z: number): void;
  /** Mi barco de la tienda (casco, decoraciones y luz). */
  look(): { hull: string; decor: string[]; light: string };
  /** Capa de la interfaz del barco (para etiquetas y marcador). */
  layer(): HTMLElement | null;
  /** Pone mi barco en un sitio (vuelta a la salida tras recargar). */
  teleport(x: number, z: number, heading: number): void;
}

/** Lo que BoatMode llama de la salida con amigos (todo opcional para el juego en solitario). */
export interface BoatMpHooks {
  /** Tras cada paso de simulación (ya integrada la pose). */
  step(dt: number): void;
  /** Voy a bordo de otro: el timón no es mío (el barco sigue al del patrón). */
  aboard(): boolean;
  /** Mueve el barco a la pose del patrón (en vez de conducir). */
  follow(dt: number): void;
  /** Toque en un mando del timón siendo tripulante: aviso y no hace nada. Devuelve true si lo bloquea. */
  helmBlocked(): boolean;
  /** Captura de la salida (no basura). */
  caught(c: Catch, count: number): void;
  /** Empieza una salida nueva (tras descargar en puerto). */
  outing(): void;
  /** Marcador para el resumen en puerto. */
  score(myCount: number): Score[];
  /** Hay más gente en la salida (si no, se juega como en solitario: reloj libre y rivales de la IA). */
  together(): boolean;
  /** Barcos de los amigos para el minimapa. */
  mapFriends(): { x: number; z: number; n: string; pin: boolean }[];
  dispose(): void;
}
