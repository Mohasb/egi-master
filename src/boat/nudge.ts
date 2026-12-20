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
