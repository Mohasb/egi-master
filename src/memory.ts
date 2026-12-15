import type { Scene } from '@babylonjs/core';

/**
 * Babylon guarda en JavaScript una copia de los vértices e índices de cada malla (para el ratón,
 * los volúmenes y rehacerlas si se pierde el contexto WebGL). Las mallas creadas con arrays normales
 * (number[]) ocupan 8 bytes por número (también en Safari); en Float32Array / Uint16Array, 4 y 2.
 * Con el puerto montado son ~3,4 millones de números: unos 15-20 MB menos de memoria del iPhone.
 * Mismos valores (la GPU ya los tenía en 32 bits), así que no cambia nada de lo que se ve.
 */
export function compactGeometry(scene: Scene): number {
  let saved = 0;
  for (const g of scene.geometries) {
    const vbs = (g as unknown as { _vertexBuffers?: Record<string, { _buffer?: { _data?: unknown } }> })._vertexBuffers ?? {};
    for (const vb of Object.values(vbs)) {
      const b = vb._buffer;
      if (b && Array.isArray(b._data)) {
        saved += b._data.length;
        b._data = new Float32Array(b._data as number[]);
      }
    }
    const gi = g as unknown as { _indices?: unknown };
    if (Array.isArray(gi._indices) && gi._indices.length) {
      const idx = gi._indices as number[];
      let max = 0;
      for (let i = 0; i < idx.length; i++) if (idx[i] > max) max = idx[i];
      saved += idx.length;
      gi._indices = max < 65536 ? new Uint16Array(idx) : new Uint32Array(idx);
    }
  }
  return saved;
}
