import { Scene, Mesh, Matrix, Quaternion, Vector3, Color3, TransformNode, type StandardMaterial } from '@babylonjs/core';
import { Kit, col, shapes, at, mix, vcMat } from './kit';
import type { Fx } from './fx';
import { depthAt } from '../coast';
import { clamp, smoothstep } from '../../sim/rng';

/**
 * Vida del mar (barata): delfines que acompañan la proa y saltan, lisas que brincan junto a la lámpara,
 * peces voladores que huyen de la proa y una gaviota caradura que se posa en la timonera si te paras.
 * Delfines y peces comparten malla (instancias finas con tinte): 1 dibujado.
 */

const DOL = 3;
const FISH = 6;

interface Jumper {
  on: boolean;
  x: number;
  z: number;
  h: number; // rumbo
  t: number;
  dur: number;
  height: number;
  dist: number;
  hops: number;
  spin: number;
  scale: number;
}

function buildDolphin(s: Scene): Kit {
  const k = new Kit();
  const back = col('#5d7487');
  const belly = col('#e6eef0');
  const paint = (x: number, y: number, z: number, nx: number, ny: number) => mix(back, belly, smoothstep(0.15, -0.45, ny));
  k.add(at(shapes.ellipsoid(s, 0.56, 0.52, 2.0, 14), 0, 0, 0), paint);
  k.add(at(shapes.ellipsoid(s, 0.44, 0.42, 0.66, 12), 0, 0.05, 0.72), paint);
  k.add(at(shapes.ellipsoid(s, 0.15, 0.11, 0.44, 8), 0, -0.05, 1.08), paint);
  k.add(at(shapes.ellipsoid(s, 0.22, 0.28, 1.0, 10), 0, 0.02, -0.92), paint);
  k.add(at(shapes.ellipsoid(s, 0.95, 0.06, 0.3, 10), 0, 0.02, -1.42), back);
  k.add(at(shapes.ellipsoid(s, 0.06, 0.46, 0.34, 8), 0, 0.3, -0.08, -0.65, 0, 0), back);
  for (const side of [-1, 1]) {
    k.add(at(shapes.ellipsoid(s, 0.42, 0.05, 0.18, 8), side * 0.3, -0.16, 0.35, 0, side * 0.5, side * -0.4), back);
    k.add(at(shapes.ball(s, 0.06, 6), side * 0.17, 0.07, 0.86), col('#111111'));
  }
  return k;
}

function buildGull(s: Scene): Kit {
  const k = new Kit();
  const white = col('#f7f7f3');
  const grey = col('#9aa3ab');
  k.add(at(shapes.ellipsoid(s, 0.26, 0.26, 0.48, 10), 0, 0.2, 0), white);
  k.add(at(shapes.ball(s, 0.2, 10), 0, 0.38, 0.2), white);
  for (const side of [-1, 1]) {
    k.add(at(shapes.ellipsoid(s, 0.1, 0.18, 0.5, 8), side * 0.12, 0.24, -0.06, 0.15, 0, 0), grey);
    k.add(at(shapes.ball(s, 0.035, 5), side * 0.07, 0.42, 0.27), col('#121212'));
    k.add(at(shapes.cyl(s, 0.16, 0.025, 0.025, 5), side * 0.06, 0.05, 0), col('#f08a3a'));
  }
  k.add(at(shapes.ellipsoid(s, 0.14, 0.04, 0.1, 6), 0, 0.42, -0.28, 0.3, 0, 0), col('#2a2a2a'));
  k.add(at(shapes.cyl(s, 0.18, 0.02, 0.055, 6), 0, 0.36, 0.36, Math.PI / 2, 0, 0), (x, y, z) => (z > 0.42 ? col('#e0402f') : col('#f2c230')));
  return k;
}

export class Critters {
  private mesh: Mesh;
  private mats = new Float32Array((DOL + FISH) * 16);
  private cols = new Float32Array((DOL + FISH) * 4);
  private m = new Matrix();
  private q = new Quaternion();
  private sc = new Vector3();
  private pp = new Vector3();
  // Manada de delfines.
  private podCd = 9;
  private podT = -1;
  private podDur = 11;
  private podSide = 1;
  private lastPh = [0, 0, 0];
  private solo: Jumper = { on: false, x: 0, z: 0, h: 0, t: 0, dur: 1.5, height: 2, dist: 4, hops: 1, spin: 0, scale: 1 };
  private soloCd = 25;
  private fish: Jumper[] = [];
  private fishCd = 3;
  // Gaviota caradura.
  private gull: Mesh;
  private gullNode: TransformNode;
  private gullState: 'off' | 'land' | 'on' | 'leave' = 'off';
  private gullT = 0;
  private stopT = 0;
  private gullCd = 0;
  /** Dónde se posa la gaviota (techo del barco; cambia con el casco). */
  roof: Vector3;

  constructor(
    scene: Scene,
    mat: StandardMaterial,
    boatRoot: TransformNode,
    roof: Vector3,
    private fx: Fx,
  ) {
    const m = buildDolphin(scene).build('critters', scene, vcMat(scene, 'crittersM', 0.5, 48));
    m.thinInstanceSetBuffer('matrix', this.mats, 16, false);
    m.thinInstanceSetBuffer('color', this.cols, 4, false);
    m.alwaysSelectAsActiveMesh = true;
    m.setEnabled(false);
    this.mesh = m;
    for (let i = 0; i < FISH; i++) this.fish.push({ on: false, x: 0, z: 0, h: 0, t: 0, dur: 0.6, height: 0.5, dist: 1.2, hops: 1, spin: 0, scale: 0.2 });
    this.gullNode = new TransformNode('perchN', scene);
    this.gullNode.parent = boatRoot;
    this.roof = roof;
    this.gull = buildGull(scene).build('perchGull', scene, mat);
    this.gull.parent = this.gullNode;
    this.gull.setEnabled(false);
  }

  private put(i: number, x: number, y: number, z: number, yaw: number, pitch: number, roll: number, s: number, c: Color3) {
    Quaternion.RotationYawPitchRollToRef(yaw, pitch, roll, this.q);
    this.sc.set(s, s, s);
    this.pp.set(x, y, z);
    Matrix.ComposeToRef(this.sc, this.q, this.pp, this.m);
    this.m.copyToArray(this.mats, i * 16);
    this.cols[i * 4] = c.r;
    this.cols[i * 4 + 1] = c.g;
    this.cols[i * 4 + 2] = c.b;
    this.cols[i * 4 + 3] = 1;
  }

  private hide(i: number) {
    this.mats.fill(0, i * 16, i * 16 + 16);
  }

  /** Lanza un pez saltarín (o volador si `fly`). */
  private spawnFish(x: number, z: number, h: number, fly: boolean) {
    const f = this.fish.find((j) => !j.on);
    if (!f) return;
    Object.assign(f, { on: true, x, z, h, t: 0, dur: fly ? 0.55 : 0.5 + Math.random() * 0.25, height: fly ? 0.7 : 0.35 + Math.random() * 0.5, dist: fly ? 3.2 : 0.9 + Math.random() * 0.8, hops: fly ? 3 : Math.random() < 0.35 ? 3 : 1, spin: 0, scale: fly ? 0.17 : 0.16 + Math.random() * 0.06 });
    this.fx.ripple(x, z, 0.4);
  }

  /** Avanza la vida del mar. */
  update(dt: number, t: number, pose: { x: number; z: number; heading: number; speed: number }, mode: string, dusk: number, lampK: number, low: boolean) {
    const fx = Math.sin(pose.heading);
    const fz = Math.cos(pose.heading);
    const rx = fz;
    const rz = -fx;
    const spd = Math.abs(pose.speed);
    const day = dusk < 0.75;
    let any = false;
    const tintD = new Color3(1, 1, 1).scale(1 - 0.55 * dusk);
    // ---- Delfines que acompañan la proa.
    if (this.podT < 0) {
      this.podCd -= dt;
      const ok = day && (mode === 'attract' || (mode === 'sail' && spd > 2.5)) && depthAt(pose.x + fx * 15, pose.z + fz * 15) > 5;
      if (this.podCd <= 0 && ok) {
        this.podT = 0;
        this.podDur = mode === 'attract' ? 14 : 10;
        this.podSide = Math.random() < 0.5 ? -1 : 1;
      } else if (this.podCd <= 0) this.podCd = 2;
    }
    if (this.podT >= 0) {
      this.podT += dt;
      const T = this.podT;
      const inK = smoothstep(0, 2.5, T);
      const outK = smoothstep(this.podDur - 2.5, this.podDur, T);
      const vh = Math.max(4, spd);
      for (let i = 0; i < DOL; i++) {
        const lat = this.podSide * (2.6 + i * 1.4) + Math.sin(T * 0.7 + i) * 0.4;
        const fwd = 1 + i * 2.4 - 14 * (1 - inK) + 22 * outK * outK;
        const P = 1.7 + i * 0.17;
        const ph = (((T + i * 0.55) / P) % 1 + 1) % 1;
        let y: number;
        let pitch: number;
        if (ph < 0.48) {
          const sN = ph / 0.48;
          y = -0.35 + 1.5 * 4 * sN * (1 - sN);
          const dy = (1.5 * 4 * (1 - 2 * sN)) / (0.48 * P);
          pitch = -Math.atan2(dy, vh);
        } else {
          const sN = (ph - 0.48) / 0.52;
          y = -0.35 - 0.9 * Math.sin(Math.PI * sN);
          pitch = -Math.atan2(-0.9 * Math.PI * Math.cos(Math.PI * sN) / (0.52 * P), vh);
        }
        const x = pose.x + fx * fwd + rx * lat;
        const z = pose.z + fz * fwd + rz * lat;
        const lp = this.lastPh[i];
        if (T > 0.3 && ((lp > 0.9 && ph < 0.1) || (lp < 0.48 && ph >= 0.48))) this.fx.splash(x, z, 0.65, low ? 2 : 5);
        this.lastPh[i] = ph;
        this.put(i, x, y, z, pose.heading, pitch, Math.sin(T * 2 + i) * 0.15, 0.95 + i * 0.05, tintD);
      }
      any = true;
      if (T > this.podDur) {
        this.podT = -1;
        this.podCd = mode === 'attract' ? 8 + Math.random() * 6 : 28 + Math.random() * 25;
        for (let i = 0; i < DOL; i++) this.hide(i);
      }
    }
    // ---- Fondeado de día: un delfín solitario que da un salto con pirueta (y salpica de lo lindo).
    const so = this.solo;
    if (!so.on && this.podT < 0) {
      this.soloCd -= dt;
      if (this.soloCd <= 0 && mode === 'anchor' && day) {
        const a = Math.random() * Math.PI * 2;
        const r = 9 + Math.random() * 6;
        const x = pose.x + Math.cos(a) * r;
        const z = pose.z + Math.sin(a) * r;
        if (depthAt(x, z) > 4) Object.assign(so, { on: true, x, z, h: Math.random() * 6.28, t: 0, dur: 1.5, height: 2.4, dist: 4.5, spin: Math.random() < 0.5 ? 0 : Math.PI * 2 });
        this.soloCd = 30 + Math.random() * 30;
        if (so.on) this.fx.splash(x, z, 0.8, low ? 2 : 6);
      }
    }
    if (so.on) {
      so.t += dt;
      const k = so.t / so.dur;
      const ox = Math.sin(so.h) * so.dist * (k - 0.5);
      const oz = Math.cos(so.h) * so.dist * (k - 0.5);
      const y = -0.5 + so.height * 4 * k * (1 - k);
      const pitch = -Math.atan2(so.height * 4 * (1 - 2 * k), so.dist);
      this.put(0, so.x + ox, y, so.z + oz, so.h, pitch, so.spin * smoothstep(0.15, 0.85, k), 1.05, tintD);
      any = true;
      if (k >= 1) {
        so.on = false;
        this.fx.splash(so.x + ox, so.z + oz, 1.2, low ? 3 : 9);
        this.hide(0);
      }
    }
    // ---- Peces: lisas junto a la lámpara (fondeado) y voladores que huyen de la proa.
    this.fishCd -= dt;
    if (this.fishCd <= 0) {
      if (mode === 'anchor') {
        const a = Math.random() * Math.PI * 2;
        const r = 3 + Math.random() * 7;
        this.spawnFish(pose.x + Math.cos(a) * r, pose.z + Math.sin(a) * r, Math.random() * 6.28, false);
        this.fishCd = (lampK > 0.3 ? 0.8 : 3) + Math.random() * 2.5;
      } else if (mode === 'sail' && spd > 6 && day) {
        const side = Math.random() < 0.5 ? -1 : 1;
        this.spawnFish(pose.x + fx * 4 + rx * side * 1.5, pose.z + fz * 4 + rz * side * 1.5, pose.heading + side * 0.8, true);
        this.fishCd = 2.5 + Math.random() * 4;
      } else this.fishCd = 1;
    }
    const silver = new Color3(1.25, 1.3, 1.35).scale(0.55 + 0.45 * (1 - dusk) + lampK * 0.4);
    for (let i = 0; i < FISH; i++) {
      const f = this.fish[i];
      const idx = DOL + i;
      if (!f.on) continue;
      f.t += dt;
      const hopT = f.dur;
      const hop = Math.floor(f.t / hopT);
      const k = (f.t % hopT) / hopT;
      const dx = Math.sin(f.h) * f.dist;
      const dz = Math.cos(f.h) * f.dist;
      const x = f.x + dx * (hop + k);
      const z = f.z + dz * (hop + k);
      const amp = f.height * Math.pow(0.7, hop);
      if (hop >= f.hops) {
        f.on = false;
        this.fx.ripple(x, z, 0.5);
        this.hide(idx);
        continue;
      }
      if (f.t > dt && k < dt / hopT + 1e-3 && hop > 0) this.fx.ripple(x, z, 0.35);
      const y = -0.05 + amp * 4 * k * (1 - k);
      const pitch = -Math.atan2(amp * 4 * (1 - 2 * k), f.dist);
      this.put(idx, x, y, z, f.h, pitch, Math.sin(f.t * 30) * 0.3, f.scale, silver);
      any = true;
    }
    this.mesh.setEnabled(any);
    if (any) {
      this.mesh.thinInstanceBufferUpdated('matrix');
      this.mesh.thinInstanceBufferUpdated('color');
    }
    this.updateGull(dt, t, spd, mode, dusk);
  }

  private updateGull(dt: number, t: number, spd: number, mode: string, dusk: number) {
    const n = this.gullNode;
    const roof = this.roof;
    this.gullCd -= dt;
    this.stopT = spd < 0.4 && mode !== 'attract' && dusk < 0.7 ? this.stopT + dt : 0;
    switch (this.gullState) {
      case 'off':
        if (this.stopT > 6 && this.gullCd <= 0 && roof.y > 0) {
          this.gullState = 'land';
          this.gullT = 0;
          this.gull.setEnabled(true);
        }
        break;
      case 'land': {
        this.gullT += dt;
        const k = clamp(this.gullT / 1.4, 0, 1);
        const e = 1 - (1 - k) * (1 - k);
        n.position.set(roof.x + (1 - e) * 4, roof.y + (1 - e) * 6 + Math.sin(k * Math.PI) * 0.6, roof.z - (1 - e) * 5);
        n.rotation.set(-0.4 * (1 - k), -0.6 * (1 - k), Math.sin(t * 18) * 0.3 * (1 - k));
        n.scaling.set(1 + (1 - k) * 0.3, 1, 1);
        if (k >= 1) this.gullState = 'on';
        break;
      }
      case 'on': {
        // Mira a un lado y a otro, y de vez en cuando da un saltito.
        const look = Math.sin(t * 0.9) > 0.6 ? 0.9 : Math.sin(t * 0.9) < -0.7 ? -1.2 : 0;
        n.rotation.y += (look - n.rotation.y) * Math.min(1, dt * 8);
        n.rotation.x = 0;
        n.rotation.z = 0;
        const hop = Math.max(0, Math.sin(t * 2.3)) > 0.97 ? 0.12 : 0;
        n.position.set(roof.x, roof.y + hop, roof.z);
        n.scaling.set(1, 1 + 0.04 * Math.sin(t * 3), 1);
        if (spd > 1.2 || mode === 'attract' || dusk >= 0.7) {
          this.gullState = 'leave';
          this.gullT = 0;
        }
        break;
      }
      case 'leave': {
        this.gullT += dt;
        const k = clamp(this.gullT / 1.2, 0, 1);
        n.position.set(roof.x - k * 3, roof.y + k * k * 7, roof.z - k * 7);
        n.rotation.set(-0.5 * k, 0.5, Math.sin(t * 18) * 0.4);
        if (k >= 1) {
          this.gullState = 'off';
          this.gull.setEnabled(false);
          this.gullCd = 25;
        }
        break;
      }
    }
  }

  /** Para pruebas: provoca ya un salto de delfines / la gaviota. */
  debug(what: 'pod' | 'solo' | 'gull') {
    if (what === 'pod') this.podCd = 0;
    if (what === 'solo') this.soloCd = 0;
    if (what === 'gull') {
      this.stopT = 99;
      this.gullCd = 0;
    }
  }
}
