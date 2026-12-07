/**
 * One shot's flight: fixed-step RK4 at 240 Hz from the strike until the shot
 * ends. Every contact keeps the ball in play (spec, "Collisions"): it bounces
 * and rolls on the grass (ground.ts), rebounds off the round posts and bar
 * (frame.ts), and is caught by the spring-damper net (net.ts). While the ball
 * is near the net, ball and net are stepped together in substeps instead of
 * RK4 (see net.ts).
 *
 * The result is decided when the whole ball has crossed the goal line (a goal
 * if it went in between the posts and under the bar), when it leaves the
 * pitch, when it comes to rest, or 10 s after the strike. A ball that comes
 * back off a post or the bar, or off the wall or the keeper, and is heading
 * away from the goal has been stopped: the result is decided there, without
 * waiting for the ball to roll to rest up the pitch. After a goal, or a miss
 * close to the goal, the simulation runs on for a moment so the net can be
 * seen catching the ball.
 */
import type { AeroTable } from './aero';
import { BALL_RADIUS, DT, FRAME, GOAL, GOAL_LINE_BACK, PITCH, SHOT_TIMEOUT } from './constants';
import {
  type DerivContext,
  type Diagnostics,
  type KnuckleParams,
  NO_KNUCKLE,
  Rk4,
  STATE_SIZE,
  type State,
  derivative,
  diagnose,
} from './dynamics';
import { type FramePart, frameContact } from './frame';
import { GRASS, bounce, rollStep } from './ground';
import { NET_SUBSTEPS, Net, type NetTouch, type PanelName } from './net';
import { type Vec3, v3 } from './vec3';

export interface LaunchState {
  /** Ball centre at the strike. */
  position: Vec3;
  velocity: Vec3;
  /** Angular velocity (rad/s). */
  spin: Vec3;
}

/**
 * How the shot ended. 'caught': the keeper holds the ball. 'saved' and
 * 'blocked': after touching the keeper or the wall, the ball is heading away
 * from the goal. 'woodwork': it came back off a post or the bar and is
 * heading away from the goal.
 */
export type EndReason = 'goal' | 'wide' | 'over' | 'rest' | 'out' | 'timeout' | 'caught' | 'saved' | 'blocked' | 'woodwork';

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

export type ContactKind = 'ground' | FramePart | 'net' | 'wall' | 'keeper';

/** A contact with a wall player or the keeper (see actors/scene.ts). */
export interface ObstacleHit {
  kind: 'wall' | 'keeper';
  /** Fraction of the step at which the ball touched. */
  fraction: number;
  /** Approach speed along the normal, relative to the body (m/s). */
  approach: number;
  /** Ball speed relative to the body (m/s). */
  speed: number;
  /** The keeper caught the ball. */
  caught: boolean;
  /** Body part touched. */
  part: string;
}

/**
 * Moving bodies the ball can hit: the wall and the keeper. The flight steps
 * them with the ball, once per physics step.
 */
export interface Obstacles {
  /** Moves the bodies to time t (s after the strike), seeing the ball in state `ball`. */
  advance(t: number, ball: State): void;
  /** Sweeps the ball's step against the bodies and applies any contact. */
  collide(prev: State, y: State, dt: number): ObstacleHit | null;
  /** If the ball is held (caught), writes its state and returns true. */
  hold(y: State): boolean;
}

export interface Contact {
  kind: ContactKind;
  t: number;
  /** Ball speed just before the contact (m/s). */
  speed: number;
  /** Net panel, for net contacts. */
  panel?: PanelName;
  /** Body part, for wall and keeper contacts. */
  part?: string;
}

export interface FlightOptions {
  /**
   * Keep simulating briefly after the result is decided, so the net can be
   * seen catching the ball (default true). Analysis code turns it off.
   */
  settle?: boolean;
  /** Wall and keeper, if any. */
  obstacles?: Obstacles | null;
}

/** How long the simulation runs on after the result (s). */
const SETTLE_GOAL = 3;
const SETTLE_NEAR_MISS = 1;
const SETTLE_CAUGHT = 1.5;
const SETTLE_BLOCKED = 1.2;
const SETTLE_BODIES = 1;
/** After a wall, keeper or frame touch, a ball moving away from the goal faster than this has been stopped (m/s). */
const AWAY_SPEED = 0.3;
/**
 * A rebound off the frame counts as stopped once it is this far out from the
 * goal line (m): past the goal mouth, where a ball off the underside of the
 * bar can still bounce down behind the line, and past the keeper.
 */
const FRAME_CLEAR = 1.5;
/** A net touch after this long without one counts as a new contact (s). */
const NET_TOUCH_GAP = 0.15;

export class Flight {
  readonly launch: LaunchState;
  readonly table: AeroTable;
  readonly knuckle: KnuckleParams;
  readonly net = new Net();

  /** Current state and the state one step earlier, for render interpolation. */
  readonly state: State = new Float64Array(STATE_SIZE);
  readonly prev: State = new Float64Array(STATE_SIZE);
  t = 0;
  steps = 0;
  clampedSteps = 0;
  /** Steps in which ball and net were stepped together. */
  netSteps = 0;
  /** True once the simulation has stopped (after the settle time). */
  ended = false;
  /** The shot's result, set when it is decided; the simulation may run on. */
  endReason: EndReason | null = null;
  /** Time the result was decided (s after the strike). */
  endTime = 0;
  /** Number of samples when the result was decided; stats stop there. */
  endSample = 0;
  /** First time the ball centre crossed the goal-line plane (z = 0). */
  crossing: LineCrossing | null = null;
  /** First contact with anything. */
  firstContactTime: number | null = null;
  /** First bounce on the grass. */
  firstBounceTime: number | null = null;
  /** Every contact, in order (net contacts once per touch). */
  readonly contacts: Contact[] = [];
  /** Number of bounces on the grass. */
  bounces = 0;
  /** True once the ball stays on the grass (sliding or rolling). */
  onGround = false;
  maxHeight: number;
  /** Ball positions, one per physics step, starting at the strike. */
  readonly samples: Sample[] = [];
  /** Accumulated wall-clock time spent in physics steps (ms), for the overlay. */
  stepTimeMs = 0;
  /** Wall and keeper. */
  readonly obstacles: Obstacles | null;
  /** The keeper holds the ball. */
  held = false;
  /** Last body the ball touched, wall or keeper. */
  lastObstacle: 'wall' | 'keeper' | null = null;
  /** The ball has touched a post or the bar. */
  frameTouched = false;

  private readonly rk4 = new Rk4();
  private readonly ctx: DerivContext;
  private readonly settle: boolean;
  private settleUntil = Infinity;
  /** True while the ball's last entry over the line was through the goal mouth. */
  private inMouth = false;
  private lastEntry: Vec3 | null = null;
  private lastNetTouch = -Infinity;
  private readonly deriv = new Float64Array(STATE_SIZE);

  constructor(table: AeroTable, launch: LaunchState, knuckle: KnuckleParams = NO_KNUCKLE, opts: FlightOptions = {}) {
    this.table = table;
    this.launch = launch;
    this.knuckle = knuckle;
    this.settle = opts.settle ?? true;
    this.obstacles = opts.obstacles ?? null;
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

  /** True once the result is known (the simulation may still be settling). */
  get decided(): boolean {
    return this.endReason !== null;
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
    const obs = this.obstacles;
    if (this.held && obs) {
      this.t += DT;
      this.steps++;
      obs.advance(this.t, y);
      obs.hold(y);
      this.net.step(DT);
      if (y[1]! > this.maxHeight && !this.endReason) this.maxHeight = y[1]!;
      this.samples.push({ t: this.t, p: v3(y[0], y[1], y[2]) });
      this.checkEvents(false);
      if (typeof performance !== 'undefined') this.stepTimeMs += performance.now() - t0;
      return;
    }
    const speedBefore = Math.hypot(y[3]!, y[4]!, y[5]!);
    if (this.net.engage(y)) {
      this.coupledStep();
      this.netSteps++;
    } else {
      if (this.rk4.step(this.t, y, DT, this.ctx)) this.clampedSteps++;
      this.net.step(DT);
    }
    this.t += DT;
    this.steps++;

    const hit = frameContact(this.prev, y, DT);
    if (hit && hit.result.approach > 0) {
      this.frameTouched = true;
      this.addContact(hit.part, this.t - DT + hit.fraction * DT, speedBefore);
    }

    if (obs) {
      obs.advance(this.t, y);
      const o = obs.collide(this.prev, y, DT);
      if (o && (o.approach > 0 || o.caught)) {
        this.lastObstacle = o.kind;
        this.addContact(o.kind, this.t - DT + o.fraction * DT, o.speed, undefined, o.part);
        if (o.caught) {
          this.held = true;
          obs.hold(y);
          if (!this.endReason) this.decide('caught', this.t, SETTLE_CAUGHT);
        }
      }
    }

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

  /** Ball and net together: NET_SUBSTEPS semi-implicit Euler substeps. */
  private coupledStep(): void {
    const y = this.state;
    const d = this.deriv;
    const h = DT / NET_SUBSTEPS;
    const net = this.net;
    net.lastTouch = null;
    this.ctx.clamped = false;
    for (let k = 0; k < NET_SUBSTEPS; k++) {
      derivative(this.t + k * h, y, d, this.ctx);
      for (let i = 3; i < 9; i++) y[i] = y[i]! + d[i]! * h;
      net.substep(h, y);
      y[0] = y[0]! + y[3]! * h;
      y[1] = y[1]! + y[4]! * h;
      y[2] = y[2]! + y[5]! * h;
      y[9] = y[9]! + d[9]! * h;
    }
    if (this.ctx.clamped) this.clampedSteps++;
    net.endStep();
    const touch = net.lastTouch as NetTouch | null;
    if (touch) {
      if (this.t - this.lastNetTouch > NET_TOUCH_GAP) {
        const p = this.prev;
        this.addContact('net', this.t, Math.hypot(p[3]!, p[4]!, p[5]!), touch.panel);
      }
      this.lastNetTouch = this.t;
    }
  }

  private addContact(kind: ContactKind, t: number, speed: number, panel?: PanelName, part?: string): void {
    const c: Contact = { kind, t, speed };
    if (panel) c.panel = panel;
    if (part) c.part = part;
    this.contacts.push(c);
    this.firstContactTime ??= t;
  }

  private decide(reason: EndReason, time: number, settle: number): void {
    // Let the wall land and the keeper finish a dive before the scene freezes.
    if (this.obstacles) settle = Math.max(settle, SETTLE_BODIES);
    this.endReason = reason;
    this.endTime = time;
    this.endSample = this.samples.length;
    this.settleUntil = this.settle ? time + settle : time;
    if (!this.settle || settle <= 0) this.ended = true;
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
    const t = this.t - DT + f * DT;
    this.firstBounceTime ??= t;
    this.addContact('ground', t, Math.hypot(y[3]!, y[4]!, y[5]!));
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

    // Ball centre crosses the goal-line plane (z = 0) going in.
    if (this.prev[2]! > 0 && y[2]! <= 0) {
      const f = this.crossFraction(2, 0);
      const { p, v } = this.interp(f);
      if (!this.crossing) {
        const onTarget = Math.abs(p.x) <= GOAL.width / 2 - BALL_RADIUS && p.y <= GOAL.height - BALL_RADIUS;
        this.crossing = { t: tPrev + f * DT, position: p, velocity: v, speed: Math.hypot(v.x, v.y, v.z), onTarget };
      }
      // Between the post centres and under the bar centre is the goal mouth:
      // a ball there cannot be touching the outside of the frame.
      this.inMouth = Math.abs(p.x) < FRAME.postX && p.y < FRAME.barY;
      this.lastEntry = p;
    } else if (this.prev[2]! <= 0 && y[2]! > 0) {
      // Came back out over the line (off the bar, or out of the net).
      this.inMouth = false;
    }

    if (this.endReason) {
      if (atRest || this.t >= this.settleUntil) this.ended = true;
      return;
    }

    // Whole ball past the goal line.
    if (y[2]! <= GOAL_LINE_BACK - BALL_RADIUS && this.lastEntry) {
      if (this.inMouth) this.decide('goal', this.t, SETTLE_GOAL);
      else {
        const e = this.lastEntry;
        const near = Math.abs(e.x) < FRAME.postX + 3 && e.y < FRAME.barY + 2;
        this.decide(e.y > GOAL.height ? 'over' : 'wide', this.t, near ? SETTLE_NEAR_MISS : 0);
      }
      return;
    }

    // Left the pitch sideways or backward.
    if (Math.abs(y[0]!) > PITCH.width / 2 + BALL_RADIUS || y[2]! > PITCH.length) {
      this.decide('out', this.t, 0);
      return;
    }

    // Stopped by the wall or the keeper: heading away from the goal.
    if (this.lastObstacle && y[5]! > AWAY_SPEED && y[2]! > 0) {
      this.decide(this.lastObstacle === 'keeper' ? 'saved' : 'blocked', this.t, SETTLE_BLOCKED);
      return;
    }

    // Back off a post or the bar, and clear of the goal mouth.
    if (this.frameTouched && y[5]! > AWAY_SPEED && y[2]! > FRAME_CLEAR) {
      this.decide('woodwork', this.t, SETTLE_BLOCKED);
      return;
    }

    if (atRest) {
      this.decide('rest', this.t, 0);
      return;
    }

    if (this.t >= SHOT_TIMEOUT) this.decide('timeout', this.t, 0);
  }
}
