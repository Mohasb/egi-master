/**
 * Barcos de los amigos en el mar: cada uno con SU barco de la tienda (casco y decoraciones), como
 * instancias de una malla por combinación (sin mallas nuevas por barco), con su patrón, bombillas
 * (material propio de los rivales, no el de tu luz), estela en el agua (los dos más cercanos, como los
 * rivales) y una etiqueta con el nombre encima. Si no llega su casco, un llaüt con una librea de amigo.
 */
import { Matrix, TransformNode, Vector3, type InstancedMesh, type Mesh } from '@babylonjs/core';
import { buildLlaut, buildLampMesh, buildPlayerBoat, LIVERY, type Livery } from '../gfx/llaut';
import { HULLS, DECOR } from '../catalog';
import type { BoatScene } from '../scene';

/** Libreas de los amigos (distintas de la tuya y de los rivales de la IA). */
const FRIEND_LIVERIES: Livery[] = [
  LIVERY.rosita,
  LIVERY.sol,
  { top: '#2a9d8f', band: '#f7f2e8', boot: '#f2c230', bottom: '#264653', rail: '#a8693a', inner: '#e3eeea', cabin: '#f7f2e8', roof: '#2a9d8f', flag: '#f2c230' },
  { top: '#f7f2e8', band: '#7b4bb7', boot: '#f2c230', bottom: '#3b2a5c', rail: '#a8693a', inner: '#eee8f3', cabin: '#f7f2e8', roof: '#7b4bb7', flag: '#7b4bb7' },
  { top: '#e07a2f', band: '#f7f2e8', boot: '#1c2738', bottom: '#1c2738', rail: '#f7f2e8', inner: '#f3e7dc', cabin: '#f7f2e8', roof: '#e07a2f', flag: '#1c2738' },
  { top: '#3d5a80', band: '#e0fbfc', boot: '#ee6c4d', bottom: '#ee6c4d', rail: '#a8693a', inner: '#e3ecf2', cabin: '#f7f2e8', roof: '#3d5a80', flag: '#ee6c4d' },
];
/** Color de cada librea para la etiqueta (el del costado). */
export const LIVERY_TAG = FRIEND_LIVERIES.map((l) => (l.top === '#f4efe4' || l.top === '#f7f2e8' ? l.band : l.top));

export interface RemoteView {
  u: string;
  n: string;
  lv: number;
  /** casco y decoraciones de la tienda (si los ha mandado) */
  hull?: string;
  dc?: string[];
  x: number;
  z: number;
  h: number;
  v: number;
  /** segundos sin noticias */
  age: number;
  /** texto pequeño bajo el nombre (piezas, «fondeado», tripulantes...) */
  sub: string;
}

interface Src {
  body: Mesh;
  skipper: Mesh | null;
  lampPos: Vector3;
  skPos: Vector3;
}
const HULL_IDS = new Set(HULLS.map((h) => h.id as string));
const DECOR_IDS = new Set(DECOR.map((d) => d.id as string));

interface Boat {
  node: TransformNode;
  body: InstancedMesh;
  lamp: InstancedMesh;
  skipper: InstancedMesh | null;
  key: string;
  lv: number;
  tag: HTMLDivElement;
  ph: number;
  sig: string;
  /** pose pintada (suavizada: las correcciones de la red no dan tirones) */
  x: number;
  z: number;
  h: number;
}

export class RemoteBoats {
  private boats = new Map<string, Boat>();
  private src = new Map<string, Src>();
  private lampSrc: Mesh | null = null;
  private tags: HTMLDivElement;
  private out = new Vector3();
  private tmp = new Vector3();
  private t = 0;

  constructor(
    private bs: BoatScene,
    private canvas: HTMLCanvasElement,
    host: HTMLElement,
  ) {
    this.tags = document.createElement('div');
    this.tags.className = 'mp-tags';
    host.appendChild(this.tags);
  }

  /** Qué barco pintar: su casco de la tienda (validado) o, si no lo hay, una librea de amigo. */
  private keyOf(v: RemoteView): string {
    if (v.hull && HULL_IDS.has(v.hull)) return `h:${v.hull}|${(v.dc ?? []).filter((d) => DECOR_IDS.has(d)).sort().join(',')}`;
    return `lv:${v.lv % FRIEND_LIVERIES.length}`;
  }

  private source(key: string, lv: number): Src {
    let src = this.src.get(key);
    if (src) return src;
    const s = this.bs.scene;
    const n = `friend${this.src.size}`;
    if (key.startsWith('h:')) {
      const [hull, dc] = key.slice(2).split('|');
      const g = buildPlayerBoat(s, n, hull, dc ? dc.split(',') : []);
      // Solo se aprovechan el casco y el patrón: sus bombillas y luces usan el material de TU luz.
      g.body.parent = null;
      g.skipper.parent = null;
      const lampPos = g.lamp.position.clone();
      const skPos = new Vector3(g.skipperNode.position.x, g.skipperY, g.skipperNode.position.z);
      g.lamp.dispose();
      g.glow?.dispose();
      g.root.dispose();
      src = { body: g.body, skipper: g.skipper, lampPos, skPos };
    } else {
      const i = lv % FRIEND_LIVERIES.length;
      const b = buildLlaut(s, n, FRIEND_LIVERIES[i], 'none', false, 40 + i);
      src = { body: b.body, skipper: null, lampPos: b.lampPos.clone(), skPos: Vector3.Zero() };
    }
    for (const m of [src.body, src.skipper]) {
      if (!m) continue;
      m.isVisible = false;
      m.isPickable = false;
    }
    this.src.set(key, src);
    return src;
  }

  private make(v: RemoteView): Boat {
    const s = this.bs.scene;
    const key = this.keyOf(v);
    const src = this.source(key, v.lv);
    const node = new TransformNode(`friendN-${v.u}`, s);
    const body = src.body.createInstance(`friendB-${v.u}`);
    body.parent = node;
    body.isPickable = false;
    if (!this.lampSrc) {
      const l = buildLampMesh(s, 'friendLampSrc');
      l.mesh.isVisible = false;
      l.mesh.isPickable = false;
      this.lampSrc = l.mesh;
    }
    const lamp = this.lampSrc.createInstance(`friendL-${v.u}`);
    lamp.parent = node;
    lamp.position.copyFrom(src.lampPos);
    lamp.isPickable = false;
    let skipper: InstancedMesh | null = null;
    if (src.skipper) {
      skipper = src.skipper.createInstance(`friendS-${v.u}`);
      skipper.parent = node;
      skipper.position.copyFrom(src.skPos);
      skipper.isPickable = false;
    }
    const tag = document.createElement('div');
    tag.className = 'mp-tag';
    tag.style.setProperty('--c', LIVERY_TAG[v.lv % LIVERY_TAG.length]);
    this.tags.appendChild(tag);
    return { node, body, lamp, skipper, key, lv: v.lv, tag, ph: this.boats.size * 1.7, sig: '', x: v.x, z: v.z, h: v.h };
  }

  private drop(u: string) {
    const b = this.boats.get(u);
    if (!b) return;
    b.body.dispose();
    b.lamp.dispose();
    b.skipper?.dispose();
    b.node.dispose();
    b.tag.remove();
    this.boats.delete(u);
  }

  /** Cada fotograma: coloca los barcos, la estela de los dos más cercanos y las etiquetas. */
  update(dt: number, list: RemoteView[], me: { x: number; z: number }) {
    this.t += dt;
    const t = this.t;
    const seen = new Set<string>();
    for (const v of list) {
      seen.add(v.u);
      let b = this.boats.get(v.u);
      // Ha cambiado de barco (o de librea): se vuelve a montar.
      if (b && (b.key !== this.keyOf(v) || b.lv !== v.lv)) {
        this.drop(v.u);
        b = undefined;
      }
      if (!b) {
        b = this.make(v);
        this.boats.set(v.u, b);
      }
      // Suavizado: sigue a la pose interpolada (las correcciones pequeñas se reparten en unos fotogramas).
      if (Math.hypot(v.x - b.x, v.z - b.z) > 25) {
        b.x = v.x;
        b.z = v.z;
        b.h = v.h;
      } else {
        const k = Math.min(1, dt * 10);
        b.x += (v.x - b.x) * k;
        b.z += (v.z - b.z) * k;
        b.h += Math.atan2(Math.sin(v.h - b.h), Math.cos(v.h - b.h)) * k;
      }
      const sk = Math.min(1, Math.abs(v.v) / 6);
      b.node.position.set(b.x, 0.02 + Math.sin(t * 1.5 + b.ph) * 0.05, b.z);
      b.node.rotation.set(Math.sin(t * 1.1 + b.ph) * 0.02 - sk * 0.05, b.h, Math.sin(t * 1.3 + b.ph * 2) * 0.03);
      const sig = `${v.n}|${v.sub}|${v.age > 6 ? 1 : 0}`;
      if (sig !== b.sig) {
        b.sig = sig;
        b.tag.innerHTML = `<b>${v.n}</b>${v.sub ? `<small>${v.sub}</small>` : ''}`;
        b.tag.classList.toggle('stale', v.age > 6);
      }
    }
    for (const u of [...this.boats.keys()]) if (!seen.has(u)) this.drop(u);
    // Estela en el agua: los dos más cercanos (el shader tiene sitio para dos barcos más).
    const near = list
      .map((v) => ({ v, d: Math.hypot(v.x - me.x, v.z - me.z) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 2);
    for (let i = 0; i < 2; i++) {
      const n = near[i];
      if (n && n.d < 400) this.bs.setWake(i, n.v.x, n.v.z, n.v.h, Math.abs(n.v.v));
      else this.bs.setWake(i, 0, 0, 0, -1);
    }
    this.placeTags();
  }

  private placeTags() {
    const eng = this.bs.engine;
    const cam = this.bs.camera;
    const w = eng.getRenderWidth();
    const h = eng.getRenderHeight();
    if (!w || !h) return;
    const cw = this.canvas.clientWidth;
    const ch = this.canvas.clientHeight;
    const r = this.canvas.getBoundingClientRect();
    const vp = cam.viewport.toGlobal(w, h);
    const m = this.bs.scene.getTransformMatrix();
    for (const b of this.boats.values()) {
      this.tmp.set(b.node.position.x, 5.2, b.node.position.z);
      const dist = Vector3.Distance(this.tmp, cam.globalPosition);
      Vector3.ProjectToRef(this.tmp, Matrix.IdentityReadOnly, m, vp, this.out);
      const vis = this.out.z > 0 && this.out.z < 1 && dist < 420;
      if (!vis) {
        if (!b.tag.hidden) b.tag.hidden = true;
        continue;
      }
      b.tag.hidden = false;
      const x = r.left + (this.out.x * cw) / w;
      const y = r.top + (this.out.y * ch) / h;
      const s = Math.max(0.7, Math.min(1, 140 / dist));
      b.tag.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,-100%) scale(${s.toFixed(2)})`;
    }
  }

  dispose() {
    for (const u of [...this.boats.keys()]) this.drop(u);
    for (const s of this.src.values()) {
      s.body.dispose();
      s.skipper?.dispose();
    }
    this.src.clear();
    this.lampSrc?.dispose();
    this.lampSrc = null;
    this.tags.remove();
    this.bs.setWake(0, 0, 0, 0, -1);
    this.bs.setWake(1, 0, 0, 0, -1);
  }
}
