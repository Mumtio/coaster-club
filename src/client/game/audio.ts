// Procedural Web Audio: no sound files needed.
const LS_KEY = 'coasterclub:v1:muted';

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private rumble: { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private river: GainNode | null = null;
  muted: boolean;

  constructor() {
    let m = false;
    try {
      m = localStorage.getItem(LS_KEY) === '1';
    } catch {
      /* ignore */
    }
    this.muted = m;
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
