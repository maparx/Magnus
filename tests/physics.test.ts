import { describe, expect, it } from 'vitest';
import { DEFAULT_BALL } from '../src/data/balls';
import { BALL_AREA, BALL_MASS, BALL_RADIUS, DT, G, RHO } from '../src/physics/constants';
import { type DerivContext, NO_KNUCKLE, Rk4, STATE_SIZE, derivative, drawKnuckleParams } from '../src/physics/dynamics';
import { Flight } from '../src/physics/flight';
import { launchFromParams } from '../src/physics/launch';
import { Rng } from '../src/physics/rng';
import { constantTable } from './helpers';

const DEG = Math.PI / 180;

function flightWith(table = DEFAULT_BALL, speed = 25, elevationDeg = 15, sidespin = 0, backspin = 0, seed?: number) {
  const launch = launchFromParams({ spot: { x: 0, z: 25 }, speed, elevation: elevationDeg * DEG, azimuth: 0, sidespin, backspin });
  return new Flight(table, launch, seed === undefined ? NO_KNUCKLE : drawKnuckleParams(new Rng(seed)));
}

describe('integrator', () => {
  it('matches the vacuum parabola to 1e-9 m', () => {
    const f = flightWith(constantTable(0), 20, 30);
    for (let i = 0; i < 120; i++) f.step();
    const t = f.t;
    const vy = 20 * Math.sin(30 * DEG);
    const vz = -20 * Math.cos(30 * DEG);
    expect(f.state[1]!).toBeCloseTo(BALL_RADIUS + vy * t - 0.5 * G * t * t, 9);
    expect(f.state[2]!).toBeCloseTo(25 + vz * t, 9);
  });

  it('is fourth-order: halving the step cuts the error about 16×', () => {
    // Smooth coefficients: the piecewise-linear table would blur the order.
    const table = constantTable(0.25, 0.25, 0.01);
    const ctx: DerivContext = { table, knuckle: NO_KNUCKLE, clamped: false };
    const start = () => Float64Array.from([0, 0.11, 25, 3, 8, -30, 0, 60, 0, 0]);
    const integrate = (h: number, n: number) => {
      const y = start();
      const rk = new Rk4();
      for (let i = 0; i < n; i++) rk.step(i * h, y, h, ctx);
      return y;
    };
    const ref = integrate(DT / 16, 16 * 240);
    const coarse = integrate(DT * 2, 120);
    const fine = integrate(DT, 240);
    const err = (y: Float64Array) => Math.hypot(y[0]! - ref[0]!, y[1]! - ref[1]!, y[2]! - ref[2]!);
    expect(err(coarse) / err(fine)).toBeGreaterThan(10);
    expect(err(fine)).toBeLessThan(1e-6);
  });

  it('applies drag of exactly ½ρA|v|²·C_D against the velocity', () => {
    const ctx: DerivContext = { table: constantTable(0.2), knuckle: NO_KNUCKLE, clamped: false };
    const y = Float64Array.from([0, 1, 10, 3, 4, -30, 0, 0, 0, 0]);
    const out = new Float64Array(STATE_SIZE);
    derivative(0, y, out, ctx);
    const speed = Math.hypot(3, 4, 30);
    const a = (0.5 * RHO * BALL_AREA * speed * speed * 0.2) / BALL_MASS;
    expect(out[3]!).toBeCloseTo((-a * 3) / speed, 12);
    expect(out[4]! + G).toBeCloseTo((-a * 4) / speed, 12);
    expect(out[5]!).toBeCloseTo((a * 30) / speed, 12);
  });
});

describe('forces', () => {
  const ctx: DerivContext = { table: constantTable(0, 0.3), knuckle: NO_KNUCKLE, clamped: false };
  const accel = (v: number[], w: number[]) => {
    const y = Float64Array.from([0, 1, 10, ...v, ...w, 0]);
    const out = new Float64Array(STATE_SIZE);
    derivative(0, y, out, ctx);
    return { x: out[3]!, y: out[4]! + G, z: out[5]! };
  };

  it('sidespin about −y curls a ball moving toward the goal to the right (+x)', () => {
    expect(accel([0, 0, -25], [0, -50, 0]).x).toBeGreaterThan(0);
    expect(accel([0, 0, -25], [0, 50, 0]).x).toBeLessThan(0);
  });

  it('backspin lifts and topspin dips', () => {
    const back = launchFromParams({ spot: { x: 0, z: 25 }, speed: 25, elevation: 0, azimuth: 0, sidespin: 0, backspin: 50 });
    const a = accel([back.velocity.x, back.velocity.y, back.velocity.z], [back.spin.x, back.spin.y, back.spin.z]);
    expect(a.y).toBeGreaterThan(0);
    const top = launchFromParams({ spot: { x: 0, z: 25 }, speed: 25, elevation: 0, azimuth: 0, sidespin: 0, backspin: -50 });
    expect(accel([top.velocity.x, top.velocity.y, top.velocity.z], [top.spin.x, top.spin.y, top.spin.z]).y).toBeLessThan(0);
  });

  it('rifle spin along the velocity gives no Magnus force', () => {
    const a = accel([0, 0, -25], [0, 0, 80]);
    expect(Math.hypot(a.x, a.y, a.z)).toBeLessThan(1e-12);
  });

  it('zero-spin guard: no lift and no NaN for tiny spin or speed', () => {
    const a = accel([0, 0, -25], [0, 0.05, 0]);
    expect(Math.hypot(a.x, a.y, a.z)).toBeLessThan(1e-12);
    const b = accel([0, 0, 0], [0, 50, 0]);
    expect(Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.z)).toBe(true);
  });

  it('launch helper gives the requested speed and a spin perpendicular to the velocity', () => {
    const l = launchFromParams({ spot: { x: 5, z: 25 }, speed: 30, elevation: 20 * DEG, azimuth: 10 * DEG, sidespin: 40, backspin: 20 });
    expect(Math.hypot(l.velocity.x, l.velocity.y, l.velocity.z)).toBeCloseTo(30, 10);
    const dot = l.velocity.x * l.spin.x + l.velocity.y * l.spin.y + l.velocity.z * l.spin.z;
    expect(Math.abs(dot)).toBeLessThan(1e-9);
    expect(Math.hypot(l.spin.x, l.spin.y, l.spin.z)).toBeCloseTo(Math.hypot(40, 20), 10);
  });
});

describe('flight', () => {
  it('is deterministic for a given seed', () => {
    const a = flightWith(DEFAULT_BALL, 28, 12, 0, 0, 1234).run();
    const b = flightWith(DEFAULT_BALL, 28, 12, 0, 0, 1234).run();
    expect(Array.from(a.state)).toEqual(Array.from(b.state));
    const c = flightWith(DEFAULT_BALL, 28, 12, 0, 0, 999).run();
    expect(Array.from(c.state)).not.toEqual(Array.from(a.state));
  });

  it('loses spin to the decay torque (a few percent per second)', () => {
    const f = flightWith(DEFAULT_BALL, 25, 10, 60, 0);
    for (let i = 0; i < 240; i++) f.step();
    const w = Math.hypot(f.state[6]!, f.state[7]!, f.state[8]!);
    expect(w).toBeLessThan(60);
    expect(w).toBeGreaterThan(60 * 0.8);
  });

  it('ends at the goal line with a goal for a shot inside the frame', () => {
    const f = flightWith(DEFAULT_BALL, 25, 15).run();
    expect(f.crossing?.onTarget).toBe(true);
    expect(f.endReason).toBe('goal');
  });

  it('ends on the ground when the ball drops short', () => {
    const f = flightWith(DEFAULT_BALL, 8, 5).run();
    expect(f.endReason).toBe('ground');
    expect(f.firstContactTime).not.toBeNull();
  });

  it('counts clamped steps for a slow, high-spin ball', () => {
    const f = flightWith(DEFAULT_BALL, 6, 40, 88).run();
    expect(f.clampedSteps).toBeGreaterThan(0);
  });
});

describe('rng', () => {
  it('repeats exactly from a seed and differs across seeds', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const c = new Rng(43);
    const sa = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(sa);
    expect(Array.from({ length: 5 }, () => c.next())).not.toEqual(sa);
  });

  it('draws standard normals', () => {
    const r = new Rng(7);
    const xs = Array.from({ length: 20000 }, () => r.normal());
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length);
    expect(Math.abs(mean)).toBeLessThan(0.03);
    expect(Math.abs(sd - 1)).toBeLessThan(0.03);
  });
});
