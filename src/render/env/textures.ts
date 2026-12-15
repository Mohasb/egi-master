import { Scene, DynamicTexture, PBRMaterial, Color3, Texture } from '@babylonjs/core';
import { genSurface, type SurfKind, type SurfOpts } from './texgen';
import { texKey, SURFACES } from './texList';
import baked from './texManifest.json';
import { IS_MOBILE } from '../../device';

export type { SurfKind, SurfOpts } from './texgen';

/**
 * Texturas procedurales de las superficies: color, relieve (mapa de normales) y rugosidad/oclusión.
 *
 * Se generan AL COMPILAR (scripts/bake-textures.mjs, mismo código de texgen.ts) y se descargan ya
 * hechas de public/tex/ (WebP; el relieve sin pérdida). Antes se calculaban en el móvil al arrancar:
 * eran ~3 s de procesador y un pico de memoria de decenas de MB (en iPhone, motivo de cierres).
 * Si se pide una que no está pre-generada (texList.ts), se calcula aquí como antes, en workers.
 */

type Gen = { alb: Uint8ClampedArray; nrm: Uint8ClampedArray; orm: Uint8ClampedArray };
type Files = { a: string; n: string; o: string };
const BAKED = baked as Record<string, Files>;
const pending: Promise<void>[] = [];
let workers: Worker[] | null = null;
let nextW = 0;
let jobId = 0;
const jobs = new Map<number, (r: Gen) => void>();

function pool(): Worker[] {
  if (workers) return workers;
  workers = [];
  try {
    // En móvil, 2 como mucho: más hilos a la vez calientan el teléfono y le quitan memoria a la escena.
    const n = Math.max(1, Math.min(IS_MOBILE ? 2 : 4, (navigator.hardwareConcurrency || 2) - 1));
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./texWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<Gen & { id: number }>) => {
        jobs.get(e.data.id)?.(e.data);
        jobs.delete(e.data.id);
        // Sin trabajos pendientes, los hilos se cierran (su memoria vuelve al sistema).
        if (!jobs.size) queueMicrotask(stopTextureWorkers);
      };
      workers.push(w);
    }
  } catch {
    workers = [];
  }
  return workers;
}

function generate(kind: SurfKind, size: number, opts: SurfOpts, bump: number): Promise<Gen> {
  const ws = typeof Worker !== 'undefined' ? pool() : [];
  if (!ws.length) return Promise.resolve(genSurface(kind, size, opts, bump));
  const id = ++jobId;
  return new Promise((res) => {
    jobs.set(id, res);
    ws[nextW++ % ws.length].postMessage({ id, kind, size, opts, bump });
  });
}

/** (Compatibilidad) Los workers solo se crean si hace falta calcular alguna textura en el móvil. */
export function startTextureWorkers() {}

/** Libera los workers cuando ya no hacen falta (si luego se piden más texturas, se vuelven a crear). */
export function stopTextureWorkers() {
  if (!workers || jobs.size) return;
  for (const w of workers) w.terminate();
  workers = null;
}

const texUrl = (file: string) => `${import.meta.env.BASE_URL}tex/${file}`;

/**
 * Empieza a descargar ya las texturas del puerto de este tamaño (solo a la caché del navegador, sin
 * decodificarlas), para que lleguen mientras se monta la escena y no después.
 */
export function prefetchTextures(size: number) {
  if (typeof fetch === 'undefined') return;
  for (const s of SURFACES) {
    if (s.early === false || !s.sizes.includes(size)) continue;
    const f = BAKED[texKey(s.kind, size, s.opts ?? {}, s.bump ?? 3)];
    if (!f) continue;
    for (const file of [f.a, f.n, f.o]) void fetch(texUrl(file)).then((r) => r.arrayBuffer()).catch(() => undefined);
  }
}

/** Cuando todas las texturas pedidas hasta ahora ya están descargadas (o calculadas) y subidas. */
export function texturesReady(): Promise<void> {
  return Promise.all(pending).then(() => undefined);
}

interface SurfTex {
  albedo: Texture;
  normal: Texture;
  orm: Texture;
}

const cache = new Map<string, SurfTex>();
/** Texturas que comparten la imagen de cada mapa (las de otra escala de repetición). */
const sharers = new WeakMap<Texture, Texture[]>();

function setup(t: Texture, gamma: boolean) {
  t.gammaSpace = gamma;
  t.wrapU = Texture.WRAP_ADDRESSMODE;
  t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 4;
}

/** Textura en blanco que se rellena con píxeles calculados en el móvil (camino antiguo). */
function dynamic(scene: Scene, name: string, size: number, fill: [number, number, number], gamma: boolean): DynamicTexture {
  const t = new DynamicTexture(name, { width: size, height: size }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  // Mientras el worker la calcula: color plano (gris medio, normal recta, sin oclusión).
  const ctx = t.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = `rgb(${fill.join(',')})`;
  ctx.fillRect(0, 0, size, size);
  t.update(false);
  setup(t, gamma);
  return t;
}

function put(t: DynamicTexture, size: number, data: Uint8ClampedArray) {
  const ctx = t.getContext() as CanvasRenderingContext2D;
  ctx.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, size, size), 0, 0);
  t.update(false);
}

function generated(scene: Scene, key: string, kind: SurfKind, size: number, opts: SurfOpts, bump: number): SurfTex {
  const out = {
    albedo: dynamic(scene, `${key}:a`, size, [150, 150, 150], true),
    normal: dynamic(scene, `${key}:n`, size, [128, 128, 255], false),
    orm: dynamic(scene, `${key}:o`, size, [255, 200, 255], false),
  };
  pending.push(
    generate(kind, size, opts, bump).then((r) => {
      put(out.albedo, size, r.alb);
      put(out.normal, size, r.nrm);
      put(out.orm, size, r.orm);
    }),
  );
  return out;
}

/** Si una imagen pre-generada no se puede descargar: se calcula aquí y se cambia en todas sus copias. */
function rescue(scene: Scene, key: string, kind: SurfKind, size: number, opts: SurfOpts, bump: number, out: SurfTex): Promise<void> {
  const gen = generated(scene, key + ':rescate', kind, size, opts, bump);
  return pending[pending.length - 1].then(() => {
    for (const m of ['albedo', 'normal', 'orm'] as const) {
      const src = gen[m].getInternalTexture();
      for (const t of [out[m], ...(sharers.get(out[m]) ?? [])]) {
        t._texture?.dispose();
        t._texture = src;
        src?.incrementReferences();
      }
    }
  });
}

/** Las tres texturas de una superficie (descargadas si están pre-generadas; si no, calculadas). */
export function surface(scene: Scene, kind: SurfKind, size: number, opts: SurfOpts = {}, bump = 3): SurfTex {
  const key = texKey(kind, size, opts, bump);
  const hit = cache.get(key);
  if (hit && hit.albedo.getScene() === scene) return hit;
  const files = BAKED[key];
  if (!files) {
    if (import.meta.env.DEV) console.warn(`[texturas] ${key} no está pre-generada: añádela a texList.ts y ejecuta node scripts/bake-textures.mjs`);
    const out = generated(scene, key, kind, size, opts, bump);
    cache.set(key, out);
    return out;
  }
  let failed = false;
  const loads: Promise<void>[] = [];
  const load = (file: string, gamma: boolean) => {
    let ok!: () => void;
    loads.push(new Promise<void>((r) => (ok = r)));
    const t = new Texture(texUrl(file), scene, {
      noMipmap: false,
      invertY: false, // como la DynamicTexture de antes (fila 0 de la imagen = v 0)
      samplingMode: Texture.TRILINEAR_SAMPLINGMODE,
      onLoad: () => ok(),
      onError: () => {
        failed = true;
        ok();
      },
    });
    setup(t, gamma);
    return t;
  };
  const out = { albedo: load(files.a, true), normal: load(files.n, false), orm: load(files.o, false) };
  cache.set(key, out);
  pending.push(Promise.all(loads).then(() => (failed ? rescue(scene, key, kind, size, opts, bump, out) : undefined)));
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
  const clone = (x: Texture): Texture => {
    if ((o.uScale ?? 1) === 1 && (o.vScale ?? 1) === 1) return x;
    // Misma imagen, otra escala de repetición (comparte la textura en GPU).
    const c = new Texture(null, scene);
    c._texture = x.getInternalTexture();
    c._texture?.incrementReferences();
    c.gammaSpace = x.gammaSpace;
    c.wrapU = x.wrapU;
    c.wrapV = x.wrapV;
    c.anisotropicFilteringLevel = x.anisotropicFilteringLevel;
    c.uScale = o.uScale ?? 1;
    c.vScale = o.vScale ?? 1;
    const list = sharers.get(x) ?? [];
    list.push(c);
    sharers.set(x, list);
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
