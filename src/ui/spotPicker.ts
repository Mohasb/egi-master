import type { Conditions } from '../sim/conditions';
import { windName } from '../sim/conditions';
import { PORT_SPOT } from '../sim/spot';
import { PLACES, ARMS, WALK_HALF, QUAY_LAMPS, SEAM, currentScene, placeInfo, type Place, type PlaceInfo } from '../sim/quay';
import { tx } from '../i18n';

/** Bajos de piedra (igual que en la escena 3D) y la boya. */
const SHOALS = [
  { x: -17, z: 21, r: 3.6 },
  { x: 19, z: 33, r: 3.2 },
];
const BUOY = { x: 9, z: 32 };
// Todo el puerto: del espigón del faro verde al del faro rojo.
const X0 = -64;
const X1 = 86;
const Z0 = -8;
const Z1 = 152;
/** Separación del marcador respecto al borde (px CSS), para que los de dentro y fuera no se pisen. */
const MARK_OFF = 15;
/** Distancia máxima (px CSS) para dar por tocado un puesto. */
const HIT = 34;
/** Flecha de volver (mismo trazo que los iconos del juego). */
const BACK_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12H5M11 5.5L4.5 12l6.5 6.5"/></svg>';

interface Particle {
  x: number;
  z: number;
  age: number;
}

/** Recorrido del puerto de punta a punta: faro verde → muelle → faro rojo. */
function pathPos(p: Place): number {
  if (p.side === 'muelle') return p.x;
  const arm = p.id.startsWith('verde') ? ARMS[0] : ARMS[1];
  let along = 0;
  let best = Infinity;
  let acc = 0;
  for (let i = 0; i < arm.pts.length - 1; i++) {
    const [ax, az] = arm.pts[i];
    const [bx, bz] = arm.pts[i + 1];
    const vx = bx - ax;
    const vz = bz - az;
    const L = Math.hypot(vx, vz);
    const t = Math.max(0, Math.min(1, ((p.x - ax) * vx + (p.z - az) * vz) / (L * L)));
    const d = Math.hypot(p.x - (ax + vx * t), p.z - (az + vz * t));
    if (d < best) {
      best = d;
      along = acc + t * L;
    }
    acc += L;
  }
  // Mismo punto del espigón: primero el de dentro.
  const tie = p.side === 'bahia' ? 0 : 0.5;
  return arm.id === 'verde' ? -1000 - along - tie : 1000 + along + tie;
}

const SIDE_LABEL: Record<Place['side'], () => string> = {
  muelle: () => tx('Muelle', 'Quay'),
  bahia: () => tx('Dentro del puerto', 'Inside the harbour'),
  mar: () => tx('Mar abierto', 'Open sea'),
  punta: () => tx('Punta', 'Point'),
  cala: () => tx('Cala', 'Cove'),
  roca: () => tx('Punta rocosa', 'Rocky point'),
};

/**
 * Vista aérea de todo el puerto para elegir dónde ponerse: el muelle y los dos espigones,
 * por dentro y por fuera. Se ve hacia dónde va la corriente, de dónde sopla el viento,
 * las piedras, los vecinos y dónde se junta el pasto.
 */
export class SpotPicker {
  private root = document.getElementById('spotPicker')!;
  private canvas = document.getElementById('spotCanvas') as HTMLCanvasElement;
  private ctx = this.canvas.getContext('2d')!;
  private raf = 0;
  /** Puestos en orden de punta a punta. */
  private order: Place[] = [...PLACES].sort((a, b) => pathPos(a) - pathPos(b));
  private infos = new Map<string, PlaceInfo>();
  private sel = 0;
  private cond!: Conditions;
  private npcs: number[] = [];
  private current: Place | null = null;
  private parts: Particle[] = [];
  private onPick: ((p: Place) => void) | null = null;
  private onClose: (() => void) | null = null;
  private onMap: (() => void) | null = null;
  private onBack: (() => void) | null = null;
  private last = 0;
  private seed = 1;
  /** Transformación del último dibujo (px CSS). */
  private view = { s: 1, ox: 0, oy: 0 };

  constructor() {
    this.canvas.addEventListener('pointerdown', (e) => {
      const r = this.canvas.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      let best = -1;
      let bd = HIT;
      this.order.forEach((p, i) => {
        const [x, y] = this.markAt(p);
        const d = Math.hypot(x - mx, y - my);
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      if (best >= 0) this.select(best);
    });
    document.getElementById('spPrev')!.addEventListener('click', () => this.select((this.sel - 1 + this.order.length) % this.order.length));
    document.getElementById('spNext')!.addEventListener('click', () => this.select((this.sel + 1) % this.order.length));
    document.getElementById('spGo')!.addEventListener('click', () => {
      const cb = this.onPick;
      const p = this.order[this.sel];
      this.close();
      cb?.(p);
    });
    // Un solo botón atrás (redondo, arriba a la izquierda): «Volver» y «Mapa costa» llevaban
    // al mismo sitio, el mapa de la costa (desde ahí también se cierra y se vuelve a pescar).
    const back = document.getElementById('spCancel')!;
    back.className = 'sp-back';
    back.removeAttribute('data-en');
    back.innerHTML = BACK_ICON;
    back.title = tx('Volver al mapa', 'Back to the map');
    back.setAttribute('aria-label', back.title);
    this.root.appendChild(back);
    back.addEventListener('click', () => {
      const cb = this.onBack ?? this.onMap ?? this.onClose;
      this.close();
      cb?.();
    });
    document.getElementById('spMap')?.remove();
    // Viento y corriente van en el panel: sobre el mapa tapaban las marcas de profundidad.
    const legend = this.root.querySelector('.sp-legend');
    const panel = this.root.querySelector('.sp-panel');
    if (legend && panel) panel.prepend(legend);
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(o: { cond: Conditions; npcs: number[]; current: Place; onPick: (p: Place) => void; onClose?: () => void; onMap?: () => void; onBack?: () => void }) {
    this.onMap = o.onMap ?? null;
    this.onBack = o.onBack ?? null;
    this.cond = o.cond;
    this.npcs = o.npcs;
    this.current = o.current;
    this.onPick = o.onPick;
    this.onClose = o.onClose ?? null;
    this.infos.clear();
    for (const p of PLACES) this.infos.set(p.id, placeInfo(p, o.cond));
    this.root.classList.remove('hidden');
    this.parts = [];
    for (let i = 0; i < 160; i++) this.parts.push(this.spawn(this.rand() * 4));
    // Fuera del puerto se empieza por el puesto central del muelle.
    const cur = this.order.findIndex((p) => p.id === o.current.id);
    this.select(cur >= 0 ? cur : Math.max(0, this.order.findIndex((p) => p.id === 'puerto-darsena')));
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

  private spawn(age = 0): Particle {
    return { x: X0 + this.rand() * (X1 - X0), z: 1 + this.rand() * (Z1 - 1), age };
  }

  /** Posición del marcador en px CSS (desplazado hacia el agua a la que mira el puesto). */
  private markAt(p: Place): [number, number] {
    const { s, ox, oy } = this.view;
    return [ox + (p.x - X0) * s + Math.sin(p.yaw) * MARK_OFF, oy + (Z1 - p.z) * s - Math.cos(p.yaw) * MARK_OFF];
  }

  private select(i: number) {
    this.sel = i;
    const p = this.order[i];
    const info = this.infos.get(p.id) ?? placeInfo(p, this.cond);
    document.getElementById('spName')!.textContent = `${i + 1}. ${p.name}`;
    const side = document.getElementById('spSide')!;
    side.textContent = SIDE_LABEL[p.side]();
    side.className = `sp-side ${p.side}`;
    document.getElementById('spHints')!.innerHTML = info.hints.map((h) => `<li>${h}</li>`).join('');
  }

  private draw(dt: number, t: number) {
    const cv = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = cv.clientWidth;
    const ch = cv.clientHeight;
    const W = Math.round(cw * dpr);
    const H = Math.round(ch * dpr);
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const g = this.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Escala uniforme: el puerto cabe entero y queda centrado.
    const s = Math.min(cw / (X1 - X0), ch / (Z1 - Z0));
    const ox = (cw - s * (X1 - X0)) / 2;
    const oy = (ch - s * (Z1 - Z0)) / 2;
    this.view = { s, ox, oy };
    const px = (x: number) => ox + (x - X0) * s;
    const py = (z: number) => oy + (Z1 - z) * s;
    const c = this.cond;
    const night = c.night;

    // Mar: más oscuro hacia fuera.
    g.fillStyle = '#071521';
    g.fillRect(0, 0, cw, ch);
    const sea = g.createLinearGradient(0, py(Z1), 0, py(0));
    sea.addColorStop(0, night > 0.5 ? '#041220' : '#0b3d5c');
    sea.addColorStop(1, night > 0.5 ? '#0b2f45' : '#2a8a9a');
    g.fillStyle = sea;
    g.fillRect(px(X0), py(Z1), (X1 - X0) * s, Z1 * s);
    // Cuadrícula de carta náutica.
    g.strokeStyle = 'rgba(255,255,255,0.05)';
    g.lineWidth = 1;
    g.font = '10px system-ui';
    for (let z = 25; z < Z1; z += 25) {
      g.beginPath();
      g.moveTo(px(X0), py(z));
      g.lineTo(px(X1), py(z));
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.textAlign = 'left';
      g.fillText(`${z} m`, px(X0) + 4, py(z) - 3);
    }

    // Luz de las farolas sobre el agua (de noche).
    if (night > 0.2) {
      for (const lx of QUAY_LAMPS) {
        const rg = g.createRadialGradient(px(lx), py(0), 0, px(lx), py(0), 9 * s);
        rg.addColorStop(0, `rgba(255,200,120,${0.35 * night})`);
        rg.addColorStop(1, 'rgba(255,200,120,0)');
        g.fillStyle = rg;
        g.fillRect(px(lx) - 9 * s, py(9), 18 * s, 9 * s);
      }
    }

    // Línea de corriente (espuma).
    const cur = currentScene(c);
    if (c.currentKn > 0.15) {
      g.strokeStyle = 'rgba(230,245,255,0.18)';
      g.lineWidth = 3;
      g.setLineDash([6, 8]);
      g.beginPath();
      g.moveTo(px(SEAM.x - cur.x * 30), py(SEAM.z - cur.z * 30));
      g.lineTo(px(SEAM.x + cur.x * 30), py(SEAM.z + cur.z * 30));
      g.stroke();
      g.setLineDash([]);
    }

    // Corriente: flechitas que avanzan hacia donde va el agua (más rápida fuera que dentro).
    const ang = Math.atan2(-cur.z, cur.x);
    g.lineCap = 'round';
    for (const p of this.parts) {
      const outside = p.z > 120 || p.x < -44 || p.x > 64;
      const sp = (1.2 + c.currentKn * 9) * (outside ? 2.2 : 1);
      p.x += cur.x * sp * dt;
      p.z += cur.z * sp * dt;
      p.age += dt;
      if (p.x < X0 || p.x > X1 || p.z < 0.5 || p.z > Z1 || p.age > 4) Object.assign(p, this.spawn());
      const a = Math.min(1, p.age * 2) * Math.min(1, (4 - p.age) * 2) * (0.2 + Math.min(0.35, c.currentKn * 0.5));
      g.save();
      g.translate(px(p.x), py(p.z));
      g.rotate(ang);
      g.strokeStyle = `rgba(190,230,255,${a})`;
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(-5, -3.5);
      g.lineTo(0, 0);
      g.lineTo(-5, 3.5);
      g.stroke();
      g.restore();
    }

    // Bajos de piedra y boya.
    for (const r of SHOALS) {
      g.fillStyle = 'rgba(30,25,22,0.85)';
      g.beginPath();
      g.arc(px(r.x), py(r.z), Math.max(4, r.r * s), 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(255,120,90,0.6)';
      g.setLineDash([3, 4]);
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(px(r.x), py(r.z), Math.max(7, (r.r + 1.5) * s), 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
    }
    g.fillStyle = '#e8462c';
    g.beginPath();
    g.arc(px(BUOY.x), py(BUOY.z), 3, 0, Math.PI * 2);
    g.fill();

    // Pasto: pececillos plateados frente a los puestos buenos.
    this.order.forEach((pl, i) => {
      const info = this.infos.get(pl.id)!;
      const n = Math.round(Math.max(0, info.overall - 0.9) * 22);
      const [mx, my] = this.markAt(pl);
      const fx = Math.sin(pl.yaw);
      const fy = -Math.cos(pl.yaw);
      for (let k = 0; k < n; k++) {
        const a = k * 2.399 + i;
        const d = 3 + (k % 4) * 2.5;
        const x = mx + fx * 14 + Math.cos(a + t * 0.6) * d;
        const y = my + fy * 14 + Math.sin(a + t * 0.5) * d * 0.7;
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * 3 + k));
        g.fillStyle = `rgba(225,245,255,${0.85 * tw})`;
        g.beginPath();
        g.ellipse(x, y, 2.4, 1.1, a, 0, Math.PI * 2);
        g.fill();
      }
    });

    // Muelle.
    g.fillStyle = '#8d8a83';
    g.fillRect(px(X0), py(0), (X1 - X0) * s, -Z0 * s);
    g.fillStyle = '#6f6c66';
    g.fillRect(px(X0), py(0), (X1 - X0) * s, Math.max(1.5, 0.6 * s));
    for (const lx of QUAY_LAMPS) {
      g.fillStyle = night > 0.3 ? '#ffd27a' : '#3a3a3a';
      g.beginPath();
      g.arc(px(lx), py(-2), 2.2, 0, Math.PI * 2);
      g.fill();
    }
    // Espigones: escollera (piedras) y paseo de hormigón encima.
    g.lineJoin = 'round';
    g.lineCap = 'round';
    for (const arm of ARMS) {
      const path = () => {
        g.beginPath();
        arm.pts.forEach(([x, z], k) => (k ? g.lineTo(px(x), py(z)) : g.moveTo(px(x), py(z))));
      };
      path();
      g.strokeStyle = '#3b3631';
      g.lineWidth = Math.max(9, (WALK_HALF * 2 + 6) * s);
      g.stroke();
      path();
      g.strokeStyle = '#9c978e';
      g.lineWidth = Math.max(4, WALK_HALF * 2 * s);
      g.stroke();
      // Faro.
      const L = arm.light;
      const col = arm.id === 'verde' ? '58,200,110' : '235,70,60';
      const blink = 0.5 + 0.5 * Math.sin(t * (arm.id === 'verde' ? 2.2 : 1.7));
      const halo = g.createRadialGradient(px(L.x), py(L.z), 0, px(L.x), py(L.z), 22);
      halo.addColorStop(0, `rgba(${col},${0.25 + 0.45 * blink * Math.max(0.4, night)})`);
      halo.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = halo;
      g.beginPath();
      g.arc(px(L.x), py(L.z), 22, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = `rgb(${col})`;
      g.strokeStyle = '#fff';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(px(L.x), py(L.z), 5, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    // Rótulos de zona.
    g.font = '700 11px system-ui';
    g.textAlign = 'center';
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillText(tx('DÁRSENA', 'HARBOUR'), px(10), py(62));
    g.fillStyle = 'rgba(255,255,255,0.4)';
    g.fillText(tx('MAR ABIERTO', 'OPEN SEA'), px(10), py(146));
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.font = '700 10px system-ui';
    g.fillText(tx('MUELLE', 'QUAY'), px(10), py(-5) + 3);

    // Vecinos.
    for (const nx of this.npcs) {
      g.fillStyle = '#3d4a52';
      g.strokeStyle = 'rgba(255,255,255,0.7)';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(px(nx), py(-1), 4, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }

    // Puestos: círculos grandes, fáciles de tocar.
    const sel = this.order[this.sel];
    this.order.forEach((pl, i) => {
      const on = pl === sel;
      const here = this.current?.id === pl.id;
      const [mx, my] = this.markAt(pl);
      // Pie del puesto (donde se pone el pescador) unido al marcador.
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(px(pl.x), py(pl.z));
      g.lineTo(mx, my);
      g.stroke();
      if (on) {
        // Abanico de lance en la dirección en que mira el puesto.
        const R = 34 * s + 30;
        const dir = Math.atan2(-Math.cos(pl.yaw), Math.sin(pl.yaw));
        const fan = g.createRadialGradient(mx, my, 0, mx, my, R);
        fan.addColorStop(0, 'rgba(255,201,77,0.3)');
        fan.addColorStop(1, 'rgba(255,201,77,0)');
        g.fillStyle = fan;
        g.beginPath();
        g.moveTo(mx, my);
        g.arc(mx, my, R, dir - 0.8, dir + 0.8);
        g.closePath();
        g.fill();
      }
      const r = on ? 11 : 9;
      const base = pl.side === 'muelle' ? '#f2efe8' : pl.side === 'bahia' ? '#8fe3d0' : pl.side === 'punta' ? '#ffb38a' : '#8cc8ff';
      g.fillStyle = on ? '#ffc94d' : here ? '#4fd1a5' : base;
      g.strokeStyle = on ? '#fff' : 'rgba(8,20,30,0.8)';
      g.lineWidth = on ? 2.5 : 1.5;
      g.beginPath();
      g.arc(mx, my, r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      if (on) {
        g.strokeStyle = 'rgba(255,201,77,0.7)';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(mx, my, r + 4 + Math.sin(t * 4) * 2, 0, Math.PI * 2);
        g.stroke();
      }
      g.fillStyle = '#1b1206';
      g.font = `800 ${on ? 11 : 10}px system-ui`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(i + 1), mx, my + 0.5);
      g.textBaseline = 'alphabetic';
    });

    // Rosa de los vientos: flecha hacia donde sopla (el mapa está orientado como el muelle).
    const rel = ((c.windFrom + 180 - PORT_SPOT.facing) * Math.PI) / 180;
    const cx = cw - 30;
    const cy = 30;
    g.fillStyle = 'rgba(8,20,30,0.7)';
    g.beginPath();
    g.arc(cx, cy, 22, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,201,77,0.8)';
    g.lineWidth = 1.5;
    g.stroke();
    g.save();
    g.translate(cx, cy);
    g.rotate(rel);
    const L = 14 * (0.6 + Math.min(1, c.windKn / 15) * 0.4);
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, L);
    g.lineTo(0, -L);
    g.stroke();
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(0, -L - 5);
    g.lineTo(-5, -L + 3);
    g.lineTo(5, -L + 3);
    g.fill();
    g.restore();
    g.textAlign = 'left';
  }
}
