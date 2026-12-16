import type { FishingSession } from '../sim/fishing';
import type { Knowledge } from '../sim/knowledge';
import { BIN } from '../sim/knowledge';
import { lampLight } from '../sim/spot';
import { Rng } from '../sim/rng';
import { drawEgi } from '../ui/egiArt';
import { tx as tr } from '../i18n';


interface Bait {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/**
 * Visor único: arriba, la jibionera bajo el agua (sube con los tirones, planea al caer);
 * abajo, una franja tipo sonda con el perfil del sitio, tus marcas y dónde estás.
 * Solo se dibuja lo que el pescador conoce: el fondo aparece donde has tocado, las piedras
 * y algueros cuando te enganchas o sacas algas. Los calamares no se ven (solo el clavado).
 */
export class VisorView {
  private ctx: CanvasRenderingContext2D;
  private bait: Bait[] = [];
  private snow: { x: number; y: number; s: number }[] = [];
  private inks: { x: number; y: number; r: number; a: number }[] = [];
  private t = 0;
  private camX = 10;
  private camY = 2;
  /** Tamaño en CSS px, leído con ResizeObserver: leer clientWidth cada fotograma fuerza un recálculo del diseño. */
  private cssW = 0;
  private cssH = 0;
  /** El visor se dibuja a 30 fps como mucho: ahorra CPU y no se nota. */
  private acc = 0;
  /** Franja de sonda: lo que no cambia (fondo conocido, cuadrícula, cabos) en un lienzo aparte. */
  private stripCache: HTMLCanvasElement | null = null;
  private stripKey = -1;
  private known = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.cssW = canvas.clientWidth;
    this.cssH = canvas.clientHeight;
    if (typeof ResizeObserver !== 'undefined')
      new ResizeObserver((ents) => {
        const r = ents[0].contentRect;
        this.cssW = r.width;
        this.cssH = r.height;
      }).observe(canvas);
    const r = new Rng(77);
    for (let i = 0; i < 40; i++) this.bait.push({ x: r.range(3, 15), y: r.range(0.5, 3), vx: 0, vy: 0 });
    for (let i = 0; i < 50; i++) this.snow.push({ x: r.next(), y: r.next(), s: r.range(0.5, 1.8) });
  }

  private resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(this.cssW * dpr);
    const h = Math.round(this.cssH * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  ink(x: number, y: number) {
    for (let i = 0; i < 6; i++) this.inks.push({ x: x + (Math.random() - 0.5) * 0.4, y: y + (Math.random() - 0.5) * 0.3, r: 0.1, a: 0.9 });
  }

  draw(dt: number, s: FishingSession, k: Knowledge) {
    this.acc += dt;
    // Oculto (HUD con display:none → tamaño 0) o pestaña en segundo plano: no se dibuja nada.
    if (this.acc < 1 / 31 || this.cssW === 0 || this.cssH === 0 || document.hidden) return;
    dt = Math.min(0.1, this.acc);
    this.acc = 0;
    this.resize();
    this.t += dt;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const stripH = Math.round(H * 0.27);
    const mainH = H - stripH;
    this.drawMain(dt, s, k, W, mainH);
    this.drawStrip(s, k, W, mainH, stripH);
  }

  // ---------------------------------------------------------------- vista bajo el agua

  private drawMain(dt: number, s: FishingSession, k: Knowledge, W: number, H: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    const scale = H / 4.2;
    const c = s.cond;
    const day = 1 - c.night;
    const inWater = s.phase === 'fishing' || s.phase === 'fight';
    const tx = inWater ? s.jig.x : Math.max(4, s.jig.x);
    const ty = inWater ? s.jig.y : 1.2;
    const kk = 1 - Math.exp(-4 * dt);
    this.camX += (tx - this.camX) * kk;
    this.camY += (ty - this.camY) * kk;
    const cx = this.camX;
    const cy = Math.max(this.camY, 1.6);
    const sx = (x: number) => W / 2 + (x - cx) * scale;
    const sy = (y: number) => H / 2 + (y - cy) * scale;

    // Agua.
    const lamp = lampLight(s.spot, cx, cy) * c.night;
    const g = ctx.createLinearGradient(0, sy(0), 0, sy(12));
    const top = mix([12, 40, 60], [40, 150, 170], day * (0.5 + 0.5 * c.clarity));
    const bot = mix([3, 10, 20], [10, 70, 90], day * c.clarity);
    g.addColorStop(0, rgb(mix(top, [120, 110, 70], lamp * 0.6)));
    g.addColorStop(1, rgb(bot));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    if (day > 0.3 || lamp > 0.1) {
      ctx.save();
      ctx.globalAlpha = Math.max(day * 0.12, lamp * 0.2);
      ctx.fillStyle = day > 0.3 ? '#e8ffff' : '#ffd890';
      for (let i = 0; i < 5; i++) {
        const x0 = ((i * W) / 4 + Math.sin(this.t * 0.3 + i) * 30) % W;
        ctx.beginPath();
        ctx.moveTo(x0, sy(0));
        ctx.lineTo(x0 + 40, sy(0));
        ctx.lineTo(x0 - 40, H);
        ctx.lineTo(x0 - 110, H);
        ctx.fill();
      }
      ctx.restore();
    }

    // Superficie.
    if (sy(0) > -10) {
      ctx.fillStyle = rgb(mix([10, 20, 35], [150, 200, 220], day));
      ctx.fillRect(0, 0, W, Math.max(0, sy(0)));
      ctx.strokeStyle = `rgba(255,255,255,${0.25 + 0.3 * day})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 6) {
        const wx = cx + (x - W / 2) / scale;
        const yy = sy(0) + Math.sin(wx * 3 + this.t * 2) * 2;
        if (x === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }

    // Partículas en suspensión.
    ctx.fillStyle = `rgba(220,240,255,${0.25 + 0.2 * day})`;
    for (const p of this.snow) {
      const px = (((p.x * W - cx * scale * 0.5) % W) + W) % W;
      const py = (((p.y * H - cy * scale * 0.5 + this.t * 6 * p.s) % H) + H) % H;
      ctx.fillRect(px, py, p.s * 1.5, p.s * 1.5);
    }

    // Cabos de fondeo: de la boya al muerto del fondo (ojo, que se lía la jibionera).
    ctx.strokeStyle = `rgba(214,180,100,${0.55 + 0.3 * day})`;
    ctx.lineWidth = Math.max(1.5, scale * 0.03);
    for (const r of s.ropes) {
      const d = s.spot.depth(r);
      if (sx(r) < -20 || sx(r) > W + 20) continue;
      ctx.beginPath();
      for (let k2 = 0; k2 <= 10; k2++) {
        const y = (k2 / 10) * d;
        const x = r + Math.sin((k2 / 10) * Math.PI) * 0.35 + Math.sin(this.t * 1.2 + k2) * 0.03;
        if (k2 === 0) ctx.moveTo(sx(x), sy(y));
        else ctx.lineTo(sx(x), sy(y));
      }
      ctx.stroke();
      ctx.fillStyle = '#5a5650';
      ctx.fillRect(sx(r) - scale * 0.3, sy(d) - scale * 0.25, scale * 0.6, scale * 0.3);
    }

    // Un banco de pececillos que pasa de vez en cuando (de día).
    if (day > 0.25) {
      const per = 26;
      const ph = (this.t % per) / per;
      const dir = Math.floor(this.t / per) % 2 ? 1 : -1;
      const bx = cx + dir * (ph * 2 - 1) * (W / scale / 2 + 3);
      const by = 1.2 + 1.2 * Math.sin(Math.floor(this.t / per) * 2.3) + 0.3;
      ctx.fillStyle = `rgba(225,238,245,${0.55 * day})`;
      for (let i = 0; i < 14; i++) {
        const fx = bx + Math.sin(i * 2.4) * 0.8 + Math.sin(this.t * 1.3 + i) * 0.1;
        const fy = by + Math.cos(i * 1.7) * 0.35;
        ctx.beginPath();
        ctx.ellipse(sx(fx), sy(fy), scale * 0.09, scale * 0.025, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Pasto bajo las farolas (se ve desde el muelle de noche).
    if (c.night > 0.5) {
      this.updateBait(dt, s);
      ctx.fillStyle = `rgba(210,225,235,${0.4 + 0.4 * lamp})`;
      for (const b of this.bait) {
        const px = sx(b.x);
        const py = sy(b.y);
        if (px < -10 || px > W + 10 || py < -10 || py > H + 10) continue;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(Math.atan2(b.vy, b.vx));
        ctx.beginPath();
        ctx.ellipse(0, 0, scale * 0.06, scale * 0.015, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Fondo: SOLO lo que conoces.
    const x0 = cx - W / 2 / scale - 1;
    const x1 = cx + W / 2 / scale + 1;
    const sand = rgb(mix([40, 38, 34], [150, 140, 115], day * 0.8 + lamp * 0.3));
    let open = false;
    ctx.fillStyle = sand;
    for (let x = Math.floor(x0 / BIN) * BIN; x <= x1 + BIN; x += BIN) {
      const d = k.depthAt(x);
      if (d === null) {
        if (open) {
          ctx.lineTo(sx(x), H + 5);
          ctx.closePath();
          ctx.fill();
          open = false;
        }
        continue;
      }
      if (!open) {
        ctx.beginPath();
        ctx.moveTo(sx(x), H + 5);
        open = true;
      }
      ctx.lineTo(sx(x), sy(d));
      ctx.lineTo(sx(x + BIN), sy(d));
    }
    if (open) {
      ctx.lineTo(sx(x1 + BIN), H + 5);
      ctx.closePath();
      ctx.fill();
    }
    // Piedras y algueros descubiertos.
    for (let x = Math.floor(x0 / BIN) * BIN; x <= x1; x += BIN) {
      const f = k.featureAt(x);
      const d = k.depthAt(x);
      if (!f || d === null) continue;
      const by = sy(d);
      if (f === 'roca') {
        ctx.fillStyle = rgb(mix([30, 30, 34], [95, 92, 88], day + lamp * 0.3));
        const r = scale * (0.16 + 0.1 * Math.abs(Math.sin(x * 7.1)));
        ctx.beginPath();
        ctx.ellipse(sx(x + BIN / 2), by, r * 1.3, r, 0, Math.PI, 0);
        ctx.fill();
      } else {
        ctx.strokeStyle = rgb(mix([15, 40, 20], [50, 120, 60], day + lamp * 0.3));
        ctx.lineWidth = Math.max(1.5, scale * 0.03);
        for (let j = 0; j < 3; j++) {
          const bx = sx(x + j * 0.15);
          const sway = Math.sin(this.t * 1.2 + x * 2 + j) * scale * 0.08;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.quadraticCurveTo(bx + sway * 0.5, by - scale * 0.25, bx + sway, by - scale * (0.45 + 0.1 * j));
          ctx.stroke();
        }
      }
    }

    // Tinta.
    for (const ink of this.inks) {
      ink.r += dt * 0.35;
      ink.a -= dt * 0.25;
      ctx.fillStyle = `rgba(10,8,15,${Math.max(0, ink.a)})`;
      ctx.beginPath();
      ctx.arc(sx(ink.x), sy(ink.y), ink.r * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    let live = 0;
    for (const i of this.inks) if (i.a > 0) this.inks[live++] = i;
    this.inks.length = live;

    // El calamar solo se ve cuando ya está clavado.
    if (s.fight) {
      // Clavado SIEMPRE por los brazos: las puntas en la corona de la jibionera, el manto hacia fuera.
      const q = s.fight.squid;
      this.drawSquid(ctx, sx(s.jig.x), sy(s.jig.y), scale, q.weightG, 1, 1, true, true);
    }

    if (inWater || s.phase === 'landing') {
      const jx = sx(s.jig.x);
      const jy = sy(s.jig.y);
      const lead = s.tackle.leaderLen;
      // La línea cuelga según el hilo que sobre: con mucha comba se ve claramente (y en ámbar).
      const total = Math.hypot(s.tip.x - s.jig.x, s.tip.y - s.jig.y) || 1;
      const slack = s.phase === 'fight' || s.phase === 'landing' ? 0 : s.slack;
      const sag = Math.min(4, slack * 0.7);
      const ptX = (t: number) => s.jig.x + (s.tip.x - s.jig.x) * t;
      const ptY = (t: number) => s.jig.y + (s.tip.y - s.jig.y) * t + sag * 4 * t * (1 - t);
      const tk = Math.min(1, lead / total);
      const kx = ptX(tk);
      const ky = ptY(tk);
      const loose = slack > 1;
      ctx.lineWidth = loose ? 1.6 : 1;
      ctx.strokeStyle = 'rgba(220,240,255,0.3)';
      ctx.beginPath();
      ctx.moveTo(jx, jy);
      for (let i = 1; i <= 8; i++) {
        const t = (tk * i) / 8;
        ctx.lineTo(sx(ptX(t)), sy(Math.max(0, ptY(t))));
      }
      ctx.stroke();
      ctx.strokeStyle = loose ? 'rgba(255,196,90,0.85)' : 'rgba(200,255,150,0.6)';
      ctx.beginPath();
      ctx.moveTo(sx(kx), sy(ky));
      for (let i = 1; i <= 24; i++) {
        const t = tk + ((1 - tk) * i) / 24;
        ctx.lineTo(sx(ptX(t)), sy(Math.max(0, ptY(t))));
      }
      ctx.stroke();
      ctx.lineWidth = 1;
      if (ky > 0) {
        const gl = ctx.createRadialGradient(sx(kx), sy(ky), 0, sx(kx), sy(ky), scale * 0.25);
        gl.addColorStop(0, `rgba(140,255,140,${0.4 + 0.5 * c.night})`);
        gl.addColorStop(1, 'rgba(140,255,140,0)');
        ctx.fillStyle = gl;
        ctx.fillRect(sx(kx) - scale * 0.3, sy(ky) - scale * 0.3, scale * 0.6, scale * 0.6);
      }
      if (s.phase !== 'fight' && s.phase !== 'landing') this.drawJig(ctx, jx, jy, scale, s);
      if (s.snag) {
        ctx.fillStyle = '#ff4d6d';
        ctx.font = `900 ${Math.round(H * 0.16)}px system-ui, sans-serif`;
        ctx.fillText('!', jx + scale * 0.25, jy - scale * 0.1);
      }
    }

    // Datos.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, 0, W, H * 0.17);
    ctx.fillStyle = '#fff';
    const fs = Math.round(H * 0.12);
    ctx.font = `800 ${fs}px system-ui, sans-serif`;
    const dist = inWater ? `${s.jig.x.toFixed(0)} m` : '— m';
    const depth = inWater ? `${Math.max(0, s.jig.y).toFixed(1)} m` : '';
    ctx.fillText(`↔ ${dist}   ↓ ${depth}`, 8, fs * 1.05);
    ctx.textAlign = 'right';
    let state = '';
    if (s.snag) state = s.snag.kind === 'roca' ? tr('ENROCADA', 'SNAGGED') : s.snag.kind === 'cabo' ? tr('EN EL CABO', 'ON THE ROPE') : tr('EN EL ALGUERO', 'IN THE WEED');
    else if (s.phase === 'fishing') state = s.onBottom ? tr('en el fondo', 'on bottom') : s.reel > 0.05 ? tr('recogiendo', 'reeling') : tr(`cae ${Math.floor(s.fallT)} s`, `sinking ${Math.floor(s.fallT)} s`);
    else if (s.phase === 'fight') state = tr('¡clavado!', 'hooked!');
    if (s.weed && !s.snag) state += tr(' · algas', ' · weed');
    ctx.fillStyle = s.snag ? '#ff8fa3' : '#cfe';
    ctx.fillText(state, W - 8, fs * 1.05);
    // Corriente: flecha según hacia dónde arrastra la jibionera (fuera / hacia el muelle).
    const ckn = s.cond.currentKn;
    if (ckn > 0.15) {
      const along = s.currentAlong();
      const fs2 = Math.round(fs * 0.8);
      ctx.font = `700 ${fs2}px system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(220,240,255,0.85)';
      const arrow = Math.abs(along) < 0.05 ? tr('de lado', 'across') : along > 0 ? '→' : '←';
      ctx.fillText(tr(`corriente ${arrow} ${ckn.toFixed(1)} kn`, `current ${arrow} ${ckn.toFixed(1)} kn`), W - 8, H * 0.17 + fs2 * 1.2);
    }
    ctx.textAlign = 'left';
    ctx.restore();
  }

  // ---------------------------------------------------------------- franja de sonda

  /** Firma barata de lo que se conoce del fondo (sin asignaciones): si cambia, se rehace la franja fija. */
  private stripSignature(s: FishingSession, k: Knowledge, W: number, H: number): number {
    const d = k.data.depth;
    const f = k.data.feature;
    let h = (W * 7919 + H * 104729 + Math.round(s.spot.maxCast * 10)) | 0;
    let known = 0;
    for (let i = 0; i < d.length; i++) {
      const v = d[i];
      if (v !== null) known++;
      h = (Math.imul(h, 31) + (v === null ? 0 : 1 + Math.round(v * 10) + (f[i] === 'roca' ? 7000 : f[i] === 'posidonia' ? 13000 : 0))) | 0;
    }
    for (const r of s.ropes) h = (Math.imul(h, 31) + Math.round(r * 100)) | 0;
    this.known = d.length ? Math.round((known / d.length) * 100) : 0;
    return h;
  }

  private drawStrip(s: FishingSession, k: Knowledge, W: number, y0: number, H: number) {
    const ctx = this.ctx;
    const maxX = s.spot.maxCast + 5;
    const sx = (x: number) => (x / maxX) * W;
    const key = this.stripSignature(s, k, W, H);
    if (!this.stripCache || key !== this.stripKey || s.spot !== this.stripSpot) {
      this.stripKey = key;
      this.stripSpot = s.spot;
      this.stripCache ??= document.createElement('canvas');
      this.stripCache.width = W;
      this.stripCache.height = H;
      this.drawStripStatic(this.stripCache.getContext('2d')!, s, k, W, H);
    }
    ctx.drawImage(this.stripCache, 0, y0);
    const maxD = this.stripMaxD;
    const sy = (d: number) => y0 + 3 + (d / maxD) * (H - 6);

    // Vista actual.
    if (s.phase === 'fishing' || s.phase === 'fight') {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx(this.camX - 5), y0 + 1, sx(10), H - 2);
    }

    // Marcas de capturas.
    ctx.strokeStyle = '#ff4d6d';
    ctx.lineWidth = 2;
    for (const m of k.data.marks) {
      const x = sx(m.x);
      const y = sy(m.depth);
      ctx.beginPath();
      ctx.moveTo(x - 4, y - 4);
      ctx.lineTo(x + 4, y + 4);
      ctx.moveTo(x + 4, y - 4);
      ctx.lineTo(x - 4, y + 4);
      ctx.stroke();
    }

    if (s.phase === 'fishing' || s.phase === 'fight' || s.phase === 'landing') {
      ctx.fillStyle = s.snag ? '#ff4d6d' : '#7dffb0';
      ctx.beginPath();
      ctx.arc(sx(s.jig.x), sy(Math.max(0, s.jig.y)), Math.max(3, H * 0.09), 0, Math.PI * 2);
      ctx.fill();
    }

    if (this.known < 3) {
      ctx.fillStyle = 'rgba(160,200,220,0.7)';
      ctx.font = `700 ${Math.round(H * 0.28)}px system-ui, sans-serif`;
      ctx.fillText(tr('Fondo desconocido', 'Unknown bottom'), 8, y0 + H * 0.62);
    }
  }

  private stripMaxD = 1;
  private stripSpot: unknown = null;

  /** Parte fija de la franja (en su propio lienzo, con y0 = 0). */
  private drawStripStatic(ctx: CanvasRenderingContext2D, s: FishingSession, k: Knowledge, W: number, H: number) {
    const y0 = 0;
    const maxX = s.spot.maxCast + 5;
    let maxD = 0;
    for (let x = 0; x <= maxX; x += 2) maxD = Math.max(maxD, s.spot.depth(x));
    maxD += 1;
    this.stripMaxD = maxD;
    const sx = (x: number) => (x / maxX) * W;
    const sy = (d: number) => y0 + 3 + (d / maxD) * (H - 6);

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#04121c';
    ctx.fillRect(0, y0, W, H);
    ctx.strokeStyle = 'rgba(80,160,200,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y0 + 0.5);
    ctx.lineTo(W, y0 + 0.5);
    ctx.stroke();
    for (let x = 10; x < maxX; x += 10) {
      ctx.beginPath();
      ctx.moveTo(sx(x), y0);
      ctx.lineTo(sx(x), y0 + H);
      ctx.stroke();
    }

    // Fondo conocido (cada tramo, coloreado si sabes qué hay).
    const bw = Math.max(1, sx(BIN) - sx(0) + 0.5);
    for (let x = 0; x < maxX; x += BIN) {
      const d = k.depthAt(x);
      if (d === null) continue;
      const f = k.featureAt(x);
      ctx.fillStyle = f === 'roca' ? '#9a948c' : f === 'posidonia' ? '#3fae5a' : '#b89a6a';
      ctx.fillRect(sx(x), sy(d), bw, y0 + H - sy(d));
    }

    // Cabos de fondeo.
    ctx.strokeStyle = 'rgba(214,180,100,0.8)';
    ctx.setLineDash([2, 2]);
    for (const r of s.ropes) {
      ctx.beginPath();
      ctx.moveTo(sx(r), y0 + 1);
      ctx.lineTo(sx(r), sy(s.spot.depth(r)));
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  private updateBait(dt: number, s: FishingSession) {
    const t = this.t;
    for (const b of this.bait) {
      let ax = (8 + Math.sin(t * 0.3) * 4 - b.x) * 0.15 + Math.sin(t * 2 + b.y * 3) * 0.3;
      let ay = (1.6 + Math.cos(t * 0.4) * 0.8 - b.y) * 0.3 + Math.cos(t * 1.7 + b.x) * 0.2;
      // Se apartan de la jibionera.
      const dx = b.x - s.jig.x;
      const dy = b.y - s.jig.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 1.5) {
        ax += (dx / (d2 + 0.1)) * 1.2;
        ay += (dy / (d2 + 0.1)) * 1.2;
      }
      b.vx = (b.vx + ax * dt) * 0.97;
      b.vy = (b.vy + ay * dt) * 0.97;
      b.x += b.vx * dt;
      b.y = Math.max(0.2, b.y + b.vy * dt);
    }
  }

  private drawJig(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, s: FishingSession) {
    const len = scale * (0.09 + s.tackle.jig.size * 0.025);
    const moving = Math.hypot(s.vel.x, s.vel.y) > 0.6;
    const ang = s.snag ? 0.6 : moving ? Math.atan2(s.vel.y, s.vel.x) + Math.PI : -0.75 + Math.sin(this.t * 3) * 0.05;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    drawEgi(ctx, len * 1.3, s.tackle.color.cloth, s.tackle.color.base);
    // Algas enganchadas en la corona.
    if (s.weed) {
      ctx.strokeStyle = '#3fae5a';
      ctx.lineWidth = Math.max(1.5, len * 0.05);
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(len * 0.65, (i - 1.5) * len * 0.06);
        ctx.quadraticCurveTo(len * 0.9, (i - 1.5) * len * 0.15 + Math.sin(this.t * 3 + i) * len * 0.1, len * 1.1, (i - 1.5) * len * 0.2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Con `byArms`, (x, y) es donde acaban los brazos (la jibionera) y el cuerpo queda detrás. */
  private drawSquid(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, weightG: number, excite: number, dir: number, grabbing: boolean, byArms = false) {
    const len = scale * Math.min(0.6, 0.08 + Math.pow(weightG, 0.45) * 0.022);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(dir, 1);
    if (byArms) ctx.translate(len * (0.36 + (grabbing ? 0.55 : 0.32)), 0);
    const flick = 0.15 * Math.sin(this.t * 18);
    const e = Math.min(1, excite + flick);
    const col = mix([235, 215, 210], [170, 40, 40], e);
    ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},0.9)`;
    ctx.beginPath();
    ctx.ellipse(len * 0.25, 0, len * 0.5, len * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(len * 0.55, 0);
    ctx.lineTo(len * 0.68, -len * 0.14);
    ctx.lineTo(len * 0.78, 0);
    ctx.lineTo(len * 0.68, len * 0.14);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-len * 0.28, 0, len * 0.1, len * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a1a24';
    ctx.beginPath();
    ctx.arc(-len * 0.29, -len * 0.02, len * 0.04, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},0.8)`;
    ctx.lineWidth = Math.max(1, len * 0.025);
    const reach = grabbing ? 0.55 : 0.32;
    for (let i = -3; i <= 3; i++) {
      const wav = Math.sin(this.t * 6 + i) * len * 0.03;
      ctx.beginPath();
      ctx.moveTo(-len * 0.36, i * len * 0.012);
      ctx.quadraticCurveTo(-len * (0.36 + reach * 0.5), i * len * 0.03 + wav, -len * (0.36 + reach), i * len * 0.05 + wav * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function mix(a: number[], b: number[], t: number): number[] {
  t = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function rgb(c: number[]): string {
  return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
}
