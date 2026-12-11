import {
  Scene,
  Vector3,
  Color3,
  MeshBuilder,
  StandardMaterial,
  Mesh,
  TransformNode,
  LinesMesh,
  DynamicTexture,
  Quaternion,
} from '@babylonjs/core';
import type { World } from './world';
import type { StarliteColor } from '../data/tackle';

export interface AnglerLook {
  skin: string;
  jacket: string;
  pants: string;
  cap: string;
  boots: string;
  vest: string;
}

export const DEFAULT_LOOK: AnglerLook = {
  skin: '#d9a47e',
  jacket: '#2f5d7c',
  pants: '#3b3f46',
  cap: '#c9472b',
  boots: '#2a2a2a',
  vest: '#6b6f3a',
};

const UP = new Vector3(0, 1, 0);

/** Coloca un cilindro de altura 1 entre dos puntos (coordenadas del padre). */
function placeBone(mesh: Mesh, a: Vector3, b: Vector3) {
  const d = b.subtract(a);
  const len = Math.max(1e-4, d.length());
  mesh.position.copyFrom(a.add(b).scaleInPlace(0.5));
  mesh.scaling.y = len;
  if (!mesh.rotationQuaternion) mesh.rotationQuaternion = new Quaternion();
  Quaternion.FromUnitVectorsToRef(UP, d.scaleInPlace(1 / len), mesh.rotationQuaternion);
}

/** IK de dos huesos: devuelve la articulación intermedia (codo) y el extremo alcanzable (mano). */
function solveTwoBone(root: Vector3, target: Vector3, l1: number, l2: number, pole: Vector3): [Vector3, Vector3] {
  const to = target.subtract(root);
  const dist = Math.max(1e-4, to.length());
  const dir = to.scale(1 / dist);
  const d = Math.min(Math.max(dist, Math.abs(l1 - l2) + 0.001), l1 + l2 - 0.001);
  const a = (l1 * l1 + d * d - l2 * l2) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const perp = pole.subtract(dir.scale(Vector3.Dot(pole, dir)));
  if (perp.lengthSquared() < 1e-6) perp.set(0, -1, 0);
  perp.normalize();
  const elbow = root.add(dir.scale(a)).add(perp.scale(h));
  const hand = elbow.add(target.subtract(elbow).normalize().scale(l2));
  return [elbow, hand];
}

interface Arm {
  shoulder: Vector3;
  upper: Mesh;
  fore: Mesh;
  elbow: Mesh;
  hand: Mesh;
  pole: Vector3;
}

const UPPER_ARM = 0.31;
const FOREARM = 0.33;

export const STARLITE_RGB: Record<StarliteColor, Color3> = {
  verde: new Color3(0.35, 1, 0.35),
  amarillo: new Color3(1, 0.9, 0.25),
  rojo: new Color3(1, 0.25, 0.2),
  azul: new Color3(0.3, 0.6, 1),
};

/** Estado visual del aparejo para dibujar la línea. Todo en coordenadas del mundo 3D. */
export interface RigView {
  /** Punto donde termina la línea visible (entrada al agua o la jibionera si está en el aire). */
  end: Vector3;
  slack: number;
  /** Empuje lateral del viento sobre la línea (m por metro de comba; + derecha). */
  windSide?: number;
  bend: number; // 0..1
  /** Posición del nudo/starlite; null si está dentro de las anillas. */
  knot: Vector3 | null;
  knotUnderwater: boolean;
  jigInAir: Vector3 | null;
  squidHanging: Vector3 | null;
  reelTurns: number;
}

const SEGS = 18;
const ROD_PTS = 12;
/** Caña cónica: gruesa en el talón y fina en la puntera. */
const rodRadius = (i: number) => 0.02 - (0.016 * i) / (ROD_PTS - 1);

export class Angler {
  readonly root: TransformNode;
  private rod: Mesh;
  private line: LinesMesh;
  private linePts: Vector3[] = [];
  private starlite: Mesh;
  private starMat: StandardMaterial;
  private halo: Mesh;
  private haloMat: StandardMaterial;
  private jig: Mesh;
  private squid: TransformNode;
  private reel: Mesh;
  private reelHandle: Mesh;
  private body: TransformNode;
  private torso!: Mesh;
  private arms: Arm[] = [];
  private lampLens!: StandardMaterial;
  private lift = 0; // animación de tirón (rad)
  private castT = -1;
  private t = 0;
  private rodPath: Vector3[] = [];
  starliteColor: StarliteColor = 'verde';
  private mats: Record<keyof AnglerLook, StandardMaterial>;

  constructor(
    private scene: Scene,
    world: World,
    position: Vector3,
    look: AnglerLook = DEFAULT_LOOK,
    readonly name = 'pescador',
  ) {
    this.root = new TransformNode(name, scene);
    this.root.position = position;
    this.body = new TransformNode(name + '-body', scene);
    this.body.parent = this.root;

    const m = (n: string, hex: string) => {
      const mat = new StandardMaterial(name + n, scene);
      mat.diffuseColor = Color3.FromHexString(hex);
      mat.specularColor = new Color3(0.08, 0.08, 0.08);
      return mat;
    };
    this.mats = {
      skin: m('skin', look.skin),
      jacket: m('jacket', look.jacket),
      pants: m('pants', look.pants),
      cap: m('cap', look.cap),
      boots: m('boots', look.boots),
      vest: m('vest', look.vest ?? DEFAULT_LOOK.vest),
    };
    this.buildBody(m);

    // Caña.
    const rodMat = new StandardMaterial(name + 'rod', scene);
    rodMat.diffuseColor = new Color3(0.08, 0.08, 0.1);
    rodMat.specularColor = new Color3(0.6, 0.6, 0.6);
    this.rodPath = this.computeRodPath(0);
    this.rod = MeshBuilder.CreateTube(name + 'rodTube', { path: this.rodPath, radiusFunction: rodRadius, tessellation: 6, updatable: true }, scene);
    this.rod.material = rodMat;
    // Carrete de spinning bajo la caña: bobina, cuerpo y manivela (a la izquierda).
    const reelMat = m('reelm', '#b8b8c0');
    reelMat.specularColor = new Color3(0.7, 0.7, 0.7);
    const reel = MeshBuilder.CreateCylinder('reel', { height: 0.07, diameter: 0.1, tessellation: 14 }, scene);
    reel.rotation.x = Math.PI / 2; // eje de la bobina a lo largo de la caña
    reel.material = reelMat;
    reel.parent = this.root;
    const spool = MeshBuilder.CreateCylinder('spool', { height: 0.04, diameter: 0.085, tessellation: 14 }, scene);
    spool.material = m('spoolm', '#c9472b');
    spool.parent = reel;
    spool.position.y = 0.05;
    this.reel = reel;
    const crank = new TransformNode(name + 'crank', scene);
    crank.parent = this.root;
    this.reelHandle = MeshBuilder.CreateBox('handle', { width: 0.015, height: 0.075, depth: 0.015 }, scene);
    this.reelHandle.material = reelMat;
    this.reelHandle.parent = crank;
    this.reelHandle.position.y = 0.037;
    const knob = MeshBuilder.CreateCylinder('knob', { height: 0.035, diameter: 0.022, tessellation: 8 }, scene);
    knob.rotation.z = Math.PI / 2;
    knob.material = m('knobm', '#1b1b1b');
    knob.parent = this.reelHandle;
    knob.position.set(-0.02, 0.037, 0);

    // Línea.
    for (let i = 0; i <= SEGS; i++) this.linePts.push(Vector3.Zero());
    this.line = MeshBuilder.CreateLines(name + 'line', { points: this.linePts, updatable: true }, scene);
    this.line.color = new Color3(0.85, 0.95, 0.75);
    this.line.alpha = 0.75;

    // Starlite (luz química en el nudo).
    this.starMat = new StandardMaterial(name + 'starm', scene);
    this.starMat.disableLighting = true;
    this.starlite = MeshBuilder.CreateCapsule(name + 'star', { radius: 0.03, height: 0.16, tessellation: 6 }, scene);
    this.starlite.material = this.starMat;
    this.starlite.renderingGroupId = 1;
    world.addGlow(this.starlite);
    const tex = new DynamicTexture(name + 'haloTex', 64, scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.3, 'rgba(255,255,255,0.35)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 64, 64);
    tex.update();
    tex.hasAlpha = true;
    this.haloMat = new StandardMaterial(name + 'halo', scene);
    this.haloMat.disableLighting = true;
    this.haloMat.diffuseTexture = tex;
    this.haloMat.opacityTexture = tex;
    this.haloMat.useAlphaFromDiffuseTexture = true;
    this.halo = MeshBuilder.CreatePlane(name + 'haloP', { size: 0.9 }, scene);
    this.halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.halo.material = this.haloMat;
    this.halo.renderingGroupId = 1;

    // Jibionera (visible en el aire) y calamar colgando al sacarlo.
    this.jig = MeshBuilder.CreateCapsule(name + 'jig', { radius: 0.03, height: 0.14, tessellation: 6 }, scene);
    const jm = new StandardMaterial(name + 'jigm', scene);
    jm.diffuseColor = new Color3(1, 0.45, 0.1);
    jm.emissiveColor = new Color3(0.25, 0.1, 0.02);
    this.jig.material = jm;
    this.squid = this.buildSquid();
    this.squid.setEnabled(false);
  }

  private buildSquid(): TransformNode {
    const s = this.scene;
    const node = new TransformNode(this.name + 'squid', s);
    const mat = new StandardMaterial(this.name + 'sqm', s);
    mat.diffuseColor = new Color3(0.92, 0.75, 0.7);
    mat.emissiveColor = new Color3(0.15, 0.08, 0.08);
    mat.specularColor = new Color3(0.6, 0.6, 0.6);
    const mantle = MeshBuilder.CreateCapsule('mantle', { radius: 0.05, height: 0.3, tessellation: 8 }, s);
    mantle.material = mat;
    mantle.parent = node;
    mantle.position.y = 0.2;
    const fin = MeshBuilder.CreateBox('fin', { width: 0.14, height: 0.08, depth: 0.01 }, s);
    fin.rotation.z = Math.PI / 4;
    fin.material = mat;
    fin.parent = node;
    fin.position.y = 0.32;
    for (let i = 0; i < 8; i++) {
      const tnt = MeshBuilder.CreateCylinder('tnt', { height: 0.14, diameterTop: 0.012, diameterBottom: 0.003, tessellation: 4 }, s);
      const a = (i / 8) * Math.PI * 2;
      tnt.position.set(Math.cos(a) * 0.02, -0.02, Math.sin(a) * 0.02);
      tnt.rotation.set(Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3);
      tnt.material = mat;
      tnt.parent = node;
    }
    return node;
  }

  /**
   * Cuerpo en coordenadas locales (pies en el origen, +z hacia el mar, +x a la derecha).
   * Proporciones algo estilizadas, tipo juego de skate moderno, pero con articulaciones.
   */
  private buildBody(m: (n: string, hex: string) => StandardMaterial) {
    const s = this.scene;
    const P = this.mats;
    const add = <T extends Mesh>(mesh: T, mat: StandardMaterial, x = 0, y = 0, z = 0): T => {
      mesh.material = mat;
      mesh.position.set(x, y, z);
      mesh.parent = this.body;
      return mesh;
    };
    const bone = (n: string, r: number, mat: StandardMaterial) =>
      add(MeshBuilder.CreateCylinder(n, { height: 1, diameterTop: r * 1.8, diameterBottom: r * 2, tessellation: 10 }, s), mat);
    const joint = (n: string, r: number, mat: StandardMaterial, p?: Vector3) => {
      const j = add(MeshBuilder.CreateSphere(n, { diameter: r * 2, segments: 8 }, s), mat);
      if (p) j.position.copyFrom(p);
      return j;
    };
    const dark = m('dark', '#1c1d20');
    const sole = m('sole', '#d8d2c4');

    // Piernas: postura abierta, rodillas algo flexionadas, la derecha un poco adelantada.
    for (const side of [-1, 1]) {
      const fz = side > 0 ? 0.07 : -0.02;
      const hip = new Vector3(side * 0.11, 0.93, 0);
      const knee = new Vector3(side * 0.13, 0.52, fz + 0.07);
      const ankle = new Vector3(side * 0.14, 0.13, fz);
      placeBone(bone('thigh', 0.088, P.pants), hip, knee);
      joint('knee', 0.08, P.pants, knee);
      placeBone(bone('shin', 0.072, P.pants), knee, ankle);
      // Bota: caña, pie y suela clara.
      add(MeshBuilder.CreateCylinder('bootTop', { height: 0.2, diameterTop: 0.15, diameterBottom: 0.16, tessellation: 10 }, s), P.boots, ankle.x, 0.16, fz);
      const foot = add(MeshBuilder.CreateCapsule('foot', { radius: 0.07, height: 0.3, tessellation: 8 }, s), P.boots, ankle.x, 0.07, fz + 0.06);
      foot.rotation.x = Math.PI / 2;
      foot.scaling.set(1.05, 1, 0.75);
      const so = add(MeshBuilder.CreateBox('sole', { width: 0.14, height: 0.025, depth: 0.3 }, s), sole, ankle.x, 0.012, fz + 0.06);
      so.rotation.y = side * 0.08;
    }
    // Cadera y cinturón.
    const pelvis = add(MeshBuilder.CreateSphere('pelvis', { diameter: 0.38, segments: 10 }, s), P.pants, 0, 0.95, 0);
    pelvis.scaling.set(1, 0.6, 0.78);
    add(MeshBuilder.CreateTorus('belt', { diameter: 0.33, thickness: 0.035, tessellation: 18 }, s), dark, 0, 1.02, 0).scaling.z = 0.8;

    // Tronco: chaqueta y chaleco de pesca con bolsillos.
    this.torso = add(MeshBuilder.CreateCapsule('torso', { radius: 0.19, height: 0.66, tessellation: 12 }, s), P.jacket, 0, 1.25, 0);
    this.torso.scaling.z = 0.74;
    const vest = add(
      MeshBuilder.CreateCylinder('vest', { height: 0.44, diameterTop: 0.415, diameterBottom: 0.43, tessellation: 16 }, s),
      P.vest,
      0,
      1.2,
      0,
    );
    vest.scaling.z = 0.8;
    // Abertura del chaleco (cremallera) y bolsillos frontales.
    add(MeshBuilder.CreateBox('zip', { width: 0.025, height: 0.4, depth: 0.01 }, s), dark, 0, 1.21, 0.168);
    for (const [x, y, w, h] of [
      [-0.09, 1.13, 0.1, 0.1],
      [0.09, 1.13, 0.1, 0.1],
      [-0.085, 1.28, 0.08, 0.07],
      [0.085, 1.28, 0.08, 0.07],
    ]) {
      const pk = add(MeshBuilder.CreateBox('pocket', { width: w, height: h, depth: 0.03 }, s), P.vest, x, y, 0.168 - Math.abs(x) * 0.3);
      pk.rotation.y = Math.sign(x) * 0.35;
      const flap = add(MeshBuilder.CreateBox('flap', { width: w * 1.05, height: 0.022, depth: 0.035 }, s), dark, x, y + h / 2, 0.172 - Math.abs(x) * 0.3);
      flap.rotation.y = pk.rotation.y;
    }
    // Bolsa de jibioneras en bandolera (cadera izquierda) con su correa.
    const bag = add(MeshBuilder.CreateBox('bag', { width: 0.09, height: 0.2, depth: 0.26 }, s), dark, -0.26, 0.98, -0.02);
    bag.rotation.z = 0.08;
    // Correa: del hombro derecho a la cadera izquierda, por delante y por detrás.
    for (const z of [0.178, -0.178]) {
      const st = add(MeshBuilder.CreateBox('strap', { width: 0.04, height: 0.56, depth: 0.012 }, s), dark, -0.04, 1.21, z);
      st.rotation.z = -0.66;
    }

    // Hombros, cuello y cabeza.
    for (const side of [-1, 1]) joint('shoulder', 0.085, P.jacket, new Vector3(side * 0.2, 1.47, 0));
    add(MeshBuilder.CreateCylinder('collar', { height: 0.06, diameter: 0.17, tessellation: 12 }, s), P.jacket, 0, 1.56, 0);
    add(MeshBuilder.CreateCylinder('neck', { height: 0.1, diameter: 0.1, tessellation: 10 }, s), P.skin, 0, 1.6, 0.01);
    const head = add(MeshBuilder.CreateSphere('head', { diameter: 0.25, segments: 14 }, s), P.skin, 0, 1.75, 0.02);
    head.scaling.set(0.95, 1.08, 1);
    const jaw = add(MeshBuilder.CreateSphere('jaw', { diameter: 0.17, segments: 10 }, s), P.skin, 0, 1.68, 0.05);
    jaw.scaling.set(1, 0.7, 1);
    const nose = add(MeshBuilder.CreateCylinder('nose', { height: 0.06, diameterTop: 0.012, diameterBottom: 0.04, tessellation: 6 }, s), P.skin, 0, 1.745, 0.145);
    nose.rotation.x = Math.PI / 2 + 0.35;
    for (const side of [-1, 1]) {
      const ear = add(MeshBuilder.CreateSphere('ear', { diameter: 0.06, segments: 6 }, s), P.skin, side * 0.12, 1.74, 0.0);
      ear.scaling.set(0.45, 1, 0.75);
      add(MeshBuilder.CreateSphere('eye', { diameter: 0.025, segments: 6 }, s), dark, side * 0.045, 1.775, 0.125);
    }
    // Barba corta (sombra en la mandíbula).
    const beard = add(MeshBuilder.CreateSphere('beard', { diameter: 0.18, segments: 10, slice: 0.5 }, s), m('beard', '#4a3b30'), 0, 1.69, 0.045);
    beard.rotation.x = Math.PI;
    beard.scaling.set(1.02, 0.55, 1.02);

    // Gorra: copa, visera y frontal con su cinta.
    const crown = add(MeshBuilder.CreateSphere('cap', { diameter: 0.27, segments: 14, slice: 0.5 }, s), P.cap, 0, 1.79, 0.01);
    crown.scaling.y = 0.85;
    const brim = add(MeshBuilder.CreateCylinder('brim', { height: 0.015, diameter: 0.2, tessellation: 16 }, s), P.cap, 0, 1.795, 0.13);
    brim.scaling.z = 0.8;
    brim.rotation.x = 0.12;
    add(MeshBuilder.CreateTorus('lampBand', { diameter: 0.26, thickness: 0.018, tessellation: 20 }, s), dark, 0, 1.82, 0.01);
    add(MeshBuilder.CreateBox('lamp', { width: 0.07, height: 0.045, depth: 0.035 }, s), dark, 0, 1.845, 0.13);
    this.lampLens = new StandardMaterial(this.name + 'lens', s);
    this.lampLens.diffuseColor = new Color3(0.9, 0.9, 0.8);
    const lens = add(MeshBuilder.CreateCylinder('lens', { height: 0.01, diameter: 0.032, tessellation: 10 }, s), this.lampLens, 0, 1.845, 0.15);
    lens.rotation.x = Math.PI / 2;

    // Brazos (se colocan cada fotograma con IK hacia la empuñadura y la manivela).
    for (const side of [1, -1]) {
      const arm: Arm = {
        shoulder: new Vector3(side * 0.2, 1.46, 0),
        upper: bone('upperArm', 0.062, P.jacket),
        fore: bone('forearm', 0.052, P.jacket),
        elbow: joint('elbow', 0.058, P.jacket),
        hand: add(MeshBuilder.CreateSphere('hand', { diameter: 0.085, segments: 8 }, s), P.skin),
        pole: new Vector3(side * 0.8, -1, -0.3).normalize(),
      };
      arm.hand.scaling.set(0.8, 1, 1.2);
      this.arms.push(arm);
    }
  }

  /** En primera persona se oculta el cuerpo (solo se ven caña y línea). */
  setBodyVisible(v: boolean) {
    this.body.setEnabled(v);
  }

  setLook(look: AnglerLook) {
    (Object.keys(look) as (keyof AnglerLook)[]).forEach((k) => {
      if (this.mats[k] && look[k]) this.mats[k].diffuseColor = Color3.FromHexString(look[k]);
    });
  }

  /** Mano que sujeta la caña (empuñadura sobre el portacarretes), en el mundo. */
  private hand(): Vector3 {
    return this.root.position.add(new Vector3(0.22, 1.12, 0.36));
  }

  /** Coloca carrete, manivela y brazos según la caña en este fotograma. */
  private poseArms(reelTurns: number) {
    const pitch = 0.87 + this.lift + this.castLift();
    const d = new Vector3(0, Math.sin(pitch), Math.cos(pitch));
    const below = new Vector3(0, -Math.cos(pitch), Math.sin(pitch));
    const hLocal = this.hand().subtract(this.root.position);
    // Carrete justo bajo la mano, colgando del portacarretes.
    const reelPos = hLocal.add(d.scale(0.05)).add(below.scale(0.085));
    this.reel.position.copyFrom(reelPos);
    this.reel.rotation.x = Math.PI / 2 - pitch;
    const crank = this.reelHandle.parent as TransformNode;
    crank.position.copyFrom(reelPos.add(new Vector3(-0.055, 0, 0)));
    const a = reelTurns * Math.PI * 2;
    crank.rotation.x = a;
    // Punto del pomo de la manivela.
    const knob = crank.position.add(new Vector3(-0.02, Math.cos(a) * 0.075, Math.sin(a) * 0.075));

    const [right, left] = this.arms;
    // Mano derecha en la empuñadura; izquierda en la manivela (o en el talón si se lanza).
    const leftTarget = this.castT >= 0 ? hLocal.add(d.scale(-0.32)).add(new Vector3(-0.04, 0, 0)) : knob;
    this.poseArm(right, hLocal);
    this.poseArm(left, leftTarget);
  }

  private poseArm(arm: Arm, target: Vector3) {
    const [elbow, hand] = solveTwoBone(arm.shoulder, target, UPPER_ARM, FOREARM, arm.pole);
    placeBone(arm.upper, arm.shoulder, elbow);
    placeBone(arm.fore, elbow, hand);
    arm.elbow.position.copyFrom(elbow);
    arm.hand.position.copyFrom(hand);
  }

  private computeRodPath(bend: number, toward?: Vector3): Vector3[] {
    const pitch = 0.87 + this.lift + this.castLift();
    const d = new Vector3(0, Math.sin(pitch), Math.cos(pitch));
    const h = this.hand();
    const butt = h.add(d.scale(-0.4));
    const tipStraight = h.add(d.scale(2.1));
    let bendVec = new Vector3(0, -1, 0.3);
    if (toward) bendVec = toward.subtract(tipStraight).normalize();
    const tip = tipStraight.add(bendVec.scale(bend * 0.7));
    const ctrl = h.add(d.scale(1.25));
    const pts: Vector3[] = [];
    for (let i = 0; i < ROD_PTS; i++) {
      const k = i / (ROD_PTS - 1);
      const a = butt.scale((1 - k) * (1 - k));
      const b = ctrl.scale(2 * k * (1 - k));
      const c = tip.scale(k * k);
      pts.push(a.add(b).add(c));
    }
    return pts;
  }

  private castLift(): number {
    if (this.castT < 0) return 0;
    const k = this.castT;
    // Atrás y luego un latigazo hacia delante.
    if (k < 0.35) return (k / 0.35) * 0.9;
    if (k < 0.55) return 0.9 - ((k - 0.35) / 0.2) * 1.5;
    return -0.6 * (1 - (k - 0.55) / 0.45);
  }

  tip(): Vector3 {
    return this.rodPath[ROD_PTS - 1].clone();
  }

  jerkAnim(strength: number) {
    this.lift = 0.25 + 0.35 * strength;
  }

  castAnim() {
    this.castT = 0;
  }

  update(dt: number, v: RigView, nightLevel: number) {
    this.t += dt;
    this.lift *= Math.exp(-7 * dt);
    if (this.castT >= 0) {
      this.castT += dt / 0.9;
      if (this.castT > 1) this.castT = -1;
    }
    // Respiración.
    const br = Math.sin(this.t * 1.3);
    this.torso.scaling.x = 1 + br * 0.015;
    this.torso.scaling.z = 0.74 + br * 0.02;
    this.lampLens.emissiveColor = new Color3(1, 0.95, 0.8).scale(0.15 + 0.85 * nightLevel);
    this.poseArms(v.reelTurns);

    this.rodPath = this.computeRodPath(v.bend, v.end);
    MeshBuilder.CreateTube(this.name + 'rodTube', { path: this.rodPath, radiusFunction: rodRadius, instance: this.rod });
    const tip = this.tip();

    // Línea con comba si hay hilo suelto.
    // Comba bien visible: hilo flojo o jibionera en el fondo; el viento de costado la embolsa.
    const sag = Math.min(6, 0.12 + v.slack * 0.9) * (1 - v.bend * 0.85);
    const side = (v.windSide ?? 0) * Math.min(4, 0.3 + v.slack) * (1 - v.bend);
    const mid = Vector3.Lerp(tip, v.end, 0.5).add(new Vector3(side, -sag, 0));
    this.line.color = v.slack > 1 ? new Color3(1, 0.85, 0.5) : new Color3(0.85, 0.95, 0.75);
    for (let i = 0; i <= SEGS; i++) {
      const k = i / SEGS;
      const a = tip.scale((1 - k) * (1 - k));
      const b = mid.scale(2 * k * (1 - k));
      const c = v.end.scale(k * k);
      this.linePts[i] = a.add(b).add(c);
    }
    this.line = MeshBuilder.CreateLines(this.name + 'line', { points: this.linePts, instance: this.line });

    // Starlite.
    const col = STARLITE_RGB[this.starliteColor];
    const show = v.knot !== null;
    this.starlite.setEnabled(show);
    this.halo.setEnabled(show && nightLevel > 0.2);
    if (show && v.knot) {
      this.starlite.position.copyFrom(v.knot);
      const dir = tip.subtract(v.knot).normalize();
      this.starlite.lookAt(v.knot.add(dir));
      this.starlite.rotation.x += Math.PI / 2;
      const under = v.knotUnderwater ? 0.35 : 1;
      this.starMat.emissiveColor = col.scale((0.35 + 0.65 * nightLevel) * under);
      this.halo.position.copyFrom(v.knot);
      this.haloMat.emissiveColor = col;
      this.haloMat.diffuseColor = col;
      this.haloMat.alpha = nightLevel * 0.8 * under;
      this.halo.scaling.setAll(v.knotUnderwater ? 1.6 : 1);
    }

    this.jig.setEnabled(v.jigInAir !== null && v.squidHanging === null);
    if (v.jigInAir) this.jig.position.copyFrom(v.jigInAir);
    this.squid.setEnabled(v.squidHanging !== null);
    if (v.squidHanging) {
      this.squid.position.copyFrom(v.squidHanging);
      this.squid.rotation.y = Math.sin(this.t * 2) * 0.4;
      this.squid.rotation.z = Math.sin(this.t * 3.1) * 0.15;
    }
  }
}
