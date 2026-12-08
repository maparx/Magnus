/**
 * Tutorial (spec, "Tutorial"): four guided kicks, one per technique (power,
 * curl, dip, knuckleball). Each shows the swipe it needs, then lets the
 * player try until it works. No wall and no keeper.
 *
 * A kick "works" when it scores and shows the technique. The spin checks use
 * what the player asked for (the swipe, before the game's random shot error),
 * so a good swipe is never failed by the error; speed and the result use the
 * actual flight.
 */
import { spotFromDistance } from '../physics/launch';
import type { ShotParams } from '../physics/launch';
import type { ShotStats } from './stats';
import type { Spot } from './spots';

const REV = 2 * Math.PI;

export interface TutorialAttempt {
  /** The shot as asked for by the swipe, before shot error. */
  intent: ShotParams;
  stats: ShotStats;
}

export interface TutorialVerdict {
  ok: boolean;
  /** What to change, or praise when it worked. */
  message: string;
}

export interface TutorialStep {
  id: 'power' | 'curl' | 'dip' | 'knuckle';
  title: string;
  /** What to do, in a sentence or two. */
  how: string;
  spot: Spot;
  /** The swipe to show, in inset ball space (ball radii, y up), drawn from the first point. */
  guide: { x: number; y: number }[];
  check(a: TutorialAttempt): TutorialVerdict;
}

/** A straight or bent guide path from `from`, `length` radii up, tilted and bent. */
function path(from: { x: number; y: number }, length: number, tilt = 0, bend = 0): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // Bend: bulge sideways, largest in the middle (positive bends right, so the bulge is to the left).
    const side = -bend * length * 4 * t * (1 - t);
    pts.push({ x: from.x + tilt * length * t + side, y: from.y + length * t });
  }
  return pts;
}

const sideRevs = (a: TutorialAttempt) => Math.abs(a.intent.sidespin) / REV;
const topRevs = (a: TutorialAttempt) => -a.intent.backspin / REV;
const totalRevs = (a: TutorialAttempt) => Math.hypot(a.intent.sidespin, a.intent.backspin) / REV;
const missed = (a: TutorialAttempt) => {
  const s = a.stats;
  if (s.result === 'goal') return '';
  if (s.result === 'over') return 'It went over the bar: swipe a little shorter.';
  if (s.result === 'wide') return 'It went wide: point the swipe closer to the goal.';
  if (s.result === 'woodwork' || s.frameNote) return `${s.label}. So close: try that again.`;
  return 'It did not reach the goal: swipe faster.';
};

export const POWER_KMH = 100;
export const CURL_REVS = 5;
export const CURVE_M = 1;
export const DIP_REVS = 4;
export const KNUCKLE_KMH = 90;

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'power',
    title: 'Power',
    how: `Start just below the middle of the ball and flick straight up, short and fast. Score at ${POWER_KMH} km/h or more.`,
    spot: spotFromDistance(20, 0),
    guide: path({ x: 0, y: -0.25 }, 2.0),
    check(a) {
      const m = missed(a);
      if (a.stats.speedKmh < POWER_KMH) return { ok: false, message: `${a.stats.speedKmh.toFixed(0)} km/h. Flick faster for at least ${POWER_KMH} km/h.${m ? ` ${m}` : ''}` };
      if (m) return { ok: false, message: m };
      return { ok: true, message: `${a.stats.speedKmh.toFixed(0)} km/h. That's power.` };
    },
  },
  {
    id: 'curl',
    title: 'Curl',
    how: 'Start on the left half of the ball, on the arrow that bends right, and draw the swipe bending right too, aimed a little left of the goal. The ball curls back in.',
    spot: spotFromDistance(22, -3),
    guide: path({ x: -0.6, y: -0.05 }, 3.0, -0.12, 0.18),
    check(a) {
      if (sideRevs(a) < CURL_REVS) return { ok: false, message: `Only ${sideRevs(a).toFixed(1)} rev/s of curl. Start further from the middle, or bend the swipe more.` };
      if (a.stats.curve < CURVE_M) return { ok: false, message: `It bent ${a.stats.curve.toFixed(1)} m. Aim further across so it has room to curl.` };
      const m = missed(a);
      if (m) return { ok: false, message: m };
      return { ok: true, message: `It curled ${a.stats.curve.toFixed(1)} m. Nice bend.` };
    },
  },
  {
    id: 'dip',
    title: 'Dip',
    how: 'Start above the middle of the ball and swipe straight up, a bit longer. Topspin makes the ball drop under the bar.',
    spot: spotFromDistance(24, 0),
    guide: path({ x: 0, y: 0.6 }, 3.2),
    check(a) {
      if (topRevs(a) < DIP_REVS) return { ok: false, message: `${Math.max(0, topRevs(a)).toFixed(1)} rev/s of topspin. Start higher on the ball.` };
      if (Math.abs(a.intent.sidespin) > Math.abs(a.intent.backspin)) return { ok: false, message: 'That was mostly curl. Start nearer the vertical centre line.' };
      const m = missed(a);
      if (m) return { ok: false, message: m };
      return { ok: true, message: `${topRevs(a).toFixed(1)} rev/s of topspin. It dipped in.` };
    },
  },
  {
    id: 'knuckle',
    title: 'Knuckleball',
    how: `Start inside the small circle in the middle of the ball and swipe straight and fast. With no spin the ball wobbles. Score at ${KNUCKLE_KMH} km/h or more.`,
    spot: spotFromDistance(26, 3),
    guide: path({ x: 0, y: 0 }, 2.3),
    check(a) {
      if (totalRevs(a) >= 1) return { ok: false, message: `${totalRevs(a).toFixed(1)} rev/s of spin. Start inside the circle in the middle and keep the swipe straight.` };
      if (a.stats.speedKmh < KNUCKLE_KMH) return { ok: false, message: `${a.stats.speedKmh.toFixed(0)} km/h. Swipe faster: it needs pace to knuckle.` };
      const m = missed(a);
      if (m) return { ok: false, message: m };
      return { ok: true, message: 'No spin, all wobble. A knuckleball.' };
    },
  },
];
