/**
 * Moverse pescando: con el barco fondeado, el motor al ralentí lo lleva unos metros hacia delante o hacia
 * atrás (el ancla va a la pendura y se vuelve a fondear sola al parar). Lógica pura para poder probarla.
 */

/** Velocidad del ralentí (m/s, unos 2,3 nudos). */
export const NUDGE_V = 1.2;
/** Aceleración y frenada del ralentí (m/s²). */
export const NUDGE_ACC = 0.9;
/** Un toque corto mueve el barco al menos este rato (s): unos 2-3 m. */
export const NUDGE_TAP_S = 1.6;
/** Fondo mínimo para moverse fondeado (m). */
export const NUDGE_MIN_DEPTH = 3;

/** Velocidad del barco con el ralentí: `dir` = 1 avante, -1 atrás, 0 parar. */
export function nudgeSpeed(cur: number, dir: -1 | 0 | 1, dt: number): number {
  const target = dir * NUDGE_V * (dir < 0 ? 0.75 : 1);
  const a = NUDGE_ACC * dt;
  if (Math.abs(target - cur) <= a) return target;
  return cur + Math.sign(target - cur) * a;
}

/**
 * El aparejo sigue al barco: el montaje vertical se despega un poco del fondo (se arrastra) y la caña lanzada
 * se acerca un poco al costado (la línea se ajusta). `d` = metros que se ha movido el barco.
 */
export function dragJig(
  jig: { x: number; y: number },
  o: { tipX: number; depth: number; rod: boolean },
  d: number,
): { x: number; y: number } {
  const m = Math.abs(d);
  if (m <= 0) return { x: jig.x, y: jig.y };
  let x = jig.x;
  let y = jig.y;
  if (o.rod) x = Math.max(o.tipX + 1.5, x - m * 0.35);
  // Pegado al fondo: se levanta un palmo (como mucho, hasta 1,2 m del fondo); a media agua casi no cambia.
  const nearBottom = o.depth - y < 1.2;
  if (nearBottom) y = Math.max(o.depth - 1.2, y - m * (o.rod ? 0.25 : 0.35));
  return { x, y: Math.max(0, y) };
}

/** Giro al ralentí (rad/s): parado casi no gira; andando, algo más. */
export const IDLE_TURN = 0.6;
/** Ángulo (rad) a partir del cual el mando apunta «hacia atrás»: marcha atrás en vez de dar la vuelta. */
export const IDLE_ASTERN = 2.3;

/**
 * Moverse pescando con el propio control del barco (el mismo joystick que al navegar, norte arriba): el motor
 * va al ralentí, así que gira despacio y anda a lo sumo NUDGE_V. Si el mando apunta hacia atrás, marcha atrás
 * (sin girar). Soltar el mando para el barco (y luego se vuelve a fondear solo).
 */
export function idleSteer(heading: number, speed: number, sx: number, sy: number, dt: number): { heading: number; speed: number; dir: -1 | 0 | 1 } {
  const m = Math.min(1, Math.hypot(sx, sy));
  if (m < 0.15) return { heading, speed: nudgeSpeed(speed, 0, dt), dir: 0 };
  let diff = Math.atan2(sx, sy) - heading;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  if (Math.abs(diff) > IDLE_ASTERN) {
    const target = -NUDGE_V * 0.75 * m;
    return { heading, speed: approach(speed, target, NUDGE_ACC * dt), dir: -1 };
  }
  const rate = IDLE_TURN * (0.45 + 0.55 * Math.min(1, Math.abs(speed) / NUDGE_V));
  const turn = Math.max(-rate * dt, Math.min(rate * dt, diff));
  // Hacia un lado: primero gira y luego anda (no se arrastra de costado).
  const target = NUDGE_V * m * Math.max(0, Math.cos(diff));
  return { heading: heading + turn, speed: approach(speed, target, NUDGE_ACC * dt), dir: 1 };
}

function approach(cur: number, target: number, a: number): number {
  if (Math.abs(target - cur) <= a) return target;
  return cur + Math.sign(target - cur) * a;
}

// ---------------------------------------------------------------- flechas de la ventana de pesca

/**
 * La ventana de pesca mira por el costado de estribor: su eje x (metros desde el barco hacia la derecha)
 * apunta al rumbo `side` (= rumbo del barco + 90°, norte arriba, x = sin, z = cos). Desplazamiento en el mundo
 * que corresponde a moverse `d` metros hacia la derecha de la ventana (negativo: hacia la izquierda).
 */
export function viewToWorld(side: number, d: number): { dx: number; dz: number } {
  return { dx: Math.sin(side) * d, dz: Math.cos(side) * d };
}

/** Cuánto se ha movido el barco a lo largo del eje de la ventana (proyección del desplazamiento en el mundo). */
export function worldToView(side: number, dx: number, dz: number): number {
  return dx * Math.sin(side) + dz * Math.cos(side);
}

/** Metros por delante del aparejo a partir de los cuales un calamar se ve «más allá» (fuera de su alcance). */
export const FAR_AHEAD = 4;

/**
 * ¿Se ven calamares en la ventana más a la derecha de lo que alcanza el aparejo? `xs` = posición (m) de cada
 * calamar libre, `jigX` = dónde está el aparejo, `viewX` = metros que abarca la ventana.
 */
export function squidAhead(xs: readonly number[], jigX: number, viewX: number): boolean {
  return xs.some((x) => x > jigX + FAR_AHEAD && x <= viewX + 1);
}
