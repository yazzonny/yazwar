import type * as THREE from 'three';
import type { Sound } from './audio';

/**
 * Per-map ambient soundscape, synthesised: looping beds (wind, hum, rumble) plus random one-shots
 * (birds, beeps, drips, a passing train). Runs on its own gain so it has its own volume slider.
 */
export class Ambience {
  private out: GainNode | null = null;
  private beds: AudioNode[] = [];
  private mapId = '';
  private volume = 0.6;
  private next = 0;
  private started = '';

  constructor(private readonly sound: Sound) {}

  setVolume(v: number): void {
    this.volume = v;
    if (this.out) this.out.gain.value = v * 0.5;
  }

  setMap(id: string): void {
    this.mapId = id;
  }

  private stopBeds(): void {
    for (const b of this.beds) {
      try {
        (b as AudioScheduledSourceNode).stop?.();
      } catch {
        /* already stopped */
      }
      b.disconnect();
    }
    this.beds = [];
  }

  private start(ctx: AudioContext): void {
    this.stopBeds();
    if (!this.out) {
      this.out = ctx.createGain();
      this.out.gain.value = this.volume * 0.5;
      this.out.connect(ctx.destination);
    }
    const out = this.out;
    const noiseBed = (
      type: BiquadFilterType,
      freq: number,
      q: number,
      gain: number,
      lfoHz = 0,
      lfoDepth = 0,
    ) => {
      const src = this.sound.noiseSource();
      if (!src) return;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(f).connect(g).connect(out);
      src.start();
      this.beds.push(src, f, g);
      if (lfoHz > 0) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = lfoHz;
        const lg = ctx.createGain();
        lg.gain.value = lfoDepth;
        lfo.connect(lg).connect(g.gain);
        lfo.start();
        this.beds.push(lfo, lg);
      }
    };
    const hum = (freq: number, gain: number, type: OscillatorType = 'sawtooth', cutoff = 200) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoff;
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(f).connect(g).connect(out);
      o.start();
      this.beds.push(o, f, g);
    };
    if (this.mapId === 'greenhouse') {
      noiseBed('lowpass', 500, 0.5, 0.35, 0.07, 0.2); // wind through the glass
      noiseBed('bandpass', 2400, 1.5, 0.05, 0.3, 0.03); // fountain trickle
    } else if (this.mapId === 'station') {
      hum(55, 0.18);
      hum(55.6, 0.14);
      hum(110, 0.06, 'square', 300);
      noiseBed('highpass', 3000, 0.4, 0.05); // air vents
    } else {
      noiseBed('lowpass', 120, 0.7, 0.6, 0.05, 0.25); // tunnel rumble
      hum(100, 0.03, 'square', 900); // buzzing neon
      noiseBed('bandpass', 800, 0.8, 0.06, 0.13, 0.04);
    }
    this.started = this.mapId;
  }

  /** One-shot sound effects at random times. */
  private event(ctx: AudioContext, out: GainNode): void {
    const t = ctx.currentTime;
    const tone = (
      f0: number,
      f1: number,
      len: number,
      gain: number,
      type: OscillatorType = 'sine',
      delay = 0,
    ) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, t + delay);
      o.frequency.exponentialRampToValueAtTime(f1, t + delay + len);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + delay);
      g.gain.exponentialRampToValueAtTime(gain, t + delay + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + len);
      const p = ctx.createStereoPanner();
      p.pan.value = Math.random() * 2 - 1;
      o.connect(g).connect(p).connect(out);
      o.start(t + delay);
      o.stop(t + delay + len + 0.05);
    };
    if (this.mapId === 'greenhouse') {
      // a bird: 2-5 quick chirps
      const n = 2 + Math.floor(Math.random() * 4);
      const base = 2500 + Math.random() * 1800;
      for (let i = 0; i < n; i++)
        tone(base, base * (1.2 + Math.random() * 0.4), 0.07, 0.08, 'sine', i * 0.11);
      this.next = t + 2 + Math.random() * 6;
    } else if (this.mapId === 'station') {
      if (Math.random() < 0.6) {
        tone(1200, 1200, 0.08, 0.05, 'square');
        tone(1600, 1600, 0.08, 0.05, 'square', 0.12);
      } else tone(200, 700, 0.9, 0.06, 'sawtooth'); // servo whir
      this.next = t + 4 + Math.random() * 8;
    } else {
      if (Math.random() < 0.8) {
        tone(1400 + Math.random() * 900, 500, 0.12, 0.09); // water drip
        this.next = t + 0.8 + Math.random() * 3;
      } else {
        // distant train passing: a long noise swell
        const src = this.sound.noiseSource();
        if (src) {
          const f = ctx.createBiquadFilter();
          f.type = 'lowpass';
          f.frequency.value = 400;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.5, t + 3);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 8);
          src.connect(f).connect(g).connect(out);
          src.start(t);
          src.stop(t + 8.2);
        }
        this.next = t + 25 + Math.random() * 30;
      }
    }
  }

  update(_dt: number, _cam: THREE.Camera): void {
    const ctx = this.sound.context;
    if (!ctx || ctx.state !== 'running' || !this.mapId) return;
    if (this.started !== this.mapId) this.start(ctx);
    if (this.out && ctx.currentTime >= this.next) this.event(ctx, this.out);
  }
}
