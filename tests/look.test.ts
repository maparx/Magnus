/**
 * The visual pass: the shader hooks the look depends on, the ball patterns,
 * the streak behind a fast ball, the net surface and the shirt numbers.
 * Everything here runs without a browser, so it checks the rules and the
 * geometry, not the pixels.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BALLS } from '../src/data/balls';
import { BALL_RADIUS } from '../src/physics/constants';
import { restNet } from '../src/physics/net';
import { ballPainter, icosahedron } from '../src/render/ballSkin';
import { numberColor, numberPatchGeometry, torsoRadius } from '../src/render/figure';
import { RIM, addRim } from '../src/render/look';
import { netGeometry } from '../src/render/netMesh';
import { BallTrail } from '../src/render/trail';

describe('shader hooks', () => {
  // The rim light, the grass detail and the shirt numbers are spliced into
  // three's own shaders at these points. If an upgrade renames one, the splice
  // would silently do nothing: this fails instead.
  it('the splice points exist in the Lambert and Phong shaders', () => {
    for (const lib of [THREE.ShaderLib.lambert, THREE.ShaderLib.phong]) {
      for (const hook of ['#include <common>', '#include <map_pars_fragment>', '#include <map_fragment>', '#include <opaque_fragment>']) expect(lib.fragmentShader).toContain(hook);
      for (const hook of ['#include <common>', '#include <uv_vertex>']) expect(lib.vertexShader).toContain(hook);
      expect(lib.vertexShader).toContain('vViewPosition = - mvPosition.xyz;');
    }
    // The rim reads the view direction and the normal the lighting already uses.
    for (const chunk of [THREE.ShaderChunk.lights_lambert_pars_fragment, THREE.ShaderChunk.lights_phong_pars_fragment]) expect(chunk).toContain('varying vec3 vViewPosition;');
    expect(THREE.ShaderChunk.normal_fragment_begin).toContain('vec3 normal =');
  });

  it('the rim light is added before the colour is written, and shares one colour', () => {
    const mat = addRim(new THREE.MeshLambertMaterial(), 0.8);
    const shader = { uniforms: {} as Record<string, unknown>, fragmentShader: THREE.ShaderLib.lambert.fragmentShader, vertexShader: THREE.ShaderLib.lambert.vertexShader };
    mat.onBeforeCompile(shader as never, null as never);
    expect(shader.uniforms.rimColor).toBe(RIM);
    expect(shader.fragmentShader).toContain('uniform vec3 rimColor;');
    expect(shader.fragmentShader.indexOf('outgoingLight += rimColor')).toBeGreaterThan(0);
    expect(shader.fragmentShader.indexOf('outgoingLight += rimColor')).toBeLessThan(shader.fragmentShader.indexOf('#include <opaque_fragment>'));
    // A different strength is a different program.
    expect(mat.customProgramCacheKey()).not.toBe(addRim(new THREE.MeshLambertMaterial(), 1).customProgramCacheKey());
  });
});

describe('ball patterns', () => {
  const rgb: [number, number, number] = [0, 0, 0];
  const at = (id: string, x: number, y: number, z: number) => {
    const l = Math.hypot(x, y, z);
    ballPainter(id)(x / l, y / l, z / l, rgb);
    return [...rgb];
  };
  const luma = (c: number[]) => (c[0]! + c[1]! + c[2]!) / 3;
  /** Share of the ball's surface for which `test` holds, over an even spread of directions. */
  const share = (id: string, test: (c: number[]) => boolean) => {
    const paint = ballPainter(id);
    const N = 6000;
    let hit = 0;
    for (let i = 0; i < N; i++) {
      const y = 1 - (2 * (i + 0.5)) / N;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.399963;
      paint(Math.cos(a) * r, y, Math.sin(a) * r, rgb);
      if (test(rgb)) hit++;
    }
    return hit / N;
  };

  it('every selectable ball has its own pattern', () => {
    const sig = (id: string) => [share(id, (c) => luma(c) < 80), share(id, (c) => c[0]! - c[2]! > 60), share(id, (c) => c[2]! - c[0]! > 60)].map((v) => v.toFixed(3)).join();
    const sigs = BALLS.map((b) => sig(b.id));
    expect(new Set(sigs).size).toBe(BALLS.length);
  });

  it('Classic 32: black pentagons on the 12 icosahedron vertices, white hexagons on its 20 faces', () => {
    const { verts, faces } = icosahedron();
    expect(verts).toHaveLength(12);
    expect(faces).toHaveLength(20);
    for (const v of verts) expect(luma(at('classic32', ...v))).toBeLessThan(60);
    for (const f of faces) expect(luma(at('classic32', ...f))).toBeGreaterThan(220);
    // Pentagons are a bit under a third of a truncated icosahedron's surface.
    const black = share('classic32', (c) => luma(c) < 60);
    expect(black).toBeGreaterThan(0.2);
    expect(black).toBeLessThan(0.36);
  });

  it('Modern 6-panel: white panels, dark seams, red and blue bands', () => {
    // The middle of a panel is plain white.
    expect(luma(at('modern6', 1, 0, 0))).toBeGreaterThan(220);
    expect(luma(at('modern6', 0, -1, 0))).toBeGreaterThan(220);
    expect(luma(at('modern6', 0, 0, 1))).toBeGreaterThan(220);
    const seams = share('modern6', (c) => luma(c) < 110);
    expect(seams).toBeGreaterThan(0.01);
    expect(seams).toBeLessThan(0.1);
    expect(share('modern6', (c) => c[0]! - c[2]! > 80)).toBeGreaterThan(0.03);
    expect(share('modern6', (c) => c[2]! - c[0]! > 80)).toBeGreaterThan(0.03);
    expect(share('modern6', (c) => luma(c) > 220)).toBeGreaterThan(0.6);
  });

  it('Smooth: almost all white, faint seams', () => {
    expect(share('smooth', (c) => luma(c) > 190)).toBeGreaterThan(0.9);
    expect(share('smooth', (c) => luma(c) < 120)).toBe(0);
  });

  it('an unknown ball id falls back to the modern ball', () => {
    expect(at('nope', 0.3, 0.5, 0.8)).toEqual(at('modern6', 0.3, 0.5, 0.8));
  });
});

describe('ball trail', () => {
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(0, 1.5, 25);
  const drawn = (t: BallTrail) => t.mesh.geometry.drawRange.count;
  const fly = (t: BallTrail, speed: number, frames: number, from = new THREE.Vector3(0, 1, 20)) => {
    const p = from.clone();
    for (let i = 0; i < frames; i++) {
      p.z -= speed / 60;
      t.update(p, 1 / 60, cam);
    }
    return p;
  };

  it('shows behind a fast ball and not behind a slow or resting one', () => {
    const t = new BallTrail();
    fly(t, 0, 30);
    expect(drawn(t)).toBe(0);
    fly(t, 4, 30);
    expect(drawn(t)).toBe(0);
    const fast = new BallTrail();
    fly(fast, 28, 12);
    expect(drawn(fast)).toBeGreaterThan(0);
  });

  it('starts at the ball, trails behind it and fades to nothing', () => {
    const t = new BallTrail();
    const end = fly(t, 28, 12);
    const pos = t.mesh.geometry.attributes.position!;
    const col = t.mesh.geometry.attributes.color!;
    const n = drawn(t) / 6 + 1;
    // The first pair straddles the ball, no wider than the ball.
    expect((pos.getZ(0) + pos.getZ(1)) / 2).toBeCloseTo(end.z, 6);
    expect(Math.hypot(pos.getX(0) - pos.getX(1), pos.getY(0) - pos.getY(1))).toBeLessThanOrEqual(2 * BALL_RADIUS);
    // Each later pair is further back (the ball flies toward −z) and fainter.
    for (let i = 1; i < n; i++) {
      expect(pos.getZ(i * 2)).toBeGreaterThan(pos.getZ((i - 1) * 2));
      expect(col.getW(i * 2)).toBeLessThan(col.getW((i - 1) * 2));
    }
    expect(col.getW((n - 1) * 2)).toBeLessThan(0.05);
    // About 0.075 s of flight: 2 m at 28 m/s.
    const length = pos.getZ((n - 1) * 2) - end.z;
    expect(length).toBeGreaterThan(1.2);
    expect(length).toBeLessThan(2.4);
  });

  it('is the same length in slow motion: it follows the ball, not the frame rate', () => {
    const t = new BallTrail();
    const p = new THREE.Vector3(0, 1, 20);
    for (let i = 0; i < 400; i++) {
      p.z -= 28 / 60 / 20;
      t.update(p, 1 / 60 / 20, cam);
    }
    const pos = t.mesh.geometry.attributes.position!;
    const n = drawn(t) / 6 + 1;
    expect(pos.getZ((n - 1) * 2) - p.z).toBeGreaterThan(1.2);
  });

  it('a jump to a new place (next kick, replay) leaves no streak across the pitch', () => {
    const t = new BallTrail();
    fly(t, 28, 12);
    t.update(new THREE.Vector3(3, 0.11, 22), 1 / 60, cam);
    expect(drawn(t)).toBe(0);
    t.clear();
    expect(drawn(t)).toBe(0);
  });
});

describe('net surface', () => {
  it('covers every cell of the physics net, two meshes of cord to a strand', () => {
    const topo = restNet().topo;
    const geo = netGeometry();
    expect(geo.attributes.position!.count).toBe(topo.nodeCount);
    const cells = topo.panels.reduce((s, p) => s + (p.layout.nu - 1) * (p.layout.nv - 1), 0);
    expect(geo.index!.count).toBe(cells * 6);
    const uv = geo.attributes.uv!;
    for (const p of topo.panels) {
      expect(uv.getX(p.node0 + 1) - uv.getX(p.node0)).toBe(2);
      expect(uv.getY(p.node0 + p.layout.nu) - uv.getY(p.node0)).toBe(2);
    }
    let max = 0;
    for (let i = 0; i < geo.index!.count; i++) max = Math.max(max, geo.index!.getX(i));
    expect(max).toBe(topo.nodeCount - 1);
  });
});

describe('shirt numbers', () => {
  it('sit on the back of the torso, just proud of the shirt', () => {
    const geo = numberPatchGeometry();
    const pos = geo.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      expect(pos.getZ(i)).toBeLessThan(0);
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      const torso = torsoRadius(pos.getY(i));
      expect(r).toBeGreaterThan(torso);
      expect(r).toBeLessThan(torso * 1.06);
    }
  });

  it('read the right way round from behind: the texture runs from the player’s left to their right', () => {
    // The player faces +z; from behind, the viewer's left is the player's left (+x).
    const geo = numberPatchGeometry();
    const pos = geo.attributes.position!;
    const uv = geo.attributes.uv!;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getX(i) > 0.3) expect(uv.getX(i)).toBeLessThan(0.3);
      if (pos.getX(i) < -0.3) expect(uv.getX(i)).toBeGreaterThan(0.7);
    }
  });

  it('are dark on a light shirt and light on a dark one', () => {
    const luma = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    expect(luma(numberColor('#f3f3f0'))).toBeLessThan(0.1);
    expect(luma(numberColor('#f2c230'))).toBeLessThan(0.1);
    expect(luma(numberColor('#24467f'))).toBeGreaterThan(0.8);
    expect(luma(numberColor('#c62f2f'))).toBeGreaterThan(0.8);
  });
});
