import type { BottomType } from '../sim/spot';

/** Una columna de la sonda (un "ping"). */
export interface Ping {
  depth: number;
  bottom: BottomType;
  /** 0..1: peces de fondo (arcos pequeños). */
  fish: number;
  /** Banco de calamares bajo el barco: nivel (fracción de la profundidad) y fuerza 0..1. */
  squid: { level: number; strength: number } | null;
  /** Profundidad del jig (fondeado), o null. */
  jig: number | null;
  /** Número de ping (lo pone la sonda): da un ruido estable a cada columna aunque el historial corra. */
  id?: number;
}

// ---------------------------------------------------------------- lógica pura (probada)

/** Paleta de ecos de sonda de color: de débil a fuerte (verde, amarillo, naranja, rojo). */
export const ECHO_COLORS = ['#58e07a', '#ffe14a', '#ff9a1f', '#ff3b30'] as const;

/** Índice de color del eco según su intensidad 0..1 (como en las sondas de color: rojo = eco fuerte). */
export function echoLevel(k: number): number {
  if (k >= 0.7) return 3;
  if (k >= 0.45) return 2;
  if (k >= 0.22) return 1;
  return 0;
}

/** Escala de la sonda (m): algo más que el fondo más hondo visible, a escalones de 5 m (mínimo 5). */
export function sonarRange(maxDepth: number): number {
  return Math.max(5, Math.ceil((Math.max(0, maxDepth) * 1.15) / 5) * 5);
}

const STEPS = [1, 2, 5, 10, 20, 50] as const;

/**
 * Paso de la rejilla de profundidad (m) para que quepan unas 3-5 marcas legibles. Con `px` (alto del
 * ecograma en px CSS) se abre más si las marcas quedarían a menos de `minPx` (franja baja: números sin amontonar).
 */
export function gridStep(range: number, px = Infinity, minPx = 17): number {
  let i = range <= 6 ? 0 : range <= 12 ? 1 : range <= 25 ? 2 : range <= 60 ? 3 : 4;
  while (i < STEPS.length - 1 && (STEPS[i] / range) * px < minPx) i++;
  return STEPS[i];
}

/** Cuántas columnas se ven: unas 2,2 px (CSS) por ping, para que los ecos no se apelotonen en la sonda estrecha. */
export function visibleCols(cssWidth: number, max: number): number {
  return Math.max(24, Math.min(max, Math.round(cssWidth / 2.2)));
}

// ---------------------------------------------------------------- dibujo

/** Eco del fondo por tipo: [sombra honda, banda, borde, línea dura]. La piedra devuelve el eco más fuerte. */
const BOTTOM_ECHO: Record<BottomType, readonly [string, string, string, string]> = {
  roca: ['#4a0c1c', '#d61f2c', '#ff7a2e', '#ffe2b8'],
  arena: ['#3d1a12', '#b8471c', '#ffb43a', '#fff0c2'],
  posidonia: ['#2d1712', '#94401c', '#e39a3a', '#f3e2b0'],
};
const BOTTOM_TYPES: readonly BottomType[] = ['roca', 'arena', 'posidonia'];

/**
 * Sonda de pantalla (estilo ecosonda de color): historial que corre de derecha a izquierda con el eco del fondo
 * (más grueso y rojo cuanto más duro), la hierba de la posidonia, arcos de peces, las marcas de calamar con
 * color por intensidad y el rastro de tu montaje. A la derecha, la escala de profundidad y la etiqueta del señuelo.
 * Solo se redibuja con cada ping (no por frame) y no crea gradientes por columna.
 */
export class Sonar {
  readonly el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cols: Ping[] = [];
  private scale = 10;
  private seed = 1;
  private seq = 1;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private bg: CanvasGradient | null = null;
  private fontScale = '';
  private fontTag = '';

  constructor(private maxCols = 150) {
    this.el = document.createElement('canvas');
    this.el.className = 'bm-sonar-cv';
    this.ctx = this.el.getContext('2d')!;
  }

  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  push(p: Ping) {
    p.id = this.seq++;
    this.cols.push(p);
    if (this.cols.length > this.maxCols) this.cols.shift();
  }

  clear() {
    this.cols = [];
  }

  private resize(): boolean {
    const cv = this.el;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(cv.clientWidth * dpr));
    const H = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (W === this.w && H === this.h && dpr === this.dpr && this.bg) return W > 2 && H > 2;
    cv.width = this.w = W;
    cv.height = this.h = H;
    this.dpr = dpr;
    const g = this.ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0a2550');
    g.addColorStop(0.5, '#061838');
    g.addColorStop(1, '#030c22');
    this.bg = g;
    this.fontScale = `800 ${Math.round(11 * dpr)}px system-ui, sans-serif`;
    this.fontTag = `900 ${Math.round(11 * dpr)}px system-ui, sans-serif`;
    return W > 2 && H > 2;
  }

  draw() {
    if (!this.resize()) return;
    const { w: W, h: H, dpr } = this;
    const ctx = this.ctx;
    const gut = Math.round(24 * dpr); // canal de la escala, a la derecha
    const PW = W - gut; // ancho del historial
    const n = Math.min(this.cols.length, visibleCols(PW / dpr, this.maxCols));
    const nMax = visibleCols(PW / dpr, this.maxCols);
    const cw = PW / nMax;
    const first = this.cols.length - n;
    const xOf = (i: number) => PW - (this.cols.length - i) * cw;

    // Escala automática (suave) según el fondo visible.
    let maxD = 2;
    for (let i = first; i < this.cols.length; i++) maxD = Math.max(maxD, this.cols[i].depth);
    const target = sonarRange(maxD);
    this.scale += (target - this.scale) * 0.12;
    if (Math.abs(target - this.scale) < 0.05) this.scale = target;
    const S = this.scale;
    const top = 3 * dpr;
    const yOf = (d: number) => top + (d / S) * (H - top);

    // Agua.
    ctx.fillStyle = this.bg!;
    ctx.fillRect(0, 0, W, H);

    // Ruido de superficie (oleaje, burbujas del casco): una franja azul clara irregular arriba.
    ctx.fillStyle = 'rgba(110,190,255,0.55)';
    for (let i = first; i < this.cols.length; i++) {
      this.seed = 1 + ((this.cols[i].id ?? i) * 7919) % 100000;
      const hh = (2 + this.rnd() * 5) * dpr;
      ctx.fillRect(xOf(i), 0, cw + 0.5, top + hh);
    }
    // Ruido suelto en la columna de agua (plancton): puntitos azules muy tenues.
    ctx.fillStyle = 'rgba(80,140,230,0.35)';
    for (let i = first; i < this.cols.length; i++) {
      const c = this.cols[i];
      this.seed = 3 + ((c.id ?? i) * 104729) % 100000;
      if (this.rnd() < 0.4) ctx.fillRect(xOf(i), top + this.rnd() * (yOf(c.depth) - top), cw + 0.5, 1.2 * dpr);
    }

    // Rejilla de profundidad.
    const step = gridStep(S, (H - top) / dpr);
    ctx.strokeStyle = 'rgba(160,210,255,0.16)';
    ctx.lineWidth = Math.max(1, dpr * 0.75);
    ctx.setLineDash([3 * dpr, 4 * dpr]);
    ctx.beginPath();
    for (let d = step; d < S; d += step) {
      const y = Math.round(yOf(d)) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(PW, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    if (n > 0) {
      // Sombra bajo el fondo (lo que ya no es agua).
      ctx.fillStyle = '#12060c';
      ctx.beginPath();
      ctx.moveTo(xOf(first), H);
      for (let i = first; i < this.cols.length; i++) {
        const x = xOf(i);
        const y = yOf(this.cols[i].depth);
        ctx.lineTo(x, y);
        ctx.lineTo(x + cw, y);
      }
      ctx.lineTo(PW, H);
      ctx.closePath();
      ctx.fill();

      // Eco del fondo: bandas por tipo (de abajo arriba: sombra, banda roja, borde naranja, línea dura).
      const bands = [
        [14, 7],
        [8, 4],
        [3.5, 1.6],
        [1.4, 0],
      ] as const;
      for (let b = 0; b < bands.length; b++) {
        const lw = bands[b][0] * dpr;
        const off = bands[b][1] * dpr;
        ctx.lineWidth = lw;
        for (const type of BOTTOM_TYPES) {
          ctx.strokeStyle = BOTTOM_ECHO[type][b];
          // La piedra (fondo duro) devuelve un eco más gordo.
          if (type === 'roca' && b < 2) ctx.lineWidth = lw * 1.35;
          else ctx.lineWidth = lw;
          ctx.beginPath();
          let run = false;
          for (let i = first; i < this.cols.length; i++) {
            const c = this.cols[i];
            if (c.bottom !== type) {
              run = false;
              continue;
            }
            const x = xOf(i);
            const y = yOf(c.depth) + off * (type === 'roca' && b < 2 ? 1.35 : 1);
            if (!run) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
            ctx.lineTo(x + cw + 0.5, y);
            run = true;
          }
          ctx.stroke();
        }
      }
      // Posidonia: la hierba sube del fondo (verde).
      ctx.strokeStyle = 'rgba(90,220,110,0.8)';
      ctx.lineWidth = Math.max(1, cw * 0.8);
      ctx.beginPath();
      for (let i = first; i < this.cols.length; i++) {
        const c = this.cols[i];
        if (c.bottom !== 'posidonia') continue;
        this.seed = 11 + ((c.id ?? i) * 3571) % 100000;
        const yb = yOf(c.depth);
        const hh = (3 + this.rnd() * 8) * dpr;
        const x = xOf(i) + cw / 2;
        ctx.moveTo(x, yb - 1);
        ctx.lineTo(x, yb - hh);
      }
      ctx.stroke();

      // Arcos de peces de fondo (verdes/azules, pequeños): cerca del fondo en piedra y posidonia.
      ctx.lineWidth = 1.6 * dpr;
      ctx.lineCap = 'round';
      for (let i = first + 1; i < this.cols.length - 1; i++) {
        const c = this.cols[i];
        const id = c.id ?? i;
        if (id % 4) continue;
        this.seed = 7 + (id * 31) % 100000;
        if (this.rnd() > c.fish * 0.55) continue;
        const d = c.depth * (0.6 + this.rnd() * 0.3);
        const r = (2.5 + this.rnd() * 2.5) * dpr;
        ctx.strokeStyle = this.rnd() < 0.6 ? 'rgba(88,224,122,0.85)' : 'rgba(110,200,255,0.8)';
        ctx.beginPath();
        ctx.arc(xOf(i), yOf(d) + r, r, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      }

      // Marcas de calamar: arcos gruesos con color por intensidad, agrupados alrededor del nivel del banco.
      for (let i = first + 1; i < this.cols.length - 1; i++) {
        const c = this.cols[i];
        if (!c.squid) continue;
        const id = c.id ?? i;
        if (id % 3) continue;
        this.seed = 17 + (id * 7907) % 100000;
        const yb = yOf(c.depth);
        const k = 1 + Math.round(c.squid.strength * 1.6 * this.rnd());
        for (let j = 0; j < k; j++) {
          const d = c.depth * (c.squid.level + (this.rnd() - 0.5) * 0.24);
          const y = yOf(d);
          const r = (3.5 + this.rnd() * 2.5 + c.squid.strength * 1.5) * dpr;
          if (y + r * 0.2 > yb - 4 * dpr || y < top + 6 * dpr) continue;
          const lv = echoLevel(c.squid.strength * (0.55 + this.rnd() * 0.6));
          const x = xOf(i) + (this.rnd() - 0.5) * cw * 2;
          // Halo oscuro para que el arco se lea sobre cualquier cosa.
          ctx.strokeStyle = 'rgba(2,8,20,0.7)';
          ctx.lineWidth = 4.2 * dpr;
          ctx.beginPath();
          ctx.arc(x, y + r, r, Math.PI * 1.12, Math.PI * 1.88);
          ctx.stroke();
          ctx.strokeStyle = ECHO_COLORS[lv];
          ctx.lineWidth = 2.4 * dpr;
          ctx.stroke();
        }
      }
      ctx.lineCap = 'butt';

      // Rastro del montaje (naranja): se ve cómo lo subes y lo bajas.
      ctx.lineJoin = 'round';
      for (let pass = 0; pass < 2; pass++) {
        ctx.strokeStyle = pass ? '#ffa43c' : 'rgba(5,7,13,0.85)';
        ctx.lineWidth = (pass ? 2 : 4.4) * dpr;
        ctx.beginPath();
        let run = false;
        for (let i = first; i < this.cols.length; i++) {
          const j = this.cols[i].jig;
          if (j === null) {
            run = false;
            continue;
          }
          const x = xOf(i) + cw / 2;
          const y = yOf(j);
          if (run) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
          run = true;
        }
        ctx.stroke();
      }
    }

    // Línea de «ahora» (el último ping) junto a la escala.
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(PW - 2 * dpr, 0, 2 * dpr, H);

    // Canal de la escala, con números grandes.
    ctx.fillStyle = 'rgba(2,7,18,0.92)';
    ctx.fillRect(PW, 0, gut, H);
    ctx.fillStyle = 'rgba(242,179,61,0.55)';
    ctx.fillRect(PW, 0, Math.max(1, dpr), H);
    ctx.font = this.fontScale;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#d6e9f7';
    for (let d = step; d < S - step * 0.25; d += step) {
      const y = yOf(d);
      if (y > H - 7 * dpr) break;
      ctx.fillText(String(d), PW + gut / 2 + 0.5 * dpr, y);
    }
    ctx.fillStyle = 'rgba(214,233,247,0.6)';
    ctx.fillText('m', PW + gut / 2, 9 * dpr);

    // Etiqueta del señuelo en la escala (naranja, con su profundidad).
    const last = this.cols[this.cols.length - 1];
    if (last && last.jig !== null) {
      const y = Math.min(H - 9 * dpr, Math.max(9 * dpr, yOf(last.jig)));
      const t = last.jig < 10 ? last.jig.toFixed(1) : last.jig.toFixed(0);
      ctx.font = this.fontTag;
      const tw = ctx.measureText(t).width + 8 * dpr;
      const x1 = W - 1 * dpr;
      const x0 = Math.min(PW - 4 * dpr, x1 - tw);
      ctx.fillStyle = '#ffa43c';
      ctx.strokeStyle = '#05070d';
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.moveTo(x0 - 6 * dpr, y);
      ctx.lineTo(x0, y - 8 * dpr);
      ctx.lineTo(x1, y - 8 * dpr);
      ctx.lineTo(x1, y + 8 * dpr);
      ctx.lineTo(x0, y + 8 * dpr);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1a0d02';
      ctx.fillText(t, (x0 + x1) / 2, y + 0.5 * dpr);
    }
    ctx.textBaseline = 'alphabetic';
  }
}
