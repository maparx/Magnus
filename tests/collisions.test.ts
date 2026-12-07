import { describe, expect, it } from 'vitest';
import { DEFAULT_BALL } from '../src/data/balls';
import { CONTACT_TESTS } from '../src/debug/contactTests';
import { BALL_RADIUS, FRAME, GOAL_LINE_BACK, NET_SHAPE } from '../src/physics/constants';
import { impact } from '../src/physics/contact';
import { STATE_SIZE } from '../src/physics/dynamics';
import { Flight } from '../src/physics/flight';
import { GRASS } from '../src/physics/ground';
import { launchFromParams } from '../src/physics/launch';
import { restNet } from '../src/physics/net';
import { REZAEI_2011, grassChecks, obliqueImpact, steelRebound } from '../src/reference/collisions';
import { constantAero } from '../src/reference/constantAero';

const DEG = Math.PI / 180;
const NO_AIR = constantAero();

const shoot = (x: number, z: number, speed: number, el: number, az: number) =>
  new Flight(DEFAULT_BALL, launchFromParams({ spot: { x, z }, speed, elevation: el * DEG, azimuth: az * DEG, sidespin: 0, backspin: 0 }));

describe('rigid contact impulse', () => {
  it('reverses the approach speed times the restitution and conserves nothing it should not', () => {
    const y = new Float64Array(STATE_SIZE);
    y[4] = -5;
    const r = impact(y, 0, 1, 0, 0.6, 0.5);
    expect(y[4]).toBeCloseTo(3, 12);
    expect(r.approach).toBeCloseTo(5, 12);
    expect(y[3]).toBe(0);
    expect(y[5]).toBe(0);
  });

  it('turns slip into spin and stops at rolling (hollow sphere: 3/5 of the speed)', () => {
    const y = new Float64Array(STATE_SIZE);
    y[4] = -5;
    y[5] = -10;
    const r = impact(y, 0, 1, 0, 0.6, 10);
    expect(r.gripped).toBe(true);
    expect(y[5]).toBeCloseTo(-6, 9);
    // Contact point at rest: vz − r·ωx = 0.
    expect(y[5]! - BALL_RADIUS * y[6]!).toBeCloseTo(0, 9);
  });

  it('ignores a ball that is already leaving the surface', () => {
    const y = new Float64Array(STATE_SIZE);
    y[4] = 2;
    expect(impact(y, 0, 1, 0, 0.6, 0.5).normalImpulse).toBe(0);
    expect(y[4]).toBe(2);
  });
});

describe('grass against the FIFA turf tests', () => {
  for (const c of grassChecks(DEFAULT_BALL)) {
    it(`${c.description}: within 10% of the tuning target and inside the published range`, () => {
      expect(Math.abs(c.simulated - c.target) / c.target).toBeLessThan(0.1);
      expect(c.simulated).toBeGreaterThanOrEqual(c.min);
      expect(c.simulated).toBeLessThanOrEqual(c.max);
    });
  }
});

describe('posts and crossbar', () => {
  it('rebound off steel matches the FIFA ball test', () => {
    const c = steelRebound();
    expect(c.simulated).toBeGreaterThanOrEqual(c.min);
    expect(c.simulated).toBeLessThanOrEqual(c.max);
  });

  it('reproduces the outbound speed of the published oblique impacts with spin within 10%', () => {
    for (const c of REZAEI_2011) {
      const r = obliqueImpact(c);
      expect(Math.abs(r.speedOut - c.speedOut) / c.speedOut).toBeLessThan(0.1);
      // Spin reverses or grows the way the measurements do.
      expect(Math.sign(r.spinOut)).toBe(Math.sign(c.spinOut));
    }
  });

  const dropOn = (x: number, y: number, z: number) =>
    new Flight(NO_AIR, { position: { x, y, z }, velocity: { x: 0, y: -6, z: 0 }, spin: { x: 0, y: 0, z: 0 } });

  it('a ball dropped on top of the bar bounces straight up', () => {
    const f = dropOn(0, FRAME.barY + 1, FRAME.z);
    while (!f.contacts.some((c) => c.kind === 'bar')) f.step();
    expect(f.state[4]!).toBeGreaterThan(4);
    expect(Math.abs(f.state[5]!)).toBeLessThan(1e-6);
  });

  it('the round bar sends a ball dropped on its front edge forward and its back edge into the goal', () => {
    const front = dropOn(0, FRAME.barY + 1, FRAME.z + 0.08);
    const back = dropOn(0, FRAME.barY + 1, FRAME.z - 0.08);
    for (const f of [front, back]) while (!f.contacts.some((c) => c.kind === 'bar')) f.step();
    expect(front.state[5]!).toBeGreaterThan(1);
    expect(back.state[5]!).toBeLessThan(-1);
  });

  it('a full-power shot cannot pass through a post (swept contact)', () => {
    // 39 m/s moves 16 cm a step, more than the post's radius.
    for (let dx = -0.15; dx <= 0.15; dx += 0.01) {
      const f = new Flight(NO_AIR, {
        position: { x: FRAME.postX + dx, y: 1, z: 5 },
        velocity: { x: 0, y: 0, z: -39 },
        spin: { x: 0, y: 0, z: 0 },
      });
      while (f.state[2]! > -1 && !f.ended) f.step();
      expect(f.contacts.some((c) => c.kind === 'post')).toBe(true);
    }
  });
});

describe('net', () => {
  it('hangs still between shots and sags a little under its own weight', () => {
    const net = restNet();
    expect(net.awake).toBe(false);
    let lowestRoof = Infinity;
    const roof = net.panels.find((p) => p.layout.name === 'roof')!;
    for (let n = roof.node0; n < roof.node0 + roof.layout.nu * roof.layout.nv; n++) lowestRoof = Math.min(lowestRoof, net.pos[n * 3 + 1]!);
    expect(lowestRoof).toBeLessThan(FRAME.barY);
    expect(lowestRoof).toBeGreaterThan(FRAME.barY - 0.5);
  });

  for (const [speed, el] of [
    [20, 10],
    [30, 8],
    [38, 7],
    [38, 9],
  ] as const) {
    it(`catches a ${speed} m/s shot: the ball bags the net, never passes it, and stays in the goal`, () => {
      const f = shoot(0, 18, speed, el, 0);
      let deepest = 0;
      while (!f.ended) {
        f.step();
        deepest = Math.min(deepest, f.state[2]!);
      }
      expect(f.endReason).toBe('goal');
      expect(f.contacts.some((c) => c.kind === 'net')).toBe(true);
      // Bags behind the back of the net, by less than a metre.
      expect(deepest).toBeLessThan(-NET_SHAPE.depthTop);
      expect(deepest).toBeGreaterThan(-NET_SHAPE.depthBottom - 1);
      // Drops into the goal rather than bouncing back out of it.
      expect(f.state[2]!).toBeLessThan(0);
    });
  }

  it('a ball cannot pass through the corner where the side and back nets meet', () => {
    const f = shoot(0, 20, 28, 10, 9.9);
    f.run();
    expect(f.endReason).toBe('goal');
    expect(Math.abs(f.state[0]!)).toBeLessThan(FRAME.postX + 0.3);
    expect(f.state[2]!).toBeGreaterThan(-NET_SHAPE.depthBottom - 1);
  });

  it('is deterministic: the same shot gives the same net', () => {
    const a = shoot(0, 18, 30, 8, 0).run();
    const b = shoot(0, 18, 30, 8, 0).run();
    expect(Array.from(a.net.pos)).toEqual(Array.from(b.net.pos));
    expect(Array.from(a.state)).toEqual(Array.from(b.state));
  });
});

describe('goal rule', () => {
  it('a ball that stops on the goal line is not a goal', () => {
    // Rolls 1.1 m from 1 m out: stops with its centre just behind the line's front edge.
    const v = Math.sqrt(2 * GRASS.rollingResistance * 9.81 * 1.1);
    const f = new Flight(DEFAULT_BALL, { position: { x: 0, y: BALL_RADIUS, z: 1 }, velocity: { x: 0, y: 0, z: -v }, spin: { x: -v / BALL_RADIUS, y: 0, z: 0 } });
    f.onGround = true;
    f.run();
    expect(f.state[2]!).toBeLessThan(0);
    expect(f.state[2]!).toBeGreaterThan(GOAL_LINE_BACK - BALL_RADIUS);
    expect(f.endReason).toBe('rest');
  });

  it('the result comes when the whole ball is over the line, then the ball runs on into the net', () => {
    const f = shoot(0, 18, 30, 8, 0).run();
    expect(f.endReason).toBe('goal');
    expect(f.samples[f.endSample - 1]!.p.z).toBeLessThanOrEqual(GOAL_LINE_BACK - BALL_RADIUS + 1e-9);
    expect(f.t).toBeGreaterThan(f.endTime);
  });

  it('analysis flights can stop at the result', () => {
    const f = new Flight(DEFAULT_BALL, launchFromParams({ spot: { x: 0, z: 18 }, speed: 30, elevation: 8 * DEG, azimuth: 0, sidespin: 0, backspin: 0 }), undefined, {
      settle: false,
    }).run();
    expect(f.t).toBe(f.endTime);
  });
});

describe('contact test shots in the debug overlay', () => {
  for (const t of CONTACT_TESTS) {
    it(`${t.label}: ${t.expect.result}, touching ${t.expect.touches.join(' and ')}`, () => {
      const f = new Flight(DEFAULT_BALL, launchFromParams(t.params)).run();
      expect(f.endReason).toBe(t.expect.result);
      for (const kind of t.expect.touches) expect(f.contacts.some((c) => c.kind === kind)).toBe(true);
    });
  }
});
