/**
 * The kicker (spec, "Before the kick": "The simple stylized kicker plays a
 * run-up when the swipe ends, then strikes"). Fully animated, no physics:
 * a short diagonal run-up of four steps, the plant foot beside the ball, the
 * backswing, contact at the strike, and the follow-through.
 *
 * After the follow-through the kicker side-steps to the striking foot's
 * side, the way the run was already carrying them, clear of the line from
 * the camera to the wall and the goal.
 *
 * The animation is a function of the time relative to the strike, so the
 * replay can show it again without recording it. It is laid out in a local
 * frame: origin on the ground under the ball, +z along the run, +x to the
 * runner's right. A right-footed kicker comes in from the left; a ball curled
 * to the right is struck with the left foot, so that kicker comes in from the
 * right (mirrored).
 */
import * as THREE from 'three';
import { type Track, type Track3, sample, sample3 } from './clips';
import { J, type Pose, setJoint, solveMiddle } from './figure';

/** Run-up length the animation is laid out for (s). */
export const KICKER_RUNUP = 1.0;
/** Angle of the run-up off the line to the goal (rad). */
const APPROACH = (32 * Math.PI) / 180;
const ANKLE_Y = 0.085;
const THIGH = 0.45;
const SHIN = 0.45;
const UPPER_ARM = 0.3;
const FOREARM = 0.29;

interface Stance {
  t0: number;
  t1: number;
  x: number;
  z: number;
}

/** Footfalls of the striking foot (right, before mirroring), and its kick swing. */
const STRIKE_STANCES: Stance[] = [
  { t0: -Infinity, t1: -0.97, x: 0.14, z: -4.15 },
  { t0: -0.85, t1: -0.76, x: 0.1, z: -3.25 },
  { t0: -0.42, t1: -0.32, x: 0.12, z: -1.25 },
  { t0: 0.44, t1: 0.95, x: -0.02, z: 0.82 },
  // Side-steps away, out of the view of the wall and the goal.
  { t0: 1.2, t1: 1.62, x: 0.72, z: 0.78 },
  { t0: 1.85, t1: Infinity, x: 1.5, z: 0.7 },
];
const KICK_SWING: Track3 = [
  [-0.32, 0.12, ANKLE_Y, -1.25],
  [-0.2, 0.12, 0.32, -1.0],
  [-0.12, 0.09, 0.5, -0.78],
  [0, 0.04, 0.2, -0.17],
  [0.16, -0.12, 0.72, 0.62],
  [0.32, -0.05, 0.36, 0.86],
  [0.44, -0.02, ANKLE_Y, 0.82],
];
/** Direction the striking foot points during the swing. */
const KICK_TOE: Track3 = [
  [-0.32, 0, -0.2, 1],
  [-0.12, 0, -0.95, -0.3],
  [0, 0.1, -0.55, 0.8],
  [0.16, -0.1, 0.25, 1],
  [0.44, 0, -0.1, 1],
];
/** Footfalls of the plant foot. */
const PLANT_STANCES: Stance[] = [
  { t0: -Infinity, t1: -0.84, x: -0.14, z: -4.15 },
  { t0: -0.64, t1: -0.55, x: -0.1, z: -2.25 },
  { t0: -0.17, t1: 0.55, x: -0.32, z: -0.1 },
  { t0: 0.8, t1: 1.3, x: -0.3, z: 0.92 },
  { t0: 1.55, t1: 1.9, x: 0.42, z: 0.8 },
  { t0: 2.15, t1: Infinity, x: 1.2, z: 0.7 },
];

const PELVIS: Track3 = [
  [-1.0, 0, 0.95, -4.15],
  [-0.97, 0, 0.93, -4.1],
  [-0.85, 0.04, 0.89, -3.45],
  [-0.76, 0.03, 0.92, -3.05],
  [-0.64, -0.03, 0.89, -2.45],
  [-0.55, -0.03, 0.92, -2.05],
  [-0.42, 0.03, 0.88, -1.45],
  [-0.32, 0, 0.91, -1.0],
  [-0.17, -0.12, 0.88, -0.45],
  [0, -0.16, 0.86, -0.3],
  [0.16, -0.12, 0.92, 0.05],
  [0.44, -0.06, 0.9, 0.5],
  [0.75, -0.16, 0.93, 0.8],
  [1.2, 0.2, 0.93, 0.84],
  [1.55, 0.56, 0.93, 0.8],
  [1.9, 0.95, 0.93, 0.76],
  [2.2, 1.32, 0.94, 0.71],
  [2.5, 1.35, 0.96, 0.7],
];
/** Chest relative to the pelvis: lean forward in the run, back and away at the strike. */
const LEAN: Track3 = [
  [-1.0, 0, 0.52, 0.02],
  [-0.9, 0, 0.5, 0.12],
  [-0.3, 0, 0.5, 0.12],
  [-0.12, -0.08, 0.5, 0.02],
  [0, -0.14, 0.48, -0.04],
  [0.16, -0.08, 0.5, 0.06],
  [0.5, -0.02, 0.52, 0.06],
  [1.0, 0, 0.52, 0.02],
];
/** Shoulder twist (rad): positive brings the left shoulder forward. */
const TWIST: Track = [
  [-1.0, 0],
  [-0.85, 0.15],
  [-0.64, -0.15],
  [-0.42, 0.15],
  [-0.17, 0.3],
  [0, 0.15],
  [0.16, -0.2],
  [0.5, 0],
];
/** Hands relative to their shoulders (striking side, then plant side). */
const HAND_STRIKE: Track3 = [
  [-1.0, 0.05, -0.55, 0.05],
  [-0.85, 0.06, -0.42, -0.22],
  [-0.64, -0.05, -0.3, 0.25],
  [-0.42, 0.06, -0.42, -0.22],
  [-0.17, 0.3, -0.35, -0.25],
  [0, 0.2, -0.42, -0.1],
  [0.16, -0.05, -0.35, 0.2],
  [0.5, 0.05, -0.5, 0.05],
  [1.0, 0.05, -0.56, 0.03],
];
const HAND_PLANT: Track3 = [
  [-1.0, -0.05, -0.55, 0.05],
  [-0.85, 0.05, -0.3, 0.25],
  [-0.64, -0.06, -0.42, -0.22],
  [-0.42, 0.05, -0.3, 0.25],
  [-0.17, -0.5, -0.05, 0.15],
  [0, -0.58, 0.02, 0.1],
  [0.16, -0.45, -0.1, 0.05],
  [0.5, -0.1, -0.5, 0.05],
  [1.0, -0.05, -0.56, 0.03],
];

const smooth = (s: number) => s * s * (3 - 2 * s);

/** Ankle of a foot from its footfalls (and, for the striking foot, the kick swing). */
function footAt(stances: Stance[], t: number, out: THREE.Vector3, swing?: Track3): void {
  for (let i = 0; i < stances.length; i++) {
    const s = stances[i]!;
    if (t >= s.t0 && t <= s.t1) {
      out.set(s.x, ANKLE_Y, s.z);
      return;
    }
    const n = stances[i + 1];
    if (n && t > s.t1 && t < n.t0) {
      if (swing && t >= swing[0]![0] && t <= swing[swing.length - 1]![0]) {
        sample3(swing, t, out);
        return;
      }
      const u = (t - s.t1) / (n.t0 - s.t1);
      const e = smooth(u);
      const len = Math.hypot(n.x - s.x, n.z - s.z);
      out.set(s.x + (n.x - s.x) * e, ANKLE_Y + Math.sin(Math.PI * u) * Math.min(0.3, 0.1 + len * 0.1), s.z + (n.z - s.z) * e);
      // Heel kicks up behind early in the swing.
      out.y += 0.12 * Math.sin(Math.PI * Math.min(1, u * 1.6)) * (Math.abs(n.z - s.z) > 0.5 ? 1 : 0);
      return;
    }
  }
}

const L = new THREE.Vector3();
const pelvis = new THREE.Vector3();
const lean = new THREE.Vector3();
const chest = new THREE.Vector3();
const head = new THREE.Vector3();
const right = new THREE.Vector3();
const fwd = new THREE.Vector3(0, 0, 1);
const hip = new THREE.Vector3();
const ankle = new THREE.Vector3();
const toe = new THREE.Vector3();
const knee = new THREE.Vector3();
const sh = new THREE.Vector3();
const hand = new THREE.Vector3();
const pole = new THREE.Vector3();

/** Sideways curl of a launch: positive curls right (Magnus force ω × v̂ along v̂ × up). */
export function launchCurl(v: { x: number; y: number; z: number }, w: { x: number; y: number; z: number }): number {
  const s = Math.hypot(v.x, v.y, v.z) || 1;
  const ux = v.x / s;
  const uy = v.y / s;
  const uz = v.z / s;
  // ω × v̂
  const fx = w.y * uz - w.z * uy;
  const fz = w.x * uy - w.y * ux;
  // Right of v̂ in the horizontal plane: v̂ × up = (−uz, 0, ux).
  const rl = Math.hypot(uz, ux) || 1;
  return (fx * -uz + fz * ux) / rl;
}

/** Where a kicker stands and which foot strikes, for a spot and a shot. */
export interface KickerPlacement {
  /** Ball spot on the ground. */
  x: number;
  z: number;
  /** Unit direction of the run-up in the world (horizontal). */
  runX: number;
  runZ: number;
  /** Strikes with the left foot (the run-up is mirrored). */
  leftFooted: boolean;
}

/**
 * Placement for a spot. `curl` is the shot's sideways curl: positive curls
 * right, which a right-footed kicker would strike with the outside of the
 * foot, so the kicker is left-footed for it.
 */
export function placeKicker(spot: { x: number; z: number }, curl: number): KickerPlacement {
  const leftFooted = curl > 0;
  const gx = -spot.x;
  const gz = -spot.z;
  const gl = Math.hypot(gx, gz) || 1;
  // Right of the goal direction d is d × up = (−d.z, 0, d.x).
  const dx = gx / gl;
  const dz = gz / gl;
  const rx = -dz;
  const rz = dx;
  // Run toward the goal, turned toward the striking foot's side.
  const a = leftFooted ? -APPROACH : APPROACH;
  return { x: spot.x, z: spot.z, runX: dx * Math.cos(a) + rx * Math.sin(a), runZ: dz * Math.cos(a) + rz * Math.sin(a), leftFooted };
}

/** The kicker's pose at time `t` relative to the strike. */
export function kickerPose(place: KickerPlacement, t: number, pose: Pose): void {
  const m = place.leftFooted ? -1 : 1;
  // Local → world: x_l along the run's right, z_l along the run.
  const rx = -place.runZ;
  const rz = place.runX;
  const toWorld = (v: THREE.Vector3) => {
    const x = v.x * m;
    return v.set(place.x + rx * x + place.runX * v.z, v.y, place.z + rz * x + place.runZ * v.z);
  };
  const dirToWorld = (v: THREE.Vector3) => {
    const x = v.x * m;
    return v.set(rx * x + place.runX * v.z, v.y, rz * x + place.runZ * v.z);
  };
  // Joint names flip with the mirror: the striking side is the right before mirroring.
  const S = place.leftFooted ? { sh: J.shL, el: J.elL, ha: J.haL, hip: J.hipL, kn: J.knL, an: J.anL, to: J.toL } : { sh: J.shR, el: J.elR, ha: J.haR, hip: J.hipR, kn: J.knR, an: J.anR, to: J.toR };
  const P = place.leftFooted ? { sh: J.shR, el: J.elR, ha: J.haR, hip: J.hipR, kn: J.knR, an: J.anR, to: J.toR } : { sh: J.shL, el: J.elL, ha: J.haL, hip: J.hipL, kn: J.knL, an: J.anL, to: J.toL };
  const set = (i: number, v: THREE.Vector3) => setJoint(pose, i, v.x, v.y, v.z);

  sample3(PELVIS, t, pelvis);
  sample3(LEAN, t, lean);
  chest.copy(pelvis).add(lean);
  head.copy(chest).addScaledVector(lean.normalize(), 0.25);
  head.z += 0.03;
  const twist = sample(TWIST, t);
  right.set(Math.cos(twist), 0, -Math.sin(twist));

  // World-space pose facing: the run direction, turned by half the twist.
  fwd.set(Math.sin(twist * 0.5), 0, Math.cos(twist * 0.5));
  pose.forward.copy(dirToWorld(fwd)).normalize();

  set(J.pelvis, toWorld(L.copy(pelvis)));
  set(J.chest, toWorld(L.copy(chest)));
  set(J.head, toWorld(L.copy(head)));

  // Legs (local frame, then to world).
  for (const [side, j] of [
    [1, S],
    [-1, P],
  ] as const) {
    hip.copy(pelvis).addScaledVector(right, side * 0.1);
    hip.y -= 0.04;
    if (side === 1) footAt(STRIKE_STANCES, t, ankle, KICK_SWING);
    else footAt(PLANT_STANCES, t, ankle);
    if (side === 1 && t >= -0.32 && t <= 0.44) sample3(KICK_TOE, t, toe);
    else toe.set(0, -0.15, 1);
    toe.normalize();
    pole.set(side * 0.15, -0.35, 1);
    toWorld(hip);
    toWorld(ankle);
    dirToWorld(pole);
    solveMiddle(hip, ankle, THIGH, SHIN, pole.normalize(), knee);
    set(j.hip, hip);
    set(j.kn, knee);
    set(j.an, ankle);
    dirToWorld(toe);
    L.copy(ankle).addScaledVector(toe, 0.17);
    L.y = Math.max(0.03, L.y);
    set(j.to, L);
  }

  // Arms.
  for (const [side, j, track] of [
    [1, S, HAND_STRIKE],
    [-1, P, HAND_PLANT],
  ] as const) {
    sh.copy(chest).addScaledVector(right, side * 0.2);
    sh.y -= 0.05;
    sample3(track, t, hand);
    hand.add(sh);
    pole.set(side * 0.5, -0.3, -0.8);
    toWorld(sh);
    toWorld(hand);
    dirToWorld(pole);
    solveMiddle(sh, hand, UPPER_ARM, FOREARM, pole.normalize(), knee);
    set(j.sh, sh);
    set(j.el, knee);
    set(j.ha, hand);
  }
}
