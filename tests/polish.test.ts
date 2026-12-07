/**
 * Milestone 5: run-up, replay recording and playback, the figures' poses and
 * animation clips, the kicker, auto graphics quality, sounds and the offline
 * service worker. Everything here runs without a browser: no WebGL, no audio
 * device.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { KP } from '../src/actors/keeper';
import { Scene } from '../src/actors/scene';
import { WALL_BODY } from '../src/actors/wall';
import { Sound, contactSound } from '../src/audio/sound';
import { DEFAULT_BALL } from '../src/data/balls';
import { Game } from '../src/game/game';
import { REPLAY_TAIL } from '../src/game/replay';
import type { Spot } from '../src/game/spots';
import { BALL_RADIUS, DT } from '../src/physics/constants';
import { launchFromParams, spotFromDistance } from '../src/physics/launch';
import { KEEPER_DIVE_TRAIL, WALL_GATHER, sample, sample3 } from '../src/render/clips';
import { J, newPose, solveMiddle } from '../src/render/figure';
import { KICKER_RUNUP, kickerPose, launchCurl, placeKicker } from '../src/render/kicker';
import { keeperPose, newKeeperLook, wallPose } from '../src/render/poses';
import { AutoQuality, QUALITY, autoStart } from '../src/render/quality';
import { ReplayPlayer } from '../src/render/replayPlayer';

const REV = 2 * Math.PI;
const joint = (p: ReturnType<typeof newPose>, i: number) => new THREE.Vector3(p.joints[i * 3]!, p.joints[i * 3 + 1]!, p.joints[i * 3 + 2]!);

/** Aims at a point on the goal line from the game's spot (azimuth relative to the goal centre). */
function aimAt(spot: Spot, x: number): number {
  const gl = Math.hypot(spot.x, spot.z);
  const gx = -spot.x / gl;
  const gz = -spot.z / gl;
  const tl = Math.hypot(x - spot.x, spot.z);
  const ux = (x - spot.x) / tl;
  const uz = -spot.z / tl;
  return Math.atan2(ux * -gz + uz * gx, ux * gx + uz * gz);
}

function goalShot(g: Game) {
  // From 20 m central the wall covers the left post: aim inside the right post.
  return { spot: g.spot, speed: 27, elevation: 0.2, azimuth: aimAt(g.spot, 3.0), sidespin: 0, backspin: 8 };
}

function runToEnd(g: Game, frame = 1 / 60): void {
  for (let i = 0; i < 60 * 20 && !(g.flight?.ended ?? true); i++) g.update(frame);
}

describe('run-up', () => {
  it('the kicker runs in before the strike, and the physics starts at the strike', () => {
    const g = new Game(DEFAULT_BALL, { wall: false, keeper: false, difficulty: 'normal' });
    g.runUp = 1;
    const events: string[] = [];
    for (const e of ['kick', 'strike', 'end'] as const) g.on(e, () => events.push(e));
    g.kick(goalShot(g), { power: 0.6, withError: false });
    expect(g.phase).toBe('runup');
    expect(events).toEqual(['kick']);
    for (let i = 0; i < 59; i++) g.update(1 / 60);
    expect(g.phase).toBe('runup');
    expect(g.flight!.steps).toBe(0);
    expect(g.clock()).toBeCloseTo(-1 / 60, 6);
    g.update(1 / 60);
    g.update(1 / 60);
    expect(g.phase).toBe('flying');
    expect(events).toEqual(['kick', 'strike']);
    expect(g.flight!.steps).toBeGreaterThan(0);
  });

  it('does not change the flight: same seed, same result with and without a run-up', () => {
    const results = [0, 1].map((runUp) => {
      const g = new Game(DEFAULT_BALL);
      g.runUp = runUp;
      g.kick(goalShot(g), { power: 0.6, seed: 4242 });
      runToEnd(g);
      return { reason: g.flight!.endReason, t: g.flight!.endTime, p: g.flight!.position };
    });
    expect(results[1]!.reason).toBe(results[0]!.reason);
    expect(results[1]!.t).toBe(results[0]!.t);
    expect(results[1]!.p).toEqual(results[0]!.p);
  });

  it('an instant kick (debug test shots) strikes at once', () => {
    const g = new Game(DEFAULT_BALL);
    g.runUp = 1;
    let struck = 0;
    g.on('strike', () => struck++);
    g.kick(goalShot(g), { power: 0.6, instant: true });
    expect(g.phase).toBe('flying');
    expect(struck).toBe(1);
  });
});

describe('replay recording', () => {
  function recordedGoal() {
    const g = new Game(DEFAULT_BALL, { wall: true, keeper: true, difficulty: 'easy' });
    g.recordReplays = true;
    for (let seed = 1; seed < 40; seed++) {
      g.reset();
      g.kick(goalShot(g), { power: 0.6, seed, withError: false });
      runToEnd(g);
      if (g.flight!.endReason === 'goal') return g;
    }
    throw new Error('no goal');
  }

  it('records every physics step from the strike, then stops after the goal', () => {
    const g = recordedGoal();
    const rec = g.replay!;
    const f = g.flight!;
    expect(rec.complete).toBe(true);
    expect(rec.steps).toBeLessThanOrEqual(f.samples.length);
    expect(rec.duration).toBeGreaterThanOrEqual(Math.min(f.t, f.endTime + REPLAY_TAIL) - 2 * DT);
    // Step 0 is the strike: the launch spin.
    expect(rec.spinData[0]).toBeCloseTo(f.launch.spin.x, 3);
    // Wall (15 points) and keeper (9 points) per step.
    expect(rec.rigPoints).toEqual([15, 9]);
    expect(rec.rigStrideFloats).toBe(24 * 3);
    expect(rec.net.length).toBeGreaterThan(1);
  });

  it('plays the side angle, then behind the goal, reading the recorded states', () => {
    const g = recordedGoal();
    const rec = g.replay!;
    const p = new ReplayPlayer(rec, g.spot);
    expect(p.segments.map((s) => s.angle)).toEqual(['side', 'behindGoal']);
    expect(p.segments[0]!.t0).toBeLessThan(0);
    const tc = rec.flight.crossing!.t;
    expect(p.segments[1]!.t0).toBeLessThan(tc);
    expect(p.segments[1]!.t1).toBeGreaterThan(tc);
    // Before the strike the ball is on the spot; at step k it is at sample k.
    expect(p.frame.ball.y).toBeCloseTo(BALL_RADIUS, 6);
    let real = 0;
    const angles = new Set<string>();
    while (p.update(1 / 60)) {
      real += 1 / 60;
      angles.add(p.angle);
      const k = Math.round(p.frame.t / DT);
      if (Math.abs(p.frame.t / DT - k) < 1e-6 && k > 0 && k < rec.steps) {
        const s = rec.flight.samples[k]!.p;
        expect(p.frame.ball.distanceTo(new THREE.Vector3(s.x, s.y, s.z))).toBeLessThan(1e-6);
      }
      const cam = p.camera(1 / 60);
      expect(Number.isFinite(cam.pos.x + cam.target.z)).toBe(true);
    }
    expect([...angles]).toEqual(['side', 'behindGoal']);
    // A typical goal replays in a few seconds.
    expect(real).toBeGreaterThan(3);
    expect(real).toBeLessThan(9);
  });
});

describe('clips', () => {
  it('hold their end values and pass through their keys', () => {
    expect(sample(WALL_GATHER, -5)).toBe(0);
    expect(sample(WALL_GATHER, 5)).toBe(0);
    expect(sample(WALL_GATHER, -0.06)).toBeCloseTo(0.11, 9);
    expect(sample(KEEPER_DIVE_TRAIL, 0.4)).toBeCloseTo(0.85, 9);
    const out = { x: 0, y: 0, z: 0 };
    sample3(
      [
        [0, 1, 2, 3],
        [1, 4, 5, 6],
      ],
      1,
      out,
    );
    expect(out).toEqual({ x: 4, y: 5, z: 6 });
  });
});

describe('figures', () => {
  it('two-bone IK keeps both bone lengths and lands on the target', () => {
    const a = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Vector3(0.2, 0.2, 0.3);
    const m = solveMiddle(a, c, 0.45, 0.45, new THREE.Vector3(0, 0, 1), new THREE.Vector3());
    expect(m.distanceTo(a)).toBeCloseTo(0.45, 6);
    expect(m.distanceTo(c)).toBeCloseTo(0.45, 6);
    // Bends toward the pole.
    expect(m.z).toBeGreaterThan(0.15);
  });

  it('wall players stand on their capsules, face the ball and tuck their feet in the air', () => {
    const spot = spotFromDistance(20, 0);
    const scene = new Scene(spot, { wall: true, keeper: false, difficulty: 'normal' }, 11);
    const wall = scene.wall!;
    const p0 = wall.players[0]!;
    const pose = newPose();
    wallPose(wall.rig.pts, 0, p0, spot, -2, pose);
    const head = joint(pose, J.head);
    expect(head.distanceTo(new THREE.Vector3(p0.x, WALL_BODY.headY, p0.z))).toBeLessThan(1e-6);
    expect(joint(pose, J.anL).y).toBeCloseTo(0.085, 6);
    expect(pose.forward.z).toBeGreaterThan(0.9);
    // Mid-jump: feet off the ground and drawn up (knees bent).
    const t = p0.jumpDelay + 0.2;
    wall.step(t);
    wallPose(wall.rig.pts, 0, p0, spot, t, pose);
    const hip = joint(pose, J.hipL);
    const ankle = joint(pose, J.anL);
    expect(ankle.y).toBeGreaterThan(0.15);
    expect(hip.distanceTo(ankle)).toBeLessThan(0.86);
  });

  it("the keeper's hands are the rig's hands, and a dive folds the trailing leg", () => {
    const spot = spotFromDistance(20, 0);
    const scene = new Scene(spot, { wall: false, keeper: true, difficulty: 'hard' }, 3);
    const k = scene.keeper!;
    const pose = newPose();
    const look = newKeeperLook();
    keeperPose(k.rig.pts, 0, spot, 0.5, look, pose);
    const rigHand = (i: number) => new THREE.Vector3(k.rig.pts[i * 3]!, k.rig.pts[i * 3 + 1]!, k.rig.pts[i * 3 + 2]!);
    // The rig's "L" hand is on the keeper's right (the keeper faces the field).
    expect(joint(pose, J.haR).distanceTo(rigHand(KP.handL))).toBeLessThan(1e-6);
    expect(joint(pose, J.haL).distanceTo(rigHand(KP.handR))).toBeLessThan(1e-6);
    expect(pose.forward.z).toBeGreaterThan(0.8);
    // A ball to the top corner: step the keeper through a dive.
    const ball = new Float64Array(10);
    const launch = launchFromParams({ spot, speed: 26, elevation: 0.16, azimuth: 0.15, sidespin: 0, backspin: 0 });
    ball.set([launch.position.x, launch.position.y, launch.position.z, launch.velocity.x, launch.velocity.y, launch.velocity.z, 0, 0, 0, 0]);
    let dived = false;
    for (let s = 1; s < 240; s++) {
      const t = s * DT;
      for (let i = 0; i < 3; i++) ball[i] = ball[i]! + ball[i + 3]! * DT;
      k.step(t, ball, null);
      keeperPose(k.rig.pts, 0, spot, t, look, pose);
      if (look.diveStart !== null && t - look.diveStart > 0.3) {
        dived = true;
        break;
      }
    }
    expect(dived).toBe(true);
    const trail = look.diveSide > 0 ? 'L' : 'R';
    const lead = trail === 'L' ? 'R' : 'L';
    const legLen = (s: 'L' | 'R') => joint(pose, s === 'L' ? J.hipL : J.hipR).distanceTo(joint(pose, s === 'L' ? J.anL : J.anR));
    expect(legLen(trail)).toBeLessThan(legLen(lead));
  });
});

describe('kicker', () => {
  const spot = spotFromDistance(22, -4);

  it('starts out of the aiming view, behind the camera', () => {
    const k = placeKicker(spot, 0);
    const pose = newPose();
    kickerPose(k, -KICKER_RUNUP, pose);
    const pelvis = joint(pose, J.pelvis);
    // Distance behind the ball along the line to the goal (the camera is 3.4 m back).
    const gl = Math.hypot(spot.x, spot.z);
    const back = ((pelvis.x - spot.x) * spot.x + (pelvis.z - spot.z) * spot.z) / gl;
    expect(back).toBeGreaterThan(3.4);
  });

  it('meets the ball with the striking foot at the strike, the plant foot beside it', () => {
    for (const curl of [0, 5]) {
      const k = placeKicker(spot, curl);
      const pose = newPose();
      kickerPose(k, 0, pose);
      const ball = new THREE.Vector3(spot.x, BALL_RADIUS, spot.z);
      const [an, to, plant] = k.leftFooted ? [J.anL, J.toL, J.anR] : [J.anR, J.toR, J.anL];
      // The instep (between ankle and toe) touches the ball.
      const instep = joint(pose, an).lerp(joint(pose, to), 0.6);
      expect(instep.distanceTo(ball)).toBeLessThan(BALL_RADIUS + 0.08);
      const p = joint(pose, plant);
      expect(p.y).toBeCloseTo(0.085, 6);
      expect(Math.hypot(p.x - ball.x, p.z - ball.z)).toBeLessThan(0.45);
      // Bones keep their lengths (no stretching) at the strike.
      expect(joint(pose, J.hipR).distanceTo(joint(pose, J.knR))).toBeCloseTo(0.45, 3);
    }
  });

  it('is left-footed for a ball curled to the right, and the run-up is mirrored', () => {
    const r = placeKicker(spot, 0);
    const l = placeKicker(spot, 3);
    expect(r.leftFooted).toBe(false);
    expect(l.leftFooted).toBe(true);
    // Each runs toward the goal, turned to its own side.
    const gx = -spot.x / Math.hypot(spot.x, spot.z);
    const gz = -spot.z / Math.hypot(spot.x, spot.z);
    expect(r.runX * gx + r.runZ * gz).toBeCloseTo(l.runX * gx + l.runZ * gz, 9);
    const side = (p: typeof r) => p.runX * -gz + p.runZ * gx;
    expect(side(r)).toBeGreaterThan(0);
    expect(side(l)).toBeLessThan(0);
  });

  it('reads the curl of a launch: sidespin to the right curls right', () => {
    const right = launchFromParams({ spot, speed: 25, elevation: 0.2, azimuth: 0, sidespin: 8 * REV, backspin: 0 });
    const left = launchFromParams({ spot, speed: 25, elevation: 0.2, azimuth: 0, sidespin: -8 * REV, backspin: 0 });
    expect(launchCurl(right.velocity, right.spin)).toBeGreaterThan(0);
    expect(launchCurl(left.velocity, left.spin)).toBeLessThan(0);
  });
});

describe('auto graphics quality', () => {
  it('steps down when frames run slow, after the warm-up', () => {
    const q = new AutoQuality('high');
    let change = null;
    for (let i = 0; i < 400 && !change; i++) change = q.sample(1 / 40);
    expect(change).toBe('medium');
    expect(q.level).toBe('medium');
  });

  it('ignores stalls (tab switches) and holds a steady 60 fps', () => {
    const q = new AutoQuality('medium');
    for (let i = 0; i < 2000; i++) expect(q.sample(i % 50 === 0 ? 2 : 1 / 60)).toBeNull();
    expect(q.level).toBe('medium');
  });

  it('tries a level up after a long run of fast frames, but never one that failed', () => {
    const q = new AutoQuality('medium');
    /** Feeds frames of `dt` until the level changes (or `n` frames pass). */
    const until = (dt: number, n: number) => {
      for (let i = 0; i < n; i++) {
        const c = q.sample(dt);
        if (c) return c;
      }
      return null;
    };
    expect(until(1 / 120, 3000)).toBe('high');
    expect(until(1 / 35, 400)).toBe('medium');
    expect(until(1 / 120, 5000)).toBeNull();
    expect(q.level).toBe('medium');
  });

  it('starts at Medium on a phone, and Low drops real-time shadows', () => {
    expect(autoStart(true)).toBe('medium');
    expect(autoStart(false)).toBe('high');
    expect(QUALITY.low.shadows).toBe(false);
    expect(QUALITY.high.maxPixelRatio).toBeGreaterThan(QUALITY.medium.maxPixelRatio);
  });
});

describe('sounds', () => {
  it('maps contacts to sounds', () => {
    expect(contactSound('ground')).toBe('grass');
    expect(contactSound('post')).toBe('post');
    expect(contactSound('bar')).toBe('post');
    expect(contactSound('net')).toBe('net');
    expect(contactSound('wall', 'wallBody')).toBe('body');
    expect(contactSound('keeper', 'hand')).toBe('glove');
    expect(contactSound('keeper', 'torso')).toBe('body');
  });

  it('respects the sound setting: off never starts audio', () => {
    const s = new Sound(false);
    s.unlock();
    s.strike(30);
    s.whistle();
    expect((s as unknown as { ctx: unknown }).ctx).toBeNull();
    s.setEnabled(true);
    expect(s.enabled).toBe(true);
    // No audio device in tests: playing is a no-op, never an error.
    expect(() => s.net(20)).not.toThrow();
  });
});

describe('offline service worker', () => {
  it('has the placeholders the build fills with the file list and version', () => {
    const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
    expect(sw).toContain("const VERSION = 'dev';");
    expect(sw).toContain('const PRECACHE = [];');
    const manifest = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8')) as {
      orientation: string;
      display: string;
      icons: { sizes: string; purpose: string }[];
    };
    expect(manifest.orientation).toBe('landscape');
    expect(manifest.display).toBe('fullscreen');
    const sizes = manifest.icons.map((i) => i.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
    expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  });
});
