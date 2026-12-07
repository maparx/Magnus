/**
 * Swipe analysis. A kick swipe is measured in the ball inset's screen space:
 * coordinates are relative to the inset ball's centre, in units of the inset
 * ball's radius, with y pointing up.
 */

export interface SwipePoint {
  x: number;
  y: number;
  /** Seconds. */
  t: number;
}

export interface SwipeFeatures {
  /** Start point offset from the ball centre (ball radii, y up). */
  startX: number;
  startY: number;
  /** Chord from first to last point. */
  dx: number;
  dy: number;
  /** Angle of the chord from screen vertical (rad), positive to the right. */
  angle: number;
  /** Vertical length of the swipe (ball radii). */
  verticalLength: number;
  pathLength: number;
  duration: number;
  /** Path length over duration (ball radii per second). */
  speed: number;
  /**
   * Sideways bend: largest perpendicular distance of the path from the chord,
   * divided by the chord length. Positive when the path curves to the right
   * (it bulges out to the left of the chord, like a ball curling right).
   */
  bend: number;
}

/** Shortest swipe that counts as a kick (ball radii). */
export const MIN_SWIPE_LENGTH = 0.6;
/** Only the last part of a long, slow swipe counts toward its speed (s). */
const SPEED_WINDOW = 0.25;
/** A finger within this of where it touched down has not started the swipe yet (ball radii). */
const STILL_RADIUS = 0.12;
/** Longest and shortest gap between two touch samples of a moving finger (s): 60 Hz and 240 Hz screens. */
const MAX_FIRST_SAMPLE = 1 / 60;
const MIN_SAMPLE = 1 / 240;

/**
 * Swipe speed (ball radii per second): path length over time, measured over
 * the final SPEED_WINDOW of the swipe at most, and never from before the
 * finger started moving. Players often rest the finger on the ball to choose
 * the contact point, or hesitate at the start; the flick at the end is what
 * they mean as power, so time spent holding still must not dilute it.
 */
export function swipeSpeed(points: readonly SwipePoint[]): number {
  if (points.length < 2) return 0;
  const first = points[0]!;
  const tEnd = points[points.length - 1]!.t;
  // The last sample with the finger still resting where it touched down.
  let still = 0;
  while (still < points.length - 2 && Math.hypot(points[still + 1]!.x - first.x, points[still + 1]!.y - first.y) < STILL_RADIUS) still++;
  // A resting finger may send no samples at all, so the move away from the
  // rest point is taken to have lasted one touch sample: the gap to the
  // sample after it, the screen's own rate, and 1/60 s at most.
  const moved = points[still + 1]!.t;
  const after = points[still + 2];
  const sample = after ? Math.min(MAX_FIRST_SAMPLE, Math.max(MIN_SAMPLE, after.t - moved)) : MAX_FIRST_SAMPLE;
  const started = Math.max(points[still]!.t, moved - sample);
  const from = Math.max(tEnd - SPEED_WINDOW, started);
  let length = 0;
  for (let i = still + 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (b.t <= from) continue;
    const at = i === still + 1 ? started : a.t;
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    // Only the part of a segment that lies inside the window counts.
    length += at >= from || b.t <= at ? seg : (seg * (b.t - from)) / (b.t - at);
  }
  return length / Math.max(1 / 120, tEnd - from);
}

/**
 * Signed sideways bend of a path: its largest perpendicular distance from the
 * chord, over the chord length. Positive when the path curves to the right.
 * 0 for a path too short to have a direction yet.
 */
export function swipeBend(points: readonly SwipePoint[]): number {
  if (points.length < 3) return 0;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const chord = Math.hypot(dx, dy);
  if (chord < MIN_SWIPE_LENGTH) return 0;
  // Right of direction (ux, uy) is (uy, −ux). A path that curves right
  // bulges out to the left, so left of the chord is positive.
  const ux = dx / chord;
  const uy = dy / chord;
  let bend = 0;
  for (const p of points) {
    const px = p.x - first.x;
    const py = p.y - first.y;
    const left = py * ux - px * uy; // > 0: left of the chord
    if (Math.abs(left) > Math.abs(bend)) bend = left;
  }
  return bend / chord;
}

export function analyzeSwipe(points: readonly SwipePoint[]): SwipeFeatures | null {
  if (points.length < 2) return null;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const chord = Math.hypot(dx, dy);
  if (chord < MIN_SWIPE_LENGTH || dy <= 0) return null;

  let pathLength = 0;
  for (let i = 1; i < points.length; i++) {
    pathLength += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  }

  const duration = Math.max(1 / 120, last.t - first.t);
  const speed = swipeSpeed(points);

  const bend = swipeBend(points);

  return {
    startX: first.x,
    startY: first.y,
    dx,
    dy,
    angle: Math.atan2(dx, dy),
    verticalLength: dy,
    pathLength,
    duration,
    speed,
    bend,
  };
}
