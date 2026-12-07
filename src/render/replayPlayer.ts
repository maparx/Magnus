/**
 * Plays a recorded goal back (spec, "Camera and replays": "Replays play
 * automatically after every goal, in slow motion, from side and behind-goal
 * angles. A tap skips them."). Reads the replay buffer the game recorded;
 * nothing is simulated again.
 *
 * Two angles, one after the other:
 * - Side: level with the flight, off to one side, from the end of the
 *   run-up to just after the ball crosses the line, at 0.6× speed.
 * - Behind the goal: through the net at the ball coming in, from 0.6 s
 *   before the line to 0.6 s after, at 0.4× speed.
 *
 * A typical goal replays in about six seconds.
 */
import * as THREE from 'three';
import { DT, GOAL } from '../physics/constants';
import type { ReplayRecording } from '../game/replay';

export type ReplayAngle = 'side' | 'behindGoal';

interface Segment {
  angle: ReplayAngle;
  t0: number;
  t1: number;
  speed: number;
}

/** What the view needs to draw one replay frame. */
export interface ReplayFrame {
  /** Time relative to the strike (s). */
  t: number;
  ball: THREE.Vector3;
  ballQuat: THREE.Quaternion;
  rigs: Float32Array[];
  net: Float32Array;
}

const UP = new THREE.Vector3(0, 1, 0);

export class ReplayPlayer {
  readonly segments: Segment[];
  private seg = 0;
  private segT = 0;
  private quats: Float32Array;
  readonly frame: ReplayFrame;
  /** Smoothed camera target. */
  private camTarget = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  private freshCut = true;
  private line: { from: THREE.Vector3; to: THREE.Vector3; side: THREE.Vector3 };
  private crossX: number;

  constructor(
    readonly rec: ReplayRecording,
    spot: { x: number; z: number },
  ) {
    const f = rec.flight;
    const tc = f.crossing?.t ?? f.endTime;
    const end = rec.duration;
    this.segments = [
      { angle: 'side', t0: -0.45, t1: Math.min(end, tc + 0.3), speed: 0.6 },
      { angle: 'behindGoal', t0: Math.max(-0.1, tc - 0.6), t1: Math.min(end, tc + 0.6), speed: 0.4 },
    ];
    this.crossX = f.crossing?.position.x ?? 0;

    // Ball orientation per recorded step, integrated from the recorded spin.
    const n = rec.steps;
    this.quats = new Float32Array(n * 4);
    const q = new THREE.Quaternion();
    const dq = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    const s = rec.spinData;
    for (let k = 0; k < n; k++) {
      this.quats.set([q.x, q.y, q.z, q.w], k * 4);
      const wx = s[k * 3]!;
      const wy = s[k * 3 + 1]!;
      const wz = s[k * 3 + 2]!;
      const w = Math.hypot(wx, wy, wz);
      if (w > 1e-6) {
        dq.setFromAxisAngle(axis.set(wx / w, wy / w, wz / w), w * DT);
        q.premultiply(dq);
      }
    }

    this.frame = {
      t: this.segments[0]!.t0,
      ball: new THREE.Vector3(),
      ballQuat: new THREE.Quaternion(),
      rigs: rec.rigPoints.map((p) => new Float32Array(p * 3)),
      net: new Float32Array(rec.net[0]?.pos.length ?? 0),
    };

    // The side camera stands off the line from the ball to where it crossed,
    // on the side of the pitch's middle.
    const from = new THREE.Vector3(spot.x, 0, spot.z);
    const to = new THREE.Vector3(this.crossX, 0, 0);
    const dir = to.clone().sub(from).normalize();
    const side = new THREE.Vector3().crossVectors(UP, dir).normalize();
    if (side.x * (spot.x >= 0 ? -1 : 1) < 0) side.negate();
    this.line = { from, to, side };
    this.sample(this.segments[0]!.t0);
  }

  get angle(): ReplayAngle {
    return this.segments[Math.min(this.seg, this.segments.length - 1)]!.angle;
  }

  /** Advances by a frame of `dt` real seconds. Returns false when the replay is over. */
  update(dt: number): boolean {
    const s = this.segments[this.seg];
    if (!s) return false;
    this.segT += dt * s.speed;
    let t = s.t0 + this.segT;
    if (t >= s.t1) {
      this.seg++;
      this.segT = 0;
      this.freshCut = true;
      const n = this.segments[this.seg];
      if (!n) return false;
      t = n.t0;
    }
    this.sample(t);
    return true;
  }

  /** Fills `frame` for time t after the strike. */
  private sample(t: number): void {
    const rec = this.rec;
    const fr = this.frame;
    fr.t = t;
    const samples = rec.flight.samples;
    const last = Math.min(rec.steps, samples.length) - 1;
    const x = Math.max(0, Math.min(last, t / DT));
    const i = Math.min(last, Math.floor(x));
    const j = Math.min(last, i + 1);
    const a = x - i;
    const pa = samples[i]!.p;
    const pb = samples[j]!.p;
    fr.ball.set(pa.x + (pb.x - pa.x) * a, pa.y + (pb.y - pa.y) * a, pa.z + (pb.z - pa.z) * a);
    const q = this.quats;
    fr.ballQuat.set(q[i * 4]!, q[i * 4 + 1]!, q[i * 4 + 2]!, q[i * 4 + 3]!);

    // Rig points.
    const stride = rec.rigStrideFloats;
    const data = rec.rigData;
    let off = 0;
    for (let r = 0; r < fr.rigs.length; r++) {
      const out = fr.rigs[r]!;
      const n = out.length;
      const bi = i * stride + off;
      const bj = j * stride + off;
      for (let k = 0; k < n; k++) out[k] = data[bi + k]! + (data[bj + k]! - data[bi + k]!) * a;
      off += n;
    }

    // Net: the two snapshots around t.
    const nets = rec.net;
    if (nets.length > 0) {
      let k = 0;
      while (k < nets.length - 1 && nets[k + 1]!.t <= t) k++;
      const A = nets[k]!;
      const B = nets[Math.min(nets.length - 1, k + 1)]!;
      const span = B.t - A.t;
      const u = span > 1e-6 ? Math.max(0, Math.min(1, (t - A.t) / span)) : 0;
      const out = fr.net;
      for (let m = 0; m < out.length; m++) out[m] = A.pos[m]! + (B.pos[m]! - A.pos[m]!) * u;
    }
  }

  /** Camera for the current angle: position, target and field of view. */
  camera(dt: number): { pos: THREE.Vector3; target: THREE.Vector3; fov: number } {
    const ball = this.frame.ball;
    const desiredPos = new THREE.Vector3();
    const desiredTarget = new THREE.Vector3();
    let fov = 40;
    if (this.angle === 'side') {
      const { from, to, side } = this.line;
      const len = from.distanceTo(to);
      const d = Math.max(10, Math.min(19, len * 0.55));
      // Slide along the line a little with the ball.
      const along = to.clone().sub(from);
      const u = Math.max(0, Math.min(1, ball.clone().sub(from).dot(along) / along.lengthSq()));
      const base = from.clone().lerp(to, 0.35 + 0.4 * u);
      desiredPos.copy(base).addScaledVector(side, d);
      desiredPos.y = 2.4;
      desiredTarget.copy(ball);
      desiredTarget.y = Math.max(0.8, ball.y * 0.8 + 0.3);
      fov = 42;
    } else {
      desiredPos.set(Math.max(-2.5, Math.min(2.5, this.crossX * 0.5)), 1.8, -6.2);
      desiredTarget.copy(ball);
      desiredTarget.y = Math.max(0.6, ball.y);
      desiredTarget.z = Math.max(desiredTarget.z, -1);
      if (Math.abs(desiredTarget.x) > GOAL.width) desiredTarget.x = Math.sign(desiredTarget.x) * GOAL.width;
      fov = 48;
    }
    if (this.freshCut) {
      this.camPos.copy(desiredPos);
      this.camTarget.copy(desiredTarget);
      this.freshCut = false;
    } else {
      const k = 1 - Math.exp(-dt * 6);
      this.camPos.lerp(desiredPos, k);
      this.camTarget.lerp(desiredTarget, 1 - Math.exp(-dt * 10));
    }
    return { pos: this.camPos, target: this.camTarget, fov };
  }
}
