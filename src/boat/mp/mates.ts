/**
 * Amigos a bordo: figuras de pescador con otra ropa (como la del patrón, pero cada uno con su color) de pie
 * en la cubierta de MI barco cuando voy en el de otro o otros van en el mío, con su nombre encima. Las mismas
 * figuras (como instancias) van en los barcos de los amigos que llevan gente.
 */
import { Matrix, TransformNode, Vector3, type InstancedMesh, type Mesh, type Scene } from '@babylonjs/core';
import { buildMateMesh, type SkipperLook } from '../gfx/llaut';
import type { BoatScene } from '../scene';

/** Ropa de cada amigo (índice = su librea). Ninguna amarilla: la del impermeable amarillo es la tuya. */
export const MATE_LOOKS: SkipperLook[] = [
  { coat: '#2a9d8f', pants: '#26303a', hat: '#f7f2e8', hatBand: '#264653', beard: '#2a1a14', skin: '#eab48c' },
  { coat: '#e05a47', pants: '#1c2738', hat: '#24385c', hatBand: '#14203a', beard: '#c9a06a', skin: '#f0c6a0' },
  { coat: '#8a5bd0', pants: '#2b2f38', hat: '#f2c230', hatBand: '#c99a1a', beard: '#6b4528', skin: '#c98e66' },
  { coat: '#f08a2c', pants: '#26303a', hat: '#2a9d8f', hatBand: '#1d6e64', beard: '#3a2418', skin: '#8d5a3b' },
  { coat: '#3d7fd0', pants: '#1c2738', hat: '#ee6c4d', hatBand: '#b84a30', beard: '#d8d2c6', skin: '#eab48c' },
  { coat: '#4fbf5a', pants: '#2b2f38', hat: '#7b4bb7', hatBand: '#56338a', beard: '#2a1a14', skin: '#d9a07a' },
];
export const mateColor = (lv: number) => MATE_LOOKS[((lv % MATE_LOOKS.length) + MATE_LOOKS.length) % MATE_LOOKS.length].coat;

const sources = new WeakMap<Scene, Mesh[]>();
/** Malla de origen (invisible) de cada ropa; las figuras son instancias. */
export function mateSource(s: Scene, lv: number): Mesh {
  let list = sources.get(s);
  if (!list) sources.set(s, (list = []));
  const i = ((lv % MATE_LOOKS.length) + MATE_LOOKS.length) % MATE_LOOKS.length;
  let m = list[i];
  if (!m || m.isDisposed()) {
    m = buildMateMesh(s, `mateSrc${i}`, MATE_LOOKS[i]);
    m.isVisible = false;
    m.isPickable = false;
    list[i] = m;
  }
  return m;
}
export function disposeMateSources(s: Scene) {
  for (const m of sources.get(s) ?? []) m?.dispose();
  sources.delete(s);
}

/** Sitios en cubierta respecto al patrón (x a babor/estribor, z hacia proa) y hacia dónde mira cada uno. */
export const MATE_SLOTS: { x: number; z: number; yaw: number }[] = [
  // En la bañera, alrededor del patrón (el hueco que hay en todos los cascos), mirando cada uno a su banda.
  { x: 0.66, z: 0.42, yaw: 1.25 },
  { x: -0.62, z: -0.38, yaw: -1.3 },
  { x: 0.58, z: -0.5, yaw: 1.45 },
  { x: -0.66, z: 0.5, yaw: -1.15 },
  { x: 0.0, z: -0.85, yaw: 3.0 },
];

/** Proyección de un punto del mundo a la pantalla (CSS px). Devuelve null si queda detrás de la cámara. */
export function projector(bs: BoatScene, canvas: HTMLCanvasElement) {
  const out = new Vector3();
  return (p: Vector3): { x: number; y: number; dist: number } | null => {
    const eng = bs.engine;
    const w = eng.getRenderWidth();
    const h = eng.getRenderHeight();
    if (!w || !h) return null;
    const cam = bs.camera;
    const r = canvas.getBoundingClientRect();
    const vp = cam.viewport.toGlobal(w, h);
    Vector3.ProjectToRef(p, Matrix.IdentityReadOnly, bs.scene.getTransformMatrix(), vp, out);
    if (!(out.z > 0 && out.z < 1)) return null;
    return { x: r.left + (out.x * canvas.clientWidth) / w, y: r.top + (out.y * canvas.clientHeight) / h, dist: Vector3.Distance(p, cam.globalPosition) };
  };
}

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7.5" r="4"/><path d="M4 21c.7-4.6 3.9-7.2 8-7.2s7.3 2.6 8 7.2z"/></svg>';
export const PERSON_SVG = PERSON;

export interface MateView {
  u: string;
  n: string;
  lv: number;
  /** es el patrón del barco (va al timón) */
  skipper?: boolean;
}

interface Fig {
  node: TransformNode;
  mesh: InstancedMesh;
  tag: HTMLDivElement;
  slot: number;
  lv: number;
  ph: number;
  pos: Vector3;
}

/** Figuras de los amigos en MI barco. */
export class Mates {
  private figs = new Map<string, Fig>();
  private tags: HTMLDivElement;
  private proj: ReturnType<typeof projector>;
  private t = 0;
  private tmp = new Vector3();

  constructor(
    private bs: BoatScene,
    canvas: HTMLCanvasElement,
    host: HTMLElement,
  ) {
    this.tags = document.createElement('div');
    this.tags.className = 'mp-tags mp-mates';
    host.appendChild(this.tags);
    this.proj = projector(bs, canvas);
  }

  get count() {
    return this.figs.size;
  }

  private drop(u: string) {
    const f = this.figs.get(u);
    if (!f) return;
    f.mesh.dispose();
    f.node.dispose();
    f.tag.remove();
    this.figs.delete(u);
  }

  /** Cada fotograma: quién va a bordo conmigo (sin mí) y si estamos fondeados (miran al agua). */
  update(dt: number, list: MateView[], anchored: boolean) {
    this.t += dt;
    const seen = new Set<string>();
    const used = new Set<number>();
    const want = new Set(list.map((m) => m.u));
    for (const [u, f] of this.figs) if (want.has(u)) used.add(f.slot);
    const boat = this.bs.boat;
    const sk = boat.skipperNode.position;
    for (const m of list.slice(0, MATE_SLOTS.length)) {
      seen.add(m.u);
      let f = this.figs.get(m.u);
      if (f && f.lv !== m.lv) {
        this.drop(m.u);
        f = undefined;
      }
      if (!f) {
        let slot = 0;
        while (used.has(slot) && slot < MATE_SLOTS.length - 1) slot++;
        used.add(slot);
        const node = new TransformNode(`mateN-${m.u}`, this.bs.scene);
        node.parent = boat.root;
        const mesh = mateSource(this.bs.scene, m.lv).createInstance(`mate-${m.u}`);
        mesh.parent = node;
        mesh.isPickable = false;
        const tag = document.createElement('div');
        tag.className = 'mp-tag mp-mate';
        tag.style.setProperty('--c', mateColor(m.lv));
        tag.innerHTML = `<b><i>${PERSON}</i>${esc(m.n)}</b>`;
        this.tags.appendChild(tag);
        f = { node, mesh, tag, slot, lv: m.lv, ph: slot * 1.9 + 0.7, pos: new Vector3() };
        this.figs.set(m.u, f);
      }
      const s = MATE_SLOTS[f.slot];
      // La cubierta sube un poco hacia proa.
      const y = boat.skipperY + s.z * 0.04 + Math.abs(Math.sin(this.t * 1.5 + f.ph)) * 0.025;
      f.node.position.set(sk.x + s.x, y, sk.z + s.z);
      const yaw = anchored ? s.yaw : s.yaw * 0.25;
      f.node.rotation.y += (yaw - f.node.rotation.y) * Math.min(1, dt * 2);
      f.node.rotation.z = Math.sin(this.t * 1.7 + f.ph) * 0.05;
      f.node.rotation.x = Math.sin(this.t * 1.2 + f.ph) * 0.03;
    }
    for (const u of [...this.figs.keys()]) if (!seen.has(u)) this.drop(u);
    this.placeTags();
  }

  private placeTags() {
    // Desde arriba las cabezas quedan juntas: las etiquetas se apilan para no taparse.
    const put: { x: number; y: number }[] = [];
    const figs = [...this.figs.values()].sort((a, b) => a.slot - b.slot);
    for (const f of figs) {
      f.node.computeWorldMatrix(true);
      Vector3.TransformCoordinatesFromFloatsToRef(0, 2.2, 0, f.node.getWorldMatrix(), this.tmp);
      const p = this.proj(this.tmp);
      if (!p || p.dist > 160) {
        if (!f.tag.hidden) f.tag.hidden = true;
        continue;
      }
      f.tag.hidden = false;
      const s = Math.max(0.75, Math.min(1, 40 / p.dist));
      let y = p.y;
      for (let i = 0; i < 6 && put.some((q) => Math.abs(q.x - p.x) < 84 * s && Math.abs(q.y - y) < 26 * s); i++) y -= 26 * s;
      put.push({ x: p.x, y });
      f.tag.style.transform = `translate3d(${p.x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,-100%) scale(${s.toFixed(2)})`;
    }
  }

  dispose() {
    for (const u of [...this.figs.keys()]) this.drop(u);
    this.tags.remove();
  }
}
