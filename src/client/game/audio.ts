// Procedural Web Audio: no sound files needed.
const LS_KEY = 'coasterclub:v1:muted';
const LS_MUSIC = 'coasterclub:v1:music';

// Upbeat fairground loop: C – G – Am – F, 4 bars, then a varied answer.
const BPM = 124;
const CHORDS = [
  [48, 52, 55],
  [43, 47, 50],
  [45, 48, 52],
  [41, 45, 48],
];
// Melody in 16ths per bar, as scale-degree MIDI notes (0 = rest).
const MELODY = [
  [72, 0, 76, 0, 79, 0, 76, 77, 79, 0, 0, 76, 72, 0, 74, 0],
  [74, 0, 71, 0, 74, 0, 79, 0, 77, 76, 74, 0, 71, 0, 0, 0],
  [72, 0, 76, 0, 81, 0, 79, 76, 77, 0, 76, 0, 72, 0, 69, 0],
  [69, 0, 72, 0, 77, 0, 76, 74, 72, 0, 74, 0, 76, 0, 0, 0],
  [79, 0, 79, 81, 79, 0, 76, 0, 72, 0, 74, 76, 77, 0, 76, 0],
  [74, 0, 74, 76, 74, 0, 71, 0, 67, 0, 71, 74, 79, 0, 0, 0],
  [76, 0, 76, 77, 76, 0, 72, 0, 69, 0, 72, 76, 81, 0, 79, 0],
  [77, 0, 76, 0, 74, 0, 72, 0, 74, 0, 71, 0, 72, 0, 0, 0],
];
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private rumble: { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private river: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private nextStep = 0;
  private step = 0;
  private musicLevel = 1;
  muted: boolean;
  musicOn: boolean;

  constructor() {
    let m = false;
    try {
      m = localStorage.getItem(LS_KEY) === '1';
    } catch {
      /* ignore */
    }
    this.muted = m;
    let mu = true;
    try {
      mu = localStorage.getItem(LS_MUSIC) !== '0';
    } catch {
      /* ignore */
    }
    this.musicOn = mu;
  }

  /** Must be called from a user gesture. */
  unlock() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02; // brown-ish
      d[i] = last * 3.5 + w * 0.15;
    }
    this.startRiver();
    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = 0;
    this.musicBus.connect(this.master);
    if (this.musicOn) this.startMusic();
  }

  // ---------- Music ----------
  setMusic(on: boolean) {
    this.musicOn = on;
    try {
      localStorage.setItem(LS_MUSIC, on ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (on) this.startMusic();
    else this.stopMusic();
  }

  /** Duck the music (0..1), e.g. lower during rides so the train is heard. */
  setMusicLevel(level: number) {
    this.musicLevel = level;
    if (this.musicBus && this.ctx && this.musicTimer) this.musicBus.gain.setTargetAtTime(0.32 * level, this.ctx.currentTime, 0.4);
  }

  private startMusic() {
    if (!this.ctx || !this.musicBus || this.musicTimer) return;
    this.musicBus.gain.setTargetAtTime(0.32 * this.musicLevel, this.ctx.currentTime, 0.6);
    this.nextStep = this.ctx.currentTime + 0.1;
    this.step = 0;
    this.musicTimer = setInterval(() => this.schedule(), 25);
  }

  private stopMusic() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
    if (this.musicBus && this.ctx) this.musicBus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx) return;
    const sixteenth = 60 / BPM / 4;
    while (this.nextStep < ctx.currentTime + 0.12) {
      this.playStep(this.step, this.nextStep, sixteenth);
      this.nextStep += sixteenth;
      this.step = (this.step + 1) % (16 * 8);
    }
  }

  private voice(type: OscillatorType, freq: number, t: number, dur: number, vol: number, cutoff = 4000, attack = 0.005) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.musicBus!);
    o.start(t);
    o.stop(t + dur + 0.02);
    return o;
  }

  private drum(t: number, kind: 'kick' | 'clap' | 'hat') {
    const ctx = this.ctx!;
    if (kind === 'kick') {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.setValueAtTime(140, t);
      o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      g.gain.setValueAtTime(0.9, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      o.connect(g).connect(this.musicBus!);
      o.start(t);
      o.stop(t + 0.25);
      return;
    }
    const s = this.noiseSource(false);
    if (!s) return;
    const f = ctx.createBiquadFilter();
    f.type = kind === 'hat' ? 'highpass' : 'bandpass';
    f.frequency.value = kind === 'hat' ? 7000 : 1500;
    const g = ctx.createGain();
    const dur = kind === 'hat' ? 0.04 : 0.14;
    g.gain.setValueAtTime(kind === 'hat' ? 0.16 : 0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.musicBus!);
    s.start(t, Math.random() * 1.5, dur + 0.02);
  }

  private playStep(step: number, t: number, sx: number) {
    const bar = Math.floor(step / 16) % 8;
    const i = step % 16;
    const chord = CHORDS[bar % 4]!;
    // Drums: four-on-the-floor lite, claps on 2 and 4, offbeat hats.
    if (i % 4 === 0) this.drum(t, 'kick');
    if (i === 4 || i === 12) this.drum(t, 'clap');
    if (i % 2 === 1) this.drum(t, 'hat');
    // Bouncy bass: root and octave in eighths.
    if (i % 2 === 0) this.voice('triangle', hz(chord[0]! - 12 + (i % 4 === 2 ? 12 : 0)), t, sx * 1.8, 0.32, 900);
    // Offbeat chord stabs, organ-ish.
    if (i % 4 === 2) for (const n of chord) this.voice('square', hz(n + 12), t, sx * 1.4, 0.035, 2200);
    // Calliope melody with a little vibrato.
    const m = MELODY[bar]![i]!;
    if (m) {
      let len = 1;
      while (i + len < 16 && MELODY[bar]![i + len] === 0 && len < 3) len++;
      const o = this.voice('square', hz(m), t, sx * len * 0.95, 0.07, 3200, 0.01);
      const lfo = this.ctx!.createOscillator();
      const lg = this.ctx!.createGain();
      lfo.frequency.value = 6;
      lg.gain.value = 4;
      lfo.connect(lg).connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + sx * len);
      this.voice('sine', hz(m + 12), t, sx * len * 0.8, 0.03, 6000, 0.01);
    }
  }

  // ---------- Extra effects ----------
  private burst(t: number, dur: number, vol: number, type: BiquadFilterType, freq: number, sweepTo?: number) {
    const ctx = this.ctx!;
    const s = this.noiseSource(false);
    if (!s) return;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.05, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master!);
    s.start(t, Math.random(), dur + 0.05);
  }

  private tone(type: OscillatorType, f0: number, f1: number, t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** Big crash: low boom plus debris. */
  crash() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    this.tone('sine', 120, 30, t, 0.6, 0.8);
    this.burst(t, 0.9, 0.6, 'lowpass', 2400, 300);
    for (let i = 0; i < 4; i++) this.tone('square', 900 + i * 230, 300, t + 0.08 + i * 0.07, 0.08, 0.06);
  }

  /** Falling rocks: rumble then knocks. */
  rockfall() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    this.burst(t, 1.2, 0.35, 'lowpass', 500, 150);
    for (let i = 0; i < 5; i++) this.tone('sine', 220 - i * 20, 70, t + 0.15 + i * 0.13, 0.12, 0.35);
  }

  /** A gust of wind sweeping past. */
  gust() {
    if (!this.ctx || !this.master) return;
    this.burst(this.ctx.currentTime, 1.4, 0.4, 'bandpass', 300, 1800);
  }

  /** A steel rail snapping: a sharp crack and a ringing ping. */
  snap() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    this.burst(t, 0.12, 0.7, 'highpass', 2500);
    this.tone('triangle', 2100, 1500, t, 0.9, 0.12);
    this.tone('triangle', 3170, 2600, t, 0.7, 0.06);
  }

  /** Bright rising fanfare, scaled to how good the ride was (0..1). */
  fanfare(q: number) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const notes = q > 0.75 ? [60, 64, 67, 72, 76, 79, 84] : q > 0.5 ? [60, 64, 67, 72] : [60, 63, 67];
    notes.forEach((n, i) => {
      this.tone('square', hz(n), hz(n), t + i * 0.09, 0.22, 0.08);
      this.tone('sine', hz(n + 12), hz(n + 12), t + i * 0.09, 0.3, 0.05);
    });
  }

  /** Tiny tick for counting up scores. */
  tick() {
    if (!this.ctx || !this.master) return;
    this.tone('square', 1800, 1700, this.ctx.currentTime, 0.03, 0.04);
  }

  /** Light whoosh for opening panels. */
  swish() {
    if (!this.ctx || !this.master) return;
    this.burst(this.ctx.currentTime, 0.25, 0.12, 'bandpass', 800, 3000);
  }

  setMuted(m: boolean) {
    this.muted = m;
    try {
      localStorage.setItem(LS_KEY, m ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.7, this.ctx.currentTime, 0.05);
  }

  private noiseSource(loop = true) {
    if (!this.ctx || !this.noise) return null;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = loop;
    return s;
  }

  private startRiver() {
    if (!this.ctx || !this.master) return;
    const s = this.noiseSource();
    if (!s) return;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 700;
    const g = this.ctx.createGain();
    g.gain.value = 0.05;
    s.connect(f).connect(g).connect(this.master);
    s.start();
    this.river = g;
  }

  setAmbience(level: number) {
    if (this.river && this.ctx) this.river.gain.setTargetAtTime(0.05 * level, this.ctx.currentTime, 0.4);
  }

  /** Short steel click: piece snapped into place. */
  click(pitch = 1) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(1400 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(500 * pitch, t + 0.06);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.1);
    const n = this.noiseSource(false);
    if (n) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 2500;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.25, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      n.connect(f).connect(ng).connect(this.master);
      n.start(t, Math.random());
      n.stop(t + 0.06);
    }
  }

  thud() {
    this.click(0.5);
  }

  error() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(240, t);
    o.frequency.setValueAtTime(180, t + 0.1);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.15, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.3);
  }

  chime() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const o = this.ctx!.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = this.ctx!.createGain();
      const st = t + i * 0.09;
      g.gain.setValueAtTime(0, st);
      g.gain.linearRampToValueAtTime(0.14, st + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.9);
      o.connect(g).connect(this.master!);
      o.start(st);
      o.stop(st + 1);
    });
  }

  /** Lift chain clack. */
  clack() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const n = this.noiseSource(false);
    if (!n) return;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    f.Q.value = 4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.4, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    n.connect(f).connect(g).connect(this.master);
    n.start(t, Math.random());
    n.stop(t + 0.05);
  }

  hiss() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const n = this.noiseSource(false);
    if (!n) return;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 3000;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0, t);
    g.gain.linearRampToValueAtTime(0.18, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    n.connect(f).connect(g).connect(this.master);
    n.start(t, Math.random());
    n.stop(t + 0.75);
  }

  whoosh() {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const n = this.noiseSource(false);
    if (!n) return;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(1800, t + 0.5);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.3, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
    n.connect(f).connect(g).connect(this.master);
    n.start(t, Math.random());
    n.stop(t + 0.85);
  }

  /** Wheel rumble that follows train speed (0 = stopped). */
  setRumble(speed: number) {
    if (!this.ctx || !this.master) return;
    if (!this.rumble && speed > 0) {
      const src = this.noiseSource();
      if (!src) return;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.master);
      src.start();
      this.rumble = { src, filter, gain };
    }
    if (!this.rumble) return;
    const t = this.ctx.currentTime;
    this.rumble.filter.frequency.setTargetAtTime(160 + speed * 140, t, 0.1);
    this.rumble.gain.gain.setTargetAtTime(Math.min(0.5, speed * 0.09), t, 0.15);
    if (speed <= 0) {
      const r = this.rumble;
      this.rumble = null;
      r.gain.gain.setTargetAtTime(0, t, 0.2);
      setTimeout(() => r.src.stop(), 800);
    }
  }
}
