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

  // ---------------------------------------------------------------- pelea (avisos y premios)
  // Todo se tiene que entender sin vibración (iOS no la tiene): cada aviso suena distinto.

  /** Tono que empieza un poco más tarde (para arpegios sin setTimeout). */
  private toneAt(delay: number, freq: number, dur: number, vol: number, type: OscillatorType = 'sine', to?: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Aviso de arrancada: «chup» grave (el manto se encoge y va a soltar el chorro). */
  warnJet() {
    this.burst(0.12, 380, 0.55, 'lowpass', 90);
    this.tone(150, 0.14, 0.32, 'sine', 70);
    this.toneAt(0.16, 150, 0.12, 0.26, 'sine', 80);
  }

  /** Aviso de que viene: burbuja aguda que sube. */
  warnCome() {
    this.tone(520, 0.12, 0.16, 'sine', 1100);
    this.toneAt(0.1, 700, 0.1, 0.12, 'sine', 1400);
  }

  /** Suelta perfecta o clavada perfecta: dos blips; sube un semitono por cada punto de combo (máx. 5). */
  perfect(combo = 1) {
    const up = Math.pow(2, Math.min(5, Math.max(0, combo - 1)) / 12);
    this.toneAt(0, 880 * up, 0.08, 0.13, 'sine');
    this.toneAt(0.065, 1320 * up, 0.12, 0.13, 'sine');
  }

  /** Brazo arrancado: el «perdido» atenuado y un desgarro. */
  tornArm() {
    this.burst(0.18, 1400, 0.22, 'bandpass', 300);
    this.tone(300, 0.4, 0.09, 'sine', 150);
  }

  /** Tensión en rojo: crujido suave del hilo. */
  creak() {
    this.burst(0.07, 2600 + Math.random() * 900, 0.09, 'bandpass', 1800);
  }

  /** Agotado: acorde ascendente. */
  exhausted() {
    [69, 73, 76, 81].forEach((m, i) => this.toneAt(i * 0.07, this.hz(m), 0.45, 0.1, 'triangle'));
  }

  /** Nube de tinta del Kraken: borboteo grave. */
  ink() {
    for (let i = 0; i < 5; i++) this.toneAt(i * 0.09 + Math.random() * 0.04, 140 + Math.random() * 120, 0.12, 0.12, 'sine', 60 + Math.random() * 40);
    this.burst(0.6, 300, 0.25, 'lowpass', 120);
  }

  /** Furia final del Kraken: golpe grave y disonante. */
  fury() {
    this.tone(98, 0.6, 0.3, 'sawtooth', 55);
    this.toneAt(0.02, 104, 0.6, 0.18, 'sawtooth', 58);
  }

  /** Chisporroteo de la sartén (cocina del Capitán), ~1,4 s. */
  sizzle() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.08);
    g.gain.setValueAtTime(0.09, t + 1.0);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.45);
    s.connect(hp).connect(g).connect(this.sfxBus);
    s.start(t, Math.random() * 2);
    s.stop(t + 1.5);
    // Chasquidos del aceite.
    for (let i = 0; i < 16; i++) {
      const at = t + Math.random() * 1.3;
      const b = ctx.createBufferSource();
      b.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 3000 + Math.random() * 3000;
      f.Q.value = 2;
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.18 * Math.random() + 0.05, at);
      bg.gain.exponentialRampToValueAtTime(0.0001, at + 0.02);
      b.connect(f).connect(bg).connect(this.sfxBus);
      b.start(at, Math.random() * 3);
      b.stop(at + 0.03);
    }
  }

  // ---------------------------------------------------------------- barco

  private eng: { o: OscillatorNode; o2: OscillatorNode; f: BiquadFilterNode; g: GainNode } | null = null;

  /** Motor del barco: un ronroneo grave que sube de tono y volumen con la velocidad (0..1). 0 lo apaga. */
  engine(k: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.eng) {
      if (k <= 0.01) return;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      const o2 = ctx.createOscillator();
      o2.type = 'square';
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 220;
      const g = ctx.createGain();
      g.gain.value = 0;
      o.connect(f);
      o2.connect(f);
      f.connect(g).connect(this.sfxBus);
      o.start();
      o2.start();
      this.eng = { o, o2, f, g };
    }
    const t = ctx.currentTime;
    const e = this.eng;
    const kk = Math.max(0, Math.min(1, k));
    e.o.frequency.setTargetAtTime(38 + 42 * kk, t, 0.2);
    e.o2.frequency.setTargetAtTime(19 + 21 * kk, t, 0.2);
    e.f.frequency.setTargetAtTime(160 + 380 * kk, t, 0.2);
    e.g.gain.setTargetAtTime(kk > 0.01 ? 0.025 + 0.06 * kk : 0, t, 0.25);
  }

  /** Trueno lejano (tormenta). */
  thunder() {
    this.burst(2.4, 380, 0.5, 'lowpass', 60);
    setTimeout(() => this.burst(1.6, 220, 0.35, 'lowpass', 50), 260);
  }

  /** Choque de cascos: golpe sordo de madera y un crujido. */
  bump(k = 1) {
    this.burst(0.35, 260, 0.55 * k, 'lowpass', 70);
    this.tone(90, 0.3, 0.25 * k, 'triangle', 45);
    setTimeout(() => this.burst(0.5, 1400, 0.12 * k, 'bandpass', 500), 90);
  }

  /** Golpe de mar contra el casco. */
  wave() {
    this.burst(1.1, 900, 0.45, 'lowpass', 120);
  }

  /** Cuerda de la nasa al virar (acierto) o resbalón (fallo). */
  haul(good: boolean) {
    if (good) this.tone(180, 0.18, 0.12, 'triangle', 120);
    else this.burst(0.25, 600, 0.15, 'bandpass', 200);
  }

  /** Monedas al cobrar en puerto. */
  coins() {
    this.tone(1320, 0.12, 0.08, 'triangle');
    setTimeout(() => this.tone(1760, 0.16, 0.08, 'triangle'), 90);
  }

  /** Fanfarria épica (récord, ascenso, Kraken vencido): arpegio de metales que sube. */
  fanfare(big = false) {
    const notes = big ? [60, 64, 67, 72, 76, 79, 84] : [67, 72, 76, 79];
    notes.forEach((m, i) => {
      this.toneAt(i * 0.09, this.hz(m), 0.32 + (i === notes.length - 1 ? 0.5 : 0), 0.07, 'sawtooth');
      this.toneAt(i * 0.09, this.hz(m - 12), 0.3, 0.06, 'triangle');
    });
  }

  /** Sello que cae sobre la ficha: golpe seco. */
  stamp() {
    this.burst(0.09, 900, 0.35, 'lowpass', 200);
    this.tone(120, 0.12, 0.18, 'triangle', 60);
  }

  /** Trombón triste «wah-wah-wah-waaah» (fallos, para reírse un poco). */
  sadTrombone() {
    [[58, 0.26], [57, 0.26], [56, 0.26], [55, 0.8]].forEach(([m, d], i) => this.toneAt(i * 0.3, this.hz(m), d, 0.06, 'sawtooth', this.hz(m) * (i === 3 ? 0.94 : 0.985)));
  }

  /** Tintazo en la cara: «splotch» húmedo. */
  splat() {
    this.burst(0.22, 700, 0.4, 'lowpass', 150);
    this.toneAt(0.03, 220, 0.18, 0.16, 'sine', 70);
  }

  /** Radio del barco (canal 16): chasquido de estática y doble pitido. */
  radioBlip() {
    this.burst(0.16, 2400, 0.12, 'bandpass', 1400);
    this.toneAt(0.05, 1240, 0.06, 0.05, 'square');
    this.toneAt(0.14, 1240, 0.06, 0.05, 'square');
  }

}
