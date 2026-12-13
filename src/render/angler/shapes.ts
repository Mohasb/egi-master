import { Scene, Mesh, VertexData, Vector3, Color3, PBRMaterial, DynamicTexture, Texture } from '@babylonjs/core';
import { hex } from '../look';

/** Sección de un loft: altura, semiejes (ancho x, fondo z), forma (2 = elipse, >2 más cuadrada) y desplazamiento en z. */
export interface Section {
  y: number;
  w: number;
  d: number;
  n?: number;
  z?: number;
  x?: number;
  /** Media abertura (rad) por delante (+z): chalecos y cuellos abiertos. */
  g?: number;
}

/**
 * Superficie suave a partir de secciones horizontales (superelipses) apiladas en y.
 * Sirve para torsos, cabezas, botas, cascos de barca... sin aristas ni costuras.
 * arc: tramo angular [a0, a1] (rad; 0 = +x, π/2 = +z) para piezas abiertas (pelo, cuello de chaqueta).
 * capBottom / capTop: cierra los extremos con un punto central.
 */
export function loft(name: string, secs: Section[], scene: Scene, o: { seg?: number; arc?: [number, number]; capTop?: boolean; capBottom?: boolean; flip?: boolean } = {}): Mesh {
  const seg = o.seg ?? 32;
  const gapped = !o.arc && secs.some((s) => s.g !== undefined);
  const arcOf = (s: Section): [number, number] =>
    o.arc ?? (gapped ? [Math.PI / 2 + (s.g ?? 0), Math.PI / 2 + Math.PI * 2 - (s.g ?? 0)] : [0, Math.PI * 2]);
  const closed = !o.arc && !gapped;
  const cols = closed ? seg : seg + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = (s: Section, a: number) => {
    const n = s.n ?? 2;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const x = Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * s.w + (s.x ?? 0);
    const z = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n) * s.d + (s.z ?? 0);
    return [x, s.y, z];
  };
  let vlen = 0;
  const vAt: number[] = [0];
  for (let j = 1; j < secs.length; j++) {
    vlen += Math.hypot(secs[j].y - secs[j - 1].y, secs[j].w - secs[j - 1].w);
    vAt.push(vlen);
  }
  for (let j = 0; j < secs.length; j++) {
    const [a0, a1] = arcOf(secs[j]);
    for (let i = 0; i < cols; i++) {
      const a = a0 + ((a1 - a0) * i) / seg;
      positions.push(...pt(secs[j], a));
      uvs.push(i / seg, vAt[j] / Math.max(1e-6, vlen));
    }
  }
  const ring = (j: number, i: number) => j * cols + (closed ? i % seg : i);
  for (let j = 0; j < secs.length - 1; j++) {
    for (let i = 0; i < seg; i++) {
      const a = ring(j, i);
      const b = ring(j, i + 1);
      const c = ring(j + 1, i);
      const d = ring(j + 1, i + 1);
      if (o.flip) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);
    }
  }
  const cap = (j: number, top: boolean) => {
    const s = secs[j];
    const ci = positions.length / 3;
    positions.push(s.x ?? 0, s.y, s.z ?? 0);
    uvs.push(0.5, top ? 1 : 0);
    for (let i = 0; i < seg; i++) {
      const a = ring(j, i);
      const b = ring(j, i + 1);
      if (top !== !!o.flip) indices.push(a, ci, b);
      else indices.push(a, b, ci);
    }
  };
  if (o.capBottom) cap(0, false);
  if (o.capTop) cap(secs.length - 1, true);
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.applyToMesh(mesh, true);
  return mesh;
}

/** Sección interpolada a la altura y (las secciones van ordenadas por y). */
export function sectionAt(secs: Section[], y: number): Required<Omit<Section, 'g'>> {
  let i = 1;
  while (i < secs.length - 1 && secs[i].y < y) i++;
  const A = secs[i - 1];
  const B = secs[i];
  const k = Math.min(1, Math.max(0, (y - A.y) / Math.max(1e-6, B.y - A.y)));
  const L = (a = 0, b = 0) => a + (b - a) * k;
  return { y, w: L(A.w, B.w), d: L(A.d, B.d), n: L(A.n ?? 2, B.n ?? 2), z: L(A.z, B.z), x: L(A.x, B.x) };
}

/** Punto y normal (aprox.) de un loft a la altura y y ángulo a (0 = +x, π/2 = +z), separado `off` de la superficie. */
export function surface(secs: Section[], y: number, a: number, off = 0): { p: Vector3; n: Vector3 } {
  const s = sectionAt(secs, y);
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const ex = 2 / s.n;
  const ux = Math.sign(c) * Math.pow(Math.abs(c), ex);
  const uz = Math.sign(sn) * Math.pow(Math.abs(sn), ex);
  const nx = (Math.sign(ux) * Math.pow(Math.abs(ux), s.n - 1)) / s.w;
  const nz = (Math.sign(uz) * Math.pow(Math.abs(uz), s.n - 1)) / s.d;
  const n = new Vector3(nx, 0, nz).normalize();
  const p = new Vector3(ux * s.w + s.x, y, uz * s.d + s.z).addInPlace(n.scale(off));
  return { p, n };
}

/**
 * Camino de un miembro (hombro→codo→muñeca o cadera→rodilla→tobillo) con la articulación redondeada.
 * Siempre devuelve el mismo número de puntos (para poder actualizar el tubo cada fotograma).
 */
export const LIMB_PTS = 15;
export function limbPath(a: Vector3, b: Vector3, c: Vector3, round = 0.06, out: Vector3[] = []): Vector3[] {
  const d1 = b.subtract(a);
  const d2 = c.subtract(b);
  const l1 = d1.length();
  const l2 = d2.length();
  const r1 = Math.min(round, l1 * 0.4);
  const r2 = Math.min(round, l2 * 0.4);
  const p1 = b.subtract(d1.scale(r1 / Math.max(1e-5, l1)));
  const p2 = b.add(d2.scale(r2 / Math.max(1e-5, l2)));
  const pts: Vector3[] = [];
  for (let i = 0; i < 6; i++) pts.push(Vector3.Lerp(a, p1, i / 6));
  for (let i = 0; i < 3; i++) {
    const t = i / 3;
    // Bézier cuadrática p1 → b → p2.
    pts.push(p1.scale((1 - t) * (1 - t)).add(b.scale(2 * t * (1 - t))).add(p2.scale(t * t)));
  }
  for (let i = 0; i < 6; i++) pts.push(Vector3.Lerp(p2, c, i / 5));
  for (let i = 0; i < LIMB_PTS; i++) {
    if (!out[i]) out[i] = pts[i].clone();
    else out[i].copyFrom(pts[i]);
  }
  return out;
}

// ------------------------------------------------------------------ texturas y materiales

const texCache = new Map<string, Texture>();

/** Mapa de normales a partir de una función de altura (0..1) en un lienzo de size×size, repetible. */
function normalMap(scene: Scene, key: string, size: number, h: (x: number, y: number) => number, strength = 2): Texture {
  const k = key + scene.uid;
  const hit = texCache.get(k);
  if (hit) return hit;
  const tex = new DynamicTexture('nm-' + key, { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const img = ctx.createImageData(size, size);
  const H = (x: number, y: number) => h(((x % size) + size) % size, ((y % size) + size) % size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      img.data[i] = ((-dx / l) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((-dy / l) * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / l) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update(false);
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
  texCache.set(k, tex);
  return tex;
}

function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, y: number, period: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const P = (a: number, b: number) => hash(((a % period) + period) % period, ((b % period) + period) % period);
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  return P(xi, yi) * (1 - u) * (1 - v) + P(xi + 1, yi) * u * (1 - v) + P(xi, yi + 1) * (1 - u) * v + P(xi + 1, yi + 1) * u * v;
}

/** Tejido (sarga) para chaqueta y pantalón. */
export function weaveNormal(scene: Scene): Texture {
  return normalMap(scene, 'weave', 128, (x, y) => {
    const t = Math.sin(((x + y) / 128) * Math.PI * 2 * 24) * 0.5 + 0.5;
    return t * 0.6 + vnoise(x / 8, y / 8, 16) * 0.4;
  }, 1.4);
}

/** Lona / nailon del chaleco (cuadrícula ripstop). */
export function ripstopNormal(scene: Scene): Texture {
  return normalMap(scene, 'ripstop', 128, (x, y) => {
    const g = Math.max(Math.abs(Math.sin((x / 128) * Math.PI * 12)), Math.abs(Math.sin((y / 128) * Math.PI * 12)));
    return Math.pow(g, 18) * 0.7 + vnoise(x / 4, y / 4, 32) * 0.3;
  }, 1.6);
}

/** Poros suaves (piel, goma, plástico). */
export function poreNormal(scene: Scene): Texture {
  return normalMap(scene, 'pores', 128, (x, y) => vnoise(x / 3, y / 3, 43) * 0.6 + vnoise(x / 11, y / 11, 12) * 0.4, 0.8);
}

/** Corcho/EVA: granulado. */
export function corkNormal(scene: Scene): Texture {
  return normalMap(scene, 'cork', 128, (x, y) => vnoise(x / 2, y / 2, 64) * 0.7 + vnoise(x / 6, y / 6, 21) * 0.3, 2.5);
}

export interface MatOpts {
  rough?: number;
  metal?: number;
  sheen?: number;
  bump?: Texture | null;
  bumpLevel?: number;
  uv?: number;
  clearCoat?: number;
  emissive?: Color3;
  alpha?: number;
}

/** Material PBR con acabado (tejido con brillo de fibra, plástico, metal...). */
export function mat(scene: Scene, name: string, color: string | Color3, o: MatOpts = {}): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = hex(color);
  m.roughness = o.rough ?? 0.75;
  m.metallic = o.metal ?? 0;
  m.environmentIntensity = 0.85;
  if (o.sheen) {
    m.sheen.isEnabled = true;
    m.sheen.intensity = o.sheen;
    m.sheen.color = Color3.White();
    m.sheen.roughness = 0.6;
  }
  if (o.bump) {
    // Copia propia para poder escalar la repetición por material.
    // (Clonar una DynamicTexture no copia su contenido y nunca queda lista: se copia el lienzo.)
    const src = o.bump as DynamicTexture;
    const size = src.getSize();
    const b = new DynamicTexture(name + 'nm', { width: size.width, height: size.height }, scene, true);
    (b.getContext() as CanvasRenderingContext2D).drawImage(src.getContext().canvas as HTMLCanvasElement, 0, 0);
    b.update(false);
    b.wrapU = b.wrapV = Texture.WRAP_ADDRESSMODE;
    b.uScale = b.vScale = o.uv ?? 4;
    m.bumpTexture = b;
    b.level = o.bumpLevel ?? 0.6;
  }
  if (o.clearCoat) {
    m.clearCoat.isEnabled = true;
    m.clearCoat.intensity = o.clearCoat;
    m.clearCoat.roughness = 0.08;
  }
  if (o.emissive) m.emissiveColor = o.emissive;
  if (o.alpha !== undefined && o.alpha < 1) {
    m.alpha = o.alpha;
    m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  }
  return m;
}

/** Calcomanía (etiqueta) dibujada en un lienzo: textura con transparencia. */
export function decal(scene: Scene, name: string, w: number, h: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void): DynamicTexture {
  const t = new DynamicTexture(name, { width: w, height: h }, scene, true);
  const g = t.getContext() as CanvasRenderingContext2D;
  g.clearRect(0, 0, w, h);
  draw(g, w, h);
  t.update(true);
  t.hasAlpha = true;
  return t;
}
