/**
 * The goal net as a surface: one mesh over the physics net's nodes, drawn
 * with a tiling texture of net cord, two meshes of cord to each physics
 * strand (12 cm, a real net's mesh). It moves with the physics like the
 * line drawing it replaces, but the cord has thickness, thins out with
 * distance instead of shimmering, and costs the same single draw call.
 */
import * as THREE from 'three';
import { restNet } from '../physics/net';
import { canvas } from './look';

/** Meshes of cord per physics strand. */
const CELLS = 2;

function cordTexture(): THREE.CanvasTexture {
  const S = 64;
  const [c, g] = canvas(S, S);
  g.clearRect(0, 0, S, S);
  // One mesh: cord along the left and top edges, half on each side of the seam.
  const w = 4.5;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, S, w / 2);
  g.fillRect(0, S - w / 2, S, w / 2);
  g.fillRect(0, 0, w / 2, S);
  g.fillRect(S - w / 2, 0, w / 2, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * The surface over the physics net: one vertex per node, two triangles per
 * cell of each panel, and texture coordinates that put `CELLS` meshes of cord
 * on every strand.
 */
export function netGeometry(): THREE.BufferGeometry {
  const topo = restNet().topo;
  const uv = new Float32Array(topo.nodeCount * 2);
  const index: number[] = [];
  for (const p of topo.panels) {
    const { nu, nv } = p.layout;
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const n = p.node0 + j * nu + i;
        uv[n * 2] = i * CELLS;
        uv[n * 2 + 1] = j * CELLS;
        if (i + 1 < nu && j + 1 < nv) index.push(n, n + 1, n + nu, n + 1, n + nu + 1, n + nu);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(topo.nodeCount * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(index);
  return geo;
}

export class NetMesh {
  readonly mesh: THREE.Mesh;
  private positions: Float32Array;

  constructor() {
    const geo = netGeometry();
    this.positions = geo.attributes.position!.array as Float32Array;
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ map: cordTexture(), color: '#eef1f4', transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** Copies node positions (3 per node, the physics net's layout). */
  set(pos: ArrayLike<number>): void {
    const out = this.positions;
    const n = Math.min(out.length, pos.length);
    for (let i = 0; i < n; i++) out[i] = pos[i]!;
    this.mesh.geometry.attributes.position!.needsUpdate = true;
  }
}
