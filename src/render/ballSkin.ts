/**
 * The ball's surface for each of the three balls, painted from its panel
 * layout so the spin reads in flight and each ball looks like what it is:
 *
 * - Modern 6-panel: six curved panels with coloured bands along the seams.
 * - Classic 32: black pentagons and white hexagons (a truncated icosahedron).
 * - Smooth: eight panels with faint seams and thin gold lines.
 *
 * Each texel's colour is worked out from its direction on the sphere, so the
 * pattern is exact everywhere, poles included, with no stretched artwork.
 */
import * as THREE from 'three';
import { canvas } from './look';

type V3 = [number, number, number];

const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** The 12 vertices of an icosahedron (the pentagons' centres) and its 20 face centres (the hexagons'). */
export function icosahedron(): { verts: V3[]; faces: V3[] } {
  const t = (1 + Math.sqrt(5)) / 2;
  const verts: V3[] = [];
  for (const a of [-1, 1]) for (const b of [-t, t]) verts.push(norm([0, a, b]), norm([a, b, 0]), norm([b, 0, a]));
  // Faces: every triple of vertices that are mutual neighbours.
  const near = (i: number, j: number) => verts[i]![0] * verts[j]![0] + verts[i]![1] * verts[j]![1] + verts[i]![2] * verts[j]![2] > 0.4;
  const faces: V3[] = [];
  for (let i = 0; i < 12; i++)
    for (let j = i + 1; j < 12; j++)
      for (let k = j + 1; k < 12; k++)
        if (near(i, j) && near(j, k) && near(i, k)) faces.push(norm([verts[i]![0] + verts[j]![0] + verts[k]![0], verts[i]![1] + verts[j]![1] + verts[k]![1], verts[i]![2] + verts[j]![2] + verts[k]![2]]));
  return { verts, faces };
}

interface Face {
  n: V3;
  /** Distance of the face plane from the centre, relative to the others. */
  d: number;
  kind: number;
}

/**
 * The best and second-best face for a direction on a convex solid: the face
 * the ray from the centre leaves through, and how close the next one is (0 on
 * a seam).
 */
function nearestFaces(faces: Face[], x: number, y: number, z: number): { best: Face; index: number; gap: number } {
  let b = -Infinity;
  let s = -Infinity;
  let bi = 0;
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i]!;
    const v = (f.n[0] * x + f.n[1] * y + f.n[2] * z) / f.d;
    if (v > b) {
      s = b;
      b = v;
      bi = i;
    } else if (v > s) s = v;
  }
  return { best: faces[bi]!, index: bi, gap: b - s };
}

export type Painter = (x: number, y: number, z: number, out: [number, number, number]) => void;

const mix = (a: number[], b: number[], t: number, out: number[]) => {
  for (let i = 0; i < 3; i++) out[i] = a[i]! + (b[i]! - a[i]!) * t;
};
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

const WHITE = [246, 246, 240];
const SEAM = [52, 56, 64];

function classic32(): Painter {
  const { verts, faces } = icosahedron();
  // Face-plane distances of a truncated icosahedron: pentagons sit slightly further out.
  const all: Face[] = [...verts.map((n) => ({ n, d: 1.0265, kind: 0 })), ...faces.map((n) => ({ n, d: 1, kind: 1 }))];
  const black = [28, 28, 32];
  return (x, y, z, out) => {
    const f = nearestFaces(all, x, y, z);
    mix(SEAM, f.best.kind === 0 ? black : WHITE, smooth(0.004, 0.012, f.gap), out);
  };
}

function modern6(): Painter {
  const cube: Face[] = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ].map((n) => ({ n: n as V3, d: 1, kind: 0 }));
  const red = [214, 69, 47];
  const blue = [36, 89, 179];
  const tmp = [0, 0, 0];
  return (x, y, z, out) => {
    // Bend the cube's seams into S-curves, like a modern ball's propeller panels.
    const a = 0.2;
    const k = 3.2;
    const wx = x + a * Math.sin(k * y);
    const wy = y + a * Math.sin(k * z);
    const wz = z + a * Math.sin(k * x);
    const l = Math.hypot(wx, wy, wz);
    const f = nearestFaces(cube, wx / l, wy / l, wz / l);
    // A coloured band inside each panel's edge, broken into arcs.
    const along = Math.sin(5 * (x * 1.3 + y * 0.7 - z) + f.index);
    const band = smooth(0.05, 0.08, f.gap) * (1 - smooth(0.2, 0.23, f.gap)) * smooth(-0.35, 0.05, along);
    mix(WHITE, f.index % 2 ? blue : red, band * 0.95, tmp);
    mix(SEAM, tmp, smooth(0.006, 0.018, f.gap), out);
  };
}

function smoothBall(): Painter {
  const oct: Face[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) oct.push({ n: norm([sx, sy, sz]), d: 1, kind: 0 });
  const seam = [196, 198, 202];
  const gold = [214, 170, 62];
  const tmp = [0, 0, 0];
  return (x, y, z, out) => {
    const f = nearestFaces(oct, x, y, z);
    const line = smooth(0.1, 0.112, f.gap) * (1 - smooth(0.124, 0.136, f.gap));
    mix(WHITE, gold, line, tmp);
    mix(seam, tmp, smooth(0.004, 0.014, f.gap), out);
  };
}

const PAINTERS: Record<string, () => Painter> = { modern6, classic32, smooth: smoothBall };
const cache = new Map<string, THREE.CanvasTexture>();

/** The colour rule of a ball's pattern: direction on the ball in, colour (0–255) out. */
export function ballPainter(id: string): Painter {
  return (PAINTERS[id] ?? modern6)();
}

/** The texture for a ball id (falls back to the modern ball's). */
export function ballTexture(id: string): THREE.CanvasTexture {
  const key = id in PAINTERS ? id : 'modern6';
  const hit = cache.get(key);
  if (hit) return hit;
  const W = 512;
  const H = 256;
  const [c, g] = canvas(W, H);
  const img = g.createImageData(W, H);
  const paint = ballPainter(key);
  const rgb: [number, number, number] = [0, 0, 0];
  for (let j = 0; j < H; j++) {
    // SphereGeometry: the top row of the texture is the +y pole.
    const theta = ((j + 0.5) / H) * Math.PI;
    const st = Math.sin(theta);
    const ct = Math.cos(theta);
    for (let i = 0; i < W; i++) {
      const phi = ((i + 0.5) / W) * Math.PI * 2;
      paint(-Math.cos(phi) * st, ct, Math.sin(phi) * st, rgb);
      const o = (j * W + i) * 4;
      img.data[o] = rgb[0];
      img.data[o + 1] = rgb[1];
      img.data[o + 2] = rgb[2];
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}
