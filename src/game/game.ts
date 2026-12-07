/**
 * Game state: place the ball, kick it, fly it at a fixed 240 Hz
 * (accumulator, the renderer interpolates), then show the stats. The stats
 * appear as soon as the result is decided; the ball keeps moving for a moment
 * after that (into the net, or off the frame) until the flight ends.
 *
 * The wall and keeper for the next shot are built when the ball is placed,
 * from the next shot's seed, so the player sees them (and a guessing keeper's
 * lean) while aiming.
 */
import { DEFAULT_SCENE, Scene, type SceneSettings } from '../actors/scene';
import type { AeroTable } from '../physics/aero';
import { DT } from '../physics/constants';
import { NO_KNUCKLE } from '../physics/dynamics';
import { Flight } from '../physics/flight';
import type { ShotParams } from '../physics/launch';
import { newSeed } from '../physics/rng';
import { type Shot, type ShotIntent, makeShot } from '../shot/mapping';
import type { SwipeFeatures } from '../shot/swipe';
import { type ShotStats, shotStats } from './stats';
import { PRESET_SPOTS, type Spot } from './spots';

export type Phase = 'aiming' | 'flying' | 'done';

export interface KickOptions {
  seed?: number;
  withError?: boolean;
  /** Power used to size the shot error (0–1). */
  power: number;
  /** Turn the knuckle force off (reference kicks are deterministic). */
  noKnuckle?: boolean;
  /** No wall or keeper for this kick (debug test shots). */
  bare?: boolean;
}

const SETTINGS_KEY = 'magnus.settings';

function loadSettings(): SceneSettings {
  const s: SceneSettings = { ...DEFAULT_SCENE };
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(SETTINGS_KEY) ?? '{}') as Partial<SceneSettings>;
    if (typeof saved.wall === 'boolean') s.wall = saved.wall;
    if (typeof saved.keeper === 'boolean') s.keeper = saved.keeper;
    if (saved.difficulty === 'easy' || saved.difficulty === 'normal' || saved.difficulty === 'hard') s.difficulty = saved.difficulty;
  } catch {
    // Ignore unreadable settings.
  }
  return s;
}

type Listener = () => void;

/** Longest frame the accumulator will catch up on, so a stalled tab does not spiral. */
const MAX_FRAME = 0.25;

export class Game {
  ball: AeroTable;
  spot: Spot = PRESET_SPOTS[0]!.spot;
  phase: Phase = 'aiming';
  flight: Flight | null = null;
  shot: Shot | null = null;
  stats: ShotStats | null = null;
  /** Shot error on by default; the debug overlay can turn it off. */
  shotError = true;
  /** Time scale for slow motion (1 = real time). */
  timeScale = 1;
  /** The last kick swipe and what it mapped to, for tuning in the debug overlay. */
  lastSwipe: { features: SwipeFeatures; intent: ShotIntent } | null = null;
  /** Wall and keeper toggles and keeper difficulty (saved on the phone). */
  readonly settings: SceneSettings = loadSettings();
  /** Wall and keeper for the next (or current) shot; null for a bare test shot. */
  scene: Scene | null = null;
  /** Seed of the next shot, drawn when the ball is placed. */
  private nextSeed = newSeed();

  private acc = 0;
  private listeners = new Map<string, Set<Listener>>();

  constructor(ball: AeroTable) {
    this.ball = ball;
    this.scene = new Scene(this.spot, this.settings, this.nextSeed);
  }

  /** Changes the wall, keeper or difficulty settings, saves them, and resets the spot. */
  setSettings(change: Partial<SceneSettings>): void {
    Object.assign(this.settings, change);
    try {
      globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // Storage may be unavailable (private mode); the settings still apply.
    }
    this.reset();
  }

  on(event: 'kick' | 'end' | 'reset', fn: Listener): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }

  private emit(event: string): void {
    this.listeners.get(event)?.forEach((fn) => fn());
  }

  placeBall(spot: Spot): void {
    this.spot = spot;
    this.reset();
  }

  /** Back to aiming at the current spot ("Retry same spot"). */
  reset(): void {
    this.phase = 'aiming';
    this.flight = null;
    this.stats = null;
    this.acc = 0;
    this.nextSeed = newSeed();
    this.scene = new Scene(this.spot, this.settings, this.nextSeed);
    this.emit('reset');
  }

  /** The last kick had no wall or keeper. */
  private lastBare = false;

  kick(intent: ShotParams, opts: KickOptions): Shot {
    this.lastBare = opts.bare ?? false;
    const seed = opts.seed ?? this.nextSeed;
    const shot = makeShot({ ...intent, spot: { ...this.spot } }, seed, opts.power, opts.withError ?? this.shotError);
    if (opts.noKnuckle) shot.knuckle = NO_KNUCKLE;
    this.shot = shot;
    if (opts.bare) this.scene = null;
    else if (!this.scene || this.scene.used || this.scene.seed !== seed || this.scene.spot !== this.spot) {
      this.scene = new Scene(this.spot, this.settings, seed);
    }
    this.flight = new Flight(this.ball, shot.launch, shot.knuckle, { obstacles: this.scene });
    this.stats = null;
    this.phase = 'flying';
    this.acc = 0;
    this.emit('kick');
    return shot;
  }

  /** Re-runs the last shot's intent with a seed; same seed, same flight. */
  rerun(seed: number): Shot | null {
    if (!this.shot) return null;
    const s = this.shot;
    this.placeBall(s.intent.spot);
    return this.kick(s.intent, { seed, withError: s.withError, power: s.power, noKnuckle: s.knuckle.gain === 0, bare: this.lastBare });
  }

  /**
   * Advances the physics by whole fixed steps for a frame of `frameDt`
   * seconds. Returns the interpolation factor between the last two states.
   */
  update(frameDt: number): number {
    const f = this.flight;
    if (!f || this.phase === 'aiming' || f.ended) return 1;
    this.acc += Math.min(frameDt, MAX_FRAME) * this.timeScale;
    while (this.acc >= DT && !f.ended) {
      f.step();
      this.acc -= DT;
      if (f.decided && this.phase === 'flying') {
        this.phase = 'done';
        this.stats = shotStats(f);
        this.emit('end');
      }
    }
    return f.ended ? 1 : this.acc / DT;
  }
}
