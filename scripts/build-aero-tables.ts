/**
 * Generates the per-ball aerodynamic coefficient tables in src/data/balls/.
 *
 *   npm run tables
 *
 * Three balls: Modern 6-panel, Classic 32 and Smooth. Their placeholder
 * tables are built from simple models fitted to the published wind-tunnel
 * points listed in `anchors`; every cell records whether it lies inside the range covered by
 * measurements ("measured") or is model extrapolation ("modelled"). CFD tables
 * will later replace these JSON files directly, with no code change.
 *
 * Speeds in the sources are converted to Re with this game's air
 * (ρ = 1.225 kg/m³, μ = 1.79e-5 Pa·s, D = 0.22 m), so Re = 15 056·v.
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AeroTableFile, AnchorPoint, Provenance, Reference } from '../src/physics/aero';
import { RE_PER_MPS } from '../src/physics/constants';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, '../src/data/balls');

const reOf = (v: number) => Math.round(RE_PER_MPS * v);
const vOf = (re: number) => re / RE_PER_MPS;

// ---------------------------------------------------------------------------
// Modern 6-panel (tournament balls of the Brazuca / Telstar 18 type)
// ---------------------------------------------------------------------------

/**
 * Non-spinning drag, Hossain et al. 2017 Eq. 5: a logistic drop through the
 * drag crisis plus a rising linear supercritical tail. Their Table 1 gives the
 * parameters per ball, fitted to wind-tunnel data.
 */
interface DragFit {
  a: number;
  vc: number;
  vs: number;
  bmin: number;
  bmax: number;
  vmin: number;
  vmax: number;
}
function cd0(p: DragFit, v: number): number {
  const logistic = (p.a - p.bmin) / (1 + Math.exp((v - p.vc) / p.vs));
  const x = v - p.vmin;
  const tail = (x / (1 + Math.exp(-x / p.vs))) * ((p.bmax - p.bmin) / (p.vmax - p.vmin));
  return logistic + p.bmin + tail;
}

/** Brazuca (Goff, Asai & Hong 2014 data, two seam orientations averaged). */
const BRAZUCA: DragFit = { a: 0.474, vc: 12.92, vs: 1.0, bmin: 0.1657, bmax: 0.2112, vmin: 14.61, vmax: 35.0 };
/** Tango 12, a 32-panel ball. */
const TANGO12: DragFit = { a: 0.5452, vc: 12.86, vs: 1.304, bmin: 0.1657, bmax: 0.1953, vmin: 16.22, vmax: 35.0 };
/** Jabulani, 8 thermally bonded panels with shallow grooves (Goff, Asai & Hong 2014 data). */
const JABULANI: DragFit = { a: 0.4839, vc: 18.69, vs: 1.377, bmin: 0.1413, bmax: 0.178, vmin: 23.29, vmax: 35.0 };

/**
 * Extra drag from spin. Asai et al. 2007 measured a linear rise with S for a
 * spinning ball at Re 3.3–4.6×10⁵ (slope 0.514 per unit S, as fitted by
 * Hossain et al. 2017); above their S ≈ 0.31 the rise is modelled to level off.
 */
const CD_SPIN_SLOPE = 0.514;
const CD_SPIN_MAX = 0.3;
function cdSpinExtra(s: number): number {
  return CD_SPIN_MAX * Math.tanh((CD_SPIN_SLOPE / CD_SPIN_MAX) * s);
}

/**
 * Supercritical lift, a saturating curve through the Asai et al. 2007 points
 * (S, C_L) = (0.06, 0.15) and (0.19, 0.29) quoted by Hossain et al. 2017,
 * levelling off at 0.34 as trajectory analyses report (Goff & Carré 2009, 2012).
 */
const CL_MAX = 0.34;
const CL_S0 = 0.1014;
const CL_P = 1.0335;
function clSuper(s: number): number {
  if (s <= 0) return 0;
  return CL_MAX * (1 - Math.exp(-Math.pow(s / CL_S0, CL_P)));
}

/**
 * Lift is reduced at low spin through and below the drag crisis (Hossain et
 * al. 2017 report C_L near zero at Re 1.3×10⁵), while high-spin lift survives
 * (Goff & Carré 2012: C_L ≈ 0.35 at Re 2×10⁵, S 0.5). Modelled.
 */
const CL_RE_LO = 1.4e5;
const CL_RE_HI = 2.4e5;
function smoothstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
/** `shift` moves the low-spin lift loss with the ball's drag crisis (1 = Modern 6-panel). */
function clOf(re: number, s: number, shift = 1): number {
  const r = smoothstep((re - CL_RE_LO * shift) / ((CL_RE_HI - CL_RE_LO) * shift));
  const highSpinKeep = 1 - Math.exp(-((s / 0.3) ** 2));
  return clSuper(s) * (r + (1 - r) * highSpinKeep);
}

/**
 * Spin-decay torque coefficient, C_M = k·S. k = 0.025 gives about 10% spin
 * loss over a 1.5 s flight at 17 m/s, matching the decay Goff & Carré 2009
 * observed (4–8% by the apex, about 10% by landing). Modelled.
 */
const CM_K = 0.025;
function cmOf(_re: number, s: number): number {
  return CM_K * s;
}

/**
 * Knuckle force: RMS of C_S at S = 0 and its dominant frequency.
 * Amplitude is calibrated so that non-spinning 30 m/s kicks scatter by about
 * 0.2–0.3 m at 25 m, as in the Hong & Asai 2014 kick-robot test of the
 * Brazuca (impact SD 0.20–0.45 m), and grows with speed between 20 and 30 m/s
 * as their wind-tunnel force fluctuations do. Frequency follows a zigzag
 * wavelength of about 21 m (Clanet 2015). Modelled; stays empirical (spec).
 */
const KNUCKLE_WAVELENGTH = 21;
const KNUCKLE_SPEEDS = [5, 10, 13, 16, 20, 25, 30, 35, 45];
const KNUCKLE_AMPLITUDE = [0.02, 0.033, 0.05, 0.065, 0.072, 0.085, 0.1, 0.105, 0.11];
/**
 * Classic 32: steadier flight, knuckle amplitude 0.8× the Modern ball's
 * (modelled). Smooth: the most knuckle. Hong & Asai 2014 found the Jabulani's
 * force fluctuations already the largest at 20 m/s and growing little with
 * speed, so its curve is higher and flatter (modelled).
 */
const KNUCKLE_AMPLITUDE_CLASSIC = KNUCKLE_AMPLITUDE.map((a) => Number((a * 0.8).toFixed(4)));
const KNUCKLE_AMPLITUDE_SMOOTH = [0.035, 0.06, 0.085, 0.105, 0.12, 0.128, 0.135, 0.138, 0.14];

const RE_GRID = [
  0.75e5, 1.0e5, 1.25e5, 1.5e5, 1.6e5, 1.7e5, 1.8e5, 1.9e5, 2.0e5, 2.1e5, 2.2e5, 2.35e5, 2.5e5, 2.75e5, 3.0e5, 3.5e5,
  4.0e5, 4.5e5, 5.0e5, 5.5e5, 6.0e5, 6.8e5,
];
const S_GRID = [0, 0.02, 0.04, 0.06, 0.08, 0.1, 0.13, 0.16, 0.19, 0.22, 0.26, 0.31, 0.4, 0.5, 0.6, 0.8, 1.0];

const round = (x: number, digits = 4) => Number(x.toFixed(digits));

const references: Record<string, Reference> = {
  hossain2017: {
    citation:
      'S. Hossain et al., "An Aerodynamic Analysis of Recent FIFA World Cup Balls", arXiv:1710.02784 (2017). Table 1 drag fits (Tango 12, Teamgeist, Jabulani, Brazuca) of wind-tunnel data; spin fits of Asai et al. (2007) data.',
    url: 'https://arxiv.org/abs/1710.02784',
  },
  gah2014: {
    citation:
      'J. E. Goff, T. Asai and S. Hong, "A comparison of Jabulani and Brazuca non-spin aerodynamics", Proc. IMechE Part P 228(3) (2014). Wind tunnel, 7–35 m/s.',
    note: 'Used through the Hossain et al. 2017 fit; the raw points have not been digitized yet.',
  },
  asai2007: {
    citation:
      'T. Asai, K. Seo, O. Kobayashi and R. Sakashita, "Fundamental aerodynamics of the soccer ball", Sports Engineering 10, 101–110 (2007).',
    url: 'https://doi.org/10.1007/BF02844207',
  },
  hongAsai2014: {
    citation:
      'S. Hong and T. Asai, "Effect of panel shape of soccer ball on its flight characteristics", Scientific Reports 4, 5068 (2014).',
    url: 'https://www.nature.com/articles/srep05068',
  },
  shankara2018: {
    citation:
      'P. S. Shankara, "Analysis of Cristiano Ronaldo\'s Free Kick using Computational Fluid Dynamics", icSPORTS 2018. Telstar 18 wind-tunnel validation values.',
    url: 'https://www.scitepress.org/Papers/2018/72360/72360.pdf',
  },
  goffCarre2009: {
    citation: 'J. E. Goff and M. J. Carré, "Trajectory analysis of a soccer ball", American Journal of Physics 77, 1020 (2009).',
  },
  goffCarre2012: {
    citation:
      'J. E. Goff and M. J. Carré, "Investigations into soccer aerodynamics via trajectory analysis and dust experiments", Procedia Engineering 34 (2012).',
    url: 'https://eprints.whiterose.ac.uk/id/eprint/98035/',
  },
  clanet2015: {
    citation: 'C. Clanet, "Sports ballistics", Annual Review of Fluid Mechanics 47, 455–478 (2015).',
  },
};

interface BallModel {
  id: string;
  name: string;
  description: string;
  drag: DragFit;
  /** Ball named in the drag anchors' notes. */
  dragBall: string;
  /** Source key of the drag data. */
  dragSource: string;
  /** Speeds (m/s) the drag fit is anchored at, inside the tunnel range. */
  dragSpeeds: number[];
  /** Low-spin lift loss moves with the drag crisis (1 = Modern). */
  liftShift: number;
  /**
   * Role of the shared spin points (Teamgeist data, Re 3.3×10⁵). A ball whose
   * drag crisis lies near that Re only reports them as checks.
   */
  spinRole: 'fit' | 'check';
  /** Extra Re nodes where this ball's drag crisis tail needs them. */
  extraRe?: number[];
  knuckleAmplitude: number[];
  topSpeed: number;
  /** Independent checks for this ball. */
  checks: AnchorPoint[];
  generatorNote: string;
}

/** Spin anchors shared by all balls: spin data exists for one ball type only. */
function spinAnchors(role: 'fit' | 'check'): AnchorPoint[] {
  const other = role === 'check' ? '; Teamgeist data, this ball is still in its drag crisis there' : '';
  return [
    { coefficient: 'cl', re: 333_793, s: 0.06, value: 0.15, source: 'asai2007', role, note: `Empirical point quoted in Hossain et al. 2017${other}` },
    { coefficient: 'cl', re: 333_793, s: 0.19, value: 0.29, source: 'asai2007', role, note: `Reference point of the Hossain et al. 2017 lift fit, Re = 333 793${other}` },
    { coefficient: 'cl', re: 333_793, s: 0.31, value: 0.33, source: 'asai2007', role: 'check', note: 'Value quoted by Hossain et al. 2017' },
    { coefficient: 'cl', re: reOf(14), s: 0.5, value: 0.35, source: 'goffCarre2012', role: 'check', note: 'Teamgeist, trajectory analysis' },
    { coefficient: 'cl', re: 2.75e5, s: 0.25, value: 0.3, source: 'goffCarre2009', role: 'check', note: 'Topspin launch 2, trajectory analysis (C_L ≈ −0.30)' },
    { coefficient: 'cl', re: 2.6e5, s: 0.49, value: 0.29, source: 'goffCarre2009', role: 'check', note: 'Topspin launch 1, trajectory analysis' },
    { coefficient: 'cl', re: 2.72e5, s: 0.71, value: 0.31, source: 'goffCarre2009', role: 'check', note: 'Topspin launch 3, trajectory analysis' },
  ];
}

function buildAnchors(m: BallModel): AnchorPoint[] {
  const a: AnchorPoint[] = [];
  // Non-spinning drag across the tunnel range (Hossain 2017 fit).
  for (const v of m.dragSpeeds) {
    a.push({
      coefficient: 'cd',
      re: reOf(v),
      s: 0,
      value: round(cd0(m.drag, v)),
      source: m.dragSource,
      role: 'fit',
      note: `${m.dragBall} at ${v} m/s, read from the Hossain et al. 2017 fit (Eq. 5, Table 1)`,
    });
  }
  a.push(...spinAnchors(m.spinRole));
  a.push(...m.checks);
  a.push({ coefficient: 'cd', re: reOf(27), s: 0.18, value: 0.25, source: 'asai2007', role: 'check', note: 'Teamgeist, 27 m/s, 7 rev/s' });
  return a;
}

function buildBall(m: BallModel): AeroTableFile {
  const cd: number[][] = [];
  const cl: number[][] = [];
  const cm: number[][] = [];
  const pcd: Provenance[][] = [];
  const pcl: Provenance[][] = [];
  const pcm: Provenance[][] = [];
  const tunnelLo = reOf(7);
  const tunnelHi = reOf(35);
  const spinLo = 333_793;
  const spinHi = 455_172;
  const grid = [...RE_GRID, ...(m.extraRe ?? [])].sort((x, y) => x - y);
  for (const re of grid) {
    const v = vOf(re);
    const rowCd: number[] = [];
    const rowCl: number[] = [];
    const rowCm: number[] = [];
    const rpCd: Provenance[] = [];
    const rpCl: Provenance[] = [];
    const rpCm: Provenance[] = [];
    for (const s of S_GRID) {
      rowCd.push(round(cd0(m.drag, v) + cdSpinExtra(s)));
      rowCl.push(round(clOf(re, s, m.liftShift)));
      rowCm.push(round(cmOf(re, s), 5));
      const inTunnel = re >= tunnelLo && re <= tunnelHi;
      const inSpinData = re >= spinLo * 0.97 && re <= spinHi * 1.03 && s <= 0.31;
      rpCd.push((s === 0 && inTunnel) || inSpinData ? 'measured' : 'modelled');
      rpCl.push(inSpinData && s >= 0.06 ? 'measured' : 'modelled');
      rpCm.push('modelled');
    }
    cd.push(rowCd);
    cl.push(rowCl);
    cm.push(rowCm);
    pcd.push(rpCd);
    pcl.push(rpCl);
    pcm.push(rpCm);
  }
  const knuckleRe = KNUCKLE_SPEEDS.map(reOf);
  return {
    id: m.id,
    name: m.name,
    description: m.description,
    version: 1,
    re: grid,
    s: S_GRID,
    cd,
    cl,
    cm,
    provenance: { cd: pcd, cl: pcl, cm: pcm },
    knuckle: {
      re: knuckleRe,
      amplitude: m.knuckleAmplitude,
      frequency: KNUCKLE_SPEEDS.map((v) => round(v / KNUCKLE_WAVELENGTH, 3)),
      fadeS: 0.04,
    },
    topSpeed: m.topSpeed,
    anchors: buildAnchors(m),
    references,
    generator: m.generatorNote,
  };
}

const COMMON_MODEL =
  'C_D = drag fit + 0.3·tanh(1.713·S); C_L = 0.34·(1 − exp(−(S/0.1014)^1.0335)), reduced at low spin below the drag crisis; C_M = 0.025·S';

const MODELS: BallModel[] = [
  {
    id: 'modern6',
    name: 'Modern 6-panel',
    description:
      'Few panels, deep seams; the typical modern tournament feel. Placeholder tables fitted to published wind-tunnel data for balls of this type (Brazuca, Telstar 18, Teamgeist spin data).',
    drag: BRAZUCA,
    dragBall: 'Brazuca',
    dragSource: 'gah2014',
    dragSpeeds: [7, 9, 11, 12, 13, 14, 15, 16, 18, 20, 25, 30, 35],
    liftShift: 1,
    spinRole: 'fit',
    knuckleAmplitude: KNUCKLE_AMPLITUDE,
    topSpeed: 38.9,
    checks: [
      { coefficient: 'cd', re: reOf(30.85), s: 0, value: 0.201, source: 'shankara2018', role: 'check', note: 'Telstar 18 wind-tunnel value at 69 mph' },
      { coefficient: 'cd', re: reOf(33.97), s: 0, value: 0.196, source: 'shankara2018', role: 'check', note: 'Telstar 18 wind-tunnel value at 76 mph' },
      { coefficient: 'cd', re: 2.35e5, s: 0, value: 0.155, source: 'hongAsai2014', role: 'check', note: 'Brazuca Cd at its critical Re (2.2–2.5×10⁵), average of two orientations' },
    ],
    generatorNote:
      'scripts/build-aero-tables.ts. C_D = Brazuca non-spin fit (Hossain 2017 Eq. 5) + 0.3·tanh(1.713·S); C_L = 0.34·(1 − exp(−(S/0.1014)^1.0335)), reduced at low spin below Re 2.4×10⁵; C_M = 0.025·S; knuckle C_S RMS calibrated to kick-robot scatter.',
  },
  {
    id: 'classic32',
    name: 'Classic 32',
    description:
      'Traditional 32-panel ball; steady flight. Placeholder tables: drag from the Hossain et al. 2017 fit of the 32-panel Tango 12, whose drop through the drag crisis starts at a lower speed and is more gradual than the Modern ball’s; spin data shared with the other balls; knuckle 0.8× the Modern ball (modelled).',
    drag: TANGO12,
    dragBall: 'Tango 12 (32 panels)',
    dragSource: 'hossain2017',
    dragSpeeds: [7, 9, 11, 12, 13, 14, 15, 16, 18, 20, 25, 30, 35],
    liftShift: 1,
    spinRole: 'fit',
    knuckleAmplitude: KNUCKLE_AMPLITUDE_CLASSIC,
    topSpeed: 38.3,
    checks: [
      { coefficient: 'cd', re: 2.65e5, s: 0, value: 0.165, source: 'hongAsai2014', role: 'check', note: 'Conventional 32-panel ball Cd at its critical Re (2.5–2.8×10⁵), average of two orientations' },
    ],
    generatorNote: `scripts/build-aero-tables.ts. Drag: Tango 12 non-spin fit (Hossain 2017 Eq. 5, Table 1). ${COMMON_MODEL}; knuckle C_S RMS 0.8× the Modern 6-panel (modelled).`,
  },
  {
    id: 'smooth',
    name: 'Smooth',
    description:
      'Shallow seams; drag crisis at higher speed, knuckles the most. Placeholder tables: drag from the Goff, Asai & Hong 2014 Jabulani data (Hossain et al. 2017 fit); low-spin lift loss moved up with the drag crisis and knuckle force raised (both modelled).',
    drag: JABULANI,
    dragBall: 'Jabulani',
    dragSource: 'gah2014',
    dragSpeeds: [7, 10, 13, 15, 17, 18, 19, 20, 22, 25, 30, 35],
    liftShift: JABULANI.vc / BRAZUCA.vc,
    spinRole: 'check',
    extraRe: [3.25e5],
    knuckleAmplitude: KNUCKLE_AMPLITUDE_SMOOTH,
    topSpeed: 39.7,
    checks: [
      { coefficient: 'cd', re: 3.45e5, s: 0, value: 0.14, source: 'hongAsai2014', role: 'check', note: 'Jabulani Cd at its critical Re (3.3–3.6×10⁵), average of two orientations' },
    ],
    generatorNote: `scripts/build-aero-tables.ts. Drag: Jabulani non-spin fit (Hossain 2017 Eq. 5, Table 1). ${COMMON_MODEL}, the low-spin loss moved up by vc ratio ${round(JABULANI.vc / BRAZUCA.vc, 3)}; knuckle C_S RMS raised and flattened (modelled, after Hong & Asai 2014).`,
  },
];

for (const m of MODELS) {
  const table = buildBall(m);
  const path = resolve(outDir, `${table.id}.json`);
  // One table row per line keeps the JSON readable and diffs small.
  const json = JSON.stringify(table, null, 1).replace(/\[([^\[\]{}]*)\]/g, (_m, inner: string) => `[${inner.replace(/\s+/g, '')}]`);
  writeFileSync(path, json + '\n');
  console.log(`wrote ${path}`);
}
