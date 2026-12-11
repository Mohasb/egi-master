import { Scene, Vector3, Quaternion, Color3, MeshBuilder, StandardMaterial, Mesh, TransformNode, DynamicTexture } from '@babylonjs/core';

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
    const hor = new Vector3(windTo.x, 0, windTo.z).normalize();
    const d = hor.scale(0.2 + 0.8 * s).add(new Vector3(0, -(1 - s) * 0.95, 0)).normalize();
    const side = new Vector3(-hor.z, 0, hor.x);
    const up = Vector3.Cross(d, side).normalize();
    const upSign = up.y < 0 ? -1 : 1;
    const freq = 3 + kn * 0.45;
    const amp = 0.05 + 0.1 * s;
    for (let i = 0; i <= this.cols; i++) {
      const k = i / this.cols;
      const wave = Math.sin(t * freq - k * 5.5) * amp * k * this.len;
      const p = this.anchor.add(d.scale(k * this.len)).add(side.scale(wave));
      this.top[i] = p;
      this.bot[i] = p.add(up.scale(-this.height * upSign)).add(new Vector3(0, -this.height * (1 - s) * 0.1, 0));
      if (s < 0.25) this.bot[i] = this.anchor.add(new Vector3(0, -this.height, 0)).add(d.scale(k * this.len)).add(side.scale(wave));
    }
    MeshBuilder.CreateRibbon('', { pathArray: [this.top, this.bot], instance: this.mesh });
  }
}

/** Manga de viento: tubo cónico a rayas que se infla con el viento y apunta a sotavento. */
export class Windsock {
  private segs: Mesh[] = [];
  constructor(scene: Scene, name: string, private anchor: Vector3, private len = 1.6) {
    const red = new StandardMaterial(name + 'r', scene);
    red.diffuseColor = new Color3(0.95, 0.35, 0.1);
    red.emissiveColor = new Color3(0.25, 0.08, 0.02);
    const white = new StandardMaterial(name + 'w', scene);
    white.diffuseColor = new Color3(0.95, 0.95, 0.92);
    white.emissiveColor = new Color3(0.2, 0.2, 0.2);
    const n = 5;
    for (let i = 0; i < n; i++) {
      const r0 = 0.28 * (1 - i * 0.12);
      const r1 = 0.28 * (1 - (i + 1) * 0.12);
      const seg = MeshBuilder.CreateCylinder(name + i, { height: len / n, diameterTop: r0 * 2, diameterBottom: r1 * 2, tessellation: 10, cap: Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE }, scene);
      seg.material = i % 2 ? white : red;
      this.segs.push(seg);
    }
  }

  update(t: number, windTo: Vector3, kn: number) {
    const s = Math.min(1, kn / 15);
    const hor = new Vector3(windTo.x, 0, windTo.z).normalize();
    const n = this.segs.length;
    const segLen = this.len / n;
    let p = this.anchor.clone();
    for (let i = 0; i < n; i++) {
      // Cuanto menos viento, más cae la punta.
      const droop = (1 - s) * (0.6 + i * 0.25) + Math.sin(t * (4 + kn * 0.3) + i) * 0.04 * s;
      const sway = Math.sin(t * 2.1 + i * 0.8) * 0.05 * (0.3 + s);
      const dir = hor.scale(Math.cos(droop)).add(new Vector3(0, -Math.sin(droop), 0)).add(new Vector3(-hor.z, 0, hor.x).scale(sway)).normalize();
      const mid = p.add(dir.scale(segLen / 2));
      const seg = this.segs[i];
      seg.position.copyFrom(mid);
      // El cilindro mira a +y: lo giramos hacia dir.
      if (!seg.rotationQuaternion) seg.rotationQuaternion = new Quaternion();
      Quaternion.FromUnitVectorsToRef(Vector3.Up(), dir, seg.rotationQuaternion);
      p = p.add(dir.scale(segLen));
    }
  }
}

/** Barco de pesca con cabina, mástil y luces de navegación. */
export interface BoatModel {
  node: TransformNode;
  lights: StandardMaterial[];
  flagAnchor: Vector3;
}

export function buildBoatModel(scene: Scene, name: string, hullColor: Color3, size = 1): BoatModel {
  const node = new TransformNode(name, scene);
  const mat = (n: string, c: Color3, spec = 0.1) => {
    const m = new StandardMaterial(name + n, scene);
    m.diffuseColor = c;
    m.specularColor = new Color3(spec, spec, spec);
    return m;
  };
  const hull = MeshBuilder.CreateCapsule(name + 'hull', { radius: 1.1 * size, height: 8 * size, tessellation: 10, subdivisions: 2 }, scene);
  hull.rotation.x = Math.PI / 2;
  hull.scaling.set(1, 1, 0.6);
  hull.position.y = 0.1;
  hull.material = mat('h', hullColor, 0.25);
  hull.parent = node;
  // Franja de flotación.
  const band = MeshBuilder.CreateCapsule(name + 'band', { radius: 1.12 * size, height: 8.05 * size, tessellation: 10 }, scene);
  band.rotation.x = Math.PI / 2;
  band.scaling.set(1, 1, 0.12);
  band.position.y = 0.05;
  band.material = mat('b', new Color3(0.15, 0.15, 0.18));
  band.parent = node;
  const deck = MeshBuilder.CreateBox(name + 'deck', { width: 1.8 * size, height: 0.12, depth: 6.6 * size }, scene);
  deck.position.y = 0.6 * size;
  deck.material = mat('d', new Color3(0.5, 0.35, 0.2));
  deck.parent = node;
  const white = mat('w', new Color3(0.94, 0.94, 0.92));
  const cab = MeshBuilder.CreateBox(name + 'cab', { width: 1.4 * size, height: 1.3 * size, depth: 1.8 * size }, scene);
  cab.position.set(0, 1.3 * size, -0.8 * size);
  cab.material = white;
  cab.parent = node;
  const win = MeshBuilder.CreateBox(name + 'win', { width: 1.42 * size, height: 0.35 * size, depth: 1.2 * size }, scene);
  win.position.set(0, 1.55 * size, -0.7 * size);
  win.material = mat('g', new Color3(0.1, 0.15, 0.2), 0.8);
  win.parent = node;
  const mastH = 4.2 * size;
  const mast = MeshBuilder.CreateCylinder(name + 'mast', { height: mastH, diameter: 0.1 * size, tessellation: 6 }, scene);
  mast.position.set(0, 0.6 * size + mastH / 2, 0.9 * size);
  mast.material = white;
  mast.parent = node;
  // Luces: babor roja, estribor verde y tope blanca.
  const lights: StandardMaterial[] = [];
  const light = (c: Color3, x: number, y: number, z: number) => {
    const l = MeshBuilder.CreateSphere(name + 'l', { diameter: 0.28 * size, segments: 4 }, scene);
    const m = new StandardMaterial(name + 'lm', scene);
    m.disableLighting = true;
    m.emissiveColor = c;
    l.material = m;
    l.position.set(x, y, z);
    l.parent = node;
    lights.push(m);
    return l;
  };
  light(new Color3(1, 0.15, 0.1), -0.75 * size, 1.95 * size, -0.2 * size);
  light(new Color3(0.15, 1, 0.3), 0.75 * size, 1.95 * size, -0.2 * size);
  light(new Color3(1, 0.97, 0.85), 0, 0.6 * size + mastH, 0.9 * size);
  return { node, lights, flagAnchor: new Vector3(0, 0.6 * size + mastH - 0.05, 0.9 * size) };
}
