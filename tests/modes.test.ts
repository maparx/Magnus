import { describe, expect, it } from 'vitest';
import { DIFFICULTIES } from '../src/actors/keeper';
import { SESSION_KICKS, VsSession } from '../src/game/session';
import { type KeyValueStore, BEST_KEY, DEFAULT_SETTINGS, SETTINGS_KEY, clearBest, loadBest, loadSettings, recordBest, saveSettings } from '../src/game/settings';
import { VS_KEEPER_SPOTS, VS_SEQUENCES, distanceOf, isValidSpot, nearestValidSpot, spotChallenge, spotLabel, zoneOf } from '../src/game/spots';
import type { ShotStats } from '../src/game/stats';
import { CURL_REVS, DIP_REVS, POWER_KMH, TUTORIAL_STEPS } from '../src/game/tutorial';
import { analyzeSwipe } from '../src/shot/swipe';
import { swipeToShot } from '../src/shot/mapping';
import { DEFAULT_BALL } from '../src/data/balls';

function memoryStore(init: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...init };
  return {
    data,
    getItem: (k) => (k in data ? data[k]! : null),
    setItem: (k, v) => void (data[k] = v),
    removeItem: (k) => void delete data[k],
  };
}

describe('Vs goalkeeper spot sequences', () => {
  it.each(DIFFICULTIES)('%s: 10 valid spots, outside the penalty area', (d) => {
    const seq = VS_SEQUENCES[d];
    expect(seq).toHaveLength(SESSION_KICKS);
    for (const s of seq) expect(isValidSpot(s)).toBe(true);
  });

  it.each(DIFFICULTIES)('%s: spots get farther and wider through the session', (d) => {
    const seq = VS_SEQUENCES[d];
    for (let i = 1; i < seq.length; i++) expect(spotChallenge(seq[i]!)).toBeGreaterThan(spotChallenge(seq[i - 1]!));
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(seq.slice(5).map(distanceOf))).toBeGreaterThan(mean(seq.slice(0, 5).map(distanceOf)));
    expect(mean(seq.slice(5).map((s) => Math.abs(s.x)))).toBeGreaterThan(mean(seq.slice(0, 5).map((s) => Math.abs(s.x))));
  });

  it('every sequence visits all four zones', () => {
    for (const d of DIFFICULTIES) {
      const zones = new Set(VS_SEQUENCES[d].map((s) => zoneOf(s)));
      for (const z of ['central', 'angled', 'long', 'wide']) expect(zones.has(z as never), `${d} ${z}`).toBe(true);
    }
  });

  it('harder keepers get harder spots; Normal is the sequence the keeper was tuned on', () => {
    const total = (d: (typeof DIFFICULTIES)[number]) => VS_SEQUENCES[d].reduce((a, s) => a + spotChallenge(s), 0);
    expect(total('easy')).toBeLessThan(total('normal'));
    expect(total('normal')).toBeLessThan(total('hard'));
    expect(VS_KEEPER_SPOTS).toBe(VS_SEQUENCES.normal);
  });
});

describe('Vs goalkeeper session', () => {
  it('runs 10 kicks through the fixed sequence and counts goals', () => {
    const s = new VsSession('hard');
    const seen = [];
    for (let i = 0; i < SESSION_KICKS; i++) {
      expect(s.finished).toBe(false);
      seen.push(s.spot);
      s.record(i % 3 === 0);
    }
    expect(seen).toEqual(VS_SEQUENCES.hard);
    expect(s.finished).toBe(true);
    expect(s.goals).toBe(4);
    s.record(true);
    expect(s.results).toHaveLength(SESSION_KICKS);
  });
});

describe('practice map spot snapping', () => {
  it('keeps valid spots and snaps others to the nearest valid one', () => {
    const ok = { x: 5, z: 24 };
    expect(nearestValidSpot(ok)).toEqual(ok);
    const probes = [
      { x: 0, z: 10 }, // inside the penalty area
      { x: 0, z: 17 }, // just outside the area but under 18 m
      { x: 12, z: 15 }, // inside the area, near its side
      { x: 0, z: 60 }, // too far
      { x: 50, z: 20 }, // off the pitch
      { x: -30, z: 2 }, // near the corner, inside 40 m
      { x: 0, z: -5 }, // behind the goal
    ];
    for (const p of probes) {
      const s = nearestValidSpot(p);
      expect(isValidSpot(s), JSON.stringify(p)).toBe(true);
      // As close as a brute-force search on a 0.25 m grid finds, within half a metre.
      let best = Infinity;
      for (let x = -34; x <= 34; x += 0.25) for (let z = 0.25; z <= 40; z += 0.25) if (isValidSpot({ x, z })) best = Math.min(best, Math.hypot(x - p.x, z - p.z));
      expect(Math.hypot(s.x - p.x, s.z - p.z), JSON.stringify(p)).toBeLessThan(best + 0.5);
    }
  });

  it('labels spots with distance, zone and side', () => {
    expect(spotLabel({ x: 0, z: 20 })).toBe('20.0 m, central');
    expect(spotLabel({ x: 14, z: 20 })).toMatch(/angled right$/);
    expect(spotLabel({ x: -3, z: 27 })).toMatch(/long range left$/);
  });
});

describe('saved settings and best scores', () => {
  it('defaults, then round-trips every saved setting', () => {
    const st = memoryStore();
    expect(loadSettings(st)).toEqual(DEFAULT_SETTINGS);
    const s = { ...DEFAULT_SETTINGS, difficulty: 'hard' as const, wall: false, ball: 'smooth', sound: false, graphics: 'low' as const, tutorialDone: true };
    saveSettings(s, st);
    expect(loadSettings(st)).toEqual(s);
  });

  it('reads the milestone 3 settings and ignores bad values', () => {
    const st = memoryStore({ [SETTINGS_KEY]: JSON.stringify({ wall: false, keeper: true, difficulty: 'easy', graphics: 'ultra', sound: 'yes' }) });
    const s = loadSettings(st);
    expect(s.wall).toBe(false);
    expect(s.difficulty).toBe('easy');
    expect(s.graphics).toBe('auto');
    expect(s.sound).toBe(true);
    expect(loadSettings(memoryStore({ [SETTINGS_KEY]: 'not json' }))).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps the best score per difficulty', () => {
    const st = memoryStore();
    const best = loadBest(st);
    expect(best).toEqual({ easy: null, normal: null, hard: null });
    expect(recordBest(best, 'normal', 4, st)).toBe(true);
    expect(recordBest(best, 'normal', 3, st)).toBe(false);
    expect(recordBest(best, 'normal', 4, st)).toBe(false);
    expect(recordBest(best, 'normal', 6, st)).toBe(true);
    expect(recordBest(best, 'hard', 0, st)).toBe(true);
    expect(loadBest(st)).toEqual({ easy: null, normal: 6, hard: 0 });
    clearBest(best, st);
    expect(st.data[BEST_KEY]).toBeUndefined();
    expect(loadBest(st)).toEqual({ easy: null, normal: null, hard: null });
  });

  it('works with no storage at all', () => {
    const s = loadSettings(null);
    saveSettings(s, null);
    const best = loadBest(null);
    expect(recordBest(best, 'easy', 5, null)).toBe(true);
  });
});

describe('tutorial', () => {
  const stats = (over: Partial<ShotStats>): ShotStats => ({
    speedKmh: 110,
    spinRevs: 0,
    curve: 0,
    flightTime: 0.8,
    maxHeight: 1.5,
    spinType: '',
    result: 'goal',
    frameNote: '',
    label: 'Goal',
    note: '',
    ...over,
  });
  const byId = (id: string) => TUTORIAL_STEPS.find((s) => s.id === id)!;
  const intent = (sidespin: number, backspin: number) => ({ spot: { x: 0, z: 20 }, speed: 30, elevation: 0.2, azimuth: 0, sidespin, backspin });
  const REV = 2 * Math.PI;

  it('has the four techniques, wall and keeper free, from valid spots', () => {
    expect(TUTORIAL_STEPS.map((s) => s.id)).toEqual(['power', 'curl', 'dip', 'knuckle']);
    for (const s of TUTORIAL_STEPS) expect(isValidSpot(s.spot)).toBe(true);
  });

  it('each guide swipe, done fast, asks for that technique', () => {
    for (const step of TUTORIAL_STEPS) {
      const pts = step.guide.map((p, i) => ({ ...p, t: (i / (step.guide.length - 1)) * 0.03 }));
      const shot = swipeToShot(analyzeSwipe(pts)!, step.spot, DEFAULT_BALL);
      const p = shot.params;
      if (step.id === 'power') expect(p.speed * 3.6).toBeGreaterThanOrEqual(POWER_KMH);
      if (step.id === 'curl') expect(p.sidespin / REV).toBeGreaterThanOrEqual(CURL_REVS);
      if (step.id === 'dip') expect(-p.backspin / REV).toBeGreaterThanOrEqual(DIP_REVS);
      if (step.id === 'knuckle') expect(shot.knuckle).toBe(true);
    }
  });

  it('passes only when the technique shows and the ball goes in', () => {
    const power = byId('power');
    expect(power.check({ intent: intent(0, 10), stats: stats({}) }).ok).toBe(true);
    expect(power.check({ intent: intent(0, 10), stats: stats({ speedKmh: 80 }) }).ok).toBe(false);
    expect(power.check({ intent: intent(0, 10), stats: stats({ result: 'over' }) }).message).toMatch(/over the bar/);

    const curl = byId('curl');
    expect(curl.check({ intent: intent(8 * REV, 0), stats: stats({ curve: 1.5 }) }).ok).toBe(true);
    expect(curl.check({ intent: intent(2 * REV, 0), stats: stats({ curve: 1.5 }) }).ok).toBe(false);
    expect(curl.check({ intent: intent(8 * REV, 0), stats: stats({ curve: 0.4 }) }).ok).toBe(false);

    const dip = byId('dip');
    expect(dip.check({ intent: intent(0, -6 * REV), stats: stats({}) }).ok).toBe(true);
    expect(dip.check({ intent: intent(0, 6 * REV), stats: stats({}) }).ok).toBe(false);
    expect(dip.check({ intent: intent(8 * REV, -5 * REV), stats: stats({}) }).ok).toBe(false);

    const knuckle = byId('knuckle');
    expect(knuckle.check({ intent: intent(0.2, 0.3), stats: stats({}) }).ok).toBe(true);
    expect(knuckle.check({ intent: intent(3 * REV, 0), stats: stats({}) }).ok).toBe(false);
    expect(knuckle.check({ intent: intent(0, 0), stats: stats({ speedKmh: 70 }) }).ok).toBe(false);
    expect(knuckle.check({ intent: intent(0, 0), stats: stats({ result: 'wide' }) }).ok).toBe(false);
  });
});
