/**
 * Prints the milestone 1 validation report: table values against the
 * published wind-tunnel points, and the reference kicks against their
 * published outcomes.
 *
 *   npm run reference            (all balls)
 *   npm run reference -- --md    (Markdown, for docs/validation.md)
 */
import { BALLS } from '../src/data/balls';
import { runAllReferenceKicks } from '../src/reference/kicks';
import { anchorReport, knuckleScatter } from '../src/reference/validation';

const md = process.argv.includes('--md');
const pct = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`;
const f = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '–');
const out: string[] = [];
const row = (cells: (string | number)[]) => out.push(md ? `| ${cells.join(' | ')} |` : cells.join('  '));
const head = (cells: string[]) => {
  row(cells);
  if (md) out.push(`|${cells.map(() => ' --- ').join('|')}|`);
};

for (const table of BALLS) {
  out.push(md ? `## ${table.name}: table vs published points\n` : `=== ${table.name}: table vs published points ===`);
  head(['Role', 'Coeff', 'Re', 'S', 'Published', 'Table', 'Error', 'Within 5%', 'Source']);
  for (const r of anchorReport(table)) {
    row([r.anchor.role, r.anchor.coefficient, r.anchor.re.toExponential(2), f(r.anchor.s), f(r.anchor.value, 3), f(r.table, 3), pct(r.error), Math.abs(r.error) <= 0.05 ? 'yes' : 'no', r.anchor.source]);
  }
  out.push('');

  out.push(md ? `## ${table.name}: reference kicks\n` : `=== ${table.name}: reference kicks ===`);
  head(['Kick', 'Values', 'Launch', 'Check', 'Published', 'Simulated', 'Error', 'Pass']);
  for (const r of runAllReferenceKicks(table)) {
    const launch = `${f(r.params.speed, 1)} m/s, ${f(r.variant.spin, 1)} rad/s, el ${f((r.params.elevation * 180) / Math.PI, 1)}°, az ${f((r.params.azimuth * 180) / Math.PI, 1)}°${r.solved ? '' : ' (unsolved)'}`;
    for (const c of r.checks) {
      const published = c.check.expected ?? 'yes';
      const actual = typeof c.actual === 'number' ? f(c.actual) : c.actual ? 'yes' : 'no';
      row([r.kick.title.split(',')[0]!, r.variant.label, launch, c.check.description, published, actual, c.error !== undefined ? pct(c.error) : '', c.pass ? 'PASS' : 'FAIL']);
    }
    const m = r.metrics;
    out.push(
      md
        ? `| | | | _other values_ | | t ${f(m.flightTime)} s, v ${f(m.speedAtGoal)} m/s, side ${f(m.sideways)} m, max h ${f(m.maxHeight)} m, wall clearance ${f(m.wallClearance)} m, heading ${f(m.headingMissOutsidePost)} m outside post | | |`
        : `    t=${f(m.flightTime)} s  v_goal=${f(m.speedAtGoal)} m/s  sideways=${f(m.sideways)} m  maxH=${f(m.maxHeight)} m  wall clearance=${f(m.wallClearance)} m  heading outside post=${f(m.headingMissOutsidePost)} m`,
    );
  }
  out.push('');

  const k = knuckleScatter(table, 200);
  out.push(md ? `## ${table.name}: knuckle check\n` : `=== ${table.name}: knuckle check ===`);
  out.push(
    `Non-spinning 30 m/s kicks over 25 m (${k.n} seeds): impact SD horizontal ${f(k.sdX)} m, vertical ${f(k.sdY)} m (Hong & Asai 2014 Brazuca kick robot: 0.20–0.22 m horizontal, 0.22–0.45 m vertical).`,
  );
  out.push(`Largest sideways wobble over the first 15 m, median over seeds: ${f(k.medianWobble15)} m (Cohen et al. 2012: about 0.2 m).`);
  out.push('');
}
console.log(out.join('\n'));
