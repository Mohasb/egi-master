import { Scene, Vector3, Color3, MeshBuilder, StandardMaterial, Mesh, Matrix } from '@babylonjs/core';
import { Rng, clamp } from '../sim/rng';
import { pbr } from './look';
import { noiseRock } from './env/shapes';

/** Cabo de fondeo: va de una boya en superficie a un muerto en el fondo. Se puede enganchar la jibionera. */
export interface Rope {
  x: number;
  z: number;
}

interface Fish {
  /** Posición en el búfer de su malla (thin instances). */
  i: number;
  ox: number;
  oy: number;
  oz: number;
  ph: number;
}

interface School {
  fish: Fish[];
  pos: Vector3;
  dir: Vector3;
  speed: number;
  turn: number;
  big: boolean;
}

/**
 * Lo que se ve bajo el agua con el agua clara: bancos de pececillos que pasan, algún pez suelto,
 * praderas de posidonia, piedras grandes a lo lejos y los cabos de las boyas de fondeo.
 */
export class Underwater {
  readonly ropes: Rope[] = [
    { x: 9, z: 32 },
    { x: -6, z: 46 },
    { x: 26, z: 58 },
    { x: -26, z: 78 },
    { x: 40, z: 94 },
    { x: 4, z: 104 },
  ];
  private schools: School[] = [];
  private buoys: { ph: number }[] = [];
  /** Boyas de los cabos: una sola malla con una copia por boya (se mecen cada una a su ritmo). */
  private buoyHost: Mesh | null = null;
  private buoyBuf = new Float32Array(0);
  /** Peces: una malla para los pequeños y otra para los grandes (thin instances que se mueven). */
  private fishHosts: Mesh[] = [];
  private fishBufs: Float32Array[] = [];
  private fm = new Matrix();
  /** Cabos, muertos y boyas (son del puerto). */
  private ropeMeshes: Mesh[] = [];
  private rng = new Rng(91);
  private focus = new Vector3(0, 0, 0);
  private yaw = 0;

  constructor(
    private scene: Scene,
    private depthAt: (x: number, z: number) => number,
  ) {
    this.buildRopes();
    this.buildMeadows();
    this.buildBoulders();
    this.buildFish();
  }

  private mat(name: string, c: Color3, emissive = 0): StandardMaterial {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = c;
    m.specularColor = new Color3(0.05, 0.05, 0.05);
    if (emissive) m.emissiveColor = c.scale(emissive);
    return m;
  }

  private buildRopes() {
    const s = this.scene;
    const ropeMat = this.mat('ropeM', new Color3(0.75, 0.62, 0.32), 0.25);
    const buoyMat = this.mat('mbuoyM', new Color3(0.95, 0.95, 0.92), 0.15);
    const blockMat = this.mat('muertoM', new Color3(0.35, 0.34, 0.32));
    const tubes: Mesh[] = [];
    const blocks: Mesh[] = [];
    const buoyPos: number[] = [];
    this.ropes.forEach((r, i) => {
      const d = this.depthAt(r.x, r.z);
      // Algo de comba: la corriente y el viento lo empujan.
      const path: Vector3[] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        path.push(new Vector3(r.x + Math.sin(t * Math.PI) * 0.5, -t * d, r.z + t * 0.6));
      }
      const tube = MeshBuilder.CreateTube('rope' + i, { path, radius: 0.025, tessellation: 5 }, s);
      tube.material = ropeMat;
      tubes.push(tube);
      const block = MeshBuilder.CreateBox('muerto' + i, { width: 0.7, height: 0.4, depth: 0.7 }, s);
      block.position.set(r.x, -d + 0.15, r.z + 0.6);
      block.material = blockMat;
      blocks.push(block);
      // La primera ya tiene su boya con banderín en la escena.
      if (i > 0) {
        buoyPos.push(r.x, r.z);
        this.buoys.push({ ph: i * 1.7 });
      }
    });
    // Rendimiento: los seis cabos son una malla, los seis muertos otra y las boyas una con copias.
    for (const [g, nm] of [[tubes, 'rope'], [blocks, 'muerto']] as const) {
      const m = Mesh.MergeMeshes(g, true, true);
      if (!m) continue;
      m.name = nm;
      m.freezeWorldMatrix();
      m.doNotSyncBoundingInfo = true;
      this.ropeMeshes.push(m);
    }
    const b = MeshBuilder.CreateSphere('mbuoy', { diameter: 0.55, segments: 8 }, s);
    b.material = buoyMat;
    const n = buoyPos.length / 2;
    this.buoyBuf = new Float32Array(n * 16);
    for (let i = 0; i < n; i++) {
      Matrix.TranslationToRef(buoyPos[i * 2], 0.1, buoyPos[i * 2 + 1], this.fm);
      this.fm.copyToArray(this.buoyBuf, i * 16);
    }
    b.thinInstanceSetBuffer('matrix', this.buoyBuf, 16, false);
    b.thinInstanceRefreshBoundingInfo(false);
    // Se mecen: que no se descarten por una caja de hace un rato.
    b.alwaysSelectAsActiveMesh = true;
    this.buoyHost = b;
    this.ropeMeshes.push(b);
  }

  /** Praderas de posidonia: manchas densas de cintas verdes que se mecen. */
  private buildMeadows() {
    const s = this.scene;
    const rng = new Rng(23);
    const bladeMat = this.mat('meadowM', new Color3(0.09, 0.27, 0.13), 0.12);
    bladeMat.backFaceCulling = false;
    const blade = MeshBuilder.CreatePlane('mblade', { width: 0.1, height: 1 }, s);
    blade.material = bladeMat;
    blade.isVisible = false;
    blade.setPivotPoint(new Vector3(0, -0.5, 0));
    const patches: [number, number, number][] = [
      [-12, 30, 6],
      [14, 44, 7],
      [-30, 52, 6],
      [32, 70, 8],
      [-8, 72, 7],
      [10, 88, 6],
      [-32, 98, 7],
      [48, 112, 6],
      [-56, 60, 6],
      [-60, 100, 7],
      [80, 60, 7],
      [76, 110, 6],
      [-20, 130, 7],
      [20, 150, 8],
    ];
    let n = 0;
    for (const [cx, cz, r] of patches) {
      for (let k = 0; k < 70; k++) {
        const a = rng.range(0, Math.PI * 2);
        const d = Math.sqrt(rng.next()) * r;
        const x = cx + Math.cos(a) * d;
        const z = cz + Math.sin(a) * d * 0.7;
        const h = rng.range(0.5, 1.1);
        const bl = blade.createInstance('mb' + n++);
        bl.position.set(x, -this.depthAt(x, z) + h / 2, z);
        bl.scaling.set(1, h, 1);
        bl.rotation.set(rng.range(-0.25, 0.25), rng.range(0, 3), rng.range(-0.25, 0.25));
      }
    }
  }

  /** Piedras grandes sueltas: se intuyen a lo lejos con el agua clara. */
  private buildBoulders() {
    const s = this.scene;
    const rng = new Rng(57);
    const m = pbr(s, 'boulderM', new Color3(0.2, 0.27, 0.27), 0.9);
    m.emissiveColor = new Color3(0.02, 0.035, 0.035);
    const base = noiseRock(s, 'boulder', 23, { detail: 3, flat: 0.8 });
    base.material = m;
    base.isVisible = false;
    for (let i = 0; i < 70; i++) {
      const x = rng.range(-90, 95);
      const z = rng.range(8, 160);
      const sc = rng.range(0.6, 1.8);
      const b = base.createInstance('bd' + i);
      b.position.set(x, -this.depthAt(x, z) + sc * 0.35, z);
      b.scaling.set(sc * rng.range(0.9, 1.5), sc * rng.range(0.5, 0.9), sc * rng.range(0.9, 1.4));
      b.rotation.set(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
    }
  }

  private buildFish() {
    const s = this.scene;
    const silver = this.mat('fishM', new Color3(0.78, 0.84, 0.88), 0.25);
    silver.specularColor = new Color3(0.9, 0.9, 0.9);
    silver.specularPower = 24;
    const dark = this.mat('fishBigM', new Color3(0.42, 0.46, 0.5), 0.12);
    const small = MeshBuilder.CreateSphere('fishS', { diameter: 1, segments: 4 }, s);
    small.scaling.set(0.035, 0.05, 0.16);
    small.material = silver;
    const big = MeshBuilder.CreateSphere('fishB', { diameter: 1, segments: 6 }, s);
    big.scaling.set(0.09, 0.16, 0.45);
    big.material = dark;
    // Rendimiento: cada tipo de pez es una sola malla con una copia por pez (thin instances) cuya
    // posición se escribe cada fotograma; la escala va ya en los vértices.
    for (const m of [small, big]) {
      m.bakeCurrentTransformIntoVertices();
      m.alwaysSelectAsActiveMesh = true;
      m.isPickable = false;
    }
    const counts = [0, 0];
    const plan: { big: boolean; count: number }[] = [];
    for (let i = 0; i < 6; i++) {
      const isBig = i >= 4;
      const count = isBig ? 1 : 16;
      plan.push({ big: isBig, count });
      counts[isBig ? 1 : 0] += count;
    }
    this.fishHosts = [small, big];
    this.fishBufs = counts.map((c) => new Float32Array(c * 16));
    const next = [0, 0];
    for (const p of plan) {
      const fish: Fish[] = [];
      for (let k = 0; k < p.count; k++) {
        fish.push({ i: next[p.big ? 1 : 0]++, ox: this.rng.range(-0.9, 0.9), oy: this.rng.range(-0.3, 0.3), oz: this.rng.range(-0.9, 0.9), ph: this.rng.range(0, 6) });
      }
      const sc: School = { fish, pos: new Vector3(), dir: new Vector3(1, 0, 0), speed: 1, turn: 0, big: p.big };
      this.respawn(sc, true);
      this.schools.push(sc);
    }
    this.fishHosts.forEach((h, k) => h.thinInstanceSetBuffer('matrix', this.fishBufs[k], 16, false));
    this.update(0, 0, 0.1);
  }

  /** Un banco nuevo entra por un lado de lo que ve el pescador. */
  private respawn(sc: School, anywhere = false) {
    const r = this.rng;
    const fwd = new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const right = new Vector3(fwd.z, 0, -fwd.x);
    const ahead = r.range(4, 22);
    const side = r.chance(0.5) ? 1 : -1;
    const lat = anywhere ? r.range(-10, 10) : side * r.range(12, 18);
    const p = this.focus.add(fwd.scale(ahead)).add(right.scale(lat));
    const d = this.depthAt(p.x, p.z);
    p.y = -clamp(r.range(0.6, sc.big ? 2.6 : 2.2), 0.5, Math.max(0.6, d - 0.6));
    sc.pos.copyFrom(p);
    // Cruza por delante del pescador.
    const across = right.scale(-Math.sign(lat || 1)).add(fwd.scale(r.range(-0.4, 0.4))).normalize();
    sc.dir.copyFrom(across);
    sc.speed = sc.big ? r.range(0.5, 0.9) : r.range(0.8, 1.6);
    sc.turn = r.range(-0.15, 0.15);
  }

  setHarbour(on: boolean) {
    for (const m of this.ropeMeshes) m.setEnabled(on);
  }

  /** Dónde está mirando el pescador (para que los peces pasen por delante). */
  setFocus(x: number, z: number, yaw: number) {
    this.focus.set(x, 0, z);
    this.yaw = yaw;
  }

  update(dt: number, t: number, waveAmp: number) {
    // Boyas: solo cambia la altura (elemento 13 de cada matriz).
    if (this.buoyHost?.isEnabled()) {
      for (let i = 0; i < this.buoys.length; i++) this.buoyBuf[i * 16 + 13] = 0.08 + Math.sin(t * 1.3 + this.buoys[i].ph) * waveAmp * 0.7;
      this.buoyHost.thinInstanceBufferUpdated('matrix');
    }
    const fm = this.fm;
    for (const sc of this.schools) {
      // Giran un poco y a veces dan un quiebro todos a la vez.
      const a = sc.turn * dt + (Math.sin(t * 0.7 + sc.pos.x) > 0.995 ? 0.6 : 0) * dt;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      sc.dir.set(sc.dir.x * ca + sc.dir.z * sa, 0, -sc.dir.x * sa + sc.dir.z * ca);
      sc.pos.addInPlaceFromFloats(sc.dir.x * sc.speed * dt, sc.dir.y * sc.speed * dt, sc.dir.z * sc.speed * dt);
      const d = this.depthAt(sc.pos.x, sc.pos.z);
      sc.pos.y = Math.max(sc.pos.y, -Math.max(0.5, d - 0.5));
      if (Math.hypot(sc.pos.x - this.focus.x, sc.pos.z - this.focus.z) > 34 || sc.pos.z < 1) this.respawn(sc);
      const yaw = Math.atan2(sc.dir.x, sc.dir.z);
      const buf = this.fishBufs[sc.big ? 1 : 0];
      for (const f of sc.fish) {
        const w = Math.sin(t * 6 + f.ph);
        Matrix.RotationYToRef(yaw + w * (sc.big ? 0.12 : 0.25), fm);
        fm.setTranslationFromFloats(sc.pos.x + f.ox + Math.sin(t * 0.9 + f.ph) * 0.25, sc.pos.y + f.oy + w * 0.03, sc.pos.z + f.oz + Math.cos(t * 0.8 + f.ph) * 0.25);
        fm.copyToArray(buf, f.i * 16);
      }
    }
    for (const h of this.fishHosts) h.thinInstanceBufferUpdated('matrix');
  }
}
