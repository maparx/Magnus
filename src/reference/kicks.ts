/**
 * Historic reference kicks (spec, "Validation and milestones").
 *
 * Each kick is fired from its published launch values. Values the sources do
 * not give (usually the launch angles and the spot's lateral position) are
 * listed as assumptions: the launch angles are solved so the ball crosses the
 * goal line at an assumed target point, then the published outcomes are
 * compared.
 */
import type { AeroTable } from '../physics/aero';
import { BALL_RADIUS, GOAL, WALL_DISTANCE } from '../physics/constants';
import { Flight } from '../physics/flight';
import { type ShotParams, goalDirection, launchFromParams, spotFromDistance, turnRight } from '../physics/launch';

const DEG = Math.PI / 180;

export type Metric = 'flightTime' | 'speedAtGoal' | 'sideways' | 'dip' | 'curlBack';

export interface Check {
  metric: Metric;
  /** Published value for numeric metrics. */
  expected?: number;
  /** Relative tolerance for numeric metrics (0.05 = 5%). */
  tolerance?: number;
  source: string;
  description: string;
}

export interface KickVariant {
  label: string;
  source: string;
  speed: number;
  /** Spin magnitude (rad/s), applied as pure sidespin. */
  spin: number;
  /** Published launch elevation; solved when absent. */
  elevationDeg?: number;
}

export interface ReferenceKick {
  id: string;
  title: string;
  /** Distance from the goal-line centre (m). */
  distance: number;
  /** Lateral position x of the spot (m). */
  lateral: number;
  /** Sidespin sense: +1 curls right, −1 curls left. */
  curl: 1 | -1;
  /** Goal-line crossing point the launch angles are solved for. */
  target: { x: number; y: number };
  assumptions: string[];
  variants: KickVariant[];
  checks: Check[];
}

export const REFERENCE_KICKS: ReferenceKick[] = [
  {
    id: 'carlos-1997',
    title: 'Roberto Carlos, Brazil v France, Lyon, June 1997',
    distance: 35,
    lateral: 4,
    curl: -1,
    target: { x: 3.2, y: 1.2 },
    assumptions: [
      'Spot 4 m right of the centre line (not published).',
      'Ball enters 0.46 m inside the right post at 1.2 m height (not published).',
      'Pure sidespin, curling left (anticlockwise seen from above, as Clanet 2015 describes).',
      'Launch azimuth solved; elevation solved where the source gives none.',
    ],
    variants: [
      { label: 'Dupeux et al. 2011', source: 'Dupeux et al. 2011 via Croxford et al. 2017', speed: 38, spin: 88, elevationDeg: 16 },
      { label: 'Croxford et al. 2017', source: 'Croxford, Best & Duggan 2017', speed: 36.7, spin: 57.8 },
    ],
    checks: [
      { metric: 'flightTime', expected: 1.16, tolerance: 0.05, source: 'Croxford et al. 2017 (measured from TV footage)', description: 'Flight time to the goal line' },
      { metric: 'curlBack', source: 'Spec', description: 'Goes wide of the wall, then hooks back inside the post' },
    ],
  },
  {
    id: 'beckham-2001',
    title: 'David Beckham, England v Greece, Manchester, October 2001',
    distance: 27,
    lateral: -2,
    curl: -1,
    target: { x: -2.9, y: 2.0 },
    assumptions: [
      'Spot 2 m left of the centre line (not published; the paper gives only the 27 m distance).',
      'Ball enters the top-left corner, 0.76 m inside the post at 2.0 m height (not published).',
      'Pure sidespin curling left (right-footed inside-foot strike); the paper assumes pure sidespin.',
      'Launch angles solved.',
    ],
    variants: [{ label: 'Goff & Carré 2009', source: 'Goff & Carré 2009', speed: 36, spin: 63 }],
    checks: [
      { metric: 'speedAtGoal', expected: 19, tolerance: 0.05, source: 'Goff & Carré 2009', description: 'Ball speed at the goal line' },
      { metric: 'sideways', expected: 3, tolerance: 0.1, source: 'Goff & Carré 2009', description: 'Sideways movement from the launch heading at the goal line' },
      { metric: 'dip', source: 'Goff & Carré 2009', description: 'Rises above bar height, then dips under the bar' },
    ],
  },
  {
    id: 'ronaldo-2018',
    title: 'Cristiano Ronaldo, Portugal v Spain, World Cup, June 2018',
    distance: 22,
    lateral: 1,
    curl: -1,
    target: { x: 2.24, y: 2.0 },
    assumptions: [
      'Spot 1 m right of the centre line (not published).',
      'Ball enters 5.9 m from the left post (as the source states) at 2.0 m height.',
      'Spin 5 rev/s, assumed by the source itself, as sidespin curling left.',
      'The published 26.8 m/s equals 22 m ÷ 0.82 s, so it may be an average speed rather than the launch speed; it is used as the launch speed here.',
      'Launch angles solved.',
    ],
    variants: [{ label: 'Shankara 2018', source: 'Shankara 2018', speed: 26.8, spin: 31.4 }],
    checks: [{ metric: 'flightTime', expected: 0.82, tolerance: 0.05, source: 'Shankara 2018', description: 'Flight time to the goal' }],
  },
];

export interface CheckResult {
  check: Check;
  actual: number | boolean;
  pass: boolean;
  /** Relative error for numeric checks. */
  error?: number;
}

export interface KickResult {
  kick: ReferenceKick;
  variant: KickVariant;
  params: ShotParams;
  flight: Flight;
  solved: boolean;
  metrics: {
    flightTime: number;
    speedAtGoal: number;
    sideways: number;
    maxHeight: number;
    crossing: { x: number; y: number };
    /** Signed distance outside the near post of the launch heading at the line. */
    headingMissOutsidePost: number;
    /** Distance by which the ball passes outside the wall's outer edge. */
    wallClearance: number;
  };
  checks: CheckResult[];
}

export function referenceShotParams(kick: ReferenceKick, variant: KickVariant, elevation: number, azimuth: number): ShotParams {
  return {
    spot: spotFromDistance(kick.distance, kick.lateral),
    speed: variant.speed,
    elevation,
    azimuth,
    sidespin: kick.curl * variant.spin,
    backspin: 0,
  };
}

/**
 * Solves the unknown launch angles with Newton iterations on the goal-line
 * crossing point (finite-difference Jacobian). Deterministic: the reference
 * kicks have no shot error and no knuckle noise.
 */
export function solveLaunch(table: AeroTable, kick: ReferenceKick, variant: KickVariant): { params: ShotParams; solved: boolean } {
  const fixedEl = variant.elevationDeg !== undefined ? variant.elevationDeg * DEG : undefined;
  let el = fixedEl ?? 12 * DEG;
  let az = -kick.curl * 10 * DEG;
  const cross = (e: number, a: number) => {
    const f = new Flight(table, launchFromParams(referenceShotParams(kick, variant, e, a)), undefined, { settle: false }).run();
    // A shot that bounces before the line counts as short: the kicks were all in the air.
    if (!f.crossing || (f.firstBounceTime !== null && f.firstBounceTime < f.crossing.t)) return null;
    return { x: f.crossing.position.x, y: f.crossing.position.y };
  };
  const h = 1e-4;
  for (let it = 0; it < 30; it++) {
    const c = cross(el, az);
    if (!c) {
      el += 2 * DEG; // fell short: raise the shot
      continue;
    }
    const ex = c.x - kick.target.x;
    const ey = c.y - kick.target.y;
    if (Math.abs(ex) < 1e-3 && (fixedEl !== undefined || Math.abs(ey) < 1e-3)) {
      return { params: referenceShotParams(kick, variant, el, az), solved: true };
    }
    const ca = cross(el, az + h);
    if (!ca) break;
    const dxda = (ca.x - c.x) / h;
    const dyda = (ca.y - c.y) / h;
    if (fixedEl !== undefined) {
      az -= ex / dxda;
      continue;
    }
    const ce = cross(el + h, az);
    if (!ce) break;
    const dxde = (ce.x - c.x) / h;
    const dyde = (ce.y - c.y) / h;
    const det = dxde * dyda - dxda * dyde;
    if (Math.abs(det) < 1e-12) break;
    const dEl = (ex * dyda - ey * dxda) / det;
    const dAz = (dxde * ey - dyde * ex) / det;
    el -= Math.max(-0.1, Math.min(0.1, dEl));
    az -= Math.max(-0.1, Math.min(0.1, dAz));
  }
  return { params: referenceShotParams(kick, variant, el, az), solved: false };
}

export function runReferenceKick(table: AeroTable, kick: ReferenceKick, variant: KickVariant): KickResult {
  const { params, solved } = solveLaunch(table, kick, variant);
  const flight = new Flight(table, launchFromParams(params), undefined, { settle: false }).run();
  const c = flight.crossing;
  const spot = params.spot;
  const heading = turnRight(goalDirection(spot), params.azimuth);

  // Sideways movement: horizontal distance at the goal line between the
  // crossing point and the launch heading line.
  let sideways = NaN;
  let headingX = NaN;
  if (c) {
    const tLine = -spot.z / heading.z; // heading line reaches z = 0
    headingX = spot.x + heading.x * tLine;
    sideways = Math.abs(c.position.x - headingX) * Math.abs(heading.z);
  }

  // Near post on the side the ball enters.
  const nearPostX = Math.sign(kick.target.x || 1) * (GOAL.width / 2);
  const headingMissOutsidePost = (headingX - nearPostX) * Math.sign(nearPostX);

  // Wall: its outer edge sits on the line from the ball to the near post,
  // 0.5 m outside it; positive clearance = ball passes outside the wall.
  let wallClearance = NaN;
  {
    const toPost = { x: nearPostX - spot.x, z: -spot.z };
    const len = Math.hypot(toPost.x, toPost.z);
    const dir = { x: toPost.x / len, z: toPost.z / len };
    // Outward normal: perpendicular to dir, pointing away from the goal centre.
    let nx = -dir.z;
    let nz = dir.x;
    if (nx * Math.sign(nearPostX) < 0) {
      nx = -nx;
      nz = -nz;
    }
    for (const s of flight.samples) {
      const dx = s.p.x - spot.x;
      const dz = s.p.z - spot.z;
      if (Math.hypot(dx, dz) >= WALL_DISTANCE) {
        wallClearance = dx * nx + dz * nz - 0.5 - BALL_RADIUS;
        break;
      }
    }
  }

  const metrics = {
    flightTime: c ? c.t : NaN,
    speedAtGoal: c ? c.speed : NaN,
    sideways,
    maxHeight: flight.maxHeight,
    crossing: c ? { x: c.position.x, y: c.position.y } : { x: NaN, y: NaN },
    headingMissOutsidePost,
    wallClearance,
  };

  const checks: CheckResult[] = kick.checks.map((check) => {
    switch (check.metric) {
      case 'dip': {
        const pass = !!c && metrics.maxHeight > GOAL.height && c.position.y < GOAL.height - BALL_RADIUS && c.velocity.y < 0;
        return { check, actual: pass, pass };
      }
      case 'curlBack': {
        const pass = !!c?.onTarget && headingMissOutsidePost > 0.5 && wallClearance > 0;
        return { check, actual: pass, pass };
      }
      default: {
        const actual = metrics[check.metric];
        const error = (actual - check.expected!) / check.expected!;
        return { check, actual, error, pass: Number.isFinite(error) && Math.abs(error) <= check.tolerance! };
      }
    }
  });

  return { kick, variant, params, flight, solved, metrics, checks };
}

export function runAllReferenceKicks(table: AeroTable): KickResult[] {
  return REFERENCE_KICKS.flatMap((kick) => kick.variants.map((variant) => runReferenceKick(table, kick, variant)));
}
