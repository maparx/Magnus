/**
 * Collision checks for milestone 2 (spec: "bounce heights and spin changes
 * on grass within 10% of published measurements; restitution and friction
 * tuned"). Used by the tests and by `npm run reference`.
 *
 * Grass: the FIFA football-turf tests, run in the simulation the way the
 * test methods describe them. Their published requirement ranges are the
 * targets; the tuning aims at the middle of the FIFA Quality Pro range.
 *
 * Rigid contacts (posts and bar): the FIFA ball rebound test on a steel
 * plate, and the oblique impacts with spin of Rezaei et al. (2011), the only
 * published football bounce measurements with spin found. No published
 * measurement of spin change on grass was found, so the model's grass spin
 * change is reported without a comparison.
 */
import type { AeroTable } from '../physics/aero';
import { BALL_RADIUS } from '../physics/constants';
import { impact } from '../physics/contact';
import { STATE_SIZE } from '../physics/dynamics';
import { Flight } from '../physics/flight';
import { frameRestitution } from '../physics/frame';

const DEG = Math.PI / 180;

export interface RangeCheck {
  id: string;
  description: string;
  unit: string;
  /** Published requirement range. */
  min: number;
  max: number;
  /** Tuning target (middle of the range) and the simulated value. */
  target: number;
  simulated: number;
  source: string;
}

/** Height (m) the underside of the ball reaches after the first bounce, for a drop from `drop` m. */
export function dropRebound(table: AeroTable, drop = 2): number {
  const f = new Flight(table, { position: { x: 0, y: drop + BALL_RADIUS, z: 30 }, velocity: { x: 0, y: 0, z: 0 }, spin: { x: 0, y: 0, z: 0 } });
  while (f.bounces === 0) f.step();
  let top = 0;
  while (f.bounces === 1 && !f.ended) {
    f.step();
    top = Math.max(top, f.state[1]! - BALL_RADIUS);
  }
  return top;
}

/**
 * FIFA angle ball rebound: the ball hits the turf at 50 km/h and 30° with no
 * spin; the result is the ratio of speeds after and before the bounce.
 * Returns that ratio and the spin after the bounce (rad/s, topspin positive).
 */
export function angleRebound(table: AeroTable, speed = 50 / 3.6, angleDeg = 30): { ratio: number; spinAfter: number; angleAfterDeg: number } {
  const v = { x: 0, y: -speed * Math.sin(angleDeg * DEG), z: -speed * Math.cos(angleDeg * DEG) };
  const f = new Flight(table, { position: { x: 0, y: BALL_RADIUS + 1e-4, z: 30 }, velocity: v, spin: { x: 0, y: 0, z: 0 } });
  while (f.bounces === 0) f.step();
  const out = Math.hypot(f.state[3]!, f.state[4]!, f.state[5]!);
  // Moving toward −z, forward roll (topspin) is about −x.
  return { ratio: out / speed, spinAfter: -f.state[6]!, angleAfterDeg: Math.atan2(f.state[4]!, -f.state[5]!) / DEG };
}

/**
 * FIFA ball roll: the ball rolls down a 45° ramp on two rails 100 mm apart
 * from 1 m up and onto the turf; the result is the distance it rolls.
 */
export function ballRoll(table: AeroTable): number {
  const rEff = Math.sqrt(BALL_RADIUS ** 2 - 0.05 ** 2); // rolling radius on the rails
  const inertiaRatio = (2 / 3) * (BALL_RADIUS / rEff) ** 2;
  const v = Math.sqrt((2 * 9.81 * 1.0) / (1 + inertiaRatio));
  const f = new Flight(table, { position: { x: 0, y: BALL_RADIUS, z: 30 }, velocity: { x: 0, y: 0, z: -v }, spin: { x: -v / rEff, y: 0, z: 0 } });
  f.onGround = true;
  f.run();
  return 30 - f.state[2]!;
}

export function grassChecks(table: AeroTable): RangeCheck[] {
  const angle = angleRebound(table);
  return [
    {
      id: 'drop',
      description: 'Vertical rebound, 2 m drop (height of the underside after the bounce)',
      unit: 'm',
      min: 0.6,
      max: 0.85,
      target: 0.725,
      simulated: dropRebound(table),
      source: 'FIFA Quality Pro, natural-turf run-off and football turf (Handbook of Requirements 2015)',
    },
    {
      id: 'angle',
      description: 'Angle ball rebound, 50 km/h at 30° (speed after / before)',
      unit: '%',
      min: 45,
      max: 60,
      target: 52.5,
      simulated: angle.ratio * 100,
      source: 'FIFA Quality Pro range (Handbook of Requirements 2015); test conditions from the FIFA test manual 2024',
    },
    {
      id: 'roll',
      description: 'Ball roll from the 1 m ramp (distance)',
      unit: 'm',
      min: 4,
      max: 8,
      target: 6,
      simulated: ballRoll(table),
      source: 'FIFA Quality Pro (Handbook of Requirements 2015)',
    },
  ];
}

/** FIFA ball rebound test on a steel plate (the rigid surface posts and bar stand for). */
export function steelRebound(): RangeCheck {
  const e = frameRestitution(Math.sqrt(2 * 9.81 * 2));
  return {
    id: 'steel',
    description: 'Ball rebound from 2 m on steel (rebound height)',
    unit: 'm',
    min: 1.35,
    max: 1.55,
    target: 1.45,
    simulated: 2 * e * e,
    source: 'FIFA Quality Pro ball test 03 (Testing Manual 2018)',
  };
}

export interface ObliqueCase {
  label: string;
  speedIn: number;
  angleInDeg: number;
  /** Spin in, rad/s: positive backspin, negative topspin (the paper's sign). */
  spinIn: number;
  speedOut: number;
  angleOutDeg: number;
  spinOut: number;
}

/** Rezaei et al. (2011), Table 1 and 2: impacts on a 7 mm rubber mat on concrete, dynamic COF 0.78. */
export const REZAEI_2011: ObliqueCase[] = [
  { label: 'Topspin', speedIn: 19.05, angleInDeg: 29.6, spinIn: -59.66, speedOut: 14.94, angleOutDeg: 33.6, spinOut: -100.48 },
  { label: 'Backspin', speedIn: 18.08, angleInDeg: 22.9, spinIn: 58.4, speedOut: 9.22, angleOutDeg: 46.5, spinOut: -77.78 },
];
const REZAEI_FRICTION = 0.78;

/** Runs a published oblique impact through the rigid-contact model. */
export function obliqueImpact(c: ObliqueCase): { speedOut: number; angleOutDeg: number; spinOut: number } {
  const y = new Float64Array(STATE_SIZE);
  // Ball moving toward −z and down; backspin about +x for that direction.
  y[3] = 0;
  y[4] = -c.speedIn * Math.sin(c.angleInDeg * DEG);
  y[5] = -c.speedIn * Math.cos(c.angleInDeg * DEG);
  y[6] = c.spinIn;
  const vn = -y[4]!;
  impact(y, 0, 1, 0, frameRestitution(vn), REZAEI_FRICTION);
  return {
    speedOut: Math.hypot(y[4]!, y[5]!),
    angleOutDeg: Math.atan2(y[4]!, -y[5]!) / DEG,
    spinOut: y[6]!,
  };
}

