/**
 * Per-ball aerodynamic coefficient tables over (Re, S), read with bilinear
 * interpolation. Inputs outside the table are clamped to the table edges
 * (see spec, "Outside the table ranges"), and the lookup reports when that
 * happened so the debug overlay can count clamped steps.
 */

export type Provenance = 'measured' | 'modelled';

/** A published data point that a table is fitted to (or checked against). */
export interface AnchorPoint {
  coefficient: 'cd' | 'cl' | 'cm' | 'knuckleAmplitude';
  re: number;
  s: number;
  value: number;
  /** Key into the table's `references`. */
  source: string;
  /**
   * `fit`: a point the table is fitted to; the milestone 1 exit check requires
   * the table to be within 5% of it. `check`: an independent point reported
   * for comparison only.
   */
  role: 'fit' | 'check';
  note?: string;
}

export interface Reference {
  citation: string;
  url?: string;
  note?: string;
}

export interface KnuckleTable {
  /** Reynolds numbers, ascending. */
  re: number[];
  /** RMS of the knuckle side-force coefficient C_S at S = 0. */
  amplitude: number[];
  /** Dominant frequency of the knuckle force (Hz). */
  frequency: number[];
  /** Knuckle force fades as exp(-(S/fadeS)²). */
  fadeS: number;
}

export interface AeroTableFile {
  id: string;
  name: string;
  description: string;
  version: number;
  /** Reynolds-number grid, ascending. */
  re: number[];
  /** Spin-parameter grid, ascending, starting at 0. */
  s: number[];
  /** Coefficients indexed [iRe][iS]. */
  cd: number[][];
  cl: number[][];
  cm: number[][];
  /** Provenance per coefficient and cell, indexed [iRe][iS]. */
  provenance: {
    cd: Provenance[][];
    cl: Provenance[][];
    cm: Provenance[][];
  };
  knuckle: KnuckleTable;
  /** Top launch speed for this ball (m/s); balls differ by about ±5 km/h. */
  topSpeed: number;
  anchors: AnchorPoint[];
  references: Record<string, Reference>;
  /** How the table was produced (generator script, model description). */
  generator: string;
}

export interface AeroCoefficients {
  cd: number;
  cl: number;
  cm: number;
  /** True when Re or S fell outside the table and was clamped. */
  clamped: boolean;
}

/** Index i and weight t such that x ≈ grid[i]·(1−t) + grid[i+1]·t, clamped. */
function locate(grid: readonly number[], x: number): { i: number; t: number; clamped: boolean } {
  const n = grid.length;
  if (x <= grid[0]!) return { i: 0, t: 0, clamped: x < grid[0]! };
  if (x >= grid[n - 1]!) return { i: n - 2, t: 1, clamped: x > grid[n - 1]! };
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (grid[mid]! <= x) lo = mid;
    else hi = mid;
  }
  const t = (x - grid[lo]!) / (grid[lo + 1]! - grid[lo]!);
  return { i: lo, t, clamped: false };
}

function bilerp(table: number[][], i: number, ti: number, j: number, tj: number): number {
  const r0 = table[i]!;
  const r1 = table[i + 1]!;
  const a = r0[j]! + (r0[j + 1]! - r0[j]!) * tj;
  const b = r1[j]! + (r1[j + 1]! - r1[j]!) * tj;
  return a + (b - a) * ti;
}

function lerp1(grid: readonly number[], values: readonly number[], x: number): number {
  const { i, t } = locate(grid, x);
  return values[i]! + (values[i + 1]! - values[i]!) * t;
}

export class AeroTable {
  readonly file: AeroTableFile;

  constructor(file: AeroTableFile) {
    validateTable(file);
    this.file = file;
  }

  get id(): string {
    return this.file.id;
  }

  get name(): string {
    return this.file.name;
  }

  lookup(re: number, s: number): AeroCoefficients {
    const { file } = this;
    const a = locate(file.re, re);
    const b = locate(file.s, s);
    return {
      cd: bilerp(file.cd, a.i, a.t, b.i, b.t),
      cl: bilerp(file.cl, a.i, a.t, b.i, b.t),
      cm: bilerp(file.cm, a.i, a.t, b.i, b.t),
      clamped: a.clamped || b.clamped,
    };
  }

  /** Knuckle C_S RMS amplitude and frequency at this Re, before the spin fade. */
  knuckle(re: number): { amplitude: number; frequency: number } {
    const k = this.file.knuckle;
    return { amplitude: lerp1(k.re, k.amplitude, re), frequency: lerp1(k.re, k.frequency, re) };
  }

  /** Spin fade for the knuckle force, 1 at S = 0. */
  knuckleFade(s: number): number {
    const x = s / this.file.knuckle.fadeS;
    return Math.exp(-x * x);
  }
}

export function validateTable(file: AeroTableFile): void {
  const nRe = file.re.length;
  const nS = file.s.length;
  if (nRe < 2 || nS < 2) throw new Error(`${file.id}: table needs at least 2×2 points`);
  for (let i = 1; i < nRe; i++) if (!(file.re[i]! > file.re[i - 1]!)) throw new Error(`${file.id}: Re grid not ascending`);
  for (let j = 1; j < nS; j++) if (!(file.s[j]! > file.s[j - 1]!)) throw new Error(`${file.id}: S grid not ascending`);
  for (const key of ['cd', 'cl', 'cm'] as const) {
    const t = file[key];
    if (t.length !== nRe || t.some((row) => row.length !== nS || row.some((v) => !Number.isFinite(v)))) {
      throw new Error(`${file.id}: ${key} table must be ${nRe}×${nS} finite numbers`);
    }
    const p = file.provenance[key];
    if (p.length !== nRe || p.some((row) => row.length !== nS)) {
      throw new Error(`${file.id}: ${key} provenance must be ${nRe}×${nS}`);
    }
  }
  const k = file.knuckle;
  if (k.re.length !== k.amplitude.length || k.re.length !== k.frequency.length || k.re.length < 2) {
    throw new Error(`${file.id}: knuckle table arrays must match and have at least 2 points`);
  }
}
