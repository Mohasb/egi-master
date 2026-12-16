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
  VertexBuffer,
  type Camera,
  type Plane,
} from '@babylonjs/core';
import type { World } from './world';
import type { StarliteColor } from '../data/tackle';
import { Egi3D, egiLite } from './egi';
import type { TrashId } from '../data/economy';
import { roundedBox, castShadow, hex } from './look';
import { loft, limbPath, LIMB_PTS, surface, mat, weaveNormal, ripstopNormal, poreNormal, decal, setDeferBump, realizeBump, type Section } from './angler/shapes';
import { RodDressing, blankRadius, buildReel, buildSeatBox, buildBucket, buildTray, buildPhone } from './angler/tackle';
import { PartMerger, TubeGeom, classMaterial } from './angler/rig';

interface Leg {
  side: number;
  tube: TubeGeom;
  path: Vector3[];
  knee: TransformNode;
  pocket: TransformNode;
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

// Temporales de los cálculos por fotograma (sin asignaciones en el bucle de animación).
const T = Array.from({ length: 16 }, () => new Vector3());
const _q = new Vector3();

/** Coloca un cilindro de altura 1 entre dos puntos (coordenadas del padre). */
function placeBone(mesh: Mesh, a: Vector3, b: Vector3) {
  const d = b.subtractToRef(a, _q);
  const len = Math.max(1e-4, d.length());
  mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  mesh.scaling.y = len;
  if (!mesh.rotationQuaternion) mesh.rotationQuaternion = new Quaternion();
  Quaternion.FromUnitVectorsToRef(UP, d.scaleInPlace(1 / len), mesh.rotationQuaternion);
}

/** Orienta un nodo para que su +y apunte en `dir` (unitario). */
function alignY(node: TransformNode, dir: Vector3) {
  if (!node.rotationQuaternion) node.rotationQuaternion = new Quaternion();
  Quaternion.FromUnitVectorsToRef(UP, dir, node.rotationQuaternion);
}

const _to = new Vector3();
const _perp = new Vector3();
/** IK de dos huesos: escribe la articulación intermedia (codo) y el extremo alcanzable (mano). */
function solveTwoBone(root: Vector3, target: Vector3, l1: number, l2: number, pole: Vector3, elbow: Vector3, hand: Vector3) {
  const dir = target.subtractToRef(root, _to);
  const dist = Math.max(1e-4, dir.length());
  dir.scaleInPlace(1 / dist);
  const d = Math.min(Math.max(dist, Math.abs(l1 - l2) + 0.001), l1 + l2 - 0.001);
  const a = (l1 * l1 + d * d - l2 * l2) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const pd = Vector3.Dot(pole, dir);
  _perp.set(pole.x - dir.x * pd, pole.y - dir.y * pd, pole.z - dir.z * pd);
  if (_perp.lengthSquared() < 1e-6) _perp.set(0, -1, 0);
  _perp.normalize();
  elbow.set(root.x + dir.x * a + _perp.x * h, root.y + dir.y * a + _perp.y * h, root.z + dir.z * a + _perp.z * h);
  target.subtractToRef(elbow, hand);
  hand.scaleInPlace(l2 / Math.max(1e-6, hand.length())).addInPlace(elbow);
}

/** Gira `v` un ángulo `yaw` sobre el eje y (como Matrix.RotationY) y lo deja en `out`. */
function rotY(v: Vector3, yaw: number, out: Vector3): Vector3 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return out.set(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}

interface Arm {
  side: number;
  shoulder: Vector3;
  tube: TubeGeom;
  path: Vector3[];
  elbow: TransformNode;
  cuff: TransformNode;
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
/** Caja de las mallas fundidas (coordenadas del pescador): cuerpo, caja-asiento y la caña en cualquier postura. */
const BOUNDS: [Vector3, Vector3] = [new Vector3(-1.8, -0.4, -2.2), new Vector3(1.8, 4.4, 3.6)];
const LINE_DAY = new Color3(0.85, 0.95, 0.75);
const LINE_SLACK = new Color3(1, 0.85, 0.5);
const LAMP = new Color3(1, 0.95, 0.8);

export class Angler {
  readonly root: TransformNode;
  private rodMat: PBRMaterial;
  private rodTube: TubeGeom;
  private dress: RodDressing;
  private line: LinesMesh;
  private linePos = new Float32Array((SEGS + 1) * 3);
  /** Tramo de hilo bajo el agua (entrada → starlite), tenue. */
  private uline: LinesMesh;
  private ulinePos = new Float32Array(6);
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
  private crank: TransformNode;
  private body: TransformNode;
  private torso!: TransformNode;
  private arms: Arm[] = [];
  private lift = 0; // animación de tirón (rad)
  private castT = -1;
  private t = 0;
  /** Caña en coordenadas del pescador y en el mundo (mismos puntos). */
  private rodLocal: Vector3[] = Array.from({ length: ROD_PTS }, () => new Vector3());
  private rodPath: Vector3[] = Array.from({ length: ROD_PTS }, () => new Vector3());
  starliteColor: StarliteColor = 'verde';
  private mats: Record<keyof AnglerLook, PBRMaterial>;
  /** Todo el cuerpo, los bártulos y la caña fundidos en pocas mallas con huesos. */
  private rig: PartMerger;
  /** Vecino: menos clases de superficie y nada de detalles a lo lejos. */
  readonly npc: boolean;

  constructor(
    private scene: Scene,
    world: World,
    position: Vector3,
    look: AnglerLook = DEFAULT_LOOK,
    readonly name = 'pescador',
    npc?: boolean,
  ) {
    const s = scene;
    this.npc = npc ?? name.startsWith('vecino');
    // Las piezas se funden en materiales compartidos que ya llevan el relieve: no hace falta copiarlo por pieza.
    setDeferBump(true);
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
    this.rodMat = mat(s, name + 'rod', '#14161b', { rough: 0.22, metal: 0.35, clearCoat: 1 });
    this.computeRodPath(0);
    this.rodTube = new TubeGeom(ROD_PTS, 12, rodRadius);
    this.rodTube.write(this.rodLocal);
    this.dress = new RodDressing(s, name + 'rd', this.root);
    // Carrete de spinning bajo la caña; manivela a la izquierda.
    this.reel = new TransformNode(name + 'reel', s);
    this.reel.parent = this.root;
    this.crank = new TransformNode(name + 'crank', s);
    this.crank.parent = this.root;
    const rl = buildReel(s, name, this.reel, this.crank);
    this.rotor = rl.rotor;

    // Línea.
    this.line = MeshBuilder.CreateLines(name + 'line', { points: Array.from({ length: SEGS + 1 }, () => Vector3.Zero()), updatable: true }, s);
    this.line.color = LINE_DAY.clone();
    this.line.alpha = 0.75;
    this.line.isPickable = false;
    this.uline = MeshBuilder.CreateLines(name + 'uline', { points: [Vector3.Zero(), Vector3.Zero()], updatable: true }, s);
    this.uline.color = new Color3(0.7, 0.9, 0.85);
    this.uline.isPickable = false;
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

    this.rig = this.bake();
    setDeferBump(false);
    this.root.position = position;
  }

  /**
   * Funde cuerpo, bártulos, carrete y caña en una malla por clase de superficie, con un hueso por cada
   * nodo que se anima (mismo aspecto, de ~130 mallas a 6-8).
   */
  private bake(): PartMerger {
    const rig = new PartMerger(this.scene, this.name, this.root, { npc: this.npc, skinned: true, bounds: BOUNDS });
    // Huesos (de padres a hijos; el orden es el mismo en todos los pescadores).
    const bones: TransformNode[] = [this.body, this.torso, this.headNode];
    for (const a of this.arms) bones.push(a.elbow, a.cuff, a.hand);
    bones.push(this.phone, this.legs);
    for (const L of this.legList) bones.push(L.knee, L.pocket, L.foot);
    bones.push(this.reel, this.rotor, this.crank, ...this.dress.nodes);
    for (const b of bones) rig.bone(b);
    const isBone = new Set<TransformNode>(bones);
    // Tubos que se reescriben (al principio de su búfer).
    for (const a of this.arms) rig.addTube(a.tube, this.mats.jacket, this.body);
    for (const L of this.legList) rig.addTube(L.tube, this.mats.pants, this.legs);
    rig.addTube(this.rodTube, this.rodMat, null);
    // Todo lo demás que cuelga del pescador.
    const boneOf = (m: Mesh | TransformNode): TransformNode | null => {
      for (let n = m.parent as TransformNode | null; n && n !== this.root; n = n.parent as TransformNode | null) if (isBone.has(n)) return n;
      return null;
    };
    for (const m of this.root.getChildMeshes(false)) rig.add(m, boneOf(m));
    const meshes = rig.build();
    for (const m of meshes) castShadow(m);
    // Lo que se dibuja aparte (tapa transparente, etiqueta, pantalla del móvil): su relieve, si lo tenía.
    for (const k of rig.kept) {
      if (k.material instanceof PBRMaterial) realizeBump(k.material);
      if (this.npc && k instanceof Mesh) k.addLODLevel(25, null);
    }
    return rig;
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
    // Clavado SIEMPRE por los brazos: el modelo se da la vuelta para que las puntas de los brazos queden
    // en el origen (la corona de la jibionera) y el manto cuelgue hacia abajo.
    const flip = new TransformNode(this.name + 'sqFlip', s);
    flip.parent = node;
    flip.rotation.z = Math.PI;
    flip.position.y = -0.15;
    const merged = Mesh.MergeMeshes(parts, true, true)!;
    merged.material = m;
    merged.parent = flip;
    const eyeM = mat(s, this.name + 'sqEye', '#0c0d10', { rough: 0.05, clearCoat: 1, metal: 0.3 });
    for (const side of [-1, 1]) {
      const e = MeshBuilder.CreateSphere(this.name + 'sqEye', { diameter: 0.026, segments: 10 }, s);
      e.position.set(side * 0.03, 0.04, 0.005);
      e.material = eyeM;
      e.parent = flip;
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
    // (Sombras y fusión de piezas: en bake(), sobre las mallas fundidas.)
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
      const tube = new TubeGeom(LIMB_PTS, 16, legRadius);
      tube.write(path);
      // Rodilla y bolsillo cargo: piezas en su nodo (hueso), que es lo que se mueve.
      const kneeN = new TransformNode(N + 'kneeN', s);
      kneeN.parent = this.legs;
      const kneeM = at(MeshBuilder.CreateSphere(N + 'knee', { diameter: 0.15, segments: 12 }, s), P.pants);
      kneeM.parent = kneeN;
      const pocketN = new TransformNode(N + 'cargoN', s);
      pocketN.parent = this.legs;
      const pocket = at(roundedBox(N + 'cargo', { width: 0.03, height: 0.13, depth: 0.11, radius: 0.012, seg: 3 }, s), P.pants);
      pocket.parent = pocketN;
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
      for (const m of bp) m.parent = footN;
      footN.rotation.y = side * 0.1;
      const sitHip = hip.add(SIT_OFFSET);
      this.legList.push({
        side,
        tube,
        path,
        knee: kneeN,
        pocket: pocketN,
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
    for (const e of [...lites, ...props]) e.parent = this.root;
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
    // La chaqueta respira (escala en su nodo, con el pivote a media altura).
    this.torso = new TransformNode(N + 'torsoN', s);
    this.torso.parent = this.body;
    this.torso.setPivotPoint(new Vector3(0, 1.2, 0));
    const torsoM = loft(N + 'torso', JACKET, s, { seg: 32, capTop: true });
    torsoM.material = P.jacket;
    torsoM.parent = this.torso;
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
    for (const m of body) m.parent = this.body;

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
    // Lente de la linterna: su brillo nocturno lo da el color emisivo de la clase lisa (atlas: emis = 1).
    const lensM = mat(s, N + 'lens', '#f2f2e6', { rough: 0.3 });
    lensM.metadata = { emis: 1 };
    const lens = MeshBuilder.CreateCylinder(N + 'lens', { height: 0.006, diameter: 0.026, tessellation: 16 }, s);
    lens.material = lensM;
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 1.86, 0.154);
    lens.parent = this.headNode;
    for (const m of H) m.parent = this.headNode;
    this.headNode.setPivotPoint(new Vector3(0, 1.6, 0));

    // ---------------- Brazos (IK cada fotograma hacia la empuñadura y la manivela): manga continua, puño, mano.
    for (const side of [1, -1]) {
      const shoulder = new Vector3(side * 0.2, 1.46, 0);
      const path = limbPath(shoulder, shoulder.add(new Vector3(0, -0.3, 0.05)), shoulder.add(new Vector3(0, -0.6, 0.1)), 0.05);
      const tube = new TubeGeom(LIMB_PTS, 16, armRadius);
      tube.write(path);
      const elbow = new TransformNode(N + 'elbowN', s);
      elbow.parent = this.body;
      at(MeshBuilder.CreateSphere(N + 'elbow', { diameter: 0.1, segments: 12 }, s), P.jacket).parent = elbow;
      const cuff = new TransformNode(N + 'cuffN', s);
      cuff.parent = this.body;
      at(MeshBuilder.CreateTorus(N + 'cuff', { diameter: 0.078, thickness: 0.026, tessellation: 18 }, s), P.jacket).parent = cuff;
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
      for (const m of hp) m.parent = hand;
      const wrist = new TransformNode(N + 'wrist', s);
      wrist.parent = this.body;
      this.arms.push({ side, shoulder, tube, path, elbow, cuff, hand, wrist, pole: new Vector3(side * 0.8, -1, -0.3).normalize() });
    }
    // Móvil (sale de la mano izquierda cuando lo mira).
    this.phone = new TransformNode(N + 'phone', s);
    this.phone.parent = this.arms[1].wrist;
    buildPhone(s, N, this.phone);
    this.phone.position.set(0, 0.05, 0.03);
    this.phone.rotation.x = -0.4;
    this.phone.setEnabled(false);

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

  /** De coordenadas del pescador al mundo y al revés. */
  toWorld(local: Vector3): Vector3 {
    return this.toWorldToRef(local, new Vector3());
  }

  private toWorldToRef(local: Vector3, out: Vector3): Vector3 {
    return rotY(local, this.yaw, out).addInPlace(this.root.position);
  }

  private toLocalToRef(world: Vector3, out: Vector3): Vector3 {
    world.subtractToRef(this.root.position, out);
    return rotY(out, -this.yaw, out);
  }

  /** En primera persona se oculta el cuerpo (solo se ven caña y línea). */
  setBodyVisible(v: boolean) {
    if (this.body.isEnabled(false) === v) return;
    this.body.setEnabled(v);
    this.legs.setEnabled(v);
    this.bonesDirty = true;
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
    const h = T[0];
    const kn = T[1];
    const an = T[2];
    const up = T[3];
    const out = T[4];
    for (let i = 0; i < this.legList.length; i++) {
      const L = this.legList[i];
      Vector3.LerpToRef(L.stand[0], L.sit[0], k, h);
      Vector3.LerpToRef(L.stand[1], L.sit[1], k, kn);
      Vector3.LerpToRef(L.stand[2], L.sit[2], k, an);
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
      L.tube.write(L.path);
      L.knee.position.copyFrom(kn);
      // Bolsillo cargo en el lateral del muslo.
      h.subtractToRef(kn, up).normalize();
      const d = L.side * up.x;
      out.set(L.side - up.x * d, -up.y * d, -up.z * d).normalize();
      Vector3.LerpToRef(h, kn, 0.55, L.pocket.position).addInPlace(out.scaleInPlace(0.082));
      alignY(L.pocket, up);
      L.foot.position.set(an.x, lift, an.z);
    }
  }

  /** Velocidad al andar por el muelle (m/s, con signo). */
  walkSpeed = 0;
  private walkAmt = 0;
  private walkPh = 0;

  setLook(look: AnglerLook) {
    (Object.keys(look) as (keyof AnglerLook)[]).forEach((k) => {
      if (!this.mats[k] || !look[k]) return;
      const c = hex(look[k]);
      this.mats[k].albedoColor = c;
      this.rig.recolor(this.mats[k], c);
    });
  }

  /** Mano que sujeta la caña (empuñadura sobre el portacarretes), en coordenadas del pescador. */
  private handLocalToRef(out: Vector3): Vector3 {
    const k = this.sit * this.sit * (3 - 2 * this.sit);
    return out.set(0.22 + SIT_OFFSET.x * k, 1.12 + SIT_OFFSET.y * k, 0.36 + (SIT_OFFSET.z + 0.12) * k);
  }

  private get pitch(): number {
    return 0.87 + this.lift + this.castLift() + this.sit * 0.25;
  }

  /** Coloca carrete, manivela y brazos según la caña en este fotograma. */
  private poseArms(reelTurns: number) {
    const pitch = this.pitch;
    const sp = Math.sin(pitch);
    const cp = Math.cos(pitch);
    // d = (0, sp, cp) a lo largo de la caña; below = (0, -cp, sp) hacia el carrete.
    const hLocal = this.handLocalToRef(T[5]);
    // Carrete justo bajo la mano, colgando del portacarretes.
    const reelPos = this.reel.position.set(hLocal.x, hLocal.y + sp * 0.05 - cp * 0.085, hLocal.z + cp * 0.05 + sp * 0.085);
    this.reel.rotation.x = Math.PI / 2 - pitch;
    const crank = this.crank;
    crank.position.set(reelPos.x - 0.055, reelPos.y, reelPos.z);
    const ang = reelTurns * Math.PI * 2;
    // El rotor da unas 5 vueltas por cada vuelta de manivela.
    this.rotor.rotation.y = -ang * 5.2;
    // La manivela gira en el plano perpendicular a su eje (x), siguiendo la inclinación del carrete.
    crank.rotation.x = ang;
    // Punto del pomo de la manivela.
    const knob = T[6].set(crank.position.x - 0.02, crank.position.y + Math.cos(ang) * 0.075, crank.position.z + Math.sin(ang) * 0.075);

    const [right, left] = this.arms;
    // Mano derecha en la empuñadura; izquierda en la manivela (o en el talón si se lanza).
    const leftTarget = T[7];
    if (this.castT >= 0) leftTarget.set(hLocal.x - 0.04, hLocal.y - sp * 0.32, hLocal.z - cp * 0.32);
    else leftTarget.copyFrom(knob);
    const ks = this.sit * this.sit * (3 - 2 * this.sit);
    const O = SIT_OFFSET.scaleToRef(ks, T[8]);
    // Lo que hace mientras espera: mano izquierda, cabeza y tronco.
    const a = this.act;
    const env = a ? Math.pow(Math.sin(Math.PI * Math.min(1, a.t / a.dur)), 0.5) : 0;
    const t = this.t;
    let headYaw = 0;
    let headPitch = 0;
    let lean = 0;
    let twist = 0;
    const target = T[9];
    let has = true;
    switch (a?.kind) {
      case 'phone':
        target.set(-0.06, 1.3, 0.3).addInPlace(O);
        headPitch = 0.45;
        headYaw = -0.1;
        break;
      case 'tray':
        target.set(TRAY.x + Math.sin(t * 3) * 0.06, TRAY.y + 0.1 + Math.abs(Math.sin(t * 4.3)) * 0.06, TRAY.z + Math.cos(t * 2.4) * 0.04);
        headPitch = 0.55;
        headYaw = -0.5;
        lean = 0.3;
        twist = -0.35;
        break;
      case 'bag':
        target.set(BAG.x + O.x + Math.sin(t * 3) * 0.04, BAG.y + O.y + 0.06 + Math.abs(Math.sin(t * 4.3)) * 0.05, BAG.z + O.z + Math.cos(t * 2.4) * 0.03);
        headPitch = 0.4;
        headYaw = -0.4;
        lean = 0.1;
        twist = -0.2;
        break;
      case 'wave':
        target.set((this.waveDir < 0 ? -0.42 : -0.12) + Math.sin(t * 9) * 0.1, 1.95, 0.12).addInPlace(O);
        headYaw = 0.75 * this.waveDir;
        twist = 0.15 * this.waveDir;
        break;
      case 'look':
        headYaw = Math.sin(t * 0.7) * 0.8;
        headPitch = -0.08;
        has = false;
        break;
      case 'stretch':
        target.set(-0.22, 2.1, 0.0).addInPlace(O);
        headPitch = -0.35;
        lean = -0.08;
        break;
      default:
        has = false;
    }
    if (has) Vector3.LerpToRef(leftTarget, target, env, leftTarget);
    this.phone.setEnabled(a?.kind === 'phone' && env > 0.4);
    this.trayLid.rotation.x = -1.9 * (a?.kind === 'tray' ? Math.max(0.3, env) : this.sit > 0.5 ? 0.3 : 0);
    this.poseArm(right, hLocal.subtractToRef(O, T[10]));
    this.poseArm(left, leftTarget.subtractInPlace(O));
    this.body.position.copyFrom(O);
    this.body.rotation.y = twist * env;
    this.body.rotation.x = lean * env;
    this.headNode.rotation.y = headYaw * env;
    this.headNode.rotation.x = headPitch * env;
  }

  private poseArm(arm: Arm, target: Vector3) {
    const elbow = T[11];
    const hand = T[12];
    const dir = T[13];
    const wristPt = T[14];
    solveTwoBone(arm.shoulder, target, UPPER_ARM, FOREARM, arm.pole, elbow, hand);
    hand.subtractToRef(elbow, dir).normalize();
    // La manga acaba en la muñeca; el puño queda centrado en el punto de agarre.
    wristPt.set(hand.x - dir.x * 0.045, hand.y - dir.y * 0.045, hand.z - dir.z * 0.045);
    limbPath(arm.shoulder, elbow, wristPt, 0.05, arm.path);
    arm.tube.write(arm.path);
    arm.elbow.position.copyFrom(elbow);
    arm.cuff.position.set(wristPt.x - dir.x * 0.012, wristPt.y - dir.y * 0.012, wristPt.z - dir.z * 0.012);
    alignY(arm.cuff, dir);
    arm.hand.position.set(hand.x - dir.x * 0.005, hand.y - dir.y * 0.005, hand.z - dir.z * 0.005);
    alignY(arm.hand, dir);
    arm.wrist.position.copyFrom(hand);
  }

  /** Caña (Bézier talón → control → puntera doblada hacia `toward`) en `rodLocal` y en el mundo en `rodPath`. */
  private computeRodPath(bend: number, toward?: Vector3) {
    const pitch = this.pitch;
    const sp = Math.sin(pitch);
    const cp = Math.cos(pitch);
    const h = this.handLocalToRef(T[0]);
    const butt = T[1].set(h.x, h.y - sp * 0.4, h.z - cp * 0.4);
    const tip = T[2].set(h.x, h.y + sp * 2.1, h.z + cp * 2.1);
    const bendVec = T[3];
    if (toward) this.toLocalToRef(toward, bendVec).subtractInPlace(tip).normalize();
    else bendVec.set(0, -1, 0.3);
    tip.addInPlace(bendVec.scaleInPlace(bend * 0.7));
    const ctrl = T[4].set(h.x, h.y + sp * 1.25, h.z + cp * 1.25);
    for (let i = 0; i < ROD_PTS; i++) {
      const k = i / (ROD_PTS - 1);
      const a = (1 - k) * (1 - k);
      const b = 2 * k * (1 - k);
      const c = k * k;
      const p = this.rodLocal[i].set(butt.x * a + ctrl.x * b + tip.x * c, butt.y * a + ctrl.y * b + tip.y * c, butt.z * a + ctrl.z * b + tip.z * c);
      this.toWorldToRef(p, this.rodPath[i]);
    }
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
  private bonesDirty = true;
  /** Prueba de visibilidad sin asignaciones (centro del pescador a 1 m del suelo, radio 3 m). */
  private visCenter = new Vector3();
  private visProbe = {
    isInFrustum: (pl: Plane[]) => {
      for (const p of pl) if (p.dotCoordinate(this.visCenter) <= -3) return false;
      return true;
    },
    isCompletelyInFrustum: () => false,
  };

  private writeLine(tip: Vector3, mid: Vector3, end: Vector3) {
    const P = this.linePos;
    for (let i = 0; i <= SEGS; i++) {
      const k = i / SEGS;
      const a = (1 - k) * (1 - k);
      const b = 2 * k * (1 - k);
      const c = k * k;
      P[i * 3] = tip.x * a + mid.x * b + end.x * c;
      P[i * 3 + 1] = tip.y * a + mid.y * b + end.y * c;
      P[i * 3 + 2] = tip.z * a + mid.z * b + end.z * c;
    }
    setPoints(this.line, P);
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
    this.root.rotation.y = this.yaw;
    // Rendimiento: si no sale en cámara no se reescriben piernas, brazos ni caña ni se mueven sus
    // huesos; a media distancia, un fotograma de cada dos; lejos, uno de cada tres.
    this.frameN++;
    const cam: Camera | null = this.root.getScene().activeCamera;
    let pose = true;
    let vis = true;
    if (cam) {
      const c = this.root.position;
      this.visCenter.set(c.x, c.y + 1, c.z);
      vis = cam.isInFrustum(this.visProbe);
      // Cerca (el propio pescador) cada fotograma; a media distancia uno de cada dos; lejos, uno de cada tres.
      const d2 = Vector3.DistanceSquared(c, cam.globalPosition);
      const every = d2 < 12 * 12 ? 1 : d2 < 30 * 30 ? 2 : 3;
      pose = vis && this.frameN % every === 0;
    }
    if (pose) this.poseLegs();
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
    // Linterna frontal (lente en la clase lisa, compartida por todos los pescadores).
    LAMP.scaleToRef(0.15 + 0.85 * nightLevel, classMaterial(this.scene, 'smooth').emissiveColor);
    if (pose) this.poseArms(v.reelTurns);

    // La caña (puntos) siempre: la puntera la usa el juego; su malla y su vestido, solo al posar.
    this.computeRodPath(v.bend, v.end);
    if (pose) {
      this.rodTube.write(this.rodLocal);
      this.dress.update(this.rodLocal, RIGHT);
      this.rig.flushTubes();
    }
    if (pose || this.bonesDirty) {
      this.rig.updateBones();
      this.bonesDirty = false;
    }
    const tip = this.rodPath[ROD_PTS - 1];

    // Línea con comba si hay hilo suelto.
    // Comba bien visible: hilo flojo o jibionera en el fondo; el viento de costado la embolsa.
    const sag = Math.min(6, 0.12 + v.slack * 0.9) * (1 - v.bend * 0.85);
    const side = (v.windSide ?? 0) * Math.min(4, 0.3 + v.slack) * (1 - v.bend);
    const mid = T[15];
    Vector3.LerpToRef(tip, v.end, 0.5, mid);
    mid.x += side;
    mid.y -= sag;
    this.line.color.copyFrom(v.slack > 1 ? LINE_SLACK : LINE_DAY);
    this.writeLine(tip, mid, v.end);

    // Starlite.
    const col = STARLITE_RGB[this.starliteColor];
    const kvis = v.knotUnderwater ? (v.knotVis ?? 0) : 1;
    const show = v.knot !== null && kvis > 0.03;
    this.starlite.setEnabled(show);
    this.halo.setEnabled(show && nightLevel > 0.2);
    this.uline.setEnabled(show && v.knotUnderwater);
    if (show && v.knot && v.knotUnderwater) {
      const U = this.ulinePos;
      U[0] = v.end.x;
      U[1] = v.end.y;
      U[2] = v.end.z;
      U[3] = v.knot.x;
      U[4] = v.knot.y;
      U[5] = v.knot.z;
      setPoints(this.uline, U);
      this.uline.alpha = 0.35 * kvis;
    }
    if (show && v.knot) {
      if (!v.knotUnderwater) {
        // El nudo va sobre la línea tal y como se dibuja (con su comba), no en la recta puntera-jibionera:
        // si no, el starlite se ve flotando al lado del hilo.
        const wx = v.knot.x;
        const wy = v.knot.y;
        const wz = v.knot.z;
        let best = Infinity;
        for (let i = 0; i <= 80; i++) {
          const k = i / 80;
          const a = (1 - k) * (1 - k);
          const b = 2 * k * (1 - k);
          const c = k * k;
          const px = tip.x * a + mid.x * b + v.end.x * c;
          const py = tip.y * a + mid.y * b + v.end.y * c;
          const pz = tip.z * a + mid.z * b + v.end.z * c;
          const d = (px - wx) * (px - wx) + (py - wy) * (py - wy) + (pz - wz) * (pz - wz);
          if (d < best) {
            best = d;
            v.knot.set(px, py, pz);
          }
        }
      }
      this.starlite.position.copyFrom(v.knot);
      // Bajo el agua el starlite sigue el tramo sumergido; fuera, el hilo hacia la puntera.
      const look = (v.knotUnderwater ? v.end : tip).subtractToRef(v.knot, _q).normalize().addInPlace(v.knot);
      this.starlite.lookAt(look);
      this.starlite.rotation.x += Math.PI / 2;
      const under = v.knotUnderwater ? 0.4 + 0.8 * kvis : 1;
      this.starMat.alpha = v.knotUnderwater ? 0.35 + 0.65 * kvis : 1;
      col.scaleToRef((0.35 + 0.65 * nightLevel) * under, this.starMat.emissiveColor);
      this.halo.position.copyFrom(v.knot);
      this.haloMat.emissiveColor.copyFrom(col);
      this.haloMat.diffuseColor.copyFrom(col);
      this.haloMat.alpha = nightLevel * 0.8 * under;
      this.halo.scaling.setAll(v.knotUnderwater ? 1.4 + kvis : 1);
      // De día, bajo el agua, también se ve el resplandor (más flojo).
      if (v.knotUnderwater) {
        this.halo.setEnabled(true);
        this.haloMat.alpha = Math.max(nightLevel * 0.85, 0.55) * kvis;
      }
    }

    // La jibionera se ve también con el calamar: él va agarrado a ella por los brazos.
    const jigAt = v.jigInAir ?? v.squidHanging;
    this.jig.setEnabled(jigAt !== null);
    if (jigAt) {
      // Cuelga con la cabeza hacia la puntera.
      this.jig.node.position.copyFrom(jigAt);
      this.jig.node.lookAt(tip);
    }
    this.squid.setEnabled(v.squidHanging !== null);
    if (v.squidHanging) {
      // Los brazos abrazan la corona de púas (la parte baja de la jibionera); el manto cuelga debajo.
      this.squid.position.copyFrom(v.squidHanging);
      this.squid.position.y -= 0.05;
      this.squid.rotation.y = Math.sin(this.t * 2) * 0.4;
      this.squid.rotation.z = Math.sin(this.t * 3.1) * 0.15;
    }
  }
}

const RIGHT = new Vector3(1, 0, 0);
const _min = new Vector3();
const _max = new Vector3();

/** Nuevas posiciones de una línea y su caja, sin asignaciones (refreshBoundingInfo crea una caja nueva). */
function setPoints(line: LinesMesh, P: Float32Array) {
  line.updateVerticesData(VertexBuffer.PositionKind, P, false, false);
  _min.setAll(Infinity);
  _max.setAll(-Infinity);
  for (let i = 0; i < P.length; i += 3) {
    _min.x = Math.min(_min.x, P[i]);
    _min.y = Math.min(_min.y, P[i + 1]);
    _min.z = Math.min(_min.z, P[i + 2]);
    _max.x = Math.max(_max.x, P[i]);
    _max.y = Math.max(_max.y, P[i + 1]);
    _max.z = Math.max(_max.z, P[i + 2]);
  }
  line.getBoundingInfo().reConstruct(_min, _max, line.getWorldMatrix());
}
