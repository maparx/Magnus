import { describe, expect, it } from 'vitest';
import { DEFAULT_BALL } from '../src/data/balls';
import { REFERENCE_KICKS, runReferenceKick } from '../src/reference/kicks';
import { knuckleScatter } from '../src/reference/validation';

describe('reference kicks', () => {
  for (const kick of REFERENCE_KICKS) {
    for (const variant of kick.variants) {
      it(`${kick.id} (${variant.label}) solves its launch and reaches the target point`, () => {
        const r = runReferenceKick(DEFAULT_BALL, kick, variant);
        expect(r.solved).toBe(true);
        expect(r.metrics.crossing.x).toBeCloseTo(kick.target.x, 2);
        if (variant.elevationDeg === undefined) expect(r.metrics.crossing.y).toBeCloseTo(kick.target.y, 2);
        expect(r.params.speed).toBe(variant.speed);
        // Every launch stays inside the in-game limits (about 140 km/h and 14 rev/s).
        expect(r.params.speed * 3.6).toBeLessThanOrEqual(141);
        expect(variant.spin / (2 * Math.PI)).toBeLessThanOrEqual(14.01);
      });
    }
  }
});

describe('knuckle', () => {
  it('scatters non-spinning 30 m/s kicks by a few tenths of a metre at 25 m', () => {
    const k = knuckleScatter(DEFAULT_BALL, 120);
    expect(k.sdX).toBeGreaterThan(0.1);
    expect(k.sdX).toBeLessThan(0.5);
    expect(k.medianWobble15).toBeGreaterThan(0.05);
    expect(k.medianWobble15).toBeLessThan(0.4);
  });
});
