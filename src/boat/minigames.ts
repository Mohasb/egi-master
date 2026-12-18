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
    o.cv.addEventListener('pointerdown', (e) => {
      down = true;
      o.cv.setPointerCapture(e.pointerId);
      setAim(e);
    });
    o.cv.addEventListener('pointermove', (e) => down && setAim(e));
    o.cv.addEventListener('pointerup', () => (down = false));
    const dots = Array.from({ length: 22 }, () => ({ a: rng.range(0, 6.28), r: rng.range(0.2, 1), s: rng.range(0.6, 1.4) }));
    let last = performance.now();
    let wasIn = false;
    const loop = (now: number) => {
      if (!o.box.isConnected) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      g.update(dt);
      const { W, H, dpr } = fit(o.cv);
      const c = o.ctx;
      const bg = c.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#0d2a40');
      bg.addColorStop(1, '#02070d');
      c.fillStyle = bg;
      c.fillRect(0, 0, W, H);
      // Cono de luz desde el barco.
      const ax = g.aim * W;
      const cone = c.createLinearGradient(0, 0, 0, H);
      cone.addColorStop(0, 'rgba(255,236,170,0.55)');
      cone.addColorStop(1, 'rgba(120,255,200,0.04)');
      c.fillStyle = cone;
      c.beginPath();
      c.moveTo(W / 2 - 10 * dpr, 0);
      c.lineTo(W / 2 + 10 * dpr, 0);
      c.lineTo(ax + 0.24 * W, H);
      c.lineTo(ax - 0.24 * W, H);
      c.closePath();
      c.fill();
      // Banco de calamares (puntitos que se mueven en grupo).
      const inC = g.inCone();
      if (inC && !wasIn) vibrate(10);
      wasIn = inC;
      const bx = g.sx * W;
      const by = (0.12 + 0.8 * g.sy) * H;
      for (const d of dots) {
        d.a += dt * d.s;
        const x = bx + Math.cos(d.a) * d.r * 34 * dpr;
        const y = by + Math.sin(d.a * 1.3) * d.r * 16 * dpr;
        c.fillStyle = inC ? 'rgba(255,190,170,0.95)' : 'rgba(255,170,150,0.5)';
        c.beginPath();
        c.ellipse(x, y, 6 * dpr, 2.4 * dpr, Math.cos(d.a) > 0 ? 0 : Math.PI, 0, 6.29);
        c.fill();
      }
      // Barco arriba.
      c.fillStyle = '#e9e2d0';
      c.fillRect(W / 2 - 40 * dpr, 0, 80 * dpr, 8 * dpr);
      const left = Math.max(0, g.dur - g.t);
      o.status.textContent = `${tx('Banco a', 'School at')} ${Math.round(g.sy * 100)} % · ${left.toFixed(0)} s`;
      if (g.done) {
        const sc = g.score();
        o.status.textContent = sc > 0.7 ? tx('¡El banco está bajo el barco!', 'The school is under the boat!') : sc > 0.4 ? tx('El banco ha subido', 'The school came up') : tx('El banco no ha subido', 'The school stayed down');
        setTimeout(() => {
          o.close();
          resolve(sc);
        }, 1100);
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
    o.box.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const r = g.tap();
      if (!r) return;
      vibrate(r === 'good' ? 18 : [40, 30, 40]);
      sfx(r === 'good');
    });
    let last = performance.now();
    const loop = (now: number) => {
      if (!o.box.isConnected) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      g.update(dt);
      const { W, H, dpr } = fit(o.cv);
      const c = o.ctx;
      const bg = c.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#13405c');
      bg.addColorStop(1, '#041320');
      c.fillStyle = bg;
      c.fillRect(0, 0, W, H);
      // Cabo y nasa subiendo.
      const k = g.pulls / g.need;
      const ny = H * (0.9 - 0.7 * k);
      c.strokeStyle = '#e8d9a8';
      c.lineWidth = 3 * dpr;
      c.beginPath();
      c.moveTo(W / 2, 0);
      c.lineTo(W / 2, ny);
      c.stroke();
      c.strokeStyle = '#c9a25a';
      c.lineWidth = 2 * dpr;
      c.strokeRect(W / 2 - 26 * dpr, ny, 52 * dpr, 34 * dpr);
      for (let i = 1; i < 4; i++) {
        c.beginPath();
        c.moveTo(W / 2 - 26 * dpr + i * 13 * dpr, ny);
        c.lineTo(W / 2 - 26 * dpr + i * 13 * dpr, ny + 34 * dpr);
        c.stroke();
      }
      // Barra de ritmo abajo.
      const bx = W * 0.08;
      const bw = W * 0.84;
      const byy = H - 34 * dpr;
      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.fillRect(bx, byy, bw, 18 * dpr);
      c.fillStyle = 'rgba(80,220,140,0.85)';
      c.fillRect(bx + (g.zc - g.zw) * bw, byy, 2 * g.zw * bw, 18 * dpr);
      c.fillStyle = '#ffd56b';
      c.fillRect(bx + g.mark * bw - 3 * dpr, byy - 6 * dpr, 6 * dpr, 30 * dpr);
      o.status.textContent = `${g.pulls}/${g.need} ${tx('brazadas', 'fathoms')} · ${Math.max(0, g.dur - g.t).toFixed(0)} s`;
      if (g.done) {
        o.status.textContent = g.won ? tx('¡Nasa a bordo!', 'Pot on board!') : tx('Se ha escurrido el cabo: la nasa vuelve al fondo', 'The rope slipped: the pot sinks back');
        setTimeout(() => {
          o.close();
          resolve(g.won);
        }, 1000);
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
      if (g.slash(lx, ly, x, y)) vibrate(15);
      lx = x;
      ly = y;
    });
    o.cv.addEventListener('pointerup', () => (lx = -1));
    let last = performance.now();
    let spin = 0;
    const loop = (now: number) => {
      if (!o.box.isConnected) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      g.update(dt);
      const { W, H, dpr } = fit(o.cv);
      const c = o.ctx;
      const S = Math.min(W, H);
      const ox = (W - S) / 2;
      const oy = (H - S) / 2;
      c.fillStyle = '#0b3550';
      c.fillRect(0, 0, W, H);
      // Hélice (tres palas).
      if (g.won) spin += dt * 9;
      c.save();
      c.translate(W / 2, H / 2);
      c.rotate(spin);
      c.fillStyle = '#c2a14a';
      for (let i = 0; i < 3; i++) {
        c.rotate((Math.PI * 2) / 3);
        c.beginPath();
        c.ellipse(0, -S * 0.17, S * 0.07, S * 0.17, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = '#8a7030';
      c.beginPath();
      c.arc(0, 0, S * 0.05, 0, Math.PI * 2);
      c.fill();
      c.restore();
      // Hilos de la red.
      c.lineWidth = 3 * dpr;
      for (const s of g.strands) {
        if (s.cut) continue;
        c.strokeStyle = 'rgba(230,240,200,0.9)';
        c.beginPath();
        c.moveTo(ox + s.x1 * S, oy + s.y1 * S);
        c.lineTo(ox + s.x2 * S, oy + s.y2 * S);
        c.stroke();
      }
      // Aire.
      c.fillStyle = 'rgba(255,255,255,0.15)';
      c.fillRect(W * 0.1, 10 * dpr, W * 0.8, 10 * dpr);
      c.fillStyle = g.air > 0.3 ? '#7fd3ff' : '#ff7a5a';
      c.fillRect(W * 0.1, 10 * dpr, W * 0.8 * g.air, 10 * dpr);
      o.status.textContent = `${tx('Hilos', 'Strands')}: ${g.left} · ${tx('aire', 'air')} ${Math.round(g.air * 100)} %`;
      if (g.done) {
        o.status.textContent = g.won ? tx('¡Hélice limpia!', 'Propeller clear!') : tx('¡Sin aire! Sube a respirar', 'Out of air! Come up for a breath');
        setTimeout(() => {
          o.close();
          resolve(g.won);
        }, 1000);
        return;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}
