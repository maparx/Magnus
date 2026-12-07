/**
 * Simulated playtests: goal rates per keeper difficulty, each over its own
 * Vs goalkeeper spot sequence (src/reference/playtest.ts). The no-keeper rows
 * use the Normal sequence.
 *
 *   npm run playtest              (20 kicks per spot and difficulty)
 *   npm run playtest -- --kicks 50 --seed 2 --spots --md
 */
import { DIFFICULTIES, KEEPER_SKILL } from '../src/actors/keeper';
import { DEFAULT_BALL } from '../src/data/balls';
import { VS_KEEPER_SPOTS, VS_SEQUENCES, zoneOf } from '../src/game/spots';
import { DIFFICULTY_TARGETS, type PlannedShot, TYPICAL_PLAYER, planShots, playtest } from '../src/reference/playtest';
import type { Spot } from '../src/game/spots';

const arg = process.argv.indexOf('--kicks');
const perSpot = arg > 0 ? Number(process.argv[arg + 1]) : 20;
const md = process.argv.includes('--md');
const seedArg = process.argv.indexOf('--seed');
const seedBase = seedArg > 0 ? Number(process.argv[seedArg + 1]) : 1;
const ball = DEFAULT_BALL;
// Tuning experiments: --skill '{"easy":{"reaction":0.4}}' overrides keeper values for this run.
const skillArg = process.argv.indexOf('--skill');
if (skillArg > 0) {
  const o = JSON.parse(process.argv[skillArg + 1]!) as Record<string, object>;
  for (const [d, v] of Object.entries(o)) Object.assign(KEEPER_SKILL[d as keyof typeof KEEPER_SKILL], v);
}
const only = process.argv.includes('--keeper-only');
const menus = new Map<Spot, PlannedShot[]>();
const t0 = Date.now();
for (const s of new Set(Object.values(VS_SEQUENCES).flat())) menus.set(s, planShots(s, ball, TYPICAL_PLAYER.margin));
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const lines: string[] = [];
const row = (c: (string | number)[]) => lines.push(md ? `| ${c.join(' | ')} |` : c.join('  '));
row(['Setup', 'Target', 'Goals', 'Rate', 'Results', 'Keeper touched', 'Wall touched']);
if (md) lines.push('| --- | --- | --- | --- | --- | --- | --- |');
const runs: [string, Parameters<typeof playtest>[3], number | null][] = [
  ...(only
    ? []
    : ([
        ['No wall, no keeper', { wall: false, keeper: false, difficulty: 'normal' }, null],
        ['Wall only', { wall: true, keeper: false, difficulty: 'normal' }, null],
      ] as [string, Parameters<typeof playtest>[3], null][])),
  ...DIFFICULTIES.map((d) => [`Wall and keeper, ${d}`, { wall: true, keeper: true, difficulty: d }, DIFFICULTY_TARGETS[d]] as [string, Parameters<typeof playtest>[3], number]),
];
for (const [label, settings, target] of runs) {
  const spots = target === null ? VS_KEEPER_SPOTS : VS_SEQUENCES[settings.difficulty];
  const s = playtest(label, spots, ball, settings, perSpot, menus, seedBase);
  const res = Object.entries(s.results).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
  row([label, target === null ? '–' : pct(target), `${s.goals}/${s.kicks}`, pct(s.rate), res, s.keeperTouches, s.wallTouches]);
}
if (process.argv.includes('--spots')) {
  for (const d of DIFFICULTIES) {
    const per = VS_SEQUENCES[d].map((s) => {
      const r = playtest('', [s], ball, { wall: true, keeper: true, difficulty: d }, perSpot, menus, seedBase);
      return `${zoneOf(s) ?? '-'} ${pct(r.rate)}`;
    });
    lines.push(`${d}: ${per.join(' | ')}`);
  }
}
console.log(lines.join('\n'));
console.log(`\nMenus: ${[...menus.values()].map((m) => m.length).join(', ')} planned shots per spot. ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
