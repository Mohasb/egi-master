/**
 * Tirones y lances con el acelerómetro/giroscopio del móvil.
 * En iOS hay que pedir permiso desde un toque del usuario (DeviceMotionEvent.requestPermission).
 */
export type MotionStatus = 'desconocido' | 'concedido' | 'denegado' | 'no-soportado' | 'sin-datos';

type PermissionFn = () => Promise<'granted' | 'denied'>;

export class MotionInput {
  status: MotionStatus = 'desconocido';
  /** Umbral de detección (se ajusta al calibrar). */
  threshold = 0.6;
  onPeak: ((strength: number, raw: number) => void) | null = null;
  /** Último valor (para el indicador de calibración). */
  level = 0;

  private gx = 0;
  private gy = 0;
  private gz = 0;
  private inPeak = false;
  private peak = 0;
  private lastPeakT = 0;
  private gotEvent = false;
  private listening = false;

  static supported(): boolean {
    return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  }

  /** Llamar SIEMPRE dentro de un manejador de toque/clic. */
  async request(): Promise<MotionStatus> {
    if (!MotionInput.supported()) return (this.status = 'no-soportado');
    const DME = window.DeviceMotionEvent as unknown as { requestPermission?: PermissionFn };
    if (typeof DME.requestPermission === 'function') {
      try {
        const r = await DME.requestPermission();
        if (r !== 'granted') return (this.status = 'denegado');
      } catch {
        return (this.status = 'denegado');
      }
    }
    this.listen();
    // Comprobamos que lleguen datos de verdad (los ordenadores suelen no tener sensor).
    await new Promise((r) => setTimeout(r, 1200));
    this.status = this.gotEvent ? 'concedido' : 'sin-datos';
    return this.status;
  }

  private listen() {
    if (this.listening) return;
    this.listening = true;
    window.addEventListener('devicemotion', this.handle);
  }

  stop() {
    window.removeEventListener('devicemotion', this.handle);
    this.listening = false;
  }

  private handle = (e: DeviceMotionEvent) => {
    let lin = 0;
    const a = e.acceleration;
    if (a && a.x !== null && a.y !== null && a.z !== null) {
      lin = Math.hypot(a.x, a.y, a.z);
      if (lin > 0) this.gotEvent = true;
    } else {
      const g = e.accelerationIncludingGravity;
      if (!g || g.x === null || g.y === null || g.z === null) return;
      this.gotEvent = true;
      // Filtro paso alto casero: restamos la gravedad estimada.
      this.gx = this.gx * 0.9 + g.x * 0.1;
      this.gy = this.gy * 0.9 + g.y * 0.1;
      this.gz = this.gz * 0.9 + g.z * 0.1;
      lin = Math.hypot(g.x - this.gx, g.y - this.gy, g.z - this.gz);
    }
    const r = e.rotationRate;
    const rot = r ? Math.hypot(r.alpha ?? 0, r.beta ?? 0, r.gamma ?? 0) : 0;
    if (rot > 0) this.gotEvent = true;
    const score = Math.max(lin / 14, rot / 450);
    this.level = score;
    this.detect(score);
  };

  private detect(score: number) {
    const now = performance.now();
    if (!this.inPeak) {
      if (score > this.threshold && now - this.lastPeakT > 220) {
        this.inPeak = true;
        this.peak = score;
      }
      return;
    }
    this.peak = Math.max(this.peak, score);
    if (score < this.threshold * 0.6) {
      this.inPeak = false;
      this.lastPeakT = now;
      const strength = Math.min(1, 0.2 + (this.peak - this.threshold) / (1.6 * this.threshold));
      this.onPeak?.(strength, this.peak);
    }
  }

  /** Ajusta el umbral a partir de los picos de varios tirones de prueba. */
  calibrate(peaks: number[]) {
    if (!peaks.length) return;
    const sorted = [...peaks].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    this.threshold = Math.max(0.25, median * 0.45);
  }
}
