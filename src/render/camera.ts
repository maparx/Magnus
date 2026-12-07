/**
 * Camera: behind the ball, facing the goal, so the swipe's aim is relative to
 * that view. Dragging outside the ball inset orbits the camera around the
 * ball to look at the scene; touching the inset snaps it back.
 *
 * Aiming view: 3.4 m behind the ball at head height, with a moderate field of
 * view tilted down just far enough to keep the ball at the bottom of the
 * screen. That puts the goal, the wall and the keeper in the upper middle of
 * a phone screen at a readable size, instead of a wide view that is half sky.
 *
 * Kick view: once the swipe ends the aim no longer depends on the view, so
 * the camera cranes back and up for the run-up, to look over the kicker's
 * head: the kicker, the ball's whole flight and the goal stay in view. It
 * follows the ball part of the way in flight and holds that view until the
 * ball is placed again. Replays take the camera over with their own angles
 * (`override`).
 */
import * as THREE from 'three';
import { BALL_RADIUS, GOAL } from '../physics/constants';

const DEG = Math.PI / 180;
/** Vertical field of view (degrees). */
const FOV = 36;
/** Aiming view: metres behind the ball and above the ground. */
const BEHIND = 3.4;
const HEIGHT = 1.55;
/** Where the ball sits in the aiming view: share of the way from the screen centre to its bottom edge. */
const BALL_SCREEN = 0.86;
/** Downward tilt of the aiming view that puts the ball there (rad). */
const AIM_PITCH = Math.atan((HEIGHT - BALL_RADIUS) / BEHIND) - Math.atan(BALL_SCREEN * Math.tan((FOV / 2) * DEG));
/**
 * Kick view: high enough that the line of sight to the foot of the goal
 * clears the kicker's head from every spot (18 m and out).
 */
const KICK_BEHIND = 9;
const KICK_HEIGHT = 3.3;
const KICK_PITCH = 6 * DEG;
/** Narrower than the aiming view, so the goal stays as large from farther back. */
const KICK_FOV = 30;
/** The goal centre, which the view turns toward. */
const GOAL_CENTRE = new THREE.Vector3(0, GOAL.height * 0.45, 0);
const YAW_LIMIT = 110 * DEG;
const PITCH_MIN = -8 * DEG;
const PITCH_MAX = 55 * DEG;
/** Radians of orbit per CSS pixel dragged. */
const DRAG_GAIN = 0.005;

/** Fixed views of the goal for checking contacts in slow motion (debug overlay). */
export const GOAL_VIEWS = {
  front: { pos: new THREE.Vector3(2.2, 1.5, 6.5), target: new THREE.Vector3(0, 1.1, -1) },
  side: { pos: new THREE.Vector3(8.5, 1.4, -0.8), target: new THREE.Vector3(0, 1.1, -0.8) },
  behind: { pos: new THREE.Vector3(1.5, 2.2, -7.5), target: new THREE.Vector3(0, 1.0, -0.5) },
} as const;
export type CameraView = 'ball' | keyof typeof GOAL_VIEWS;
/** The fixed goal views keep the wide field of view they were placed for. */
const GOAL_VIEW_FOV = 50;

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.05, 400);
  private spot = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private targetYaw = 0;
  private targetPitch = 0;
  private view: CameraView = 'ball';
  /** Crane back and up to the kick view (0–1) and its target. */
  private pull = 0;
  private pullTarget = 0;
  /** Share of the look target taken by the ball in flight, and the ball. */
  private follow = 0;
  private followTarget = 0;
  private ball = new THREE.Vector3();
  private override: { pos: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null;
  // Scratch vectors, so a frame allocates nothing.
  private toGoal = new THREE.Vector3();
  private back = new THREE.Vector3();
  private pos = new THREE.Vector3();
  private aim = new THREE.Vector3();
  private ahead = new THREE.Vector3();

  /** Switches between the view behind the ball and a fixed view of the goal. */
  setView(view: CameraView): void {
    this.view = view;
    this.apply();
  }

  setSpot(spot: { x: number; z: number }): void {
    this.spot.set(spot.x, 0, spot.z);
  }

  /** Back to the view behind the ball (instant). */
  snapBack(): void {
    this.yaw = this.pitch = this.targetYaw = this.targetPitch = 0;
    this.pull = this.pullTarget = this.follow = this.followTarget = 0;
    this.apply();
  }

  /** Crane to the kick view (true) or ease back to the aiming view (false). */
  setPull(on: boolean): void {
    this.pullTarget = on ? 1 : 0;
  }

  /** Follow the ball in flight with part of the view, or stop (null). */
  setFollow(ball: { x: number; y: number; z: number } | null): void {
    if (ball) this.ball.set(ball.x, ball.y, ball.z);
    this.followTarget = ball ? 0.45 : 0;
  }

  /** Replay angles: a fixed position and target, or null to give the camera back. */
  setOverride(pos: THREE.Vector3 | null, target?: THREE.Vector3, fov = FOV): void {
    if (!pos || !target) {
      this.override = null;
      this.apply();
      return;
    }
    this.override = { pos, target, fov };
    this.apply();
  }

  /** Free look: orbit by a drag of (dx, dy) CSS pixels. */
  look(dx: number, dy: number): void {
    this.targetYaw = Math.max(-YAW_LIMIT, Math.min(YAW_LIMIT, this.targetYaw - dx * DRAG_GAIN));
    this.targetPitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, this.targetPitch + dy * DRAG_GAIN));
  }

  get lookingAround(): boolean {
    return Math.abs(this.targetYaw) > 1e-3 || Math.abs(this.targetPitch) > 1e-3;
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt * 14);
    this.yaw += (this.targetYaw - this.yaw) * k;
    this.pitch += (this.targetPitch - this.pitch) * k;
    const k2 = 1 - Math.exp(-dt * 3);
    this.pull += (this.pullTarget - this.pull) * k2;
    this.follow += (this.followTarget - this.follow) * (1 - Math.exp(-dt * 2.5));
    this.apply();
  }

  private setFov(fov: number): void {
    if (Math.abs(this.camera.fov - fov) < 1e-3) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private apply(): void {
    const o = this.override;
    if (o) {
      this.setFov(o.fov);
      this.camera.position.copy(o.pos);
      this.camera.lookAt(o.target);
      return;
    }
    if (this.view !== 'ball') {
      const v = GOAL_VIEWS[this.view];
      this.setFov(GOAL_VIEW_FOV);
      this.camera.position.copy(v.pos);
      this.camera.lookAt(v.target);
      return;
    }
    const { toGoal, back, pos, aim, ahead } = this;
    const pull = this.pull;
    this.setFov(FOV + (KICK_FOV - FOV) * pull);
    toGoal.set(GOAL_CENTRE.x - this.spot.x, 0, GOAL_CENTRE.z - this.spot.z);
    const goalDist = toGoal.length();
    toGoal.normalize();
    // Base pose behind the ball; orbit it around the ball by yaw and pitch.
    const behind = BEHIND + (KICK_BEHIND - BEHIND) * pull;
    back.copy(toGoal).multiplyScalar(-behind).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.yaw);
    const h = HEIGHT + (KICK_HEIGHT - HEIGHT) * pull + Math.sin(this.pitch) * BEHIND * 1.5;
    pos.set(this.spot.x + back.x * Math.cos(this.pitch), Math.max(0.3, h), this.spot.z + back.z * Math.cos(this.pitch));
    this.camera.position.copy(pos);
    // Straight ahead toward the goal, tilted down: the point at the goal's distance.
    const tilt = AIM_PITCH + (KICK_PITCH - AIM_PITCH) * pull;
    const reach = behind + goalDist;
    aim.copy(pos).addScaledVector(toGoal, reach);
    aim.y = pos.y - Math.tan(tilt) * reach;
    if (this.yaw === 0 && this.pitch === 0) {
      if (this.follow > 1e-3) aim.lerp(this.ball, this.follow);
      this.camera.lookAt(aim);
    } else {
      // While looking around, aim past the ball in the orbit direction, blending toward the goal.
      const r = Math.hypot(back.x, back.z);
      ahead.set(this.spot.x - (back.x / r) * 20, 0.6, this.spot.z - (back.z / r) * 20);
      const blend = Math.min(1, Math.abs(this.yaw) / 0.6);
      ahead.lerp(aim, 1 - blend);
      this.camera.lookAt(ahead);
    }
  }
}
