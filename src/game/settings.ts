/**
 * What the game saves on the phone (spec, "Saving"): best scores per
 * difficulty, and the settings (keeper difficulty, wall and keeper toggles,
 * last ball, sound, graphics override, tutorial done). Nothing else.
 */
import type { Difficulty } from '../actors/keeper';

export type Graphics = 'auto' | 'low' | 'medium' | 'high';

export interface Settings {
  /** Free practice keeper difficulty, wall and keeper toggles. */
  difficulty: Difficulty;
  wall: boolean;
  keeper: boolean;
  /** Last ball chosen. */
  ball: string;
  sound: boolean;
  graphics: Graphics;
  tutorialDone: boolean;
}

export type BestScores = Record<Difficulty, number | null>;

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  difficulty: 'normal',
  wall: true,
  keeper: true,
  ball: 'modern6',
  sound: true,
  graphics: 'auto',
  tutorialDone: false,
});

/** Same key as milestone 3, which saved the wall, keeper and difficulty here. */
export const SETTINGS_KEY = 'magnus.settings';
export const BEST_KEY = 'magnus.best';

/** The parts of Storage used here, so tests can pass a plain object. */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function store(): KeyValueStore | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function read(key: string, s: KeyValueStore | null): Record<string, unknown> {
  try {
    const v = JSON.parse(s?.getItem(key) ?? '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function write(key: string, value: unknown, s: KeyValueStore | null): void {
  try {
    s?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage may be unavailable (private mode); the values still apply this session.
  }
}

const isDifficulty = (v: unknown): v is Difficulty => v === 'easy' || v === 'normal' || v === 'hard';
const isGraphics = (v: unknown): v is Graphics => v === 'auto' || v === 'low' || v === 'medium' || v === 'high';

/** Saved settings, with defaults for anything missing or unreadable. */
export function loadSettings(s: KeyValueStore | null = store()): Settings {
  const saved = read(SETTINGS_KEY, s);
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (isDifficulty(saved.difficulty)) out.difficulty = saved.difficulty;
  if (typeof saved.wall === 'boolean') out.wall = saved.wall;
  if (typeof saved.keeper === 'boolean') out.keeper = saved.keeper;
  if (typeof saved.ball === 'string') out.ball = saved.ball;
  if (typeof saved.sound === 'boolean') out.sound = saved.sound;
  if (isGraphics(saved.graphics)) out.graphics = saved.graphics;
  if (typeof saved.tutorialDone === 'boolean') out.tutorialDone = saved.tutorialDone;
  return out;
}

export function saveSettings(settings: Settings, s: KeyValueStore | null = store()): void {
  write(SETTINGS_KEY, settings, s);
}

export function loadBest(s: KeyValueStore | null = store()): BestScores {
  const saved = read(BEST_KEY, s);
  const ok = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 10 ? v : null);
  return { easy: ok(saved.easy), normal: ok(saved.normal), hard: ok(saved.hard) };
}

/** Records a finished session's score; returns true when it is a new best. */
export function recordBest(best: BestScores, difficulty: Difficulty, goals: number, s: KeyValueStore | null = store()): boolean {
  const prev = best[difficulty];
  if (prev !== null && goals <= prev) return false;
  best[difficulty] = goals;
  write(BEST_KEY, best, s);
  return true;
}

export function clearBest(best: BestScores, s: KeyValueStore | null = store()): void {
  best.easy = best.normal = best.hard = null;
  try {
    s?.removeItem(BEST_KEY);
  } catch {
    // Ignore.
  }
}
