// Egi Master brand generator. Run from anywhere: node scripts/brand/gen.mjs
// Deps (not in package.json): npm i -D opentype.js   (or install in a temp dir and set NODE_PATH)
// Paths to adjust: fonts/Cinzel-Black.ttf next to this script (NOT committed; Cinzel, SIL OFL 1.1,
//   github.com/google/fonts/tree/main/ofl/cinzel, instanced at wght=900 with fonttools varLib.instancer).
// Output: scripts/brand/out/{logo,emblem,emblem-small,icon,icon-maskable,icon-apple}.svg
//   -> copy logo.svg/emblem.svg to public/brand/, icon.svg to public/.
import opentype from 'opentype.js';
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const OUT = path.join(HERE, 'out');
fs.mkdirSync(OUT, { recursive: true });
const font = opentype.parse(fs.readFileSync(path.join(HERE, 'fonts/Cinzel-Black.ttf')).buffer);

const r = (n) => Math.round(n * 10) / 10;

// ---------- text to path, optionally on an arc ----------
function textPath(str, { cx, baseline, capH, tracking = 0, arc = 0 }) {
  // arc: sagitta in px (positive = smile/curve down at ends? we use frown: ends lower)
  const scale = capH / (font.tables.os2.sCapHeight || 700);
  const fs_ = font.unitsPerEm * scale;
  const glyphs = font.stringToGlyphs(str);
  const adv = glyphs.map((g) => g.advanceWidth * scale);
  const total = adv.reduce((a, b) => a + b, 0) + tracking * (glyphs.length - 1);
  let x = cx - total / 2;
  let d = '';
  const half = total / 2;
  const R = arc ? (half * half + arc * arc) / (2 * arc) : 0;
  glyphs.forEach((g, i) => {
    const gx = x + adv[i] / 2; // glyph center
    let dx = 0, dy = 0, ang = 0;
    if (arc) {
      const t = (gx - cx) / R;
      ang = t; // radians
      dy = R - Math.cos(t) * R; // ends drop
      dx = Math.sin(t) * R - (gx - cx);
    }
    const p = g.getPath(0, 0, fs_);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const T = (px, py) => {
      // glyph local: origin at left baseline; rotate around glyph center bottom
      const lx = px - adv[i] / 2, ly = py;
      return [r(gx + dx + lx * ca - ly * sa), r(baseline + dy + lx * sa + ly * ca)];
    };
    for (const c of p.commands) {
      if (c.type === 'M' || c.type === 'L') { const [a, b] = T(c.x, c.y); d += `${c.type}${a} ${b}`; }
      else if (c.type === 'Q') { const [a, b] = T(c.x1, c.y1); const [e, f] = T(c.x, c.y); d += `Q${a} ${b} ${e} ${f}`; }
      else if (c.type === 'C') { const [a, b] = T(c.x1, c.y1); const [e, f] = T(c.x2, c.y2); const [g2, h] = T(c.x, c.y); d += `C${a} ${b} ${e} ${f} ${g2} ${h}`; }
      else if (c.type === 'Z') d += 'Z';
    }
    x += adv[i] + tracking;
  });
  return { d, width: total };
}

// ---------- tapered curling tentacle ----------
function tentacle({ x, y, a, len, k0, k1, w0, w1 = 1.5, n = 70, suckers = true, suckerSide = 1, curlPow = 3 }) {
  const pts = [];
  let th = a, px = x, py = y;
  const ds = len / n;
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    pts.push({ x: px, y: py, th, w: w1 + (w0 - w1) * Math.pow(1 - s, 0.9) });
    const k = k0 + (k1 - k0) * Math.pow(s, curlPow);
    th += k * ds;
    px += Math.cos(th) * ds;
    py += Math.sin(th) * ds;
  }
  const L = [], R = [];
  for (const p of pts) {
    const nx = -Math.sin(p.th), ny = Math.cos(p.th);
    L.push([p.x + nx * p.w / 2, p.y + ny * p.w / 2]);
    R.push([p.x - nx * p.w / 2, p.y - ny * p.w / 2]);
  }
  const last = pts[pts.length - 1];
  let d = `M${r(L[0][0])} ${r(L[0][1])}`;
  for (let i = 1; i < L.length; i++) d += `L${r(L[i][0])} ${r(L[i][1])}`;
  const rr = r(last.w / 2);
  d += `A${rr} ${rr} 0 0 1 ${r(R[R.length - 1][0])} ${r(R[R.length - 1][1])}`;
  for (let i = R.length - 2; i >= 0; i--) d += `L${r(R[i][0])} ${r(R[i][1])}`;
  d += 'Z';
  let s = '';
  if (suckers) {
    for (let i = 6; i < pts.length - 3; i += 4) {
      const p = pts[i];
      const nx = -Math.sin(p.th) * suckerSide, ny = Math.cos(p.th) * suckerSide;
      const rad = p.w * 0.17;
      if (rad < 1.1) continue;
      s += `M${r(p.x + nx * p.w * 0.28 + rad)} ${r(p.y + ny * p.w * 0.28)}a${r(rad)} ${r(rad)} 0 1 0 ${r(-2 * rad)} 0a${r(rad)} ${r(rad)} 0 1 0 ${r(2 * rad)} 0`;
    }
  }
  return { d, s };
}

// ---------- ink splash blob ----------
function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function splash({ cx, cy, rx, ry, seed = 7, spikes = 22, drops = 14 }) {
  const rand = rng(seed);
  const n = spikes * 2;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const spike = i % 2 === 0 ? 1 + rand() * 0.16 : 0.9 + rand() * 0.05;
    pts.push([cx + Math.cos(t) * rx * spike, cy + Math.sin(t) * ry * spike]);
  }
  // smooth closed curve through points (Catmull-Rom -> Bezier)
  let d = `M${r(pts[0][0])} ${r(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${r(c1[0])} ${r(c1[1])} ${r(c2[0])} ${r(c2[1])} ${r(p2[0])} ${r(p2[1])}`;
  }
  d += 'Z';
  for (let i = 0; i < drops; i++) {
    const t = rand() * Math.PI * 2;
    const k = 1.12 + rand() * 0.22;
    const rad = 3 + rand() * 9;
    const x = cx + Math.cos(t) * rx * k, y = cy + Math.sin(t) * ry * k;
    d += `M${r(x + rad)} ${r(y)}a${r(rad)} ${r(rad)} 0 1 0 ${r(-2 * rad)} 0a${r(rad)} ${r(rad)} 0 1 0 ${r(2 * rad)} 0`;
  }
  return d;
}

// ---------- egi (squid jig), drawn along +x, nose at x=0, tail hooks at x~300 ----------
function egi(id) {
  return `
  <g>
    <path d="M300 0h-44" stroke="#0a0f16" stroke-width="16" stroke-linecap="round"/>
    <g stroke="#0a0f16" stroke-width="9" stroke-linecap="round" fill="none">
      <path d="M258 -6.0Q276 -16.8 288 -24l-9 -10.0M258 -3.0Q276 -8.4 288 -12l-9 -7.0M258 0.0Q276 0.0 288 0l-9 -6M258 3.0Q276 8.4 288 12l-9 7.0M258 6.0Q276 16.8 288 24l-9 10.0"/>
    </g>
    <g stroke="#dfe7ee" stroke-width="4" stroke-linecap="round" fill="none">
      <path d="M258 -6.0Q276 -16.8 288 -24l-9 -10.0M258 -3.0Q276 -8.4 288 -12l-9 -7.0M258 0.0Q276 0.0 288 0l-9 -6M258 3.0Q276 8.4 288 12l-9 7.0M258 6.0Q276 16.8 288 24l-9 10.0"/>
    </g>
    <path d="M262 -8h-16v16h16z" fill="#b9c4cc" stroke="#0a0f16" stroke-width="5"/>
    <path d="M34 2C34-22 92-30 150-28C206-26 238-16 252-8V8C238 16 206 26 150 28C92 30 46 28 34 2Z" fill="url(#egiBody${id})" stroke="#0a0f16" stroke-width="9" stroke-linejoin="round"/>
    <path d="M70-20C110-27 170-26 230-14" stroke="#ffd7a8" stroke-width="5" fill="none" stroke-linecap="round" opacity=".8"/>
    <g stroke="#a3361a" stroke-width="5" stroke-linecap="round" opacity=".75">
      <path d="M112-18l-10 34M140-20l-10 40M168-19l-10 38M196-16l-9 32M222-12l-7 24"/>
    </g>
    <path d="M150-27C162-46 186-50 204-44C190-40 180-32 176-25Z" fill="#4fd1a5" stroke="#0a0f16" stroke-width="6" stroke-linejoin="round"/>
    <path d="M150 27C162 46 186 50 204 44C190 40 180 32 176 25Z" fill="#4fd1a5" stroke="#0a0f16" stroke-width="6" stroke-linejoin="round"/>
    <path d="M40 10L18 30L52 24Z" fill="#7d8b96" stroke="#0a0f16" stroke-width="6" stroke-linejoin="round"/>
    <path d="M36-2h-26" stroke="#0a0f16" stroke-width="7" stroke-linecap="round"/>
    <circle cx="4" cy="-2" r="8" fill="none" stroke="#0a0f16" stroke-width="5"/>
    <circle cx="66" cy="-4" r="11" fill="#fff4d6" stroke="#0a0f16" stroke-width="5"/>
    <circle cx="63" cy="-5" r="5" fill="#0a0f16"/>
  </g>`;
}

const egiGrad = (id) => `
  <linearGradient id="egiBody${id}" x1="0" y1="-30" x2="0" y2="30" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#ffb36b"/><stop offset=".45" stop-color="#ff8a3d"/><stop offset="1" stop-color="#c24e17"/>
  </linearGradient>`;

// ---------- squid (front view, mantle up). Origin = head center ----------
function squid({ withArms = true, armScale = 1, simple = false } = {}) {
  const ink = '#0a0f16';
  let arms = '';
  if (withArms) {
    // short arms fanning below head
    const A = [];
    const specs = [
      [-0.55, 150, 0.004, 0.03], [-0.25, 170, 0.002, 0.02], [0.25, 170, -0.002, -0.02], [0.55, 150, -0.004, -0.03],
      [-0.9, 120, 0.004, 0.045], [0.9, 120, -0.004, -0.045],
    ];
    for (const [off, len, k0, k1] of specs) {
      A.push(tentacle({ x: off * 30, y: 30, a: Math.PI / 2 + off * 0.9, len: len * armScale, k0, k1, w0: 34, w1: 4, suckers: false }).d);
    }
    arms = A.map((d) => `<path d="${d}" fill="url(#squidArm)" stroke="${ink}" stroke-width="8" stroke-linejoin="round" paint-order="stroke"/>`).join('');
  }
  return `
  <g>
    ${arms}
    <!-- fins -->
    <path d="M0-300C-30-300-100-250-128-196C-96-186-62-176-40-176L0-240Z" fill="url(#squidFin)" stroke="${ink}" stroke-width="10" stroke-linejoin="round"/>
    <path d="M0-300C30-300 100-250 128-196C96-186 62-176 40-176L0-240Z" fill="url(#squidFin)" stroke="${ink}" stroke-width="10" stroke-linejoin="round"/>
    <!-- mantle -->
    <path d="M0-318C40-300 62-220 66-140C70-80 62-30 52 0H-52C-62-30-70-80-66-140C-62-220-40-300 0-318Z" fill="url(#squidBody)" stroke="${ink}" stroke-width="10" stroke-linejoin="round"/>
    ${simple ? '' : `<g fill="#ffb0a0" opacity=".45">
      <circle cx="-22" cy="-210" r="7"/><circle cx="18" cy="-182" r="9"/><circle cx="-30" cy="-140" r="10"/><circle cx="28" cy="-120" r="7"/>
      <circle cx="-8" cy="-90" r="8"/><circle cx="34" cy="-60" r="9"/><circle cx="-34" cy="-50" r="6"/><circle cx="4" cy="-250" r="6"/>
    </g>
    <path d="M-30-260C-46-200-50-120-40-40" stroke="#ffd2c4" stroke-width="7" fill="none" stroke-linecap="round" opacity=".55"/>`}
    <!-- head -->
    <path d="M-62 -6C-70 20-56 52-30 60H30C56 52 70 20 62-6Z" fill="url(#squidHead)" stroke="${ink}" stroke-width="10" stroke-linejoin="round"/>
    ${simple ? `<ellipse cx="-32" cy="20" rx="27" ry="25" fill="#eafff6" stroke="${ink}" stroke-width="9"/><ellipse cx="32" cy="20" rx="27" ry="25" fill="#eafff6" stroke="${ink}" stroke-width="9"/><circle cx="-30" cy="22" r="12" fill="${ink}"/><circle cx="30" cy="22" r="12" fill="${ink}"/>` : `
    <!-- eyes with starlite glow -->
    <circle cx="-34" cy="18" r="40" fill="url(#glow)"/><circle cx="34" cy="18" r="40" fill="url(#glow)"/>
    <ellipse cx="-34" cy="18" rx="20" ry="18" fill="#eafff6" stroke="${ink}" stroke-width="7"/>
    <ellipse cx="34" cy="18" rx="20" ry="18" fill="#eafff6" stroke="${ink}" stroke-width="7"/>
    <path d="M-44 20C-40 8-28 8-24 20C-28 30-40 30-44 20Z" fill="${ink}"/>
    <path d="M24 20C28 8 40 8 44 20C40 30 28 30 24 20Z" fill="${ink}"/>
    <path d="M-58 2C-44-8-26-8-14 0" stroke="${ink}" stroke-width="8" fill="none" stroke-linecap="round"/>
    <path d="M58 2C44-8 26-8 14 0" stroke="${ink}" stroke-width="8" fill="none" stroke-linecap="round"/>
    <circle cx="-38" cy="12" r="4" fill="#fff"/><circle cx="30" cy="12" r="4" fill="#fff"/>
`}
  </g>`;
}

const squidDefs = `
  <linearGradient id="squidBody" x1="-70" y1="0" x2="70" y2="0" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#7a1f45"/><stop offset=".35" stop-color="#d4506a"/><stop offset=".6" stop-color="#c23f62"/><stop offset="1" stop-color="#5c1638"/>
  </linearGradient>
  <linearGradient id="squidFin" x1="0" y1="-300" x2="0" y2="-176" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#e86a7e"/><stop offset="1" stop-color="#8d2650"/>
  </linearGradient>
  <linearGradient id="squidHead" x1="0" y1="-6" x2="0" y2="60" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#c2425f"/><stop offset="1" stop-color="#6e1c42"/>
  </linearGradient>
  <linearGradient id="squidArm" x1="0" y1="0" x2="0" y2="200" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#b83a5c"/><stop offset="1" stop-color="#6a1a40"/>
  </linearGradient>
  <radialGradient id="glow"><stop offset="0" stop-color="#7dffc8" stop-opacity=".9"/><stop offset=".45" stop-color="#4fd1a5" stop-opacity=".45"/><stop offset="1" stop-color="#4fd1a5" stop-opacity="0"/></radialGradient>`;

const goldDefs = (id, y0, y1) => `
  <linearGradient id="gold${id}" x1="0" y1="${y0}" x2="0" y2="${y1}" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#fff6c4"/><stop offset=".22" stop-color="#ffd659"/><stop offset=".48" stop-color="#e79a22"/>
    <stop offset=".52" stop-color="#b86a12"/><stop offset=".7" stop-color="#f0b43a"/><stop offset="1" stop-color="#ffe08a"/>
  </linearGradient>
  <linearGradient id="bevel${id}" x1="0" y1="${y0}" x2="0" y2="${y1}" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#fffbe6"/><stop offset=".45" stop-color="#ffe9a0" stop-opacity=".5"/><stop offset=".55" stop-color="#6b3a08" stop-opacity=".5"/><stop offset="1" stop-color="#5a2e05"/>
  </linearGradient>`;

// metal lettering: shadow + extrusion + outline + face + inner bevel
function metalText(id, d, { outline = 26, depth = 14, bevel = 7 }) {
  let ext = '';
  for (let i = depth; i > 0; i -= 2) ext += `<use href="#t${id}" y="${i}"/>`;
  return `
  <defs><path id="t${id}" d="${d}"/>
  <clipPath id="c${id}"><use href="#t${id}"/></clipPath></defs>
  <g fill="#05080c" stroke="#05080c" stroke-width="${outline}" stroke-linejoin="round">
    <use href="#t${id}" x="4" y="${depth + 10}" opacity=".55"/>
    <use href="#t${id}" y="${depth}"/>
  </g>
  <g fill="#0a0f16" stroke="#0a0f16" stroke-width="${outline}" stroke-linejoin="round"><use href="#t${id}"/></g>
  <g fill="#7a420b" stroke="#7a420b" stroke-width="${outline * 0.32}" stroke-linejoin="round">${ext}</g>
  <use href="#t${id}" fill="url(#gold${id})" stroke="#3b1e03" stroke-width="${outline * 0.18}" stroke-linejoin="round"/>
  <g clip-path="url(#c${id})">
    <use href="#t${id}" fill="url(#gold${id})"/>
    <use href="#t${id}" fill="none" stroke="url(#bevel${id})" stroke-width="${bevel * 2}" stroke-linejoin="round"/>
  </g>`;
}

function glint(x, y, s) {
  return `<path d="M${x} ${y - s}Q${x + s * 0.12} ${y - s * 0.12} ${x + s} ${y}Q${x + s * 0.12} ${y + s * 0.12} ${x} ${y + s}Q${x - s * 0.12} ${y + s * 0.12} ${x - s} ${y}Q${x - s * 0.12} ${y - s * 0.12} ${x} ${y - s}Z" fill="#fffbe8"/><circle cx="${x}" cy="${y}" r="${s * 0.22}" fill="#fff"/>`;
}

// ============ EMBLEM ============
function buildEmblem({ bg = 'none' } = {}) {
  const c = 256;
  const HY = 300, SC = 0.62;
  const mk = (sgn) => tentacle({ x: c + sgn * 12, y: HY + 30, a: Math.PI / 2 - sgn * 0.75, len: 250, k0: -sgn * 0.002, k1: -sgn * 0.055, w0: 26, w1: 6, suckerSide: -sgn, curlPow: 1.6 });
  const tL = mk(-1), tR = mk(1);
  const tPaint = (t) => `<path d="${t.d}" fill="url(#squidArmE)" stroke="#0a0f16" stroke-width="7" stroke-linejoin="round" paint-order="stroke"/><path d="${t.s}" fill="#ffc3b5"/>`;
  const arms = [-0.75, -0.42, -0.14, 0.14, 0.42, 0.75].map((o) => tentacle({ x: c + o * 44, y: HY + 24, a: Math.PI / 2 - o * 0.9, len: 112 - Math.abs(o) * 26, k0: 0, k1: o * 0.03, w0: 24, w1: 4, suckers: false }).d)
    .map((d) => `<path d="${d}" fill="url(#squidArmE)" stroke="#0a0f16" stroke-width="7" stroke-linejoin="round" paint-order="stroke"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs>
  ${squidDefs}${egiGrad('A')}${egiGrad('B')}
  <radialGradient id="disc" cx="256" cy="200" r="300" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#1d4a63"/><stop offset=".6" stop-color="#0f2738"/><stop offset="1" stop-color="#081520"/></radialGradient>
  <radialGradient id="moonG"><stop offset="0" stop-color="#fff6d8" stop-opacity=".55"/><stop offset="1" stop-color="#fff6d8" stop-opacity="0"/></radialGradient>
  <linearGradient id="ring" x1="0" y1="0" x2="0" y2="512" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff1b0"/><stop offset=".3" stop-color="#f2b53c"/><stop offset=".55" stop-color="#a8600f"/><stop offset=".8" stop-color="#f0b43a"/><stop offset="1" stop-color="#7a420b"/></linearGradient>
  <linearGradient id="squidArmE" x1="0" y1="300" x2="0" y2="470" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#c8476a"/><stop offset="1" stop-color="#6a1a40"/></linearGradient>
  <clipPath id="discClip"><circle cx="256" cy="256" r="228"/></clipPath>
</defs>
${bg}
<circle cx="256" cy="256" r="246" fill="#0a0f16"/>
<circle cx="256" cy="256" r="230" fill="url(#disc)"/>
<g clip-path="url(#discClip)">
  <circle cx="378" cy="122" r="80" fill="url(#moonG)"/><circle cx="378" cy="122" r="32" fill="#f6edcf"/>
  <path d="M20 420c40-14 70 10 110 0s70-14 110 0 70 14 110 0 70-14 140 0V520H20Z" fill="#0b2232" opacity=".9"/>
  <g transform="translate(256 208) rotate(-36) scale(0.82) translate(-170 0)">${egi('A')}</g>
  <g transform="translate(256 208) scale(-1 1) rotate(-36) scale(0.82) translate(-170 0)">${egi('B')}</g>
  ${arms}${tPaint(tL)}${tPaint(tR)}
  <g transform="translate(256 ${HY}) scale(${SC})">${squid({ withArms: false })}</g>
</g>
<circle cx="256" cy="256" r="236" fill="none" stroke="url(#ring)" stroke-width="16"/>
<circle cx="256" cy="256" r="228" fill="none" stroke="#0a0f16" stroke-width="4"/>
</svg>`;
}

// simplified emblem for 16-48 px favicons: bigger squid, no egis/moon detail
function buildEmblemSmall() {
  const c = 256, HY = 318, SC = 0.86;
  const mk = (sgn) => tentacle({ x: c + sgn * 16, y: HY + 40, a: Math.PI / 2 - sgn * 0.8, len: 230, k0: -sgn * 0.003, k1: -sgn * 0.06, w0: 40, w1: 12, suckers: false, curlPow: 1.5 });
  const arms = [-0.5, -0.17, 0.17, 0.5].map((o) => tentacle({ x: c + o * 60, y: HY + 36, a: Math.PI / 2 - o * 0.9, len: 110, k0: 0, k1: o * 0.03, w0: 34, w1: 8, suckers: false }).d);
  const paths = [mk(-1).d, mk(1).d, ...arms].map((d) => `<path d="${d}" fill="#c8476a" stroke="#0a0f16" stroke-width="12" stroke-linejoin="round" paint-order="stroke"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs>${squidDefs}
  <radialGradient id="disc" cx="256" cy="200" r="300" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#245a78"/><stop offset=".6" stop-color="#11304a"/><stop offset="1" stop-color="#081520"/></radialGradient>
  <linearGradient id="ring" x1="0" y1="0" x2="0" y2="512" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff1b0"/><stop offset=".35" stop-color="#f2b53c"/><stop offset=".7" stop-color="#c47a18"/><stop offset="1" stop-color="#f0b43a"/></linearGradient>
  <clipPath id="discClip"><circle cx="256" cy="256" r="222"/></clipPath>
</defs>
<circle cx="256" cy="256" r="250" fill="#0a0f16"/>
<circle cx="256" cy="256" r="230" fill="url(#disc)"/>
<g clip-path="url(#discClip)">${paths}
  <g transform="translate(256 ${HY}) scale(${SC})">${squid({ withArms: false, simple: true })}</g>
</g>
<circle cx="256" cy="256" r="232" fill="none" stroke="url(#ring)" stroke-width="28"/>
</svg>`;
}

// ============ LOGO ============
function bbox(d) {
  const n = d.match(/-?\d+(\.\d+)?/g).map(Number);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (let i = 0; i + 1 < n.length; i += 2) { x0 = Math.min(x0, n[i]); x1 = Math.max(x1, n[i]); y0 = Math.min(y0, n[i + 1]); y1 = Math.max(y1, n[i + 1]); }
  return { x0, x1, y0, y1 };
}

function buildLogo() {
  const W = 1200, H = 840;
  const cx = 600;
  const BL = 590, CAP = 236;
  const egiT = textPath('EGI', { cx, baseline: BL, capH: CAP, tracking: 18 });
  const masT = textPath('MASTER', { cx, baseline: 742, capH: 78, tracking: 14, arc: 22 });
  const bb = bbox(egiT.d);

  // two long hunting tentacles: leave the head, run behind the letters, wrap around the outer letters
  const headY = 292;
  const mk = (sgn) => tentacle({ x: cx + sgn * 30, y: headY + 40, a: sgn > 0 ? 0.55 : Math.PI - 0.55, len: 640, k0: sgn * -0.0018, k1: sgn * -0.034, w0: 46, w1: 8, suckerSide: -sgn, curlPow: 2.2 });
  const tL = mk(-1), tR = mk(1);
  const tPaint = (t) => `<path d="${t.d}" fill="url(#squidArm2)" stroke="#0a0f16" stroke-width="10" stroke-linejoin="round" paint-order="stroke"/>
    <path d="${t.s}" fill="#ffc3b5" stroke="#5c1638" stroke-width="1.5"/>`;
  const front = `
    <clipPath id="outL"><rect x="0" y="${bb.y0 + 60}" width="${bb.x0 + 34}" height="${H}"/></clipPath>
    <clipPath id="outR"><rect x="${bb.x1 - 34}" y="${bb.y0 + 60}" width="${W}" height="${H}"/></clipPath>`;

  // ribbon banner behind MASTER (curved)
  const bw = 330, by = 714, arcR = 22;
  const ribbon = (() => {
    const top = by - 62, bot = by + 30;
    const band = `M${cx - bw} ${top + arcR}Q${cx} ${top - arcR} ${cx + bw} ${top + arcR}L${cx + bw} ${bot + arcR}Q${cx} ${bot - arcR} ${cx - bw} ${bot + arcR}Z`;
    const tl = `M${cx - bw + 30} ${top + arcR + 22}L${cx - bw - 90} ${top + arcR + 30}L${cx - bw - 58} ${top + arcR + 70}L${cx - bw - 96} ${bot + arcR + 34}L${cx - bw + 30} ${bot + arcR + 26}Z`;
    const tr = `M${cx + bw - 30} ${top + arcR + 22}L${cx + bw + 90} ${top + arcR + 30}L${cx + bw + 58} ${top + arcR + 70}L${cx + bw + 96} ${bot + arcR + 34}L${cx + bw - 30} ${bot + arcR + 26}Z`;
    const foldL = `M${cx - bw} ${top + arcR}L${cx - bw + 30} ${top + arcR + 22}L${cx - bw + 30} ${bot + arcR + 26}L${cx - bw} ${bot + arcR}Z`;
    const foldR = `M${cx + bw} ${top + arcR}L${cx + bw - 30} ${top + arcR + 22}L${cx + bw - 30} ${bot + arcR + 26}L${cx + bw} ${bot + arcR}Z`;
    const inner = `M${cx - bw + 14} ${top + arcR + 9}Q${cx} ${top - arcR + 9} ${cx + bw - 14} ${top + arcR + 9}M${cx - bw + 14} ${bot + arcR - 9}Q${cx} ${bot - arcR - 9} ${cx + bw - 14} ${bot + arcR - 9}`;
    return `
    <g stroke="#0a0f16" stroke-width="10" stroke-linejoin="round">
      <path d="${tl}" fill="#0f2a3a"/><path d="${tr}" fill="#0f2a3a"/>
      <path d="${foldL}" fill="#061119"/><path d="${foldR}" fill="#061119"/>
      <path d="${band}" fill="url(#ribbon)"/>
    </g>
    <path d="${inner}" fill="none" stroke="#e3a93a" stroke-width="4" opacity=".9"/>`;
  })();

  const bigSplash = splash({ cx, cy: 470, rx: 400, ry: 260, seed: 5, spikes: 13, drops: 12 });

  const crossY = 190;
  const egis = `
    <g transform="translate(${cx} ${crossY}) rotate(-34) scale(1.22) translate(-170 0)">${egi('A')}</g>
    <g transform="translate(${cx} ${crossY}) scale(-1 1) rotate(-34) scale(1.22) translate(-170 0)">${egi('B')}</g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="84 -12 1032 824">
<defs>
  ${squidDefs}${egiGrad('A')}${egiGrad('B')}${goldDefs('E', BL - CAP, BL)}${goldDefs('M', 742 - 80, 754)}
  <linearGradient id="squidArm2" x1="0" y1="340" x2="0" y2="760" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#c8476a"/><stop offset="1" stop-color="#6a1a40"/>
  </linearGradient>
  <linearGradient id="ribbon" x1="0" y1="630" x2="0" y2="760" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#1d4a63"/><stop offset=".5" stop-color="#12344a"/><stop offset="1" stop-color="#0a1f2e"/>
  </linearGradient>
  <radialGradient id="splashG" cx="600" cy="430" r="470" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#1a3a55"/><stop offset=".65" stop-color="#0d1f2e"/><stop offset="1" stop-color="#060d14"/>
  </radialGradient>
  ${front}
</defs>
<path d="${bigSplash}" fill="url(#splashG)" stroke="#04080c" stroke-width="6"/>
${egis}
${tPaint(tL)}${tPaint(tR)}
<g transform="translate(${cx} ${headY}) scale(0.92)">${squid({ withArms: false })}</g>
${metalText('E', egiT.d, { outline: 30, depth: 16, bevel: 8 })}
${glint(bb.x0 + 40, bb.y0 + 18, 26)}${glint(bb.x1 - 30, bb.y1 - 40, 18)}
${ribbon}
<g clip-path="url(#outL)">${tPaint(tL)}</g><g clip-path="url(#outR)">${tPaint(tR)}</g>
${metalText('M', masT.d, { outline: 16, depth: 7, bevel: 4 })}
</svg>`;
}

fs.writeFileSync(path.join(OUT, 'logo.svg'), buildLogo());
fs.writeFileSync(path.join(OUT, 'emblem-small.svg'), buildEmblemSmall());
const emb = buildEmblem();
fs.writeFileSync(path.join(OUT, 'emblem.svg'), emb);
const inner = emb.replace('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">', '').replace(/<\/svg>\s*$/, '');
// rounded-square app icon
fs.writeFileSync(path.join(OUT, 'icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#0b1a26"/><svg x="20" y="20" width="472" height="472" viewBox="0 0 512 512">${inner}</svg></svg>`);
// full-bleed variants: maskable (80% safe zone) and apple (iOS rounds corners itself)
const full = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0b1a26"/><svg x="${pad}" y="${pad}" width="${512 - 2 * pad}" height="${512 - 2 * pad}" viewBox="0 0 512 512">${inner}</svg></svg>`;
fs.writeFileSync(path.join(OUT, 'icon-maskable.svg'), full(56));
fs.writeFileSync(path.join(OUT, 'icon-apple.svg'), full(26));
console.log('ok');
