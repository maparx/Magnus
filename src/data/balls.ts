import { AeroTable, type AeroTableFile } from '../physics/aero';
import classic32 from './balls/classic32.json';
import modern6 from './balls/modern6.json';
import smooth from './balls/smooth.json';

/** The three selectable balls, each with its own coefficient tables. */
export const BALLS: AeroTable[] = [modern6, classic32, smooth].map((f) => new AeroTable(f as unknown as AeroTableFile));

export const DEFAULT_BALL = BALLS[0]!;

export function ballById(id: string): AeroTable {
  return BALLS.find((b) => b.id === id) ?? DEFAULT_BALL;
}

/** One line on how each ball plays, for the ball picker. */
export const BALL_BLURB: Record<string, string> = {
  modern6: 'Modern tournament ball. Balanced.',
  classic32: 'Traditional 32 panels. Steady, wobbles least.',
  smooth: 'Shallow seams. Fastest, knuckles the most.',
};
