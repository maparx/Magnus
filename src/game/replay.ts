/**
 * Replay buffer (spec, "Camera and replays"; architecture: "Replays play
 * back recorded states rather than re-simulating"). While a shot flies, the
 * game records, after every physics step, what the view needs to draw it
 * again: the ball's spin (its position is already in the flight's samples),
 * the wall's and keeper's rig points, and, a few times per frame, the net.
 * Playback reads these frames; nothing is simulated again.
 */
import { DT } from '../physics/constants';
import type { Flight } from '../physics/flight';
import type { Scene } from '../actors/scene';

/** Net snapshots are taken at most this often (physics steps); 60 Hz. */
const NET_EVERY = 4;
/** Recording stops this long after the result is decided (s). */
export const REPLAY_TAIL = 1.6;

class Floats {
  data: Float32Array;
  length = 0;
  constructor(capacity: number) {
    this.data = new Float32Array(capacity);
  }
  push(src: ArrayLike<number>, from = 0, count = src.length - from): void {
    if (this.length + count > this.data.length) {
      const next = new Float32Array(Math.max(this.data.length * 2, this.length + count));
      next.set(this.data.subarray(0, this.length));
      this.data = next;
    }
    for (let i = 0; i < count; i++) this.data[this.length + i] = src[from + i]!;
    this.length += count;
  }
}

export interface NetFrame {
  /** Time after the strike (s). */
  t: number;
  pos: Float32Array;
}

export class ReplayRecording {
  /** Ball spin per physics step, (x, y, z) rad/s; step k is at t = k·DT. */
  readonly spin = new Floats(2400 * 3);
  /** Rig points of every rig in the scene per step, concatenated. */
  readonly rigs: Float32Array[] = [];
  /** Point count of each rig. */
  readonly rigPoints: number[];
  readonly net: NetFrame[] = [];
  /** Steps recorded (step 0 is the strike). */
  steps = 0;
  private rigStride: number;
  private rigBuf: Floats;
  private lastNetVersion = -1;
  private stopped = false;

  constructor(
    readonly flight: Flight,
    readonly scene: Scene | null,
  ) {
    this.rigPoints = (scene?.rigs ?? []).map((r) => r.pts.length / 3);
    this.rigStride = this.rigPoints.reduce((a, b) => a + b, 0) * 3;
    this.rigBuf = new Floats(Math.max(1, this.rigStride) * 2400);
    this.capture();
  }

  /** Strike-relative time of the last recorded frame (s). */
  get duration(): number {
    return (this.steps - 1) * DT;
  }

  get rigStrideFloats(): number {
    return this.rigStride;
  }

  get rigData(): Float32Array {
    return this.rigBuf.data;
  }

  get spinData(): Float32Array {
    return this.spin.data;
  }

  /** True when the recording holds the whole of a goal, ready to play. */
  get complete(): boolean {
    return this.stopped;
  }

  /** Records the flight's state after its latest step. */
  capture(): void {
    if (this.stopped) return;
    const f = this.flight;
    const y = f.state;
    this.spin.push(y, 6, 3);
    for (const r of this.scene?.rigs ?? []) this.rigBuf.push(r.pts);
    if (this.steps % NET_EVERY === 0 && f.net.version !== this.lastNetVersion) {
      this.lastNetVersion = f.net.version;
      this.net.push({ t: f.t, pos: Float32Array.from(f.net.pos) });
    }
    this.steps++;
    if (f.ended || (f.decided && f.t >= f.endTime + REPLAY_TAIL)) this.stopped = true;
  }
}
