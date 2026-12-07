/**
 * Typed launches that hit each part of the goal, for checking post, bar and
 * net contacts in slow motion from the debug overlay. Each is checked in
 * tests/collisions.test.ts, so retuning the contacts cannot quietly break
 * them.
 */
import type { ContactKind, EndReason } from '../physics/flight';
import type { ShotParams } from '../physics/launch';

const DEG = Math.PI / 180;

export interface ContactTest {
  label: string;
  params: ShotParams;
  /** What the shot should do with the current tuning. */
  expect: { result: EndReason; touches: ContactKind[] };
}

const shot = (x: number, z: number, speed: number, el: number, az: number, side = 0, back = 0): ShotParams => ({
  spot: { x, z },
  speed,
  elevation: el * DEG,
  azimuth: az * DEG,
  sidespin: side * 2 * Math.PI,
  backspin: back * 2 * Math.PI,
});

export const CONTACT_TESTS: ContactTest[] = [
  { label: 'Hard into the net', params: shot(0, 18, 38, 9, 0), expect: { result: 'goal', touches: ['net'] } },
  { label: 'Off the post', params: shot(0, 20, 28, 10, 10.4), expect: { result: 'woodwork', touches: ['post'] } },
  { label: 'In off the post', params: shot(0, 20, 28, 10, 10.1), expect: { result: 'goal', touches: ['post', 'net'] } },
  { label: 'Off the bar', params: shot(0, 20, 28, 15.15, 0), expect: { result: 'woodwork', touches: ['bar'] } },
  { label: 'Bar and in', params: shot(0, 20, 28, 15, 0), expect: { result: 'goal', touches: ['bar', 'net'] } },
  { label: 'Onto the roof of the net', params: shot(0, 20, 18, 34, 0), expect: { result: 'over', touches: ['net'] } },
  { label: 'Inside of the side netting', params: shot(0, 20, 28, 10, 9.9), expect: { result: 'goal', touches: ['net'] } },
];
