/**
 * Camera: behind the ball, looking at the goal centre, so the swipe's aim is
 * relative to that view. Dragging outside the ball inset orbits the camera
 * around the ball to look at the scene; touching the inset snaps it back.
 *
 * Once the swipe ends the aim no longer depends on the view, so the camera
 * eases back and up a little for the run-up, and follows the ball partly in
 * flight. Replays take the camera over with their own angles (`override`).
 */
import * as THREE from 'three';
import { GOAL } from '../physics/constants';

const BEHIND = 3.4; // m behind the ball
const HEIGHT = 1.55; // m above the ground
const LOOK_AT = new THREE.Vector3(0, GOAL.height * 0.45, 0);
const YAW_LIMIT = (110 * Math.PI) / 180;
const PITCH_MIN = (-8 * Math.PI) / 180;
const PITCH_MAX = (55 * Math.PI) / 180;
/** Radians of orbit per CSS pixel dragged. */
const DRAG_GAIN = 0.005;

/** Fixed views of the goal for checking contacts in slow motion (debug overlay). */
export const GOAL_VIEWS = {
  front: { pos: new THREE.Vector3(2.2, 1.5, 6.5), target: new THREE.Vector3(0, 1.1, -1) },
  side: { pos: new THREE.Vector3(8.5, 1.4, -0.8), target: new THREE.Vector3(0, 1.1, -0.8) },
  behind: { pos: new THREE.Vector3(1.5, 2.2, -7.5), target: new THREE.Vector3(0, 1.0, -0.5) },
} as const;
export type CameraView = 'ball' | keyof typeof GOAL_VIEWS;

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 400);
  private spot = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private targetYaw = 0;
  private targetPitch = 0;
  private view: CameraView = 'ball';
  /** Pull back for the run-up (0–1) and its target. */
  private pull = 0;
  private pullTarget = 0;
  /** Share of the look target taken by the ball in flight, and the ball. */
  private follow = 0;
  private followTarget = 0;
  private ball = new THREE.Vector3();
  private override: { pos: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null;
  private readonly baseFov = 50;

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

  /** Ease back for the run-up (true) or back to the aiming view (false). */
  setPull(on: boolean): void {
    this.pullTarget = on ? 1 : 0;
  }

  /** Follow the ball in flight with part of the view, or stop (null). */
  setFollow(ball: { x: number; y: number; z: number } | null): void {
    if (ball) this.ball.set(ball.x, ball.y, ball.z);
    this.followTarget = ball ? 0.45 : 0;
  }

  /** Replay angles: a fixed position and target, or null to give the camera back. */
  setOverride(pos: THREE.Vector3 | null, target?: THREE.Vector3, fov = this.baseFov): void {
    if (!pos || !target) {
      this.override = null;
      if (this.camera.fov !== this.baseFov) {
        this.camera.fov = this.baseFov;
        this.camera.updateProjectionMatrix();
      }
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

  private apply(): void {
    const o = this.override;
    if (o) {
      if (this.camera.fov !== o.fov) {
        this.camera.fov = o.fov;
        this.camera.updateProjectionMatrix();
      }
      this.camera.position.copy(o.pos);
      this.camera.lookAt(o.target);
      return;
    }
    if (this.view !== 'ball') {
      const v = GOAL_VIEWS[this.view];
      this.camera.position.copy(v.pos);
      this.camera.lookAt(v.target);
      return;
    }
    const toGoal = new THREE.Vector3(LOOK_AT.x - this.spot.x, 0, LOOK_AT.z - this.spot.z).normalize();
    // Base pose behind the ball; orbit it around the ball by yaw and pitch.
    const back = toGoal.clone().multiplyScalar(-BEHIND);
    back.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const r = Math.hypot(back.x, back.z);
    const h = HEIGHT + Math.sin(this.pitch) * BEHIND * 1.5;
    const pos = new THREE.Vector3(this.spot.x + back.x * Math.cos(this.pitch), Math.max(0.3, h), this.spot.z + back.z * Math.cos(this.pitch));
    if (this.pull > 1e-3) {
      pos.addScaledVector(toGoal, -0.9 * this.pull);
      pos.y += 0.35 * this.pull;
    }
    this.camera.position.copy(pos);
    if (this.yaw === 0 && this.pitch === 0) {
      if (this.follow > 1e-3) this.camera.lookAt(LOOK_AT.clone().lerp(this.ball, this.follow));
      else this.camera.lookAt(LOOK_AT);
    } else {
      // While looking around, aim past the ball in the orbit direction, blending toward the goal.
      const ahead = new THREE.Vector3(-back.x / r, 0, -back.z / r).multiplyScalar(20);
      const target = new THREE.Vector3(this.spot.x + ahead.x, 0.6, this.spot.z + ahead.z);
      const blend = Math.min(1, Math.abs(this.yaw) / 0.6);
      target.lerp(LOOK_AT, 1 - blend);
      this.camera.lookAt(target);
    }
  }
}
