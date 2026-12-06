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

  // Speed over the final window of the swipe: players often hesitate at the
  // start, but the flick at the end is what they mean as power.
  const tEnd = last.t;
  let windowStart = 0;
  for (let i = points.length - 1; i >= 0; i--) {
    if (tEnd - points[i]!.t > SPEED_WINDOW) {
      windowStart = i;
      break;
    }
  }
  let windowLength = 0;
  for (let i = windowStart + 1; i < points.length; i++) {
    windowLength += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  }
  const windowDuration = Math.max(1 / 120, tEnd - points[windowStart]!.t);
  const duration = Math.max(1 / 120, tEnd - first.t);
  const speed = windowLength / windowDuration;

  // Signed bend relative to the chord. Right of direction (ux, uy) is (uy, −ux).
  // A path that curves right bulges out to the left, so left of the chord is positive.
  const ux = dx / chord;
  const uy = dy / chord;
  let bend = 0;
  for (const p of points) {
    const px = p.x - first.x;
    const py = p.y - first.y;
    const left = py * ux - px * uy; // > 0: left of the chord
    if (Math.abs(left) > Math.abs(bend)) bend = left;
  }
  bend /= chord;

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
