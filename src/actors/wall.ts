/**
 * The defensive wall (spec, "Wall and goalkeeper": wall). The same at every
 * difficulty.
 *
 * - Placement: every player stands 9.15 m from the ball, on an arc, shoulder
 *   to shoulder. The end player on the near-post side stands just outside the
 *   line from the ball to the near post, so a shot curled round the outside
 *   of the wall has to start wide of the post; the others line up from there
 *   toward the middle of the goal. For a ball within half a metre of the
 *   centre line the wall covers the left post.
 * - Size: by zone, from the spec's table, with more players for the closer
 *   or more central spots in each zone's range.
 * - Jump: every player jumps at the strike, each with a small random delay
 *   and height from the shot's generator.
 * - Body: each player is a body capsule and a head sphere; the ball deflects
 *   off them with the shared contact model (rig.ts).
 */
import { G, GOAL, WALL_DISTANCE } from '../physics/constants';
import { turnRight } from '../physics/launch';
import { Rig, type Shape } from '../physics/rig';
import type { Rng } from '../physics/rng';
import { type Spot, distanceOf, zoneOf } from '../game/spots';

/** Body sizes for an adult outfield player about 1.83 m tall. */
export const WALL_BODY = {
  /** Body capsule radius: a 0.4 m wide body, shoulder to shoulder at `spacing`. */
  radius: 0.2,
  /** Body capsule axis from just above the feet to the shoulders. */
  bottom: 0.22,
  top: 1.42,
  headRadius: 0.115,
  headY: 1.715,
  /** Centre-to-centre spacing along the wall (m). */
  spacing: 0.44,
  /** The near-post player's centre sits this far outside the ball–post line (m). */
  outside: 0.15,
} as const;

/** Jump timing and height ranges; each player draws within them per shot. */
export const WALL_JUMP = {
  delayMin: 0.03,
  delayMax: 0.14,
  heightMin: 0.28,
  heightMax: 0.42,
} as const;

/** Wall contact: a clothed body is soft, so it takes most of the ball's speed. */
export const WALL_SURFACE = { restitution: 0.4, friction: 0.5 };

/** Players drawn per shot (always this many draws, so the generator order is fixed). */
export const MAX_WALL = 5;

/** Number of players for a spot, from the spec's table by zone. */
export function wallSize(spot: Spot): number {
  const d = distanceOf(spot);
  const lat = Math.abs(spot.x);
  switch (zoneOf(spot)) {
    case 'central':
      return d <= 21.5 ? 5 : 4;
    case 'angled':
      return lat <= 17.5 ? 3 : 2;
    case 'long':
      return d <= 35 ? 4 : 3;
    case 'wide':
      return d <= 29 ? 2 : 1;
    default:
      // 25–30 m near the middle is between the spec's zones: as long range.
      return 4;
  }
}

/** Side of the goal the wall covers: +1 the right post (x > 0), −1 the left. */
export function wallSide(spot: Spot): 1 | -1 {
  return spot.x > 0.5 ? 1 : -1;
}

export interface WallPlayer {
  x: number;
  z: number;
  jumpDelay: number;
  jumpHeight: number;
}

/** Wall player positions for a spot (without jump values). */
export function wallLayout(spot: Spot): { x: number; z: number }[] {
  const n = wallSize(spot);
  const side = wallSide(spot);
  const post = { x: side * (GOAL.width / 2 + GOAL.postDiameter / 2), z: 0 };
  const toPost = { x: post.x - spot.x, y: 0, z: post.z - spot.z };
  const len = Math.hypot(toPost.x, toPost.z);
  const dir = { x: toPost.x / len, y: 0, z: toPost.z / len };
  const out: { x: number; z: number }[] = [];
  for (let k = 0; k < n; k++) {
    // Positive angle turns right (toward +x seen from behind the ball).
    const lateral = side * WALL_BODY.outside - side * k * WALL_BODY.spacing;
    const d = turnRight(dir, lateral / WALL_DISTANCE);
    out.push({ x: spot.x + d.x * WALL_DISTANCE, z: spot.z + d.z * WALL_DISTANCE });
  }
  return out;
}

/**
 * The part of the goal line the wall hides from the ball, as seen from the
 * ball: [min x, max x] of the shadows of the players' bodies on z = 0.
 */
export function wallShadow(spot: Spot, players: { x: number; z: number }[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of players) {
    for (const s of [-1, 1]) {
      // Edge of the body, sideways relative to the line from the ball.
      const rx = p.x - spot.x;
      const rz = p.z - spot.z;
      const l = Math.hypot(rx, rz);
      const ex = p.x + (s * WALL_BODY.radius * -rz) / l;
      const ez = p.z + (s * WALL_BODY.radius * rx) / l;
      const t = spot.z / (spot.z - ez);
      const x = spot.x + (ex - spot.x) * t;
      lo = Math.min(lo, x);
      hi = Math.max(hi, x);
    }
  }
  return [lo, hi];
}

/** Point indices of one wall player in the rig: 3 per player. */
const FEET = 0;
const SHOULDERS = 1;
const HEAD = 2;

export class Wall {
  readonly players: WallPlayer[];
  readonly rig: Rig;
  readonly side: 1 | -1;

  /** Draws the jump values from `rng` (always MAX_WALL players' worth). */
  constructor(readonly spot: Spot, rng: Rng) {
    const layout = wallLayout(spot);
    this.side = wallSide(spot);
    const draws: { d: number; h: number }[] = [];
    for (let k = 0; k < MAX_WALL; k++) draws.push({ d: rng.next(), h: rng.next() });
    this.players = layout.map((p, k) => ({
      ...p,
      jumpDelay: WALL_JUMP.delayMin + (WALL_JUMP.delayMax - WALL_JUMP.delayMin) * draws[k]!.d,
      jumpHeight: WALL_JUMP.heightMin + (WALL_JUMP.heightMax - WALL_JUMP.heightMin) * draws[k]!.h,
    }));
    const shapes: Shape[] = [];
    this.players.forEach((_, k) => {
      shapes.push({ a: k * 3 + FEET, b: k * 3 + SHOULDERS, radius: WALL_BODY.radius, part: 'wallBody' });
      shapes.push({ a: k * 3 + HEAD, b: k * 3 + HEAD, radius: WALL_BODY.headRadius, part: 'wallHead' });
    });
    this.rig = new Rig(this.players.length * 3, shapes, WALL_SURFACE);
    this.pose(0);
    this.rig.settle();
  }

  /** Height of a player's jump at time t after the strike. */
  static jumpOffset(p: WallPlayer, t: number): number {
    const tau = t - p.jumpDelay;
    if (tau <= 0) return 0;
    const v0 = Math.sqrt(2 * G * p.jumpHeight);
    return Math.max(0, v0 * tau - 0.5 * G * tau * tau);
  }

  /** Sets the rig to the pose at time t after the strike. */
  pose(t: number): void {
    this.players.forEach((p, k) => {
      const h = Wall.jumpOffset(p, t);
      this.rig.setPoint(k * 3 + FEET, p.x, WALL_BODY.bottom + h, p.z);
      this.rig.setPoint(k * 3 + SHOULDERS, p.x, WALL_BODY.top + h, p.z);
      this.rig.setPoint(k * 3 + HEAD, p.x, WALL_BODY.headY + h, p.z);
    });
  }

  step(t: number): void {
    this.rig.beginStep();
    this.pose(t);
  }
}
