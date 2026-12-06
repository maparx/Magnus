/**
 * One shot's flight: fixed-step RK4 at 240 Hz from the strike until the shot
 * ends. The ball bounces and rolls on the grass (see ground.ts). Posts, bar,
 * net, wall and keeper contacts come later, so the shot ends when the whole
 * ball has crossed the goal-line plane, when it leaves the pitch, when it
 * comes to rest, or after 10 s.
 */
import type { AeroTable } from './aero';
import { BALL_RADIUS, DT, GOAL, PITCH, SHOT_TIMEOUT } from './constants';
import {
  type DerivContext,
  type Diagnostics,
  type KnuckleParams,
  NO_KNUCKLE,
  Rk4,
  STATE_SIZE,
  type State,
  diagnose,
} from './dynamics';
import { GRASS, bounce, rollStep } from './ground';
import { type Vec3, v3 } from './vec3';

export interface LaunchState {
  /** Ball centre at the strike. */
  position: Vec3;
  velocity: Vec3;
  /** Angular velocity (rad/s). */
  spin: Vec3;
}

export type EndReason = 'goal' | 'wide' | 'over' | 'rest' | 'out' | 'timeout';

/** Where and when the ball centre crossed the goal-line plane (z = 0). */
export interface LineCrossing {
  t: number;
  position: Vec3;
  velocity: Vec3;
  speed: number;
  /** Ball fully inside the frame: |x| ≤ half-width − r and y ≤ height − r. */
  onTarget: boolean;
}

export interface Sample {
  t: number;
  p: Vec3;
}

export class Flight {
  readonly launch: LaunchState;
  readonly table: AeroTable;
  readonly knuckle: KnuckleParams;

  /** Current state and the state one step earlier, for render interpolation. */
  readonly state: State = new Float64Array(STATE_SIZE);
  readonly prev: State = new Float64Array(STATE_SIZE);
  t = 0;
  steps = 0;
  clampedSteps = 0;
  ended = false;
  endReason: EndReason | null = null;
  /** Time of the end event (interpolated within the last step). */
  endTime = 0;
  crossing: LineCrossing | null = null;
  /** First contact with anything; so far only the ground. */
  firstContactTime: number | null = null;
  /** Number of bounces on the grass. */
  bounces = 0;
  /** True once the ball stays on the grass (sliding or rolling). */
  onGround = false;
  maxHeight: number;
  /** Ball positions, one per physics step, starting at the strike. */
  readonly samples: Sample[] = [];
  /** Accumulated wall-clock time spent in physics steps (ms), for the overlay. */
  stepTimeMs = 0;

  private readonly rk4 = new Rk4();
  private readonly ctx: DerivContext;

  constructor(table: AeroTable, launch: LaunchState, knuckle: KnuckleParams = NO_KNUCKLE) {
    this.table = table;
    this.launch = launch;
    this.knuckle = knuckle;
    this.ctx = { table, knuckle, clamped: false };
    const y = this.state;
    y[0] = launch.position.x;
    y[1] = launch.position.y;
    y[2] = launch.position.z;
    y[3] = launch.velocity.x;
    y[4] = launch.velocity.y;
    y[5] = launch.velocity.z;
    y[6] = launch.spin.x;
    y[7] = launch.spin.y;
    y[8] = launch.spin.z;
    y[9] = 0;
    this.prev.set(y);
    this.maxHeight = launch.position.y;
    this.samples.push({ t: 0, p: { ...launch.position } });
  }

  get position(): Vec3 {
    return v3(this.state[0], this.state[1], this.state[2]);
  }

  get velocity(): Vec3 {
    return v3(this.state[3], this.state[4], this.state[5]);
  }

  get spin(): Vec3 {
    return v3(this.state[6], this.state[7], this.state[8]);
  }

  diagnostics(out?: Diagnostics): Diagnostics {
    return diagnose(this.t, this.state, this.ctx, out);
  }

  /** Advances one fixed 1/240 s step. No-op once the flight has ended. */
  step(): void {
    if (this.ended) return;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const y = this.state;
    this.prev.set(y);
    if (this.rk4.step(this.t, y, DT, this.ctx)) this.clampedSteps++;
    this.t += DT;
    this.steps++;
    const atRest = this.groundContact();
    if (y[1]! > this.maxHeight) this.maxHeight = y[1]!;
    this.samples.push({ t: this.t, p: v3(y[0], y[1], y[2]) });
    this.checkEvents(atRest);
    if (typeof performance !== 'undefined') this.stepTimeMs += performance.now() - t0;
  }

  /** Runs the flight to its end (for tests, reference kicks and replays). */
  run(): this {
    while (!this.ended) this.step();
    return this;
  }

  private end(reason: EndReason, time: number): void {
    this.ended = true;
    this.endReason = reason;
    this.endTime = time;
  }

  /** Fraction of the last step at which component `i` reached `target`. */
  private crossFraction(i: number, target: number): number {
    const a = this.prev[i]!;
    const b = this.state[i]!;
    return b === a ? 1 : Math.min(1, Math.max(0, (target - a) / (b - a)));
  }

  private interp(f: number): { p: Vec3; v: Vec3 } {
    const a = this.prev;
    const b = this.state;
    const l = (i: number) => a[i]! + (b[i]! - a[i]!) * f;
    return { p: v3(l(0), l(1), l(2)), v: v3(l(3), l(4), l(5)) };
  }

  /** Bounce or roll on the grass. Returns true if the ball has come to rest. */
  private groundContact(): boolean {
    const y = this.state;
    if (this.onGround) return rollStep(y, DT).atRest;
    if (y[1]! > BALL_RADIUS || y[4]! >= 0) return false;
    const f = this.crossFraction(1, BALL_RADIUS);
    this.firstContactTime ??= this.t - DT + f * DT;
    this.bounces++;
    if (bounce(y) < GRASS.rollSpeed) {
      this.onGround = true;
      return rollStep(y, 0).atRest;
    }
    return false;
  }

  private checkEvents(atRest: boolean): void {
    const y = this.state;
    const tPrev = this.t - DT;

    // Ball centre crosses the goal-line plane.
    if (!this.crossing && this.prev[2]! > 0 && y[2]! <= 0) {
      const f = this.crossFraction(2, 0);
      const { p, v } = this.interp(f);
      const onTarget = Math.abs(p.x) <= GOAL.width / 2 - BALL_RADIUS && p.y <= GOAL.height - BALL_RADIUS;
      this.crossing = { t: tPrev + f * DT, position: p, velocity: v, speed: Math.hypot(v.x, v.y, v.z), onTarget };
    }

    // Whole ball past the goal line.
    if (y[2]! <= -BALL_RADIUS && this.crossing) {
      const c = this.crossing;
      if (c.onTarget) this.end('goal', this.t);
      else this.end(c.position.y > GOAL.height ? 'over' : 'wide', this.t);
      return;
    }

    // Left the pitch sideways or backward.
    if (Math.abs(y[0]!) > PITCH.width / 2 + BALL_RADIUS || y[2]! > PITCH.length) {
      this.end('out', this.t);
      return;
    }

    if (atRest) {
      this.end('rest', this.t);
      return;
    }

    if (this.t >= SHOT_TIMEOUT) this.end('timeout', this.t);
  }
}
