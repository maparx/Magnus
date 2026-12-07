/** Shared validation helpers for tests and the reference report. */
import type { AeroTable, AnchorPoint } from '../physics/aero';
import { drawKnuckleParams } from '../physics/dynamics';
import { Flight } from '../physics/flight';
import { launchFromParams } from '../physics/launch';
import { Rng } from '../physics/rng';

export interface AnchorResult {
  anchor: AnchorPoint;
  table: number;
  error: number;
}

export function tableValue(table: AeroTable, a: AnchorPoint): number {
  if (a.coefficient === 'knuckleAmplitude') return table.knuckle(a.re).amplitude;
  return table.lookup(a.re, a.s)[a.coefficient];
}

export function anchorReport(table: AeroTable): AnchorResult[] {
  return table.file.anchors.map((anchor) => {
    const value = tableValue(table, anchor);
    return { anchor, table: value, error: (value - anchor.value) / anchor.value };
  });
}

function sd(xs: number[]): number {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

/**
 * Knuckle scatter: non-spinning kicks at 30 m/s toward a target 25 m away,
 * like the Hong & Asai 2014 kick-robot test. Returns the SD of the impact
 * point on the target plane and the median largest sideways wobble over the
 * first 15 m (compare Cohen et al. 2012, about 0.2 m).
 */
export function knuckleScatter(table: AeroTable, n: number) {
  const xs: number[] = [];
  const ys: number[] = [];
  const wobbles: number[] = [];
  for (let seed = 1; seed <= n; seed++) {
    const rng = new Rng(seed);
    const knuckle = drawKnuckleParams(rng);
    // Target plane is the goal line, 25 m straight ahead.
    const launch = launchFromParams({ spot: { x: 0, z: 25 }, speed: 30, elevation: 0.2, azimuth: 0, sidespin: 0, backspin: 0 });
    const f = new Flight(table, launch, knuckle, { settle: false }).run();
    if (!f.crossing) continue;
    xs.push(f.crossing.position.x);
    ys.push(f.crossing.position.y);
    let w = 0;
    for (const s of f.samples) if (25 - s.p.z <= 15) w = Math.max(w, Math.abs(s.p.x));
    wobbles.push(w);
  }
  wobbles.sort((a, b) => a - b);
  return { n: xs.length, sdX: sd(xs), sdY: sd(ys), medianWobble15: wobbles[Math.floor(wobbles.length / 2)] ?? NaN };
}
