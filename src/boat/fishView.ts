import type { FishingSession } from '../sim/fishing';
import type { BottomType } from '../sim/spot';
import type { Squid } from '../sim/squid';
import type { CurrySim } from './curry';
import type { SpeciesId } from '../data/species';
import type { TrashId } from '../data/economy';
import { RELICS, type RelicId } from '../data/relics';

/** Perfil del fondo a lo largo de la vista (x = metros desde el barco). */
export interface Profile {
  depth(x: number): number;
  bottom(x: number): BottomType;
}

interface Frame {
  W: number;
  H: number;
  dpr: number;
  surf: number;
  bob: number;
  /** Píxeles por metro (en vertical). */
  ppm: number;
  /** Píxeles por metro (en horizontal). */
  sc: number;
  X: (x: number) => number;
  Y: (y: number) => number;
}

/** Separación (m) entre las jibioneras del montaje de barco y del plomo. */
const RIG_GAP = 0.9;
const TAU = Math.PI * 2;
const INK = '#05070d';

// ---------------------------------------------------------------- lógica pura (probada)

/** Ruido estable 0..1 para un entero (decoraciones del fondo que no bailan al moverse la vista). */
export function hash1(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Largo (px CSS) con el que se dibuja un calamar según su peso: que el grande se note, sin tapar la escena. */
export function squidLen(weightG: number): number {
  return 26 + Math.min(26, Math.max(0, weightG) / 16);
}

/**
 * Largo (px CSS) con el que se dibuja cada especie: la sepiola es diminuta, las potas y los pulpos grandes,
 * siempre con tope para no tapar la escena.
 */
export function creatureLen(sp: SpeciesId, weightG: number): number {
  const w = Math.max(0, weightG);
  switch (sp) {
    case 'alloteuthis':
      return squidLen(w) * 0.8;
    case 'todarodes':
      return 32 + Math.min(28, w / 45);
    case 'illex':
      return 26 + Math.min(20, w / 20);
    case 'sepia':
      return 28 + Math.min(26, w / 50);
    case 'octopus':
      return 32 + Math.min(30, w / 80);
    case 'eledoneCirrhosa':
    case 'eledoneMoschata':
      return 26 + Math.min(18, w / 40);
    case 'sepiola':
      return 12 + Math.min(8, w * 0.5);
    default:
      return squidLen(w);
  }
}

/** Nivel de excitación cuantizado (0..8) para la tabla de colores (sin crear colores por frame). */
export function exciteLevel(e: number): number {
  return Math.max(0, Math.min(8, Math.round(e * 8)));
}

/** Mezcla de dos colores #rrggbb (k 0..1) en un 'rgb()'. Solo al construir cachés. */
export function mixHex(a: string, b: string, k: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

/** Color de una paleta de 3 paradas (tarde, ocaso, noche) para k 0..1. */
export function dayMix(p: readonly [string, string, string], k: number): string {
  return k <= 0.5 ? mixHex(p[0], p[1], k * 2) : mixHex(p[1], p[2], (k - 0.5) * 2);
}

// Paletas de la luz del día: [tarde, ocaso, noche].
const SKY_TOP = ['#f0b47c', '#d9705e', '#081230'] as const;
const SKY_BOT = ['#ffe2b4', '#ffc07a', '#22365e'] as const;
const WATER_TOP = ['#2a9fbc', '#1f7a9c', '#134068'] as const;
const WATER_MID = ['#0f6290', '#0b4a76', '#082544'] as const;
const WATER_BOT = ['#062c50', '#04203f', '#020c1c'] as const;
const RIDGE = ['#165a7c', '#124a6a', '#0a2a46'] as const;

const BOTTOM_BASE: Record<BottomType, string> = { arena: '#b8955e', roca: '#625c53', posidonia: '#4a4a2c' };
const BOTTOM_SKIN: Record<BottomType, string> = { arena: '#e6cb92', roca: '#8f887b', posidonia: '#66643a' };
const BOTTOM_TYPES: readonly BottomType[] = ['arena', 'roca', 'posidonia'];
const WEED_COLS = ['#2c7a3c', '#3d9a48', '#24693a'] as const;

// Calamar: colores de reposo (translúcido rosado) a excitado (rojo pardo de cromatóforos).
const SQ_TOP: [string, string] = ['#e7c9bd', '#8e1f2c'];
const SQ_MID: [string, string] = ['#f7e4da', '#d2443d'];
const SQ_BELLY: [string, string] = ['#fff6f0', '#f39a74'];
const SQ_ARMS: [string, string] = ['#e9c4b6', '#c13c38'];
const SQ_SPOT: [string, string] = ['#b0645a', '#4e0a12'];
/** Manchas (cromatóforos) del manto, en unidades del largo. */
const SPOTS = [
  [-0.36, -0.035, 0.014],
  [-0.27, 0.03, 0.012],
  [-0.2, -0.05, 0.016],
  [-0.12, 0.02, 0.013],
  [-0.05, -0.045, 0.015],
  [0.02, 0.035, 0.012],
  [-0.31, -0.07, 0.011],
] as const;

/** Paleta de un bicho: [reposo, excitado] para lomo, flanco, vientre, brazos y manchas. */
interface Pal {
  top: [string, string];
  mid: [string, string];
  belly: [string, string];
  arms: [string, string];
  spot: [string, string];
}
/** Calamares: 0 = calamar, 1 = pota (rojiza), 2 = chipirón (más translúcido). */
const SQ_PALS: readonly Pal[] = [
  { top: SQ_TOP, mid: SQ_MID, belly: SQ_BELLY, arms: SQ_ARMS, spot: SQ_SPOT },
  { top: ['#d98a6a', '#6e0f14'], mid: ['#efb08e', '#b8302a'], belly: ['#fbe1cf', '#e67a5a'], arms: ['#e09a7c', '#a8282a'], spot: ['#9a4030', '#3e060c'] },
  { top: ['#efd6cc', '#a03a40'], mid: ['#fbeee6', '#e0605a'], belly: ['#fffaf6', '#f7b090'], arms: ['#f0d2c6', '#d0504a'], spot: ['#c48478', '#6a1820'] },
];
/** Sepia: parda con cebra oscura; excitada, casi negra (nubes que pasan). */
const SE_PAL: Pal = { top: ['#a88d68', '#3a2416'], mid: ['#cfb892', '#6b4a32'], belly: ['#f1e6cf', '#b9997a'], arms: ['#c4ab84', '#5a3a26'], spot: ['#6e5438', '#120a05'] };
const SE_FRINGE: [string, string] = ['#f2e8d2', '#c9a27a'];
/** Pulpos: 0 = común (pardo rojizo moteado), 1 = blanco (anaranjado, punteado fino), 2 = almizclado (gris con manchas negras). */
const OC_PALS: readonly Pal[] = [
  { top: ['#94644c', '#7a0f12'], mid: ['#bf8a6c', '#c0302a'], belly: ['#e6c6b0', '#e88070'], arms: ['#b07c64', '#b02a26'], spot: ['#5e3a2a', '#4a0608'] },
  { top: ['#c8784a', '#8a2010'], mid: ['#e6a274', '#d0482a'], belly: ['#f8e0c8', '#f09070'], arms: ['#dc9066', '#c03a22'], spot: ['#a04a26', '#5a1008'] },
  { top: ['#77705f', '#4a2a22'], mid: ['#aaa28e', '#8a5a4a'], belly: ['#e6dfce', '#c8a898'], arms: ['#a39a86', '#7a4a3c'], spot: ['#2a231b', '#1a0c08'] },
];
/** Sepiola: rosada, con cromatóforos que se encienden. */
const SO_PAL: Pal = { top: ['#e2a89a', '#b8442a'], mid: ['#f4cfc2', '#e8845a'], belly: ['#fff0e8', '#ffc0a0'], arms: ['#efc1b4', '#d86a4a'], spot: ['#9a3b33', '#5a1008'] };

/** Manchas de los pulpos (x, y, r) sobre el manto y la cabeza, por tipo. */
const OC_SPOTS: readonly (readonly (readonly [number, number, number])[])[] = [
  [[-0.2, -0.2, 0.03], [-0.1, -0.24, 0.022], [-0.06, -0.12, 0.026], [-0.22, -0.1, 0.02], [0.02, -0.03, 0.018], [-0.14, -0.06, 0.016]],
  [[-0.22, -0.2, 0.012], [-0.16, -0.25, 0.01], [-0.08, -0.2, 0.012], [-0.04, -0.13, 0.01], [-0.18, -0.12, 0.011], [-0.26, -0.13, 0.01], [-0.1, -0.08, 0.01], [0.04, -0.04, 0.01], [-0.02, -0.22, 0.009], [0.08, -0.01, 0.009]],
  [[-0.2, -0.19, 0.04], [-0.08, -0.22, 0.03], [-0.05, -0.1, 0.034], [-0.22, -0.08, 0.026], [0.05, -0.03, 0.024]],
];

/** Basura y tesoros del fondo: tamaño (m) con el que se dibujan. */
const TRASH_M: Record<TrashId, number> = { bota: 0.45, lata: 0.22, botella: 0.34, bolsa: 0.42, neumatico: 0.7 };

const RIG_COLS: readonly (readonly [string, string])[] = [
  ['#ff8a2a', '#b0480c'],
  ['#ff5fa2', '#a0245a'],
  ['#86e05e', '#2f7a2a'],
];

/** Etiquetas de la escala de profundidad (se crean una vez). */
const DEPTH_LABELS: string[] = Array.from({ length: 81 }, (_, i) => `${i} m`);

const N_MOTES = 70;
const N_PUFF = 8;
const N_BUB = 18;

/**
 * Vista lateral bajo el barco: cielo, superficie, casco, sedal, aparejo, calamares y el fondo con relieve.
 * Fondeado: el montaje de 3 jibioneras con el plomo al final, en vertical (o una jibionera al lanzar con caña).
 * Al curry: el hilo que va por detrás del barco hasta el pajarito.
 * Canvas 2D: los degradados se cachean (solo se rehacen al cambiar el tamaño, la luz del día o el color del foco),
 * las decoraciones del fondo salen de un ruido estable y las partículas, la tinta y las burbujas viven en
 * arrays fijos: nada de memoria nueva por frame.
 */
export class FishView {
  readonly el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private t = 0;
  private viewX = 16;
  private viewD = 12;
  /** Partículas en suspensión: x, y (0..1) y tamaño. */
  private motes = new Float32Array(N_MOTES * 3);
  /** Tinta: x, y (px), edad (s), tamaño. */
  private puffs = new Float32Array(N_PUFF * 4);
  private puffI = 0;
  /** Tiempo (de la sesión) del último calamar del montaje que soltó tinta al escaparse (para soltarla una vez). */
  private extraPuffT = -1;
  private puffT = 0;
  /** Burbujas: x, y (px), edad (s), tamaño. */
  private bubs = new Float32Array(N_BUB * 4);
  private bubI = 0;
  private bubT = 0;
  /** Foco encendido (0..1): cono de luz bajo el barco, también de día. */
  lamp = 0;
  /** Banco viniendo a la luz: 0 = aún lejos, 1 = debajo del barco (-1 = no hay). */
  pull = -1;
  /** Color de la luz del foco (tienda, 0..1): tiñe el cono bajo el agua. */
  lampColor: readonly [number, number, number] = [1, 0.94, 0.67];
  /** Luz del día: 0 = tarde, 0,5 = ocaso, 1 = noche cerrada (lo pone el modo barco con la hora). */
  dusk = 0.3;

  // Cachés.
  private cW = 0;
  private cH = 0;
  private cK = -1;
  private cDpr = 0;
  private skyG!: CanvasGradient;
  private waterG!: CanvasGradient;
  private fogG!: CanvasGradient;
  private shaftG!: CanvasGradient;
  private ridgeCol = '';
  private lampG: CanvasGradient | null = null;
  private lampKey: readonly number[] | null = null;
  private lampK = '';
  private glowWarm!: CanvasGradient;
  private glowRed!: CanvasGradient;
  private glowCool!: CanvasGradient;
  /** Calamares por paleta (SQ_PALS): degradado, brazos y manchas por nivel de excitación. */
  private sqPal: { g: CanvasGradient[]; arms: string[]; spot: string[] }[] = [];
  private sePal!: { g: CanvasGradient[]; arms: string[]; spot: string[] };
  private seFringe: string[] = [];
  private ocPal: { g: CanvasGradient[]; arms: string[]; spot: string[] }[] = [];
  private soPal!: { g: CanvasGradient[]; arms: string[]; spot: string[] };
  private chestGlow!: CanvasGradient;
  private fontTag = '';
  private fontScale = '';
  private tagVal = NaN;
  private tagVal2 = NaN;
  private tagTxt = '';

  constructor() {
    this.el = document.createElement('canvas');
    this.el.className = 'bm-fish-cv';
    this.ctx = this.el.getContext('2d')!;
    for (let i = 0; i < N_MOTES; i++) {
      this.motes[i * 3] = Math.random();
      this.motes[i * 3 + 1] = Math.random();
      this.motes[i * 3 + 2] = 0.5 + Math.random() * 1.5;
    }
    for (let i = 0; i < N_PUFF; i++) this.puffs[i * 4 + 2] = 99;
    for (let i = 0; i < N_BUB; i++) this.bubs[i * 4 + 2] = 99;
    const ctx = this.ctx;
    // Degradados en espacio unidad (se escalan con la transformación al pintar), 9 niveles de excitación.
    const pal = (p: Pal, y0: number, y1: number) => {
      const o = { g: [] as CanvasGradient[], arms: [] as string[], spot: [] as string[] };
      for (let l = 0; l <= 8; l++) {
        const k = l / 8;
        const g = ctx.createLinearGradient(0, y0, 0, y1);
        g.addColorStop(0, mixHex(p.top[0], p.top[1], k));
        g.addColorStop(0.45, mixHex(p.mid[0], p.mid[1], k));
        g.addColorStop(1, mixHex(p.belly[0], p.belly[1], k));
        o.g.push(g);
        o.arms.push(mixHex(p.arms[0], p.arms[1], k));
        o.spot.push(mixHex(p.spot[0], p.spot[1], k));
      }
      return o;
    };
    for (const p of SQ_PALS) this.sqPal.push(pal(p, -0.12, 0.12));
    this.sePal = pal(SE_PAL, -0.17, 0.15);
    for (let l = 0; l <= 8; l++) this.seFringe.push(mixHex(SE_FRINGE[0], SE_FRINGE[1], l / 8));
    for (const p of OC_PALS) this.ocPal.push(pal(p, -0.3, 0.08));
    this.soPal = pal(SO_PAL, -0.2, 0.2);
    const glow = (r: number, g: number, b: number, a: number) => {
      const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      gr.addColorStop(0, `rgba(${r},${g},${b},${a})`);
      gr.addColorStop(0.4, `rgba(${r},${g},${b},${a * 0.35})`);
      gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
      return gr;
    };
    this.glowWarm = glow(255, 236, 180, 0.9);
    this.glowRed = glow(255, 110, 70, 0.75);
    this.glowCool = glow(150, 235, 255, 0.6);
    this.chestGlow = glow(255, 205, 90, 0.7);
  }

  // ---------------------------------------------------------------- cachés

  private cache(W: number, H: number, surf: number, dpr: number, k: number) {
    const kq = Math.round(k * 20) / 20;
    if (W === this.cW && H === this.cH && kq === this.cK && dpr === this.cDpr) return;
    this.cW = W;
    this.cH = H;
    this.cK = kq;
    this.cDpr = dpr;
    const ctx = this.ctx;
    const sky = ctx.createLinearGradient(0, 0, 0, surf);
    sky.addColorStop(0, dayMix(SKY_TOP, kq));
    sky.addColorStop(1, dayMix(SKY_BOT, kq));
    this.skyG = sky;
    const wg = ctx.createLinearGradient(0, surf, 0, H);
    wg.addColorStop(0, dayMix(WATER_TOP, kq));
    wg.addColorStop(0.45, dayMix(WATER_MID, kq));
    wg.addColorStop(1, dayMix(WATER_BOT, kq));
    this.waterG = wg;
    const fog = ctx.createLinearGradient(0, surf, 0, H);
    fog.addColorStop(0, 'rgba(2,10,24,0)');
    fog.addColorStop(0.55, 'rgba(2,10,24,0.12)');
    fog.addColorStop(1, `rgba(2,10,24,${(0.32 + 0.2 * kq).toFixed(2)})`);
    this.fogG = fog;
    const sh = ctx.createLinearGradient(0, surf, 0, H * 0.95);
    sh.addColorStop(0, 'rgba(210,245,255,0.30)');
    sh.addColorStop(0.6, 'rgba(160,225,255,0.08)');
    sh.addColorStop(1, 'rgba(160,225,255,0)');
    this.shaftG = sh;
    this.ridgeCol = dayMix(RIDGE, kq);
    this.lampKey = null;
    this.fontTag = `800 ${Math.round(11 * dpr)}px system-ui, sans-serif`;
    this.fontScale = `700 ${Math.round(9.5 * dpr)}px system-ui, sans-serif`;
  }

  private lampGrad(surf: number, H: number): CanvasGradient {
    const c = this.lampColor;
    if (this.lampG && this.lampKey === c) return this.lampG;
    const ch = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
    const [r, g, b] = [ch(c[0]), ch(c[1]), ch(c[2])];
    const key = `${r},${g},${b}`;
    if (this.lampG && key === this.lampK) {
      this.lampKey = c;
      return this.lampG;
    }
    const lg = this.ctx.createLinearGradient(0, surf, 0, H);
    lg.addColorStop(0, `rgba(${Math.round(r * 0.5 + 128)},${Math.round(g * 0.5 + 128)},${Math.round(b * 0.5 + 128)},0.55)`);
    lg.addColorStop(0.35, `rgba(${r},${g},${b},0.26)`);
    lg.addColorStop(1, `rgba(${r},${g},${b},0)`);
    this.lampG = lg;
    this.lampKey = c;
    this.lampK = key;
    return lg;
  }

  // ---------------------------------------------------------------- escena común

  /** Fondo común: cielo, agua, luz, partículas, fondo con relieve, superficie y casco. */
  private frame(prof: Profile, wantX: number, dt: number, night: boolean, maxD = 40, x0k = 0.12): Frame {
    this.t += dt;
    const t = this.t;
    const cv = this.el;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(cv.clientWidth * dpr));
    const H = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const ctx = this.ctx;
    let maxBottom = 0;
    for (let x = 0; x <= wantX; x += Math.max(1, wantX / 30)) maxBottom = Math.max(maxBottom, prof.depth(x));
    const wantD = Math.max(6, Math.min(maxBottom + 1.5, maxD));
    this.viewX += (wantX - this.viewX) * Math.min(1, dt * 2);
    this.viewD += (wantD - this.viewD) * Math.min(1, dt * 2);
    const surf = Math.round(H * 0.15);
    const x0 = W * x0k;
    const sx = (W - x0 - 8 * dpr) / this.viewX;
    const sy = (H - surf - 6 * dpr) / this.viewD;
    const sc = Math.min(sx, sy * 1.8);
    const syy = Math.min(sy, sc * 1.6);
    const X = (x: number) => x0 + x * sc;
    const Y = (y: number) => surf + y * syy;
    // La luz del día va con la hora de la salida (igual que el cielo de la escena 3D).
    const k = this.dusk;
    this.cache(W, H, surf, dpr, k);
    const day = 1 - Math.min(1, Math.max(0, (k - 0.45) / 0.4));

    // Cielo, con el sol bajo (tarde) o la luna y estrellas (noche).
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.skyG;
    ctx.fillRect(0, 0, W, surf + 4 * dpr);
    ctx.globalCompositeOperation = 'lighter';
    if (day > 0.05) {
      ctx.globalAlpha = 0.55 * day;
      this.blob(this.glowWarm, W * 0.78, surf * 0.95, surf * 1.4);
      ctx.globalAlpha = day;
      ctx.fillStyle = '#fff3d0';
      ctx.beginPath();
      ctx.arc(W * 0.78, surf * 0.95, 6 * dpr, Math.PI, TAU);
      ctx.fill();
    }
    const nightK = Math.max(0, Math.min(1, (0.6 - day) / 0.6));
    if (nightK > 0.02) {
      ctx.globalAlpha = nightK;
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 16; i++) {
        const sx2 = hash1(i * 3.1) * W;
        const sy2 = hash1(i * 7.7) * surf * 0.85;
        const tw = 0.5 + 0.5 * Math.sin(t * 2 + i);
        const r = (0.6 + tw * 0.7) * dpr;
        ctx.fillRect(sx2, sy2, r, r);
      }
      ctx.globalAlpha = 0.5 * nightK;
      this.blob(this.glowCool, W * 0.86, surf * 0.42, 18 * dpr);
      ctx.globalAlpha = nightK;
      ctx.fillStyle = '#f4f1de';
      ctx.beginPath();
      ctx.arc(W * 0.86, surf * 0.42, 5 * dpr, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // Agua (con el borde de arriba ondulado).
    ctx.fillStyle = this.waterG;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W + 6 * dpr; x += 6 * dpr) ctx.lineTo(x, surf + Math.sin(x * 0.02 / dpr + t * 2) * 2 * dpr);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    // Lomas lejanas (fondo del fondo): dan profundidad.
    const step = Math.max(0.25, this.viewX / 70);
    const xA = -x0 / sc - step;
    const xB = this.viewX + 2;
    ctx.fillStyle = this.ridgeCol;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.moveTo(X(xA), H);
    for (let x = xA; x <= xB; x += step) {
      const n = Math.sin(x * 0.33 + 1.3) * 0.6 + Math.sin(x * 0.11 + 4) * 0.8;
      ctx.lineTo(X(x), Y(prof.depth(x)) - (16 + 12 * n) * dpr);
    }
    ctx.lineTo(X(xB), H);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;

    // Rayos de luz que entran por la superficie (de día fuertes, de noche luz de luna).
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = this.shaftG;
    const shaftK = 0.25 + 0.75 * day;
    for (let i = 0; i < 5; i++) {
      const bx = ((i * 0.22 + 0.05 + Math.sin(t * 0.07 + i) * 0.03) % 1) * W;
      const w = (18 + 22 * hash1(i + 9)) * dpr;
      const lean = (60 + 40 * hash1(i + 3)) * dpr;
      ctx.globalAlpha = shaftK * (0.45 + 0.35 * Math.sin(t * 0.5 + i * 1.7));
      ctx.beginPath();
      ctx.moveTo(bx, surf);
      ctx.lineTo(bx + w, surf);
      ctx.lineTo(bx + w * 2.2 + lean, H);
      ctx.lineTo(bx + lean, H);
      ctx.closePath();
      ctx.fill();
    }
    // Cáusticas bajo la superficie.
    if (day > 0.1) {
      ctx.strokeStyle = 'rgba(220,250,255,0.5)';
      ctx.lineWidth = 1.2 * dpr;
      for (let j = 0; j < 3; j++) {
        ctx.globalAlpha = 0.25 * day * (1 - j * 0.25);
        ctx.beginPath();
        const yb = surf + (6 + j * 7) * dpr;
        for (let x = 0; x <= W; x += 8 * dpr) {
          const y = yb + Math.sin(x * 0.045 / dpr + t * (1.4 + j * 0.3) + j * 2) * 2.2 * dpr + Math.sin(x * 0.11 / dpr - t * 1.1) * 1.2 * dpr;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // Foco de calamarero: un cono de luz que baja desde el costado, con brillo en la fuente y en el fondo.
    const bob = Math.sin(t * 1.6) * 2 * dpr;
    const hx = X(0) - 30 * dpr;
    const lcx = hx + 26 * dpr;
    const L = this.lamp;
    if (night) {
      // Las luces de cubierta iluminan un poco el agua.
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.35;
      this.blob(this.glowWarm, hx + 10 * dpr, surf, Math.min(W, H) * 0.5);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    if (L > 0.01) {
      const fl = L * (0.9 + 0.1 * Math.sin(t * 3.1));
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = this.lampGrad(surf, H);
      ctx.globalAlpha = fl * (0.55 + 0.45 * (1 - day));
      ctx.beginPath();
      ctx.moveTo(lcx - 8 * dpr, surf);
      ctx.lineTo(lcx + 8 * dpr, surf);
      ctx.lineTo(lcx + W * 0.46, H);
      ctx.lineTo(Math.max(-W * 0.1, lcx - W * 0.24), H);
      ctx.closePath();
      ctx.fill();
      // Núcleo más intenso.
      ctx.globalAlpha = fl * 0.6;
      ctx.beginPath();
      ctx.moveTo(lcx - 4 * dpr, surf);
      ctx.lineTo(lcx + 4 * dpr, surf);
      ctx.lineTo(lcx + W * 0.2, H);
      ctx.lineTo(lcx - W * 0.06, H);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = fl * 0.9;
      this.blob(this.glowWarm, lcx, surf + 2 * dpr, 46 * dpr);
      // Mancha de luz en el fondo.
      const bxm = (lcx + W * 0.07 - x0) / sc;
      ctx.globalAlpha = fl * 0.35;
      this.blob(this.glowWarm, lcx + W * 0.07, Y(prof.depth(bxm)), W * 0.22);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // Partículas en suspensión (dentro del cono del foco, brillan).
    const ms = this.motes;
    const lampOn = L > 0.05;
    for (let pass = 0; pass < 2; pass++) {
      if (pass === 1 && !lampOn) break;
      ctx.fillStyle = pass ? 'rgba(255,248,215,0.9)' : day > 0.5 ? 'rgba(225,245,255,0.38)' : 'rgba(170,210,240,0.28)';
      for (let i = 0; i < N_MOTES; i++) {
        const s = ms[i * 3 + 2];
        const mx = ((ms[i * 3] + t * 0.005 * s) % 1) * W;
        const my = surf + 4 * dpr + ((ms[i * 3 + 1] + Math.sin(t * 0.3 + ms[i * 3] * 9) * 0.012 + 1) % 1) * (H - surf - 4 * dpr);
        let lit = false;
        if (lampOn) {
          const f = (my - surf) / (H - surf);
          lit = mx > lcx - 8 * dpr - f * W * 0.24 && mx < lcx + 8 * dpr + f * W * 0.46;
        }
        if (lit !== (pass === 1)) continue;
        const r = s * dpr * (lit ? 1.2 : 1);
        ctx.fillRect(mx, my, r, r);
      }
    }

    // Fondo con relieve: relleno por tipo, piel clara, piedras, ondas de arena y posidonia que ondula.
    this.bottom(prof, xA, xB, step, X, Y, H, dpr, syy);

    // Niebla de profundidad (lo hondo se oscurece; el calamar se pinta encima y destaca).
    ctx.fillStyle = this.fogG;
    ctx.fillRect(0, surf, W, H - surf);

    // Superficie vista desde abajo: línea brillante y franja de luz.
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(180,235,255,0.18)';
    ctx.lineWidth = 7 * dpr;
    ctx.beginPath();
    for (let x = 0; x <= W + 6 * dpr; x += 6 * dpr) {
      const y = surf + 4 * dpr + Math.sin(x * 0.02 / dpr + t * 2) * 2 * dpr;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    for (let x = 0; x <= W + 6 * dpr; x += 6 * dpr) {
      const y = surf + Math.sin(x * 0.02 / dpr + t * 2) * 2 * dpr;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Escala de profundidad discreta en el borde derecho.
    const ppm = syy;
    const dStep = this.viewD > 22 ? 10 : this.viewD > 10 ? 5 : 2;
    ctx.font = this.fontScale;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let d = dStep; d < this.viewD - 0.5 && d < DEPTH_LABELS.length; d += dStep) {
      const y = Y(d);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(W - 6 * dpr, y - 0.5 * dpr, 6 * dpr, Math.max(1, dpr));
      ctx.fillStyle = 'rgba(225,240,255,0.6)';
      ctx.fillText(DEPTH_LABELS[d], W - 9 * dpr, y);
    }
    ctx.textBaseline = 'alphabetic';

    this.hull(hx, surf + bob, dpr, night, L);
    return { W, H, dpr, surf, bob, ppm, sc, X, Y };
  }

  /** Mancha de luz redonda (degradado unidad escalado). */
  private blob(g: CanvasGradient, x: number, y: number, r: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(r, r);
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  private bottom(prof: Profile, xA: number, xB: number, step: number, X: (x: number) => number, Y: (y: number) => number, H: number, dpr: number, ppm: number) {
    const ctx = this.ctx;
    const t = this.t;
    // Relleno por tramos del mismo tipo.
    for (const type of BOTTOM_TYPES) {
      ctx.fillStyle = BOTTOM_BASE[type];
      ctx.beginPath();
      let run = false;
      let lastX = xA;
      for (let x = xA; x <= xB + step; x += step) {
        const px = X(x);
        const py = Y(prof.depth(x));
        lastX = px;
        if (prof.bottom(x) === type) {
          if (!run) {
            ctx.moveTo(px, H);
            run = true;
          }
          ctx.lineTo(px, py);
        } else if (run) {
          // Se alarga hasta aquí para no dejar rendijas entre tramos.
          ctx.lineTo(px + 1, py);
          ctx.lineTo(px + 1, H);
          ctx.closePath();
          run = false;
        }
      }
      if (run) {
        ctx.lineTo(lastX, H);
        ctx.closePath();
      }
      ctx.fill();
    }
    // Sombreado: lo de abajo más oscuro (textura de sedimento con puntitos estables).
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let i = Math.floor(xA / 0.3); i <= xB / 0.3; i++) {
      const x = i * 0.3;
      const h = hash1(i);
      const y = Y(prof.depth(x)) + (4 + h * 30) * dpr;
      if (y < H) ctx.fillRect(X(x + h * 0.3), y, 2 * dpr, 1.5 * dpr);
    }
    // Piel del fondo (la capa de arriba, más clara).
    ctx.lineWidth = 3 * dpr;
    ctx.lineJoin = 'round';
    for (const type of BOTTOM_TYPES) {
      ctx.strokeStyle = BOTTOM_SKIN[type];
      ctx.beginPath();
      let run = false;
      for (let x = xA; x <= xB; x += step) {
        if (prof.bottom(x) !== type) {
          run = false;
          continue;
        }
        const px = X(x);
        const py = Y(prof.depth(x)) + 1.5 * dpr;
        if (run) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
        ctx.lineTo(X(x + step), Y(prof.depth(x + step)) + 1.5 * dpr);
        run = true;
      }
      ctx.stroke();
    }
    // Arena: ondas y alguna concha.
    ctx.strokeStyle = 'rgba(110,80,40,0.45)';
    ctx.lineWidth = 1.2 * dpr;
    ctx.beginPath();
    for (let i = Math.floor(xA / 0.6); i <= xB / 0.6; i++) {
      const x = i * 0.6;
      if (prof.bottom(x) !== 'arena') continue;
      const px = X(x);
      const py = Y(prof.depth(x)) + (5 + hash1(i + 50) * 6) * dpr;
      ctx.moveTo(px - 5 * dpr, py);
      ctx.quadraticCurveTo(px, py - 2.5 * dpr, px + 5 * dpr, py);
    }
    ctx.stroke();
    ctx.fillStyle = '#f3e6cf';
    for (let i = Math.floor(xA / 1.7); i <= xB / 1.7; i++) {
      const x = i * 1.7 + hash1(i + 70) * 0.8;
      if (hash1(i + 90) > 0.45 || prof.bottom(x) !== 'arena') continue;
      ctx.beginPath();
      ctx.ellipse(X(x), Y(prof.depth(x)) + 1 * dpr, 2.6 * dpr, 1.6 * dpr, 0, Math.PI, TAU);
      ctx.fill();
    }
    // Piedras: bolos redondeados con luz por arriba, alguna con algas.
    for (let i = Math.floor(xA / 0.55); i <= xB / 0.55; i++) {
      const h = hash1(i + 200);
      if (h > 0.62) continue;
      const x = i * 0.55 + hash1(i + 300) * 0.3;
      if (prof.bottom(x) !== 'roca') continue;
      const r = Math.max(5 * dpr, Math.min(22 * dpr, (0.22 + 0.42 * hash1(i + 400)) * ppm));
      const px = X(x);
      const py = Y(prof.depth(x)) + r * 0.35;
      ctx.fillStyle = h < 0.3 ? '#6e675c' : '#615b52';
      ctx.beginPath();
      ctx.ellipse(px, py, r * 1.25, r * 0.85, 0, Math.PI, TAU);
      ctx.quadraticCurveTo(px + r * 1.25, py + r * 0.3, px, py + r * 0.3);
      ctx.quadraticCurveTo(px - r * 1.25, py + r * 0.3, px - r * 1.25, py);
      ctx.fill();
      ctx.strokeStyle = 'rgba(5,7,13,0.45)';
      ctx.lineWidth = 1.4 * dpr;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.ellipse(px - r * 0.3, py - r * 0.5, r * 0.6, r * 0.22, -0.15, 0, TAU);
      ctx.fill();
      if (h < 0.22) {
        ctx.strokeStyle = h < 0.11 ? '#b8573f' : '#5c9a3a';
        ctx.lineWidth = 1.6 * dpr;
        ctx.beginPath();
        for (let k = -1; k <= 1; k++) {
          const sw = Math.sin(t * 1.5 + i + k) * 2 * dpr;
          ctx.moveTo(px + k * r * 0.4, py - r * 0.8);
          ctx.quadraticCurveTo(px + k * r * 0.5 + sw * 0.5, py - r * 1.1, px + k * r * 0.55 + sw, py - r * 1.45);
        }
        ctx.stroke();
      }
    }
    // Posidonia: matas de cintas largas que ondulan con la corriente (contorno oscuro y tres verdes).
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 4; pass++) {
      ctx.strokeStyle = pass === 0 ? '#12301c' : WEED_COLS[pass - 1];
      ctx.lineWidth = (pass === 0 ? 4.4 : 2.6) * dpr;
      ctx.beginPath();
      for (let i = Math.floor(xA / 0.35); i <= xB / 0.35; i++) {
        const x = i * 0.35;
        if (prof.bottom(x) !== 'posidonia') continue;
        // Matas con claros: unas más altas, otras bajas, y algún hueco de arena.
        const clump = hash1(Math.floor(i / 4) + 500);
        if (clump < 0.18) continue;
        const by = Y(prof.depth(x)) + 2 * dpr;
        for (let k = 0; k < 3; k++) {
          if (pass && (i + k) % 3 !== pass - 1) continue;
          const h = hash1(i * 3 + k);
          const len = Math.max(10 * dpr, Math.min(50 * dpr, (0.25 + 0.5 * clump + 0.45 * h) * ppm));
          const bx = X(x + k * 0.11);
          const sw = Math.sin(t * 1.25 + x * 0.8 + k * 0.9) * len * 0.22 + len * 0.1;
          ctx.moveTo(bx, by);
          ctx.quadraticCurveTo(bx + sw * 0.25 + (k - 1) * 2 * dpr, by - len * 0.55, bx + sw, by - len);
        }
      }
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }

  /** Casco del barco (a la izquierda, cortado por el borde), como el resto del juego: contorno de tinta. */
  private hull(hx: number, hy: number, dpr: number, night: boolean, lamp: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(Math.sin(this.t * 1.1) * 0.015);
    // Reflejo/sombra del casco en el agua.
    ctx.fillStyle = 'rgba(0,10,25,0.25)';
    ctx.beginPath();
    ctx.ellipse(-50 * dpr, 16 * dpr, 95 * dpr, 7 * dpr, 0, 0, TAU);
    ctx.fill();
    // Cabina.
    ctx.beginPath();
    ctx.roundRect(-110 * dpr, -40 * dpr, 70 * dpr, 26 * dpr, 4 * dpr);
    ctx.fillStyle = night ? '#d9d2bf' : '#f1ead8';
    ctx.fill();
    ctx.lineWidth = 2 * dpr;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fillStyle = night ? '#ffd56a' : '#7fb2e0';
    for (const wx of [-102, -80, -58]) {
      ctx.beginPath();
      ctx.roundRect(wx * dpr, -34 * dpr, 14 * dpr, 10 * dpr, 2 * dpr);
      ctx.fill();
      ctx.lineWidth = 1.4 * dpr;
      ctx.stroke();
    }
    // Casco.
    ctx.beginPath();
    ctx.moveTo(-130 * dpr, -16 * dpr);
    ctx.lineTo(38 * dpr, -19 * dpr);
    ctx.quadraticCurveTo(30 * dpr, 8 * dpr, 4 * dpr, 13 * dpr);
    ctx.lineTo(-130 * dpr, 13 * dpr);
    ctx.closePath();
    ctx.fillStyle = '#f4f1ea';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#2b5d8a';
    ctx.fillRect(-140 * dpr, -9 * dpr, 190 * dpr, 4.5 * dpr);
    ctx.fillStyle = '#b8352a';
    ctx.fillRect(-140 * dpr, 4 * dpr, 190 * dpr, 12 * dpr);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(-140 * dpr, 7 * dpr, 190 * dpr, 8 * dpr);
    ctx.restore();
    ctx.lineWidth = 2.2 * dpr;
    ctx.strokeStyle = INK;
    ctx.stroke();
    // Regala de madera.
    ctx.beginPath();
    ctx.moveTo(-130 * dpr, -17 * dpr);
    ctx.lineTo(40 * dpr, -20 * dpr);
    ctx.lineWidth = 4 * dpr;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.lineWidth = 2 * dpr;
    ctx.strokeStyle = '#b07a3e';
    ctx.stroke();
    // Farol de la cabina (de noche, encendido).
    if (night) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.8;
      this.blob(this.glowWarm, -74 * dpr, -46 * dpr, 14 * dpr);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#fff6cf';
      ctx.beginPath();
      ctx.arc(-74 * dpr, -46 * dpr, 3.5 * dpr, 0, TAU);
      ctx.fill();
    }
    // El foco colgado por la borda (encendido).
    if (lamp > 0.01) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.moveTo(30 * dpr, -19 * dpr);
      ctx.lineTo(54 * dpr, -26 * dpr);
      ctx.lineTo(56 * dpr, -14 * dpr);
      ctx.stroke();
      ctx.fillStyle = '#39424c';
      ctx.beginPath();
      ctx.roundRect(50 * dpr, -16 * dpr, 12 * dpr, 7 * dpr, 2 * dpr);
      ctx.fill();
      ctx.stroke();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = lamp;
      this.blob(this.glowWarm, 56 * dpr, -7 * dpr, 22 * dpr);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#fffbe6';
      ctx.beginPath();
      ctx.ellipse(56 * dpr, -8.5 * dpr, 4.5 * dpr, 2 * dpr, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- piezas

  /**
   * Jibionera (egi): la nariz (donde se ata) en (x, y) y el cuerpo hacia atrás, en la dirección contraria a `ang`
   * (ang = hacia dónde mira la nariz). Cuerpo de tela de color con lomo oscuro, ojo, plomo bajo la cabeza y la
   * corona de púas al final. Devuelve nada; la corona queda a 1,05·len de la nariz.
   */
  private egi(x: number, y: number, ang: number, len: number, col: readonly [string, string], dpr: number, glow: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    const flip = Math.cos(ang) < 0;
    if (flip) {
      ctx.scale(-1, 1);
      ctx.rotate(Math.PI - ang);
    } else ctx.rotate(ang);
    ctx.scale(len, len);
    const u = 1 / len;
    if (glow > 0.01) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = glow;
      ctx.save();
      ctx.translate(-0.45, 0);
      ctx.scale(0.75, 0.75);
      ctx.fillStyle = this.glowWarm;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    // Plumas laterales.
    ctx.fillStyle = col[1];
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(-0.38, -0.08);
    ctx.lineTo(-0.66, -0.2);
    ctx.lineTo(-0.6, -0.05);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    // Plomo (quilla) bajo la cabeza.
    ctx.fillStyle = '#7b858e';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2 * dpr * u;
    ctx.beginPath();
    ctx.moveTo(-0.03, 0.05);
    ctx.lineTo(-0.3, 0.07);
    ctx.lineTo(-0.24, 0.17);
    ctx.lineTo(-0.08, 0.13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Cuerpo.
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-0.06, -0.12, -0.28, -0.125);
    ctx.lineTo(-0.82, -0.075);
    ctx.quadraticCurveTo(-0.93, 0, -0.82, 0.075);
    ctx.lineTo(-0.28, 0.125);
    ctx.quadraticCurveTo(-0.06, 0.12, 0, 0);
    ctx.closePath();
    ctx.fillStyle = col[0];
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = col[1];
    ctx.fillRect(-1, -0.2, 1.1, 0.16);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 0.025;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      ctx.moveTo(-0.3 - k * 0.13, -0.12);
      ctx.lineTo(-0.38 - k * 0.13, 0.12);
    }
    ctx.stroke();
    ctx.restore();
    ctx.lineWidth = 1.6 * dpr * u;
    ctx.strokeStyle = INK;
    ctx.stroke();
    // Ojo.
    ctx.fillStyle = '#ffd23a';
    ctx.beginPath();
    ctx.arc(-0.14, -0.035, 0.06, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#0b0b10';
    ctx.beginPath();
    ctx.arc(-0.14, -0.035, 0.036, 0, TAU);
    ctx.fill();
    // Corona de púas.
    ctx.fillStyle = '#c9d2d9';
    ctx.fillRect(-0.95, -0.05, 0.06, 0.1);
    ctx.strokeStyle = '#e8eef2';
    ctx.lineWidth = Math.max(0.018, 0.9 * dpr * u);
    ctx.beginPath();
    for (let k = -3; k <= 3; k++) {
      ctx.moveTo(-0.93, k * 0.016);
      ctx.quadraticCurveTo(-1.02, k * 0.05, -1.06, k * 0.05 + 0.03 * Math.sign(k || 1));
    }
    ctx.stroke();
    ctx.restore();
  }

  /** Plomo (gota con brillo) en (x, y). */
  private sinker(x: number, y: number, dpr: number) {
    const ctx = this.ctx;
    ctx.fillStyle = '#7d8790';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath();
    ctx.moveTo(x, y - 6 * dpr);
    ctx.quadraticCurveTo(x + 5 * dpr, y + 1 * dpr, x, y + 6 * dpr);
    ctx.quadraticCurveTo(x - 5 * dpr, y + 1 * dpr, x, y - 6 * dpr);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath();
    ctx.ellipse(x - 1.4 * dpr, y, 1.1 * dpr, 2.2 * dpr, 0, 0, TAU);
    ctx.fill();
  }

  /**
   * Calamar visto de lado. (qx, qy) = centro; `ang` = hacia dónde apuntan los brazos; `len` en px.
   * mode: 0 nadando, 1 atacando (tentáculos lanzados), 2 clavado (brazos agarrados).
   * pal: 0 calamar, 1 pota, 2 chipirón. fin: 0 rombo largo (calamar), 1 cola larga y fina (chipirón),
   * 2 flecha corta y ancha en la punta (potas).
   */
  private squid(qx: number, qy: number, len: number, ang: number, excite: number, alpha: number, mode: 0 | 1 | 2, ph: number, dpr: number, pal = 0, fin: 0 | 1 | 2 = 0) {
    const ctx = this.ctx;
    const t = this.t;
    const lv = exciteLevel(excite);
    const P = this.sqPal[pal];
    ctx.save();
    ctx.translate(qx, qy);
    if (Math.cos(ang) < 0) {
      ctx.scale(-1, 1);
      ctx.rotate(Math.PI - ang);
    } else ctx.rotate(ang);
    ctx.scale(len, len);
    const u = 1 / len;
    // Brillo al excitarse / atacar.
    if (excite > 0.55 || mode === 1) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * Math.min(1, (excite - 0.4) * 1.6 + (mode === 1 ? 0.5 : 0)) * (0.75 + 0.25 * Math.sin(t * 9 + ph));
      ctx.save();
      ctx.scale(0.75, 0.42);
      ctx.fillStyle = this.glowRed;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = alpha;
    // Brazos y tentáculos (por detrás de la cabeza).
    ctx.strokeStyle = P.arms[lv];
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.026, 1.4 * dpr * u);
    ctx.beginPath();
    const wv = mode === 2 ? 0.02 : 0.035;
    for (let k = 0; k < 4; k++) {
      const s = (k - 1.5) * 0.018;
      const w = Math.sin(t * 6 + k * 1.3 + ph) * wv;
      ctx.moveTo(0.2, s);
      ctx.quadraticCurveTo(0.31, s * 1.6 + w * 0.5, 0.42 - Math.abs(s), s * 2.4 + w);
    }
    ctx.stroke();
    ctx.lineWidth = Math.max(0.016, 1 * dpr * u);
    ctx.beginPath();
    const reach = mode === 1 ? 0.72 : mode === 2 ? 0.46 : 0.54;
    for (let k = -1; k <= 1; k += 2) {
      const w = mode === 1 ? 0 : Math.sin(t * 4 + k + ph) * 0.03;
      ctx.moveTo(0.2, k * 0.01);
      ctx.quadraticCurveTo(0.38, k * 0.03 + w, reach, k * (mode === 1 ? 0.06 : 0.025) + w);
    }
    ctx.stroke();
    ctx.fillStyle = P.arms[lv];
    for (let k = -1; k <= 1; k += 2) {
      const w = mode === 1 ? 0 : Math.sin(t * 4 + k + ph) * 0.03;
      ctx.beginPath();
      ctx.ellipse(reach, k * (mode === 1 ? 0.06 : 0.025) + w, 0.035, 0.016, 0, 0, TAU);
      ctx.fill();
    }
    // Aletas en la cola, aleteando: rombo largo (calamar), cola fina (chipirón) o flecha corta (potas).
    const fl = 1 + 0.22 * Math.sin(t * (fin === 2 ? 9 : 7) + ph);
    const tail = fin === 1 ? -0.62 : -0.5;
    ctx.fillStyle = P.g[lv];
    ctx.strokeStyle = 'rgba(30,8,16,0.55)';
    ctx.lineWidth = Math.max(0.016, 1 * dpr * u);
    ctx.beginPath();
    if (fin === 2) {
      ctx.moveTo(-0.53, 0);
      ctx.lineTo(-0.42, -0.2 * fl);
      ctx.lineTo(-0.33, 0);
      ctx.lineTo(-0.42, 0.2 * fl);
    } else if (fin === 1) {
      ctx.moveTo(-0.64, 0);
      ctx.lineTo(-0.5, -0.1 * fl);
      ctx.lineTo(-0.3, 0);
      ctx.lineTo(-0.5, 0.1 * fl);
    } else {
      ctx.moveTo(-0.52, 0);
      ctx.lineTo(-0.36, -0.16 * fl);
      ctx.lineTo(-0.2, 0);
      ctx.lineTo(-0.36, 0.16 * fl);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Manto (respira al nadar); el de las potas, más grueso y musculoso.
    const p = (1 + 0.07 * Math.sin(t * 5 + ph)) * (fin === 2 ? 1.12 : 1);
    ctx.beginPath();
    ctx.moveTo(tail, 0);
    ctx.bezierCurveTo(tail + 0.08, -0.1 * p, -0.14, -0.118 * p, 0.1, -0.095 * p);
    ctx.quadraticCurveTo(0.135, 0, 0.1, 0.095 * p);
    ctx.bezierCurveTo(-0.14, 0.118 * p, tail + 0.08, 0.1 * p, tail, 0);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = Math.max(0.02, 1.3 * dpr * u);
    ctx.stroke();
    // Cromatóforos: con la excitación parpadean.
    ctx.fillStyle = P.spot[lv];
    const fk = excite > 0.5 ? 0.6 + 0.4 * Math.sin(t * 14 + ph) : 0.7;
    ctx.globalAlpha = alpha * fk;
    ctx.beginPath();
    for (let i = 0; i < SPOTS.length; i++) {
      const s = SPOTS[i];
      ctx.moveTo(s[0] + s[2], s[1] * p);
      ctx.arc(s[0], s[1] * p, s[2], 0, TAU);
    }
    ctx.fill();
    ctx.globalAlpha = alpha;
    // Brillo del lomo.
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = Math.max(0.014, 0.9 * dpr * u);
    ctx.beginPath();
    ctx.moveTo(-0.36, -0.06 * p);
    ctx.quadraticCurveTo(-0.12, -0.09 * p, 0.05, -0.07 * p);
    ctx.stroke();
    // Cabeza y ojo.
    ctx.fillStyle = P.g[lv];
    ctx.beginPath();
    ctx.ellipse(0.155, 0, 0.07, 0.072, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,8,16,0.55)';
    ctx.lineWidth = Math.max(0.016, 1 * dpr * u);
    ctx.stroke();
    ctx.fillStyle = '#eaf6ff';
    ctx.beginPath();
    ctx.arc(0.165, -0.01, 0.045, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#0a1220';
    ctx.beginPath();
    ctx.arc(0.175, -0.008, 0.028, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0.166, -0.02, 0.011, 0, TAU);
    ctx.fill();
    ctx.lineCap = 'butt';
    ctx.restore();
  }

  /**
   * Calamar clavado: SIEMPRE por los brazos. Cuelga de la corona de la jibionera (jx, jy) con los brazos
   * agarrados y el manto colgando hacia abajo (con un poco de vaivén).
   */
  private hookedSquid(jx: number, jy: number, weightG: number, excite: number, dpr: number, lean = 0, ph = 0, scale = 1, sp: SpeciesId = 'loligo') {
    const len = creatureLen(sp, weightG) * dpr * scale;
    const ang = -Math.PI / 2 + lean + Math.sin(this.t * 2.3 + weightG) * 0.14;
    if (sp === 'octopus' || sp === 'eledoneCirrhosa' || sp === 'eledoneMoschata') {
      // El pulpo cuelga abrazado a la jibionera: brazos hacia arriba y el manto colgando.
      this.octopus(sp === 'octopus' ? 0 : sp === 'eledoneCirrhosa' ? 1 : 2, jx + Math.sin(lean) * len * 0.3, jy + len * 0.42, len, 1, 0, excite, 1, 2, ph, dpr);
      return;
    }
    const off = sp === 'sepia' ? 0.5 : sp === 'sepiola' ? 0.36 : 0.44;
    this.creature(sp, jx - Math.cos(ang) * len * off, jy - Math.sin(ang) * len * off, len, ang, excite, 1, 2, ph, dpr);
  }

  /** Dibuja cualquier especie en (x, y). ang = hacia dónde mira (los pulpos solo usan el lado). */
  private creature(sp: SpeciesId, x: number, y: number, len: number, ang: number, excite: number, alpha: number, mode: 0 | 1 | 2, ph: number, dpr: number) {
    switch (sp) {
      case 'sepia':
        return this.sepia(x, y, len, ang, excite, alpha, mode, ph, dpr);
      case 'sepiola':
        return this.sepiola(x, y, len, ang, excite, alpha, mode, ph, dpr);
      case 'octopus':
      case 'eledoneCirrhosa':
      case 'eledoneMoschata':
        return this.octopus(sp === 'octopus' ? 0 : sp === 'eledoneCirrhosa' ? 1 : 2, x, y, len, Math.cos(ang) >= 0 ? 1 : -1, ang, excite, alpha, mode, ph, dpr);
      case 'todarodes':
      case 'illex':
        return this.squid(x, y, len, ang, excite, alpha, mode, ph, dpr, 1, 2);
      case 'alloteuthis':
        return this.squid(x, y, len, ang, excite, alpha, mode, ph, dpr, 2, 1);
      default:
        return this.squid(x, y, len, ang, excite, alpha, mode, ph, dpr);
    }
  }

  /** Brillo rojo al excitarse o atacar (en espacio unidad, ya transformado). */
  private exciteGlow(excite: number, alpha: number, mode: number, ph: number, sx: number, sy: number) {
    if (excite <= 0.55 && mode !== 1) return;
    const ctx = this.ctx;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * Math.min(1, (excite - 0.4) * 1.6 + (mode === 1 ? 0.5 : 0)) * (0.75 + 0.25 * Math.sin(this.t * 9 + ph));
    ctx.save();
    ctx.scale(sx, sy);
    ctx.fillStyle = this.glowRed;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
  }

  /**
   * Sepia de perfil: cuerpo ancho y ovalado, la aleta ondulante por todo el borde, cebra en el lomo, ojo en «W»
   * y ocho brazos cortos (los tentáculos solo salen disparados al atacar). Excitada se oscurece y le pasan nubes.
   */
  private sepia(qx: number, qy: number, len: number, ang: number, excite: number, alpha: number, mode: 0 | 1 | 2, ph: number, dpr: number) {
    const ctx = this.ctx;
    const t = this.t;
    const lv = exciteLevel(excite);
    const P = this.sePal;
    ctx.save();
    ctx.translate(qx, qy);
    if (Math.cos(ang) < 0) {
      ctx.scale(-1, 1);
      ctx.rotate(Math.PI - ang);
    } else ctx.rotate(ang);
    ctx.scale(len, len);
    const u = 1 / len;
    this.exciteGlow(excite, alpha, mode, ph, 0.7, 0.45);
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    // Tentáculos (solo al atacar: salen disparados) y brazos.
    if (mode === 1) {
      ctx.strokeStyle = P.arms[lv];
      ctx.lineWidth = Math.max(0.016, 1 * dpr * u);
      ctx.beginPath();
      ctx.moveTo(0.36, 0.01);
      ctx.quadraticCurveTo(0.6, 0.04, 0.82, 0.03);
      ctx.moveTo(0.36, 0.03);
      ctx.quadraticCurveTo(0.6, 0.08, 0.82, 0.08);
      ctx.stroke();
      ctx.fillStyle = P.arms[lv];
      ctx.beginPath();
      ctx.ellipse(0.84, 0.055, 0.045, 0.03, 0, 0, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = P.arms[lv];
    ctx.lineWidth = Math.max(0.03, 1.6 * dpr * u);
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const s = (k - 1.5) * 0.022;
      const w = Math.sin(t * 4 + k * 1.4 + ph) * (mode === 2 ? 0.012 : 0.02);
      ctx.moveTo(0.33, 0.02 + s * 0.6);
      ctx.quadraticCurveTo(0.42, 0.02 + s * 1.2 + w * 0.5, 0.5 - Math.abs(s) * 1.5, 0.025 + s * 1.8 + w);
    }
    ctx.stroke();
    // Aleta: una cinta fina por todo el borde del cuerpo que ondula (la onda viaja hacia la cola).
    const cx = -0.08;
    const rx = 0.36;
    const ry = 0.15;
    const br = 1 + 0.04 * Math.sin(t * 3 + ph);
    ctx.fillStyle = this.seFringe[lv];
    ctx.globalAlpha = alpha * 0.75;
    ctx.beginPath();
    const N = 26;
    for (let i = 0; i <= N; i++) {
      const th = -2.5 + (5 * i) / N;
      const off = 0.034 + 0.016 * Math.sin(th * 7 - t * 10 + ph);
      const x = cx - Math.cos(th) * (rx + off);
      const y = Math.sin(th) * (ry * br + off);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    for (let i = N; i >= 0; i--) {
      const th = -2.5 + (5 * i) / N;
      ctx.lineTo(cx - Math.cos(th) * rx * 0.97, Math.sin(th) * ry * br * 0.9);
    }
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = alpha;
    // Cuerpo.
    ctx.fillStyle = P.g[lv];
    ctx.strokeStyle = 'rgba(30,16,8,0.6)';
    ctx.lineWidth = Math.max(0.02, 1.3 * dpr * u);
    ctx.beginPath();
    ctx.ellipse(cx, 0, rx, ry * br, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    // Cebra del lomo y nubes que pasan al excitarse (recortado al cuerpo).
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = P.spot[lv];
    ctx.lineWidth = 0.028;
    ctx.globalAlpha = alpha * (0.35 + 0.5 * excite);
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const x = -0.4 + k * 0.075;
      ctx.moveTo(x, -0.17);
      ctx.quadraticCurveTo(x + 0.03, -0.09, x - 0.005, -0.02);
    }
    ctx.stroke();
    if (excite > 0.45) {
      const cxp = -0.5 + ((t * 0.9 + ph * 0.3) % 1) * 0.9;
      ctx.globalAlpha = alpha * (excite - 0.4) * 0.9;
      ctx.fillStyle = P.spot[lv];
      ctx.beginPath();
      ctx.ellipse(cxp, -0.02, 0.07, 0.2, 0.25, 0, TAU);
      ctx.fill();
    }
    // Lunares claros y brillo.
    ctx.globalAlpha = alpha * 0.55;
    ctx.fillStyle = '#fff4dc';
    ctx.beginPath();
    ctx.arc(-0.3, -0.05, 0.014, 0, TAU);
    ctx.moveTo(-0.1, -0.06);
    ctx.arc(-0.12, -0.06, 0.012, 0, TAU);
    ctx.moveTo(0.08, -0.05);
    ctx.arc(0.06, -0.05, 0.012, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = alpha;
    // Cabeza y ojo con la pupila en «W».
    ctx.fillStyle = P.g[lv];
    ctx.beginPath();
    ctx.ellipse(0.29, 0.015, 0.085, 0.08, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f4efdf';
    ctx.beginPath();
    ctx.arc(0.29, -0.005, 0.045, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#0a0a10';
    ctx.lineWidth = Math.max(0.014, 1.1 * dpr * u);
    ctx.beginPath();
    ctx.moveTo(0.262, -0.012);
    ctx.lineTo(0.276, 0.006);
    ctx.lineTo(0.29, -0.006);
    ctx.lineTo(0.304, 0.006);
    ctx.lineTo(0.318, -0.012);
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.restore();
  }

  /**
   * Pulpo de perfil, sobre el fondo: manto redondo hacia atrás, ojos arriba y ocho brazos que ondulan y se
   * enroscan en la punta. Cambia de color (camuflaje en calma, rojo intenso excitado). kind: 0 común,
   * 1 blanco (punteado fino y «cuerno» sobre el ojo), 2 almizclado (gris con manchas negras).
   * mode 1: lanza los brazos hacia `ang`; mode 2: colgado del aparejo (brazos hacia arriba).
   */
  private octopus(kind: 0 | 1 | 2, qx: number, qy: number, len: number, face: number, ang: number, excite: number, alpha: number, mode: 0 | 1 | 2, ph: number, dpr: number) {
    const ctx = this.ctx;
    const t = this.t;
    // En calma va cambiando de tono poco a poco (camuflaje); excitado, rojo.
    const lv = exciteLevel(Math.min(1, excite + (excite < 0.5 ? 0.12 * (1 + Math.sin(t * 0.8 + ph)) : 0)));
    const P = this.ocPal[kind];
    ctx.save();
    ctx.translate(qx, qy);
    ctx.scale(len * face, len);
    const u = 1 / len;
    this.exciteGlow(excite, alpha, mode, ph, 0.55, 0.45);
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.strokeStyle = P.arms[lv];
    const hang = mode === 2;
    // Ángulo local hacia el objetivo (ya con el espejo aplicado).
    const ra = face > 0 ? ang : Math.PI - ang;
    // Brazos: curvas en «S» gruesas en la base y finas en la punta (tres trazos de la misma curva, cada uno
    // más corto y más grueso), con la punta enroscada. Primero los del lado de atrás, más oscuros.
    for (let side = 0; side < 2; side++) {
      for (let pass = 0; pass < 3; pass++) {
        const tk = pass === 0 ? 1 : pass === 1 ? 0.62 : 0.32;
        ctx.lineWidth = pass === 0 ? Math.max(0.03, 1.4 * dpr * u) : pass === 1 ? Math.max(0.055, 2.6 * dpr * u) : Math.max(0.085, 3.8 * dpr * u);
        ctx.strokeStyle = P.arms[side === 0 ? Math.min(8, lv + 3) : lv];
        ctx.globalAlpha = alpha * (side === 0 ? 0.85 : 1);
        ctx.beginPath();
        for (let i = side; i < 8; i += 2) {
          const s = i < 4 ? 1 : -1;
          const k = i & 3;
          const w = Math.sin(t * (hang ? 3.4 : 2.2) + i * 1.3 + ph);
          let x0: number;
          let y0: number;
          let c1x: number;
          let c1y: number;
          let c2x: number;
          let c2y: number;
          let ex: number;
          let ey: number;
          let curl = true;
          if (hang) {
            // Cinco abrazan la jibionera (arriba) y tres se retuercen sueltos.
            const free = i === 3 || i === 6 || i === 7;
            x0 = s * 0.03 * (k + 1) * 0.6;
            y0 = -0.02;
            if (free) {
              c1x = s * 0.12;
              c1y = 0.02;
              c2x = s * (0.26 + 0.04 * w);
              c2y = -0.04 + 0.08 * w;
              ex = s * (0.3 + 0.05 * w);
              ey = 0.1 + 0.1 * w;
            } else {
              c1x = s * (0.1 + 0.03 * k) + 0.03 * w;
              c1y = -0.14;
              c2x = s * (0.02 + 0.02 * k) - 0.03 * w;
              c2y = -0.3;
              ex = s * 0.015 * k;
              ey = -0.44 + 0.015 * w;
              curl = false;
            }
          } else {
            x0 = s * 0.025 * k;
            y0 = 0.04;
            c1x = s * (0.03 + 0.04 * k);
            c1y = 0.22;
            c2x = s * (0.14 + 0.08 * k) + w * 0.03;
            c2y = 0.14 + 0.03 * w;
            ex = s * (0.24 + 0.1 * k) + w * 0.035;
            ey = 0.18 - 0.012 * k;
            if (mode === 1 && s > 0 && k < 2) {
              // Al atacar, dos brazos se lanzan a por la jibionera.
              const rr = 0.58 - 0.08 * k;
              ex = Math.cos(ra) * rr;
              ey = Math.sin(ra) * rr;
              c1x = ex * 0.25;
              c1y = ey * 0.25 + 0.1;
              c2x = ex * 0.7;
              c2y = ey * 0.7 + 0.05;
            }
          }
          ctx.moveTo(x0, y0);
          if (tk >= 1) {
            ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
            if (curl) ctx.quadraticCurveTo(ex + s * 0.06, ey - 0.005, ex + s * 0.045, ey - 0.055);
          } else {
            // Tramo inicial de la curva (de Casteljau a tk).
            const ax = x0 + (c1x - x0) * tk;
            const ay = y0 + (c1y - y0) * tk;
            const bx = c1x + (c2x - c1x) * tk;
            const by = c1y + (c2y - c1y) * tk;
            const cx2 = c2x + (ex - c2x) * tk;
            const cy2 = c2y + (ey - c2y) * tk;
            const dx = ax + (bx - ax) * tk;
            const dy = ay + (by - ay) * tk;
            const fx = bx + (cx2 - bx) * tk;
            const fy = by + (cy2 - by) * tk;
            ctx.bezierCurveTo(ax, ay, dx, dy, dx + (fx - dx) * tk, dy + (fy - dy) * tk);
          }
        }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = alpha;
    // Ventosas: puntitos claros bajo los brazos de delante.
    if (!hang) {
      ctx.fillStyle = 'rgba(255,240,228,0.8)';
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const x = 0.07 + i * 0.055;
        const y = 0.2 - i * 0.004;
        ctx.moveTo(x + 0.011, y);
        ctx.arc(x, y, 0.011, 0, TAU);
        ctx.moveTo(-x + 0.011, y);
        ctx.arc(-x, y, 0.011, 0, TAU);
      }
      ctx.fill();
    }
    // Manto grande y blando (hacia atrás y arriba), cuello y cabeza con los ojos: una sola silueta
    // (trazo y luego relleno, sin líneas por dentro).
    const br = 1 + 0.05 * Math.sin(t * 2.2 + ph);
    const mx = hang ? 0 : -0.16;
    const my = hang ? 0.22 : -0.19;
    const mrx = (hang ? 0.14 : 0.21) * br;
    const mry = (hang ? 0.2 : 0.15) * br;
    const mrot = hang ? Math.sin(t * 1.8 + ph) * 0.15 : -0.6;
    ctx.beginPath();
    ctx.ellipse(mx, my, mrx, mry, mrot, 0, TAU);
    ctx.moveTo(0.12, 0);
    ctx.ellipse(0.02, 0, 0.1, 0.08, 0, 0, TAU);
    ctx.moveTo(hang ? 0.1 : 0.06, hang ? 0.08 : -0.08);
    ctx.ellipse(hang ? 0 : -0.04, hang ? 0.08 : -0.08, 0.1, 0.08, 0, 0, TAU);
    ctx.strokeStyle = 'rgba(30,8,16,0.6)';
    ctx.lineWidth = Math.max(0.04, 2.6 * dpr * u);
    ctx.stroke();
    ctx.fillStyle = P.g[lv];
    ctx.fill();
    // Manchas (según la especie).
    const SP = OC_SPOTS[kind];
    ctx.fillStyle = P.spot[lv];
    ctx.globalAlpha = alpha * (kind === 2 ? 0.85 : 0.6);
    ctx.beginPath();
    for (let i = 0; i < SP.length; i++) {
      const s = SP[i];
      const sx = hang ? s[0] * 0.6 + 0.04 : s[0];
      const sy = hang ? -s[1] * 0.9 + 0.02 : s[1];
      ctx.moveTo(sx + s[2], sy);
      ctx.arc(sx, sy, s[2], 0, TAU);
    }
    ctx.fill();
    ctx.globalAlpha = alpha;
    // Brillo del manto.
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = Math.max(0.014, 0.9 * dpr * u);
    ctx.beginPath();
    if (hang) ctx.ellipse(mx - 0.04, my, mrx * 0.6, mry * 0.7, 0, Math.PI * 1.1, Math.PI * 1.5);
    else ctx.ellipse(mx, my, mrx * 0.75, mry * 0.7, mrot, Math.PI * 1.05, Math.PI * 1.55);
    ctx.stroke();
    // Ojo con pupila de barra (y el «cuerno» del pulpo blanco).
    const ex0 = 0.07;
    const ey0 = -0.065;
    if (kind === 1) {
      ctx.fillStyle = P.g[lv];
      ctx.beginPath();
      ctx.moveTo(ex0 - 0.025, ey0 - 0.02);
      ctx.lineTo(ex0 + 0.005, ey0 - 0.075);
      ctx.lineTo(ex0 + 0.03, ey0 - 0.02);
      ctx.fill();
    }
    ctx.fillStyle = '#f6f0dc';
    ctx.beginPath();
    ctx.ellipse(ex0, ey0, 0.046, 0.038, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,8,16,0.6)';
    ctx.lineWidth = Math.max(0.012, 0.9 * dpr * u);
    ctx.stroke();
    ctx.fillStyle = '#0a0a10';
    ctx.fillRect(ex0 - 0.032, ey0 - 0.009, 0.064, 0.018);
    // Sifón.
    if (!hang) {
      ctx.fillStyle = P.g[lv];
      ctx.beginPath();
      ctx.ellipse(-0.08, 0.05, 0.035, 0.018, 0.5, 0, TAU);
      ctx.fill();
    }
    ctx.lineCap = 'butt';
    ctx.restore();
  }

  /** Sepiola (canana): diminuta y redondita, con dos aletas como orejas y un ojo enorme. */
  private sepiola(qx: number, qy: number, len: number, ang: number, excite: number, alpha: number, mode: 0 | 1 | 2, ph: number, dpr: number) {
    const ctx = this.ctx;
    const t = this.t;
    const lv = exciteLevel(excite);
    const P = this.soPal;
    ctx.save();
    ctx.translate(qx, qy);
    if (Math.cos(ang) < 0) {
      ctx.scale(-1, 1);
      ctx.rotate(Math.PI - ang);
    } else ctx.rotate(ang);
    ctx.scale(len, len);
    const u = 1 / len;
    this.exciteGlow(excite, alpha, mode, ph, 0.7, 0.6);
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.strokeStyle = P.arms[lv];
    ctx.lineWidth = Math.max(0.05, 1.3 * dpr * u);
    ctx.beginPath();
    for (let k = -1; k <= 1; k++) {
      const w = Math.sin(t * 5 + k + ph) * 0.03;
      ctx.moveTo(0.2, k * 0.04);
      ctx.quadraticCurveTo(0.32, k * 0.06 + w, mode === 1 ? 0.6 : 0.42, k * 0.08 + w);
    }
    ctx.stroke();
    // Aletas redondas que baten (orejitas).
    const fl = 0.75 + 0.25 * Math.sin(t * 11 + ph);
    ctx.fillStyle = P.g[lv];
    ctx.strokeStyle = 'rgba(30,8,16,0.5)';
    ctx.lineWidth = Math.max(0.03, 1 * dpr * u);
    ctx.beginPath();
    ctx.ellipse(-0.08, -0.2 * fl, 0.11, 0.08 * fl, 0, 0, TAU);
    ctx.moveTo(0.03, 0.2 * fl);
    ctx.ellipse(-0.08, 0.2 * fl, 0.11, 0.08 * fl, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-0.06, 0, 0.24, 0.19, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = P.spot[lv];
    ctx.globalAlpha = alpha * 0.7;
    ctx.beginPath();
    ctx.arc(-0.14, -0.06, 0.03, 0, TAU);
    ctx.moveTo(0.0, -0.1);
    ctx.arc(-0.03, -0.1, 0.025, 0, TAU);
    ctx.moveTo(-0.17, 0.06);
    ctx.arc(-0.2, 0.06, 0.025, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#eaf6ff';
    ctx.beginPath();
    ctx.arc(0.12, -0.02, 0.09, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#0a1220';
    ctx.beginPath();
    ctx.arc(0.135, -0.015, 0.058, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0.115, -0.04, 0.022, 0, TAU);
    ctx.fill();
    ctx.lineCap = 'butt';
    ctx.restore();
  }

  // ---------------------------------------------------------------- tesoros y basura del fondo

  /**
   * Una pieza del fondo en espacio unidad (1 = su ancho), apoyada en (0, 0) y hacia arriba (y negativa).
   * Contorno de tinta como el resto de la escena.
   */
  private lootShape(trash: TrashId | undefined, relic: RelicId | undefined, lw: number) {
    const ctx = this.ctx;
    const t = this.t;
    ctx.lineWidth = lw;
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';
    const fs = (fill: string) => {
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.stroke();
    };
    const id = relic ?? trash;
    switch (id) {
      case 'bota':
        ctx.beginPath();
        ctx.moveTo(-0.24, -0.78);
        ctx.lineTo(0.06, -0.78);
        ctx.lineTo(0.06, -0.3);
        ctx.quadraticCurveTo(0.08, -0.2, 0.3, -0.17);
        ctx.quadraticCurveTo(0.46, -0.14, 0.46, -0.04);
        ctx.lineTo(0.46, 0);
        ctx.lineTo(-0.24, 0);
        ctx.closePath();
        fs('#3f8452');
        ctx.fillStyle = '#1d2b20';
        ctx.fillRect(-0.25, -0.07, 0.72, 0.07);
        ctx.fillStyle = '#7cc08a';
        ctx.fillRect(-0.2, -0.72, 0.22, 0.05);
        ctx.fillRect(-0.2, -0.6, 0.05, 0.5);
        return;
      case 'lata':
        ctx.beginPath();
        ctx.roundRect(-0.45, -0.42, 0.9, 0.42, 0.06);
        fs('#c8402f');
        ctx.fillStyle = '#d8dde0';
        ctx.fillRect(-0.45, -0.42, 0.08, 0.42);
        ctx.fillRect(0.37, -0.42, 0.08, 0.42);
        ctx.fillStyle = '#f3e3c8';
        ctx.fillRect(-0.28, -0.28, 0.5, 0.08);
        return;
      case 'botella':
        ctx.beginPath();
        ctx.roundRect(-0.45, -0.3, 0.62, 0.3, 0.1);
        ctx.roundRect(0.15, -0.23, 0.22, 0.16, 0.04);
        ctx.globalAlpha = 0.85;
        fs('#bfe3ec');
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.roundRect(0.36, -0.25, 0.09, 0.2, 0.02);
        fs('#2f7de1');
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillRect(-0.38, -0.26, 0.4, 0.04);
        return;
      case 'bolsa': {
        const w = Math.sin(t * 1.4) * 0.05;
        ctx.beginPath();
        ctx.moveTo(-0.42, 0);
        ctx.bezierCurveTo(-0.5, -0.3, -0.3 + w, -0.6, -0.18 + w, -0.66);
        ctx.quadraticCurveTo(-0.22 + w, -0.8, -0.1 + w, -0.8);
        ctx.quadraticCurveTo(0 + w, -0.78, -0.04 + w, -0.62);
        ctx.quadraticCurveTo(0.08 + w, -0.6, 0.14 + w, -0.66);
        ctx.quadraticCurveTo(0.2 + w, -0.82, 0.3 + w, -0.76);
        ctx.bezierCurveTo(0.4 + w, -0.6, 0.5, -0.3, 0.42, 0);
        ctx.closePath();
        ctx.globalAlpha = 0.85;
        fs('#eef2f4');
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(120,150,170,0.7)';
        ctx.beginPath();
        ctx.moveTo(-0.25, -0.3);
        ctx.quadraticCurveTo(0, -0.22, 0.25, -0.32);
        ctx.stroke();
        return;
      }
      case 'neumatico':
        ctx.beginPath();
        ctx.arc(0, -0.4, 0.42, 0, TAU);
        fs('#2a2a2e');
        ctx.beginPath();
        ctx.arc(0, -0.4, 0.19, 0, TAU);
        fs('#123147');
        ctx.strokeStyle = '#45454b';
        ctx.setLineDash([0.06, 0.06]);
        ctx.beginPath();
        ctx.arc(0, -0.4, 0.31, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        return;
      case 'cofre':
        ctx.beginPath();
        ctx.moveTo(-0.5, -0.4);
        ctx.lineTo(-0.5, -0.5);
        ctx.quadraticCurveTo(0, -0.86, 0.5, -0.5);
        ctx.lineTo(0.5, -0.4);
        ctx.closePath();
        fs('#6b3f1c');
        ctx.beginPath();
        ctx.roundRect(-0.5, -0.42, 1, 0.42, 0.04);
        fs('#7a4a22');
        ctx.strokeStyle = '#4e2c12';
        ctx.lineWidth = lw * 0.8;
        ctx.beginPath();
        ctx.moveTo(-0.5, -0.28);
        ctx.lineTo(0.5, -0.28);
        ctx.moveTo(-0.5, -0.14);
        ctx.lineTo(0.5, -0.14);
        ctx.stroke();
        ctx.fillStyle = '#3a3a40';
        ctx.fillRect(-0.42, -0.72, 0.08, 0.72);
        ctx.fillRect(0.34, -0.72, 0.08, 0.72);
        ctx.fillStyle = '#ffcf4a';
        ctx.strokeStyle = INK;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.roundRect(-0.08, -0.5, 0.16, 0.18, 0.03);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#3a2508';
        ctx.fillRect(-0.015, -0.44, 0.03, 0.07);
        return;
      case 'anfora':
        // De pie (base en punta en el origen); se tumba al dibujarla en el fondo.
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(-0.34, -0.22, -0.3, -0.52);
        ctx.quadraticCurveTo(-0.26, -0.72, -0.09, -0.76);
        ctx.lineTo(-0.065, -0.92);
        ctx.lineTo(-0.1, -0.96);
        ctx.lineTo(0.1, -0.96);
        ctx.lineTo(0.065, -0.92);
        ctx.lineTo(0.09, -0.76);
        ctx.quadraticCurveTo(0.26, -0.72, 0.3, -0.52);
        ctx.quadraticCurveTo(0.34, -0.22, 0, 0);
        ctx.closePath();
        fs('#c0703f');
        ctx.strokeStyle = INK;
        ctx.lineWidth = lw * 2.6;
        ctx.beginPath();
        ctx.moveTo(-0.07, -0.88);
        ctx.quadraticCurveTo(-0.26, -0.9, -0.2, -0.7);
        ctx.moveTo(0.07, -0.88);
        ctx.quadraticCurveTo(0.26, -0.9, 0.2, -0.7);
        ctx.stroke();
        ctx.strokeStyle = '#a35a2e';
        ctx.lineWidth = lw * 1.2;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,200,150,0.6)';
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(-0.18, -0.62);
        ctx.quadraticCurveTo(-0.22, -0.4, -0.12, -0.2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(90,40,15,0.5)';
        ctx.beginPath();
        ctx.moveTo(-0.27, -0.56);
        ctx.quadraticCurveTo(0, -0.6, 0.27, -0.56);
        ctx.stroke();
        ctx.fillStyle = '#e8e0cc';
        ctx.beginPath();
        ctx.arc(0.12, -0.32, 0.04, 0, TAU);
        ctx.moveTo(0.21, -0.42);
        ctx.arc(0.18, -0.42, 0.03, 0, TAU);
        ctx.fill();
        return;
      case 'ancla':
        ctx.lineCap = 'round';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 0.1 + lw;
        ctx.beginPath();
        ctx.moveTo(-0.4, -0.1);
        ctx.lineTo(0.32, -0.1);
        ctx.moveTo(-0.3, -0.36);
        ctx.lineTo(-0.3, 0);
        ctx.moveTo(0.32, -0.1);
        ctx.quadraticCurveTo(0.46, -0.12, 0.46, -0.4);
        ctx.stroke();
        ctx.strokeStyle = '#56626e';
        ctx.lineWidth = 0.1 - lw * 0.6;
        ctx.stroke();
        ctx.lineWidth = lw * 1.4;
        ctx.strokeStyle = '#56626e';
        ctx.beginPath();
        ctx.arc(-0.47, -0.1, 0.06, 0, TAU);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0.38, -0.36);
        ctx.lineTo(0.46, -0.52);
        ctx.lineTo(0.54, -0.36);
        ctx.closePath();
        ctx.fillStyle = '#56626e';
        ctx.strokeStyle = INK;
        ctx.lineWidth = lw;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(160,82,45,0.8)';
        ctx.beginPath();
        ctx.arc(-0.05, -0.1, 0.03, 0, TAU);
        ctx.moveTo(0.22, -0.08);
        ctx.arc(0.2, -0.1, 0.025, 0, TAU);
        ctx.fill();
        ctx.lineCap = 'butt';
        return;
      case 'mensaje':
        ctx.beginPath();
        ctx.roundRect(-0.45, -0.3, 0.6, 0.3, 0.12);
        ctx.roundRect(0.13, -0.23, 0.22, 0.16, 0.04);
        ctx.globalAlpha = 0.85;
        fs('#3f8f5c');
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#b98b55';
        ctx.fillRect(0.34, -0.24, 0.1, 0.18);
        ctx.fillStyle = '#f3e3b5';
        ctx.beginPath();
        ctx.roundRect(-0.36, -0.22, 0.42, 0.14, 0.07);
        ctx.fill();
        ctx.fillStyle = '#c0392b';
        ctx.fillRect(-0.17, -0.22, 0.04, 0.14);
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.fillRect(-0.38, -0.28, 0.36, 0.035);
        return;
      case 'casco':
        ctx.beginPath();
        ctx.roundRect(-0.46, -0.2, 0.92, 0.2, 0.05);
        fs('#b8862f');
        ctx.beginPath();
        ctx.arc(0, -0.5, 0.36, 0, TAU);
        fs('#c9973a');
        ctx.beginPath();
        ctx.arc(0.08, -0.5, 0.16, 0, TAU);
        ctx.fillStyle = '#6fb6c9';
        ctx.fill();
        ctx.strokeStyle = '#7a5a1c';
        ctx.lineWidth = lw * 2.2;
        ctx.stroke();
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(-0.08, -0.5);
        ctx.lineTo(0.24, -0.5);
        ctx.moveTo(0.08, -0.66);
        ctx.lineTo(0.08, -0.34);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,240,200,0.5)';
        ctx.beginPath();
        ctx.ellipse(-0.14, -0.7, 0.1, 0.04, -0.5, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#7a5a1c';
        ctx.beginPath();
        for (let k = -3; k <= 3; k += 2) {
          ctx.moveTo(k * 0.12 + 0.03, -0.1);
          ctx.arc(k * 0.12, -0.1, 0.03, 0, TAU);
        }
        ctx.fill();
        return;
      case 'brujula':
        ctx.beginPath();
        ctx.arc(0, -0.4, 0.4, 0, TAU);
        fs('#b8862f');
        ctx.beginPath();
        ctx.arc(0, -0.4, 0.3, 0, TAU);
        ctx.fillStyle = '#f6ecd2';
        ctx.fill();
        {
          const a = Math.sin(t * 1.3) * 0.25;
          const cx = Math.cos(a - Math.PI / 2) * 0.24;
          const cy = Math.sin(a - Math.PI / 2) * 0.24;
          ctx.lineWidth = lw * 2;
          ctx.strokeStyle = '#c0392b';
          ctx.beginPath();
          ctx.moveTo(0, -0.4);
          ctx.lineTo(cx, -0.4 + cy);
          ctx.stroke();
          ctx.strokeStyle = '#2b5d8a';
          ctx.beginPath();
          ctx.moveTo(0, -0.4);
          ctx.lineTo(-cx, -0.4 - cy);
          ctx.stroke();
        }
        return;
      case 'catalejo':
        ctx.beginPath();
        ctx.roundRect(-0.5, -0.24, 0.38, 0.24, 0.03);
        fs('#6b3f1c');
        ctx.beginPath();
        ctx.roundRect(-0.12, -0.21, 0.34, 0.19, 0.03);
        fs('#c9973a');
        ctx.beginPath();
        ctx.roundRect(0.22, -0.17, 0.28, 0.13, 0.03);
        fs('#d8aa4a');
        ctx.fillStyle = '#6fb6c9';
        ctx.fillRect(0.46, -0.15, 0.04, 0.09);
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.fillRect(-0.08, -0.18, 0.26, 0.03);
        return;
    }
  }

  /** Tamaño (px) de una pieza del fondo según su tamaño real, exagerado para que se lea. */
  private lootPx(trash: TrashId | undefined, relic: RelicId | undefined, sc: number, dpr: number): number {
    const m = relic ? RELICS[relic].sizeM : TRASH_M[trash ?? 'lata'];
    const lo = relic === 'cofre' ? 32 : relic ? 24 : 16;
    const hi = relic === 'cofre' ? 48 : 40;
    return Math.max(lo * dpr, Math.min(hi * dpr, m * sc * 1.7));
  }

  /** Lo que hay en el fondo: basura, objetos raros y cofres, medio enterrados. Los tesoros brillan un poco. */
  private drawLoot(s: FishingSession, f: Frame) {
    const list = s.loot;
    if (!list || !list.length) return;
    const ctx = this.ctx;
    const { dpr } = f;
    for (const it of list) {
      const px = f.X(it.x);
      if (px < -60 * dpr || px > f.W + 60 * dpr) continue;
      const py = f.Y(s.spot.depth(it.x)) + 2 * dpr;
      const size = this.lootPx(it.trash, it.relic, f.sc, dpr);
      const treasure = !!it.relic;
      // El cofre se nota: un halo dorado que respira.
      if (it.relic === 'cofre') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.3 + 0.15 * Math.sin(this.t * 2 + it.v * 9);
        this.blob(this.chestGlow, px, py - size * 0.3, size * 1.1);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.save();
      ctx.translate(px, py);
      // El ánfora queda tumbada (apoyada en la panza); lo pesado y plano, casi recto.
      ctx.rotate(it.relic === 'anfora' ? 1.15 + it.tilt * 0.3 : it.tilt * (it.trash === 'neumatico' || it.relic === 'cofre' || it.relic === 'casco' ? 0.3 : 1));
      ctx.scale(size, size);
      const u = 1 / size;
      this.lootShape(it.trash, it.relic, Math.max(0.02, 1.3 * dpr * u));
      ctx.restore();
      // Medio enterrado: un montoncito del propio fondo por delante (sin girar con la pieza).
      ctx.fillStyle = BOTTOM_SKIN[s.spot.bottom(it.x)];
      ctx.beginPath();
      ctx.ellipse(px + (it.relic === 'anfora' ? size * 0.35 : 0), py + size * 0.03, size * (it.relic === 'anfora' ? 0.8 : 0.62), size * 0.1, 0, 0, TAU);
      ctx.fill();
      // Destello de vez en cuando en los tesoros.
      if (treasure) {
        const g = (this.t * 0.55 + it.v * 7) % 2.2;
        if (g < 0.5) this.sparkle(px + size * (0.2 - it.v * 0.3), py - size * 0.55, size * 0.35 * Math.sin((g / 0.5) * Math.PI), dpr);
      }
    }
  }

  /** Destello de cuatro puntas (tesoros). */
  private sparkle(x: number, y: number, r: number, dpr: number) {
    if (r <= 0.5) return;
    const ctx = this.ctx;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255,240,190,0.95)';
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r * 0.28, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r * 0.28, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.moveTo(x - r * 0.7, y);
    ctx.quadraticCurveTo(x, y, x, y - r * 0.2);
    ctx.quadraticCurveTo(x, y, x + r * 0.7, y);
    ctx.quadraticCurveTo(x, y, x, y + r * 0.2);
    ctx.quadraticCurveTo(x, y, x - r * 0.7, y);
    ctx.fill();
    ctx.globalAlpha = 0.6;
    this.blob(this.glowWarm, x, y, r * 0.9 + 2 * dpr);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /** La pieza enganchada sube colgando del aparejo (con vaivén y algo de arena que se suelta). */
  private hangLoot(lo: { trash?: TrashId; relic?: RelicId; v: number }, cx: number, cy: number, f: Frame, dt: number) {
    const ctx = this.ctx;
    const { dpr } = f;
    const size = this.lootPx(lo.trash, lo.relic, f.sc, dpr) * 1.1;
    const sw = Math.sin(this.t * 1.7) * 0.14;
    // Dentro del panel siempre: si el anzuelo queda pegado a un borde, el objeto se separa y el hilo lo sigue.
    const m = size * 0.7;
    const ox = Math.min(Math.max(cx, m - size * 0.4), f.W - m - size * 0.4) - cx;
    const oy = Math.min(cy, f.H - size * 1.9) - cy;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(240,250,255,0.8)';
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.translate(ox, oy);
    ctx.rotate(sw);
    // Cuelga un poco hacia fuera del aparejo (que no quede tapado ni cortado por el borde).
    ctx.lineTo(size * 0.4, size * 0.3);
    ctx.stroke();
    if (lo.relic === 'cofre') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.4;
      this.blob(this.chestGlow, size * 0.4, size * 0.75, size);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.translate(size * 0.4, size * 1.1);
    ctx.scale(size, size);
    this.lootShape(lo.trash, lo.relic, Math.max(0.02, 1.3 * dpr / size));
    ctx.restore();
    // Arena que se desprende al subir.
    this.bubT -= dt;
    if (this.bubT <= 0) {
      this.bubT = 0.22;
      this.emitBub(cx + ox + size * 0.4 + (Math.random() - 0.5) * size * 0.6, cy + oy + size * 0.9, (0.8 + Math.random() * 1.2) * dpr);
    }
  }

  /** Etiqueta (píldora) con la profundidad del señuelo. Solo rehace el texto si cambia el número. */
  private tag(x: number, y: number, a: number, b: number, W: number, dpr: number) {
    const ctx = this.ctx;
    const ra = Math.round(Math.max(0, a) * 10) / 10;
    const rb = b < 0 ? -1 : Math.round(b);
    if (ra !== this.tagVal || rb !== this.tagVal2) {
      this.tagVal = ra;
      this.tagVal2 = rb;
      this.tagTxt = rb < 0 ? `${ra.toFixed(1)} m` : `${ra.toFixed(1)} m · ${rb} m`;
    }
    ctx.font = this.fontTag;
    const tw = ctx.measureText(this.tagTxt).width;
    const pw = tw + 20 * dpr;
    const ph = 20 * dpr;
    let px = x + 12 * dpr;
    if (px + pw > W - 34 * dpr) px = x - 12 * dpr - pw;
    const py = y - ph / 2;
    ctx.fillStyle = 'rgba(4,10,22,0.82)';
    ctx.strokeStyle = '#ffa43c';
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, ph / 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffa43c';
    ctx.beginPath();
    ctx.arc(px + 8 * dpr, y, 3 * dpr, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.tagTxt, px + 14 * dpr, y + 0.5 * dpr);
    ctx.textBaseline = 'alphabetic';
  }

  /** Aros que avisan de un ataque (picada) alrededor de (x, y). */
  private strikeRings(x: number, y: number, r0: number, dpr: number) {
    const ctx = this.ctx;
    ctx.lineWidth = 2.5 * dpr;
    for (let k = 0; k < 2; k++) {
      const a = (this.t * 1.8 + k * 0.5) % 1;
      ctx.globalAlpha = (1 - a) * 0.9;
      ctx.strokeStyle = k ? '#ffffff' : '#ffe14a';
      ctx.beginPath();
      ctx.arc(x, y, r0 * (0.6 + a * 1.1), 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- partículas de la pelea

  private emitPuff(x: number, y: number, size: number) {
    const i = this.puffI++ % N_PUFF;
    const p = this.puffs;
    p[i * 4] = x;
    p[i * 4 + 1] = y;
    p[i * 4 + 2] = 0;
    p[i * 4 + 3] = size;
  }

  private emitBub(x: number, y: number, size: number) {
    const i = this.bubI++ % N_BUB;
    const b = this.bubs;
    b[i * 4] = x;
    b[i * 4 + 1] = y;
    b[i * 4 + 2] = 0;
    b[i * 4 + 3] = size;
  }

  /** Tinta y burbujas: se mueven y se dibujan (sin memoria nueva). */
  private fx(dt: number, surf: number, dpr: number) {
    const ctx = this.ctx;
    const p = this.puffs;
    ctx.fillStyle = '#0a0912';
    for (let i = 0; i < N_PUFF; i++) {
      const age = (p[i * 4 + 2] += dt);
      if (age > 2.2) continue;
      const k = age / 2.2;
      ctx.globalAlpha = 0.75 * (1 - k) * (1 - k);
      const r = p[i * 4 + 3] * (0.5 + k * 1.6);
      p[i * 4 + 1] += dt * 4 * dpr;
      ctx.beginPath();
      ctx.arc(p[i * 4], p[i * 4 + 1], r, 0, TAU);
      ctx.arc(p[i * 4] + r * 0.6, p[i * 4 + 1] - r * 0.3, r * 0.7, 0, TAU);
      ctx.fill();
    }
    const b = this.bubs;
    ctx.strokeStyle = 'rgba(230,248,255,0.85)';
    ctx.lineWidth = 1 * dpr;
    for (let i = 0; i < N_BUB; i++) {
      const age = (b[i * 4 + 2] += dt);
      if (age > 1.6) continue;
      b[i * 4 + 1] -= dt * 38 * dpr;
      b[i * 4] += Math.sin(age * 9 + i) * 0.4 * dpr;
      if (b[i * 4 + 1] < surf) continue;
      ctx.globalAlpha = 1 - age / 1.6;
      ctx.beginPath();
      ctx.arc(b[i * 4], b[i * 4 + 1], b[i * 4 + 3], 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- fondeado

  /** Fondeado: el montaje (3 jibioneras y el plomo al final) colgando del costado, o la jibionera lanzada. */
  draw(s: FishingSession, dt: number, night: boolean) {
    // Fondeado, el montaje cuelga junto al costado: un poco más de margen a la izquierda para que los
    // calamares clavados (que cuelgan hacia el barco) no se corten con el borde.
    const f = this.frame(s.spot, Math.max(14, s.jig.x + 6), dt, night, 40, s.rigJigs > 1 ? 0.2 : 0.12);
    const { dpr, surf, bob, X, Y } = f;
    const ctx = this.ctx;
    // Lo que hay en el fondo (basura, objetos raros, cofres).
    this.drawLoot(s, f);
    if (this.pull >= 0 && this.pull < 0.97) this.incoming(s, f);
    // Caña y sedal.
    const tipPx = X(s.tip.x);
    const tipPy = Y(s.tip.y) + bob;
    ctx.strokeStyle = '#1b1b1b';
    ctx.lineWidth = 2.6 * dpr;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(X(0) - 20 * dpr, surf - 18 * dpr + bob);
    ctx.quadraticCurveTo(X(0) - 6 * dpr, tipPy + 10 * dpr, tipPx, tipPy);
    ctx.stroke();
    ctx.lineCap = 'butt';
    const jx = X(s.jig.x);
    const jy = Y(s.jig.y);
    const fv = s.phase === 'fight' || s.phase === 'landing' ? s.fightView : null;
    const tension = s.fight ? Math.min(1, s.fight.T / Math.max(0.2, s.fight.tearLimit)) : 0;
    const sag = s.slack * 8 * dpr;
    const shake = tension > 0.7 ? Math.sin(this.t * 60) * (tension - 0.7) * 6 * dpr : 0;
    const mx = (tipPx + jx) / 2 + shake;
    const my = Math.max(tipPy, (tipPy + jy) / 2) + sag;
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2.6 * dpr;
    ctx.beginPath();
    ctx.moveTo(tipPx, tipPy);
    ctx.quadraticCurveTo(mx, my, jx, jy);
    ctx.stroke();
    ctx.strokeStyle = tension > 0.85 ? '#ff5a3c' : tension > 0.6 ? '#ffd35a' : 'rgba(240,250,255,0.92)';
    ctx.lineWidth = (tension > 0.6 ? 1.6 : 1.2) * dpr;
    ctx.stroke();
    if (s.phase === 'idle') {
      this.squids(s, f, false);
      return;
    }
    const d = Math.hypot(jx - tipPx, jy - tipPy) || 1;
    const ux = (tipPx - jx) / d;
    const uy = (tipPy - jy) / d;
    const pxPerM = f.ppm;
    const glow = this.lamp > 0.1 || night ? 0.35 : 0;
    // Lance con caña: una sola jibionera al final del hilo, como en costa.
    if (s.rigJigs <= 1) {
      const ang = Math.atan2(tipPy - jy, tipPx - jx) + (s.phase === 'fishing' ? Math.sin(this.t * 2) * 0.1 : 0);
      const len = 30 * dpr;
      this.squids(s, f, true);
      this.egi(jx, jy, ang, len, RIG_COLS[0], dpr, glow);
      const cx = jx - Math.cos(ang) * len * 1.05;
      const cy = jy - Math.sin(ang) * len * 1.05;
      if (fv && s.fight) {
        const lo = s.hookedLoot;
        if (lo) this.hangLoot(lo, cx, cy, f, dt);
        else this.fightSquid(s, cx, cy, dpr, 0.25, dt);
      }
      this.fx(dt, surf, dpr);
      this.tag(jx, jy, s.jig.y, s.jig.x, f.W, dpr);
      return;
    }
    // Montaje: plomo al final y tres jibioneras por encima, cada una en su brazolada.
    // Las jibioneras, separadas lo justo para que se lean y siempre bajo el agua: si no caben (ventana baja
    // o montaje aún arriba), se dibujan más pequeñas y más juntas.
    const room = (jy - surf - 14 * dpr) / 3;
    const len = Math.max(15 * dpr, Math.min(28 * dpr, room / 1.15));
    const gap = Math.max(len * 0.8, Math.min(Math.max(RIG_GAP * pxPerM, len * 1.2), room));
    const sway = s.phase === 'fishing' ? Math.sin(this.t * 2) * 0.12 : 0;
    this.squids(s, f, true);
    let c0x = jx;
    let c0y = jy;
    let c1x = jx;
    let c1y = jy;
    let c2x = jx;
    let c2y = jy;
    for (let k = 3; k >= 1; k--) {
      const off = Math.min(d * 0.9, k * gap);
      const ax = jx + ux * off;
      const ay = jy + uy * off;
      const nx = ax + 11 * dpr;
      const ny = ay + 5 * dpr;
      ctx.strokeStyle = 'rgba(240,250,255,0.7)';
      ctx.lineWidth = 0.9 * dpr;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      const a = -Math.PI / 2 + 0.4 + sway * (k % 2 ? 1 : -1);
      this.egi(nx, ny, a, len, RIG_COLS[k - 1], dpr, glow);
      const cx = nx - Math.cos(a) * len * 1.05;
      const cy = ny - Math.sin(a) * len * 1.05;
      if (k === 1) {
        c0x = cx;
        c0y = cy;
      } else if (k === 2) {
        c1x = cx;
        c1y = cy;
      } else {
        c2x = cx;
        c2y = cy;
      }
    }
    this.sinker(jx, jy + 4 * dpr, dpr);
    // Clavados (por los brazos): el primero en la jibionera de abajo y, si hay doblete o triplete, en las otras.
    if (fv && s.fight) {
      const lo = s.hookedLoot;
      if (lo) this.hangLoot(lo, c0x, c0y, f, dt);
      else this.fightSquid(s, c0x, c0y, dpr, 0.25, dt);
      // Doblete o triplete: de la misma especie que el primero (calamares y potas van en banco).
      const sp2 = s.fight.squid.species;
      for (let i = 0; i < s.extraHooked.length && i < 2; i++) {
        // Recién clavado: se revuelve (más oscuro y moviéndose) un momento.
        const fresh = s.extraFx && !s.extraFx.lost && s.extraFx.slot === i ? Math.max(0, 1 - (s.time - s.extraFx.t) / 1.2) : 0;
        const wig = fresh ? Math.sin(this.t * 22) * 0.3 * fresh : Math.sin(this.t * 3 + i * 2) * 0.06;
        this.hookedSquid(i ? c2x : c1x, i ? c2y : c1y, s.extraHooked[i], 0.6 + 0.4 * fresh, dpr, (i % 2 ? 0.35 : -0.15) + wig, i + 3, 1, sp2);
      }
      // Lo que acaba de pasar en las jibioneras libres: anillos al clavarse otro; tinta al soltarse uno.
      const xf = s.extraFx;
      if (xf) {
        const age = s.time - xf.t;
        // slot -1: el de la jibionera de abajo (se ha soltado y sigue otro).
        const sx = xf.slot < 0 ? c0x : xf.slot ? c2x : c1x;
        const sy = xf.slot < 0 ? c0y : xf.slot ? c2y : c1y;
        if (!xf.lost && age < 0.9) this.strikeRings(sx, sy, 16 * dpr, dpr);
        if (xf.lost && xf.t !== this.extraPuffT) {
          this.extraPuffT = xf.t;
          for (let k = 0; k < 3; k++) this.emitPuff(sx + (k - 1) * 6 * dpr, sy + k * 4 * dpr, (6 + 3 * k) * dpr);
          for (let k = 0; k < 5; k++) this.emitBub(sx + (Math.random() - 0.5) * 10 * dpr, sy, (1.4 + Math.random() * 1.6) * dpr);
        }
      }
    }
    this.fx(dt, surf, dpr);
    // Profundidad del montaje.
    this.tag(jx + 6 * dpr, jy - 4 * dpr, s.jig.y, -1, f.W, dpr);
  }

  /** El calamar de la pelea: cambia de color, suelta chorro (burbujas) al arrancar y tinta al soltarla. */
  private fightSquid(s: FishingSession, cx: number, cy: number, dpr: number, lean: number, dt: number) {
    const fv = s.fightView;
    const sq = s.fight!.squid;
    const st = fv?.state ?? 'calma';
    let ex = sq.excite;
    let ln = lean;
    if (st === 'arrancada') {
      ex = 1;
      ln = lean + 0.45 + Math.sin(this.t * 18) * 0.08;
    } else if (st === 'avisoJet' || st === 'avisoViene') ex = 0.55 + 0.45 * (Math.sin(this.t * 16) > 0 ? 1 : 0);
    else if (st === 'tinta') ex = 0.9;
    else if (st === 'agotado') ex = 0.15;
    else if (st === 'viene') ln = lean - 0.2;
    const len = creatureLen(sq.species, sq.weightG) * dpr * 1.2;
    const ang0 = -Math.PI / 2 + ln;
    // Halo frío detrás del calamar de la pelea: que se lea sobre la hierba o la piedra.
    this.ctx.globalCompositeOperation = 'lighter';
    this.ctx.globalAlpha = 0.55;
    this.blob(this.glowCool, cx - Math.cos(ang0) * len * 0.45, cy - Math.sin(ang0) * len * 0.45, len * 0.85);
    this.ctx.globalAlpha = 1;
    this.ctx.globalCompositeOperation = 'source-over';
    this.hookedSquid(cx, cy, sq.weightG, ex, dpr, ln, 1, 1.2, sq.species);
    // Cola del calamar (por donde sale el chorro y la tinta).
    const ang = -Math.PI / 2 + ln;
    const tx = cx - Math.cos(ang) * len * 0.95;
    const ty = cy - Math.sin(ang) * len * 0.95;
    if (st === 'arrancada') {
      this.bubT -= dt;
      if (this.bubT <= 0) {
        this.bubT = 0.05;
        this.emitBub(tx + (Math.random() - 0.5) * 6 * dpr, ty, (1.2 + Math.random() * 2) * dpr);
      }
    }
    if (st === 'tinta') {
      this.puffT -= dt;
      if (this.puffT <= 0) {
        this.puffT = 0.18;
        this.emitPuff(tx + (Math.random() - 0.5) * 10 * dpr, ty + Math.random() * 6 * dpr, (5 + Math.random() * 5) * dpr);
      }
    }
  }

  /** El banco que viene a la luz: siluetas que se acercan desde lo lejos hacia el barco. */
  private incoming(s: FishingSession, f: Frame) {
    const far = this.viewX * (0.3 + 0.75 * (1 - this.pull));
    const a = 0.25 + 0.4 * this.pull;
    for (let i = 0; i < 6; i++) {
      const x = far + (i % 3) * 1.4 + Math.sin(this.t * 0.9 + i * 2.1) * 0.5;
      const d = s.spot.depth(Math.max(0, x));
      const y = d * (0.3 + 0.12 * (i % 3) + 0.06 * Math.sin(this.t * 0.7 + i));
      this.squid(f.X(x), f.Y(y), squidLen(90 + 40 * (i % 3)) * f.dpr, Math.PI + Math.sin(this.t + i) * 0.1, 0.2, a, 0, i, f.dpr);
    }
  }

  private squids(s: FishingSession, f: Frame, skipHooked: boolean) {
    const jx = f.X(s.jig.x);
    const jy = f.Y(s.jig.y);
    for (const q of s.pop.squids) {
      if (skipHooked && q.state === 'hooked') continue;
      const qx = f.X(q.x);
      const qy = f.Y(q.y);
      if (qx < -60 || qx > f.W + 60) continue;
      const len = creatureLen(q.species, q.weightG) * f.dpr;
      let ang = this.squidAngle(q, qx, qy, jx, jy, s.phase !== 'idle');
      // La sepia va casi siempre horizontal (aunque mire la jibionera).
      if (q.species === 'sepia' && q.state !== 'grab') {
        const tilt = Math.max(-0.45, Math.min(0.45, Math.atan2(Math.sin(ang), Math.abs(Math.cos(ang)))));
        ang = Math.cos(ang) >= 0 ? tilt : Math.PI - tilt;
      }
      const grab = q.state === 'grab';
      if (grab) this.strikeRings(qx + Math.cos(ang) * len * 0.4, qy + Math.sin(ang) * len * 0.4, len * 0.7, f.dpr);
      this.creature(q.species, qx, qy, len, ang, q.excite, q.state === 'hooked' ? 1 : 0.95, grab ? 1 : 0, q.id * 1.7, f.dpr);
    }
  }

  /** Hacia dónde apunta el calamar: mira la jibionera si la sigue o la ataca; huye cola por delante. */
  private squidAngle(q: Squid, qx: number, qy: number, jx: number, jy: number, jigIn: boolean): number {
    if (jigIn && (q.state === 'follow' || q.state === 'grab')) return Math.atan2(jy - qy, jx - qx);
    const sp = Math.hypot(q.vx, q.vy);
    if (sp < 0.02) return q.homeX >= q.x ? 0 : Math.PI;
    let a = Math.atan2(q.vy, q.vx);
    // Inclinación suave: casi siempre horizontal.
    const dir = Math.cos(a) >= 0 ? 0 : Math.PI;
    const tilt = Math.max(-0.5, Math.min(0.5, Math.atan2(q.vy, Math.abs(q.vx)) * 0.6));
    a = dir === 0 ? tilt : Math.PI - tilt;
    // Al huir sale disparado con la cola por delante (chorro).
    return q.state === 'flee' ? a + Math.PI : a;
  }

  // ---------------------------------------------------------------- curry

  /**
   * Al curry: el hilo sale de la mano, entra en el agua por detrás del barco y llega al pajarito,
   * que va a unos metros de profundidad. En la pelea se ve el calamar clavado en la potera.
   */
  drawCurry(c: CurrySim, prof: Profile, dt: number, night: boolean) {
    const L = Math.max(1, c.phase === 'fight' || c.phase === 'landing' ? c.X : c.L);
    const f = this.frame(prof, Math.max(16, L + 4), dt, night, 24);
    const { dpr, surf, bob, X, Y } = f;
    const ctx = this.ctx;
    // Profundidad del pajarito: con el barco en marcha trabaja a pocos metros; al acercarlo, sube.
    const lureD = Math.min(Math.max(0.3, prof.depth(L) - 0.6), 1.5 + 0.12 * L);
    const lx = X(L * 0.96);
    const ly = Y(lureD) + Math.sin(this.t * 1.7) * 1.5 * dpr;
    // Hilo: desde la mano (popa) hasta el agua y luego en diagonal hasta el pajarito.
    const hx = X(0) - 14 * dpr;
    const hy = surf - 12 * dpr + bob;
    const taut = c.phase === 'fight' ? c.T : 0.4;
    const sag = (1 - Math.min(1, taut * 1.6)) * 14 * dpr;
    const red = c.phase === 'fight' && c.T > c.tune.good[1];
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2.6 * dpr;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo((hx + lx) / 2, (hy + ly) / 2 + sag, lx, ly);
    ctx.stroke();
    ctx.strokeStyle = red ? '#ff5a3c' : 'rgba(240,250,255,0.92)';
    ctx.lineWidth = (red ? 1.6 : 1.3) * dpr;
    ctx.stroke();
    if (c.phase === 'off') return;
    // Pajarito: plomo con dos alas de alambre y la potera detrás.
    ctx.save();
    ctx.translate(lx, ly);
    ctx.strokeStyle = '#d4dbe0';
    ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath();
    ctx.moveTo(-2 * dpr, 0);
    ctx.lineTo(-11 * dpr, -9 * dpr);
    ctx.moveTo(-2 * dpr, 0);
    ctx.lineTo(-11 * dpr, 8 * dpr);
    ctx.stroke();
    ctx.fillStyle = '#8b949c';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath();
    ctx.ellipse(0, 0, 7 * dpr, 3.5 * dpr, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(240,250,255,0.7)';
    ctx.lineWidth = 0.9 * dpr;
    ctx.beginPath();
    ctx.moveTo(7 * dpr, 0);
    ctx.lineTo(12 * dpr, 1 * dpr);
    ctx.stroke();
    ctx.restore();
    const len = 26 * dpr;
    const nx = lx + 12 * dpr;
    const ny = ly + 1 * dpr;
    const ang = Math.PI + Math.sin(this.t * 3) * 0.06;
    this.egi(nx, ny, ang, len, RIG_COLS[0], dpr, night ? 0.35 : 0);
    const cx = nx - Math.cos(ang) * len * 1.05;
    const cy = ny - Math.sin(ang) * len * 1.05;
    if (c.phase === 'fight' || c.phase === 'landing') {
      // Clavado por los brazos en la corona de la potera, tirando hacia atrás.
      const ex = c.mood === 'tira' ? 1 : c.mood === 'aviso' ? 0.55 + 0.45 * (Math.sin(this.t * 16) > 0 ? 1 : 0) : 0.2;
      const sl = squidLen(c.weightG) * dpr;
      this.squid(cx + sl * 0.44, cy + 1 * dpr, sl, Math.PI, ex, 1, 2, 2, dpr);
      if (c.mood === 'tira') {
        this.bubT -= dt;
        if (this.bubT <= 0) {
          this.bubT = 0.05;
          this.emitBub(cx + sl * 0.95, cy + (Math.random() - 0.5) * 5 * dpr, (1.2 + Math.random() * 2) * dpr);
        }
      }
    }
    this.fx(dt, surf, dpr);
    // Brazas fuera.
    this.tag(lx, ly - 18 * dpr, lureD, -1, f.W, dpr);
    // Brazas fuera, arriba a la derecha (en el cielo, con contorno para que se lea).
    ctx.font = this.fontTag;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3 * dpr;
    ctx.strokeStyle = 'rgba(5,7,13,0.75)';
    const brTxt = `${(L / 1.83).toFixed(0)} br`;
    ctx.strokeText(brTxt, f.W - 10 * dpr, surf * 0.45);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(brTxt, f.W - 10 * dpr, surf * 0.45);
    ctx.textBaseline = 'alphabetic';
  }
}
