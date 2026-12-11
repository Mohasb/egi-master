import { Scene, Color3, MeshBuilder, StandardMaterial, TransformNode } from '@babylonjs/core';

/**
 * Jibionera en 3D: cuerpo de gamba forrado de tela, lomo oscuro, banda reflectante en la barriga,
 * ojos a los lados, plomo bajo la cabeza, aletas y corona de pinchos en la cola.
 * Cabeza hacia +z (por ahí se ata la línea). Largo total ~0,14 m × escala.
 */
export class Egi3D {
  readonly node: TransformNode;
  private cloth: StandardMaterial;
  private back: StandardMaterial;
  private belly: StandardMaterial;

  constructor(scene: Scene, name: string, scale = 1.5) {
    const s = scene;
    this.node = new TransformNode(name, s);
    const root = new TransformNode(name + 'r', s);
    root.parent = this.node;
    root.scaling.setAll(scale);
    const mat = (n: string, c: Color3, spec = 0.15) => {
      const m = new StandardMaterial(name + n, s);
      m.diffuseColor = c;
      m.specularColor = new Color3(spec, spec, spec);
      return m;
    };
    this.cloth = mat('cloth', new Color3(1, 0.48, 0.12));
    this.back = mat('back', new Color3(0.5, 0.22, 0.05));
    this.belly = mat('belly', new Color3(1, 0.82, 0.3), 0.9);
    this.belly.emissiveColor = new Color3(0.15, 0.12, 0.05);
    const lead = mat('lead', new Color3(0.42, 0.44, 0.47), 0.5);
    const steel = mat('steel', new Color3(0.82, 0.84, 0.87), 1);

    const add = <T extends TransformNode>(m: T, x = 0, y = 0, z = 0): T => {
      m.parent = root;
      m.position.set(x, y, z);
      return m;
    };
    // Cuerpo: algo aplastado de lado y afinado hacia la cabeza.
    const body = add(MeshBuilder.CreateSphere(name + 'body', { diameter: 1, segments: 12 }, s));
    body.scaling.set(0.026, 0.03, 0.105);
    body.material = this.cloth;
    const backM = add(MeshBuilder.CreateSphere(name + 'bk', { diameter: 1, segments: 10, slice: 0.45 }, s), 0, 0.003, -0.004);
    backM.scaling.set(0.0265, 0.031, 0.1);
    backM.material = this.back;
    const bellyM = add(MeshBuilder.CreateSphere(name + 'bl', { diameter: 1, segments: 10, slice: 0.35 }, s), 0, -0.002, -0.006);
    bellyM.rotation.z = Math.PI;
    bellyM.scaling.set(0.0262, 0.03, 0.095);
    bellyM.material = this.belly;
    // Cabeza puntiaguda con la anilla de atado.
    const head = add(MeshBuilder.CreateCylinder(name + 'hd', { height: 0.026, diameterTop: 0.004, diameterBottom: 0.022, tessellation: 10 }, s), 0, 0, 0.058);
    head.rotation.x = Math.PI / 2;
    head.material = this.cloth;
    const ring = add(MeshBuilder.CreateTorus(name + 'rg', { diameter: 0.007, thickness: 0.0015, tessellation: 10 }, s), 0, 0, 0.073);
    ring.rotation.y = Math.PI / 2;
    ring.material = steel;
    // Ojos.
    for (const side of [-1, 1]) {
      const eye = add(MeshBuilder.CreateSphere(name + 'eye', { diameter: 0.011, segments: 6 }, s), side * 0.011, 0.005, 0.038);
      eye.material = mat('eyeW', new Color3(0.95, 0.95, 0.9), 0.8);
      const pupil = add(MeshBuilder.CreateSphere(name + 'pu', { diameter: 0.007, segments: 6 }, s), side * 0.0145, 0.005, 0.039);
      pupil.material = mat('eyeB', new Color3(0.03, 0.03, 0.03), 1);
    }
    // Plomo bajo la cabeza (la quilla que hace que caiga inclinada).
    const sinker = add(MeshBuilder.CreateBox(name + 'pb', { width: 0.012, height: 0.008, depth: 0.03 }, s), 0, -0.02, 0.032);
    sinker.rotation.x = -0.25;
    sinker.material = lead;
    // Aletas de pluma a los lados.
    for (const side of [-1, 1]) {
      const fin = add(MeshBuilder.CreatePlane(name + 'fin', { width: 0.03, height: 0.012, sideOrientation: 2 }, s), side * 0.017, -0.012, 0.012);
      fin.rotation.set(0.4, Math.PI / 2 + side * 0.35, side * 0.5);
      fin.material = this.back;
    }
    // Corona de pinchos: dos filas abiertas como un paraguas.
    const crownBase = add(MeshBuilder.CreateCylinder(name + 'cb', { height: 0.01, diameter: 0.009, tessellation: 8 }, s), 0, 0, -0.058);
    crownBase.rotation.x = Math.PI / 2;
    crownBase.material = steel;
    for (let row = 0; row < 2; row++) {
      const n = 10;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + row * 0.3;
        const pin = add(MeshBuilder.CreateCylinder(name + 'pin', { height: 0.016 - row * 0.004, diameter: 0.0012, tessellation: 3 }, s));
        const spread = 0.55 - row * 0.2;
        pin.rotation.set(Math.PI / 2 + Math.sin(a) * spread, 0, 0);
        pin.rotation.y = Math.cos(a) * spread;
        pin.position.set(Math.cos(a) * 0.004, Math.sin(a) * 0.004, -0.068);
        pin.material = steel;
      }
    }
  }

  setColors(cloth: string, base: string) {
    const c = Color3.FromHexString(cloth);
    this.cloth.diffuseColor = c;
    this.back.diffuseColor = c.scale(0.5);
    const b = Color3.FromHexString(base);
    this.belly.diffuseColor = b;
    this.belly.emissiveColor = b.scale(0.18);
  }

  setEnabled(v: boolean) {
    this.node.setEnabled(v);
  }
}
