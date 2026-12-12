import type { Conditions } from '../sim/conditions';
import { windName } from '../sim/conditions';
import type { Spot } from '../sim/spot';
import { QUAY_PLACES, QUAY_LAMPS, SEAM, currentScene, placeInfo } from '../sim/quay';
import { tx } from '../i18n';

/** Bajos de piedra (igual que en la escena 3D) y la boya. */
const SHOALS = [
  { x: -17, z: 21, r: 3.6 },
  { x: 19, z: 33, r: 3.2 },
];
const BUOY = { x: 9, z: 32 };
const X0 = -26;
const X1 = 28;
const Z0 = -6;
const Z1 = 46;

interface Particle {
  x: number;
  z: number;
  age: number;
}

/**
 * Vista aérea del puerto para elegir dónde ponerse: se ve hacia dónde va la corriente,
 * de dónde sopla el viento, las piedras, los vecinos y dónde se junta el pasto.
 */
export class SpotPicker {
  private root = document.getElementById('spotPicker')!;
  private canvas = document.getElementById('spotCanvas') as HTMLCanvasElement;
  private ctx = this.canvas.getContext('2d')!;
  private raf = 0;
  private sel = 2;
  private cond!: Conditions;
  private spot!: Spot;
  private npcs: number[] = [];
  private current = 0;
  private parts: Particle[] = [];
  private onPick: ((x: number) => void) | null = null;
  private onClose: (() => void) | null = null;
  private last = 0;
  private seed = 1;

  constructor() {
    this.canvas.addEventListener('pointerdown', (e) => {
      const r = this.canvas.getBoundingClientRect();
      const x = X0 + ((e.clientX - r.left) / r.width) * (X1 - X0);
      let best = 0;
      QUAY_PLACES.forEach((p, i) => {
        if (Math.abs(p.x - x) < Math.abs(QUAY_PLACES[best].x - x)) best = i;
      });
      this.select(best);
    });
    document.getElementById('spGo')!.addEventListener('click', () => {
      const cb = this.onPick;
      this.close();
      cb?.(QUAY_PLACES[this.sel].x);
    });
    document.getElementById('spCancel')!.addEventListener('click', () => {
      const cb = this.onClose;
      this.close();
      cb?.();
    });
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(o: { cond: Conditions; spot: Spot; npcs: number[]; current: number; onPick: (x: number) => void; onClose?: () => void }) {
    this.cond = o.cond;
    this.spot = o.spot;
    this.npcs = o.npcs;
    this.current = o.current;
    this.onPick = o.onPick;
    this.onClose = o.onClose ?? null;
    let best = 0;
    QUAY_PLACES.forEach((p, i) => {
      if (Math.abs(p.x - o.current) < Math.abs(QUAY_PLACES[best].x - o.current)) best = i;
    });
    this.root.classList.remove('hidden');
    this.parts = [];
    for (let i = 0; i < 70; i++) this.parts.push({ x: X0 + this.rand() * (X1 - X0), z: 1 + this.rand() * (Z1 - 1), age: this.rand() * 4 });
    this.select(best);
    const w = windName(o.cond.windFrom);
    document.getElementById('spWind')!.innerHTML = `<i class="sw"></i>${tx('Viento', 'Wind')} <b>${w}</b> ${o.cond.windKn.toFixed(0)} kn`;
    document.getElementById('spCur')!.innerHTML = `<i class="sc"></i>${tx('Corriente', 'Current')} <b>${o.cond.currentKn.toFixed(1)} kn</b>`;
    this.last = performance.now();
    cancelAnimationFrame(this.raf);
    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - this.last) / 1000);
      this.last = t;
      this.draw(dt, t / 1000);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  close() {
    this.root.classList.add('hidden');
    cancelAnimationFrame(this.raf);
  }

  private rand() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  private select(i: number) {
    this.sel = i;
    const p = QUAY_PLACES[i];
    const info = placeInfo(p.x, this.cond, this.spot);
    document.getElementById('spName')!.textContent = `${i + 1}. ${p.name}`;
    document.getElementById('spHints')!.innerHTML = info.hints.map((h) => `<li>${h}</li>`).join('');
  }

  private draw(dt: number, t: number) {
    const cv = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(cv.clientWidth * dpr);
    const H = Math.round(cv.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const g = this.ctx;
    // Escala uniforme: el mapa cabe entero y queda centrado.
    const s = Math.min(W / (X1 - X0), H / (Z1 - Z0));
    const ox = (W - s * (X1 - X0)) / 2;
    const oy = (H - s * (Z1 - Z0)) / 2;
    const px = (x: number) => ox + (x - X0) * s;
    const py = (z: number) => oy + (Z1 - z) * s;
    const c = this.cond;
    const night = c.night;

    // Agua: más clara junto al muelle.
    const sea = g.createLinearGradient(0, py(Z1), 0, py(0));
    sea.addColorStop(0, night > 0.5 ? '#06182a' : '#0f4d6e');
    sea.addColorStop(1, night > 0.5 ? '#0b2f45' : '#2a8a9a');
    g.fillStyle = '#071521';
    g.fillRect(0, 0, W, H);
    g.fillStyle = sea;
    g.fillRect(px(X0), py(Z1), (X1 - X0) * s, Z1 * s);
    // Cuadrícula de carta náutica.
    g.strokeStyle = 'rgba(255,255,255,0.05)';
    g.lineWidth = 1;
    for (let z = 10; z < Z1; z += 10) {
      g.beginPath();
      g.moveTo(px(X0), py(z));
      g.lineTo(px(X1), py(z));
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.font = `${10 * dpr}px system-ui`;
      g.fillText(`${z} m`, px(X0) + 4 * dpr, py(z) - 3 * dpr);
    }

    // Luz de las farolas sobre el agua (de noche).
    if (night > 0.2) {
      for (const lx of QUAY_LAMPS) {
        if (lx < X0 || lx > X1) continue;
        const rg = g.createRadialGradient(px(lx), py(0), 0, px(lx), py(0), 9 * s);
        rg.addColorStop(0, `rgba(255,200,120,${0.35 * night})`);
        rg.addColorStop(1, 'rgba(255,200,120,0)');
        g.fillStyle = rg;
        g.fillRect(px(lx) - 9 * s, py(9), 18 * s, 9 * s);
      }
    }

    // Línea de corriente (espuma).
    const cur = currentScene(c, this.spot);
    if (c.currentKn > 0.15) {
      g.strokeStyle = 'rgba(230,245,255,0.18)';
      g.lineWidth = 3 * dpr;
      g.setLineDash([6 * dpr, 8 * dpr]);
      g.beginPath();
      g.moveTo(px(SEAM.x - cur.x * 30), py(SEAM.z - cur.z * 30));
      g.lineTo(px(SEAM.x + cur.x * 30), py(SEAM.z + cur.z * 30));
      g.stroke();
      g.setLineDash([]);
    }

    // Partículas de corriente: rayitas que avanzan hacia donde va el agua.
    const sp = 1.2 + c.currentKn * 9;
    g.lineCap = 'round';
    for (const p of this.parts) {
      p.x += cur.x * sp * dt;
      p.z += cur.z * sp * dt;
      p.age += dt;
      if (p.x < X0 || p.x > X1 || p.z < 0.5 || p.z > Z1 || p.age > 4) {
        p.x = X0 + this.rand() * (X1 - X0);
        p.z = 1 + this.rand() * (Z1 - 1);
        p.age = 0;
      }
      // Flechitas (no rayas, que parecían lluvia).
      const a = Math.min(1, p.age * 2) * Math.min(1, (4 - p.age) * 2) * (0.2 + Math.min(0.35, c.currentKn * 0.5));
      const hx = px(p.x);
      const hy = py(p.z);
      const ang = Math.atan2(-cur.z, cur.x);
      g.save();
      g.translate(hx, hy);
      g.rotate(ang);
      g.strokeStyle = `rgba(190,230,255,${a})`;
      g.lineWidth = 1.5 * dpr;
      g.beginPath();
      g.moveTo(-5 * dpr, -3.5 * dpr);
      g.lineTo(0, 0);
      g.lineTo(-5 * dpr, 3.5 * dpr);
      g.stroke();
      g.restore();
    }

    // Bajos de piedra y boya.
    for (const r of SHOALS) {
      g.fillStyle = 'rgba(30,25,22,0.85)';
      for (let k = 0; k < 7; k++) {
        const a = k * 0.9 + r.x;
        const d = (k % 3) * r.r * 0.3;
        g.beginPath();
        g.arc(px(r.x + Math.cos(a) * d), py(r.z + Math.sin(a) * d), (r.r * 0.45 + (k % 2) * 0.5) * s, 0, Math.PI * 2);
        g.fill();
      }
      g.strokeStyle = 'rgba(255,120,90,0.6)';
      g.setLineDash([3 * dpr, 4 * dpr]);
      g.lineWidth = 1.5 * dpr;
      g.beginPath();
      g.arc(px(r.x), py(r.z), (r.r + 1.5) * s, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = 'rgba(255,170,150,0.9)';
      g.font = `700 ${10 * dpr}px system-ui`;
      g.textAlign = 'center';
      g.fillText(tx('piedras', 'rocks'), px(r.x), py(r.z - r.r - 2.6));
    }
    g.fillStyle = '#e8462c';
    g.beginPath();
    g.arc(px(BUOY.x), py(BUOY.z), 0.7 * s, 0, Math.PI * 2);
    g.fill();

    // Pasto: bancos de pececillos plateados que brillan donde mejor está el puesto.
    QUAY_PLACES.forEach((pl, i) => {
      const info = placeInfo(pl.x, c, this.spot);
      const n = Math.round(Math.max(0, info.score - 0.72) * 40);
      for (let k = 0; k < n; k++) {
        const a = k * 2.399 + i;
        const d = 1 + (k % 5) * 0.9;
        const x = pl.x + Math.cos(a + t * 0.6) * d * 0.9 + cur.x * 2;
        const z = 6 + Math.sin(a + t * 0.5) * d * 0.7 + i * 0.3;
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * 3 + k));
        g.fillStyle = `rgba(225,245,255,${0.8 * tw})`;
        g.beginPath();
        g.ellipse(px(x), py(z), 2.6 * dpr, 1.2 * dpr, a, 0, Math.PI * 2);
        g.fill();
      }
    });

    // Muelle.
    g.fillStyle = '#8d8a83';
    g.fillRect(px(X0), py(0), (X1 - X0) * s, -Z0 * s);
    g.fillStyle = '#6f6c66';
    g.fillRect(px(X0), py(0), (X1 - X0) * s, 0.6 * s);
    for (const lx of QUAY_LAMPS) {
      if (lx < X0 || lx > X1) continue;
      g.fillStyle = night > 0.3 ? '#ffd27a' : '#3a3a3a';
      g.beginPath();
      g.arc(px(lx), py(-1.2), 0.55 * s, 0, Math.PI * 2);
      g.fill();
    }
    // Vecinos.
    for (const nx of this.npcs) {
      g.fillStyle = '#3d4a52';
      g.beginPath();
      g.arc(px(nx), py(-0.8), 0.9 * s, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.font = `600 ${9 * dpr}px system-ui`;
      g.textAlign = 'center';
      g.fillText(tx('vecino', 'angler'), px(nx), py(-3.6));
    }
    // Puestos.
    QUAY_PLACES.forEach((pl, i) => {
      const on = i === this.sel;
      const here = Math.abs(pl.x - this.current) < 0.6;
      const r = (on ? 1.6 : 1.25) * s;
      g.fillStyle = on ? '#ffc94d' : here ? '#4fd1a5' : 'rgba(255,255,255,0.85)';
      g.beginPath();
      g.arc(px(pl.x), py(-1.8), r, 0, Math.PI * 2);
      g.fill();
      if (on) {
        g.strokeStyle = 'rgba(255,201,77,0.6)';
        g.lineWidth = 2 * dpr;
        g.beginPath();
        g.arc(px(pl.x), py(-1.8), r + (2 + Math.sin(t * 4)) * dpr, 0, Math.PI * 2);
        g.stroke();
        // Abanico de lance.
        const fan = g.createRadialGradient(px(pl.x), py(0), 0, px(pl.x), py(0), 40 * s);
        fan.addColorStop(0, 'rgba(255,201,77,0.18)');
        fan.addColorStop(1, 'rgba(255,201,77,0)');
        g.fillStyle = fan;
        g.beginPath();
        g.moveTo(px(pl.x), py(0));
        g.arc(px(pl.x), py(0), 40 * s, -Math.PI / 2 - 0.85, -Math.PI / 2 + 0.85);
        g.closePath();
        g.fill();
      }
      g.fillStyle = '#1b1206';
      g.font = `800 ${11 * dpr}px system-ui`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(i + 1), px(pl.x), py(-1.8));
      g.textBaseline = 'alphabetic';
    });

    // Rosa de los vientos: flecha hacia donde sopla.
    const rel = ((c.windFrom + 180 - this.spot.facing) * Math.PI) / 180;
    const cx = W - 34 * dpr;
    const cy = 34 * dpr;
    g.fillStyle = 'rgba(8,20,30,0.7)';
    g.beginPath();
    g.arc(cx, cy, 24 * dpr, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,201,77,0.8)';
    g.lineWidth = 1.5 * dpr;
    g.stroke();
    g.save();
    g.translate(cx, cy);
    g.rotate(rel);
    const L = 15 * dpr * (0.6 + Math.min(1, c.windKn / 15) * 0.4);
    g.strokeStyle = '#fff';
    g.lineWidth = 3 * dpr;
    g.beginPath();
    g.moveTo(0, L);
    g.lineTo(0, -L);
    g.stroke();
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(0, -L - 5 * dpr);
    g.lineTo(-5 * dpr, -L + 3 * dpr);
    g.lineTo(5 * dpr, -L + 3 * dpr);
    g.fill();
    g.restore();
    g.textAlign = 'left';
  }
}
