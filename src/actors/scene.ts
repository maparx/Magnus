/**
 * The wall and the goalkeeper for one shot, as the physics core sees them
 * (the `Obstacles` of a Flight). Built when the ball is placed, from the
 * spot, the settings and the shot's seed, so the player can see the wall and
 * the keeper (and a guessing keeper's tell) while aiming, and any shot can be
 * re-run from its seed.
 *
 * Every random draw comes from the shot's one generator, after the shot's
 * own draws: first the wall's jump values, then the keeper's. The draws are
 * made even when the wall or keeper is off, so the order never changes.
 */
import { DT } from '../physics/constants';
import type { State } from '../physics/dynamics';
import type { ObstacleHit, Obstacles } from '../physics/flight';
import { type Rig, resolveRigHit, sweepRigs } from '../physics/rig';
import { Rng } from '../physics/rng';
import { drawShotRandoms } from '../shot/mapping';
import type { Spot } from '../game/spots';
import { type Difficulty, KEEPER_SKILL, Keeper } from './keeper';
import { Wall, wallSide } from './wall';

export interface SceneSettings {
  wall: boolean;
  keeper: boolean;
  difficulty: Difficulty;
}

export const DEFAULT_SCENE: Readonly<SceneSettings> = Object.freeze({ wall: true, keeper: true, difficulty: 'normal' });

/** The generator for the wall and keeper: the shot's generator, past the shot's own draws. */
export function sceneRng(seed: number): Rng {
  const rng = new Rng(seed);
  drawShotRandoms(rng);
  return rng;
}

export class Scene implements Obstacles {
  readonly wall: Wall | null;
  readonly keeper: Keeper | null;
  readonly rigs: Rig[] = [];
  /** Time of the last `advance` (s after the strike); 0 before the kick. */
  t = 0;

  constructor(
    readonly spot: Spot,
    readonly settings: SceneSettings,
    readonly seed: number,
  ) {
    const rng = sceneRng(seed);
    const wall = new Wall(spot, rng);
    const keeper = new Keeper(spot, settings.wall ? wall : null, wallSide(spot), KEEPER_SKILL[settings.difficulty], rng);
    this.wall = settings.wall ? wall : null;
    this.keeper = settings.keeper ? keeper : null;
    if (this.wall) this.rigs.push(this.wall.rig);
    if (this.keeper) this.rigs.push(this.keeper.rig);
  }

  /** True once the scene has been stepped (it belongs to a shot). */
  get used(): boolean {
    return this.t > 0;
  }

  advance(t: number, ball: State): void {
    this.t = t;
    this.wall?.step(t);
    this.keeper?.step(t, ball, this.wall?.rig ?? null);
  }

  collide(prev: State, y: State, dt: number): ObstacleHit | null {
    if (this.rigs.length === 0) return null;
    const hit = sweepRigs(this.rigs, prev, y);
    if (!hit) return null;
    const keeper = this.keeper;
    const isKeeper = keeper !== null && hit.rig === keeper.rig;
    const r = resolveRigHit(hit, prev, y, dt, (relativeSpeed) => {
      if (!isKeeper || keeper.holding) return false;
      return (hit.shape.part === 'hand' || hit.shape.part === 'arm' || hit.shape.part === 'torso') && keeper.canCatch(y, relativeSpeed);
    });
    if (isKeeper) {
      keeper.touched = true;
      if (r.held) keeper.holding = true;
    }
    return {
      kind: isKeeper ? 'keeper' : 'wall',
      fraction: r.fraction,
      approach: r.approach,
      speed: r.relativeSpeed,
      caught: r.held,
      part: hit.shape.part,
    };
  }

  hold(y: State): boolean {
    const k = this.keeper;
    if (!k || !k.holding) return false;
    const m = k.handsMid();
    const v = k.handsVelocity();
    // In the gloves, a little in front of the hands.
    y[0] = m.x;
    y[1] = Math.max(0.11, m.y);
    y[2] = m.z + 0.08;
    y[3] = v.x;
    y[4] = v.y;
    y[5] = v.z;
    const damp = Math.exp(-DT * 20);
    y[6] = y[6]! * damp;
    y[7] = y[7]! * damp;
    y[8] = y[8]! * damp;
    return true;
  }
}
