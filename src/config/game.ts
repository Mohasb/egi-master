import raw from '../../game.config.json';

/** Configuración global. Para renombrar el juego basta con editar game.config.json. */
export const GAME = raw as { name: string; tagline: string; mentorName: string; mentorAvatar: string; version: string };

/** Clave de guardado independiente del nombre, para no perder partidas al renombrar. */
export const SAVE_KEY = 'egging-game.save.v1';

/** Geometría del aparejo en la escena del puerto (metros). */
export const RIG = {
  quayHeight: 2.0, // altura del muelle sobre el agua
  tipForward: 1.5, // la puntera queda 1.5 m por delante del borde del muelle
  tipHeight: 4.9, // altura de la puntera sobre el agua
};

/** Segundos de juego que pasan por cada segundo real. 10 => el atardecer dura unos minutos. */
export const TIME_SCALE = 10;
