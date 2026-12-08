/**
 * A short streak behind a fast ball, like the blur a camera gives it: a
 * ribbon through the points the ball has just passed, widest and brightest at
 * the ball and fading to nothing. It shows only at speed, so a rolling ball
 * has none, and it works the same live and in replays because it is built
 * from what was drawn, not from the physics.
 */
import * as THREE from 'three';
import { BALL_RADIUS } from '../physics/constants';

const POINTS = 12;
/** How far back the streak reaches (s of drawn motion). */
const LENGTH_S = 0.075;
/** Drawn speeds (m/s) at which the streak starts to show and is at full strength. */
const SPEED_MIN = 7;
const SPEED_FULL = 20;
/** A larger step than this in one frame is a cut (new kick, replay), not motion (m). */
const CUT = 3;

/** Spacing of the points the ribbon is drawn through (m). */
const SPACING = 0.12;

export class BallTrail {
  readonly mesh: THREE.Mesh;
  /** Points the ball has passed, oldest first, with the time it passed them. */
  private hist: { p: THREE.Vector3; t: number }[] = [];
  private prev: THREE.Vector3 | null = null;
  private clock = 0;
  private speed = 0;
  private positions = new Float32Array(POINTS * 2 * 3);
  private colors = new Float32Array(POINTS * 2 * 4);
  private side = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private toCam = new THREE.Vector3();

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 4).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (let i = 0; i < POINTS - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(index);
    geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  clear(): void {
    this.hist.length = 0;
    this.prev = null;
    this.speed = 0;
    this.mesh.geometry.setDrawRange(0, 0);
  }

  /** Call once a frame with the ball's drawn position and the time that passed for it (s). */
  update(ball: THREE.Vector3, dt: number, camera: THREE.Camera): void {
    const h = this.hist;
    if (dt > 0) this.clock += dt;
    if (this.prev) {
      const step = this.prev.distanceTo(ball);
      if (step > CUT) {
        h.length = 0;
        this.speed = 0;
      } else if (dt > 1e-6) this.speed = step / dt;
      this.prev.copy(ball);
    } else this.prev = ball.clone();
    while (h.length && (this.clock - h[0]!.t > LENGTH_S || h.length > POINTS - 1)) h.shift();
    this.draw(ball, camera);
    // Remember this point for the next frames, once the ball has moved on far enough.
    const last = h[h.length - 1];
    if (!last || last.p.distanceTo(ball) >= SPACING) h.push({ p: ball.clone(), t: this.clock });
  }

  private draw(ball: THREE.Vector3, camera: THREE.Camera): void {
    const h = this.hist;
    const geo = this.mesh.geometry;
    const strength = Math.max(0, Math.min(1, (this.speed - SPEED_MIN) / (SPEED_FULL - SPEED_MIN)));
    const n = h.length + 1;
    if (n < 3 || strength <= 0) {
      geo.setDrawRange(0, 0);
      return;
    }
    // Point 0 is the ball now; then the points it passed, newest first.
    const at = (i: number): THREE.Vector3 => (i <= 0 ? ball : h[Math.max(0, h.length - i)]!.p);
    for (let i = 0; i < n; i++) {
      const cur = at(i);
      this.dir.subVectors(at(i - 1), at(Math.min(n - 1, i + 1)));
      this.toCam.subVectors(camera.position, cur);
      this.side.crossVectors(this.dir, this.toCam);
      if (this.side.lengthSq() < 1e-10) this.side.set(1, 0, 0);
      this.side.normalize();
      const age = i === 0 ? 0 : Math.min(1, (this.clock - h[h.length - i]!.t) / LENGTH_S);
      const w = BALL_RADIUS * (0.92 - 0.6 * age);
      const a = 0.42 * strength * (1 - age) * (1 - age);
      const o = i * 6;
      this.positions[o] = cur.x + this.side.x * w;
      this.positions[o + 1] = cur.y + this.side.y * w;
      this.positions[o + 2] = cur.z + this.side.z * w;
      this.positions[o + 3] = cur.x - this.side.x * w;
      this.positions[o + 4] = cur.y - this.side.y * w;
      this.positions[o + 5] = cur.z - this.side.z * w;
      const c = i * 8;
      for (const k of [0, 4]) {
        this.colors[c + k] = 1;
        this.colors[c + k + 1] = 1;
        this.colors[c + k + 2] = 1;
        this.colors[c + k + 3] = a;
      }
    }
    geo.attributes.position!.needsUpdate = true;
    geo.attributes.color!.needsUpdate = true;
    geo.setDrawRange(0, (n - 1) * 6);
  }
}
