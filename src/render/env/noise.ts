/** Ruido de valor 2D (con periodo, para texturas que se repiten sin costura) y 3D (para deformar mallas). */

function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function hash3(x: number, y: number, z: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 1440662683 + seed * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

const fade = (t: number) => t * t * (3 - 2 * t);
const mod = (a: number, p: number) => ((a % p) + p) % p;

/** Ruido de valor 2D periódico en [0, 1]: x, y en celdas; p (y py) = periodo en celdas. */
export function tnoise(x: number, y: number, p: number, seed = 0, py = p): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = fade(x - xi);
  const fy = fade(y - yi);
  const x0 = mod(xi, p);
  const y0 = mod(yi, py);
  const x1 = mod(xi + 1, p);
  const y1 = mod(yi + 1, py);
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** fbm periódico: u, v en [0, 1); base = celdas de la primera octava. Devuelve ~[0, 1]. */
export function tfbm(u: number, v: number, base: number, oct: number, seed = 0, gain = 0.5, stretch = 1): number {
  let s = 0;
  let a = 1;
  let n = 0;
  let f = base;
  for (let i = 0; i < oct; i++) {
    const fy = f * stretch;
    s += a * tnoise(u * f, v * fy, f, seed + i * 17, fy);
    n += a;
    a *= gain;
    f *= 2;
  }
  return s / n;
}

/** Ruido de valor 3D en [0, 1]. */
export function noise3(x: number, y: number, z: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = fade(x - xi);
  const fy = fade(y - yi);
  const fz = fade(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const h = (i: number, j: number, k: number) => hash3(xi + i, yi + j, zi + k, seed);
  return l(
    l(l(h(0, 0, 0), h(1, 0, 0), fx), l(h(0, 1, 0), h(1, 1, 0), fx), fy),
    l(l(h(0, 0, 1), h(1, 0, 1), fx), l(h(0, 1, 1), h(1, 1, 1), fx), fy),
    fz,
  );
}

export function fbm3(x: number, y: number, z: number, oct: number, seed = 0): number {
  let s = 0;
  let a = 1;
  let n = 0;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * noise3(x * f, y * f, z * f, seed + i * 31);
    n += a;
    a *= 0.5;
    f *= 2.03;
  }
  return s / n;
}
