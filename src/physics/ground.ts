/**
 * Grass contact: bounce and roll (spec, "Collisions": grass).
 *
 * A bounce is a single impulse at the contact point with restitution and
 * Coulomb friction, so spin changes the bounce and the bounce changes the
 * spin. Once the rebound is too small to leave the ground the ball rolls:
 * it slides with kinetic friction until the contact point stops slipping,
 * then rolls without slipping against rolling resistance until it comes to
 * rest. Air drag keeps acting the whole time.
 *
 * The coefficients are typical published starting values; the spec tunes
 * them against measured bounces in milestone 2.
 */
import { BALL_INERTIA, BALL_MASS, BALL_RADIUS, G } from './constants';
import type { State } from './dynamics';

export const GRASS = {
  /**
   * Normal coefficient of restitution. FIFA's quality test drops a ball from
   * 2 m and accepts rebounds of 0.6–1.0 m on natural grass, e = 0.55–0.71.
   */
  restitution: 0.62,
  /** Sliding friction coefficient between ball and grass. */
  friction: 0.5,
  /** Rolling resistance as a fraction of the ball's weight (deceleration μ_r·g). */
  rollingResistance: 0.07,
  /** Below this rebound speed (m/s) the ball stops bouncing and rolls. */
  rollSpeed: 0.35,
  /** Below this speed (m/s) a rolling ball is at rest. */
  restSpeed: 0.05,
  /** Decay rate of spin about the vertical axis while on the grass (1/s). */
  verticalSpinDecay: 2.5,
} as const;

/** Tangential impulse that stops slip, per unit slip speed: 1/(1/m + r²/I). */
const NO_SLIP_MASS = 1 / (1 / BALL_MASS + (BALL_RADIUS * BALL_RADIUS) / BALL_INERTIA);

/**
 * Applies a horizontal friction impulse of at most `maxImpulse` (N·s) against
 * the contact-point slip. Contact point is at −r·ŷ from the centre, so its
 * velocity is v + ω × (−r ŷ) = (vx + r·ωz, ·, vz − r·ωx). Returns true if the
 * slip was fully removed.
 */
function frictionImpulse(y: State, maxImpulse: number): boolean {
  const r = BALL_RADIUS;
  const ux = y[3]! + r * y[8]!;
  const uz = y[5]! - r * y[6]!;
  const slip = Math.hypot(ux, uz);
  if (slip < 1e-9) return true;
  const stop = NO_SLIP_MASS * slip;
  const j = Math.min(maxImpulse, stop);
  const jx = (-j * ux) / slip;
  const jz = (-j * uz) / slip;
  // Linear: Δv = J/m.
  y[3] = y[3]! + jx / BALL_MASS;
  y[5] = y[5]! + jz / BALL_MASS;
  // Angular: Δω = (r_c × J)/I with r_c = (0, −r, 0): r_c × J = (−r·jz, 0, r·jx).
  y[6] = y[6]! + (-r * jz) / BALL_INERTIA;
  y[8] = y[8]! + (r * jx) / BALL_INERTIA;
  return j >= stop;
}

/**
 * Resolves an impact with the grass for a ball moving down at the ground.
 * Returns the rebound speed.
 */
export function bounce(y: State): number {
  const vIn = -y[4]!;
  y[1] = BALL_RADIUS;
  const vOut = GRASS.restitution * vIn;
  y[4] = vOut;
  frictionImpulse(y, GRASS.friction * BALL_MASS * (vIn + vOut));
  return vOut;
}

/**
 * One step of ground contact for a rolling or sliding ball, after the free
 * flight step. Keeps the ball on the grass, applies sliding friction or
 * rolling resistance over `dt`, and reports whether the ball is at rest.
 */
export function rollStep(y: State, dt: number): { sliding: boolean; atRest: boolean } {
  y[1] = BALL_RADIUS;
  if (y[4]! < 0) y[4] = 0;
  const noSlip = frictionImpulse(y, GRASS.friction * BALL_MASS * G * dt);
  const sliding = !noSlip;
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
