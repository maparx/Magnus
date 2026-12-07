import { describe, expect, it } from 'vitest';
import { DEFAULT_BALL } from '../src/data/balls';
import { CARLOS_EDGE, MAPPING, makeShot, maxSpeedForSpin, swipeToShot } from '../src/shot/mapping';
import { type SwipePoint, analyzeSwipe } from '../src/shot/swipe';
import { shotStats } from '../src/game/stats';
import { Flight } from '../src/physics/flight';

const spot = { x: 0, z: 22 };

/**
 * A swipe from (x0, y0) going up by `length` over `duration`. Its path curves
 * right for positive `bend`, bulging out to the left by `bend`·length.
 */
function swipe(x0: number, y0: number, length: number, duration: number, angleDeg = 0, bend = 0): SwipePoint[] {
  const pts: SwipePoint[] = [];
  const a = (angleDeg * Math.PI) / 180;
  const ux = Math.sin(a);
  const uy = Math.cos(a);
  for (let i = 0; i <= 20; i++) {
    const s = i / 20;
    const side = -bend * length * 4 * s * (1 - s); // + is right of the chord
    pts.push({ x: x0 + ux * length * s + uy * side, y: y0 + uy * length * s - ux * side, t: duration * s });
  }
  return pts;
}

describe('swipe analysis', () => {
  it('measures a straight vertical swipe', () => {
    const f = analyzeSwipe(swipe(0, 0, 4, 0.2))!;
    expect(f.angle).toBeCloseTo(0, 6);
    expect(f.verticalLength).toBeCloseTo(4, 6);
    expect(Math.abs(f.bend)).toBeLessThan(1e-9);
    expect(f.speed).toBeCloseTo(20, 1);
  });

  it('signs the bend: a path curving right (bulging left) is positive', () => {
    expect(analyzeSwipe(swipe(0, 0, 4, 0.2, 0, 0.2))!.bend).toBeCloseTo(0.2, 2);
    expect(analyzeSwipe(swipe(0, 0, 4, 0.2, 0, -0.2))!.bend).toBeCloseTo(-0.2, 2);
  });

  it('rejects taps and downward swipes', () => {
    expect(analyzeSwipe(swipe(0, 0, 0.2, 0.1))).toBeNull();
    expect(analyzeSwipe(swipe(0, 0, -3, 0.2))).toBeNull();
  });
});

describe('swipe to shot', () => {
  const shot = (pts: SwipePoint[]) => swipeToShot(analyzeSwipe(pts)!, spot, DEFAULT_BALL);

  it('off-centre left curls right, off-centre right curls left', () => {
    expect(shot(swipe(-0.6, 0, 4, 0.2)).params.sidespin).toBeGreaterThan(0);
    expect(shot(swipe(0.6, 0, 4, 0.2)).params.sidespin).toBeLessThan(0);
  });

  it('below centre gives backspin and extra launch angle; above gives topspin', () => {
    const low = shot(swipe(0, -0.8, 4, 0.2));
    const mid = shot(swipe(0, 0, 4, 0.2));
    expect(low.params.backspin).toBeGreaterThan(0);
    expect(low.params.elevation).toBeGreaterThan(mid.params.elevation);
    expect(shot(swipe(0, 0.8, 4, 0.2)).params.backspin).toBeLessThan(0);
  });

  it('a swipe curving right adds curl to the right, like drawing the ball path', () => {
    expect(shot(swipe(0, 0, 4, 0.2, 0, 0.2)).params.sidespin).toBeGreaterThan(0);
    expect(shot(swipe(0, 0, 4, 0.2, 0, -0.2)).params.sidespin).toBeLessThan(0);
  });

  it('a straight swipe from the centre is a knuckleball', () => {
    const s = shot(swipe(0.02, 0.01, 4, 0.2));
    expect(s.knuckle).toBe(true);
  });

  it('maps swipe angle to aim and vertical length to 0–35° launch', () => {
    expect(shot(swipe(0, 0, 4, 0.2, 20)).params.azimuth).toBeGreaterThan(0);
    expect(shot(swipe(0, 0, MAPPING.lengthAtZero, 0.1)).params.elevation).toBeCloseTo(0, 6);
    expect(shot(swipe(0, 0, 20, 0.5)).params.elevation).toBeCloseTo(MAPPING.launchMax, 6);
  });

  it('caps total spin at about 14 rev/s', () => {
    const s = shot(swipe(-1, -1, 4, 0.2, 0, 0.5)).params;
    expect(Math.hypot(s.sidespin, s.backspin)).toBeLessThanOrEqual(MAPPING.maxSpin + 1e-9);
  });

  it('faster swipes kick harder, up to about 140 km/h', () => {
    const slow = shot(swipe(0, 0, 4, 0.8)).params.speed;
    const fast = shot(swipe(0, 0, 8, 0.1)).params.speed;
    expect(fast).toBeGreaterThan(slow);
    expect(fast * 3.6).toBeGreaterThan(135);
    expect(fast * 3.6).toBeLessThan(145);
  });

  it('puts the Roberto Carlos launch values on the speed–spin edge', () => {
    expect(maxSpeedForSpin(DEFAULT_BALL.file.topSpeed, CARLOS_EDGE.spin)).toBeCloseTo(CARLOS_EDGE.speed, 6);
    expect(maxSpeedForSpin(DEFAULT_BALL.file.topSpeed, 0)).toBeCloseTo(DEFAULT_BALL.file.topSpeed, 6);
  });
});

describe('shot error', () => {
  const intent = { spot, speed: 30, elevation: 0.2, azimuth: 0, sidespin: 40, backspin: 0 };

  it('is reproducible from the seed', () => {
    expect(makeShot(intent, 77, 0.8, true)).toEqual(makeShot(intent, 77, 0.8, true));
  });

  it('grows with power', () => {
    const spread = (power: number) => {
      let s = 0;
      for (let seed = 1; seed <= 400; seed++) s += Math.abs(makeShot(intent, seed, power, true).actual.azimuth);
      return s / 400;
    };
    expect(spread(1)).toBeGreaterThan(spread(0.2) * 2);
  });

  it('can be switched off while keeping the same knuckle draws', () => {
    const a = makeShot(intent, 5, 1, true);
    const b = makeShot(intent, 5, 1, false);
    expect(b.actual).toEqual(intent);
    expect(b.knuckle).toEqual(a.knuckle);
  });
});

describe('shot stats', () => {
  it('reports launch speed, spin and a positive curve for a curling shot', () => {
    const s = makeShot({ spot, speed: 28, elevation: 0.2, azimuth: 0.1, sidespin: -50, backspin: 0 }, 1, 0.5, false);
    const st = shotStats(new Flight(DEFAULT_BALL, s.launch, s.knuckle).run());
    expect(st.speedKmh).toBeCloseTo(28 * 3.6, 6);
    expect(st.spinRevs).toBeCloseTo(50 / (2 * Math.PI), 6);
    expect(st.curve).toBeGreaterThan(0.5);
    expect(st.flightTime).toBeGreaterThan(0.5);
    expect(st.maxHeight).toBeGreaterThan(1);
  });
});

describe('spots', async () => {
  const { isValidSpot, zoneOf, PRESET_SPOTS } = await import('../src/game/spots');
  it('rejects spots inside the penalty area or outside 18–40 m', () => {
    expect(isValidSpot({ x: 0, z: 16 })).toBe(false);
    expect(isValidSpot({ x: 0, z: 17.9 })).toBe(false);
    expect(isValidSpot({ x: 0, z: 41 })).toBe(false);
    expect(isValidSpot({ x: 0, z: 20 })).toBe(true);
  });
  it('classifies zones', () => {
    expect(zoneOf({ x: 0, z: 20 })).toBe('central');
    expect(zoneOf({ x: 15, z: 18 })).toBe('angled');
    expect(zoneOf({ x: 5, z: 34 })).toBe('long');
    expect(zoneOf({ x: 28, z: 15 })).toBe('wide');
  });
  it('presets are all playable', () => {
    for (const p of PRESET_SPOTS) expect(isValidSpot(p.spot), p.label).toBe(true);
  });
});

describe('spin description', async () => {
  const { describeSpin } = await import('../src/game/stats');
  const { launchFromParams, spinComponents } = await import('../src/physics/launch');
  it('recovers sidespin and backspin from a launch', () => {
    const l = launchFromParams({ spot, speed: 25, elevation: 0.3, azimuth: 0.2, sidespin: -40, backspin: 15 });
    const c = spinComponents(l);
    expect(c.sidespin).toBeCloseTo(-40, 9);
    expect(c.backspin).toBeCloseTo(15, 9);
  });
  it('names the spin in plain words', () => {
    expect(describeSpin(-40, 5)).toBe('curls left');
    expect(describeSpin(40, -30)).toBe('curls right, topspin');
    expect(describeSpin(0, -40)).toBe('topspin');
    expect(describeSpin(2, 1)).toBe('knuckle');
  });
});
