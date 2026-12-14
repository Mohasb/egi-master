/**
 * Los minijuegos del Arcade. Cada uno sabe actualizarse, dibujarse y responder al dedo; el marco
 * (overlay, marcador, pantallas de inicio y resultado) está en index.ts.
 */
import { tx } from '../i18n';
import * as L from './logic';
import * as A from './art';

type C = CanvasRenderingContext2D;

/** Zona de juego en px CSS (ya descontados marcador y zonas seguras). */
export interface Frame {
  w: number;
  h: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface ArcadeGame {
  score: number;
  over: boolean;
  /** Por qué acabó (para el titular del resultado). */
  reason: 'time' | 'lives' | 'rounds';
  lives?: number;
  maxLives?: number;
  /** Texto del reloj del marcador (segundos o ronda). */
  hudTime(): string;
  /** Últimos segundos: el reloj se pone rojo. */
  hurry(): boolean;
  resize(f: Frame): void;
  update(dt: number): void;
  draw(ctx: C, t: number, playing: boolean): void;
  down(x: number, y: number): void;
  move(x: number, y: number): void;
  up(): void;
  key?(k: string, down: boolean): void;
}

/** Rótulos que suben y se desvanecen (+15, ¡Perfecta!...). */
class Floaters {
  list: { txt: string; x: number; y: number; age: number; color: string; size: number }[] = [];
  /** Límites horizontales para que los rótulos no se corten en los bordes. */
  lo = 0;
  hi = 1e9;
  add(txt: string, x: number, y: number, color = '#ffe08a', size = 22) {
    const m = txt.length * size * 0.3;
    this.list.push({ txt, x: L.clamp(x, this.lo + m, Math.max(this.lo + m, this.hi - m)), y, age: 0, color, size });
  }
  update(dt: number) {
    for (const f of this.list) f.age += dt;
    this.list = this.list.filter((f) => f.age < 1);
  }
  draw(ctx: C) {
    for (const f of this.list) {
      const k = f.age;
      A.label(ctx, f.txt, f.x, f.y - k * 46, f.size * (k < 0.12 ? 0.6 + k * 3.3 : 1), f.color, 1 - Math.max(0, k - 0.6) / 0.4);
    }
  }
}

const vibrate = (ms: number | number[]) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* sin vibración */
  }
};

/* =================================================== Esquiva el tintazo */

class InkGame implements ArcadeGame {
  score = 0;
  over = false;
  reason: 'time' | 'lives' = 'time';
  lives = L.INK_LIVES;
  maxLives = L.INK_LIVES;
  private f!: Frame;
  private r = L.rng((Math.random() * 1e9) | 0);
  private t = 0;
  private px = 0;
  private tx = 0;
  private keyDir = 0;
  private sx = 0;
  private aim: L.InkDrop;
  private next = 1.2;
  private drops: { x: number; y: number; d: L.InkDrop; seed: number }[] = [];
  private dodged = 0;
  private inv = 0;
  private inked = 0;
  private splats: { x: number; y: number; r: number; a: number; seed: number }[] = [];
  private fl = new Floaters();

  constructor() {
    this.aim = L.makeInk(this.r, 0);
  }
  private get unit() {
    return Math.min(this.f.w, this.f.h + 120);
  }
  private get size() {
    return L.clamp(this.unit * 0.2, 56, 96);
  }
  resize(f: Frame) {
    const first = !this.f;
    this.f = f;
    this.fl.lo = f.left;
    this.fl.hi = f.right;
    if (first) {
      this.px = this.tx = (f.left + f.right) / 2;
      this.sx = this.px;
    }
    this.px = L.clamp(this.px, f.left + this.size * 0.6, f.right - this.size * 0.6);
  }
  hudTime() {
    return String(Math.max(0, Math.ceil(L.INK_TIME - this.t)));
  }
  hurry() {
    return L.INK_TIME - this.t < 6;
  }
  private get playerY() {
    return this.f.bottom - this.size * 0.62;
  }
  update(dt: number) {
    const f = this.f;
    this.t += dt;
    this.fl.update(dt);
    if (this.keyDir) this.tx = L.clamp(this.px + this.keyDir * 60, f.left, f.right);
    const half = this.size * 0.55;
    this.tx = L.clamp(this.tx, f.left + half, f.right - half);
    this.px += (this.tx - this.px) * Math.min(1, dt * 16);
    // El calamar va hacia donde va a disparar.
    const aimX = f.left + 30 + this.aim.u * (f.w - 60);
    this.sx += (aimX - this.sx) * Math.min(1, dt * 7);
    this.next -= dt;
    if (this.next <= 0) {
      this.drops.push({ x: this.sx, y: this.squidY + this.squidSize * 0.85, d: this.aim, seed: this.r() });
      this.aim = L.makeInk(this.r, this.t);
      this.next = L.inkInterval(this.t);
    }
    const speed = L.inkSpeed(this.t) * (f.bottom - f.top + 140);
    const pr = this.size * 0.33;
    const py = this.playerY - this.size * 0.12;
    for (const d of this.drops) {
      d.y += speed * d.d.k * dt;
      d.x = L.clamp(d.x + d.d.drift * f.w * dt, f.left, f.right);
      const rad = d.d.r * this.unit;
      if (this.inv <= 0 && L.circleHit(d.x, d.y, rad * 0.85, this.px, py, pr)) {
        d.y = 1e9;
        this.hit(d.x, d.y);
      }
    }
    const before = this.drops.length;
    this.drops = this.drops.filter((d) => {
      if (d.y > 5e8) return false;
      if (d.y - d.d.r * this.unit > f.bottom + 30) {
        this.dodged++;
        return false;
      }
      return true;
    });
    void before;
    this.inv = Math.max(0, this.inv - dt);
    this.inked = Math.max(0, this.inked - dt * 0.5);
    for (const s of this.splats) s.a -= dt * 0.55;
    this.splats = this.splats.filter((s) => s.a > 0);
    this.score = L.inkScore(Math.min(this.t, L.INK_TIME), this.dodged);
    if (this.lives <= 0) {
      this.over = true;
      this.reason = 'lives';
    } else if (this.t >= L.INK_TIME) {
      this.over = true;
      this.reason = 'time';
    }
  }
  private hit(x: number, _y: number) {
    this.lives--;
    this.inv = 1.3;
    this.inked = 1.6;
    vibrate(120);
    const f = this.f;
    for (let i = 0; i < 4; i++) this.splats.push({ x: L.range(this.r, f.left, f.right), y: L.range(this.r, f.top, f.bottom), r: L.range(this.r, 0.12, 0.22) * this.unit, a: 1, seed: this.r() });
    this.fl.add(tx('¡Entintado!', 'Inked!'), x, this.playerY - this.size, '#ff8a7a', 24);
  }
  private get squidSize() {
    return L.clamp(this.unit * 0.2, 60, 110);
  }
  private get squidY() {
    return this.f.top + this.squidSize * 0.78;
  }
  draw(ctx: C, t: number, playing: boolean) {
    const f = this.f;
    A.seaNight(ctx, f.w, f.h + f.top + 200, t);
    A.bubbles(ctx, f.right + f.left, f.bottom + 80, t, 16, 30);
    // Fondo arenoso.
    ctx.fillStyle = '#163049';
    ctx.beginPath();
    ctx.moveTo(0, f.bottom - 8);
    for (let x = 0; x <= f.right + f.left + 20; x += 40) ctx.quadraticCurveTo(x + 20, f.bottom - 18, x + 40, f.bottom - 8);
    ctx.lineTo(f.right + f.left + 40, f.bottom + 200);
    ctx.lineTo(0, f.bottom + 200);
    ctx.fill();
    // Calamar tirador (cabeza arriba, la tinta sale por abajo).
    const bob = Math.sin(t * 2) * 4;
    A.squid(ctx, playing ? this.sx : (f.left + f.right) / 2, this.squidY + bob, this.squidSize, -Math.PI / 2, t);
    for (const d of this.drops) A.inkCloud(ctx, d.x, d.y, d.d.r * this.unit, t, d.seed);
    // Jugador (parpadea si es invulnerable).
    if (!(this.inv > 0 && Math.floor(this.inv * 10) % 2)) A.angler(ctx, this.px, this.playerY, this.size, this.inked);
    this.fl.draw(ctx);
    // Salpicones en la pantalla.
    for (const s of this.splats) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.85, s.a);
      A.inkCloud(ctx, s.x, s.y, s.r, 0, s.seed);
      ctx.restore();
    }
  }
  down(x: number) {
    this.tx = x;
  }
  move(x: number) {
    this.tx = x;
  }
  up() {}
  key(k: string, down: boolean) {
    if (k === 'ArrowLeft') this.keyDir = down ? -1 : this.keyDir === -1 ? 0 : this.keyDir;
    if (k === 'ArrowRight') this.keyDir = down ? 1 : this.keyDir === 1 ? 0 : this.keyDir;
  }
}

/* =================================================== Carrera de calamares */

class RunnerGame implements ArcadeGame {
  score = 0;
  over = false;
  reason: 'time' | 'lives' = 'time';
  lives = L.RUN_LIVES;
  maxLives = L.RUN_LIVES;
  private f!: Frame;
  private items: (L.RunItem & { gone?: boolean })[];
  private t = 0;
  private D = 0;
  private c = 0.5; // posición transversal 0..1
  private tc = 0.5;
  private keyDir = 0;
  private shrimps = 0;
  private inv = 0;
  private fl = new Floaters();
  constructor(seed = (Math.random() * 1e9) | 0) {
    this.items = L.makeRunCourse(seed, 44);
  }
  /** Vertical (retrato) o lateral (apaisado). */
  private get land() {
    return this.f.w > this.f.h * 1.1;
  }
  private get Lng() {
    return this.land ? this.f.w : this.f.h;
  }
  private get Cr() {
    return this.land ? this.f.h : this.f.w;
  }
  private get pa() {
    return this.Lng * 0.8;
  }
  resize(f: Frame) {
    this.f = f;
    this.fl.lo = f.left;
    this.fl.hi = f.right;
  }
  hudTime() {
    return String(Math.max(0, Math.ceil(L.RUN_TIME - this.t)));
  }
  hurry() {
    return L.RUN_TIME - this.t < 6;
  }
  /** Coordenadas del carril → pantalla. */
  private toScreen(c: number, a: number): [number, number] {
    const f = this.f;
    return this.land ? [f.right - a, f.top + c] : [f.left + c, f.top + a];
  }
  private along(d: number) {
    return (this.D - d) * this.Lng + this.pa;
  }
  update(dt: number) {
    this.t += dt;
    this.fl.update(dt);
    const sp = L.runSpeed(this.t);
    this.D += sp * dt;
    if (this.keyDir) this.tc = L.clamp(this.tc + this.keyDir * dt * 1.6, 0, 1);
    const margin = 0.06;
    this.tc = L.clamp(this.tc, margin, 1 - margin);
    this.c += (this.tc - this.c) * Math.min(1, dt * 14);
    this.inv = Math.max(0, this.inv - dt);
    // Colisiones (en px del carril).
    const C0 = this.Cr;
    const pc = this.c * C0;
    const pa = this.pa - C0 * 0.02;
    const pr = C0 * 0.042;
    for (const o of this.items) {
      if (o.gone) continue;
      const a = this.along(o.d);
      if (a < -200 || a > this.Lng + 200) continue;
      let hit = false;
      if (o.kind === 'weed') {
        const depth = C0 * 0.09;
        hit = L.circleRectHit(pc, pa, pr, (o.u - o.half) * C0 + 6, a - depth * 0.35, o.half * 2 * C0 - 12, depth * 0.7);
      } else hit = L.circleHit(pc, pa, pr, o.u * C0, a, o.half * C0 * (o.kind === 'rock' ? 0.85 : 1.6));
      if (!hit) continue;
      const [sx, sy] = this.toScreen(pc, pa);
      if (o.kind === 'shrimp') {
        o.gone = true;
        this.shrimps++;
        this.fl.add('+15', sx, sy - 30, '#ffe08a', 24);
      } else if (this.inv <= 0) {
        o.gone = true;
        this.lives--;
        this.inv = 1.4;
        vibrate(140);
        this.fl.add(o.kind === 'weed' ? tx('¡Enredado!', 'Tangled!') : tx('¡Pum!', 'Bonk!'), sx, sy - 30, '#ff8a7a', 24);
      }
    }
    this.score = L.runScore(this.D, this.shrimps);
    if (this.lives <= 0) {
      this.over = true;
      this.reason = 'lives';
    } else if (this.t >= L.RUN_TIME) {
      this.over = true;
      this.reason = 'time';
    }
  }
  draw(ctx: C, t: number, playing: boolean) {
    const f = this.f;
    const W = f.right + f.left;
    const H = f.bottom + 200;
    A.seaNight(ctx, W, H, t, '#1d5a73', '#0b2c45');
    ctx.save();
    if (this.land) {
      ctx.translate(f.right, f.top);
      ctx.rotate(Math.PI / 2);
    } else ctx.translate(f.left, f.top);
    const C0 = this.Cr;
    const Lg = this.Lng;
    // Fondo que pasa: ondas de arena.
    const off = (this.D * Lg) % 70;
    ctx.strokeStyle = 'rgba(201,164,106,0.13)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (let a = -70 + off; a < Lg + 70; a += 70) {
      ctx.beginPath();
      for (let c = -20; c <= C0 + 20; c += 30) {
        const yy = a + Math.sin(c * 0.03 + a * 0.01) * 8;
        if (c === -20) ctx.moveTo(c, yy);
        else ctx.lineTo(c, yy);
      }
      ctx.stroke();
    }
    // Piedrecitas y conchas del fondo (se repiten cada largo de pantalla).
    const span = Lg + 120;
    for (let i = 0; i < 26; i++) {
      const c = ((i * 0.618034) % 1) * C0;
      const a = ((((i * 0.381966) % 1) * span + this.D * Lg) % span) - 60;
      ctx.fillStyle = i % 3 ? 'rgba(201,164,106,0.22)' : 'rgba(5,7,13,0.22)';
      ctx.beginPath();
      ctx.ellipse(c, a, 3 + (i % 4) * 2, 2 + (i % 3), i, 0, Math.PI * 2);
      ctx.fill();
    }
    // Bordes del carril (paredes de roca suave).
    ctx.fillStyle = 'rgba(5,7,13,0.25)';
    ctx.fillRect(-60, -200, 60, Lg + 400);
    ctx.fillRect(C0, -200, 60, Lg + 400);
    // Estelas de velocidad.
    if (playing) {
      ctx.strokeStyle = 'rgba(191,232,245,0.18)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 10; i++) {
        const c = ((i * 0.37 + 0.11) % 1) * C0;
        const a = ((this.D * Lg * (1.3 + (i % 3) * 0.4) + i * 113) % (Lg + 120)) - 60;
        ctx.beginPath();
        ctx.moveTo(c, a);
        ctx.lineTo(c, a + 26 + (i % 3) * 10);
        ctx.stroke();
      }
    }
    for (const o of this.items) {
      if (o.gone) continue;
      const a = this.along(o.d);
      if (a < -C0 * 0.3 || a > Lg + C0 * 0.3) continue;
      if (o.kind === 'rock') A.rock(ctx, o.u * C0, a, o.half * C0, o.s * 10);
      else if (o.kind === 'weed') A.weed(ctx, (o.u - o.half) * C0, (o.u + o.half) * C0, a, C0 * 0.09, t, o.s);
      else A.shrimp(ctx, o.u * C0, a, o.half * C0 * 1.45, t + o.s * 5);
    }
    const blink = this.inv > 0 && Math.floor(this.inv * 10) % 2;
    if (!blink) A.squid(ctx, this.c * C0, this.pa, C0 * 0.13, -Math.PI / 2, t * (playing ? 1.6 : 1), A.CRIMSON, this.inv > 0.9 ? 'hit' : 'ok');
    ctx.restore();
    this.fl.draw(ctx);
  }
  private setFrom(x: number, y: number) {
    const f = this.f;
    this.tc = this.land ? (y - f.top) / this.Cr : (x - f.left) / this.Cr;
  }
  down(x: number, y: number) {
    this.setFrom(x, y);
  }
  move(x: number, y: number) {
    this.setFrom(x, y);
  }
  up() {}
  key(k: string, down: boolean) {
    const neg = this.land ? 'ArrowUp' : 'ArrowLeft';
    const pos = this.land ? 'ArrowDown' : 'ArrowRight';
    if (k === neg) this.keyDir = down ? -1 : this.keyDir === -1 ? 0 : this.keyDir;
    if (k === pos) this.keyDir = down ? 1 : this.keyDir === 1 ? 0 : this.keyDir;
  }
}

/* =================================================== Clavada de reflejos */

type RState = 'wait' | 'bite' | 'result';
class ReflexGame implements ArcadeGame {
  score = 0;
  over = false;
  reason: 'rounds' = 'rounds';
  private f!: Frame;
  private rounds: L.ReflexRound[];
  private i = 0;
  private rt = 0; // tiempo dentro de la ronda
  private st: RState = 'wait';
  private res = { txt: '', sub: '', color: '#fff' };
  private resT = 0;
  private tipKick = 0;
  private ring = 0;
  private fakeAt = -1;
  private fl = new Floaters();
  private best = Infinity;
  constructor(seed = (Math.random() * 1e9) | 0) {
    this.rounds = L.makeReflexRounds(seed);
  }
  resize(f: Frame) {
    this.f = f;
    this.fl.lo = f.left;
    this.fl.hi = f.right;
  }
  hudTime() {
    return `${Math.min(this.i + 1, this.rounds.length)}/${this.rounds.length}`;
  }
  hurry() {
    return false;
  }
  private get cur() {
    return this.rounds[this.i];
  }
  update(dt: number) {
    this.fl.update(dt);
    this.tipKick = Math.max(0, this.tipKick - dt * 3);
    this.ring += dt;
    if (this.over) return;
    this.rt += dt;
    const r = this.cur;
    if (this.st === 'wait') {
      for (const fk of r.fakes) {
        if (this.fakeAt < fk && this.rt >= fk) {
          this.fakeAt = fk;
          this.tipKick = 0.35;
          this.ring = 0;
        }
      }
      if (this.rt >= r.wait) {
        this.st = 'bite';
        this.ring = 0;
        vibrate(40);
      }
    } else if (this.st === 'bite') {
      if (this.rt - r.wait > r.window) this.finish(tx('Se escapó', 'It got away'), tx('Demasiado lento', 'Too slow'), '#ff8a7a');
    } else if (this.st === 'result') {
      this.resT -= dt;
      if (this.resT <= 0) {
        this.i++;
        if (this.i >= this.rounds.length) {
          this.over = true;
          return;
        }
        this.st = 'wait';
        this.rt = 0;
        this.fakeAt = -1;
      }
    }
  }
  private finish(txt: string, sub: string, color: string) {
    this.st = 'result';
    this.res = { txt, sub, color };
    this.resT = 1.25;
  }
  down() {
    if (this.over) return;
    const r = this.cur;
    const cx = (this.f.left + this.f.right) / 2;
    if (this.st === 'wait') {
      this.finish(tx('¡Muy pronto!', 'Too early!'), this.fakeAt >= 0 && this.rt - this.fakeAt < 0.8 ? tx('Era la ola, no el calamar', 'That was a wave, not a squid') : tx('Espera a que pique', 'Wait for the bite'), '#ff8a7a');
      vibrate([30, 40, 30]);
    } else if (this.st === 'bite') {
      const react = this.rt - r.wait;
      const pts = L.reflexPoints(react, r.window);
      const g = L.reflexGrade(react, r.window);
      this.score += pts;
      this.best = Math.min(this.best, react);
      const ms = `${(react * 1000).toFixed(0)} ms`;
      if (g === 'perfect') this.finish(tx('¡Clavada perfecta!', 'Perfect strike!'), ms, '#ffe08a');
      else if (g === 'good') this.finish(tx('¡Clavado!', 'Hooked!'), ms, '#9ff0b8');
      else this.finish(tx('Justito', 'Just made it'), ms, '#bfe8f5');
      this.fl.add(`+${pts}`, cx, this.f.top + (this.f.bottom - this.f.top) * 0.3, '#ffe08a', 30);
      this.tipKick = 1;
      vibrate(70);
    }
  }
  move() {}
  up() {}
  key(k: string, down: boolean) {
    if (down && (k === ' ' || k === 'Enter')) this.down();
  }
  draw(ctx: C, t: number, playing: boolean) {
    const f = this.f;
    const W = f.right + f.left;
    const H = f.bottom + 200;
    const horizon = f.top + (f.bottom - f.top) * 0.42;
    // Cielo nocturno.
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#071224');
    sky.addColorStop(1, '#173a5e');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, horizon);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    for (let i = 0; i < 40; i++) {
      const x = ((i * 0.6180339) % 1) * W;
      const y = ((i * 0.7548776) % 1) * horizon * 0.9;
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 1.5 + i);
      ctx.fillRect(x, y, 2, 2);
    }
    ctx.globalAlpha = 1;
    // Luna.
    const mx = W * 0.78;
    const my = f.top + (horizon - f.top) * 0.4;
    const mr = Math.min(W, H) * 0.06;
    ctx.fillStyle = '#f4ecd2';
    ctx.strokeStyle = A.INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Mar.
    const sea = ctx.createLinearGradient(0, horizon, 0, H);
    sea.addColorStop(0, '#174a6e');
    sea.addColorStop(1, '#06162a');
    ctx.fillStyle = sea;
    ctx.fillRect(0, horizon, W, H - horizon);
    ctx.fillStyle = 'rgba(244,236,210,0.25)';
    for (let i = 0; i < 6; i++) ctx.fillRect(mx - 24 + Math.sin(t * 2 + i) * 6, horizon + 8 + i * 12, 48 - i * 6, 3);
    // Caña: desde abajo a la derecha hasta la puntera.
    const r = this.cur ?? this.rounds[this.rounds.length - 1];
    let kick = 0;
    let shake = 0;
    if (playing && this.st === 'bite') {
      const k = Math.min(1, (this.rt - r.wait) / 0.08);
      kick = k;
      shake = Math.sin(t * 60) * 5;
    }
    if (this.tipKick > 0 && this.st !== 'bite') shake = Math.sin(t * 50) * 6 * this.tipKick;
    const sway = Math.sin(t * 1.3) * 3;
    const baseX = f.right + 10;
    const baseY = f.bottom + 30;
    const tipX = f.left + (f.right - f.left) * 0.38 + shake;
    const tipY = f.top + (f.bottom - f.top) * 0.3 + sway + kick * (f.bottom - f.top) * 0.09;
    const ctrlX = (baseX + tipX) / 2 + 10;
    const ctrlY = (baseY + tipY) / 2 - 30 + kick * 50;
    for (const [col, w] of [
      [A.INK, 9],
      ['#3a2a22', 5],
    ] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(baseX, baseY);
      ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
      ctx.stroke();
    }
    // Mango de corcho y carrete.
    const q = (u: number): [number, number] => [
      (1 - u) * (1 - u) * baseX + 2 * u * (1 - u) * ctrlX + u * u * tipX,
      (1 - u) * (1 - u) * baseY + 2 * u * (1 - u) * ctrlY + u * u * tipY,
    ];
    const [g0x, g0y] = q(0);
    const [g1x, g1y] = q(0.16);
    for (const [col, w] of [
      [A.INK, 17],
      ['#c9a46a', 12],
    ] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(g0x, g0y);
      ctx.lineTo(g1x, g1y);
      ctx.stroke();
    }
    const [rx, ry] = q(0.2);
    ctx.fillStyle = '#4a5866';
    ctx.strokeStyle = A.INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(rx - 20, ry + 6, 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = A.AMBER;
    ctx.beginPath();
    ctx.arc(rx - 20, ry + 6, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(rx - 20, ry + 6);
    ctx.lineTo(rx - 44, ry + 18 + Math.sin(t) * 2);
    ctx.stroke();
    ctx.fillStyle = '#e8eef2';
    ctx.beginPath();
    ctx.arc(rx - 44, ry + 18, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Sedal hasta el agua.
    const lineX = tipX - 30 + shake * 0.5;
    const lineY = horizon + (f.bottom - horizon) * 0.45;
    ctx.strokeStyle = 'rgba(232,238,242,0.75)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.quadraticCurveTo(tipX - 10, (tipY + lineY) / 2 + 20 - kick * 25, lineX, lineY);
    ctx.stroke();
    // Ondas en el agua (falsos avisos y picada).
    if (playing && this.ring < 1) {
      ctx.strokeStyle = `rgba(191,232,245,${0.6 * (1 - this.ring)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(lineX, lineY, 10 + this.ring * 50, 3 + this.ring * 12, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Starlite en la puntera.
    const glow = 0.5 + 0.2 * Math.sin(t * 3) + kick * 0.8 + this.tipKick * 0.4;
    const gr = ctx.createRadialGradient(tipX, tipY, 0, tipX, tipY, 40 + glow * 40);
    gr.addColorStop(0, `rgba(120,255,150,${Math.min(0.85, 0.35 + glow * 0.3)})`);
    gr.addColorStop(1, 'rgba(120,255,150,0)');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 40 + glow * 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(tipX, tipY);
    ctx.rotate(Math.atan2(tipY - ctrlY, tipX - ctrlX));
    ctx.fillStyle = kick > 0 ? '#e4ffe9' : '#7dff9b';
    ctx.strokeStyle = A.INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-22, -5, 26, 10, 5);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    // Muelle (primer plano).
    ctx.fillStyle = '#5a3d28';
    ctx.strokeStyle = A.INK;
    ctx.lineWidth = 3;
    ctx.fillRect(-5, f.bottom - 6, W + 10, 300);
    ctx.strokeRect(-5, f.bottom - 6, W + 10, 300);
    ctx.strokeStyle = 'rgba(5,7,13,0.45)';
    for (let x = 30; x < W; x += 60) {
      ctx.beginPath();
      ctx.moveTo(x, f.bottom - 6);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    if (!playing) return;
    // Marcas de rondas.
    const n = this.rounds.length;
    const cx = (f.left + f.right) / 2;
    // Rótulos.
    const ty = f.top + (f.bottom - f.top) * 0.62;
    if (this.st === 'wait') A.label(ctx, tx('Atento al starlite...', 'Watch the starlite...'), cx, ty, 20, '#bfe8f5', 0.65 + 0.3 * Math.sin(t * 3));
    else if (this.st === 'bite') A.label(ctx, tx('¡PICA!', 'BITE!'), cx, ty, 46, '#ffe08a');
    else {
      A.label(ctx, this.res.txt, cx, ty, 30, this.res.color);
      A.label(ctx, this.res.sub, cx, ty + 36, 17, '#e8eef2');
    }
    void n;
    this.fl.draw(ctx);
  }
}

/* =================================================== Limpia el puerto */

class CleanGame implements ArcadeGame {
  score = 0;
  over = false;
  reason: 'time' = 'time';
  private f!: Frame;
  private r = L.rng((Math.random() * 1e9) | 0);
  private t = 0;
  private next = 0.4;
  private items: (L.Trash & { age: number; sink: number; pop: number })[] = [];
  private combo = 0;
  private fl = new Floaters();
  resize(f: Frame) {
    this.f = f;
    this.fl.lo = f.left;
    this.fl.hi = f.right;
  }
  hudTime() {
    return String(Math.max(0, Math.ceil(L.CLEAN_TIME - this.t)));
  }
  hurry() {
    return L.CLEAN_TIME - this.t < 6;
  }
  private get size() {
    return L.clamp(Math.min(this.f.w, this.f.h) * 0.13, 40, 66);
  }
  private pos(o: L.Trash): [number, number] {
    const f = this.f;
    const pad = this.size * 0.6;
    return [f.left + pad + o.u * (f.w - pad * 2), f.top + pad + o.v * (f.h - pad * 2 - 20)];
  }
  update(dt: number) {
    this.t += dt;
    this.fl.update(dt);
    this.next -= dt;
    if (this.next <= 0 && this.t < L.CLEAN_TIME - 0.6) {
      const tr = L.makeTrash(this.r, this.t);
      if (tr.kind === 'squid') tr.vx = (this.r() < 0.5 ? -1 : 1) * L.range(this.r, 0.08, 0.14);
      this.items.push({ ...tr, age: 0, sink: 0, pop: 0 });
      this.next = L.cleanInterval(this.t);
    }
    for (const o of this.items) {
      o.age += dt;
      o.u = L.clamp(o.u + o.vx * dt, -0.1, 1.1);
      if (o.pop > 0) o.pop += dt;
      else if (o.age > o.life) {
        if (o.sink === 0 && o.kind !== 'squid') {
          this.combo = 0;
          const [x, y] = this.pos(o);
          this.fl.add(tx('¡Se hunde!', 'Sunk!'), x, y - 20, '#9fc1d4', 16);
        }
        o.sink += dt;
      }
    }
    this.items = this.items.filter((o) => o.sink < 0.7 && o.pop < 0.45);
    if (this.t >= L.CLEAN_TIME) this.over = true;
  }
  down(x: number, y: number) {
    let best: (typeof this.items)[number] | null = null;
    let bd = Math.max(36, this.size * 0.75);
    for (const o of this.items) {
      if (o.pop > 0 || o.sink > 0.2) continue;
      const [ox, oy] = this.pos(o);
      const d = Math.hypot(ox - x, oy - y);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    if (!best) return;
    const [ox, oy] = this.pos(best);
    if (best.kind === 'squid') {
      this.combo = 0;
      this.score = Math.max(0, this.score + L.TRASH_POINTS.squid);
      best.life = 0;
      best.sink = 0.01;
      this.fl.add(tx('¡Al calamar no!', 'Not the squid!'), ox, oy - 24, '#ff8a7a', 20);
      vibrate([30, 40, 30]);
      return;
    }
    this.combo++;
    const pts = Math.round(L.TRASH_POINTS[best.kind] * L.comboMult(this.combo));
    this.score += pts;
    best.pop = 0.001;
    this.fl.add(`+${pts}`, ox, oy - 24, '#ffe08a', 22);
    if (this.combo >= 3 && this.combo % 3 === 0) this.fl.add(`${tx('Racha', 'Streak')} x${this.combo}`, ox, oy + 26, '#9ff0b8', 16);
    vibrate(25);
  }
  move() {}
  up() {}
  draw(ctx: C, t: number) {
    const f = this.f;
    const W = f.right + f.left;
    const H = f.bottom + 200;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1d6a8a');
    g.addColorStop(1, '#0c3550');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    A.ripples(ctx, W, H, t);
    // Muelle abajo.
    const dy = f.bottom - 14;
    ctx.fillStyle = '#6b4a30';
    ctx.strokeStyle = A.INK;
    ctx.lineWidth = 3;
    ctx.fillRect(-5, dy, W + 10, 300);
    ctx.strokeRect(-5, dy, W + 10, 300);
    ctx.strokeStyle = 'rgba(5,7,13,0.45)';
    ctx.beginPath();
    ctx.moveTo(0, dy + 14);
    ctx.lineTo(W, dy + 14);
    ctx.stroke();
    const s = this.size;
    for (const o of this.items) {
      const [x, y] = this.pos(o);
      const bob = Math.sin(t * 2.2 + o.s * 9) * 3;
      ctx.save();
      const sinking = o.sink > 0 ? o.sink / 0.7 : 0;
      const popping = o.pop > 0 ? o.pop / 0.45 : 0;
      const warn = o.pop === 0 && o.sink === 0 && o.life - o.age < 1 && o.kind !== 'squid';
      ctx.globalAlpha = Math.max(0, 1 - sinking - popping);
      const sc = (1 - sinking * 0.4) * (1 + popping * 0.5) * Math.min(1, o.age * 5);
      ctx.translate(x, y + bob - popping * 30);
      ctx.scale(sc, sc);
      // Sombra/halo en el agua.
      ctx.fillStyle = 'rgba(5,7,13,0.25)';
      ctx.beginPath();
      ctx.ellipse(0, s * 0.35, s * 0.5, s * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();
      if (o.kind === 'squid') A.squid(ctx, 0, 0, s * 1.1, o.vx < 0 ? Math.PI : 0, t, A.CRIMSON);
      else A.trash(ctx, o.kind, 0, 0, s, warn ? t * 6 : t, o.s);
      ctx.restore();
      if (warn) {
        // Burbujas de aviso: se va a hundir.
        ctx.strokeStyle = 'rgba(191,232,245,0.8)';
        ctx.lineWidth = 1.5;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(x + (i - 1) * 10, y - s * 0.5 - ((t * 30 + i * 9) % 20), 3, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    this.fl.draw(ctx);
  }
}

export function createGame(id: L.ArcadeId): ArcadeGame {
  switch (id) {
    case 'ink':
      return new InkGame();
    case 'runner':
      return new RunnerGame();
    case 'reflex':
      return new ReflexGame();
    case 'clean':
      return new CleanGame();
  }
}
