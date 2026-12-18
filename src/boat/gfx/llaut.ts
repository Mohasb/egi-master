import { Scene, Mesh, Vector3, Color3, StandardMaterial, TransformNode, Matrix } from '@babylonjs/core';
import { roundedBox } from '../../render/look';
import { Kit, col, gridData, shapes, at, mix, vcMat } from './kit';
import { Rng } from '../../sim/rng';

/**
 * Llaüt: la barca de pesca de madera de toda la vida, de doble proa, con la roda que sube en la proa,
 * franja de color en la regala, obra viva roja, timonera pequeña y el mástil de la lámpara.
 * Eslora 6,4 m, proa hacia +z. Todo se funde en UNA malla con el color en los vértices.
 */

export interface Livery {
  /** Costado (obra muerta). */
  top: string;
  /** Franja de la regala. */
  band: string;
  /** Línea de flotación (franja fina). */
  boot: string;
  /** Obra viva (fondo). */
  bottom: string;
  /** Tapa de la regala y roda (madera barnizada o pintada). */
  rail: string;
  /** Cara interior de la borda. */
  inner: string;
  cabin: string;
  roof: string;
  flag: string;
  /** Barca vieja: tablas descoloridas y parches. */
  old?: boolean;
  /** Sin timonera: barquita abierta con fueraborda. */
  open?: boolean;
}

export const LIVERY: Record<'player' | 'bartolo' | 'morena' | 'rosita' | 'sol', Livery> = {
  player: { top: '#f5f0e4', band: '#1e6fb8', boot: '#f2c230', bottom: '#b9372b', rail: '#a8693a', inner: '#dfe9ec', cabin: '#f8f4ea', roof: '#1e6fb8', flag: '#f2c230' },
  bartolo: { top: '#3f8b5c', band: '#efe3c2', boot: '#efe3c2', bottom: '#7d3e24', rail: '#8a5a33', inner: '#d6ccb0', cabin: '#efe6cf', roof: '#5f7f5a', flag: '#efe3c2', old: true },
  morena: { top: '#c9302a', band: '#f7f2e8', boot: '#e9b949', bottom: '#1c2738', rail: '#f7f2e8', inner: '#f3e5df', cabin: '#f7f2e8', roof: '#c9302a', flag: '#1c2738' },
  rosita: { top: '#f4efe4', band: '#e46b8c', boot: '#2f7fb5', bottom: '#2f7fb5', rail: '#a8693a', inner: '#f3e9ea', cabin: '#f7f2e8', roof: '#e46b8c', flag: '#e46b8c', open: true },
  sol: { top: '#f1c33b', band: '#2a6db0', boot: '#f7f2e8', bottom: '#b9372b', rail: '#a8693a', inner: '#efe6cf', cabin: '#f7f2e8', roof: '#2a6db0', flag: '#b9372b' },
};

export type Crew = 'none' | 'bartolo' | 'morena';

const HL = 3.2;
const NSUP = 2.4;
const E = 2 / NSUP;

// --------------------------------------------------------------- forma del casco
/** Media manga (m) a lo largo: t = 0 popa → 1 proa. Doble proa, algo más llena a popa. */
function B(t: number): number {
  const u = 2 * t - 1;
  const p = u > 0 ? 1.8 : 3.0;
  return 1.2 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), p)), 0.55) + 0.02;
}
/** Altura de la borda: sube con gracia hacia la proa. */
function S(t: number): number {
  const u = 2 * t - 1;
  return 0.8 + 0.14 * u * u + (u > 0 ? 0.24 * u * u * u : 0.05 * Math.pow(-u, 3));
}
/** Quilla: el fondo sube en los extremos. */
function K(t: number): number {
  const u = 2 * t - 1;
  return -0.48 + 0.36 * Math.pow(Math.abs(u), 2.6);
}
/** Punto del casco: t a lo largo, th 0 (borda) → PI/2 (quilla), side ±1. */
function hullPt(t: number, th: number, side: number, out = new Vector3()): Vector3 {
  const c = Math.max(0, Math.cos(th));
  const s = Math.max(0, Math.sin(th));
  const xs = Math.pow(c, E);
  const ys = Math.pow(s, E);
  const u = 2 * t - 1;
  const st = S(t);
  const kt = K(t);
  // Roda y codaste curvos: los puntos bajos se recogen hacia dentro en los extremos.
  const rake = ys * ys * (u > 0 ? 0.75 * Math.pow(u, 5) : -0.3 * Math.pow(-u, 5));
  return out.set(side * B(t) * xs, st - (st - kt) * ys, -HL + t * 2 * HL - rake);
}
/** Ángulo de sección para una altura y dada. */
function thAt(t: number, y: number): number {
  const st = S(t);
  const ys = Math.min(1, Math.max(0, (st - y) / (st - K(t))));
  return Math.asin(Math.min(1, Math.pow(ys, 1 / E)));
}
/** Media manga a una altura y. */
export function halfBeamAt(t: number, y: number): number {
  return B(t) * Math.pow(Math.max(0, Math.cos(thAt(t, y))), E);
}
const zOf = (t: number) => -HL + t * 2 * HL;
const tOf = (z: number) => (z + HL) / (2 * HL);
/** Altura de cubierta en z. */
export function deckY(z: number): number {
  return S(tOf(z)) - 0.2;
}

const A = new Vector3();
const Bv = new Vector3();
const C = new Vector3();
function hullNormal(t: number, th: number, side: number): Vector3 {
  const dt = 0.002;
  const dth = 0.003;
  const th0 = Math.min(Math.PI / 2 - dth, Math.max(dth, th));
  hullPt(Math.min(1, t + dt), th0, side, A);
  hullPt(Math.max(0, t - dt), th0, side, Bv);
  const dPdt = A.subtract(Bv);
  hullPt(t, th0 + dth, side, A);
  hullPt(t, th0 - dth, side, C);
  const dPdth = A.subtract(C);
  const n = Vector3.Cross(dPdt, dPdth).scale(side);
  if (n.lengthSquared() < 1e-12) return new Vector3(side, 0, 0);
  return n.normalize();
}

interface Seg {
  top: (t: number) => number;
  bot: (t: number) => number;
  sub: number;
  paint: (t: number, f: number) => Color3;
}

function buildHull(k: Kit, L: Livery, rng: Rng) {
  const NS = 44;
  const top = col(L.top);
  const band = col(L.band);
  const boot = col(L.boot);
  const bottom = col(L.bottom);
  const seam = top.scale(0.78);
  // Barca vieja: cada tabla y tramo con su tono (pintura descolorida, parches).
  const patch: number[] = [];
  for (let i = 0; i < 64; i++) patch.push(L.old ? rng.range(-0.12, 0.1) : 0);
  const plankShade = (t: number, plank: number) => {
    const p = patch[(plank * 13 + Math.floor(t * 9)) % 64];
    return p;
  };
  const topAt = (plank: number) => (t: number, f: number) => {
    // Sombra suave hacia la flotación (oclusión) y tono de la tabla.
    const c = top.scale(1 + plankShade(t, plank) - 0.1 * f);
    if (L.old && plankShade(t, plank) < -0.08) return mix(c, col('#c9b58a'), 0.45);
    return c;
  };
  const yA = (t: number) => S(t) - 0.17;
  const yB = (t: number) => 0.17;
  const lvl = (k0: number) => (t: number) => yA(t) + (yB(t) - yA(t)) * k0;
  const SEAM = 0.016;
  const segs: Seg[] = [
    { top: S, bot: yA, sub: 2, paint: (t, f) => band.scale(1.04 - 0.08 * f) },
    { top: yA, bot: (t) => yA(t) - 0.025, sub: 1, paint: () => col(L.rail).scale(0.9) },
    { top: (t) => yA(t) - 0.025, bot: (t) => lvl(1 / 3)(t) - SEAM, sub: 2, paint: topAt(0) },
    { top: (t) => lvl(1 / 3)(t) - SEAM, bot: lvl(1 / 3), sub: 1, paint: () => seam },
    { top: lvl(1 / 3), bot: (t) => lvl(2 / 3)(t) - SEAM, sub: 2, paint: topAt(1) },
    { top: (t) => lvl(2 / 3)(t) - SEAM, bot: lvl(2 / 3), sub: 1, paint: () => seam },
    { top: lvl(2 / 3), bot: yB, sub: 2, paint: topAt(2) },
    { top: yB, bot: () => 0.07, sub: 1, paint: () => boot },
    { top: () => 0.07, bot: K, sub: 9, paint: (t, f) => bottom.scale(1 - 0.25 * f) },
  ];
  for (const side of [-1, 1]) {
    for (const sg of segs) {
      const P: Vector3[][] = [];
      const N: Vector3[][] = [];
      const cols: Color3[][] = [];
      for (let r = 0; r <= sg.sub; r++) {
        const rowP: Vector3[] = [];
        const rowN: Vector3[] = [];
        const rowC: Color3[] = [];
        for (let i = 0; i <= NS; i++) {
          const t = i / NS;
          const th0 = thAt(t, sg.top(t));
          const th1 = sg.bot === K ? Math.PI / 2 : thAt(t, sg.bot(t));
          const f = r / sg.sub;
          const th = th0 + (th1 - th0) * (sg.sub > 3 ? 1 - Math.pow(1 - f, 1.6) : f);
          rowP.push(hullPt(t, th, side));
          rowN.push(hullNormal(t, th, side));
          rowC.push(sg.paint(t, f));
        }
        P.push(rowP);
        N.push(rowN);
        cols.push(rowC);
      }
      const g = gridData(P, (i, j) => cols[i][j], N, side < 0);
      k.raw(g.p, g.n, g.c, g.ii);
    }
  }
}

/** Cubierta de tablas (que siguen la curva de la borda) y la cara interior de la borda. */
function buildDeck(k: Kit, L: Livery) {
  const NS = 40;
  const PL = 11;
  const teak = col('#c99a62');
  const teak2 = col('#b7864f');
  const seam = col('#6b4a2e');
  const t0 = 0.02;
  const t1 = 0.975;
  // Tablas: cada una con sus bordes duplicados (juntas nítidas).
  for (let p = 0; p < PL; p++) {
    for (const part of [0, 1]) {
      const fa = -1 + (2 * p) / PL + (part ? 0.08 * (2 / PL) : 0);
      const fb = part ? -1 + (2 * (p + 1)) / PL : -1 + (2 * p) / PL + 0.08 * (2 / PL);
      const c = part ? (p % 2 ? teak : teak2) : seam;
      const P: Vector3[][] = [];
      for (const f of [fa, fb]) {
        const row: Vector3[] = [];
        for (let i = 0; i <= NS; i++) {
          const t = t0 + ((t1 - t0) * i) / NS;
          const y = S(t) - 0.2;
          const hw = Math.max(0.005, halfBeamAt(t, y) - 0.07);
          row.push(new Vector3(f * hw, y + 0.035 * (1 - f * f), zOf(t)));
        }
        P.push(row);
      }
      const N = P.map((r) => r.map(() => new Vector3(0, 1, 0)));
      const g = gridData(P, (i, j) => c.scale(0.94 + 0.06 * Math.sin(j * 0.7 + p * 2.1)), N);
      k.raw(g.p, g.n, g.c, g.ii);
    }
  }
  // Cara interior de la borda.
  const inner = col(L.inner);
  for (const side of [-1, 1]) {
    const P: Vector3[][] = [[], []];
    const N: Vector3[][] = [[], []];
    for (let i = 0; i <= NS; i++) {
      const t = t0 + ((t1 - t0) * i) / NS;
      const z = zOf(t);
      const yd = S(t) - 0.2;
      P[0].push(new Vector3(side * (B(t) - 0.055), S(t) + 0.01, z));
      P[1].push(new Vector3(side * Math.max(0.005, halfBeamAt(t, yd) - 0.07), yd + 0.01, z));
      const n = new Vector3(-side, 0.25, 0).normalize();
      N[0].push(n);
      N[1].push(n);
    }
    const g = gridData(P, (i) => inner.scale(i ? 0.82 : 1), N);
    k.raw(g.p, g.n, g.c, g.ii);
  }
}

/** Tapa de la regala, roda, codaste, timón y caña del timón. */
function buildRails(k: Kit, s: Scene, L: Livery) {
  const rail = col(L.rail);
  for (const side of [-1, 1]) {
    const path: Vector3[] = [];
    for (let i = 0; i <= 30; i++) {
      const t = 0.015 + (0.97 * i) / 30;
      path.push(new Vector3(side * (B(t) - 0.02), S(t) + 0.02, zOf(t)));
    }
    k.add(shapes.tube(s, path, 0.055, 8), rail);
  }
  // Roda: sigue la proa desde la quilla y sube por encima de la borda con un remate curvo.
  const stem: Vector3[] = [];
  for (let i = 0; i <= 8; i++) stem.push(hullPt(1, (Math.PI / 2) * (1 - i / 8), 1, new Vector3()).multiplyByFloats(0, 1, 1).add(new Vector3(0, 0, 0.03)));
  const top = stem[stem.length - 1];
  stem.push(new Vector3(0, top.y + 0.18, top.z + 0.06), new Vector3(0, top.y + 0.38, top.z + 0.05), new Vector3(0, top.y + 0.5, top.z - 0.06));
  k.add(shapes.tube(s, stem, 0.075, 8, (i, d) => 0.075 - 0.02 * (i / 11)), col(L.band).scale(0.95));
  // Codaste.
  const stern: Vector3[] = [];
  for (let i = 0; i <= 6; i++) stern.push(hullPt(0, (Math.PI / 2) * (1 - i / 6), 1, new Vector3()).multiplyByFloats(0, 1, 1).add(new Vector3(0, 0, -0.03)));
  const st = stern[stern.length - 1];
  stern.push(new Vector3(0, st.y + 0.2, st.z - 0.05));
  k.add(shapes.tube(s, stern, 0.065, 8), col(L.band).scale(0.95));
  if (!L.open) {
    // Timón y caña.
    k.add(at(shapes.ellipsoid(s, 0.07, 0.9, 0.55, 10), 0, 0.1, -HL - 0.05, 0.15, 0, 0), col(L.rail).scale(0.8));
    k.add(shapes.tube(s, [new Vector3(0, S(0) + 0.12, -HL + 0.15), new Vector3(0, S(0) + 0.28, -HL + 0.65), new Vector3(0, S(0) + 0.33, -HL + 1.05)], 0.035, 6), col(L.rail));
  }
}

/** Timonera: cuerpo, ventanas, puerta, techo con salvavidas, antena, chimenea y el mástil de la lámpara. */
function buildCabin(k: Kit, s: Scene, L: Livery): { exhaust: Vector3; roofY: number; lampPos: Vector3; roofZ: number } {
  const z0 = -0.45;
  const by = deckY(z0) + 0.02;
  const W = 1.32;
  const D = 1.35;
  const H = 1.0;
  const cabin = col(L.cabin);
  k.add(at(roundedBox('k', { width: W, height: H, depth: D, radius: 0.13, seg: 3 }, s), 0, by + H / 2, z0), (x, y) => cabin.scale(0.86 + 0.14 * Math.min(1, (y - by) / H)));
  // Zócalo de color.
  k.add(at(roundedBox('k', { width: W + 0.03, height: 0.14, depth: D + 0.03, radius: 0.06, seg: 2 }, s), 0, by + 0.09, z0), col(L.band));
  const glass = col('#1d3442');
  const glassHi = col('#5d8aa0');
  const gl = (x: number, y: number) => mix(glass, glassHi, (y - (by + 0.55)) * 2.2);
  for (const x of [-0.31, 0.31]) k.add(at(roundedBox('k', { width: 0.5, height: 0.36, depth: 0.05, radius: 0.04, seg: 2 }, s), x, by + 0.7, z0 + D / 2), gl);
  for (const side of [-1, 1]) k.add(at(roundedBox('k', { width: 0.05, height: 0.32, depth: 0.62, radius: 0.04, seg: 2 }, s), side * (W / 2), by + 0.7, z0 + 0.12), gl);
  // Puerta (atrás) con su ojo de buey.
  k.add(at(roundedBox('k', { width: 0.5, height: 0.78, depth: 0.05, radius: 0.05, seg: 2 }, s), 0.22, by + 0.45, z0 - D / 2), col(L.rail));
  k.add(at(shapes.torus(s, 0.18, 0.04, 12), 0.22, by + 0.66, z0 - D / 2 - 0.03, Math.PI / 2, 0, 0), col('#d9b45a'));
  // Techo con vuelo.
  const roofY = by + H + 0.05;
  k.add(at(roundedBox('k', { width: W + 0.14, height: 0.12, depth: D + 0.2, radius: 0.06, seg: 2 }, s), 0, roofY, z0 + 0.04), (x, y) => col(L.roof).scale(y > roofY ? 1.05 : 0.8));
  // Salvavidas sobre el techo (rayas rojas y blancas).
  const rx = -0.32;
  const rz = z0 - 0.25;
  k.add(at(shapes.torus(s, 0.5, 0.12, 20), rx, roofY + 0.1, rz), (x, y, z) => (Math.floor(((Math.atan2(z - rz, x - rx) + Math.PI) / (Math.PI * 2)) * 8) % 2 ? col('#f6f3ec') : col('#e2402f')));
  // Rollo de cabo en el techo.
  k.add(at(shapes.torus(s, 0.34, 0.09, 16), 0.38, roofY + 0.08, z0 - 0.3, 0, 0, 0, [1, 0.7, 1]), col('#dccb9a'));
  // Antena y foco.
  k.add(at(shapes.cyl(s, 1.3, 0.015, 0.03, 6), 0.6, roofY + 0.65, z0 - 0.55), col('#e8e8e8'));
  k.add(at(shapes.cyl(s, 0.16, 0.16, 0.12, 12), -0.55, roofY + 0.12, z0 + 0.65, Math.PI / 2.4, 0, 0), col('#d6d6d6'));
  // Chimenea del motor (escape): de aquí sale el humo.
  const ex = new Vector3(-0.55, roofY + 0.45, z0 - 0.6);
  k.add(at(shapes.cyl(s, 0.9, 0.11, 0.13, 12), ex.x, roofY - 0.05, ex.z), col('#2b2b2e'));
  k.add(at(shapes.cyl(s, 0.06, 0.17, 0.17, 12), ex.x, ex.y, ex.z), col('#b9372b'));
  // Mástil, cruceta y pantallas de la lámpara.
  const mz = z0 + 0.42;
  const mastTop = roofY + 1.75;
  k.add(at(shapes.cyl(s, mastTop - roofY, 0.07, 0.09, 10), 0, (roofY + mastTop) / 2, mz), col('#efeae0'));
  k.add(at(shapes.cyl(s, 1.3, 0.05, 0.05, 8), 0, mastTop - 0.32, mz, 0, 0, Math.PI / 2), col('#efeae0'));
  const lampPos = new Vector3(0, mastTop - 0.52, mz);
  for (const x of [-0.5, 0, 0.5]) {
    k.add(at(shapes.cyl(s, 0.16, 0.06, 0.3, 14), x, mastTop - 0.4, mz), (xx, y) => (y > mastTop - 0.42 ? col('#3a3f45') : col('#f2f2f2')));
  }
  // Banderín en el tope.
  const flag = new Mesh('k', s);
  const fp = [0, 0, 0, 0, -0.22, 0, 0, -0.11, -0.5];
  const fn = [1, 0, 0, 1, 0, 0, 1, 0, 0];
  flag.setVerticesData('position', fp);
  flag.setVerticesData('normal', fn);
  flag.setIndices([0, 1, 2, 0, 2, 1]);
  k.add(at(flag, 0, mastTop + 0.05, mz - 0.03, 0, 0.25, 0), col(L.flag));
  k.add(at(shapes.ball(s, 0.08, 6), 0, mastTop + 0.06, mz), col('#d9b45a'));
  return { exhaust: ex.add(new Vector3(0, 0.05, 0)), roofY: roofY + 0.05, lampPos, roofZ: z0 + 0.15 };
}

/** Bombillas de la lámpara de pesca (malla propia, emisiva). Origen en la bombilla central. */
function buildLampKit(s: Scene): Kit {
  const k = new Kit();
  for (const x of [-0.5, 0, 0.5]) k.add(at(shapes.ball(s, 0.17, 8), x, 0.02, 0), Color3.White());
  return k;
}

/** Aparejos y trastos de cubierta: lo que hace que la barca parezca de alguien. */
function buildProps(k: Kit, s: Scene, L: Livery, rng: Rng) {
  // Proa: bitas, rollo de cabo y ancla.
  const zf = 2.0;
  for (const x of [-0.32, 0.32]) k.add(at(shapes.cyl(s, 0.22, 0.12, 0.14, 10), x, deckY(zf) + 0.12, zf), col('#3a3a3c'));
  k.add(at(shapes.torus(s, 0.5, 0.1, 18), 0.05, deckY(1.5) + 0.06, 1.5, 0, 0, 0, [1, 0.6, 1]), col('#d8c79a'));
  k.add(at(shapes.torus(s, 0.28, 0.07, 14), 0.05, deckY(1.5) + 0.1, 1.5, 0, 0, 0, [1, 0.6, 1]), col('#cdb985'));
  const az = 2.35;
  const ay = deckY(az) + 0.05;
  k.add(at(shapes.cyl(s, 0.6, 0.05, 0.05, 6), -0.05, ay, az, Math.PI / 2, 0, 0), col('#55595e'));
  k.add(at(shapes.torus(s, 0.34, 0.05, 12), -0.05, ay, az - 0.28, 0, 0, 0, [1, 1, 0.5]), col('#55595e'));
  if (!L.open) {
    // Nevera (blanca con tapa azul) y cubo naranja.
    const cz = -1.55;
    const cy = deckY(cz);
    k.add(at(roundedBox('k', { width: 0.72, height: 0.4, depth: 0.46, radius: 0.07, seg: 2 }, s), -0.5, cy + 0.2, cz), col('#f4f4f0'));
    k.add(at(roundedBox('k', { width: 0.76, height: 0.09, depth: 0.5, radius: 0.04, seg: 2 }, s), -0.5, cy + 0.43, cz), col('#2f78c4'));
    k.add(at(shapes.cyl(s, 0.3, 0.3, 0.24, 12), 0.55, cy + 0.15, cz + 0.25), (x, y) => (y > cy + 0.27 ? col('#c4561f') : col('#f08a2c')));
    // Caja de jibioneras (poteras de colores asomando).
    const jz = 0.85;
    const jy = deckY(jz);
    k.add(at(roundedBox('k', { width: 0.5, height: 0.22, depth: 0.36, radius: 0.03, seg: 1 }, s), -0.45, jy + 0.11, jz), col('#8b5a34'));
    const jc = ['#ff5aa5', '#ffd23a', '#3ad1ff', '#7cff5a', '#ff8a2a'];
    for (let i = 0; i < 6; i++) k.add(at(shapes.ellipsoid(s, 0.07, 0.07, 0.18, 6), -0.6 + (i % 3) * 0.15, jy + 0.25, jz - 0.07 + Math.floor(i / 3) * 0.14, 0.4, rng.range(-0.4, 0.4), 0), col(jc[i % jc.length]));
  } else {
    // Barquita abierta: bancada y fueraborda.
    for (const z of [-0.6, 0.6]) k.add(at(roundedBox('k', { width: 2, height: 0.06, depth: 0.32, radius: 0.02, seg: 1 }, s), 0, deckY(z) + 0.28, z), col('#c99a62'));
    k.add(at(roundedBox('k', { width: 0.42, height: 0.52, depth: 0.5, radius: 0.14, seg: 3 }, s), 0, S(0) + 0.25, -HL - 0.15), col('#2b2d31'));
    k.add(at(roundedBox('k', { width: 0.44, height: 0.18, depth: 0.52, radius: 0.08, seg: 2 }, s), 0, S(0) + 0.45, -HL - 0.15), col(L.band));
    k.add(at(roundedBox('k', { width: 0.12, height: 0.8, depth: 0.2, radius: 0.05, seg: 2 }, s), 0, 0.15, -HL - 0.25), col('#2b2d31'));
  }
  // Popa: portacañas con dos cañas que se arquean hacia fuera.
  for (const side of [-1, 1]) {
    const bz = -2.45;
    const bx = side * (halfBeamAt(tOf(bz), S(tOf(bz))) - 0.08);
    const by = S(tOf(bz)) + 0.05;
    k.add(at(shapes.cyl(s, 0.28, 0.07, 0.06, 8), bx, by, bz, -0.5, 0, side * 0.35), col('#c0c4c8'));
    const path: Vector3[] = [];
    for (let i = 0; i <= 10; i++) {
      const f = i / 10;
      path.push(new Vector3(bx + side * f * 0.9, by + 0.1 + f * 1.4 - f * f * 0.55, bz - f * 1.5));
    }
    k.add(shapes.tube(s, path, 0.025, 6, (i) => 0.03 - 0.022 * (i / 10)), (x, y) => (y < by + 0.4 ? col('#c9a072') : col('#1d1d1f')));
    k.add(at(shapes.ball(s, 0.05, 6), path[10].x, path[10].y, path[10].z), col('#ff4a2a'));
  }
  // Defensas: blancas con remates azules, colgando por fuera; en la barca vieja, neumáticos.
  for (const side of [-1, 1]) {
    for (const z of [-1.1, 0.9]) {
      const t = tOf(z);
      const x = side * (B(t) + 0.09);
      const y = S(t) - 0.34;
      if (L.old) k.add(at(shapes.torus(s, 0.38, 0.13, 14), x, y, z, 0, 0, Math.PI / 2), col('#262626'));
      else k.add(at(shapes.capsule(s, 0.1, 0.5, 10), x, y, z), (xx, yy) => (Math.abs(yy - y) > 0.17 ? col('#2f78c4') : col('#f6f3ec')));
    }
  }
}

// --------------------------------------------------------------- tripulación

/** Patrón (el jugador): impermeable amarillo, gorro rojo con pompón, barba y nariz colorada. */
export function buildSkipper(s: Scene): Kit {
  const k = new Kit();
  const yellow = col('#f2b51d');
  const navy = col('#24385c');
  const skin = col('#eab48c');
  for (const x of [-0.11, 0.11]) {
    k.add(at(shapes.ellipsoid(s, 0.17, 0.16, 0.28, 8), x, 0.08, 0.04), col('#1e1e20'));
    k.add(at(shapes.capsule(s, 0.09, 0.62, 8), x, 0.4, 0), navy);
  }
  k.add(at(shapes.capsule(s, 0.22, 0.66, 12), 0, 0.92, 0, 0, 0, 0, [1, 1, 0.88]), (x, y) => yellow.scale(0.85 + 0.15 * Math.min(1, (y - 0.6) * 2)));
  k.add(at(shapes.ellipsoid(s, 0.4, 0.38, 0.34, 12), 0, 0.82, 0.07), yellow);
  // Botones.
  for (const y of [0.78, 0.92, 1.06]) k.add(at(shapes.ball(s, 0.045, 5), 0, y, 0.22 - (y - 0.78) * 0.15), col('#2b2b2b'));
  for (const side of [-1, 1]) {
    k.add(at(shapes.capsule(s, 0.075, 0.5, 8), side * 0.26, 0.95, 0.12, -1.0, 0, side * 0.25), yellow);
    k.add(at(shapes.ball(s, 0.12, 8), side * 0.31, 0.83, 0.32), skin);
  }
  k.add(at(shapes.ball(s, 0.38, 14), 0, 1.4, 0), skin);
  k.add(at(shapes.ellipsoid(s, 0.36, 0.26, 0.28, 12), 0, 1.29, 0.07), col('#6b4528'));
  k.add(at(shapes.ellipsoid(s, 0.22, 0.07, 0.08, 8), 0, 1.36, 0.18), col('#5a3820'));
  k.add(at(shapes.ball(s, 0.13, 10), 0, 1.4, 0.19), col('#e2735f'));
  for (const x of [-0.075, 0.075]) k.add(at(shapes.ball(s, 0.045, 6), x, 1.46, 0.165), col('#1b1b1b'));
  k.add(at(shapes.ellipsoid(s, 0.4, 0.28, 0.4, 12), 0, 1.54, -0.01), col('#d6352a'));
  k.add(at(shapes.torus(s, 0.36, 0.08, 16), 0, 1.5, -0.01), col('#b02a22'));
  k.add(at(shapes.ball(s, 0.14, 8), 0, 1.71, -0.02), col('#f6f3ec'));
  return k;
}

/** Tío Bartolo: sentado en un cajón, boina, barba blanca y pipa. Y su perro en la proa. */
function buildBartolo(k: Kit, s: Scene) {
  const z = -2.0;
  const y0 = deckY(z);
  const tf = Matrix.Translation(0.3, y0, z);
  const c = new Kit();
  c.add(at(roundedBox('k', { width: 0.5, height: 0.38, depth: 0.42, radius: 0.04, seg: 1 }, s), 0, 0.19, -0.05), col('#9b6a3c'));
  for (const x of [-0.1, 0.1]) {
    c.add(at(shapes.capsule(s, 0.08, 0.5, 8), x, 0.42, 0.22, Math.PI / 2, 0, 0), col('#4b4f5a'));
    c.add(at(shapes.capsule(s, 0.075, 0.42, 8), x, 0.2, 0.44), col('#4b4f5a'));
    c.add(at(shapes.ellipsoid(s, 0.15, 0.12, 0.24, 8), x, 0.05, 0.5), col('#3a2a1e'));
  }
  c.add(at(shapes.capsule(s, 0.2, 0.6, 12), 0, 0.72, 0, -0.15, 0, 0), col('#f1ece0'));
  c.add(at(shapes.ellipsoid(s, 0.44, 0.42, 0.36, 12), 0, 0.7, 0.03), col('#6d4c33'));
  for (const side of [-1, 1]) c.add(at(shapes.capsule(s, 0.07, 0.42, 8), side * 0.24, 0.66, 0.12, -0.9, 0, side * 0.3), col('#6d4c33'));
  c.add(at(shapes.ball(s, 0.34, 12), 0, 1.15, 0.04), col('#d9a07a'));
  c.add(at(shapes.ellipsoid(s, 0.36, 0.34, 0.26, 12), 0, 1.03, 0.12), col('#f4f2ee'));
  c.add(at(shapes.ball(s, 0.11, 8), 0, 1.14, 0.22), col('#d87866'));
  c.add(at(shapes.ellipsoid(s, 0.44, 0.1, 0.44, 12), 0.03, 1.3, 0.02, 0.1, 0, -0.15), col('#1d1d22'));
  // Pipa humeante.
  c.add(at(shapes.cyl(s, 0.2, 0.025, 0.025, 6), 0.08, 1.06, 0.28, Math.PI / 2, 0, 0), col('#4a2e1c'));
  c.add(at(shapes.cyl(s, 0.09, 0.07, 0.06, 8), 0.08, 1.1, 0.38), col('#4a2e1c'));
  k.merge(c, Matrix.RotationY(0.25).multiply(tf));
  // El perro: sentado en la proa, mirando al frente.
  const d = new Kit();
  const fur = col('#c8955c');
  d.add(at(shapes.ellipsoid(s, 0.3, 0.36, 0.42, 10), 0, 0.22, 0, -0.5, 0, 0), fur);
  d.add(at(shapes.ball(s, 0.24, 10), 0, 0.46, 0.16), fur);
  d.add(at(shapes.ellipsoid(s, 0.12, 0.1, 0.16, 8), 0, 0.43, 0.3), col('#e8c79a'));
  d.add(at(shapes.ball(s, 0.06, 6), 0, 0.45, 0.38), col('#1b1b1b'));
  for (const side of [-1, 1]) d.add(at(shapes.ellipsoid(s, 0.06, 0.18, 0.1, 6), side * 0.12, 0.47, 0.12, 0, 0, side * 0.5), col('#6b4528'));
  d.add(at(shapes.ellipsoid(s, 0.06, 0.06, 0.26, 6), 0, 0.15, -0.22, -0.8, 0, 0), fur);
  d.add(at(shapes.torus(s, 0.18, 0.04, 10), 0, 0.38, 0.12, 0.3, 0, 0), col('#d6352a'));
  k.merge(d, Matrix.Translation(0, deckY(1.9), 1.9));
}

/** La Morena: de pie, en jarras, pañuelo rojo, moño y gafas de sol enormes. */
function buildMorena(k: Kit, s: Scene) {
  const z = -1.75;
  const c = new Kit();
  const skin = col('#c98e66');
  for (const x of [-0.1, 0.1]) {
    c.add(at(shapes.ellipsoid(s, 0.15, 0.14, 0.26, 8), x, 0.07, 0.04), col('#f6f3ec'));
    c.add(at(shapes.capsule(s, 0.085, 0.62, 8), x, 0.4, 0), col('#1c2738'));
  }
  c.add(at(shapes.capsule(s, 0.19, 0.66, 12), 0, 0.93, 0, 0, 0, 0, [1, 1, 0.85]), col('#f7f3ea'));
  c.add(at(shapes.torus(s, 0.34, 0.06, 14), 0, 0.72, 0), col('#c9302a'));
  // En jarras.
  for (const side of [-1, 1]) {
    c.add(at(shapes.capsule(s, 0.065, 0.34, 8), side * 0.3, 1.0, 0, 0, 0, side * -0.7), skin);
    c.add(at(shapes.capsule(s, 0.06, 0.32, 8), side * 0.31, 0.8, 0, 0, 0, side * 0.7), skin);
  }
  c.add(at(shapes.ball(s, 0.34, 12), 0, 1.4, 0), skin);
  c.add(at(shapes.ellipsoid(s, 0.38, 0.3, 0.36, 12), 0, 1.47, -0.04), col('#2a1a14'));
  c.add(at(shapes.ball(s, 0.2, 10), 0, 1.62, -0.12), col('#2a1a14'));
  c.add(at(shapes.ellipsoid(s, 0.37, 0.12, 0.35, 12), 0, 1.53, 0.0), col('#d6352a'));
  for (const x of [-0.08, 0.08]) c.add(at(shapes.ellipsoid(s, 0.13, 0.1, 0.04, 8), x, 1.42, 0.16), col('#111114'));
  c.add(at(shapes.ellipsoid(s, 0.07, 0.03, 0.04, 6), 0, 1.33, 0.16), col('#b4302c'));
  k.merge(c, Matrix.RotationY(-0.5).multiply(Matrix.Translation(0.45, deckY(z), z)));
}

// --------------------------------------------------------------- montaje

export interface Llaut {
  body: Mesh;
  /** Bombillas (solo en la barca del jugador; las demás usan instancias). */
  lamp: Mesh | null;
  lampPos: Vector3;
  exhaust: Vector3;
  roofY: number;
  roofZ: number;
}

let shared: { body: StandardMaterial; lamp: StandardMaterial } | null = null;
function mats(s: Scene) {
  if (!shared || shared.body.getScene() !== s) {
    const body = vcMat(s, 'llautM', 0.18, 28);
    body.backFaceCulling = false;
    const lamp = new StandardMaterial('llautLampM', s);
    lamp.disableLighting = true;
    lamp.emissiveColor = new Color3(1, 0.92, 0.7);
    shared = { body, lamp };
  }
  return shared;
}

export function buildLlaut(s: Scene, name: string, L: Livery, crew: Crew, withLamp: boolean, seed = 1): Llaut {
  const rng = new Rng(seed);
  const k = new Kit();
  buildHull(k, L, rng);
  buildDeck(k, L);
  buildRails(k, s, L);
  let info = { exhaust: new Vector3(0, 1.5, -1), roofY: 0, lampPos: new Vector3(0, 2.5, 0), roofZ: 0 };
  if (!L.open) info = buildCabin(k, s, L);
  buildProps(k, s, L, rng);
  if (crew === 'bartolo') buildBartolo(k, s);
  if (crew === 'morena') buildMorena(k, s);
  // Las barcas sin lámpara propia llevan las bombillas apagadas en la propia malla.
  if (!withLamp && !L.open) k.merge(buildLampKit(s).recolor(col('#d8d2c0')), Matrix.Translation(info.lampPos.x, info.lampPos.y, info.lampPos.z));
  const m = mats(s);
  const body = k.build(name + 'Body', s, m.body);
  let lamp: Mesh | null = null;
  if (withLamp) {
    lamp = buildLampKit(s).build(name + 'Lamp', s, m.lamp);
    lamp.position.copyFrom(info.lampPos);
  }
  return { body, lamp, ...info };
}

export interface BoatGfx {
  root: TransformNode;
  lampMat: StandardMaterial;
  body: Mesh;
  lamp: Mesh;
  /** Patrón (malla aparte para animarlo). */
  skipper: Mesh;
  skipperNode: TransformNode;
  meshes: Mesh[];
  exhaust: Vector3;
  roofY: number;
  roofZ: number;
}

/** Barca del jugador: llaüt + lámpara encendible + patrón animable. */
export function buildPlayerBoat(s: Scene, name = 'player'): BoatGfx {
  const root = new TransformNode(name, s);
  const b = buildLlaut(s, name, LIVERY.player, 'none', true, 3);
  b.body.parent = root;
  b.lamp!.parent = root;
  const skNode = new TransformNode(name + 'SkN', s);
  skNode.parent = root;
  skNode.position.set(0.05, deckY(-2.3) - 0.02, -2.3);
  const skipper = buildSkipper(s).build(name + 'Skipper', s, mats(s).body);
  skipper.parent = skNode;
  return { root, lampMat: mats(s).lamp, body: b.body, lamp: b.lamp!, skipper, skipperNode: skNode, meshes: [b.body, b.lamp!, skipper], exhaust: b.exhaust, roofY: b.roofY, roofZ: b.roofZ };
}
