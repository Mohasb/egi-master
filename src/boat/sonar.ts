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
}

const BOTTOM_COL: Record<BottomType, [string, string]> = {
  arena: ['#f1c75a', '#a8742c'],
  roca: ['#ff5a3c', '#7d2416'],
  posidonia: ['#7be07a', '#1f6b3a'],
};

/**
 * Sonda de pantalla: historial que corre de derecha a izquierda con el eco del fondo
 * (color según el tipo), arcos de peces y las nubes de calamar cuando pasas por encima de un banco.
 */
export class Sonar {
  readonly el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cols: Ping[] = [];
  private scale = 20;
  private seed = 1;
  private w = 0;
  private h = 0;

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
    this.cols.push(p);
    if (this.cols.length > this.maxCols) this.cols.shift();
  }

  clear() {
    this.cols = [];
  }

  draw() {
    const cv = this.el;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(cv.clientWidth * dpr));
    const H = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (W !== this.w || H !== this.h) {
      cv.width = this.w = W;
      cv.height = this.h = H;
    }
    const ctx = this.ctx;
    // Escala automática: un poco más que el fondo más hondo visible, a escalones de 5 m.
    let maxD = 6;
    for (const c of this.cols) maxD = Math.max(maxD, c.depth);
    const target = Math.ceil((maxD * 1.15) / 5) * 5;
    this.scale += (target - this.scale) * 0.08;
    const S = this.scale;
    const top = 4 * dpr;
    const yOf = (d: number) => top + (d / S) * (H - top - 2);
    // Agua: azul profundo con algo de ruido de superficie.
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b2a52');
    g.addColorStop(1, '#03102a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(120,200,255,0.25)';
    ctx.fillRect(0, 0, W, top);

    const n = this.maxCols;
    const cw = W / n;
    const off = n - this.cols.length;
    for (let i = 0; i < this.cols.length; i++) {
      const c = this.cols[i];
      const x = (off + i) * cw;
      this.seed = 1 + Math.floor(c.depth * 977 + i * 13) % 100000; // ruido estable por columna
      const yb = yOf(c.depth);
      const [hi, lo] = BOTTOM_COL[c.bottom];
      // Eco del fondo: línea fuerte y "sombra" que se apaga hacia abajo.
      const bg = ctx.createLinearGradient(0, yb, 0, yb + 26 * dpr);
      bg.addColorStop(0, hi);
      bg.addColorStop(0.35, lo);
      bg.addColorStop(1, '#2a0c18');
      ctx.fillStyle = bg;
      ctx.fillRect(x, yb - 1.5 * dpr, cw + 0.6, H - yb + 2);
      // Posidonia: hierba que sube del fondo.
      if (c.bottom === 'posidonia') {
        ctx.fillStyle = 'rgba(110,220,120,0.55)';
        const hh = (0.6 + this.rnd()) * 6 * dpr;
        ctx.fillRect(x, yb - hh, cw + 0.6, hh);
      }
      // Ruido de agua.
      if (this.rnd() < 0.25) {
        ctx.fillStyle = 'rgba(90,150,230,0.35)';
        ctx.fillRect(x, top + this.rnd() * (yb - top), cw, 1.2 * dpr);
      }
      // Nube de calamares: manchas brillantes amarillo/rojo.
      if (c.squid) {
        const lv = yOf(c.depth * c.squid.level);
        const k = 2 + Math.round(c.squid.strength * 4);
        for (let j = 0; j < k; j++) {
          const yy = lv + (this.rnd() - 0.5) * 16 * dpr;
          if (yy > yb - 4 * dpr) continue;
          const r = (1.6 + this.rnd() * 2) * dpr;
          const hot = this.rnd();
          ctx.fillStyle = hot < 0.35 ? 'rgba(255,80,50,0.85)' : hot < 0.75 ? 'rgba(255,210,60,0.8)' : 'rgba(140,250,255,0.6)';
          ctx.beginPath();
          ctx.ellipse(x + cw / 2, yy, r * 1.3, r, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Jig del pescador.
      if (c.jig !== null) {
        ctx.fillStyle = '#ff9a3c';
        ctx.fillRect(x, yOf(c.jig) - 1 * dpr, cw + 0.6, 2.2 * dpr);
      }
    }
    // Arcos de peces (se dibujan encima, abarcando varias columnas).
    for (let i = 2; i < this.cols.length - 2; i += 3) {
      const c = this.cols[i];
      this.seed = 7 + i * 31 + Math.floor(c.depth * 100);
      if (this.rnd() > c.fish * 0.6) continue;
      const x = (off + i) * cw;
      const d = c.depth * (0.55 + this.rnd() * 0.35);
      const y = yOf(d);
      const r = (2.5 + this.rnd() * 3) * dpr;
      ctx.strokeStyle = this.rnd() < 0.5 ? '#ffd23a' : '#9cf27a';
      ctx.lineWidth = 1.6 * dpr;
      ctx.beginPath();
      ctx.arc(x, y + r, r, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
    // Rejilla de profundidad.
    ctx.font = `${10 * dpr}px system-ui, sans-serif`;
    ctx.textAlign = 'right';
    const step = S > 30 ? 10 : 5;
    for (let d = step; d < S; d += step) {
      const y = yOf(d);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3 * dpr, 4 * dpr]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillText(`${d}`, W - 3 * dpr, y - 2 * dpr);
    }
  }
}
