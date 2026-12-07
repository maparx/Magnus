/**
 * Draws the wall players and the goalkeeper from their physics rigs: each
 * capsule as a cylinder with two sphere caps, each sphere as a sphere, so
 * what you see is exactly what the ball hits. Stylized grey-box bodies until
 * the art pass (milestone 5).
 */
import * as THREE from 'three';
import type { Scene } from '../actors/scene';
import type { Rig } from '../physics/rig';

const COLORS: Record<string, string> = {
  wallBody: '#c4402f',
  wallHead: '#d8a67a',
  torso: '#e6cf2e',
  arm: '#e6cf2e',
  leg: '#23262b',
  hand: '#f4f4f4',
  head: '#d8a67a',
};

const cylinder = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true);
const sphere = new THREE.SphereGeometry(1, 16, 12);
const materials = new Map<string, THREE.Material>();
function material(part: string): THREE.Material {
  let m = materials.get(part);
  if (!m) materials.set(part, (m = new THREE.MeshLambertMaterial({ color: COLORS[part] ?? '#999999' })));
  return m;
}

interface Piece {
  a: number;
  b: number;
  radius: number;
  body: THREE.Mesh | null;
  capA: THREE.Mesh;
  capB: THREE.Mesh | null;
}

const UP = new THREE.Vector3(0, 1, 0);
const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const dir = new THREE.Vector3();

class RigView {
  readonly group = new THREE.Group();
  private pieces: Piece[] = [];

  constructor(readonly rig: Rig) {
    for (const s of rig.shapes) {
      const mat = material(s.part);
      const capA = new THREE.Mesh(sphere, mat);
      capA.scale.setScalar(s.radius);
      this.group.add(capA);
      let body: THREE.Mesh | null = null;
      let capB: THREE.Mesh | null = null;
      if (s.a !== s.b) {
        body = new THREE.Mesh(cylinder, mat);
        capB = new THREE.Mesh(sphere, mat);
        capB.scale.setScalar(s.radius);
        this.group.add(body, capB);
      }
      this.pieces.push({ a: s.a, b: s.b, radius: s.radius, body, capA, capB });
    }
  }

  update(alpha: number): void {
    const p = this.rig.pts;
    const q = this.rig.prev;
    const at = (i: number, out: THREE.Vector3) =>
      out.set(q[i * 3]! + (p[i * 3]! - q[i * 3]!) * alpha, q[i * 3 + 1]! + (p[i * 3 + 1]! - q[i * 3 + 1]!) * alpha, q[i * 3 + 2]! + (p[i * 3 + 2]! - q[i * 3 + 2]!) * alpha);
    for (const pc of this.pieces) {
      at(pc.a, va);
      pc.capA.position.copy(va);
      if (!pc.body || !pc.capB) continue;
      at(pc.b, vb);
      pc.capB.position.copy(vb);
      dir.subVectors(vb, va);
      const len = dir.length();
      pc.body.visible = len > 1e-4;
      if (!pc.body.visible) continue;
      pc.body.position.addVectors(va, vb).multiplyScalar(0.5);
      pc.body.quaternion.setFromUnitVectors(UP, dir.divideScalar(len));
      pc.body.scale.set(pc.radius, len, pc.radius);
    }
  }
}

export class ActorsView {
  readonly group = new THREE.Group();
  private scene: Scene | null = null;
  private views: RigView[] = [];

  /** Rebuilds the meshes when the game's scene changes. */
  sync(scene: Scene | null): void {
    if (scene === this.scene) return;
    this.scene = scene;
    this.group.clear();
    this.views = (scene?.rigs ?? []).map((r) => new RigView(r));
    for (const v of this.views) this.group.add(v.group);
  }

  update(alpha: number): void {
    for (const v of this.views) v.update(alpha);
  }
}
