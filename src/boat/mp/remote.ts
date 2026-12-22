/**
 * Barcos de los amigos en el mar: cada uno con SU barco de la tienda (casco y decoraciones), como
 * instancias de una malla por combinación (sin mallas nuevas por barco), con su patrón, bombillas
 * (material propio de los rivales, no el de tu luz), estela en el agua (los dos más cercanos, como los
 * rivales) y una etiqueta con el nombre encima. Si no llega su casco, un llaüt con una librea de amigo.
 *
 * Para que no se confundan con los barcos de la IA (que no llevan nada de esto): etiqueta verde con un
 * muñeco y el nombre, un rombo de luz verde flotando sobre el barco, los amigos que lleva a bordo y, si
 * el barco queda fuera de la pantalla, una flecha en el borde con su nombre y la distancia (tocarla lo
 * marca como destino).
 */
import { Color3, MeshBuilder, StandardMaterial, TransformNode, Vector3, type InstancedMesh, type Mesh } from '@babylonjs/core';
import { buildLlaut, buildLampMesh, buildPlayerBoat, LIVERY, type Livery } from '../gfx/llaut';
import { HULLS, DECOR } from '../catalog';
import type { BoatScene } from '../scene';
import { MATE_SLOTS, PERSON_SVG, mateSource, projector } from './mates';

/** Color de los amigos (etiquetas, rombo, minimapa): verde, que no lo usa nadie más en el mar. */
export const FRIEND_COLOR = '#3fdc7e';
const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m / 10) * 10} m`);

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
  /** amigos que lleva a bordo (su librea, para la ropa) */
  crew?: number[];
  /** marcado como destino («Ir hacia») */
  pin?: boolean;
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
  edge: HTMLButtonElement;
  marker: InstancedMesh;
  crew: InstancedMesh[];
  crewSig: string;
  skPos: Vector3;
  name: string;
  pin: boolean;
  dist: number;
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
  private markerSrc: Mesh | null = null;
  private tags: HTMLDivElement;
  private tmp = new Vector3();
  private t = 0;
  private proj: ReturnType<typeof projector>;
  private hudT = 0;
  private hudTop = 0;
  /** Tocar la flecha del borde (o la etiqueta) de un amigo. */
  onPick: ((u: string) => void) | null = null;

  constructor(
    private bs: BoatScene,
    private canvas: HTMLCanvasElement,
    host: HTMLElement,
  ) {
    this.tags = document.createElement('div');
    this.tags.className = 'mp-tags';
    host.appendChild(this.tags);
    this.proj = projector(bs, canvas);
  }

  /** Rombo de luz verde sobre los barcos de los amigos (los de la IA no lo llevan). */
  private marker(): Mesh {
    if (this.markerSrc) return this.markerSrc;
    const s = this.bs.scene;
    const m = MeshBuilder.CreatePolyhedron('friendMarkerSrc', { type: 1, size: 0.55 }, s);
    m.scaling.y = 1.6;
    const mat = new StandardMaterial('friendMarkerM', s);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.FromHexString(FRIEND_COLOR);
    mat.fogEnabled = false;
    m.material = mat;
    m.isVisible = false;
    m.isPickable = false;
    this.markerSrc = m;
    return m;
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
    const marker = this.marker().createInstance(`friendM-${v.u}`);
    marker.parent = node;
    marker.position.set(0, 6.2, 0);
    marker.isPickable = false;
    const tag = document.createElement('div');
    tag.className = 'mp-tag mp-friend';
    tag.style.setProperty('--c', LIVERY_TAG[v.lv % LIVERY_TAG.length]);
    tag.addEventListener('pointerdown', (e) => e.stopPropagation());
    tag.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onPick?.(v.u);
    });
    this.tags.appendChild(tag);
    const edge = document.createElement('button');
    edge.className = 'mp-edge';
    edge.hidden = true;
    edge.addEventListener('pointerdown', (e) => e.stopPropagation());
    edge.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onPick?.(v.u);
    });
    this.tags.appendChild(edge);
    return { node, body, lamp, skipper, key, lv: v.lv, tag, edge, marker, crew: [], crewSig: '', skPos: src.skPos.clone(), name: v.n, pin: false, dist: 0, ph: this.boats.size * 1.7, sig: '', x: v.x, z: v.z, h: v.h };
  }

  /** Los amigos que lleva a bordo (figuras con su ropa, junto al patrón). */
  private setCrew(b: Boat, crew: number[]) {
    const sig = crew.join(',');
    if (sig === b.crewSig) return;
    b.crewSig = sig;
    for (const m of b.crew) m.dispose();
    b.crew = crew.slice(0, MATE_SLOTS.length).map((lv, i) => {
      const m = mateSource(this.bs.scene, lv).createInstance(`friendC-${b.node.name}-${i}`);
      m.parent = b.node;
      const s = MATE_SLOTS[i];
      const base = b.skPos.lengthSquared() > 0 ? b.skPos : new Vector3(0.05, 0.75, -2.3);
      m.position.set(base.x + s.x, base.y + s.z * 0.04, base.z + s.z);
      m.rotation.y = s.yaw;
      m.isPickable = false;
      return m;
    });
  }

  private drop(u: string) {
    const b = this.boats.get(u);
    if (!b) return;
    b.body.dispose();
    b.lamp.dispose();
    b.skipper?.dispose();
    b.marker.dispose();
    for (const m of b.crew) m.dispose();
    b.node.dispose();
    b.tag.remove();
    b.edge.remove();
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
      b.marker.rotation.y = t * 1.6;
      b.marker.position.y = 6.2 + Math.sin(t * 2.2 + b.ph) * 0.25;
      this.setCrew(b, v.crew ?? []);
      b.name = v.n;
      b.pin = !!v.pin;
      b.dist = Math.hypot(v.x - me.x, v.z - me.z);
      const far = b.dist > 150 ? fmtDist(b.dist) : '';
      const sig = `${v.n}|${v.sub}|${v.age > 6 ? 1 : 0}|${fmtDist(b.dist)}|${b.pin ? 1 : 0}`;
      if (sig !== b.sig) {
        b.sig = sig;
        const sub = [v.sub, far].filter(Boolean).join(' · ');
        b.tag.innerHTML = `<b><i>${PERSON_SVG}</i>${v.n}</b>${sub ? `<small>${sub}</small>` : ''}`;
        b.tag.classList.toggle('stale', v.age > 6);
        b.tag.classList.toggle('pin', b.pin);
        b.edge.classList.toggle('pin', b.pin);
        b.edge.innerHTML = `<i class="mp-edge-ar"></i><span><b>${v.n}</b><small>${fmtDist(b.dist)}</small></span>`;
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
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const cam = this.bs.camera;
    const cp = cam.globalPosition;
    const fwd = cam.getForwardRay(1).direction;
    const fl = Math.hypot(fwd.x, fwd.z) || 1;
    // Las flechas van por un óvalo que no baja hasta los mandos (el timón y la botonera están abajo).
    // Lo de arriba lo tapa el HUD (barra, sonda, minimapa; fondeado, la ventana del fondo): debajo de eso.
    if (--this.hudT <= 0) {
      this.hudT = 30;
      const inst = document.querySelector<HTMLElement>('.bm-hud .bm-inst');
      let b = inst && inst.offsetParent !== null ? inst.getBoundingClientRect().bottom : 0;
      const hint = document.querySelector<HTMLElement>('.bm-hud .bm-hint.bm-on');
      if (hint && hint.offsetHeight) b = Math.max(b, hint.getBoundingClientRect().bottom);
      this.hudTop = Math.max(r.top + 60, Math.min(r.top + r.height * 0.55, b + 8));
    }
    const cx = r.left + r.width / 2;
    const top = this.hudTop + 26;
    const bottom = Math.max(top + 40, r.top + r.height * 0.62);
    const cy = (top + bottom) / 2;
    const rx = r.width / 2 - 56;
    const ry = (bottom - top) / 2;
    for (const b of this.boats.values()) {
      // Se ve el barco (no solo la etiqueta) fuera del HUD: etiqueta encima (sin meterse bajo el HUD).
      this.tmp.set(b.node.position.x, 1, b.node.position.z);
      const hull = this.proj(this.tmp);
      const seen = !!hull && hull.x > r.left + 20 && hull.x < r.right - 20 && hull.y > this.hudTop + 12 && hull.y < r.bottom - 8;
      this.tmp.y = 7.4;
      const p = seen ? this.proj(this.tmp) : null;
      if (seen && hull) {
        b.tag.hidden = false;
        b.edge.hidden = true;
        const s = Math.max(0.72, Math.min(1, 160 / hull.dist));
        const x = p?.x ?? hull.x;
        const y = Math.min(hull.y - 6, Math.max(p?.y ?? hull.y - 40, this.hudTop + 44));
        b.tag.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,-100%) scale(${s.toFixed(2)})`;
        continue;
      }
      b.tag.hidden = true;
      b.edge.hidden = false;
      // Rumbo hacia el amigo respecto a donde mira la cámara (0 = de frente, + = a la derecha).
      const dx = b.node.position.x - cp.x;
      const dz = b.node.position.z - cp.z;
      const a = Math.atan2(fwd.x / fl * dz - fwd.z / fl * dx, (fwd.x / fl) * dx + (fwd.z / fl) * dz);
      const ex = cx - Math.sin(a) * rx;
      const ey = cy - Math.cos(a) * ry;
      b.edge.style.transform = `translate3d(${ex.toFixed(1)}px,${ey.toFixed(1)}px,0) translate(-50%,-50%)`;
      b.edge.style.setProperty('--a', `${(-a).toFixed(3)}rad`);
    }
  }

  /** Dónde está cada amigo (para el minimapa). */
  positions(): { u: string; x: number; z: number; n: string; pin: boolean }[] {
    return [...this.boats.entries()].map(([u, b]) => ({ u, x: b.x, z: b.z, n: b.name, pin: b.pin }));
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
    this.markerSrc?.dispose();
    this.markerSrc = null;
    this.tags.remove();
    this.bs.setWake(0, 0, 0, 0, -1);
    this.bs.setWake(1, 0, 0, 0, -1);
  }
}
