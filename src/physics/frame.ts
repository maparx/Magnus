/**
 * Posts and crossbar (spec, "Collisions"): round cross-section, so the
 * rebound direction depends on where the ball meets the curve, and
 * in-off-the-post goals and bounces off the bar happen naturally.
 *
 * The frame is three capsules (two posts and the bar) meeting at rounded
 * corners. A ball can move 16 cm in one 1/240 s step at top speed, more than
 * the post radius, so contact is found by sweeping the ball centre along the
 * step against each capsule rather than by testing the end positions only.
 *
 * Restitution falls with impact speed, as it does for a football on a rigid
 * plate: about 0.85 for the FIFA 2 m drop (6.3 m/s; FIFA Quality Pro balls
 * rebound 1.35–1.55 m off steel) and modelled down to 0.70 at 30 m/s.
 */
import { BALL_RADIUS, FRAME } from './constants';
import { type ImpactResult, impact, interp1 } from './contact';
import type { State } from './dynamics';

export type FramePart = 'post' | 'bar';

export interface FrameParams {
  /** Restitution against normal impact speed: speeds (m/s) and values. */
  restitutionSpeeds: number[];
  restitution: number[];
  /** Coulomb friction between ball and painted aluminium. */
  friction: number;
}

export const DEFAULT_FRAME: Readonly<FrameParams> = Object.freeze({
  restitutionSpeeds: [6.3, 30],
  restitution: [0.85, 0.7],
  friction: 0.5,
});

export const FRAME_CONTACT: FrameParams = {
  ...DEFAULT_FRAME,
  restitutionSpeeds: [...DEFAULT_FRAME.restitutionSpeeds],
  restitution: [...DEFAULT_FRAME.restitution],
};

export function frameRestitution(approach: number): number {
  return interp1(FRAME_CONTACT.restitutionSpeeds, FRAME_CONTACT.restitution, approach);
}

interface Segment {
  part: FramePart;
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
}

/** Posts run from below the grass to the bar centre line; the bar joins them. */
const SEGMENTS: Segment[] = [
  { part: 'post', ax: -FRAME.postX, ay: -1, az: FRAME.z, bx: -FRAME.postX, by: FRAME.barY, bz: FRAME.z },
  { part: 'post', ax: FRAME.postX, ay: -1, az: FRAME.z, bx: FRAME.postX, by: FRAME.barY, bz: FRAME.z },
  { part: 'bar', ax: -FRAME.postX, ay: FRAME.barY, az: FRAME.z, bx: FRAME.postX, by: FRAME.barY, bz: FRAME.z },
];

/** Ball centre to frame axis distance at contact. */
const CONTACT_DIST = BALL_RADIUS + FRAME.radius;

/** Quick reject: the frame lies within this box (expanded by the contact distance). */
const BOX = {
  xMax: FRAME.postX + CONTACT_DIST,
  yMax: FRAME.barY + CONTACT_DIST,
  zMin: FRAME.z - CONTACT_DIST,
  zMax: FRAME.z + CONTACT_DIST,
};

const closest = { x: 0, y: 0, z: 0 };

/** Distance from point p to segment s; writes the closest point to `closest`. */
function distToSegment(s: Segment, px: number, py: number, pz: number): number {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const dz = s.bz - s.az;
  const len2 = dx * dx + dy * dy + dz * dz;
  let t = ((px - s.ax) * dx + (py - s.ay) * dy + (pz - s.az) * dz) / len2;
  t = Math.min(1, Math.max(0, t));
  closest.x = s.ax + t * dx;
  closest.y = s.ay + t * dy;
  closest.z = s.az + t * dz;
  return Math.hypot(px - closest.x, py - closest.y, pz - closest.z);
}

export interface FrameHit {
  part: FramePart;
  /** Fraction of the step at which the ball touched. */
  fraction: number;
  result: ImpactResult;
}

/**
 * Checks the step from `prev` to `y` against the frame. On contact, moves the
 * ball back to the touching position, applies the impact, and carries the
 * ball on for the rest of the step with its new velocity. Returns the hit or
 * null. At most one hit per step: a second one in the same 4 ms would need
 * the ball to be wedged between post and bar.
 */
export function frameContact(prev: State, y: State, dt: number): FrameHit | null {
  // Both ends outside the frame's box on the same side: no contact possible.
  const x0 = Math.abs(prev[0]!);
  const x1 = Math.abs(y[0]!);
  if (x0 > BOX.xMax && x1 > BOX.xMax) return null;
  if (prev[1]! > BOX.yMax && y[1]! > BOX.yMax) return null;
  if (prev[2]! > BOX.zMax && y[2]! > BOX.zMax) return null;
  if (prev[2]! < BOX.zMin && y[2]! < BOX.zMin) return null;

  let best: { seg: Segment; f: number } | null = null;
  const at = (f: number, i: number) => prev[i]! + (y[i]! - prev[i]!) * f;
  for (const seg of SEGMENTS) {
    const d = (f: number) => distToSegment(seg, at(f, 0), at(f, 1), at(f, 2));
    // Distance from a point moving on a line to a segment is convex in f:
    // find its minimum, then the first touch before it.
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const m1 = lo + (hi - lo) / 3;
      const m2 = hi - (hi - lo) / 3;
      if (d(m1) < d(m2)) hi = m2;
      else lo = m1;
    }
    const fMin = (lo + hi) / 2;
    if (d(fMin) >= CONTACT_DIST) continue;
    let f: number;
    if (d(0) <= CONTACT_DIST) f = 0;
    else {
      let a = 0;
      let b = fMin;
      for (let i = 0; i < 40; i++) {
        const m = (a + b) / 2;
        if (d(m) > CONTACT_DIST) a = m;
        else b = m;
      }
      f = a;
    }
    if (!best || f < best.f) best = { seg, f };
  }
  if (!best) return null;

  // Move to the touching state (linear within the step).
  const f = best.f;
  for (let i = 0; i < 9; i++) y[i] = prev[i]! + (y[i]! - prev[i]!) * f;
  const dist = distToSegment(best.seg, y[0]!, y[1]!, y[2]!);
  let nx = (y[0]! - closest.x) / dist;
  let ny = (y[1]! - closest.y) / dist;
  let nz = (y[2]! - closest.z) / dist;
  if (!(dist > 1e-9)) {
    nx = 0;
    ny = 0;
    nz = 1;
  }
  // Keep the ball just outside the frame.
  if (dist < CONTACT_DIST) {
    y[0] = closest.x + nx * CONTACT_DIST;
    y[1] = closest.y + ny * CONTACT_DIST;
    y[2] = closest.z + nz * CONTACT_DIST;
  }
  const vn = -(y[3]! * nx + y[4]! * ny + y[5]! * nz);
  const result = impact(y, nx, ny, nz, frameRestitution(vn), FRAME_CONTACT.friction);
  const rest = (1 - f) * dt;
  y[0] = y[0]! + y[3]! * rest;
  y[1] = y[1]! + y[4]! * rest;
  y[2] = y[2]! + y[5]! * rest;
  return { part: best.seg.part, fraction: f, result };
}
