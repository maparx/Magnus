/**
 * Figure poses for the wall players and the keeper, fitted to their physics
 * rigs (milestone 5). The rig decides where the body is; these functions add
 * the joints the rig does not have (elbows, knees, ankles, toes) and the
 * short clips from clips.ts. Visual only: nothing here moves a capsule.
 */
import * as THREE from 'three';
import { G } from '../physics/constants';
import { KP } from '../actors/keeper';
import { WALL_BODY, type WallPlayer } from '../actors/wall';
import {
  KEEPER_DIVE_LEAD,
  KEEPER_DIVE_TRAIL,
  KEEPER_HOP,
  KEEPER_SINK,
  WALL_GATHER,
  WALL_LAND,
  WALL_TUCK,
  sample,
} from './clips';
import { J, type Pose, setJoint, solveMiddle } from './figure';

const UP = new THREE.Vector3(0, 1, 0);
const THIGH = 0.45;
const SHIN = 0.45;
const UPPER_ARM = 0.3;
const FOREARM = 0.29;
const ANKLE_Y = 0.085;

const v = () => new THREE.Vector3();
const pelvis = v();
const chest = v();
const head = v();
const right = v();
const fwd = v();
const up = v();
const tmpA = v();
const tmpB = v();
const tmpC = v();
const pole = v();
const hip = v();
const ankle = v();
const knee = v();

function put(pose: Pose, i: number, p: THREE.Vector3): void {
  setJoint(pose, i, p.x, p.y, p.z);
}

/** Leg from hip to ankle with the knee bent toward `kneeDir`, and the toe ahead along `toeDir`. */
function leg(pose: Pose, side: 'L' | 'R', hipP: THREE.Vector3, ankleP: THREE.Vector3, kneeDir: THREE.Vector3, toeDir: THREE.Vector3): void {
  const [h, k, a, t] = side === 'L' ? [J.hipL, J.knL, J.anL, J.toL] : [J.hipR, J.knR, J.anR, J.toR];
  solveMiddle(hipP, ankleP, THIGH, SHIN, kneeDir, knee);
  put(pose, h, hipP);
  put(pose, k, knee);
  put(pose, a, ankleP);
  tmpC.copy(ankleP).addScaledVector(toeDir, 0.17);
  tmpC.y = Math.max(0.03, tmpC.y - 0.02);
  put(pose, t, tmpC);
}

/** Arm from shoulder to hand with the elbow toward `elbowDir`. */
function arm(pose: Pose, side: 'L' | 'R', sh: THREE.Vector3, hand: THREE.Vector3, elbowDir: THREE.Vector3): void {
  const [s, e, h] = side === 'L' ? [J.shL, J.elL, J.haL] : [J.shR, J.elR, J.haR];
  solveMiddle(sh, hand, UPPER_ARM, FOREARM, elbowDir, knee);
  put(pose, s, sh);
  put(pose, e, knee);
  put(pose, h, hand);
}

// -----------------------------------------------------------------------------
// Wall

/**
 * A wall player from the rig's three points (feet, shoulders, head; the
 * points are at `pts[base..base+9]`), facing the ball. `t` is the time
 * relative to the strike (negative in the run-up).
 */
export function wallPose(pts: ArrayLike<number>, base: number, player: WallPlayer, spot: { x: number; z: number }, t: number, pose: Pose): void {
  const px = pts[base]!;
  const pz = pts[base + 2]!;
  const lift = pts[base + 1]! - WALL_BODY.bottom;
  fwd.set(spot.x - px, 0, spot.z - pz).normalize();
  right.crossVectors(fwd, UP);
  pose.forward.copy(fwd);

  // Clip time: relative to this player's take-off.
  const tau = t - player.jumpDelay;
  const air = (2 * Math.sqrt(2 * G * player.jumpHeight)) / G;
  let crouch = 0;
  let tuck = 0;
  if (tau < 0.06) crouch = sample(WALL_GATHER, tau);
  if (tau > 0 && tau < air) tuck = sample(WALL_TUCK, tau / air);
  if (tau >= air) crouch = sample(WALL_LAND, tau - air);

  pelvis.set(px, 0.97 + lift - crouch, pz);
  chest.set(px, 1.47 + lift - crouch * 0.6, pz).addScaledVector(fwd, crouch * 0.4);
  head.set(pts[base + 6]!, pts[base + 7]! - crouch * 0.6, pts[base + 8]!).addScaledVector(fwd, crouch * 0.45);
  put(pose, J.pelvis, pelvis);
  put(pose, J.chest, chest);
  put(pose, J.head, head);

  // Hands cover the groin, as a wall does; elbows out.
  for (const s of [-1, 1] as const) {
    const sideName = s < 0 ? 'L' : 'R';
    tmpA.copy(chest).addScaledVector(right, s * 0.2).addScaledVector(UP, -0.05);
    tmpB.copy(pelvis).addScaledVector(fwd, 0.17).addScaledVector(right, -s * 0.035).addScaledVector(UP, -0.04 + s * 0.03);
    pole.copy(right).multiplyScalar(s).addScaledVector(fwd, 0.4).addScaledVector(UP, -0.4);
    arm(pose, sideName, tmpA, tmpB, pole);
  }

  // Legs together; in the air the feet come up under the body.
  for (const s of [-1, 1] as const) {
    hip.copy(pelvis).addScaledVector(right, s * 0.09).addScaledVector(UP, -0.04);
    ankle.set(px, Math.max(ANKLE_Y, lift + ANKLE_Y + tuck), pz).addScaledVector(right, s * 0.1).addScaledVector(fwd, -tuck * 0.4);
    pole.copy(fwd).addScaledVector(right, s * 0.15);
    tmpA.copy(fwd);
    tmpA.y = -Math.min(0.9, tuck * 4 + (lift > 0.02 ? 0.4 : 0));
    tmpA.normalize();
    leg(pose, s < 0 ? 'L' : 'R', hip, ankle, pole, tmpA);
  }
}

// -----------------------------------------------------------------------------
// Keeper

/** Per-keeper visual memory: when the current dive started. */
export interface KeeperLook {
  diveStart: number | null;
  diveSide: number;
  lastT: number;
}

export function newKeeperLook(): KeeperLook {
  return { diveStart: null, diveSide: 0, lastT: -Infinity };
}

const DIVE_TILT = 0.42;
const DIVE_END_TILT = 0.2;

/**
 * The keeper from the rig's nine points (at `pts[base..]`), facing the
 * ball's spot. Adds the split step as the kicker strikes and, once the body
 * tilts into a dive, the dive clip on the legs.
 */
export function keeperPose(pts: ArrayLike<number>, base: number, spot: { x: number; z: number }, t: number, look: KeeperLook, pose: Pose): void {
  const p = (i: number, out: THREE.Vector3) => out.set(pts[base + i * 3]!, pts[base + i * 3 + 1]!, pts[base + i * 3 + 2]!);
  if (t < look.lastT) {
    look.diveStart = null;
    look.diveSide = 0;
  }
  look.lastT = t;

  p(KP.hip, pelvis);
  p(KP.chest, chest);
  p(KP.head, head);
  up.subVectors(chest, pelvis).normalize();
  // The rig's "L" points are on the keeper's right (the keeper faces the field).
  p(KP.shoulderL, tmpA);
  p(KP.shoulderR, tmpB);
  right.subVectors(tmpA, tmpB);
  if (right.lengthSq() < 1e-6) right.set(-1, 0, 0);
  right.normalize();
  fwd.crossVectors(up, right).normalize();
  // Face the ball a little more: blend toward the spot direction.
  tmpC.set(spot.x - pelvis.x, 0, spot.z - pelvis.z).normalize();
  if (fwd.dot(tmpC) < 0.2) fwd.copy(tmpC);
  pose.forward.copy(fwd);

  // Split step before the strike (whole body hops; knees sink around it).
  const hop = t < 0.05 ? sample(KEEPER_HOP, t) : 0;
  const sink = t < 0.25 ? sample(KEEPER_SINK, t) : 0;
  const upright = up.y > 0.9;
  const lower = upright ? sink : 0;

  // Dive: the body axis well off vertical.
  const tilt = Math.acos(Math.min(1, Math.max(-1, up.y)));
  if (look.diveStart === null && tilt > DIVE_TILT) {
    look.diveStart = t;
    look.diveSide = Math.sign(up.x * right.x + up.z * right.z) || 1;
  } else if (look.diveStart !== null && tilt < DIVE_END_TILT) look.diveStart = null;
  const diveT = look.diveStart === null ? -1 : t - look.diveStart;
  const trailBend = diveT >= 0 ? sample(KEEPER_DIVE_TRAIL, diveT) : 0;
  const leadBend = diveT >= 0 ? sample(KEEPER_DIVE_LEAD, diveT) : 0;

  pelvis.y += hop - lower;
  chest.y += hop - lower * 0.8;
  head.y += hop - lower * 0.8;
  put(pose, J.pelvis, pelvis);
  tmpC.copy(chest).addScaledVector(up, 0.03);
  put(pose, J.chest, tmpC);
  put(pose, J.head, head);

  // Arms: rig shoulders and hands; elbows out, back and down.
  const sides: ['L' | 'R', number, number, number][] = [
    ['R', KP.shoulderL, KP.handL, 1],
    ['L', KP.shoulderR, KP.handR, -1],
  ];
  for (const [name, si, hi, s] of sides) {
    p(si, tmpA).addScaledVector(up, -0.035);
    tmpA.y += hop - lower * 0.8;
    p(hi, tmpB);
    tmpB.y += upright ? hop - lower * 0.6 : 0;
    pole.copy(right).multiplyScalar(s * 0.8).addScaledVector(fwd, -0.5).addScaledVector(up, -0.4);
    arm(pose, name, tmpA, tmpB, pole);
  }

  // Legs: rig feet as ankles; knees forward. In a dive the trailing leg folds.
  const legs: ['L' | 'R', number, number][] = [
    ['R', KP.footL, 1],
    ['L', KP.footR, -1],
  ];
  for (const [name, fi, s] of legs) {
    hip.copy(pelvis).addScaledVector(right, s * 0.1).addScaledVector(up, -0.03);
    p(fi, ankle);
    ankle.y += hop;
    const trailing = look.diveSide !== 0 && s !== look.diveSide;
    const bend = diveT >= 0 ? (trailing ? trailBend : leadBend * 0.3) : 0;
    if (bend > 0) {
      ankle.lerp(hip, bend * 0.5).addScaledVector(fwd, -0.22 * bend);
    }
    pole.copy(fwd).addScaledVector(up, 0.1).addScaledVector(right, s * 0.2);
    tmpA.copy(fwd).addScaledVector(up, -0.2).normalize();
    leg(pose, name, hip, ankle, pole, tmpA);
  }
}
