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
  Matrix,
} from '@babylonjs/core';
import type { World } from './world';
import type { StarliteColor } from '../data/tackle';
import { Egi3D } from './egi';
import type { TrashId } from '../data/economy';

interface Leg {
  thigh: Mesh;
  knee: Mesh;
  shin: Mesh;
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

/** 0..1: pulso suave que se repite cada `period` s y dura `len` s. */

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
  /** Bajo el agua: cuánto se ve el starlite (0..1; solo cuando ya está cerca y poco hondo). */
  knotVis?: number;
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
    this.legs = new TransformNode(name + '-legs', scene);
    this.legs.parent = this.root;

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
    this.uline = MeshBuilder.CreateLines(name + 'uline', { points: this.ulinePts, updatable: true }, scene);
    this.uline.color = new Color3(0.7, 0.9, 0.85);
    this.uline.setEnabled(false);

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
    this.jig = new Egi3D(scene, name + 'egi');
    this.squid = new TransformNode(name + 'catch', scene);
    this.squidModel = this.buildSquid();
    this.squidModel.parent = this.squid;
    this.catchModels.squid = this.squidModel;
    this.buildTrash();
    this.setCatchModel('squid');
    this.squid.setEnabled(false);
    this.buildNet();
  }

  /** Basura que puede salir enganchada: cuelga por debajo del punto de la línea. */
  private buildTrash() {
    const s = this.scene;
    const mat = (n: string, hex: string, alpha = 1) => {
      const m = new StandardMaterial(this.name + n, s);
      m.diffuseColor = Color3.FromHexString(hex);
      m.specularColor = new Color3(0.2, 0.2, 0.2);
      m.alpha = alpha;
      return m;
    };
    const node = (id: TrashId) => {
      const n = new TransformNode(this.name + id, s);
      n.parent = this.squid;
      this.catchModels[id] = n;
      return n;
    };
    const put = (m: Mesh, parent: TransformNode, mt: StandardMaterial, x: number, y: number, z: number) => {
      m.parent = parent;
      m.material = mt;
      m.position.set(x, y, z);
      return m;
    };
    const green = mat('tBoot', '#2f5d3a');
    const boot = node('bota');
    put(MeshBuilder.CreateBox('bootLeg', { width: 0.11, height: 0.3, depth: 0.12 }, s), boot, green, 0, -0.17, 0);
    put(MeshBuilder.CreateBox('bootFoot', { width: 0.11, height: 0.09, depth: 0.25 }, s), boot, green, 0, -0.28, 0.07);
    const can = node('lata');
    put(MeshBuilder.CreateCylinder('can', { height: 0.12, diameter: 0.065, tessellation: 12 }, s), can, mat('tCan', '#c8402f'), 0, -0.07, 0).rotation.z = 0.4;
    const bottle = node('botella');
    put(MeshBuilder.CreateCylinder('bot', { height: 0.26, diameter: 0.075, tessellation: 12 }, s), bottle, mat('tBot', '#bfe3ec', 0.75), 0, -0.16, 0);
    put(MeshBuilder.CreateCylinder('cap', { height: 0.03, diameter: 0.035, tessellation: 8 }, s), bottle, mat('tCap', '#2f7de1'), 0, -0.01, 0);
    const bag = node('bolsa');
    const b = put(MeshBuilder.CreateSphere('bag', { diameter: 0.3, segments: 8 }, s), bag, mat('tBag', '#eef2f4', 0.85), 0, -0.18, 0);
    b.scaling.set(1, 1.2, 0.35);
    const tire = node('neumatico');
    const t = put(MeshBuilder.CreateTorus('tire', { diameter: 0.45, thickness: 0.16, tessellation: 18 }, s), tire, mat('tTire', '#222226'), 0, -0.3, 0);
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
    const pm = new StandardMaterial(this.name + 'netPm', s);
    pm.diffuseColor = new Color3(0.75, 0.75, 0.78);
    pm.specularColor = new Color3(0.6, 0.6, 0.6);
    this.netPole = MeshBuilder.CreateCylinder(this.name + 'netPole', { height: 1, diameter: 0.035, tessellation: 6 }, s);
    this.netPole.material = pm;
    this.netPole.parent = this.net;
    this.netHoop = new TransformNode(this.name + 'hoop', s);
    this.netHoop.parent = this.net;
    const hoop = MeshBuilder.CreateTorus(this.name + 'hoopM', { diameter: 0.6, thickness: 0.025, tessellation: 20 }, s);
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
      add(MeshBuilder.CreateCylinder(n, { height: 1, diameterTop: r * 1.8, diameterBottom: r * 2, tessellation: 16 }, s), mat);
    const joint = (n: string, r: number, mat: StandardMaterial, p?: Vector3) => {
      const j = add(MeshBuilder.CreateSphere(n, { diameter: r * 2, segments: 14 }, s), mat);
      if (p) j.position.copyFrom(p);
      return j;
    };
    const dark = m('dark', '#1c1d20');
    const sole = m('sole', '#d8d2c4');

    // Piernas: postura abierta, rodillas algo flexionadas, la derecha un poco adelantada.
    // (Las piernas cuelgan de su propio nodo: al sentarse se doblan mientras el tronco baja.)
    for (const side of [-1, 1]) {
      const fz = side > 0 ? 0.07 : -0.02;
      const hip = new Vector3(side * 0.11, 0.93, 0);
      const knee = new Vector3(side * 0.13, 0.52, fz + 0.07);
      const ankle = new Vector3(side * 0.14, 0.13, fz);
      const leg = (n: string, r: number) => {
        const b = bone(n, r, P.pants);
        b.parent = this.legs;
        return b;
      };
      const thigh = leg('thigh', 0.088);
      const kneeM = joint('knee', 0.08, P.pants, knee);
      kneeM.parent = this.legs;
      const shin = leg('shin', 0.072);
      // Bota: caña, pie y suela clara (colgando de un nodo en el tobillo).
      const footN = new TransformNode('footN', s);
      footN.parent = this.legs;
      const bootTop = add(MeshBuilder.CreateCylinder('bootTop', { height: 0.2, diameterTop: 0.15, diameterBottom: 0.16, tessellation: 16 }, s), P.boots, 0, 0.16, 0);
      const foot = add(MeshBuilder.CreateCapsule('foot', { radius: 0.07, height: 0.3, tessellation: 14, capSubdivisions: 6 }, s), P.boots, 0, 0.07, 0.06);
      foot.rotation.x = Math.PI / 2;
      foot.scaling.set(1.05, 1, 0.75);
      const so = add(MeshBuilder.CreateBox('sole', { width: 0.14, height: 0.025, depth: 0.3 }, s), sole, 0, 0.012, 0.06);
      so.rotation.y = side * 0.08;
      for (const p of [bootTop, foot, so]) p.parent = footN;
      const sitHip = hip.add(SIT_OFFSET);
      const L: Leg = {
        thigh,
        knee: kneeM,
        shin,
        foot: footN,
        stand: [hip, knee, ankle],
        sit: [sitHip, new Vector3(side * 0.15 + SIT_OFFSET.x, 0.5, 0.2), new Vector3(side * 0.17 + SIT_OFFSET.x, 0.13, 0.26 + (side > 0 ? 0.04 : 0))],
      };
      this.legList.push(L);
    }
    this.poseLegs();

    // Caja-asiento detrás del pescador y bandeja de jibioneras abierta en el suelo.
    const boxMat = m('seatBox', '#e9e4d8');
    const boxLid = m('seatLid', '#2f6f9f');
    const bx = SIT_OFFSET.x;
    const bz = SIT_OFFSET.z - 0.06;
    const seat = MeshBuilder.CreateBox('seat', { width: 0.4, height: 0.36, depth: 0.3 }, s);
    seat.material = boxMat;
    seat.parent = this.root;
    seat.position.set(bx, 0.18, bz);
    const lid = MeshBuilder.CreateBox('seatTop', { width: 0.42, height: 0.05, depth: 0.32 }, s);
    lid.material = boxLid;
    lid.parent = this.root;
    lid.position.set(bx, 0.38, bz);
    const strap = MeshBuilder.CreateBox('seatStrap', { width: 0.42, height: 0.37, depth: 0.04 }, s);
    strap.material = dark;
    strap.parent = this.root;
    strap.position.set(bx, 0.19, bz);
    const bucket = MeshBuilder.CreateCylinder('bucket', { height: 0.32, diameterTop: 0.3, diameterBottom: 0.25, tessellation: 20 }, s);
    bucket.material = m('bucket', '#d8a032');
    bucket.parent = this.root;
    bucket.position.set(TRAY.x, 0.16, TRAY.z);
    const tray = MeshBuilder.CreateBox('tray', { width: 0.3, height: 0.06, depth: 0.2 }, s);
    tray.material = m('tray', '#d9d4c8');
    tray.parent = this.root;
    tray.position.set(TRAY.x, TRAY.y - 0.01, TRAY.z);
    // Compartimentos con jibioneras de colores.
    const cols = ['#ff7a1f', '#ff6fa8', '#7d8b3a', '#2f7de1', '#d92b2b', '#8a5a2b'];
    cols.forEach((c, i) => {
      const e = MeshBuilder.CreateCapsule('trayEgi', { radius: 0.012, height: 0.08, tessellation: 6 }, s);
      e.rotation.x = Math.PI / 2;
      e.material = m('te' + i, c);
      e.parent = this.root;
      e.position.set(TRAY.x - 0.1 + (i % 3) * 0.1, TRAY.y + 0.03, TRAY.z - 0.05 + Math.floor(i / 3) * 0.1);
    });
    this.trayLid = MeshBuilder.CreateBox('trayLid', { width: 0.3, height: 0.01, depth: 0.2 }, s);
    this.trayLid.material = m('trayLidM', '#9fc4d6');
    this.trayLid.material.alpha = 0.7;
    this.trayLid.parent = this.root;
    this.trayLid.setPivotPoint(new Vector3(0, 0, -0.1));
    this.trayLid.position.set(TRAY.x, TRAY.y + 0.025, TRAY.z);
    this.trayLid.rotation.x = -1.9;
    // Cadera y cinturón.
    const pelvis = add(MeshBuilder.CreateSphere('pelvis', { diameter: 0.36, segments: 18 }, s), P.pants, 0, 0.95, 0);
    pelvis.scaling.set(1, 0.6, 0.74);
    add(MeshBuilder.CreateTorus('belt', { diameter: 0.33, thickness: 0.035, tessellation: 18 }, s), dark, 0, 1.02, 0).scaling.z = 0.8;

    // Tronco: chaqueta y chaleco de pesca con bolsillos.
    // Tronco con forma (cintura, pecho y hombros) en vez de una cápsula.
    const prof = (pts: [number, number][]) => pts.map(([r, y]) => new Vector3(r, y, 0));
    this.torso = add(
      MeshBuilder.CreateLathe('torso', { shape: prof([[0, -0.3], [0.15, -0.29], [0.165, -0.18], [0.18, 0], [0.198, 0.12], [0.19, 0.2], [0.15, 0.27], [0.07, 0.31], [0, 0.315]]), tessellation: 28 }, s),
      P.jacket,
      0,
      1.25,
      0,
    );
    this.torso.scaling.z = 0.72;
    // Chaleco: más ancho que la chaqueta, abierto por arriba (se ven hombros y brazos de la chaqueta).
    const vest = add(
      MeshBuilder.CreateLathe('vest', { shape: prof([[0.17, -0.24], [0.182, -0.16], [0.196, 0], [0.213, 0.1], [0.2, 0.17], [0.16, 0.215]]), tessellation: 28, sideOrientation: Mesh.DOUBLESIDE }, s),
      P.vest,
      0,
      1.25,
      0,
    );
    vest.scaling.z = 0.78;
    // Bolsillo grande en la espalda y ribete inferior: se reconoce el chaleco desde detrás.
    const backP = add(MeshBuilder.CreateBox('backPocket', { width: 0.26, height: 0.2, depth: 0.03 }, s), P.vest, 0, 1.18, -0.158);
    backP.rotation.x = -0.08;
    add(MeshBuilder.CreateBox('backFlap', { width: 0.27, height: 0.03, depth: 0.04 }, s), dark, 0, 1.285, -0.162).rotation.x = -0.08;
    const hem = add(MeshBuilder.CreateTorus('vestHem', { diameter: 0.35, thickness: 0.02, tessellation: 28 }, s), dark, 0, 1.01, 0);
    hem.scaling.z = 0.78;
    for (const side of [-1, 1]) {
      // Sisas del chaleco.
      const arm = add(MeshBuilder.CreateTorus('armhole', { diameter: 0.15, thickness: 0.018, tessellation: 20 }, s), P.vest, side * 0.17, 1.42, 0);
      arm.rotation.z = Math.PI / 2 + side * 0.25;
    }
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

    // Hombros, cuello y cabeza (la cabeza va en su propio nodo para poder girarla).
    const headStart = this.body.getChildren().length;
    for (const side of [-1, 1]) joint('shoulder', 0.085, P.jacket, new Vector3(side * 0.2, 1.47, 0));
    add(MeshBuilder.CreateCylinder('collar', { height: 0.06, diameter: 0.17, tessellation: 12 }, s), P.jacket, 0, 1.56, 0);
    add(MeshBuilder.CreateCylinder('neck', { height: 0.1, diameter: 0.1, tessellation: 10 }, s), P.skin, 0, 1.6, 0.01);
    const head = add(MeshBuilder.CreateSphere('head', { diameter: 0.25, segments: 22 }, s), P.skin, 0, 1.75, 0.02);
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
    this.headNode = new TransformNode(this.name + 'head', s);
    this.headNode.parent = this.body;
    this.headNode.setPivotPoint(new Vector3(0, 1.6, 0));
    const kids = this.body.getChildren().slice(headStart);
    for (const k of kids) {
      const n = k.name;
      if (['shoulder', 'collar', 'neck'].includes(n) || k === this.headNode) continue;
      (k as TransformNode).parent = this.headNode;
    }

    // Brazos (se colocan cada fotograma con IK hacia la empuñadura y la manivela).
    for (const side of [1, -1]) {
      const arm: Arm = {
        shoulder: new Vector3(side * 0.2, 1.46, 0),
        upper: bone('upperArm', 0.062, P.jacket),
        fore: bone('forearm', 0.052, P.jacket),
        elbow: joint('elbow', 0.058, P.jacket),
        hand: add(MeshBuilder.CreateSphere('hand', { diameter: 0.085, segments: 12 }, s), P.skin),
        pole: new Vector3(side * 0.8, -1, -0.3).normalize(),
      };
      arm.hand.scaling.set(0.8, 1, 1.2);
      this.arms.push(arm);
    }
    // Móvil (sale de la mano izquierda cuando lo mira).
    this.phone = new TransformNode(this.name + 'phone', s);
    this.phone.parent = this.arms[1].hand;
    const ph = MeshBuilder.CreateBox('phoneB', { width: 0.075, height: 0.15, depth: 0.012 }, s);
    ph.material = dark;
    ph.parent = this.phone;
    const scr = MeshBuilder.CreatePlane('phoneS', { width: 0.065, height: 0.13 }, s);
    const sm = new StandardMaterial(this.name + 'scr', s);
    sm.disableLighting = true;
    sm.emissiveColor = new Color3(0.55, 0.8, 1);
    scr.material = sm;
    scr.parent = this.phone;
    scr.position.z = -0.007;
    this.phone.position.set(0, 0.05, 0.03);
    this.phone.rotation.x = -0.4;
    this.phone.setEnabled(false);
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
      placeBone(L.thigh, h, kn);
      L.knee.position.copyFrom(kn);
      placeBone(L.shin, kn, an);
      L.foot.position.set(an.x, lift, an.z);
    });
  }

  /** Velocidad al andar por el muelle (m/s, con signo). */
  walkSpeed = 0;
  private walkAmt = 0;
  private walkPh = 0;

  setLook(look: AnglerLook) {
    (Object.keys(look) as (keyof AnglerLook)[]).forEach((k) => {
      if (this.mats[k] && look[k]) this.mats[k].diffuseColor = Color3.FromHexString(look[k]);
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
    placeBone(arm.upper, arm.shoulder, elbow);
    placeBone(arm.fore, elbow, hand);
    arm.elbow.position.copyFrom(elbow);
    arm.hand.position.copyFrom(hand);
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
    this.poseLegs();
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
