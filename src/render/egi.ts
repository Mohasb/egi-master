import { Scene, Color3, MeshBuilder, TransformNode, PBRMaterial, Mesh, Vector3, VertexBuffer, Texture, Quaternion, type AbstractMesh } from '@babylonjs/core';
import { loft, mat, decal, type Section } from './angler/shapes';
import { PartMerger } from './angler/rig';
import { hex } from './look';

/*
 * Jibionera en 3D: cuerpo de gamba forrado de tela (con su dibujo), quilla brillante en la barriga,
 * cabeza dura con ojos grandes, plomo bajo la cabeza, aletas y corona de pinchos en la cola.
 * Se modela a lo largo de +y (cola en 0, cabeza en ~0,13) y se gira para que la cabeza mire a +z.
 * Lomo hacia -z del modelo (arriba una vez girado), barriga hacia +z (abajo).
 */

const BODY: Section[] = [
  { y: 0.0, w: 0.0035, d: 0.004 },
  { y: 0.006, w: 0.0085, d: 0.0105 },
  { y: 0.02, w: 0.0128, d: 0.0158 },
  { y: 0.04, w: 0.0158, d: 0.0195 },
  { y: 0.062, w: 0.0168, d: 0.0208, z: 0.0008 },
  { y: 0.08, w: 0.016, d: 0.0195, z: 0.001 },
  { y: 0.093, w: 0.0138, d: 0.0165, z: 0.001 },
  { y: 0.1, w: 0.0128, d: 0.015, z: 0.001 },
];
const HEAD: Section[] = [
  { y: 0.097, w: 0.0136, d: 0.0158, z: 0.001 },
  { y: 0.104, w: 0.0142, d: 0.0162, z: 0.0015 },
  { y: 0.113, w: 0.0128, d: 0.0142, z: 0.002 },
  { y: 0.121, w: 0.0092, d: 0.0102, z: 0.0025 },
  { y: 0.127, w: 0.0048, d: 0.0055, z: 0.003 },
  { y: 0.1295, w: 0.0012, d: 0.0014, z: 0.003 },
];
/** Quilla brillante bajo el cuerpo (banda de la barriga). */
const KEEL: Section[] = BODY.slice(1).map((s) => ({ ...s, w: s.w * 1.03, d: s.d * 1.03 }));

let patternTex: Texture | null = null;
/** Dibujo de la tela (gris, se tiñe con el color): barras atigradas, puntos y lomo más oscuro. */
function clothPattern(scene: Scene): Texture {
  if (patternTex && patternTex.getScene() === scene) return patternTex;
  patternTex = decal(scene, 'egiCloth', 128, 128, (g, W, H) => {
    // u = vuelta alrededor (0 = derecha, 0,25 = barriga, 0,75 = lomo); v = de la cola a la cabeza.
    const grd = g.createLinearGradient(0, 0, W, 0);
    grd.addColorStop(0, '#d8d8d8');
    grd.addColorStop(0.25, '#ffffff');
    grd.addColorStop(0.5, '#d8d8d8');
    grd.addColorStop(0.75, '#7a7a7a');
    grd.addColorStop(1, '#d8d8d8');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(40,40,40,0.55)';
    for (let i = 0; i < 9; i++) {
      const y = 10 + i * 13;
      g.beginPath();
      g.ellipse(W * 0.75, y, W * 0.2, 3.2, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.5)';
    for (let i = 0; i < 40; i++) {
      const x = (i * 37) % W;
      const y = (i * 53) % H;
      g.beginPath();
      g.arc(x, y, 1.4, 0, Math.PI * 2);
      g.fill();
    }
  });
  patternTex.hasAlpha = false;
  return patternTex;
}

export class Egi3D {
  readonly node: TransformNode;
  private cloth: PBRMaterial;
  private head: PBRMaterial;
  private keel: PBRMaterial;
  /** Todo menos la tela, fundido en una malla (colores de vértice + atlas de superficie). */
  private merged: PartMerger;

  constructor(scene: Scene, name: string, scale = 1.5) {
    const s = scene;
    this.node = new TransformNode(name, s);
    const root = new TransformNode(name + 'r', s);
    root.parent = this.node;
    root.scaling.setAll(scale);
    root.rotation.x = Math.PI / 2;
    root.position.z = -0.065 * scale;

    this.cloth = mat(s, name + 'cloth', '#ff7a1f', { rough: 0.85, sheen: 0.7 });
    this.cloth.albedoTexture = clothPattern(s);
    this.head = mat(s, name + 'head', '#ffd24a', { rough: 0.25, clearCoat: 1 });
    this.keel = mat(s, name + 'keel', '#ffd24a', { rough: 0.2, metal: 0.6, clearCoat: 1 });
    this.keel.emissiveColor = hex('#ffd24a').scale(0.12);
    // En la malla fundida, la emisión de la quilla sale del atlas (emis = 1) por el color emisivo del material.
    this.keel.metadata = { emis: 1 };
    const lead = mat(s, name + 'lead', '#6c7077', { rough: 0.45, metal: 0.8 });
    const steel = mat(s, name + 'steel', '#d3d7dc', { rough: 0.18, metal: 1 });
    const eyeW = mat(s, name + 'eyeW', '#f4f1e6', { rough: 0.15, clearCoat: 1 });
    const eyeB = mat(s, name + 'eyeB', '#0b0b0b', { rough: 0.1, clearCoat: 1 });
    const eyeI = mat(s, name + 'eyeI', '#e0a020', { rough: 0.2, metal: 0.5 });

    const add = <T extends TransformNode>(m: T, x = 0, y = 0, z = 0): T => {
      m.parent = root;
      m.position.set(x, y, z);
      return m;
    };
    add(loft(name + 'body', BODY, s, { seg: 20, capBottom: true })).material = this.cloth;
    add(loft(name + 'keel', KEEL, s, { seg: 10, arc: [Math.PI / 2 - 0.55, Math.PI / 2 + 0.55] })).material = this.keel;
    add(loft(name + 'hd', HEAD, s, { seg: 20, capTop: true })).material = this.head;
    // Ojos grandes a los lados de la cabeza.
    for (const side of [-1, 1]) {
      const e = add(MeshBuilder.CreateSphere(name + 'eye', { diameter: 0.0105, segments: 10 }, s), side * 0.012, 0.107, -0.003);
      e.scaling.x = 0.6;
      e.material = eyeW;
      const ir = add(MeshBuilder.CreateSphere(name + 'iris', { diameter: 0.0072, segments: 8 }, s), side * 0.0147, 0.107, -0.003);
      ir.scaling.x = 0.4;
      ir.material = eyeI;
      const pu = add(MeshBuilder.CreateSphere(name + 'pu', { diameter: 0.0042, segments: 8 }, s), side * 0.0157, 0.107, -0.003);
      pu.scaling.x = 0.4;
      pu.material = eyeB;
    }
    // Plomo bajo la cabeza.
    const sk = add(loft(name + 'pb', [
      { y: 0.088, w: 0.002, d: 0.002, z: 0.016 },
      { y: 0.094, w: 0.0062, d: 0.0045, z: 0.0185 },
      { y: 0.112, w: 0.0062, d: 0.005, z: 0.0175 },
      { y: 0.121, w: 0.002, d: 0.002, z: 0.013 },
    ], s, { seg: 12, capBottom: true, capTop: true }));
    sk.material = lead;
    // Anilla de atado en el morro.
    const ring = add(MeshBuilder.CreateTorus(name + 'rg', { diameter: 0.0065, thickness: 0.0013, tessellation: 12 }, s), 0, 0.1325, 0.003);
    ring.rotation.z = Math.PI / 2;
    ring.material = steel;
    // Aletas (plumas) a los lados, abiertas hacia atrás.
    for (const side of [-1, 1]) {
      const fin = add(MeshBuilder.CreateDisc(name + 'fin', { radius: 0.011, tessellation: 12, sideOrientation: Mesh.DOUBLESIDE }, s), side * 0.016, 0.082, 0.004);
      fin.scaling.set(0.55, 1.4, 1);
      fin.rotation.set(0, side * 1.2, side * 0.35);
      fin.material = this.head;
    }
    // Corona de pinchos: base metálica y dos filas abiertas como un paraguas (instancias).
    const cb = add(MeshBuilder.CreateCylinder(name + 'cb', { height: 0.012, diameterTop: 0.009, diameterBottom: 0.006, tessellation: 12 }, s), 0, -0.003, 0);
    cb.material = steel;
    const pin = MeshBuilder.CreateCylinder(name + 'pin', { height: 0.016, diameterTop: 0.0006, diameterBottom: 0.0012, tessellation: 4 }, s);
    pin.material = steel;
    pin.parent = root;
    pin.isVisible = false;
    const pins: AbstractMesh[] = [];
    for (let row = 0; row < 2; row++) {
      const n = 10;
      const spread = 0.5 - row * 0.22;
      const len = 1 - row * 0.25;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + row * 0.31;
        const p = pin.createInstance(name + 'pinI');
        p.parent = root;
        // Apunta hacia atrás (-y) y hacia fuera.
        const dir = new Vector3(Math.cos(a) * Math.sin(spread), -Math.cos(spread), Math.sin(a) * Math.sin(spread));
        p.position.set(Math.cos(a) * 0.0035, -0.008 - row * 0.003, Math.sin(a) * 0.0035).addInPlace(dir.scale(0.008 * len));
        p.scaling.y = len;
        p.rotationQuaternion = new Quaternion();
        Quaternion.FromUnitVectorsToRef(Vector3.Up(), dir, p.rotationQuaternion);
        pins.push(p);
      }
    }
    // Rendimiento: de 16 mallas y 20 instancias a 2 mallas (la tela, con su dibujo, y el resto).
    this.merged = new PartMerger(s, name, root, { ownSmooth: true });
    for (const m of root.getChildMeshes(false)) if (m !== pin && !pins.includes(m)) this.merged.add(m, null);
    for (const p of pins) this.merged.add(p, null);
    this.merged.drop(pin);
    this.merged.build();
    this.syncEmissive();
  }

  private syncEmissive() {
    const m = this.merged.meshOf('smooth')?.material as PBRMaterial | undefined;
    if (m) m.emissiveColor.copyFrom(this.keel.emissiveColor);
  }

  setColors(cloth: string, base: string) {
    this.cloth.albedoColor = hex(cloth);
    const b = hex(base);
    this.head.albedoColor = b;
    this.keel.albedoColor = b;
    this.keel.emissiveColor = b.scale(0.12);
    this.merged.recolor(this.head, b);
    this.merged.recolor(this.keel, b);
    this.syncEmissive();
  }

  setEnabled(v: boolean) {
    this.node.setEnabled(v);
  }
}

/**
 * Jibionera sencilla para la bandeja (una sola malla con colores de vértice): cuerpo, cabeza y corona.
 * Coordenadas: cola en -z, cabeza en +z, lomo arriba. `scale` = largo relativo (1 ≈ 0,13 m).
 */
export function egiLite(scene: Scene, name: string, cloth: string, base: string, scale = 1): Mesh {
  const s = scene;
  const parts: Mesh[] = [];
  const col = (m: Mesh, c: Color3) => {
    const n = m.getTotalVertices();
    const cs: number[] = [];
    for (let i = 0; i < n; i++) cs.push(c.r, c.g, c.b, 1);
    m.setVerticesData(VertexBuffer.ColorKind, cs);
    parts.push(m);
    return m;
  };
  const cl = hex(cloth);
  const bc = hex(base);
  col(loft(name + 'b', BODY, s, { seg: 10, capBottom: true }), cl);
  const back = col(loft(name + 'k', BODY.slice(1).map((q) => ({ ...q, w: q.w * 1.02, d: q.d * 1.02 })), s, { seg: 6, arc: [Math.PI * 1.25, Math.PI * 1.75] }), cl.scale(0.45));
  void back;
  col(loft(name + 'h', HEAD, s, { seg: 10, capTop: true }), bc);
  const crown = col(MeshBuilder.CreateCylinder(name + 'c', { height: 0.014, diameterTop: 0.008, diameterBottom: 0.02, tessellation: 8 }, s), new Color3(0.75, 0.77, 0.8));
  crown.position.y = -0.008;
  for (const side of [-1, 1]) {
    const e = col(MeshBuilder.CreateSphere(name + 'e', { diameter: 0.008, segments: 6 }, s), new Color3(0.02, 0.02, 0.02));
    e.position.set(side * 0.012, 0.107, -0.003);
  }
  const m = Mesh.MergeMeshes(parts, true, true)!;
  m.name = name;
  m.rotation.x = Math.PI / 2;
  m.scaling.setAll(scale);
  m.bakeCurrentTransformIntoVertices();
  return m;
}
