/**
 * Stylized procedural people (milestone 5): the wall players, the keeper and
 * the kicker. Each figure is a set of tapered limbs, ellipsoid joints, a torso
 * and a head, placed between 17 joints every frame. All figures share a few
 * instanced meshes (limb, torso, sphere, shirt numbers, contact shadows), so
 * the whole cast costs a handful of draw calls on a phone.
 *
 * The look: a rim light rounds the shapes off (look.ts), each player has a
 * face (eyes under a hairline, not a cap), a shoulder line, a number on the
 * back of the shirt, and a soft shadow on the grass under the feet at every
 * quality level.
 *
 * The pose comes from elsewhere: the wall and keeper poses are fitted to
 * their physics rigs (poses.ts), the kicker's is animated (kicker.ts). This
 * module only draws.
 */
import * as THREE from 'three';
import { addRim, blobMaterial, canvas, groundQuad } from './look';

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
  /** Offset of a sphere along the figure's up, its forward and across it (m). */
  lift?: number;
  fwd?: number;
  side?: number;
  color: THREE.Color;
}

const EYE = new THREE.Color('#1a1512');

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
  // Pieces that meet end to end overlap a little, and joints stand proud of
  // the limbs, so no two surfaces lie on top of each other and flicker.
  const out: Piece[] = [
    { geo: 'torso', a: J.pelvis, b: J.chest, u0: 0, u1: 1, rx: 0.2 * w, rz: 0.125 * w, color: shirt },
    { geo: 'sphere', a: J.pelvis, b: J.pelvis, u0: 0, u1: 0, rx: 0.165 * w, rz: 0.115 * w, ry: 0.12, color: shorts },
    { geo: 'limb', a: J.chest, b: J.head, u0: 0, u1: 0.55, rx: 0.052, rz: 0.052, color: skin },
    { geo: 'sphere', a: J.head, b: J.head, u0: 0, u1: 0, rx: 0.1, rz: 0.108, ry: 0.118, color: skin },
    // Hair set back and up, so it ends in a hairline above the face and covers the back of the head.
    { geo: 'sphere', a: J.head, b: J.head, u0: 0, u1: 0, rx: 0.106, rz: 0.112, ry: 0.095, lift: 0.035, fwd: -0.022, color: hair },
    { geo: 'sphere', a: J.head, b: J.head, u0: 0, u1: 0, rx: 0.013, rz: 0.008, ry: 0.016, lift: 0.012, fwd: 0.1, side: 0.037, color: EYE },
    { geo: 'sphere', a: J.head, b: J.head, u0: 0, u1: 0, rx: 0.013, rz: 0.008, ry: 0.016, lift: 0.012, fwd: 0.1, side: -0.037, color: EYE },
    // The shoulder line: one rounded shape from shoulder to shoulder under the shirt.
    { geo: 'sphere', a: J.shL, b: J.shR, u0: -0.1, u1: 1.1, rx: 0.07 * w, rz: 0.095 * w, color: shirt },
  ];
  for (const [sh, el, ha] of [
    [J.shL, J.elL, J.haL],
    [J.shR, J.elR, J.haR],
  ] as const) {
    out.push(
      { geo: 'sphere', a: sh, b: sh, u0: 0, u1: 0, rx: 0.075 * w, rz: 0.07 * w, color: sleeve },
      { geo: 'limb', a: sh, b: el, u0: 0, u1: kit.longSleeves ? 1 : 0.55, rx: 0.062 * w, rz: 0.062 * w, color: sleeve },
      { geo: 'limb', a: sh, b: el, u0: kit.longSleeves ? 1 : 0.52, u1: 1, rx: 0.048, rz: 0.048, color: skin },
      { geo: 'sphere', a: el, b: el, u0: 0, u1: 0, rx: 0.047, rz: 0.047, color: forearm },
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
      { geo: 'limb', a: hip, b: kn, u0: 0.39, u1: 1, rx: 0.074 * w, rz: 0.074 * w, color: skin },
      // Socks stop below the knee.
      { geo: 'sphere', a: kn, b: kn, u0: 0, u1: 0, rx: 0.066, rz: 0.066, color: skin },
      { geo: 'limb', a: kn, b: an, u0: 0, u1: 0.2, rx: 0.058, rz: 0.058, color: skin },
      { geo: 'limb', a: kn, b: an, u0: 0.15, u1: 1, rx: 0.064, rz: 0.064, color: socks },
      { geo: 'sphere', a: an, b: to, u0: -0.25, u1: 1.05, rx: 0.052, rz: 0.045, color: boots },
    );
  }
  return out;
}

/** Unit limb: a tapered cylinder from y = 0 (radius 1) to y = 1 (radius 0.8). */
function limbGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.8, 1, 1, 12, 1, false);
  g.translate(0, 0.5, 0);
  return g;
}

/** Unit torso: waist at y = 0, chest and shoulders toward y = 1. */
const TORSO_PROFILE: [number, number][] = [
  [0.0, -0.04],
  [0.78, -0.02],
  [0.82, 0.18],
  [0.92, 0.5],
  [1.0, 0.78],
  [0.86, 0.95],
  [0.45, 1.04],
  [0.0, 1.05],
];

function torsoGeometry(): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    TORSO_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)),
    20,
  );
}

/** The torso's radius at height y (both in the unit torso's space). */
export function torsoRadius(y: number): number {
  for (let i = 1; i < TORSO_PROFILE.length; i++) {
    const [r0, y0] = TORSO_PROFILE[i - 1]!;
    const [r1, y1] = TORSO_PROFILE[i]!;
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / Math.max(1e-6, y1 - y0);
  }
  return 0;
}

/** Numbers on the atlas, one per cell of a 4 × 4 grid. */
const NUMBER_GRID = 4;

/**
 * The patch on the back of the shirt that carries the number: a piece of the
 * unit torso's surface, just proud of it, so it takes the torso's own
 * instance matrix and follows the shirt exactly.
 */
export function numberPatchGeometry(): THREE.BufferGeometry {
  const NX = 8;
  const NY = 4;
  const HALF = 0.6; // half-angle round the back (rad)
  const Y0 = 0.46;
  const Y1 = 0.86;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= NY; j++) {
    const y = Y0 + ((Y1 - Y0) * j) / NY;
    const r = torsoRadius(y) * 1.035;
    for (let i = 0; i <= NX; i++) {
      const a = -HALF + (2 * HALF * i) / NX;
      // The back is −z. Seen from behind, the player's left (+x) is on the viewer's left.
      pos.push(Math.sin(a) * r, y, -Math.cos(a) * r);
      nor.push(Math.sin(a), 0, -Math.cos(a));
      uv.push(1 - i / NX, j / NY);
    }
  }
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      const a = j * (NX + 1) + i;
      idx.push(a, a + 1, a + NX + 1, a + 1, a + NX + 2, a + NX + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Shirt numbers 1–16 in white, one per cell; the instance colour tints them. */
function numberAtlas(): THREE.CanvasTexture {
  const S = 512;
  const cell = S / NUMBER_GRID;
  const [c, g] = canvas(S, S);
  g.clearRect(0, 0, S, S);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `800 ${cell * 0.78}px system-ui, "Helvetica Neue", Arial, sans-serif`;
  for (let n = 1; n <= NUMBER_GRID * NUMBER_GRID; n++) {
    const k = n - 1;
    g.fillText(String(n), (k % NUMBER_GRID) * cell + cell / 2, Math.floor(k / NUMBER_GRID) * cell + cell * 0.54, cell * 0.9);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Material of the numbers: the atlas, with each instance reading its own cell. */
function numberMaterial(): THREE.Material {
  const mat = new THREE.MeshLambertMaterial({ map: numberAtlas(), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float numberCell;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        {
          // Canvas rows run down from the top; texture v runs up.
          float col = mod( numberCell, ${NUMBER_GRID}.0 );
          float row = floor( numberCell / ${NUMBER_GRID}.0 );
          vMapUv = ( vec2( col, ${NUMBER_GRID - 1}.0 - row ) + uv ) / ${NUMBER_GRID}.0;
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'shirt-number';
  return mat;
}

/** White numbers on a dark shirt, dark on a light one. */
export function numberColor(shirt: string): THREE.Color {
  const c = new THREE.Color(shirt);
  const luma = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return new THREE.Color(luma > 0.35 ? '#1b2230' : '#f6f6f2');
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
  /** Instance slot of the torso (the number patch shares its matrix). */
  torsoSlot: number;
  visible: boolean;
}

/** Ankle height of a standing figure (m): the feet are on the grass at this height. */
const STAND_ANKLE = 0.085;
/** Size of the contact shadow under a standing figure (m). */
const BLOB_SIZE = 0.82;

const UP = new THREE.Vector3(0, 1, 0);
const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const ax = new THREE.Vector3();
const ay = new THREE.Vector3();
const az = new THREE.Vector3();
const m4 = new THREE.Matrix4();
const zero = new THREE.Matrix4().makeScale(0, 0, 0);
const grey = new THREE.Color();

/** All figures in a scene, drawn as a few instanced meshes. */
export class FigureBatch {
  readonly group = new THREE.Group();
  private meshes: Record<Geo, THREE.InstancedMesh>;
  private used: Record<Geo, number> = { limb: 0, torso: 0, sphere: 0 };
  private figures: Figure[] = [];
  /** Shirt numbers and contact shadows, one instance per figure. */
  private numbers: THREE.InstancedMesh;
  private numberCells: THREE.InstancedBufferAttribute;
  private blobs: THREE.InstancedMesh;
  /** Darkness of the contact shadows (0–1): lighter where the sun casts real ones. */
  private blobStrength = 0.5;

  constructor(capacity = 10) {
    const mat = addRim(new THREE.MeshLambertMaterial({ color: '#ffffff' }));
    const per: Record<Geo, number> = { limb: 22, torso: 1, sphere: 17 };
    this.numbers = new THREE.InstancedMesh(numberPatchGeometry(), numberMaterial(), capacity);
    this.numberCells = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.numbers.geometry.setAttribute('numberCell', this.numberCells);
    this.blobs = new THREE.InstancedMesh(groundQuad(), blobMaterial(), capacity);
    for (const m of [this.numbers, this.blobs]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      this.group.add(m);
    }
    this.blobs.renderOrder = 1;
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
    this.numbers.count = 0;
    this.blobs.count = 0;
  }

  /** Adds a figure in a kit; `build` scales its girth, `number` (1–16) goes on its back. Returns its index. */
  add(kit: Kit, build = 1, number = 0): number {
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
    const fig = this.figures.length;
    if (fig >= this.numbers.instanceMatrix.count) throw new Error('FigureBatch capacity exceeded');
    // A figure with no number keeps its patch collapsed.
    const cells = NUMBER_GRID * NUMBER_GRID;
    this.numberCells.setX(fig, number >= 1 && number <= cells ? number - 1 : -1);
    this.numberCells.needsUpdate = true;
    this.numbers.setColorAt(fig, numberColor(kit.shirt));
    this.numbers.setMatrixAt(fig, zero);
    this.blobs.setColorAt(fig, grey.setScalar(0));
    this.blobs.setMatrixAt(fig, zero);
    this.numbers.count = this.blobs.count = fig + 1;
    this.numbers.instanceColor!.needsUpdate = true;
    this.blobs.instanceColor!.needsUpdate = true;
    this.figures.push({ pieces, slots, torsoSlot: slots[pieces.findIndex((p) => p.geo === 'torso')] ?? -1, visible: true });
    return fig;
  }

  setVisible(fig: number, visible: boolean): void {
    const f = this.figures[fig];
    if (!f || f.visible === visible) return;
    f.visible = visible;
    if (!visible) {
      f.pieces.forEach((p, i) => this.meshes[p.geo].setMatrixAt(f.slots[i]!, zero));
      this.numbers.setMatrixAt(fig, zero);
      this.blobs.setMatrixAt(fig, zero);
      this.touch();
    }
  }

  /** Real-time shadows on or off; the contact shadows stay, lighter under real ones. */
  setShadows(on: boolean): void {
    for (const m of Object.values(this.meshes)) m.castShadow = on;
    this.blobStrength = on ? 0.26 : 0.5;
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
        if (p.fwd) va.addScaledVector(az, p.fwd);
        if (p.side) va.addScaledVector(ax, p.side);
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
      // The number rides on the torso.
      if (p.geo === 'torso' && this.numberCells.getX(fig) >= 0) this.numbers.setMatrixAt(fig, m4);
    }

    // Contact shadow under the feet: tight and dark standing, wider and
    // fainter as the feet leave the grass (a jump, a dive).
    const ax0 = J.anL * 3;
    const ax1 = J.anR * 3;
    const px = J.pelvis * 3;
    const lift = Math.max(0, Math.min(j[ax0 + 1]!, j[ax1 + 1]!) - STAND_ANKLE);
    const cx = (j[ax0]! + j[ax1]!) * 0.35 + j[px]! * 0.3;
    const cz = (j[ax0 + 2]! + j[ax1 + 2]!) * 0.35 + j[px + 2]! * 0.3;
    // Wider when the feet are apart or the body is stretched out along the ground.
    const spread = Math.hypot(j[ax0]! - j[ax1]!, j[ax0 + 2]! - j[ax1 + 2]!) + Math.hypot(cx - j[px]!, cz - j[px + 2]!);
    const size = BLOB_SIZE * (1 + lift * 0.9) + spread * 0.6;
    m4.makeScale(size, 1, size);
    m4.setPosition(cx, 0.012, cz);
    this.blobs.setMatrixAt(fig, m4);
    this.blobs.setColorAt(fig, grey.setScalar(this.blobStrength / (1 + lift * 3)));
    this.touch();
  }

  private touch(): void {
    for (const m of Object.values(this.meshes)) m.instanceMatrix.needsUpdate = true;
    this.numbers.instanceMatrix.needsUpdate = true;
    this.blobs.instanceMatrix.needsUpdate = true;
    if (this.blobs.instanceColor) this.blobs.instanceColor.needsUpdate = true;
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
