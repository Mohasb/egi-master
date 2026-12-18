import { Scene, Mesh, MeshBuilder, StandardMaterial, DynamicTexture, Color3, Matrix, Quaternion, Vector3, type Camera } from '@babylonjs/core';

/**
 * Partículas baratas con instancias finas: un plano por partícula, una malla (1 dibujado) por tipo.
 * - Espuma: anillos planos sobre el agua (salpicones, ondas al fondear, delfines que entran y salen).
 * - Bocanadas: planos que miran a la cámara (humo del escape, rociones de proa, gotas).
 */
interface P {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  s0: number;
  s1: number;
  r: number;
  g: number;
  b: number;
  a: number;
  grav: number;
  drag: number;
  rot: number;
}

function blobTex(scene: Scene, name: string, ring: boolean): DynamicTexture {
  const S = 64;
  const tex = new DynamicTexture(name, S, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const dx = (x + 0.5) / S - 0.5;
      const dy = (y + 0.5) / S - 0.5;
      const r = Math.hypot(dx, dy) * 2;
      const ang = Math.atan2(dy, dx);
      const n = 0.5 + 0.25 * Math.sin(ang * 7 + r * 9) + 0.25 * Math.sin(ang * 13 - r * 15);
      let a: number;
      if (ring) {
        // Anillo blando y roto (espuma), con algo de relleno: nada de rosquillas perfectas.
        const edge = Math.exp(-(((r - 0.72) / 0.2) ** 2));
        const fill = 0.35 * Math.max(0, 1 - r) * n;
        a = Math.min(1, edge * Math.max(0, 0.2 + 0.9 * n) * 0.8 + fill) * Math.max(0, Math.min(1, (1 - r) * 6));
      } else {
        a = Math.max(0, 1 - r) ** 1.4 * (0.75 + 0.35 * n);
      }
      const o = (y * S + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = 255;
      img.data[o + 3] = Math.round(Math.min(1, a) * 255);
    }
  ctx.putImageData(img, 0, 0);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

class Pool {
  readonly mesh: Mesh;
  private ps: P[] = [];
  private mats: Float32Array;
  private cols: Float32Array;
  private m = new Matrix();
  private q = new Quaternion();
  private sc = new Vector3();
  private pp = new Vector3();
  private flatQ = Quaternion.RotationAxis(new Vector3(1, 0, 0), Math.PI / 2);
  constructor(
    scene: Scene,
    name: string,
    private max: number,
    private flat: boolean,
    alphaIndex: number,
  ) {
    const m = MeshBuilder.CreatePlane(name, { size: 1 }, scene);
    const mat = new StandardMaterial(name + 'M', scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.White();
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.opacityTexture = blobTex(scene, name + 'T', flat);
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    m.material = mat;
    m.hasVertexAlpha = true;
    m.alphaIndex = alphaIndex;
    m.isPickable = false;
    this.mats = new Float32Array(max * 16);
    this.cols = new Float32Array(max * 4);
    m.thinInstanceSetBuffer('matrix', this.mats, 16, false);
    m.thinInstanceSetBuffer('color', this.cols, 4, false);
    m.thinInstanceCount = 0;
    m.alwaysSelectAsActiveMesh = true;
    m.setEnabled(false);
    this.mesh = m;
  }

  get count() {
    return this.ps.length;
  }

  emit(p: Partial<P> & { x: number; z: number }) {
    if (this.ps.length >= this.max) this.ps.shift();
    this.ps.push({ y: 0.06, vx: 0, vy: 0, vz: 0, age: 0, life: 1.5, s0: 1, s1: 3, r: 1, g: 1, b: 1, a: 0.8, grav: 0, drag: 0, rot: Math.random() * 6.28, ...p });
  }

  update(dt: number, cam: Camera) {
    const ps = this.ps;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.age += dt;
      if (p.age >= p.life) {
        ps.splice(i, 1);
        continue;
      }
      const d = Math.max(0, 1 - p.drag * dt);
      p.vx *= d;
      p.vz *= d;
      p.vy = p.vy * d - p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.grav > 0 && p.y < 0.02) {
        // Gota que vuelve al agua: se acaba.
        p.age = p.life;
      }
    }
    const n = ps.length;
    this.mesh.setEnabled(n > 0);
    if (!n) return;
    const camQ = cam.absoluteRotation;
    for (let i = 0; i < n; i++) {
      const p = ps[i];
      const k = p.age / p.life;
      const s = p.s0 + (p.s1 - p.s0) * Math.sqrt(k);
      this.sc.set(s, s, s);
      this.pp.set(p.x, p.y, p.z);
      if (this.flat) {
        Quaternion.RotationYawPitchRollToRef(p.rot, 0, 0, this.q);
        this.q.multiplyInPlace(this.flatQ);
      } else {
        Quaternion.RotationAxisToRef(Vector3.Forward(), p.rot + k, this.q);
        camQ.multiplyToRef(this.q, this.q);
      }
      Matrix.ComposeToRef(this.sc, this.q, this.pp, this.m);
      this.m.copyToArray(this.mats, i * 16);
      // Aparece rápido y se desvanece despacio.
      const a = p.a * Math.min(1, k * 8) * (1 - k) * (1 - k * 0.3);
      this.cols[i * 4] = p.r;
      this.cols[i * 4 + 1] = p.g;
      this.cols[i * 4 + 2] = p.b;
      this.cols[i * 4 + 3] = a;
    }
    this.mesh.thinInstanceCount = n;
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceBufferUpdated('color');
  }
}

export class Fx {
  readonly foam: Pool;
  readonly puff: Pool;
  /** Tono de la luz (las partículas no reciben luz: se oscurecen de noche a mano). */
  light = 1;
  constructor(scene: Scene, low: boolean) {
    this.foam = new Pool(scene, 'fxFoam', low ? 40 : 80, true, 12);
    this.puff = new Pool(scene, 'fxPuff', low ? 40 : 90, false, 20);
  }

  /** Salpicón: anillo de espuma y unas gotas que saltan. */
  splash(x: number, z: number, size = 1, drops = 6) {
    const L = this.light;
    this.foam.emit({ x, z, s0: size * 0.6, s1: size * 3.2, life: 1.4 + size * 0.3, a: 0.9, r: L, g: L, b: L });
    for (let i = 0; i < drops; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (1 + Math.random() * 1.5) * size;
      this.puff.emit({ x, y: 0.2, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: (3 + Math.random() * 2.5) * Math.sqrt(size), grav: 12, s0: 0.25 * size, s1: 0.55 * size, life: 1.2, a: 0.95, r: L, g: L, b: L });
    }
  }

  /** Onda suave (fondeado, un pez que salta, una gota). */
  ripple(x: number, z: number, size = 1) {
    const L = this.light;
    this.foam.emit({ x, z, s0: size * 0.5, s1: size * 4, life: 2.6, a: 0.5, r: L, g: L, b: L });
  }

  /** Bocanada de humo del escape. */
  smoke(x: number, y: number, z: number, vx: number, vz: number, dark = 0) {
    const L = this.light;
    const c = (0.82 - dark * 0.5) * (0.4 + 0.6 * L);
    this.puff.emit({ x, y, z, vx, vy: 0.9, vz, drag: 0.6, s0: 0.25, s1: 1.4, life: 2.2, a: 0.55, r: c, g: c, b: c * 1.04 });
  }

  /** Rocío de proa al cortar una ola. */
  spray(x: number, z: number, vx: number, vz: number, k = 1) {
    const L = this.light;
    for (let i = 0; i < 3; i++) {
      const sx = (Math.random() - 0.5) * 2;
      this.puff.emit({ x: x + sx * 0.4, y: 0.4, z, vx: vx + sx * 2.5 * k, vz: vz, vy: 2.5 + Math.random() * 2 * k, grav: 9, s0: 0.35, s1: 0.9 * k, life: 1, a: 0.85, r: L, g: L, b: L });
    }
  }

  update(dt: number, cam: Camera) {
    this.foam.update(dt, cam);
    this.puff.update(dt, cam);
  }
}
