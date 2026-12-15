/**
 * Pre-genera las texturas procedurales del entorno (hormigón, roca, arena, pared del muelle...) con el
 * MISMO código que se usaba en el móvil (src/render/env/texgen.ts) y las guarda comprimidas en
 * public/tex/. Así el teléfono ya no las calcula al arrancar (menos memoria y arranque más rápido).
 *
 * Uso: node scripts/bake-textures.mjs   (hay que repetirlo si cambian texgen.ts o noise.ts)
 * Necesita playwright-core y Microsoft Edge (o Chrome) para codificar WebP:
 *   PLAYWRIGHT_CORE=<ruta a node_modules/playwright-core>  BROWSER=<ruta al .exe>  (opcionales)
 * Escribe public/tex/*.webp y src/render/env/texManifest.json (ambos se suben al repositorio).
 */
import { registerHooks, createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Los .ts del juego importan sin extensión ('./noise'): se resuelve a .ts (Node quita los tipos).
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('.') && !path.extname(spec) && ctx.parentURL?.endsWith('.ts')) return next(spec + '.ts', ctx);
    return next(spec, ctx);
  },
});
const { genSurface } = await import(pathToFileURL(path.join(root, 'src/render/env/texgen.ts')).href);
const { SURFACES, texKey } = await import(pathToFileURL(path.join(root, 'src/render/env/texList.ts')).href);

const req = createRequire(process.env.PLAYWRIGHT_CORE ? path.join(process.env.PLAYWRIGHT_CORE, 'x.js') : import.meta.url);
const { chromium } = req(process.env.PLAYWRIGHT_CORE ? process.env.PLAYWRIGHT_CORE : 'playwright-core');
const exe = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath: exe, args: ['--headless=new'] });
const page = await browser.newPage();

/** WebP con el codificador del navegador. q = 1 → sin pérdida. */
async function webp(rgba, size, q) {
  const b64 = await page.evaluate(
    async ({ d, size, q }) => {
      const bin = atob(d);
      const u = new Uint8ClampedArray(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const c = new OffscreenCanvas(size, size);
      c.getContext('2d').putImageData(new ImageData(u, size, size), 0, 0);
      const blob = await c.convertToBlob({ type: 'image/webp', quality: q });
      const a = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
      return btoa(s);
    },
    { d: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength).toString('base64'), size, q },
  );
  return Buffer.from(b64, 'base64');
}

// Calidad por mapa (medido: error medio < 1 nivel de 255 en color y rugosidad con q 0.95). El relieve
// va SIN pérdida: el WebP con pérdida reduce a la mitad la resolución del color, que en un mapa de
// normales son las pendientes, y el grano fino (arena) se emborrona (error medio ~8 niveles).
const Q = { a: Number(process.env.QA ?? 0.95), n: Number(process.env.QN ?? 1), o: Number(process.env.QO ?? 0.95) };
const outDir = path.join(root, 'public/tex');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const manifest = {};
const totals = {};
for (const s of SURFACES) {
  for (const size of s.sizes) {
    const key = texKey(s.kind, size, s.opts ?? {}, s.bump ?? 3);
    const g = genSurface(s.kind, size, s.opts ?? {}, s.bump ?? 3);
    const files = {};
    for (const [m, data] of [['a', g.alb], ['n', g.nrm], ['o', g.orm]]) {
      const buf = await webp(data, size, Q[m]);
      const name = `${key.replace(/[^a-z0-9.]+/gi, '-')}-${m}.${createHash('sha1').update(buf).digest('hex').slice(0, 8)}.webp`;
      fs.writeFileSync(path.join(outDir, name), buf);
      files[m] = name;
      totals[size] = (totals[size] ?? 0) + buf.length;
      console.log(name.padEnd(48), (buf.length / 1024).toFixed(0).padStart(5), 'KB');
    }
    manifest[key] = files;
  }
}
fs.writeFileSync(path.join(root, 'src/render/env/texManifest.json'), JSON.stringify(manifest, null, 1) + '\n');
for (const [k, v] of Object.entries(totals)) console.log(`total ${k}px: ${(v / 1024 / 1024).toFixed(2)} MB`);
await browser.close();
