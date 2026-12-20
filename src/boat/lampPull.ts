/**
 * Foco de calamarero: con la luz encendida, los bancos que hay a la vista se van arrimando poco a poco
 * hasta quedarse debajo del barco. Lógica pura (sin escena ni HUD) para poder probarla.
 *
 * Límites para que no sea gratis:
 *  - De día la luz casi no se ve: alcance corto y los bancos se arriman muy despacio.
 *  - Solo se arriman unos pocos bancos (los más cercanos), según el foco del barco.
 *  - Encendido dura un rato; luego hay que dejar que se enfríe antes de volver a encenderlo.
 *  - Si mueves mucho el barco con la luz encendida, el banco se espanta y vuelve a su sitio.
 */

export interface PullSchool {
  x: number;
  z: number;
  r: number;
  strength: number;
}

export type LampEvent =
  /** El primer banco ya está debajo del barco. */
  | { type: 'arrived' }
  /** Se ha movido mucho el barco: los bancos se espantan. */
  | { type: 'spooked' }
  /** Se ha acabado el tiempo de la luz (empieza a enfriarse). */
  | { type: 'off' }
  /** Ya se puede volver a encender. */
  | { type: 'ready' };

/** Segundos que dura encendido. */
export const LAMP_ON_S = 80;
/** Segundos de enfriamiento antes de volver a encender. */
export const LAMP_COOL_S = 45;
/** Metros que se puede mover el barco con la luz encendida antes de que se espanten. */
export const LAMP_SPOOK_M = 14;
/** Distancia (m) a la que se queda el banco: «debajo del barco». */
export const LAMP_PARK_M = 3;
/** Alcance de la luz (m) de noche según el nivel del foco (0 = linterna de proa). */
export const LAMP_RANGE = [70, 110, 150];
/** Bancos que se arriman como mucho según el nivel del foco. */
export const LAMP_MAX_SCHOOLS = [1, 2, 3];

/** 0..1: lo que luce la luz según la hora (0 = pleno día, 1 = noche cerrada). */
export function lampDark(duskK: number): number {
  const t = Math.min(1, Math.max(0, (duskK - 0.15) / 0.6));
  return 0.2 + 0.8 * t * t * (3 - 2 * t);
}

export class LampPull {
  /** Segundos que quedan encendido (0 = apagado). */
  on = 0;
  /** Segundos que quedan para poder volver a encender. */
  cool = 0;
  /** Metros recorridos con la luz encendida. */
  moved = 0;
  /** Índices de los bancos que se están arrimando. */
  readonly pulled = new Set<number>();
  private homes: { x: number; z: number }[];
  /** Ritmo de acercamiento (1/s): más de noche y con mejor nota del foco. */
  private k = 0;
  private arrived = false;

  constructor(schools: readonly PullSchool[]) {
    this.homes = schools.map((s) => ({ x: s.x, z: s.z }));
  }

  get ready(): boolean {
    return this.on <= 0 && this.cool <= 0;
  }

  /** Lo cerca que están (0 = donde estaban, 1 = debajo del barco), para pintar. */
  progress(schools: readonly PullSchool[], bx: number, bz: number): number {
    if (!this.pulled.size) return 0;
    let sum = 0;
    for (const i of this.pulled) {
      const h = this.homes[i];
      const s = schools[i];
      const d0 = Math.max(1, Math.hypot(h.x - bx, h.z - bz) - LAMP_PARK_M);
      const d = Math.max(0, Math.hypot(s.x - bx, s.z - bz) - LAMP_PARK_M);
      sum += 1 - Math.min(1, d / d0);
    }
    return sum / this.pulled.size;
  }

  /**
   * Enciende la luz. `level` = nivel del foco (0..2), `power` = nota del minijuego (0..1, sin minijuego 0,5),
   * `dark` = lampDark(hora). `range` y `pull` = multiplicadores del color del foco (tienda, ver loadout.ts):
   * alcance y ritmo con que arrima (1 = luz blanca). Devuelve cuántos bancos se van a arrimar (o -1 si aún no se puede).
   */
  light(schools: readonly PullSchool[], bx: number, bz: number, o: { level: number; power: number; dark: number; range?: number; pull?: number }): number {
    if (!this.ready) return -1;
    const lv = Math.max(0, Math.min(2, Math.round(o.level)));
    const range = LAMP_RANGE[lv] * (0.3 + 0.7 * o.dark) * Math.max(0.3, o.range ?? 1);
    this.on = LAMP_ON_S;
    this.moved = 0;
    this.arrived = false;
    this.pulled.clear();
    // Se arriman en unos 6-25 s según la hora y la nota (el 90 % del camino).
    this.k = (0.03 + 0.12 * o.dark) * (0.7 + 0.6 * Math.max(0, Math.min(1, o.power))) * Math.max(0.3, o.pull ?? 1);
    const near = schools
      .map((s, i) => ({ i, d: Math.hypot(s.x - bx, s.z - bz) }))
      .filter((e) => e.d < range)
      .sort((a, b) => a.d - b.d)
      .slice(0, LAMP_MAX_SCHOOLS[lv]);
    for (const e of near) this.pulled.add(e.i);
    return near.length;
  }

  /** Mueve el sitio de un banco (deriva con la hora): si no está en la luz, vuelve despacio hacia allí. */
  setHome(i: number, x: number, z: number) {
    const h = this.homes[i];
    if (!h) return;
    h.x = x;
    h.z = z;
  }

  /** Sitio de un banco (adonde vuelve cuando no lo arrima la luz). */
  home(i: number): { x: number; z: number } | undefined {
    return this.homes[i];
  }

  /** Nueva salida: todos los bancos a su sitio y el foco frío. */
  reset(schools: PullSchool[]) {
    this.on = 0;
    this.cool = 0;
    this.moved = 0;
    this.pulled.clear();
    schools.forEach((s, i) => {
      const h = this.homes[i];
      if (h) {
        s.x = h.x;
        s.z = h.z;
      }
    });
  }

  /** Apaga ya la luz (por ejemplo al levar ancla): empieza el enfriamiento. */
  stop(): boolean {
    if (this.on <= 0) return false;
    this.on = 0;
    this.cool = LAMP_COOL_S;
    this.pulled.clear();
    return true;
  }

  /**
   * Un paso: los bancos de la luz se arriman al barco; el resto (y todos con la luz apagada) vuelven
   * despacio a su sitio. `movedM` = metros que se ha movido el barco en este paso.
   */
  step(dt: number, schools: PullSchool[], bx: number, bz: number, movedM = 0): LampEvent[] {
    const ev: LampEvent[] = [];
    if (this.on > 0) {
      this.moved += Math.abs(movedM);
      this.on -= dt;
      if (this.moved > LAMP_SPOOK_M) {
        this.on = 0;
        this.cool = LAMP_COOL_S;
        this.pulled.clear();
        ev.push({ type: 'spooked' });
      } else if (this.on <= 0) {
        this.on = 0;
        this.cool = LAMP_COOL_S;
        this.pulled.clear();
        ev.push({ type: 'off' });
      }
    } else if (this.cool > 0) {
      this.cool -= dt;
      if (this.cool <= 0) {
        this.cool = 0;
        ev.push({ type: 'ready' });
      }
    }
    const fPull = 1 - Math.exp(-this.k * dt);
    // De vuelta a casa: unos 40 s (el 90 %).
    const fHome = 1 - Math.exp(-0.055 * dt);
    for (let i = 0; i < schools.length; i++) {
      const s = schools[i];
      const h = this.homes[i];
      if (!h) continue;
      if (this.pulled.has(i)) {
        const dx = s.x - bx;
        const dz = s.z - bz;
        const d = Math.hypot(dx, dz);
        if (d <= LAMP_PARK_M) continue;
        // Se queda a LAMP_PARK_M del barco, por el lado por el que llega.
        const tx = bx + (dx / d) * LAMP_PARK_M;
        const tz = bz + (dz / d) * LAMP_PARK_M;
        s.x += (tx - s.x) * fPull;
        s.z += (tz - s.z) * fPull;
        if (!this.arrived && Math.hypot(s.x - bx, s.z - bz) < Math.max(8, s.r * 0.6)) {
          this.arrived = true;
          ev.push({ type: 'arrived' });
        }
      } else if (s.x !== h.x || s.z !== h.z) {
        s.x += (h.x - s.x) * fHome;
        s.z += (h.z - s.z) * fHome;
        if (Math.abs(s.x - h.x) + Math.abs(s.z - h.z) < 0.05) {
          s.x = h.x;
          s.z = h.z;
        }
      }
    }
    return ev;
  }
}
