/**
 * Plain-words readout of a kick swipe, shown beside the ball inset: what the
 * touch will do to the ball while the finger is down, and what the whole
 * swipe asked for once it ends. It reports the swipe only; it never predicts
 * where the ball will go (spec, "Controls and shot model": no aim assist and
 * no predicted path).
 */
import { type ShotIntent, swipeSpin } from './mapping';
import { type SwipePoint, swipeBend } from './swipe';

const REV = 2 * Math.PI;
const DEG = Math.PI / 180;

/** "Curls right 6.1 rev/s" and "Topspin 3.0 rev/s", leaving out a part under half a turn a second. */
export function spinLines(sidespin: number, backspin: number, knuckle: boolean): string[] {
  if (knuckle) return ['No spin: knuckleball'];
  const out: string[] = [];
  const side = Math.abs(sidespin) / REV;
  const back = Math.abs(backspin) / REV;
  if (side >= 0.5) out.push(`Curls ${sidespin > 0 ? 'right' : 'left'} ${side.toFixed(1)} rev/s`);
  if (back >= 0.5) out.push(`${backspin > 0 ? 'Backspin' : 'Topspin'} ${back.toFixed(1)} rev/s`);
  return out;
}

/** While the finger is down: the spin the start point and the bend so far give. */
export function touchReadout(points: readonly SwipePoint[]): string[] {
  const first = points[0];
  if (!first) return [];
  const s = swipeSpin(first.x, first.y, swipeBend(points));
  return spinLines(s.sidespin, s.backspin, s.knuckle);
}

/** Once the swipe has ended: the shot it asked for, before the game's shot error. */
export function intentReadout(intent: ShotIntent): string[] {
  const p = intent.params;
  const aim = Math.round(p.azimuth / DEG);
  const where = aim === 0 ? 'straight' : `${Math.abs(aim)}° ${aim > 0 ? 'right' : 'left'}`;
  return [`${(p.speed * 3.6).toFixed(0)} km/h · ${Math.round(p.elevation / DEG)}° up · ${where}`, ...spinLines(p.sidespin, p.backspin, intent.knuckle)];
}
