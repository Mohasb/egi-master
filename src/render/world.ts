import {
  Engine,
  Scene,
  Vector3,
  Vector2,
  Color3,
  Color4,
  HemisphericLight,
  DirectionalLight,
  PointLight,
  MeshBuilder,
  StandardMaterial,
  ShaderMaterial,
  Mesh,
  TransformNode,
  FreeCamera,
  Camera,
  GlowLayer,
  DefaultRenderingPipeline,
  ImageProcessingConfiguration,
  VertexData,
  type AbstractMesh,
} from '@babylonjs/core';
import { SkyMaterial } from '@babylonjs/materials/sky';
import type { Conditions } from '../sim/conditions';
import type { Spot } from '../sim/spot';
import { onshoreWind } from '../sim/activity';
import { Rng, clamp, lerp, smoothstep } from '../sim/rng';

export type Quality = 'alta' | 'baja';

const SEA_VS = `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float time;
uniform float waveAmp;
uniform vec2 windDir;
varying vec3 vWorld;
varying vec3 vNormal;

void addWave(vec2 p, vec2 d, float amp, float len, float spd, inout float h, inout vec2 g) {
  float k = 6.2831853 / len;
  float f = k * dot(d, p) - time * spd * k;
  h += amp * sin(f);
  g += amp * k * d * cos(f);
}

void main() {
  vec4 wp = world * vec4(position, 1.0);
  vec2 p = wp.xz;
  float h = 0.0;
  vec2 g = vec2(0.0);
  vec2 w = normalize(windDir + vec2(0.0001));
  vec2 w2 = normalize(vec2(w.x * 0.8 - w.y * 0.6, w.x * 0.6 + w.y * 0.8));
  vec2 w3 = normalize(vec2(w.x * 0.8 + w.y * 0.6, -w.x * 0.6 + w.y * 0.8));
  addWave(p, w, waveAmp, 14.0, 1.6, h, g);
  addWave(p, w2, waveAmp * 0.6, 7.5, 1.2, h, g);
  addWave(p, w3, waveAmp * 0.45, 4.3, 0.9, h, g);
  addWave(p, vec2(0.0, -1.0), waveAmp * 0.5, 22.0, 2.0, h, g);
  // Junto al muelle el agua está más quieta.
  float calm = smoothstep(0.0, 8.0, p.y);
  h *= calm;
  g *= calm;
  wp.y += h;
  vWorld = wp.xyz;
  vNormal = normalize(vec3(-g.x, 1.0, -g.y));
  gl_Position = viewProjection * wp;
}`;

const SEA_FS = `
precision highp float;
varying vec3 vWorld;
varying vec3 vNormal;
uniform vec3 camPos;
uniform float time;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 moonDir;
uniform float moonI;
uniform vec3 deepColor;
uniform vec3 skyColor;
uniform vec3 fogColor;
uniform float fogDensity;
uniform vec4 lamps[4];
uniform vec3 lampColor;

void main() {
  vec3 n = normalize(vNormal);
  n = normalize(n + vec3(sin(vWorld.x * 2.3 + time * 1.7) * 0.035 + sin(vWorld.z * 5.1 - time * 2.3) * 0.02, 0.0,
                         cos(vWorld.z * 2.9 + time * 1.3) * 0.035 + cos(vWorld.x * 4.7 + time * 2.1) * 0.02));
  vec3 v = normalize(camPos - vWorld);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec3 col = mix(deepColor, skyColor, clamp(fres * 0.9 + 0.05, 0.0, 1.0));
  // Brillo del sol y camino de luz.
  vec3 hs = normalize(sunDir + v);
  float sunUp = smoothstep(-0.05, 0.05, sunDir.y);
  col += sunColor * (pow(max(dot(n, hs), 0.0), 220.0) * 3.0 + pow(max(dot(n, hs), 0.0), 18.0) * 0.12) * sunUp;
  // Reflejo de la luna.
  vec3 hm = normalize(moonDir + v);
  col += vec3(0.75, 0.82, 1.0) * pow(max(dot(n, hm), 0.0), 140.0) * moonI * 1.6;
  // Farolas: halo sobre el agua y reflejo alargado.
  for (int i = 0; i < 4; i++) {
    vec3 lp = lamps[i].xyz;
    float I = lamps[i].w;
    vec3 L = lp - vWorld;
    float d = length(L.xz);
    col += lampColor * I * 0.45 / (1.0 + d * d * 0.05);
    vec3 hl = normalize(normalize(L) + v);
    col += lampColor * I * pow(max(dot(n, hl), 0.0), 70.0) * 1.4;
  }
  float dist = length(camPos - vWorld);
  float f = 1.0 - exp(-pow(dist * fogDensity, 2.0));
  col = mix(col, fogColor, clamp(f, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}`;

interface Gull {
  node: TransformNode;
  wl: Mesh;
  wr: Mesh;
  cx: number;
  cz: number;
  r: number;
  h: number;
  speed: number;
  phase: number;
}

/** Dirección en la escena para un rumbo de brújula (el pescador mira a spot.facing = +z). */
export function bearingDir(spot: Spot, bearing: number, elevationDeg = 0): Vector3 {
  const rel = ((bearing - spot.facing) * Math.PI) / 180;
  const e = (elevationDeg * Math.PI) / 180;
  return new Vector3(Math.cos(e) * Math.sin(rel), Math.sin(e), Math.cos(e) * Math.cos(rel));
}

export class World {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly camera: FreeCamera;
  readonly glow: GlowLayer;
  private sky: SkyMaterial;
  private nightMat: StandardMaterial;
  private starMat: StandardMaterial;
  private moon: Mesh;
  private moonMat: StandardMaterial;
  private sun: DirectionalLight;
  private hemi: HemisphericLight;
  private lampLights: PointLight[] = [];
  private lampBulbs: StandardMaterial[] = [];
  private lampPos: Vector3[] = [];
  private seaMat: ShaderMaterial;
  private clouds: { mesh: TransformNode; mats: StandardMaterial }[] = [];
  private cloudMat: StandardMaterial;
  private gulls: Gull[] = [];
  private boats: { node: TransformNode; phase: number }[] = [];
  private lighthouse: { mat: StandardMaterial; period: number; offset: number; color: Color3 }[] = [];
  private coastLights: StandardMaterial;
  private farBoat: TransformNode;
  private pipeline: DefaultRenderingPipeline | null = null;
  private t = 0;
  waveAmp = 0.1;
  fogColor = new Color3(0.6, 0.7, 0.8);

  constructor(canvas: HTMLCanvasElement, readonly spot: Spot, quality: Quality) {
    this.engine = new Engine(canvas, true, { stencil: true, powerPreference: 'high-performance' }, true);
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, quality === 'alta' ? 2 : 1.25));
    const scene = new Scene(this.engine);
    this.scene = scene;
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.0028;

    this.camera = new FreeCamera('cam', new Vector3(1.6, 4.2, -4.5), scene);
    this.camera.minZ = 0.05;
    this.camera.maxZ = 2200;
    this.fitCamera();

    this.hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
    this.sun = new DirectionalLight('sun', new Vector3(0, -1, 1), scene);

    this.glow = new GlowLayer('glow', scene, { blurKernelSize: 32 });
    this.glow.intensity = 0.8;

    // Cielo.
    const skyBox = MeshBuilder.CreateBox('sky', { size: 1800 }, scene);
    this.sky = new SkyMaterial('skyMat', scene);
    this.sky.backFaceCulling = false;
    this.sky.useSunPosition = true;
    this.sky.turbidity = 6;
    this.sky.rayleigh = 2;
    this.sky.mieCoefficient = 0.005;
    this.sky.mieDirectionalG = 0.85;
    this.sky.luminance = 1;
    this.sky.fogEnabled = false;
    skyBox.material = this.sky;
    skyBox.infiniteDistance = true;

    const dome = MeshBuilder.CreateSphere('night', { diameter: 1700, segments: 16, sideOrientation: Mesh.BACKSIDE }, scene);
    this.nightMat = new StandardMaterial('nightMat', scene);
    this.nightMat.disableLighting = true;
    this.nightMat.emissiveColor = new Color3(0.01, 0.018, 0.05);
    this.nightMat.fogEnabled = false;
    dome.material = this.nightMat;
    dome.infiniteDistance = true;

    this.starMat = this.makeStars();
    this.moonMat = new StandardMaterial('moonMat', scene);
    this.moonMat.disableLighting = true;
    this.moonMat.emissiveColor = new Color3(0.95, 0.93, 0.85);
    this.moonMat.fogEnabled = false;
    this.moon = MeshBuilder.CreateDisc('moon', { radius: 14, tessellation: 24 }, scene);
    this.moon.material = this.moonMat;
    this.moon.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.moon.infiniteDistance = true;
    this.glow.addIncludedOnlyMesh(this.moon);

    this.seaMat = this.makeSea();
    this.buildPort();
    this.buildBreakwaters();
    this.buildLamps();
    this.buildBoats();
    this.buildCoast();
    this.cloudMat = new StandardMaterial('cloud', scene);
    this.cloudMat.disableLighting = true;
    this.cloudMat.fogEnabled = false;
    this.buildClouds();
    this.buildGulls();
    this.farBoat = this.buildFarBoat();
    this.coastLights = this.buildCoastLights();

    if (quality === 'alta') {
      const p = new DefaultRenderingPipeline('post', true, scene, [this.camera]);
      p.fxaaEnabled = true;
      p.bloomEnabled = true;
      p.bloomThreshold = 0.7;
      p.bloomWeight = 0.35;
      p.bloomKernel = 48;
      p.imageProcessingEnabled = true;
      p.imageProcessing.toneMappingEnabled = true;
      p.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
      p.imageProcessing.contrast = 1.12;
      p.imageProcessing.exposure = 1.2;
      p.imageProcessing.vignetteEnabled = true;
      p.imageProcessing.vignetteWeight = 1.4;
      this.pipeline = p;
    }

    window.addEventListener('resize', () => {
      this.engine.resize();
      this.fitCamera();
    });
  }

  fitCamera() {
    const aspect = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight());
    if (aspect < 1) {
      this.camera.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
      this.camera.fov = 1.0;
    } else {
      this.camera.fovMode = Camera.FOVMODE_VERTICAL_FIXED;
      // En horizontal la pantalla es baja: algo más de campo para no tener al pescador encima.
      this.camera.fov = aspect > 1.6 ? 1.0 : 0.85;
    }
  }

  private mat(name: string, c: Color3, spec = 0.05): StandardMaterial {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = c;
    m.specularColor = new Color3(spec, spec, spec);
    return m;
  }

  // ---------------------------------------------------------------- construcción

  private makeStars(): StandardMaterial {
    const rng = new Rng(42);
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < 900; i++) {
      const az = rng.range(0, Math.PI * 2);
      const el = Math.asin(rng.range(0.03, 1));
      const r = 800;
      positions.push(Math.cos(el) * Math.sin(az) * r, Math.sin(el) * r, Math.cos(el) * Math.cos(az) * r);
      indices.push(i);
    }
    const stars = new Mesh('stars', this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.applyToMesh(stars);
    const m = new StandardMaterial('starMat', this.scene);
    m.disableLighting = true;
    m.emissiveColor = new Color3(1, 1, 1);
    m.pointsCloud = true;
    m.pointSize = 2;
    m.fogEnabled = false;
    m.alpha = 0;
    stars.material = m;
    stars.infiniteDistance = true;
    stars.alphaIndex = 10;
    return m;
  }

  private makeSea(): ShaderMaterial {
    const sea = MeshBuilder.CreateGround('sea', { width: 1400, height: 900, subdivisions: 180 }, this.scene);
    sea.position.z = 440;
    const m = new ShaderMaterial(
      'seaMat',
      this.scene,
      { vertexSource: SEA_VS, fragmentSource: SEA_FS },
      {
        attributes: ['position'],
        uniforms: ['world', 'viewProjection', 'time', 'waveAmp', 'windDir', 'camPos', 'sunDir', 'sunColor', 'moonDir', 'moonI', 'deepColor', 'skyColor', 'fogColor', 'fogDensity', 'lamps', 'lampColor'],
      },
    );
    m.backFaceCulling = false;
    sea.material = m;
    return m;
  }

  private buildPort() {
    const s = this.scene;
    const quay = MeshBuilder.CreateBox('quay', { width: 160, height: 6, depth: 40 }, s);
    quay.position.set(0, -1, -20);
    quay.material = this.mat('concrete', new Color3(0.62, 0.6, 0.56));
    const kerb = MeshBuilder.CreateBox('kerb', { width: 160, height: 0.25, depth: 0.6 }, s);
    kerb.position.set(0, 2.12, -0.3);
    kerb.material = this.mat('kerb', new Color3(0.78, 0.76, 0.72));
    // Defensa de goma y franja de algas junto al agua.
    const algae = MeshBuilder.CreateBox('algae', { width: 160, height: 0.5, depth: 0.05 }, s);
    algae.position.set(0, 0.05, 0.01);
    algae.material = this.mat('algae', new Color3(0.13, 0.2, 0.12));
    const bollardMat = this.mat('bollard', new Color3(0.15, 0.16, 0.18), 0.3);
    for (const x of [-30, -15, 12, 28, 44]) {
      const b = MeshBuilder.CreateCylinder('bollard', { height: 0.6, diameterTop: 0.5, diameterBottom: 0.35, tessellation: 10 }, s);
      b.position.set(x, 2.3, -0.8);
      b.material = bollardMat;
    }
  }

  private buildBreakwaters() {
    const s = this.scene;
    const rng = new Rng(7);
    const rockMat = this.mat('rock', new Color3(0.45, 0.43, 0.4), 0.08);
    const base = MeshBuilder.CreateBox('rockBase', { size: 1 }, s);
    base.material = rockMat;
    base.isVisible = false;
    const place = (x0: number, z0: number, x1: number, z1: number, n: number) => {
      for (let i = 0; i < n; i++) {
        const k = i / n;
        const r = base.createInstance('rock' + i);
        r.position.set(lerp(x0, x1, k) + rng.range(-3, 3), rng.range(-0.5, 1.6), lerp(z0, z1, k) + rng.range(-3, 3));
        const sc = rng.range(1.6, 3.4);
        r.scaling.set(sc, sc * rng.range(0.6, 1), sc * rng.range(0.7, 1.2));
        r.rotation.set(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
      }
    };
    place(-48, 0, -40, 110, 160); // escollera izquierda
    place(-40, 110, -10, 125, 50);
    place(70, 0, 55, 135, 150); // escollera derecha
    place(55, 135, 30, 140, 40);

    const mkLight = (x: number, z: number, color: Color3, band: Color3, period: number, offset: number) => {
      const tower = MeshBuilder.CreateCylinder('lh', { height: 7, diameterTop: 1.3, diameterBottom: 1.8, tessellation: 12 }, s);
      tower.position.set(x, 4.5, z);
      tower.material = this.mat('lhw', new Color3(0.92, 0.92, 0.9));
      const b = MeshBuilder.CreateCylinder('lhb', { height: 1.6, diameter: 1.85, tessellation: 12 }, s);
      b.position.set(x, 3.5, z);
      b.material = this.mat('lhb', band);
      const lamp = MeshBuilder.CreateSphere('lhl', { diameter: 0.9, segments: 8 }, s);
      lamp.position.set(x, 8.4, z);
      const m = new StandardMaterial('lhm', s);
      m.disableLighting = true;
      m.emissiveColor = color;
      lamp.material = m;
      this.glow.addIncludedOnlyMesh(lamp);
      this.lighthouse.push({ mat: m, period, offset, color });
    };
    mkLight(-12, 124, new Color3(0.2, 1, 0.3), new Color3(0.1, 0.55, 0.2), 4, 0);
    mkLight(32, 139, new Color3(1, 0.2, 0.15), new Color3(0.7, 0.12, 0.1), 5, 1.3);
  }

  private buildLamps() {
    const s = this.scene;
    const poleMat = this.mat('pole', new Color3(0.2, 0.22, 0.25), 0.3);
    for (const x of [-24, -8, 8, 24]) {
      const pole = MeshBuilder.CreateCylinder('pole', { height: 7, diameterTop: 0.12, diameterBottom: 0.22, tessellation: 8 }, s);
      pole.position.set(x, 5.5, -1.2);
      pole.material = poleMat;
      const arm = MeshBuilder.CreateBox('arm', { width: 0.1, height: 0.1, depth: 1.2 }, s);
      arm.position.set(x, 8.9, -0.7);
      arm.material = poleMat;
      const head = MeshBuilder.CreateBox('head', { width: 0.5, height: 0.2, depth: 0.7 }, s);
      head.position.set(x, 8.85, -0.2);
      head.material = poleMat;
      const bulb = MeshBuilder.CreateBox('bulb', { width: 0.4, height: 0.05, depth: 0.55 }, s);
      bulb.position.set(x, 8.73, -0.2);
      const bm = new StandardMaterial('bulbm', s);
      bm.disableLighting = true;
      bm.emissiveColor = new Color3(1, 0.75, 0.4);
      bulb.material = bm;
      this.glow.addIncludedOnlyMesh(bulb);
      this.lampBulbs.push(bm);
      this.lampPos.push(new Vector3(x, 8.6, -0.2));
      if (Math.abs(x) < 10) {
        const pl = new PointLight('lamp', new Vector3(x, 8.4, 0), s);
        pl.diffuse = new Color3(1, 0.72, 0.42);
        pl.specular = new Color3(0.3, 0.2, 0.1);
        pl.range = 28;
        this.lampLights.push(pl);
      }
    }
  }

  private buildBoats() {
    const s = this.scene;
    const rng = new Rng(11);
    const hullColors = [new Color3(0.9, 0.9, 0.88), new Color3(0.15, 0.35, 0.6), new Color3(0.75, 0.2, 0.15), new Color3(0.2, 0.5, 0.4)];
    const white = this.mat('boatw', new Color3(0.93, 0.93, 0.9));
    const wood = this.mat('wood', new Color3(0.45, 0.3, 0.18));
    for (let i = 0; i < 6; i++) {
      const node = new TransformNode('boat' + i, s);
      const hull = MeshBuilder.CreateCapsule('hull', { radius: 0.9, height: 6, tessellation: 8, subdivisions: 2 }, s);
      hull.rotation.x = Math.PI / 2;
      hull.scaling.set(1, 1, 0.55);
      hull.position.y = 0.05;
      hull.material = this.mat('hull' + i, rng.pick(hullColors), 0.2);
      hull.parent = node;
      const deck = MeshBuilder.CreateBox('deck', { width: 1.5, height: 0.1, depth: 5 }, s);
      deck.position.y = 0.45;
      deck.material = wood;
      deck.parent = node;
      if (rng.chance(0.6)) {
        const cab = MeshBuilder.CreateBox('cab', { width: 1.1, height: 0.9, depth: 1.4 }, s);
        cab.position.set(0, 0.9, -0.6);
        cab.material = white;
        cab.parent = node;
      }
      if (rng.chance(0.5)) {
        const mast = MeshBuilder.CreateCylinder('mast', { height: rng.range(5, 9), diameter: 0.08, tessellation: 6 }, s);
        mast.position.set(0, 3.5, 0.6);
        mast.material = white;
        mast.parent = node;
      }
      node.position.set(32 + (i % 3) * 3.2, 0, 6 + Math.floor(i / 3) * 8 + rng.range(-1, 1));
      node.rotation.y = rng.range(-0.15, 0.15);
      this.boats.push({ node, phase: rng.range(0, 6) });
    }
  }

  private buildCoast() {
    const s = this.scene;
    const rng = new Rng(3);
    const m = this.mat('mount', new Color3(0.35, 0.38, 0.36), 0);
    const add = (x: number, z: number, h: number, r: number) => {
      const c = MeshBuilder.CreateCylinder('mnt', { height: h, diameterTop: 0, diameterBottom: r, tessellation: 6 }, s);
      c.position.set(x, h / 2 - 2, z);
      c.rotation.y = rng.range(0, 3);
      c.scaling.z = rng.range(0.6, 1.2);
      c.material = m;
    };
    // Cabo a la izquierda y costa lejana.
    for (let i = 0; i < 14; i++) add(-180 - i * 30 + rng.range(-10, 10), 150 + i * 28, rng.range(30, 90), rng.range(80, 150));
    for (let i = 0; i < 8; i++) add(320 + i * 40, 380 + i * 25, rng.range(40, 120), rng.range(120, 200));
  }

  private buildCoastLights(): StandardMaterial {
    const s = this.scene;
    const rng = new Rng(5);
    const m = new StandardMaterial('townLights', s);
    m.disableLighting = true;
    m.emissiveColor = new Color3(1, 0.8, 0.5);
    m.alpha = 0;
    const base = MeshBuilder.CreateSphere('tl', { diameter: 1.2, segments: 3 }, s);
    base.material = m;
    base.isVisible = false;
    for (let i = 0; i < 120; i++) {
      const k = rng.next();
      const inst = base.createInstance('tl' + i);
      inst.position.set(lerp(-160, -480, k) + rng.range(-15, 15), rng.range(0.5, 12), lerp(130, 460, k) + rng.range(-15, 15));
    }
    return m;
  }

  private buildFarBoat(): TransformNode {
    const s = this.scene;
    const node = new TransformNode('farBoat', s);
    const hull = MeshBuilder.CreateBox('fb', { width: 1.6, height: 1, depth: 7 }, s);
    hull.material = this.mat('fbm', new Color3(0.85, 0.85, 0.82));
    hull.parent = node;
    const light = MeshBuilder.CreateSphere('fbl', { diameter: 0.7, segments: 4 }, s);
    const lm = new StandardMaterial('fblm', s);
    lm.disableLighting = true;
    lm.emissiveColor = new Color3(1, 0.95, 0.8);
    light.material = lm;
    light.position.y = 3;
    light.parent = node;
    this.glow.addIncludedOnlyMesh(light);
    node.position.set(-200, 0.4, 330);
    return node;
  }

  private buildClouds() {
    const s = this.scene;
    const rng = new Rng(21);
    for (let i = 0; i < 16; i++) {
      const node = new TransformNode('cloud' + i, s);
      const n = 3 + Math.floor(rng.next() * 4);
      for (let j = 0; j < n; j++) {
        const p = MeshBuilder.CreateSphere('cp', { diameter: rng.range(25, 50), segments: 3 }, s);
        p.scaling.y = 0.45;
        p.position.set(j * rng.range(14, 22) - n * 8, rng.range(-3, 4), rng.range(-8, 8));
        p.material = this.cloudMat;
        p.parent = node;
      }
      node.position.set(rng.range(-700, 700), rng.range(90, 170), rng.range(150, 750));
      this.clouds.push({ mesh: node, mats: this.cloudMat });
    }
  }

  private buildGulls() {
    const s = this.scene;
    const rng = new Rng(9);
    const m = this.mat('gull', new Color3(0.95, 0.95, 0.95));
    for (let i = 0; i < 5; i++) {
      const node = new TransformNode('gull' + i, s);
      const body = MeshBuilder.CreateCapsule('gb', { radius: 0.12, height: 0.7, tessellation: 6 }, s);
      body.rotation.x = Math.PI / 2;
      body.material = m;
      body.parent = node;
      const wl = MeshBuilder.CreateBox('gwl', { width: 0.8, height: 0.02, depth: 0.25 }, s);
      wl.setPivotPoint(new Vector3(0.4, 0, 0));
      wl.position.x = -0.4;
      wl.material = m;
      wl.parent = node;
      const wr = MeshBuilder.CreateBox('gwr', { width: 0.8, height: 0.02, depth: 0.25 }, s);
      wr.setPivotPoint(new Vector3(-0.4, 0, 0));
      wr.position.x = 0.4;
      wr.material = m;
      wr.parent = node;
      this.gulls.push({ node, wl, wr, cx: rng.range(-30, 30), cz: rng.range(20, 60), r: rng.range(10, 25), h: rng.range(10, 22), speed: rng.range(0.25, 0.45), phase: rng.range(0, 6) });
    }
  }

  // ---------------------------------------------------------------- actualización

  update(dt: number, c: Conditions) {
    this.t += dt;
    const t = this.t;
    const spot = this.spot;
    const day = 1 - c.night;
    const tw = c.twilight;

    const sunDir = bearingDir(spot, c.sunAzimuth, c.sunElevation);
    const moonAz = (c.sunAzimuth + 180 + (0.5 - c.moonPhase) * 360 + 360) % 360;
    const moonEl = clamp(-c.sunElevation * 0.8 + 10, -30, 70);
    const moonDir = bearingDir(spot, moonAz, moonEl);
    const moonUp = smoothstep(-2, 6, moonEl);

    // Cielo y luz.
    this.sky.sunPosition = sunDir.scale(100);
    // En este shader, MENOS luminancia = cielo más brillante. Al atardecer lo aclaramos un poco.
    this.sky.luminance = 0.6 + 0.4 * smoothstep(0, 0.5, Math.max(0, Math.sin((c.sunElevation * Math.PI) / 180)));
    this.sky.turbidity = 9 + 8 * c.cloud;
    this.nightMat.alpha = clamp(c.night * 1.05 - 0.05, 0, 0.97);
    this.starMat.alpha = clamp((c.night - 0.6) * 2.5, 0, 1) * (1 - c.cloud * 0.8);
    this.moon.position = moonDir.scale(780);
    this.moonMat.alpha = moonUp * (0.25 + 0.75 * c.night);
    this.moonMat.emissiveColor = new Color3(0.95, 0.93, 0.85).scale(0.35 + 0.65 * c.moonIllum);

    const sinEl = Math.max(0, Math.sin((c.sunElevation * Math.PI) / 180));
    const warm = new Color3(1, 0.55, 0.3);
    const white = new Color3(1, 0.97, 0.92);
    const sunCol = Color3.Lerp(warm, white, smoothstep(0, 0.45, sinEl));
    this.sun.direction = sunDir.scale(-1);
    this.sun.diffuse = sunCol;
    this.sun.intensity = smoothstep(-0.02, 0.2, sinEl) * 1.5 * (1 - c.cloud * 0.5);

    const dayHorizon = new Color3(0.66, 0.76, 0.86);
    const sunsetHorizon = new Color3(0.95, 0.55, 0.35);
    const nightHorizon = new Color3(0.03, 0.05, 0.11);
    let horizon = Color3.Lerp(nightHorizon, dayHorizon, day);
    horizon = Color3.Lerp(horizon, sunsetHorizon, tw * 0.55 * (1 - c.cloud * 0.5));
    horizon = Color3.Lerp(horizon, new Color3(0.55, 0.57, 0.6).scale(0.3 + 0.7 * day), c.cloud * 0.4);
    this.fogColor = horizon;
    this.scene.fogColor = horizon;
    this.scene.clearColor = new Color4(horizon.r, horizon.g, horizon.b, 1);
    this.scene.fogDensity = 0.0022 + (1 - c.clarity) * 0.001 + c.cloud * 0.0008;

    const moonLight = 0.12 + 0.25 * c.moonIllum * moonUp;
    this.hemi.intensity = 0.25 + 0.55 * day + moonLight * c.night;
    this.hemi.diffuse = Color3.Lerp(new Color3(0.35, 0.42, 0.65), new Color3(0.85, 0.88, 0.95), day);
    this.hemi.groundColor = Color3.Lerp(new Color3(0.05, 0.05, 0.1), new Color3(0.35, 0.32, 0.3), day);

    // Farolas: se encienden al anochecer.
    const lampsOn = smoothstep(0.35, 0.65, c.night);
    for (const pl of this.lampLights) pl.intensity = lampsOn * 1.6;
    for (const bm of this.lampBulbs) bm.emissiveColor = new Color3(1, 0.75, 0.4).scale(0.15 + 0.85 * lampsOn);
    const lampArr: number[] = [];
    for (const p of this.lampPos) lampArr.push(p.x, p.y, p.z, lampsOn);
    this.coastLights.alpha = lampsOn;

    for (const l of this.lighthouse) {
      const ph = ((t + l.offset) % l.period) / l.period;
      const on = ph < 0.15 ? 1 : 0.05;
      l.mat.emissiveColor = l.color.scale(on * (0.3 + 0.7 * lampsOn));
    }

    // Mar.
    this.waveAmp = clamp(0.05 + onshoreWind(c, spot) * 0.012 + c.windKn * 0.004, 0.04, 0.45);
    const windTo = bearingDir(spot, (c.windFrom + 180) % 360);
    const deep = Color3.Lerp(new Color3(0.01, 0.025, 0.05), new Color3(0.04, 0.22, 0.3), day * (0.5 + 0.5 * c.clarity));
    const sm = this.seaMat;
    sm.setFloat('time', t);
    sm.setFloat('waveAmp', this.waveAmp);
    sm.setVector2('windDir', new Vector2(windTo.x, windTo.z));
    sm.setVector3('camPos', this.camera.globalPosition);
    sm.setVector3('sunDir', sunDir);
    sm.setColor3('sunColor', sunCol.scale(1 - c.cloud * 0.7));
    sm.setVector3('moonDir', moonDir);
    sm.setFloat('moonI', c.moonIllum * moonUp * c.night * (1 - c.cloud * 0.7));
    sm.setColor3('deepColor', deep);
    sm.setColor3('skyColor', Color3.Lerp(horizon, new Color3(0.4, 0.55, 0.7), day * 0.3));
    sm.setColor3('fogColor', horizon);
    sm.setFloat('fogDensity', this.scene.fogDensity);
    sm.setArray4('lamps', lampArr);
    sm.setColor3('lampColor', new Color3(1, 0.68, 0.35));

    // Nubes.
    const cloudCol = Color3.Lerp(new Color3(0.08, 0.09, 0.13), new Color3(0.97, 0.97, 0.97), day);
    this.cloudMat.emissiveColor = Color3.Lerp(cloudCol, new Color3(1, 0.62, 0.48), tw * 0.6);
    this.cloudMat.alpha = 0.35 + 0.6 * c.cloud;
    const cloudSpeed = 0.6 + c.windKn * 0.25;
    const visibleClouds = Math.round(4 + c.cloud * 12);
    this.clouds.forEach((cl, i) => {
      cl.mesh.setEnabled(i < visibleClouds);
      cl.mesh.position.x += windTo.x * cloudSpeed * dt;
      cl.mesh.position.z += windTo.z * cloudSpeed * dt;
      if (cl.mesh.position.x > 750) cl.mesh.position.x = -750;
      if (cl.mesh.position.x < -750) cl.mesh.position.x = 750;
      if (cl.mesh.position.z > 800) cl.mesh.position.z = 120;
      if (cl.mesh.position.z < 120) cl.mesh.position.z = 800;
    });

    // Gaviotas (de día).
    const gullsOn = day > 0.35;
    for (const g of this.gulls) {
      g.node.setEnabled(gullsOn);
      if (!gullsOn) continue;
      const a = t * g.speed + g.phase;
      g.node.position.set(g.cx + Math.cos(a) * g.r, g.h + Math.sin(a * 0.7) * 2, g.cz + Math.sin(a) * g.r);
      g.node.rotation.y = -a;
      g.node.rotation.z = 0.25;
      const flap = Math.sin(t * 7 + g.phase) * 0.5 * (Math.sin(t * 0.5 + g.phase) > 0 ? 1 : 0.15);
      g.wl.rotation.z = flap;
      g.wr.rotation.z = -flap;
    }

    // Barcas amarradas meciéndose.
    for (const b of this.boats) {
      b.node.position.y = Math.sin(t * 1.1 + b.phase) * this.waveAmp * 0.6;
      b.node.rotation.z = Math.sin(t * 0.9 + b.phase) * 0.04;
      b.node.rotation.x = Math.sin(t * 0.7 + b.phase * 2) * 0.02;
    }
    // Barco faenando a lo lejos.
    this.farBoat.position.x += dt * 1.5;
    if (this.farBoat.position.x > 260) this.farBoat.position.x = -260;
    this.farBoat.position.y = 0.4 + Math.sin(t) * 0.2;
  }

  render() {
    this.scene.render();
  }

  addGlow(m: AbstractMesh) {
    this.glow.addIncludedOnlyMesh(m as Mesh);
  }

  get hasPost(): boolean {
    return this.pipeline !== null;
  }
}
