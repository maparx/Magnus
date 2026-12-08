/**
 * Graphics quality (spec, "Graphics quality": "Quality adjusts automatically
 * to hold 60 fps. The player can override it with Low, Medium or High").
 *
 * Three levels:
 * - High: up to 2× render resolution, sharp real-time shadows, floodlight glow.
 * - Medium: up to 1.5× resolution, softer (smaller) shadow map.
 * - Low: 1× resolution, no real-time shadows (people and the ball keep their
 *   soft contact shadows), no glare sprites.
 *
 * Auto starts at Medium on a phone (High elsewhere), steps down as soon as
 * frames run slow, and tries one level up after a long run of fast frames;
 * a level that has failed once is not tried again in the session.
 */
export type QualityLevel = 'low' | 'medium' | 'high';
export const QUALITY_LEVELS: QualityLevel[] = ['low', 'medium', 'high'];

export interface QualitySpec {
  /** Largest device pixel ratio rendered. */
  maxPixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  glow: boolean;
}

export const QUALITY: Record<QualityLevel, QualitySpec> = {
  low: { maxPixelRatio: 1, shadows: false, shadowMapSize: 0, glow: false },
  medium: { maxPixelRatio: 1.5, shadows: true, shadowMapSize: 1024, glow: true },
  high: { maxPixelRatio: 2, shadows: true, shadowMapSize: 2048, glow: true },
};

/** Frames longer than this miss 60 fps by a clear margin (s). */
const SLOW_FRAME = 1 / 50;
/** Frames longer than this are stalls (tab switch, GC), not rendering cost (s). */
const STALL = 0.25;
/** Frames per measurement window. */
const WINDOW = 90;
/** Frames ignored after a level change while shaders compile and textures upload. */
const WARMUP = 60;
/** Step down when a window averages slower than this (s)... */
const DOWN_AVG = 1 / 54;
/** ...or more than this share of its frames are slow. */
const DOWN_SLOW_SHARE = 0.2;
/** Step up after this many consecutive windows that are clearly fast. */
const UP_WINDOWS = 12;
const UP_AVG = 1 / 66;
const UP_SLOW_SHARE = 0.02;

export class AutoQuality {
  level: QualityLevel;
  private failed = new Set<QualityLevel>();
  private frames = 0;
  private sum = 0;
  private slow = 0;
  private warmup = WARMUP;
  private goodWindows = 0;

  constructor(start: QualityLevel) {
    this.level = start;
  }

  /**
   * Feeds one frame's duration (s). Returns the new level when it changes,
   * otherwise null.
   */
  sample(frameDt: number): QualityLevel | null {
    if (frameDt <= 0 || frameDt > STALL) return null;
    if (this.warmup > 0) {
      this.warmup--;
      return null;
    }
    this.frames++;
    this.sum += frameDt;
    if (frameDt > SLOW_FRAME) this.slow++;
    if (this.frames < WINDOW) return null;
    const avg = this.sum / this.frames;
    const slowShare = this.slow / this.frames;
    this.frames = this.sum = this.slow = 0;
    const i = QUALITY_LEVELS.indexOf(this.level);
    if ((avg > DOWN_AVG || slowShare > DOWN_SLOW_SHARE) && i > 0) {
      this.failed.add(this.level);
      this.goodWindows = 0;
      return this.set(QUALITY_LEVELS[i - 1]!);
    }
    if (avg < UP_AVG && slowShare < UP_SLOW_SHARE) {
      this.goodWindows++;
      const up = QUALITY_LEVELS[i + 1];
      if (up && this.goodWindows >= UP_WINDOWS && !this.failed.has(up)) {
        this.goodWindows = 0;
        return this.set(up);
      }
    } else this.goodWindows = 0;
    return null;
  }

  private set(level: QualityLevel): QualityLevel {
    this.level = level;
    this.warmup = WARMUP;
    return level;
  }
}

/** Starting level for Auto: Medium on a touch device, High elsewhere. */
export function autoStart(touch: boolean): QualityLevel {
  return touch ? 'medium' : 'high';
}
