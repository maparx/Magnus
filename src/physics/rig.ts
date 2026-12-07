/**
 * Moving bodies made of capsules and spheres: the wall players and the
 * goalkeeper (spec, "Collisions": wall players and goalkeeper). A rig is a
 * set of named points that the body's own code moves every physics step, and
 * a list of shapes between them. A shape is a capsule (segment a–b with a
 * radius) or, when a = b, a sphere.
 *
 * Ball contacts use the same rigid-contact impulse as the posts and the grass
 * (contact.ts), against a moving surface: restitution acts on the relative
 * approach speed and friction on the slip relative to the body, so a diving
 * hand pushes the ball and a jumping wall player lifts it. Like the frame,
 * contact is found by sweeping the ball centre along the step, so a 39 m/s
 * shot cannot skip through an arm in one 1/240 s step. The body is taken at
 * its end-of-step pose for the sweep; it moves a few centimetres per step at
 * most, against up to 16 cm for the ball.
 */
import { BALL_MASS, BALL_RADIUS } from './constants';
import { frictionImpulse } from './contact';
import type { State } from './dynamics';

export interface Shape {
  /** Point indices; a sphere has a === b. */
  a: number;
  b: number;
  radius: number;
  /** What the shape is, for the catch rule and for drawing. */
  part: string;
}

export interface SurfaceParams {
  restitution: number;
  friction: number;
}

export class Rig {
  /** Point positions now and one physics step earlier (x, y, z per point). */
  readonly pts: Float64Array;
  readonly prev: Float64Array;
  readonly shapes: readonly Shape[];
  readonly surface: SurfaceParams;

  constructor(points: number, shapes: Shape[], surface: SurfaceParams) {
    this.pts = new Float64Array(points * 3);
    this.prev = new Float64Array(points * 3);
    this.shapes = shapes;
    this.surface = surface;
  }

  setPoint(i: number, x: number, y: number, z: number): void {
    this.pts[i * 3] = x;
    this.pts[i * 3 + 1] = y;
    this.pts[i * 3 + 2] = z;
  }

  /** Call before moving the points for a new step. */
  beginStep(): void {
    this.prev.set(this.pts);
  }

  /** Makes the previous pose equal the current one (no velocity). */
  settle(): void {
    this.prev.set(this.pts);
  }

  /** Bounding box of the shapes, expanded by `margin`: [minX, minY, minZ, maxX, maxY, maxZ]. */
  bounds(margin: number, out: number[] = [0, 0, 0, 0, 0, 0]): number[] {
    let r = 0;
    for (const s of this.shapes) r = Math.max(r, s.radius);
    const p = this.pts;
    out[0] = out[1] = out[2] = Infinity;
    out[3] = out[4] = out[5] = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        out[k] = Math.min(out[k]!, p[i + k]!);
        out[k + 3] = Math.max(out[k + 3]!, p[i + k]!);
      }
    }
    for (let k = 0; k < 3; k++) {
      out[k] = out[k]! - r - margin;
      out[k + 3] = out[k + 3]! + r + margin;
    }
    return out;
  }
}

/** Result of `closestOnShape`, reused to avoid allocation. */
const cp = { x: 0, y: 0, z: 0, t: 0 };

/** Distance from point p to the shape's axis; writes the closest axis point and its fraction to `cp`. */
function axisDistance(r: Rig, s: Shape, px: number, py: number, pz: number): number {
  const p = r.pts;
  const ax = p[s.a * 3]!;
  const ay = p[s.a * 3 + 1]!;
  const az = p[s.a * 3 + 2]!;
  const dx = p[s.b * 3]! - ax;
  const dy = p[s.b * 3 + 1]! - ay;
  const dz = p[s.b * 3 + 2]! - az;
  const len2 = dx * dx + dy * dy + dz * dz;
  let t = len2 > 1e-12 ? ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / len2 : 0;
  t = Math.min(1, Math.max(0, t));
  cp.x = ax + t * dx;
  cp.y = ay + t * dy;
  cp.z = az + t * dz;
  cp.t = t;
  return Math.hypot(px - cp.x, py - cp.y, pz - cp.z);
}

/** Distance from point p to the surface of the shape (negative inside). */
export function shapeDistance(r: Rig, s: Shape, px: number, py: number, pz: number): number {
  return axisDistance(r, s, px, py, pz) - s.radius;
}

export interface RigHit {
  rig: Rig;
  shape: Shape;
  /** Fraction of the step at which the ball touched. */
  fraction: number;
  /** Relative approach speed along the normal (m/s). */
  approach: number;
  /** Ball speed relative to the body just before the contact (m/s). */
  relativeSpeed: number;
}

/**
 * Finds the first shape of any rig that the ball touches during the step from
 * `prev` to `y`. Returns null if none. Does not change the ball.
 */
export function sweepRigs(rigs: readonly Rig[], prev: State, y: State): { rig: Rig; shape: Shape; fraction: number } | null {
  const bb = sweepBounds;
  let best: { rig: Rig; shape: Shape; fraction: number } | null = null;
  const at = (f: number, i: number) => prev[i]! + (y[i]! - prev[i]!) * f;
  for (const rig of rigs) {
    rig.bounds(BALL_RADIUS, bb);
    if (Math.max(prev[0]!, y[0]!) < bb[0]! || Math.min(prev[0]!, y[0]!) > bb[3]!) continue;
    if (Math.max(prev[1]!, y[1]!) < bb[1]! || Math.min(prev[1]!, y[1]!) > bb[4]!) continue;
    if (Math.max(prev[2]!, y[2]!) < bb[2]! || Math.min(prev[2]!, y[2]!) > bb[5]!) continue;
    for (const s of rig.shapes) {
      const reach = s.radius + BALL_RADIUS;
      const d = (f: number) => axisDistance(rig, s, at(f, 0), at(f, 1), at(f, 2));
      // Distance from a point moving on a line to a segment is convex in f.
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 30; i++) {
        const m1 = lo + (hi - lo) / 3;
        const m2 = hi - (hi - lo) / 3;
        if (d(m1) < d(m2)) hi = m2;
        else lo = m1;
      }
      const fMin = (lo + hi) / 2;
      if (d(fMin) >= reach) continue;
      let f = 0;
      if (d(0) > reach) {
        let a = 0;
        let b = fMin;
        for (let i = 0; i < 30; i++) {
          const m = (a + b) / 2;
          if (d(m) > reach) a = m;
          else b = m;
        }
        f = a;
      }
      if (!best || f < best.fraction) best = { rig, shape: s, fraction: f };
    }
  }
  return best;
}
const sweepBounds = [0, 0, 0, 0, 0, 0];

/**
 * Resolves a contact found by `sweepRigs`: moves the ball back to the
 * touching position, applies the impulse against the moving surface, and
 * carries the ball on for the rest of the step. `dt` is the step length.
 * `holds`, if given, is asked with the relative speed whether the body
 * takes the ball (a catch): then the ball is left at the touching position
 * with no impulse.
 */
export function resolveRigHit(
  hit: { rig: Rig; shape: Shape; fraction: number },
  prev: State,
  y: State,
  dt: number,
  holds?: (relativeSpeed: number) => boolean,
): RigHit & { held: boolean } {
  const { rig, shape, fraction: f } = hit;
  for (let i = 0; i < 9; i++) y[i] = prev[i]! + (y[i]! - prev[i]!) * f;
  const dist = axisDistance(rig, shape, y[0]!, y[1]!, y[2]!);
  let nx = 0;
  let ny = 0;
  let nz = 1;
  if (dist > 1e-9) {
    nx = (y[0]! - cp.x) / dist;
    ny = (y[1]! - cp.y) / dist;
    nz = (y[2]! - cp.z) / dist;
  }
  const reach = shape.radius + BALL_RADIUS;
  if (dist < reach) {
    y[0] = cp.x + nx * reach;
    y[1] = cp.y + ny * reach;
    y[2] = cp.z + nz * reach;
  }
  // Surface velocity at the closest axis point, from the rig's step motion.
  const p = rig.pts;
  const q = rig.prev;
  const t = cp.t;
  const vel = (k: number) => {
    const va = (p[shape.a * 3 + k]! - q[shape.a * 3 + k]!) / dt;
    const vb = (p[shape.b * 3 + k]! - q[shape.b * 3 + k]!) / dt;
    return va + (vb - va) * t;
  };
  const sx = vel(0);
  const sy = vel(1);
  const sz = vel(2);
  const rx = y[3]! - sx;
  const ry = y[4]! - sy;
  const rz = y[5]! - sz;
  const vn = rx * nx + ry * ny + rz * nz;
  const relativeSpeed = Math.hypot(rx, ry, rz);
  const held = holds ? holds(relativeSpeed) : false;
  const apply = !held;
  if (apply && vn < 0) {
    const jn = -(1 + rig.surface.restitution) * BALL_MASS * vn;
    y[3] = y[3]! + (jn * nx) / BALL_MASS;
    y[4] = y[4]! + (jn * ny) / BALL_MASS;
    y[5] = y[5]! + (jn * nz) / BALL_MASS;
    frictionImpulse(y, nx, ny, nz, rig.surface.friction * jn, sx, sy, sz);
  }
  if (apply) {
    const rest = (1 - f) * dt;
    y[0] = y[0]! + y[3]! * rest;
    y[1] = y[1]! + y[4]! * rest;
    y[2] = y[2]! + y[5]! * rest;
  }
  return { rig, shape, fraction: f, approach: Math.max(0, -vn), relativeSpeed, held };
}

/** Shortest distance between segments p1–q1 and p2–q2 (for line-of-sight checks). */
export function segmentDistance(
  p1x: number, p1y: number, p1z: number, q1x: number, q1y: number, q1z: number,
  p2x: number, p2y: number, p2z: number, q2x: number, q2y: number, q2z: number,
): number {
  const d1x = q1x - p1x, d1y = q1y - p1y, d1z = q1z - p1z;
  const d2x = q2x - p2x, d2y = q2y - p2y, d2z = q2z - p2z;
  const rx = p1x - p2x, ry = p1y - p2y, rz = p1z - p2z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s: number;
  let t: number;
  if (a <= 1e-12 && e <= 1e-12) {
    s = t = 0;
  } else if (a <= 1e-12) {
    s = 0;
    t = Math.min(1, Math.max(0, f / e));
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-12) {
      t = 0;
      s = Math.min(1, Math.max(0, -c / a));
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.min(1, Math.max(0, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.min(1, Math.max(0, (b - c) / a));
      }
    }
  }
  const dx = p1x + d1x * s - (p2x + d2x * t);
  const dy = p1y + d1y * s - (p2y + d2y * t);
  const dz = p1z + d1z * s - (p2z + d2z * t);
  return Math.hypot(dx, dy, dz);
}
