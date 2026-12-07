/** Kick spots and zones (spec, "Kick positions"). */
import { PENALTY_AREA, PITCH } from '../physics/constants';
import { spotFromDistance } from '../physics/launch';

export type Zone = 'central' | 'angled' | 'long' | 'wide';

export interface Spot {
  x: number;
  z: number;
}

export const MIN_DISTANCE = 18;
export const MAX_DISTANCE = 40;

export function distanceOf(spot: Spot): number {
  return Math.hypot(spot.x, spot.z);
}

export function insidePenaltyArea(spot: Spot): boolean {
  return Math.abs(spot.x) <= PENALTY_AREA.width / 2 && spot.z <= PENALTY_AREA.depth;
}

/** A spot the player may choose: 18–40 m from goal, on the pitch, outside the penalty area. */
export function isValidSpot(spot: Spot): boolean {
  const d = distanceOf(spot);
  return d >= MIN_DISTANCE - 1e-9 && d <= MAX_DISTANCE + 1e-9 && Math.abs(spot.x) <= PITCH.width / 2 && spot.z > 0 && !insidePenaltyArea(spot);
}

export function zoneOf(spot: Spot): Zone | null {
  if (!isValidSpot(spot)) return null;
  const d = distanceOf(spot);
  const lat = Math.abs(spot.x);
  if (lat > 25) return 'wide';
  if (d >= 30) return 'long';
  if (lat > 10) return 'angled';
  // 25–30 m within 10 m of the centre line is not in any zone of the spec's table.
  return d <= 25 ? 'central' : null;
}

/** Milestone 1 spot presets, one or two per zone, until the practice map arrives (milestone 4). */
export const PRESET_SPOTS: { label: string; spot: Spot }[] = [
  { label: 'Central 20 m', spot: spotFromDistance(20, 0) },
  { label: 'Central 23 m, left', spot: spotFromDistance(23, -4) },
  { label: 'Angled 24 m, right', spot: spotFromDistance(24, 14) },
  { label: 'Angled 28 m, left', spot: spotFromDistance(28, -18) },
  { label: 'Long range 33 m', spot: spotFromDistance(33, 5) },
  { label: 'Long range 38 m', spot: spotFromDistance(38, -10) },
  { label: 'Wide 30 m, right', spot: spotFromDistance(30, 27) },
];

/**
 * Provisional Vs goalkeeper sequence: 10 spots getting farther and wider.
 * Milestone 4 fixes one sequence per difficulty; milestone 3 tunes the keeper
 * against this one.
 */
export const VS_KEEPER_SPOTS: Spot[] = [
  spotFromDistance(19, -1),
  spotFromDistance(21, 3),
  spotFromDistance(23, -5),
  spotFromDistance(22, 12),
  spotFromDistance(25, -15),
  spotFromDistance(31, 4),
  spotFromDistance(28, 19),
  spotFromDistance(34, -12),
  spotFromDistance(30, 27),
  spotFromDistance(38, 16),
];
