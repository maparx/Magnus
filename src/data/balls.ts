import { AeroTable, type AeroTableFile } from '../physics/aero';
import modern6 from './balls/modern6.json';

/** Balls with coefficient tables. Milestone 1 ships one; Classic 32 and Smooth follow. */
export const BALLS: AeroTable[] = [new AeroTable(modern6 as unknown as AeroTableFile)];

export const DEFAULT_BALL = BALLS[0]!;

export function ballById(id: string): AeroTable {
  return BALLS.find((b) => b.id === id) ?? DEFAULT_BALL;
}
