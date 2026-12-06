/**
 * Physical constants and pitch geometry. SI units throughout (m, s, kg, rad).
 *
 * Coordinates: origin at the centre of the goal line, x along the goal line
 * (positive to the right when looking at the goal from the field), y up,
 * z out toward the field. A shot travels toward negative z.
 */

/** Air density, sea level, 15 °C, calm (kg/m³). */
export const RHO = 1.225;
/** Dynamic viscosity of air at 15 °C (Pa·s). */
export const MU = 1.79e-5;
/** Gravitational acceleration (m/s²). */
export const G = 9.81;

export const BALL_MASS = 0.43;
export const BALL_DIAMETER = 0.22;
export const BALL_RADIUS = BALL_DIAMETER / 2;
/** Cross-sectional area A = π/4·D². */
export const BALL_AREA = (Math.PI / 4) * BALL_DIAMETER * BALL_DIAMETER;
/** Moment of inertia of a thin spherical shell, I = 2/3·m·r². */
export const BALL_INERTIA = (2 / 3) * BALL_MASS * BALL_RADIUS * BALL_RADIUS;

/** Re per unit speed: Re = ρ|v|D/μ. */
export const RE_PER_MPS = (RHO * BALL_DIAMETER) / MU;

export const PHYSICS_HZ = 240;
export const DT = 1 / PHYSICS_HZ;

/** A shot ends this long after the strike at the latest (s). */
export const SHOT_TIMEOUT = 10;

export const PITCH = {
  length: 105,
  width: 68,
} as const;

export const GOAL = {
  width: 7.32,
  height: 2.44,
  postDiameter: 0.12,
  /** Depth of the goal net behind the line, used for drawing only in milestone 1. */
  depth: 2.0,
} as const;

export const PENALTY_AREA = {
  depth: 16.5,
  width: 40.32,
} as const;

export const GOAL_AREA = {
  depth: 5.5,
  width: 18.32,
} as const;

/** Distance from goal-line centre to the penalty spot. */
export const PENALTY_SPOT = 11;
/** Radius of the penalty arc, centred on the penalty spot. */
export const PENALTY_ARC_RADIUS = 9.15;
/** Required wall distance from the ball. */
export const WALL_DISTANCE = 9.15;

export function reynolds(speed: number): number {
  return RE_PER_MPS * speed;
}
