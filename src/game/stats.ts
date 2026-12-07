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
   * Strike to first contact with anything (s): grass, post, bar or net. A
   * shot that touches nothing before the result is decided counts to the
   * moment it reaches the goal-line plane.
   */
  flightTime: number;
  maxHeight: number;
  /** Plain-words spin type, e.g. "curls left", "topspin", "knuckle". */
  spinType: string;
  result: Flight['endReason'];
  /** Frame contacts before the result, e.g. "in off the post", "off the bar". */
  frameNote: string;
  /** Headline: "Goal", "Saved", "Blocked", "Wide"... */
  label: string;
  /** Short note under the headline: "caught", "tipped wide", "in off the post"... */
  note: string;
}

const RESULT_LABEL: Record<string, string> = {
  goal: 'Goal',
  wide: 'Wide',
  over: 'Over the bar',
  rest: 'Stopped',
  out: 'Out of play',
  timeout: 'Time up',
  caught: 'Saved',
  saved: 'Saved',
  blocked: 'Blocked',
  woodwork: 'Off the woodwork',
};

/** Headline and note for the result, counting wall and keeper touches before it. */
export function resultText(f: Flight): { label: string; note: string } {
  const before = f.contacts.filter((c) => c.t <= f.endTime + 1e-9);
  const keeper = before.some((c) => c.kind === 'keeper');
  const wall = before.some((c) => c.kind === 'wall');
  const frame = frameNote(f);
  const r = f.endReason ?? '';
  const join = (...parts: string[]) => parts.filter(Boolean).join(', ');
  switch (r) {
    case 'caught':
      return { label: 'Saved', note: 'caught' };
    case 'saved':
      return { label: 'Saved', note: join('parried', frame) };
    case 'blocked':
      return { label: 'Blocked', note: 'by the wall' };
    case 'goal':
      return { label: 'Goal', note: join(frame, keeper ? 'off the keeper' : '', wall ? 'off the wall' : '') };
    case 'woodwork':
      if (keeper) return { label: 'Saved', note: `tipped onto ${woodwork(f)}` };
      return { label: `Off ${woodwork(f)}`, note: wall ? 'off the wall' : '' };
    case 'wide':
    case 'over':
    case 'rest':
      if (keeper) return { label: 'Saved', note: join(r === 'wide' ? 'tipped wide' : r === 'over' ? 'tipped over' : 'parried', frame) };
      if (wall && r === 'rest') return { label: 'Blocked', note: 'by the wall' };
      // A ball that died after hitting the frame was stopped by the frame.
      if (frame && r === 'rest') return { label: `Off ${woodwork(f)}`, note: wall ? 'off the wall' : '' };
      return { label: RESULT_LABEL[r]!, note: join(frame, wall ? 'off the wall' : '') };
    default:
      return { label: RESULT_LABEL[r] ?? '', note: frame };
  }
}

/** "the post", "the bar", or "the woodwork" for both: what the ball touched before the result. '' for neither. */
function woodwork(f: Flight): string {
  const parts = new Set(f.contacts.filter((c) => (c.kind === 'post' || c.kind === 'bar') && c.t <= f.endTime + 1e-9).map((c) => c.kind));
  if (parts.size === 0) return '';
  return parts.size > 1 ? 'the woodwork' : `the ${[...parts][0]}`;
}

/** Plain words for posts and bar the ball touched before the result. */
export function frameNote(f: Flight): string {
  const what = woodwork(f);
  if (!what) return '';
  return f.endReason === 'goal' ? `in off ${what}` : `off ${what}`;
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
  // Up to the moment the result was decided (the ball may still be moving).
  const samples = f.endSample > 0 ? f.samples.slice(0, f.endSample) : f.samples;
  const a = samples[0]!.p;
  const b = samples[samples.length - 1]!.p;
  const cx = b.x - a.x;
  const cz = b.z - a.z;
  const chord = Math.hypot(cx, cz);
  let curve = 0;
  if (chord > 1e-6) {
    for (const s of samples) {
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
    maxHeight: samples.reduce((m, s) => Math.max(m, s.p.y), 0),
    spinType: (() => {
      const c = spinComponents(f.launch);
      return describeSpin(c.sidespin, c.backspin);
    })(),
    result: f.endReason,
    frameNote: frameNote(f),
    ...resultText(f),
  };
}
