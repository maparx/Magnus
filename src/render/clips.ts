/**
 * Short keyframed animation clips layered on the procedural poses where code
 * alone looks stiff (milestone 5): the wall's gather, tuck and landing, the
 * keeper's split step and dive, and the kicker's run-up. Visual only: the
 * physics capsules and their timing never read these.
 *
 * A track is a list of keys; values between keys follow a Catmull-Rom curve,
 * held flat before the first key and after the last.
 */

/** Scalar track: [time, value] keys, sorted by time. */
export type Track = readonly (readonly [number, number])[];
/** Vector track: [time, x, y, z] keys, sorted by time. */
export type Track3 = readonly (readonly [number, number, number, number])[];

const seg = { i: 0, s: 0 };
function segment(keys: readonly (readonly number[])[], t: number): typeof seg {
  const n = keys.length;
  if (t <= keys[0]![0]!) return Object.assign(seg, { i: 0, s: 0 });
  if (t >= keys[n - 1]![0]!) return Object.assign(seg, { i: n - 2, s: 1 });
  let i = 0;
  while (i < n - 2 && t > keys[i + 1]![0]!) i++;
  const t0 = keys[i]![0]!;
  const t1 = keys[i + 1]![0]!;
  seg.i = i;
  seg.s = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
  return seg;
}

/** Catmull-Rom between p1 and p2 with neighbours p0 and p3 (non-uniform keys handled by clamping). */
function cr(p0: number, p1: number, p2: number, p3: number, s: number): number {
  const s2 = s * s;
  const s3 = s2 * s;
  return 0.5 * (2 * p1 + (-p0 + p2) * s + (2 * p0 - 5 * p1 + 4 * p2 - p3) * s2 + (-p0 + 3 * p1 - 3 * p2 + p3) * s3);
}

export function sample(track: Track, t: number): number {
  const n = track.length;
  if (n === 1 || t <= track[0]![0]) return track[0]![1];
  if (t >= track[n - 1]![0]) return track[n - 1]![1];
  const { i, s } = segment(track, t);
  const v = (k: number) => track[Math.max(0, Math.min(n - 1, k))]![1];
  return cr(v(i - 1), v(i), v(i + 1), v(i + 2), s);
}

export function sample3(track: Track3, t: number, out: { x: number; y: number; z: number }): void {
  const n = track.length;
  const { i, s } = segment(track, t);
  const k = (j: number) => track[Math.max(0, Math.min(n - 1, j))]!;
  const a = k(i - 1);
  const b = k(i);
  const c = k(i + 1);
  const d = k(i + 2);
  out.x = cr(a[1], b[1], c[1], d[1], s);
  out.y = cr(a[2], b[2], c[2], d[2], s);
  out.z = cr(a[3], b[3], c[3], d[3], s);
}

// -----------------------------------------------------------------------------
// Wall

/** Knee bend before take-off (pelvis drop, m), by time relative to take-off (s). */
export const WALL_GATHER: Track = [
  [-0.32, 0],
  [-0.06, 0.11],
  [0.06, 0],
];
/** Feet drawn up under the body in the air (m), by share of the air time. */
export const WALL_TUCK: Track = [
  [0, 0],
  [0.45, 0.15],
  [0.8, 0.08],
  [1, 0],
];
/** Landing: knees give (pelvis drop, m), by time since touch-down (s). */
export const WALL_LAND: Track = [
  [0, 0],
  [0.09, 0.12],
  [0.4, 0],
];

// -----------------------------------------------------------------------------
// Keeper

/** Split step as the kicker strikes: hop height (m), by time relative to the strike (s). */
export const KEEPER_HOP: Track = [
  [-0.34, 0],
  [-0.24, 0],
  [-0.13, 0.055],
  [-0.03, 0],
];
/** Split step: knee bend (m) before and after the hop. */
export const KEEPER_SINK: Track = [
  [-0.4, 0],
  [-0.27, 0.06],
  [-0.18, 0.01],
  [0.0, 0.07],
  [0.2, 0.03],
];
/** Dive: bend of the trailing leg (0–1), by time since the dive started (s). */
export const KEEPER_DIVE_TRAIL: Track = [
  [0, 0],
  [0.12, 0.55],
  [0.4, 0.85],
  [0.75, 0.45],
];
/** Dive: the leading leg drives straight, then relaxes (0–1). */
export const KEEPER_DIVE_LEAD: Track = [
  [0, 0],
  [0.1, 0.25],
  [0.35, 0.05],
  [0.8, 0.3],
];
