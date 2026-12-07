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

/** Where Free practice starts: central, 20 m. */
export const DEFAULT_SPOT: Spot = spotFromDistance(20, 0);

/** Zone for display; the 25–30 m central gap counts as long range, as for the wall. */
export function displayZone(spot: Spot): Zone | null {
  if (!isValidSpot(spot)) return null;
  return zoneOf(spot) ?? 'long';
}

export const ZONE_NAME: Record<Zone, string> = { central: 'Central', angled: 'Angled', long: 'Long range', wide: 'Wide' };

/** Short label: "24.3 m, angled right". Right is +x, as seen from behind the ball. */
export function spotLabel(spot: Spot): string {
  const zone = displayZone(spot);
  const side = Math.abs(spot.x) < 1 ? '' : spot.x > 0 ? ' right' : ' left';
  return `${distanceOf(spot).toFixed(1)} m${zone ? `, ${ZONE_NAME[zone].toLowerCase()}${side}` : ''}`;
}

/**
 * The valid spot closest to `p` (the practice map snaps a tap to it): within
 * the touchlines, 18–40 m from goal, outside the penalty area.
 */
export function nearestValidSpot(p: Spot): Spot {
  if (isValidSpot(p)) return { x: p.x, z: p.z };
  const d2 = (c: Spot) => (c.x - p.x) ** 2 + (c.z - p.z) ** 2;
  let best: Spot | null = null;
  const consider = (c: Spot) => {
    if (isValidSpot(c) && (!best || d2(c) < d2(best))) best = c;
  };
  // Clamp to the touchlines and the distance ring, then step out of the area.
  const hw = PITCH.width / 2;
  const pw = PENALTY_AREA.width / 2;
  let x = p.x;
  let z = Math.max(0.01, p.z);
  for (let i = 0; i < 6; i++) {
    x = Math.max(-hw, Math.min(hw, x));
    const d = Math.hypot(x, z);
    if (d < MIN_DISTANCE || d > MAX_DISTANCE) {
      const k = Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, d)) / d;
      x *= k;
      z *= k;
    }
    if (insidePenaltyArea({ x, z })) {
      if (PENALTY_AREA.depth - z <= pw - Math.abs(x)) z = PENALTY_AREA.depth + 1e-3;
      else x = Math.sign(x || 1) * (pw + 1e-3);
    }
    if (isValidSpot({ x, z })) break;
  }
  consider({ x, z });
  // The region is not convex (the area is cut out of a ring), so also search
  // a 1 m grid, then refine around the best point on a 0.1 m grid.
  for (let gx = -hw; gx <= hw; gx += 1) for (let gz = 0.5; gz <= MAX_DISTANCE; gz += 1) consider({ x: gx, z: gz });
  const c: Spot = best ?? DEFAULT_SPOT;
  for (let gx = c.x - 1; gx <= c.x + 1; gx += 0.1) for (let gz = c.z - 1; gz <= c.z + 1; gz += 0.1) consider({ x: gx, z: gz });
  return best ?? DEFAULT_SPOT;
}

/** Milestone 1 spot presets, one or two per zone (debug and tests). */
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
 * Vs goalkeeper: a fixed sequence of 10 spots per difficulty, getting farther
 * and wider through the session, so best scores are comparable. Each entry is
 * [distance from goal, lateral x]; x > 0 is right of the goal as seen from
 * the field. Normal is the sequence the keeper was tuned on in milestone 3;
 * Easy starts closer and stays a little more central, Hard goes farther and
 * wider. Changing a sequence makes saved best scores incomparable.
 */
const SEQUENCES: Record<'easy' | 'normal' | 'hard', [number, number][]> = {
  easy: [
    [18.5, 1],
    [20, -3],
    [21, 5],
    [21, -11],
    [24, 13],
    [30, -4],
    [26, -17],
    [32, 8],
    [30, 26],
    [37, -15],
  ],
  normal: [
    [19, -1],
    [21, 3],
    [23, -5],
    [22, 12],
    [25, -15],
    [31, 4],
    [28, 19],
    [34, -12],
    [30, 27],
    [38, 16],
  ],
  hard: [
    [20, -2],
    [22, 4],
    [24, -7],
    [24, 14],
    [33, 5],
    [27, -18],
    [29, 21],
    [36, -14],
    [33, 29],
    [40, 18],
  ],
};

export const VS_SEQUENCES: Record<'easy' | 'normal' | 'hard', Spot[]> = {
  easy: SEQUENCES.easy.map(([d, x]) => spotFromDistance(d, x)),
  normal: SEQUENCES.normal.map(([d, x]) => spotFromDistance(d, x)),
  hard: SEQUENCES.hard.map(([d, x]) => spotFromDistance(d, x)),
};

/** How demanding a spot is, for ordering a sequence: distance plus half the lateral offset. */
export function spotChallenge(spot: Spot): number {
  return distanceOf(spot) + 0.5 * Math.abs(spot.x);
}

/** The Normal sequence, which the keeper's difficulty tuning uses (milestone 3). */
export const VS_KEEPER_SPOTS: Spot[] = VS_SEQUENCES.normal;
