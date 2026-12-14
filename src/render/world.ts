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
  Frustum,
  Quaternion,
  Matrix,
  PBRMaterial,
  Light,
  ReflectionProbe,
  RenderTargetTexture,
  ShadowGenerator,
  CascadedShadowGenerator,
  CubeMapToSphericalPolynomialTools,
  ColorCurves,
} from '@babylonjs/core';
import { SkyMaterial } from '@babylonjs/materials/sky';
import type { Conditions } from '../sim/conditions';
import type { Spot } from '../sim/spot';
import { onshoreWind } from '../sim/activity';
import { ARMS, WALK_HALF, distToArm } from '../sim/quay';
import { Rng, clamp, lerp, smoothstep } from '../sim/rng';
import { Underwater, type Rope } from './underwater';
import { Flag, Windsock, buildBoatModel, softMaterial, softTexture, type BoatModel } from './props';
import { pbr, roundedBox, setShadowSink, castShadow, bakeInstances } from './look';
import { surfaceMaterial, type SurfKind } from './env/textures';
import { noiseRock, bushMesh, pineMesh, lathe } from './env/shapes';

/** Coordenadas de textura en metros según hacia dónde mira cada cara (fija la transformación en los vértices). */
function worldUV(m: Mesh, tile: number) {
  m.bakeCurrentTransformIntoVertices();
  const p = m.getVerticesData('position')!;
  const n = m.getVerticesData('normal')!;
  const uv: number[] = [];
  for (let i = 0; i < p.length; i += 3) {
    const ax = Math.abs(n[i]);
    const ay = Math.abs(n[i + 1]);
    const az = Math.abs(n[i + 2]);
    if (ay >= ax && ay >= az) uv.push(p[i] / tile, p[i + 2] / tile);
    else if (ax >= az) uv.push(p[i + 2] / tile, p[i + 1] / tile);
    else uv.push(p[i] / tile, p[i + 1] / tile);
  }
  m.setVerticesData('uv', uv);
}

/** alta: PC. media: móviles (sin cascadas de sombra ni HDR, resolución algo menor). baja: móviles justos. */
export type Quality = 'alta' | 'media' | 'baja';
/** Escenario: el puerto o un sitio de costa (cala resguardada o punta rocosa). */
export type SceneKind = 'puerto' | 'cala' | 'punta';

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

/** Móvil o tableta (puntero táctil): algunos efectos se abaratan sin que se note. */
const TOUCH = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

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
uniform vec4 lamps[6];
uniform vec3 lampCols[6];
uniform float transp;
uniform float dayI;
uniform vec3 current;
uniform vec2 seamPt;
uniform vec3 shallowColor;
uniform samplerCube envTex;
uniform float envMix;
uniform vec4 foamSegs[8];
uniform float foamR[8];

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Rizado fino del viento: varias ondas cortas en direcciones distintas, deformadas para que no se vea el patrón.
vec2 ripples(vec2 p, float t, float fade) {
  vec2 g = vec2(0.0);
  p += 0.8 * vec2(sin(p.y * 0.21 + t * 0.15), cos(p.x * 0.19 - t * 0.12));
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float ang = fi * 2.39996 + 0.4;
    vec2 d = vec2(cos(ang), sin(ang));
    float k = 0.9 * pow(1.7, fi);
    float ph = dot(d, p) * k + t * sqrt(9.8 * k) * 0.6 + fi * 1.7;
    float amp = 0.16 / pow(1.45, fi) * mix(1.0, fade, smoothstep(1.0, 4.0, fi));
    g += d * cos(ph) * amp;
  }
  return g;
}

void main() {
  vec3 v = normalize(camPos - vWorld);
  float dist = length(camPos - vWorld);
  float fade = 1.0 / (1.0 + dist * 0.04);
  vec2 rg = ripples(vWorld.xz, time, fade) * (0.55 + 0.45 * fade);
  vec3 n = normalize(normalize(vNormal) + vec3(-rg.x, 0.0, -rg.y) * 0.5);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float fres = clamp(0.02 + 0.98 * pow(1.0 - ndv, 5.0), 0.0, 1.0);
  fres = clamp(mix(fres, pow(1.0 - ndv, 3.0) * 0.9 + 0.05, 0.5), 0.0, 1.0);
  vec3 rdir = reflect(-v, n);
  rdir.y = abs(rdir.y);
  vec3 envC = textureCube(envTex, rdir).rgb;
  vec3 refl = mix(skyColor, envC, envMix);
  // Manchas: el agua no es de un solo color (zonas más verdes, más azules, más oscuras).
  float mottle = sin(vWorld.x * 0.045 + time * 0.03) * sin(vWorld.z * 0.06 - 0.7) + 0.5 * sin(vWorld.x * 0.13 + vWorld.z * 0.09 + 1.3);
  vec3 water = mix(deepColor, shallowColor, clamp(0.35 + mottle * 0.25, 0.0, 1.0) * transp * 1.4);
  // Luz que se mete en el agua (algo más clara en las crestas que miran al sol).
  water *= 0.85 + 0.3 * clamp(dot(n, normalize(sunDir + vec3(0.0, 0.6, 0.0))), 0.0, 1.0) * dayI;
  vec3 col = mix(water, refl, fres);
  // Brillo del sol: reflejo, camino de luz y destellos sueltos (glitter).
  vec3 hs = normalize(sunDir + v);
  float sunUp = smoothstep(-0.05, 0.05, sunDir.y);
  float nh = max(dot(n, hs), 0.0);
  float glit = step(0.86, vnoise(vWorld.xz * 7.0 + vec2(time * 3.1, -time * 2.3))) * pow(nh, 60.0) * 5.0 * fade;
  col += sunColor * (pow(nh, 400.0) * 5.0 + pow(nh, 40.0) * 0.35 + pow(nh, 8.0) * 0.06 + glit) * sunUp;
  // Reflejo de la luna.
  vec3 hm = normalize(moonDir + v);
  col += vec3(0.75, 0.82, 1.0) * pow(max(dot(n, hm), 0.0), 140.0) * moonI * 1.6;
  // Farolas y faros: halo sobre el agua y reflejo alargado.
  for (int i = 0; i < 6; i++) {
    vec3 lp = lamps[i].xyz;
    float I = lamps[i].w;
    vec3 L = lp - vWorld;
    float d = length(L.xz);
    col += lampCols[i] * I * 0.25 / (1.0 + d * d * 0.06);
    vec3 hl = normalize(normalize(L) + v);
    col += lampCols[i] * I * pow(max(dot(n, hl), 0.0), 70.0) * 1.4;
  }
  // Corriente: vetas que avanzan y una línea de espuma (la "costura" donde se junta el pasto).
  float cs = current.z;
  if (cs > 0.02) {
    vec2 cd = current.xy;
    vec2 cp = vec2(-cd.y, cd.x);
    vec2 q = vWorld.xz - seamPt;
    float along = dot(q, cd) - time * cs * 0.6;
    float across = dot(q, cp);
    float wob = sin(along * 0.11) * 2.2 + sin(along * 0.37 + 1.7) * 0.7;
    float streak = smoothstep(0.93, 1.0, sin(across * 0.55 + wob)) * (0.5 + 0.5 * sin(along * 0.09 + across * 0.05));
    float sd = (across - wob * 0.6) / 0.9;
    float seam = exp(-sd * sd) * (0.55 + 0.45 * sin(along * 0.7));
    float k = cs * (0.25 + 0.75 * dayI);
    col += vec3(0.75, 0.8, 0.8) * (streak * 0.12 + seam * 0.3) * k;
  }
  // Espuma donde el agua rompe contra el muelle, la escollera y las piedras.
  float dmin = 100.0;
  for (int i = 0; i < 8; i++) {
    if (foamR[i] > 0.0) {
      vec2 a0 = foamSegs[i].xy;
      vec2 ba = foamSegs[i].zw - a0;
      vec2 pa = vWorld.xz - a0;
      float hh = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
      dmin = min(dmin, length(pa - ba * hh) - foamR[i]);
    }
  }
  float fz = 0.0;
  if (dmin < 4.0) {
    vec2 fp = vWorld.xz;
    float fn = vnoise(fp * 1.6 + vec2(time * 0.25, -time * 0.2)) * 0.6 + vnoise(fp * 4.3 - vec2(time * 0.4, time * 0.3)) * 0.4;
    float band = 1.0 - smoothstep(0.0, 2.2, dmin + (fn - 0.5) * 1.2);
    float lap = 0.55 + 0.45 * sin(dmin * 2.2 - time * 1.4 + fn * 3.0);
    fz = band * smoothstep(0.35, 0.75, fn * lap + band * 0.35);
    col = mix(col, vec3(0.92, 0.95, 0.95) * (0.18 + 0.82 * clamp(dayI + 0.1, 0.0, 1.0)) * (0.8 + 0.2 * sunColor), fz * 0.85);
  }
  float fd = dist * fogDensity;
  float f = 1.0 - exp(-fd * fd);
  col = mix(col, fogColor, clamp(f, 0.0, 1.0));
  // De día y con agua clara se intuye el fondo (más cerca, más transparente).
  float a = 1.0 - transp * (1.0 - fres * 0.8) * exp(-dist * 0.011);
  a = max(a, fz * 0.9);
  // Sin NaN ni valores enormes: en GPUs de móvil un NaN se extiende con el bloom en manchas negras.
  col = clamp(col, 0.0, 32.0);
  gl_FragColor = vec4(col, clamp(a, 0.12, 1.0));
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
  /** Las de la "costura" siguen la corriente cerca de la zona de pesca; las otras planean alto. */
  seam: boolean;
  dive: number; // > 0 mientras se lanza al agua
}

/** Recorrido del barco que entra a puerto: mar abierto → bocana → amarre. */
const TRAFFIC_PATH = [new Vector3(260, 0, 480), new Vector3(60, 0, 220), new Vector3(10, 0, 132), new Vector3(16, 0, 80), new Vector3(30, 0, 42), new Vector3(36, 0, 30)];
const SEAM_PT = new Vector2(2, 27);

/** Dirección en la escena para un rumbo de brújula (el pescador mira a spot.facing = +z). */
export function bearingDir(spot: Spot, bearing: number, elevationDeg = 0): Vector3 {
  const rel = ((bearing - spot.facing) * Math.PI) / 180;
  const e = (elevationDeg * Math.PI) / 180;
  return new Vector3(Math.cos(e) * Math.sin(rel), Math.sin(e), Math.cos(e) * Math.cos(rel));
}

export class World {
  /** Bajos de piedra que asoman (zona prohibida para lanzar). */
  readonly rockZones = [
    { x: -17, z: 21, r: 3.6 },
    { x: 19, z: 33, r: 3.2 },
  ];

  /** ¿Cae en piedras (bajo o escollera) este punto de la superficie? */
  rocksAt(x: number, z: number): boolean {
    if (this.sceneKind === 'cala') return z < 1.5 || Math.abs(x) > 6 + Math.max(0, z - 2) * 0.8;
    if (this.sceneKind === 'punta') return z < 1.5 || this.puntaRocks.some((r) => Math.hypot(x - r.x, z - r.z) < r.r);
    if (this.rockZones.some((r) => Math.hypot(x - r.x, z - r.z) < r.r)) return true;
    // La escollera de los espigones (a sus pies) y el propio muelle.
    if (distToArm(x, z) < WALK_HALF + 4.5) return true;
    return z < 0.5;
  }

  /** Todo lo del puerto (muelle, espigones, farolas, barcas): se oculta en los sitios de costa. */
  private harbour!: TransformNode;
  private shore!: TransformNode;
  private cala!: TransformNode;
  private punta!: TransformNode;
  sceneKind: SceneKind = 'puerto';
  /** Piedras que asoman en la punta (no se puede lanzar ahí). */
  private puntaRocks = [
    { x: -14, z: 18, r: 3 },
    { x: 22, z: 30, r: 3.5 },
  ];

  /** Lo que se crea dentro de fn queda colgando de root (para poder ocultarlo de golpe). */
  private collect(root: TransformNode, fn: () => void) {
    const before = new Set<unknown>([...this.scene.meshes, ...this.scene.transformNodes]);
    fn();
    for (const n of [...this.scene.meshes, ...this.scene.transformNodes]) if (!before.has(n) && n !== root && !n.parent) n.parent = root;
  }

  /** Cambia de escenario: el puerto, una cala o una punta rocosa. spot = el sitio (para orientar sol y viento). */
  setScene(kind: SceneKind, spot: Spot) {
    this.sceneKind = kind;
    this.spot = spot;
    this.harbour.setEnabled(kind === 'puerto');
    this.under.setHarbour(kind === 'puerto');
    this.shore.setEnabled(kind !== 'puerto');
    this.cala.setEnabled(kind === 'cala');
    this.punta.setEnabled(kind === 'punta');
    for (const l of this.lampLights) l.setEnabled(kind === 'puerto');
    this.computeFoam(kind);
  }

  /** Costa sin puerto: suelo de roca y matorral, una laja para el pescador, y una cala o una punta. */
  private buildShores() {
    const s = this.scene;
    const rng = new Rng(77);
    this.shore = new TransformNode('shore', s);
    this.cala = new TransformNode('cala', s);
    this.punta = new TransformNode('punta', s);
    const rockMat = this.surf('shoreRock', 'rock', { color: new Color3(1.0, 0.92, 0.8), level: 1.2 });
    const bases = [0, 1, 2, 3].map((i) => {
      const m = noiseRock(s, 'shoreRockB' + i, 60 + i, { detail: this.quality === 'baja' ? 4 : this.quality === 'media' ? 5 : 6, flat: 0.75, tint: i % 2 ? new Color3(0.78, 0.74, 0.7) : new Color3(1, 1, 1) });
      m.material = rockMat;
      m.isVisible = false;
      m.receiveShadows = true;
      m.parent = this.shore;
      return m;
    });
    const rock = (root: TransformNode, x: number, y: number, z: number, sc: number, d = false) => {
      const r = bases[(d ? 1 : 0) + (rng.chance(0.5) ? 2 : 0)].createInstance('sr');
      r.position.set(x, y, z);
      r.scaling.set(sc * rng.range(0.9, 1.5), sc * rng.range(0.6, 1), sc * rng.range(0.9, 1.4));
      r.rotation.set(rng.range(-0.3, 0.3), rng.range(0, 6.3), rng.range(-0.3, 0.3));
      r.parent = root;
    };
    // Tierra firme detrás (roca y tierra) y la laja donde se pone el pescador.
    const ground = MeshBuilder.CreateBox('shoreGround', { width: 220, height: 6, depth: 60 }, s);
    ground.position.set(0, -1.2, -31);
    worldUV(ground, 6);
    ground.material = this.surf('shoreGroundM', 'rock', { color: new Color3(0.95, 0.8, 0.6), level: 0.8 });
    ground.receiveShadows = true;
    ground.parent = this.shore;
    const slab = roundedBox('slab', { width: 4.5, height: 2.4, depth: 3.2, radius: 0.45, seg: 6 }, s);
    slab.position.set(0, 0.8, -0.9);
    slab.rotation.y = 0.05;
    worldUV(slab, 2.5);
    slab.material = rockMat;
    slab.receiveShadows = true;
    slab.parent = this.shore;
    // Orilla de piedras a lo largo.
    for (let i = 0; i < 90; i++) {
      const x = rng.range(-90, 90);
      if (Math.abs(x) < 2.6) continue;
      rock(this.shore, x, rng.range(-0.6, 0.9), rng.range(-2.5, 0.8), rng.range(1.2, 2.6), rng.chance(0.4));
    }
    // Matorral (lentisco): racimos de bolas con ruido, instanciados; y pinos piñoneros.
    const leaf = this.surf('leafM', 'leaf', { level: 0.6 });
    const bushes = [0, 1, 2].map((i) => {
      const b = bushMesh(s, 'bush' + i, 70 + i);
      b.material = leaf;
      b.isVisible = false;
      b.receiveShadows = true;
      b.parent = this.shore;
      return b;
    });
    for (let i = 0; i < 60; i++) {
      const b = rng.pick(bushes).createInstance('bush');
      const sc = rng.range(0.8, 1.8);
      b.scaling.set(sc, sc * rng.range(0.7, 1), sc);
      b.rotation.y = rng.range(0, 6.3);
      b.position.set(rng.range(-80, 80), 1.85, rng.range(-30, -4));
      b.parent = this.shore;
      if (Math.abs(b.position.x) < 25 && b.position.z > -16) castShadow(b);
    }
    const bark = this.surf('barkM', 'bark', { level: 0.8 });
    for (let i = 0; i < 9; i++) {
      const x = rng.range(-60, 60);
      const z = rng.range(-30, -10);
      const pine = pineMesh(s, 'pine' + i, 90 + i);
      pine.trunk.material = bark;
      pine.crown.material = leaf;
      for (const m of [pine.trunk, pine.crown]) {
        m.position.set(x, 1.8, z);
        m.rotation.y = rng.range(0, 6.3);
        m.parent = this.shore;
        m.receiveShadows = true;
        castShadow(m);
      }
    }
    // Cala: dos brazos de roca que la cierran a los lados.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 46; i++) {
        const k = i / 46;
        const x = side * (13 + k * 32 + rng.range(-2, 2));
        const z = 2 + k * 42 + rng.range(-2, 2);
        rock(this.cala, x, rng.range(-0.6, 0.8), z, rng.range(1.6, 3.2), rng.chance(0.5));
        rock(this.cala, x + side * 4, rng.range(0, 1.8), z - 1, rng.range(2.4, 4), true);
      }
    }
    // Punta: la costa se va hacia atrás a los lados y hay piedras que asoman delante.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 30; i++) {
        const k = i / 30;
        rock(this.punta, side * (8 + k * 40), rng.range(-0.6, 0.9), 1 - k * 14 + rng.range(-2, 2), rng.range(1.4, 3), rng.chance(0.5));
      }
    }
    for (const r of this.puntaRocks) {
      for (let i = 0; i < 9; i++) {
        const a = rng.range(0, Math.PI * 2);
        const d = Math.sqrt(rng.next()) * r.r * 0.8;
        rock(this.punta, r.x + Math.cos(a) * d, rng.range(-0.8, 0.2), r.z + Math.sin(a) * d, rng.range(0.9, 2), true);
      }
    }
    this.shore.setEnabled(false);
    this.cala.setEnabled(false);
    this.punta.setEnabled(false);
  }

  /** Peces, praderas, piedras y cabos bajo el agua. */
  private under!: Underwater;
  /** Cabos de fondeo (posición en superficie) donde se puede enganchar la jibionera. */
  get ropes(): Rope[] {
    return this.sceneKind === 'puerto' ? this.under.ropes : [];
  }
  /** Dónde está el pescador y hacia dónde mira (para que los peces le pasen por delante). */
  setFocus(x: number, z: number, yaw: number) {
    this.under?.setFocus(x, z, yaw);
  }

  /** Profundidad del fondo en un punto de la escena. */
  seabedDepth(x: number, z: number): number {
    const zz = Math.max(0, z);
    return this.spot.depth(Math.min(zz, 70)) + Math.max(0, zz - 70) * 0.05 + 0.35 * Math.sin(x * 0.23 + z * 0.1) + 0.2 * Math.sin(x * 0.7 - z * 0.4);
  }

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
  private cloudMat!: StandardMaterial;
  private cloudShade!: StandardMaterial;
  private lhHalo: StandardMaterial[] = [];
  private lhPos: Vector3[] = [];
  private traffic!: BoatModel;
  private trafficWake!: Mesh;
  private trafficWakeMat!: StandardMaterial;
  private trafficLen = 0;
  private anchored!: BoatModel;
  private flags: Flag[] = [];
  private buoyFlagPole = new Vector3(9, 2.1, 32);
  private buoy!: TransformNode;
  private windsock!: Windsock;
  private jumper!: Mesh;
  private ripple!: Mesh;
  private rippleMat!: StandardMaterial;
  private jump = { t: -1, next: 4, x: 0, z: 0, yaw: 0 };
  /** Dirección de la corriente en la escena (x, z) y su fuerza en nudos. */
  currentDir = new Vector2(1, 0);
  currentKn = 0;
  private gulls: Gull[] = [];
  private boats: { node: TransformNode; phase: number }[] = [];
  private lighthouse: { mat: StandardMaterial; period: number; offset: number; color: Color3 }[] = [];
  private coastLights: StandardMaterial;
  private farBoat: TransformNode;
  private pipeline: DefaultRenderingPipeline | null = null;
  private quality: Quality;
  private texSize: number;
  /** Cielo capturado en un cubemap: da la luz ambiente y los reflejos (sigue la hora del día). */
  private probe!: ReflectionProbe;
  private envT = 99;
  private envPending = 0;
  private shadowGen: ShadowGenerator | null = null;
  private concreteM!: PBRMaterial;
  private rockM!: PBRMaterial;
  private foamSegs: number[] = [];
  private foamR: number[] = [];
  private t = 0;
  waveAmp = 0.1;
  fogColor = new Color3(0.6, 0.7, 0.8);

  constructor(canvas: HTMLCanvasElement, public spot: Spot, quality: Quality) {
    // Sin MSAA en el lienzo (el posproceso ya hace FXAA: serían dos antialias) ni stencil (no se usa):
    // menos memoria y menos trabajo, y se evitan rutas de MSAA problemáticas en iPhone.
    this.engine = new Engine(canvas, false, { stencil: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false }, true);
    // Si el móvil se queda sin memoria gráfica y pierde el contexto, al recuperarlo los materiales
    // quedan en negro: se recarga la página (la partida está guardada).
    this.engine.onContextRestoredObservable.add(() => location.reload());
    this.resMax = Math.min(window.devicePixelRatio || 1, quality === 'alta' ? 2 : quality === 'media' ? 1.5 : 1.25);
    this.resMin = Math.min(this.resMax, quality === 'alta' ? 1 : quality === 'media' ? 0.9 : 0.8);
    this.resRatio = this.resMax;
    this.engine.setHardwareScalingLevel(1 / this.resRatio);
    const scene = new Scene(this.engine);
    this.scene = scene;
    this.quality = quality;
    this.texSize = quality === 'baja' ? 256 : 512;
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.0028;

    this.camera = new FreeCamera('cam', new Vector3(1.6, 4.2, -4.5), scene);
    this.camera.minZ = 0.05;
    this.camera.maxZ = 2200;
    this.fitCamera();

    this.hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
    this.sun = new DirectionalLight('sun', new Vector3(0, -1, 1), scene);
    this.sun.position = new Vector3(0, 60, -40);
    this.setupShadows();
    // Rendimiento: mientras se monta la escena, que los materiales no se marquen "sucios" uno a uno
    // (con cientos de materiales y mallas era un bucle cuadrático de varios segundos al cargar).
    scene.blockMaterialDirtyMechanism = true;
    this.setupPost();

    this.glow = new GlowLayer('glow', scene, { blurKernelSize: 32, mainTextureRatio: TOUCH ? 0.35 : 0.5 });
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
    // El cielo nocturno se dibuja antes que todo lo transparente (si no, tapa halos y nubes).
    dome.alphaIndex = 0;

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

    // Luz ambiente y reflejos a partir del cielo (se vuelve a capturar cada pocos segundos).
    this.probe = new ReflectionProbe('skyProbe', quality === 'alta' ? 128 : 64, scene, true);
    this.probe.renderList!.push(skyBox, dome);
    this.probe.position = new Vector3(0, 3, 0);
    this.probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    scene.environmentTexture = this.probe.cubeTexture;
    this.concreteM = this.surf('concrete', 'concrete', { level: 0.8 });
    this.rockM = this.surf('rock', 'rock', { color: new Color3(0.98, 0.94, 0.86), level: 1.2 });

    this.seaMat = this.makeSea();
    this.harbour = new TransformNode('harbour', scene);
    this.collect(this.harbour, () => {
      this.buildPort();
      this.buildBreakwaters();
      this.buildLamps();
      this.buildBoats();
    });
    this.buildCoast();
    this.buildSeabed();
    this.under = new Underwater(scene, (x, z) => this.seabedDepth(x, z));
    this.buildClouds();
    this.collect(this.harbour, () => {
      this.buildTraffic();
      this.buildWindMarkers();
    });
    this.buildShores();
    this.buildJumper();
    this.buildGulls();
    this.farBoat = this.buildFarBoat();
    this.coastLights = this.buildCoastLights();

    this.bakeStatic();
    scene.blockMaterialDirtyMechanism = false;
    this.setScene(this.sceneKind, spot);

    // El lienzo cambia de tamaño con la ventana y también al salir de la portada (media pantalla).
    const onResize = () => {
      this.engine.resize();
      this.fitCamera();
    };
    window.addEventListener('resize', onResize);
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(onResize).observe(canvas);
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

  /** Material PBR con textura procedural (hormigón, roca, arena, madera, pintura...). */
  private surf(name: string, kind: SurfKind, o: { color?: Color3; u?: number; v?: number; tide?: number; level?: number } = {}): PBRMaterial {
    return surfaceMaterial(this.scene, name, kind, { size: this.texSize, uScale: o.u, vScale: o.v, color: o.color, level: o.level, opts: o.tide !== undefined ? { tide: o.tide } : undefined });
  }

  /** Sombras del sol: en cascada y filtradas en 'alta'; un solo mapa alrededor del pescador en 'baja'. */
  private setupShadows() {
    const sun = this.sun;
    let gen: ShadowGenerator;
    if (this.quality === 'alta' && this.engine.webGLVersion >= 2) {
      const csm = new CascadedShadowGenerator(1024, sun);
      csm.numCascades = 3;
      csm.lambda = 0.8;
      csm.shadowMaxZ = 80;
      csm.stabilizeCascades = true;
      csm.cascadeBlendPercentage = 0.08;
      csm.usePercentageCloserFiltering = true;
      csm.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
      csm.bias = 0.004;
      csm.normalBias = 0.02;
      gen = csm;
    } else {
      const sg = new ShadowGenerator(1024, sun);
      sun.autoUpdateExtends = false;
      sun.autoCalcShadowZBounds = false;
      sun.orthoLeft = -26;
      sun.orthoRight = 26;
      sun.orthoTop = 26;
      sun.orthoBottom = -26;
      sun.shadowMinZ = 1;
      sun.shadowMaxZ = 160;
      if (this.engine.webGLVersion >= 2) {
        sg.usePercentageCloserFiltering = true;
        sg.filteringQuality = ShadowGenerator.QUALITY_LOW;
      } else sg.usePoissonSampling = true;
      sg.bias = 0.003;
      sg.normalBias = 0.02;
      gen = sg;
    }
    gen.transparencyShadow = false;
    this.shadowGen = gen;
    // Rendimiento: cada cascada (o el mapa único) solo dibuja lo que cae dentro de su zona, y nada
    // diminuto (anillas, pinchos de la jibionera...): su sombra no se ve y eran cientos de dibujos.
    const sm = gen.getShadowMap()!;
    const planes = Frustum.GetPlanes(Matrix.Identity());
    const out: AbstractMesh[] = [];
    sm.getCustomRenderList = (layer, list, len) => {
      if (!list) return null;
      const tm = gen instanceof CascadedShadowGenerator ? gen.getCascadeTransformMatrix(layer) : gen.getTransformMatrix();
      if (!tm) return list as AbstractMesh[];
      Frustum.GetPlanesToRef(tm, planes);
      out.length = 0;
      for (let i = 0; i < len; i++) {
        const m = list[i] as AbstractMesh;
        if (!m.isEnabled() || !m.isVisible) continue;
        const bs = m.getBoundingInfo().boundingSphere;
        // En las cascadas lejanas un texel de sombra mide varios cm: lo pequeño no se distingue.
        if (bs.radiusWorld < (layer === 0 ? 0.035 : layer === 1 ? 0.12 : 0.3)) continue;
        // Solo los 4 planos laterales: lo que queda entre el sol y la zona también le da sombra.
        const c = bs.centerWorld;
        const r = bs.radiusWorld;
        if (planes[2].dotCoordinate(c) < -r || planes[3].dotCoordinate(c) < -r || planes[4].dotCoordinate(c) < -r || planes[5].dotCoordinate(c) < -r) continue;
        out.push(m);
      }
      return out;
    };
    setShadowSink((m) => gen.addShadowCaster(m, true));
  }

  /** Posproceso: tono ACES y contraste siempre; nitidez, bloom, viñeta y gradación cálida en 'alta'. */
  private setupPost() {
    const scene = this.scene;
    const alta = this.quality === 'alta';
    // 'media' (móviles): el mismo aspecto pero sin texturas de coma flotante (HDR), que en iPhone
    // gastan mucha memoria y pueden dar manchas negras; bloom más corto.
    const media = this.quality === 'media';
    // (SSAO2 descartado: el mar transparente no entra en el prepass y lo aclaraba mucho; y cuesta en móvil.)
    const p = new DefaultRenderingPipeline('post', alta, scene, [this.camera]);
    p.fxaaEnabled = true;
    p.imageProcessingEnabled = true;
    const ip = p.imageProcessing;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.contrast = 1.18;
    ip.exposure = 1.15;
    if (alta || media) {
      p.bloomEnabled = true;
      p.bloomThreshold = media ? 0.8 : 0.75;
      p.bloomWeight = 0.3;
      // En móvil (pantalla táctil) un desenfoque más corto: se ve casi igual y cuesta la mitad.
      p.bloomKernel = TOUCH || media ? 32 : 64;
      p.bloomScale = 0.5;
      p.sharpenEnabled = true;
      p.sharpen.edgeAmount = 0.22;
      p.sharpen.colorAmount = 1;
      ip.vignetteEnabled = true;
      ip.vignetteWeight = 1.3;
      // Gradación de color: luces cálidas, sombras algo frías (tarde mediterránea).
      const cc = new ColorCurves();
      cc.globalSaturation = 14;
      cc.highlightsHue = 38;
      cc.highlightsDensity = 22;
      cc.highlightsSaturation = 18;
      cc.shadowsHue = 205;
      cc.shadowsDensity = 18;
      cc.shadowsSaturation = 10;
      ip.colorCurvesEnabled = true;
      ip.colorCurves = cc;
    }
    this.pipeline = p;
  }

  /** Vuelve a capturar el cielo y recalcula la luz ambiente difusa (armónicos esféricos). */
  private updateEnv(dt: number) {
    this.envT += dt;
    if (this.envPending > 0) {
      this.envPending--;
      if (this.envPending === 0) {
        const tex = this.probe.cubeTexture;
        const pr = CubeMapToSphericalPolynomialTools.ConvertCubeMapTextureToSphericalPolynomial(tex);
        pr?.then((sp) => {
          if (sp) tex.sphericalPolynomial = sp;
        }).catch(() => {});
      }
      return;
    }
    // Solo se vuelve a capturar cuando el cielo ha cambiado de verdad (la captura y, sobre todo,
    // recalcular la luz ambiente cuestan: lectura de la GPU y todos los materiales a revisar).
    if (this.envT < 2) return;
    const k = this.envKeyNow;
    let diff = 0;
    for (let i = 0; i < k.length; i++) diff = Math.max(diff, Math.abs(k[i] - (this.envKey[i] ?? 99)));
    if (diff > 0.02 || this.envT > 120) {
      this.envT = 0;
      this.envKey = k.slice();
      this.probe.cubeTexture.resetRefreshCounter();
      this.envPending = 2;
    }
  }
  private envKey: number[] = [];
  private envKeyNow: number[] = [];

  /** Dónde rompe la espuma en cada escenario (segmentos x0,z0,x1,z1 y radio de lo que sobresale). */
  private computeFoam(kind: SceneKind) {
    const segs: number[] = [];
    const rr: number[] = [];
    const add = (x0: number, z0: number, x1: number, z1: number, r: number) => {
      segs.push(x0, z0, x1, z1);
      rr.push(r);
    };
    if (kind === 'puerto') {
      add(-80, 0, 80, 0, 0.05);
      for (const arm of ARMS) for (let i = 0; i < arm.pts.length - 1; i++) add(arm.pts[i][0], arm.pts[i][1], arm.pts[i + 1][0], arm.pts[i + 1][1], WALK_HALF + 3.2);
      for (const z of this.rockZones) add(z.x, z.z, z.x, z.z, z.r * 0.75);
    } else if (kind === 'cala') {
      add(-90, -0.2, 90, -0.2, 1.4);
      add(-13, 2, -45, 44, 3.5);
      add(13, 2, 45, 44, 3.5);
    } else {
      add(-90, -0.2, 90, -0.2, 1.4);
      for (const r of this.puntaRocks) add(r.x, r.z, r.x, r.z, r.r * 0.8);
    }
    while (rr.length < 8) {
      segs.push(0, 0, 0, 0);
      rr.push(0);
    }
    this.foamSegs = segs.slice(0, 32);
    this.foamR = rr.slice(0, 8);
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
    stars.alphaIndex = 1;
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
        uniforms: ['world', 'viewProjection', 'time', 'waveAmp', 'windDir', 'camPos', 'sunDir', 'sunColor', 'moonDir', 'moonI', 'deepColor', 'skyColor', 'fogColor', 'fogDensity', 'lamps', 'lampCols', 'transp', 'dayI', 'current', 'seamPt', 'shallowColor', 'envMix', 'foamSegs', 'foamR'],
        samplers: ['envTex'],
      },
    );
    m.backFaceCulling = false;
    m.needAlphaBlending = () => true;
    m.forceDepthWrite = true;
    m.setTexture('envTex', this.probe.cubeTexture);
    m.setFloat('envMix', 0.85);
    sea.material = m;
    return m;
  }


  private buildPort() {
    const s = this.scene;
    const concrete = this.concreteM;
    // Suelo del muelle: losas de hormigón con juntas, manchas y desgaste.
    const top = MeshBuilder.CreateGround('quayTop', { width: 160, height: 39.4, subdivisions: 2 }, s);
    top.position.set(0, 2, -20.3);
    worldUV(top, 4);
    top.material = concrete;
    top.receiveShadows = true;
    // Cara al agua: hormigón con chorretones, la franja mojada y las algas por debajo de la marea.
    const face = MeshBuilder.CreatePlane('quayFace', { width: 160, height: 6 }, s);
    face.position.set(0, -1, 0);
    face.rotation.y = Math.PI;
    face.material = this.surf('quayWall', 'wall', { u: 20, tide: 4 / 6 + 0.02 });
    face.receiveShadows = true;
    const back = MeshBuilder.CreateBox('quay', { width: 160, height: 6, depth: 40 }, s);
    back.position.set(0, -1.02, -20.02);
    back.material = concrete;
    // Bordillo de piedra con canto redondeado (donde se pone el pescador).
    const kerb = roundedBox('kerb', { width: 160, height: 0.25, depth: 0.6, radius: 0.07, seg: 4 }, s);
    kerb.position.set(0, 2.12, -0.3);
    worldUV(kerb, 2);
    kerb.material = this.surf('kerbM', 'concrete', { color: new Color3(1.1, 1.08, 1.04), level: 0.7 });
    kerb.receiveShadows = true;
    // Norays de fundición (perfil de revolución) pintados de negro, con su óxido.
    const iron = this.surf('bollard', 'paint', { color: new Color3(0.06, 0.06, 0.065), level: 0.6 });
    iron.metallic = 0.4;
    const bollardProf: [number, number][] = [[0.001, 0], [0.32, 0], [0.32, 0.05], [0.22, 0.09], [0.17, 0.18], [0.16, 0.36], [0.2, 0.42], [0.27, 0.47], [0.28, 0.53], [0.24, 0.58], [0.12, 0.6], [0.001, 0.61]];
    const bollardXs = [-30, -15, 12, 28, 44, 31, 34.5, 38];
    for (const x of bollardXs) {
      const b = lathe(s, 'bollard', bollardProf, 24);
      const small = x > 30 && x < 40;
      b.scaling.setAll(small ? 0.6 : 1);
      b.position.set(x, 2, -0.95);
      b.material = iron;
      b.receiveShadows = true;
      castShadow(b);
    }
    // Argollas de amarre en la cara del muelle.
    const ringM = pbr(s, 'ringM', new Color3(0.18, 0.13, 0.1), 0.55, 0.7);
    for (const x of [-22, -6, 20, 36]) {
      const r = MeshBuilder.CreateTorus('ring', { diameter: 0.32, thickness: 0.045, tessellation: 20 }, s);
      r.rotation.x = Math.PI / 2 - 0.3;
      r.position.set(x, 1.45, 0.06);
      r.material = ringM;
    }
    // Escalera de pates metálicos bajando al agua.
    const steel = pbr(s, 'ladderM', new Color3(0.45, 0.44, 0.42), 0.45, 0.85);
    const lx = 5.5;
    for (const sx of [-0.25, 0.25]) {
      const rail = MeshBuilder.CreateTube('ladderR', { path: [new Vector3(lx + sx, -1.8, 0.12), new Vector3(lx + sx, 2.0, 0.12), new Vector3(lx + sx, 2.75, -0.05), new Vector3(lx + sx, 2.75, -0.35), new Vector3(lx + sx, 2.25, -0.5)], radius: 0.025, tessellation: 8 }, s);
      rail.material = steel;
      castShadow(rail);
    }
    for (let y = -1.6; y < 2; y += 0.32) {
      const rung = MeshBuilder.CreateCylinder('rung', { height: 0.5, diameter: 0.035, tessellation: 8 }, s);
      rung.rotation.z = Math.PI / 2;
      rung.position.set(lx, y, 0.12);
      rung.material = steel;
    }
    // Neumáticos viejos colgados como defensa.
    const rubber = pbr(s, 'tyreM', new Color3(0.035, 0.035, 0.04), 0.85);
    const ropeM = pbr(s, 'tyreRope', new Color3(0.55, 0.5, 0.4), 0.9);
    for (const x of [-36, -19, 17, 41]) {
      const t = MeshBuilder.CreateTorus('tyre', { diameter: 0.85, thickness: 0.28, tessellation: 28 }, s);
      t.rotation.x = Math.PI / 2;
      t.rotation.y = 0.1;
      t.scaling.y = 1.2;
      t.position.set(x, 0.75, 0.2);
      t.material = rubber;
      castShadow(t);
      const rope = MeshBuilder.CreateTube('tyreR', { path: [new Vector3(x, 1.1, 0.18), new Vector3(x, 1.7, 0.08), new Vector3(x, 2.0, -0.05), new Vector3(x + 0.3, 2.05, -0.5)], radius: 0.02, tessellation: 6 }, s);
      rope.material = ropeM;
    }
  }


  private buildBreakwaters() {
    const s = this.scene;
    const rng = new Rng(7);
    const rockMat = this.rockM;
    // Escollera: varias piedras base (esferas deformadas con caras talladas), instanciadas.
    const bases = [0, 1, 2, 3].map((i) => {
      const b = noiseRock(s, 'rockBase' + i, 11 + i, { detail: this.quality === 'baja' ? 4 : this.quality === 'media' ? 5 : 6, flat: 0.85 });
      b.material = rockMat;
      b.isVisible = false;
      b.receiveShadows = true;
      return b;
    });
    const R = 0.62;
    // Espigones: paseo de hormigón por encima (se puede pescar en ellos) y escollera a los dos lados.
    for (const arm of ARMS) {
      for (let si = 0; si < arm.pts.length - 1; si++) {
        const [x0, z0] = arm.pts[si];
        const [x1, z1] = arm.pts[si + 1];
        const dx = x1 - x0;
        const dz = z1 - z0;
        const len = Math.hypot(dx, dz);
        const walk = roundedBox('walk', { width: WALK_HALF * 2, height: 3, depth: len + WALK_HALF * 2, radius: 0.18, seg: 4 }, s);
        walk.position.set((x0 + x1) / 2, 0.5, (z0 + z1) / 2);
        walk.rotation.y = Math.atan2(dx, dz);
        worldUV(walk, 4);
        walk.material = this.concreteM;
        walk.receiveShadows = true;
        const nx = dz / len;
        const nz = -dx / len;
        const n = Math.round(len * 2.4);
        for (let i = 0; i < n; i++) {
          const k = i / n;
          const side = i % 2 ? 1 : -1;
          const off = WALK_HALF + 0.5 + rng.range(0, 3.4);
          const r = rng.pick(bases).createInstance('rock' + i);
          const sc = rng.range(1.4, 3.0) * R;
          r.position.set(lerp(x0, x1, k) + nx * off * side, rng.range(-0.9, 0.35) - (off - WALK_HALF) * 0.18, lerp(z0, z1, k) + nz * off * side);
          r.scaling.set(sc, sc * rng.range(0.6, 0.95), sc * rng.range(0.7, 1.2));
          r.rotation.set(rng.range(-0.5, 0.5), rng.range(0, 6.3), rng.range(-0.5, 0.5));
        }
      }
    }
    // Bajo de piedras que asoma a media distancia: si lanzas ahí, a las piedras.
    for (const z of this.rockZones) {
      for (let i = 0; i < 16; i++) {
        const r = rng.pick(bases).createInstance('bajo' + i);
        const a = rng.range(0, Math.PI * 2);
        const d = Math.sqrt(rng.next()) * z.r * 0.85;
        const sc = rng.range(1.0, 2.4) * (1 - (d / z.r) * 0.5) * R;
        r.position.set(z.x + Math.cos(a) * d, rng.range(-0.7, 0.1) + sc * 0.4, z.z + Math.sin(a) * d);
        r.scaling.set(sc, sc * rng.range(0.5, 0.9), sc * rng.range(0.8, 1.2));
        r.rotation.set(rng.range(-0.4, 0.4), rng.range(0, 6.3), rng.range(-0.4, 0.4));
      }
    }

    // Faros: torre troncocónica pintada, puerta, balconcillo con barandilla, linterna acristalada y cúpula.
    const white = this.surf('lhWhite', 'paint', { color: new Color3(0.92, 0.92, 0.9), level: 0.5 });
    const steel = pbr(s, 'lhRail', new Color3(0.85, 0.85, 0.82), 0.4, 0.6);
    const glass = pbr(s, 'lhGlass', new Color3(0.05, 0.07, 0.08), 0.05, 0.2);
    glass.alpha = 0.55;
    const darkM = pbr(s, 'lhDoor', new Color3(0.08, 0.1, 0.12), 0.5, 0.3);
    const mkLight = (x: number, z: number, color: Color3, band: Color3, period: number, offset: number) => {
      const y0 = 2;
      const base = lathe(s, 'lhBase', [[0.001, 0], [1.9, 0], [1.9, 0.6], [1.75, 0.75], [0.001, 0.75]], 32);
      base.position.set(x, y0, z);
      base.material = this.concreteM;
      const tower = lathe(s, 'lh', [[0.001, 0], [1.05, 0], [1.0, 1.2], [0.86, 4.0], [0.78, 5.6], [0.95, 5.75], [0.001, 5.75]], 32);
      tower.position.set(x, y0 + 0.7, z);
      tower.material = white;
      tower.receiveShadows = true;
      const bandM = this.surf('lhb' + period, 'paint', { color: band, level: 0.5 });
      const b = lathe(s, 'lhb', [[1.03, 0], [0.97, 1.5], [0.9, 3.2], [0.001, 3.2]], 32, false);
      b.scaling.set(1.01, 1, 1.01);
      b.position.set(x, y0 + 1.3, z);
      b.material = bandM;
      const door = roundedBox('lhDoor', { width: 0.7, height: 1.3, depth: 0.2, radius: 0.08 }, s);
      door.position.set(x, y0 + 1.4, z - 1.02);
      door.material = darkM;
      const gy = y0 + 0.7 + 5.75;
      const deck = MeshBuilder.CreateCylinder('lhDeck', { height: 0.12, diameter: 2.4, tessellation: 32 }, s);
      deck.position.set(x, gy + 0.06, z);
      deck.material = white;
      const rail = MeshBuilder.CreateTorus('lhRail', { diameter: 2.3, thickness: 0.05, tessellation: 40 }, s);
      rail.position.set(x, gy + 0.75, z);
      rail.material = steel;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const post = MeshBuilder.CreateCylinder('lhPost', { height: 0.7, diameter: 0.04, tessellation: 6 }, s);
        post.position.set(x + Math.cos(a) * 1.15, gy + 0.42, z + Math.sin(a) * 1.15);
        post.material = steel;
      }
      const lantern = MeshBuilder.CreateCylinder('lhLan', { height: 1.1, diameter: 1.25, tessellation: 24 }, s);
      lantern.position.set(x, gy + 0.7, z);
      lantern.material = glass;
      const dome = lathe(s, 'lhDome', [[0.72, 0], [0.7, 0.12], [0.55, 0.35], [0.3, 0.55], [0.08, 0.62], [0.08, 0.75], [0.001, 0.8]], 24);
      dome.position.set(x, gy + 1.25, z);
      dome.material = bandM;
      const lamp = MeshBuilder.CreateSphere('lhl', { diameter: 0.7, segments: 16 }, s);
      lamp.position.set(x, 8.4, z);
      const m = new StandardMaterial('lhm', s);
      m.disableLighting = true;
      m.emissiveColor = color;
      lamp.material = m;
      this.glow.addIncludedOnlyMesh(lamp);
      this.lighthouse.push({ mat: m, period, offset, color });
      // Halo grande que se ve desde lejos en cada destello.
      const halo = MeshBuilder.CreatePlane('lhh', { size: 16 }, s);
      halo.position.set(x, 8.4, z);
      halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
      const hm = softMaterial(s, 'lhhm', haloTex, color);
      hm.alpha = 0;
      halo.material = hm;
      this.lhHalo.push(hm);
      this.lhPos.push(new Vector3(x, 8.4, z));
    };
    const haloTex = softTexture(s, 'lhTex', [[0, 1], [0.12, 0.6], [0.4, 0.15], [1, 0]]);
    mkLight(-12, 124, new Color3(0.2, 1, 0.3), new Color3(0.06, 0.4, 0.16), 4, 0);
    mkLight(32, 139, new Color3(1, 0.2, 0.15), new Color3(0.62, 0.08, 0.06), 5, 1.3);
  }


  private buildLamps() {
    const s = this.scene;
    const poleMat = this.surf('pole', 'paint', { color: new Color3(0.12, 0.14, 0.16), level: 0.4 });
    poleMat.metallic = 0.5;
    for (const x of [-24, -8, 8, 24]) {
      // Farola de puerto: fuste de revolución con basa, cuello de cisne y farol.
      const pole = lathe(s, 'pole', [[0.001, 0], [0.2, 0], [0.2, 0.12], [0.15, 0.22], [0.14, 0.9], [0.11, 1.0], [0.085, 1.1], [0.055, 6.7], [0.07, 6.78], [0.001, 6.82]], 20);
      pole.position.set(x, 2, -1.2);
      pole.material = poleMat;
      castShadow(pole);
      const neck: Vector3[] = [];
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * Math.PI * 0.85;
        neck.push(new Vector3(x, 8.6 + Math.sin(a) * 0.35, -1.2 + (1 - Math.cos(a)) * 0.5));
      }
      const arm = MeshBuilder.CreateTube('arm', { path: neck, radius: 0.04, tessellation: 8 }, s);
      arm.material = poleMat;
      castShadow(arm);
      const head = lathe(s, 'head', [[0.001, 0.32], [0.06, 0.3], [0.12, 0.18], [0.3, 0.02], [0.32, -0.02], [0.28, -0.03], [0.001, -0.03]], 24);
      head.position.set(x, 8.75, -0.2);
      head.material = poleMat;
      castShadow(head);
      const bulb = MeshBuilder.CreateSphere('bulb', { diameter: 0.42, segments: 12 }, s);
      bulb.scaling.y = 0.3;
      bulb.position.set(x, 8.71, -0.2);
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
        pl.falloffType = Light.FALLOFF_STANDARD;
        this.lampLights.push(pl);
      }
    }
  }


  private buildBoats() {
    const s = this.scene;
    const rng = new Rng(11);
    const hullColors = [new Color3(0.86, 0.86, 0.84), new Color3(0.08, 0.22, 0.45), new Color3(0.6, 0.1, 0.07), new Color3(0.08, 0.35, 0.28), new Color3(0.86, 0.86, 0.84)];
    const ropeM = pbr(s, 'mooringRope', new Color3(0.6, 0.55, 0.42), 0.9);
    for (let i = 0; i < 6; i++) {
      const size = rng.range(0.62, 0.82);
      const bm = buildBoatModel(s, 'moored' + i, rng.pick(hullColors), size);
      bm.lights.forEach((m) => (m.alpha = 0));
      const node = bm.node;
      const x = 32 + (i % 3) * 3.4;
      const z = 6 + Math.floor(i / 3) * 8 + rng.range(-1, 1);
      node.position.set(x, 0, z);
      node.rotation.y = rng.range(-0.12, 0.12);
      node.getChildMeshes().forEach((m) => castShadow(m));
      this.boats.push({ node, phase: rng.range(0, 6) });
      // Cabo de popa al muelle (las de la primera fila).
      if (i < 3) {
        const a = new Vector3(x + rng.range(-0.3, 0.3), 2.3, -0.95);
        const b = new Vector3(x, 0.55, z - 4 * size + 0.1);
        const path: Vector3[] = [];
        for (let k = 0; k <= 12; k++) {
          const t = k / 12;
          const p = Vector3.Lerp(a, b, t);
          p.y -= Math.sin(t * Math.PI) * 0.6;
          path.push(p);
        }
        const rope = MeshBuilder.CreateTube('mrope', { path, radius: 0.025, tessellation: 6 }, s);
        rope.material = ropeM;
      }
    }
  }


  private buildCoast() {
    const s = this.scene;
    const rng = new Rng(3);
    // Sierra de la costa: lomas redondeadas con ruido (sin conos facetados), verde de pinar y roca.
    const m = pbr(s, 'mount', new Color3(0.2, 0.25, 0.2), 0.95);
    m.environmentIntensity = 0.6;
    const bases = [0, 1, 2].map((i) => {
      const b = noiseRock(s, 'mntBase' + i, 40 + i, { detail: 4, flat: 1, tint: new Color3(1, 1, 1) });
      b.material = m;
      b.isVisible = false;
      return b;
    });
    const add = (x: number, z: number, h: number, r: number) => {
      const c = rng.pick(bases).createInstance('mnt');
      c.position.set(x, -2 - h * 0.15, z);
      c.rotation.y = rng.range(0, 6.3);
      c.scaling.set(r * 0.5, h * 0.9, r * 0.5 * rng.range(0.6, 1.2));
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
    const tex = softTexture(s, 'cloudTex', [[0, 1], [0.35, 0.85], [0.7, 0.3], [1, 0]]);
    this.cloudMat = softMaterial(s, 'cloud', tex, new Color3(1, 1, 1));
    this.cloudShade = softMaterial(s, 'cloudShade', tex, new Color3(0.8, 0.8, 0.85));
    for (let i = 0; i < 18; i++) {
      const node = new TransformNode('cloud' + i, s);
      const n = 6 + Math.floor(rng.next() * 8);
      const w = rng.range(50, 130);
      for (let j = 0; j < n; j++) {
        const k = j / (n - 1) - 0.5;
        const size = rng.range(28, 55) * (1 - Math.abs(k) * 0.7);
        // Base plana y sombreada; las bolas de arriba, más claras.
        const top = rng.chance(0.6);
        const p = MeshBuilder.CreatePlane('cp', { size }, s);
        p.billboardMode = Mesh.BILLBOARDMODE_ALL;
        p.position.set(k * w + rng.range(-6, 6), top ? rng.range(4, 14) * (1 - Math.abs(k)) : rng.range(-3, 2), rng.range(-10, 10));
        p.material = top ? this.cloudMat : this.cloudShade;
        p.parent = node;
      }
      // Rendimiento: cada nube, dos mallas (base sombreada y bolas de arriba) que miran a cámara,
      // en vez de un plano suelto por bola. La base se dibuja antes que la parte de arriba.
      for (const [mat, order] of [[this.cloudShade, 1], [this.cloudMat, 2]] as const) {
        const ps = node.getChildMeshes(true).filter((m) => m.material === mat) as Mesh[];
        if (!ps.length) continue;
        ps.forEach((p) => (p.billboardMode = Mesh.BILLBOARDMODE_NONE));
        const mg = Mesh.MergeMeshes(ps, true, true);
        if (!mg) continue;
        mg.parent = node;
        mg.billboardMode = Mesh.BILLBOARDMODE_ALL;
        mg.alphaIndex = order;
      }
      node.position.set(rng.range(-700, 700), rng.range(90, 170), rng.range(150, 750));
      this.clouds.push({ mesh: node, mats: this.cloudMat });
    }
  }

  /** Fondo bajo el agua del puerto: arena, piedras y manchas de posidonia que se intuyen de día. */
  private buildSeabed() {
    const s = this.scene;
    const spot = this.spot;
    const W = 200;
    const D = 170;
    const nx = 100;
    const nz = 85;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const rng = new Rng(17);
    const sand = new Color3(0.78, 0.71, 0.52);
    const rock = new Color3(0.42, 0.39, 0.33);
    const weed = new Color3(0.1, 0.24, 0.12);
    const waterTint = new Color3(0.05, 0.3, 0.33);
    const kindAt = (x: number, z: number) => spot.bottom(Math.max(0, z + 3 * Math.sin(x * 0.17) + 2 * Math.sin(x * 0.05 + 1)));
    const depthAt = (x: number, z: number) => this.seabedDepth(x, z);
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = -W / 2 + (W * i) / nx;
        const z = -1 + (D * j) / nz;
        const d = depthAt(x, z);
        positions.push(x, -d, z);
        const k = kindAt(x, z);
        let c = k === 'roca' ? rock : k === 'posidonia' ? weed : sand;
        c = c.scale(0.85 + 0.3 * rng.next());
        c = Color3.Lerp(c, waterTint, clamp(d / 13, 0, 0.85));
        // La textura de arena ya tiene su color: el vértice va relativo a ella.
        colors.push(c.r / 0.74, c.g / 0.66, c.b / 0.47, 1);
      }
    }
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i;
        indices.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
      }
    const bed = new Mesh('seabed', s);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.colors = colors;
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    vd.normals = normals;
    vd.applyToMesh(bed);
    // Arena con ondas y grano; el color por vértice (roca, posidonia, profundidad) la tiñe.
    const uv: number[] = [];
    for (let i = 0; i < positions.length; i += 3) uv.push(positions[i] / 5, positions[i + 2] / 5);
    bed.setVerticesData('uv', uv);
    const bm = this.surf('seabedM', 'sand', { level: 0.8 });
    bm.emissiveColor = new Color3(0.05, 0.08, 0.08);
    bm.environmentIntensity = 0.4;
    // Bajo el agua llega menos luz (si no, en HDR el fondo aclara demasiado el mar).
    bm.albedoColor = new Color3(0.55, 0.6, 0.62);
    bed.material = bm;
    bed.useVertexColors = true;
    bed.receiveShadows = true;
    // Las farolas no tiñen el fondo (ya ponen su halo sobre el agua).
    for (const pl of this.lampLights) pl.excludedMeshes.push(bed);

    // Piedras sueltas y matas de posidonia.
    const stoneMat = this.surf('stone', 'rock', { color: new Color3(0.5, 0.62, 0.6), level: 1 });
    const stone = noiseRock(s, 'stone', 31, { detail: 3, flat: 0.8 });
    stone.material = stoneMat;
    stone.isVisible = false;
    const bladeMat = this.mat('blade', new Color3(0.08, 0.22, 0.12));
    bladeMat.backFaceCulling = false;
    const blade = MeshBuilder.CreatePlane('blade', { width: 0.12, height: 1 }, s);
    blade.material = bladeMat;
    // Base de la cinta en el origen: se mece desde el fondo.
    blade.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0));
    this.weedBlades = [];
    for (let n = 0; n < 900; n++) {
      const x = rng.range(-60, 60);
      const z = rng.range(0, 75);
      const k = kindAt(x, z);
      const d = depthAt(x, z);
      if (k === 'roca' && rng.chance(0.5)) {
        const st = stone.createInstance('st' + n);
        const sc = rng.range(0.2, 0.75);
        st.position.set(x, -d + sc * 0.3, z);
        st.scaling.set(sc * rng.range(0.8, 1.4), sc * rng.range(0.5, 0.9), sc * rng.range(0.8, 1.4));
        st.rotation.set(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
      } else if (k === 'posidonia') {
        for (let b = 0; b < 3; b++) {
          const h = rng.range(0.4, 0.9);
          this.weedBlades.push({ x: x + rng.range(-0.3, 0.3), y: -d, z: z + rng.range(-0.3, 0.3), h, yaw: rng.range(0, 3), ph: rng.range(0, 6) });
        }
      }
    }
  }
  private weedBlades: { x: number; y: number; z: number; h: number; yaw: number; ph: number }[] = [];
  private weedHost: Mesh | null = null;
  private weedBuf = new Float32Array(0);
  private weedM = new Matrix();
  private weedQ = new Quaternion();
  private weedS = new Vector3();
  private weedP = new Vector3();

  /** Cintas de posidonia del fondo: todas en una sola malla (thin instances) y meciéndose. */
  private placeWeed(sway: number) {
    const host = this.weedHost;
    if (!host) return;
    const buf = this.weedBuf;
    this.weedBlades.forEach((b, i) => {
      Quaternion.RotationYawPitchRollToRef(b.yaw, Math.sin(this.t * 1.2 + b.ph) * sway, 0, this.weedQ);
      this.weedS.set(1, b.h, 1);
      this.weedP.set(b.x, b.y, b.z);
      Matrix.ComposeToRef(this.weedS, this.weedQ, this.weedP, this.weedM);
      this.weedM.copyToArray(buf, i * 16);
    });
    host.thinInstanceBufferUpdated('matrix');
  }

  /**
   * Rendimiento: las copias estáticas (rocas, piedras, matorral, luces del pueblo, posidonia...)
   * pasan a thin instances; y la posidonia del fondo, a una sola malla que se mece.
   */
  private bakeStatic() {
    const BASES = ['rockBase', 'shoreRockB', 'bush', 'mntBase', 'tl', 'stone', 'mblade', 'boulder'];
    for (const m of [...this.scene.meshes]) {
      if (!(m instanceof Mesh) || m.instances.length < 6 || !BASES.some((b) => m.name.startsWith(b))) continue;
      const hosts = bakeInstances(m);
      for (const h of hosts) h.freezeWorldMatrix();
      if (m.name.startsWith('bush')) hosts.forEach((h) => castShadow(h));
    }
    // Piezas fijas del puerto repetidas (bolardos, argollas, peldaños, neumáticos, farolas, barandillas
    // de los faros...): una malla por material en vez de una por pieza.
    const MERGE = new Set(['lhPost', 'rung', 'bollard', 'ring', 'tyre', 'tyreR', 'pole', 'arm', 'head', 'walk', 'ladderR']);
    const casters = new Set(this.shadowGen?.getShadowMap()?.renderList ?? []);
    const glowOnly = new Set<AbstractMesh>(this.scene.meshes.filter((m) => this.glow.hasMesh(m)));
    const byMat = new Map<unknown, Mesh[]>();
    for (const m of this.harbour.getChildMeshes(true)) {
      if (!(m instanceof Mesh) || !MERGE.has(m.name) || m.getChildren().length || m.instances.length || glowOnly.has(m) || !m.material) continue;
      const g = byMat.get(m.material) ?? [];
      g.push(m);
      byMat.set(m.material, g);
    }
    for (const g of byMat.values()) {
      if (g.length < 2) continue;
      const cast = g.some((m) => casters.has(m));
      const recv = g.some((m) => m.receiveShadows);
      const name = g[0].name;
      const merged = Mesh.MergeMeshes(g, true, true);
      if (!merged) continue;
      merged.name = name;
      merged.parent = this.harbour;
      merged.receiveShadows = recv;
      merged.freezeWorldMatrix();
      if (cast) castShadow(merged);
    }

    // Lo que cuelga directamente del puerto o de la costa no se mueve: matrices congeladas.
    const MOVING = /^(windsock|flag|mrope|lhh|lhl|lhb)/;
    for (const root of [this.harbour, this.shore, this.cala, this.punta])
      for (const m of root.getChildMeshes(true)) if (!MOVING.test(m.name) && !m.billboardMode) {
        m.freezeWorldMatrix();
        m.doNotSyncBoundingInfo = true;
      }
    // El juego no usa el ratón sobre la escena 3D.
    this.scene.skipPointerMovePicking = true;

    const blade = this.scene.getMeshByName('blade') as Mesh | null;
    if (blade && this.weedBlades.length) {
      this.weedBuf = new Float32Array(this.weedBlades.length * 16);
      blade.thinInstanceSetBuffer('matrix', this.weedBuf, 16, false);
      this.weedHost = blade;
      this.placeWeed(0);
      blade.thinInstanceRefreshBoundingInfo(false);
    }
  }

  /** Barco de pesca que entra a puerto, amarra un rato y vuelve a salir. */
  private buildTraffic() {
    const s = this.scene;
    this.traffic = buildBoatModel(s, 'traffic', new Color3(0.2, 0.38, 0.62), 1);
    s.meshes.filter((m) => m.name === 'trafficl').forEach((m) => this.glow.addIncludedOnlyMesh(m as Mesh));
    let len = 0;
    for (let i = 1; i < TRAFFIC_PATH.length; i++) len += Vector3.Distance(TRAFFIC_PATH[i - 1], TRAFFIC_PATH[i]);
    this.trafficLen = len;
    // Estela.
    this.trafficWake = MeshBuilder.CreatePlane('wake', { width: 3, height: 16 }, s);
    this.trafficWake.rotation.x = Math.PI / 2;
    this.trafficWakeMat = softMaterial(s, 'wakeM', softTexture(s, 'wakeTex', [[0, 0.7], [0.5, 0.25], [1, 0]]), new Color3(0.9, 0.95, 0.95), true);
    this.trafficWake.material = this.trafficWakeMat;
  }

  /** Bandera en una barca fondeada, banderín en una boya y manga de viento en la escollera. */
  private buildWindMarkers() {
    const s = this.scene;
    this.anchored = buildBoatModel(s, 'anchored', new Color3(0.85, 0.85, 0.8), 0.7);
    this.anchored.node.position.set(-14, 0, 60);
    s.meshes.filter((m) => m.name === 'anchoredl').forEach((m) => this.glow.addIncludedOnlyMesh(m as Mesh));
    this.flags.push(new Flag(s, 'boatFlag', Vector3.Zero(), new Color3(0.08, 0.08, 0.09), 1.1, 0.65));
    // Boya de fondeo con banderín rojo.
    this.buoy = new TransformNode('buoy', s);
    const ball = MeshBuilder.CreateSphere('buoyB', { diameter: 0.9, segments: 10 }, s);
    ball.scaling.y = 0.8;
    ball.material = this.mat('buoyM', new Color3(0.95, 0.45, 0.1), 0.3);
    ball.parent = this.buoy;
    const pole = MeshBuilder.CreateCylinder('buoyP', { height: 2, diameter: 0.06, tessellation: 6 }, s);
    pole.position.y = 1.05;
    pole.material = this.mat('buoyPm', new Color3(0.2, 0.2, 0.2));
    pole.parent = this.buoy;
    this.buoy.position.set(this.buoyFlagPole.x, 0, this.buoyFlagPole.z);
    this.flags.push(new Flag(s, 'buoyFlag', Vector3.Zero(), new Color3(0.85, 0.12, 0.1), 0.7, 0.4, 6));
    // Manga de viento sobre un mástil al final de la escollera izquierda.
    const mast = MeshBuilder.CreateCylinder('wsMast', { height: 7, diameter: 0.15, tessellation: 8 }, s);
    mast.position.set(-37, 4, 104);
    mast.material = this.mat('wsMastM', new Color3(0.85, 0.85, 0.85));
    this.windsock = new Windsock(s, 'windsock', new Vector3(-37, 7.3, 104), 2.6);
  }

  /** Lisa que salta de vez en cuando y deja una onda en el agua. */
  private buildJumper() {
    const s = this.scene;
    this.jumper = MeshBuilder.CreateCapsule('lisa', { radius: 0.06, height: 0.45, tessellation: 8 }, s);
    this.jumper.material = this.mat('lisaM', new Color3(0.75, 0.8, 0.85), 0.9);
    this.jumper.scaling.set(0.8, 1, 1);
    this.jumper.setEnabled(false);
    this.ripple = MeshBuilder.CreateDisc('ripple', { radius: 1, tessellation: 32 }, s);
    this.ripple.rotation.x = Math.PI / 2;
    this.rippleMat = softMaterial(s, 'rippleM', softTexture(s, 'rippleTex', [[0, 0], [0.6, 0], [0.8, 0.8], [0.9, 0.3], [1, 0]]), new Color3(0.85, 0.9, 0.95), true);
    this.ripple.material = this.rippleMat;
    this.ripple.setEnabled(false);
  }

  private updateJumper(dt: number, day: number) {
    const j = this.jump;
    if (j.t < 0) {
      j.next -= dt;
      if (j.next <= 0) {
        j.t = 0;
        j.x = (Math.random() - 0.5) * 30;
        j.z = 8 + Math.random() * 45;
        j.yaw = Math.random() * 6.28;
      }
      return;
    }
    j.t += dt;
    const air = 0.7;
    const k = j.t / air;
    this.jumper.setEnabled(k < 1);
    if (k < 1) {
      const dx = Math.sin(j.yaw) * 1.2;
      const dz = Math.cos(j.yaw) * 1.2;
      this.jumper.position.set(j.x + dx * k, Math.sin(k * Math.PI) * 0.7 - 0.05, j.z + dz * k);
      this.jumper.rotation.set(Math.PI / 2 - (k - 0.5) * 2.2, j.yaw, 0);
    }
    // Onda: una al salir y otra al caer.
    const rk = j.t / 2.6;
    this.ripple.setEnabled(rk < 1);
    this.ripple.position.set(j.x + Math.sin(j.yaw) * 1.2 * Math.min(1, k), 0.06, j.z + Math.cos(j.yaw) * 1.2 * Math.min(1, k));
    this.ripple.scaling.setAll(0.2 + rk * 1.8);
    this.rippleMat.alpha = (1 - rk) * (0.35 + 0.5 * day);
    if (rk >= 1) {
      j.t = -1;
      j.next = 5 + Math.random() * 14;
    }
  }

  private buildGulls() {
    const s = this.scene;
    const rng = new Rng(9);
    const m = this.mat('gull', new Color3(0.95, 0.95, 0.95));
    for (let i = 0; i < 7; i++) {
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
      const seam = i < 4;
      this.gulls.push({ node, wl, wr, cx: rng.range(-30, 30), cz: rng.range(20, 60), r: seam ? rng.range(2.5, 5) : rng.range(10, 25), h: seam ? rng.range(3.5, 7) : rng.range(10, 22), speed: rng.range(0.25, 0.45), phase: rng.range(0, 6), seam, dive: 0 });
    }
  }

  // ---------------------------------------------------------------- actualización

  // Resolución dinámica: si no llega a ~45 fps se baja un poco la resolución interna (sin tocar
  // efectos) y se recupera cuando sobra. Si bajarla no ayuda (cuello de botella en CPU), se deshace.
  private resMax = 1;
  private resMin = 1;
  private resRatio = 1;
  private resT = 0;
  private resN = 0;
  private resPrev: { ratio: number; fps: number } | null = null;
  private adaptResolution(dt: number) {
    // Los primeros segundos (shaders y texturas aún subiéndose) no cuentan: bajarían la resolución
    // sin motivo. Cada cambio rehace los render targets, así que se mide en tramos largos.
    if (this.t < 6) return;
    this.resT += dt;
    this.resN++;
    if (this.resT < 3) return;
    const fps = this.resN / this.resT;
    this.resT = 0;
    this.resN = 0;
    let r = this.resRatio;
    if (this.resPrev) {
      if (fps < this.resPrev.fps * 1.06) {
        r = this.resPrev.ratio;
        this.resMin = r;
      }
      this.resPrev = null;
    } else if (fps < 45 && r - 0.15 >= this.resMin - 1e-3) {
      this.resPrev = { ratio: r, fps };
      r -= 0.15;
    } else if (fps > 57 && r < this.resMax) r = Math.min(this.resMax, r + 0.1);
    if (r !== this.resRatio) {
      this.resRatio = r;
      this.engine.setHardwareScalingLevel(1 / r);
    }
  }

  update(dt: number, c: Conditions) {
    this.t += dt;
    this.adaptResolution(dt);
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
    this.sun.intensity = smoothstep(-0.02, 0.2, sinEl) * 2.2 * (1 - c.cloud * 0.5);
    this.sun.shadowEnabled = this.sun.intensity > 0.03;
    if (this.shadowGen && !(this.shadowGen instanceof CascadedShadowGenerator)) {
      // Mapa de sombras centrado delante del pescador (lo que se ve de cerca).
      const fw = this.camera.getDirection(Vector3.Forward());
      const focus = new Vector3(this.camera.position.x + fw.x * 14, 1.5, this.camera.position.z + Math.max(4, fw.z * 14));
      this.sun.position = focus.subtract(this.sun.direction.scale(80));
    }
    this.envKeyNow = [sunDir.x, sunDir.y, sunDir.z, this.nightMat.alpha, this.sky.turbidity / 20, this.sky.luminance];
    this.updateEnv(dt);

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
    this.hemi.intensity = 0.18 + 0.32 * day + moonLight * c.night;
    this.hemi.diffuse = Color3.Lerp(new Color3(0.35, 0.42, 0.65), new Color3(0.85, 0.88, 0.95), day);
    this.hemi.groundColor = Color3.Lerp(new Color3(0.05, 0.05, 0.1), new Color3(0.35, 0.32, 0.3), day);

    // Farolas: se encienden al anochecer.
    const lampsOn = smoothstep(0.35, 0.65, c.night) * (this.sceneKind === 'puerto' ? 1 : 0);
    for (const pl of this.lampLights) pl.intensity = lampsOn * 1.6;
    for (const bm of this.lampBulbs) bm.emissiveColor = new Color3(1, 0.75, 0.4).scale(0.15 + 0.85 * lampsOn);
    const lampArr: number[] = [];
    for (const p of this.lampPos) lampArr.push(p.x, p.y, p.z, lampsOn);
    this.coastLights.alpha = smoothstep(0.35, 0.65, c.night);

    const lampCols: number[] = [];
    for (let i = 0; i < 4; i++) lampCols.push(1, 0.68, 0.35);
    this.lighthouse.forEach((l, i) => {
      const ph = ((t + l.offset) % l.period) / l.period;
      // Destello con subida y bajada suaves, mucho más visible de noche.
      const on = smoothstep(0, 0.03, ph) * (1 - smoothstep(0.16, 0.24, ph));
      l.mat.emissiveColor = l.color.scale(0.08 + on * (0.5 + 1.3 * lampsOn));
      this.lhHalo[i].alpha = on * (0.15 + 0.85 * lampsOn);
      const p = this.lhPos[i];
      lampArr.push(p.x, p.y, p.z, on * lampsOn * 0.4);
      lampCols.push(l.color.r, l.color.g, l.color.b);
    });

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
    sm.setArray3('lampCols', lampCols);
    // Agua más clara de día: se intuye el fondo, sobre todo con buena visibilidad.
    // Agua clara del Mediterráneo: se ve el fondo, los peces y las praderas. De noche, algo junto a la luz.
    const transp = clamp(day * (0.34 + 0.34 * c.clarity) * (1 - c.cloud * 0.3) + c.night * 0.1, 0, 0.72);
    sm.setFloat('transp', transp);
    sm.setFloat('dayI', day);
    sm.setColor3('shallowColor', Color3.Lerp(new Color3(0.05, 0.3, 0.32), new Color3(0.12, 0.48, 0.46), c.clarity).scale(0.6 + 0.4 * sinEl));
    const cur = bearingDir(spot, c.currentTo);
    this.currentDir.set(cur.x, cur.z);
    this.currentKn = c.currentKn;
    sm.setVector3('current', new Vector3(cur.x, cur.z, c.currentKn));
    // De noche el cubemap del cielo sale pardo: reflejo del color de cielo calculado.
    sm.setFloat('envMix', 0.85 * smoothstep(0.2, 0.8, day));
    sm.setArray4('foamSegs', this.foamSegs);
    sm.setFloats('foamR', this.foamR);
    sm.setVector2('seamPt', SEAM_PT);

    // Nubes.
    const cloudCol = Color3.Lerp(new Color3(0.08, 0.09, 0.13), new Color3(0.97, 0.97, 0.97), day);
    this.cloudMat.emissiveColor = Color3.Lerp(cloudCol, new Color3(1, 0.62, 0.48), tw * 0.6);
    this.cloudShade.emissiveColor = Color3.Lerp(cloudCol.scale(0.72), new Color3(0.6, 0.38, 0.4), tw * 0.5).add(new Color3(0.02, 0.02, 0.05));
    this.cloudMat.alpha = 0.55 + 0.4 * c.cloud;
    this.cloudShade.alpha = 0.5 + 0.45 * c.cloud;
    const cloudSpeed = 0.6 + c.windKn * 0.25;
    const visibleClouds = Math.round(5 + c.cloud * 13);
    this.clouds.forEach((cl, i) => {
      cl.mesh.setEnabled(i < visibleClouds);
      cl.mesh.position.x += windTo.x * cloudSpeed * dt;
      cl.mesh.position.z += windTo.z * cloudSpeed * dt;
      if (cl.mesh.position.x > 750) cl.mesh.position.x = -750;
      if (cl.mesh.position.x < -750) cl.mesh.position.x = 750;
      if (cl.mesh.position.z > 800) cl.mesh.position.z = 120;
      if (cl.mesh.position.z < 120) cl.mesh.position.z = 800;
    });

    // Gaviotas (de día). Unas planean alto; otras siguen la línea de corriente cerca de la pesca y se lanzan al agua.
    const gullsOn = day > 0.35;
    const cs = c.currentKn;
    const cd = this.currentDir;
    for (const g of this.gulls) {
      g.node.setEnabled(gullsOn);
      if (!gullsOn) continue;
      const a = t * g.speed + g.phase;
      let x: number;
      let y: number;
      let z: number;
      if (g.seam && cs > 0.15) {
        // Van a la deriva a lo largo de la costura de la corriente (y vuelven a empezar).
        const span = 50;
        const u = ((((t * (0.6 + cs) + g.phase * 9) % span) + span) % span) - span / 2;
        const cx = SEAM_PT.x + cd.x * u;
        const cz = SEAM_PT.y + cd.y * u;
        x = cx + Math.cos(a * 1.6) * g.r;
        z = cz + Math.sin(a * 1.6) * g.r;
        y = g.h + Math.sin(a * 1.1) * 0.8;
        if (g.dive <= 0 && Math.random() < dt * 0.06 * cs) g.dive = 1.6;
        g.node.rotation.y = -a * 1.6;
      } else if (g.seam) {
        x = 1 + Math.cos(a) * (g.r + 8);
        z = 30 + Math.sin(a) * (g.r + 8);
        y = g.h + 3 + Math.sin(a * 0.7) * 1.5;
        g.node.rotation.y = -a;
      } else {
        x = g.cx + Math.cos(a) * g.r;
        z = g.cz + Math.sin(a) * g.r;
        y = g.h + Math.sin(a * 0.7) * 2;
        g.node.rotation.y = -a;
      }
      if (g.dive > 0) {
        // Picado: baja casi hasta el agua y remonta.
        g.dive -= dt;
        const k = 1 - g.dive / 1.6;
        y = lerp(y, 0.25, Math.sin(Math.PI * clamp(k, 0, 1)));
      }
      g.node.position.set(x, y, z);
      g.node.rotation.z = g.dive > 0 ? 0 : 0.25;
      g.node.rotation.x = g.dive > 0 ? (g.dive > 0.8 ? 0.7 : -0.5) : 0;
      const flap = g.dive > 0 ? -0.9 : Math.sin(t * 7 + g.phase) * 0.5 * (Math.sin(t * 0.5 + g.phase) > 0 ? 1 : 0.15);
      g.wl.rotation.z = flap;
      g.wr.rotation.z = -flap;
    }

    // Posidonia meciéndose con el mar de fondo y la corriente.
    if (transp > 0.05) {
      const sway = 0.12 + this.waveAmp * 0.6 + cs * 0.15;
      this.placeWeed(sway);
    }

    // Indicadores de viento: banderas y manga.
    const anc = this.anchored.node;
    // Fondeada con la proa al viento, borneando un poco.
    anc.rotation.y = Math.atan2(-windTo.x, -windTo.z) + Math.sin(t * 0.13) * 0.25;
    anc.position.y = Math.sin(t * 1.0 + 2) * this.waveAmp * 0.7;
    anc.rotation.z = Math.sin(t * 0.8) * 0.05;
    const fa = Vector3.TransformCoordinates(this.anchored.flagAnchor, anc.computeWorldMatrix(true));
    this.flags[0].setAnchor(fa);
    this.buoy.position.y = Math.sin(t * 1.4) * this.waveAmp * 0.8;
    this.buoy.rotation.z = Math.sin(t * 1.1) * 0.12;
    this.flags[1].setAnchor(this.buoy.position.add(new Vector3(0, 2.05, 0)));
    for (const fl of this.flags) fl.update(t, windTo, c.windKn);
    this.windsock.update(t, windTo, c.windKn);
    const navOn = 0.1 + 0.9 * lampsOn;
    this.anchored.lights.forEach((m, i) => (m.alpha = i === 2 ? lampsOn : 0));
    this.anchored.lights[2].emissiveColor = new Color3(1, 0.97, 0.85).scale(navOn);
    this.traffic.lights.forEach((m) => (m.alpha = lampsOn));
    this.traffic.lights.forEach((m, i) => (m.emissiveColor = (i === 0 ? new Color3(1, 0.15, 0.1) : i === 1 ? new Color3(0.15, 1, 0.3) : new Color3(1, 0.97, 0.85)).scale(navOn)));

    this.under.update(dt, t, this.waveAmp);
    this.updateTraffic(t);
    this.updateJumper(dt, day);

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

  /** Ciclo del barco: entra (110 s), amarra (60 s), sale (110 s) y desaparece un rato (60 s). */
  private updateTraffic(t: number) {
    const cycle = 340;
    const ph = (t + 40) % cycle;
    let k: number;
    let moving = true;
    let reverse = false;
    if (ph < 110) k = ph / 110;
    else if (ph < 170) {
      k = 1;
      moving = false;
    } else if (ph < 280) {
      k = 1 - (ph - 170) / 110;
      reverse = true;
    } else {
      k = 0;
      moving = false;
    }
    // Frena al acercarse al amarre.
    const e = 1 - (1 - k) * (1 - k);
    const target = e * this.trafficLen;
    let acc = 0;
    let pos = TRAFFIC_PATH[0].clone();
    let dir = TRAFFIC_PATH[1].subtract(TRAFFIC_PATH[0]).normalize();
    for (let i = 1; i < TRAFFIC_PATH.length; i++) {
      const a = TRAFFIC_PATH[i - 1];
      const b = TRAFFIC_PATH[i];
      const l = Vector3.Distance(a, b);
      if (acc + l >= target || i === TRAFFIC_PATH.length - 1) {
        const u = clamp((target - acc) / l, 0, 1);
        pos = Vector3.Lerp(a, b, u);
        // Giro suave cerca de cada vértice.
        const next = TRAFFIC_PATH[Math.min(i + 1, TRAFFIC_PATH.length - 1)];
        const d1 = b.subtract(a).normalize();
        const d2 = next.subtract(b).normalize();
        dir = Vector3.Lerp(d1, d2.lengthSquared() > 0 ? d2 : d1, smoothstep(0.75, 1, u) * 0.5).normalize();
        break;
      }
      acc += l;
    }
    if (reverse) dir = dir.scale(-1);
    const node = this.traffic.node;
    node.setEnabled(ph < 280);
    node.position.copyFrom(pos);
    node.position.y = Math.sin(t * 1.2) * this.waveAmp * 0.6;
    const yaw = Math.atan2(dir.x, dir.z);
    node.rotation.y = yaw;
    node.rotation.z = Math.sin(t * 0.9) * 0.04;
    const speed = moving ? 2 * (1 - k) + 0.2 : 0;
    this.trafficWake.setEnabled(ph < 280 && moving && speed > 0.25);
    this.trafficWake.position.set(pos.x - dir.x * 11, 0.08, pos.z - dir.z * 11);
    this.trafficWake.rotation.y = yaw;
    this.trafficWakeMat.alpha = clamp(speed * 0.4, 0, 0.7);
  }

  render() {
    this.scene.render();
  }

  /** Lista para pintarse: todo compilado (también los mapas de sombra). Mientras, no se dibuja. */
  ready = false;
  private readyP: Promise<void> | null = null;
  whenReady(): Promise<void> {
    this.readyP ??= this.scene.whenReadyAsync(true).then(() => {
      this.ready = true;
    });
    return this.readyP;
  }

  addGlow(m: AbstractMesh) {
    this.glow.addIncludedOnlyMesh(m as Mesh);
  }

  get hasPost(): boolean {
    return this.pipeline !== null;
  }
}
