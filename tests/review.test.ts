/**
 * The review pass after milestone 5: rebounds off the frame end the shot,
 * swipe power ignores a resting finger, the swipe readout, the aiming and
 * kick camera views, the kicker stepping clear of the view, and the wider
 * no-spin zone for the knuckleball. Everything here runs without a browser.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BALL } from '../src/data/balls';
import { CONTACT_TESTS } from '../src/debug/contactTests';
import { resultText } from '../src/game/stats';
import { VS_SEQUENCES } from '../src/game/spots';
import { TUTORIAL_STEPS } from '../src/game/tutorial';
import { BALL_RADIUS, GOAL } from '../src/physics/constants';
import { Flight } from '../src/physics/flight';
import { launchFromParams, spotFromDistance } from '../src/physics/launch';
import { CameraRig } from '../src/render/camera';
import { J, newPose } from '../src/render/figure';
import { KICKER_RUNUP, kickerPose, placeKicker } from '../src/render/kicker';
import { MAPPING, swipeSpin, swipeToShot } from '../src/shot/mapping';
import { intentReadout, spinLines, touchReadout } from '../src/shot/readout';
import { type SwipePoint, analyzeSwipe, swipeSpeed } from '../src/shot/swipe';

const REV = 2 * Math.PI;

describe('rebounds off the frame', () => {
  const run = (label: string) => new Flight(DEFAULT_BALL, launchFromParams(CONTACT_TESTS.find((t) => t.label === label)!.params)).run();

  it('end the shot as the ball heads back up the pitch, not when it stops rolling', () => {
    for (const label of ['Off the post', 'Off the bar']) {
      const f = run(label);
      expect(f.endReason).toBe('woodwork');
      // Decided within a quarter of a second of the contact, clear of the goal mouth.
      const hit = f.contacts.find((c) => c.kind === 'post' || c.kind === 'bar')!;
      expect(f.endTime - hit.t).toBeLessThan(0.25);
      expect(f.samples[f.endSample - 1]!.p.z).toBeGreaterThan(1.5);
      // The ball is seen bouncing away for a moment, then the scene stops.
      expect(f.t - f.endTime).toBeGreaterThan(1);
      expect(f.t).toBeLessThan(3);
    }
  });

  it('are named for what the ball hit', () => {
    expect(resultText(run('Off the post'))).toEqual({ label: 'Off the post', note: '' });
    expect(resultText(run('Off the bar'))).toEqual({ label: 'Off the bar', note: '' });
  });

  it('do not end a shot that goes in off the frame', () => {
    expect(run('In off the post').endReason).toBe('goal');
    expect(run('Bar and in').endReason).toBe('goal');
  });

  it('the tutorial says so instead of asking for a faster swipe', () => {
    const f = run('Off the post');
    const verdict = TUTORIAL_STEPS[1]!.check({
      intent: { spot: { x: 0, z: 20 }, speed: 28, elevation: 0.17, azimuth: 0.18, sidespin: 6 * REV, backspin: 0 },
      stats: { speedKmh: 100, spinRevs: 6, curve: 2, flightTime: 0.8, maxHeight: 2, spinType: 'curls right', result: f.endReason, frameNote: 'off the post', ...resultText(f) },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.message).toContain('Off the post');
  });
});

describe('swipe power', () => {
  /** A straight flick of `length` radii in `ms`, after resting the finger for `hold` seconds. */
  const flick = (hold: number, jitter: boolean, ms = 60, length = 2, hz = 120): SwipePoint[] => {
    const pts: SwipePoint[] = [{ x: 0, y: 0, t: 0 }];
    if (jitter) for (let t = 0.05; t < hold; t += 0.05) pts.push({ x: 0.02, y: 0.01, t });
    const n = Math.max(1, Math.round((ms / 1000) * hz));
    for (let i = 1; i <= n; i++) pts.push({ x: 0, y: (length * i) / n, t: hold + (ms / 1000) * (i / n) });
    return pts;
  };

  it('is the speed of the flick, however long the finger rested on the ball first', () => {
    const plain = swipeSpeed(flick(0, false));
    expect(plain).toBeCloseTo(2 / 0.06, 6);
    for (const hold of [0.1, 0.3, 1]) {
      for (const jitter of [false, true]) {
        const held = swipeSpeed(flick(hold, jitter));
        // The same as the flick with no rest (it used to be a fifth of it, or less).
        expect(held).toBeGreaterThan(plain * 0.97);
        expect(held).toBeLessThanOrEqual(plain * 1.001);
      }
    }
  });

  it('a rested finger kicks as hard as a plain flick', () => {
    const spot = { x: 0, z: 22 };
    const plain = swipeToShot(analyzeSwipe(flick(0, false))!, spot, DEFAULT_BALL);
    const held = swipeToShot(analyzeSwipe(flick(0.6, true))!, spot, DEFAULT_BALL);
    expect(held.params.speed).toBeGreaterThan(plain.params.speed * 0.9);
    expect(held.params.elevation).toBeCloseTo(plain.params.elevation, 6);
  });

  it('still measures only the last quarter second of a long, slow swipe', () => {
    // Slow for 0.5 s over the first radius, then 3 radii in the last 0.25 s.
    const pts: SwipePoint[] = [];
    for (let i = 0; i <= 30; i++) pts.push({ x: 0, y: i / 30, t: (0.5 * i) / 30 });
    for (let i = 1; i <= 30; i++) pts.push({ x: 0, y: 1 + (3 * i) / 30, t: 0.5 + (0.25 * i) / 30 });
    expect(swipeSpeed(pts)).toBeCloseTo(12, 6);
  });
});

describe('swipe readout', () => {
  it('names the spin of a touch: left of centre curls right, above centre is topspin', () => {
    expect(touchReadout([{ x: -0.5, y: 0, t: 0 }])).toEqual(['Curls right 5.0 rev/s']);
    expect(touchReadout([{ x: 0.5, y: 0.3, t: 0 }])).toEqual(['Curls left 5.0 rev/s', 'Topspin 3.0 rev/s']);
    expect(touchReadout([{ x: 0, y: -0.4, t: 0 }])).toEqual(['Backspin 4.0 rev/s']);
    expect(touchReadout([{ x: 0.02, y: 0.01, t: 0 }])).toEqual(['No spin: knuckleball']);
    expect(touchReadout([])).toEqual([]);
  });

  it('follows the bend of the swipe as it is drawn', () => {
    // From the centre, bending right: no spin at the touch, curl once the path bends.
    const pts: SwipePoint[] = [];
    for (let i = 0; i <= 20; i++) {
      const s = i / 20;
      pts.push({ x: -0.2 * 3 * 4 * s * (1 - s), y: 3 * s, t: 0.01 * i });
    }
    expect(touchReadout(pts.slice(0, 1))).toEqual(['No spin: knuckleball']);
    expect(touchReadout(pts)[0]).toMatch(/^Curls right 4\.[6-9] rev\/s$/);
  });

  it('agrees with the shot the swipe gives', () => {
    const pts: SwipePoint[] = [];
    for (let i = 0; i <= 20; i++) pts.push({ x: -0.6 - 0.02 * i, y: -0.2 + 0.16 * i, t: 0.005 * i });
    const swipe = analyzeSwipe(pts)!;
    const intent = swipeToShot(swipe, { x: 0, z: 22 }, DEFAULT_BALL);
    const s = swipeSpin(swipe.startX, swipe.startY, swipe.bend);
    expect(s.sidespin).toBeCloseTo(intent.params.sidespin, 9);
    expect(s.backspin).toBeCloseTo(intent.params.backspin, 9);
    const lines = intentReadout(intent);
    expect(lines[0]).toBe(`${(intent.params.speed * 3.6).toFixed(0)} km/h · ${Math.round((intent.params.elevation * 180) / Math.PI)}° up · 4° left`);
    expect(lines.slice(1)).toEqual(spinLines(intent.params.sidespin, intent.params.backspin, intent.knuckle));
  });
});

describe('knuckleball zone', () => {
  const revs = (x: number, y: number, bend = 0) => {
    const s = swipeSpin(x, y, bend);
    return { side: s.sidespin / REV, back: s.backspin / REV, knuckle: s.knuckle };
  };

  it('gives no spin anywhere inside a circle of 20% of the ball radius', () => {
    expect(MAPPING.centreDeadZone).toBe(0.2);
    for (const [x, y] of [[0, 0], [0.19, 0], [0, -0.19], [0.14, 0.14], [-0.1, 0.17]] as const) {
      const s = revs(x, y);
      expect(Math.hypot(s.side, s.back)).toBe(0);
      expect(s.knuckle).toBe(true);
    }
  });

  it('leaves every start point beyond the blend exactly as it was', () => {
    expect(revs(-0.5, 0).side).toBeCloseTo(5, 9);
    expect(revs(0.3, 0).side).toBeCloseTo(-3, 9);
    expect(revs(0.5, 0.3).back).toBeCloseTo(-3, 9);
    expect(revs(0, -0.4).back).toBeCloseTo(4, 9);
    // A start far out sideways keeps its small top or backspin: the zone is a circle, not a band.
    expect(revs(-0.6, -0.05).back).toBeCloseTo(0.5, 9);
  });

  it('rises smoothly from the edge of the zone, with no jump in spin', () => {
    let last = 0;
    for (let x = 0.2; x <= 0.4; x += 0.005) {
      const side = -revs(x, 0).side;
      expect(side).toBeGreaterThanOrEqual(last);
      expect(side - last).toBeLessThan(0.2);
      last = side;
    }
    expect(last).toBeCloseTo(4, 1);
  });

  it('counts a slightly wobbly swipe as straight, and leaves real bends alone', () => {
    expect(revs(0, 0, 0.03).side).toBe(0);
    expect(revs(0, 0, -0.04).side).toBe(0);
    expect(revs(0, 0, 0.06).knuckle).toBe(true);
    expect(revs(0, 0, 0.08).side).toBeCloseTo(1.92, 9);
    expect(revs(0, 0, 0.25).side).toBeCloseTo(6, 9);
    expect(revs(0, 0, -0.25).side).toBeCloseTo(-6, 9);
  });

  it('a fingertip 2 mm off the centre with a wobbly straight swipe is a knuckleball', () => {
    // 2 mm on a phone is about 0.18 of the inset ball's radius.
    const pts: SwipePoint[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      pts.push({ x: 0.13 + 0.03 * 3 * 4 * t * (1 - t), y: -0.12 + 3 * t, t: 0.1 * t });
    }
    const f = analyzeSwipe(pts)!;
    expect(Math.abs(f.bend)).toBeGreaterThan(0.02);
    expect(swipeToShot(f, spotFromDistance(26, 3), DEFAULT_BALL).knuckle).toBe(true);
    expect(touchReadout(pts)).toEqual(['No spin: knuckleball']);
  });
});

describe('camera', () => {
  const W = 915;
  const H = 412;
  function rigAt(spot: { x: number; z: number }, kick: boolean): CameraRig {
    const rig = new CameraRig();
    rig.camera.aspect = W / H;
    rig.setSpot(spot);
    rig.snapBack();
    if (kick) {
      rig.setPull(true);
      for (let i = 0; i < 240; i++) rig.update(1 / 60);
    }
    rig.camera.updateProjectionMatrix();
    rig.camera.updateMatrixWorld(true);
    return rig;
  }
  /** Screen position of a world point: x and y in −1..1, y up. */
  const project = (rig: CameraRig, x: number, y: number, z: number) => new THREE.Vector3(x, y, z).project(rig.camera);
  const spots = [spotFromDistance(18, 0), spotFromDistance(20, 0), ...VS_SEQUENCES.hard];

  it('aiming: the ball sits at the bottom of the screen and the whole goal is in view above it', () => {
    for (const spot of spots) {
      const rig = rigAt(spot, false);
      const ball = project(rig, spot.x, BALL_RADIUS, spot.z);
      expect(Math.abs(ball.x)).toBeLessThan(0.01);
      expect(ball.y).toBeGreaterThan(-0.95);
      expect(ball.y).toBeLessThan(-0.75);
      for (const gx of [-GOAL.width / 2, GOAL.width / 2]) {
        for (const gy of [0, GOAL.height]) {
          const p = project(rig, gx, gy, 0);
          expect(Math.abs(p.x)).toBeLessThan(0.6);
          expect(p.y).toBeGreaterThan(0);
          expect(p.y).toBeLessThan(0.8);
        }
      }
    }
  });

  it('aiming: the goal is at least a fifth of the screen wide from 20 m, a tenth from 40 m', () => {
    const width = (spot: { x: number; z: number }) => {
      const rig = rigAt(spot, false);
      return (project(rig, GOAL.width / 2, 1, 0).x - project(rig, -GOAL.width / 2, 1, 0).x) / 2;
    };
    expect(width(spotFromDistance(20, 0))).toBeGreaterThan(0.2);
    expect(width(spotFromDistance(40, 0))).toBeGreaterThan(0.1);
  });

  it('kick view: the goal and the wall show above the head of the kicker at the ball', () => {
    for (const spot of spots) {
      const rig = rigAt(spot, true);
      // The kicker's head through the strike and the follow-through.
      const k = placeKicker(spot, 0);
      const pose = newPose();
      let head = -Infinity;
      for (let t = -0.2; t <= 0.8; t += 0.05) {
        kickerPose(k, t, pose);
        const j = J.head * 3;
        head = Math.max(head, project(rig, pose.joints[j]!, pose.joints[j + 1]! + 0.13, pose.joints[j + 2]!).y);
      }
      // The foot of the goal, under the middle of the bar.
      const goalFoot = project(rig, 0, 0, 0).y;
      expect(goalFoot).toBeGreaterThan(head);
      // The ball at the strike is still on screen.
      expect(project(rig, spot.x, BALL_RADIUS, spot.z).y).toBeGreaterThan(-1);
      // The bar stays clear of the top of the screen.
      expect(project(rig, 0, GOAL.height, 0).y).toBeLessThan(0.5);
    }
  });

  it('goes back to the aiming view when the ball is placed again', () => {
    const spot = spotFromDistance(22, 3);
    const rig = rigAt(spot, true);
    expect(rig.camera.position.y).toBeGreaterThan(3);
    rig.snapBack();
    expect(rig.camera.position.y).toBeCloseTo(1.55, 6);
    expect(rig.camera.fov).toBeCloseTo(36, 6);
  });
});

describe('kicker after the kick', () => {
  it('steps away to the striking foot’s side, clear of the line from the camera to the goal', () => {
    for (const spot of [spotFromDistance(20, 0), spotFromDistance(26, -17)]) {
      for (const curl of [0, 5]) {
        const k = placeKicker(spot, curl);
        const pose = newPose();
        kickerPose(k, 2.6, pose);
        const gl = Math.hypot(spot.x, spot.z);
        // Right of the line from the ball to the goal centre: d × up.
        const rx = spot.z / gl;
        const rz = -spot.x / gl;
        const j = J.pelvis * 3;
        const side = (pose.joints[j]! - spot.x) * rx + (pose.joints[j + 2]! - spot.z) * rz;
        // A right-footed kicker ends on the right, a left-footed one on the left.
        expect(side * (k.leftFooted ? -1 : 1)).toBeGreaterThan(1.2);
        // Standing: feet on the ground, bones their own length.
        expect(pose.joints[J.anL * 3 + 1]!).toBeCloseTo(0.085, 3);
        expect(pose.joints[J.anR * 3 + 1]!).toBeCloseTo(0.085, 3);
        const d = (a: number, b: number) => Math.hypot(pose.joints[a * 3]! - pose.joints[b * 3]!, pose.joints[a * 3 + 1]! - pose.joints[b * 3 + 1]!, pose.joints[a * 3 + 2]! - pose.joints[b * 3 + 2]!);
        expect(d(J.hipR, J.knR)).toBeCloseTo(0.45, 3);
        expect(d(J.knL, J.anL)).toBeCloseTo(0.45, 3);
      }
    }
  });

  it('still starts behind the aiming camera', () => {
    const spot = spotFromDistance(22, -4);
    const pose = newPose();
    kickerPose(placeKicker(spot, 0), -KICKER_RUNUP, pose);
    const rig = new CameraRig();
    rig.setSpot(spot);
    rig.snapBack();
    const gl = Math.hypot(spot.x, spot.z);
    const back = (x: number, z: number) => ((x - spot.x) * spot.x + (z - spot.z) * spot.z) / gl;
    expect(back(pose.joints[J.pelvis * 3]!, pose.joints[J.pelvis * 3 + 2]!)).toBeGreaterThan(back(rig.camera.position.x, rig.camera.position.z));
  });
});
