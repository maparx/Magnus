/**
 * Stylized procedural people (milestone 5): the wall players, the keeper and
 * the kicker. Each figure is a set of tapered limbs, ellipsoid joints, a torso
 * and a head, placed between 17 joints every frame. All figures share four
 * instanced meshes (limb, torso, sphere, and the same for shadows), so the
 * whole cast costs a handful of draw calls on a phone.
 *
 * The pose comes from elsewhere: the wall and keeper poses are fitted to
 * their physics rigs (poses.ts), the kicker's is animated (kicker.ts). This
 * module only draws.
 */
import * as THREE from 'three';

/** Joint indices of a figure pose. */
export const J = {
  pelvis: 0,
  chest: 1,
  head: 2,
  shL: 3,
  elL: 4,
  haL: 5,
  shR: 6,
  elR: 7,
  haR: 8,
  hipL: 9,
  knL: 10,
  anL: 11,
  toL: 12,
  hipR: 13,
  knR: 14,
  anR: 15,
  toR: 16,
} as const;
export const JOINTS = 17;

/** A pose: joint positions (x, y, z per joint), and the figure's facing. */
export interface Pose {
  joints: Float32Array;
  /** Unit vector the chest faces. */
  forward: THREE.Vector3;
}

export function newPose(): Pose {
  return { joints: new Float32Array(JOINTS * 3), forward: new THREE.Vector3(0, 0, -1) };
}

export interface Kit {
  shirt: string;
  /** Sleeve colour; defaults to the shirt. */
  sleeve?: string;
  shorts: string;
  socks: string;
  boots: string;
  skin: string;
  hair: string;
  /** Gloves (keeper) or bare hands. */
  gloves?: string;
  /** Long sleeves (keeper). */
  longSleeves?: boolean;
}

type Geo = 'limb' | 'torso' | 'sphere';

interface Piece {
  geo: Geo;
  a: number;
  b: number;
  /** Part of the a→b segment the piece covers. */
  u0: number;
  u1: number;
  /** Half-width across the body, and half-depth front to back (m). */
  rx: number;
  rz: number;
  /** For spheres on one joint: half-height (m); 0 uses rx. */
  ry?: number;
  /** Offset of a sphere along the figure's up (m). */
  lift?: number;
  color: THREE.Color;
}

function piecesFor(kit: Kit, build: number): Piece[] {
  const c = (s: string) => new THREE.Color(s);
  const shirt = c(kit.shirt);
  const sleeve = c(kit.sleeve ?? kit.shirt);
  const shorts = c(kit.shorts);
  const socks = c(kit.socks);
  const boots = c(kit.boots);
  const skin = c(kit.skin);
  const hair = c(kit.hair);
  const hands = c(kit.gloves ?? kit.skin);
  const forearm = kit.longSleeves ? sleeve : skin;
  const handR = kit.gloves ? 0.068 : 0.045;
  const w = build;
  const out: Piece[] = [
    { geo: 'torso', a: J.pelvis, b: J.chest, u0: 0, u1: 1, rx: 0.2 * w, rz: 0.125 * w, color: shirt },
    { geo: 'sphere', a: J.pelvis, b: J.pelvis, u0: 0, u1: 0, rx: 0.165 * w, rz: 0.115 * w, ry: 0.12, color: shorts },
    { geo: 'limb', a: J.chest, b: J.head, u0: 0, u1: 0.55, rx: 0.052, rz: 0.052, color: skin },
    { geo: 'sphere', a: J.head, b: J.head, u0: 0, u1: 0, rx: 0.1, rz: 0.108, ry: 0.118, color: skin },
    { geo: 'sphere', a: J.head, b: J.head, u0: 0, u1: 0, rx: 0.104, rz: 0.11, ry: 0.098, lift: 0.032, color: hair },
  ];
  for (const [sh, el, ha] of [
    [J.shL, J.elL, J.haL],
    [J.shR, J.elR, J.haR],
  ] as const) {
    out.push(
      { geo: 'sphere', a: sh, b: sh, u0: 0, u1: 0, rx: 0.075 * w, rz: 0.07 * w, color: sleeve },
      { geo: 'limb', a: sh, b: el, u0: 0, u1: kit.longSleeves ? 1 : 0.55, rx: 0.062 * w, rz: 0.062 * w, color: sleeve },
      { geo: 'limb', a: sh, b: el, u0: kit.longSleeves ? 1 : 0.55, u1: 1, rx: 0.048, rz: 0.048, color: skin },
      { geo: 'sphere', a: el, b: el, u0: 0, u1: 0, rx: 0.042, rz: 0.042, color: forearm },
      { geo: 'limb', a: el, b: ha, u0: 0, u1: 0.92, rx: 0.043, rz: 0.043, color: forearm },
      { geo: 'sphere', a: ha, b: ha, u0: 0, u1: 0, rx: handR, rz: handR * 0.7, ry: handR * 1.15, color: hands },
    );
  }
  for (const [hip, kn, an, to] of [
    [J.hipL, J.knL, J.anL, J.toL],
    [J.hipR, J.knR, J.anR, J.toR],
  ] as const) {
    out.push(
      { geo: 'limb', a: hip, b: kn, u0: -0.08, u1: 0.42, rx: 0.098 * w, rz: 0.098 * w, color: shorts },
      { geo: 'limb', a: hip, b: kn, u0: 0.42, u1: 1, rx: 0.074 * w, rz: 0.074 * w, color: skin },
      { geo: 'sphere', a: kn, b: kn, u0: 0, u1: 0, rx: 0.057, rz: 0.057, color: socks },
      { geo: 'limb', a: kn, b: an, u0: 0, u1: 1, rx: 0.06, rz: 0.06, color: socks },
      { geo: 'sphere', a: an, b: to, u0: -0.25, u1: 1.05, rx: 0.052, rz: 0.045, color: boots },
    );
  }
  return out;
}

/** Unit limb: a tapered cylinder from y = 0 (radius 1) to y = 1 (radius 0.8). */
function limbGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.8, 1, 1, 10, 1, false);
  g.translate(0, 0.5, 0);
  return g;
}

/** Unit torso: waist at y = 0, chest and shoulders toward y = 1. */
function torsoGeometry(): THREE.BufferGeometry {
  const pts = [
    [0.0, -0.04],
    [0.78, -0.02],
    [0.82, 0.18],
    [0.92, 0.5],
    [1.0, 0.78],
    [0.86, 0.95],
    [0.45, 1.04],
    [0.0, 1.05],
  ].map(([r, y]) => new THREE.Vector2(r!, y!));
  return new THREE.LatheGeometry(pts, 14);
}

const GEOS: Record<Geo, () => THREE.BufferGeometry> = {
  limb: limbGeometry,
  torso: torsoGeometry,
  sphere: () => new THREE.SphereGeometry(1, 14, 10),
};

interface Figure {
  pieces: Piece[];
  /** Instance slot of each piece in its mesh. */
  slots: number[];
  visible: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const ax = new THREE.Vector3();
const ay = new THREE.Vector3();
const az = new THREE.Vector3();
const m4 = new THREE.Matrix4();
const zero = new THREE.Matrix4().makeScale(0, 0, 0);

/** All figures in a scene, drawn as a few instanced meshes. */
export class FigureBatch {
  readonly group = new THREE.Group();
  private meshes: Record<Geo, THREE.InstancedMesh>;
  private used: Record<Geo, number> = { limb: 0, torso: 0, sphere: 0 };
  private figures: Figure[] = [];

  constructor(capacity = 10) {
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    const per: Record<Geo, number> = { limb: 20, torso: 1, sphere: 14 };
    this.meshes = {} as Record<Geo, THREE.InstancedMesh>;
    for (const g of Object.keys(GEOS) as Geo[]) {
      const mesh = new THREE.InstancedMesh(GEOS[g](), mat, per[g] * capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      this.meshes[g] = mesh;
      this.group.add(mesh);
    }
  }

  /** Removes every figure. */
  clear(): void {
    this.figures = [];
    this.used = { limb: 0, torso: 0, sphere: 0 };
    for (const m of Object.values(this.meshes)) m.count = 0;
  }

  /** Adds a figure in a kit; `build` scales its girth. Returns its index. */
  add(kit: Kit, build = 1): number {
    const pieces = piecesFor(kit, build);
    const slots = pieces.map((p) => {
      const mesh = this.meshes[p.geo];
      const slot = this.used[p.geo]++;
      if (slot >= mesh.instanceMatrix.count) throw new Error('FigureBatch capacity exceeded');
      mesh.setColorAt(slot, p.color);
      mesh.setMatrixAt(slot, zero);
      mesh.count = this.used[p.geo];
      return slot;
    });
    for (const m of Object.values(this.meshes)) if (m.instanceColor) m.instanceColor.needsUpdate = true;
    this.figures.push({ pieces, slots, visible: true });
    return this.figures.length - 1;
  }

  setVisible(fig: number, visible: boolean): void {
    const f = this.figures[fig];
    if (!f || f.visible === visible) return;
    f.visible = visible;
    if (!visible) {
      f.pieces.forEach((p, i) => this.meshes[p.geo].setMatrixAt(f.slots[i]!, zero));
      this.touch();
    }
  }

  setShadows(on: boolean): void {
    for (const m of Object.values(this.meshes)) m.castShadow = on;
  }

  /** Places a figure's pieces for a pose. */
  setPose(fig: number, pose: Pose): void {
    const f = this.figures[fig];
    if (!f || !f.visible) return;
    const j = pose.joints;
    const fwd = pose.forward;
    for (let i = 0; i < f.pieces.length; i++) {
      const p = f.pieces[i]!;
      va.set(j[p.a * 3]!, j[p.a * 3 + 1]!, j[p.a * 3 + 2]!);
      const mesh = this.meshes[p.geo];
      if (p.a === p.b) {
        // A sphere on one joint, upright in the figure's frame.
        ay.copy(UP);
        if (p.a === J.head || p.a === J.pelvis) {
          // Head and hips follow the torso's axis.
          vb.set(j[J.chest * 3]! - j[J.pelvis * 3]!, j[J.chest * 3 + 1]! - j[J.pelvis * 3 + 1]!, j[J.chest * 3 + 2]! - j[J.pelvis * 3 + 2]!);
          if (vb.lengthSq() > 1e-6) ay.copy(vb).normalize();
        }
        frame(ay, fwd);
        if (p.lift) va.addScaledVector(ay, p.lift);
        const ry = p.ry || p.rx;
        m4.makeBasis(ax.multiplyScalar(p.rx), ay.multiplyScalar(ry), az.multiplyScalar(p.rz));
        m4.setPosition(va);
      } else {
        vb.set(j[p.b * 3]! - va.x, j[p.b * 3 + 1]! - va.y, j[p.b * 3 + 2]! - va.z);
        const len = vb.length();
        if (len < 1e-5) {
          mesh.setMatrixAt(f.slots[i]!, zero);
          continue;
        }
        ay.copy(vb).divideScalar(len);
        frame(ay, fwd);
        const start = va.addScaledVector(ay, len * p.u0);
        const pieceLen = len * (p.u1 - p.u0);
        if (p.geo === 'sphere') {
          // An ellipsoid spanning the segment part (feet).
          start.addScaledVector(ay, pieceLen / 2);
          m4.makeBasis(ax.multiplyScalar(p.rx), ay.multiplyScalar(pieceLen / 2), az.multiplyScalar(p.rz));
        } else {
          m4.makeBasis(ax.multiplyScalar(p.rx), ay.multiplyScalar(pieceLen), az.multiplyScalar(p.rz));
        }
        m4.setPosition(start);
      }
      mesh.setMatrixAt(f.slots[i]!, m4);
    }
    this.touch();
  }

  private touch(): void {
    for (const m of Object.values(this.meshes)) m.instanceMatrix.needsUpdate = true;
  }
}

/** Fills ax, az so that (ax, ay, az) is a right-handed frame with az toward `fwd`. */
function frame(y: THREE.Vector3, fwd: THREE.Vector3): void {
  az.copy(fwd).addScaledVector(y, -fwd.dot(y));
  if (az.lengthSq() < 1e-6) {
    az.set(0, 1, 0).addScaledVector(y, -y.y);
    if (az.lengthSq() < 1e-6) az.set(1, 0, 0);
  }
  az.normalize();
  ax.crossVectors(y, az);
}

// -----------------------------------------------------------------------------
// Pose helpers

export function setJoint(pose: Pose, i: number, x: number, y: number, z: number): void {
  pose.joints[i * 3] = x;
  pose.joints[i * 3 + 1] = y;
  pose.joints[i * 3 + 2] = z;
}

export function getJoint(pose: Pose, i: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(pose.joints[i * 3]!, pose.joints[i * 3 + 1]!, pose.joints[i * 3 + 2]!);
}

const ikD = new THREE.Vector3();
const ikP = new THREE.Vector3();

/**
 * Two-bone IK: the middle joint (knee or elbow) for root `a` and end `c`,
 * bending toward `pole`. If the end is out of reach the limb is straight and
 * stretched to it, so the end always lands on its target.
 */
export function solveMiddle(a: THREE.Vector3, c: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  ikD.subVectors(c, a);
  const d = ikD.length();
  if (d < 1e-6) return out.copy(a).addScaledVector(pole, l1);
  ikD.divideScalar(d);
  if (d >= l1 + l2) return out.copy(a).addScaledVector(ikD, (d * l1) / (l1 + l2));
  const dd = Math.max(d, Math.abs(l1 - l2) + 1e-4);
  // Distance along a→c to the foot of the middle joint, and its height off the line.
  const x = (dd * dd + l1 * l1 - l2 * l2) / (2 * dd);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  ikP.copy(pole).addScaledVector(ikD, -pole.dot(ikD));
  if (ikP.lengthSq() < 1e-8) ikP.set(0, 1, 0).addScaledVector(ikD, -ikD.y);
  ikP.normalize();
  return out.copy(a).addScaledVector(ikD, x).addScaledVector(ikP, h);
}
