import type { BottomType, Spot } from './spot';
import type { Mark } from './fishing';

/**
 * Lo que el pescador sabe de un sitio. Al llegar no conoce el fondo: la profundidad se aprende
 * donde toca la jibionera, las piedras y algueros al engancharse o sacar algas, y las mejores
 * zonas por las capturas. Se guarda entre partidas.
 */
export interface KnowledgeData {
  /** Profundidad conocida por tramos de BIN metros (null = desconocida). */
  depth: (number | null)[];
  /** Tipo de fondo descubierto por tramos ('' = desconocido o arena sin confirmar). */
  feature: ('' | BottomType)[];
  marks: Mark[];
}

export const BIN = 0.5;

export class Knowledge {
  data: KnowledgeData;

  constructor(
    private spot: Spot,
    data?: KnowledgeData,
  ) {
    const n = Math.ceil((spot.maxCast + 10) / BIN);
    this.data = data && data.depth.length === n ? data : { depth: Array(n).fill(null), feature: Array(n).fill(''), marks: [] };
  }

  private bin(x: number): number {
    return Math.max(0, Math.min(this.data.depth.length - 1, Math.floor(x / BIN)));
  }

  /** La jibionera ha tocado fondo aquí: ya sabes la profundidad (con un margen alrededor). */
  revealDepth(x: number, radius = 0.75): boolean {
    let changed = false;
    for (let b = this.bin(x - radius); b <= this.bin(x + radius); b++) {
      if (this.data.depth[b] === null) {
        this.data.depth[b] = Math.round(this.spot.depth((b + 0.5) * BIN) * 10) / 10;
        changed = true;
      }
    }
    return changed;
  }

  /** Enganche o algas: descubres qué hay en esa zona. */
  revealFeature(x: number, kind: BottomType | 'cabo', radius = 2): void {
    if (kind === 'cabo') return;
    for (let b = this.bin(x - radius); b <= this.bin(x + radius); b++) {
      const real = this.spot.bottom((b + 0.5) * BIN);
      if (real === kind) this.data.feature[b] = kind;
    }
    this.revealDepth(x, radius);
  }

  addMark(m: Mark) {
    this.data.marks.push(m);
    if (this.data.marks.length > 60) this.data.marks.shift();
    this.revealDepth(m.x, 1);
  }

  depthAt(x: number): number | null {
    return this.data.depth[this.bin(x)];
  }

  featureAt(x: number): '' | BottomType {
    return this.data.feature[this.bin(x)];
  }

  /** Porcentaje del sitio que ya conoces (para el mentor y la ficha). */
  get knownPct(): number {
    const known = this.data.depth.filter((d) => d !== null).length;
    return Math.round((known / this.data.depth.length) * 100);
  }
}
