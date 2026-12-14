// Egi Master rasterizer: logo.webp, icons/*.png and og-image.jpg from the SVGs in ./out.
// Run from scripts/brand/ (uses relative paths 'out', 'og.html', 'tmp.html'): node raster.cjs
// Deps (not in package.json): playwright-core (uses installed Edge via channel 'msedge') and sharp.
//   If they live outside the repo, set NODE_PATH to that node_modules.
// Output goes to ./out and ./out/icons -> copy to public/brand, public/icons and public/og-image.jpg.
const { chromium } = require('playwright-core');
const sharp = require('sharp'); const path = require('path'); const fs = require('fs');
const O = path.resolve('out'); const url = (f) => 'file:///' + path.join(O, f).replace(/\\/g, '/');
(async () => {
  const b = await chromium.launch({ channel: 'msedge' });
  async function shot(svg, w, h, out, transparent = true) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    fs.writeFileSync('tmp.html', `<html><body style="margin:0;background:transparent"><img src="${url(svg)}" style="width:${w}px;height:${h}px;display:block"></body></html>`);
    await p.goto('file:///' + path.resolve('tmp.html').replace(/\\/g, '/'));
    await p.waitForTimeout(300);
    const buf = await p.screenshot({ omitBackground: transparent }); await p.close(); return buf;
  }
  fs.mkdirSync(path.join(O, 'icons'), { recursive: true });
  // logo ~1200 wide (aspect 1032x824)
  const lw = 1200, lh = Math.round(1200 * 824 / 1032);
  await sharp(await shot('logo.svg', lw, lh)).webp({ quality: 88, alphaQuality: 95 }).toFile(path.join(O, 'logo.webp'));
  await sharp(await shot('logo.svg', lw, lh)).png({ compressionLevel: 9, palette: true, quality: 95 }).toFile(path.join(O, 'logo.png'));
  // icons: render at 2x then downscale for crisper small sizes
  const ic = async (svg, size, out, flat) => {
    const big = await shot(svg, size * 2, size * 2);
    let s = sharp(big).resize(size, size, { kernel: 'lanczos3' });
    if (flat) s = s.flatten({ background: '#0b1a26' });
    await s.png({ compressionLevel: 9, palette: size > 64, quality: 92 }).toFile(path.join(O, 'icons', out));
  };
  await ic('icon.svg', 192, 'icon-192.png');
  await ic('icon.svg', 512, 'icon-512.png');
  await ic('icon-maskable.svg', 512, 'icon-maskable-512.png', true);
  await ic('icon-apple.svg', 180, 'apple-touch-icon.png', true);
  await ic('emblem-small.svg', 32, 'favicon-32.png');
  await ic('emblem-small.svg', 48, 'favicon-48.png');
  // OG image
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  await p.goto('file:///' + path.resolve('og.html').replace(/\\/g, '/'));
  await p.waitForTimeout(600);
  await p.screenshot({ path: path.join(O, 'og-image.jpg'), type: 'jpeg', quality: 84 });
  await b.close();
})();
