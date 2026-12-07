/**
 * Grass contact: bounce and roll (spec, "Collisions": grass).
 *
 * A bounce is the shared rigid-contact impulse (contact.ts) with the grass
 * restitution and friction, plus a small "turf drag" impulse: grass blades and
 * the soil give way under the ball and take some of its horizontal speed
 * without changing its spin. Once the rebound is too small to leave the
 * ground the ball rolls: it slides with kinetic friction until the contact
 * point stops slipping, then rolls without slipping against rolling
 * resistance until it comes to rest. Air drag keeps acting the whole time.
 *
 * Tuned in milestone 2 against the FIFA turf tests (docs/validation.md):
 * vertical rebound from 2 m, angle ball rebound at 50 km/h and 30°, and the
 * 1 m ramp ball roll.
 */
import { BALL_MASS, BALL_RADIUS, G } from './constants';
import { frictionImpulse, impact } from './contact';
import type { State } from './dynamics';

export interface GrassParams {
  /**
   * Normal coefficient of restitution. FIFA turf requirement for a 2 m drop:
   * 0.60–0.85 m rebound (Quality Pro), e = 0.55–0.65; 0.62 gives about 0.73 m
   * (a little under e²·2 m, because of air drag).
   */
  restitution: number;
  /** Sliding friction coefficient between ball and grass. */
  friction: number;
  /**
   * Turf drag: horizontal impulse through the ball centre, as a fraction of
   * the normal impulse, capped so it never reverses the ball. Takes speed
   * without adding spin.
   */
  turfDrag: number;
  /** Rolling resistance as a fraction of the ball's weight (deceleration μ_r·g). */
  rollingResistance: number;
  /** Below this rebound speed (m/s) the ball stops bouncing and rolls. */
  rollSpeed: number;
  /** Below this speed (m/s) a rolling ball is at rest. */
  restSpeed: number;
  /** Decay rate of spin about the vertical axis while on the grass (1/s). */
  verticalSpinDecay: number;
}

export const DEFAULT_GRASS: Readonly<GrassParams> = Object.freeze({
  restitution: 0.62,
  friction: 0.5,
  turfDrag: 0.12,
  rollingResistance: 0.087,
  rollSpeed: 0.35,
  restSpeed: 0.05,
  verticalSpinDecay: 2.5,
});

/** Live values; the debug overlay can tune them on a phone. */
export const GRASS: GrassParams = { ...DEFAULT_GRASS };

/**
 * Resolves an impact with the grass for a ball moving down at the ground.
 * Returns the rebound speed.
 */
export function bounce(y: State): number {
  y[1] = BALL_RADIUS;
  const r = impact(y, 0, 1, 0, GRASS.restitution, GRASS.friction);
  // Turf drag: horizontal impulse through the centre, no spin change.
  const h = Math.hypot(y[3]!, y[5]!);
  if (h > 1e-9 && GRASS.turfDrag > 0) {
    const dv = Math.min(h, (GRASS.turfDrag * r.normalImpulse) / BALL_MASS);
    y[3] = y[3]! * (1 - dv / h);
    y[5] = y[5]! * (1 - dv / h);
  }
  return Math.max(0, y[4]!);
}

/**
 * One step of ground contact for a rolling or sliding ball, after the free
 * flight step. Keeps the ball on the grass, applies sliding friction or
 * rolling resistance over `dt`, and reports whether the ball is at rest.
 */
export function rollStep(y: State, dt: number): { sliding: boolean; atRest: boolean } {
  y[1] = BALL_RADIUS;
  if (y[4]! < 0) y[4] = 0;
  const sliding = !frictionImpulse(y, 0, 1, 0, GRASS.friction * BALL_MASS * G * dt).gripped;
  const speed = Math.hypot(y[3]!, y[5]!);
  if (!sliding && speed > 0) {
    // Rolling resistance, then keep ω matched to rolling: ωx = vz/r, ωz = −vx/r.
    const k = Math.max(0, speed - GRASS.rollingResistance * G * dt) / speed;
    y[3] = y[3]! * k;
    y[5] = y[5]! * k;
    y[6] = y[5]! / BALL_RADIUS;
    y[8] = -y[3]! / BALL_RADIUS;
  }
  y[7] = y[7]! * Math.exp(-GRASS.verticalSpinDecay * dt);
  const atRest = !sliding && Math.hypot(y[3]!, y[5]!) < GRASS.restSpeed;
  if (atRest) {
    y[3] = y[4] = y[5] = 0;
    y[6] = y[7] = y[8] = 0;
  }
  return { sliding, atRest };
}
