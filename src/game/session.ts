/**
 * Vs goalkeeper session (spec, "Vs goalkeeper"): 10 kicks from the
 * difficulty's fixed spot sequence, wall and keeper always present. Score =
 * goals out of 10.
 */
import type { Difficulty } from '../actors/keeper';
import { type Spot, VS_SEQUENCES } from './spots';

export const SESSION_KICKS = 10;

export class VsSession {
  readonly spots: readonly Spot[];
  /** Result of each kick taken so far: true for a goal. */
  readonly results: boolean[] = [];

  constructor(readonly difficulty: Difficulty) {
    this.spots = VS_SEQUENCES[difficulty];
  }

  /** Index of the kick being taken (0–9), or 10 when finished. */
  get index(): number {
    return this.results.length;
  }

  get spot(): Spot {
    return this.spots[Math.min(this.index, SESSION_KICKS - 1)]!;
  }

  get goals(): number {
    return this.results.filter(Boolean).length;
  }

  get finished(): boolean {
    return this.results.length >= SESSION_KICKS;
  }

  /** Records the current kick's result (once per kick). */
  record(goal: boolean): void {
    if (!this.finished) this.results.push(goal);
  }
}
