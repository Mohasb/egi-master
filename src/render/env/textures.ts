import { Scene, DynamicTexture, PBRMaterial, Color3, Texture } from '@babylonjs/core';
import { genSurface, type SurfKind, type SurfOpts } from './texgen';
import { IS_MOBILE } from '../../device';

export type { SurfKind, SurfOpts } from './texgen';

/**
 * Texturas procedurales (generadas al arrancar, sin descargas): color, relieve (mapa de normales)
 * y rugosidad/oclusión. Se calculan en paralelo en workers para no bloquear la carga.
 */

type Gen = { alb: Uint8ClampedArray; nrm: Uint8ClampedArray; orm: Uint8ClampedArray };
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

/** Arranca los workers cuanto antes (tardan en ponerse en marcha si el hilo principal está ocupado). */
export function startTextureWorkers() {
  if (typeof Worker !== 'undefined') pool();
}

/** Libera los workers cuando ya no hacen falta (si luego se piden más texturas, se vuelven a crear). */
export function stopTextureWorkers() {
  if (!workers || jobs.size) return;
  for (const w of workers) w.terminate();
  workers = null;
}

/** Cuando todas las texturas pedidas hasta ahora ya están calculadas y subidas. */
export function texturesReady(): Promise<void> {
  return Promise.all(pending).then(() => undefined);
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
  const mk = (name: string, fill: [number, number, number], gamma: boolean) => {
    const t = new DynamicTexture(`${key}:${name}`, { width: size, height: size }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    // Mientras el worker la calcula: color plano (gris medio, normal recta, sin oclusión).
    const ctx = t.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = `rgb(${fill.join(',')})`;
    ctx.fillRect(0, 0, size, size);
    t.update(false);
    t.gammaSpace = gamma;
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.anisotropicFilteringLevel = 4;
    return t;
  };
  const out = { albedo: mk('a', [150, 150, 150], true), normal: mk('n', [128, 128, 255], false), orm: mk('o', [255, 200, 255], false) };
  cache.set(key, out);
  const put = (t: DynamicTexture, data: Uint8ClampedArray) => {
    const ctx = t.getContext() as CanvasRenderingContext2D;
    const img = ctx.createImageData(size, size);
    img.data.set(data);
    ctx.putImageData(img, 0, 0);
    t.update(false);
  };
  pending.push(
    generate(kind, size, opts, bump).then((r) => {
      put(out.albedo, r.alb);
      put(out.normal, r.nrm);
      put(out.orm, r.orm);
    }),
  );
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
