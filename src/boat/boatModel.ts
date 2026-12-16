import { Scene, Mesh, MeshBuilder, Vector3, Color3, StandardMaterial, TransformNode, VertexData, VertexBuffer } from '@babylonjs/core';
import { roundedBox } from '../render/look';

export interface BoatModel {
  root: TransformNode;
  lampMat: StandardMaterial;
  /** Todo el barco menos la lámpara, fusionado en una malla (1 dibujado). Sirve de base para instancias. */
  body: Mesh;
  lamp: Mesh;
  meshes: Mesh[];
}

function mat(scene: Scene, name: string, hex: string, spec = 0.15, power = 32): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.FromHexString(hex);
  m.specularColor = new Color3(spec, spec, spec);
  m.specularPower = power;
  return m;
}

/**
 * Casco con forma de verdad: secciones en U que se estrechan hacia la proa (que sube un poco),
 * unidas en una superficie suave con colores por altura (obra muerta blanca, franja azul, fondo rojo).
 * Eslora ~6,4 m, proa hacia +z.
 */
function buildHull(scene: Scene, name: string): Mesh {
  const L = 6.4;
  const NS = 28; // secciones a lo largo
  const NR = 16; // puntos por sección (de borda a borda)
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const white = new Color3(0.95, 0.94, 0.9);
  const blue = new Color3(0.13, 0.36, 0.62);
  const red = new Color3(0.62, 0.17, 0.12);
  for (let i = 0; i <= NS; i++) {
    const t = i / NS; // 0 popa → 1 proa
    const z = -L / 2 + t * L;
    // Manga: llena en popa, se cierra en la proa con curva.
    const beam = 1.15 * Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, t - 0.35) / 0.65, 2.2)), 0.55) * (t < 0.05 ? 0.92 + t * 1.6 : 1);
    const sheer = 0.72 + 0.32 * Math.pow(t, 2.4); // la borda sube hacia la proa
    const keel = -0.42 + 0.3 * Math.pow(Math.max(0, t - 0.6) / 0.4, 2); // el fondo sube en la proa
    for (let j = 0; j <= NR; j++) {
      const a = (j / NR) * Math.PI; // 0 = borda babor, PI = borda estribor
      const s = Math.cos(a); // 1..-1
      const down = Math.sin(a); // 0 en bordas, 1 en la quilla
      const x = -s * beam * (1 - 0.18 * Math.pow(down, 3));
      const y = sheer + (keel - sheer) * Math.pow(down, 1.6);
      positions.push(x, y, z);
      const c = y > 0.18 ? white : y > -0.02 ? blue : red;
      colors.push(c.r, c.g, c.b, 1);
    }
  }
  const row = NR + 1;
  for (let i = 0; i < NS; i++)
    for (let j = 0; j < NR; j++) {
      const a = i * row + j;
      indices.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  // Espejo de popa (tapa trasera).
  const base = positions.length / 3;
  positions.push(0, 0.55, -L / 2);
  colors.push(white.r, white.g, white.b, 1);
  for (let j = 0; j < NR; j++) indices.push(base, j + 1, j);
  const m = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.colors = colors;
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  vd.normals = normals;
  vd.applyToMesh(m);
  const hm = mat(scene, name + 'M', '#ffffff', 0.35, 48);
  hm.backFaceCulling = false;
  m.material = hm;
  m.useVertexColors = true;
  return m;
}

/** Cubierta: superficie plana con la forma de la borda (madera clara). */
function buildDeck(scene: Scene, name: string): Mesh {
  const L = 6.4;
  const pts: Vector3[][] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const z = -L / 2 + t * L;
    const beam = 1.1 * Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, t - 0.35) / 0.65, 2.2)), 0.55);
    const y = 0.62 + 0.3 * Math.pow(t, 2.4);
    pts.push([new Vector3(-beam, y, z), new Vector3(beam, y, z)]);
  }
  const deck = MeshBuilder.CreateRibbon(name, { pathArray: pts, sideOrientation: Mesh.DOUBLESIDE }, scene);
  deck.material = mat(scene, name + 'M', '#c9a77a', 0.05);
  return deck;
}

export function buildBoat(scene: Scene, name = 'boat'): BoatModel {
  const root = new TransformNode(name, scene);
  const meshes: Mesh[] = [];
  const add = <T extends Mesh>(m: T): T => {
    m.parent = root;
    meshes.push(m);
    return m;
  };
  add(buildHull(scene, name + 'Hull'));
  add(buildDeck(scene, name + 'Deck'));
  // Regala (borde) redondeada a lo largo de la borda.
  const railMat = mat(scene, name + 'Rail', '#2b5d8a', 0.3);
  for (const side of [-1, 1]) {
    const path: Vector3[] = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const z = -3.2 + t * 6.4;
      const beam = 1.15 * Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, t - 0.35) / 0.65, 2.2)), 0.55);
      path.push(new Vector3(side * beam, 0.74 + 0.32 * Math.pow(t, 2.4), z));
    }
    const rail = add(MeshBuilder.CreateTube(name + 'gun' + side, { path, radius: 0.06, tessellation: 10 }, scene));
    rail.material = railMat;
  }
  // Cabina con esquinas redondeadas, ventanas y techo.
  const cabinMat = mat(scene, name + 'Cab', '#f4f1ea', 0.25, 40);
  const cab = add(roundedBox(name + 'Cabin', { width: 1.5, height: 1.05, depth: 1.5, radius: 0.18, seg: 5 }, scene));
  cab.position.set(0, 1.15, -0.35);
  cab.material = cabinMat;
  const glass = mat(scene, name + 'Glass', '#203848', 0.9, 128);
  for (const [x, z, w, d] of [
    [0, 0.42, 1.2, 0.05],
    [0.76, -0.35, 0.05, 1.0],
    [-0.76, -0.35, 0.05, 1.0],
  ] as const) {
    const g = add(roundedBox(name + 'Win', { width: w, height: 0.42, depth: d, radius: 0.025, seg: 2 }, scene));
    g.position.set(x, 1.33, z);
    g.material = glass;
  }
  const roof = add(roundedBox(name + 'Roof', { width: 1.75, height: 0.12, depth: 1.8, radius: 0.06, seg: 3 }, scene));
  roof.position.set(0, 1.72, -0.35);
  roof.material = mat(scene, name + 'RoofM', '#2b5d8a', 0.3);
  // Mástil con la luz (lámpara de pesca).
  const mast = add(MeshBuilder.CreateCylinder(name + 'Mast', { height: 1.6, diameter: 0.07, tessellation: 12 }, scene));
  mast.position.set(0, 2.55, -0.35);
  mast.material = mat(scene, name + 'MastM', '#d9d9d9', 0.6, 64);
  const lamp = add(MeshBuilder.CreateSphere(name + 'Lamp', { diameter: 0.22, segments: 12 }, scene));
  lamp.position.set(0, 3.35, -0.35);
  const lampMat = new StandardMaterial(name + 'LampM', scene);
  lampMat.disableLighting = true;
  lampMat.emissiveColor = new Color3(1, 0.9, 0.65);
  lamp.material = lampMat;
  // Motor fueraborda.
  const motorMat = mat(scene, name + 'Motor', '#2a2d31', 0.5, 64);
  const motor = add(roundedBox(name + 'Eng', { width: 0.42, height: 0.55, depth: 0.5, radius: 0.12, seg: 4 }, scene));
  motor.position.set(0, 0.85, -3.35);
  motor.material = motorMat;
  const leg = add(roundedBox(name + 'Leg', { width: 0.12, height: 0.8, depth: 0.2, radius: 0.05, seg: 2 }, scene));
  leg.position.set(0, 0.3, -3.4);
  leg.material = motorMat;
  // Caña en su soporte, apuntando hacia atrás.
  const rod = add(MeshBuilder.CreateCylinder(name + 'Rod', { height: 2.6, diameterTop: 0.015, diameterBottom: 0.04, tessellation: 8 }, scene));
  rod.position.set(0.85, 1.6, -2.2);
  rod.rotation.x = -0.75;
  rod.rotation.z = -0.35;
  rod.material = mat(scene, name + 'RodM', '#1b1b1b', 0.6, 80);
  // Defensas (pequeñas, colgando).
  const fenderMat = mat(scene, name + 'Fender', '#e8552e', 0.2);
  for (const z of [-1.6, 0.6]) {
    for (const side of [-1, 1]) {
      const f = add(MeshBuilder.CreateCapsule(name + 'Fen', { radius: 0.09, height: 0.42, tessellation: 10 }, scene));
      f.position.set(side * 1.2, 0.45, z);
      f.material = fenderMat;
    }
  }
  // Pescador sentado a popa (silueta sencilla pero suave).
  const skin = mat(scene, name + 'Skin', '#c68a64');
  const jacket = mat(scene, name + 'Jacket', '#d9a32b', 0.2);
  const torso = add(MeshBuilder.CreateCapsule(name + 'Body', { radius: 0.22, height: 0.8, tessellation: 12 }, scene));
  torso.position.set(0.25, 1.05, -2.25);
  torso.material = jacket;
  const head = add(MeshBuilder.CreateSphere(name + 'Head', { diameter: 0.26, segments: 14 }, scene));
  head.position.set(0.25, 1.58, -2.2);
  head.material = skin;
  const cap = add(MeshBuilder.CreateSphere(name + 'Cap', { diameter: 0.28, segments: 14, slice: 0.5 }, scene));
  cap.position.set(0.25, 1.62, -2.2);
  cap.material = mat(scene, name + 'CapM', '#b3342b');
  // Rendimiento: todas las piezas (menos la lámpara, que brilla) se funden en una sola malla con el
  // color de su material horneado en los vértices. Mismo aspecto, 1 dibujado en vez de ~20.
  const parts = meshes.filter((m) => m !== lamp);
  for (const m of parts) {
    const n = m.getTotalVertices();
    if (!m.getVerticesData(VertexBuffer.ColorKind)) {
      const c = (m.material as StandardMaterial).diffuseColor;
      const cols = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b, 1], i * 4);
      m.setVerticesData(VertexBuffer.ColorKind, cols);
    }
    for (const k of [VertexBuffer.UVKind, VertexBuffer.UV2Kind, VertexBuffer.TangentKind]) if (m.isVerticesDataPresent(k)) m.removeVerticesData(k);
  }
  const oldMats = new Set(parts.map((m) => m.material));
  const body = Mesh.MergeMeshes(parts, true, true)!;
  body.name = name + 'Body';
  for (const m of oldMats) m?.dispose();
  const bm = mat(scene, name + 'BodyM', '#ffffff', 0.3, 40);
  bm.backFaceCulling = false;
  body.material = bm;
  body.useVertexColors = true;
  body.parent = root;
  body.isPickable = false;
  lamp.isPickable = false;
  return { root, lampMat, body, lamp, meshes: [body, lamp] };
}
