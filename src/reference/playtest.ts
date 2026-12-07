/**
 * Simulated playtests for tuning the keeper (milestone 3 exit: goal rates in
 * Vs goalkeeper near 70% on Easy, 45% on Normal and 25% on Hard).
 *
 * Real playtests on a phone decide in the end; the debug overlay keeps a
 * tally of them. This simulated shooter gives a repeatable estimate between
 * tuning changes. It plays like a capable player who knows the game:
 *
 * 1. For each spot it builds a menu of shots (speed, launch angles, side and
 *    top/back spin) that it can execute, fired without error, and keeps the
 *    ones that clear the wall and go in at least `margin` inside the frame.
 * 2. For each kick it picks one of the shots hardest for the keeper (far
 *    from the keeper's hands, quick to arrive), at random among the best
 *    `choiceTop` share, and aims away from a guessing keeper's lean when it
 *    notices the tell.
 * 3. It executes the shot with human imprecision on top of the game's own
 *    shot error.
 *
 * The shooter's skill sets the absolute rates; the noise below is a stated
 * assumption (an engaged player after some practice, scoring about four in
 * five against the wall with no keeper) and is reported with the results.
 */
import type { AeroTable } from '../physics/aero';
import { BALL_RADIUS, GOAL, WALL_DISTANCE } from '../physics/constants';
import { Flight } from '../physics/flight';
import { type ShotParams, launchFromParams } from '../physics/launch';
import { Rng } from '../physics/rng';
import { makeShot, maxSpeedForSpin, powerForSpeed } from '../shot/mapping';
import { type Spot } from '../game/spots';
import { type Difficulty, KEEPER, keeperSetX } from '../actors/keeper';
import { Scene, type SceneSettings } from '../actors/scene';
import { WALL_BODY, WALL_JUMP, wallLayout, wallSide } from '../actors/wall';

const DEG = Math.PI / 180;
const REV = 2 * Math.PI;

export interface ShooterSkill {
  /** Standard deviations of the player's own imprecision. */
  aim: number;
  elevation: number;
  /** Relative. */
  speed: number;
  /** Relative, plus an absolute part (rad/s). */
  spin: number;
  spinAbsolute: number;
  /** Shots are planned at least this far inside the frame (m). */
  margin: number;
  /** Picks at random among this top share of the planned shots. */
  choiceTop: number;
  /** Chance of noticing a guessing keeper's lean and shooting the other way. */
  readsTell: number;
}

export const TYPICAL_PLAYER: ShooterSkill = {
  aim: 0.7 * DEG,
  elevation: 0.7 * DEG,
  speed: 0.025,
  spin: 0.08,
  spinAbsolute: 0.3 * REV,
  margin: 0.35,
  choiceTop: 0.25,
  readsTell: 0.5,
};

export interface PlannedShot {
  params: ShotParams;
  /** Where it crosses the goal line, and when (no error). */
  x: number;
  y: number;
  t: number;
}

/** Shots that clear the wall and go in with a margin, fired without error. */
export function planShots(spot: Spot, ball: AeroTable, margin: number): PlannedShot[] {
  const wall = wallLayout(spot);
  // Angles from the ball covered by the wall, widened by body, ball and a margin.
  const ang = (p: { x: number; z: number }) => Math.atan2(p.x - spot.x, spot.z - p.z);
  const half = (WALL_BODY.radius + BALL_RADIUS + 0.1) / WALL_DISTANCE;
  const wallLo = Math.min(...wall.map(ang)) - half;
  const wallHi = Math.max(...wall.map(ang)) + half;
  // Top of a jumping wall, with a margin.
  const wallTop = WALL_BODY.headY + WALL_BODY.headRadius + WALL_JUMP.heightMax + BALL_RADIUS + 0.05;
  const out: PlannedShot[] = [];
  const inX = GOAL.width / 2 - BALL_RADIUS - margin;
  const inY = GOAL.height - BALL_RADIUS - margin;
  for (const speed of [23, 28, 33]) {
    for (const side of [-9, -5, 0, 5, 9]) {
      for (const back of [-3, 0, 2]) {
        const spin = Math.hypot(side, back) * REV;
        if (speed > maxSpeedForSpin(ball.file.topSpeed, spin)) continue;
        for (let el = 3; el <= 27; el += 3) {
          for (let az = -18; az <= 18; az += 2) {
            const params: ShotParams = { spot, speed, elevation: el * DEG, azimuth: az * DEG, sidespin: side * REV, backspin: back * REV };
            const f = new Flight(ball, launchFromParams(params), undefined, { settle: false });
            let cleared = false;
            let checked = false;
            while (!f.ended) {
              f.step();
              const y = f.state;
              if (!checked && Math.hypot(y[0]! - spot.x, y[2]! - spot.z) >= WALL_DISTANCE) {
                checked = true;
                const a = ang({ x: y[0]!, z: y[2]! });
                cleared = y[1]! > wallTop || a < wallLo || a > wallHi;
                if (!cleared) break;
              }
              if (f.crossing) break;
            }
            const c = f.crossing;
            if (!cleared || !c || f.contacts.some((k) => k.kind !== 'ground')) continue;
            if (Math.abs(c.position.x) > inX || c.position.y > inY) continue;
            out.push({ params, x: c.position.x, y: c.position.y, t: c.t });
          }
        }
      }
    }
  }
  return out;
}

export interface KickResult {
  goal: boolean;
  result: string;
  keeperTouched: boolean;
  wallTouched: boolean;
}

/** One kick: pick a planned shot, execute it with imprecision, and play it out. */
export function playKick(
  spot: Spot,
  ball: AeroTable,
  menu: PlannedShot[],
  settings: SceneSettings,
  seed: number,
  skill: ShooterSkill = TYPICAL_PLAYER,
): KickResult {
  const choose = new Rng(seed ^ 0x9e3779b9);
  const scene = new Scene(spot, settings, seed);
  const side = wallSide(spot);
  const set = keeperSetX(spot, settings.wall ? wallLayout(spot) : null, side);
  const kx = set.x;
  // Hardest for the keeper: hand travel from the set position over the time left after a reaction.
  const score = (s: PlannedShot) => Math.hypot(s.x - kx, s.y - KEEPER.readyHandsY) / Math.max(0.15, s.t - 0.25);
  let options = menu;
  const guess = settings.keeper ? scene.keeper?.plan.guess : null;
  if (guess && choose.next() < skill.readsTell) {
    const other = options.filter((s) => (s.x - kx) * guess.side < 0);
    if (other.length) options = other;
  }
  const ranked = [...options].sort((a, b) => score(b) - score(a));
  const top = Math.max(1, Math.floor(ranked.length * skill.choiceTop));
  const pick = ranked[Math.floor(choose.next() * top)]!;
  const p = pick.params;
  const intent: ShotParams = {
    ...p,
    azimuth: p.azimuth + choose.normal() * skill.aim,
    elevation: Math.max(0, p.elevation + choose.normal() * skill.elevation),
    speed: p.speed * (1 + choose.normal() * skill.speed),
    sidespin: p.sidespin * (1 + choose.normal() * skill.spin) + choose.normal() * skill.spinAbsolute,
    backspin: p.backspin * (1 + choose.normal() * skill.spin) + choose.normal() * skill.spinAbsolute,
  };
  const shot = makeShot(intent, seed, powerForSpeed(intent.speed, ball), true);
  const f = new Flight(ball, shot.launch, shot.knuckle, { settle: false, obstacles: scene }).run();
  return {
    goal: f.endReason === 'goal',
    result: f.endReason ?? 'none',
    keeperTouched: f.contacts.some((c) => c.kind === 'keeper'),
    wallTouched: f.contacts.some((c) => c.kind === 'wall'),
  };
}

export interface PlaytestSummary {
  label: string;
  kicks: number;
  goals: number;
  rate: number;
  /** Counts of each result. */
  results: Record<string, number>;
  keeperTouches: number;
  wallTouches: number;
}

/** Plays `perSpot` kicks at each spot and sums them up. */
export function playtest(
  label: string,
  spots: Spot[],
  ball: AeroTable,
  settings: SceneSettings,
  perSpot: number,
  menus: Map<Spot, PlannedShot[]>,
  seedBase = 1,
  skill: ShooterSkill = TYPICAL_PLAYER,
): PlaytestSummary {
  const sum: PlaytestSummary = { label, kicks: 0, goals: 0, rate: 0, results: {}, keeperTouches: 0, wallTouches: 0 };
  spots.forEach((spot, i) => {
    let menu = menus.get(spot);
    if (!menu) menus.set(spot, (menu = planShots(spot, ball, skill.margin)));
    if (menu.length === 0) return;
    for (let k = 0; k < perSpot; k++) {
      const seed = (seedBase * 1_000_003 + i * 7919 + k * 104_729) >>> 0;
      const r = playKick(spot, ball, menu, settings, seed, skill);
      sum.kicks++;
      if (r.goal) sum.goals++;
      sum.results[r.result] = (sum.results[r.result] ?? 0) + 1;
      if (r.keeperTouched) sum.keeperTouches++;
      if (r.wallTouched) sum.wallTouches++;
    }
  });
  sum.rate = sum.kicks ? sum.goals / sum.kicks : 0;
  return sum;
}

export const DIFFICULTY_TARGETS: Record<Difficulty, number> = { easy: 0.7, normal: 0.45, hard: 0.25 };
