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
import { canvas, mulberry } from './look';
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
  /** Tone-mapping exposure for this setting. */
  readonly exposure: number;
  /** Rim light on people and the ball: the sky by day, floodlight spill by night. */
  readonly rim: THREE.Color;
  /** Per-frame animation (LED boards, crowd). `excitement` 0–1 makes the crowd jump. */
  update(dt: number, excitement: number): void;
  setQuality(q: QualityLevel): void;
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
 * Mown grass: two stripe tones per repeat, each stripe made of several mower
 * passes of slightly different tone. One repeat is two 5.25 m stripes.
 */
function grassTexture(light: string, dark: string): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = light;
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = dark;
  g.fillRect(0, 128, 256, 128);
  const rnd = mulberry(7);
  for (let i = 0; i < 16; i++) {
    const a = 0.015 + rnd() * 0.035;
    g.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    g.fillRect(0, i * 16, 256, 16);
  }
  const img = g.getImageData(0, 0, 256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * 10;
    img.data[i] = Math.max(0, Math.min(255, img.data[i]! + n * 0.6));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1]! + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2]! + n * 0.5));
  }
  g.putImageData(img, 0, 0);
  return texture(c);
}

let grassDetailTex: THREE.CanvasTexture | null = null;

/**
 * Detail for the grass, two layers in one tiling texture: blades (green
 * channel, tiled every 1.4 m, so the turf near the camera has grain) and
 * broad patches (blue channel, tiled every 35 m, so the pitch is not one flat
 * colour). Both average to mid-grey, which the shader reads as "no change",
 * so far away, where the blades blur out, the stripes keep their colour.
 */
function grassDetailTexture(): THREE.CanvasTexture {
  if (grassDetailTex) return grassDetailTex;
  const N = 256;
  const rnd = mulberry(19);
  const blades = new Float32Array(N * N);
  for (let k = 0; k < 14000; k++) {
    let x = rnd() * N;
    let y = rnd() * N;
    const len = 3 + rnd() * 6;
    const slant = (rnd() - 0.5) * 0.7;
    const v = (rnd() - 0.5) * 2;
    for (let t = 0; t < len; t++) {
      const xi = ((Math.floor(x) % N) + N) % N;
      const yi = ((Math.floor(y) % N) + N) % N;
      blades[yi * N + xi] = blades[yi * N + xi]! + v * (1 - t / len);
      x += slant;
      y += 1;
    }
  }
  const patches = new Float32Array(N * N);
  for (let k = 0; k < 70; k++) {
    const cx = rnd() * N;
    const cy = rnd() * N;
    const r = 18 + rnd() * 44;
    const v = (rnd() - 0.5) * 2;
    const r0 = Math.ceil(r);
    for (let dy = -r0; dy <= r0; dy++) {
      for (let dx = -r0; dx <= r0; dx++) {
        const d = Math.hypot(dx, dy) / r;
        if (d >= 1) continue;
        const xi = (((Math.floor(cx) + dx) % N) + N) % N;
        const yi = (((Math.floor(cy) + dy) % N) + N) % N;
        const w = 1 - d * d;
        patches[yi * N + xi] = patches[yi * N + xi]! + v * w * w;
      }
    }
  }
  /** Scales a layer to mean 128 with the given spread. */
  const fit = (a: Float32Array, spread: number): ((i: number) => number) => {
    let mean = 0;
    for (const v of a) mean += v;
    mean /= a.length;
    let sd = 0;
    for (const v of a) sd += (v - mean) * (v - mean);
    sd = Math.sqrt(sd / a.length) || 1;
    return (i) => Math.max(0, Math.min(255, 128 + ((a[i]! - mean) / sd) * spread));
  };
  const fb = fit(blades, 46);
  const fp = fit(patches, 44);
  const [c, g] = canvas(N, N);
  const img = g.createImageData(N, N);
  for (let i = 0; i < N * N; i++) {
    img.data[i * 4] = 128;
    img.data[i * 4 + 1] = fb(i);
    img.data[i * 4 + 2] = fp(i);
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  grassDetailTex = t;
  return t;
}

/**
 * The turf: the stripes, times the detail layers, with a low sheen so the
 * grass catches the light at a shallow angle the way mown grass does.
 */
function ground(tex: THREE.Texture, width: number, length: number, z: number): THREE.Mesh {
  tex.repeat.set(width / 21, length / 10.5);
  const mat = new THREE.MeshPhongMaterial({ map: tex, specular: new THREE.Color('#18220f'), shininess: 14 });
  const detail = { value: grassDetailTexture() };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.detailMap = detail;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D detailMap;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          // One unit of vMapUv is 21 m across and 10.5 m along the pitch.
          float blades = texture2D( detailMap, vMapUv * vec2( 15.0, 7.5 ) ).g;
          float patches = texture2D( detailMap, vMapUv * vec2( 0.61, 0.29 ) + vec2( 0.37, 0.11 ) ).b;
          diffuseColor.rgb *= ( 0.62 + 0.76 * blades ) * ( 0.84 + 0.32 * patches );
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'grass';
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0, z);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Worn turf where the keeper stands and round the penalty spot: a patch of
 * dry, scuffed grass laid over the pitch in front of the goal.
 */
function wornTurf(rgb: [number, number, number]): THREE.Mesh {
  const W = 18;
  const L = 14;
  const [c, g] = canvas(256, 256);
  const rnd = mulberry(41);
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) * 1.15;
  // Canvas top is the far edge (z = −0.5); x runs left to right.
  const blot = (x: number, z: number, rx: number, rz: number, alpha: number) => {
    g.save();
    g.translate(((x + W / 2) / W) * 256, ((z + 0.5) / L) * 256);
    g.scale((rx / W) * 256, (rz / L) * 256);
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    grd.addColorStop(0, `rgba(${rgb.join(',')},1)`);
    grd.addColorStop(1, `rgba(${rgb.join(',')},0)`);
    g.globalAlpha = alpha;
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, 1, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };
  for (let i = 0; i < 60; i++) blot(gauss() * 2.4, 0.5 + Math.abs(gauss()) * 1.9, 0.5 + rnd() * 1.1, 0.35 + rnd() * 0.7, 0.1);
  for (let i = 0; i < 16; i++) blot(gauss() * 0.5, 11 + gauss() * 0.5, 0.3 + rnd() * 0.5, 0.3 + rnd() * 0.4, 0.09);
  for (let i = 0; i < 30; i++) blot(gauss() * 6, 1 + rnd() * 10, 0.2 + rnd() * 0.5, 0.15 + rnd() * 0.3, 0.05);
  const tex = texture(c, false);
  const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, L), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0.002, L / 2 - 0.5);
  mesh.receiveShadow = true;
  return mesh;
}

interface SkySpec {
  top: string;
  horizon: string;
  below: string;
  /** Number of cloud banks, and their lit and shaded colours. */
  clouds?: { count: number; lit: string; shade: string };
  /** A glow round the sun: where it is in the sky (the light's position) and its colour. */
  sun?: { from: THREE.Vector3; color: string };
}

/**
 * Sky dome painted on a canvas: a vertical gradient, clouds in banks above
 * the horizon and a glow round the sun. No lighting, no fog, not tone mapped
 * (the colours are the ones on screen).
 */
function skyDome(spec: SkySpec): THREE.Mesh {
  const W = 1024;
  const H = 512;
  const [c, g] = canvas(W, H);
  const cTop = new THREE.Color(spec.top);
  const cHor = new THREE.Color(spec.horizon);
  const cBel = new THREE.Color(spec.below);
  const col = new THREE.Color();
  // Rows: zenith at the top, horizon in the middle.
  for (let y = 0; y < H; y++) {
    const e = 1 - y / (H / 2);
    if (e >= 0) col.copy(cHor).lerp(cTop, Math.pow(e, 0.55));
    else col.copy(cHor).lerp(cBel, Math.min(1, -e * 4));
    g.fillStyle = `#${col.getHexString(THREE.SRGBColorSpace)}`;
    g.fillRect(0, y, W, 1);
  }
  /** Draws at x and its wrapped copies, so the texture tiles round the dome. */
  const wrapped = (x: number, draw: (x: number) => void) => {
    draw(x);
    draw(x - W);
    draw(x + W);
  };
  if (spec.sun) {
    // SphereGeometry: u = φ/2π with x = −cos φ, z = sin φ.
    const f = spec.sun.from;
    const u = (((Math.atan2(f.z, -f.x) / (Math.PI * 2)) % 1) + 1) % 1;
    const el = Math.atan2(f.y, Math.hypot(f.x, f.z));
    const sy = (H / 2) * (1 - el / (Math.PI / 2));
    wrapped(u * W, (x) => {
      const grd = g.createRadialGradient(x, sy, 0, x, sy, 210);
      grd.addColorStop(0, spec.sun!.color);
      grd.addColorStop(0.05, spec.sun!.color);
      grd.addColorStop(0.12, 'rgba(255,248,225,0.55)');
      grd.addColorStop(0.45, 'rgba(255,248,225,0.16)');
      grd.addColorStop(1, 'rgba(255,248,225,0)');
      g.fillStyle = grd;
      g.fillRect(x - 210, sy - 210, 420, 420);
    });
  }
  if (spec.clouds) {
    const rnd = mulberry(77);
    const puff = (x: number, y: number, r: number, color: string, alpha: number) =>
      wrapped(x, (px) => {
        g.save();
        g.translate(px, y);
        g.scale(1, 0.5);
        const grd = g.createRadialGradient(0, 0, 0, 0, 0, r);
        grd.addColorStop(0, color);
        grd.addColorStop(0.55, color);
        grd.addColorStop(1, 'rgba(255,255,255,0)');
        g.globalAlpha = alpha;
        g.fillStyle = grd;
        g.beginPath();
        g.arc(0, 0, r, 0, Math.PI * 2);
        g.fill();
        g.restore();
      });
    for (let k = 0; k < spec.clouds.count; k++) {
      const cx = rnd() * W;
      // Between about 5° and 38° above the horizon; larger banks higher up.
      const el = 0.05 + rnd() * 0.37;
      const cy = (H / 2) * (1 - el);
      const size = 0.7 + el * 2.2 + rnd() * 0.5;
      const n = 9 + Math.floor(rnd() * 8);
      const puffs: [number, number, number][] = [];
      for (let i = 0; i < n; i++) puffs.push([cx + (rnd() - 0.5) * 120 * size, cy + (rnd() - 0.5) * 12 * size, (12 + rnd() * 20) * size]);
      // Shaded undersides first, then the lit tops.
      for (const [x, y, r] of puffs) puff(x, y + r * 0.22, r, spec.clouds.shade, 0.3);
      for (const [x, y, r] of puffs) puff(x, y - r * 0.08, r * 0.86, spec.clouds.lit, 0.42);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  const geo = new THREE.SphereGeometry(320, 32, 16);
  const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }));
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
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: false, toneMapped: false }));
}

function trees(count: number, seed: number, place: (rnd: () => number) => { x: number; z: number }): THREE.Group {
  const rnd = mulberry(seed);
  const g = new THREE.Group();
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 1, 6);
  trunkGeo.translate(0, 0.5, 0);
  const crownGeo = new THREE.IcosahedronGeometry(1, 1);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: '#5b4330' }), count);
  // A little light of their own, so the side in shade is deep green, not black.
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#142410', flatShading: true }), count);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const greens = ['#5a8f47', '#689c4c', '#4f8342', '#74a653', '#467a40'].map((c) => new THREE.Color(c));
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
  const sunFrom = new THREE.Vector3(-55, 85, -45);
  group.add(skyDome({ top: '#3f7fc4', horizon: '#cfe1ee', below: '#8fa38a', clouds: { count: 16, lit: '#ffffff', shade: '#b9c6d6' }, sun: { from: sunFrom, color: '#fffdf2' } }));
  group.add(hills('#8fa7a4', 260, 26, 3), hills('#a9bcbe', 300, 40, 11));

  // Grass: the pitch and a wide margin to the fence.
  group.add(ground(grassTexture('#5f9a4b', '#4a8240'), 150, 190, PITCH.length / 2));
  group.add(wornTurf([150, 140, 92]));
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
  // A warm sun against a cooler, weaker sky, so shade reads blue-green and
  // sunlit grass reads warm.
  group.add(new THREE.HemisphereLight('#c4dcff', '#6a8650', 1.1));
  const sun = shadowSun('#ffe9c4', 2.7, sunFrom);
  group.add(sun, sun.target);

  return {
    kind: 'training',
    group,
    sun,
    background,
    fog,
    exposure: 1.0,
    rim: new THREE.Color('#9fc4ff').multiplyScalar(0.55),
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
  const tier = (y0: number, y1: number, z0: number, z1: number, mat: THREE.Material, back: number) => {
    const depth = Math.hypot(y1 - y0, z1 - z0);
    const geo = uvScale(new THREE.PlaneGeometry(length, depth), length / 16, depth / 5.5);
    // Front rows in the floodlights, back rows in the roof's shade.
    const pos = geo.attributes.position!;
    const shade = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) shade.fill(pos.getY(i) > 0 ? back : 1, i * 3, i * 3 + 3);
    geo.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    const mesh = new THREE.Mesh(geo, mat);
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
  tier(1.2, 11, 0, 17, crowd[0]!, 0.62);
  tier(14, 27, 20, 36, crowd[1]!, 0.34);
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
  // A light haze in the floodlights: the far stand sits back from the near one.
  const fog = new THREE.Fog('#131f38', 60, 420);
  group.add(skyDome({ top: '#03060e', horizon: '#22335a', below: '#0b1222' }));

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
  group.add(ground(grassTexture('#4c9647', '#3a7e3b'), PITCH.width + 2 * margin, PITCH.length + 2 * margin, PITCH.length / 2));
  group.add(wornTurf([128, 138, 84]));
  const surround = new THREE.Mesh(new THREE.PlaneGeometry(220, 260), new THREE.MeshLambertMaterial({ color: '#2a3a2a' }));
  surround.rotation.x = -Math.PI / 2;
  surround.position.set(0, -0.02, PITCH.length / 2);
  surround.receiveShadow = true;
  group.add(surround);
  group.add(mergeStatic(buildMarkings()), mergeStatic(buildGoal()));

  // LED boards round the pitch: one shared scrolling texture, merged.
  const led = ledTexture();
  const ledMat = new THREE.MeshBasicMaterial({ map: led, toneMapped: false });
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
    strip: new THREE.MeshBasicMaterial({ color: '#fff6e0', toneMapped: false }),
  };
  const crowdTextures = [crowdA, crowdB];
  const crowdMats = crowdTextures.map((t) => new THREE.MeshLambertMaterial({ map: t, vertexColors: true }));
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
  const lampMat = new THREE.MeshBasicMaterial({ map: lampTex, fog: false, toneMapped: false });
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
    // Glare: a soft halo and a wide streak, as a lens would give a lamp this bright.
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true, toneMapped: false }));
    glow.position.copy(head.position);
    glow.scale.setScalar(40);
    const streak = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true, toneMapped: false, opacity: 0.5 }));
    streak.position.copy(head.position);
    streak.scale.set(120, 7, 1);
    glows.push(glow, streak);
    group.add(glow, streak);
  }
  group.add(mergeStatic(towers));

  // Light: a cool sky fill and two floodlight keys; the brighter casts shadows.
  group.add(new THREE.HemisphereLight('#a9bde6', '#1d2b1b', 0.8));
  const sun = shadowSun('#fff8ea', 2.1, new THREE.Vector3(-60, 75, -40));
  group.add(sun, sun.target);
  const fill = new THREE.DirectionalLight('#e6ecff', 1.2);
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
    exposure: 1.0,
    rim: new THREE.Color('#dfe8ff').multiplyScalar(0.7),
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
