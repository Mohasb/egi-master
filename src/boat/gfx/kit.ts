import { Scene, Mesh, VertexData, VertexBuffer, Matrix, Vector3, Color3, StandardMaterial, MeshBuilder } from '@babylonjs/core';

/**
 * Taller de mallas: junta muchas piezas en UNA malla con el color en los vértices (1 dibujado).
 * Las piezas se crean con MeshBuilder (o a mano), se colocan, se pintan y se tiran.
 */
export type Paint = Color3 | ((x: number, y: number, z: number, nx: number, ny: number, nz: number) => Color3);

export const col = (hex: string) => Color3.FromHexString(hex);

export class Kit {
  pos: number[] = [];
  nrm: number[] = [];
  cols: number[] = [];
  idx: number[] = [];
  private v = new Vector3();
  private n = new Vector3();

  /** Añade una malla (con su posición/giro/escala) pintada con `paint` y la destruye. `tf` la mueve además. */
  add(m: Mesh, paint: Paint, tf?: Matrix): this {
    const w = m.computeWorldMatrix(true).clone();
    if (tf) w.multiplyToRef(tf, w);
    const nm = w.clone();
    nm.invert();
    nm.transposeToRef(nm);
    const p = m.getVerticesData(VertexBuffer.PositionKind)!;
    let nn = m.getVerticesData(VertexBuffer.NormalKind);
    const ii = m.getIndices()!;
    if (!nn) {
      const tmp: number[] = [];
      VertexData.ComputeNormals(p, ii, tmp);
      nn = tmp;
    }
    const base = this.pos.length / 3;
    for (let i = 0; i < p.length; i += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(p[i], p[i + 1], p[i + 2], w, this.v);
      Vector3.TransformNormalFromFloatsToRef(nn[i], nn[i + 1], nn[i + 2], nm, this.n);
      this.n.normalize();
      this.pos.push(this.v.x, this.v.y, this.v.z);
      this.nrm.push(this.n.x, this.n.y, this.n.z);
      const c = typeof paint === 'function' ? paint(this.v.x, this.v.y, this.v.z, this.n.x, this.n.y, this.n.z) : paint;
      this.cols.push(c.r, c.g, c.b, 1);
    }
    // Si la transformación invierte el espacio (escala negativa), se da la vuelta a los triángulos.
    const flip = w.determinant() < 0;
    for (let i = 0; i < ii.length; i += 3) {
      if (flip) this.idx.push(base + ii[i], base + ii[i + 2], base + ii[i + 1]);
      else this.idx.push(base + ii[i], base + ii[i + 1], base + ii[i + 2]);
    }
    m.dispose();
    return this;
  }

  /** Añade datos crudos (posiciones, normales, colores rgba, índices). */
  raw(p: number[], n: number[], c: number[], ii: number[]): this {
    const base = this.pos.length / 3;
    this.pos.push(...p);
    this.nrm.push(...n);
    this.cols.push(...c);
    for (const i of ii) this.idx.push(base + i);
    return this;
  }

  /** Copia otro taller entero (con una transformación opcional). */
  merge(k: Kit, tf?: Matrix): this {
    const base = this.pos.length / 3;
    if (!tf) {
      this.pos.push(...k.pos);
      this.nrm.push(...k.nrm);
    } else {
      const nm = tf.clone();
      nm.invert();
      nm.transposeToRef(nm);
      for (let i = 0; i < k.pos.length; i += 3) {
        Vector3.TransformCoordinatesFromFloatsToRef(k.pos[i], k.pos[i + 1], k.pos[i + 2], tf, this.v);
        Vector3.TransformNormalFromFloatsToRef(k.nrm[i], k.nrm[i + 1], k.nrm[i + 2], nm, this.n);
        this.n.normalize();
        this.pos.push(this.v.x, this.v.y, this.v.z);
        this.nrm.push(this.n.x, this.n.y, this.n.z);
      }
    }
    this.cols.push(...k.cols);
    for (const i of k.idx) this.idx.push(base + i);
    return this;
  }

  /** Pinta todo el taller de un color. */
  recolor(c: Color3): this {
    for (let i = 0; i < this.cols.length; i += 4) {
      this.cols[i] = c.r;
      this.cols[i + 1] = c.g;
      this.cols[i + 2] = c.b;
    }
    return this;
  }

  get empty() {
    return this.idx.length === 0;
  }

  build(name: string, scene: Scene, mat?: StandardMaterial): Mesh {
    const m = new Mesh(name, scene);
    const vd = new VertexData();
    vd.positions = this.pos;
    vd.normals = this.nrm;
    vd.colors = this.cols;
    vd.indices = this.idx;
    vd.applyToMesh(m);
    m.useVertexColors = true;
    m.hasVertexAlpha = false;
    m.isPickable = false;
    if (mat) m.material = mat;
    return m;
  }
}

/** Material de color en vértices: suave, poco brillo (aspecto "pintado a mano"). */
export function vcMat(scene: Scene, name: string, spec = 0.12, power = 24): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.White();
  m.specularColor = new Color3(spec, spec, spec);
  m.specularPower = power;
  return m;
}

/**
 * Superficie a partir de una rejilla de puntos (filas × columnas) con normales dadas o calculadas.
 * `colorAt(i, j)` pinta cada punto. Si `flip`, se invierte el orden de los triángulos.
 */
export function gridData(
  P: Vector3[][],
  colorAt: (i: number, j: number) => Color3,
  N?: Vector3[][],
  flip = false,
): { p: number[]; n: number[]; c: number[]; ii: number[] } {
  const p: number[] = [];
  const c: number[] = [];
  const ii: number[] = [];
  const rows = P.length;
  const cols = P[0].length;
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      const v = P[i][j];
      p.push(v.x, v.y, v.z);
      const k = colorAt(i, j);
      c.push(k.r, k.g, k.b, 1);
    }
  for (let i = 0; i < rows - 1; i++)
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = a + cols;
      if (flip) ii.push(a, a + 1, b, a + 1, b + 1, b);
      else ii.push(a, b, a + 1, a + 1, b, b + 1);
    }
  let n: number[] = [];
  if (N) for (const row of N) for (const v of row) n.push(v.x, v.y, v.z);
  else {
    n = [];
    VertexData.ComputeNormals(p, ii, n);
  }
  return { p, n, c, ii };
}

/** Atajos de piezas redondeadas (todas con normales suaves). */
export const shapes = {
  ball(scene: Scene, d: number, seg = 10) {
    return MeshBuilder.CreateSphere('k', { diameter: d, segments: seg }, scene);
  },
  ellipsoid(scene: Scene, x: number, y: number, z: number, seg = 10) {
    return MeshBuilder.CreateSphere('k', { diameterX: x, diameterY: y, diameterZ: z, segments: seg }, scene);
  },
  cyl(scene: Scene, h: number, dTop: number, dBot: number, tess = 12) {
    return MeshBuilder.CreateCylinder('k', { height: h, diameterTop: dTop, diameterBottom: dBot, tessellation: tess }, scene);
  },
  capsule(scene: Scene, r: number, h: number, tess = 10) {
    return MeshBuilder.CreateCapsule('k', { radius: r, height: h, tessellation: tess, subdivisions: 2, capSubdivisions: 4 }, scene);
  },
  torus(scene: Scene, d: number, t: number, tess = 16) {
    return MeshBuilder.CreateTorus('k', { diameter: d, thickness: t, tessellation: tess }, scene);
  },
  tube(scene: Scene, path: Vector3[], r: number, tess = 8, radiusFn?: (i: number, d: number) => number) {
    return MeshBuilder.CreateTube('k', { path, radius: r, tessellation: tess, radiusFunction: radiusFn, cap: Mesh.CAP_ALL }, scene);
  },
};

/** Coloca una pieza (posición, giro en radianes, escala) y la devuelve. */
export function at<T extends Mesh>(m: T, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s?: number | [number, number, number]): T {
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  if (s !== undefined) {
    if (typeof s === 'number') m.scaling.setAll(s);
    else m.scaling.set(s[0], s[1], s[2]);
  }
  return m;
}

/** Mezcla dos colores. */
export const mix = (a: Color3, b: Color3, k: number) => Color3.Lerp(a, b, Math.max(0, Math.min(1, k)));
