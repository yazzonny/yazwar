import * as THREE from 'three';
import type { WeaponKind } from '@yazwar/shared';

/**
 * Every sound in the game is synthesised here with the Web Audio API — no audio files.
 * Sounds with a world position go through an HRTF panner; `muffled` adds a low-pass for sounds behind walls.
 */

interface ShotProfile {
  /** Noise burst length (s). */
  len: number;
  /** Low-pass cutoff of the crack. */
  cutoff: number;
  /** Body thump start / end frequency (Hz). */
  f0: number;
  f1: number;
  thumpLen: number;
  gain: number;
  /** Reverb-ish tail length. */
  tail: number;
}

const PROFILES: Record<WeaponKind, ShotProfile> = {
  pistol: { len: 0.09, cutoff: 5200, f0: 260, f1: 70, thumpLen: 0.08, gain: 0.7, tail: 0.25 },
  smg: { len: 0.07, cutoff: 4200, f0: 220, f1: 80, thumpLen: 0.06, gain: 0.6, tail: 0.2 },
  rifle: { len: 0.12, cutoff: 6000, f0: 180, f1: 50, thumpLen: 0.11, gain: 0.9, tail: 0.45 },
  lmg: { len: 0.13, cutoff: 5000, f0: 160, f1: 45, thumpLen: 0.12, gain: 0.9, tail: 0.5 },
  shotgun: { len: 0.2, cutoff: 3200, f0: 130, f1: 35, thumpLen: 0.18, gain: 1.0, tail: 0.6 },
  sniper: { len: 0.22, cutoff: 7000, f0: 140, f1: 30, thumpLen: 0.2, gain: 1.1, tail: 1.1 },
  melee: { len: 0.05, cutoff: 3000, f0: 300, f1: 200, thumpLen: 0.02, gain: 0.2, tail: 0 },
  grenade: { len: 0.04, cutoff: 2500, f0: 250, f1: 180, thumpLen: 0.02, gain: 0.15, tail: 0 },
};

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  volume = 0.6;

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(comp).connect(ctx.destination);
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  get ready(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Follow the camera. */
  setListener(cam: THREE.Camera): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    const p = cam.getWorldPosition(tmpV);
    const f = cam.getWorldDirection(tmpF);
    const t = ctx.currentTime;
    if (l.positionX) {
      l.positionX.setValueAtTime(p.x, t);
      l.positionY.setValueAtTime(p.y, t);
      l.positionZ.setValueAtTime(p.z, t);
      l.forwardX.setValueAtTime(f.x, t);
      l.forwardY.setValueAtTime(f.y, t);
      l.forwardZ.setValueAtTime(f.z, t);
      l.upX.setValueAtTime(0, t);
      l.upY.setValueAtTime(1, t);
      l.upZ.setValueAtTime(0, t);
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  }

  /** Output chain for one sound: optional muffling and 3D position. */
  private out(pos?: THREE.Vector3, muffled = false, refDistance = 4): AudioNode {
    const ctx = this.ctx as AudioContext;
    let node: AudioNode = this.master;
    if (pos) {
      const pan = ctx.createPanner();
      pan.panningModel = 'HRTF';
      pan.distanceModel = 'inverse';
      pan.refDistance = refDistance;
      pan.rolloffFactor = 1.1;
      pan.maxDistance = 200;
      pan.positionX.value = pos.x;
      pan.positionY.value = pos.y;
      pan.positionZ.value = pos.z;
      pan.connect(node);
      node = pan;
    }
    if (muffled) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 700;
      const g = ctx.createGain();
      g.gain.value = 0.55;
      lp.connect(g).connect(node);
      node = lp;
    }
    return node;
  }

  private noiseBurst(
    dest: AudioNode,
    t: number,
    len: number,
    gain: number,
    type: BiquadFilterType,
    freq: number,
    q = 0.7,
  ): void {
    const ctx = this.ctx as AudioContext;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5, len + 0.05);
  }

  private tone(
    dest: AudioNode,
    t: number,
    f0: number,
    f1: number,
    len: number,
    gain: number,
    type: OscillatorType = 'sine',
  ): void {
    const ctx = this.ctx as AudioContext;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  gunshot(kind: WeaponKind, pos?: THREE.Vector3, muffled = false, suppressed = false): void {
    if (!this.ready) return;
    const ctx = this.ctx as AudioContext;
    const t = ctx.currentTime;
    const p = PROFILES[kind];
    const out = this.out(pos, muffled, 6);
    const k = suppressed ? 0.45 : 1;
    const cut = suppressed ? p.cutoff * 0.35 : p.cutoff;
    this.noiseBurst(out, t, p.len, p.gain * k, 'lowpass', cut);
    this.noiseBurst(out, t, p.len * 0.5, p.gain * 0.6 * k, 'highpass', 2500);
    this.tone(out, t, p.f0, p.f1, p.thumpLen, p.gain * 0.9 * k, 'triangle');
    if (p.tail > 0) this.noiseBurst(out, t + 0.02, p.tail * k, p.gain * 0.12, 'bandpass', 700, 0.5);
  }

  knifeSwing(pos?: THREE.Vector3): void {
    if (!this.ready) return;
    const ctx = this.ctx as AudioContext;
    const t = ctx.currentTime;
    const out = this.out(pos);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 3;
    f.frequency.setValueAtTime(600, t);
    f.frequency.exponentialRampToValueAtTime(3500, t + 0.15);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    src.connect(f).connect(g).connect(out);
    src.start(t, 0, 0.2);
  }

  footstep(pos?: THREE.Vector3, metal = false, muffled = false): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    const out = this.out(pos, muffled, 2);
    this.noiseBurst(
      out,
      t,
      0.06,
      0.28,
      'bandpass',
      metal ? 2200 : 900 + Math.random() * 300,
      metal ? 4 : 1.2,
    );
    this.tone(out, t, metal ? 420 : 120, metal ? 300 : 60, 0.05, 0.2);
  }

  land(pos?: THREE.Vector3): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    const out = this.out(pos, false, 2);
    this.noiseBurst(out, t, 0.1, 0.4, 'lowpass', 700);
    this.tone(out, t, 110, 45, 0.1, 0.35);
  }

  reload(pos?: THREE.Vector3): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    const out = this.out(pos, false, 2);
    // mag out, mag in, bolt
    this.noiseBurst(out, t + 0.05, 0.04, 0.25, 'bandpass', 2600, 5);
    this.noiseBurst(out, t + 0.55, 0.05, 0.35, 'bandpass', 1800, 5);
    this.tone(out, t + 0.56, 900, 500, 0.04, 0.12, 'square');
    this.noiseBurst(out, t + 0.95, 0.06, 0.35, 'bandpass', 3200, 6);
  }

  dry(): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    this.noiseBurst(this.master, t, 0.025, 0.3, 'highpass', 4000);
  }

  switchWeapon(pos?: THREE.Vector3): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    const out = this.out(pos, false, 2);
    this.noiseBurst(out, t, 0.12, 0.12, 'bandpass', 1500, 2);
    this.noiseBurst(out, t + 0.12, 0.03, 0.25, 'bandpass', 3000, 6);
  }

  hitmarker(head: boolean, kill: boolean): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    if (head) {
      this.tone(this.master, t, 1900, 1850, 0.35, 0.28);
      this.tone(this.master, t, 2850, 2800, 0.25, 0.12);
    } else this.noiseBurst(this.master, t, 0.03, 0.4, 'bandpass', 2400, 3);
    if (kill) this.tone(this.master, t + 0.04, 520, 380, 0.3, 0.22, 'triangle');
  }

  hurt(): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    this.tone(this.master, t, 160, 60, 0.18, 0.5);
    this.noiseBurst(this.master, t, 0.08, 0.3, 'lowpass', 900);
  }

  /** Grenade / Core explosion: deep boom, crack and a long rumble. */
  explosion(pos: THREE.Vector3, muffled: boolean, big: boolean): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    const out = this.out(pos, muffled, big ? 18 : 8);
    const k = big ? 1.4 : 1;
    this.noiseBurst(out, t, 0.25 * k, 1.1, 'lowpass', 900);
    this.noiseBurst(out, t, 0.08, 0.7, 'highpass', 1800);
    this.tone(out, t, 90, 28, 0.6 * k, 1.0, 'sine');
    this.noiseBurst(out, t + 0.05, 1.4 * k, 0.25, 'lowpass', 300);
  }

  flashbang(pos: THREE.Vector3, muffled: boolean): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    const out = this.out(pos, muffled, 8);
    this.noiseBurst(out, t, 0.12, 1.0, 'highpass', 1200);
    this.tone(out, t, 160, 60, 0.2, 0.6, 'square');
  }

  smokePop(pos: THREE.Vector3): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    const out = this.out(pos, false, 4);
    this.tone(out, t, 300, 120, 0.08, 0.3);
    this.noiseBurst(out, t + 0.05, 2.2, 0.18, 'bandpass', 2500, 0.6); // long hiss
  }

  /** Core beep (higher and sharper near the end). */
  beep(pos: THREE.Vector3, urgent: boolean): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    this.tone(this.out(pos, false, 5), t, urgent ? 1900 : 1500, urgent ? 1900 : 1500, 0.09, 0.35, 'square');
  }

  /** High ring after being flashed. */
  tinnitus(seconds: number): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    this.tone(this.master, t, 3400, 3300, seconds, 0.12, 'sine');
  }

  /** Short rising (win) or falling (loss) jingle at round end. */
  roundEnd(win: boolean): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    const notes = win ? [523, 659, 784] : [523, 440, 349];
    notes.forEach((f, i) => this.tone(this.master, t + i * 0.13, f, f, 0.22, 0.22, 'triangle'));
  }

  planted(): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    this.tone(this.master, t, 880, 880, 0.12, 0.25, 'square');
    this.tone(this.master, t + 0.18, 660, 660, 0.25, 0.25, 'square');
  }

  /** Audio context and a looping-noise source for the ambience engine (null until unlocked). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  noiseSource(): AudioBufferSourceNode | null {
    if (!this.ctx) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    return src;
  }

  /** UI click (menus, buying). */
  click(): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    this.tone(this.master, t, 900, 700, 0.05, 0.15, 'triangle');
  }

  setVolume(master: number): void {
    this.volume = master;
    if (this.ctx) this.master.gain.value = master;
  }

  impact(pos: THREE.Vector3, muffled: boolean): void {
    if (!this.ready) return;
    const t = (this.ctx as AudioContext).currentTime;
    this.noiseBurst(this.out(pos, muffled, 1.5), t, 0.05, 0.25, 'bandpass', 2000 + Math.random() * 2000, 2);
  }
}

const tmpV = new THREE.Vector3();
const tmpF = new THREE.Vector3();
