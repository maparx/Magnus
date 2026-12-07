import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SKILL, KEEPER, KEEPER_SKILL, type Difficulty, keeperSetX, predictCrossing } from '../src/actors/keeper';
import { Scene, type SceneSettings } from '../src/actors/scene';
import { MAX_WALL, Wall, wallLayout, wallShadow, wallSide, wallSize } from '../src/actors/wall';
import { DEFAULT_BALL } from '../src/data/balls';
import { resultText } from '../src/game/stats';
import { VS_KEEPER_SPOTS, isValidSpot, zoneOf } from '../src/game/spots';
import { BALL_RADIUS, GOAL, WALL_DISTANCE } from '../src/physics/constants';
import { STATE_SIZE } from '../src/physics/dynamics';
import { Flight } from '../src/physics/flight';
import { type ShotParams, launchFromParams, spotFromDistance } from '../src/physics/launch';
import { Rng } from '../src/physics/rng';
import { makeShot } from '../src/shot/mapping';
import { planShots, playtest, type PlannedShot } from '../src/reference/playtest';
import type { Spot } from '../src/game/spots';

const DEG = Math.PI / 180;
const REV = 2 * Math.PI;
const ON: SceneSettings = { wall: true, keeper: true, difficulty: 'normal' };

function fire(spot: Spot, p: Omit<ShotParams, 'spot'>, settings: SceneSettings = ON, seed = 7) {
  const scene = new Scene(spot, settings, seed);
  const f = new Flight(DEFAULT_BALL, launchFromParams({ spot, ...p }), undefined, { settle: false, obstacles: scene }).run();
  return { f, scene };
}

afterEach(() => {
  for (const d of ['easy', 'normal', 'hard'] as Difficulty[]) Object.assign(KEEPER_SKILL[d], DEFAULT_SKILL[d]);
});

describe('wall placement', () => {
  const spots: Spot[] = [
    spotFromDistance(20, 0),
    spotFromDistance(24, -6),
    spotFromDistance(22, 14),
    spotFromDistance(28, -22),
    spotFromDistance(36, 8),
    spotFromDistance(30, 27),
    spotFromDistance(38, -31),
  ];

  it('puts every player 9.15 m from the ball', () => {
    for (const s of spots) for (const p of wallLayout(s)) expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeCloseTo(WALL_DISTANCE, 9);
  });

  it('uses the spec table for the number of players by zone', () => {
    const range = { central: [4, 5], angled: [2, 3], long: [3, 4], wide: [1, 2] } as const;
    for (const s of spots) {
      const z = zoneOf(s)!;
      const n = wallSize(s);
      expect(n).toBeGreaterThanOrEqual(range[z][0]);
      expect(n).toBeLessThanOrEqual(range[z][1]);
      expect(wallLayout(s)).toHaveLength(n);
      expect(n).toBeLessThanOrEqual(MAX_WALL);
    }
  });

  it('covers the near post: the end player blocks the straight line from the ball to it', () => {
    for (const s of spots) {
      const side = wallSide(s);
      const [lo, hi] = wallShadow(s, wallLayout(s));
      const post = side * (GOAL.width / 2);
      expect(post).toBeGreaterThan(lo);
      expect(post).toBeLessThan(hi);
    }
  });

  it('jumps at the strike and lands again', () => {
    const w = new Wall(spotFromDistance(20, 0), new Rng(3));
    for (const p of w.players) {
      expect(Wall.jumpOffset(p, 0)).toBe(0);
      const peak = p.jumpDelay + Math.sqrt((2 * p.jumpHeight) / 9.81);
      expect(Wall.jumpOffset(p, peak)).toBeCloseTo(p.jumpHeight, 6);
      expect(Wall.jumpOffset(p, p.jumpDelay + 2 * peak)).toBe(0);
    }
  });

  it('deflects a shot driven into it, and the shot is blocked', () => {
    const spot = spotFromDistance(20, 0);
    const mid = wallLayout(spot)[2]!;
    const az = Math.atan2(-(mid.x - spot.x), spot.z - mid.z);
    const { f } = fire(spot, { speed: 25, elevation: 7 * DEG, azimuth: -az, sidespin: 0, backspin: 0 }, { ...ON, keeper: false });
    expect(f.contacts[0]?.kind).toBe('wall');
    expect(f.endReason).toBe('blocked');
    expect(resultText(f).label).toBe('Blocked');
  });
});

describe('goalkeeper position', () => {
  it('stands on the open side, the side the wall does not cover', () => {
    for (const s of VS_KEEPER_SPOTS) {
      const side = wallSide(s);
      const set = keeperSetX(s, wallLayout(s), side);
      expect(set.openSide).toBe(-side);
      expect(Math.abs(set.x)).toBeLessThan(GOAL.width / 2);
      const [lo, hi] = wallShadow(s, wallLayout(s));
      // Toward the open side from the wall's inner edge.
      const inner = side > 0 ? lo : hi;
      expect((set.x - inner) * set.openSide).toBeGreaterThan(0);
    }
  });

  it('stands on the bisector of the goal angle with no wall', () => {
    const s = spotFromDistance(24, 12);
    const set = keeperSetX(s, null, 1);
    const a = Math.atan2(-GOAL.width / 2 - s.x, s.z - KEEPER.depth);
    const b = Math.atan2(GOAL.width / 2 - s.x, s.z - KEEPER.depth);
    const k = Math.atan2(set.x - s.x, s.z - KEEPER.depth);
    expect(k - a).toBeCloseTo(b - k, 6);
  });

  it('shuffles toward the open side at the strike', () => {
    const spot = spotFromDistance(20, 0);
    const { scene } = fire(spot, { speed: 12, elevation: 40 * DEG, azimuth: 0, sidespin: 0, backspin: 0 });
    const k = scene.keeper!;
    expect((k.plan.setX - k.plan.stanceX) * k.plan.openSide).toBeCloseTo(KEEPER.shuffle, 9);
  });
});

describe('goalkeeper reading', () => {
  it('predicts a curling shot better with a full spin read than with none', () => {
    const spot = spotFromDistance(22, 0);
    const f = new Flight(DEFAULT_BALL, launchFromParams({ spot, speed: 27, elevation: 12 * DEG, azimuth: -6 * DEG, sidespin: 9 * REV, backspin: 0 }), undefined, { settle: false });
    const start = new Float64Array(f.state);
    const planeZ = KEEPER.depth + KEEPER.handsForward;
    while (!f.ended && f.state[2]! > planeZ) f.step();
    const truth = { x: f.state[0]!, y: f.state[1]! };
    const full = predictCrossing(start, 0, planeZ, 1)!;
    const none = predictCrossing(start, 0, planeZ, 0)!;
    expect(Math.abs(full.x - truth.x)).toBeLessThan(0.5);
    expect(Math.abs(none.x - truth.x)).toBeGreaterThan(Math.abs(full.x - truth.x) + 0.5);
  });

  it('reacts later when the wall hides the ball', () => {
    let screened = 0;
    for (const s of VS_KEEPER_SPOTS) {
      const { scene } = fire(s, { speed: 24, elevation: 4 * DEG, azimuth: 0, sidespin: 0, backspin: 0 });
      const k = scene.keeper!;
      if (k.seenAt !== null && k.seenAt > 0) {
        screened++;
        expect(k.reactAt!).toBeGreaterThan(k.plan.reaction);
      }
    }
    expect(screened).toBeGreaterThan(0);
  });

  it('guesses early sometimes, and leans that way while the player aims', () => {
    KEEPER_SKILL.normal.guessChance = 1;
    const spot = spotFromDistance(20, 0);
    const scene = new Scene(spot, ON, 11);
    const k = scene.keeper!;
    expect(k.plan.guess).not.toBeNull();
    const p = k.rig.pts;
    const lean = p[3 * 3]! - p[2 * 3]!; // chest x − hip x
    expect(Math.sign(lean)).toBe(k.plan.guess!.side);
  });
});

describe('goalkeeper contact', () => {
  const spot = spotFromDistance(20, 0);
  const at = (speed: number) => {
    // Aim at the keeper's hands, the ball arriving at hand height.
    const k = new Scene(spot, ON, 7).keeper!;
    const az = Math.atan2(-(k.plan.setX - spot.x), spot.z);
    for (let el = 0; el < 45; el += 0.1) {
      const f = new Flight(DEFAULT_BALL, launchFromParams({ spot, speed, elevation: el * DEG, azimuth: -az, sidespin: 0, backspin: 0 }), undefined, { settle: false }).run();
      if (f.crossing && f.crossing.position.y > KEEPER.readyHandsY) return el * DEG;
    }
    throw new Error('no elevation');
  };

  it('catches a soft shot at the body', () => {
    const k = new Scene(spot, ON, 7).keeper!;
    const az = Math.atan2(-(k.plan.setX - spot.x), spot.z);
    const { f } = fire(spot, { speed: 17, elevation: at(17), azimuth: -az, sidespin: 0, backspin: 0 });
    expect(f.endReason).toBe('caught');
    expect(f.held).toBe(true);
    expect(resultText(f)).toEqual({ label: 'Saved', note: 'caught' });
  });

  it('parries a hard shot at the body instead of catching it', () => {
    const k = new Scene(spot, ON, 7).keeper!;
    const az = Math.atan2(-(k.plan.setX - spot.x), spot.z);
    const { f } = fire(spot, { speed: 33, elevation: at(33), azimuth: -az, sidespin: 0, backspin: 0 });
    expect(f.contacts.some((c) => c.kind === 'keeper')).toBe(true);
    expect(f.endReason).not.toBe('caught');
    expect(f.held).toBe(false);
  });

  it('cannot reach a hard shot into the top corner', () => {
    const k = new Scene(spot, ON, 7).keeper!;
    const corner = -k.plan.openSide * (GOAL.width / 2 - 0.4);
    // With no wall in the way, the corner tests reach alone.
    const s2 = { ...ON, wall: false };
    let best: Flight | null = null;
    for (let az = -10; az <= 10 && !best; az += 0.25) {
      for (let el = 6; el <= 14; el += 0.25) {
        const f = new Flight(DEFAULT_BALL, launchFromParams({ spot, speed: 32, elevation: el * DEG, azimuth: az * DEG, sidespin: 0, backspin: 0 }), undefined, { settle: false }).run();
        const c = f.crossing;
        if (c && Math.abs(c.position.x - corner) < 0.1 && Math.abs(c.position.y - (GOAL.height - 0.4)) < 0.1) {
          best = fire(spot, { speed: 32, elevation: el * DEG, azimuth: az * DEG, sidespin: 0, backspin: 0 }, s2).f;
          break;
        }
      }
    }
    expect(best?.endReason).toBe('goal');
  });
});

describe('determinism', () => {
  it('a shot replays exactly from its seed, wall and keeper included', () => {
    const spot = spotFromDistance(23, -5);
    const run = () => {
      const intent = { spot, speed: 27, elevation: 11 * DEG, azimuth: 6 * DEG, sidespin: -5 * REV, backspin: 0 };
      const shot = makeShot(intent, 1234, 0.7, true);
      const f = new Flight(DEFAULT_BALL, shot.launch, shot.knuckle, { settle: false, obstacles: new Scene(spot, ON, 1234) }).run();
      return { reason: f.endReason, t: f.endTime, p: [...f.state], contacts: f.contacts.map((c) => `${c.kind}${c.t}`) };
    };
    expect(run()).toEqual(run());
  });

  it('the wall and keeper draw after the shot, so shots are unchanged', () => {
    const intent = { spot: spotFromDistance(22, 0), speed: 25, elevation: 0.2, azimuth: 0.05, sidespin: 20, backspin: -10 };
    const a = makeShot(intent, 99, 0.6, true);
    new Scene(intent.spot, ON, 99);
    const b = makeShot(intent, 99, 0.6, true);
    expect(b).toEqual(a);
  });
});

describe('simulated playtests', () => {
  it('the Vs goalkeeper spots are valid', () => {
    for (const s of VS_KEEPER_SPOTS) expect(isValidSpot(s)).toBe(true);
  });

  it('goal rates fall from Easy to Hard', { timeout: 60_000 }, () => {
    const spots = [VS_KEEPER_SPOTS[0]!, VS_KEEPER_SPOTS[3]!, VS_KEEPER_SPOTS[5]!];
    const menus = new Map<Spot, PlannedShot[]>();
    for (const s of spots) menus.set(s, planShots(s, DEFAULT_BALL, 0.35));
    const rate = (d: Difficulty) => playtest(d, spots, DEFAULT_BALL, { wall: true, keeper: true, difficulty: d }, 12, menus).rate;
    const easy = rate('easy');
    const normal = rate('normal');
    const hard = rate('hard');
    expect(easy).toBeGreaterThan(normal);
    expect(normal).toBeGreaterThan(hard);
    expect(easy - hard).toBeGreaterThan(0.25);
  });
});

describe('ball in the keeper’s hands', () => {
  it('stays with the hands after a catch', () => {
    const y = new Float64Array(STATE_SIZE);
    const scene = new Scene(spotFromDistance(20, 0), ON, 7);
    scene.keeper!.holding = true;
    expect(scene.hold(y)).toBe(true);
    const m = scene.keeper!.handsMid();
    expect(Math.hypot(y[0]! - m.x, y[2]! - m.z)).toBeLessThan(0.1);
    expect(y[1]).toBeGreaterThanOrEqual(BALL_RADIUS);
  });
});
