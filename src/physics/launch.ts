/**
 * Converts shot parameters (speed, angles, spin components) into a launch
 * state in world coordinates.
 */
import { BALL_RADIUS } from './constants';
import type { LaunchState } from './flight';
import { type Vec3, add, cross, normalize, scale, v3, UP } from './vec3';

export interface ShotParams {
  /** Ball position on the ground (y is ignored; the ball rests at y = r). */
  spot: { x: number; z: number };
  /** Launch speed (m/s). */
  speed: number;
  /** Launch angle above the horizontal (rad). */
  elevation: number;
  /**
   * Horizontal aim (rad) relative to the line from the ball to the goal
   * centre. Positive aims to the right as seen from behind the ball.
   */
  azimuth: number;
  /** Sidespin (rad/s). Positive curls the ball to the right. */
  sidespin: number;
  /** Backspin (rad/s). Negative is topspin. */
  backspin: number;
}

/** Unit vector from the spot toward the goal centre, in the horizontal plane. */
export function goalDirection(spot: { x: number; z: number }): Vec3 {
  return normalize(v3(-spot.x, 0, -spot.z));
}

/** Rotate a horizontal direction by `angle` to the right (clockwise seen from above). */
export function turnRight(dir: Vec3, angle: number): Vec3 {
  // Right of a horizontal direction d is d × up.
  const right = cross(dir, UP);
  return add(scale(dir, Math.cos(angle)), scale(right, Math.sin(angle)));
}

/**
 * Builds the launch state. The spin axes follow the launch direction d:
 * r = d × up is the ball's right, u = r × d its up. Backspin spins about +r,
 * sidespin that curls right spins about −u, so ω × v points right.
 */
export function launchFromParams(p: ShotParams): LaunchState {
  const heading = turnRight(goalDirection(p.spot), p.azimuth);
  const d = normalize(add(scale(heading, Math.cos(p.elevation)), scale(UP, Math.sin(p.elevation))));
  const r = normalize(cross(d, UP));
  const u = cross(r, d);
  const spin = add(scale(r, p.backspin), scale(u, -p.sidespin));
  return {
    position: v3(p.spot.x, BALL_RADIUS, p.spot.z),
    velocity: scale(d, p.speed),
    spin,
  };
}

/** Spot from distance to the goal-line centre and lateral position x. */
export function spotFromDistance(distance: number, x: number): { x: number; z: number } {
  const z = Math.sqrt(Math.max(0, distance * distance - x * x));
  return { x, z };
}

/**
 * Splits a launch spin into sidespin (positive curls right) and backspin
 * (negative is topspin) about the launch direction, the inverse of
 * launchFromParams.
 */
export function spinComponents(launch: LaunchState): { sidespin: number; backspin: number } {
  const d = normalize(launch.velocity);
  const r = normalize(cross(d, UP));
  const u = cross(r, d);
  const w = launch.spin;
  return {
    sidespin: -(w.x * u.x + w.y * u.y + w.z * u.z),
    backspin: w.x * r.x + w.y * r.y + w.z * r.z,
  };
}
