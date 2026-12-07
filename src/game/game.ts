/**
 * Game state: place the ball, kick it, fly it at a fixed 240 Hz
 * (accumulator, the renderer interpolates), then show the stats. The stats
 * appear as soon as the result is decided; the ball keeps moving for a moment
 * after that (into the net, or off the frame) until the flight ends.
 *
 * The shot is fully decided when the swipe ends (`kick`). With a run-up set
 * (`runUp` > 0, the app's default), the kicker then runs in for that long and
 * the physics starts at the strike (the 'strike' event). Headless code (tests,
 * reference kicks, the playtest) leaves the run-up at 0, so a kick strikes at
 * once and nothing about the physics or its timing changes.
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
import { ReplayRecording } from './replay';
import { type ShotStats, shotStats } from './stats';
import { DEFAULT_SPOT, type Spot } from './spots';

export type Phase = 'aiming' | 'runup' | 'flying' | 'done';

export interface KickOptions {
  seed?: number;
  withError?: boolean;
  /** Power used to size the shot error (0–1). */
  power: number;
  /** Turn the knuckle force off (reference kicks are deterministic). */
  noKnuckle?: boolean;
  /** No wall or keeper for this kick (debug test shots). */
  bare?: boolean;
  /** Strike at once, without the kicker's run-up. */
  instant?: boolean;
}

type Listener = () => void;

/** Longest frame the accumulator will catch up on, so a stalled tab does not spiral. */
const MAX_FRAME = 0.25;

export class Game {
  ball: AeroTable;
  spot: Spot = DEFAULT_SPOT;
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
  /**
   * Wall and keeper toggles and keeper difficulty for the current mode. The
   * app sets them per mode (Free practice uses the saved ones; Vs goalkeeper
   * and the tutorial fix them); the game itself saves nothing.
   */
  readonly settings: SceneSettings = { ...DEFAULT_SCENE };
  /** Wall and keeper for the next (or current) shot; null for a bare test shot. */
  scene: Scene | null = null;
  /**
   * Length of the kicker's run-up, from the end of the swipe to the strike
   * (s). 0 strikes at once (headless use).
   */
  runUp = 0;
  /** Run-up of the current kick (s); 0 for an instant kick. */
  kickRunUp = 0;
  /** Time since the swipe ended, during the run-up (s). */
  runupT = 0;
  /** Record replays of each shot (the app turns this on). */
  recordReplays = false;
  /** The current shot's replay recording, if recording. */
  replay: ReplayRecording | null = null;
  /** Seed of the next shot, drawn when the ball is placed. */
  private nextSeed = newSeed();

  private acc = 0;
  private listeners = new Map<string, Set<Listener>>();

  constructor(ball: AeroTable, settings?: Partial<SceneSettings>) {
    this.ball = ball;
    Object.assign(this.settings, settings);
    this.scene = new Scene(this.spot, this.settings, this.nextSeed);
  }

  /** Changes the wall, keeper or difficulty settings and resets the spot. */
  setSettings(change: Partial<SceneSettings>): void {
    Object.assign(this.settings, change);
    this.reset();
  }

  /** Switches ball (its own coefficient tables) and resets the spot. */
  setBall(ball: AeroTable): void {
    this.ball = ball;
    this.reset();
  }

  /** Places the ball with new scene settings in one reset (mode changes). */
  setup(spot: Spot, settings: SceneSettings): void {
    Object.assign(this.settings, settings);
    this.placeBall(spot);
  }

  /**
   * Events: 'kick' when the swipe ends and the shot is decided; 'strike' when
   * the foot meets the ball and the physics starts; 'end' when the result is
   * decided; 'reset' when the ball is placed again.
   */
  on(event: 'kick' | 'strike' | 'end' | 'reset', fn: Listener): () => void {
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
    this.runupT = 0;
    this.replay = null;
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
    this.replay = this.recordReplays ? new ReplayRecording(this.flight, this.scene) : null;
    this.stats = null;
    this.acc = 0;
    this.runupT = 0;
    this.kickRunUp = opts.instant ? 0 : this.runUp;
    this.phase = this.kickRunUp > 0 ? 'runup' : 'flying';
    this.emit('kick');
    if (this.phase === 'flying') this.emit('strike');
    return shot;
  }

  /**
   * Time relative to the strike (s) at render interpolation `alpha`:
   * negative during the run-up, the flight time after it. While aiming it is
   * minus the run-up, the kicker's starting pose.
   */
  clock(alpha = 1): number {
    if (this.phase === 'aiming') return -Math.max(this.runUp, 1e-3);
    if (this.phase === 'runup') return this.runupT - this.kickRunUp;
    const f = this.flight;
    if (!f) return 0;
    return f.ended ? f.t : Math.max(0, f.t - DT + alpha * DT);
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
    let dt = Math.min(frameDt, MAX_FRAME) * this.timeScale;
    if (this.phase === 'runup') {
      this.runupT += dt;
      if (this.runupT < this.kickRunUp) return 0;
      // The strike: the physics starts with what is left of this frame.
      dt = this.runupT - this.kickRunUp;
      this.runupT = this.kickRunUp;
      this.phase = 'flying';
      this.emit('strike');
    }
    this.acc += dt;
    while (this.acc >= DT && !f.ended) {
      f.step();
      this.replay?.capture();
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
