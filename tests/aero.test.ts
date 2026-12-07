import { describe, expect, it } from 'vitest';
import { BALLS, DEFAULT_BALL } from '../src/data/balls';
import type { AeroTable } from '../src/physics/aero';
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

describe('the three balls', () => {
  const byId = (id: string) => BALLS.find((b) => b.id === id)!;

  it('ships Modern 6-panel, Classic 32 and Smooth with valid tables', () => {
    expect(BALLS.map((b) => b.id)).toEqual(['modern6', 'classic32', 'smooth']);
    for (const b of BALLS) {
      expect(b.file.re[0]).toBe(f.re[0]);
      expect(b.file.anchors.every((a) => b.file.references[a.source])).toBe(true);
    }
  });

  it.each(BALLS.flatMap((b) => anchorReport(b).filter((r) => r.anchor.role === 'fit').map((r) => [`${b.id} ${r.anchor.coefficient} Re=${r.anchor.re} S=${r.anchor.s}`, r] as const)))(
    'fit point %s is within 5%%',
    (_label, r) => {
      expect(Math.abs(r.error)).toBeLessThanOrEqual(0.05);
    },
  );

  it('Smooth has its drag crisis at a higher speed than the others', () => {
    // Speed at which C_D falls halfway from subcritical to supercritical.
    const half = (b: AeroTable) => {
      const hi = b.lookup(0.75e5, 0).cd;
      const lo = Math.min(...f.re.map((re) => b.lookup(re, 0).cd));
      for (let v = 5; v < 45; v += 0.1) if (b.lookup(v * RE_PER_MPS, 0).cd < (hi + lo) / 2) return v;
      return Infinity;
    };
    expect(half(byId('smooth'))).toBeGreaterThan(half(byId('modern6')) + 3);
    expect(half(byId('smooth'))).toBeGreaterThan(half(byId('classic32')) + 3);
  });

  it('knuckle force: Smooth the most, Classic 32 the least', () => {
    for (const v of [15, 25, 35]) {
      const a = (id: string) => byId(id).knuckle(v * RE_PER_MPS).amplitude;
      expect(a('smooth')).toBeGreaterThan(a('modern6'));
      expect(a('modern6')).toBeGreaterThan(a('classic32'));
    }
  });

  it('top speeds differ by about ±5 km/h and stay above the Roberto Carlos edge', () => {
    const speeds = BALLS.map((b) => b.file.topSpeed * 3.6);
    expect(Math.max(...speeds) - Math.min(...speeds)).toBeLessThanOrEqual(10);
    for (const b of BALLS) expect(b.file.topSpeed).toBeGreaterThan(38);
  });
});
