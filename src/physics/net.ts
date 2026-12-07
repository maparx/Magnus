/**
 * Goal net (spec, "Collisions": net): a spring-damper mesh that deforms and
 * catches the ball, stepped with the physics core.
 *
 * The net is four panels (back, roof, two sides), each a grid of point
 * masses joined by springs along the grid lines, like the strands of a real
 * net. Every panel edge is held: by the posts and bar at the front, pegs in
 * the ground, and the back frame. The strands are slightly slack and only
 * pull (a rope cannot push), so the net hangs under its own weight and bags
 * around the ball. Strand hysteresis and air drag take the ball's energy,
 * so a shot drops into the goal instead of bouncing back out.
 *
 * The ball meets each panel as a height field over the panel's rest
 * surface (see `contact`), through inelastic contact impulses with friction,
 * so a spinning ball grips and runs along the net. The side of each panel the
 * ball is on is fixed when the ball first comes near, so the ball can never
 * pass through the net, however deep it presses.
 *
 * While the ball is near the net, ball and net are stepped together with 4
 * substeps per 1/240 s physics step (960 Hz, semi-implicit Euler). Away from the net the ball keeps its RK4 step, and
 * panels that have stopped moving sleep, so the net costs nothing in flight.
 */
import { BALL_INERTIA, BALL_MASS, BALL_RADIUS, FRAME, G, GOAL_LINE_BACK, NET_SHAPE } from './constants';
import type { State } from './dynamics';

export interface NetParams {
  /** Mass per square metre of net (kg/m²). */
  density: number;
  /** Spring constant of one grid strand (N/m). */
  stiffness: number;
  /** Slack: strand rest length as a fraction over the grid spacing. */
  slack: number;
  /**
   * Share of a strand's tension that remains while it shortens again (0–1).
   * A real net's knots slip and its braids rub, so it gives back little of
   * the energy a ball puts into it: a shot drops into the goal instead of
   * bouncing back out.
   */
  recovery: number;
  /** Air drag on the net, per node (N·s/m). */
  airDrag: number;
  /** Overlap between ball and net is pushed out at this rate (1/s)... */
  pushOutRate: number;
  /** ...but never faster than this (m/s). */
  pushOut: number;
  /** Friction between ball and net. */
  friction: number;
}

export const DEFAULT_NET: Readonly<NetParams> = Object.freeze({
  density: 0.2,
  stiffness: 1000,
  slack: 0.12,
  recovery: 0.02,
  airDrag: 1.0,
  pushOutRate: 20,
  pushOut: 0.05,
  friction: 0.4,
});

/** Live values; the debug overlay can tune them on a phone. */
export const NET: NetParams = { ...DEFAULT_NET };

/** Grid spacing of the simulated strands (m). Real nets are about 0.12 m. */
export const NET_SPACING = 0.24;
export const NET_SUBSTEPS = 4;

/** Ball engages a panel this far beyond touching distance (m). */
const ENGAGE_MARGIN = 0.25;
/** A panel sleeps after this many quiet physics steps. */
const SLEEP_STEPS = 48;
/** Node speed (m/s) below which a panel counts as quiet. */
const SLEEP_SPEED = 0.03;

const X = FRAME.postX;
const H = FRAME.barY;
const Z0 = GOAL_LINE_BACK;
const zBack = (y: number) => -(NET_SHAPE.depthBottom + ((NET_SHAPE.depthTop - NET_SHAPE.depthBottom) * y) / H);

export type PanelName = 'back' | 'roof' | 'left' | 'right';

/** Static layout of one panel: its grid and the rest surface it hangs from. */
interface PanelLayout {
  name: PanelName;
  nu: number;
  nv: number;
  /** Rest position of grid point (u, v) in [0, 1]². */
  at(u: number, v: number): [number, number, number];
  /** Grid coordinates (u, v) of a point projected onto the rest surface. */
  uv(x: number, y: number, z: number): [number, number];
  /** Rest-surface extent along u and v (m). */
  size: [number, number];
  /** Unit directions of increasing u and v on the rest surface. */
  eu: [number, number, number];
  ev: [number, number, number];
  /** Unit normal of the rest surface pointing into the goal, and its offset. */
  normal: [number, number, number];
  offset: number;
}

function plane(a: number[], b: number[], c: number[], inside: number[]): { normal: [number, number, number]; offset: number } {
  const ux = b[0]! - a[0]!;
  const uy = b[1]! - a[1]!;
  const uz = b[2]! - a[2]!;
  const vx = c[0]! - a[0]!;
  const vy = c[1]! - a[1]!;
  const vz = c[2]! - a[2]!;
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz);
  nx /= l;
  ny /= l;
  nz /= l;
  let offset = nx * a[0]! + ny * a[1]! + nz * a[2]!;
  if (nx * inside[0]! + ny * inside[1]! + nz * inside[2]! - offset < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
    offset = -offset;
  }
  return { normal: [nx, ny, nz], offset };
}

function unit(v: number[]): [number, number, number] {
  const l = Math.hypot(v[0]!, v[1]!, v[2]!);
  return [v[0]! / l, v[1]! / l, v[2]! / l];
}

const INSIDE = [0, H / 2, (Z0 + zBack(H / 2)) / 2];
const cells = (len: number) => Math.max(2, Math.round(len / NET_SPACING));
const sideDepth = (NET_SHAPE.depthBottom + NET_SHAPE.depthTop) / 2 + Z0;

function layouts(): PanelLayout[] {
  const back: PanelLayout = {
    name: 'back',
    nu: cells(2 * X) + 1,
    nv: cells(Math.hypot(H, NET_SHAPE.depthBottom - NET_SHAPE.depthTop)) + 1,
    at: (u, v) => [-X + 2 * X * u, H * v, zBack(H * v)],
    uv: (x, y) => [(x + X) / (2 * X), y / H],
    size: [2 * X, Math.hypot(H, NET_SHAPE.depthBottom - NET_SHAPE.depthTop)],
    eu: [1, 0, 0],
    ev: unit([0, H, NET_SHAPE.depthBottom - NET_SHAPE.depthTop]),
    ...plane([-X, 0, zBack(0)], [X, 0, zBack(0)], [0, H, zBack(H)], INSIDE),
  };
  const roofDepth = NET_SHAPE.depthTop + Z0;
  const roof: PanelLayout = {
    name: 'roof',
    nu: back.nu,
    nv: cells(roofDepth) + 1,
    at: (u, v) => [-X + 2 * X * u, H, Z0 + (zBack(H) - Z0) * v],
    uv: (x, _y, z) => [(x + X) / (2 * X), (z - Z0) / (zBack(H) - Z0)],
    size: [2 * X, roofDepth],
    eu: [1, 0, 0],
    ev: [0, 0, -1],
    ...plane([-X, H, Z0], [X, H, Z0], [0, H, zBack(H)], INSIDE),
  };
  const side = (name: 'left' | 'right', sx: number): PanelLayout => ({
    name,
    nu: cells(sideDepth) + 1,
    nv: back.nv,
    at: (u, v) => [sx * X, H * v, Z0 + (zBack(H * v) - Z0) * u],
    uv: (_x, y, z) => {
      const v = y / H;
      return [(z - Z0) / (zBack(Math.min(H, Math.max(0, y))) - Z0), v];
    },
    size: [sideDepth, H],
    eu: [0, 0, -1],
    ev: [0, 1, 0],
    ...plane([sx * X, 0, Z0], [sx * X, H, Z0], [sx * X, 0, zBack(0)], INSIDE),
  });
  return [back, roof, side('left', -1), side('right', 1)];
}

/** One panel's slice of the shared node and spring arrays, plus its run-time state. */
export interface Panel {
  layout: PanelLayout;
  /** First node index. */
  node0: number;
  /** First and one-past-last spring index. */
  spring0: number;
  spring1: number;
  awake: boolean;
  quietSteps: number;
  /** Which side of the panel the ball is on: +1 inside the goal, −1 outside, 0 not yet near. */
  side: number;
  /** Largest node distance from the rest surface (m), for the engagement test. */
  maxDisp: number;
  /** True while the ball is close enough to touch this panel. */
  engaged: boolean;
  /** +1 if the grid winding's triangle normals point into the goal, else −1. */
  winding: number;
}

interface Topology {
  panels: { layout: PanelLayout; node0: number; spring0: number; spring1: number; winding: number }[];
  nodeCount: number;
  springA: Int32Array;
  springB: Int32Array;
  springRest: Float64Array;
  invMass: Float64Array;
  mass: Float64Array;
  /** Rest-surface positions, 3 per node. */
  rest: Float64Array;
  /** Hanging equilibrium under gravity, 3 per node (filled by settle). */
  settled: Float64Array | null;
}

let TOPOLOGY: Topology | null = null;

function buildTopology(): Topology {
  const ls = layouts();
  let nodeCount = 0;
  let springCount = 0;
  for (const l of ls) {
    nodeCount += l.nu * l.nv;
    springCount += (l.nu - 1) * l.nv + l.nu * (l.nv - 1);
  }
  const rest = new Float64Array(nodeCount * 3);
  const mass = new Float64Array(nodeCount);
  const invMass = new Float64Array(nodeCount);
  const springA = new Int32Array(springCount);
  const springB = new Int32Array(springCount);
  const springRest = new Float64Array(springCount);
  const panels: Topology['panels'] = [];
  let n = 0;
  let s = 0;
  for (const l of ls) {
    const node0 = n;
    const spring0 = s;
    for (let j = 0; j < l.nv; j++) {
      for (let i = 0; i < l.nu; i++) {
        const p = l.at(i / (l.nu - 1), j / (l.nv - 1));
        rest.set(p, n * 3);
        n++;
      }
    }
    const idx = (i: number, j: number) => node0 + j * l.nu + i;
    const dist = (a: number, b: number) =>
      Math.hypot(rest[a * 3]! - rest[b * 3]!, rest[a * 3 + 1]! - rest[b * 3 + 1]!, rest[a * 3 + 2]! - rest[b * 3 + 2]!);
    for (let j = 0; j < l.nv; j++) {
      for (let i = 0; i < l.nu; i++) {
        const a = idx(i, j);
        const add = (b: number) => {
          springA[s] = a;
          springB[s] = b;
          springRest[s] = dist(a, b);
          s++;
          // Each strand carries half its length's worth of net to each end.
          const m = 0.5 * dist(a, b) * NET_SPACING * NET.density * 0.5;
          mass[a] = mass[a]! + m;
          mass[b] = mass[b]! + m;
        };
        if (i + 1 < l.nu) add(idx(i + 1, j));
        if (j + 1 < l.nv) add(idx(i, j + 1));
        const pinned = i === 0 || j === 0 || i === l.nu - 1 || j === l.nv - 1;
        invMass[a] = pinned ? 0 : 1;
      }
    }
    // Winding: normal of the first cell's triangle (n00, n10, n11) against the inward normal.
    const n00 = node0 * 3;
    const n10 = (node0 + 1) * 3;
    const n11 = (node0 + l.nu + 1) * 3;
    const e1 = [rest[n10]! - rest[n00]!, rest[n10 + 1]! - rest[n00 + 1]!, rest[n10 + 2]! - rest[n00 + 2]!];
    const e2 = [rest[n11]! - rest[n00]!, rest[n11 + 1]! - rest[n00 + 1]!, rest[n11 + 2]! - rest[n00 + 2]!];
    const cn = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const winding = cn[0]! * l.normal[0] + cn[1]! * l.normal[1] + cn[2]! * l.normal[2] >= 0 ? 1 : -1;
    panels.push({ layout: l, node0, spring0, spring1: s, winding });
  }
  for (let i = 0; i < nodeCount; i++) if (invMass[i]) invMass[i] = 1 / mass[i]!;
  return { panels, nodeCount, springA, springB, springRest, invMass, mass, rest, settled: null };
}

function topology(): Topology {
  if (!TOPOLOGY) TOPOLOGY = buildTopology();
  if (!TOPOLOGY.settled) {
    const net = new Net(true);
    net.settle();
    TOPOLOGY.settled = Float64Array.from(net.pos);
  }
  return TOPOLOGY;
}

let REST_NET: Net | null = null;

/** The still, hanging net (shared; for drawing between shots). */
export function restNet(): Net {
  if (!REST_NET || REST_NET.topo.settled === null) REST_NET = new Net();
  return REST_NET;
}

/** Recomputes the hanging shape after the net parameters change (debug tuning). */
export function resettleNet(): void {
  if (TOPOLOGY) TOPOLOGY.settled = null;
  REST_NET = null;
}

/** Ball–net contact found in one substep, for the flight's contact log. */
export interface NetTouch {
  panel: PanelName;
  /** Normal force (N). */
  force: number;
}

export class Net {
  readonly topo: Topology;
  readonly pos: Float64Array;
  readonly vel: Float64Array;
  readonly panels: Panel[];
  private readonly force: Float64Array;
  /** Strongest contact force in the last step (N), and on which panel. */
  lastTouch: NetTouch | null = null;
  /** Bumped whenever node positions change, so the view redraws only then. */
  version = 0;

  /** `raw` skips the settled shape (used once, to compute it). */
  constructor(raw = false) {
    this.topo = raw ? (TOPOLOGY ?? (TOPOLOGY = buildTopology())) : topology();
    const t = this.topo;
    this.pos = Float64Array.from(raw || !t.settled ? t.rest : t.settled);
    this.vel = new Float64Array(t.nodeCount * 3);
    this.force = new Float64Array(t.nodeCount * 3);
    this.panels = t.panels.map((p) => ({ ...p, awake: raw, quietSteps: 0, side: 0, maxDisp: 0, engaged: false }));
  }

  get awake(): boolean {
    return this.panels.some((p) => p.awake);
  }

  /** Lets the net hang under gravity until it is still (done once, then cached). */
  settle(): void {
    const drag = NET.airDrag;
    NET.airDrag = 0.5;
    for (const p of this.panels) p.awake = true;
    const dt = 1 / (240 * NET_SUBSTEPS);
    for (let i = 0; i < 240 * NET_SUBSTEPS * 2; i++) this.substep(dt, null);
    NET.airDrag = drag;
    this.vel.fill(0);
    for (const p of this.panels) {
      p.awake = false;
      this.updateDisp(p);
    }
  }

  private updateDisp(p: Panel): void {
    const l = p.layout;
    const [nx, ny, nz] = l.normal;
    let m = 0;
    const n0 = p.node0;
    const n1 = n0 + l.nu * l.nv;
    const pos = this.pos;
    for (let i = n0; i < n1; i++) {
      const d = Math.abs(nx * pos[i * 3]! + ny * pos[i * 3 + 1]! + nz * pos[i * 3 + 2]! - l.offset);
      if (d > m) m = d;
    }
    p.maxDisp = m;
  }

  /**
   * Updates which panels the ball is near. Returns true if any is: the caller
   * then steps ball and net together.
   */
  engage(y: State): boolean {
    let any = false;
    const bx = y[0]!;
    const by = y[1]!;
    const bz = y[2]!;
    // Quick reject: far from the goal box.
    if (bz > ENGAGE_MARGIN + BALL_RADIUS + 0.5 || Math.abs(bx) > X + 1.5 || by > H + 1.5) {
      for (const p of this.panels) p.engaged = false;
      return false;
    }
    for (const p of this.panels) {
      const l = p.layout;
      const [u, v] = l.uv(bx, by, bz);
      const du = BALL_RADIUS / NET_SPACING / (l.nu - 1);
      const dv = BALL_RADIUS / NET_SPACING / (l.nv - 1);
      const d = l.normal[0] * bx + l.normal[1] * by + l.normal[2] * bz - l.offset;
      const near = u > -du && u < 1 + du && v > -dv && v < 1 + dv && Math.abs(d) < BALL_RADIUS + ENGAGE_MARGIN + p.maxDisp;
      if (near && p.side === 0) p.side = d >= 0 ? 1 : -1;
      p.engaged = near;
      if (near) {
        p.awake = true;
        p.quietSteps = 0;
        any = true;
      }
    }
    return any;
  }

  /**
   * One physics step of the net alone (ball away from it): steps the awake
   * panels and puts quiet ones to sleep.
   */
  step(dt: number): void {
    if (!this.awake) return;
    const h = dt / NET_SUBSTEPS;
    for (let i = 0; i < NET_SUBSTEPS; i++) this.substep(h, null);
    this.endStep();
  }

  /** Bookkeeping after a physics step: displacement bounds and sleeping. */
  endStep(): void {
    this.version++;
    for (const p of this.panels) {
      if (!p.awake) continue;
      this.updateDisp(p);
      if (p.engaged) continue;
      const l = p.layout;
      let v2 = 0;
      for (let i = p.node0 * 3; i < (p.node0 + l.nu * l.nv) * 3; i += 3) {
        const s = this.vel[i]! ** 2 + this.vel[i + 1]! ** 2 + this.vel[i + 2]! ** 2;
        if (s > v2) v2 = s;
      }
      if (v2 < SLEEP_SPEED * SLEEP_SPEED) {
        if (++p.quietSteps >= SLEEP_STEPS) {
          p.awake = false;
          for (let i = p.node0 * 3; i < (p.node0 + l.nu * l.nv) * 3; i++) this.vel[i] = 0;
        }
      } else p.quietSteps = 0;
    }
  }

  /**
   * One substep of the awake panels: strand and gravity forces, then (with a
   * ball whose velocity is already advanced for this substep) the ball–net
   * contact impulses, and finally the node positions. The
   * caller moves the ball with its new velocity afterwards.
   */
  substep(h: number, ball: State | null): void {
    const t = this.topo;
    const pos = this.pos;
    const vel = this.vel;
    const f = this.force;
    const P = NET;
    for (const p of this.panels) {
      if (!p.awake) continue;
      const l = p.layout;
      const a0 = p.node0 * 3;
      const a1 = (p.node0 + l.nu * l.nv) * 3;
      for (let i = a0; i < a1; i += 3) {
        const m = t.mass[i / 3]!;
        f[i] = -P.airDrag * vel[i]!;
        f[i + 1] = -m * G - P.airDrag * vel[i + 1]!;
        f[i + 2] = -P.airDrag * vel[i + 2]!;
      }
      // Strands pull only, once their slack is taken up.
      for (let s = p.spring0; s < p.spring1; s++) {
        const a = t.springA[s]! * 3;
        const b = t.springB[s]! * 3;
        const dx = pos[b]! - pos[a]!;
        const dy = pos[b + 1]! - pos[a + 1]!;
        const dz = pos[b + 2]! - pos[a + 2]!;
        const len = Math.hypot(dx, dy, dz);
        const rest = t.springRest[s]! * (1 + P.slack);
        if (len <= rest) continue;
        // Hysteresis: a strand that is shortening gives back only part of
        // the force it took to stretch it (knots slip, braids rub).
        const vrel = (vel[b]! - vel[a]!) * dx + (vel[b + 1]! - vel[a + 1]!) * dy + (vel[b + 2]! - vel[a + 2]!) * dz;
        const fs = ((vrel < 0 ? P.recovery : 1) * P.stiffness * (len - rest)) / len;
        f[a] = f[a]! + fs * dx;
        f[a + 1] = f[a + 1]! + fs * dy;
        f[a + 2] = f[a + 2]! + fs * dz;
        f[b] = f[b]! - fs * dx;
        f[b + 1] = f[b + 1]! - fs * dy;
        f[b + 2] = f[b + 2]! - fs * dz;
      }
      const n1 = p.node0 + l.nu * l.nv;
      for (let n = p.node0; n < n1; n++) {
        const im = t.invMass[n]!;
        if (im === 0) continue;
        const i = n * 3;
        vel[i] = vel[i]! + f[i]! * im * h;
        vel[i + 1] = vel[i + 1]! + f[i + 1]! * im * h;
        vel[i + 2] = vel[i + 2]! + f[i + 2]! * im * h;
      }
    }
    if (ball) for (const p of this.panels) if (p.engaged) this.contact(p, ball, h);
    for (const p of this.panels) {
      if (!p.awake) continue;
      const l = p.layout;
      const n1 = p.node0 + l.nu * l.nv;
      for (let n = p.node0; n < n1; n++) {
        if (t.invMass[n] === 0) continue;
        const i = n * 3;
        pos[i] = pos[i]! + vel[i]! * h;
        pos[i + 1] = pos[i + 1]! + vel[i + 1]! * h;
        pos[i + 2] = pos[i + 2]! + vel[i + 2]! * h;
        if (pos[i + 1]! < 0) {
          pos[i + 1] = 0;
          if (vel[i + 1]! < 0) vel[i + 1] = 0;
          vel[i] = vel[i]! * 0.9;
          vel[i + 2] = vel[i + 2]! * 0.9;
        }
      }
    }
  }

  /**
   * Ball–panel contact. Each panel is treated as a height field over its rest
   * surface: the ball must stay at least a radius from the net, measured
   * along the panel's rest normal, on the side it came from. The net height
   * under the ball centre is interpolated from the four nodes of its cell, so
   * the ball cannot slip between strands, and nodes under the rest of the
   * ball are kept outside the ball's surface, so the net wraps around it.
   * Contacts are inelastic velocity constraints: they store no energy and
   * stay stable however light the net is.
   */
  private contact(p: Panel, y: State, h: number): void {
    const l = p.layout;
    const pos = this.pos;
    const im = this.topo.invMass;
    const side = p.side || 1;
    const [nx0, ny0, nz0] = l.normal;
    const nx = side * nx0;
    const ny = side * ny0;
    const nz = side * nz0;
    const off = side * l.offset;
    const bx = y[0]!;
    const by = y[1]!;
    const bz = y[2]!;
    const wb = nx * bx + ny * by + nz * bz - off;
    const [u, v] = l.uv(bx, by, bz);
    // Just past a panel's edge (a corner, where the next panel has bagged
    // outward) the held edge itself is the net: clamp to it.
    const fu = Math.min(l.nu - 1, Math.max(0, u * (l.nu - 1)));
    const fv = Math.min(l.nv - 1, Math.max(0, v * (l.nv - 1)));
    const ci = Math.min(l.nu - 2, Math.floor(fu));
    const cj = Math.min(l.nv - 2, Math.floor(fv));
    const a = fu - ci;
    const b = fv - cj;
    const n00 = p.node0 + cj * l.nu + ci;
    const nodes = [n00, n00 + 1, n00 + l.nu, n00 + l.nu + 1];
    const weights = [(1 - a) * (1 - b), a * (1 - b), (1 - a) * b, a * b];
    const wk = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const n = nodes[k]! * 3;
      wk[k] = nx * pos[n]! + ny * pos[n + 1]! + nz * pos[n + 2]! - off;
    }
    const ws = weights[0]! * wk[0]! + weights[1]! * wk[1]! + weights[2]! * wk[2]! + weights[3]! * wk[3]!;
    const [lu, lv] = l.size;
    const du = lu / (l.nu - 1);
    const dv = lv / (l.nv - 1);
    // Surface normal of the height field under the centre (it tilts where the
    // net bags), so a ball on a slope of the net rolls down it.
    const gu = ((1 - b) * (wk[1]! - wk[0]!) + b * (wk[3]! - wk[2]!)) / du;
    const gv = ((1 - a) * (wk[2]! - wk[0]!) + a * (wk[3]! - wk[1]!)) / dv;
    const [eux, euy, euz] = l.eu;
    const [evx, evy, evz] = l.ev;
    let sx = nx - gu * eux - gv * evx;
    let sy = ny - gu * euy - gv * evy;
    let sz = nz - gu * euz - gv * evz;
    const sl = Math.hypot(sx, sy, sz);
    sx /= sl;
    sy /= sl;
    sz /= sl;
    let touched = 0;
    // Net under the centre; the gap is measured along the rest normal and
    // projected on the surface normal.
    touched += this.push(y, h, nodes, weights, (wb - ws) / sl - BALL_RADIUS, sx, sy, sz);
    // Backstop: the centre itself never passes the net along the rest normal,
    // even where the bag is so steep that the slope normal points along it.
    touched += this.push(y, h, nodes, weights, wb - ws, nx, ny, nz);

    // Nodes under the rest of the ball: keep them outside the sphere.
    const reach = Math.ceil(BALL_RADIUS / Math.min(du, dv));
    for (let j = Math.max(1, cj - reach + 1); j <= Math.min(l.nv - 2, cj + reach); j++) {
      for (let i = Math.max(1, ci - reach + 1); i <= Math.min(l.nu - 2, ci + reach); i++) {
        const n = p.node0 + j * l.nu + i;
        if (im[n] === 0) continue;
        const qx = bx - pos[n * 3]!;
        const qy = by - pos[n * 3 + 1]!;
        const qz = bz - pos[n * 3 + 2]!;
        const dist = Math.hypot(qx, qy, qz);
        if (dist >= BALL_RADIUS || dist < 1e-6) continue;
        // Only nodes on the ball's own side of it.
        if (qx * nx + qy * ny + qz * nz <= 0) continue;
        touched += this.push(y, h, [n], [1], dist - BALL_RADIUS, qx / dist, qy / dist, qz / dist);
      }
    }
    if (touched > 0 && (!this.lastTouch || touched > this.lastTouch.force)) this.lastTouch = { panel: l.name, force: touched };
  }

  /**
   * One inelastic contact impulse along n̂ between the ball and a point of the
   * net (nodes with weights). `gap` < 0 is overlap, pushed out gently.
   * Includes Coulomb friction at the ball's surface. Returns the normal force
   * (N) for the contact log, or 0.
   */
  private push(y: State, h: number, nodes: number[], weights: number[], gap: number, nx: number, ny: number, nz: number): number {
    if (gap >= 0) return 0;
    const vel = this.vel;
    const im = this.topo.invMass;
    const P = NET;
    let netInv = 0;
    let qvx = 0;
    let qvy = 0;
    let qvz = 0;
    for (let k = 0; k < nodes.length; k++) {
      const n = nodes[k]! * 3;
      const w = weights[k]!;
      netInv += w * w * im[nodes[k]!]!;
      qvx += w * vel[n]!;
      qvy += w * vel[n + 1]!;
      qvz += w * vel[n + 2]!;
    }
    const vrn = (y[3]! - qvx) * nx + (y[4]! - qvy) * ny + (y[5]! - qvz) * nz;
    const target = Math.min(P.pushOut, P.pushOutRate * Math.max(0, -gap - 0.002));
    if (vrn >= target) return 0;
    const jn = (target - vrn) / (1 / BALL_MASS + netInv);

    // Friction at the ball's touching point c = −r·n̂, at most μ·jn.
    const r = BALL_RADIUS;
    const cx = -r * nx;
    const cy = -r * ny;
    const cz = -r * nz;
    const wx = y[6]!;
    const wy = y[7]!;
    const wz = y[8]!;
    let sx = y[3]! + (wy * cz - wz * cy) - qvx;
    let sy = y[4]! + (wz * cx - wx * cz) - qvy;
    let sz = y[5]! + (wx * cy - wy * cx) - qvz;
    const sn = sx * nx + sy * ny + sz * nz;
    sx -= sn * nx;
    sy -= sn * ny;
    sz -= sn * nz;
    const slip = Math.hypot(sx, sy, sz);
    let jtx = 0;
    let jty = 0;
    let jtz = 0;
    if (slip > 1e-9) {
      const stop = slip / (1 / BALL_MASS + (r * r) / BALL_INERTIA + netInv);
      const jt = Math.min(P.friction * jn, stop);
      jtx = (-jt * sx) / slip;
      jty = (-jt * sy) / slip;
      jtz = (-jt * sz) / slip;
    }
    const Jx = jn * nx + jtx;
    const Jy = jn * ny + jty;
    const Jz = jn * nz + jtz;
    y[3] = y[3]! + Jx / BALL_MASS;
    y[4] = y[4]! + Jy / BALL_MASS;
    y[5] = y[5]! + Jz / BALL_MASS;
    y[6] = wx + (cy * jtz - cz * jty) / BALL_INERTIA;
    y[7] = wy + (cz * jtx - cx * jtz) / BALL_INERTIA;
    y[8] = wz + (cx * jty - cy * jtx) / BALL_INERTIA;
    for (let k = 0; k < nodes.length; k++) {
      const n = nodes[k]!;
      const w = weights[k]! * im[n]!;
      vel[n * 3] = vel[n * 3]! - w * Jx;
      vel[n * 3 + 1] = vel[n * 3 + 1]! - w * Jy;
      vel[n * 3 + 2] = vel[n * 3 + 2]! - w * Jz;
    }
    return jn / h;
  }
}
