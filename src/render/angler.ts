import {
  Scene,
  Vector3,
  Color3,
  MeshBuilder,
  StandardMaterial,
  PBRMaterial,
  Mesh,
  TransformNode,
  LinesMesh,
  DynamicTexture,
  Quaternion,
  Matrix,
} from '@babylonjs/core';
import type { World } from './world';
import type { StarliteColor } from '../data/tackle';
import { Egi3D, egiLite } from './egi';
import type { TrashId } from '../data/economy';
import { roundedBox, castShadow, hex } from './look';
import { loft, limbPath, LIMB_PTS, surface, mat, weaveNormal, ripstopNormal, poreNormal, decal, type Section } from './angler/shapes';
import { RodDressing, blankRadius, buildReel, buildSeatBox, buildBucket, buildTray, buildPhone, mergeByMaterial } from './angler/tackle';

interface Leg {
  side: number;
  tube: Mesh;
  path: Vector3[];
  knee: Mesh;
  pocket: Mesh;
  foot: TransformNode;
  stand: [Vector3, Vector3, Vector3];
  sit: [Vector3, Vector3, Vector3];
}

/** Desplazamiento del tronco al sentarse en la caja (a la izquierda y algo detrás del pescador). */
const SIT_OFFSET = new Vector3(-0.42, -0.49, -0.22);
/** Bandeja de jibioneras abierta sobre un cubo, junto a la caja (coordenadas locales). */
const TRAY = new Vector3(-0.86, 0.36, 0.16);

/** Cosas que hace mientras espera sentado. */
export type IdleAct = 'phone' | 'tray' | 'wave' | 'bag' | 'look' | 'stretch';
const ACTS: IdleAct[] = ['phone', 'tray', 'wave', 'bag', 'look', 'stretch'];
/** Bolsa de jibioneras en la cadera izquierda (coordenadas del cuerpo). */
const BAG = new Vector3(-0.3, 0.98, 0.06);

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

/** Orienta un nodo para que su +y apunte en `dir` (unitario). */
function alignY(node: TransformNode, dir: Vector3) {
  if (!node.rotationQuaternion) node.rotationQuaternion = new Quaternion();
  Quaternion.FromUnitVectorsToRef(UP, dir, node.rotationQuaternion);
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
  side: number;
  shoulder: Vector3;
  tube: Mesh;
  path: Vector3[];
  elbow: Mesh;
  cuff: Mesh;
  /** Puño orientado con el antebrazo. */
  hand: TransformNode;
  /** Nodo sin girar en la mano (para lo que se sostiene: el móvil). */
  wrist: TransformNode;
  pole: Vector3;
}

const UPPER_ARM = 0.31;
const FOREARM = 0.33;

/** Grosor de manga (hombro → codo → muñeca) y de pernera (cadera → rodilla → tobillo). */
const taper = (r0: number, r1: number, r2: number) => (i: number) => {
  const t = i / (LIMB_PTS - 1);
  return t < 0.5 ? r0 + (r1 - r0) * (t / 0.5) : r1 + (r2 - r1) * ((t - 0.5) / 0.5);
};
const armRadius = taper(0.064, 0.05, 0.045);
const legRadius = taper(0.096, 0.073, 0.062);

// Formas del cuerpo (coordenadas del cuerpo, y = altura).
const JACKET: Section[] = [
  { y: 0.9, w: 0.158, d: 0.112, n: 2.3 },
  { y: 1.0, w: 0.156, d: 0.11, n: 2.3 },
  { y: 1.1, w: 0.162, d: 0.114, n: 2.3 },
  { y: 1.22, w: 0.176, d: 0.122, n: 2.4 },
  { y: 1.33, w: 0.19, d: 0.128, n: 2.5 },
  { y: 1.41, w: 0.197, d: 0.122, n: 2.6 },
  { y: 1.47, w: 0.185, d: 0.105, n: 2.6 },
  { y: 1.515, w: 0.14, d: 0.088, n: 2.4 },
  { y: 1.545, w: 0.085, d: 0.07 },
  { y: 1.56, w: 0.06, d: 0.055 },
];
const VEST: Section[] = [
  { y: 0.99, w: 0.176, d: 0.128, n: 2.3, g: 0.03 },
  { y: 1.1, w: 0.18, d: 0.13, n: 2.3, g: 0.03 },
  { y: 1.22, w: 0.193, d: 0.137, n: 2.4, g: 0.03 },
  { y: 1.3, w: 0.204, d: 0.142, n: 2.5, g: 0.12 },
  { y: 1.38, w: 0.21, d: 0.139, n: 2.6, g: 0.45 },
  { y: 1.44, w: 0.205, d: 0.128, n: 2.6, g: 0.8 },
  { y: 1.485, w: 0.183, d: 0.108, n: 2.6, g: 1.0 },
];
const HIPS: Section[] = [
  { y: 0.8, w: 0.11, d: 0.085 },
  { y: 0.85, w: 0.168, d: 0.112, n: 2.3 },
  { y: 0.95, w: 0.174, d: 0.118, n: 2.3 },
  { y: 1.05, w: 0.158, d: 0.11, n: 2.3 },
];
const HEAD: Section[] = [
  { y: 1.622, w: 0.03, d: 0.025, z: 0.075 },
  { y: 1.638, w: 0.058, d: 0.062, z: 0.048 },
  { y: 1.665, w: 0.084, d: 0.086, z: 0.03 },
  { y: 1.7, w: 0.095, d: 0.1, z: 0.02 },
  { y: 1.74, w: 0.1, d: 0.11, z: 0.015 },
  { y: 1.78, w: 0.102, d: 0.112, z: 0.01 },
  { y: 1.82, w: 0.098, d: 0.108, z: 0.006 },
  { y: 1.86, w: 0.085, d: 0.095, z: 0.003 },
  { y: 1.89, w: 0.06, d: 0.07 },
  { y: 1.905, w: 0.03, d: 0.035 },
  { y: 1.91, w: 0.004, d: 0.004 },
];
const grow = (secs: Section[], k: number): Section[] => secs.map((s) => ({ ...s, w: s.w + k, d: s.d + k }));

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
  /** Bajo el agua: cuánto se ve el starlite (0..1; solo cuando ya está cerca y poco hondo). */
  knotVis?: number;
  jigInAir: Vector3 | null;
  squidHanging: Vector3 | null;
  reelTurns: number;
}

const SEGS = 18;
const ROD_PTS = 24;
/** Caña cónica: gruesa en el talón y fina en la puntera. */
const rodRadius = (i: number) => blankRadius(i / (ROD_PTS - 1));

export class Angler {
  readonly root: TransformNode;
  private rod: Mesh;
  private dress: RodDressing;
  private line: LinesMesh;
  /** Tramo de hilo bajo el agua (entrada → starlite), tenue. */
  private uline: LinesMesh;
  private ulinePts = [Vector3.Zero(), Vector3.Zero()];
  private linePts: Vector3[] = [];
  private starlite: Mesh;
  private starMat: StandardMaterial;
  private halo: Mesh;
  private haloMat: StandardMaterial;
  private jig: Egi3D;
  private squid: TransformNode;
  private legs!: TransformNode;
  private legList: Leg[] = [];
  /** 0 = de pie, 1 = sentado en la caja. */
  private sit = 0;
  private wantSit = false;
  private trayLid!: Mesh;
  private squidModel!: TransformNode;
  private catchModels: Partial<Record<TrashId | 'squid', TransformNode>> = {};
  private net!: TransformNode;
  private netPole!: Mesh;
  private netHoop!: TransformNode;
  private headNode!: TransformNode;
  private phone!: TransformNode;
  private act: { kind: IdleAct; t: number; dur: number } | null = null;
  private actWait = 2;
  private lastAct: IdleAct | null = null;
  /** Hacia dónde mira (rad, + a la derecha). */
  yaw = 0;
  private reel: TransformNode;
  private rotor: TransformNode;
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
  private mats: Record<keyof AnglerLook, PBRMaterial>;

  constructor(
    private scene: Scene,
    world: World,
    position: Vector3,
    look: AnglerLook = DEFAULT_LOOK,
    readonly name = 'pescador',
  ) {
    const s = scene;
    // Se construye en el origen (las piezas fijas se fusionan en coordenadas locales) y luego se coloca.
    this.root = new TransformNode(name, s);
    this.body = new TransformNode(name + '-body', s);
    this.body.parent = this.root;
    this.legs = new TransformNode(name + '-legs', s);
    this.legs.parent = this.root;

    const weave = weaveNormal(s);
    const rip = ripstopNormal(s);
    const pores = poreNormal(s);
    const two = (m: PBRMaterial) => {
      m.backFaceCulling = false;
      m.twoSidedLighting = true;
      return m;
    };
    this.mats = {
      skin: mat(s, name + 'skin', look.skin, { rough: 0.58, bump: pores, uv: 6, bumpLevel: 0.25, sheen: 0.15 }),
      jacket: two(mat(s, name + 'jacket', look.jacket, { rough: 0.78, sheen: 0.45, bump: weave, uv: 6, bumpLevel: 0.5 })),
      pants: mat(s, name + 'pants', look.pants, { rough: 0.9, sheen: 0.35, bump: weave, uv: 7, bumpLevel: 0.6 }),
      cap: two(mat(s, name + 'cap', look.cap, { rough: 0.85, sheen: 0.4, bump: weave, uv: 4, bumpLevel: 0.5 })),
      boots: mat(s, name + 'boots', look.boots, { rough: 0.42, clearCoat: 0.35, bump: pores, uv: 3, bumpLevel: 0.25 }),
      vest: two(mat(s, name + 'vest', look.vest ?? DEFAULT_LOOK.vest, { rough: 0.82, sheen: 0.5, bump: rip, uv: 5, bumpLevel: 0.7 })),
    };
    this.buildBody();

    // Caña: blank de carbono cónico (brillante) con su vestido (empuñadura, portacarretes, anillas, puntera).
    const rodMat = mat(s, name + 'rod', '#14161b', { rough: 0.22, metal: 0.35, clearCoat: 1 });
    this.rodPath = this.computeRodPath(0);
    this.rod = MeshBuilder.CreateTube(name + 'rodTube', { path: this.rodPath, radiusFunction: rodRadius, tessellation: 12, updatable: true }, s);
    this.rod.material = rodMat;
    this.dress = new RodDressing(s, name + 'rd');
    // Carrete de spinning bajo la caña; manivela a la izquierda.
    this.reel = new TransformNode(name + 'reel', s);
    this.reel.parent = this.root;
    const crank = new TransformNode(name + 'crank', s);
    crank.parent = this.root;
    const rl = buildReel(s, name, this.reel, crank);
    this.rotor = rl.rotor;
    this.reelHandle = rl.handle;
    for (const m of [this.rod, ...this.dress.meshes, ...rl.meshes]) castShadow(m);

    // Línea.
    for (let i = 0; i <= SEGS; i++) this.linePts.push(Vector3.Zero());
    this.line = MeshBuilder.CreateLines(name + 'line', { points: this.linePts, updatable: true }, s);
    this.line.color = new Color3(0.85, 0.95, 0.75);
    this.line.alpha = 0.75;
    this.uline = MeshBuilder.CreateLines(name + 'uline', { points: this.ulinePts, updatable: true }, s);
    this.uline.color = new Color3(0.7, 0.9, 0.85);
    this.uline.setEnabled(false);

    // Starlite (luz química en el nudo).
    this.starMat = new StandardMaterial(name + 'starm', s);
    this.starMat.disableLighting = true;
    this.starlite = MeshBuilder.CreateCapsule(name + 'star', { radius: 0.03, height: 0.16, tessellation: 6 }, s);
    this.starlite.material = this.starMat;
    this.starlite.renderingGroupId = 1;
    world.addGlow(this.starlite);
    const tex = new DynamicTexture(name + 'haloTex', 64, s, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.3, 'rgba(255,255,255,0.35)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 64, 64);
    tex.update();
    tex.hasAlpha = true;
    this.haloMat = new StandardMaterial(name + 'halo', s);
    this.haloMat.disableLighting = true;
    this.haloMat.diffuseTexture = tex;
    this.haloMat.opacityTexture = tex;
    this.haloMat.useAlphaFromDiffuseTexture = true;
    this.halo = MeshBuilder.CreatePlane(name + 'haloP', { size: 0.9 }, s);
    this.halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.halo.material = this.haloMat;
    this.halo.renderingGroupId = 1;

    // Jibionera (visible en el aire) y calamar colgando al sacarlo.
    this.jig = new Egi3D(s, name + 'egi');
    this.squid = new TransformNode(name + 'catch', s);
    this.squidModel = this.buildSquid();
    this.squidModel.parent = this.squid;
    this.catchModels.squid = this.squidModel;
    this.buildTrash();
    this.setCatchModel('squid');
    this.squid.setEnabled(false);
    this.buildNet();

    this.root.position = position;
  }

  /** Basura que puede salir enganchada: cuelga por debajo del punto de la línea. */
  private buildTrash() {
    const s = this.scene;
    const node = (id: TrashId) => {
      const n = new TransformNode(this.name + id, s);
      n.parent = this.squid;
      this.catchModels[id] = n;
      return n;
    };
    const put = (m: Mesh, parent: TransformNode, mt: PBRMaterial, x: number, y: number, z: number) => {
      m.parent = parent;
      m.material = mt;
      m.position.set(x, y, z);
      return m;
    };
    const green = mat(s, this.name + 'tBoot', '#2f5d3a', { rough: 0.45, clearCoat: 0.6 });
    const boot = node('bota');
    put(roundedBox('bootLeg', { width: 0.11, height: 0.3, depth: 0.12, radius: 0.045, seg: 5 }, s), boot, green, 0, -0.17, 0);
    put(roundedBox('bootFoot', { width: 0.11, height: 0.09, depth: 0.25, radius: 0.04, seg: 5 }, s), boot, green, 0, -0.28, 0.07);
    const can = node('lata');
    put(MeshBuilder.CreateCylinder('can', { height: 0.12, diameter: 0.065, tessellation: 18 }, s), can, mat(s, this.name + 'tCan', '#c8402f', { rough: 0.3, metal: 0.8 }), 0, -0.07, 0).rotation.z = 0.4;
    const bottle = node('botella');
    const bl = MeshBuilder.CreateLathe('bot', {
      shape: [[0, -0.13], [0.036, -0.13], [0.038, -0.11], [0.038, 0.03], [0.02, 0.08], [0.014, 0.1], [0.014, 0.12], [0, 0.12]].map(([r, y]) => new Vector3(r, y, 0)),
      tessellation: 18,
    }, s);
    put(bl, bottle, mat(s, this.name + 'tBot', '#bfe3ec', { rough: 0.08, alpha: 0.6, clearCoat: 1 }), 0, -0.15, 0);
    put(MeshBuilder.CreateCylinder('cap', { height: 0.025, diameter: 0.034, tessellation: 12 }, s), bottle, mat(s, this.name + 'tCap', '#2f7de1', { rough: 0.4 }), 0, -0.02, 0);
    const bag = node('bolsa');
    const b = put(MeshBuilder.CreateSphere('bag', { diameter: 0.3, segments: 10 }, s), bag, mat(s, this.name + 'tBag', '#eef2f4', { rough: 0.3, alpha: 0.8 }), 0, -0.18, 0);
    b.scaling.set(1, 1.2, 0.35);
    const tire = node('neumatico');
    const t = put(MeshBuilder.CreateTorus('tire', { diameter: 0.45, thickness: 0.16, tessellation: 24 }, s), tire, mat(s, this.name + 'tTire', '#222226', { rough: 0.8 }), 0, -0.3, 0);
    t.rotation.x = Math.PI / 2;
  }

  /** Muestra lo que ha salido enganchado (calamar o basura). */
  setCatchModel(kind: TrashId | 'squid', weightG = 200) {
    for (const [k, n] of Object.entries(this.catchModels)) n!.setEnabled(k === kind);
    if (kind === 'squid') this.squidModel.scaling.setAll(Math.max(0.6, Math.min(2.2, Math.cbrt(weightG / 200))));
  }

  /** Salabre: aro con su red al final de un mango. */
  private buildNet() {
    const s = this.scene;
    this.net = new TransformNode(this.name + 'net', s);
    const pm = mat(s, this.name + 'netPm', '#b9bdc4', { rough: 0.3, metal: 1 });
    this.netPole = MeshBuilder.CreateCylinder(this.name + 'netPole', { height: 1, diameter: 0.035, tessellation: 10 }, s);
    this.netPole.material = pm;
    this.netPole.parent = this.net;
    this.netHoop = new TransformNode(this.name + 'hoop', s);
    this.netHoop.parent = this.net;
    const hoop = MeshBuilder.CreateTorus(this.name + 'hoopM', { diameter: 0.6, thickness: 0.025, tessellation: 24 }, s);
    hoop.material = pm;
    hoop.parent = this.netHoop;
    const mesh = MeshBuilder.CreateCylinder(this.name + 'mesh', { height: 0.45, diameterTop: 0.6, diameterBottom: 0.12, tessellation: 14, cap: Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE }, s);
    const mm = new StandardMaterial(this.name + 'meshM', s);
    mm.diffuseColor = new Color3(0.2, 0.5, 0.35);
    mm.alpha = 0.55;
    mm.backFaceCulling = false;
    mm.wireframe = true;
    mesh.material = mm;
    mesh.position.y = -0.22;
    mesh.parent = this.netHoop;
    this.net.setEnabled(false);
  }

  /** Coloca el salabre con el aro en `hoop` (mundo) o lo esconde con null. */
  setNet(hoop: Vector3 | null) {
    this.net.setEnabled(hoop !== null);
    if (!hoop) return;
    this.netHoop.position.copyFrom(hoop);
    const grip = this.toWorld(new Vector3(-0.3, 1.15, 0.25));
    const a = hoop.add(new Vector3(0, 0, -0.3));
    placeBone(this.netPole, grip, a);
  }

  /** Calamar: manto con sus aletas en rombo, cabeza con ojos grandes y brazos (con los dos tentáculos largos). */
  private buildSquid(): TransformNode {
    const s = this.scene;
    const node = new TransformNode(this.name + 'squid', s);
    const skin = decal(s, this.name + 'sqTex', 128, 128, (g, W, H) => {
      g.fillStyle = '#f3dcd2';
      g.fillRect(0, 0, W, H);
      for (let i = 0; i < 260; i++) {
        const x = (i * 71) % W;
        const y = (i * 113 + i * i) % H;
        const r = 1 + ((i * 7) % 4);
        g.fillStyle = i % 3 ? 'rgba(150,50,40,0.55)' : 'rgba(90,30,30,0.6)';
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
      }
    });
    skin.hasAlpha = false;
    const m = mat(s, this.name + 'sqm', '#ffffff', { rough: 0.25, clearCoat: 1 });
    m.albedoTexture = skin;
    m.backFaceCulling = false;
    const parts: Mesh[] = [];
    const add = (mesh: Mesh) => {
      mesh.material = m;
      parts.push(mesh);
      return mesh;
    };
    add(loft(this.name + 'mantle', [
      { y: 0.045, w: 0.028, d: 0.026 },
      { y: 0.08, w: 0.042, d: 0.038 },
      { y: 0.18, w: 0.046, d: 0.041 },
      { y: 0.28, w: 0.037, d: 0.033 },
      { y: 0.36, w: 0.02, d: 0.018 },
      { y: 0.4, w: 0.004, d: 0.004 },
    ], s, { seg: 18, capTop: true }));
    const fin = add(MeshBuilder.CreateDisc(this.name + 'fin', { radius: 0.075, tessellation: 4, sideOrientation: Mesh.DOUBLESIDE }, s));
    fin.position.y = 0.34;
    fin.scaling.set(1.1, 0.75, 1);
    const head = add(MeshBuilder.CreateSphere(this.name + 'sqh', { diameter: 0.07, segments: 12 }, s));
    head.position.y = 0.035;
    head.scaling.set(1, 0.85, 0.9);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const long = i === 2 || i === 7;
      const len = long ? 0.26 : 0.14;
      const pts: Vector3[] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        const sp = 0.02 + t * 0.03;
        pts.push(new Vector3(Math.cos(a) * sp + Math.sin(t * 4 + i) * 0.01, 0.01 - t * len, Math.sin(a) * sp + Math.cos(t * 3 + i) * 0.008));
      }
      add(MeshBuilder.CreateTube(this.name + 'tnt', { path: pts, radiusFunction: (k) => (long && k > 6 ? 0.006 : 0.008 * (1 - k / 9) + 0.0015), tessellation: 6 }, s));
    }
    const merged = Mesh.MergeMeshes(parts, true, true)!;
    merged.material = m;
    merged.parent = node;
    const eyeM = mat(s, this.name + 'sqEye', '#0c0d10', { rough: 0.05, clearCoat: 1, metal: 0.3 });
    for (const side of [-1, 1]) {
      const e = MeshBuilder.CreateSphere(this.name + 'sqEye', { diameter: 0.026, segments: 10 }, s);
      e.position.set(side * 0.03, 0.04, 0.005);
      e.material = eyeM;
      e.parent = node;
    }
    return node;
  }

  /**
   * Cuerpo en coordenadas locales (pies en el origen, +z hacia el mar, +x a la derecha).
   * Estilizado-realista: superficies suaves (lofts), miembros como tubos continuos con codos y rodillas redondeados.
   */
  private buildBody() {
    const s = this.scene;
    const P = this.mats;
    const N = this.name;
    const dark = mat(s, N + 'dark', '#1d1f22', { rough: 0.7, sheen: 0.3, bump: ripstopNormal(s), uv: 6, bumpLevel: 0.4 });
    const metal = mat(s, N + 'metal', '#b7bcc3', { rough: 0.3, metal: 1 });
    const hairM = mat(s, N + 'hair', '#3a2a20', { rough: 0.85, sheen: 0.6, bump: poreNormal(s), uv: 10, bumpLevel: 0.8 });
    hairM.backFaceCulling = false;
    hairM.twoSidedLighting = true;
    const soleM = mat(s, N + 'sole', '#d9d2c2', { rough: 0.7 });
    const eyeW = mat(s, N + 'eyeW', '#f1ede4', { rough: 0.2, clearCoat: 1 });
    const iris = mat(s, N + 'iris', '#4b6b3a', { rough: 0.2, clearCoat: 1 });
    const pupil = mat(s, N + 'pupil', '#0a0a0a', { rough: 0.1, clearCoat: 1 });
    const lip = mat(s, N + 'lip', '#8d5146', { rough: 0.5 });
    const shadowed: Mesh[] = [];
    const reg = (...ms: Mesh[]) => {
      for (const m of ms) {
        m.receiveShadows = true;
        shadowed.push(m);
      }
      return ms;
    };
    const at = <T extends Mesh>(m: T, mt: PBRMaterial, x = 0, y = 0, z = 0): T => {
      m.material = mt;
      m.position.set(x, y, z);
      return m;
    };

    // ---------------- Piernas: pantalón como tubo continuo (se actualiza cada fotograma), rodilla y bolsillo cargo.
    for (const side of [-1, 1]) {
      const fz = side > 0 ? 0.07 : -0.02;
      const hip = new Vector3(side * 0.105, 0.93, 0);
      const knee = new Vector3(side * 0.13, 0.52, fz + 0.07);
      const ankle = new Vector3(side * 0.14, 0.13, fz);
      const path = limbPath(hip, knee, ankle, 0.07);
      const tube = MeshBuilder.CreateTube(N + 'leg', { path, radiusFunction: legRadius, tessellation: 16, updatable: true }, s);
      tube.material = P.pants;
      tube.parent = this.legs;
      const kneeM = at(MeshBuilder.CreateSphere(N + 'knee', { diameter: 0.15, segments: 12 }, s), P.pants);
      kneeM.parent = this.legs;
      const pocket = at(roundedBox(N + 'cargo', { width: 0.03, height: 0.13, depth: 0.11, radius: 0.012, seg: 3 }, s), P.pants);
      pocket.parent = this.legs;
      const flap = at(roundedBox(N + 'cargoF', { width: 0.036, height: 0.03, depth: 0.118, radius: 0.01, seg: 2 }, s), P.pants, 0, 0.055, 0);
      flap.parent = pocket;
      // Bota de agua: caña, pie, suela clara y ribete (en un nodo en el tobillo; se fusiona).
      const footN = new TransformNode(N + 'footN', s);
      footN.parent = this.legs;
      const bp = [
        at(loft(N + 'bootShaft', [
          { y: 0.04, w: 0.066, d: 0.09, z: 0.03 },
          { y: 0.11, w: 0.064, d: 0.072, z: 0.01 },
          { y: 0.22, w: 0.068, d: 0.071 },
          { y: 0.31, w: 0.075, d: 0.077 },
          { y: 0.35, w: 0.08, d: 0.082 },
        ], s, { seg: 20 }), P.boots),
        at(roundedBox(N + 'bootFoot', { width: 0.118, height: 0.09, depth: 0.265, radius: 0.042, seg: 5 }, s), P.boots, 0, 0.058, 0.055),
        at(roundedBox(N + 'bootSole', { width: 0.128, height: 0.03, depth: 0.28, radius: 0.013, seg: 4 }, s), soleM, 0, 0.015, 0.055),
        at(MeshBuilder.CreateTorus(N + 'bootTop', { diameter: 0.158, thickness: 0.014, tessellation: 22 }, s), P.boots, 0, 0.348, 0),
      ];
      bp[3].scaling.z = 1.03;
      const boot = mergeByMaterial(footN, bp, N + 'boot');
      footN.rotation.y = side * 0.1;
      reg(tube, kneeM, pocket, flap, ...boot);
      const sitHip = hip.add(SIT_OFFSET);
      this.legList.push({
        side,
        tube,
        path,
        knee: kneeM,
        pocket,
        foot: footN,
        stand: [hip, knee, ankle],
        sit: [sitHip, new Vector3(side * 0.15 + SIT_OFFSET.x, 0.5, 0.2), new Vector3(side * 0.17 + SIT_OFFSET.x, 0.13, 0.26 + (side > 0 ? 0.04 : 0))],
      });
    }

    // ---------------- Caja-asiento, cubo y bandeja de jibioneras.
    const props = [
      ...buildSeatBox(s, N, SIT_OFFSET.x, SIT_OFFSET.z - 0.06),
      ...buildBucket(s, N, TRAY.x, TRAY.z),
      ...buildTray(s, N, TRAY),
    ];
    const cols: [string, string][] = [['#ff7a1f', '#ffd24a'], ['#ff6fa8', '#c0c0c8'], ['#7d8b3a', '#e3b04b'], ['#2f7de1', '#ff5a7a'], ['#d92b2b', '#ffd24a'], ['#8a5a2b', '#f0f0f0']];
    const lites = cols.map(([c, b], i) => {
      const e = egiLite(s, N + 'te' + i, c, b, 0.6);
      e.position.set(TRAY.x - 0.1 + (i % 3) * 0.1, TRAY.y - 0.012, TRAY.z - 0.05 + Math.floor(i / 3) * 0.1);
      e.rotation.y = (i % 2 ? 0.25 : -0.2) + Math.PI * (i === 4 ? 1 : 0);
      e.rotation.z = (i % 2 ? 1 : -1) * 0.5;
      return e;
    });
    const egiM = mat(s, N + 'trayEgi', '#ffffff', { rough: 0.75, sheen: 0.5 });
    for (const e of lites) e.material = egiM;
    const egiTray = Mesh.MergeMeshes(lites, true, true)!;
    egiTray.material = egiM;
    egiTray.parent = this.root;
    reg(egiTray, ...mergeByMaterial(this.root, props, N + 'props'));
    // Tapa transparente con bisagra atrás.
    const lidMat = mat(s, N + 'trayLidM', '#cfe6f2', { rough: 0.05, alpha: 0.4, clearCoat: 1 });
    this.trayLid = roundedBox(N + 'trayLid', { width: 0.3, height: 0.008, depth: 0.2, radius: 0.0035, seg: 2 }, s);
    this.trayLid.material = lidMat;
    this.trayLid.parent = this.root;
    this.trayLid.setPivotPoint(new Vector3(0, 0, -0.1));
    this.trayLid.position.set(TRAY.x, TRAY.y + 0.025, TRAY.z);
    this.trayLid.rotation.x = -1.9;

    // ---------------- Tronco: cadera, chaqueta (respira), chaleco con bolsillos, bolsa en bandolera.
    const body: Mesh[] = [];
    const B = <T extends Mesh>(m: T, mt: PBRMaterial, x = 0, y = 0, z = 0): T => {
      at(m, mt, x, y, z);
      body.push(m);
      return m;
    };
    B(loft(N + 'hips', HIPS, s, { seg: 28, capBottom: true }), P.pants);
    this.torso = loft(N + 'torso', JACKET, s, { seg: 32, capTop: true });
    this.torso.material = P.jacket;
    this.torso.parent = this.body;
    this.torso.setPivotPoint(new Vector3(0, 1.2, 0));
    B(loft(N + 'vest', VEST, s, { seg: 36 }), P.vest);
    // Ribetes del chaleco: bajo y bordes de la abertura.
    const edge = (pts: Vector3[], r = 0.0055) => B(MeshBuilder.CreateTube(N + 'pipe', { path: pts, radius: r, tessellation: 6, cap: Mesh.CAP_ALL }, s), dark);
    {
      const lo = VEST[0];
      const pts: Vector3[] = [];
      for (let i = 0; i <= 40; i++) {
        const a = Math.PI / 2 + (lo.g ?? 0) + ((Math.PI * 2 - 2 * (lo.g ?? 0)) * i) / 40;
        pts.push(surface(VEST, lo.y, a, 0.002).p);
      }
      edge(pts);
      for (const sd of [-1, 1]) {
        const fp = VEST.map((v) => surface(VEST, v.y, Math.PI / 2 - sd * (v.g ?? 0), 0.002).p);
        edge(fp, 0.005);
      }
    }
    // Cremallera.
    B(roundedBox(N + 'zip', { width: 0.012, height: 0.3, depth: 0.008, radius: 0.003, seg: 2 }, s), dark, 0, 1.14, 0.131);
    B(roundedBox(N + 'zipPull', { width: 0.012, height: 0.024, depth: 0.006, radius: 0.003, seg: 2 }, s), metal, 0, 1.278, 0.137);
    // Bolsillos con solapa: dos de pecho y dos grandes abajo; uno grande en la espalda.
    const pocket = (y: number, a: number, w: number, h: number, dep: number) => {
      const { p, n } = surface(VEST, y, a, dep / 2);
      const ry = Math.atan2(n.x, n.z);
      const pk = B(roundedBox(N + 'pocket', { width: w, height: h, depth: dep, radius: Math.min(0.014, dep * 0.45), seg: 4 }, s), P.vest, p.x, p.y, p.z);
      pk.rotation.y = ry;
      const f = surface(VEST, y + h / 2 - 0.008, a, dep + 0.006);
      const fl = B(roundedBox(N + 'flap', { width: w * 1.06, height: 0.035, depth: 0.012, radius: 0.005, seg: 3 }, s), dark, f.p.x, f.p.y, f.p.z);
      fl.rotation.y = ry;
      fl.rotation.x = 0.12;
      // Botón de presión.
      const bt = surface(VEST, y + h / 2 - 0.018, a, dep + 0.013);
      B(MeshBuilder.CreateSphere(N + 'snap', { diameter: 0.01, segments: 6 }, s), metal, bt.p.x, bt.p.y, bt.p.z);
    };
    for (const sd of [-1, 1]) {
      pocket(1.12, Math.PI / 2 + sd * 0.55, 0.1, 0.1, 0.03);
      pocket(1.33, Math.PI / 2 + sd * 0.68, 0.075, 0.075, 0.02);
    }
    pocket(1.2, -Math.PI / 2, 0.25, 0.2, 0.026);
    // Anilla en D (para el salabre) arriba en la espalda.
    const dr = surface(VEST, 1.43, -Math.PI / 2, 0.012);
    B(MeshBuilder.CreateTorus(N + 'dring', { diameter: 0.035, thickness: 0.005, tessellation: 12 }, s), metal, dr.p.x, dr.p.y, dr.p.z).rotation.x = Math.PI / 2;
    // Bolsa de jibioneras en la cadera izquierda con su correa en bandolera (por delante y por detrás).
    const bag = B(roundedBox(N + 'bag', { width: 0.085, height: 0.17, depth: 0.23, radius: 0.03, seg: 5 }, s), P.vest, -0.255, 0.98, -0.02);
    bag.rotation.z = 0.08;
    B(roundedBox(N + 'bagFlap', { width: 0.095, height: 0.05, depth: 0.235, radius: 0.016, seg: 3 }, s), dark, -0.262, 1.055, -0.02).rotation.z = 0.08;
    B(roundedBox(N + 'bagBuckle', { width: 0.012, height: 0.025, depth: 0.03, radius: 0.004, seg: 2 }, s), metal, -0.305, 1.035, -0.02);
    for (const zs of [1, -1]) {
      const pts: Vector3[] = [new Vector3(0.135, 1.535, 0), new Vector3(0.12, 1.49, zs * 0.07)];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const y = 1.45 - t * 0.38;
        const x = 0.1 - t * 0.3;
        const a = Math.atan2(zs, 0) - Math.sign(zs) * Math.atan2(x, 0.2) * 0.9;
        pts.push(surface(VEST, Math.max(1.0, y), a, 0.01).p.add(new Vector3(0, y < 1.0 ? y - 1.0 : 0, 0)));
      }
      pts.push(new Vector3(-0.25, 1.07, zs * 0.06));
      B(MeshBuilder.CreateTube(N + 'strap', { path: pts, radius: 0.0075, tessellation: 6 }, s), dark).scaling.set(1, 1, 1);
    }
    // Hombros (enlazan brazo y tronco), cuello de la chaqueta y cuello.
    for (const side of [-1, 1]) {
      const sh = B(MeshBuilder.CreateSphere(N + 'deltoid', { diameter: 0.15, segments: 16 }, s), P.jacket, side * 0.195, 1.455, -0.005);
      sh.scaling.set(1, 0.92, 0.95);
    }
    B(loft(N + 'collar', [
      { y: 1.515, w: 0.095, d: 0.08, g: 0.3 },
      { y: 1.56, w: 0.084, d: 0.072, g: 0.35 },
      { y: 1.605, w: 0.08, d: 0.068, z: -0.006, g: 0.45 },
    ], s, { seg: 24 }), P.jacket);
    reg(this.torso, ...mergeByMaterial(this.body, body, N + 'trunk'));

    // ---------------- Cabeza (en su propio nodo para poder girarla).
    this.headNode = new TransformNode(N + 'head', s);
    this.headNode.parent = this.body;
    const H: Mesh[] = [];
    const Hd = <T extends Mesh>(m: T, mt: PBRMaterial, x = 0, y = 0, z = 0): T => {
      at(m, mt, x, y, z);
      H.push(m);
      return m;
    };
    Hd(loft(N + 'neck', [
      { y: 1.5, w: 0.056, d: 0.052, z: 0.008 },
      { y: 1.6, w: 0.05, d: 0.048, z: 0.012 },
      { y: 1.68, w: 0.05, d: 0.05, z: 0.012 },
    ], s, { seg: 18 }), P.skin);
    Hd(loft(N + 'skull', HEAD, s, { seg: 36, capBottom: true, capTop: true }), P.skin);
    // Nariz (puente + punta), orejas.
    const nb = Hd(roundedBox(N + 'noseB', { width: 0.022, height: 0.052, depth: 0.03, radius: 0.0105, seg: 4 }, s), P.skin, 0, 1.752, 0.118);
    nb.rotation.x = -0.3;
    const nt = Hd(MeshBuilder.CreateSphere(N + 'noseT', { diameter: 0.032, segments: 12 }, s), P.skin, 0, 1.728, 0.13);
    nt.scaling.set(1.05, 0.85, 0.9);
    for (const side of [-1, 1]) {
      const nos = Hd(MeshBuilder.CreateSphere(N + 'nostril', { diameter: 0.018, segments: 8 }, s), P.skin, side * 0.012, 1.722, 0.125);
      nos.scaling.set(1, 0.8, 0.9);
      const ear = Hd(MeshBuilder.CreateSphere(N + 'ear', { diameter: 0.06, segments: 12 }, s), P.skin, side * 0.1, 1.755, 0.0);
      ear.scaling.set(0.38, 1, 0.68);
      ear.rotation.y = side * -0.35;
      // Ojos: blanco, iris y pupila; ceja encima.
      const ez = 0.104;
      const ex = side * 0.04;
      const ew = Hd(MeshBuilder.CreateSphere(N + 'eyeW', { diameter: 0.028, segments: 12 }, s), eyeW, ex, 1.766, ez);
      ew.scaling.set(1, 0.78, 0.7);
      const ir = Hd(MeshBuilder.CreateSphere(N + 'iris', { diameter: 0.0145, segments: 10 }, s), iris, ex + side * 0.001, 1.766, ez + 0.0085);
      ir.scaling.z = 0.45;
      const pu = Hd(MeshBuilder.CreateSphere(N + 'pupil', { diameter: 0.0072, segments: 8 }, s), pupil, ex + side * 0.001, 1.766, ez + 0.0118);
      pu.scaling.z = 0.4;
      // Párpado superior (piel) que le da mirada cansada de madrugón.
      const lid = Hd(MeshBuilder.CreateSphere(N + 'lid', { diameter: 0.03, segments: 10, slice: 0.5 }, s), P.skin, ex, 1.7685, ez + 0.0005);
      lid.scaling.set(1.02, 0.6, 0.74);
      lid.rotation.x = -0.35;
      const br = Hd(roundedBox(N + 'brow', { width: 0.038, height: 0.009, depth: 0.012, radius: 0.0042, seg: 3 }, s), hairM, side * 0.043, 1.794, 0.121);
      br.rotation.set(0.1, side * 0.3, side * -0.14);
    }
    // Boca, bigote y barba de unos días; pelo bajo la gorra.
    Hd(roundedBox(N + 'mouth', { width: 0.036, height: 0.007, depth: 0.012, radius: 0.0034, seg: 2 }, s), lip, 0, 1.694, 0.121);
    const mo = Hd(roundedBox(N + 'mous', { width: 0.052, height: 0.013, depth: 0.016, radius: 0.0062, seg: 3 }, s), hairM, 0, 1.706, 0.121);
    mo.rotation.x = -0.25;
    Hd(loft(N + 'beard', grow(HEAD.slice(0, 5), 0.0035).map((q, i) => (i === 4 ? { ...q, y: 1.716 } : q)), s, { seg: 28, arc: [-0.45, Math.PI + 0.45], capBottom: false }), hairM);
    Hd(loft(N + 'hair', grow(HEAD.slice(4, 8), 0.005), s, { seg: 24, arc: [Math.PI - 0.25, Math.PI * 2 + 0.25] }), hairM);
    // Gorra: copa, botón, visera curvada; frontal con su linterna.
    const capSecs: Section[] = [
      { y: 1.79, w: 0.109, d: 0.12, z: 0.012 },
      { y: 1.83, w: 0.108, d: 0.118, z: 0.01 },
      { y: 1.87, w: 0.098, d: 0.106, z: 0.006 },
      { y: 1.9, w: 0.078, d: 0.084, z: 0.003 },
      { y: 1.92, w: 0.05, d: 0.055 },
      { y: 1.93, w: 0.015, d: 0.017 },
    ];
    Hd(loft(N + 'crown', capSecs, s, { seg: 32, capTop: true }), P.cap);
    Hd(MeshBuilder.CreateSphere(N + 'capBtn', { diameter: 0.018, segments: 8 }, s), P.cap, 0, 1.931, 0.002).scaling.y = 0.5;
    Hd(loft(N + 'brim', [
      { y: 1.795, w: 0.106, d: 0.119, z: 0.012 },
      { y: 1.79, w: 0.109, d: 0.165, z: 0.008 },
      { y: 1.778, w: 0.11, d: 0.205, z: 0.0 },
    ], s, { seg: 24, arc: [0.3, Math.PI - 0.3] }), P.cap);
    const band = Hd(MeshBuilder.CreateTorus(N + 'lampBand', { diameter: 0.216, thickness: 0.011, tessellation: 28 }, s), dark, 0, 1.845, 0.006);
    band.scaling.z = 1.06;
    Hd(roundedBox(N + 'lamp', { width: 0.056, height: 0.038, depth: 0.03, radius: 0.011, seg: 4 }, s), dark, 0, 1.86, 0.138);
    this.lampLens = new StandardMaterial(N + 'lens', s);
    this.lampLens.diffuseColor = new Color3(0.9, 0.9, 0.8);
    const lens = MeshBuilder.CreateCylinder(N + 'lens', { height: 0.006, diameter: 0.026, tessellation: 16 }, s);
    lens.material = this.lampLens;
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 1.86, 0.154);
    lens.parent = this.headNode;
    reg(...mergeByMaterial(this.headNode, H, N + 'headM'));
    this.headNode.setPivotPoint(new Vector3(0, 1.6, 0));

    // ---------------- Brazos (IK cada fotograma hacia la empuñadura y la manivela): manga continua, puño, mano.
    for (const side of [1, -1]) {
      const shoulder = new Vector3(side * 0.2, 1.46, 0);
      const path = limbPath(shoulder, shoulder.add(new Vector3(0, -0.3, 0.05)), shoulder.add(new Vector3(0, -0.6, 0.1)), 0.05);
      const tube = MeshBuilder.CreateTube(N + 'arm', { path, radiusFunction: armRadius, tessellation: 16, updatable: true }, s);
      tube.material = P.jacket;
      tube.parent = this.body;
      const elbow = at(MeshBuilder.CreateSphere(N + 'elbow', { diameter: 0.1, segments: 12 }, s), P.jacket);
      elbow.parent = this.body;
      const cuff = at(MeshBuilder.CreateTorus(N + 'cuff', { diameter: 0.078, thickness: 0.026, tessellation: 18 }, s), P.jacket);
      cuff.parent = this.body;
      // Mano cerrada: palma, dedos doblados en bloque con nudillos y pulgar.
      const hand = new TransformNode(N + 'hand', s);
      hand.parent = this.body;
      const hp = [
        at(roundedBox(N + 'palm', { width: 0.07, height: 0.075, depth: 0.034, radius: 0.015, seg: 4 }, s), P.skin, 0, -0.005, 0),
        at(roundedBox(N + 'fingers', { width: 0.068, height: 0.04, depth: 0.05, radius: 0.017, seg: 4 }, s), P.skin, 0, 0.03, 0.02),
        at(MeshBuilder.CreateCapsule(N + 'thumb', { radius: 0.012, height: 0.058, tessellation: 10 }, s), P.skin, side * 0.034, 0.012, 0.022),
      ];
      hp[1].rotation.x = 0.5;
      hp[2].rotation.set(0.5, 0, side * -0.55);
      for (let k = 0; k < 4; k++) {
        const kn = at(MeshBuilder.CreateSphere(N + 'knuckle', { diameter: 0.019, segments: 6 }, s), P.skin, -0.024 + k * 0.016, 0.042, 0.004);
        hp.push(kn);
      }
      const handM = mergeByMaterial(hand, hp, N + 'handM');
      const wrist = new TransformNode(N + 'wrist', s);
      wrist.parent = this.body;
      reg(tube, elbow, cuff, ...handM);
      this.arms.push({ side, shoulder, tube, path, elbow, cuff, hand, wrist, pole: new Vector3(side * 0.8, -1, -0.3).normalize() });
    }
    // Móvil (sale de la mano izquierda cuando lo mira).
    this.phone = new TransformNode(N + 'phone', s);
    this.phone.parent = this.arms[1].wrist;
    reg(...buildPhone(s, N, this.phone).slice(0, 2));
    this.phone.position.set(0, 0.05, 0.03);
    this.phone.rotation.x = -0.4;
    this.phone.setEnabled(false);

    for (const m of shadowed) castShadow(m);
    this.poseLegs();
  }

  private waveDir = -1;
  /** Saludar hacia un lado (-1 izquierda, +1 derecha); también lo usan los vecinos para devolver el saludo. */
  wave(dir = -1) {
    this.waveDir = dir;
    this.act = { kind: 'wave', t: 0, dur: 3.2 };
  }

  get actKind(): IdleAct | null {
    return this.act?.kind ?? null;
  }

  private rot(v: Vector3): Vector3 {
    return Vector3.TransformCoordinates(v, Matrix.RotationY(this.yaw));
  }

  /** De coordenadas del pescador al mundo y al revés. */
  toWorld(local: Vector3): Vector3 {
    return this.root.position.add(this.rot(local));
  }

  private toLocal(world: Vector3): Vector3 {
    return Vector3.TransformCoordinates(world.subtract(this.root.position), Matrix.RotationY(-this.yaw));
  }

  /** En primera persona se oculta el cuerpo (solo se ven caña y línea). */
  setBodyVisible(v: boolean) {
    this.body.setEnabled(v);
    this.legs.setEnabled(v);
  }

  /** Esperando sin hacer nada: se sienta en la caja y rebusca entre las jibioneras. */
  setIdle(v: boolean) {
    this.wantSit = v;
  }

  get sitLevel(): number {
    return this.sit;
  }

  get seated(): boolean {
    return this.sit > 0.5;
  }

  setJigColors(cloth: string, base: string) {
    this.jig.setColors(cloth, base);
  }

  private poseLegs() {
    const k = this.sit * this.sit * (3 - 2 * this.sit);
    const w = this.walkAmt;
    this.legList.forEach((L, i) => {
      const [h, kn, an] = [0, 1, 2].map((j) => Vector3.Lerp(L.stand[j], L.sit[j], k));
      // Pasos laterales por el muelle: cada pie se levanta y se desplaza por turnos.
      let lift = 0;
      if (w > 0.01) {
        const ph = this.walkPh + i * Math.PI;
        lift = Math.max(0, Math.sin(ph)) * 0.13 * w;
        an.x += Math.cos(ph) * 0.09 * w;
        an.y += lift;
        kn.y += lift * 0.5;
        kn.z += lift * 0.7;
      }
      limbPath(h, kn, an, 0.07, L.path);
      MeshBuilder.CreateTube(this.name + 'leg', { path: L.path, radiusFunction: legRadius, instance: L.tube });
      L.knee.position.copyFrom(kn);
      // Bolsillo cargo en el lateral del muslo.
      const up = h.subtract(kn).normalize();
      const out = new Vector3(L.side, 0, 0);
      out.subtractInPlace(up.scale(Vector3.Dot(out, up))).normalize();
      L.pocket.position.copyFrom(Vector3.Lerp(h, kn, 0.55).addInPlace(out.scale(0.082)));
      alignY(L.pocket, up);
      L.foot.position.set(an.x, lift, an.z);
    });
  }

  /** Velocidad al andar por el muelle (m/s, con signo). */
  walkSpeed = 0;
  private walkAmt = 0;
  private walkPh = 0;

  setLook(look: AnglerLook) {
    (Object.keys(look) as (keyof AnglerLook)[]).forEach((k) => {
      if (this.mats[k] && look[k]) this.mats[k].albedoColor = hex(look[k]);
    });
  }

  /** Mano que sujeta la caña (empuñadura sobre el portacarretes), en el mundo. */
  private handLocal(): Vector3 {
    return new Vector3(0.22, 1.12, 0.36).add(this.bodyOffset());
  }

  private bodyOffset(): Vector3 {
    const k = this.sit * this.sit * (3 - 2 * this.sit);
    return SIT_OFFSET.scale(k).add(new Vector3(0, 0, 0.12 * k));
  }

  /** Coloca carrete, manivela y brazos según la caña en este fotograma. */
  private poseArms(reelTurns: number) {
    const pitch = 0.87 + this.lift + this.castLift() + this.sit * 0.25;
    const d = new Vector3(0, Math.sin(pitch), Math.cos(pitch));
    const below = new Vector3(0, -Math.cos(pitch), Math.sin(pitch));
    const hLocal = this.handLocal();
    // Carrete justo bajo la mano, colgando del portacarretes.
    const reelPos = hLocal.add(d.scale(0.05)).add(below.scale(0.085));
    this.reel.position.copyFrom(reelPos);
    this.reel.rotation.x = Math.PI / 2 - pitch;
    const crank = this.reelHandle.parent as TransformNode;
    crank.position.copyFrom(reelPos.add(new Vector3(-0.055, 0, 0)));
    const ang = reelTurns * Math.PI * 2;
    // El rotor da unas 5 vueltas por cada vuelta de manivela.
    this.rotor.rotation.y = -ang * 5.2;
    // La manivela gira en el plano perpendicular a su eje (x), siguiendo la inclinación del carrete.
    crank.rotation.x = ang;
    // Punto del pomo de la manivela.
    const knob = crank.position.add(new Vector3(-0.02, Math.cos(ang) * 0.075, Math.sin(ang) * 0.075));

    const [right, left] = this.arms;
    // Mano derecha en la empuñadura; izquierda en la manivela (o en el talón si se lanza).
    let leftTarget = this.castT >= 0 ? hLocal.add(d.scale(-0.32)).add(new Vector3(-0.04, 0, 0)) : knob;
    const ks = this.sit * this.sit * (3 - 2 * this.sit);
    const O = SIT_OFFSET.scale(ks);
    // Lo que hace mientras espera: mano izquierda, cabeza y tronco.
    const a = this.act;
    const env = a ? Math.pow(Math.sin(Math.PI * Math.min(1, a.t / a.dur)), 0.5) : 0;
    const T = this.t;
    let headYaw = 0;
    let headPitch = 0;
    let lean = 0;
    let twist = 0;
    let target: Vector3 | null = null;
    switch (a?.kind) {
      case 'phone':
        target = new Vector3(-0.06, 1.3, 0.3).add(O);
        headPitch = 0.45;
        headYaw = -0.1;
        break;
      case 'tray':
        target = TRAY.add(new Vector3(Math.sin(T * 3) * 0.06, 0.1 + Math.abs(Math.sin(T * 4.3)) * 0.06, Math.cos(T * 2.4) * 0.04));
        headPitch = 0.55;
        headYaw = -0.5;
        lean = 0.3;
        twist = -0.35;
        break;
      case 'bag':
        target = BAG.add(O).add(new Vector3(Math.sin(T * 3) * 0.04, 0.06 + Math.abs(Math.sin(T * 4.3)) * 0.05, Math.cos(T * 2.4) * 0.03));
        headPitch = 0.4;
        headYaw = -0.4;
        lean = 0.1;
        twist = -0.2;
        break;
      case 'wave':
        target = new Vector3((this.waveDir < 0 ? -0.42 : -0.12) + Math.sin(T * 9) * 0.1, 1.95, 0.12).add(O);
        headYaw = 0.75 * this.waveDir;
        twist = 0.15 * this.waveDir;
        break;
      case 'look':
        headYaw = Math.sin(T * 0.7) * 0.8;
        headPitch = -0.08;
        break;
      case 'stretch':
        target = new Vector3(-0.22, 2.1, 0.0).add(O);
        headPitch = -0.35;
        lean = -0.08;
        break;
    }
    if (target) leftTarget = Vector3.Lerp(leftTarget, target, env);
    this.phone.setEnabled(a?.kind === 'phone' && env > 0.4);
    this.trayLid.rotation.x = -1.9 * (a?.kind === 'tray' ? Math.max(0.3, env) : this.sit > 0.5 ? 0.3 : 0);
    this.poseArm(right, hLocal.subtract(O));
    this.poseArm(left, leftTarget.subtract(O));
    this.body.position.copyFrom(O);
    this.body.rotation.y = twist * env;
    this.body.rotation.x = lean * env;
    this.headNode.rotation.y = headYaw * env;
    this.headNode.rotation.x = headPitch * env;
  }

  private poseArm(arm: Arm, target: Vector3) {
    const [elbow, hand] = solveTwoBone(arm.shoulder, target, UPPER_ARM, FOREARM, arm.pole);
    const dir = hand.subtract(elbow).normalize();
    // La manga acaba en la muñeca; el puño queda centrado en el punto de agarre.
    const wristPt = hand.subtract(dir.scale(0.045));
    limbPath(arm.shoulder, elbow, wristPt, 0.05, arm.path);
    MeshBuilder.CreateTube(this.name + 'arm', { path: arm.path, radiusFunction: armRadius, instance: arm.tube });
    arm.elbow.position.copyFrom(elbow);
    arm.cuff.position.copyFrom(wristPt.subtract(dir.scale(0.012)));
    alignY(arm.cuff, dir);
    arm.hand.position.copyFrom(hand.subtract(dir.scale(0.005)));
    alignY(arm.hand, dir);
    arm.wrist.position.copyFrom(hand);
  }

  private computeRodPath(bend: number, toward?: Vector3): Vector3[] {
    const pitch = 0.87 + this.lift + this.castLift() + this.sit * 0.25;
    const d = new Vector3(0, Math.sin(pitch), Math.cos(pitch));
    const h = this.handLocal();
    const butt = h.add(d.scale(-0.4));
    const tipStraight = h.add(d.scale(2.1));
    let bendVec = new Vector3(0, -1, 0.3);
    if (toward) bendVec = this.toLocal(toward).subtract(tipStraight).normalize();
    const tip = tipStraight.add(bendVec.scale(bend * 0.7));
    const ctrl = h.add(d.scale(1.25));
    const pts: Vector3[] = [];
    for (let i = 0; i < ROD_PTS; i++) {
      const k = i / (ROD_PTS - 1);
      const a = butt.scale((1 - k) * (1 - k));
      const b = ctrl.scale(2 * k * (1 - k));
      const c = tip.scale(k * k);
      pts.push(this.toWorld(a.add(b).add(c)));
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

  private frameN = 0;
  private lodDone = false;

  /**
   * Rendimiento: las piezas pequeñas (anillas, carrete, botones, cierres...) dejan de dibujarse de lejos,
   * donde no se distinguen; así un vecino a 30 m no cuesta lo mismo que el pescador propio.
   */
  private applyLod() {
    this.lodDone = true;
    for (const m of this.root.getChildMeshes(false)) {
      if (!(m instanceof Mesh) || m.getClassName() !== 'Mesh' || /star|halo|line/.test(m.name)) continue;
      m.computeWorldMatrix(true);
      const r = m.getBoundingInfo().boundingSphere.radiusWorld;
      if (r < 0.03) m.addLODLevel(9, null);
      else if (r < 0.09) m.addLODLevel(20, null);
      else if (r < 0.2) m.addLODLevel(45, null);
    }
  }

  update(dt: number, v: RigView, nightLevel: number) {
    this.t += dt;
    this.lift *= Math.exp(-7 * dt);
    if (this.castT >= 0) {
      this.castT += dt / 0.9;
      if (this.castT > 1) this.castT = -1;
    }
    // Sentarse/levantarse (se levanta rápido si hay que lanzar o recoger).
    const target = this.wantSit && this.castT < 0 ? 1 : 0;
    this.sit += (target - this.sit) * Math.min(1, dt * (target ? 1.6 : 5));
    if (Math.abs(target - this.sit) < 0.002) this.sit = target;
    const ws = Math.abs(this.walkSpeed);
    this.walkAmt += ((ws > 0.05 ? 1 : 0) - this.walkAmt) * Math.min(1, dt * 8);
    this.walkPh += dt * 7 * Math.sign(this.walkSpeed || 1) * Math.max(0.6, ws);
    if (ws > 0.05) this.act = this.act?.kind === 'wave' ? this.act : null;
    // Rendimiento: si no sale en cámara no se rehacen piernas, brazos ni caña (son mallas que se
    // regeneran); y lejos, un fotograma de cada tres.
    this.frameN++;
    if (!this.lodDone) this.applyLod();
    const cam = this.root.getScene().activeCamera;
    let pose = true;
    if (cam) {
      const c = this.root.getAbsolutePosition();
      const r = 3;
      const vis = cam.isInFrustum({ isInFrustum: (pl) => pl.every((p) => p.dotCoordinate(c.add(new Vector3(0, 1, 0))) > -r), isCompletelyInFrustum: () => false });
      // Cerca (el propio pescador) cada fotograma; a media distancia uno de cada dos; lejos, uno de cada tres.
      const d2 = Vector3.DistanceSquared(c, cam.globalPosition);
      const every = d2 < 12 * 12 ? 1 : d2 < 30 * 30 ? 2 : 3;
      pose = vis && this.frameN % every === 0;
    }
    if (pose) this.poseLegs();
    this.root.rotation.y = this.yaw;
    // Animaciones de espera: con el pescador sentado, va haciendo cosas (o saluda si se lo piden).
    if (this.act) {
      this.act.t += dt;
      if (this.act.t >= this.act.dur || (this.sit < 0.9 && this.act.kind !== 'wave')) {
        this.lastAct = this.act.kind;
        this.act = null;
        this.actWait = 1.5 + Math.random() * 3;
      }
    } else if (this.sit > 0.95) {
      this.actWait -= dt;
      if (this.actWait <= 0) {
        const opts = ACTS.filter((k) => k !== this.lastAct);
        const kind = opts[Math.floor(Math.random() * opts.length)];
        if (kind === 'wave') this.waveDir = -1;
        this.act = { kind, t: 0, dur: kind === 'phone' ? 6 : kind === 'look' ? 5 : 3.5 + Math.random() * 1.5 };
      }
    }
    // Respiración.
    const br = Math.sin(this.t * 1.3);
    this.torso.scaling.x = 1 + br * 0.012;
    this.torso.scaling.z = 1 + br * 0.02;
    this.lampLens.emissiveColor = new Color3(1, 0.95, 0.8).scale(0.15 + 0.85 * nightLevel);
    if (pose) this.poseArms(v.reelTurns);

    this.rodPath = this.computeRodPath(v.bend, v.end);
    if (pose) MeshBuilder.CreateTube(this.name + 'rodTube', { path: this.rodPath, radiusFunction: rodRadius, instance: this.rod });
    this.dress.update(this.rodPath, this.rot(new Vector3(1, 0, 0)));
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
    const vis = v.knotUnderwater ? (v.knotVis ?? 0) : 1;
    const show = v.knot !== null && vis > 0.03;
    this.starlite.setEnabled(show);
    this.halo.setEnabled(show && nightLevel > 0.2);
    this.uline.setEnabled(show && v.knotUnderwater);
    if (show && v.knot && v.knotUnderwater) {
      this.ulinePts[0].copyFrom(v.end);
      this.ulinePts[1].copyFrom(v.knot);
      this.uline = MeshBuilder.CreateLines(this.name + 'uline', { points: this.ulinePts, instance: this.uline });
      this.uline.alpha = 0.35 * vis;
    }
    if (show && v.knot) {
      if (!v.knotUnderwater) {
        // El nudo va sobre la línea tal y como se dibuja (con su comba), no en la recta puntera-jibionera:
        // si no, el starlite se ve flotando al lado del hilo.
        const want = v.knot.clone();
        let best = Infinity;
        for (let i = 0; i <= 80; i++) {
          const k = i / 80;
          const p = tip.scale((1 - k) * (1 - k)).add(mid.scale(2 * k * (1 - k))).add(v.end.scale(k * k));
          const d = Vector3.DistanceSquared(p, want);
          if (d < best) {
            best = d;
            v.knot.copyFrom(p);
          }
        }
      }
      this.starlite.position.copyFrom(v.knot);
      // Bajo el agua el starlite sigue el tramo sumergido; fuera, el hilo hacia la puntera.
      const dir = (v.knotUnderwater ? v.end : tip).subtract(v.knot).normalize();
      this.starlite.lookAt(v.knot.add(dir));
      this.starlite.rotation.x += Math.PI / 2;
      const under = v.knotUnderwater ? 0.4 + 0.8 * vis : 1;
      this.starMat.alpha = v.knotUnderwater ? 0.35 + 0.65 * vis : 1;
      this.starMat.emissiveColor = col.scale((0.35 + 0.65 * nightLevel) * under);
      this.halo.position.copyFrom(v.knot);
      this.haloMat.emissiveColor = col;
      this.haloMat.diffuseColor = col;
      this.haloMat.alpha = nightLevel * 0.8 * under;
      this.halo.scaling.setAll(v.knotUnderwater ? 1.4 + vis : 1);
      // De día, bajo el agua, también se ve el resplandor (más flojo).
      if (v.knotUnderwater) {
        this.halo.setEnabled(true);
        this.haloMat.alpha = Math.max(nightLevel * 0.85, 0.55) * vis;
      }
    }

    this.jig.setEnabled(v.jigInAir !== null && v.squidHanging === null);
    if (v.jigInAir) {
      // Cuelga con la cabeza hacia la puntera.
      this.jig.node.position.copyFrom(v.jigInAir);
      this.jig.node.lookAt(tip);
    }
    this.squid.setEnabled(v.squidHanging !== null);
    if (v.squidHanging) {
      this.squid.position.copyFrom(v.squidHanging);
      this.squid.rotation.y = Math.sin(this.t * 2) * 0.4;
      this.squid.rotation.z = Math.sin(this.t * 3.1) * 0.15;
    }
  }
}
