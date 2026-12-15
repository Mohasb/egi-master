import { Scene, Mesh, MeshBuilder, Vector3, Quaternion, TransformNode, Color3, PBRMaterial, StandardMaterial, type AbstractMesh } from '@babylonjs/core';
import { roundedBox } from '../look';
import { mat, corkNormal, poreNormal, decal } from './shapes';

/** Une mallas con el mismo material (menos llamadas de dibujo). Las mallas deben estar en coordenadas de `parent` y este, sin transformar. */
export function mergeByMaterial(parent: TransformNode, meshes: Mesh[], name: string): Mesh[] {
  const groups = new Map<unknown, Mesh[]>();
  for (const m of meshes) {
    const k = m.material;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(m);
  }
  const out: Mesh[] = [];
  let i = 0;
  for (const [mt, g] of groups) {
    if (g.length === 1) {
      g[0].parent = parent;
      out.push(g[0]);
      continue;
    }
    for (const m of g) m.computeWorldMatrix(true);
    const merged = Mesh.MergeMeshes(g, true, true);
    if (!merged) continue;
    merged.name = name + '-' + i++;
    merged.material = mt as PBRMaterial;
    merged.parent = parent;
    out.push(merged);
  }
  return out;
}

const lathe = (name: string, pts: [number, number][], scene: Scene, tess = 18) =>
  MeshBuilder.CreateLathe(name, { shape: pts.map(([r, y]) => new Vector3(r, y, 0)), tessellation: tess, closed: true }, scene);

// ------------------------------------------------------------------ caña

/** Radio del blank (sin empuñadura) en función de la fracción de longitud 0 (talón) … 1 (puntera). */
export const blankRadius = (k: number) => 0.0125 - 0.0098 * Math.pow(k, 0.85);

const GUIDES: { s: number; d: number; h: number }[] = [
  { s: 0.94, d: 0.036, h: 0.03 },
  { s: 1.22, d: 0.026, h: 0.022 },
  { s: 1.48, d: 0.019, h: 0.016 },
  { s: 1.72, d: 0.015, h: 0.012 },
  { s: 1.94, d: 0.012, h: 0.009 },
  { s: 2.15, d: 0.01, h: 0.007 },
];

/**
 * Lo que va montado sobre el blank: talón de goma, empuñadura de EVA/corcho, portacarretes con capuchones,
 * anillas con sus atados y puntera. Se recoloca cada fotograma sobre el camino (curvado) de la caña.
 */
export class RodDressing {
  readonly grip: TransformNode;
  readonly guides: TransformNode[] = [];
  readonly tipTop: TransformNode;
  private cum = new Float32Array(64);
  readonly meshes: Mesh[] = [];

  /** `parent`: nodo del pescador; la caña se le pasa en sus coordenadas. */
  constructor(scene: Scene, name: string, parent: TransformNode | null = null) {
    const s = scene;
    const rubber = mat(s, name + 'rub', '#1a1a1c', { rough: 0.8, bump: poreNormal(s), uv: 3 });
    const eva = mat(s, name + 'eva', '#232427', { rough: 0.92, bump: corkNormal(s), uv: 3, bumpLevel: 0.8 });
    const cork = mat(s, name + 'cork', '#b88a57', { rough: 0.85, bump: corkNormal(s), uv: 2, bumpLevel: 1 });
    const seatM = mat(s, name + 'seat', '#2b2e33', { rough: 0.35, metal: 0.6 });
    const gold = mat(s, name + 'gold', '#c9a24c', { rough: 0.28, metal: 1 });
    const guideM = mat(s, name + 'guide', '#9aa0a8', { rough: 0.22, metal: 1 });
    const thread = mat(s, name + 'thr', '#8f1d1d', { rough: 0.5, clearCoat: 0.8 });

    this.grip = new TransformNode(name + 'grip', s);
    this.grip.parent = parent;
    const g = (m: Mesh, mt: PBRMaterial) => {
      m.material = mt;
      m.parent = this.grip;
      this.meshes.push(m);
      return m;
    };
    // Talón.
    g(lathe(name + 'butt', [[0, -0.006], [0.01, -0.006], [0.0158, -0.001], [0.0165, 0.012], [0.0162, 0.026], [0, 0.026]], s), rubber);
    // Empuñadura trasera (EVA negro) algo abombada.
    g(lathe(name + 'rearGrip', [[0, 0.026], [0.0158, 0.026], [0.0172, 0.09], [0.0168, 0.2], [0.0148, 0.31], [0, 0.31]], s, 20), eva);
    // Anillo decorativo y portacarretes de grafito con sus capuchones metálicos.
    g(lathe(name + 'trim', [[0, 0.31], [0.0142, 0.31], [0.0145, 0.318], [0, 0.318]], s), gold);
    g(lathe(name + 'seatB', [[0, 0.33], [0.0152, 0.33], [0.0156, 0.348], [0.013, 0.362], [0.013, 0.498], [0.0156, 0.51], [0.0152, 0.528], [0, 0.528]], s, 20), seatM);
    // Rosca del portacarretes.
    for (const y of [0.352, 0.505]) {
      const r = MeshBuilder.CreateTorus(name + 'hood', { diameter: 0.031, thickness: 0.003, tessellation: 18 }, s);
      r.position.y = y;
      g(r, gold);
    }
    // Empuñadura delantera de corcho y frenillo.
    g(lathe(name + 'foreGrip', [[0, 0.528], [0.0135, 0.528], [0.0152, 0.565], [0.0128, 0.61], [0, 0.61]], s, 20), cork);
    g(lathe(name + 'wind', [[0, 0.61], [0.0118, 0.61], [0.0112, 0.622], [0, 0.622]], s), gold);
    // Logotipo: atado de color en el blank.
    for (const y of [0.7, 0.705, 0.79]) {
      const w = MeshBuilder.CreateTorus(name + 'deco', { diameter: 0.0232, thickness: 0.0018, tessellation: 16 }, s);
      w.position.y = y;
      g(w, y > 0.75 ? gold : thread);
    }

    // Anillas: pata, aro y el atado de hilo sobre el blank.
    for (const [i, gd] of GUIDES.entries()) {
      const node = new TransformNode(name + 'guide' + i, s);
      node.parent = parent;
      const r0 = blankRadius(gd.s / 2.5);
      const ring = MeshBuilder.CreateTorus(name + 'gr', { diameter: gd.d, thickness: Math.max(0.0022, gd.d * 0.09), tessellation: 16 }, s);
      ring.position.z = r0 + gd.h + gd.d / 2;
      const leg = MeshBuilder.CreateTube(name + 'gl', {
        path: [new Vector3(0, -gd.h * 0.9, r0 + 0.001), new Vector3(0, -gd.h * 0.35, r0 + gd.h * 0.35), new Vector3(0, 0, r0 + gd.h + 0.001)],
        radius: 0.0011,
        tessellation: 5,
      }, s);
      const leg2 = MeshBuilder.CreateTube(name + 'gl2', {
        path: [new Vector3(0, gd.h * 0.5, r0 + 0.001), new Vector3(0, gd.h * 0.2, r0 + gd.h * 0.5), new Vector3(0, 0, r0 + gd.h + 0.001)],
        radius: 0.001,
        tessellation: 5,
      }, s);
      const foot = roundedBox(name + 'gf', { width: 0.004, height: gd.h * 1.6 + 0.008, depth: 0.002, radius: 0.0009, seg: 2 }, s);
      foot.position.set(0, -gd.h * 0.25, r0 + 0.0008);
      for (const m of [ring, leg, leg2, foot]) {
        m.material = guideM;
        m.parent = node;
      }
      const wrap = MeshBuilder.CreateCylinder(name + 'gw', { height: gd.h * 1.6 + 0.012, diameter: r0 * 2 + 0.0024, tessellation: 12 }, s);
      wrap.position.y = -gd.h * 0.25;
      wrap.material = thread;
      wrap.parent = node;
      this.meshes.push(ring, leg, leg2, foot, wrap);
      this.guides.push(node);
    }
    // Puntera.
    this.tipTop = new TransformNode(name + 'tipTop', s);
    this.tipTop.parent = parent;
    const tt = MeshBuilder.CreateTorus(name + 'ttr', { diameter: 0.008, thickness: 0.0016, tessellation: 12 }, s);
    tt.position.set(0, 0.006, 0.0045);
    tt.material = guideM;
    tt.parent = this.tipTop;
    const sleeve = MeshBuilder.CreateCylinder(name + 'tts', { height: 0.012, diameter: 0.0062, tessellation: 8 }, s);
    sleeve.material = guideM;
    sleeve.parent = this.tipTop;
    this.meshes.push(tt, sleeve);
  }

  /** Nodos que se mueven con la caña (huesos al fundir). */
  get nodes(): TransformNode[] {
    return [this.grip, ...this.guides, this.tipTop];
  }

  /** Punto y tangente a una distancia `s` (m) del talón. */
  private sample(path: Vector3[], s: number, p: Vector3, t: Vector3) {
    const c = this.cum;
    const n = path.length;
    let i = 1;
    while (i < n - 1 && c[i] < s) i++;
    const seg = Math.max(1e-6, c[i] - c[i - 1]);
    const k = Math.min(1, Math.max(0, (s - c[i - 1]) / seg));
    Vector3.LerpToRef(path[i - 1], path[i], k, p);
    path[i].subtractToRef(path[i - 1], t);
    t.normalize();
  }

  private orient(node: TransformNode, tan: Vector3, side: Vector3) {
    // y = a lo largo de la caña, z = hacia abajo (lado del carrete), x = derecha.
    Vector3.CrossToRef(side, tan, _below);
    _below.normalize();
    Vector3.CrossToRef(tan, _below, _x);
    _x.normalize();
    if (!node.rotationQuaternion) node.rotationQuaternion = new Quaternion();
    Quaternion.RotationQuaternionFromAxisToRef(_x, tan, _below, node.rotationQuaternion);
  }

  /** Recoloca todo sobre el camino de la caña (en coordenadas del padre). `side` = derecha del pescador. */
  update(path: Vector3[], side: Vector3) {
    const c = this.cum;
    const n = path.length;
    c[0] = 0;
    for (let i = 1; i < n; i++) c[i] = c[i - 1] + Vector3.Distance(path[i - 1], path[i]);
    const p = _p;
    const t = _t;
    this.sample(path, 0.3, p, t);
    this.grip.position.copyFrom(path[0]);
    this.orient(this.grip, t, side);
    for (let i = 0; i < GUIDES.length; i++) {
      const s = (GUIDES[i].s / 2.5) * c[n - 1];
      this.sample(path, s, p, t);
      this.guides[i].position.copyFrom(p);
      this.orient(this.guides[i], t, side);
    }
    path[n - 1].subtractToRef(path[n - 2], t);
    t.normalize();
    this.tipTop.position.copyFrom(path[n - 1]);
    this.orient(this.tipTop, t, side);
  }

  setEnabled(v: boolean) {
    this.grip.setEnabled(v);
    for (const g of this.guides) g.setEnabled(v);
    this.tipTop.setEnabled(v);
  }
}

const _p = new Vector3();
const _t = new Vector3();
const _below = new Vector3();
const _x = new Vector3();

// ------------------------------------------------------------------ carrete

/**
 * Carrete de spinning en el espacio del carrete: +y hacia la puntera, +z alejándose de la caña (abajo),
 * +x a la derecha. La caña pasa por z = -0.085. La manivela va en su propio nodo (gira sobre x).
 */
export function buildReel(scene: Scene, name: string, reel: TransformNode, crank: TransformNode) {
  const s = scene;
  const body = mat(s, name + 'rbody', '#2a2d33', { rough: 0.32, metal: 0.55, clearCoat: 0.5 });
  const accent = mat(s, name + 'racc', '#c9a24c', { rough: 0.25, metal: 1 });
  const spoolM = mat(s, name + 'rspool', '#b5342a', { rough: 0.3, metal: 0.85 });
  const lineM = mat(s, name + 'rline', '#d9e6c6', { rough: 0.45, sheen: 0.4 });
  const steel = mat(s, name + 'rsteel', '#c7ccd2', { rough: 0.2, metal: 1 });
  const knobM = mat(s, name + 'rknob', '#141416', { rough: 0.55, bump: poreNormal(s), uv: 2 });
  const parts: Mesh[] = [];
  const put = (m: Mesh, mt: PBRMaterial, x = 0, y = 0, z = 0) => {
    m.material = mt;
    m.position.set(x, y, z);
    m.parent = reel;
    parts.push(m);
    return m;
  };
  // Pie sobre el portacarretes y pata.
  put(roundedBox(name + 'rfoot', { width: 0.016, height: 0.07, depth: 0.005, radius: 0.0022, seg: 3 }, s), body, 0, -0.005, -0.071);
  const stem = put(roundedBox(name + 'rstem', { width: 0.012, height: 0.02, depth: 0.05, radius: 0.005, seg: 3 }, s), body, 0, -0.012, -0.048);
  stem.rotation.x = 0.35;
  // Caja de engranajes redondeada con tapa lateral.
  put(roundedBox(name + 'rgear', { width: 0.04, height: 0.052, depth: 0.05, radius: 0.017, seg: 5 }, s), body, 0, -0.004, -0.004);
  const capR = put(MeshBuilder.CreateCylinder(name + 'rcap', { height: 0.006, diameter: 0.04, tessellation: 20 }, s), accent, 0.021, -0.004, -0.002);
  capR.rotation.z = Math.PI / 2;
  const capL = put(MeshBuilder.CreateCylinder(name + 'rcapL', { height: 0.006, diameter: 0.034, tessellation: 20 }, s), body, -0.021, -0.004, -0.002);
  capL.rotation.z = Math.PI / 2;
  // Rotor (gira al recoger), bobina con hilo y botón del freno.
  const rotor = new TransformNode(name + 'rotor', s);
  rotor.parent = reel;
  const rot = lathe(name + 'rrot', [[0, 0.02], [0.012, 0.02], [0.026, 0.03], [0.03, 0.05], [0.027, 0.054], [0.018, 0.054], [0, 0.054]], s, 22);
  rot.material = body;
  rot.parent = rotor;
  // Brazos del rotor y el arco del pick-up.
  for (const side of [-1, 1]) {
    const arm = roundedBox(name + 'rarm', { width: 0.007, height: 0.03, depth: 0.012, radius: 0.0032, seg: 2 }, s);
    arm.position.set(side * 0.03, 0.058, 0);
    arm.rotation.z = -side * 0.12;
    arm.material = body;
    arm.parent = rotor;
  }
  const bailPts: Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const a = Math.PI * (i / 16);
    bailPts.push(new Vector3(Math.cos(a) * 0.033, 0.072 + Math.sin(a) * 0.03, Math.sin(a) * 0.012));
  }
  const bail = MeshBuilder.CreateTube(name + 'rbail', { path: bailPts, radius: 0.0016, tessellation: 6 }, s);
  bail.material = steel;
  bail.parent = rotor;
  const roller = MeshBuilder.CreateCylinder(name + 'rroll', { height: 0.008, diameter: 0.006, tessellation: 10 }, s);
  roller.position.set(0.033, 0.071, 0);
  roller.material = accent;
  roller.parent = rotor;
  const spool = put(lathe(name + 'rspl', [[0, 0.054], [0.03, 0.054], [0.031, 0.058], [0.024, 0.062], [0.024, 0.086], [0.03, 0.09], [0.029, 0.094], [0, 0.094]], s, 22), spoolM);
  put(lathe(name + 'rlin', [[0, 0.062], [0.0262, 0.0625], [0.0272, 0.074], [0.0266, 0.0855], [0, 0.0855]], s, 22), lineM);
  put(lathe(name + 'rdrag', [[0, 0.094], [0.012, 0.094], [0.013, 0.1], [0.011, 0.11], [0, 0.112]], s, 14), knobM);
  void spool;

  // Manivela: eje, brazo y pomo en T (el pomo queda donde apunta la IK de la mano izquierda).
  const shaft = MeshBuilder.CreateCylinder(name + 'rsh', { height: 0.035, diameter: 0.006, tessellation: 10 }, s);
  shaft.rotation.z = Math.PI / 2;
  shaft.position.x = 0.018;
  shaft.material = steel;
  shaft.parent = crank;
  const handle = roundedBox(name + 'rhandle', { width: 0.006, height: 0.085, depth: 0.012, radius: 0.0028, seg: 3 }, s);
  handle.material = body;
  handle.parent = crank;
  handle.position.set(-0.002, 0.037, 0);
  const nut = MeshBuilder.CreateCylinder(name + 'rnut', { height: 0.008, diameter: 0.013, tessellation: 12 }, s);
  nut.rotation.z = Math.PI / 2;
  nut.position.set(-0.004, 0, 0);
  nut.material = accent;
  nut.parent = handle;
  nut.position.set(-0.002, -0.037, 0);
  const knob = lathe(name + 'rknobL', [[0, 0], [0.006, 0], [0.0105, 0.008], [0.011, 0.02], [0.008, 0.03], [0, 0.031]], s, 16);
  knob.rotation.z = Math.PI / 2;
  knob.position.set(-0.004, 0.037, 0);
  knob.material = knobM;
  knob.parent = handle;
  const knobPin = MeshBuilder.CreateCylinder(name + 'rkp', { height: 0.004, diameter: 0.008, tessellation: 10 }, s);
  knobPin.rotation.z = Math.PI / 2;
  knobPin.position.set(-0.002, 0.037, 0);
  knobPin.material = accent;
  knobPin.parent = handle;
  return { rotor, handle, meshes: [...parts, rot, bail, roller, shaft, handle, nut, knob, knobPin] as AbstractMesh[] };
}

// ------------------------------------------------------------------ caja-asiento, cubo, bandeja, móvil

/** Caja-asiento de pesca: cuerpo, tapa azul con cojín, cierres, asas laterales, patas, portacañas y etiqueta. */
export function buildSeatBox(scene: Scene, name: string, x: number, z: number): Mesh[] {
  const s = scene;
  const shell = mat(s, name + 'bxS', '#ebe6da', { rough: 0.42, clearCoat: 0.3, bump: poreNormal(s), uv: 2, bumpLevel: 0.25 });
  const lidM = mat(s, name + 'bxL', '#27689a', { rough: 0.38, clearCoat: 0.5 });
  const dark = mat(s, name + 'bxD', '#232529', { rough: 0.7 });
  const metal = mat(s, name + 'bxM', '#b9bec5', { rough: 0.3, metal: 1 });
  const cushion = mat(s, name + 'bxC', '#30343a', { rough: 0.9, sheen: 0.4, bump: poreNormal(s), uv: 3 });
  const out: Mesh[] = [];
  const P = (m: Mesh, mt: PBRMaterial, px: number, py: number, pz: number) => {
    m.material = mt;
    m.position.set(x + px, py, z + pz);
    out.push(m);
    return m;
  };
  P(roundedBox(name + 'bxBody', { width: 0.4, height: 0.27, depth: 0.3, radius: 0.03, seg: 6 }, s), shell, 0, 0.16, 0);
  // Moldura inferior (zócalo) y patas.
  P(roundedBox(name + 'bxBase', { width: 0.41, height: 0.035, depth: 0.31, radius: 0.012, seg: 4 }, s), dark, 0, 0.035, 0);
  for (const fx of [-1, 1]) for (const fz of [-1, 1]) P(roundedBox(name + 'bxFoot', { width: 0.06, height: 0.025, depth: 0.05, radius: 0.01, seg: 3 }, s), dark, fx * 0.16, 0.012, fz * 0.11);
  // Nervios horizontales del casco.
  for (const y of [0.11, 0.2]) P(roundedBox(name + 'bxRib', { width: 0.404, height: 0.012, depth: 0.304, radius: 0.006, seg: 3 }, s), shell, 0, y, 0);
  // Tapa con canto y cojín.
  P(roundedBox(name + 'bxLid', { width: 0.415, height: 0.055, depth: 0.315, radius: 0.022, seg: 5 }, s), lidM, 0, 0.32, 0);
  P(roundedBox(name + 'bxCush', { width: 0.34, height: 0.03, depth: 0.24, radius: 0.014, seg: 5 }, s), cushion, 0, 0.355, 0);
  // Cierres delante y detrás, y bisagra.
  for (const fz of [-1, 1]) {
    for (const fx of [-1, 1]) {
      P(roundedBox(name + 'bxLatch', { width: 0.045, height: 0.06, depth: 0.014, radius: 0.005, seg: 3 }, s), dark, fx * 0.13, 0.29, fz * 0.157);
      P(roundedBox(name + 'bxLatchM', { width: 0.03, height: 0.012, depth: 0.012, radius: 0.004, seg: 2 }, s), metal, fx * 0.13, 0.306, fz * 0.163);
    }
  }
  // Asas laterales de quita y pon.
  for (const fx of [-1, 1]) {
    const pts: Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = Math.PI * (i / 12);
      pts.push(new Vector3(fx * (0.2 + Math.sin(a) * 0.03), 0.24 - Math.sin(a) * 0.012, Math.cos(a) * 0.08));
    }
    P(MeshBuilder.CreateTube(name + 'bxHandle', { path: pts, radius: 0.008, tessellation: 8, cap: Mesh.CAP_ALL }, s), dark, 0, 0, 0);
    for (const pz of [-0.08, 0.08]) P(roundedBox(name + 'bxHub', { width: 0.014, height: 0.03, depth: 0.026, radius: 0.006, seg: 2 }, s), dark, fx * 0.203, 0.24, pz);
  }
  // Bandeja lateral (cebos / tijeras) a la izquierda y portacañas en la esquina trasera.
  P(roundedBox(name + 'bxTray', { width: 0.07, height: 0.05, depth: 0.22, radius: 0.012, seg: 3 }, s), lidM, -0.24, 0.24, 0.0);
  P(roundedBox(name + 'bxTrayIn', { width: 0.05, height: 0.01, depth: 0.2, radius: 0.004, seg: 2 }, s), dark, -0.24, 0.26, 0.0);
  P(MeshBuilder.CreateCylinder(name + 'bxRod', { height: 0.26, diameterTop: 0.05, diameterBottom: 0.045, tessellation: 16 }, s), dark, 0.215, 0.24, -0.12);
  P(MeshBuilder.CreateTorus(name + 'bxRodR', { diameter: 0.05, thickness: 0.008, tessellation: 16 }, s), lidM, 0.215, 0.37, -0.12);
  // Etiqueta de la marca (delante y detrás).
  const tex = decal(s, name + 'bxDecal', 256, 96, (g, W, H) => {
    g.fillStyle = '#27689a';
    g.beginPath();
    g.roundRect(4, 8, W - 8, H - 16, 14);
    g.fill();
    g.fillStyle = '#f2c14e';
    g.fillRect(4, H - 30, W - 8, 8);
    g.fillStyle = '#ffffff';
    g.font = 'bold 40px sans-serif';
    g.textAlign = 'center';
    g.fillText('TINTANEGRA', W / 2, 54);
    g.font = '15px sans-serif';
    g.fillText('SEAT BOX  ·  PRO', W / 2, 74);
  });
  const dm = mat(s, name + 'bxDecalM', '#ffffff', { rough: 0.35 });
  dm.albedoTexture = tex;
  dm.useAlphaFromAlbedoTexture = true;
  dm.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  dm.backFaceCulling = true;
  // Las dos etiquetas en una sola malla (una llamada de dibujo).
  const labels = [-1, 1].map((fz) => {
    const pl = MeshBuilder.CreatePlane(name + 'bxLabel', { width: 0.22, height: 0.082 }, s);
    pl.position.set(x, 0.155, z + fz * 0.1512);
    pl.rotation.y = fz > 0 ? Math.PI : 0;
    return pl;
  });
  const label = Mesh.MergeMeshes(labels, true, true)!;
  label.name = name + 'bxLabel';
  label.material = dm;
  out.push(label);
  return out;
}

/** Cubo de plástico con asa de alambre y su agarre. */
export function buildBucket(scene: Scene, name: string, x: number, z: number): Mesh[] {
  const s = scene;
  const plast = mat(s, name + 'bkP', '#e0a12e', { rough: 0.45, clearCoat: 0.2, bump: poreNormal(s), uv: 2, bumpLevel: 0.2 });
  const wire = mat(s, name + 'bkW', '#b5b9be', { rough: 0.35, metal: 1 });
  const grip = mat(s, name + 'bkG', '#1d1f22', { rough: 0.65 });
  const out: Mesh[] = [];
  const b = lathe(
    name + 'bucket',
    [[0, 0.004], [0.115, 0.004], [0.123, 0.012], [0.128, 0.06], [0.146, 0.3], [0.157, 0.31], [0.158, 0.33], [0.151, 0.332], [0.141, 0.318], [0.113, 0.022], [0, 0.022]],
    s,
    28,
  );
  b.material = plast;
  b.position.set(x, 0, z);
  out.push(b);
  for (const y of [0.11, 0.24]) {
    const r = MeshBuilder.CreateTorus(name + 'bkRib', { diameter: 2 * (0.128 + (y - 0.06) * 0.075) + 0.006, thickness: 0.007, tessellation: 28 }, s);
    r.material = plast;
    r.position.set(x, y, z);
    out.push(r);
  }
  // Asa caída hacia atrás, con orejetas.
  const pts: Vector3[] = [];
  for (let i = 0; i <= 18; i++) {
    const a = Math.PI * (i / 18);
    pts.push(new Vector3(x + Math.cos(a) * 0.162, 0.3 + Math.sin(a) * 0.035, z - Math.sin(a) * 0.16));
  }
  const h = MeshBuilder.CreateTube(name + 'bkWire', { path: pts, radius: 0.0028, tessellation: 6 }, s);
  h.material = wire;
  out.push(h);
  const g = MeshBuilder.CreateCapsule(name + 'bkGrip', { radius: 0.011, height: 0.09, tessellation: 10 }, s);
  g.rotation.z = Math.PI / 2;
  g.position.set(x, 0.335, z - 0.16);
  g.material = grip;
  out.push(g);
  for (const fx of [-1, 1]) {
    const e = roundedBox(name + 'bkEar', { width: 0.014, height: 0.035, depth: 0.03, radius: 0.006, seg: 2 }, s);
    e.position.set(x + fx * 0.155, 0.3, z);
    e.material = plast;
    out.push(e);
  }
  return out;
}

/** Bandeja de jibioneras: caja con compartimentos (la tapa transparente la crea quien la anima). */
export function buildTray(scene: Scene, name: string, c: Vector3): Mesh[] {
  const s = scene;
  const base = mat(s, name + 'trB', '#dfe6ea', { rough: 0.3, clearCoat: 0.6 });
  const out: Mesh[] = [];
  const P = (m: Mesh, px: number, py: number, pz: number) => {
    m.material = base;
    m.position.set(c.x + px, c.y + py, c.z + pz);
    out.push(m);
    return m;
  };
  P(roundedBox(name + 'trBot', { width: 0.3, height: 0.008, depth: 0.2, radius: 0.003, seg: 2 }, s), 0, -0.03, 0);
  for (const fz of [-1, 1]) P(roundedBox(name + 'trWz', { width: 0.3, height: 0.045, depth: 0.008, radius: 0.0035, seg: 2 }, s), 0, -0.01, fz * 0.096);
  for (const fx of [-1, 1]) P(roundedBox(name + 'trWx', { width: 0.008, height: 0.045, depth: 0.2, radius: 0.0035, seg: 2 }, s), fx * 0.146, -0.01, 0);
  for (const fx of [-0.05, 0.05]) P(roundedBox(name + 'trDiv', { width: 0.005, height: 0.035, depth: 0.19, radius: 0.002, seg: 2 }, s), fx, -0.014, 0);
  P(roundedBox(name + 'trDivZ', { width: 0.29, height: 0.035, depth: 0.005, radius: 0.002, seg: 2 }, s), 0, -0.014, 0);
  // Bisagra y cierre.
  P(MeshBuilder.CreateCylinder(name + 'trHinge', { height: 0.28, diameter: 0.009, tessellation: 10 }, s), 0, 0.012, -0.1).rotation.z = Math.PI / 2;
  P(roundedBox(name + 'trClip', { width: 0.04, height: 0.02, depth: 0.012, radius: 0.004, seg: 2 }, s), 0, 0.005, 0.103);
  return out;
}

/** Móvil en una mano: carcasa, cámara y pantalla con una app de mareas. */
export function buildPhone(scene: Scene, name: string, parent: TransformNode) {
  const s = scene;
  const caseM = mat(s, name + 'phC', '#1b1d22', { rough: 0.45, clearCoat: 0.6 });
  const body = roundedBox(name + 'phB', { width: 0.072, height: 0.148, depth: 0.01, radius: 0.0045, seg: 4 }, s);
  body.material = caseM;
  body.parent = parent;
  const cam = roundedBox(name + 'phCam', { width: 0.024, height: 0.026, depth: 0.004, radius: 0.004, seg: 2 }, s);
  cam.material = caseM;
  cam.parent = parent;
  cam.position.set(-0.018, 0.052, 0.006);
  const tex = decal(s, name + 'phTex', 96, 192, (g, W, H) => {
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#0c2238');
    grd.addColorStop(1, '#174a6b');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#9fd8ff';
    g.font = 'bold 13px sans-serif';
    g.fillText('MAREAS', 8, 22);
    g.strokeStyle = '#5fd0a8';
    g.lineWidth = 3;
    g.beginPath();
    for (let x = 0; x <= W; x += 4) g.lineTo(x, 80 + Math.sin(x / 14) * 18);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 4; i++) g.fillRect(8, 120 + i * 16, 40 + ((i * 23) % 35), 6);
  });
  const sm = new StandardMaterial(name + 'phS', s);
  sm.disableLighting = true;
  sm.emissiveTexture = tex;
  sm.emissiveColor = new Color3(1, 1, 1);
  const scr = MeshBuilder.CreatePlane(name + 'phScr', { width: 0.064, height: 0.136 }, s);
  scr.material = sm;
  scr.parent = parent;
  scr.position.z = -0.0055;
  return [body, cam, scr];
}
