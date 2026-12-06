import { describe, expect, it } from 'vitest';
import { DEFAULT_BALL } from '../src/data/balls';
import { anchorReport } from '../src/reference/validation';
import { RE_PER_MPS } from '../src/physics/constants';

const t = DEFAULT_BALL;
const f = t.file;

describe('aero table', () => {
  it('returns grid values exactly at grid nodes', () => {
    for (const i of [0, 5, f.re.length - 1]) {
      for (const j of [0, 4, f.s.length - 1]) {
        const c = t.lookup(f.re[i]!, f.s[j]!);
        expect(c.cd).toBeCloseTo(f.cd[i]![j]!, 12);
        expect(c.cl).toBeCloseTo(f.cl[i]![j]!, 12);
        expect(c.cm).toBeCloseTo(f.cm[i]![j]!, 12);
        expect(c.clamped).toBe(false);
      }
    }
  });

  it('interpolates bilinearly between nodes', () => {
    const re = (f.re[3]! + f.re[4]!) / 2;
    const s = (f.s[2]! + f.s[3]!) / 2;
    const expected = (f.cd[3]![2]! + f.cd[3]![3]! + f.cd[4]![2]! + f.cd[4]![3]!) / 4;
    expect(t.lookup(re, s).cd).toBeCloseTo(expected, 12);
  });

  it('clamps Re and S to the table edges and reports it', () => {
    const lo = t.lookup(1000, 0);
    expect(lo.clamped).toBe(true);
    expect(lo.cd).toBeCloseTo(f.cd[0]![0]!, 12);
    const hi = t.lookup(f.re[f.re.length - 1]! * 2, 5);
    expect(hi.clamped).toBe(true);
    expect(hi.cl).toBeCloseTo(f.cl[f.re.length - 1]![f.s.length - 1]!, 12);
  });

  it('covers 5–45 m/s and S up to 1.0', () => {
    expect(f.re[0]!).toBeLessThanOrEqual(5 * RE_PER_MPS * 1.0001);
    expect(f.re[f.re.length - 1]!).toBeGreaterThanOrEqual(45 * RE_PER_MPS * 0.9999);
    expect(f.s[0]).toBe(0);
    expect(f.s[f.s.length - 1]).toBe(1);
  });

  it('shows a drag crisis: subcritical C_D about 2.5× the supercritical minimum', () => {
    const sub = t.lookup(1.0e5, 0).cd;
    const sup = t.lookup(2.75e5, 0).cd;
    expect(sub).toBeGreaterThan(0.4);
    expect(sup).toBeLessThan(0.2);
  });

  it('records provenance for every cell, with some measured cells', () => {
    const flat = [...f.provenance.cd.flat(), ...f.provenance.cl.flat()];
    expect(flat.every((p) => p === 'measured' || p === 'modelled')).toBe(true);
    expect(flat.filter((p) => p === 'measured').length).toBeGreaterThan(10);
  });

  it('every anchor cites a listed reference', () => {
    for (const a of f.anchors) expect(f.references[a.source], a.source).toBeDefined();
  });

  // Milestone 1 exit: table values within 5% of the published wind-tunnel points they are fitted to.
  it.each(anchorReport(t).filter((r) => r.anchor.role === 'fit').map((r) => [`${r.anchor.coefficient} Re=${r.anchor.re} S=${r.anchor.s}`, r] as const))(
    'fit point %s is within 5%%',
    (_label, r) => {
      expect(Math.abs(r.error)).toBeLessThanOrEqual(0.05);
    },
  );
});
