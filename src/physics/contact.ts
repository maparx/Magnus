/**
 * The rigid-contact impulse model shared by every hard contact (spec,
 * "Collisions"): grass bounces, posts and crossbar now, wall players and the
 * keeper later.
 *
 * A contact is a single impulse at the point where the ball touches the
 * surface, at −r·n̂ from the centre (n̂ points from the surface to the ball
 * centre). The normal part reverses the approach speed times the coefficient
 * of restitution. The tangential part is Coulomb friction: it opposes the slip
 * of the contact point, up to μ times the normal impulse, and stops at the
 * impulse that would make the contact point stop slipping (the ball grips
 * and leaves rolling). Because the tangential impulse acts at the contact
 * point, spin changes the bounce and the bounce changes the spin.
 */
import { BALL_INERTIA, BALL_MASS, BALL_RADIUS } from './constants';
import type { State } from './dynamics';

/**
 * Tangential impulse that stops the contact-point slip, per unit slip speed,
 * for a hollow sphere: 1/(1/m + r²/I) = 0.4·m.
 */
export const NO_SLIP_MASS = 1 / (1 / BALL_MASS + (BALL_RADIUS * BALL_RADIUS) / BALL_INERTIA);

export interface ImpactResult {
  /** Approach speed along the normal before the impact (m/s, ≥ 0). */
  approach: number;
  /** Normal impulse (N·s). */
  normalImpulse: number;
  /** Tangential impulse actually applied (N·s). */
  frictionImpulse: number;
  /** True if friction stopped the slip (the ball left rolling on the surface). */
  gripped: boolean;
}

/**
 * Applies a friction impulse of at most `maxImpulse` (N·s) against the slip of
 * the contact point at −r·n̂, for a surface with velocity (sx, sy, sz).
 * Returns the impulse applied and whether the slip was removed.
 */
export function frictionImpulse(
  y: State,
  nx: number,
  ny: number,
  nz: number,
  maxImpulse: number,
  sx = 0,
  sy = 0,
  sz = 0,
): { impulse: number; gripped: boolean } {
  const r = BALL_RADIUS;
  // Contact point offset c = −r·n̂; its velocity is v + ω × c.
  const cx = -r * nx;
  const cy = -r * ny;
  const cz = -r * nz;
  const wx = y[6]!;
  const wy = y[7]!;
  const wz = y[8]!;
  let ux = y[3]! + (wy * cz - wz * cy) - sx;
  let uy = y[4]! + (wz * cx - wx * cz) - sy;
  let uz = y[5]! + (wx * cy - wy * cx) - sz;
  // Tangential part only.
  const un = ux * nx + uy * ny + uz * nz;
  ux -= un * nx;
  uy -= un * ny;
  uz -= un * nz;
  const slip = Math.hypot(ux, uy, uz);
  if (slip < 1e-9) return { impulse: 0, gripped: true };
  const stop = NO_SLIP_MASS * slip;
  const j = Math.min(Math.max(0, maxImpulse), stop);
  const jx = (-j * ux) / slip;
  const jy = (-j * uy) / slip;
  const jz = (-j * uz) / slip;
  y[3] = y[3]! + jx / BALL_MASS;
  y[4] = y[4]! + jy / BALL_MASS;
  y[5] = y[5]! + jz / BALL_MASS;
  // Δω = (c × J)/I.
  y[6] = wx + (cy * jz - cz * jy) / BALL_INERTIA;
  y[7] = wy + (cz * jx - cx * jz) / BALL_INERTIA;
  y[8] = wz + (cx * jy - cy * jx) / BALL_INERTIA;
  return { impulse: j, gripped: j >= stop };
}

/**
 * Resolves an impact against a fixed surface with outward normal n̂ (unit).
 * Does nothing if the ball is not approaching the surface.
 */
export function impact(y: State, nx: number, ny: number, nz: number, restitution: number, friction: number): ImpactResult {
  const vn = y[3]! * nx + y[4]! * ny + y[5]! * nz;
  if (vn >= 0) return { approach: 0, normalImpulse: 0, frictionImpulse: 0, gripped: false };
  const jn = -(1 + restitution) * BALL_MASS * vn;
  y[3] = y[3]! + (jn * nx) / BALL_MASS;
  y[4] = y[4]! + (jn * ny) / BALL_MASS;
  y[5] = y[5]! + (jn * nz) / BALL_MASS;
  const f = frictionImpulse(y, nx, ny, nz, friction * jn);
  return { approach: -vn, normalImpulse: jn, frictionImpulse: f.impulse, gripped: f.gripped };
}

/** Linear interpolation of a value table at x, clamped at the ends. */
export function interp1(xs: readonly number[], ys: readonly number[], x: number): number {
  if (x <= xs[0]!) return ys[0]!;
  const n = xs.length - 1;
  if (x >= xs[n]!) return ys[n]!;
  let i = 0;
  while (x > xs[i + 1]!) i++;
  const t = (x - xs[i]!) / (xs[i + 1]! - xs[i]!);
  return ys[i]! + t * (ys[i + 1]! - ys[i]!);
}
