import { Scene, Mesh, VertexData, Vector3, Color3, PBRMaterial, Matrix, type AbstractMesh, type InstancedMesh } from '@babylonjs/core';

/**
 * Utilidades comunes de aspecto: formas sin aristas duras y materiales PBR.
 * (Compartido entre el escenario, el pescador y el barco.)
 */

export function hex(c: string | Color3): Color3 {
  return typeof c === 'string' ? Color3.FromHexString(c).toLinearSpace() : c;
}

/** Material PBR sencillo: color, rugosidad y metalicidad. */
export function pbr(scene: Scene, name: string, color: string | Color3, rough = 0.7, metal = 0): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = hex(color);
  m.roughness = rough;
  m.metallic = metal;
  m.environmentIntensity = 0.9;
  return m;
}

/**
 * Caja con aristas redondeadas (radio r) y normales suaves: para cajas, cabinas, bordillos, cuerpos...
 * seg = subdivisiones por cara (más = curva más suave).
 */
export function roundedBox(name: string, o: { width: number; height: number; depth: number; radius: number; seg?: number }, scene: Scene): Mesh {
  const seg = o.seg ?? 6;
  const h = new Vector3(o.width / 2, o.height / 2, o.depth / 2);
  const r = Math.min(o.radius, h.x, h.y, h.z);
  const inner = new Vector3(h.x - r, h.y - r, h.z - r);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  // Seis caras de un cubo subdividido; cada punto se "infla" hacia la caja redondeada.
  const faces: [Vector3, Vector3, Vector3][] = [
    [new Vector3(1, 0, 0), new Vector3(0, 0, -1), new Vector3(0, 1, 0)],
    [new Vector3(-1, 0, 0), new Vector3(0, 0, 1), new Vector3(0, 1, 0)],
    [new Vector3(0, 1, 0), new Vector3(1, 0, 0), new Vector3(0, 0, -1)],
    [new Vector3(0, -1, 0), new Vector3(1, 0, 0), new Vector3(0, 0, 1)],
    [new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0)],
    [new Vector3(0, 0, -1), new Vector3(-1, 0, 0), new Vector3(0, 1, 0)],
  ];
  // Reparto no uniforme: más puntos cerca de los bordes (donde se curva).
  const t = (i: number) => {
    const k = i / seg;
    return Math.sign(k - 0.5) * Math.pow(Math.abs(2 * k - 1), 0.6);
  };
  for (const [n, u, v] of faces) {
    const base = positions.length / 3;
    for (let j = 0; j <= seg; j++) {
      for (let i = 0; i <= seg; i++) {
        const q = new Vector3(
          n.x * h.x + u.x * t(i) * h.x + v.x * t(j) * h.x,
          n.y * h.y + u.y * t(i) * h.y + v.y * t(j) * h.y,
          n.z * h.z + u.z * t(i) * h.z + v.z * t(j) * h.z,
        );
        const c = new Vector3(Math.max(-inner.x, Math.min(inner.x, q.x)), Math.max(-inner.y, Math.min(inner.y, q.y)), Math.max(-inner.z, Math.min(inner.z, q.z)));
        let d = q.subtract(c);
        if (d.lengthSquared() < 1e-12) d = n.clone();
        d.normalize();
        const p = c.add(d.scale(r));
        positions.push(p.x, p.y, p.z);
        normals.push(d.x, d.y, d.z);
        uvs.push(i / seg, j / seg);
      }
    }
    for (let j = 0; j < seg; j++) {
      for (let i = 0; i < seg; i++) {
        const a = base + j * (seg + 1) + i;
        indices.push(a, a + 1, a + seg + 1, a + 1, a + seg + 2, a + seg + 1);
      }
    }
  }
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(mesh);
  return mesh;
}

/** Registro global de lo que proyecta sombra (el escenario lo conecta a su generador de sombras). */
type ShadowSink = (m: AbstractMesh) => void;
let shadowSink: ShadowSink | null = null;
const pending: AbstractMesh[] = [];
export function setShadowSink(fn: ShadowSink) {
  shadowSink = fn;
  for (const m of pending.splice(0)) fn(m);
}
/** Que este mesh (y sus hijos) proyecte sombra. Se puede llamar antes de que exista el generador. */
export function castShadow(m: AbstractMesh) {
  if (shadowSink) shadowSink(m);
  else pending.push(m);
}

/**
 * Rendimiento: convierte las copias (InstancedMesh) estáticas de una malla base en "thin instances".
 * Se dibujan igual, pero sin coste de CPU por copia en cada fotograma. Se agrupan por padre y por
 * celdas de `cell` metros para que la cámara siga descartando los grupos que no ve.
 */
export function bakeInstances(base: Mesh, cell = 40): Mesh[] {
  const insts = base.instances.slice() as InstancedMesh[];
  if (!insts.length) return [];
  const groups = new Map<string, { parent: InstancedMesh['parent']; mats: Matrix[] }>();
  for (const i of insts) {
    const w = i.computeWorldMatrix(true);
    const p = w.getTranslation();
    const k = `${i.parent?.uniqueId ?? -1}:${Math.floor(p.x / cell)}:${Math.floor(p.z / cell)}`;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { parent: i.parent, mats: [] }));
    const inv = i.parent ? i.parent.computeWorldMatrix(true).clone().invert() : Matrix.Identity();
    g.mats.push(w.multiply(inv));
  }
  for (const i of insts) i.dispose();
  // Primero los clones (mismo material) y luego los búferes, para no clonar copias.
  const list = [...groups.values()];
  // (Cada grupo con su propia geometría: el búfer de matrices de las thin instances va en ella.)
  const hosts: Mesh[] = list.map((_, j) => {
    if (!j) return base;
    const c = base.clone(base.name + 'T' + j, null, true)!;
    c.makeGeometryUnique();
    return c;
  });
  for (const [j, g] of list.entries()) {
    const host = hosts[j];
    host.parent = g.parent;
    host.position.setAll(0);
    host.rotationQuaternion = null;
    host.rotation.setAll(0);
    host.scaling.setAll(1);
    host.setPivotMatrix(Matrix.Identity(), false);
    const buf = new Float32Array(g.mats.length * 16);
    g.mats.forEach((m, j) => m.copyToArray(buf, j * 16));
    host.thinInstanceSetBuffer('matrix', buf, 16, true);
    host.isVisible = true;
    host.thinInstanceRefreshBoundingInfo(false);
  }
  return hosts;
}
