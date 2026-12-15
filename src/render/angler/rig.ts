import {
  Scene,
  Mesh,
  Vector3,
  Matrix,
  TransformNode,
  PBRMaterial,
  Skeleton,
  Bone,
  VertexData,
  VertexBuffer,
  RawTexture,
  Texture,
  Color3,
  BoundingInfo,
  InstancedMesh,
  type AbstractMesh,
  type Material,
} from '@babylonjs/core';
import { normalMapFor, type BumpKey } from './shapes';

/*
 * Rendimiento (iPhone): un pescador eran ~130 mallas (≈180 llamadas de dibujo con las sombras) y sus
 * piernas, brazos y caña se regeneraban cada fotograma con CreateTube (+ ComputeNormals).
 *
 * Aquí todas las piezas rígidas se funden en UNA malla por "clase" de superficie (tejido, ripstop,
 * piel/goma, corcho, liso) con piel por GPU de un solo hueso por vértice: cada hueso es uno de los
 * nodos que ya se animaban (cabeza, manos, pies, carrete...), así que el aspecto y la animación no
 * cambian. El color de cada pieza va en los colores de vértice y su rugosidad / metal / barniz / brillo
 * de fibra / emisión en un atlas diminuto leído con UV2: los materiales se comparten entre pescadores.
 * Los tubos (mangas, perneras, caña) son tramos de vértices que se reescriben en la CPU con normales
 * analíticas (sin ComputeNormals) y se suben con un único bufferSubData.
 */

// ------------------------------------------------------------------ atlas de superficie (UV2)

interface Surf {
  rough: number;
  metal: number;
  cc: number;
  sheen: number;
  emis: number;
}

const ATLAS_W = 128;

class SurfAtlas {
  private keys = new Map<string, number>();
  private n = 0;
  private dm = new Uint8Array(ATLAS_W * 4);
  private dc = new Uint8Array(ATLAS_W * 4);
  private ds = new Uint8Array(ATLAS_W * 4);
  private de = new Uint8Array(ATLAS_W * 4);
  readonly metal: RawTexture;
  readonly cc: RawTexture;
  readonly sheen: RawTexture;
  readonly emis: RawTexture;
  private dirty = false;

  constructor(scene: Scene) {
    const mk = (d: Uint8Array, name: string) => {
      const t = RawTexture.CreateRGBATexture(d, ATLAS_W, 1, scene, false, false, Texture.NEAREST_SAMPLINGMODE);
      t.name = name;
      t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
      t.gammaSpace = false;
      t.coordinatesIndex = 1;
      return t;
    };
    this.metal = mk(this.dm, 'anglerAtlasMR');
    this.cc = mk(this.dc, 'anglerAtlasCC');
    this.sheen = mk(this.ds, 'anglerAtlasSheen');
    this.emis = mk(this.de, 'anglerAtlasEmis');
  }

  /** Coordenada u (centro del texel) de estos parámetros. */
  u(s: Surf): number {
    const q = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
    const key = [s.rough, s.metal, s.cc, s.sheen, s.emis].map(q).join(',');
    let i = this.keys.get(key);
    if (i === undefined) {
      i = Math.min(ATLAS_W - 1, this.n++);
      this.keys.set(key, i);
      const o = i * 4;
      this.dm.set([255, q(s.rough), q(s.metal), 255], o);
      this.dc.set([q(s.cc), 255, 0, 255], o);
      this.ds.set([q(s.sheen), q(s.sheen), q(s.sheen), 255], o);
      this.de.set([q(s.emis), q(s.emis), q(s.emis), 255], o);
      this.dirty = true;
    }
    return (i + 0.5) / ATLAS_W;
  }

  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    this.metal.update(this.dm);
    this.cc.update(this.dc);
    this.sheen.update(this.ds);
    this.emis.update(this.de);
  }
}

const atlases = new WeakMap<Scene, SurfAtlas>();
function atlasFor(scene: Scene): SurfAtlas {
  let a = atlases.get(scene);
  if (!a) atlases.set(scene, (a = new SurfAtlas(scene)));
  return a;
}

// ------------------------------------------------------------------ clases de superficie

export type SurfClass = 'weave' | 'cloth' | 'rip' | 'hair' | 'pores' | 'cork' | 'smooth' | 'npcCloth' | 'npcPores';

interface ClassDef {
  bump: BumpKey | null;
  level: number;
  twoSided: boolean;
  sheen: boolean;
  cc: boolean;
  emissive: boolean;
}

/*
 * Cada pieza va a una clase con su MISMO modo de caras (una / dos): muchas piezas (cajas redondeadas,
 * lofts) tienen el orden de vértices al revés que sus normales y con material de una cara lo que se ve
 * es su pared del fondo; cambiarles el modo cambiaría su aspecto.
 */
const CLASSES: Record<SurfClass, ClassDef> = {
  // Dos caras: chaqueta y gorra (sarga), chaleco (ripstop), pelo y barba (poros).
  weave: { bump: 'weave', level: 0.5, twoSided: true, sheen: true, cc: false, emissive: false },
  rip: { bump: 'ripstop', level: 0.7, twoSided: true, sheen: true, cc: false, emissive: false },
  hair: { bump: 'pores', level: 0.8, twoSided: true, sheen: true, cc: false, emissive: false },
  // Una cara: pantalón y correas/solapas oscuras, piel/botas/plásticos, corcho y EVA, y todo lo liso.
  cloth: { bump: 'weave', level: 0.55, twoSided: false, sheen: true, cc: false, emissive: false },
  pores: { bump: 'pores', level: 0.28, twoSided: false, sheen: true, cc: true, emissive: false },
  cork: { bump: 'cork', level: 0.9, twoSided: false, sheen: false, cc: false, emissive: false },
  smooth: { bump: null, level: 1, twoSided: false, sheen: true, cc: true, emissive: true },
  // Vecinos (se ven a 10 m o más): una clase por modo de caras.
  npcCloth: { bump: 'weave', level: 0.55, twoSided: true, sheen: true, cc: false, emissive: false },
  npcPores: { bump: 'pores', level: 0.35, twoSided: false, sheen: true, cc: true, emissive: false },
};

/** Datos de la pieza que deja `mat()` en `material.metadata`. */
export interface MatMeta {
  bumpKey?: BumpKey;
  uv?: number;
  level?: number;
  /** Emite luz (lente de la linterna): se modula desde fuera con el color emisivo de la clase. */
  emis?: number;
}

function classify(m: PBRMaterial, npc: boolean): SurfClass {
  const b = ((m.metadata ?? {}) as MatMeta).bumpKey;
  const two = !m.backFaceCulling;
  if (!b) return 'smooth';
  if (npc) return two ? 'npcCloth' : 'npcPores';
  if (two) return b === 'ripstop' ? 'rip' : b === 'pores' ? 'hair' : 'weave';
  return b === 'weave' || b === 'ripstop' ? 'cloth' : b === 'cork' ? 'cork' : 'pores';
}

/** Se puede fundir: PBR opaco sin texturas propias (el relieve lo pone la clase). */
function mergeable(m: Material | null): m is PBRMaterial {
  if (!(m instanceof PBRMaterial)) return false;
  if (m.alpha < 1 || m.albedoTexture || m.opacityTexture || m.emissiveTexture) return false;
  if (m.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHATEST || m.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHABLEND) return false;
  // Dos caras sin relieve: no hay clase lisa de dos caras (no se da en el pescador).
  if (!m.backFaceCulling && !(m.metadata as MatMeta | null)?.bumpKey) return false;
  return true;
}

/** Material de una clase. Compartido por todos los pescadores de la escena (salvo `own`). */
const classMats = new WeakMap<Scene, Map<SurfClass, PBRMaterial>>();
export function classMaterial(scene: Scene, cls: SurfClass, own = false): PBRMaterial {
  let map = classMats.get(scene);
  if (!map) classMats.set(scene, (map = new Map()));
  const hit = own ? undefined : map.get(cls);
  if (hit) return hit;
  const d = CLASSES[cls];
  const a = atlasFor(scene);
  const m = new PBRMaterial('angler-' + cls + (own ? '-own' : ''), scene);
  m.albedoColor = Color3.White();
  m.metallic = 1;
  m.roughness = 1;
  m.metallicTexture = a.metal;
  m.useRoughnessFromMetallicTextureAlpha = false;
  m.useRoughnessFromMetallicTextureGreen = true;
  m.useMetallnessFromMetallicTextureBlue = true;
  m.useAmbientOcclusionFromMetallicTextureRed = false;
  m.environmentIntensity = 0.85;
  if (d.twoSided) {
    m.backFaceCulling = false;
    m.twoSidedLighting = true;
  }
  if (d.sheen) {
    m.sheen.isEnabled = true;
    m.sheen.intensity = 1;
    m.sheen.color = Color3.White();
    m.sheen.roughness = 0.6;
    m.sheen.texture = a.sheen;
    m.sheen.useRoughnessFromMainTexture = true;
  }
  if (d.cc) {
    m.clearCoat.isEnabled = true;
    m.clearCoat.intensity = 1;
    m.clearCoat.roughness = 0.08;
    m.clearCoat.texture = a.cc;
    m.clearCoat.useRoughnessFromMainTexture = false;
  }
  if (d.emissive) {
    m.emissiveTexture = a.emis;
    m.emissiveColor = Color3.Black();
  }
  if (d.bump) {
    const b = normalMapFor(scene, d.bump, 'angler-' + cls);
    b.level = d.level;
    m.bumpTexture = b;
  }
  if (!own) map.set(cls, m);
  return m;
}

// ------------------------------------------------------------------ tubos actualizables sin ComputeNormals

/**
 * Tubo de radio variable a lo largo de un camino con un número fijo de puntos. Escribe posiciones y
 * normales (la dirección radial) en sus vistas sobre el búfer de la malla fundida; sin asignaciones.
 */
export class TubeGeom {
  readonly ring: number;
  readonly count: number;
  readonly indices: number[] = [];
  readonly uvs: number[] = [];
  pos: Float32Array;
  nrm: Float32Array;
  private radii: Float32Array;
  private cs: Float32Array;
  private sn: Float32Array;

  constructor(readonly n: number, readonly tess: number, radius: (i: number) => number) {
    this.ring = tess + 1;
    this.count = n * this.ring;
    this.pos = new Float32Array(this.count * 3);
    this.nrm = new Float32Array(this.count * 3);
    this.radii = new Float32Array(n);
    for (let i = 0; i < n; i++) this.radii[i] = radius(i);
    this.cs = new Float32Array(this.ring);
    this.sn = new Float32Array(this.ring);
    for (let j = 0; j < this.ring; j++) {
      const a = (j / tess) * Math.PI * 2;
      this.cs[j] = Math.cos(a);
      this.sn[j] = Math.sin(a);
    }
    const R = this.ring;
    for (let i = 0; i < n; i++) for (let j = 0; j < R; j++) this.uvs.push(j / tess, i / (n - 1));
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < tess; j++) {
        const a = i * R + j;
        const b = a + 1;
        const c = a + R;
        const d = c + 1;
        this.indices.push(a, c, b, b, c, d);
      }
    }
  }

  /** Pasa a escribir directamente en `pos`/`nrm` a partir del vértice `off`. */
  bind(pos: Float32Array, nrm: Float32Array, off: number) {
    const p = pos.subarray(off * 3, (off + this.count) * 3);
    const q = nrm.subarray(off * 3, (off + this.count) * 3);
    p.set(this.pos);
    q.set(this.nrm);
    this.pos = p;
    this.nrm = q;
  }

  write(path: Vector3[]) {
    const n = this.n;
    const R = this.ring;
    const P = this.pos;
    const N = this.nrm;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = 0; i < n; i++) {
      const a = path[i > 0 ? i - 1 : 0];
      const b = path[i < n - 1 ? i + 1 : n - 1];
      let tx = b.x - a.x;
      let ty = b.y - a.y;
      let tz = b.z - a.z;
      const tl = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
      tx /= tl;
      ty /= tl;
      tz /= tl;
      // Marco transportado: la normal anterior proyectada sobre el plano de la sección.
      if (i === 0) {
        if (Math.abs(ty) < 0.9) {
          nx = 0;
          ny = 1;
          nz = 0;
        } else {
          nx = 1;
          ny = 0;
          nz = 0;
        }
      }
      let k = nx * tx + ny * ty + nz * tz;
      nx -= tx * k;
      ny -= ty * k;
      nz -= tz * k;
      let nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (nl < 1e-6) {
        nx = Math.abs(tx) < 0.9 ? 1 : 0;
        ny = Math.abs(tx) < 0.9 ? 0 : 1;
        nz = 0;
        k = nx * tx + ny * ty;
        nx -= tx * k;
        ny -= ty * k;
        nz -= tz * k;
        nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      }
      nx /= nl;
      ny /= nl;
      nz /= nl;
      // B = T × N: el anillo gira en el mismo sentido que CreateTube, así el orden de los índices deja
      // las caras delanteras hacia fuera, con sus normales (convenio de Babylon).
      const bx = ty * nz - tz * ny;
      const by = tz * nx - tx * nz;
      const bz = tx * ny - ty * nx;
      const r = this.radii[i];
      const p = path[i];
      let o = i * R * 3;
      for (let j = 0; j < R; j++, o += 3) {
        const c = this.cs[j];
        const s = this.sn[j];
        const dx = c * nx + s * bx;
        const dy = c * ny + s * by;
        const dz = c * nz + s * bz;
        N[o] = dx;
        N[o + 1] = dy;
        N[o + 2] = dz;
        P[o] = p.x + dx * r;
        P[o + 1] = p.y + dy * r;
        P[o + 2] = p.z + dz * r;
      }
    }
  }
}

// ------------------------------------------------------------------ fusión de piezas

interface Range {
  cls: SurfClass;
  start: number;
  count: number;
}

interface ClassBuf {
  pos: number[];
  nrm: number[];
  uv: number[];
  uv2: number[];
  col: number[];
  idx: number[];
  bone: number[];
  tubes: { tube: TubeGeom; off: number }[];
}

interface ClassOut {
  mesh: Mesh;
  pos: Float32Array;
  nrm: Float32Array;
  col: Float32Array;
  dynVerts: number;
  /** Vistas del tramo dinámico (creadas una vez: subir sin asignaciones). */
  dynPos: Float32Array | null;
  dynNrm: Float32Array | null;
}

/** Matriz del nodo en el mundo, recalculada desde la raíz (en la construcción no hay caché fiable). */
function freshWorld(node: TransformNode): Matrix {
  const chain: TransformNode[] = [];
  for (let n: TransformNode | null = node; n; n = n.parent as TransformNode | null) chain.unshift(n);
  for (const n of chain) n.computeWorldMatrix(true);
  return node.getWorldMatrix();
}

const ZERO = Matrix.FromValues(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1);

export interface MergeOpts {
  /** Vecino: menos clases de superficie. */
  npc?: boolean;
  /** Con huesos (piezas que se mueven por separado). Sin ellos, todo es rígido respecto a `root`. */
  skinned?: boolean;
  /** Material propio para la clase lisa (p. ej. la jibionera, con su emisión). */
  ownSmooth?: boolean;
  /** Caja de la malla en coordenadas de `root` (con huesos, las posiciones de reposo no sirven). */
  bounds?: [Vector3, Vector3];
}

/**
 * Funde las piezas de un modelo (en coordenadas de `root`) en una malla por clase de superficie.
 * Las piezas cuyo material no se puede fundir (transparentes, con textura) se quedan como están.
 */
export class PartMerger {
  private bufs = new Map<SurfClass, ClassBuf>();
  private boneNodes: (TransformNode | null)[] = [null];
  private boneIndex = new Map<TransformNode, number>();
  /** Piezas por material de origen (para recolorear: setLook, setColors). */
  private ranges = new Map<PBRMaterial, Range[]>();
  private out = new Map<SurfClass, ClassOut>();
  private skeleton: Skeleton | null = null;
  private bones: Bone[] = [];
  /** Nodos a recalcular (huesos y sus antepasados), de padres a hijos. */
  private order: TransformNode[] = [];
  private invRoot = new Matrix();
  readonly meshes: Mesh[] = [];
  readonly kept: AbstractMesh[] = [];
  private usedMats = new Set<Material>();
  /** Piezas ya fundidas: se eliminan al final (sus hijos pueden ser piezas aún por fundir). */
  private gone: AbstractMesh[] = [];

  constructor(private scene: Scene, private name: string, private root: TransformNode, private o: MergeOpts = {}) {}

  /** Registra un nodo animado como hueso. */
  bone(node: TransformNode): number {
    let i = this.boneIndex.get(node);
    if (i === undefined) {
      i = this.boneNodes.length;
      this.boneNodes.push(node);
      this.boneIndex.set(node, i);
    }
    return i;
  }

  private buf(cls: SurfClass): ClassBuf {
    let b = this.bufs.get(cls);
    if (!b) this.bufs.set(cls, (b = { pos: [], nrm: [], uv: [], uv2: [], col: [], idx: [], bone: [], tubes: [] }));
    return b;
  }

  private surfU(m: PBRMaterial): number {
    const meta = (m.metadata ?? {}) as MatMeta;
    return atlasFor(this.scene).u({
      rough: m.roughness ?? 0.75,
      metal: m.metallic ?? 0,
      cc: m.clearCoat.isEnabled ? m.clearCoat.intensity : 0,
      sheen: m.sheen.isEnabled ? m.sheen.intensity : 0,
      emis: meta.emis ?? 0,
    });
  }

  private record(m: PBRMaterial, r: Range) {
    let l = this.ranges.get(m);
    if (!l) this.ranges.set(m, (l = []));
    l.push(r);
  }

  /** Tubo que se reescribe cada fotograma (en coordenadas del nodo `node`). */
  addTube(tube: TubeGeom, m: PBRMaterial, node: TransformNode | null) {
    const bi = node ? this.bone(node) : 0;
    const cls = classify(m, !!this.o.npc);
    const b = this.buf(cls);
    // Los tubos van al principio del búfer (un único tramo dinámico que subir).
    if (b.pos.length / 3 !== b.tubes.reduce((s, t) => s + t.tube.count, 0)) throw new Error('addTube: añade los tubos antes que las piezas');
    const off = b.pos.length / 3;
    const u2 = this.surfU(m);
    const uvs = ((m.metadata ?? {}) as MatMeta).uv ?? 1;
    const c = m.albedoColor;
    for (let v = 0; v < tube.count; v++) {
      b.pos.push(tube.pos[v * 3], tube.pos[v * 3 + 1], tube.pos[v * 3 + 2]);
      b.nrm.push(tube.nrm[v * 3], tube.nrm[v * 3 + 1], tube.nrm[v * 3 + 2]);
      b.uv.push(tube.uvs[v * 2] * uvs, tube.uvs[v * 2 + 1] * uvs);
      b.uv2.push(u2, 0.5);
      b.col.push(c.r, c.g, c.b, 1);
      b.bone.push(bi);
    }
    for (const i of tube.indices) b.idx.push(off + i);
    b.tubes.push({ tube, off });
    this.record(m, { cls, start: off, count: tube.count });
    this.usedMats.add(m);
  }

  /** Funde la pieza en el hueso `node` (null = raíz). Si no se puede fundir, la cuelga de ese nodo. */
  add(mesh: AbstractMesh, node: TransformNode | null) {
    const m = mesh.material;
    if (!mergeable(m)) {
      if (mesh.parent !== (node ?? this.root)) mesh.setParent(node ?? this.root);
      this.kept.push(mesh);
      return;
    }
    const src = mesh instanceof InstancedMesh ? mesh.sourceMesh : (mesh as Mesh);
    const P = src.getVerticesData(VertexBuffer.PositionKind);
    const idx = src.getIndices();
    if (!P || !idx) return;
    let Nn = src.getVerticesData(VertexBuffer.NormalKind);
    if (!Nn) {
      const t: number[] = [];
      VertexData.ComputeNormals(P, idx, t);
      Nn = t;
    }
    const UV = src.getVerticesData(VertexBuffer.UVKind);
    const C = src.isVerticesDataPresent(VertexBuffer.ColorKind) ? src.getVerticesData(VertexBuffer.ColorKind) : null;
    const bi = node ? this.bone(node) : 0;
    // Pieza → espacio del hueso (o de la raíz).
    const W = freshWorld(mesh as unknown as TransformNode).clone();
    const B = freshWorld(node ?? this.root);
    const rel = W.multiply(Matrix.Invert(B));
    const nm = Matrix.Invert(rel).transpose();
    const flip = rel.determinant() < 0;
    const cls = classify(m, !!this.o.npc);
    const b = this.buf(cls);
    const off = b.pos.length / 3;
    const u2 = this.surfU(m);
    const uvs = ((m.metadata ?? {}) as MatMeta).uv ?? 1;
    const c = m.albedoColor;
    const nv = P.length / 3;
    const tp = new Vector3();
    const tn = new Vector3();
    for (let v = 0; v < nv; v++) {
      Vector3.TransformCoordinatesFromFloatsToRef(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], rel, tp);
      Vector3.TransformNormalFromFloatsToRef(Nn[v * 3], Nn[v * 3 + 1], Nn[v * 3 + 2], nm, tn);
      tn.normalize();
      b.pos.push(tp.x, tp.y, tp.z);
      b.nrm.push(tn.x, tn.y, tn.z);
      b.uv.push(UV ? UV[v * 2] * uvs : 0, UV ? UV[v * 2 + 1] * uvs : 0);
      b.uv2.push(u2, 0.5);
      const k = C ? v * 4 : -1;
      b.col.push(c.r * (C ? C[k] : 1), c.g * (C ? C[k + 1] : 1), c.b * (C ? C[k + 2] : 1), 1);
      b.bone.push(bi);
    }
    for (let i = 0; i < idx.length; i += 3) {
      if (flip) b.idx.push(off + idx[i], off + idx[i + 2], off + idx[i + 1]);
      else b.idx.push(off + idx[i], off + idx[i + 1], off + idx[i + 2]);
    }
    this.record(m, { cls, start: off, count: nv });
    this.usedMats.add(m);
    this.gone.push(mesh);
  }

  /** Quita una pieza sin fundirla (p. ej. la malla base invisible de unas instancias). */
  drop(mesh: AbstractMesh) {
    this.gone.push(mesh);
  }

  /** Crea las mallas fundidas (y el esqueleto) y libera los materiales que ya no usa nadie. */
  build(): Mesh[] {
    const s = this.scene;
    const skinned = !!this.o.skinned && this.boneNodes.length > 1;
    if (skinned) {
      this.skeleton = new Skeleton(this.name + '-sk', this.name + '-sk', s);
      this.bones = this.boneNodes.map((n, i) => new Bone((n?.name ?? 'root') + '-b' + i, this.skeleton!, null, Matrix.Identity()));
      const seen = new Set<TransformNode>();
      const add = (n: TransformNode) => {
        if (seen.has(n) || n === this.root) return;
        if (n.parent && n.parent !== this.root) add(n.parent as TransformNode);
        seen.add(n);
        this.order.push(n);
      };
      for (const n of this.boneNodes) if (n) add(n);
    }
    for (const [cls, b] of this.bufs) {
      const own = cls === 'smooth' && !!this.o.ownSmooth;
      const mesh = new Mesh(this.name + '-' + cls, s);
      mesh.parent = this.root;
      const dyn = b.tubes.length > 0;
      const pos = new Float32Array(b.pos);
      const nrm = new Float32Array(b.nrm);
      const col = new Float32Array(b.col);
      mesh.setVerticesData(VertexBuffer.PositionKind, pos, dyn);
      mesh.setVerticesData(VertexBuffer.NormalKind, nrm, dyn);
      mesh.setVerticesData(VertexBuffer.UVKind, b.uv, false);
      mesh.setVerticesData(VertexBuffer.UV2Kind, b.uv2, false);
      mesh.setVerticesData(VertexBuffer.ColorKind, col, false);
      if (skinned) {
        const mi = new Float32Array(b.bone.length * 4);
        const mw = new Float32Array(b.bone.length * 4);
        b.bone.forEach((bi, v) => {
          mi[v * 4] = bi;
          mw[v * 4] = 1;
        });
        mesh.setVerticesData(VertexBuffer.MatricesIndicesKind, mi, false);
        mesh.setVerticesData(VertexBuffer.MatricesWeightsKind, mw, false);
        mesh.skeleton = this.skeleton;
        mesh.numBoneInfluencers = 1;
      }
      mesh.setIndices(b.idx);
      mesh.material = classMaterial(s, cls, own);
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      if (this.o.bounds) mesh.setBoundingInfo(new BoundingInfo(this.o.bounds[0], this.o.bounds[1]));
      for (const t of b.tubes) t.tube.bind(pos, nrm, t.off);
      const dynVerts = b.tubes.reduce((a, t) => a + t.tube.count, 0);
      this.out.set(cls, { mesh, pos, nrm, col, dynVerts, dynPos: dynVerts ? pos.subarray(0, dynVerts * 3) : null, dynNrm: dynVerts ? nrm.subarray(0, dynVerts * 3) : null });
      this.meshes.push(mesh);
    }
    this.bufs.clear();
    atlasFor(s).flush();
    for (const m of this.gone) if (!m.isDisposed()) m.parent = null;
    for (const m of this.gone) if (!m.isDisposed()) m.dispose(true, false);
    this.gone = [];
    // Materiales de pieza que ya no dibuja nadie (y su copia del mapa de relieve). El efecto no: lo
    // comparten otros materiales con los mismos defines.
    for (const m of this.usedMats) if (!m.getBindedMeshes().length) m.dispose(false, true);
    this.usedMats.clear();
    if (skinned) this.updateBones();
    return this.meshes;
  }

  /** Malla de una clase (si la hay). */
  meshOf(cls: SurfClass): Mesh | undefined {
    return this.out.get(cls)?.mesh;
  }

  /** Copia la pose de los nodos a los huesos (los nodos ocultos colapsan sus piezas). */
  updateBones() {
    if (!this.skeleton) return;
    this.root.computeWorldMatrix(true).invertToRef(this.invRoot);
    for (const n of this.order) n.computeWorldMatrix(true);
    for (let i = 1; i < this.bones.length; i++) {
      const n = this.boneNodes[i]!;
      const bone = this.bones[i];
      const L = bone.getLocalMatrix();
      if (n.isEnabled()) n.getWorldMatrix().multiplyToRef(this.invRoot, L);
      else L.copyFrom(ZERO);
      bone.markAsDirty();
    }
  }

  /** Sube los tubos reescritos (un tramo contiguo por clase). */
  flushTubes() {
    const eng = this.scene.getEngine();
    for (const o of this.out.values()) {
      if (!o.dynPos || !o.dynNrm) continue;
      const pb = o.mesh.getVertexBuffer(VertexBuffer.PositionKind)?.getBuffer();
      const nb = o.mesh.getVertexBuffer(VertexBuffer.NormalKind)?.getBuffer();
      if (pb) eng.updateDynamicVertexBuffer(pb, o.dynPos, 0);
      if (nb) eng.updateDynamicVertexBuffer(nb, o.dynNrm, 0);
    }
  }

  /** Cambia el color de todas las piezas que tenían este material. */
  recolor(m: PBRMaterial, c: Color3) {
    const touched = new Set<ClassOut>();
    for (const r of this.ranges.get(m) ?? []) {
      const o = this.out.get(r.cls);
      if (!o) continue;
      for (let v = r.start; v < r.start + r.count; v++) {
        o.col[v * 4] = c.r;
        o.col[v * 4 + 1] = c.g;
        o.col[v * 4 + 2] = c.b;
      }
      touched.add(o);
    }
    for (const o of touched) o.mesh.setVerticesData(VertexBuffer.ColorKind, o.col, false);
  }

  setEnabled(v: boolean) {
    for (const m of this.meshes) m.setEnabled(v);
  }
}
