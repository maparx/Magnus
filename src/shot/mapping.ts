/**
 * Swipe-to-shot mapping, speed–spin trade-off and shot error (spec,
 * "Controls and shot model"). All scale factors are starting values for
 * milestone 1 tuning and live in MAPPING so the debug overlay can show them.
 */
import type { AeroTable } from '../physics/aero';
import { type KnuckleParams, drawKnuckleParams } from '../physics/dynamics';
import type { LaunchState } from '../physics/flight';
import { type ShotParams, launchFromParams } from '../physics/launch';
import { Rng } from '../physics/rng';
import type { SwipeFeatures } from './swipe';

const DEG = Math.PI / 180;
const REV = 2 * Math.PI;

/**
 * Swipe-to-shot scale factors. Mutable so the debug overlay can tune them on
 * a phone; `DEFAULT_MAPPING` keeps the shipped values.
 */
export const DEFAULT_MAPPING = {
  /** Aim azimuth per radian of swipe angle from vertical. */
  aimGain: 0.5,
  aimMax: 30 * DEG,
  /** Vertical swipe length (ball radii) for 0° and for the 35° maximum. */
  lengthAtZero: 0.8,
  lengthAtMax: 5.5,
  /**
   * Shape of the length → launch-angle curve (1 = linear). Above 1 gives more
   * finger travel to the low and middle angles that most free kicks use.
   */
  launchCurve: 1.6,
  launchMax: 35 * DEG,
  /** Extra launch angle for a start point at the bottom edge of the ball. */
  belowCentreLaunch: 5 * DEG,
  /** Swipe speed (ball radii/s) for the weakest and the full-power kick. */
  swipeSpeedMin: 6,
  swipeSpeedMax: 70,
  /** Shape of the swipe speed → power curve (1 = linear). */
  powerCurve: 1.0,
  /** Ball speed of the weakest kick (m/s). */
  minBallSpeed: 8,
  /** Sidespin for a start point at the ball's edge (rad/s). */
  sideSpinAtEdge: 10 * REV,
  /**
   * Extra sidespin per unit bend (rad/s); a bend of 0.25 adds about 6 rev/s.
   * The swipe is drawn like the ball's path: a swipe curving right curls right.
   */
  bendSpin: 24 * REV,
  /** Back- or topspin for a start point at the top or bottom edge (rad/s). */
  verticalSpinAtEdge: 10 * REV,
  /** Spin limit, about 14 rev/s. */
  maxSpin: 88,
  /** Below this total spin the shot is a knuckleball (rad/s). */
  knuckleSpin: 1 * REV,
  /**
   * Start points closer to the centre than this (ball radii) give no spin: the
   * knuckleball zone, drawn on the ball inset. Wide enough to hit with a
   * fingertip on a phone, where the ball's radius is about 11 mm.
   */
  centreDeadZone: 0.2,
  /** A swipe that bends less than this (bend, as a share of its length) counts as straight. */
  bendDeadZone: 0.04,
};

/** Where a dead zone has blended back to the plain value, as a multiple of the zone's size. */
const CENTRE_BLEND = 1.5;
const BEND_BLEND = 2;

/**
 * A dead zone that changes nothing outside it: 0 up to `zone`, then a straight
 * ramp that rejoins the plain value at `blend`·zone. Spin stays continuous at
 * the zone's edge, and every start point or bend beyond the ramp maps exactly
 * as it did without the zone.
 */
function deadZone(value: number, zone: number, blend: number): number {
  const a = Math.abs(value);
  if (a >= blend * zone) return value;
  if (a <= zone) return 0;
  return (Math.sign(value) * (a - zone) * blend) / (blend - 1);
}

export type Mapping = typeof DEFAULT_MAPPING;

export const MAPPING: Mapping = { ...DEFAULT_MAPPING };

/**
 * Speed–spin trade-off: the top speed available at spin ω is
 * topSpeed·(1 − k·(ω/ωmax)²), with k set so that the Roberto Carlos launch
 * values (38 m/s at 88 rad/s, Dupeux et al. 2011) sit on the edge.
 */
export const CARLOS_EDGE = { speed: 38, spin: 88 } as const;

export function maxSpeedForSpin(topSpeed: number, spin: number): number {
  const k = 1 - CARLOS_EDGE.speed / topSpeed;
  const r = Math.min(1, Math.abs(spin) / MAPPING.maxSpin);
  return topSpeed * (1 - k * r * r);
}

/** Shot error sizes for a given power (0–1). Starting values for tuning. */
export function errorSizes(power: number) {
  const p2 = power * power;
  return {
    direction: (0.4 + 1.6 * p2) * DEG, // SD of azimuth and elevation
    speed: 0.01 + 0.02 * p2, // relative SD
    spin: 0.05 + 0.05 * p2, // relative SD
    spinAbsolute: 0.2 * REV, // absolute SD (rad/s)
  };
}

export interface ShotIntent {
  params: ShotParams;
  /** 0–1 power from swipe speed. */
  power: number;
  knuckle: boolean;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * Spin from where the swipe starts on the ball and how far its path bends:
 * start-point sidespin plus curvature sidespin, then the total capped at the
 * spin limit (spec, "Swipe mapping"). Also what the ball inset's live readout
 * shows while the finger is down.
 */
export function swipeSpin(startX: number, startY: number, bend: number, m: Mapping = MAPPING): { sidespin: number; backspin: number; spin: number; knuckle: boolean } {
  const sx = clamp(startX, -1, 1);
  const sy = clamp(startY, -1, 1);
  // The centre zone is a circle: inside it the start point gives no spin.
  const offset = Math.hypot(sx, sy);
  const k = offset > 0 ? deadZone(offset, m.centreDeadZone, CENTRE_BLEND) / offset : 0;
  // Off-centre left (sx < 0) curls right (positive sidespin).
  let sidespin = -sx * k * m.sideSpinAtEdge + deadZone(bend, m.bendDeadZone, BEND_BLEND) * m.bendSpin;
  // Below centre (sy < 0) gives backspin; above gives topspin.
  let backspin = -sy * k * m.verticalSpinAtEdge;
  const total = Math.hypot(sidespin, backspin);
  if (total > m.maxSpin) {
    sidespin *= m.maxSpin / total;
    backspin *= m.maxSpin / total;
  }
  const spin = Math.min(total, m.maxSpin);
  return { sidespin, backspin, spin, knuckle: spin < m.knuckleSpin };
}

/** Swipe features → intended shot, before random error. */
export function swipeToShot(swipe: SwipeFeatures, spot: { x: number; z: number }, table: AeroTable, m: Mapping = MAPPING): ShotIntent {
  const sy = clamp(swipe.startY, -1, 1);
  const azimuth = clamp(swipe.angle * m.aimGain, -m.aimMax, m.aimMax);
  const lengthT = clamp((swipe.verticalLength - m.lengthAtZero) / (m.lengthAtMax - m.lengthAtZero), 0, 1);
  const elevation = Math.pow(lengthT, m.launchCurve) * m.launchMax + Math.max(0, -sy) * m.belowCentreLaunch;
  const { sidespin, backspin, spin, knuckle } = swipeSpin(swipe.startX, swipe.startY, swipe.bend, m);

  const power = Math.pow(clamp((swipe.speed - m.swipeSpeedMin) / (m.swipeSpeedMax - m.swipeSpeedMin), 0, 1), m.powerCurve);
  const top = maxSpeedForSpin(table.file.topSpeed, spin);
  const speed = m.minBallSpeed + (top - m.minBallSpeed) * power;

  return { params: { spot, speed, elevation, azimuth, sidespin, backspin }, power, knuckle };
}

export interface Shot {
  seed: number;
  /** What the player asked for. */
  intent: ShotParams;
  /** After random error. */
  actual: ShotParams;
  launch: LaunchState;
  knuckle: KnuckleParams;
  withError: boolean;
  /** Power (0–1) that sized the error. */
  power: number;
}

/**
 * The shot's own draws from its generator, in their fixed order: seven
 * standard normals for the error, then the knuckle parameters. The wall and
 * keeper draw next from the same generator (actors/scene.ts).
 */
export function drawShotRandoms(rng: Rng) {
  return {
    az: rng.normal(),
    el: rng.normal(),
    speed: rng.normal(),
    side: rng.normal(),
    back: rng.normal(),
    sideAbs: rng.normal(),
    backAbs: rng.normal(),
    knuckle: drawKnuckleParams(rng),
  };
}

/**
 * Applies the seeded shot error and draws the knuckle parameters. The draw
 * order is fixed (error first, then knuckle) so a seed always reproduces the
 * same shot. With `withError` false the error draws are still made, then
 * ignored, to keep the knuckle draws identical.
 */
export function makeShot(intent: ShotParams, seed: number, power: number, withError: boolean): Shot {
  const rng = new Rng(seed);
  const e = errorSizes(power);
  const r = drawShotRandoms(rng);
  const dAz = r.az * e.direction;
  const dEl = r.el * e.direction;
  const fSpeed = 1 + r.speed * e.speed;
  const fSide = 1 + r.side * e.spin;
  const fBack = 1 + r.back * e.spin;
  const dSide = r.sideAbs * e.spinAbsolute;
  const dBack = r.backAbs * e.spinAbsolute;
  const knuckle = r.knuckle;

  const actual: ShotParams = withError
    ? {
        ...intent,
        azimuth: intent.azimuth + dAz,
        elevation: Math.max(0, intent.elevation + dEl),
        speed: intent.speed * fSpeed,
        sidespin: intent.sidespin * fSide + dSide,
        backspin: intent.backspin * fBack + dBack,
      }
    : { ...intent };
  return { seed, intent, actual, launch: launchFromParams(actual), knuckle, withError, power };
}

/** Power implied by a launch speed, for error sizing of typed shots. */
export function powerForSpeed(speed: number, table: AeroTable): number {
  return clamp((speed - MAPPING.minBallSpeed) / (table.file.topSpeed - MAPPING.minBallSpeed), 0, 1);
}
