/**
 * Ball-flight equations of motion and the RK4 integrator.
 *
 *   F = m·g + ½ρA|v|²(−C_D·v̂ + C_L·(ω⊥×v̂)/|ω⊥×v̂| + C_S(t)·n̂)
 *   I·dω/dt = −½ρAD|v|²·C_M·ω̂
 *
 * State layout (Float64Array, length STATE_SIZE):
 *   0–2 position, 3–5 velocity, 6–8 angular velocity, 9 knuckle phase.
 * The knuckle phase advances at 2π·f(Re), so the knuckle frequency can follow
 * the ball's speed without the noise jumping.
 */
import type { AeroTable } from './aero';
import { BALL_AREA, BALL_DIAMETER, BALL_INERTIA, BALL_MASS, BALL_RADIUS, G, RHO, RE_PER_MPS } from './constants';
import type { Rng } from './rng';

export const STATE_SIZE = 10;
export type State = Float64Array;

/** Below these, the Magnus term is zero (spec "zero-spin guard"). */
export const MIN_PERP_SPIN = 0.1; // rad/s
export const MIN_SPEED = 0.1; // m/s

const Q_FACTOR = 0.5 * RHO * BALL_AREA; // ½ρA
const SPIN_TORQUE_FACTOR = (0.5 * RHO * BALL_AREA * BALL_DIAMETER) / BALL_INERTIA;

/** Per-shot knuckle parameters, drawn once from the shot's generator. */
export interface KnuckleParams {
  /** Initial direction of n̂ around the velocity (rad). */
  psi0: number;
  /** Rotation rate of n̂ around the velocity (rad/s, signed). */
  psiRate: number;
  /** Phase offsets of the two noise components. */
  phaseA: number;
  phaseB: number;
  /** Per-shot amplitude multiplier around 1. */
  gain: number;
}

export function drawKnuckleParams(rng: Rng): KnuckleParams {
  const psi0 = rng.range(0, 2 * Math.PI);
  const psiRate = rng.sign() * rng.range(0.4, 1.6);
  const phaseA = rng.range(0, 2 * Math.PI);
  const phaseB = rng.range(0, 2 * Math.PI);
  const gain = Math.min(1.5, Math.max(0.5, 1 + 0.2 * rng.normal()));
  return { psi0, psiRate, phaseA, phaseB, gain };
}

export const NO_KNUCKLE: KnuckleParams = Object.freeze({ psi0: 0, psiRate: 0, phaseA: 0, phaseB: 0, gain: 0 });

/** Golden-ratio second component keeps the noise from repeating. */
const KNUCKLE_RATIO_B = 1.618;
/** Weights chosen so the noise has unit RMS: √2·√(0.8² + 0.6²)/√2 = 1. */
const KNUCKLE_WA = 0.8 * Math.SQRT2;
const KNUCKLE_WB = 0.6 * Math.SQRT2;

export function knuckleNoise(phase: number, k: KnuckleParams): number {
  return KNUCKLE_WA * Math.sin(phase + k.phaseA) + KNUCKLE_WB * Math.sin(KNUCKLE_RATIO_B * phase + k.phaseB);
}

/** Everything the debug overlay shows about the forces at one instant. */
export interface Diagnostics {
  speed: number;
  spin: number;
  perpSpin: number;
  re: number;
  s: number;
  cd: number;
  cl: number;
  cm: number;
  cs: number;
  dragForce: number;
  liftForce: number;
  knuckleForce: number;
  clamped: boolean;
}

export interface DerivContext {
  table: AeroTable;
  knuckle: KnuckleParams;
  /** Set true by `derivative` if any lookup in the current step was clamped. */
  clamped: boolean;
}

/**
 * Writes d(state)/dt into `out`. Pure apart from setting `ctx.clamped`.
 * Also used by `diagnose` with `diag` to report the intermediate values.
 */
export function derivative(t: number, y: State, out: State, ctx: DerivContext, diag?: Diagnostics): void {
  const vx = y[3]!;
  const vy = y[4]!;
  const vz = y[5]!;
  const wx = y[6]!;
  const wy = y[7]!;
  const wz = y[8]!;

  out[0] = vx;
  out[1] = vy;
  out[2] = vz;

  const speed = Math.hypot(vx, vy, vz);
  let ax = 0;
  let ay = -G;
  let az = 0;
  let dwx = 0;
  let dwy = 0;
  let dwz = 0;
  let dphi = 0;

  // Unit velocity (zero if the ball is at rest).
  const ux = speed > 0 ? vx / speed : 0;
  const uy = speed > 0 ? vy / speed : 0;
  const uz = speed > 0 ? vz / speed : 0;

  // ω⊥ = ω − (ω·v̂)v̂
  const wDotU = wx * ux + wy * uy + wz * uz;
  const px = wx - wDotU * ux;
  const py = wy - wDotU * uy;
  const pz = wz - wDotU * uz;
  const perpSpin = Math.hypot(px, py, pz);
  const spin = Math.hypot(wx, wy, wz);

  const re = RE_PER_MPS * speed;
  const s = speed > 0 ? (BALL_RADIUS * perpSpin) / speed : 0;
  const c = ctx.table.lookup(re, s);
  if (c.clamped) ctx.clamped = true;

  const q = Q_FACTOR * speed * speed; // ½ρA|v|²
  let liftForce = 0;
  let knuckleForce = 0;
  let cs = 0;

  // Drag.
  ax -= (q * c.cd * ux) / BALL_MASS;
  ay -= (q * c.cd * uy) / BALL_MASS;
  az -= (q * c.cd * uz) / BALL_MASS;

  // Magnus lift along (ω⊥ × v̂)/|ω⊥ × v̂|, guarded near zero spin or speed.
  if (perpSpin >= MIN_PERP_SPIN && speed >= MIN_SPEED) {
    // ω⊥ ⟂ v̂, so |ω⊥ × v̂| = |ω⊥|.
    const lx = (py * uz - pz * uy) / perpSpin;
    const ly = (pz * ux - px * uz) / perpSpin;
    const lz = (px * uy - py * ux) / perpSpin;
    ax += (q * c.cl * lx) / BALL_MASS;
    ay += (q * c.cl * ly) / BALL_MASS;
    az += (q * c.cl * lz) / BALL_MASS;
    liftForce = q * c.cl;
  }

  // Knuckle force C_S(t)·n̂, with n̂ ⟂ v̂ rotating slowly around v̂.
  const k = ctx.knuckle;
  if (k.gain > 0 && speed >= MIN_SPEED) {
    const kn = ctx.table.knuckle(re);
    dphi = 2 * Math.PI * kn.frequency;
    cs = k.gain * kn.amplitude * ctx.table.knuckleFade(s) * knuckleNoise(y[9]!, k);
    if (cs !== 0) {
      // Basis around v̂: e1 = v̂ × up (horizontal), e2 = e1 × v̂.
      let e1x = -uz;
      let e1y = 0;
      let e1z = ux;
      let n1 = Math.hypot(e1x, e1z);
      if (n1 < 1e-6) {
        e1x = 1;
        e1z = 0;
        n1 = 1;
      }
      e1x /= n1;
      e1z /= n1;
      const e2x = e1y * uz - e1z * uy;
      const e2y = e1z * ux - e1x * uz;
      const e2z = e1x * uy - e1y * ux;
      const psi = k.psi0 + k.psiRate * t;
      const cp = Math.cos(psi);
      const sp = Math.sin(psi);
      const f = (q * cs) / BALL_MASS;
      ax += f * (cp * e1x + sp * e2x);
      ay += f * (cp * e1y + sp * e2y);
      az += f * (cp * e1z + sp * e2z);
      knuckleForce = Math.abs(q * cs);
    }
  }

  // Spin decay torque.
  if (spin > 1e-9) {
    const dw = SPIN_TORQUE_FACTOR * speed * speed * c.cm;
    dwx = (-dw * wx) / spin;
    dwy = (-dw * wy) / spin;
    dwz = (-dw * wz) / spin;
  }

  out[3] = ax;
  out[4] = ay;
  out[5] = az;
  out[6] = dwx;
  out[7] = dwy;
  out[8] = dwz;
  out[9] = dphi;

  if (diag) {
    diag.speed = speed;
    diag.spin = spin;
    diag.perpSpin = perpSpin;
    diag.re = re;
    diag.s = s;
    diag.cd = c.cd;
    diag.cl = c.cl;
    diag.cm = c.cm;
    diag.cs = cs;
    diag.dragForce = q * c.cd;
    diag.liftForce = liftForce;
    diag.knuckleForce = knuckleForce;
    diag.clamped = c.clamped;
  }
}

export function emptyDiagnostics(): Diagnostics {
  return {
    speed: 0,
    spin: 0,
    perpSpin: 0,
    re: 0,
    s: 0,
    cd: 0,
    cl: 0,
    cm: 0,
    cs: 0,
    dragForce: 0,
    liftForce: 0,
    knuckleForce: 0,
    clamped: false,
  };
}

export function diagnose(t: number, y: State, ctx: DerivContext, diag: Diagnostics = emptyDiagnostics()): Diagnostics {
  const scratch = new Float64Array(STATE_SIZE);
  const saved = ctx.clamped;
  derivative(t, y, scratch, ctx, diag);
  ctx.clamped = saved;
  return diag;
}

/** Classic fourth-order Runge–Kutta integrator with preallocated buffers. */
export class Rk4 {
  private k1 = new Float64Array(STATE_SIZE);
  private k2 = new Float64Array(STATE_SIZE);
  private k3 = new Float64Array(STATE_SIZE);
  private k4 = new Float64Array(STATE_SIZE);
  private tmp = new Float64Array(STATE_SIZE);

  /** Advances `y` in place from t to t + h. Returns true if any lookup was clamped. */
  step(t: number, y: State, h: number, ctx: DerivContext): boolean {
    const { k1, k2, k3, k4, tmp } = this;
    ctx.clamped = false;
    derivative(t, y, k1, ctx);
    for (let i = 0; i < STATE_SIZE; i++) tmp[i] = y[i]! + 0.5 * h * k1[i]!;
    derivative(t + 0.5 * h, tmp, k2, ctx);
    for (let i = 0; i < STATE_SIZE; i++) tmp[i] = y[i]! + 0.5 * h * k2[i]!;
    derivative(t + 0.5 * h, tmp, k3, ctx);
    for (let i = 0; i < STATE_SIZE; i++) tmp[i] = y[i]! + h * k3[i]!;
    derivative(t + h, tmp, k4, ctx);
    for (let i = 0; i < STATE_SIZE; i++) {
      y[i] = y[i]! + (h / 6) * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!);
    }
    return ctx.clamped;
  }
}
