import type { FishingSession } from '../sim/fishing';
import type { BottomType } from '../sim/spot';
import type { CurrySim } from './curry';

const BOTTOM_FILL: Record<BottomType, string> = {
  arena: '#b89a62',
  roca: '#5f574e',
  posidonia: '#24452a',
};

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
  X: (x: number) => number;
  Y: (y: number) => number;
}

/** Separación (m) entre las jibioneras del montaje de barco y del plomo. */
const RIG_GAP = 0.9;

/**
 * Vista lateral bajo el barco: superficie, casco, sedal, aparejo y calamares.
 * Fondeado: el montaje de 3 jibioneras con el plomo al final, en vertical.
 * Al curry: el hilo que va por detrás del barco hasta el pajarito (unas 15 brazas).
 * Es un dibujo 2D sencillo pero cuidado (degradados, luz desde arriba, partículas).
 */
export class FishView {
  readonly el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private t = 0;
  private viewX = 16;
  private viewD = 12;
  private motes: { x: number; y: number; s: number }[] = [];
  /** Foco encendido (0..1): cono de luz bajo el barco, también de día. */
  lamp = 0;
  /** Banco viniendo a la luz: 0 = aún lejos, 1 = debajo del barco (-1 = no hay). */
  pull = -1;
  /** Color de la luz del foco (tienda, 0..1): tiñe el cono bajo el agua. */
  lampColor: readonly [number, number, number] = [1, 0.94, 0.67];

  constructor() {
    this.el = document.createElement('canvas');
    this.el.className = 'bm-fish-cv';
    this.ctx = this.el.getContext('2d')!;
    for (let i = 0; i < 60; i++) this.motes.push({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random() * 1.5 });
  }

  /** Fondo común: cielo, agua, rayos, partículas, perfil del fondo, superficie y casco. */
  private frame(prof: Profile, wantX: number, dt: number, night: boolean, maxD = 40): Frame {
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
    let maxBottom = 0;
    for (let x = 0; x <= wantX; x += Math.max(1, wantX / 30)) maxBottom = Math.max(maxBottom, prof.depth(x));
    const wantD = Math.max(6, Math.min(maxBottom + 1.5, maxD));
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
      const b = prof.bottom(x);
      const y0 = Y(prof.depth(x));
      const y1 = Y(prof.depth(x + step));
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

    // Casco del barco (a la izquierda, cortado por el borde): blanco con franja azul, obra viva roja,
    // regala de madera, cabina y contorno de tinta como el resto del juego.
    const bob = Math.sin(this.t * 1.6) * 2 * dpr;
    const hx = X(0) - 30 * dpr;
    // De noche la luz del barco ilumina el agua (ahí se arrima el calamar).
    if (night) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const lg = ctx.createRadialGradient(hx + 10 * dpr, surf, 0, hx + 10 * dpr, surf, Math.min(W, H) * 0.75);
      lg.addColorStop(0, 'rgba(255,230,150,0.32)');
      lg.addColorStop(0.5, 'rgba(120,220,200,0.08)');
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = lg;
      ctx.fillRect(0, surf, W, H - surf);
      ctx.restore();
    }
    // Foco de calamarero: un cono de luz verdosa que baja desde el costado.
    if (this.lamp > 0.01) {
      const k = this.lamp * (0.85 + 0.15 * Math.sin(this.t * 3.1));
      const cx = hx + 26 * dpr;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const cg = ctx.createLinearGradient(0, surf, 0, H);
      const [lr, lg, lb] = this.lampColor.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255));
      // Arriba casi blanco (la bombilla), abajo del color de la luz.
      cg.addColorStop(0, `rgba(${Math.round(lr * 0.6 + 102)},${Math.round(lg * 0.6 + 102)},${Math.round(lb * 0.6 + 102)},${(0.36 * k).toFixed(3)})`);
      cg.addColorStop(0.55, `rgba(${lr},${lg},${lb},${(0.16 * k).toFixed(3)})`);
      cg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(cx - 12 * dpr, surf);
      ctx.lineTo(cx + 12 * dpr, surf);
      ctx.lineTo(cx + W * 0.42, H);
      ctx.lineTo(Math.max(0, cx - W * 0.2), H);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(hx, surf + bob);
    ctx.rotate(Math.sin(this.t * 1.1) * 0.015);
    const ink = '#05070d';
    // Cabina.
    ctx.beginPath();
    ctx.roundRect(-110 * dpr, -40 * dpr, 70 * dpr, 26 * dpr, 4 * dpr);
    ctx.fillStyle = night ? '#d9d2bf' : '#f1ead8';
    ctx.fill();
    ctx.lineWidth = 2 * dpr;
    ctx.strokeStyle = ink;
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
    ctx.strokeStyle = ink;
    ctx.stroke();
    // Regala de madera.
    ctx.beginPath();
    ctx.moveTo(-130 * dpr, -17 * dpr);
    ctx.lineTo(40 * dpr, -20 * dpr);
    ctx.lineWidth = 4 * dpr;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.lineWidth = 2 * dpr;
    ctx.strokeStyle = '#b07a3e';
    ctx.stroke();
    // Farol de la cabina (de noche, encendido).
    if (night) {
      ctx.fillStyle = '#fff6cf';
      ctx.shadowColor = '#ffe08a';
      ctx.shadowBlur = 14 * dpr;
      ctx.beginPath();
      ctx.arc(-74 * dpr, -46 * dpr, 4 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.restore();
    return { W, H, dpr, surf, bob, X, Y };
  }

  /** Jibionera (gambita naranja con corona de púas) en (x, y) píxeles, girada `ang`. */
  private jig(x: number, y: number, ang: number, dpr: number, col = '#ff8a2a') {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = col;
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
  }

  private sqSize(weightG: number, dpr: number) {
    return (10 + Math.min(24, weightG / 18)) * dpr;
  }

  /**
   * Calamar clavado: SIEMPRE por los brazos. Cuelga de la jibionera (jx, jy) con los brazos agarrados
   * a la corona de púas y el manto colgando hacia abajo (con un poco de vaivén).
   */
  private hookedSquid(jx: number, jy: number, weightG: number, excite: number, dpr: number, lean = 0) {
    const size = this.sqSize(weightG, dpr);
    const ang = -Math.PI / 2 + lean + Math.sin(this.t * 2.3 + weightG) * 0.12;
    // Las puntas de los brazos (x local = size) quedan justo en la jibionera.
    this.squid(jx - Math.cos(ang) * size, jy - Math.sin(ang) * size, weightG, 1, excite, dpr, 1, ang);
  }

  /** Calamar visto de lado (dir = 1 mira a la derecha: brazos a la derecha). */
  private squid(qx: number, qy: number, weightG: number, dir: number, excite: number, dpr: number, alpha = 0.92, ang = 0) {
    const ctx = this.ctx;
    const size = this.sqSize(weightG, dpr);
    const ex = excite;
    ctx.save();
    ctx.translate(qx, qy);
    if (ang) ctx.rotate(ang);
    ctx.scale(dir, 1);
    ctx.globalAlpha = alpha;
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

  /** Fondeado: el montaje (3 jibioneras y el plomo al final) colgando del costado. */
  draw(s: FishingSession, dt: number, night: boolean) {
    const f = this.frame(s.spot, Math.max(14, s.jig.x + 6), dt, night);
    const { dpr, surf, bob, X, Y } = f;
    const ctx = this.ctx;
    if (this.pull >= 0 && this.pull < 0.97) this.incoming(s, f);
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
    const mx = (tipPx + jx) / 2;
    const my = Math.max(tipPy, (tipPy + jy) / 2) + sag;
    ctx.quadraticCurveTo(mx, my, jx, jy);
    ctx.stroke();
    if (s.phase === 'idle') return this.squids(s, f);
    // Plomo al final (gota gris) y las tres jibioneras por encima, en la misma línea.
    const d = Math.hypot(jx - tipPx, jy - tipPy) || 1;
    const ux = (tipPx - jx) / d;
    const uy = (tipPy - jy) / d;
    const pxPerM = Math.abs(Y(1) - Y(0));
    // Lance con caña: una sola jibionera al final del hilo, como en costa.
    if (s.rigJigs <= 1) {
      const ang = Math.atan2(jy - tipPy, jx - tipPx) + (s.phase === 'fishing' ? Math.sin(this.t * 2) * 0.1 : 0);
      this.jig(jx, jy, ang, dpr, '#ff8a2a');
      this.squids(s, f, true);
      if ((s.phase === 'fight' || s.phase === 'landing') && s.fight && !s.fight.trash) {
        const sq = s.fight.squid;
        this.hookedSquid(jx + Math.cos(ang) * 10 * dpr, jy + Math.sin(ang) * 10 * dpr, sq.weightG, sq.excite, dpr, 0.25);
      }
      ctx.font = `600 ${12 * dpr}px system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      const lbl = `${Math.max(0, s.jig.y).toFixed(1)} m · ${Math.max(0, s.jig.x).toFixed(0)} m`;
      const lw = ctx.measureText(lbl).width;
      // Pegado al borde derecho, la etiqueta pasa al otro lado de la potera para no cortarse.
      const right = jx + 10 * dpr + lw > ctx.canvas.width - 4 * dpr;
      ctx.textAlign = right ? 'right' : 'left';
      ctx.fillText(lbl, right ? jx - 10 * dpr : jx + 10 * dpr, jy - 8 * dpr);
      return;
    }
    ctx.fillStyle = '#7d8790';
    ctx.beginPath();
    ctx.ellipse(jx, jy, 3.6 * dpr, 5.4 * dpr, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.ellipse(jx - 1.2 * dpr, jy - 1.6 * dpr, 1.2 * dpr, 2 * dpr, 0, 0, Math.PI * 2);
    ctx.fill();
    const cols = ['#ff8a2a', '#ff5fa2', '#7ad35a'];
    const sway = s.phase === 'fishing' ? Math.sin(this.t * 2) * 0.12 : 0;
    const jigs: [number, number][] = [];
    for (let k = 1; k <= 3; k++) {
      const off = Math.min(d * 0.9, k * RIG_GAP * pxPerM);
      // Cada jibionera cuelga de su brazolada, un poco separada de la línea madre.
      const ax = jx + ux * off;
      const ay = jy + uy * off;
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 0.8 * dpr;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + 6 * dpr, ay + 4 * dpr);
      ctx.stroke();
      this.jig(ax + 7 * dpr, ay + 8 * dpr, Math.PI / 2 + sway * (k % 2 ? 1 : -1) - 0.3, dpr, cols[k - 1]);
      // La corona de púas (donde se agarra el calamar) queda en la punta de abajo.
      jigs.push([ax + 7 * dpr, ay + 18 * dpr]);
    }
    this.squids(s, f, true);
    // Clavados (por los brazos): el primero en la jibionera de abajo y, si hay doblete o triplete, en las otras.
    if ((s.phase === 'fight' || s.phase === 'landing') && s.fight) {
      const sq = s.fight.squid;
      if (!s.fight.trash) this.hookedSquid(jigs[0][0], jigs[0][1], sq.weightG, sq.excite, dpr, 0.25);
      s.extraHooked.forEach((g, i) => this.hookedSquid(jigs[i + 1][0], jigs[i + 1][1], g, 0.6, dpr, i % 2 ? 0.35 : -0.15));
    }
    // Profundidad del montaje.
    ctx.font = `600 ${12 * dpr}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.max(0, s.jig.y).toFixed(1)} m`, jx + 10 * dpr, jy + 4 * dpr);
  }

  /** El banco que viene a la luz: siluetas que se acercan desde lo lejos hacia el barco. */
  private incoming(s: FishingSession, f: Frame) {
    const far = this.viewX * (0.3 + 0.75 * (1 - this.pull));
    const a = 0.22 + 0.35 * this.pull;
    for (let i = 0; i < 6; i++) {
      const x = far + (i % 3) * 1.4 + Math.sin(this.t * 0.9 + i * 2.1) * 0.5;
      const d = s.spot.depth(Math.max(0, x));
      const y = d * (0.3 + 0.12 * (i % 3) + 0.06 * Math.sin(this.t * 0.7 + i));
      this.squid(f.X(x), f.Y(y), 90 + 40 * (i % 3), -1, 0.2, f.dpr, a);
    }
  }

  private squids(s: FishingSession, f: Frame, skipHooked = false) {
    for (const q of s.pop.squids) {
      if (skipHooked && q.state === 'hooked') continue;
      const qx = f.X(q.x);
      const qy = f.Y(q.y);
      if (qx < -40 || qx > f.W + 40) continue;
      this.squid(qx, qy, q.weightG, q.vx >= 0 ? 1 : -1, q.excite, f.dpr, q.state === 'hooked' ? 1 : 0.92);
    }
  }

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
    ctx.strokeStyle = c.phase === 'fight' && c.T > c.tune.good[1] ? '#ff6b4a' : 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.3 * dpr;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo((hx + lx) / 2, (hy + ly) / 2 + sag, lx, ly);
    ctx.stroke();
    if (c.phase === 'off') return;
    // Pajarito: plomo con dos alas de alambre y la potera detrás.
    ctx.save();
    ctx.translate(lx, ly);
    ctx.fillStyle = '#8b949c';
    ctx.beginPath();
    ctx.ellipse(0, 0, 6 * dpr, 3 * dpr, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c8d0d6';
    ctx.lineWidth = 1.2 * dpr;
    ctx.beginPath();
    ctx.moveTo(-2 * dpr, 0);
    ctx.lineTo(-10 * dpr, -8 * dpr);
    ctx.moveTo(-2 * dpr, 0);
    ctx.lineTo(-10 * dpr, 7 * dpr);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 0.8 * dpr;
    ctx.beginPath();
    ctx.moveTo(6 * dpr, 0);
    ctx.lineTo(22 * dpr, 2 * dpr);
    ctx.stroke();
    ctx.restore();
    this.jig(lx + 28 * dpr, ly + 2 * dpr, -Math.PI / 2 + Math.sin(this.t * 3) * 0.08, dpr);
    if (c.phase === 'fight' || c.phase === 'landing') {
      // Clavado en la potera: mira hacia el barco y tira hacia atrás.
      const ex = c.mood === 'tira' ? 1 : c.mood === 'aviso' ? 0.6 : 0.2;
      // Clavado por los brazos en la corona de la potera, tirando hacia atrás.
      const jx = lx + 34 * dpr;
      this.squid(jx + this.sqSize(c.weightG, dpr), ly + 3 * dpr, c.weightG, -1, ex, dpr, 1);
      if (c.mood === 'tira') {
        // Chorro de agua del sifón.
        ctx.strokeStyle = 'rgba(220,240,255,0.5)';
        ctx.lineWidth = 1.2 * dpr;
        for (let k = 0; k < 3; k++) {
          const o = ((this.t * 60 + k * 9) % 26) * dpr;
          ctx.beginPath();
          ctx.moveTo(lx + 36 * dpr - o, ly + (k - 1) * 3 * dpr);
          ctx.lineTo(lx + 30 * dpr - o, ly + (k - 1) * 3 * dpr);
          ctx.stroke();
        }
      }
    }
    // Brazas fuera.
    ctx.font = `700 ${12 * dpr}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.textAlign = 'right';
    ctx.fillText(`${(L / 1.83).toFixed(0)} br`, f.W - 10 * dpr, surf + 18 * dpr);
  }
}
