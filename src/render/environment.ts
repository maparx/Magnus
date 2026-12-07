/**
 * The two settings (spec, "Settings and visuals"):
 *
 * - Training ground (Free practice, the tutorial and the menu): daytime,
 *   no crowd. A fenced pitch with trees, a clubhouse, training cones and
 *   hills in the distance, lit by the sun.
 * - Stadium (Vs goalkeeper): night under floodlights, with a low-detail
 *   crowd. Four two-tier stands with roofs, a crowd painted on the tiers,
 *   LED boards round the pitch and four floodlight towers.
 *
 * Everything is built from code (canvas textures, instancing), so there are
 * no asset files to download or cache. Draw calls stay low for phones: the
 * whole stadium is about 40.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GOAL, PITCH } from '../physics/constants';
import type { Kit } from './figure';
import type { QualityLevel } from './quality';
import { buildGoal, buildMarkings } from './world';

export type EnvironmentKind = 'training' | 'stadium';

export interface Kits {
  kicker: Kit;
  wall: Kit;
  keeper: Kit;
  skins: string[];
  hairs: string[];
}

export interface Environment {
  readonly kind: EnvironmentKind;
  readonly group: THREE.Group;
  readonly kits: Kits;
  /** The light that casts shadows. */
  readonly sun: THREE.DirectionalLight;
  readonly background: THREE.Color;
  readonly fog: THREE.Fog;
  /** Per-frame animation (LED boards, crowd). `excitement` 0–1 makes the crowd jump. */
  update(dt: number, excitement: number): void;
  setQuality(q: QualityLevel): void;
}

/** Small deterministic generator for scenery placement. */
function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function texture(c: HTMLCanvasElement, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Scales a geometry's texture coordinates, so meshes of different sizes can share one texture. */
function uvScale<T extends THREE.BufferGeometry>(geo: T, sx: number, sy: number): T {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
  return geo;
}

/**
 * Merges a group of static meshes into one mesh per material (fewer draw
 * calls on a phone). The group must hold plain meshes only.
 */
function mergeStatic(group: THREE.Object3D): THREE.Group {
  group.updateMatrixWorld(true);
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean; receive: boolean }>();
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    let b = buckets.get(m.material);
    if (!b) buckets.set(m.material, (b = { geos: [], cast: false, receive: false }));
    b.geos.push(m.geometry.clone().applyMatrix4(m.matrixWorld));
    b.cast ||= m.castShadow;
    b.receive ||= m.receiveShadow;
  });
  const out = new THREE.Group();
  for (const [mat, b] of buckets) {
    const merged = mergeGeometries(b.geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    out.add(mesh);
  }
  return out;
}

// -----------------------------------------------------------------------------
// Grass

/**
 * Mown grass: two stripe tones per repeat, with fine speckle so the surface
 * reads at a low camera angle. One repeat is two 5.25 m stripes.
 */
function grassTexture(light: string, dark: string, speckle: number): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = light;
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = dark;
  g.fillRect(0, 128, 256, 128);
  const rnd = mulberry(7);
  const img = g.getImageData(0, 0, 256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * speckle;
    img.data[i] = Math.max(0, Math.min(255, img.data[i]! + n * 0.6));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1]! + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2]! + n * 0.5));
  }
  g.putImageData(img, 0, 0);
  return texture(c);
}

function ground(tex: THREE.Texture, width: number, length: number, z: number): THREE.Mesh {
  tex.repeat.set(width / 21, length / 10.5);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length), new THREE.MeshLambertMaterial({ map: tex }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0, z);
  mesh.receiveShadow = true;
  return mesh;
}

/** Sky dome with a vertical gradient (vertex colours, no lighting, no fog). */
function skyDome(top: string, horizon: string, below: string): THREE.Mesh {
  const geo = new THREE.SphereGeometry(320, 24, 16);
  const pos = geo.attributes.position!;
  const colors = new Float32Array(pos.count * 3);
  const cTop = new THREE.Color(top);
  const cHor = new THREE.Color(horizon);
  const cBel = new THREE.Color(below);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 320;
    if (y >= 0) c.copy(cHor).lerp(cTop, Math.pow(y, 0.55));
    else c.copy(cHor).lerp(cBel, Math.min(1, -y * 4));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.position.z = PITCH.length / 2;
  sky.renderOrder = -1;
  return sky;
}

function shadowSun(color: string, intensity: number, from: THREE.Vector3): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(color, intensity);
  sun.position.copy(from);
  sun.castShadow = true;
  const cam = sun.shadow.camera;
  cam.near = 1;
  cam.far = 260;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  sun.shadow.mapSize.set(1024, 1024);
  return sun;
}

const KIT_SKINS = ['#f1c7a3', '#d9a57a', '#a8704a', '#7b4a2c', '#e6b48d', '#5a3520'];
const KIT_HAIRS = ['#2a1d14', '#120d0a', '#6b4423', '#c69c5d', '#1d1d1d', '#8a5a33'];

// -----------------------------------------------------------------------------
// Training ground

function chainLinkTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64);
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(70, 80, 78, 0.95)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(64, 64);
  g.moveTo(64, 0);
  g.lineTo(0, 64);
  g.stroke();
  const t = texture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function hills(color: string, radius: number, height: number, seed: number): THREE.Mesh {
  const rnd = mulberry(seed);
  const n = 96;
  const pos: number[] = [];
  const idx: number[] = [];
  let h = height * 0.5;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    h = Math.max(height * 0.25, Math.min(height, h + (rnd() - 0.5) * height * 0.45));
    const x = Math.cos(a) * radius;
    const z = PITCH.length / 2 + Math.sin(a) * radius;
    pos.push(x, -2, z, x, h, z);
    if (i < n) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: false }));
}

function trees(count: number, seed: number, place: (rnd: () => number) => { x: number; z: number }): THREE.Group {
  const rnd = mulberry(seed);
  const g = new THREE.Group();
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 1, 6);
  trunkGeo.translate(0, 0.5, 0);
  const crownGeo = new THREE.IcosahedronGeometry(1, 1);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: '#5b4330' }), count);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), count);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const greens = ['#3f6b35', '#4b7a3a', '#365f30', '#56843f', '#2f5530'].map((c) => new THREE.Color(c));
  for (let i = 0; i < count; i++) {
    const { x, z } = place(rnd);
    const h = 3 + rnd() * 3.5;
    const r = 2.2 + rnd() * 2;
    m.compose(p.set(x, 0, z), q.identity(), s.set(1, h, 1));
    trunks.setMatrixAt(i, m);
    q.setFromEuler(new THREE.Euler(0, rnd() * 6, 0));
    m.compose(p.set(x, h + r * 0.7, z), q, s.set(r, r * (1.1 + rnd() * 0.5), r));
    crowns.setMatrixAt(i, m);
    crowns.setColorAt(i, greens[Math.floor(rnd() * greens.length)]!);
  }
  trunks.castShadow = crowns.castShadow = true;
  g.add(trunks, crowns);
  return g;
}

function buildTraining(): Environment {
  const group = new THREE.Group();
  const background = new THREE.Color('#bcd3e3');
  const fog = new THREE.Fog('#c9d8e2', 90, 300);
  group.add(skyDome('#5d93c9', '#d4e3ec', '#8fa38a'));
  group.add(hills('#8fa7a4', 260, 26, 3), hills('#a9bcbe', 300, 40, 11));

  // Grass: the pitch and a wide margin to the fence.
  group.add(ground(grassTexture('#5f9250', '#558847', 26), 150, 190, PITCH.length / 2));
  group.add(mergeStatic(buildMarkings()), mergeStatic(buildGoal()));

  // Chain-link fence round the ground, with posts.
  const fx = 46;
  const z0 = -16;
  const z1 = PITCH.length + 16;
  const fenceH = 4;
  const fenceMat = new THREE.MeshLambertMaterial({ map: chainLinkTexture(), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide });
  const fences = new THREE.Group();
  const fence = (x1: number, zA: number, x2: number, zB: number) => {
    const len = Math.hypot(x2 - x1, zB - zA);
    const m = new THREE.Mesh(uvScale(new THREE.PlaneGeometry(len, fenceH), len / 0.6, fenceH / 0.6), fenceMat);
    m.position.set((x1 + x2) / 2, fenceH / 2, (zA + zB) / 2);
    m.rotation.y = -Math.atan2(zB - zA, x2 - x1);
    fences.add(m);
  };
  fence(-fx, z0, fx, z0);
  fence(-fx, z0, -fx, z1);
  fence(fx, z0, fx, z1);
  group.add(mergeStatic(fences));
  const postGeo = new THREE.CylinderGeometry(0.05, 0.05, fenceH, 6);
  postGeo.translate(0, fenceH / 2, 0);
  const postPos: [number, number][] = [];
  for (let x = -fx; x <= fx; x += 6) postPos.push([x, z0]);
  for (let z = z0 + 6; z <= z1; z += 6) postPos.push([-fx, z], [fx, z]);
  const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshLambertMaterial({ color: '#4d5654' }), postPos.length);
  postPos.forEach(([x, z], i) => posts.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, z)));
  group.add(posts);

  // Trees beyond the fence, thickest behind the goal.
  group.add(
    trees(70, 5, (r) => {
      const side = r();
      if (side < 0.45) return { x: (r() - 0.5) * 150, z: z0 - 6 - r() * 30 };
      const sx = side < 0.72 ? -1 : 1;
      return { x: sx * (fx + 7 + r() * 28), z: z0 + r() * 120 };
    }),
  );

  // Clubhouse beside the pitch.
  const house = new THREE.Group();
  const walls = new THREE.Mesh(new THREE.BoxGeometry(14, 4.2, 8), new THREE.MeshLambertMaterial({ color: '#d9d2c1' }));
  walls.position.y = 2.1;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(15, 0.4, 9), new THREE.MeshLambertMaterial({ color: '#53606a' }));
  roof.position.y = 4.4;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(11, 1.6), new THREE.MeshLambertMaterial({ color: '#3d5566' }));
  glass.position.set(0, 2.5, 4.01);
  house.add(walls, roof, glass);
  house.position.set(-fx - 12, 0, 22);
  house.rotation.y = Math.PI / 2;
  house.traverse((o) => (o.castShadow = true));
  group.add(mergeStatic(house));

  // Training cones along the touchline and a small training goal.
  const coneGeo = new THREE.ConeGeometry(0.12, 0.3, 10);
  coneGeo.translate(0, 0.15, 0);
  const cones = new THREE.InstancedMesh(coneGeo, new THREE.MeshLambertMaterial({ color: '#ff7a1a' }), 12);
  for (let i = 0; i < 12; i++) cones.setMatrixAt(i, new THREE.Matrix4().makeTranslation(PITCH.width / 2 + 3, 0, 8 + i * 3));
  cones.castShadow = true;
  group.add(cones);
  const mini = new THREE.Group();
  const tubeMat = new THREE.MeshLambertMaterial({ color: '#f4f4f0' });
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 8), tubeMat);
    p.position.set(sx * 1.5, 0.6, 0);
    mini.add(p);
  }
  const mb = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3, 8), tubeMat);
  mb.rotation.z = Math.PI / 2;
  mb.position.y = 1.2;
  mini.add(mb);
  mini.position.set(-PITCH.width / 2 - 4, 0, 30);
  mini.rotation.y = Math.PI / 2;
  group.add(mini);

  // Sun from the left, high, behind the goal: shadows fall toward the kicker.
  group.add(new THREE.HemisphereLight('#dceaff', '#55703f', 1.25));
  const sun = shadowSun('#fff1d6', 2.3, new THREE.Vector3(-55, 85, -45));
  group.add(sun, sun.target);

  return {
    kind: 'training',
    group,
    sun,
    background,
    fog,
    kits: {
      kicker: { shirt: '#24467f', shorts: '#1b2536', socks: '#24467f', boots: '#111111', skin: '#d9a57a', hair: '#2a1d14' },
      wall: { shirt: '#ff7a1a', sleeve: '#3a4250', shorts: '#2a303a', socks: '#2a303a', boots: '#151515', skin: '#f1c7a3', hair: '#2a1d14' },
      keeper: { shirt: '#9ad13a', shorts: '#1d1f22', socks: '#9ad13a', boots: '#151515', skin: '#e6b48d', hair: '#6b4423', gloves: '#f4f4f0', longSleeves: true },
      skins: KIT_SKINS,
      hairs: KIT_HAIRS,
    },
    update: () => undefined,
    setQuality: () => undefined,
  };
}

// -----------------------------------------------------------------------------
// Stadium

/** Crowd on a stand tier: rows of people in team colours and darker seats. */
function crowdTexture(seed: number, fill: number): THREE.CanvasTexture {
  const rows = 16;
  const cols = 64;
  const [c, g] = canvas(512, 256);
  g.fillStyle = '#20242c';
  g.fillRect(0, 0, 512, 256);
  const rnd = mulberry(seed);
  const shirts = ['#d8d8d8', '#c62f2f', '#c62f2f', '#24467f', '#24467f', '#f2c230', '#2b2b2b', '#e8e2d6', '#7a1f1f', '#3d5a99'];
  const skins = ['#e9bf98', '#c99068', '#8d5a3a', '#f1cfae'];
  const rh = 256 / rows;
  const cw = 512 / cols;
  for (let r = 0; r < rows; r++) {
    // Seat row edge.
    g.fillStyle = '#2d323b';
    g.fillRect(0, r * rh + rh * 0.78, 512, rh * 0.22);
    for (let k = 0; k < cols; k++) {
      if (rnd() > fill) continue;
      const x = k * cw + cw * 0.5 + (rnd() - 0.5) * cw * 0.4;
      const y = r * rh + rh * 0.55;
      g.fillStyle = shirts[Math.floor(rnd() * shirts.length)]!;
      g.fillRect(x - cw * 0.32, y - rh * 0.1, cw * 0.64, rh * 0.42);
      g.fillStyle = skins[Math.floor(rnd() * skins.length)]!;
      g.beginPath();
      g.arc(x, y - rh * 0.25, cw * 0.2, 0, Math.PI * 2);
      g.fill();
    }
  }
  return texture(c);
}

/** LED advertising board strip with generic messages. */
function ledTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 64);
  const panels = [
    ['#0f2b5c', '#ffffff', 'MAGNUS'],
    ['#c62f2f', '#ffffff', 'FREE KICK'],
    ['#101010', '#ffd23f', 'TOP CORNER'],
    ['#1f6b3a', '#ffffff', 'CURL IT'],
  ] as const;
  const w = 1024 / panels.length;
  panels.forEach(([bg, fg, text], i) => {
    g.fillStyle = bg;
    g.fillRect(i * w, 0, w, 64);
    g.fillStyle = fg;
    g.font = 'bold 40px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, i * w + w / 2, 34);
  });
  return texture(c);
}

function lampTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 64);
  g.fillStyle = '#2a2f36';
  g.fillRect(0, 0, 128, 64);
  for (let r = 0; r < 4; r++)
    for (let k = 0; k < 8; k++) {
      const grd = g.createRadialGradient(8 + k * 16, 8 + r * 16, 0, 8 + k * 16, 8 + r * 16, 8);
      grd.addColorStop(0, '#ffffff');
      grd.addColorStop(0.6, '#fff6dd');
      grd.addColorStop(1, '#5a5a50');
      g.fillStyle = grd;
      g.fillRect(k * 16, r * 16, 16, 16);
    }
  return texture(c, false);
}

function glowTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,245,1)');
  grd.addColorStop(0.25, 'rgba(255,250,230,0.55)');
  grd.addColorStop(1, 'rgba(255,250,230,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return texture(c, false);
}

/**
 * One stand along a side: a lower and an upper tier, the front wall, the back
 * wall and the roof. Built along +x, facing −z (toward the pitch), then placed.
 */
function stand(length: number, crowd: THREE.Material[], mats: { concrete: THREE.Material; roof: THREE.Material; strip: THREE.Material }): THREE.Group {
  const g = new THREE.Group();
  const tier = (y0: number, y1: number, z0: number, z1: number, mat: THREE.Material) => {
    const depth = Math.hypot(y1 - y0, z1 - z0);
    const mesh = new THREE.Mesh(uvScale(new THREE.PlaneGeometry(length, depth), length / 16, depth / 5.5), mat);
    mesh.position.set(0, (y0 + y1) / 2, (z0 + z1) / 2);
    // Sloped up toward +z, facing up and toward the pitch (−z).
    const a = Math.atan2(y1 - y0, z1 - z0);
    const basis = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(-1, 0, 0),
      new THREE.Vector3(0, Math.sin(a), Math.cos(a)),
      new THREE.Vector3(0, Math.cos(a), -Math.sin(a)),
    );
    mesh.quaternion.setFromRotationMatrix(basis);
    g.add(mesh);
  };
  tier(1.2, 11, 0, 17, crowd[0]!);
  tier(14, 27, 20, 36, crowd[1]!);
  // Front wall under the lower tier, the fascia between tiers, the back wall.
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  box(length, 1.2, 0.4, 0, 0.6, -0.2, mats.concrete);
  box(length, 3.2, 0.6, 0, 12.2, 18.6, mats.concrete);
  box(length, 30, 1, 0, 15, 37, mats.concrete);
  // Roof over the upper tier, with a light strip on its front edge.
  box(length + 2, 0.8, 26, 0, 33, 25, mats.roof);
  box(length + 2, 0.35, 0.3, 0, 32.5, 12.1, mats.strip);
  return g;
}

function buildStadium(): Environment {
  const group = new THREE.Group();
  const background = new THREE.Color('#0b1222');
  const fog = new THREE.Fog('#0b1222', 120, 320);
  group.add(skyDome('#050a16', '#1c2a44', '#0b1222'));

  // Stars.
  const rnd = mulberry(21);
  const star: number[] = [];
  for (let i = 0; i < 260; i++) {
    const a = rnd() * Math.PI * 2;
    const e = 0.25 + rnd() * 1.2;
    star.push(Math.cos(a) * Math.cos(e) * 300, Math.sin(e) * 300, PITCH.length / 2 + Math.sin(a) * Math.cos(e) * 300);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(star, 3));
  group.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: '#cfd8ff', size: 1.4, sizeAttenuation: false, fog: false })));

  // Grass to just beyond the boards, then a dark surround.
  const margin = 7;
  group.add(ground(grassTexture('#4f9a49', '#478d41', 20), PITCH.width + 2 * margin, PITCH.length + 2 * margin, PITCH.length / 2));
  const surround = new THREE.Mesh(new THREE.PlaneGeometry(220, 260), new THREE.MeshLambertMaterial({ color: '#2a3a2a' }));
  surround.rotation.x = -Math.PI / 2;
  surround.position.set(0, -0.02, PITCH.length / 2);
  surround.receiveShadow = true;
  group.add(surround);
  group.add(mergeStatic(buildMarkings()), mergeStatic(buildGoal()));

  // LED boards round the pitch: one shared scrolling texture, merged.
  const led = ledTexture();
  const ledMat = new THREE.MeshBasicMaterial({ map: led });
  const boardBack = new THREE.MeshLambertMaterial({ color: '#1a1d22' });
  const boards = new THREE.Group();
  const board = (x1: number, z1: number, x2: number, z2: number) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const holder = new THREE.Group();
    const back = new THREE.Mesh(new THREE.BoxGeometry(len, 0.9, 0.12), boardBack);
    const face = new THREE.Mesh(uvScale(new THREE.PlaneGeometry(len, 0.9), len / 24, 1), ledMat);
    face.position.z = 0.065;
    holder.add(back, face);
    holder.position.set((x1 + x2) / 2, 0.45, (z1 + z2) / 2);
    // Turn the face (+z) toward the pitch centre.
    const ang = Math.atan2(z2 - z1, x2 - x1);
    holder.rotation.y = -ang;
    const toCentre = new THREE.Vector3(-holder.position.x, 0, PITCH.length / 2 - holder.position.z);
    const normal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), -ang);
    if (normal.dot(toCentre) < 0) holder.rotation.y += Math.PI;
    boards.add(holder);
  };
  const bx = PITCH.width / 2 + 4.5;
  board(-bx + 2, -5, bx - 2, -5);
  board(-bx, 0, -bx, PITCH.length);
  board(bx, 0, bx, PITCH.length);
  group.add(mergeStatic(boards));

  // Stands on all four sides, open at the corners.
  const crowdA = crowdTexture(31, 0.9);
  const crowdB = crowdTexture(47, 0.82);
  const mats = {
    concrete: new THREE.MeshLambertMaterial({ color: '#4a505a' }),
    roof: new THREE.MeshLambertMaterial({ color: '#2b3038' }),
    strip: new THREE.MeshBasicMaterial({ color: '#fff6e0' }),
  };
  const crowdTextures = [crowdA, crowdB];
  const crowdMats = crowdTextures.map((t) => new THREE.MeshLambertMaterial({ map: t }));
  const stands = new THREE.Group();
  const addStand = (length: number, x: number, z: number, rotY: number) => {
    const s = stand(length, crowdMats, mats);
    s.position.set(x, 0, z);
    s.rotation.y = rotY;
    stands.add(s);
  };
  const back = 9;
  addStand(PITCH.width + 10, 0, -back, Math.PI); // behind the goal
  addStand(PITCH.width + 10, 0, PITCH.length + back, 0);
  addStand(PITCH.length - 6, -(PITCH.width / 2 + back), PITCH.length / 2, -Math.PI / 2);
  addStand(PITCH.length - 6, PITCH.width / 2 + back, PITCH.length / 2, Math.PI / 2);
  group.add(mergeStatic(stands));

  // Floodlight towers in the four corners.
  const lampTex = lampTexture();
  const glowTex = glowTexture();
  const lampMat = new THREE.MeshBasicMaterial({ map: lampTex, fog: false });
  const pylonMat = new THREE.MeshLambertMaterial({ color: '#6c727c' });
  const glows: THREE.Sprite[] = [];
  const towers = new THREE.Group();
  const corners: [number, number][] = [
    [-(PITCH.width / 2 + 16), -14],
    [PITCH.width / 2 + 16, -14],
    [-(PITCH.width / 2 + 16), PITCH.length + 14],
    [PITCH.width / 2 + 16, PITCH.length + 14],
  ];
  for (const [x, z] of corners) {
    const h = 46;
    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, h, 8), pylonMat);
    pylon.position.set(x, h / 2, z);
    towers.add(pylon);
    const head = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.5), lampMat);
    head.position.set(x, h + 1.5, z);
    head.lookAt(0, 0, PITCH.length / 2 + (z < 0 ? -20 : 20));
    towers.add(head);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
    glow.position.copy(head.position);
    glow.scale.setScalar(26);
    glows.push(glow);
    group.add(glow);
  }
  group.add(mergeStatic(towers));

  // Light: a cool sky fill and two floodlight keys; the brighter casts shadows.
  group.add(new THREE.HemisphereLight('#b9c9e6', '#24331f', 1.0));
  const sun = shadowSun('#fffaf0', 2.0, new THREE.Vector3(-60, 75, -40));
  group.add(sun, sun.target);
  const fill = new THREE.DirectionalLight('#f4f6ff', 1.1);
  fill.position.set(60, 70, 120);
  group.add(fill);

  let t = 0;
  let jump = 0;
  return {
    kind: 'stadium',
    group,
    sun,
    background,
    fog,
    kits: {
      kicker: { shirt: '#f3f3f0', shorts: '#1b2a4d', socks: '#f3f3f0', boots: '#111111', skin: '#d9a57a', hair: '#2a1d14' },
      wall: { shirt: '#c62f2f', shorts: '#f3f3f0', socks: '#c62f2f', boots: '#151515', skin: '#f1c7a3', hair: '#2a1d14' },
      keeper: { shirt: '#f2c230', shorts: '#1d1f22', socks: '#f2c230', boots: '#151515', skin: '#e6b48d', hair: '#1d1d1d', gloves: '#3a8f3a', longSleeves: true },
      skins: KIT_SKINS,
      hairs: KIT_HAIRS,
    },
    update(dt, excitement) {
      t += dt;
      led.offset.x = (t * 0.02) % 1;
      // The crowd jumps (texture bobs up and down) when excited.
      jump += (excitement - jump) * Math.min(1, dt * 4);
      const bob = jump * 0.045 * Math.abs(Math.sin(t * 9));
      for (const c of crowdTextures) c.offset.y = bob;
    },
    setQuality(q) {
      for (const gl of glows) gl.visible = q !== 'low';
    },
  };
}

export function buildEnvironment(kind: EnvironmentKind): Environment {
  return kind === 'stadium' ? buildStadium() : buildTraining();
}

/** Fits the sun's shadow box round the goal, the wall and the ball's spot. */
export function fitShadow(sun: THREE.DirectionalLight, spot: { x: number; z: number }): void {
  const cx = spot.x * 0.5;
  const cz = spot.z * 0.5 - 1;
  sun.target.position.set(cx, 0, cz);
  const dir = sun.position.clone().sub(sun.target.position).normalize();
  sun.position.copy(sun.target.position).addScaledVector(dir, 120);
  const half = Math.max(GOAL.width, Math.hypot(spot.x, spot.z) * 0.5 + 6);
  const cam = sun.shadow.camera;
  cam.left = -half;
  cam.right = half;
  cam.top = half;
  cam.bottom = -half;
  cam.updateProjectionMatrix();
  sun.target.updateMatrixWorld();
}
