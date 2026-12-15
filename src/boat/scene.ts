import {
  Engine,
  Scene,
  Vector3,
  Color3,
  Color4,
  HemisphericLight,
  DirectionalLight,
  ShadowGenerator,
  MeshBuilder,
  StandardMaterial,
  ShaderMaterial,
  Mesh,
  VertexBuffer,
  FreeCamera,
  Camera,
  GlowLayer,
  DefaultRenderingPipeline,
  ImageProcessingConfiguration,
  DynamicTexture,
  TransformNode,
  type AbstractMesh,
} from '@babylonjs/core';
import { attachContextRecovery } from '../gfxRecovery';
import { MAP, HARBOUR, ISLAND, coastZ, heightAt, depthAt, bottomAt, cliffiness, seaDist } from './coast';
import { buildBoat, type BoatModel } from './boatModel';
import { roundedBox } from '../render/look';
import { Rng, clamp, smoothstep } from '../sim/rng';

const WATER_VS = `
precision highp float;
attribute vec3 position;
attribute float depth;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float time;
varying vec3 vWorld;
varying float vDepth;
void main() {
  vec4 wp = world * vec4(position, 1.0);
  float k = smoothstep(0.5, 6.0, depth);
  wp.y += k * (0.06 * sin(wp.x * 0.21 + time * 1.3) + 0.05 * sin(wp.z * 0.17 - time * 1.1));
  vWorld = wp.xyz;
  vDepth = depth;
  gl_Position = viewProjection * wp;
}`;

const WATER_FS = `
precision highp float;
varying vec3 vWorld;
varying float vDepth;
uniform vec3 camPos;
uniform vec3 sunDir;
uniform vec3 sunCol;
uniform vec3 skyCol;
uniform vec3 fogCol;
uniform float fogDensity;
uniform float time;
uniform float toLinear;
uniform vec3 shallowCol;
uniform vec3 midCol;
uniform vec3 deepCol;

float wave(vec2 p, vec2 d, float f, float s) { return sin(dot(p, d) * f + time * s); }

void main() {
  float d = vDepth;
  if (d <= 0.0) discard;
  vec2 p = vWorld.xz;
  // Normal de olitas (suma de senos) para brillos y reflejos.
  float e = 0.15;
  float h0 = wave(p, vec2(0.8, 0.6), 0.9, 1.7) * 0.5 + wave(p, vec2(-0.5, 0.86), 1.7, 2.3) * 0.3 + wave(p, vec2(0.2, -0.98), 3.1, 3.1) * 0.15;
  float hx = wave(p + vec2(e, 0.0), vec2(0.8, 0.6), 0.9, 1.7) * 0.5 + wave(p + vec2(e, 0.0), vec2(-0.5, 0.86), 1.7, 2.3) * 0.3 + wave(p + vec2(e, 0.0), vec2(0.2, -0.98), 3.1, 3.1) * 0.15;
  float hz = wave(p + vec2(0.0, e), vec2(0.8, 0.6), 0.9, 1.7) * 0.5 + wave(p + vec2(0.0, e), vec2(-0.5, 0.86), 1.7, 2.3) * 0.3 + wave(p + vec2(0.0, e), vec2(0.2, -0.98), 3.1, 3.1) * 0.15;
  vec3 n = normalize(vec3(-(hx - h0) / e * 0.06, 1.0, -(hz - h0) / e * 0.06));
  vec3 v = normalize(camPos - vWorld);
  // Color por profundidad: turquesa en la orilla, azul intenso mar adentro.
  vec3 col = mix(shallowCol, midCol, smoothstep(0.0, 7.0, d));
  col = mix(col, deepCol, smoothstep(7.0, 32.0, d));
  // Cáusticas suaves en lo somero.
  float ca = sin(p.x * 1.3 + time * 0.9 + sin(p.y * 1.1)) * sin(p.y * 1.5 - time * 0.7 + sin(p.x * 0.9));
  col += vec3(0.9, 1.0, 0.95) * pow(max(ca, 0.0), 3.0) * 0.18 * (1.0 - smoothstep(0.5, 6.0, d));
  float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 4.0);
  col = mix(col, skyCol, fres * 0.55);
  vec3 r = reflect(-sunDir, n);
  float sp = pow(max(dot(r, v), 0.0), 160.0);
  col += sunCol * (sp * 1.6 + pow(max(dot(r, v), 0.0), 12.0) * 0.06);
  // Espuma en la orilla: borde que respira y ondas que llegan a la playa.
  float shore = smoothstep(1.1, 0.12, d + 0.28 * sin(time * 1.4 + p.x * 0.13 + p.y * 0.11));
  float ring = smoothstep(0.1, 0.0, abs(fract(d * 0.55 + time * 0.16 + 0.15 * sin(p.x * 0.05)) - 0.5) - 0.38) * smoothstep(2.8, 0.4, d);
  float foam = clamp(shore + ring * 0.55, 0.0, 1.0);
  col = mix(col, vec3(0.97, 0.99, 1.0), foam);
  // Transparencia: se ve el fondo donde hay poca agua.
  float a = mix(0.42, 0.97, smoothstep(0.0, 12.0, d));
  a = max(a, foam * 0.95);
  float dist = length(camPos - vWorld);
  float fd = dist * fogDensity;
  float f = 1.0 - exp(-fd * fd);
  col = mix(col, fogCol, clamp(f, 0.0, 1.0));
  // Con el postproceso activo, los materiales salen en lineal: aquí también.
  col = mix(col, pow(col, vec3(2.2)), toLinear);
  col = clamp(col, 0.0, 32.0);
  gl_FragColor = vec4(col, a);
}`;

const MAXV = 7;


export type CamMode = 'sail' | 'anchor' | 'attract';

export interface BoatPose {
  x: number;
  z: number;
  heading: number; // rad, 0 = norte (+z), + hacia el este
  speed: number;
  roll: number;
}

/** Escena 3D de la costa para el modo barco. */
export class BoatScene {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly camera: FreeCamera;
  readonly boat: BoatModel;
  private sun: DirectionalLight;
  private shadow: ShadowGenerator;
  private water: ShaderMaterial;
  private wake: Mesh;
  private wakePts: { x: number; z: number; t: number; v: number }[] = [];
  private wakeT = 0;
  private bowFoam: Mesh;
  private bowMat: StandardMaterial;
  private boatShadow: Mesh;
  private t = 0;
  private camPos = new Vector3(0, 60, -40);
  private camTgt = new Vector3(0, 0, 0);
  private lighthouseMat!: StandardMaterial;
  private buoys: { node: TransformNode; ph: number }[] = [];
  private pipeline: DefaultRenderingPipeline | null = null;
  private aspect = 1;

  constructor(canvas: HTMLCanvasElement, quality: 'alta' | 'baja', light: boolean) {
    this.engine = new Engine(canvas, true, { stencil: false, powerPreference: light ? 'low-power' : 'high-performance', preserveDrawingBuffer: false }, true);
    // Contexto WebGL perdido: se recupera sin recargar la página (ver gfxRecovery.ts).
    attachContextRecovery(this.engine);
    const dpr = window.devicePixelRatio || 1;
    this.engine.setHardwareScalingLevel(1 / Math.min(dpr, light ? 1 : quality === 'alta' ? 2 : 1.5));
    const scene = new Scene(this.engine);
    this.scene = scene;
    const haze = new Color3(0.78, 0.86, 0.9);
    scene.clearColor = new Color4(haze.r, haze.g, haze.b, 1);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogColor = haze;
    scene.fogDensity = 0.0032;
    scene.ambientColor = new Color3(0.3, 0.3, 0.32);

    this.camera = new FreeCamera('bcam', new Vector3(0, 60, -40), scene);
    this.camera.minZ = 0.5;
    this.camera.maxZ = 1500;

    // Luz de media tarde mediterránea: sol cálido y bajo, cielo azul que rellena.
    const hemi = new HemisphericLight('bhemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 0.62;
    hemi.diffuse = new Color3(0.78, 0.86, 1);
    hemi.groundColor = new Color3(0.42, 0.36, 0.3);
    hemi.specular = new Color3(0, 0, 0);
    const az = (245 * Math.PI) / 180;
    const el = (34 * Math.PI) / 180;
    const toSun = new Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    this.sun = new DirectionalLight('bsun', toSun.scale(-1), scene);
    this.sun.intensity = 1.25;
    this.sun.diffuse = new Color3(1, 0.9, 0.76);
    this.sun.specular = new Color3(1, 0.92, 0.8);
    this.sun.position = toSun.scale(120);
    this.sun.shadowFrustumSize = light ? 70 : 140;
    this.shadow = new ShadowGenerator(light ? 1024 : quality === 'alta' ? 2048 : 1024, this.sun);
    this.shadow.usePercentageCloserFiltering = true;
    this.shadow.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    this.shadow.bias = 0.0015;
    this.shadow.normalBias = 0.02;
    this.shadow.darkness = 0.35;

    const glow = new GlowLayer('bglow', scene, { blurKernelSize: 24, mainTextureRatio: 0.5 });
    glow.intensity = 0.7;

    this.buildTerrain(light);
    this.water = this.buildWater(light);
    this.buildHarbour();
    this.buildVillage();
    this.buildTrees();
    this.buildShoreRocks();
    this.buildBuoys();

    this.boat = buildBoat(scene, 'player');
    for (const m of this.boat.meshes) this.shadow.addShadowCaster(m, false);
    glow.addIncludedOnlyMesh(this.boat.meshes.find((m) => m.name.endsWith('Lamp'))!);

    // Sombra suave del barco sobre el agua (desplazada hacia donde no está el sol).
    const soft = softTex(scene, 'bsoft');
    this.boatShadow = MeshBuilder.CreateGround('boatShadow', { width: 3.2, height: 8 }, scene);
    const bsm = new StandardMaterial('boatShadowM', scene);
    bsm.diffuseColor = new Color3(0, 0.05, 0.1);
    bsm.specularColor = Color3.Black();
    bsm.opacityTexture = soft;
    bsm.alpha = 0.35;
    bsm.disableLighting = true;
    bsm.emissiveColor = new Color3(0.0, 0.06, 0.1);
    this.boatShadow.material = bsm;
    this.boatShadow.position.y = 0.04;

    // Estela: cinta que se abre detrás del barco.
    this.wake = new Mesh('wake', scene);
    const wm = new StandardMaterial('wakeM', scene);
    wm.disableLighting = true;
    wm.emissiveColor = new Color3(1, 1, 1);
    wm.opacityTexture = foamTex(scene, 'wakeTex');
    wm.useAlphaFromDiffuseTexture = false;
    wm.backFaceCulling = false;
    this.wake.material = wm;
    this.wake.hasVertexAlpha = true;
    this.wake.alphaIndex = 10;

    // Espuma de proa.
    this.bowFoam = MeshBuilder.CreateGround('bowFoam', { width: 3.4, height: 4.2 }, scene);
    this.bowMat = new StandardMaterial('bowM', scene);
    this.bowMat.disableLighting = true;
    this.bowMat.emissiveColor = new Color3(1, 1, 1);
    this.bowMat.opacityTexture = soft;
    this.bowMat.alpha = 0;
    this.bowFoam.material = this.bowMat;
    this.bowFoam.alphaIndex = 11;

    if (!light && quality === 'alta') {
      const p = new DefaultRenderingPipeline('bpost', true, scene, [this.camera]);
      p.fxaaEnabled = true;
      p.bloomEnabled = true;
      p.bloomThreshold = 0.8;
      p.bloomWeight = 0.25;
      p.imageProcessingEnabled = true;
      p.imageProcessing.toneMappingEnabled = true;
      p.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
      p.imageProcessing.exposure = 1.15;
      p.imageProcessing.contrast = 1.1;
      p.imageProcessing.vignetteEnabled = true;
      p.imageProcessing.vignetteWeight = 1.2;
      this.pipeline = p;
      this.water.setFloat('toLinear', 1);
    } else {
      scene.imageProcessingConfiguration.toneMappingEnabled = true;
      scene.imageProcessingConfiguration.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
      scene.imageProcessingConfiguration.exposure = 1.15;
      scene.imageProcessingConfiguration.contrast = 1.08;
    }
  }

  // ---------------------------------------------------------------- construcción

  private buildTerrain(light: boolean) {
    const s = this.scene;
    const W = MAP.x1 - MAP.x0 + 260;
    const H = MAP.z1 - MAP.z0 + 220;
    const cx = (MAP.x0 + MAP.x1) / 2;
    const cz = (MAP.z0 + MAP.z1) / 2;
    const sub = light ? 240 : 340;
    const g = MeshBuilder.CreateGround('terrain', { width: W, height: H, subdivisions: sub, updatable: true }, s);
    g.position.set(cx, 0, cz);
    const pos = g.getVerticesData(VertexBuffer.PositionKind)!;
    const n = pos.length / 3;
    const N = sub + 1;
    const sand = new Color3(0.93, 0.84, 0.64);
    const wetSand = new Color3(0.8, 0.72, 0.52);
    const seaSand = new Color3(0.88, 0.8, 0.6);
    const weed = new Color3(0.12, 0.3, 0.17);
    const seaRock = new Color3(0.42, 0.4, 0.34);
    const rock = new Color3(0.66, 0.58, 0.48);
    const rock2 = new Color3(0.55, 0.48, 0.4);
    const scrub = new Color3(0.44, 0.52, 0.29);
    const dry = new Color3(0.74, 0.66, 0.42);
    const pine = new Color3(0.28, 0.4, 0.22);
    // 1) Alturas (una sola evaluación por vértice).
    const hs = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      hs[i] = heightAt(pos[i * 3] + cx, pos[i * 3 + 2] + cz);
      pos[i * 3 + 1] = hs[i];
    }
    // 2) Color del fondo marino por vértice y desenfoque (bordes de pradera suaves, sin dientes).
    let cr = new Float32Array(n);
    let cg = new Float32Array(n);
    let cb = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (hs[i] > 0.05) continue;
      const b = bottomAt(pos[i * 3] + cx, pos[i * 3 + 2] + cz);
      const k = b === 'roca' ? seaRock : b === 'posidonia' ? weed : seaSand;
      cr[i] = k.r;
      cg[i] = k.g;
      cb[i] = k.b;
    }
    for (let pass = 0; pass < 2; pass++) {
      const nr = new Float32Array(n);
      const ng = new Float32Array(n);
      const nb = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        if (hs[i] > 0.05) continue;
        const row = Math.floor(i / N);
        const col = i - row * N;
        let r = 0;
        let gg = 0;
        let bb = 0;
        let w = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const rr = row + dr;
            const cc = col + dc;
            if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
            const j = rr * N + cc;
            if (hs[j] > 0.05) continue;
            r += cr[j];
            gg += cg[j];
            bb += cb[j];
            w++;
          }
        }
        nr[i] = r / w;
        ng[i] = gg / w;
        nb[i] = bb / w;
      }
      cr = nr;
      cg = ng;
      cb = nb;
    }
    // 3) Tierra: mezclas continuas por altura, pendiente y acantilado.
    const dx = W / sub;
    const dz = H / sub;
    const colors = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3] + cx;
      const z = pos[i * 3 + 2] + cz;
      const h = hs[i];
      const nz = 0.5 + 0.5 * Math.sin(x * 0.09 + z * 0.07) * Math.sin(x * 0.031 - z * 0.05);
      let r: number, gg: number, bb: number;
      if (h <= 0.05) {
        const k = 0.9 + 0.2 * nz;
        r = cr[i] * k;
        gg = cg[i] * k;
        bb = cb[i] * k;
      } else {
        const row = Math.floor(i / N);
        const col = i - row * N;
        const hx0 = hs[row * N + Math.max(0, col - 1)];
        const hx1 = hs[row * N + Math.min(N - 1, col + 1)];
        const hz0 = hs[Math.max(0, row - 1) * N + col];
        const hz1 = hs[Math.min(N - 1, row + 1) * N + col];
        const slope = (Math.abs(hx1 - hx0) / (2 * dx) + Math.abs(hz1 - hz0) / (2 * dz)) / 2;
        const cl = cliffiness(x, z);
        const veg = Color3.Lerp(Color3.Lerp(scrub, dry, nz), pine, smoothstep(0.3, 0.9, Math.sin(x * 0.05) * Math.sin(z * 0.06)) * 0.6);
        const rockC = Color3.Lerp(rock, rock2, nz);
        const beach = smoothstep(2.2, 0.6, h) * (1 - smoothstep(0.35, 0.6, cl));
        const rk = Math.max(smoothstep(0.35, 0.8, slope), smoothstep(0.45, 0.75, cl) * smoothstep(18, 10, h));
        let c = Color3.Lerp(veg, rockC, rk);
        c = Color3.Lerp(c, Color3.Lerp(wetSand, sand, smoothstep(0.3, 0.9, h)), beach);
        r = c.r;
        gg = c.g;
        bb = c.b;
      }
      colors[i * 4] = r;
      colors[i * 4 + 1] = gg;
      colors[i * 4 + 2] = bb;
      colors[i * 4 + 3] = 1;
    }
    g.updateVerticesData(VertexBuffer.PositionKind, pos);
    g.setVerticesData(VertexBuffer.ColorKind, colors);
    g.createNormals(true);
    const m = new StandardMaterial('terrainM', s);
    m.diffuseColor = Color3.White();
    m.specularColor = new Color3(0.03, 0.03, 0.03);
    g.material = m;
    g.useVertexColors = true;
    g.receiveShadows = true;
    g.isPickable = false;
    g.freezeWorldMatrix();
  }

  private buildWater(light: boolean): ShaderMaterial {
    const s = this.scene;
    const W = 2400;
    const sub = light ? 220 : 300;
    const w = MeshBuilder.CreateGround('water', { width: W, height: W, subdivisions: sub }, s);
    const cz = (MAP.z0 + MAP.z1) / 2;
    w.position.set(0, 0, cz);
    const pos = w.getVerticesData(VertexBuffer.PositionKind)!;
    const depth = new Float32Array(pos.length / 3);
    for (let i = 0, k = 0; i < pos.length; i += 3, k++) depth[k] = -heightAt(pos[i], pos[i + 2] + cz);
    w.setVerticesData('depth', depth, false, 1);
    const m = new ShaderMaterial(
      'waterM',
      s,
      { vertexSource: WATER_VS, fragmentSource: WATER_FS },
      { attributes: ['position', 'depth'], uniforms: ['world', 'viewProjection', 'time', 'camPos', 'sunDir', 'sunCol', 'skyCol', 'fogCol', 'fogDensity', 'shallowCol', 'midCol', 'deepCol', 'toLinear'], needAlphaBlending: true },
    );
    m.backFaceCulling = false;
    m.setFloat('toLinear', 0);
    m.setColor3('shallowCol', new Color3(0.22, 0.8, 0.8));
    m.setColor3('midCol', new Color3(0.03, 0.5, 0.68));
    m.setColor3('deepCol', new Color3(0.02, 0.22, 0.42));
    m.setColor3('skyCol', new Color3(0.72, 0.86, 0.95));
    m.setColor3('sunCol', new Color3(1, 0.92, 0.78));
    m.setColor3('fogCol', this.scene.fogColor);
    m.setFloat('fogDensity', this.scene.fogDensity);
    m.setVector3('sunDir', this.sun.direction.scale(-1).normalize());
    w.material = m;
    w.alphaIndex = 5;
    w.isPickable = false;
    return m;
  }

  private rockBase(name: string, hexCol: string): Mesh {
    const s = this.scene;
    const base = MeshBuilder.CreateIcoSphere(name, { radius: 1, subdivisions: 3 }, s);
    const pos = base.getVerticesData(VertexBuffer.PositionKind)!;
    for (let i = 0; i < pos.length; i += 3) {
      const n = 1 + 0.16 * Math.sin(pos[i] * 4.1 + pos[i + 1] * 2.3) * Math.cos(pos[i + 2] * 3.7) + 0.06 * Math.sin(pos[i] * 9 + pos[i + 2] * 7);
      pos[i] *= n;
      pos[i + 1] *= n * 0.75;
      pos[i + 2] *= n;
    }
    base.updateVerticesData(VertexBuffer.PositionKind, pos);
    base.createNormals(true);
    const m = new StandardMaterial(name + 'M', s);
    m.diffuseColor = Color3.FromHexString(hexCol);
    m.specularColor = new Color3(0.06, 0.06, 0.06);
    base.material = m;
    base.isVisible = false;
    base.receiveShadows = true;
    return base;
  }

  private buildHarbour() {
    const s = this.scene;
    const rng = new Rng(9);
    const base = this.rockBase('hRock', '#8b8174');
    const cz = coastZ(HARBOUR.x);
    // Dos espigones que abrazan la bocana.
    const arms: [number, number][][] = [
      [
        [HARBOUR.x - 34, cz - 4],
        [HARBOUR.x - 30, cz + 34],
        [HARBOUR.x - 8, cz + 48],
      ],
      [
        [HARBOUR.x + 36, cz - 4],
        [HARBOUR.x + 32, cz + 26],
        [HARBOUR.x + 16, cz + 36],
      ],
    ];
    const walkMat = new StandardMaterial('walkM', s);
    walkMat.diffuseColor = new Color3(0.78, 0.75, 0.7);
    walkMat.specularColor = new Color3(0.05, 0.05, 0.05);
    for (const arm of arms) {
      for (let k = 0; k < arm.length - 1; k++) {
        const [x0, z0] = arm[k];
        const [x1, z1] = arm[k + 1];
        const len = Math.hypot(x1 - x0, z1 - z0);
        const walk = roundedBox('walk', { width: 3.2, height: 2.4, depth: len + 3, radius: 0.35, seg: 3 }, s);
        walk.position.set((x0 + x1) / 2, 0.6, (z0 + z1) / 2);
        walk.rotation.y = Math.atan2(x1 - x0, z1 - z0);
        walk.material = walkMat;
        walk.receiveShadows = true;
        this.shadow.addShadowCaster(walk);
        const n = Math.round(len / 1.3);
        const nx = (z1 - z0) / len;
        const nz = -(x1 - x0) / len;
        for (let i = 0; i < n; i++) {
          for (const side of [-1, 1]) {
            const t = (i + rng.next() * 0.5) / n;
            const off = 2 + rng.range(0, 2.4);
            const r = base.createInstance('hr');
            const sc = rng.range(0.9, 1.7);
            r.position.set(x0 + (x1 - x0) * t + nx * off * side, rng.range(-0.6, 0.4), z0 + (z1 - z0) * t + nz * off * side);
            r.scaling.set(sc, sc * rng.range(0.7, 1), sc * rng.range(0.8, 1.2));
            r.rotation.set(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
            this.shadow.addShadowCaster(r);
          }
        }
      }
    }
    // Faro al final del espigón grande (blanco y rojo, linterna que brilla).
    const [lx, lz] = arms[0][2];
    const white = new StandardMaterial('lhW', s);
    white.diffuseColor = new Color3(0.96, 0.95, 0.92);
    white.specularColor = new Color3(0.2, 0.2, 0.2);
    const red = new StandardMaterial('lhR', s);
    red.diffuseColor = new Color3(0.75, 0.14, 0.12);
    red.specularColor = new Color3(0.2, 0.2, 0.2);
    const tower = MeshBuilder.CreateCylinder('lh', { height: 9, diameterTop: 1.6, diameterBottom: 2.4, tessellation: 32 }, s);
    tower.position.set(lx, 6.2, lz);
    tower.material = white;
    for (const y of [4, 7.4]) {
      const band = MeshBuilder.CreateCylinder('lhb', { height: 1.2, diameterTop: y > 5 ? 1.75 : 2.15, diameterBottom: y > 5 ? 1.85 : 2.25, tessellation: 32 }, s);
      band.position.set(lx, y, lz);
      band.material = red;
    }
    const gallery = MeshBuilder.CreateCylinder('lhg', { height: 0.25, diameter: 2.4, tessellation: 32 }, s);
    gallery.position.set(lx, 10.8, lz);
    gallery.material = red;
    const lantern = MeshBuilder.CreateCylinder('lhl', { height: 1.2, diameter: 1.2, tessellation: 24 }, s);
    lantern.position.set(lx, 11.5, lz);
    this.lighthouseMat = new StandardMaterial('lhL', s);
    this.lighthouseMat.disableLighting = true;
    this.lighthouseMat.emissiveColor = new Color3(1, 0.85, 0.5);
    lantern.material = this.lighthouseMat;
    const cap = MeshBuilder.CreateSphere('lhc', { diameter: 1.5, segments: 16, slice: 0.5 }, s);
    cap.position.set(lx, 12.1, lz);
    cap.material = red;
    for (const m of [tower, gallery, cap]) this.shadow.addShadowCaster(m);
    // Barcas amarradas dentro del puerto.
    for (let i = 0; i < 4; i++) {
      const b = buildBoat(s, 'moored' + i);
      b.root.position.set(HARBOUR.x - 14 + i * 7, 0, cz + 14 + (i % 2) * 4);
      b.root.rotation.y = 0.2 + i * 0.3;
      b.root.scaling.setAll(0.85);
      b.lampMat.emissiveColor = new Color3(0.2, 0.18, 0.15);
      for (const m of b.meshes) this.shadow.addShadowCaster(m);
    }
  }

  /** Pueblo blanco junto al puerto: casas con tejados de teja. */
  private buildVillage() {
    const s = this.scene;
    const rng = new Rng(21);
    const wall = new StandardMaterial('houseW', s);
    wall.diffuseColor = new Color3(0.97, 0.95, 0.9);
    wall.specularColor = new Color3(0.04, 0.04, 0.04);
    const roofM = new StandardMaterial('houseR', s);
    roofM.diffuseColor = new Color3(0.78, 0.38, 0.24);
    roofM.specularColor = new Color3(0.05, 0.05, 0.05);
    const houseT = roundedBox('houseT', { width: 1, height: 1, depth: 1, radius: 0.06, seg: 2 }, s);
    houseT.material = wall;
    houseT.isVisible = false;
    houseT.receiveShadows = true;
    const roofT = MeshBuilder.CreateCylinder('roofT', { height: 1, diameterTop: 0, diameterBottom: 1, tessellation: 4 }, s);
    roofT.rotation.y = Math.PI / 4;
    roofT.bakeCurrentTransformIntoVertices();
    roofT.material = roofM;
    roofT.isVisible = false;
    let n = 0;
    for (let k = 0; k < 140 && n < 46; k++) {
      const x = HARBOUR.x + rng.range(-90, 90);
      const z = coastZ(x) - rng.range(10, 60);
      const h = heightAt(x, z);
      if (h < 0.8 || h > 14) continue;
      const w = rng.range(4, 7);
      const d = rng.range(4, 6.5);
      const ht = rng.range(3, 5.5);
      const yaw = rng.range(-0.15, 0.15);
      const house = houseT.createInstance('h' + n);
      house.position.set(x, h + ht / 2 - 0.3, z);
      house.scaling.set(w, ht, d);
      house.rotation.y = yaw;
      const roof = roofT.createInstance('r' + n);
      roof.position.set(x, h + ht - 0.3 + 0.8, z);
      roof.scaling.set(w * 1.48, 1.6, d * 1.48);
      roof.rotation.y = yaw;
      this.shadow.addShadowCaster(house);
      this.shadow.addShadowCaster(roof);
      n++;
    }
  }

  /** Pinos y matas: copas redondeadas en grupos. */
  private buildTrees() {
    const s = this.scene;
    const rng = new Rng(33);
    const crownM = new StandardMaterial('crownM', s);
    crownM.diffuseColor = new Color3(0.27, 0.42, 0.22);
    crownM.specularColor = new Color3(0.03, 0.03, 0.03);
    const trunkM = new StandardMaterial('trunkM', s);
    trunkM.diffuseColor = new Color3(0.42, 0.3, 0.2);
    const crown = MeshBuilder.CreateSphere('crown', { diameter: 1, segments: 10 }, s);
    crown.material = crownM;
    crown.isVisible = false;
    const trunk = MeshBuilder.CreateCylinder('trunk', { height: 1, diameterTop: 0.6, diameterBottom: 1, tessellation: 8 }, s);
    trunk.material = trunkM;
    trunk.isVisible = false;
    let n = 0;
    for (let k = 0; k < 2500 && n < 260; k++) {
      const x = rng.range(MAP.x0 - 60, MAP.x1 + 60);
      const z = rng.range(MAP.z0 - 60, 60);
      const sd = seaDist(x, z);
      if (sd > -14) continue;
      const h = heightAt(x, z);
      if (Math.abs(x - HARBOUR.x) < 95 && z > coastZ(x) - 65) continue;
      const big = rng.chance(0.55);
      const H = big ? rng.range(6, 9) : rng.range(1.2, 2.2);
      if (big) {
        const t = trunk.createInstance('t' + n);
        t.position.set(x, h + H * 0.35, z);
        t.scaling.set(0.35, H * 0.7, 0.35);
        t.rotation.z = rng.range(-0.15, 0.15);
      }
      for (let c = 0; c < (big ? 3 : 1); c++) {
        const cr = crown.createInstance('c' + n + c);
        const r = big ? rng.range(2.8, 4.2) : rng.range(1.4, 2.6);
        cr.position.set(x + rng.range(-0.8, 0.8), h + (big ? H * 0.72 + c * 0.5 : r * 0.3), z + rng.range(-0.8, 0.8));
        cr.scaling.set(r, r * (big ? 0.42 : 0.6), r);
        this.shadow.addShadowCaster(cr);
      }
      n++;
    }
  }

  /** Piedras al pie de los acantilados y en el islote. */
  private buildShoreRocks() {
    const rng = new Rng(44);
    const base = this.rockBase('sRock', '#9a8c7a');
    let n = 0;
    for (let k = 0; k < 4000 && n < 220; k++) {
      const x = rng.range(MAP.x0, MAP.x1);
      const z = rng.range(-200, MAP.z1 - 100);
      const sd = seaDist(x, z);
      if (Math.abs(sd) > 5 || cliffiness(x, z) < 0.35) continue;
      const r = base.createInstance('sr' + n++);
      const sc = rng.range(1.2, 3.2);
      r.position.set(x, rng.range(-0.8, 0.6), z);
      r.scaling.set(sc, sc * rng.range(0.6, 1), sc * rng.range(0.8, 1.3));
      r.rotation.set(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
      this.shadow.addShadowCaster(r);
    }
    void ISLAND;
  }

  private buildBuoys() {
    const s = this.scene;
    const m = new StandardMaterial('buoyM', s);
    m.diffuseColor = new Color3(0.95, 0.45, 0.12);
    m.specularColor = new Color3(0.3, 0.3, 0.3);
    const pm = new StandardMaterial('buoyP', s);
    pm.diffuseColor = new Color3(0.2, 0.2, 0.22);
    const cz = coastZ(HARBOUR.x);
    for (const [x, z] of [
      [HARBOUR.x - 20, cz + 70],
      [HARBOUR.x + 30, cz + 62],
      [80, 70],
      [-210, 40],
    ]) {
      const node = new TransformNode('buoy', s);
      const ball = MeshBuilder.CreateSphere('bb', { diameter: 1.1, segments: 14 }, s);
      ball.parent = node;
      ball.material = m;
      const pole = MeshBuilder.CreateCylinder('bp', { height: 1.6, diameter: 0.08, tessellation: 8 }, s);
      pole.parent = node;
      pole.position.y = 0.9;
      pole.material = pm;
      const top = MeshBuilder.CreateSphere('bt', { diameter: 0.3, segments: 8 }, s);
      top.parent = node;
      top.position.y = 1.75;
      top.material = m;
      node.position.set(x, 0, z);
      this.shadow.addShadowCaster(ball);
      this.buoys.push({ node, ph: x * 0.1 });
    }
  }

  // ---------------------------------------------------------------- por frame

  /** Modo ligero (portada): menos resolución y sombra más corta. */
  setLight(light: boolean, quality: 'alta' | 'baja') {
    const dpr = window.devicePixelRatio || 1;
    this.engine.setHardwareScalingLevel(1 / Math.min(dpr, light ? 1 : quality === 'alta' ? 2 : 1.5));
    this.sun.shadowFrustumSize = light ? 70 : 140;
    this.resize();
  }

  resize() {
    this.engine.resize();
    const w = this.engine.getRenderWidth();
    const h = Math.max(1, this.engine.getRenderHeight());
    this.aspect = w / h;
    const cam = this.camera;
    if (this.aspect < 1) {
      cam.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
      cam.fov = 0.95;
    } else {
      cam.fovMode = Camera.FOVMODE_VERTICAL_FIXED;
      cam.fov = this.aspect > 1.9 ? 0.72 : 0.8;
    }
  }

  update(dt: number, pose: BoatPose, mode: CamMode, snap = false) {
    this.t += dt;
    const t = this.t;
    this.water.setFloat('time', t);
    this.water.setVector3('camPos', this.camera.globalPosition);
    // Barco: cabeceo y balanceo suaves.
    const b = this.boat.root;
    b.position.set(pose.x, 0.02 + Math.sin(t * 1.6) * 0.05, pose.z);
    b.rotation.set(Math.sin(t * 1.1) * 0.02 - Math.min(0.06, pose.speed * 0.008), pose.heading, pose.roll + Math.sin(t * 1.3) * 0.025);
    const fx = Math.sin(pose.heading);
    const fz = Math.cos(pose.heading);
    this.boatShadow.position.set(pose.x + 1.2, 0.04, pose.z - 0.9);
    this.boatShadow.rotation.y = pose.heading;
    this.bowFoam.position.set(pose.x + fx * 3, 0.06, pose.z + fz * 3);
    this.bowFoam.rotation.y = pose.heading;
    this.bowMat.alpha = clamp((Math.abs(pose.speed) - 0.8) / 5, 0, 0.75);
    this.updateWake(dt, pose);
    for (const by of this.buoys) {
      by.node.position.y = Math.sin(t * 1.4 + by.ph) * 0.12;
      by.node.rotation.z = Math.sin(t * 1.1 + by.ph) * 0.08;
    }
    this.lighthouseMat.emissiveColor = new Color3(1, 0.85, 0.5).scale(0.5 + 0.5 * Math.max(0, Math.sin(t * 1.6)));
    // La sombra sigue al barco.
    this.sun.position = new Vector3(pose.x, 0, pose.z).subtract(this.sun.direction.scale(120));
    this.updateCamera(dt, pose, mode, snap);
  }

  private updateWake(dt: number, pose: BoatPose) {
    this.wakeT += dt;
    const fx = Math.sin(pose.heading);
    const fz = Math.cos(pose.heading);
    const now = this.t;
    if (this.wakeT > 0.1) {
      this.wakeT = 0;
      const lp = this.wakePts[this.wakePts.length - 1];
      // Un salto grande (teletransporte, cambio de modo): se borra la estela.
      if (lp && Math.hypot(lp.x - pose.x, lp.z - pose.z) > 15) this.wakePts.length = 0;
      this.wakePts.push({ x: pose.x - fx * 3.1, z: pose.z - fz * 3.1, t: now, v: Math.abs(pose.speed) });
    }
    const LIFE = 5;
    while (this.wakePts.length && now - this.wakePts[0].t > LIFE) this.wakePts.shift();
    const pts = [...this.wakePts, { x: pose.x - fx * 3.1, z: pose.z - fz * 3.1, t: now, v: Math.abs(pose.speed) }];
    if (pts.length < 2) {
      this.wake.setEnabled(false);
      return;
    }
    this.wake.setEnabled(true);
    const positions: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[Math.min(pts.length - 1, i + 1)];
      const o = pts[Math.max(0, i - 1)];
      let dx = q.x - o.x;
      let dz = q.z - o.z;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const age = now - p.t;
      const w = 0.7 + age * 1.2;
      const a = clamp(1 - age / LIFE, 0, 1) * clamp(p.v / 3, 0, 1) * 0.85;
      positions.push(p.x - dz * w, 0.05, p.z + dx * w, p.x + dz * w, 0.05, p.z - dx * w);
      colors.push(1, 1, 1, a, 1, 1, 1, a);
      uvs.push(0, i * 0.12, 1, i * 0.12);
      if (i > 0) {
        const k = (i - 1) * 2;
        indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    this.wake.setVerticesData(VertexBuffer.PositionKind, positions, true);
    this.wake.setVerticesData(VertexBuffer.ColorKind, colors, true);
    this.wake.setVerticesData(VertexBuffer.UVKind, uvs, true);
    this.wake.setIndices(indices);
  }

  private updateCamera(dt: number, pose: BoatPose, mode: CamMode, snap: boolean) {
    const fx = Math.sin(pose.heading);
    const fz = Math.cos(pose.heading);
    let pos: Vector3;
    let tgt: Vector3;
    const tall = this.aspect < 1;
    if (mode === 'sail') {
      // Vista desde arriba (norte arriba), algo inclinada; se adelanta hacia donde vas.
      const lead = pose.speed * 1.4;
      tgt = new Vector3(pose.x + fx * lead, 0, pose.z + fz * lead + (tall ? 4 : 2));
      pos = tgt.add((tall ? new Vector3(0, 40, -22) : new Vector3(0, 30, -24)).scale(1 + Math.min(1, Math.abs(pose.speed) / MAXV) * 0.35));
    } else if (mode === 'anchor') {
      tgt = new Vector3(pose.x, 0.5, pose.z);
      pos = tgt.add(tall ? new Vector3(-4, 22, -14) : new Vector3(-5, 15, -15));
    } else {
      // Portada: cámara de cine que acompaña al barco por un lado, con la costa de fondo.
      const sway = Math.sin(this.t * 0.07);
      const side = new Vector3(fz, 0, -fx); // a estribor
      const back = tall ? 26 : 20;
      const up = tall ? 17 : 9;
      const lat = (tall ? 9 : 16) * sway;
      pos = new Vector3(pose.x - fx * back + side.x * lat, up, pose.z - fz * back + side.z * lat);
      tgt = new Vector3(pose.x + fx * (tall ? 4 : 8), 1, pose.z + fz * (tall ? 4 : 8));
    }
    const k = snap ? 1 : 1 - Math.exp(-(mode === 'attract' ? 1.2 : 3) * dt);
    this.camPos = Vector3.Lerp(this.camPos, pos, k);
    this.camTgt = Vector3.Lerp(this.camTgt, tgt, k);
    this.camera.position.copyFrom(this.camPos);
    this.camera.setTarget(this.camTgt);
  }

  addCaster(m: AbstractMesh) {
    this.shadow.addShadowCaster(m);
  }

  dispose() {
    this.pipeline?.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}

function softTex(scene: Scene, name: string): DynamicTexture {
  const tex = new DynamicTexture(name, 64, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

/** Espuma de la estela: bordes blancos irregulares y centro más claro. */
function foamTex(scene: Scene, name: string): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 64, height: 128 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 64, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 64; x++) {
      const u = Math.abs(x / 63 - 0.5) * 2; // 0 centro, 1 borde
      const wob = 0.5 + 0.5 * Math.sin(y * 0.1 * Math.PI) * Math.sin(y * 0.05 * Math.PI + x * 0.08);
      const edge = Math.exp(-(((u - 0.8) / 0.16) ** 2)) * (0.75 + 0.25 * wob);
      const mid = 0.12 * (1 - u * u) * (0.7 + 0.3 * wob);
      const a = Math.min(1, edge + mid);
      ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  tex.update();
  tex.hasAlpha = true;
  tex.wrapV = 1;
  return tex;
}

export { depthAt };
