/**
 * Iconos de los mandos del barco (SVG dibujado, mismo trazo redondo y grueso que el resto del juego).
 * Sin emojis: se ven igual en todos los móviles.
 */
const svg = (body: string, sw = 2.4) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const BI = {
  back: svg('<path d="M19.5 12H5M11 5.5L4.5 12l6.5 6.5"/>', 2.8),
  /** Fondear: ancla. */
  anchor: svg('<circle cx="12" cy="4.8" r="2"/><path d="M12 6.8V21M8.2 10h7.6M4.5 13.2c0 4.3 3.4 7.8 7.5 7.8s7.5-3.5 7.5-7.8"/><path d="M2.8 15l1.7-1.8 1.9 1.4M21.2 15l-1.7-1.8-1.9 1.4"/>'),
  /** Levar ancla: ancla con flecha hacia arriba. */
  anchorUp: svg('<circle cx="10" cy="7.5" r="1.7"/><path d="M10 9.2V21M7 12h6M4 15c0 3.3 2.7 6 6 6s6-2.7 6-6"/><path d="M19 11V2.8M16 5.6L19 2.6l3 3"/>'),
  /** Bajar el montaje: hilo vertical con tres jibioneras y plomo. */
  rig: svg('<path d="M12 2v16"/><path d="M12 5.5l3.5 2.2M12 9.5l3.5 2.2M12 13.5l3.5 2.2"/><ellipse cx="12" cy="20" rx="2" ry="2.3" fill="currentColor"/><path d="M6.5 8.5l-2 2.5 2 2.5" opacity=".7"/>'),
  /** Lanzar con caña: caña curvada y la línea que sale. */
  rod: svg('<path d="M3.5 20.5C9 15 13 9.5 15.5 3"/><path d="M15.5 3c2.5 4 4.5 9 5 14" stroke-dasharray="2.2 2.6"/><circle cx="20.6" cy="19" r="1.6" fill="currentColor"/><circle cx="6.5" cy="17.5" r="2"/>'),
  /** Tirón: rayo hacia arriba en zigzag. */
  jerk: svg('<path d="M4 20.5C9.5 17 14 12 17.5 4"/><path d="M17.5 4l-4.2 1.6M17.5 4l.8 4.3"/><path d="M19.5 13.5c1.2 1 1.8 2.3 1.8 3.7M15.5 15.5c.9.7 1.4 1.6 1.4 2.7" opacity=".75"/>', 2.6),
  /** Salabre: aro con red y mango. */
  net: svg('<circle cx="10" cy="9.5" r="6.5"/><path d="M5 6.5l10 6M4.5 11l8.5 4M8 3.6l7.5 9.5M12.5 3.5l3.6 7.5"/><path d="M14.6 14.2l6.4 6.8"/>', 2.1),
  /** Romper (enganche): tijeras. */
  cut: svg('<circle cx="6.5" cy="17.5" r="3"/><circle cx="17.5" cy="17.5" r="3"/><path d="M8.6 15.4L18.5 3.5M15.4 15.4L5.5 3.5"/>'),
  /** Foco de calamarero: reflector con rayos. */
  lamp: svg('<path d="M7.5 3h9l-1.3 6.5H8.8z"/><path d="M10 9.5h4"/><path d="M9.5 12.5L6 21M12 13v8.5M14.5 12.5L18 21" opacity=".85"/><path d="M5 2.5L3 1.5M19 2.5l2-1" opacity=".7"/>'),
  /** Curry: barca con el hilo por detrás y el pajarito. */
  troll: svg('<path d="M10 7.5h11.5l-2 4h-8z"/><path d="M15 7.5V4.5h3"/><path d="M11.5 11.5C8 14 5 15.5 2.5 16"/><path d="M2.5 16l1.5 3.5M2.5 16l3.6-.9" /><path d="M1 13.5h3M14 15h8" opacity=".55"/>'),
  /** Recoger el hilo (curry): carrete con flecha. */
  reel: svg('<circle cx="11" cy="13" r="7"/><circle cx="11" cy="13" r="2.2"/><path d="M11 6V2.5M16.5 2.5l-2 3.5M20.5 9.5V4.5h-5"/>'),
  /** Soltar hilo (carrete abierto): bobina y el hilo bajando con su flecha. */
  spool: svg('<circle cx="9" cy="8.5" r="5.5"/><circle cx="9" cy="8.5" r="1.8"/><path d="M14.5 8.5h3.5v12"/><path d="M15 17.5l3 3 3-3"/>'),
  /** Flecha de la ventana de pesca: arrimar el barco hacia allí. */
  chevR: svg('<path d="M9 5l7 7-7 7"/>', 3.4),
  chevL: svg('<path d="M15 5l-7 7 7 7"/>', 3.4),
  /** Nevera. */
  cooler: svg('<rect x="3.5" y="8.5" width="17" height="12" rx="2.2"/><path d="M3.5 12.5h17M9 8.5V6a3 3 0 0 1 6 0v2.5M10.5 16h3"/>'),
  /** Reloj. */
  clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.2V12l3.2 2.1"/>'),
  /** Pasar el tiempo: dos flechas adelante. */
  ffwd: svg('<path d="M4 6.5l7 5.5-7 5.5zM12.5 6.5l7 5.5-7 5.5z" fill="currentColor"/>', 1.6),
  /** Astillero: llave inglesa. */
  wrench: svg('<path d="M14.8 3.7a5 5 0 0 0-5.6 6.6L3.5 16a2.1 2.1 0 0 0 3 3l5.7-5.7a5 5 0 0 0 6.6-5.6l-3 3-2.8-.7-.7-2.8z"/>'),
  /** Descargar en puerto: caja con flecha hacia el muelle. */
  unload: svg('<path d="M3.5 11.5h17v8.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/><path d="M8 15.5h8"/><path d="M12 2.5v6M9 5.8l3 3 3-3"/>'),
  /** Nasa: jaula redonda. */
  pot: svg('<ellipse cx="12" cy="7" rx="7.5" ry="2.6"/><path d="M4.5 7v10c0 1.5 3.4 2.6 7.5 2.6s7.5-1.1 7.5-2.6V7"/><path d="M8.5 9.4v10M12 9.6V20M15.5 9.4v10M4.5 12.5c2 1.4 13 1.4 15 0"/>'),
  /** Soltar la potera: anzuelo con flecha. */
  hook: svg('<path d="M12 2.5v11a4 4 0 0 1-8 0v-1.5"/><path d="M4 12l2-2"/><path d="M16 9.5l3.5-3.5M16.5 4.5h3.5V8"/>'),
  /** Encargos: lista con check. */
  jobs: svg('<rect x="4.5" y="3.5" width="15" height="17.5" rx="2"/><path d="M8.5 8.5h7M8.5 12.5h7M8.5 16.5h4"/>'),
  minus: svg('<path d="M6 12h12"/>', 3),
  plus: svg('<path d="M12 6v12M6 12h12"/>', 3),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>', 2.8),
  /** Timón (mando del barco). */
  helm: svg('<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.8"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8"/>', 2.1),
};

export type BoatIcon = keyof typeof BI;
