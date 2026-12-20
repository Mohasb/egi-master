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
  Matrix,
  Quaternion,
  RenderTargetTexture,
  PointLight,
  VertexData,
  type LinesMesh,
  type AbstractMesh,
} from '@babylonjs/core';
import { attachContextRecovery } from '../gfxRecovery';
import { MAP, HARBOUR, ISLAND, potSpots, coastZ, heightAt, depthAt, bottomAt, cliffiness, seaDist } from './coast';
import { buildPlayerBoat, buildLlaut, buildLampMesh, rebuildPlayerBoat, LIVERY, type BoatGfx } from './gfx/llaut';
import { Fx } from './gfx/fx';
import { Critters } from './gfx/critters';
import { Kit, col, shapes, at, vcMat } from './gfx/kit';
import { buildLighthouse, buildHouseUnit, buildWindows, buildUmbrellaUnit, buildPontoon, buildSeal, type Lighthouse, type Windows, type House } from './gfx/world';
import { roundedBox } from '../render/look';
import { Rng, clamp, smoothstep } from '../sim/rng';

const WATER_VS = `
precision highp float;
attribute vec3 position;
attribute float depth;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float time;
uniform float storm;
varying vec3 vWorld;
varying float vDepth;
void main() {
  vec4 wp = world * vec4(position, 1.0);
  float k = smoothstep(0.5, 6.0, depth) * (1.0 + storm * 3.5);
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
uniform vec3 lampPos;
uniform vec3 lampCol;
uniform float lampI;
uniform float nightK;
uniform float storm;
// Barcos sobre el agua (jugador y rivales): x, z, rumbo, velocidad (w < -0.5 = no hay).
uniform vec4 boats[3];
// Halos de «puede que haya calamar»: x, z, radio, brillo (radio <= 0 = no hay). Ver halos.ts.
uniform vec4 halos[8];

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float wave(vec2 p, vec2 d, float f, float s) { return sin(dot(p, d) * f + time * s); }
// Distancia (aprox.) al contorno del casco en coordenadas del barco (lateral, longitudinal).
float hullDist(vec2 l) {
  float az = abs(l.y);
  float w = 1.12 * pow(max(0.0, 1.0 - pow(az / 3.15, 2.0)), 0.6);
  return az < 3.15 ? abs(l.x) - w : length(vec2(l.x, az - 3.15));
}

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
  // Mar abierto con vida: manchas lentas de color (corrientes, plancton) en vez de azul plano.
  float blot = sin(p.x * 0.021 + sin(p.y * 0.017 + time * 0.03) * 2.0) * sin(p.y * 0.026 - time * 0.02 + sin(p.x * 0.011));
  col *= 0.93 + 0.1 * blot * smoothstep(4.0, 14.0, d);
  col = mix(col, col * vec3(0.85, 1.08, 1.04), 0.5 + 0.5 * sin(p.x * 0.007 - p.y * 0.009));
  // Cáusticas suaves en lo somero.
  float ca = sin(p.x * 1.3 + time * 0.9 + sin(p.y * 1.1)) * sin(p.y * 1.5 - time * 0.7 + sin(p.x * 0.9));
  col += vec3(0.9, 1.0, 0.95) * pow(max(ca, 0.0), 3.0) * 0.18 * (1.0 - smoothstep(0.5, 6.0, d));
  // Sombras de nubes que pasan (dos capas de senos, muy lentas).
  float cl = sin(p.x * 0.011 + time * 0.045 + sin(p.y * 0.013) * 1.7) * sin(p.y * 0.0085 - time * 0.03 + 1.3 + sin(p.x * 0.006));
  float shade = smoothstep(0.25, 0.75, cl);
  col *= 1.0 - 0.2 * shade;
  // Reflejo del cielo: más claro en el horizonte, más azul hacia arriba.
  float fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 4.0);
  vec3 rv = reflect(-v, n);
  vec3 skyR = mix(skyCol * 1.06, skyCol * vec3(0.62, 0.8, 1.0), clamp(rv.y * 1.4, 0.0, 1.0));
  col = mix(col, skyR, clamp(fres * 0.8, 0.0, 0.85));
  // Rizos finos que encienden destellos del sol.
  float gl = sin(dot(p, vec2(2.3, 1.7)) * 2.1 + time * 4.0) * sin(dot(p, vec2(-1.9, 2.6)) * 1.7 - time * 3.3);
  vec3 ng = normalize(n + vec3(gl * 0.08, 0.0, -gl * 0.08));
  vec3 r = reflect(-sunDir, ng);
  float sp = pow(max(dot(r, v), 0.0), 220.0) * (1.0 - shade * 0.8);
  // Destellos que titilan (ruido) y, con el sol bajo, un camino de luz ancho sobre el agua.
  vec3 hs = normalize(sunDir + v);
  float fade = 1.0 / (1.0 + length(camPos - vWorld) * 0.03);
  float glit = step(0.84, vnoise(p * 6.0 + vec2(time * 2.7, -time * 2.1))) * pow(max(dot(ng, hs), 0.0), 50.0) * 4.0 * fade;
  float low = 1.0 - smoothstep(0.1, 0.6, sunDir.y);
  float nh = max(dot(n, hs), 0.0);
  col += sunCol * (1.0 - nightK * 0.75) * ((sp * 2.2 + glit) * (1.0 - shade * 0.8) + pow(nh, mix(60.0, 10.0, low)) * mix(0.07, 0.4, low));
  // Espuma en la orilla: borde irregular (ruido) que respira y ondas que llegan a la playa.
  float fn = vnoise(p * 0.9 + vec2(time * 0.2, -time * 0.15)) * 0.6 + vnoise(p * 2.7 - vec2(time * 0.35, time * 0.25)) * 0.4;
  float dd = d + (fn - 0.5) * 0.9;
  float shore = smoothstep(1.1, 0.12, dd + 0.28 * sin(time * 1.4 + p.x * 0.13 + p.y * 0.11));
  float ring = smoothstep(0.1, 0.0, abs(fract(dd * 0.55 + time * 0.16 + 0.15 * sin(p.x * 0.05)) - 0.5) - 0.38) * smoothstep(2.8, 0.4, d);
  float foam = clamp(shore + ring * 0.55, 0.0, 1.0) * smoothstep(0.2, 0.55, fn + shore * 0.45);
  col = mix(col, vec3(0.97, 0.99, 1.0) * mix(1.0, 0.3, nightK), foam);
  // Temporal: borreguitos (crestas de espuma) que corren con el viento.
  if (storm > 0.01) {
    float wc = vnoise(p * 0.18 + vec2(time * 0.3, time * 0.12)) * 0.55 + vnoise(p * 0.9 - vec2(time * 0.7, 0.0)) * 0.3 + vnoise(p * 3.1 + vec2(0.0, time)) * 0.15;
    float band = smoothstep(0.75, 0.98, sin(p.x * 0.35 + p.y * 0.22 + time * 2.2 + wc * 3.0));
    float crest = band * smoothstep(0.5, 0.75, wc) * storm * smoothstep(2.0, 8.0, d);
    col = mix(col, vec3(0.9, 0.93, 0.95) * mix(1.0, 0.35, nightK), crest * 0.75);
    foam = max(foam, crest * 0.6);
  }
  // Barcos: sombra de contacto, espuma pegada al casco, olas de proa en V, agua batida por la hélice
  // y, fondeado, ondas que salen del casco. Todo aquí: sin mallas ni dibujados extra.
  float bw = 0.0;
  float bsh = 0.0;
  for (int i = 0; i < 3; i++) {
    vec4 b = boats[i];
    if (b.w < -0.5) continue;
    vec2 dd2 = p - b.xy;
    if (dot(dd2, dd2) > 1200.0) continue;
    vec2 f = vec2(sin(b.z), cos(b.z));
    vec2 r = vec2(f.y, -f.x);
    vec2 l = vec2(dot(dd2, r), dot(dd2, f));
    float hd = hullDist(l);
    float sk = clamp(b.w / 8.0, 0.0, 1.0);
    vec2 ds = dd2 - vec2(1.1, -0.9);
    bsh = max(bsh, smoothstep(1.3, -0.5, hullDist(vec2(dot(ds, r), dot(ds, f)))));
    float nz = vnoise(p * 2.6 + vec2(time * 1.9, -time * 1.4)) * 0.65 + vnoise(p * 6.0 - vec2(time * 2.5, time * 1.1)) * 0.35;
    float bow = smoothstep(-1.5, 3.0, l.y);
    float band = (0.22 + 0.8 * sk) * (0.55 + 0.9 * bow);
    float hf = smoothstep(band, 0.0, hd) * step(-0.2, hd) * smoothstep(0.3, 0.6, nz + 0.4 * (1.0 - hd / band));
    float vy = 3.3 - l.y;
    float arm = abs(abs(l.x) - vy * 0.42);
    float arms = smoothstep(0.25 + vy * 0.06, 0.0, arm) * step(0.0, vy) * exp(-vy * 0.14) * sk * smoothstep(0.35, 0.65, nz);
    float bk = -3.1 - l.y;
    float churn = sk * step(0.0, bk) * smoothstep(0.55 + bk * 0.12, 0.0, abs(l.x)) * exp(-bk * 0.22) * smoothstep(0.25, 0.55, nz);
    // Ondas de barco parado: elipses suaves (no el contorno exacto) que se apagan pronto.
    float he = (length(vec2(l.x / 1.25, l.y / 3.3)) - 1.0) * 2.2;
    float rip = (1.0 - smoothstep(0.0, 0.15, sk)) * step(0.0, he) * pow(max(0.0, sin(he * 2.2 - time * 1.5)), 14.0) * exp(-he * 0.45) * 0.35 * smoothstep(0.25, 0.7, nz + 0.2);
    bw = max(bw, max(max(hf, arms), max(churn, rip)));
  }
  col *= 1.0 - 0.3 * bsh;
  bw = clamp(bw, 0.0, 1.0);
  col = mix(col, vec3(0.97, 0.99, 1.0) * mix(1.0, 0.32, nightK), bw * 0.92);
  foam = max(foam, bw);
  // Halos de calamar: mancha dorada suave con el borde irregular, un aro que late y ondas lentas que salen
  // del centro. No dicen cuánto hay (ni si hay): solo que puede haber.
  float hl = 0.0;
  for (int i = 0; i < 8; i++) {
    vec4 h = halos[i];
    if (h.z <= 0.0) continue;
    vec2 q = p - h.xy;
    float r = length(q) / h.z;
    if (r > 1.3) continue;
    float fi = float(i);
    float rr = r + (vnoise(q * 0.09 + vec2(fi * 7.1, time * 0.03)) - 0.5) * 0.14;
    float pulse = 0.5 + 0.5 * sin(time * 1.2 + fi * 1.7);
    float disk = (1.0 - smoothstep(0.1, 1.0, rr)) * 0.5;
    float ring = smoothstep(0.07, 0.0, abs(rr - 0.86 - 0.04 * pulse)) * (0.6 + 0.4 * pulse);
    float rip = pow(max(0.0, sin((rr * 3.0 - time * 0.35 - fi) * 6.2832)), 10.0) * (1.0 - smoothstep(0.2, 0.9, rr)) * 0.3;
    hl = max(hl, (disk + ring + rip) * h.w);
  }
  // Dorado cálido: se tiñe (no solo se aclara), para que no parezca espuma.
  hl *= 1.0 - foam;
  col = mix(col, col * vec3(1.25, 0.95, 0.55) + vec3(0.55, 0.33, 0.04) * mix(0.75, 1.0, nightK), clamp(hl, 0.0, 1.0) * 0.85);
  // Lámpara de pesca: charco de luz cálida, brillo verde bajo la superficie y reflejo roto.
  vec3 Lv = lampPos - vWorld;
  float ld2 = dot(Lv.xz, Lv.xz);
  col += lampCol * lampI * 0.55 / (1.0 + ld2 * 0.05);
  col += vec3(0.05, 0.45, 0.38) * lampI * exp(-sqrt(ld2) * 0.16) * 0.55 * smoothstep(1.5, 6.0, d);
  col += lampCol * lampI * pow(max(dot(ng, normalize(normalize(Lv) + v)), 0.0), 80.0) * 3.0;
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

const MAXV = 12;
/** Puntos máximos de la estela (5 s de vida, uno cada 0,1 s, más el del barco). */
const WAKE_MAX = 54;

/** Paletas de luz: tarde, ocaso y noche (setDusk interpola entre ellas). */
type Pal = { haze: Color3; zen: Color3; sun: Color3; sunI: number; hemi: Color3; hemiI: number; el: number; sky: Color3; sh: Color3; mid: Color3; deep: Color3; fog: number };
const c3 = (r: number, g: number, b: number) => new Color3(r, g, b);
const PAL: Pal[] = [
  { haze: c3(0.78, 0.86, 0.9), zen: c3(0.36, 0.6, 0.9), sun: c3(1, 0.9, 0.76), sunI: 1.25, hemi: c3(0.78, 0.86, 1), hemiI: 0.62, el: 34, sky: c3(0.72, 0.86, 0.95), sh: c3(0.22, 0.8, 0.8), mid: c3(0.03, 0.5, 0.68), deep: c3(0.02, 0.22, 0.42), fog: 0.0032 },
  { haze: c3(0.98, 0.7, 0.5), zen: c3(0.3, 0.34, 0.6), sun: c3(1, 0.6, 0.34), sunI: 0.95, hemi: c3(0.78, 0.62, 0.7), hemiI: 0.45, el: 9, sky: c3(0.98, 0.7, 0.55), sh: c3(0.2, 0.55, 0.6), mid: c3(0.05, 0.3, 0.45), deep: c3(0.04, 0.14, 0.3), fog: 0.0036 },
  { haze: c3(0.11, 0.15, 0.26), zen: c3(0.02, 0.03, 0.09), sun: c3(0.6, 0.7, 1), sunI: 0.34, hemi: c3(0.4, 0.48, 0.7), hemiI: 0.32, el: 40, sky: c3(0.18, 0.24, 0.38), sh: c3(0.06, 0.24, 0.27), mid: c3(0.02, 0.12, 0.19), deep: c3(0.01, 0.05, 0.11), fog: 0.004 },
];

/** Gaviotas: un triángulo de cuerpo y dos alas que aletean en el vertex shader (thin instances). */
const GULL_VS = `precision highp float;
attribute vec3 position;
attribute float phase;
#include<instancesDeclaration>
uniform mat4 viewProjection;
uniform float time;
varying float vTip;
varying float vUp;
void main() {
#include<instancesVertex>
  vec3 p = position;
  float w = abs(p.x);
  float f = sin(time * 7.0 + phase);
  p.y += f * w * 0.55;
  vTip = smoothstep(0.45, 0.65, w);
  vUp = 0.5 + 0.5 * f;
  gl_Position = viewProjection * finalWorld * vec4(p, 1.0);
}`;
const GULL_FS = `precision highp float;
varying float vTip;
varying float vUp;
uniform vec3 tint;
void main() {
  gl_FragColor = vec4(mix(vec3(0.97), vec3(0.15), vTip) * (0.82 + 0.18 * vUp) * tint, 1.0);
}`;
const GULLS = 12;

/**
 * Siembra estática con instancias "finas" (thin instances): una matriz por copia en la GPU,
 * sin objeto por copia en la CPU. Para rocas, árboles y casas que nunca se mueven.
 */
class Scatter {
  private mats: number[] = [];
  private cols: number[] = [];
  private q = new Quaternion();
  private m = new Matrix();
  private sc = new Vector3();
  private p = new Vector3();
  constructor(readonly base: Mesh) {}
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0, tint?: Color3) {
    if (tint) this.cols.push(tint.r, tint.g, tint.b, 1);
    Quaternion.FromEulerAnglesToRef(rx, ry, rz, this.q);
    this.sc.set(sx, sy, sz);
    this.p.set(x, y, z);
    Matrix.ComposeToRef(this.sc, this.q, this.p, this.m);
    for (let i = 0; i < 16; i++) this.mats.push(this.m.m[i]);
  }
  get count() {
    return this.mats.length / 16;
  }
  commit() {
    const b = this.base;
    if (!this.count) {
      b.setEnabled(false);
      return;
    }
    b.thinInstanceSetBuffer('matrix', new Float32Array(this.mats), 16, true);
    if (this.cols.length === this.mats.length / 4) b.thinInstanceSetBuffer('color', new Float32Array(this.cols), 4, true);
    b.thinInstanceRefreshBoundingInfo(false);
    b.isVisible = true;
    // Los límites ya abarcan todas las copias: fuera de cámara no se dibuja.
    b.alwaysSelectAsActiveMesh = false;
    b.freezeWorldMatrix();
    b.isPickable = false;
    this.mats = [];
    this.cols = [];
  }
}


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
  readonly boat: BoatGfx;
  private sun: DirectionalLight;
  private shadow: ShadowGenerator;
  private water: ShaderMaterial;
  private wake: Mesh;
  private wakePts: { x: number; z: number; t: number; v: number }[] = [];
  private wakeT = 0;
  /** Barcos para el agua (x, z, rumbo, velocidad) × 3. */
  private boatsU = [0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1];
  /** Halos de calamar en el agua (8 × x, z, radio, brillo). */
  private halosU = new Array<number>(32).fill(0);
  private fx!: Fx;
  private critters!: Critters;
  private worldMat!: StandardMaterial;
  private lh!: Lighthouse;
  private windows: Windows | null = null;
  private low = false;
  // Animación del patrón y efectos del barco.
  private celT = -1;
  private bumpT = -1;
  private bumpK = 0;
  private smokeT = 0;
  private sprayT = 0;
  private rippleT = 0;
  private lastSpeed = 0;
  private shake = new Vector3();
  private exW = new Vector3();
  private t = 0;
  private camPos = new Vector3(0, 60, -40);
  private camTgt = new Vector3(0, 0, 0);
  private buoys: { node: TransformNode; ph: number }[] = [];
  private pipeline: DefaultRenderingPipeline | null = null;
  private aspect = 1;
  /** Celda de la rejilla donde está centrada la sombra (se repinta solo al cambiar de celda). */
  private shadowCell = '';
  private shadowSnap = 30;
  private lampHalo: Mesh;
  private lampCol = new Color3(1, 0.85, 0.5);
  private tmpV = new Vector3();
  private hemi!: HemisphericLight;
  private sky!: Mesh;
  private skyCols!: Float32Array;
  private haloMat!: StandardMaterial;
  private dusk = -1;
  private lampOn = false;
  private lampK = 0;
  private lampBoost = 0;
  private lampLight!: PointLight;
  private gull!: Mesh;
  private gullMat!: ShaderMaterial;
  private gullBuf = new Float32Array(GULLS * 16);
  private gullSpots: { x: number; z: number }[] = [];
  private gq = new Quaternion();
  private gm = new Matrix();
  private gs = new Vector3(1.7, 1.7, 1.7);
  private gp = new Vector3();
  private buoyMats = new Float32Array(16 * 16);
  private buoyParts: Mesh[] = [];
  private stars!: Mesh;
  private starMat!: StandardMaterial;
  /** Curry: hilo desde la popa hasta el agua, por detrás del barco. */
  private troll: LinesMesh | null = null;
  private trollPts = [new Vector3(), new Vector3(), new Vector3()];
  private trollLen = 0;
  /** Estela con búferes fijos (sin crear arrays cada frame). */
  private wakePos = new Float32Array(WAKE_MAX * 2 * 3);
  private wakeCol = new Float32Array(WAKE_MAX * 2 * 4);
  private wakeUv = new Float32Array(WAKE_MAX * 2 * 2);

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
    this.hemi = hemi;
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
    // Rendimiento: la costa no se mueve. El mapa de sombras se pinta una vez y solo se repinta cuando
    // el barco cambia de celda (la sombra se centra en una rejilla). El barco no proyecta en él: lleva
    // su sombra suave propia sobre el agua.
    this.shadow.getShadowMap()!.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    this.shadowSnap = light ? 15 : 30;

    this.low = light || quality === 'baja';
    this.worldMat = vcMat(scene, 'worldVC', 0.06, 16);
    this.buildSky();
    this.buildTerrain(light);
    this.water = this.buildWater(light);
    this.buildHarbour();
    this.buildVillage();
    this.buildTrees();
    this.buildShoreRocks();
    this.buildBuoys();

    this.boat = buildPlayerBoat(scene, 'player');
    this.buildMoored();
    this.fx = new Fx(scene, this.low);
    this.critters = new Critters(scene, this.worldMat, this.boat.root, new Vector3(0.15, this.boat.roofY, this.boat.roofZ - 0.1), this.fx);
    // Halo de la lámpara: un plano que mira a la cámara (antes, una capa de brillo a pantalla completa).
    this.lampHalo = MeshBuilder.CreatePlane('lampHalo', { size: 1.4 }, scene);
    const hm = new StandardMaterial('lampHaloM', scene);
    hm.disableLighting = true;
    hm.emissiveColor = new Color3(1, 0.85, 0.55);
    hm.opacityTexture = softTex(scene, 'haloTex');
    hm.alphaMode = 1; // ADD
    hm.disableDepthWrite = true;
    this.lampHalo.material = hm;
    this.lampHalo.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.lampHalo.parent = this.boat.lamp;
    this.lampHalo.isPickable = false;
    hm.alpha = 0.55;
    this.haloMat = hm;
    void GlowLayer;
    // La lámpara alumbra la cubierta de noche (solo el barco: no cuesta en el resto de la escena).
    const pl = new PointLight('lampL', Vector3.Zero(), scene);
    pl.parent = this.boat.lamp;
    pl.range = 9;
    pl.diffuse = new Color3(1, 0.85, 0.55);
    pl.specular = Color3.Black();
    pl.intensity = 0;
    pl.includedOnlyMeshes = [this.boat.body, this.boat.skipper];
    this.lampLight = pl;
    this.buildGulls();
    this.buildStars();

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
    const wIdx: number[] = [];
    for (let i = 1; i < WAKE_MAX; i++) {
      const k = (i - 1) * 2;
      wIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    this.wake.setVerticesData(VertexBuffer.PositionKind, this.wakePos, true);
    this.wake.setVerticesData(VertexBuffer.ColorKind, this.wakeCol, true, 4);
    this.wake.setVerticesData(VertexBuffer.UVKind, this.wakeUv, true);
    this.wake.setIndices(wIdx);
    this.wake.alwaysSelectAsActiveMesh = true;
    this.wake.isPickable = false;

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

  /** Cúpula del cielo con degradado (horizonte de bruma → azul arriba). Un dibujado, sin luces ni niebla. */
  private buildSky() {
    const s = this.scene;
    const sky = MeshBuilder.CreateSphere('sky', { diameter: 2600, segments: 16, sideOrientation: Mesh.BACKSIDE }, s);
    const pos = sky.getVerticesData(VertexBuffer.PositionKind)!;
    const n = pos.length / 3;
    const cols = new Float32Array(n * 4);
    const hz = s.fogColor;
    for (let i = 0; i < n; i++) {
      const y = pos[i * 3 + 1] / 1300;
      const k = smoothstep(0.0, 0.55, y);
      cols[i * 4] = hz.r + (0.36 - hz.r) * k;
      cols[i * 4 + 1] = hz.g + (0.6 - hz.g) * k;
      cols[i * 4 + 2] = hz.b + (0.9 - hz.b) * k;
      cols[i * 4 + 3] = 1;
    }
    sky.setVerticesData(VertexBuffer.ColorKind, cols, true, 4);
    this.sky = sky;
    this.skyCols = cols;
    const m = new StandardMaterial('skyM', s);
    m.disableLighting = true;
    m.emissiveColor = Color3.White();
    m.diffuseColor = Color3.Black();
    m.fogEnabled = false;
    m.backFaceCulling = false;
    sky.material = m;
    sky.useVertexColors = true;
    sky.infiniteDistance = true;
    sky.isPickable = false;
    sky.applyFog = false;
  }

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
      { attributes: ['position', 'depth'], uniforms: ['world', 'viewProjection', 'time', 'camPos', 'sunDir', 'sunCol', 'skyCol', 'fogCol', 'fogDensity', 'shallowCol', 'midCol', 'deepCol', 'toLinear', 'lampPos', 'lampCol', 'lampI', 'nightK', 'boats', 'halos', 'storm'], needAlphaBlending: true },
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
    m.setVector3('lampPos', new Vector3(0, -100, 0));
    m.setColor3('lampCol', new Color3(1, 0.85, 0.55));
    m.setFloat('lampI', 0);
    m.setFloat('nightK', 0);
    m.setArray4('boats', this.boatsU);
    m.setArray4('halos', this.halosU);
    m.setFloat('storm', 0);
    w.material = m;
    w.alphaIndex = 5;
    w.isPickable = false;
    return m;
  }

  private rockBase(name: string, hexCol: string): Mesh {
    const s = this.scene;
    // Piedra redondeada (normales suaves, no facetada) con tono más claro arriba y oscuro y húmedo abajo.
    const base = MeshBuilder.CreateIcoSphere(name, { radius: 1, subdivisions: 3, flat: false, updatable: true }, s);
    const pos = base.getVerticesData(VertexBuffer.PositionKind)!;
    const cols = new Float32Array((pos.length / 3) * 4);
    // Normales de la esfera original (suaves de verdad, sin facetas ni manchas de sombra).
    const nrm = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      const l = Math.hypot(pos[i], pos[i + 1] / 0.75, pos[i + 2]) || 1;
      nrm[i] = pos[i] / l;
      nrm[i + 1] = pos[i + 1] / 0.75 / l;
      nrm[i + 2] = pos[i + 2] / l;
    }
    for (let i = 0, j = 0; i < pos.length; i += 3, j += 4) {
      const n = 1 + 0.16 * Math.sin(pos[i] * 4.1 + pos[i + 1] * 2.3) * Math.cos(pos[i + 2] * 3.7) + 0.02 * Math.sin(pos[i] * 9 + pos[i + 2] * 7);
      pos[i] *= n;
      pos[i + 1] *= n * 0.75;
      pos[i + 2] *= n;
      const k = 0.78 + 0.4 * smoothstep(-0.7, 0.75, pos[i + 1]) + 0.04 * Math.sin(pos[i] * 7 + pos[i + 2] * 5);
      cols[j] = k;
      cols[j + 1] = k;
      cols[j + 2] = k * 0.98;
      cols[j + 3] = 1;
    }
    base.updateVerticesData(VertexBuffer.PositionKind, pos);
    base.setVerticesData(VertexBuffer.ColorKind, cols);
    base.useVertexColors = true;
    base.setVerticesData(VertexBuffer.NormalKind, nrm);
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
    const rocks = new Scatter(base);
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
        walk.freezeWorldMatrix();
        this.shadow.addShadowCaster(walk);
        const n = Math.round(len / 1.3);
        const nx = (z1 - z0) / len;
        const nz = -(x1 - x0) / len;
        for (let i = 0; i < n; i++) {
          for (const side of [-1, 1]) {
            const t = (i + rng.next() * 0.5) / n;
            const off = 2 + rng.range(0, 2.4);
            const sc = rng.range(0.9, 1.7);
            const px = x0 + (x1 - x0) * t + nx * off * side;
            const py = rng.range(-0.6, 0.4);
            const pz = z0 + (z1 - z0) * t + nz * off * side;
            const sy = sc * rng.range(0.7, 1);
            const sz = sc * rng.range(0.8, 1.2);
            rocks.add(px, py, pz, sc, sy, sz, rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
          }
        }
      }
    }
    // Faro al final del espigón grande (franjas rojas y blancas, linterna que brilla y haz de noche).
    const [lx, lz] = arms[0][2];
    this.lh = buildLighthouse(s, this.worldMat, lx, lz);
    this.shadow.addShadowCaster(this.lh.body);
    // Foca tomando el sol en el espigón, con sus gafas de sol.
    {
      const [ax, az] = arms[0][1];
      const [bx, bz] = arms[0][2];
      const k = 0.38;
      const yaw = Math.atan2(bx - ax, bz - az);
      const seal = buildSeal(s, this.worldMat);
      seal.position.set(ax + (bx - ax) * k + Math.cos(yaw) * 0.6, 1.82, az + (bz - az) * k - Math.sin(yaw) * 0.6);
      seal.rotation.y = yaw + Math.PI * 0.9;
      seal.scaling.setAll(1.4);
      this.seal = seal;
    }
    rocks.commit();
    this.shadow.addShadowCaster(base);
    this.harbourZ = cz;
  }

  /** Pueblo blanco junto al puerto: casas con tejados de teja. */
  private harbourZ = 0;
  private seal: Mesh | null = null;

  /** Pantalán de madera y barcas amarradas (dos modelos, instancias: 2 dibujados para todas). */
  private buildMoored() {
    const cz = this.harbourZ;
    const pz = cz + 9.2;
    const pont = buildPontoon(this.scene, this.worldMat, HARBOUR.x - 20, HARBOUR.x + 16, pz);
    this.shadow.addShadowCaster(pont);
    const a = buildLlaut(this.scene, 'mooredA', LIVERY.sol, 'none', false, 11);
    const b = buildLlaut(this.scene, 'mooredB', LIVERY.rosita, 'none', false, 12);
    for (const m of [a.body, b.body]) {
      m.isVisible = false;
      this.shadow.addShadowCaster(m);
    }
    for (let i = 0; i < 4; i++) {
      const src = i % 2 ? b.body : a.body;
      const inst = src.createInstance('moored' + i);
      inst.position.set(HARBOUR.x - 15 + i * 7.5, 0.02, pz + 4.6 + (i % 2) * 0.3);
      inst.rotation.y = (i - 1.5) * 0.06;
      inst.isPickable = false;
      inst.computeWorldMatrix(true);
      inst.freezeWorldMatrix();
      this.moored.push(inst);
    }
  }
  private moored: AbstractMesh[] = [];

  private buildVillage() {
    const s = this.scene;
    const rng = new Rng(21);
    const unit = buildHouseUnit(s, this.worldMat);
    const houses = new Scatter(unit);
    const list: House[] = [];
    const tints = [new Color3(1, 1, 1), new Color3(1, 0.95, 0.86), new Color3(1, 1, 1), new Color3(0.96, 0.97, 1), new Color3(1, 0.9, 0.82)];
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
      houses.add(x, h - 0.3, z, w, ht, d, 0, yaw, 0, tints[n % tints.length]);
      list.push({ x, y: h - 0.3, z, w, h: ht, d, yaw });
      n++;
    }
    houses.commit();
    this.shadow.addShadowCaster(unit);
    this.windows = buildWindows(s, list, () => rng.next());
    // Playa del pueblo: sombrillas (con su guiri a la parrilla).
    const um = buildUmbrellaUnit(s, this.worldMat);
    const ums = new Scatter(um);
    let u = 0;
    for (let k = 0; k < 400 && u < 14; k++) {
      const x = HARBOUR.x + (rng.chance(0.5) ? 1 : -1) * rng.range(40, 140);
      const z = coastZ(x) - rng.range(2.5, 9);
      const h = heightAt(x, z);
      if (h < 0.15 || h > 1.6 || cliffiness(x, z) > 0.3) continue;
      ums.add(x, h, z, 1, 1, 1, 0, rng.range(-0.6, 0.6), 0);
      u++;
    }
    ums.commit();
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
    {
      // Copa con volumen: más clara arriba (sol) y oscura abajo.
      const p = crown.getVerticesData(VertexBuffer.PositionKind)!;
      const c = new Float32Array((p.length / 3) * 4);
      for (let i = 0, j = 0; i < p.length; i += 3, j += 4) {
        const k = 0.6 + 0.6 * smoothstep(-0.5, 0.5, p[i + 1]) + 0.06 * Math.sin(p[i] * 19) * Math.sin(p[i + 2] * 17);
        c[j] = k * 0.95;
        c[j + 1] = k;
        c[j + 2] = k * 0.9;
        c[j + 3] = 1;
      }
      crown.setVerticesData(VertexBuffer.ColorKind, c);
      crown.useVertexColors = true;
    }
    crown.material = crownM;
    crown.isVisible = false;
    const trunk = MeshBuilder.CreateCylinder('trunk', { height: 1, diameterTop: 0.6, diameterBottom: 1, tessellation: 8 }, s);
    trunk.material = trunkM;
    trunk.isVisible = false;
    const trunks = new Scatter(trunk);
    const crowns = new Scatter(crown);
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
      if (big) trunks.add(x, h + H * 0.35, z, 0.35, H * 0.7, 0.35, 0, 0, rng.range(-0.15, 0.15));
      for (let c = 0; c < (big ? 3 : 1); c++) {
        const r = big ? rng.range(2.8, 4.2) : rng.range(1.4, 2.6);
        const cx = x + rng.range(-0.8, 0.8);
        const cy = h + (big ? H * 0.72 + c * 0.5 : r * 0.3);
        const cz = z + rng.range(-0.8, 0.8);
        crowns.add(cx, cy, cz, r, r * (big ? 0.42 : 0.6), r);
      }
      n++;
    }
    trunks.commit();
    crowns.commit();
    this.shadow.addShadowCaster(crown);
  }

  /** Piedras al pie de los acantilados y en el islote. */
  private buildShoreRocks() {
    const rng = new Rng(44);
    const base = this.rockBase('sRock', '#9a8c7a');
    const rocks = new Scatter(base);
    let n = 0;
    for (let k = 0; k < 4000 && n < 220; k++) {
      const x = rng.range(MAP.x0, MAP.x1);
      const z = rng.range(-200, MAP.z1 - 100);
      const sd = seaDist(x, z);
      if (Math.abs(sd) > 5 || cliffiness(x, z) < 0.35) continue;
      n++;
      const sc = rng.range(1.2, 3.2);
      const py = rng.range(-0.8, 0.6);
      const sy = sc * rng.range(0.6, 1);
      const sz = sc * rng.range(0.8, 1.3);
      rocks.add(x, py, z, sc, sy, sz, rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
    }
    rocks.commit();
    this.shadow.addShadowCaster(base);
    void ISLAND;
  }

  /** Boyas: bola con franja, mástil y banderín fundidos en una malla con instancias finas (1 dibujado). */
  private buildBuoys() {
    const s = this.scene;
    const k = new Kit();
    k.add(at(shapes.ellipsoid(s, 1.15, 1.0, 1.15, 14), 0, 0.1, 0), (x, y) => (Math.abs(y - 0.12) < 0.1 ? col('#f6f3ec') : col('#f07a1e')));
    k.add(at(shapes.cyl(s, 1.6, 0.07, 0.09, 8), 0, 0.95, 0), col('#34363a'));
    k.add(at(shapes.ellipsoid(s, 0.05, 0.36, 0.5, 6), 0, 1.55, -0.25), col('#e0412f'));
    k.add(at(shapes.ball(s, 0.22, 8), 0, 1.8, 0), col('#f2c230'));
    const buoy = k.build('buoy', s, this.worldMat);
    const cz = coastZ(HARBOUR.x);
    // Dos boyas de la bocana y una por cada nasa calada.
    const spots: [number, number][] = [[HARBOUR.x - 20, cz + 70], [HARBOUR.x + 30, cz + 62], ...potSpots().map((p) => [p.x, p.z] as [number, number])];
    this.buoyMats = new Float32Array(spots.length * 16);
    for (const [x, z] of spots) {
      const node = new TransformNode('buoy', s);
      node.position.set(x, 0, z);
      this.buoys.push({ node, ph: x * 0.1 });
    }
    this.buoyParts = [buoy];
    buoy.thinInstanceSetBuffer('matrix', this.buoyMats, 16, false);
    buoy.alwaysSelectAsActiveMesh = true;
    this.shadow.addShadowCaster(buoy);
  }

  /** Gaviotas en círculo sobre los bancos de calamar más activos: la pista que da el mar. */
  private buildGulls() {
    const m = new Mesh('gulls', this.scene);
    const vd = new VertexData();
    vd.positions = [0, 0, 0.35, -0.07, 0, 0, 0.07, 0, 0, 0, 0, -0.35, -0.06, 0, 0.1, -0.06, 0, -0.08, -0.4, 0.03, 0, -0.7, 0, -0.12, 0.06, 0, 0.1, 0.06, 0, -0.08, 0.4, 0.03, 0, 0.7, 0, -0.12];
    vd.indices = [0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6, 8, 10, 9, 9, 10, 11];
    vd.applyToMesh(m);
    const sm = new ShaderMaterial('gullM', this.scene, { vertexSource: GULL_VS, fragmentSource: GULL_FS }, { attributes: ['position', 'phase'], uniforms: ['world', 'viewProjection', 'time', 'tint'] });
    sm.backFaceCulling = false;
    sm.setColor3('tint', Color3.White());
    m.material = sm;
    m.thinInstanceSetBuffer('matrix', this.gullBuf, 16, false);
    m.thinInstanceSetBuffer('phase', Float32Array.from({ length: GULLS }, (_, i) => i * 2.399), 1, true);
    m.alwaysSelectAsActiveMesh = true;
    m.isPickable = false;
    m.setEnabled(false);
    this.gull = m;
    this.gullMat = sm;
  }

  /** Estrellas: una nube de puntos en la cúpula (un dibujado, solo de noche). */
  private buildStars() {
    const rng = new Rng(77);
    const N = 420;
    const pos: number[] = [];
    const col: number[] = [];
    for (let i = 0; i < N; i++) {
      const a = rng.range(0, Math.PI * 2);
      const y = rng.range(0.08, 1);
      const r = Math.sqrt(1 - y * y);
      pos.push(Math.cos(a) * r * 1100, y * 1100, Math.sin(a) * r * 1100);
      const b = rng.range(0.45, 1);
      col.push(b, b, b * rng.range(0.9, 1.05), 1);
    }
    const m = new Mesh('stars', this.scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.colors = col;
    vd.indices = Array.from({ length: N }, (_, i) => i);
    vd.applyToMesh(m);
    const mat = new StandardMaterial('starM', this.scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.White();
    mat.pointsCloud = true;
    mat.pointSize = 3;
    mat.fogEnabled = false;
    mat.alpha = 0;
    m.material = mat;
    m.useVertexColors = true;
    m.hasVertexAlpha = false;
    m.infiniteDistance = true;
    m.isPickable = false;
    m.applyFog = false;
    m.setEnabled(false);
    this.stars = m;
    this.starMat = mat;
  }

  private rivals: TransformNode[] = [];
  private storm = 0;
  private lastDusk = 0;

  /** Trasmallos: banderola en cada extremo y una fila de corchos (2 dibujados para todas las redes). */
  setNets(nets: { ax: number; az: number; bx: number; bz: number }[]) {
    const s = this.scene;
    const fm = new StandardMaterial('netFloatM', s);
    fm.diffuseColor = new Color3(0.95, 0.85, 0.2);
    fm.specularColor = Color3.Black();
    const flagM = new StandardMaterial('netFlagM', s);
    flagM.diffuseColor = new Color3(0.12, 0.12, 0.12);
    flagM.emissiveColor = new Color3(0.08, 0.02, 0.02);
    const cork = MeshBuilder.CreateSphere('netCork', { diameter: 0.32, segments: 4 }, s);
    cork.scaling.y = 0.55;
    cork.material = fm;
    const flag = MeshBuilder.CreateCylinder('netFlag', { height: 2.2, diameterTop: 0.05, diameterBottom: 0.5, tessellation: 6 }, s);
    flag.bakeTransformIntoVertices(Matrix.Translation(0, 0.9, 0));
    flag.material = flagM;
    const cm: number[] = [];
    const fl: number[] = [];
    const m = new Matrix();
    for (const n of nets) {
      const len = Math.hypot(n.bx - n.ax, n.bz - n.az);
      const k = Math.max(2, Math.round(len / 3));
      for (let i = 0; i <= k; i++) {
        Matrix.TranslationToRef(n.ax + ((n.bx - n.ax) * i) / k, 0.04, n.az + ((n.bz - n.az) * i) / k, m);
        for (let j = 0; j < 16; j++) cm.push(m.m[j]);
      }
      for (const [x, z] of [[n.ax, n.az], [n.bx, n.bz]]) {
        Matrix.TranslationToRef(x, 0, z, m);
        for (let j = 0; j < 16; j++) fl.push(m.m[j]);
      }
    }
    cork.thinInstanceSetBuffer('matrix', new Float32Array(cm), 16, true);
    flag.thinInstanceSetBuffer('matrix', new Float32Array(fl), 16, true);
    for (const x of [cork, flag]) {
      x.thinInstanceRefreshBoundingInfo(false);
      x.isPickable = false;
      x.freezeWorldMatrix();
    }
  }

  /** Tormenta 0..1: cielo y mar grises, más niebla y oleaje (sin coste extra de GPU). */
  setStorm(k: number) {
    k = Math.round(clamp(k, 0, 1) * 10) / 10;
    if (k === this.storm) return;
    this.storm = k;
    this.dusk = -1;
    this.setDusk(this.lastDusk);
  }

  /** Oleaje para el balanceo del barco (lo usa BoatMode). */
  get stormK() {
    return this.storm;
  }

  /**
   * Barcos rivales: cada uno con su barca y su gente (Tío Bartolo en su llaüt verde con el perro,
   * La Morena en el rojo), con la lámpara como instancia de la del jugador.
   */
  setRivals(poses: { x: number; z: number; heading: number }[]) {
    while (this.rivals.length < poses.length) {
      const i = this.rivals.length;
      const node = new TransformNode('rival' + i, this.scene);
      if (!this.rivalSrc[i % 2]) {
        const b = i % 2 ? buildLlaut(this.scene, 'rivalM', LIVERY.morena, 'morena', false, 21) : buildLlaut(this.scene, 'rivalB', LIVERY.bartolo, 'bartolo', false, 22);
        b.body.isVisible = false;
        this.rivalSrc[i % 2] = b.body;
      }
      const body = this.rivalSrc[i % 2]!.createInstance('rb' + i);
      body.parent = node;
      body.isPickable = false;
      // Lámpara de los rivales: instancia de una propia (la del jugador cambia de casco y de color).
      this.rivalLamp ??= buildLampMesh(this.scene, 'rivalLamp');
      this.rivalLamp.mesh.isVisible = false;
      const l = this.rivalLamp.mesh.createInstance('rl' + i);
      l.parent = node;
      l.position.copyFrom(this.rivalLamp.pos);
      this.rivals.push(node);
      this.rivalPrev.push({ x: poses[i].x, z: poses[i].z, v: 0 });
    }
    const t = this.t;
    const dt = Math.max(1e-3, t - this.rivalT);
    this.rivalT = t;
    poses.forEach((p, i) => {
      const n = this.rivals[i];
      const pr = this.rivalPrev[i];
      const v = Math.hypot(p.x - pr.x, p.z - pr.z) / dt;
      // Velocidad suavizada (para la espuma del agua); un salto grande no cuenta.
      pr.v += ((v > 30 ? pr.v : v) - pr.v) * Math.min(1, dt * 3);
      pr.x = p.x;
      pr.z = p.z;
      const sk = Math.min(1, pr.v / 6);
      n.position.set(p.x, 0.02 + Math.sin(t * 1.5 + i) * 0.05, p.z);
      n.rotation.set(Math.sin(t * 1.1 + i) * 0.02 - sk * 0.05, p.heading, Math.sin(t * 1.3 + i * 2) * 0.03);
      if (i < 2) {
        const o = 4 + i * 4;
        this.boatsU[o] = p.x;
        this.boatsU[o + 1] = p.z;
        this.boatsU[o + 2] = p.heading;
        this.boatsU[o + 3] = pr.v;
      }
    });
    for (let i = poses.length; i < 2; i++) this.boatsU[4 + i * 4 + 3] = -1;
  }
  /** Estela de otro barco en el agua (huecos 0 y 1 de los rivales; los usa la salida con amigos, src/boat/mp). v < 0 = sin estela. */
  setWake(slot: number, x: number, z: number, heading: number, v: number) {
    if (slot < 0 || slot > 1) return;
    const o = 4 + slot * 4;
    this.boatsU[o] = x;
    this.boatsU[o + 1] = z;
    this.boatsU[o + 2] = heading;
    this.boatsU[o + 3] = v;
  }
  private rivalSrc: (Mesh | null)[] = [null, null];
  private rivalLamp: { mesh: Mesh; pos: Vector3 } | null = null;
  private rivalPrev: { x: number; z: number; v: number }[] = [];
  private rivalT = 0;

  /** Dónde vuelan las gaviotas (centros de los bancos de calamar más fuertes). */
  setGullSpots(spots: { x: number; z: number }[]) {
    this.gullSpots = spots;
  }

  private updateGulls(t: number) {
    const S = this.gullSpots;
    // De noche no vuelan.
    const on = S.length > 0 && this.dusk < 0.8;
    this.gull.setEnabled(on);
    if (!on) return;
    this.gullMat.setFloat('time', t);
    const lit = 1 - 0.55 * Math.max(0, this.dusk);
    this.gullMat.setColor3('tint', new Color3(lit, lit * 0.97, lit * 0.95));
    for (let i = 0; i < GULLS; i++) {
      const sp = S[i % S.length];
      const ph = i * 2.399;
      const a = t * (0.25 + (i % 3) * 0.06) + ph;
      const R = 6 + (i % 4) * 3;
      this.gp.set(sp.x + Math.cos(a) * R, 8 + 2 * Math.sin(t * 0.5 + ph), sp.z + Math.sin(a) * R);
      Quaternion.FromEulerAnglesToRef(0.0, -a, 0.3, this.gq);
      Matrix.ComposeToRef(this.gs, this.gq, this.gp, this.gm);
      this.gm.copyToArray(this.gullBuf, i * 16);
    }
    this.gull.thinInstanceBufferUpdated('matrix');
  }

  /** Lámpara de pesca encendida (se nota de verdad al caer la tarde y de noche). */
  /** Luz del barco (fondeado) y, con el foco encendido, `boost` 0..1: brilla más y se ve también de día. */
  setLamp(on: boolean, boost = 0) {
    this.lampOn = on;
    this.lampBoost = boost;
  }

  /**
   * Casco y decoraciones del barco del jugador (tienda, ver loadout.ts). Solo rehace la malla si cambia.
   */
  setPlayerLoadout(hull: string, decor: string[]) {
    if (!rebuildPlayerBoat(this.scene, this.boat, hull, decor)) return;
    this.lampLight.includedOnlyMeshes = [this.boat.body, this.boat.skipper];
    this.critters.roof.set(0.15, this.boat.roofY, this.boat.roofZ - 0.1);
  }

  /** Halos de «puede que haya calamar» (los más cercanos; ver halos.ts). Lista vacía = ninguno. */
  setHalos(list: readonly { x: number; z: number; r: number; k: number }[]) {
    const u = this.halosU;
    for (let i = 0; i < 8; i++) {
      const h = list[i];
      u[i * 4] = h ? h.x : 0;
      u[i * 4 + 1] = h ? h.z : 0;
      u[i * 4 + 2] = h ? h.r : 0;
      u[i * 4 + 3] = h ? h.k : 0;
    }
    this.water.setArray4('halos', u);
  }

  /** Color de la luz del foco del jugador (tienda): bombillas, halo, luz de cubierta y reflejo en el agua. */
  setLampColor(rgb: readonly [number, number, number]) {
    const c = new Color3(rgb[0], rgb[1], rgb[2]);
    // El centro de la bombilla, casi blanco; el halo y la luz, del color.
    Color3.LerpToRef(c, Color3.White(), 0.35, this.boat.lampMat.emissiveColor);
    this.haloMat.emissiveColor.copyFrom(c);
    this.lampLight.diffuse.copyFrom(c);
    this.water.setColor3('lampCol', c);
  }

  /**
   * Luz del día: 0 = tarde, 0,5 = ocaso, 1 = noche. Se cuantiza para no repintar a cada frame
   * (cada cambio repinta la sombra estática una vez).
   */
  setDusk(k: number) {
    k = Math.round(clamp(k, 0, 1) * 20) / 20;
    this.lastDusk = k;
    if (k === this.dusk) return;
    this.dusk = k;
    const i = k < 0.5 ? 0 : 1;
    const f = k < 0.5 ? k * 2 : (k - 0.5) * 2;
    const A = PAL[i];
    const B = PAL[i + 1];
    const c = (x: 'haze' | 'zen' | 'sun' | 'hemi' | 'sky' | 'sh' | 'mid' | 'deep') => Color3.Lerp(A[x], B[x], f);
    const n = (x: 'sunI' | 'hemiI' | 'el' | 'fog') => A[x] + (B[x] - A[x]) * f;
    const s = this.scene;
    // Tormenta: todo hacia un gris plomizo, menos sol y más niebla.
    const st = this.storm;
    const grey = (col: Color3, g: number) => Color3.Lerp(col, new Color3(g, g * 1.02, g * 1.08), st * 0.75);
    const haze = grey(c('haze'), 0.32 * (1 - 0.6 * k));
    const zen = grey(c('zen'), 0.22 * (1 - 0.6 * k));
    const sun = c('sun').scale(1 - 0.6 * st);
    s.fogColor.copyFrom(haze);
    s.clearColor.set(haze.r, haze.g, haze.b, 1);
    s.fogDensity = n('fog') * (1 + 1.6 * st);
    this.hemi.diffuse = c('hemi');
    this.hemi.intensity = n('hemiI');
    this.sun.diffuse = sun;
    this.sun.specular = sun;
    this.sun.intensity = n('sunI') * (1 - 0.5 * st);
    const el = (n('el') * Math.PI) / 180;
    const az = (245 * Math.PI) / 180;
    this.sun.direction.set(-Math.cos(el) * Math.sin(az), -Math.sin(el), -Math.cos(el) * Math.cos(az));
    this.shadowCell = '';
    // Cielo: degradado y resplandor hacia el sol (sobre todo en el ocaso).
    const pos = this.sky.getVerticesData(VertexBuffer.PositionKind)!;
    const cols = this.skyCols;
    const sx = Math.sin(az);
    const sz = Math.cos(az);
    const glowK = 1 - Math.abs(k - 0.5) * 2;
    for (let v = 0; v < pos.length / 3; v++) {
      const x = pos[v * 3] / 1300;
      const y = pos[v * 3 + 1] / 1300;
      const z = pos[v * 3 + 2] / 1300;
      const t = smoothstep(0, 0.55, y);
      const hl = Math.hypot(x, z) || 1;
      const g = Math.pow(Math.max(0, (x * sx + z * sz) / hl), 6) * (1 - t) * glowK;
      cols[v * 4] = haze.r + (zen.r - haze.r) * t + g * 0.5;
      cols[v * 4 + 1] = haze.g + (zen.g - haze.g) * t + g * 0.22;
      cols[v * 4 + 2] = haze.b + (zen.b - haze.b) * t;
    }
    this.sky.updateVerticesData(VertexBuffer.ColorKind, cols);
    const w = this.water;
    w.setColor3('skyCol', grey(c('sky'), 0.35));
    w.setColor3('sunCol', sun);
    w.setColor3('fogCol', haze);
    w.setFloat('fogDensity', n('fog') * (1 + 1.6 * st));
    w.setColor3('shallowCol', c('sh'));
    w.setColor3('midCol', grey(c('mid'), 0.12));
    w.setColor3('deepCol', grey(c('deep'), 0.07));
    w.setVector3('sunDir', this.sun.direction.scale(-1));
    w.setFloat('nightK', smoothstep(0.5, 1, k));
    this.haloMat.alpha = 0.2 + 0.7 * k;
    this.windows?.setNight(smoothstep(0.55, 0.95, k));
    const bk = smoothstep(0.55, 0.9, k);
    this.lh.beam.setEnabled(bk > 0.02);
    this.lh.beamMat.alpha = 0.28 * bk * (1 + 0.6 * st);
    w.setFloat('storm', st);
    this.fx.light = 1 - 0.6 * smoothstep(0.4, 1, k);
    const sk = smoothstep(0.6, 0.95, k);
    this.stars.setEnabled(sk > 0.02);
    this.starMat.alpha = sk;
  }

  // ---------------------------------------------------------------- por frame

  /** Modo ligero (portada): menos resolución y sombra más corta. */
  setLight(light: boolean, quality: 'alta' | 'baja') {
    const dpr = window.devicePixelRatio || 1;
    this.engine.setHardwareScalingLevel(1 / Math.min(dpr, light ? 1 : quality === 'alta' ? 2 : 1.5));
    this.sun.shadowFrustumSize = light ? 70 : 140;
    this.shadowSnap = light ? 15 : 30;
    this.shadowCell = '';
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
    const spd = Math.abs(pose.speed);
    const sk = Math.min(1, spd / MAXV);
    const st = this.storm;
    // Barco: cabeceo y balanceo suaves (más con mar de fondo), y el meneo de un golpe.
    const b = this.boat.root;
    let bumpR = 0;
    if (this.bumpT >= 0) {
      this.bumpT += dt;
      bumpR = Math.sin(this.bumpT * 22) * Math.exp(-this.bumpT * 3.5) * 0.12 * this.bumpK;
      if (this.bumpT > 2) this.bumpT = -1;
    }
    const swell = 1 + st * 2.2;
    b.position.set(pose.x, 0.02 + Math.sin(t * 1.6) * 0.05 * swell, pose.z);
    b.rotation.set(Math.sin(t * 1.1) * 0.02 * swell - Math.min(0.07, spd * 0.008) + bumpR * 0.5, pose.heading, pose.roll + Math.sin(t * 1.3) * 0.025 * swell + bumpR);
    const fx = Math.sin(pose.heading);
    const fz = Math.cos(pose.heading);
    this.boatsU[0] = pose.x;
    this.boatsU[1] = pose.z;
    this.boatsU[2] = pose.heading;
    this.boatsU[3] = spd;
    this.water.setArray4('boats', this.boatsU);
    this.updateWake(dt, pose);
    this.updateSkipper(dt, t, pose, mode);
    this.updateBoatFx(dt, t, pose, mode);
    this.buoys.forEach((by, i) => {
      by.node.position.y = Math.sin(t * 1.4 + by.ph) * 0.12 * swell;
      by.node.rotation.z = Math.sin(t * 1.1 + by.ph) * 0.08 * swell;
      by.node.computeWorldMatrix(true).copyToArray(this.buoyMats, i * 16);
    });
    for (const bp of this.buoyParts) bp.thinInstanceBufferUpdated('matrix');
    // Barcas amarradas: se mecen (solo si estás cerca del puerto).
    if (Math.abs(pose.x - HARBOUR.x) < 160 && pose.z - this.harbourZ < 200)
      this.moored.forEach((m, i) => {
        m.position.y = 0.02 + Math.sin(t * 1.2 + i * 1.7) * 0.04;
        m.rotation.z = Math.sin(t * 0.9 + i) * 0.025;
      });
    // Lámpara: luz en el agua y en la cubierta, más fuerte cuanto más oscuro.
    const lampT = this.lampOn ? Math.min(1.6, smoothstep(0.35, 0.9, this.dusk) * (1 + 0.6 * this.lampBoost) + 0.35 * this.lampBoost) : 0;
    this.lampK += (lampT - this.lampK) * Math.min(1, dt * 2);
    this.water.setVector3('lampPos', this.boat.lamp.getAbsolutePosition());
    this.water.setFloat('lampI', this.lampK);
    this.lampLight.intensity = this.lampK * 1.6;
    this.updateGulls(t);
    this.lampCol.copyFromFloats(1, 0.85, 0.5).scaleToRef(0.5 + 0.5 * Math.max(0, Math.sin(t * 1.6)), this.lh.lanternMat.emissiveColor);
    if (this.lh.beam.isEnabled()) this.lh.beamNode.rotation.y = t * 0.7;
    if (this.seal) {
      // La foca respira hondo al sol.
      this.seal.scaling.set(1.4 * (1 + 0.04 * Math.sin(t * 1.1)), 1.4 * (1 + 0.07 * Math.sin(t * 1.1)), 1.4);
    }
    this.critters.update(dt, t, pose, mode, Math.max(0, this.dusk), this.lampK, this.low);
    this.fx.update(dt, this.camera);
    // La sombra sigue al barco a saltos de rejilla: solo se repinta al cambiar de celda.
    const g = this.shadowSnap;
    const sx = Math.round(pose.x / g) * g;
    const sz = Math.round(pose.z / g) * g;
    const cell = sx + ',' + sz;
    if (cell !== this.shadowCell) {
      this.shadowCell = cell;
      this.sun.direction.scaleToRef(-120, this.tmpV);
      this.sun.position.set(sx + this.tmpV.x, this.tmpV.y, sz + this.tmpV.z);
      this.shadow.getShadowMap()?.resetRefreshCounter();
    }
    this.updateTroll(pose);
    this.updateCamera(dt, pose, mode, snap);
    void fx;
    void fz;
    void sk;
  }

  /** El patrón: se balancea, se inclina en las curvas, se echa atrás al acelerar y mira al agua fondeado. */
  private updateSkipper(dt: number, t: number, pose: BoatPose, mode: CamMode) {
    const n = this.boat.skipperNode;
    const spd = Math.abs(pose.speed);
    const yawT = mode === 'anchor' ? 1.25 : 0;
    let yaw = n.rotation.y + (yawT - n.rotation.y) * Math.min(1, dt * 2.5);
    let y = this.boat.skipperY + Math.abs(Math.sin(t * 1.6)) * 0.025;
    let rz = -pose.roll * 2.2 + Math.sin(t * 1.9) * 0.04;
    let rx = -Math.min(0.2, spd * 0.018) + Math.sin(t * 1.3) * 0.02;
    let sy = 1;
    if (this.celT >= 0) {
      // ¡Bien! Salto con vuelta entera.
      this.celT += dt;
      const k = Math.min(1, this.celT / 1.1);
      y += Math.sin(Math.PI * k) * 0.75;
      yaw = yawT + k * Math.PI * 2;
      sy = 1 + 0.15 * Math.sin(Math.PI * k * 2);
      if (k >= 1) this.celT = -1;
    }
    if (this.bumpT >= 0) rz += Math.sin(this.bumpT * 18) * Math.exp(-this.bumpT * 2.5) * 0.5 * this.bumpK;
    // Fondeado: de vez en cuando se estira (bostezo de pescador).
    if (mode === 'anchor' && this.celT < 0) {
      const c = (t % 14) / 14;
      if (c > 0.9) sy = 1 + 0.1 * Math.sin(((c - 0.9) / 0.1) * Math.PI);
    }
    n.position.y = y;
    n.rotation.set(rx, yaw, rz);
    n.scaling.set(1, sy, 1);
  }

  /** Humo del escape, rociones de proa (más con temporal) y ondas fondeado. */
  private updateBoatFx(dt: number, t: number, pose: BoatPose, mode: CamMode) {
    const fx = Math.sin(pose.heading);
    const fz = Math.cos(pose.heading);
    const spd = Math.abs(pose.speed);
    const fxs = this.fx;
    // Humo: bocanadas suaves al ralentí, seguidas navegando y oscuras al acelerar fuerte.
    this.smokeT -= dt;
    const acc = (spd - this.lastSpeed) / Math.max(dt, 1e-3);
    this.lastSpeed = spd;
    if (this.smokeT <= 0 && mode !== 'attract') {
      Vector3.TransformCoordinatesToRef(this.boat.exhaust, this.boat.root.getWorldMatrix(), this.exW);
      fxs.smoke(this.exW.x, this.exW.y, this.exW.z, -fx * spd * 0.6 + 0.3, -fz * spd * 0.6, acc > 2.5 ? 1 : 0);
      this.smokeT = spd > 0.5 ? (this.low ? 0.25 : 0.14) : 0.7;
    }
    // Rociones de proa: con velocidad y cuando la proa pega con la ola.
    this.sprayT -= dt;
    const hit = Math.sin(t * 1.6 + 0.6);
    if (spd > 4.5 && this.sprayT <= 0) {
      const k = Math.min(1.4, spd / 8) * (1 + this.storm);
      const side = Math.random() < 0.5 ? -1 : 1;
      const rx = fz * side;
      const rz = -fx * side;
      fxs.spray(pose.x + fx * 3.1 + rx * 0.5, pose.z + fz * 3.1 + rz * 0.5, rx * 2.2 + fx * spd * 0.4, rz * 2.2 + fz * spd * 0.4, k);
      this.sprayT = (hit > 0.85 ? 0.05 : 0.35) / (1 + this.storm * 2) * (this.low ? 2 : 1);
      if (hit > 0.9 && spd > 7) fxs.splash(pose.x + fx * 3.3, pose.z + fz * 3.3, 0.8 * k, this.low ? 2 : 4);
    }
    // Fondeado: ondas tranquilas alrededor (y alguna gota del aparejo).
    this.rippleT -= dt;
    if (mode === 'anchor' && this.rippleT <= 0) {
      const a = Math.random() * Math.PI * 2;
      fxs.ripple(pose.x + Math.cos(a) * 1.8, pose.z + Math.sin(a) * 1.8, 0.5);
      this.rippleT = 1.5 + Math.random() * 2;
    }
  }

  // ---------------------------------------------------------------- ganchos opcionales (BoatMode)

  /** El patrón lo celebra (salto con vuelta). Llamar al sacar una buena pieza. */
  celebrate() {
    this.celT = 0;
  }

  /**
   * Golpe (choque con otro barco, roca o pantalán): meneo del barco y del patrón, salpicón y temblor de
   * cámara. `k` 0..1 = fuerza. `x, z` opcionales: dónde salpica (por defecto, la proa).
   */
  bump(k = 1, x?: number, z?: number) {
    this.bumpT = 0;
    this.bumpK = clamp(k, 0.2, 1.5);
    const r = this.boat.root;
    const fx = Math.sin(r.rotation.y);
    const fz = Math.cos(r.rotation.y);
    this.fx.splash(x ?? r.position.x + fx * 3, z ?? r.position.z + fz * 3, 0.8 + k * 0.8, this.low ? 4 : 10);
    this.shakeK = Math.max(this.shakeK, 0.35 * this.bumpK);
  }
  private shakeK = 0;
  /** Acerca/aleja la cámara (1 = normal). Para capturas y pruebas. */
  camZoom = 1;
  /** Cámara fija (capturas para pósters/vídeos): posición y objetivo; null = la normal. */
  camFix: { pos: Vector3; tgt: Vector3 } | null = null;
  debugCam(pos?: [number, number, number], tgt?: [number, number, number]) {
    this.camFix = pos && tgt ? { pos: new Vector3(...pos), tgt: new Vector3(...tgt) } : null;
  }

  /** Salpicón en el agua (pez que sale, ancla que cae...). */
  splash(x: number, z: number, size = 1) {
    this.fx.splash(x, z, size, this.low ? 3 : 7);
  }

  /** Para pruebas (con ?debug): 'pod' delfines, 'solo' salto, 'gull' gaviota en el techo. */
  debugCritter(what: 'pod' | 'solo' | 'gull') {
    this.critters.debug(what);
  }

  /** Curry: largo de hilo fuera (m); 0 lo oculta. */
  setTroll(len: number) {
    this.trollLen = len;
  }

  private updateTroll(pose: BoatPose) {
    if (this.trollLen <= 0.5) {
      this.troll?.setEnabled(false);
      return;
    }
    const fx = Math.sin(pose.heading);
    const fz = Math.cos(pose.heading);
    const L = this.trollLen;
    const entry = 3.2 + Math.min(10, L * 0.35);
    const [a, b, c] = this.trollPts;
    // De la mano (popa, a estribor) al agua, y luego bajando hacia el pajarito.
    a.set(pose.x - fx * 2.6 + fz * 0.7, 1.05, pose.z - fz * 2.6 - fx * 0.7);
    b.set(pose.x - fx * entry, 0.03, pose.z - fz * entry);
    c.set(pose.x - fx * (3 + L * 0.95), -2.2, pose.z - fz * (3 + L * 0.95));
    if (!this.troll) {
      this.troll = MeshBuilder.CreateLines('troll', { points: this.trollPts, updatable: true }, this.scene);
      this.troll.color = new Color3(0.95, 0.95, 0.9);
      this.troll.alpha = 0.85;
      this.troll.isPickable = false;
      this.troll.alwaysSelectAsActiveMesh = true;
    } else MeshBuilder.CreateLines('troll', { points: this.trollPts, instance: this.troll }, this.scene);
    this.troll.setEnabled(true);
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
    const n = Math.min(WAKE_MAX, this.wakePts.length + 1);
    if (n < 2) {
      this.wake.setEnabled(false);
      return;
    }
    this.wake.setEnabled(true);
    const P = this.wakePos;
    const C = this.wakeCol;
    const U = this.wakeUv;
    const first = this.wakePts.length + 1 - n;
    const bx = pose.x - fx * 3.1;
    const bz = pose.z - fz * 3.1;
    const bv = Math.abs(pose.speed);
    const px = (i: number) => (i + first < this.wakePts.length ? this.wakePts[i + first].x : bx);
    const pz = (i: number) => (i + first < this.wakePts.length ? this.wakePts[i + first].z : bz);
    for (let i = 0; i < WAKE_MAX; i++) {
      const j = Math.min(i, n - 1);
      const p = j + first < this.wakePts.length ? this.wakePts[j + first] : null;
      const x = px(j);
      const z = pz(j);
      let dx = px(Math.min(n - 1, j + 1)) - px(Math.max(0, j - 1));
      let dz = pz(Math.min(n - 1, j + 1)) - pz(Math.max(0, j - 1));
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const age = p ? now - p.t : 0;
      const w = 0.6 + age * (0.9 + Math.min(1, (p ? p.v : bv) / MAXV) * 0.7);
      // Los puntos sobrantes se pegan al último con alfa 0 (triángulos degenerados, invisibles).
      const a = i >= n ? 0 : clamp(1 - age / LIFE, 0, 1) * clamp((p ? p.v : bv) / 3, 0, 1) * 0.85;
      const o = i * 6;
      P[o] = x - dz * w;
      P[o + 1] = 0.05;
      P[o + 2] = z + dx * w;
      P[o + 3] = x + dz * w;
      P[o + 4] = 0.05;
      P[o + 5] = z - dx * w;
      const c = i * 8;
      C[c] = C[c + 1] = C[c + 2] = C[c + 4] = C[c + 5] = C[c + 6] = 1;
      C[c + 3] = C[c + 7] = a;
      const u = i * 4;
      U[u] = 0;
      U[u + 1] = j * 0.12;
      U[u + 2] = 1;
      U[u + 3] = j * 0.12;
    }
    this.wake.updateVerticesData(VertexBuffer.PositionKind, P);
    this.wake.updateVerticesData(VertexBuffer.ColorKind, C);
    this.wake.updateVerticesData(VertexBuffer.UVKind, U);
  }

  private updateCamera(dt: number, pose: BoatPose, mode: CamMode, snap: boolean) {
    const fx = Math.sin(pose.heading);
    const fz = Math.cos(pose.heading);
    let pos: Vector3;
    let tgt: Vector3;
    const tall = this.aspect < 1;
    if (mode === 'sail') {
      // Vista desde arriba (norte arriba), algo inclinada; se adelanta hacia donde vas.
      // Más baja y cerca que antes: el barco se ve grande y la costa con perspectiva. Se abre con la velocidad.
      const lead = pose.speed * 1.2;
      tgt = new Vector3(pose.x + fx * lead, 0, pose.z + fz * lead + (tall ? 3 : 2));
      pos = tgt.add((tall ? new Vector3(0, 23, -19) : new Vector3(0, 16, -18)).scale(1 + Math.min(1, Math.abs(pose.speed) / MAXV) * 0.55));
    } else if (mode === 'anchor') {
      // En vertical el visor ocupa la mitad de abajo: el barco se sube a la parte de arriba.
      // En vertical el visor va arriba: el barco queda en el centro-bajo, entre el visor y los botones.
      tgt = new Vector3(pose.x, 0.5, pose.z + (tall ? 5 : 2));
      // Más baja que navegando: se ve el horizonte y el cielo (el ocaso, la lámpara de noche).
      pos = tgt.add(tall ? new Vector3(-5, 15, -17) : new Vector3(-6, 9.5, -16));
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
    if (this.camZoom !== 1) pos = tgt.add(pos.subtract(tgt).scale(this.camZoom));
    if (this.camFix) {
      pos = this.camFix.pos;
      tgt = this.camFix.tgt;
    }
    const k = snap ? 1 : 1 - Math.exp(-(mode === 'attract' ? 1.2 : 3) * dt);
    this.camPos = Vector3.Lerp(this.camPos, pos, k);
    this.camTgt = Vector3.Lerp(this.camTgt, tgt, k);
    this.camera.position.copyFrom(this.camPos);
    if (this.shakeK > 0.002) {
      // Temblor de cámara tras un golpe.
      const a = this.shakeK;
      this.shake.set(Math.sin(this.t * 61) * a, Math.sin(this.t * 47 + 1) * a * 0.6, Math.sin(this.t * 53 + 2) * a);
      this.camera.position.addInPlace(this.shake);
      this.shakeK *= Math.exp(-dt * 5);
    }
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
