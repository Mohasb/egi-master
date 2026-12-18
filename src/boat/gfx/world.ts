import { Scene, Mesh, Vector3, Color3, StandardMaterial, TransformNode, Matrix, Quaternion } from '@babylonjs/core';
import { roundedBox } from '../../render/look';
import { Kit, col, shapes, at, mix } from './kit';

/**
 * Piezas del mundo con encanto (cada una en 1 dibujado): faro con haz giratorio, ventanas que se
 * encienden de noche, sombrillas con guiri achicharrado, pantalán de madera y una foca tomando el sol.
 */

// ------------------------------------------------------------------ faro
export interface Lighthouse {
  body: Mesh;
  lantern: Mesh;
  lanternMat: StandardMaterial;
  beamNode: TransformNode;
  beam: Mesh;
  beamMat: StandardMaterial;
}

export function buildLighthouse(s: Scene, mat: StandardMaterial, x: number, z: number): Lighthouse {
  const k = new Kit();
  const white = col('#f6f3ec');
  const red = col('#c8322b');
  // Torre troncocónica con franjas rojas y blancas (por altura).
  // (tramos separados para que las franjas salgan nítidas)
  const H = 9.2;
  const N = 6;
  for (let i = 0; i < N; i++) {
    const y0 = 1.6 + (H * i) / N;
    const dB = 2.5 - (0.9 * i) / N;
    const dT = 2.5 - (0.9 * (i + 1)) / N;
    k.add(at(shapes.cyl(s, H / N, dT, dB, 28), x, y0 + H / N / 2, z), (i % 2 ? red : white).scale(0.9 + 0.1 * (i / N)));
  }
  // Basamento.
  k.add(at(shapes.cyl(s, 1.0, 3.2, 3.4, 24), x, 1.9, z), col('#d9d2c4'));
  // Puerta y ventanucos.
  k.add(at(roundedBox('k', { width: 0.8, height: 1.3, depth: 0.2, radius: 0.08, seg: 1 }, s), x, 3.0, z + 1.2), col('#2d5f8a'));
  for (const y of [5.4, 8.2]) k.add(at(roundedBox('k', { width: 0.4, height: 0.6, depth: 0.2, radius: 0.08, seg: 1 }, s), x, y, z + 1.05 - (y - 5.4) * 0.08), col('#26323a'));
  // Galería con barandilla, cúpula y veleta.
  k.add(at(shapes.cyl(s, 0.3, 2.7, 2.3, 28), x, 10.9, z), red);
  k.add(at(shapes.torus(s, 2.5, 0.07, 28), x, 11.5, z), col('#2b2b2e'));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    k.add(at(shapes.cyl(s, 0.55, 0.05, 0.05, 4), x + Math.cos(a) * 1.25, 11.25, z + Math.sin(a) * 1.25), col('#2b2b2e'));
  }
  k.add(at(MeshBuilderSphere(s, 1.6), x, 12.15, z), red);
  k.add(at(shapes.cyl(s, 0.7, 0.04, 0.06, 6), x, 13.1, z), col('#2b2b2e'));
  k.add(at(shapes.ball(s, 0.18, 6), x, 13.5, z), col('#d9b45a'));
  const body = k.build('lighthouse', s, mat);
  body.receiveShadows = true;
  body.freezeWorldMatrix();
  // Linterna (brilla).
  const lanternMat = new StandardMaterial('lhL', s);
  lanternMat.disableLighting = true;
  lanternMat.emissiveColor = new Color3(1, 0.85, 0.5);
  const lantern = shapes.cyl(s, 1.1, 1.2, 1.2, 20);
  lantern.position.set(x, 11.6, z);
  lantern.material = lanternMat;
  lantern.isPickable = false;
  lantern.freezeWorldMatrix();
  // Haz: dos conos opuestos aditivos que se desvanecen con la distancia.
  const bk = new Kit();
  const LEN = 34;
  for (const dir of [-1, 1]) {
    const c = shapes.cyl(s, LEN, 0.5, 7, 18);
    c.rotation.z = (dir * Math.PI) / 2;
    c.position.x = (-dir * LEN) / 2;
    bk.add(c, (xx) => new Color3(1, 0.9, 0.62).scale(Math.pow(Math.max(0, 1 - Math.abs(xx) / LEN), 1.6)));
  }
  const beamMat = new StandardMaterial('lhBeamM', s);
  beamMat.disableLighting = true;
  beamMat.emissiveColor = Color3.White();
  beamMat.alphaMode = 1; // ADD
  beamMat.alpha = 0;
  beamMat.disableDepthWrite = true;
  beamMat.backFaceCulling = false;
  beamMat.fogEnabled = false;
  const beamNode = new TransformNode('lhBeamN', s);
  beamNode.position.set(x, 11.6, z);
  const beam = bk.build('lhBeam', s, beamMat);
  beam.parent = beamNode;
  beam.alphaIndex = 30;
  beam.setEnabled(false);
  return { body, lantern, lanternMat, beamNode, beam, beamMat };
}

function MeshBuilderSphere(s: Scene, d: number) {
  return shapes.ellipsoid(s, d, d * 0.9, d, 16);
}

// ------------------------------------------------------------------ casas y ventanas
/** Casa unidad (1×1×1, origen en la base): paredes encaladas con zócalo, tejado de teja y chimenea. */
export function buildHouseUnit(s: Scene, mat: StandardMaterial): Mesh {
  const k = new Kit();
  const white = col('#f7f3ea');
  const sock = col('#d9c39a');
  k.add(at(roundedBox('k', { width: 1, height: 1, depth: 1, radius: 0.05, seg: 2 }, s), 0, 0.5, 0), (x, y) => (y < 0.14 ? sock : white.scale(0.9 + 0.1 * y)));
  const roof = shapes.cyl(s, 0.38, 0, 1.5, 4);
  roof.rotation.y = Math.PI / 4;
  k.add(at(roof, 0, 1.19, 0, 0, Math.PI / 4, 0), (x, y) => mix(col('#b9542f'), col('#d8774a'), (y - 1) * 2.6));
  k.add(at(roundedBox('k', { width: 0.14, height: 0.3, depth: 0.14, radius: 0.03, seg: 1 }, s), 0.22, 1.22, -0.18), white);
  const m = k.build('houseU', s, mat);
  m.isVisible = false;
  m.receiveShadows = true;
  return m;
}

export interface House {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  yaw: number;
}

export interface Windows {
  mesh: Mesh;
  mat: StandardMaterial;
  /** Repinta día/noche (k 0..1 de noche). */
  setNight(k: number): void;
}

/** Ventanas, contraventanas y puertas de todas las casas: una malla con instancias finas y color por copia. */
export function buildWindows(s: Scene, houses: House[], rnd: () => number): Windows {
  const unit = roundedBox('winU', { width: 1, height: 1, depth: 1, radius: 0.12, seg: 1 }, s);
  const mat = new StandardMaterial('winM', s);
  mat.diffuseColor = Color3.White();
  mat.specularColor = new Color3(0.1, 0.1, 0.1);
  unit.material = mat;
  unit.isPickable = false;
  const mats: number[] = [];
  const kind: number[] = []; // 0 ventana, 1 contraventana, 2 puerta
  const lit: boolean[] = [];
  const tint: Color3[] = [];
  const m = new Matrix();
  const q = new Quaternion();
  const shutterCols = [col('#2f6fa3'), col('#3d8a5a'), col('#2f6fa3'), col('#b8613a')];
  const put = (hs: House, lx: number, ly: number, w: number, h: number, kd: number, c: Color3) => {
    // Cara frontal (hacia el mar, +z local).
    const ox = Math.cos(hs.yaw) * lx + Math.sin(hs.yaw) * (hs.d / 2 + 0.03);
    const oz = -Math.sin(hs.yaw) * lx + Math.cos(hs.yaw) * (hs.d / 2 + 0.03);
    Quaternion.FromEulerAnglesToRef(0, hs.yaw, 0, q);
    Matrix.ComposeToRef(new Vector3(w, h, 0.12), q, new Vector3(hs.x + ox, hs.y + ly, hs.z + oz), m);
    for (let i = 0; i < 16; i++) mats.push(m.m[i]);
    kind.push(kd);
    lit.push(rnd() < 0.6);
    tint.push(c);
  };
  for (const hs of houses) {
    const sc = shutterCols[Math.floor(rnd() * shutterCols.length)];
    const floors = hs.h > 4.2 ? 2 : 1;
    // Puerta.
    put(hs, -hs.w * 0.22, 0.85, 0.9, 1.7, 2, sc);
    for (let f = 0; f < floors; f++) {
      const y = floors === 2 ? (f ? hs.h * 0.72 : hs.h * 0.32) : hs.h * 0.55;
      const xs = f === 0 ? [hs.w * 0.22] : [-hs.w * 0.22, hs.w * 0.22];
      for (const x of xs) {
        put(hs, x, y, 0.7, 0.85, 0, sc);
        put(hs, x - 0.6, y, 0.4, 0.9, 1, sc);
        put(hs, x + 0.6, y, 0.4, 0.9, 1, sc);
      }
    }
  }
  const n = kind.length;
  unit.thinInstanceSetBuffer('matrix', new Float32Array(mats), 16, true);
  const cols = new Float32Array(n * 4);
  unit.thinInstanceSetBuffer('color', cols, 4, false);
  unit.thinInstanceRefreshBoundingInfo(false);
  unit.freezeWorldMatrix();
  const glass = col('#28343c');
  const warm = new Color3(1, 0.78, 0.42);
  const setNight = (k: number) => {
    for (let i = 0; i < n; i++) {
      let c: Color3;
      if (kind[i] === 0) c = lit[i] ? mix(glass, warm, k) : glass.scale(1 - 0.5 * k);
      else c = tint[i].scale(1 - 0.85 * k);
      cols[i * 4] = c.r;
      cols[i * 4 + 1] = c.g;
      cols[i * 4 + 2] = c.b;
      cols[i * 4 + 3] = 1;
    }
    // De noche las ventanas brillan por sí mismas (el color de cada copia manda).
    mat.emissiveColor.set(k, k, k);
    mat.diffuseColor.set(1 - k, 1 - k, 1 - k);
    unit.thinInstanceBufferUpdated('color');
  };
  setNight(0);
  return { mesh: unit, mat, setNight };
}

// ------------------------------------------------------------------ sombrillas
/** Sombrilla de rayas, toalla y un guiri rojo como una gamba. Unidad para instancias finas. */
export function buildUmbrellaUnit(s: Scene, mat: StandardMaterial): Mesh {
  const k = new Kit();
  k.add(at(shapes.cyl(s, 2.3, 0.06, 0.06, 6), 0, 1.15, 0, 0.12, 0, 0), col('#f0f0ea'));
  const canopy = shapes.cyl(s, 0.6, 0.05, 2.6, 16);
  k.add(at(canopy, 0, 2.3, 0.14, 0.12, 0, 0), (x, y, z) => (Math.floor(((Math.atan2(z - 0.14, x) + Math.PI) / (Math.PI * 2)) * 8) % 2 ? col('#f6f3ec') : col('#e0412f')));
  k.add(at(roundedBox('k', { width: 0.9, height: 0.03, depth: 1.9, radius: 0.01, seg: 1 }, s), 0.9, 0.03, 0.4), (x, y, z) => (Math.floor(z * 4) % 2 ? col('#ffd23a') : col('#2f8fd8')));
  // El guiri: tumbado, rojo gamba, con su gorrito.
  const lobster = col('#f06a52');
  k.add(at(shapes.ellipsoid(s, 0.42, 0.26, 0.8, 10), 0.9, 0.18, 0.55), lobster);
  k.add(at(shapes.ellipsoid(s, 0.34, 0.24, 0.36, 8), 0.9, 0.2, 0.5), col('#2f8fd8'));
  k.add(at(shapes.ball(s, 0.28, 10), 0.9, 0.2, 1.05), lobster);
  k.add(at(shapes.ellipsoid(s, 0.4, 0.06, 0.4, 10), 0.9, 0.36, 1.1), col('#f6f3ec'));
  for (const x of [0.8, 1.0]) k.add(at(shapes.capsule(s, 0.07, 0.6, 6), x, 0.12, -0.05, Math.PI / 2, 0, 0), lobster);
  const m = k.build('umbrellaU', s, mat);
  m.isVisible = false;
  return m;
}

// ------------------------------------------------------------------ pantalán
export function buildPontoon(s: Scene, mat: StandardMaterial, x0: number, x1: number, z: number): Mesh {
  const k = new Kit();
  const len = x1 - x0;
  const n = Math.round(len / 0.45);
  for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * (len / n);
    k.add(at(roundedBox('k', { width: len / n - 0.06, height: 0.12, depth: 2.2, radius: 0.03, seg: 1 }, s), x, 0.45, z), col(i % 3 === 0 ? '#a77b4f' : i % 3 === 1 ? '#b98a5a' : '#9c7046'));
  }
  for (let x = x0; x <= x1 + 0.01; x += 3) {
    for (const dz of [-1.15, 1.15]) k.add(at(shapes.cyl(s, 2.4, 0.22, 0.26, 8), x, -0.4, z + dz), col('#6b4a2e'));
  }
  // Norays (bolardos) y un par de cajas de pescado.
  for (let x = x0 + 4; x < x1; x += 7) k.add(at(shapes.cyl(s, 0.35, 0.24, 0.3, 10), x, 0.68, z + 0.85), col('#2b2b2e'));
  for (let i = 0; i < 3; i++) k.add(at(roundedBox('k', { width: 0.6, height: 0.3, depth: 0.45, radius: 0.04, seg: 1 }, s), x0 + 2 + i * 0.25, 0.66 + i * 0.3 * (i === 2 ? 1 : 0), z - 0.5 + (i % 2) * 0.1, 0, i * 0.2, 0), col(i === 1 ? '#2f78c4' : '#f4f4f0'));
  const m = k.build('pontoon', s, mat);
  m.receiveShadows = true;
  m.freezeWorldMatrix();
  return m;
}

// ------------------------------------------------------------------ foca
/** Foca tumbada panza arriba con gafas de sol (respira y saluda con la aleta de vez en cuando). */
export function buildSeal(s: Scene, mat: StandardMaterial): Mesh {
  const k = new Kit();
  const fur = col('#6f6458');
  const belly = col('#d8c9ae');
  const paint = (x: number, y: number, z: number, nx: number, ny: number) => mix(fur, belly, smoothstep01(ny));
  k.add(at(shapes.ellipsoid(s, 0.9, 0.62, 1.9, 14), 0, 0.3, 0), paint);
  k.add(at(shapes.ellipsoid(s, 0.6, 0.52, 0.62, 12), 0, 0.42, 0.95), paint);
  k.add(at(shapes.ellipsoid(s, 0.32, 0.26, 0.3, 10), 0, 0.5, 1.22), belly);
  k.add(at(shapes.ball(s, 0.1, 6), 0, 0.58, 1.38), col('#1b1b1b'));
  // Gafas de sol.
  for (const x of [-0.14, 0.14]) k.add(at(shapes.ellipsoid(s, 0.2, 0.06, 0.15, 8), x, 0.68, 1.06), col('#111114'));
  k.add(at(shapes.cyl(s, 0.12, 0.02, 0.02, 4), 0, 0.68, 1.06, 0, 0, Math.PI / 2), col('#111114'));
  // Bigotes.
  for (const side of [-1, 1]) for (const dy of [0, 0.05]) k.add(at(shapes.cyl(s, 0.32, 0.012, 0.012, 3), side * 0.22, 0.5 + dy, 1.28, 0, 0, side * (Math.PI / 2 - 0.15)), col('#f0ece4'));
  // Aletas: las de atrás en abanico.
  k.add(at(shapes.ellipsoid(s, 0.75, 0.08, 0.38, 10), 0, 0.22, -1.05, 0.2, 0, 0), fur);
  for (const side of [-1, 1]) k.add(at(shapes.ellipsoid(s, 0.18, 0.08, 0.5, 8), side * 0.48, 0.5, 0.35, 0.6, side * 0.4, side * 0.5), fur);
  // Barriguita al sol: una toalla de rayas debajo.
  k.add(at(roundedBox('k', { width: 1.4, height: 0.03, depth: 2.7, radius: 0.01, seg: 1 }, s), 0, 0.0, 0.05), (x, y, z) => (Math.floor(z * 3 + 10) % 2 ? col('#f6f3ec') : col('#e0412f')));
  const m = k.build('seal', s, mat);
  m.receiveShadows = true;
  return m;
}

function smoothstep01(ny: number) {
  const t = Math.max(0, Math.min(1, (ny - 0.2) / 0.6));
  return t * t * (3 - 2 * t);
}
