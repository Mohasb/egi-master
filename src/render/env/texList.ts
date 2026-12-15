import type { SurfKind, SurfOpts } from './texgen';

/**
 * Texturas del entorno que se pre-generan al compilar (scripts/bake-textures.mjs → public/tex/).
 * Si el juego pide una que no está aquí, se calcula en el móvil como antes (más lento): si se añade
 * una superficie nueva en world.ts, conviene apuntarla aquí y repetir `node scripts/bake-textures.mjs`.
 */
export const SURFACES: { kind: SurfKind; sizes: number[]; opts?: SurfOpts; bump?: number; /** se usa en el puerto (se descarga por adelantado) */ early?: false }[] = [
  { kind: 'concrete', sizes: [256, 512] },
  { kind: 'rock', sizes: [256, 512] },
  { kind: 'sand', sizes: [256, 512] },
  { kind: 'paint', sizes: [256, 512] },
  { kind: 'bark', sizes: [256, 512] },
  { kind: 'leaf', sizes: [256, 512] },
  { kind: 'wood', sizes: [256, 512], early: false }, // (ahora no se usa en el puerto)
  // Pared del muelle con la línea de marea (world.ts: tide = 4/6 + 0.02).
  { kind: 'wall', sizes: [256, 512], opts: { tide: 4 / 6 + 0.02 } },
];

/** Clave única de una textura (tipo, tamaño, opciones y relieve). */
export function texKey(kind: SurfKind, size: number, opts: SurfOpts, bump: number): string {
  return `${kind}|${size}|${opts.tide ?? ''}|${opts.seed ?? ''}|${bump}`;
}
