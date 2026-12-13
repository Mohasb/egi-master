import { Scene, DynamicTexture, PBRMaterial, Color3, Texture } from '@babylonjs/core';
import { tfbm, tnoise } from './noise';

/**
 * Texturas procedurales (generadas al arrancar, sin descargas): color, relieve (mapa de normales)
 * y rugosidad/oclusión para hormigón, roca, arena, madera y pintura.
 */
export type SurfKind = 'concrete' | 'wall' | 'rock' | 'sand' | 'wood' | 'paint' | 'bark' | 'leaf';

interface Px {
  r: number;
  g: number;
  b: number;
  /** altura 0..1 (relieve) */
  h: number;
  /** rugosidad 0..1 */
  ro: number;
  /** oclusión 0..1 */
  ao: number;
}

const ss = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Opciones por tipo (p. ej. la línea de marea en la pared del muelle, de 0 abajo a 1 arriba). */
export interface SurfOpts {
  tide?: number;
  seed?: number;
}

function field(kind: SurfKind, o: SurfOpts): (u: number, v: number, o: Px) => void {
  const sd = o.seed ?? 1;
  switch (kind) {
    case 'concrete':
      return (u, v, p) => {
        const m = tfbm(u, v, 4, 5, sd);
        const stain = ss(0.56, 0.78, tfbm(u, v, 2, 4, sd + 5));
        const fine = tnoise(u * 96, v * 96, 96, sd + 9);
        const pit = ss(0.9, 0.97, tnoise(u * 160, v * 160, 160, sd + 3));
        // Junta de dilatación en el borde de cada losa (cada vez que se repite).
        const jd = Math.min(u, 1 - u);
        const joint = 1 - ss(0.002, 0.008, jd);
        const k = (0.84 + 0.3 * m + 0.06 * (fine - 0.5)) * (1 - 0.28 * stain) * (1 - 0.45 * pit) * (1 - 0.55 * joint);
        p.r = 0.66 * k;
        p.g = 0.64 * k;
        p.b = 0.6 * k;
        p.h = 0.55 + 0.25 * m + 0.12 * fine - 0.35 * pit - 0.5 * joint;
        p.ro = 0.86 - 0.3 * stain + 0.08 * fine;
        p.ao = 1 - 0.5 * joint - 0.3 * pit;
      };
    case 'wall': {
      const tide = o.tide ?? 0.66;
      return (u, v, p) => {
        // En el canvas la fila 0 es la de arriba: vv = altura desde abajo.
        const vv = 1 - v;
        const m = tfbm(u, v, 4, 5, sd);
        const fine = tnoise(u * 96, v * 96, 96, sd + 9);
        // Chorretones verticales que bajan de arriba (óxido de los norays, agua de lluvia).
        const streak = ss(0.55, 0.85, tfbm(u, v, 24, 3, sd + 7, 0.5, 0.125)) * ss(0.4, 1.0, vv) * ss(0.6, 0.9, tnoise(u * 9, 0.5, 9, sd + 11));
        const edge = tide + 0.04 * (tfbm(u, 0.3, 16, 3, sd + 2) - 0.5);
        const wet = 1 - ss(edge - 0.02, edge + 0.08, vv);
        const algae = 1 - ss(edge - 0.08, edge + 0.01, vv);
        const jd = Math.min(u * 2 % 1, 1 - (u * 2 % 1));
        const joint = 1 - ss(0.002, 0.007, jd);
        let r = 0.64 * (0.84 + 0.3 * m + 0.05 * (fine - 0.5));
        let g = 0.62 * (0.84 + 0.3 * m + 0.05 * (fine - 0.5));
        let b = 0.58 * (0.84 + 0.3 * m + 0.05 * (fine - 0.5));
        r *= 1 - 0.22 * streak;
        g *= 1 - 0.26 * streak;
        b *= 1 - 0.32 * streak;
        r = mix(r, r * 0.55, wet);
        g = mix(g, g * 0.58, wet);
        b = mix(b, b * 0.55, wet);
        const an = tfbm(u, v, 12, 4, sd + 13);
        r = mix(r, 0.12 + 0.06 * an, algae);
        g = mix(g, 0.17 + 0.07 * an, algae);
        b = mix(b, 0.09 + 0.03 * an, algae);
        p.r = r * (1 - 0.5 * joint);
        p.g = g * (1 - 0.5 * joint);
        p.b = b * (1 - 0.5 * joint);
        p.h = 0.5 + 0.25 * m + 0.1 * fine + 0.2 * algae * an - 0.4 * joint;
        p.ro = mix(0.88, 0.3, wet) - 0.1 * streak;
        p.ao = 1 - 0.4 * joint;
      };
    }
    case 'rock':
      return (u, v, p) => {
        const big = tfbm(u, v, 3, 3, sd);
        const det = tfbm(u, v, 8, 5, sd + 4);
        const rid = 1 - Math.abs(2 * tfbm(u, v, 5, 4, sd + 8) - 1);
        const crev = ss(0.82, 0.97, rid);
        const lich = ss(0.72, 0.8, tfbm(u, v, 10, 3, sd + 21));
        const orange = ss(0.6, 0.7, tnoise(u * 6, v * 6, 6, sd + 30));
        const grain = tnoise(u * 128, v * 128, 128, sd + 40);
        let k = 0.8 + 0.35 * det + 0.06 * (grain - 0.5);
        k *= 1 - 0.3 * crev;
        let r = mix(0.6, 0.66, big) * k;
        let g = mix(0.58, 0.6, big) * k;
        let b = mix(0.56, 0.52, big) * k;
        r = mix(r, mix(0.82, 0.8, orange), lich * 0.6);
        g = mix(g, mix(0.8, 0.55, orange), lich * 0.6);
        b = mix(b, mix(0.74, 0.28, orange), lich * 0.6);
        p.r = r;
        p.g = g;
        p.b = b;
        p.h = 0.25 + 0.5 * det + 0.2 * big - 0.45 * crev + 0.06 * grain;
        p.ro = 0.82 + 0.1 * grain - 0.2 * crev;
        p.ao = 1 - 0.3 * crev;
      };
    case 'sand':
      return (u, v, p) => {
        const w = tfbm(u, v, 3, 4, sd);
        const rip = 0.5 + 0.5 * Math.sin((v * 14 + w * 2.2 + 0.25 * Math.sin(u * Math.PI * 4)) * Math.PI * 2);
        const grain = tnoise(u * 200, v * 200, 200, sd + 2);
        const shell = ss(0.94, 0.98, tnoise(u * 90, v * 90, 90, sd + 5));
        const dark = ss(0.55, 0.8, tfbm(u, v, 5, 3, sd + 9));
        const k = (0.9 + 0.1 * rip + 0.12 * (grain - 0.5)) * (1 - 0.25 * dark);
        p.r = mix(0.86 * k, 0.95, shell);
        p.g = mix(0.8 * k, 0.93, shell);
        p.b = mix(0.66 * k, 0.88, shell);
        p.h = 0.4 + 0.4 * rip + 0.15 * grain;
        p.ro = 0.9;
        p.ao = 0.85 + 0.15 * rip;
      };
    case 'wood':
      return (u, v, p) => {
        const planks = 5;
        const pv = v * planks;
        const pi = Math.floor(pv);
        const fv = pv - pi;
        const tint = tnoise(pi * 7.3, 0.5, 64, sd + 1);
        const grain = tfbm(u, v, 2, 4, sd + pi * 3, 0.5, 40);
        const ring = 0.5 + 0.5 * Math.sin((grain * 12 + u * 3) * Math.PI);
        const seam = 1 - ss(0.0, 0.05, Math.min(fv, 1 - fv));
        const knot = ss(0.93, 0.98, tnoise(u * 10, v * 30, 10, sd + 7, 30));
        const k = (0.8 + 0.25 * tint + 0.15 * ring) * (1 - 0.6 * seam) * (1 - 0.4 * knot);
        p.r = 0.6 * k;
        p.g = 0.47 * k;
        p.b = 0.34 * k;
        p.h = 0.6 + 0.15 * ring - 0.6 * seam;
        p.ro = 0.75 + 0.1 * ring;
        p.ao = 1 - 0.5 * seam;
      };
    case 'paint':
      return (u, v, p) => {
        const m = tfbm(u, v, 6, 4, sd);
        const dirt = ss(0.62, 0.8, tfbm(u, v, 4, 4, sd + 3)) * ss(0.2, 0.0, v * 0.6 + m * 0.4);
        const chip = ss(0.9, 0.95, tfbm(u, v, 24, 3, sd + 6));
        const k = 0.94 + 0.06 * m;
        p.r = mix(k, 0.45, dirt * 0.5 + chip * 0.6);
        p.g = mix(k, 0.4, dirt * 0.5 + chip * 0.6);
        p.b = mix(k, 0.34, dirt * 0.5 + chip * 0.6);
        p.h = 0.6 + 0.08 * m - 0.3 * chip;
        p.ro = 0.32 + 0.12 * m + 0.4 * dirt + 0.4 * chip;
        p.ao = 1;
      };
    case 'bark':
      return (u, v, p) => {
        const plates = tfbm(u, v, 6, 4, sd, 0.5, 3);
        const crack = ss(0.6, 0.85, 1 - Math.abs(2 * tfbm(u, v, 8, 3, sd + 4, 0.5, 2) - 1));
        const k = (0.75 + 0.4 * plates) * (1 - 0.6 * crack);
        p.r = 0.5 * k;
        p.g = 0.36 * k;
        p.b = 0.26 * k;
        p.h = 0.4 + 0.4 * plates - 0.5 * crack;
        p.ro = 0.9;
        p.ao = 1 - 0.5 * crack;
      };
    case 'leaf':
      return (u, v, p) => {
        const m = tfbm(u, v, 8, 4, sd);
        const tuft = tnoise(u * 48, v * 48, 48, sd + 2);
        const k = 0.7 + 0.5 * m + 0.2 * (tuft - 0.5);
        p.r = 0.9 * k;
        p.g = 0.95 * k;
        p.b = 0.85 * k;
        p.h = 0.3 + 0.4 * tuft + 0.3 * m;
        p.ro = 0.75;
        p.ao = 0.7 + 0.3 * tuft;
      };
  }
}

interface SurfTex {
  albedo: DynamicTexture;
  normal: DynamicTexture;
  orm: DynamicTexture;
}

const cache = new Map<string, SurfTex>();

/** Genera (o reutiliza) las tres texturas de una superficie. */
export function surface(scene: Scene, kind: SurfKind, size: number, opts: SurfOpts = {}, bump = 3): SurfTex {
  const key = `${kind}|${size}|${opts.tide ?? ''}|${opts.seed ?? ''}`;
  const hit = cache.get(key);
  if (hit && hit.albedo.getScene() === scene) return hit;
  const f = field(kind, opts);
  const n = size * size;
  const hgt = new Float32Array(n);
  const alb = new Uint8ClampedArray(n * 4);
  const orm = new Uint8ClampedArray(n * 4);
  const px: Px = { r: 0, g: 0, b: 0, h: 0, ro: 0, ao: 1 };
  const g = (x: number) => Math.round(Math.pow(Math.max(0, Math.min(1, x)), 1 / 1.0) * 255);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      f(x / size, y / size, px);
      const i = y * size + x;
      hgt[i] = px.h;
      alb[i * 4] = g(px.r);
      alb[i * 4 + 1] = g(px.g);
      alb[i * 4 + 2] = g(px.b);
      alb[i * 4 + 3] = 255;
      orm[i * 4] = g(px.ao);
      orm[i * 4 + 1] = g(px.ro);
      orm[i * 4 + 2] = 255;
      orm[i * 4 + 3] = 255;
    }
  }
  const nrm = new Uint8ClampedArray(n * 4);
  const s = bump * (size / 256);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xl = (x + size - 1) % size;
      const xr = (x + 1) % size;
      const yu = (y + size - 1) % size;
      const yd = (y + 1) % size;
      const dx = (hgt[y * size + xl] - hgt[y * size + xr]) * s;
      const dy = (hgt[yu * size + x] - hgt[yd * size + x]) * s;
      const il = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      nrm[i] = (dx * il * 0.5 + 0.5) * 255;
      nrm[i + 1] = (dy * il * 0.5 + 0.5) * 255;
      nrm[i + 2] = (il * 0.5 + 0.5) * 255;
      nrm[i + 3] = 255;
    }
  }
  const mk = (name: string, data: Uint8ClampedArray, gamma: boolean) => {
    const t = new DynamicTexture(`${key}:${name}`, { width: size, height: size }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    const ctx = t.getContext() as CanvasRenderingContext2D;
    const img = ctx.createImageData(size, size);
    img.data.set(data);
    ctx.putImageData(img, 0, 0);
    t.update(false);
    t.gammaSpace = gamma;
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.anisotropicFilteringLevel = 4;
    return t;
  };
  const out = { albedo: mk('a', alb, true), normal: mk('n', nrm, false), orm: mk('o', orm, false) };
  cache.set(key, out);
  return out;
}

/** Material PBR con textura procedural; uScale/vScale = repeticiones; color = tinte (multiplica). */
export function surfaceMaterial(
  scene: Scene,
  name: string,
  kind: SurfKind,
  o: { size: number; uScale?: number; vScale?: number; color?: Color3; bump?: number; level?: number; opts?: SurfOpts; metal?: number },
): PBRMaterial {
  const t = surface(scene, kind, o.size, o.opts, o.bump ?? 3);
  const m = new PBRMaterial(name, scene);
  const clone = (x: DynamicTexture): Texture => {
    if ((o.uScale ?? 1) === 1 && (o.vScale ?? 1) === 1) return x;
    // Misma imagen, otra escala de repetición (comparte la textura en GPU).
    const c = new Texture(null, scene);
    c._texture = x.getInternalTexture();
    c._texture?.incrementReferences();
    c.gammaSpace = x.gammaSpace;
    c.uScale = o.uScale ?? 1;
    c.vScale = o.vScale ?? 1;
    return c;
  };
  m.albedoTexture = clone(t.albedo);
  m.bumpTexture = clone(t.normal);
  m.bumpTexture.level = o.level ?? 1;
  m.metallicTexture = clone(t.orm);
  m.useRoughnessFromMetallicTextureAlpha = false;
  m.useRoughnessFromMetallicTextureGreen = true;
  m.useMetallnessFromMetallicTextureBlue = true;
  m.useAmbientOcclusionFromMetallicTextureRed = true;
  m.metallic = o.metal ?? 0;
  m.roughness = 1;
  m.albedoColor = o.color ?? Color3.White();
  m.environmentIntensity = 0.85;
  return m;
}
