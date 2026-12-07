/**
 * Game audio (spec, "Settings and visuals": strike, bounce, post and net
 * everywhere; crowd ambience and a whistle before each kick in Vs
 * goalkeeper). Web Audio API, started on the first tap (spec, technical
 * architecture), and only when sound is on in Settings.
 *
 * Every sound is synthesized at run time from oscillators and a noise
 * buffer, so there are no audio files to download or cache for offline play.
 * Loudness follows the impact speed.
 */

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export type SoundName = 'strike' | 'grass' | 'post' | 'net' | 'body' | 'glove' | 'whistle' | 'cheer' | 'groan';

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private crowd: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private wantCrowd = false;
  private unlocked = false;
  private paused = false;
  /** Played sounds, newest last (for tests and the debug overlay). */
  readonly log: SoundName[] = [];

  constructor(private on: boolean) {}

  get enabled(): boolean {
    return this.on;
  }

  /** Call from a user gesture (the first tap): browsers only start audio then. */
  unlock(): void {
    this.unlocked = true;
    if (!this.on) return;
    this.ensure();
    void this.ctx?.resume().catch(() => undefined);
  }

  /** Sound on or off (Settings). Off suspends the audio context. */
  setEnabled(on: boolean): void {
    this.on = on;
    if (!on) {
      this.stopCrowd();
      void this.ctx?.suspend().catch(() => undefined);
      return;
    }
    if (this.unlocked) {
      this.ensure();
      void this.ctx?.resume().catch(() => undefined);
    }
    if (this.wantCrowd) this.startCrowd();
  }

  /**
   * The app went to the background (true) or came back (false). Audio stops
   * while it is hidden, so the crowd does not play on over another app.
   */
  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!this.ctx) return;
    if (paused) void this.ctx.suspend().catch(() => undefined);
    else if (this.on && this.unlocked) void this.ctx.resume().catch(() => undefined);
  }

  /** Crowd ambience on (stadium) or off. */
  setAmbience(on: boolean): void {
    this.wantCrowd = on;
    if (on) this.startCrowd();
    else this.stopCrowd();
  }

  private ensure(): boolean {
    if (this.ctx) return true;
    const AC = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ??
      (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC({ latencyHint: 'interactive' });
    } catch {
      return false;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    // A gentle limiter so overlapping hits do not clip.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 6;
    this.master.connect(comp).connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      d[i] = (seed / 4294967296) * 2 - 1;
    }
    if (this.wantCrowd) this.startCrowd();
    return true;
  }

  private ready(): AudioContext | null {
    if (!this.on || !this.unlocked || this.paused) return null;
    if (!this.ensure()) return null;
    return this.ctx!.state === 'running' ? this.ctx : (void this.ctx!.resume().catch(() => undefined), this.ctx);
  }

  // ---------------------------------------------------------------------------
  // Building blocks

  private env(ctx: AudioContext, peak: number, attack: number, decay: number, at = ctx.currentTime): GainNode {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    g.connect(this.master!);
    return g;
  }

  private tone(ctx: AudioContext, f0: number, f1: number, sweep: number, peak: number, decay: number, type: OscillatorType = 'sine', at = ctx.currentTime): void {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f1, at + sweep);
    o.connect(this.env(ctx, peak, 0.004, decay, at));
    o.start(at);
    o.stop(at + decay + 0.05);
  }

  private burst(ctx: AudioContext, type: BiquadFilterType, freq: number, q: number, peak: number, attack: number, decay: number, at = ctx.currentTime): BiquadFilterNode {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    src.connect(f).connect(this.env(ctx, peak, attack, decay, at));
    src.start(at, Math.random() * 1.5);
    src.stop(at + attack + decay + 0.05);
    return f;
  }

  // ---------------------------------------------------------------------------
  // Sounds

  /** Foot on ball. */
  strike(speed: number): void {
    this.log.push('strike');
    const ctx = this.ready();
    if (!ctx) return;
    const v = clamp01(speed / 34) * 0.75 + 0.25;
    this.tone(ctx, 150, 52, 0.09, 0.9 * v, 0.16);
    this.burst(ctx, 'bandpass', 1700, 0.9, 0.45 * v, 0.002, 0.04);
    this.burst(ctx, 'lowpass', 500, 0.7, 0.3 * v, 0.003, 0.07);
  }

  /** Ball on grass. */
  grass(speed: number): void {
    this.log.push('grass');
    const ctx = this.ready();
    if (!ctx) return;
    const v = clamp01(speed / 18);
    if (v < 0.03) return;
    this.tone(ctx, 95, 45, 0.1, 0.55 * v, 0.13);
    this.burst(ctx, 'lowpass', 700, 0.6, 0.18 * v, 0.003, 0.06);
  }

  /** Ball on a post or the bar: a ringing metallic clang. */
  post(speed: number): void {
    this.log.push('post');
    const ctx = this.ready();
    if (!ctx) return;
    const v = clamp01(speed / 28) * 0.8 + 0.2;
    const base = 430;
    const partials: [number, number, number][] = [
      [1, 0.5, 1.3],
      [2.76, 0.32, 0.9],
      [5.4, 0.2, 0.55],
      [8.93, 0.12, 0.35],
    ];
    for (const [ratio, gain, decay] of partials) this.tone(ctx, base * ratio, base * ratio * 0.995, decay, gain * v, decay);
    this.burst(ctx, 'highpass', 3000, 0.7, 0.35 * v, 0.001, 0.02);
    this.tone(ctx, 120, 60, 0.06, 0.4 * v, 0.09);
  }

  /** Ball into the net: a swish. */
  net(speed: number): void {
    this.log.push('net');
    const ctx = this.ready();
    if (!ctx) return;
    const v = clamp01(speed / 25) * 0.7 + 0.3;
    this.burst(ctx, 'bandpass', 1000, 0.6, 0.55 * v, 0.012, 0.38);
    this.burst(ctx, 'highpass', 2500, 0.5, 0.2 * v, 0.02, 0.5, ctx.currentTime + 0.05);
  }

  /** Ball off a wall player's body. */
  body(speed: number): void {
    this.log.push('body');
    const ctx = this.ready();
    if (!ctx) return;
    const v = clamp01(speed / 25) * 0.8 + 0.2;
    this.tone(ctx, 125, 60, 0.08, 0.65 * v, 0.12);
    this.burst(ctx, 'lowpass', 900, 0.8, 0.35 * v, 0.002, 0.07);
  }

  /** Ball on the keeper's gloves. */
  glove(speed: number): void {
    this.log.push('glove');
    const ctx = this.ready();
    if (!ctx) return;
    const v = clamp01(speed / 25) * 0.8 + 0.2;
    this.burst(ctx, 'bandpass', 2300, 1.1, 0.55 * v, 0.001, 0.05);
    this.tone(ctx, 160, 80, 0.05, 0.4 * v, 0.08);
  }

  /** Referee's whistle before a kick: one short pea-trill blast. */
  whistle(delay = 0): void {
    this.log.push('whistle');
    const ctx = this.ready();
    if (!ctx) return;
    const at = ctx.currentTime + delay;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
    g.gain.setValueAtTime(0.16, at + 0.42);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.52);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2950;
    bp.Q.value = 3;
    bp.connect(g).connect(this.master!);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 31;
    const depth = ctx.createGain();
    depth.gain.value = 140;
    lfo.connect(depth);
    for (const f of [2900, 3080]) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      depth.connect(o.frequency);
      o.connect(bp);
      o.start(at);
      o.stop(at + 0.6);
    }
    lfo.start(at);
    lfo.stop(at + 0.6);
  }

  /** Crowd roar for a goal (stadium). */
  cheer(): void {
    this.log.push('cheer');
    const ctx = this.ready();
    if (!ctx || !this.wantCrowd) return;
    this.burst(ctx, 'bandpass', 850, 0.5, 0.5, 0.35, 3.2);
    this.burst(ctx, 'bandpass', 2400, 0.8, 0.16, 0.5, 2.6);
  }

  /** Crowd "ooh" for a near miss or a save (stadium). */
  groan(): void {
    this.log.push('groan');
    const ctx = this.ready();
    if (!ctx || !this.wantCrowd) return;
    const f = this.burst(ctx, 'bandpass', 650, 4, 0.4, 0.25, 1.2);
    f.frequency.setValueAtTime(650, ctx.currentTime);
    f.frequency.exponentialRampToValueAtTime(400, ctx.currentTime + 1.3);
  }

  private startCrowd(): void {
    if (this.crowd || !this.on || !this.unlocked || !this.ensure()) return;
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.playbackRate.value = 0.6;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1100;
    const bp = ctx.createBiquadFilter();
    bp.type = 'peaking';
    bp.frequency.value = 520;
    bp.gain.value = 6;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    gain.gain.exponentialRampToValueAtTime(0.11, ctx.currentTime + 1.5);
    // Slow swell in the murmur.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const depth = ctx.createGain();
    depth.gain.value = 0.03;
    lfo.connect(depth).connect(gain.gain);
    src.connect(lp).connect(bp).connect(gain).connect(this.master!);
    src.start();
    lfo.start();
    this.crowd = { src, gain };
  }

  private stopCrowd(): void {
    const c = this.crowd;
    if (!c || !this.ctx) return;
    this.crowd = null;
    const t = this.ctx.currentTime;
    c.gain.gain.cancelScheduledValues(t);
    c.gain.gain.setValueAtTime(c.gain.gain.value, t);
    c.gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    c.src.stop(t + 0.5);
  }
}

/** Contact kinds from the flight, mapped to sounds. */
export function contactSound(kind: string, part?: string): SoundName | null {
  switch (kind) {
    case 'ground':
      return 'grass';
    case 'post':
    case 'bar':
      return 'post';
    case 'net':
      return 'net';
    case 'wall':
      return 'body';
    case 'keeper':
      return part === 'hand' || part === 'arm' ? 'glove' : 'body';
    default:
      return null;
  }
}

/** Plays a sound by name with an impact speed (m/s). */
export function play(sound: Sound, name: SoundName, speed: number): void {
  switch (name) {
    case 'strike':
      return sound.strike(speed);
    case 'grass':
      return sound.grass(speed);
    case 'post':
      return sound.post(speed);
    case 'net':
      return sound.net(speed);
    case 'body':
      return sound.body(speed);
    case 'glove':
      return sound.glove(speed);
    case 'whistle':
      return sound.whistle();
    case 'cheer':
      return sound.cheer();
    case 'groan':
      return sound.groan();
  }
}
