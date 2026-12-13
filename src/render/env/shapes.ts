import { Scene, Mesh, MeshBuilder, VertexData, Vector3, Color3, Color4 } from '@babylonjs/core';
import { fbm3, noise3 } from './noise';
import { Rng } from '../../sim/rng';

/**
 * Formas orgánicas sin facetas: rocas (esfera deformada con ruido y "planos de rotura"),
 * matorral (racimos de bolas con ruido) y pinos. Normales suaves y color por vértice.
 */

/** Roca: base de radio ~1, con caras talladas suaves y color por vértice (grietas más oscuras). */
export function noiseRock(scene: Scene, name: string, seed: number, o: { detail?: number; flat?: number; tint?: Color3 } = {}): Mesh {
  const rng = new Rng(seed * 13 + 5);
  const m = MeshBuilder.CreateIcoSphere(name, { radius: 1, subdivisions: o.detail ?? 5, flat: false }, scene);
  // La icosfera viene con vértices repetidos por cara: compartirlos da normales suaves (sin facetas)
  // y unas 6 veces menos vértices.
  m.forceSharedVertices();
  const pos = m.getVerticesData('position')!;
  // Planos de rotura: la piedra de escollera tiene caras más o menos planas con aristas redondeadas.
  const planes: { n: Vector3; d: number }[] = [];
  for (let i = 0; i < 7; i++) {
    const n = new Vector3(rng.range(-1, 1), rng.range(-0.6, 1), rng.range(-1, 1)).normalize();
    planes.push({ n, d: rng.range(0.62, 0.85) });
  }
  const so = seed * 3.7;
  const cols: number[] = [];
  const rad: number[] = [];
  const tint = o.tint ?? new Color3(1, 1, 1);
  for (let i = 0; i < pos.length; i += 3) {
    const p = new Vector3(pos[i], pos[i + 1], pos[i + 2]);
    const dir = p.normalize();
    let r = 1 + 0.32 * (fbm3(dir.x * 1.4 + so, dir.y * 1.4, dir.z * 1.4, 3, seed) - 0.5) + 0.07 * (fbm3(dir.x * 5 + so, dir.y * 5, dir.z * 5, 3, seed + 9) - 0.5);
    // Recorta contra los planos con una transición suave (arista redondeada, no viva).
    for (const pl of planes) {
      const proj = Vector3.Dot(dir, pl.n) * r;
      if (proj > pl.d) {
        const over = proj - pl.d;
        // Compresión suave: cerca del plano casi no toca, lejos lo aplana.
        const np = pl.d + over / (1 + over * 9);
        r *= np / proj;
      }
    }
    r = Math.max(0.45, r);
    pos[i] = dir.x * r;
    pos[i + 1] = dir.y * r * (o.flat ?? 0.8);
    pos[i + 2] = dir.z * r;
    rad.push(r);
  }
  // Color: variación suave y oscurecer las zonas hundidas (oclusión barata).
  for (let i = 0, k = 0; i < pos.length; i += 3, k++) {
    const v = noise3(pos[i] * 1.7 + so, pos[i + 1] * 1.7, pos[i + 2] * 1.7, seed + 2);
    const ao = Math.max(0.55, Math.min(1, 0.72 + (rad[k] - 0.85) * 1.4));
    const low = pos[i + 1] < -0.35 ? 0.85 : 1;
    const c = (0.82 + 0.3 * v) * ao * low;
    cols.push(c * tint.r, c * tint.g, c * tint.b, 1);
  }
  const idx = m.getIndices()!;
  const nrm: number[] = [];
  VertexData.ComputeNormals(pos, idx, nrm);
  m.setVerticesData('position', pos);
  m.setVerticesData('normal', nrm);
  m.setVerticesData('color', cols);
  m.useVertexColors = true;
  // UV triplanar aproximadas a partir de la posición (evita la costura de la esfera).
  const uv: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const nx = Math.abs(nrm[i]);
    const ny = Math.abs(nrm[i + 1]);
    const nz = Math.abs(nrm[i + 2]);
    if (ny >= nx && ny >= nz) uv.push(pos[i] * 0.5, pos[i + 2] * 0.5);
    else if (nx >= nz) uv.push(pos[i + 2] * 0.5, pos[i + 1] * 0.5);
    else uv.push(pos[i] * 0.5, pos[i + 1] * 0.5);
  }
  m.setVerticesData('uv', uv);
  m.refreshBoundingInfo();
  return m;
}

/** Bola con ruido (para copas y matas). */
function blob(scene: Scene, name: string, seed: number, r: number, sq: number, col: Color4, segs = 10): Mesh {
  const m = MeshBuilder.CreateSphere(name, { diameter: 2, segments: segs }, scene);
  const pos = m.getVerticesData('position')!;
  const cols: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const d = new Vector3(pos[i], pos[i + 1], pos[i + 2]).normalize();
    const n = fbm3(d.x * 2.2 + seed, d.y * 2.2, d.z * 2.2, 3, seed);
    const rr = r * (0.78 + 0.45 * n);
    pos[i] = d.x * rr;
    pos[i + 1] = d.y * rr * sq;
    pos[i + 2] = d.z * rr;
    // Más oscuro por debajo y en los huecos, más claro arriba (luz del cielo).
    const k = (0.55 + 0.35 * (d.y * 0.5 + 0.5)) * (0.75 + 0.5 * n);
    cols.push(col.r * k, col.g * k, col.b * k, 1);
  }
  const nrm: number[] = [];
  VertexData.ComputeNormals(pos, m.getIndices()!, nrm);
  m.setVerticesData('position', pos);
  m.setVerticesData('normal', nrm);
  m.setVerticesData('color', cols);
  return m;
}

/** Mata de lentisco: racimo de bolas con ruido, en una sola malla (para instanciar). */
export function bushMesh(scene: Scene, name: string, seed: number): Mesh {
  const rng = new Rng(seed);
  const parts: Mesh[] = [];
  const n = 5 + Math.floor(rng.next() * 3);
  for (let i = 0; i < n; i++) {
    const g = rng.range(0.7, 1.05);
    const b = blob(scene, name + i, seed * 7 + i, rng.range(0.45, 0.8), 0.72, new Color4(0.2 * g, 0.3 * g, 0.13 * g, 1), 8);
    const a = rng.range(0, Math.PI * 2);
    const d = i === 0 ? 0 : rng.range(0.35, 0.8);
    b.position.set(Math.cos(a) * d, rng.range(0.1, 0.45) + (i === 0 ? 0.2 : 0), Math.sin(a) * d);
    parts.push(b);
  }
  const m = Mesh.MergeMeshes(parts, true, true)!;
  m.name = name;
  m.useVertexColors = true;
  return m;
}

/** Pino piñonero: tronco algo torcido y copa en sombrilla hecha de varias masas. */
export function pineMesh(scene: Scene, name: string, seed: number): { trunk: Mesh; crown: Mesh } {
  const rng = new Rng(seed);
  const h = rng.range(6, 8.5);
  const path: Vector3[] = [];
  const lean = rng.range(-0.6, 0.6);
  for (let i = 0; i <= 8; i++) {
    const k = i / 8;
    path.push(new Vector3(lean * k * k * 2 + Math.sin(k * 5 + seed) * 0.12, k * h, Math.cos(k * 4 + seed) * 0.1));
  }
  const trunk = MeshBuilder.CreateTube(name + 't', { path, radiusFunction: (i) => 0.26 - (i / 8) * 0.14, tessellation: 10, cap: Mesh.CAP_START }, scene);
  // Dos ramas principales que abren la copa.
  const top = path[path.length - 1];
  const branches: Mesh[] = [trunk];
  for (const s of [-1, 1]) {
    const b = MeshBuilder.CreateTube(name + 'b', { path: [path[6], new Vector3(top.x + s * 1.3, h + 0.6, top.z + rng.range(-0.5, 0.5))], radius: 0.08, tessellation: 6 }, scene);
    branches.push(b);
  }
  const t = Mesh.MergeMeshes(branches, true, true)!;
  t.name = name + 'trunk';
  const parts: Mesh[] = [];
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.range(-0.3, 0.3);
    const d = i === 0 ? 0 : rng.range(1.0, 2.0);
    const g = rng.range(0.8, 1.05);
    const b = blob(scene, name + 'c' + i, seed * 11 + i, rng.range(1.3, 1.9), 0.42, new Color4(0.16 * g, 0.26 * g, 0.12 * g, 1), 10);
    b.position.set(top.x + Math.cos(a) * d, h + 0.9 + rng.range(-0.25, 0.35), top.z + Math.sin(a) * d);
    parts.push(b);
  }
  const crown = Mesh.MergeMeshes(parts, true, true)!;
  crown.name = name + 'crown';
  crown.useVertexColors = true;
  return { trunk: t, crown };
}

/** Pieza de revolución (perfil [radio, altura] de abajo arriba). */
export function lathe(scene: Scene, name: string, prof: [number, number][], tess = 24, cap = true): Mesh {
  return MeshBuilder.CreateLathe(name, { shape: prof.map(([r, y]) => new Vector3(r, y, 0)), tessellation: tess, cap: cap ? Mesh.CAP_ALL : Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE }, scene);
}
