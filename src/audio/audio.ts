/**
 * Sonido generado por código (Web Audio): no hace falta ningún fichero.
 * - Ambiente: olas rompiendo suave contra el muelle, viento, gaviotas de día y drizas de noche.
 * - Efectos: lance, chapoteo, carrete, picada, tirones del calamar.
 * - Música chill opcional: acordes suaves generativos.
 */
export class GameAudio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private ambBus!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private noise!: AudioBuffer;
  private brown!: AudioBuffer;
  private waveGain!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private nextSwell = 0;
  private nextGull = 0;
  private nextHalyard = 0;
  private nextChord = 0;
  private chordIdx = 0;
  private day = 1;
  private night = 0;
  musicOn = true;
  ambientOn = true;

  /** Debe llamarse desde un toque del usuario. */
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(ctx.destination);
    this.ambBus = this.bus(0.7);
    this.musicBus = this.bus(0.32);
    this.sfxBus = this.bus(0.8);
    this.noise = this.makeNoise(false);
    this.brown = this.makeNoise(true);

    // Olas: ruido marrón filtrado con oleadas de volumen.
    const waves = this.loop(this.brown);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    this.waveGain = ctx.createGain();
    this.waveGain.gain.value = 0.15;
    waves.connect(lp).connect(this.waveGain).connect(this.ambBus);

    // Viento.
    const wind = this.loop(this.noise);
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 400;
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.02;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.ambBus);
    this.applyToggles();
  }

  private bus(v: number) {
    const g = this.ctx!.createGain();
    g.gain.value = v;
    g.connect(this.master);
    return g;
  }

  private makeNoise(brown: boolean): AudioBuffer {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return buf;
  }

  private loop(buf: AudioBuffer) {
    const s = this.ctx!.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.start();
    return s;
  }

  applyToggles() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.ambBus.gain.setTargetAtTime(this.ambientOn ? 0.7 : 0, t, 0.3);
    this.musicBus.gain.setTargetAtTime(this.musicOn ? 0.32 : 0, t, 0.5);
  }

  /** Llamar cada frame con el estado del entorno. */
  update(env: { windKn: number; night: number; waveAmp: number }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.night = env.night;
    this.day = 1 - env.night;

    if (t > this.nextSwell) {
      const peak = 0.12 + 0.25 * Math.random() * (0.4 + env.waveAmp);
      this.waveGain.gain.cancelScheduledValues(t);
      this.waveGain.gain.setTargetAtTime(peak, t, 0.6);
      this.waveGain.gain.setTargetAtTime(0.08, t + 1.6, 1.2);
      this.nextSwell = t + 3 + Math.random() * 4;
    }
    this.windGain.gain.setTargetAtTime(Math.min(0.12, 0.005 + env.windKn * 0.004), t, 1);
    this.windFilter.frequency.setTargetAtTime(250 + env.windKn * 25, t, 1);

    if (this.day > 0.4 && t > this.nextGull) {
      this.gull(0.4 + Math.random() * 0.6);
      this.nextGull = t + 6 + Math.random() * 14;
    }
    if (this.night > 0.5 && t > this.nextHalyard) {
      this.halyard();
      this.nextHalyard = t + 2 + Math.random() * 7 / (0.3 + env.windKn / 10);
    }
    if (t > this.nextChord) this.playChord();
  }

  // ---------------------------------------------------------------- ambiente

  private gull(dist: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const st = t + i * 0.28;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(1500, st);
      o.frequency.exponentialRampToValueAtTime(800, st + 0.22);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800;
      bp.Q.value = 3;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, st);
      g.gain.linearRampToValueAtTime(0.05 * dist, st + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.25);
      o.connect(bp).connect(g).connect(this.ambBus);
      o.start(st);
      o.stop(st + 0.3);
    }
  }

  /** Tintineo de drizas contra los mástiles del puerto. */
  private halyard() {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const f = 1800 + Math.random() * 1600;
    for (const [mul, vol] of [[1, 0.025], [2.76, 0.012]] as const) {
      const o = ctx.createOscillator();
      o.frequency.value = f * mul;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
      o.connect(g).connect(this.ambBus);
      o.start(t);
      o.stop(t + 1.3);
    }
  }

  // ---------------------------------------------------------------- música

  private playChord() {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    // Re mayor relajado: Dmaj7 - Bm7 - Gmaj7 - A6
    const chords = [
      [50, 54, 57, 61],
      [47, 50, 54, 57],
      [43, 47, 50, 54],
      [45, 49, 52, 54],
    ];
    const notes = chords[this.chordIdx % chords.length];
    this.chordIdx++;
    const dur = 8;
    for (const m of notes) this.pad(m + 12, t, dur, 0.035);
    this.pad(notes[0], t, dur, 0.05);
    // Alguna nota suelta pentatónica encima.
    const penta = [74, 76, 78, 81, 83, 86];
    const k = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < k; i++) {
      const st = t + 1 + Math.random() * 6;
      this.pluck(penta[Math.floor(Math.random() * penta.length)], st);
    }
    this.nextChord = t + dur;
  }

  private hz(m: number) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  private pad(m: number, t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = this.hz(m);
    o.detune.value = (Math.random() - 0.5) * 8;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 2);
    g.gain.setValueAtTime(vol, t + dur - 2);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.5);
    o.connect(lp).connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + dur + 0.6);
  }

  private pluck(m: number, t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = this.hz(m);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.5);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + 2.6);
  }

  // ---------------------------------------------------------------- efectos

  private burst(dur: number, freq: number, vol: number, type: BiquadFilterType = 'lowpass', sweepTo?: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.sfxBus);
    s.start(t, Math.random() * 3);
    s.stop(t + dur + 0.05);
  }

  private tone(freq: number, dur: number, vol: number, type: OscillatorType = 'sine', to?: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  cast() {
    this.burst(0.5, 2500, 0.25, 'bandpass', 600);
  }
  splash() {
    this.burst(0.35, 900, 0.35);
    this.burst(0.15, 3000, 0.08, 'highpass');
  }
  click() {
    this.burst(0.02, 4000, 0.12, 'highpass');
  }
  jerk() {
    this.burst(0.12, 1800, 0.12, 'bandpass', 900);
  }
  bite() {
    this.tone(160, 0.12, 0.4, 'sine', 90);
    this.burst(0.06, 1200, 0.2);
  }
  hook() {
    this.tone(220, 0.2, 0.3, 'triangle', 120);
  }
  drag() {
    // Chicharra del freno.
    for (let i = 0; i < 6; i++) setTimeout(() => this.burst(0.015, 5000, 0.1, 'highpass'), i * 28);
  }
  /** Un "clic" de la chicharra del freno (se llama muchas veces por segundo mientras patina). */
  dragClick() {
    this.burst(0.012, 4200 + Math.random() * 1600, 0.11, 'highpass');
  }
  lost() {
    this.tone(330, 0.5, 0.15, 'sine', 160);
  }
  snap() {
    this.burst(0.08, 6000, 0.4, 'highpass');
  }
  landed() {
    this.splash();
    [74, 78, 81, 86].forEach((m, i) => setTimeout(() => this.tone(this.hz(m), 0.6, 0.12, 'sine'), 120 + i * 110));
  }
  tap() {
    this.tone(900, 0.05, 0.06, 'sine');
  }
}
