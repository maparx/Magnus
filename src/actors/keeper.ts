/**
 * The goalkeeper (spec, "Wall and goalkeeper": goalkeeper behaviour), fully
 * procedural: a capsule body posed every physics step from where the keeper
 * wants the hands to be.
 *
 * - Starting position: covers the open side of the goal, the part the wall
 *   does not hide from the ball, standing 0.6 m off the line. Without a wall,
 *   on the bisector of the angle between the posts.
 * - Pre-shot shuffle: a step toward the open side as the ball is struck.
 *   Milestone 5 added the kicker's run-up but kept this timing, so the
 *   tuned goal rates hold; the keeper's split step before the strike is a
 *   visual clip only (render/clips.ts).
 * - Reading: after a reaction time the keeper predicts where the ball will
 *   cross the plane of the hands, with a simplified flight model: gravity,
 *   constant drag and Magnus lift from a share of the true spin (the spin
 *   read, by difficulty), never the full simulation and never the knuckle
 *   noise. It re-predicts every 100 ms, so a late curl or dip wrong-foots a
 *   keeper who reads little spin.
 * - Screened by the wall: the reaction clock starts late while the wall hides
 *   the ball from the keeper's eyes. Keepers partly anticipate, so the delay
 *   is a share of the hidden time (skilled keepers moved about 70 ms later
 *   when a wall hid the ball for about 200 ms: "A goalkeeper's performance
 *   in stopping free kicks reduces when the defensive wall blocks their
 *   initial view of the ball", PLOS ONE 2020, doi:10.1371/journal.pone.0243287).
 * - Early guess: sometimes the keeper commits to a side at the strike, before
 *   reading the ball. A guessing keeper leans toward that side while the
 *   player aims, which is the tell a skilled player can exploit.
 * - Moving: the hands chase the predicted point with a top speed and an
 *   acceleration limit, timed to arrive with the ball. Once the keeper has
 *   pushed off (hands well away from the set position, or an early guess)
 *   only a small mid-air correction is left. The body follows the hands:
 *   leaning, stepping, crouching, jumping or diving, up to a reach limit.
 * - Contact: a ball that reaches both hands near the body below the catch
 *   speed is caught. Anything else is a physics contact off the moving
 *   hands, arms and body (a parry), so a touch is not always a save.
 */
import { BALL_AREA, BALL_MASS, BALL_RADIUS, DT, G, GOAL, RHO } from '../physics/constants';
import type { State } from '../physics/dynamics';
import { Rig, type Shape, segmentDistance } from '../physics/rig';
import type { Rng } from '../physics/rng';
import type { Spot } from '../game/spots';
import { type Wall, wallShadow } from './wall';

export type Difficulty = 'easy' | 'normal' | 'hard';
export const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];

export interface KeeperSkill {
  /** Visual reaction time from first sight of the struck ball (s). */
  reaction: number;
  /** Top speed of the hands (m/s). */
  handSpeed: number;
  /** Hand acceleration before push-off (m/s²). */
  handAccel: number;
  /** Hand acceleration after push-off: a small mid-air correction (m/s²). */
  airAccel: number;
  /** How far the whole body can step, jump or dive toward the hands (m). */
  reach: number;
  /** Standard deviation of the starting position across the goal (m). */
  positionError: number;
  /** Share of the true spin used in the prediction (0–1). */
  spinRead: number;
  /** Chance of an early guess per shot. */
  guessChance: number;
  /** Fastest ball, relative to the hands, the keeper can catch (m/s). */
  catchSpeed: number;
}

/**
 * Difficulty settings (spec, "Difficulty levels"). Hard is close to an elite
 * keeper: movement onset about 0.2 s after the strike; hand speeds sit above the
 * 4–5 m/s peak centre-of-mass speed measured in diving saves ("On-Field
 * Biomechanical Assessment of High and Low Dive in Competitive 16-Year-Old
 * Goalkeepers through Wearable Sensors", Sensors 2022), because the hands
 * lead the body. Normal and Easy are slower, shorter and less well placed,
 * as a game difficulty rather than a real keeper. Tuned with `npm run playtest`
 * against the milestone 3 goal-rate targets; see docs/validation.md.
 */
export const DEFAULT_SKILL: Readonly<Record<Difficulty, Readonly<KeeperSkill>>> = Object.freeze({
  easy: Object.freeze({
    reaction: 0.5,
    handSpeed: 2.9,
    handAccel: 12,
    airAccel: 5,
    reach: 0.4,
    positionError: 0.5,
    spinRead: 0.2,
    guessChance: 0.25,
    catchSpeed: 11,
  }),
  normal: Object.freeze({
    reaction: 0.29,
    handSpeed: 4.3,
    handAccel: 18,
    airAccel: 6,
    reach: 0.8,
    positionError: 0.15,
    spinRead: 0.6,
    guessChance: 0.1,
    catchSpeed: 17,
  }),
  hard: Object.freeze({
    reaction: 0.22,
    handSpeed: 5.4,
    handAccel: 26,
    airAccel: 7,
    reach: 1.05,
    positionError: 0.04,
    spinRead: 0.85,
    guessChance: 0.03,
    catchSpeed: 20,
  }),
});

/** Live values; the debug overlay can tune them on a phone. */
export const KEEPER_SKILL: Record<Difficulty, KeeperSkill> = {
  easy: { ...DEFAULT_SKILL.easy },
  normal: { ...DEFAULT_SKILL.normal },
  hard: { ...DEFAULT_SKILL.hard },
};

/** Fixed keeper geometry and behaviour constants. */
export const KEEPER = {
  /** Distance off the goal line (m). */
  depth: 0.6,
  /** Hands held this far in front of the body (m). */
  handsForward: 0.3,
  /** Height of the hands in the set position (m). */
  readyHandsY: 1.0,
  /** Shoulder line to the point between the hands, arms straight (m). */
  arm: 0.72,
  /** Pre-shot shuffle: length (m) and duration (s). */
  shuffle: 0.3,
  shuffleTime: 0.18,
  /** Share of the time the wall hides the ball that delays the reaction. */
  screenDelay: 0.4,
  /** Re-prediction interval (s). */
  predictEvery: 0.1,
  /** Hands farther than this from the set position: pushed off (m). */
  committed: 0.7,
  /** Catch: ball within this of the point between the hands (m)... */
  catchHands: 0.27,
  /** ...and within this of the torso (m). */
  catchBody: 0.8,
  /** The keeper lets a ball go that is predicted this far outside the frame (m). */
  leaveMargin: 0.35,
  /** Lean of a guessing keeper before the strike (the tell). */
  tellLean: 0.2,
} as const;

/** Keeper contact: gloves and body give back about half the approach speed. */
export const KEEPER_SURFACE = { restitution: 0.45, friction: 0.6 };

/** Simplified flight model for the prediction. */
const PREDICT = {
  cd: 0.22,
  step: 1 / 120,
  horizon: 3,
};

/** Point indices in the keeper rig. */
export const KP = { footL: 0, footR: 1, hip: 2, chest: 3, shoulderL: 4, shoulderR: 5, handL: 6, handR: 7, head: 8 } as const;
const POINTS = 9;

const SHAPES: Shape[] = [
  { a: KP.footL, b: KP.hip, radius: 0.09, part: 'leg' },
  { a: KP.footR, b: KP.hip, radius: 0.09, part: 'leg' },
  { a: KP.hip, b: KP.chest, radius: 0.16, part: 'torso' },
  { a: KP.shoulderL, b: KP.handL, radius: 0.055, part: 'arm' },
  { a: KP.shoulderR, b: KP.handR, radius: 0.055, part: 'arm' },
  { a: KP.handL, b: KP.handL, radius: 0.085, part: 'hand' },
  { a: KP.handR, b: KP.handR, radius: 0.085, part: 'hand' },
  { a: KP.head, b: KP.head, radius: 0.11, part: 'head' },
];
const RADIUS = [0.09, 0.09, 0.16, 0.16, 0.055, 0.055, 0.085, 0.085, 0.11];

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export interface Prediction {
  x: number;
  y: number;
  /** Time of the crossing (s after the strike). */
  t: number;
}

/**
 * Where a ball in state `y` at time `t` crosses the plane z = `planeZ`,
 * with the keeper's simplified model. Null if it is not coming.
 */
export function predictCrossing(y: State, t: number, planeZ: number, spinRead: number): Prediction | null {
  let px = y[0]!;
  let py = y[1]!;
  let pz = y[2]!;
  let vx = y[3]!;
  let vy = y[4]!;
  let vz = y[5]!;
  const wx = y[6]! * spinRead;
  const wy = y[7]! * spinRead;
  const wz = y[8]! * spinRead;
  if (pz <= planeZ) return null;
  const k = (0.5 * RHO * BALL_AREA) / BALL_MASS;
  const h = PREDICT.step;
  for (let s = 0; s < PREDICT.horizon / h; s++) {
    if (vz >= 0) return null;
    const v = Math.hypot(vx, vy, vz);
    // Magnus: C_L(S) rising to about 0.34, along ω⊥ × v̂.
    const ux = vx / v;
    const uy = vy / v;
    const uz = vz / v;
    const wu = wx * ux + wy * uy + wz * uz;
    const qx = wx - wu * ux;
    const qy = wy - wu * uy;
    const qz = wz - wu * uz;
    const wp = Math.hypot(qx, qy, qz);
    let ax = -k * PREDICT.cd * v * vx;
    let ay = -G - k * PREDICT.cd * v * vy;
    let az = -k * PREDICT.cd * v * vz;
    if (wp > 0.1) {
      const cl = 0.34 * (1 - Math.exp(-(BALL_RADIUS * wp) / v / 0.1));
      const f = (k * cl * v * v) / wp;
      ax += f * (qy * uz - qz * uy);
      ay += f * (qz * ux - qx * uz);
      az += f * (qx * uy - qy * ux);
    }
    vx += ax * h;
    vy += ay * h;
    vz += az * h;
    const nz = pz + vz * h;
    if (nz <= planeZ) {
      const f = (pz - planeZ) / (pz - nz);
      return { x: px + vx * h * f, y: Math.max(BALL_RADIUS, py + vy * h * f), t: t + (s + f) * h };
    }
    px += vx * h;
    py += vy * h;
    pz = nz;
    if (py < BALL_RADIUS && vy < 0) {
      // A simple bounce, or a roll once the bounces are small.
      if (vy < -1) {
        vy = -0.55 * vy;
        vx *= 0.85;
        vz *= 0.85;
      } else vy = 0;
      py = BALL_RADIUS;
    }
  }
  return null;
}

export interface KeeperPlan {
  /** Set position across the goal, after the shuffle (m). */
  setX: number;
  /** Where the keeper stands while the player aims (m). */
  stanceX: number;
  /** +1 if the open side is toward +x, −1 toward −x, 0 with no wall. */
  openSide: number;
  /** Reaction time for this shot (s). */
  reaction: number;
  /** Early guess: side (+1/−1) and hand height, or null. */
  guess: { side: number; y: number } | null;
}

/**
 * Starting position for a spot: the middle of the open part of the goal,
 * pulled toward the edge of the wall's shadow so a shot over the wall can
 * still be reached. Without a wall, on the bisector of the angle between
 * the posts seen from the ball.
 */
export function keeperSetX(spot: Spot, wallPlayers: { x: number; z: number }[] | null, side: 1 | -1): { x: number; openSide: number } {
  const half = GOAL.width / 2;
  if (wallPlayers && wallPlayers.length > 0) {
    const [lo, hi] = wallShadow(spot, wallPlayers);
    if (side > 0) {
      const inner = clamp(lo, -half, half);
      const centre = (-half + inner) / 2;
      return { x: inner + 0.35 * (centre - inner), openSide: -1 };
    }
    const inner = clamp(hi, -half, half);
    const centre = (inner + half) / 2;
    return { x: inner + 0.35 * (centre - inner), openSide: 1 };
  }
  const ax = -half - spot.x;
  const bx = half - spot.x;
  const dz = KEEPER.depth - spot.z;
  const la = Math.hypot(ax, dz);
  const lb = Math.hypot(bx, dz);
  const ux = ax / la + bx / lb;
  const uz = dz / la + dz / lb;
  return { x: spot.x + (ux * dz) / uz, openSide: 0 };
}

/** Draws this shot's keeper values from `rng` (always 7 draws, in a fixed order). */
export function planKeeper(spot: Spot, wall: Wall | null, wallSideOfSpot: 1 | -1, skill: KeeperSkill, rng: Rng): KeeperPlan {
  const posErr = rng.normal();
  const reactErr = rng.normal();
  const guessRoll = rng.next();
  const guessSideRoll = rng.next();
  const guessHeight = rng.next();
  const set = keeperSetX(spot, wall ? wall.players : null, wallSideOfSpot);
  const setX = clamp(set.x + posErr * skill.positionError, -2.6, 2.6);
  const stanceX = setX - set.openSide * KEEPER.shuffle;
  let guess: KeeperPlan['guess'] = null;
  if (guessRoll < skill.guessChance) {
    const toOpen = set.openSide !== 0 ? set.openSide : guessSideRoll < 0.5 ? -1 : 1;
    // Mostly toward the open side, the shot a keeper expects.
    const side = guessSideRoll < 0.7 ? toOpen : -toOpen;
    guess = { side, y: 0.4 + 1.4 * guessHeight };
  }
  return {
    setX,
    stanceX,
    openSide: set.openSide,
    reaction: Math.max(0.12, skill.reaction * (1 + 0.1 * reactErr)),
    guess,
  };
}

export type KeeperState = 'set' | 'reading' | 'landing';

export class Keeper {
  readonly rig = new Rig(POINTS, SHAPES, KEEPER_SURFACE);
  readonly plan: KeeperPlan;
  readonly skill: KeeperSkill;
  readonly z = KEEPER.depth;
  /** Feet anchor across the goal. */
  x: number;
  /** Hands centre and its velocity. */
  readonly hand = { x: 0, y: 0, z: 0 };
  readonly handVel = { x: 0, y: 0, z: 0 };
  /** Where the hands are going, and when the ball should be there. */
  readonly target = { x: 0, y: 0, z: 0 };
  targetTime = 0.3;
  state: KeeperState = 'set';
  committed = false;
  /** First time the keeper could see the ball, and when reading starts. */
  seenAt: number | null = null;
  reactAt: number | null = null;
  /** Latest prediction, for the debug overlay. */
  prediction: Prediction | null = null;
  /** True once the ball touched the keeper, or the keeper holds it. */
  touched = false;
  holding = false;
  private nextPredict = 0;
  private lean: number;

  constructor(spot: Spot, wall: Wall | null, wallSideOfSpot: 1 | -1, skill: KeeperSkill, rng: Rng) {
    this.skill = skill;
    this.plan = planKeeper(spot, wall, wallSideOfSpot, skill, rng);
    this.x = this.plan.stanceX;
    this.lean = this.plan.guess ? this.plan.guess.side * KEEPER.tellLean : 0;
    this.hand.x = this.x;
    this.hand.y = KEEPER.readyHandsY;
    this.hand.z = this.z + KEEPER.handsForward;
    Object.assign(this.target, this.hand);
    this.pose();
    this.rig.settle();
  }

  get handsPlaneZ(): number {
    return this.z + KEEPER.handsForward;
  }

  /** Point between the hands. */
  handsMid(): { x: number; y: number; z: number } {
    const p = this.rig.pts;
    return {
      x: (p[KP.handL * 3]! + p[KP.handR * 3]!) / 2,
      y: (p[KP.handL * 3 + 1]! + p[KP.handR * 3 + 1]!) / 2,
      z: (p[KP.handL * 3 + 2]! + p[KP.handR * 3 + 2]!) / 2,
    };
  }

  /** Velocity of the point between the hands over the last step. */
  handsVelocity(): { x: number; y: number; z: number } {
    const p = this.rig.pts;
    const q = this.rig.prev;
    const v = (k: number) => (p[KP.handL * 3 + k]! + p[KP.handR * 3 + k]! - q[KP.handL * 3 + k]! - q[KP.handR * 3 + k]!) / 2 / DT;
    return { x: v(0), y: v(1), z: v(2) };
  }

  /** The catch rule: both hands, near the body, slow enough. */
  canCatch(ball: State, relativeSpeed: number): boolean {
    if (relativeSpeed > this.skill.catchSpeed) return false;
    const m = this.handsMid();
    if (Math.hypot(ball[0]! - m.x, ball[1]! - m.y, ball[2]! - m.z) > KEEPER.catchHands) return false;
    const p = this.rig.pts;
    const torso = segmentDistance(
      ball[0]!, ball[1]!, ball[2]!, ball[0]!, ball[1]!, ball[2]!,
      p[KP.hip * 3]!, p[KP.hip * 3 + 1]!, p[KP.hip * 3 + 2]!,
      p[KP.chest * 3]!, p[KP.chest * 3 + 1]!, p[KP.chest * 3 + 2]!,
    );
    return torso <= KEEPER.catchBody;
  }

  /** True if the line from the keeper's eyes to the ball passes through the wall. */
  private screened(ball: State, wallRig: Rig | null): boolean {
    if (!wallRig) return false;
    const p = this.rig.pts;
    const ex = p[KP.head * 3]!;
    const ey = p[KP.head * 3 + 1]!;
    const ez = p[KP.head * 3 + 2]!;
    const w = wallRig.pts;
    for (const s of wallRig.shapes) {
      const d = segmentDistance(
        ex, ey, ez, ball[0]!, ball[1]!, ball[2]!,
        w[s.a * 3]!, w[s.a * 3 + 1]!, w[s.a * 3 + 2]!,
        w[s.b * 3]!, w[s.b * 3 + 1]!, w[s.b * 3 + 2]!,
      );
      if (d < s.radius) return true;
    }
    return false;
  }

  /** Advances the keeper to time t (after the strike), seeing the ball in state `ball`. */
  step(t: number, ball: State, wallRig: Rig | null): void {
    this.rig.beginStep();
    const plan = this.plan;

    // Pre-shot shuffle toward the open side.
    if (t <= KEEPER.shuffleTime + DT) {
      const s = clamp(t / KEEPER.shuffleTime, 0, 1);
      const e = s * s * (3 - 2 * s);
      const nx = lerp(plan.stanceX, plan.setX, e);
      if (this.state === 'set' && !this.committed) {
        this.target.x += nx - this.x;
        this.hand.x += nx - this.x;
      }
      this.x = nx;
      this.lean *= 1 - e;
    }

    // Early guess: commit at the strike, before reading the ball.
    if (plan.guess && this.state === 'set') {
      this.state = 'reading';
      this.committed = true;
      this.setTarget(plan.setX + plan.guess.side * 2.3, plan.guess.y, t + 0.75);
      this.nextPredict = Infinity;
    }

    // Sight of the ball, and the reaction clock.
    if (this.seenAt === null && !this.screened(ball, wallRig)) {
      this.seenAt = t;
      this.reactAt = Math.max(plan.reaction + KEEPER.screenDelay * t, t + 0.1);
    }
    if (this.reactAt !== null && t >= this.reactAt && this.nextPredict === Infinity && this.state !== 'landing') {
      this.nextPredict = t;
    }

    const passed = ball[2]! < this.handsPlaneZ - 0.4 || this.touched;
    if (passed && this.state !== 'landing') {
      this.state = 'landing';
      // Fall to the ground where the dive was going.
      this.target.x = this.hand.x + this.handVel.x * 0.2;
      this.target.y = 0.2;
      this.target.z = this.hand.z;
      this.targetTime = t + 0.5;
    } else if (this.reactAt !== null && t >= this.reactAt && t >= this.nextPredict && this.state !== 'landing') {
      this.state = 'reading';
      this.nextPredict = t + KEEPER.predictEvery;
      this.read(ball, t);
    }

    this.moveHands(t);
    this.pose();
  }

  private setTarget(x: number, y: number, time: number): void {
    const c = this.clampReach(x, y);
    this.target.x = c.x;
    this.target.y = c.y;
    this.target.z = this.handsPlaneZ;
    this.targetTime = time;
  }

  private read(ball: State, t: number): void {
    const p = predictCrossing(ball, t, this.handsPlaneZ, this.skill.spinRead);
    this.prediction = p;
    const half = GOAL.width / 2;
    if (!p) {
      this.setTarget(this.x, KEEPER.readyHandsY, t + 0.3);
      return;
    }
    if (Math.abs(p.x) > half + KEEPER.leaveMargin || p.y > GOAL.height + KEEPER.leaveMargin) {
      // Going wide or over: watch it, a small step toward it.
      this.setTarget(this.x + clamp(p.x - this.x, -0.3, 0.3), KEEPER.readyHandsY, p.t);
      return;
    }
    this.setTarget(p.x, Math.max(0.15, p.y), p.t);
  }

  private moveHands(t: number): void {
    const h = this.hand;
    const v = this.handVel;
    const T = this.target;
    const dx = T.x - h.x;
    const dy = T.y - h.y;
    const dz = T.z - h.z;
    const dist = Math.hypot(dx, dy, dz);
    const landing = this.state === 'landing';
    const accel = landing ? 14 : this.committed ? this.skill.airAccel : this.skill.handAccel;
    const vmax = landing ? 6 : this.skill.handSpeed;
    let speed = 0;
    if (dist > 1e-4) {
      const remain = Math.max((this.targetTime - t) * 0.6, 0.04);
      speed = Math.min(vmax, dist / remain + 0.5, Math.sqrt(2 * Math.max(accel, this.skill.handAccel) * dist));
    }
    const wx = dist > 1e-4 ? (dx / dist) * speed : 0;
    const wy = dist > 1e-4 ? (dy / dist) * speed : 0;
    const wz = dist > 1e-4 ? (dz / dist) * speed : 0;
    let ax = wx - v.x;
    let ay = wy - v.y;
    let az = wz - v.z;
    const dv = Math.hypot(ax, ay, az);
    const lim = accel * DT;
    if (dv > lim) {
      ax *= lim / dv;
      ay *= lim / dv;
      az *= lim / dv;
    }
    v.x += ax;
    v.y += ay;
    v.z += az;
    h.x += v.x * DT;
    h.y = Math.max(0.12, h.y + v.y * DT);
    h.z += v.z * DT;
    const fromReady = Math.hypot(h.x - this.x, h.y - KEEPER.readyHandsY);
    if (fromReady > KEEPER.committed) this.committed = true;
  }

  /** Pulls a hand target back toward the set position until the body can reach it. */
  private clampReach(x: number, y: number): { x: number; y: number } {
    if (this.shiftFor(x, y) <= this.skill.reach) return { x, y };
    const rx = this.x;
    const ry = KEEPER.readyHandsY;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const m = (lo + hi) / 2;
      if (this.shiftFor(lerp(rx, x, m), lerp(ry, y, m)) <= this.skill.reach) lo = m;
      else hi = m;
    }
    return { x: lerp(rx, x, lo), y: lerp(ry, y, lo) };
  }

  private shiftFor(hx: number, hy: number): number {
    return layout(this.x, this.z, hx, hy, this.z + KEEPER.handsForward, 0, Infinity, null);
  }

  private pose(): void {
    layout(this.x, this.z, this.hand.x, this.hand.y, this.hand.z, this.lean, this.skill.reach, this.rig);
  }
}

/**
 * Body pose for feet anchor (fx, 0, fz) and hands centre (hx, hy, hz).
 * The body axis turns from upright toward the hands as they move sideways;
 * the keeper crouches for low balls near the body; and when the arms cannot
 * reach, the whole body moves toward the hands (a step, jump or dive) by up
 * to `maxShift`. Writes the points to `rig` if given. Returns the shift the
 * hands need.
 */
export function layout(fx: number, fz: number, hx: number, hy: number, hz: number, lean: number, maxShift: number, rig: Rig | null): number {
  const dx = hx - fx;
  const delta = clamp((Math.abs(dx) - 0.35) / 0.9, 0, 1);
  const dl = Math.hypot(dx, hy) || 1;
  let ux = (delta * dx) / dl + (1 - delta) * lean;
  let uy = 1 - delta + (delta * hy) / dl;
  const un = Math.hypot(ux, uy) || 1;
  ux /= un;
  uy /= un;
  const c = clamp((0.95 - hy) / 0.75, 0, 1) * (1 - delta);
  const hipH = lerp(0.95, 0.55, c);
  const chestH = lerp(1.48, 1.0, c);
  const headH = lerp(1.72, 1.25, c);
  const cx = fx + ux * chestH;
  const cy = uy * chestH;
  const ax = hx - cx;
  const ay = hy - cy;
  const az = hz - fz;
  const armDist = Math.hypot(ax, ay, az);
  const need = Math.max(0, armDist - KEEPER.arm);
  if (!rig) return need;
  const shift = Math.min(need, maxShift);
  const ox = armDist > 0 ? (ax / armDist) * shift : 0;
  const oy = armDist > 0 ? (ay / armDist) * shift : 0;
  const oz = armDist > 0 ? (az / armDist) * shift * 0.3 : 0;
  // Sideways in the body's plane.
  const px = uy;
  const py = -ux;
  const set = (i: number, x: number, y: number, z: number) => rig.setPoint(i, x, Math.max(RADIUS[i]!, y), z);
  set(KP.footL, fx - px * 0.18 + ox, 0.09 - py * 0.18 + oy, fz + oz);
  set(KP.footR, fx + px * 0.18 + ox, 0.09 + py * 0.18 + oy, fz + oz);
  set(KP.hip, fx + ux * hipH + ox, uy * hipH + oy, fz + oz);
  set(KP.chest, cx + ox, cy + oy, fz + 0.03 + oz);
  set(KP.shoulderL, cx - px * 0.19 + ox, cy - py * 0.19 + oy, fz + 0.03 + oz);
  set(KP.shoulderR, cx + px * 0.19 + ox, cy + py * 0.19 + oy, fz + 0.03 + oz);
  set(KP.head, fx + ux * headH + ox, uy * headH + oy, fz + 0.05 + oz);
  set(KP.handL, hx - px * 0.1, hy - py * 0.1, hz);
  set(KP.handR, hx + px * 0.1, hy + py * 0.1, hz);
  return need;
}
