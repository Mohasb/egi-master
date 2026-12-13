import type { FishingSession } from '../sim/fishing';
import type { BottomType } from '../sim/spot';

const BOTTOM_FILL: Record<BottomType, string> = {
  arena: '#b89a62',
  roca: '#5f574e',
  posidonia: '#24452a',
};

/**
 * Vista lateral bajo el barco fondeado: superficie, casco, sedal, jig y calamares.
 * Es un dibujo 2D sencillo pero cuidado (degradados, luz desde arriba, partículas).
 */
export class FishView {
  readonly el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private t = 0;
  private viewX = 16;
  private viewD = 12;
  private motes: { x: number; y: number; s: number }[] = [];

  constructor() {
    this.el = document.createElement('canvas');
    this.el.className = 'bm-fish-cv';
    this.ctx = this.el.getContext('2d')!;
    for (let i = 0; i < 60; i++) this.motes.push({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random() * 1.5 });
  }

  draw(s: FishingSession, dt: number, night: boolean) {
    this.t += dt;
    const cv = this.el;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(cv.clientWidth * dpr));
    const H = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const ctx = this.ctx;
    const spot = s.spot;
    // Encuadre: lo bastante ancho para ver el jig y algo de fondo.
    const wantX = Math.max(14, s.jig.x + 6);
    let maxBottom = 0;
    for (let x = 0; x <= wantX; x += 1) maxBottom = Math.max(maxBottom, spot.depth(x));
    const wantD = Math.max(6, Math.min(maxBottom + 1.5, 40));
    this.viewX += (wantX - this.viewX) * Math.min(1, dt * 2);
    this.viewD += (wantD - this.viewD) * Math.min(1, dt * 2);
    const surf = H * 0.16;
    const x0 = W * 0.12;
    const sx = (W - x0 - 8 * dpr) / this.viewX;
    const sy = (H - surf - 6 * dpr) / this.viewD;
    const sc = Math.min(sx, sy * 1.8);
    const X = (x: number) => x0 + x * sc;
    const Y = (y: number) => surf + y * Math.min(sy, sc * 1.6);

    // Cielo.
    const sky = ctx.createLinearGradient(0, 0, 0, surf);
    sky.addColorStop(0, night ? '#0b1430' : '#f2b77a');
    sky.addColorStop(1, night ? '#24375e' : '#ffe1b0');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, surf);
    // Agua.
    const wg = ctx.createLinearGradient(0, surf, 0, H);
    wg.addColorStop(0, night ? '#13406a' : '#1f8fae');
    wg.addColorStop(0.5, night ? '#0a2748' : '#0f5c86');
    wg.addColorStop(1, night ? '#041327' : '#06294d');
    ctx.fillStyle = wg;
    ctx.fillRect(0, surf, W, H - surf);
    // Rayos de luz.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) {
      const bx = ((i * 0.23 + this.t * 0.01) % 1) * W;
      const gr = ctx.createLinearGradient(0, surf, 0, H);
      gr.addColorStop(0, 'rgba(160,230,255,0.10)');
      gr.addColorStop(1, 'rgba(160,230,255,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.moveTo(bx, surf);
      ctx.lineTo(bx + 30 * dpr, surf);
      ctx.lineTo(bx + 90 * dpr, H);
      ctx.lineTo(bx + 10 * dpr, H);
      ctx.fill();
    }
    ctx.restore();
    // Partículas en suspensión.
    ctx.fillStyle = 'rgba(220,240,255,0.35)';
    for (const m of this.motes) {
      const mx = ((m.x + this.t * 0.004 * m.s) % 1) * W;
      const my = surf + (((m.y + Math.sin(this.t * 0.3 + m.x * 9) * 0.01) % 1) * (H - surf));
      ctx.fillRect(mx, my, m.s * dpr, m.s * dpr);
    }
    // Fondo (perfil con el tipo de fondo).
    const step = Math.max(0.25, this.viewX / 80);
    let prev: BottomType | null = null;
    for (let x = -x0 / sc - step; x <= this.viewX + 2; x += step) {
      const b = spot.bottom(x);
      const y0 = Y(spot.depth(x));
      const y1 = Y(spot.depth(x + step));
      ctx.fillStyle = BOTTOM_FILL[b];
      ctx.beginPath();
      ctx.moveTo(X(x), y0);
      ctx.lineTo(X(x + step) + 1, y1);
      ctx.lineTo(X(x + step) + 1, H);
      ctx.lineTo(X(x), H);
      ctx.fill();
      if (b === 'posidonia') {
        ctx.strokeStyle = '#3f8a3c';
        ctx.lineWidth = 1.6 * dpr;
        for (let k = 0; k < 3; k++) {
          const gx = X(x + (k / 3) * step);
          const sw = Math.sin(this.t * 1.4 + x * 2 + k) * 4 * dpr;
          ctx.beginPath();
          ctx.moveTo(gx, y0 + 2);
          ctx.quadraticCurveTo(gx + sw * 0.5, y0 - 8 * dpr, gx + sw, y0 - 16 * dpr);
          ctx.stroke();
        }
      } else if (b === 'roca' && prev !== 'roca') {
        ctx.fillStyle = '#857a6c';
        ctx.beginPath();
        ctx.ellipse(X(x) + 6 * dpr, y0 + 2 * dpr, 10 * dpr, 6 * dpr, 0, Math.PI, 0);
        ctx.fill();
      }
      prev = b;
    }
    // Sombra suave sobre el fondo.
    const bs = ctx.createLinearGradient(0, H * 0.6, 0, H);
    bs.addColorStop(0, 'rgba(0,10,30,0)');
    bs.addColorStop(1, 'rgba(0,10,30,0.45)');
    ctx.fillStyle = bs;
    ctx.fillRect(0, H * 0.6, W, H * 0.4);

    // Superficie ondulada.
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 6 * dpr) {
      const y = surf + Math.sin(x * 0.02 + this.t * 2) * 2 * dpr;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Casco del barco (a la izquierda, cortado por el borde).
    const bob = Math.sin(this.t * 1.6) * 2 * dpr;
    ctx.save();
    ctx.translate(X(0) - 30 * dpr, surf + bob);
    ctx.fillStyle = '#f4f1ea';
    ctx.beginPath();
    ctx.moveTo(-120 * dpr, -16 * dpr);
    ctx.lineTo(34 * dpr, -16 * dpr);
    ctx.quadraticCurveTo(30 * dpr, 6 * dpr, 6 * dpr, 12 * dpr);
    ctx.lineTo(-120 * dpr, 12 * dpr);
    ctx.fill();
    ctx.fillStyle = '#2b5d8a';
    ctx.fillRect(-120 * dpr, -6 * dpr, 152 * dpr, 4 * dpr);
    ctx.fillStyle = '#b8352a';
    ctx.beginPath();
    ctx.moveTo(-120 * dpr, 4 * dpr);
    ctx.lineTo(20 * dpr, 4 * dpr);
    ctx.quadraticCurveTo(14 * dpr, 10 * dpr, 6 * dpr, 12 * dpr);
    ctx.lineTo(-120 * dpr, 12 * dpr);
    ctx.fill();
    ctx.restore();
    // Caña y sedal.
    const tipPx = X(s.tip.x);
    const tipPy = Y(s.tip.y) + bob;
    ctx.strokeStyle = '#1b1b1b';
    ctx.lineWidth = 2.4 * dpr;
    ctx.beginPath();
    ctx.moveTo(X(0) - 20 * dpr, surf - 18 * dpr + bob);
    ctx.quadraticCurveTo(X(0) - 6 * dpr, tipPy + 10 * dpr, tipPx, tipPy);
    ctx.stroke();
    const jx = X(s.jig.x);
    const jy = Y(s.jig.y);
    const tension = s.fight ? Math.min(1, s.fight.T / Math.max(0.2, s.fight.tearLimit)) : 0;
    ctx.strokeStyle = tension > 0.85 ? '#ff6b4a' : 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1.2 * dpr;
    ctx.beginPath();
    ctx.moveTo(tipPx, tipPy);
    const sag = s.slack * 8 * dpr;
    ctx.quadraticCurveTo((tipPx + jx) / 2, Math.max(tipPy, (tipPy + jy) / 2) + sag, jx, jy);
    ctx.stroke();
    // Jig (gambita naranja con corona de púas).
    const ang = Math.atan2(s.vel.y, s.vel.x || 0.001);
    ctx.save();
    ctx.translate(jx, jy);
    ctx.rotate(s.phase === 'fishing' ? Math.PI / 2 + Math.sin(this.t * 2) * 0.15 : ang);
    ctx.fillStyle = '#ff8a2a';
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.2 * dpr, 9 * dpr, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffe6a0';
    ctx.lineWidth = 1 * dpr;
    for (let k = -2; k <= 2; k++) {
      ctx.beginPath();
      ctx.moveTo(k * 1.2 * dpr, 8 * dpr);
      ctx.lineTo(k * 2 * dpr, 12 * dpr);
      ctx.stroke();
    }
    ctx.restore();
    // Calamares.
    for (const q of s.pop.squids) {
      const qx = X(q.x);
      const qy = Y(q.y);
      if (qx < -40 || qx > W + 40) continue;
      const dir = q.vx >= 0 ? 1 : -1;
      const size = (10 + Math.min(24, q.weightG / 18)) * dpr;
      const ex = q.excite;
      ctx.save();
      ctx.translate(qx, qy);
      ctx.scale(dir, 1);
      ctx.globalAlpha = q.state === 'hooked' ? 1 : 0.92;
      // Brazos (por detrás).
      ctx.strokeStyle = `rgba(${200 + 40 * ex},${120 - 60 * ex},${110 - 60 * ex},0.9)`;
      ctx.lineWidth = 1.6 * dpr;
      for (let k = 0; k < 5; k++) {
        const wv = Math.sin(this.t * 6 + k) * 2 * dpr;
        ctx.beginPath();
        ctx.moveTo(size * 0.45, 0);
        ctx.quadraticCurveTo(size * 0.75, (k - 2) * 1.4 * dpr + wv, size * 1.0, (k - 2) * 2.2 * dpr + wv);
        ctx.stroke();
      }
      // Manto translúcido con cromatóforos.
      const mg = ctx.createLinearGradient(-size * 0.6, -size * 0.2, size * 0.5, size * 0.2);
      mg.addColorStop(0, `rgba(${230 - 40 * ex},${200 - 120 * ex},${190 - 120 * ex},0.95)`);
      mg.addColorStop(1, `rgba(${250},${220 - 80 * ex},${210 - 90 * ex},0.95)`);
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.moveTo(-size * 0.7, 0);
      ctx.quadraticCurveTo(-size * 0.2, -size * 0.22, size * 0.45, -size * 0.14);
      ctx.quadraticCurveTo(size * 0.55, 0, size * 0.45, size * 0.14);
      ctx.quadraticCurveTo(-size * 0.2, size * 0.22, -size * 0.7, 0);
      ctx.fill();
      // Aletas.
      ctx.beginPath();
      ctx.moveTo(-size * 0.7, 0);
      ctx.lineTo(-size * 0.45, -size * 0.2);
      ctx.lineTo(-size * 0.35, 0);
      ctx.lineTo(-size * 0.45, size * 0.2);
      ctx.closePath();
      ctx.fill();
      // Ojo.
      ctx.fillStyle = '#10202c';
      ctx.beginPath();
      ctx.arc(size * 0.36, -size * 0.04, 1.8 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Profundidad del jig.
    ctx.font = `600 ${12 * dpr}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.textAlign = 'left';
    if (s.phase !== 'idle') ctx.fillText(`${Math.max(0, s.jig.y).toFixed(1)} m`, jx + 10 * dpr, jy + 4 * dpr);
  }
}
