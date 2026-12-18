/**
 * Minijuegos del barco (canvas 2D encima de la escena, con una mano):
 *  - Foco de calamarero (de noche, fondeado): llevar el cono de luz encima del banco para que suba
 *    hacia el barco. Cuanto más arriba se queda, más picadas durante un rato.
 *  - Virar la nasa: tirar del cabo a tiempo (cuando la marca pasa por la zona verde) hasta subirla.
 * La lógica (clases LampGame y PotGame) no toca el DOM: se prueba con Vitest.
 */
import { tx } from '../i18n';
import { Rng, clamp } from '../sim/rng';

// ---------------------------------------------------------------- foco

export class LampGame {
  /** Dónde apunta el foco (0..1, a lo ancho). */
  aim = 0.5;
  /** Banco: posición (0..1) y profundidad (1 = fondo, 0 = junto al barco). */
  sx: number;
  sy = 1;
  private svx = 0;
  t = 0;
  readonly dur = 18;
  /** Tiempo con el banco dentro del cono. */
  lit = 0;
  done = false;
  constructor(private rng: Rng) {
    this.sx = rng.range(0.15, 0.85);
  }
  /** ¿El banco está dentro del cono? El cono se abre hacia abajo. */
  inCone(): boolean {
    const half = 0.08 + 0.16 * this.sy;
    return Math.abs(this.sx - this.aim) < half;
  }
  update(dt: number) {
    if (this.done) return;
    this.t += dt;
    // El banco deriva y se escapa de la luz si se le da de golpe.
    this.svx += this.rng.range(-1, 1) * 0.9 * dt - this.svx * 0.6 * dt;
    if (this.inCone() && Math.abs(this.sx - this.aim) < 0.04) this.svx += Math.sign(this.sx - this.aim || 1) * 0.35 * dt;
    this.sx = clamp(this.sx + this.svx * dt, 0.05, 0.95);
    if (this.sx <= 0.05 || this.sx >= 0.95) this.svx *= -0.5;
    if (this.inCone()) {
      this.lit += dt;
      this.sy = Math.max(0.12, this.sy - 0.09 * dt);
    } else this.sy = Math.min(1, this.sy + 0.04 * dt);
    if (this.t >= this.dur) this.done = true;
  }
  /** 0..1: lo cerca que ha quedado el banco (y lo bien que se ha llevado la luz). */
  score(): number {
    return clamp((1 - this.sy) * 0.75 + (this.lit / this.dur) * 0.35, 0, 1);
  }
}

// ---------------------------------------------------------------- nasa

export type PotHit = 'good' | 'miss';
export class PotGame {
  /** Marca que va y viene (0..1). */
  mark = 0;
  private dir = 1;
  speed = 0.9;
  /** Zona buena: centro y medio ancho. */
  zc = 0.5;
  zw = 0.14;
  pulls = 0;
  readonly need = 6;
  misses = 0;
  t = 0;
  readonly dur = 16;
  done = false;
  won = false;
  constructor(private rng: Rng) {
    this.zc = rng.range(0.3, 0.7);
  }
  update(dt: number) {
    if (this.done) return;
    this.t += dt;
    this.mark += this.dir * this.speed * dt;
    if (this.mark > 1) {
      this.mark = 2 - this.mark;
      this.dir = -1;
    } else if (this.mark < 0) {
      this.mark = -this.mark;
      this.dir = 1;
    }
    if (this.t >= this.dur) {
      this.done = true;
      this.won = false;
    }
  }
  tap(): PotHit | null {
    if (this.done) return null;
    if (Math.abs(this.mark - this.zc) <= this.zw) {
      this.pulls++;
      // Cada brazada pesa más: la zona se estrecha y la marca corre más.
      this.zw = Math.max(0.07, this.zw - 0.012);
      this.speed *= 1.1;
      this.zc = this.rng.range(0.2, 0.8);
      if (this.pulls >= this.need) {
        this.done = true;
        this.won = true;
      }
      return 'good';
    }
    this.misses++;
    // Se escurre el cabo: pierdes una brazada.
    this.pulls = Math.max(0, this.pulls - 1);
    return 'miss';
  }
}

export type PotLoot = { kind: 'octopus'; weightG: number } | { kind: 'trash' } | { kind: 'morralla'; coins: number } | { kind: 'empty' };

export function rollPot(rng: Rng, night: number): PotLoot {
  const r = rng.next();
  if (r < 0.34 + 0.08 * night) return { kind: 'octopus', weightG: Math.round(rng.range(500, 2600)) };
  if (r < 0.5) return { kind: 'trash' };
  if (r < 0.86) return { kind: 'morralla', coins: Math.round(rng.range(14, 34)) };
  return { kind: 'empty' };
}

// ---------------------------------------------------------------- DOM

function overlay(root: HTMLElement, title: string, help: string): { box: HTMLDivElement; cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D; close: () => void; status: HTMLElement } {
  const box = document.createElement('div');
  box.className = 'bm-mgame';
  box.innerHTML = `<div class="bm-mg-panel"><b class="bm-mg-title">${title}</b><span class="bm-mg-help">${help}</span><canvas></canvas><span class="bm-mg-status"></span></div>`;
  root.appendChild(box);
  const cv = box.querySelector('canvas')!;
  const ctx = cv.getContext('2d')!;
  return { box, cv, ctx, status: box.querySelector('.bm-mg-status')!, close: () => box.remove() };
}

function fit(cv: HTMLCanvasElement) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.round(cv.clientWidth * dpr);
  const H = Math.round(cv.clientHeight * dpr);
  if (cv.width !== W || cv.height !== H) {
    cv.width = W;
    cv.height = H;
  }
  return { W, H, dpr };
}

/** Rectángulo redondeado (relleno y contorno de tinta, como el resto de la interfaz). */
function pill(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient, ink = 0) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fillStyle = fill;
  c.fill();
  if (ink) {
    c.lineWidth = ink;
    c.strokeStyle = '#05070d';
    c.stroke();
  }
}

/** Texto gordo con contorno de tinta (avisos dentro del lienzo). */
function inkText(c: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, col: string, dpr: number, alpha = 1) {
  c.save();
  c.globalAlpha = alpha;
  c.font = `900 ${size}px Nunito, system-ui, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = 5 * dpr;
  c.strokeStyle = '#05070d';
  c.strokeText(t, x, y);
  c.fillStyle = col;
  c.fillText(t, x, y);
  c.restore();
}

/** Calamar de perfil (manto, aletas, ojo y brazos) para los minijuegos. */
function squidShape(c: CanvasRenderingContext2D, x: number, y: number, s: number, dir: number, t: number, col: string, glow = 0) {
  c.save();
  c.translate(x, y);
  c.scale(dir, 1);
  if (glow > 0) {
    c.shadowColor = 'rgba(255,220,140,0.9)';
    c.shadowBlur = 10 * glow;
  }
  c.strokeStyle = col;
  c.lineWidth = Math.max(1, s * 0.12);
  c.lineCap = 'round';
  for (let k = 0; k < 4; k++) {
    const w = Math.sin(t * 7 + k) * s * 0.12;
    c.beginPath();
    c.moveTo(s * 0.4, 0);
    c.quadraticCurveTo(s * 0.75, (k - 1.5) * s * 0.1 + w, s * 1.05, (k - 1.5) * s * 0.2 + w);
    c.stroke();
  }
  c.fillStyle = col;
  c.beginPath();
  c.moveTo(-s * 0.75, 0);
  c.quadraticCurveTo(-s * 0.2, -s * 0.3, s * 0.45, -s * 0.16);
  c.quadraticCurveTo(s * 0.56, 0, s * 0.45, s * 0.16);
  c.quadraticCurveTo(-s * 0.2, s * 0.3, -s * 0.75, 0);
  c.fill();
  c.beginPath();
  c.moveTo(-s * 0.75, 0);
  c.lineTo(-s * 0.48, -s * 0.26);
  c.lineTo(-s * 0.36, 0);
  c.lineTo(-s * 0.48, s * 0.26);
  c.closePath();
  c.fill();
  c.shadowBlur = 0;
  c.fillStyle = '#10202c';
  c.beginPath();
  c.arc(s * 0.32, -s * 0.04, Math.max(1, s * 0.08), 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** Burbujas que suben (comunes a los minijuegos bajo el agua). */
class Bubbles {
  private b: { x: number; y: number; r: number; v: number }[] = [];
  add(x: number, y: number, n: number, dpr: number) {
    for (let i = 0; i < n; i++) this.b.push({ x: x + (Math.random() - 0.5) * 12 * dpr, y, r: (1.5 + Math.random() * 3.5) * dpr, v: (40 + Math.random() * 60) * dpr });
  }
  draw(c: CanvasRenderingContext2D, dt: number, top: number, t: number) {
    c.strokeStyle = 'rgba(220,245,255,0.75)';
    c.lineWidth = 1.2;
    this.b = this.b.filter((q) => q.y > top);
    for (const q of this.b) {
      q.y -= q.v * dt;
      c.beginPath();
      c.arc(q.x + Math.sin(t * 4 + q.y * 0.05) * 2, q.y, q.r, 0, Math.PI * 2);
      c.stroke();
    }
  }
}

/** Mar visto de lado: cielo arriba, agua con rayos de luz y fondo de roca abajo. */
function seaSide(c: CanvasRenderingContext2D, W: number, H: number, dpr: number, t: number, o: { surf: number; night?: boolean; floor?: number }) {
  const sky = c.createLinearGradient(0, 0, 0, o.surf);
  sky.addColorStop(0, o.night ? '#060b1e' : '#f2b77a');
  sky.addColorStop(1, o.night ? '#1d2c55' : '#ffe1b0');
  c.fillStyle = sky;
  c.fillRect(0, 0, W, o.surf);
  const wg = c.createLinearGradient(0, o.surf, 0, H);
  wg.addColorStop(0, o.night ? '#103a62' : '#1f8fae');
  wg.addColorStop(0.55, o.night ? '#082544' : '#0f5c86');
  wg.addColorStop(1, '#03122a');
  c.fillStyle = wg;
  c.fillRect(0, o.surf, W, H - o.surf);
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) {
    const bx = ((i * 0.27 + t * 0.012) % 1) * W;
    const g = c.createLinearGradient(0, o.surf, 0, H);
    g.addColorStop(0, o.night ? 'rgba(150,200,255,0.06)' : 'rgba(170,235,255,0.12)');
    g.addColorStop(1, 'rgba(170,235,255,0)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(bx, o.surf);
    c.lineTo(bx + 34 * dpr, o.surf);
    c.lineTo(bx + 100 * dpr, H);
    c.lineTo(bx + 14 * dpr, H);
    c.fill();
  }
  c.restore();
  // Superficie ondulada.
  c.strokeStyle = 'rgba(255,255,255,0.8)';
  c.lineWidth = 2 * dpr;
  c.beginPath();
  for (let x = 0; x <= W; x += 6 * dpr) {
    const y = o.surf + Math.sin(x * 0.025 + t * 2.2) * 2.2 * dpr;
    if (x === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.stroke();
  if (o.floor !== undefined) {
    const fy = o.floor;
    c.fillStyle = '#3b3530';
    c.beginPath();
    c.moveTo(0, H);
    for (let x = 0; x <= W; x += 18 * dpr) c.lineTo(x, fy + Math.sin(x * 0.03) * 6 * dpr + Math.sin(x * 0.11) * 3 * dpr);
    c.lineTo(W, H);
    c.fill();
    c.fillStyle = '#5f574e';
    for (let i = 0; i < 6; i++) {
      const rx = ((i * 0.19 + 0.07) % 1) * W;
      c.beginPath();
      c.ellipse(rx, fy + 4 * dpr, (14 + (i % 3) * 7) * dpr, (8 + (i % 2) * 4) * dpr, 0, Math.PI, 0);
      c.fill();
    }
  }
}

/** Casco del barco visto de lado, flotando en la superficie (centrado en cx). */
function hullSide(c: CanvasRenderingContext2D, cx: number, surf: number, w: number, dpr: number, t: number, night = false) {
  const bob = Math.sin(t * 1.6) * 2 * dpr;
  c.save();
  c.translate(cx, surf + bob);
  c.rotate(Math.sin(t * 1.1) * 0.02);
  const h = w * 0.16;
  // Cabina.
  pill(c, -w * 0.12, -h * 1.55, w * 0.26, h * 1.0, 4 * dpr, night ? '#c9c2ad' : '#f1ead8', 2 * dpr);
  pill(c, -w * 0.08, -h * 1.35, w * 0.08, h * 0.45, 2 * dpr, night ? '#ffd56a' : '#7fb2e0', 1.4 * dpr);
  pill(c, w * 0.02, -h * 1.35, w * 0.08, h * 0.45, 2 * dpr, night ? '#ffd56a' : '#7fb2e0', 1.4 * dpr);
  // Casco: blanco con franja azul y obra viva roja.
  c.beginPath();
  c.moveTo(-w / 2, -h * 0.6);
  c.lineTo(w / 2 + w * 0.06, -h * 0.75);
  c.quadraticCurveTo(w / 2, h * 0.5, w * 0.3, h * 0.75);
  c.lineTo(-w * 0.44, h * 0.75);
  c.quadraticCurveTo(-w / 2, h * 0.2, -w / 2, -h * 0.6);
  c.closePath();
  c.fillStyle = '#f4f1ea';
  c.fill();
  c.save();
  c.clip();
  c.fillStyle = '#2b5d8a';
  c.fillRect(-w, -h * 0.25, w * 2, h * 0.2);
  c.fillStyle = '#b8352a';
  c.fillRect(-w, h * 0.22, w * 2, h);
  c.restore();
  c.lineWidth = 2.4 * dpr;
  c.strokeStyle = '#05070d';
  c.stroke();
  c.restore();
}

/** Foco de calamarero: arrastra el dedo a los lados para llevar la luz. Devuelve la nota 0..1. */
export function playLamp(root: HTMLElement, rng: Rng, vibrate: (p: number) => void): Promise<number> {
  return new Promise((resolve) => {
    const g = new LampGame(rng);
    const o = overlay(root, tx('Foco de calamarero', 'Squid lamp'), tx('Arrastra a los lados: lleva la luz encima del banco para que suba al barco', 'Drag sideways: keep the light over the school so it rises to the boat'));
    const setAim = (e: PointerEvent) => {
      const r = o.cv.getBoundingClientRect();
      g.aim = clamp((e.clientX - r.left) / r.width, 0, 1);
    };
    let down = false;
    let touched = false;
    o.cv.addEventListener('pointerdown', (e) => {
      down = true;
      touched = true;
      o.cv.setPointerCapture(e.pointerId);
      setAim(e);
    });
    o.cv.addEventListener('pointermove', (e) => down && setAim(e));
    o.cv.addEventListener('pointerup', () => (down = false));
    const dots = Array.from({ length: 16 }, () => ({ a: rng.range(0, 6.28), r: rng.range(0.15, 1), s: rng.range(0.6, 1.4), z: rng.range(0.7, 1.2) }));
    const stars = Array.from({ length: 30 }, () => ({ x: Math.random(), y: Math.random(), k: Math.random() }));
    const motes = Array.from({ length: 40 }, () => ({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random() }));
    let last = performance.now();
    let wasIn = false;
    let t = 0;
    let shownAim = g.aim;
    const loop = (now: number) => {
      if (!o.box.isConnected) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      g.update(dt);
      const { W, H, dpr } = fit(o.cv);
      const c = o.ctx;
      const surf = H * 0.16;
      seaSide(c, W, H, dpr, t, { surf, night: true });
      // Estrellas y luna.
      for (const s of stars) {
        c.fillStyle = `rgba(255,255,255,${0.35 + 0.5 * Math.abs(Math.sin(t * 1.5 + s.k * 9))})`;
        c.fillRect(s.x * W, s.y * surf * 0.85, 1.6 * dpr, 1.6 * dpr);
      }
      c.fillStyle = '#fff3c4';
      c.beginPath();
      c.arc(W * 0.86, surf * 0.38, 9 * dpr, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#060b1e';
      c.beginPath();
      c.arc(W * 0.86 + 4 * dpr, surf * 0.38 - 2 * dpr, 8 * dpr, 0, Math.PI * 2);
      c.fill();
      // Cono de luz desde el foco del barco.
      shownAim += (g.aim - shownAim) * Math.min(1, dt * 14);
      const ax = shownAim * W;
      const lx = W / 2;
      const ly = surf - 22 * dpr;
      c.save();
      c.globalCompositeOperation = 'lighter';
      const cone = c.createLinearGradient(0, ly, 0, H);
      cone.addColorStop(0, 'rgba(255,236,170,0.6)');
      cone.addColorStop(0.5, 'rgba(255,220,140,0.22)');
      cone.addColorStop(1, 'rgba(120,255,200,0.04)');
      c.fillStyle = cone;
      c.beginPath();
      c.moveTo(lx - 6 * dpr, ly);
      c.lineTo(lx + 6 * dpr, ly);
      c.lineTo(ax + 0.24 * W, H);
      c.lineTo(ax - 0.24 * W, H);
      c.closePath();
      c.fill();
      // Motas que brillan dentro de la luz.
      for (const m of motes) {
        const my = surf + ((m.y + t * 0.02 * m.s) % 1) * (H - surf);
        const k = (my - ly) / (H - ly);
        const cx = lx + (ax - lx) * k;
        const half = 6 * dpr + (0.24 * W - 6 * dpr) * k;
        const mx = cx + (m.x * 2 - 1) * half;
        c.fillStyle = `rgba(255,240,190,${0.5 * m.s})`;
        c.fillRect(mx, my, 1.6 * dpr, 1.6 * dpr);
      }
      c.restore();
      // Banco de calamares.
      const inC = g.inCone();
      if (inC && !wasIn) vibrate(10);
      wasIn = inC;
      const bx = g.sx * W;
      const by = surf + (0.08 + 0.78 * g.sy) * (H - surf);
      for (const d of dots) {
        d.a += dt * d.s;
        const x = bx + Math.cos(d.a) * d.r * 38 * dpr;
        const y = by + Math.sin(d.a * 1.3) * d.r * 18 * dpr;
        c.globalAlpha = inC ? 1 : 0.55;
        squidShape(c, x, y, 13 * dpr * d.z, Math.cos(d.a) > 0 ? -1 : 1, t + d.a, inC ? '#ffc6b4' : '#d88f86', inC ? 1 : 0);
      }
      c.globalAlpha = 1;
      // Barco arriba con el foco encendido.
      hullSide(c, lx, surf, Math.min(W * 0.42, 190 * dpr), dpr, t, true);
      c.fillStyle = '#fff6cf';
      c.shadowColor = '#ffe08a';
      c.shadowBlur = 18 * dpr;
      c.beginPath();
      c.arc(lx, ly, 6 * dpr, 0, Math.PI * 2);
      c.fill();
      c.shadowBlur = 0;
      // Medidor de profundidad del banco (derecha): cuanto más arriba, mejor.
      const gx = W - 22 * dpr;
      const gy0 = surf + 14 * dpr;
      const gh = H - surf - 28 * dpr;
      pill(c, gx - 6 * dpr, gy0, 12 * dpr, gh, 6 * dpr, 'rgba(5,7,13,0.55)', 2 * dpr);
      const fillH = gh * (1 - g.sy);
      const fg = c.createLinearGradient(0, gy0 + gh, 0, gy0);
      fg.addColorStop(0, '#3ddc97');
      fg.addColorStop(1, '#ffd56a');
      if (fillH > 2) pill(c, gx - 4 * dpr, gy0 + gh - fillH, 8 * dpr, fillH, 4 * dpr, fg);
      // Tiempo: barra fina arriba.
      const left = Math.max(0, g.dur - g.t);
      pill(c, 10 * dpr, 8 * dpr, W - 20 * dpr, 6 * dpr, 3 * dpr, 'rgba(255,255,255,0.15)');
      pill(c, 10 * dpr, 8 * dpr, (W - 20 * dpr) * (left / g.dur), 6 * dpr, 3 * dpr, left < 5 ? '#ff7a5a' : '#ffd56a');
      // Pista de cómo se juega hasta que se toca.
      if (!touched) {
        const hx = W / 2 + Math.sin(t * 2.4) * W * 0.22;
        inkText(c, '◀  ▶', hx, H * 0.62, 28 * dpr, '#ffe7b0', dpr, 0.9);
      }
      if (inC && g.sy < 0.98) inkText(c, tx('¡SUBEN!', 'RISING!'), bx, by - 34 * dpr, 20 * dpr, '#ffd56a', dpr, 0.65 + 0.35 * Math.sin(t * 8));
      o.status.textContent = `${tx('Banco a', 'School at')} ${Math.round(g.sy * 100)} % · ${left.toFixed(0)} s`;
      if (g.done) {
        const sc = g.score();
        o.status.textContent =
          sc > 0.7
            ? tx('¡El banco está bajo el barco! Como polillas en una farola', 'The school is under the boat! Like moths round a lamp post')
            : sc > 0.4
              ? tx('El banco ha subido', 'The school came up')
              : tx('El banco no ha subido. Les daba vergüenza', 'The school stayed down. Too shy');
        setTimeout(() => {
          o.close();
          resolve(sc);
        }, 1300);
        return;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}

/** Virar la nasa: toca cuando la marca pasa por la zona verde. Devuelve si se ha subido. */
export function playPot(root: HTMLElement, rng: Rng, vibrate: (p: number | number[]) => void, sfx: (good: boolean) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const g = new PotGame(rng);
    const o = overlay(root, tx('Virar la nasa', 'Haul the pot'), tx('Toca cuando la marca pase por la zona verde: cada acierto sube una brazada', 'Tap when the marker crosses the green zone: each hit hauls a fathom'));
    const pops: { text: string; col: string; t: number }[] = [];
    const bub = new Bubbles();
    let jolt = 0;
    let slip = 0;
    o.box.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const r = g.tap();
      if (!r) return;
      vibrate(r === 'good' ? 18 : [40, 30, 40]);
      sfx(r === 'good');
      if (r === 'good') {
        jolt = 1;
        pops.push({ text: [tx('¡ARRIBA!', 'HEAVE!'), tx('¡BIEN!', 'NICE!'), tx('¡OTRA!', 'AGAIN!')][g.pulls % 3], col: '#3ddc97', t: 0 });
      } else {
        slip = 1;
        pops.push({ text: tx('¡RESBALA!', 'SLIPPING!'), col: '#ff7a5c', t: 0 });
      }
    });
    let last = performance.now();
    let t = 0;
    let shownK = 0;
    const loop = (now: number) => {
      if (!o.box.isConnected) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      g.update(dt);
      const { W, H, dpr } = fit(o.cv);
      const c = o.ctx;
      const surf = H * 0.14;
      const barH = 64 * dpr;
      const floor = H - barH - 26 * dpr;
      seaSide(c, W, H - barH, dpr, t, { surf, floor });
      // La nasa sube a saltos (con un tirón) y resbala con los fallos.
      const k = g.pulls / g.need;
      shownK += (k - shownK) * Math.min(1, dt * 6);
      jolt *= Math.exp(-6 * dt);
      slip *= Math.exp(-4 * dt);
      const cx = W / 2 + Math.sin(t * 9) * 4 * dpr * slip;
      const potW = Math.min(W * 0.3, 110 * dpr);
      const potH = potW * 0.62;
      const ny = floor - potH - (floor - potH - surf - 40 * dpr) * shownK - jolt * 10 * dpr;
      // Cabo desde la borda.
      c.strokeStyle = '#e8d9a8';
      c.lineWidth = 3.4 * dpr;
      c.setLineDash([7 * dpr, 4 * dpr]);
      c.lineDashOffset = -shownK * 120 * dpr;
      c.beginPath();
      c.moveTo(W / 2 + potW * 0.45, surf - 6 * dpr);
      c.quadraticCurveTo(cx + Math.sin(t * 2) * 6 * dpr, (surf + ny) / 2, cx, ny);
      c.stroke();
      c.setLineDash([]);
      // Nasa: jaula de malla con aros, y algo que se mueve dentro.
      c.save();
      c.translate(cx, ny + potH / 2);
      c.rotate(Math.sin(t * 2.2) * 0.06 + slip * 0.2 * Math.sin(t * 20));
      pill(c, -potW / 2, -potH / 2, potW, potH, potH * 0.4, 'rgba(40,70,60,0.55)', 2.6 * dpr);
      c.save();
      c.beginPath();
      c.roundRect(-potW / 2, -potH / 2, potW, potH, potH * 0.4);
      c.clip();
      c.strokeStyle = 'rgba(210,230,200,0.55)';
      c.lineWidth = 1.2 * dpr;
      for (let i = -8; i <= 8; i++) {
        c.beginPath();
        c.moveTo(i * potW * 0.09 - potH, -potH);
        c.lineTo(i * potW * 0.09 + potH, potH);
        c.moveTo(i * potW * 0.09 + potH, -potH);
        c.lineTo(i * potW * 0.09 - potH, potH);
        c.stroke();
      }
      // Ojos misteriosos dentro (¿pulpo? ¿bota?).
      const blink = Math.sin(t * 1.3) > 0.95 ? 0.2 : 1;
      c.fillStyle = '#fff6cf';
      for (const ex of [-0.08, 0.08]) {
        c.beginPath();
        c.ellipse(ex * potW, 0, 4 * dpr, 4 * dpr * blink, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = '#05070d';
      for (const ex of [-0.08, 0.08]) {
        c.beginPath();
        c.arc(ex * potW + Math.sin(t) * 1.5 * dpr, 0.5 * dpr, 1.8 * dpr * blink, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
      c.strokeStyle = '#c9a25a';
      c.lineWidth = 3 * dpr;
      for (const rx of [-0.3, 0, 0.3]) {
        c.beginPath();
        c.moveTo(rx * potW, -potH / 2);
        c.lineTo(rx * potW, potH / 2);
        c.stroke();
      }
      c.restore();
      if (Math.random() < dt * 6) bub.add(cx, ny, 1, dpr);
      if (jolt > 0.95) bub.add(cx, ny + potH, 6, dpr);
      bub.draw(c, dt, surf, t);
      // Barco arriba.
      hullSide(c, W / 2, surf, Math.min(W * 0.55, 230 * dpr), dpr, t);
      // Brazadas (muescas a la izquierda).
      for (let i = 0; i < g.need; i++) {
        const y = floor - 20 * dpr - (i / (g.need - 1)) * (floor - surf - 60 * dpr);
        pill(c, 10 * dpr, y - 6 * dpr, 22 * dpr, 12 * dpr, 6 * dpr, i < g.pulls ? '#3ddc97' : 'rgba(255,255,255,0.15)', 2 * dpr);
      }
      // Barra de ritmo abajo (en su propia franja).
      c.fillStyle = '#0a1826';
      c.fillRect(0, H - barH, W, barH);
      const bx = W * 0.07;
      const bw = W * 0.86;
      const byy = H - barH / 2 - 11 * dpr;
      pill(c, bx, byy, bw, 22 * dpr, 11 * dpr, 'rgba(255,255,255,0.1)', 2.4 * dpr);
      const zg = c.createLinearGradient(0, byy, 0, byy + 22 * dpr);
      zg.addColorStop(0, '#7cf2b8');
      zg.addColorStop(1, '#21a86b');
      c.shadowColor = 'rgba(61,220,151,0.8)';
      c.shadowBlur = 12 * dpr;
      pill(c, bx + (g.zc - g.zw) * bw, byy + 2 * dpr, 2 * g.zw * bw, 18 * dpr, 9 * dpr, zg);
      c.shadowBlur = 0;
      const inZone = Math.abs(g.mark - g.zc) <= g.zw;
      pill(c, bx + g.mark * bw - 5 * dpr, byy - 9 * dpr, 10 * dpr, 40 * dpr, 5 * dpr, inZone ? '#fff6cf' : '#ffd56a', 2.4 * dpr);
      // Avisos que saltan al tocar.
      for (const p of pops) {
        p.t += dt;
        const a = 1 - p.t / 0.9;
        if (a > 0) inkText(c, p.text, W / 2, H * 0.42 - p.t * 50 * dpr, (26 + 10 * Math.max(0, 0.2 - p.t) * 5) * dpr, p.col, dpr, a);
      }
      while (pops.length && pops[0].t > 0.9) pops.shift();
      o.status.textContent = `${g.pulls}/${g.need} ${tx('brazadas', 'fathoms')} · ${Math.max(0, g.dur - g.t).toFixed(0)} s`;
      if (g.done) {
        o.status.textContent = g.won ? tx('¡Nasa a bordo!', 'Pot on board!') : tx('Se ha escurrido el cabo: la nasa vuelve al fondo (y algo se ríe dentro)', 'The rope slipped: the pot sinks back (and something inside is laughing)');
        setTimeout(() => {
          o.close();
          resolve(g.won);
        }, 1100);
        return;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}

// ---------------------------------------------------------------- hélice enredada

type Seg = { x1: number; y1: number; x2: number; y2: number; cut: boolean };

function crosses(a: Seg, px: number, py: number, qx: number, qy: number): boolean {
  const d = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d1 = d(a.x1, a.y1, a.x2, a.y2, px, py);
  const d2 = d(a.x1, a.y1, a.x2, a.y2, qx, qy);
  const d3 = d(px, py, qx, qy, a.x1, a.y1);
  const d4 = d(px, py, qx, qy, a.x2, a.y2);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** Bucear a limpiar la hélice: corta con el cuchillo (deslizando) los hilos de red antes de quedarte sin aire. */
export class PropGame {
  strands: Seg[] = [];
  air = 1;
  readonly airSecs = 15;
  done = false;
  won = false;
  constructor(rng: Rng, n = 7) {
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI);
      const r = rng.range(0.28, 0.42);
      const cx = 0.5 + rng.range(-0.08, 0.08);
      const cy = 0.5 + rng.range(-0.08, 0.08);
      this.strands.push({ x1: cx - Math.cos(a) * r, y1: cy - Math.sin(a) * r, x2: cx + Math.cos(a) * r, y2: cy + Math.sin(a) * r, cut: false });
    }
  }
  get left() {
    return this.strands.filter((s) => !s.cut).length;
  }
  /** Un tajo del punto p al q (coordenadas 0..1). Devuelve cuántos hilos ha cortado. */
  slash(px: number, py: number, qx: number, qy: number): number {
    if (this.done) return 0;
    let n = 0;
    for (const s of this.strands) if (!s.cut && crosses(s, px, py, qx, qy)) {
      s.cut = true;
      n++;
    }
    if (!this.left) {
      this.done = true;
      this.won = true;
    }
    return n;
  }
  update(dt: number) {
    if (this.done) return;
    this.air -= dt / this.airSecs;
    if (this.air <= 0) {
      this.air = 0;
      this.done = true;
      this.won = false;
    }
  }
}

/** Limpiar la hélice tú mismo (gratis). Devuelve si lo has conseguido. */
export function playProp(root: HTMLElement, rng: Rng, vibrate: (p: number | number[]) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const g = new PropGame(rng);
    const o = overlay(root, tx('Limpia la hélice', 'Clear the propeller'), tx('Desliza el dedo para cortar los hilos de la red antes de quedarte sin aire', 'Swipe to cut the net strands before you run out of air'));
    let lx = -1;
    let ly = -1;
    const trail: { x: number; y: number; t: number }[] = [];
    const snips: { x: number; y: number; vx: number; vy: number; t: number }[] = [];
    const bub = new Bubbles();
    const pt = (e: PointerEvent) => {
      const r = o.cv.getBoundingClientRect();
      return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
    };
    o.cv.addEventListener('pointerdown', (e) => {
      o.cv.setPointerCapture(e.pointerId);
      [lx, ly] = pt(e);
    });
    o.cv.addEventListener('pointermove', (e) => {
      if (lx < 0) return;
      const [x, y] = pt(e);
      trail.push({ x, y, t: 0 });
      const n = g.slash(lx, ly, x, y);
      if (n) {
        vibrate(15);
        for (let i = 0; i < 6 * n; i++) snips.push({ x, y, vx: (Math.random() - 0.5) * 0.6, vy: (Math.random() - 0.5) * 0.6, t: 0 });
      }
      lx = x;
      ly = y;
    });
    o.cv.addEventListener('pointerup', () => (lx = -1));
    let last = performance.now();
    let spin = 0;
    let t = 0;
    const loop = (now: number) => {
      if (!o.box.isConnected) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      g.update(dt);
      const { W, H, dpr } = fit(o.cv);
      const c = o.ctx;
      const S = Math.min(W, H);
      const ox = (W - S) / 2;
      const oy = (H - S) / 2;
      // Bajo el casco: agua turbia con rayos.
      const bg = c.createRadialGradient(W / 2, H * 0.3, 0, W / 2, H / 2, Math.max(W, H) * 0.8);
      bg.addColorStop(0, '#1c6a8c');
      bg.addColorStop(1, '#04192b');
      c.fillStyle = bg;
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#0b1c2b';
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(W, 0);
      c.lineTo(W, H * 0.12);
      c.quadraticCurveTo(W / 2, H * 0.2, 0, H * 0.12);
      c.fill();
      // Eje y hélice (tres palas con contorno).
      c.strokeStyle = '#8a7030';
      c.lineWidth = 8 * dpr;
      c.beginPath();
      c.moveTo(W / 2, H * 0.16);
      c.lineTo(W / 2, H / 2);
      c.stroke();
      if (g.won) spin += dt * 12;
      else spin += dt * 0.3 * Math.sin(t * 3);
      c.save();
      c.translate(W / 2, H / 2);
      c.rotate(spin);
      for (let i = 0; i < 3; i++) {
        c.rotate((Math.PI * 2) / 3);
        const pg = c.createLinearGradient(-S * 0.08, 0, S * 0.08, 0);
        pg.addColorStop(0, '#f0d27a');
        pg.addColorStop(1, '#a8862e');
        c.fillStyle = pg;
        c.strokeStyle = '#05070d';
        c.lineWidth = 2.4 * dpr;
        c.beginPath();
        c.ellipse(0, -S * 0.17, S * 0.075, S * 0.17, 0.25, 0, Math.PI * 2);
        c.fill();
        c.stroke();
      }
      c.fillStyle = '#c2a14a';
      c.beginPath();
      c.arc(0, 0, S * 0.055, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.restore();
      // Hilos de la red: verdosos, con nudos.
      for (const s of g.strands) {
        if (s.cut) continue;
        const x1 = ox + s.x1 * S;
        const y1 = oy + s.y1 * S;
        const x2 = ox + s.x2 * S;
        const y2 = oy + s.y2 * S;
        const mx = (x1 + x2) / 2 + Math.sin(t * 2 + x1) * 6 * dpr;
        const my = (y1 + y2) / 2 + Math.cos(t * 2 + y1) * 6 * dpr;
        c.strokeStyle = '#05070d';
        c.lineWidth = 5 * dpr;
        c.beginPath();
        c.moveTo(x1, y1);
        c.quadraticCurveTo(mx, my, x2, y2);
        c.stroke();
        c.strokeStyle = '#c8e6a0';
        c.lineWidth = 2.6 * dpr;
        c.stroke();
        c.fillStyle = '#e8f6c8';
        for (const k of [0.25, 0.5, 0.75]) {
          const qx = (1 - k) * (1 - k) * x1 + 2 * (1 - k) * k * mx + k * k * x2;
          const qy = (1 - k) * (1 - k) * y1 + 2 * (1 - k) * k * my + k * k * y2;
          c.beginPath();
          c.arc(qx, qy, 3 * dpr, 0, Math.PI * 2);
          c.fill();
        }
      }
      // Estela del cuchillo.
      for (const p of trail) p.t += dt;
      while (trail.length && trail[0].t > 0.25) trail.shift();
      if (trail.length > 1) {
        c.lineCap = 'round';
        for (let i = 1; i < trail.length; i++) {
          const a = 1 - trail[i].t / 0.25;
          c.strokeStyle = `rgba(255,255,255,${0.85 * a})`;
          c.lineWidth = 6 * dpr * a;
          c.beginPath();
          c.moveTo(trail[i - 1].x * W, trail[i - 1].y * H);
          c.lineTo(trail[i].x * W, trail[i].y * H);
          c.stroke();
        }
      }
      // Trocitos de red cortada.
      c.fillStyle = '#c8e6a0';
      for (const p of snips) {
        p.t += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt + 0.1 * dt;
        c.globalAlpha = Math.max(0, 1 - p.t / 0.8);
        c.fillRect(p.x * W, p.y * H, 4 * dpr, 2 * dpr);
      }
      c.globalAlpha = 1;
      while (snips.length && snips[0].t > 0.8) snips.shift();
      // Burbujas del buzo (más deprisa cuando falta aire).
      if (Math.random() < dt * (g.air < 0.3 ? 10 : 4)) bub.add(W * 0.12 + Math.random() * W * 0.76, H, 2, dpr);
      bub.draw(c, dt, 0, t);
      // Aire: botella con barra.
      const low = g.air < 0.3;
      pill(c, W * 0.1, 10 * dpr, W * 0.8, 14 * dpr, 7 * dpr, 'rgba(5,7,13,0.55)', 2 * dpr);
      if (g.air > 0.01) pill(c, W * 0.1 + 2 * dpr, 12 * dpr, (W * 0.8 - 4 * dpr) * g.air, 10 * dpr, 5 * dpr, low ? (Math.sin(t * 12) > 0 ? '#ff7a5a' : '#ffb09a') : '#7fd3ff');
      inkText(c, tx('AIRE', 'AIR'), W * 0.1 + 26 * dpr, 17 * dpr, 11 * dpr, '#fff', dpr);
      if (low) {
        const vg = c.createRadialGradient(W / 2, H / 2, S * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
        vg.addColorStop(0, 'rgba(255,60,40,0)');
        vg.addColorStop(1, `rgba(255,60,40,${0.25 + 0.15 * Math.sin(t * 10)})`);
        c.fillStyle = vg;
        c.fillRect(0, 0, W, H);
      }
      o.status.textContent = `${tx('Hilos', 'Strands')}: ${g.left} · ${tx('aire', 'air')} ${Math.round(g.air * 100)} %`;
      if (g.done) {
        o.status.textContent = g.won ? tx('¡Hélice limpia! Ni Jacques Cousteau', 'Propeller clear! Jacques Cousteau who?') : tx('¡Sin aire! Sube a respirar (y a pensar)', 'Out of air! Come up for a breath (and a think)');
        setTimeout(() => {
          o.close();
          resolve(g.won);
        }, 1100);
        return;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}
