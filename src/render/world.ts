/**
 * The pitch markings and the goal frame, shared by both settings. The ground,
 * sky, surroundings and lights are in environment.ts; the net is drawn by the
 * view from the physics mesh, so it moves.
 */
import * as THREE from 'three';
import {
  GOAL,
  NET_SHAPE,
  GOAL_AREA,
  PENALTY_ARC_RADIUS,
  PENALTY_AREA,
  PENALTY_SPOT,
  PITCH,
} from '../physics/constants';

const LINE_WIDTH = 0.12;
const LINE_Y = 0.005;

function lineStrip(x1: number, z1: number, x2: number, z2: number, mat: THREE.Material): THREE.Mesh {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const geo = new THREE.PlaneGeometry(len + LINE_WIDTH, LINE_WIDTH);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.rotation.z = -Math.atan2(z2 - z1, x2 - x1);
  mesh.position.set((x1 + x2) / 2, LINE_Y, (z1 + z2) / 2);
  return mesh;
}

function arc(cx: number, cz: number, r: number, start: number, length: number, mat: THREE.Material): THREE.Mesh {
  const geo = new THREE.RingGeometry(r - LINE_WIDTH / 2, r + LINE_WIDTH / 2, 64, 1, start, length);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(cx, LINE_Y, cz);
  return mesh;
}

/** Pitch markings: touchlines, goal line, halfway line and circle, both areas, spot and arc. */
export function buildMarkings(): THREE.Group {
  const white = new THREE.MeshLambertMaterial({ color: '#f4f4f0', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const lines = new THREE.Group();
  const hw = PITCH.width / 2;
  // Touchlines, goal line, halfway line.
  // The goal line is as wide as the posts and lies under them (z from 0 to −0.12).
  lines.add(lineStrip(-hw, -LINE_WIDTH / 2, hw, -LINE_WIDTH / 2, white));
  lines.add(lineStrip(-hw, 0, -hw, PITCH.length, white));
  lines.add(lineStrip(hw, 0, hw, PITCH.length, white));
  lines.add(lineStrip(-hw, PITCH.length / 2, hw, PITCH.length / 2, white));
  lines.add(arc(0, PITCH.length / 2, 9.15, 0, Math.PI * 2, white));
  // Penalty area.
  const pw = PENALTY_AREA.width / 2;
  lines.add(lineStrip(-pw, 0, -pw, PENALTY_AREA.depth, white));
  lines.add(lineStrip(pw, 0, pw, PENALTY_AREA.depth, white));
  lines.add(lineStrip(-pw, PENALTY_AREA.depth, pw, PENALTY_AREA.depth, white));
  // Goal area.
  const gw = GOAL_AREA.width / 2;
  lines.add(lineStrip(-gw, 0, -gw, GOAL_AREA.depth, white));
  lines.add(lineStrip(gw, 0, gw, GOAL_AREA.depth, white));
  lines.add(lineStrip(-gw, GOAL_AREA.depth, gw, GOAL_AREA.depth, white));
  // Penalty spot and the arc outside the area.
  const spot = new THREE.Mesh(new THREE.CircleGeometry(0.11, 16), white);
  spot.rotation.x = -Math.PI / 2;
  spot.position.set(0, LINE_Y, PENALTY_SPOT);
  lines.add(spot);
  const half = Math.acos((PENALTY_AREA.depth - PENALTY_SPOT) / PENALTY_ARC_RADIUS);
  // Ring angles run counter-clockwise from +x in its own plane; after the
  // −90° tilt, angle θ points to (cos θ, −sin θ) in (x, z), so the arc toward
  // +z is centred on θ = −90°.
  lines.add(arc(0, PENALTY_SPOT, PENALTY_ARC_RADIUS, -Math.PI / 2 - half, 2 * half, white));
  lines.traverse((o) => (o.receiveShadow = true));
  return lines;
}

/**
 * Goal frame: round white posts and bar, and the net's dark support frame
 * behind them (the net itself is drawn from the physics mesh). `far` builds
 * the goal at the other end of the pitch, facing back.
 */
export function buildGoal(far = false): THREE.Group {
  const goal = new THREE.Group();
  const r = GOAL.postDiameter / 2;
  const postMat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  const postX = GOAL.width / 2 + r;
  const postH = GOAL.height + 2 * r;
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(r, r, postH, 16), postMat);
    post.position.set(sx * postX, postH / 2, -r);
    goal.add(post);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 2 * postX, 16), postMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, GOAL.height + r, -r);
  goal.add(bar);

  // Net supports: thin dark tubes from the top back corners to the ground.
  const supportMat = new THREE.MeshLambertMaterial({ color: '#3a3f45' });
  const sr = 0.025;
  const topZ = -NET_SHAPE.depthTop - GOAL.postDiameter;
  const botZ = -NET_SHAPE.depthBottom - GOAL.postDiameter;
  const tube = (a: THREE.Vector3, b: THREE.Vector3) => {
    const d = new THREE.Vector3().subVectors(b, a);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(sr, sr, d.length(), 6), supportMat);
    m.position.addVectors(a, b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    goal.add(m);
  };
  for (const sx of [-1, 1]) {
    tube(new THREE.Vector3(sx * postX, postH, -2 * r), new THREE.Vector3(sx * postX, postH - 0.05, topZ));
    tube(new THREE.Vector3(sx * postX, postH - 0.05, topZ), new THREE.Vector3(sx * postX, 0, botZ));
  }
  tube(new THREE.Vector3(-postX, 0.02, botZ), new THREE.Vector3(postX, 0.02, botZ));
  if (far) {
    goal.rotation.y = Math.PI;
    goal.position.z = PITCH.length;
  }
  goal.traverse((o) => {
    o.castShadow = true;
  });
  return goal;
}
