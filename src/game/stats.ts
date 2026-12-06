/** Shot feedback values shown after each shot (spec, "Shot feedback"). */
import type { Flight } from '../physics/flight';
import { spinComponents } from '../physics/launch';

export interface ShotStats {
  /** Ball speed at launch (km/h). */
  speedKmh: number;
  /** Spin at launch (rev/s). */
  spinRevs: number;
  /**
   * Largest horizontal distance between the flight path and the straight line
   * from the launch point to where the shot ended (m).
   */
  curve: number;
  /**
   * Strike to first contact with anything (s): the first bounce, or reaching
   * the goal-line plane, since there are no net, post or wall contacts yet.
   */
  flightTime: number;
  maxHeight: number;
  /** Plain-words spin type, e.g. "curls left", "topspin", "knuckle". */
  spinType: string;
  result: Flight['endReason'];
}

/** Below 1 rev/s the shot is a knuckleball (spec). */
const KNUCKLE_SPIN = 2 * Math.PI;

export function describeSpin(sidespin: number, backspin: number): string {
  if (Math.hypot(sidespin, backspin) < KNUCKLE_SPIN) return 'knuckle';
  const parts: string[] = [];
  if (Math.abs(sidespin) >= Math.abs(backspin) * 0.35) parts.push(sidespin > 0 ? 'curls right' : 'curls left');
  if (Math.abs(backspin) >= Math.abs(sidespin) * 0.35) parts.push(backspin > 0 ? 'backspin' : 'topspin');
  return parts.join(', ');
}

export function shotStats(f: Flight): ShotStats {
  const v = f.launch.velocity;
  const w = f.launch.spin;
  const a = f.samples[0]!.p;
  const b = f.samples[f.samples.length - 1]!.p;
  const cx = b.x - a.x;
  const cz = b.z - a.z;
  const chord = Math.hypot(cx, cz);
  let curve = 0;
  if (chord > 1e-6) {
    for (const s of f.samples) {
      const d = Math.abs((s.p.x - a.x) * cz - (s.p.z - a.z) * cx) / chord;
      if (d > curve) curve = d;
    }
  }
  const firstEvent = Math.min(f.firstContactTime ?? Infinity, f.crossing?.t ?? Infinity);
  const flightTime = Number.isFinite(firstEvent) ? firstEvent : f.endTime;
  return {
    speedKmh: Math.hypot(v.x, v.y, v.z) * 3.6,
    spinRevs: Math.hypot(w.x, w.y, w.z) / (2 * Math.PI),
    curve,
    flightTime,
    maxHeight: f.maxHeight,
    spinType: (() => {
      const c = spinComponents(f.launch);
      return describeSpin(c.sidespin, c.backspin);
    })(),
    result: f.endReason,
  };
}
