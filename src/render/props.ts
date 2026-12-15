import { Scene, Vector3, Vector2, Quaternion, Color3, MeshBuilder, StandardMaterial, PBRMaterial, Mesh, TransformNode, DynamicTexture, VertexData, VertexBuffer, Matrix } from '@babylonjs/core';
import { roundedBox } from './look';

/** Textura de mancha suave (gradiente radial blanco) para halos y nubes. */
export function softTexture(scene: Scene, name: string, stops: [number, number][] = [[0, 1], [0.45, 0.55], [1, 0]]): DynamicTexture {
  const tex = new DynamicTexture(name, 128, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [k, a] of stops) g.addColorStop(k, `rgba(255,255,255,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** Material emisivo y transparente a partir de una textura suave. */
export function softMaterial(scene: Scene, name: string, tex: DynamicTexture, color: Color3, fog = false): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true;
  m.diffuseTexture = tex;
  m.opacityTexture = tex;
  m.emissiveColor = color;
  m.fogEnabled = fog;
  m.backFaceCulling = false;
  return m;
}

/**
 * Bandera que ondea hacia donde va el viento. Con poco viento cuelga del mástil.
 * Se dibuja como una cinta de dos filas de puntos que se recalcula cada fotograma.
 */
export class Flag {
  private mesh: Mesh;
  private top: Vector3[] = [];
  private bot: Vector3[] = [];
  /** Vértices de la cinta (dos caras) y sus normales, reescritos cada fotograma sin crear nada. */
  private pos: Float32Array;
  private nrm: Float32Array;
  private idx: number[];
  private nrmTmp: number[] = [];
  private d = new Vector3();
  private hor = new Vector3();
  private side = new Vector3();
  private up = new Vector3();
  constructor(
    scene: Scene,
    name: string,
    private anchor: Vector3,
    color: Color3,
    private len = 0.9,
    private height = 0.55,
    private cols = 7,
  ) {
    for (let i = 0; i <= cols; i++) {
      this.top.push(anchor.clone());
      this.bot.push(anchor.clone());
    }
    this.mesh = MeshBuilder.CreateRibbon(name, { pathArray: [this.top, this.bot], updatable: true, sideOrientation: Mesh.DOUBLESIDE }, scene);
    this.pos = new Float32Array(this.mesh.getVerticesData(VertexBuffer.PositionKind)!);
    this.nrm = new Float32Array(this.pos.length);
    this.idx = Array.from(this.mesh.getIndices()!);
    // Se mueve cada fotograma: que no se descarte por una caja vieja.
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.isPickable = false;
    const m = new StandardMaterial(name + 'm', scene);
    m.diffuseColor = color;
    m.emissiveColor = color.scale(0.25);
    m.specularColor = Color3.Black();
    m.backFaceCulling = false;
    this.mesh.material = m;
  }

  setAnchor(p: Vector3) {
    this.anchor.copyFrom(p);
  }

  update(t: number, windTo: Vector3, kn: number) {
    const s = Math.min(1, kn / 12);
    // Dirección del paño: entre colgando (abajo) y estirado a favor del viento.
    const hor = this.hor.set(windTo.x, 0, windTo.z).normalize();
    const d = this.d.set(hor.x * (0.2 + 0.8 * s), -(1 - s) * 0.95, hor.z * (0.2 + 0.8 * s)).normalize();
    const side = this.side.set(-hor.z, 0, hor.x);
    const up = Vector3.CrossToRef(d, side, this.up).normalize();
    const upSign = up.y < 0 ? -1 : 1;
    const freq = 3 + kn * 0.45;
    const amp = 0.05 + 0.1 * s;
    const a = this.anchor;
    const n = this.cols + 1;
    const h = this.height;
    for (let i = 0; i <= this.cols; i++) {
      const k = i / this.cols;
      const wave = Math.sin(t * freq - k * 5.5) * amp * k * this.len;
      const tp = this.top[i].set(a.x + d.x * k * this.len + side.x * wave, a.y + d.y * k * this.len + side.y * wave, a.z + d.z * k * this.len + side.z * wave);
      const bt = this.bot[i];
      if (s < 0.25) bt.set(a.x + d.x * k * this.len + side.x * wave, a.y - h + d.y * k * this.len + side.y * wave, a.z + d.z * k * this.len + side.z * wave);
      else bt.set(tp.x - up.x * h * upSign, tp.y - up.y * h * upSign - h * (1 - s) * 0.1, tp.z - up.z * h * upSign);
    }
    // Mismo orden que la cinta: camino de arriba, camino de abajo; y luego la otra cara, igual.
    const P = this.pos;
    const half = n * 2 * 3;
    for (let i = 0; i < n; i++) {
      const T = this.top[i];
      const B = this.bot[i];
      P[i * 3] = T.x;
      P[i * 3 + 1] = T.y;
      P[i * 3 + 2] = T.z;
      P[(n + i) * 3] = B.x;
      P[(n + i) * 3 + 1] = B.y;
      P[(n + i) * 3 + 2] = B.z;
    }
    if (P.length >= half * 2) P.copyWithin(half, 0, half);
    const nt = this.nrmTmp;
    nt.length = 0;
    VertexData.ComputeNormals(P, this.idx, nt);
    for (let i = 0; i < nt.length; i++) this.nrm[i] = nt[i];
    // Directo al búfer: sin avisar a los materiales (no cambia nada de lo que compilan).
    this.mesh.getVertexBuffer(VertexBuffer.PositionKind)?.update(P);
    this.mesh.getVertexBuffer(VertexBuffer.NormalKind)?.update(this.nrm);
  }
}

/** Manga de viento: tubo cónico a rayas que se infla con el viento y apunta a sotavento. */
export class Windsock {
  /**
   * Rendimiento: los 5 tramos se dibujan como 2 mallas (las rayas rojas y las blancas) cuyos vértices
   * se recolocan cada fotograma a partir de cada tramo (mismo aspecto, 2 dibujos en vez de 5).
   */
  private meshes: Mesh[] = [];
  private bufs: { pos: Float32Array; nrm: Float32Array }[] = [];
  private segs: { pos: Float32Array; nrm: Float32Array; mesh: number; off: number }[] = [];
  private q = new Quaternion();
  private mtx = new Matrix();
  private one = new Vector3(1, 1, 1);
  private p = new Vector3();
  private mid = new Vector3();
  private dir = new Vector3();
  private hor = new Vector3();
  private v = new Vector3();
  constructor(scene: Scene, name: string, private anchor: Vector3, private len = 1.6) {
    const red = new StandardMaterial(name + 'r', scene);
    red.diffuseColor = new Color3(0.95, 0.35, 0.1);
    red.emissiveColor = new Color3(0.25, 0.08, 0.02);
    const white = new StandardMaterial(name + 'w', scene);
    white.diffuseColor = new Color3(0.95, 0.95, 0.92);
    white.emissiveColor = new Color3(0.2, 0.2, 0.2);
    const n = 5;
    const parts: { pos: number[]; nrm: number[]; idx: number[] }[] = [
      { pos: [], nrm: [], idx: [] },
      { pos: [], nrm: [], idx: [] },
    ];
    for (let i = 0; i < n; i++) {
      const r0 = 0.28 * (1 - i * 0.12);
      const r1 = 0.28 * (1 - (i + 1) * 0.12);
      const seg = MeshBuilder.CreateCylinder(name + i, { height: len / n, diameterTop: r0 * 2, diameterBottom: r1 * 2, tessellation: 10, cap: Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE }, scene);
      const vd = VertexData.ExtractFromMesh(seg);
      seg.dispose();
      const k = i % 2;
      const P = parts[k];
      const base = P.pos.length / 3;
      this.segs.push({ pos: new Float32Array(vd.positions!), nrm: new Float32Array(vd.normals!), mesh: k, off: P.pos.length });
      for (const x of vd.positions!) P.pos.push(x);
      for (const x of vd.normals!) P.nrm.push(x);
      for (const x of vd.indices!) P.idx.push(x + base);
    }
    parts.forEach((P, k) => {
      const m = new Mesh(name + (k ? 'W' : 'R'), scene);
      const vd = new VertexData();
      vd.positions = P.pos;
      vd.normals = P.nrm;
      vd.indices = P.idx;
      vd.applyToMesh(m, true);
      m.material = k ? white : red;
      // Los vértices ya van en coordenadas del mundo.
      m.alwaysSelectAsActiveMesh = true;
      m.isPickable = false;
      this.meshes.push(m);
      this.bufs.push({ pos: new Float32Array(P.pos), nrm: new Float32Array(P.nrm) });
    });
  }

  update(t: number, windTo: Vector3, kn: number) {
    const s = Math.min(1, kn / 15);
    const hor = this.hor.set(windTo.x, 0, windTo.z).normalize();
    const n = this.segs.length;
    const segLen = this.len / n;
    const p = this.p.copyFrom(this.anchor);
    for (let i = 0; i < n; i++) {
      // Cuanto menos viento, más cae la punta.
      const droop = (1 - s) * (0.6 + i * 0.25) + Math.sin(t * (4 + kn * 0.3) + i) * 0.04 * s;
      const sway = Math.sin(t * 2.1 + i * 0.8) * 0.05 * (0.3 + s);
      const c = Math.cos(droop);
      const dir = this.dir.set(hor.x * c - hor.z * sway, -Math.sin(droop), hor.z * c + hor.x * sway).normalize();
      const mid = this.mid.copyFrom(dir).scaleInPlace(segLen / 2).addInPlace(p);
      // El cilindro mira a +y: lo giramos hacia dir.
      Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, dir, this.q);
      Matrix.ComposeToRef(this.one, this.q, mid, this.mtx);
      const sg = this.segs[i];
      const b = this.bufs[sg.mesh];
      const v = this.v;
      for (let j = 0; j < sg.pos.length; j += 3) {
        Vector3.TransformCoordinatesFromFloatsToRef(sg.pos[j], sg.pos[j + 1], sg.pos[j + 2], this.mtx, v);
        b.pos[sg.off + j] = v.x;
        b.pos[sg.off + j + 1] = v.y;
        b.pos[sg.off + j + 2] = v.z;
        Vector3.TransformNormalFromFloatsToRef(sg.nrm[j], sg.nrm[j + 1], sg.nrm[j + 2], this.mtx, v);
        b.nrm[sg.off + j] = v.x;
        b.nrm[sg.off + j + 1] = v.y;
        b.nrm[sg.off + j + 2] = v.z;
      }
      p.addInPlace(dir.scaleInPlace(segLen));
    }
    // Directo al búfer: sin avisar a los materiales (no cambia nada de lo que compilan).
    this.meshes.forEach((m, k) => {
      m.getVertexBuffer(VertexBuffer.PositionKind)?.update(this.bufs[k].pos);
      m.getVertexBuffer(VertexBuffer.NormalKind)?.update(this.bufs[k].nrm);
    });
  }
}

/** Barco de pesca con cabina, mástil y luces de navegación. */
export interface BoatModel {
  node: TransformNode;
  lights: StandardMaterial[];
  flagAnchor: Vector3;
}

/**
 * Barca de pesca: casco de verdad (cuadernas a lo largo de la eslora, con arrufo, roda y espejo de popa),
 * pintura de flotación, regala de madera, cabina redondeada con cristales, mástil y luces de navegación.
 * La proa mira a +z. lights = [babor roja, estribor verde, tope blanca].
 */
export function buildBoatModel(scene: Scene, name: string, hullColor: Color3, size = 1): BoatModel {
  const node = new TransformNode(name, scene);
  const L = 8 * size;
  const B = 2.5 * size;
  const NS = 22;
  const NJ = 18;
  const halfBeam = (t: number) => (t < 0.55 ? 0.84 + 0.16 * Math.sin((t / 0.55) * Math.PI * 0.5) : Math.pow(Math.max(0, Math.cos(((t - 0.55) / 0.45) * Math.PI * 0.5)), 0.75)) * (B / 2);
  const sheer = (t: number) => (0.78 + 0.55 * Math.pow(t, 2.4)) * size;
  const keel = (t: number) => (-0.45 + (t < 0.1 ? (0.1 - t) * 1.5 : 0) + (t > 0.72 ? Math.pow((t - 0.72) / 0.28, 1.6) * 1.05 : 0)) * size;
  const zAt = (t: number) => (t - 0.5) * L;
  const yMin = -0.6 * size;
  const yMax = 1.5 * size;
  const sec = (t: number): Vector3[] => {
    const pts: Vector3[] = [];
    const hb = halfBeam(t);
    const k = keel(t);
    const sh = sheer(t);
    for (let j = 0; j <= NJ; j++) {
      const sgn = j / NJ * 2 - 1;
      const a = Math.abs(sgn) * Math.PI * 0.5;
      const x = Math.sign(sgn) * hb * Math.pow(Math.sin(a), 0.8);
      const y = k + (sh - k) * Math.pow(1 - Math.cos(a), 0.9);
      pts.push(new Vector3(x, y, zAt(t)));
    }
    return pts;
  };
  const paths: Vector3[][] = [];
  for (let i = 0; i <= NS; i++) paths.push(sec(i / NS));
  const uvs: Vector2[] = [];
  for (const p of paths) for (const v of p) uvs.push(new Vector2(v.z / L + 0.5, (v.y - yMin) / (yMax - yMin)));
  const hull = MeshBuilder.CreateRibbon(name + 'hull', { pathArray: paths, sideOrientation: Mesh.DOUBLESIDE, uvs }, scene);
  // Espejo de popa: de la cuaderna de popa a la línea de la borda.
  const st = paths[0];
  const top = st.map((v) => new Vector3(v.x, sheer(0), v.z));
  const transom = MeshBuilder.CreateRibbon(name + 'tr', { pathArray: [st, top], sideOrientation: Mesh.DOUBLESIDE, uvs: [...st, ...top].map((v) => new Vector2(0, (v.y - yMin) / (yMax - yMin))) }, scene);
  const hullM = new PBRMaterial(name + 'hm', scene);
  hullM.albedoTexture = hullBands(scene, name, hullColor, yMin, yMax, size);
  hullM.roughness = 0.38;
  hullM.metallic = 0;
  hullM.environmentIntensity = 0.9;
  hull.material = hullM;
  transom.material = hullM;
  hull.parent = node;
  transom.parent = node;
  // Cubierta de madera (un poco por debajo de la borda).
  const deckY = 0.5 * size;
  const dp: Vector3[] = [];
  const ds: Vector3[] = [];
  for (let i = 0; i <= NS; i++) {
    const t = Math.min(i / NS, 0.93);
    const w = halfBeam(t) * 0.9;
    dp.push(new Vector3(-w, deckY + t * t * 0.35 * size, zAt(t)));
    ds.push(new Vector3(w, deckY + t * t * 0.35 * size, zAt(t)));
  }
  const deck = MeshBuilder.CreateRibbon(name + 'deck', { pathArray: [dp, ds], sideOrientation: Mesh.DOUBLESIDE }, scene);
  deck.material = pbrM(scene, name + 'dm', new Color3(0.42, 0.28, 0.16), 0.7);
  deck.parent = node;
  // Regala: listón de madera por toda la borda, a los dos lados.
  const wood = pbrM(scene, name + 'gw', new Color3(0.35, 0.22, 0.12), 0.55);
  for (const side of [0, NJ]) {
    const path = paths.map((p) => p[side].clone());
    const g = MeshBuilder.CreateTube(name + 'gun', { path, radius: 0.06 * size, tessellation: 8, cap: Mesh.CAP_ALL }, scene);
    g.material = wood;
    g.parent = node;
  }
  const white = pbrM(scene, name + 'w', new Color3(0.86, 0.86, 0.84), 0.35);
  // Cabina redondeada con techo que vuela un poco y cristales oscuros.
  const cw = 1.45 * size;
  const ch = 1.05 * size;
  const cd = 1.8 * size;
  const cz = -0.7 * size;
  const cab = roundedBoxMesh(name + 'cab', cw, ch, cd, 0.16 * size, scene);
  cab.position.set(0, deckY + ch / 2, cz);
  cab.material = white;
  cab.parent = node;
  const roof = roundedBoxMesh(name + 'roof', cw + 0.18 * size, 0.1 * size, cd + 0.3 * size, 0.05 * size, scene);
  roof.position.set(0, deckY + ch + 0.05 * size, cz + 0.05 * size);
  roof.material = white;
  roof.parent = node;
  const glass = pbrM(scene, name + 'glass', new Color3(0.02, 0.03, 0.04), 0.06, 0.1);
  glass.environmentIntensity = 1.2;
  const win = (w: number, h: number, d: number, x: number, y: number, z: number, ry = 0) => {
    const g = roundedBoxMesh(name + 'win', w, h, d, Math.min(w, h, d) * 0.45, scene);
    g.position.set(x, y, z);
    g.rotation.y = ry;
    g.material = glass;
    g.parent = node;
  };
  win(cw * 0.82, 0.38 * size, 0.06 * size, 0, deckY + ch * 0.68, cz + cd / 2 + 0.005);
  for (const sx of [-1, 1]) {
    win(0.06 * size, 0.34 * size, 0.5 * size, sx * (cw / 2 + 0.005), deckY + ch * 0.68, cz + 0.42 * size);
    win(0.06 * size, 0.34 * size, 0.5 * size, sx * (cw / 2 + 0.005), deckY + ch * 0.68, cz - 0.3 * size);
  }
  // Mástil (de revolución, se estrecha) con cruceta.
  const mastH = 4.2 * size;
  const mz = 0.9 * size;
  const mast = MeshBuilder.CreateCylinder(name + 'mast', { height: mastH, diameterTop: 0.06 * size, diameterBottom: 0.12 * size, tessellation: 12 }, scene);
  mast.position.set(0, deckY + mastH / 2, mz);
  mast.material = white;
  mast.parent = node;
  const spreader = MeshBuilder.CreateCylinder(name + 'spr', { height: 1.1 * size, diameter: 0.05 * size, tessellation: 8 }, scene);
  spreader.rotation.z = Math.PI / 2;
  spreader.position.set(0, deckY + mastH * 0.72, mz);
  spreader.material = white;
  spreader.parent = node;
  // Motor fueraborda en barcas pequeñas; en las grandes, un tubo de escape y un aro salvavidas.
  if (size < 0.9) {
    const cowl = roundedBoxMesh(name + 'ob', 0.42 * size, 0.6 * size, 0.55 * size, 0.14 * size, scene);
    cowl.position.set(0, sheer(0) + 0.25 * size, -L / 2 - 0.3 * size);
    cowl.material = pbrM(scene, name + 'obm', new Color3(0.05, 0.05, 0.06), 0.35);
    cowl.parent = node;
    const leg = MeshBuilder.CreateCylinder(name + 'obl', { height: 1.0 * size, diameter: 0.12 * size, tessellation: 10 }, scene);
    leg.position.set(0, sheer(0) - 0.45 * size, -L / 2 - 0.3 * size);
    leg.material = cowl.material;
    leg.parent = node;
  } else {
    const ex = MeshBuilder.CreateCylinder(name + 'ex', { height: 1.0 * size, diameter: 0.12 * size, tessellation: 10 }, scene);
    ex.position.set(cw / 2 - 0.15 * size, deckY + ch + 0.45 * size, cz - cd / 2 + 0.2 * size);
    ex.material = pbrM(scene, name + 'exm', new Color3(0.08, 0.08, 0.08), 0.4, 0.6);
    ex.parent = node;
    const ring = MeshBuilder.CreateTorus(name + 'ring', { diameter: 0.6 * size, thickness: 0.12 * size, tessellation: 20 }, scene);
    ring.rotation.z = Math.PI / 2;
    ring.position.set(cw / 2 + 0.07 * size, deckY + ch * 0.45, cz - 0.2 * size);
    ring.material = pbrM(scene, name + 'rm', new Color3(0.9, 0.25, 0.05), 0.5);
    ring.parent = node;
  }
  // Luces: babor roja, estribor verde y tope blanca.
  const lights: StandardMaterial[] = [];
  const light = (c: Color3, x: number, y: number, z: number) => {
    const l = MeshBuilder.CreateSphere(name + 'l', { diameter: 0.2 * size, segments: 8 }, scene);
    const m = new StandardMaterial(name + 'lm', scene);
    m.disableLighting = true;
    m.emissiveColor = c;
    l.material = m;
    l.position.set(x, y, z);
    l.parent = node;
    lights.push(m);
    return l;
  };
  light(new Color3(1, 0.15, 0.1), -(cw / 2 + 0.05 * size), deckY + ch + 0.05 * size, cz + cd / 2 - 0.1 * size);
  light(new Color3(0.15, 1, 0.3), cw / 2 + 0.05 * size, deckY + ch + 0.05 * size, cz + cd / 2 - 0.1 * size);
  light(new Color3(1, 0.97, 0.85), 0, deckY + mastH, mz);
  // Rendimiento: las piezas fijas se unen por material (unas 7 mallas en vez de ~19 por barca).
  // Las luces quedan sueltas: cada barca enciende las suyas y van al halo.
  const groups = new Map<unknown, Mesh[]>();
  for (const m of node.getChildMeshes(true) as Mesh[]) {
    if (m.material && lights.includes(m.material as StandardMaterial)) continue;
    const g = groups.get(m.material) ?? [];
    g.push(m);
    groups.set(m.material, g);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const nm = g[0].name;
    const merged = Mesh.MergeMeshes(g, true, true);
    if (merged) {
      merged.name = nm;
      merged.parent = node;
    }
  }
  return { node, lights, flagAnchor: new Vector3(0, deckY + mastH - 0.05, mz) };
}

const sharedM = new Map<string, PBRMaterial>();
/** Materiales iguales entre barcas (madera, blanco, cristal...): uno solo para todas. */
function pbrM(scene: Scene, name: string, c: Color3, rough: number, metal = 0): PBRMaterial {
  const key = `${scene.uid}:${c.toHexString()}:${rough}:${metal}`;
  const had = sharedM.get(key);
  if (had) return had;
  const m = new PBRMaterial(name, scene);
  sharedM.set(key, m);
  m.albedoColor = c;
  m.roughness = rough;
  m.metallic = metal;
  m.environmentIntensity = 0.9;
  return m;
}

function roundedBoxMesh(name: string, w: number, h: number, d: number, r: number, scene: Scene): Mesh {
  return roundedBox(name, { width: w, height: h, depth: d, radius: r, seg: 5 }, scene);
}

/** Franjas del casco según la altura: patente (bajo el agua), línea de flotación oscura y el color del casco. */
function hullBands(scene: Scene, name: string, hull: Color3, yMin: number, yMax: number, size: number): DynamicTexture {
  const H = 256;
  const tex = new DynamicTexture(name + 'bands', { width: 4, height: H }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const toHex = (c: Color3) => c.toGammaSpace().toHexString();
  const vOf = (y: number) => (y - yMin) / (yMax - yMin);
  const fill = (v0: number, v1: number, col: string) => {
    ctx.fillStyle = col;
    // El canvas va de arriba abajo; la textura (invertY) de abajo arriba.
    ctx.fillRect(0, Math.round((1 - v1) * H), 4, Math.ceil((v1 - v0) * H) + 1);
  };
  fill(0, 1, toHex(hull));
  fill(0, vOf(0.06), '#6e2a20');
  fill(vOf(0.06), vOf(0.15), '#1d2024');
  // Filete claro bajo la borda.
  fill(vOf(0.6 * size), vOf(0.66 * size), '#e9e4d8');
  tex.update();
  return tex;
}
