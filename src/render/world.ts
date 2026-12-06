/**
 * Grey-box world for milestone 1: flat pitch with markings, goal frame and a
 * simple net. Art comes in milestone 5.
 */
import * as THREE from 'three';
import {
  GOAL,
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

function grassTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const g = c.getContext('2d')!;
  // Mowing stripes, 2 per texture repeat.
  g.fillStyle = '#5f8f5a';
  g.fillRect(0, 0, 4, 32);
  g.fillStyle = '#56844f';
  g.fillRect(0, 32, 4, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildWorld(scene: THREE.Scene): void {
  scene.background = new THREE.Color('#a9c3d6');
  scene.fog = new THREE.Fog('#a9c3d6', 80, 220);

  scene.add(new THREE.HemisphereLight('#e8f1ff', '#4a5d3f', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 1.6);
  sun.position.set(-30, 60, 40);
  scene.add(sun);

  // Ground: the pitch plus a margin, with mowing stripes every 5.25 m.
  const groundW = PITCH.width + 30;
  const groundL = PITCH.length + 40;
  const grass = grassTexture();
  grass.repeat.set(1, groundL / 10.5);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(groundW, groundL), new THREE.MeshLambertMaterial({ map: grass }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, 0, PITCH.length / 2);
  scene.add(ground);

  const white = new THREE.MeshBasicMaterial({ color: '#f4f4f0' });
  const lines = new THREE.Group();
  const hw = PITCH.width / 2;
  // Touchlines, goal line, halfway line.
  lines.add(lineStrip(-hw, 0, hw, 0, white));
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
  scene.add(lines);

  scene.add(buildGoal());
}

function buildGoal(): THREE.Group {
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

  // Net: a grid on the back, roof and sides (drawing only; the net model is milestone 2).
  const pts: number[] = [];
  const depth = GOAL.depth;
  const w = GOAL.width / 2 + r;
  const h = GOAL.height + r;
  const backH = 1.0;
  const step = 0.25;
  const add = (a: number[], b: number[]) => pts.push(...a, ...b);
  for (let x = -w; x <= w + 1e-6; x += step) {
    add([x, 0, -depth], [x, backH, -depth]);
    add([x, backH, -depth], [x, h, 0]);
  }
  for (let y = 0; y <= backH + 1e-6; y += step) add([-w, y, -depth], [w, y, -depth]);
  for (let k = 0; k <= 1 + 1e-6; k += step / Math.hypot(depth, h - backH)) {
    const y = backH + (h - backH) * k;
    const z = -depth + depth * k;
    add([-w, y, z], [w, y, z]);
  }
  for (const sx of [-w, w]) {
    for (let z = -depth; z <= 0 + 1e-6; z += step) {
      const top = backH + ((z + depth) / depth) * (h - backH);
      add([sx, 0, z], [sx, top, z]);
    }
    for (let y = 0; y <= h + 1e-6; y += step) {
      const zMin = y <= backH ? -depth : -depth + ((y - backH) / (h - backH)) * depth;
      add([sx, y, zMin], [sx, y, 0]);
    }
  }
  const netGeo = new THREE.BufferGeometry();
  netGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  goal.add(new THREE.LineSegments(netGeo, new THREE.LineBasicMaterial({ color: '#e8e8e8', transparent: true, opacity: 0.55 })));
  return goal;
}
