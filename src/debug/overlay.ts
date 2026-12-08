/**
 * Internal debug overlay for tuning (spec, "Internal debug overlay"). Compiled
 * out of release builds: main.ts only imports it when __DEBUG__ is true.
 *
 * - Live values: speed, spin, Re, S, C_D, C_L, forces, clamped-step count.
 * - Re-run a shot from its seed; fire a shot from typed launch values.
 * - Fire the reference kicks and overlay a reference trajectory.
 * - Fire shots at the posts, bar and net, and tune the contact coefficients.
 * - Frame time and physics step time.
 * - Keeper: live reading, tuning of the current difficulty, and a tally of
 *   playtest goal rates per difficulty (milestone 3 exit).
 */
import { DEFAULT_SKILL, DIFFICULTIES, type Difficulty, KEEPER_SKILL, type KeeperSkill } from '../actors/keeper';
import type { Game } from '../game/game';
import { DEFAULT_FRAME, FRAME_CONTACT } from '../physics/frame';
import { DEFAULT_GRASS, GRASS } from '../physics/ground';
import { DEFAULT_NET, NET, resettleNet } from '../physics/net';
import { CONTACT_TESTS } from './contactTests';
import { isValidSpot } from '../game/spots';
import { emptyDiagnostics } from '../physics/dynamics';
import { spotFromDistance } from '../physics/launch';
import { REFERENCE_KICKS, runReferenceKick } from '../reference/kicks';
import { DEFAULT_MAPPING, MAPPING, type Mapping, powerForSpeed } from '../shot/mapping';
import type { CameraView } from '../render/camera';
import type { View } from '../render/view';

const DEG = Math.PI / 180;
const REV = 2 * Math.PI;

export function mountDebugOverlay(parent: HTMLElement, game: Game, view: View, frameStats: { frameMs: number; physicsMs: number }): void {
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'debug-toggle';
  toggle.textContent = 'DBG';
  const panel = document.createElement('div');
  panel.className = 'debug panel hidden';
  parent.append(toggle, panel);
  toggle.addEventListener('click', () => parent.classList.toggle('debug-open', !panel.classList.toggle('hidden')));

  const refOptions = REFERENCE_KICKS.flatMap((k, ki) =>
    k.variants.map((v, vi) => `<option value="${ki}:${vi}">${k.title.split(',')[0]} · ${v.label}</option>`),
  ).join('');

  panel.innerHTML = `
    <section>
      <h3>Live</h3>
      <table class="live"><tbody data-id="live"></tbody></table>
    </section>
    <section>
      <h3>Shot</h3>
      <div class="row"><span>Seed</span><code data-id="seed">–</code></div>
      <div class="row">
        <input data-id="seedIn" inputmode="numeric" placeholder="seed" />
        <button type="button" data-id="rerun">Re-run seed</button>
      </div>
      <label class="row"><input type="checkbox" data-id="error" checked /> Shot error</label>
      <label class="row">Speed
        <select data-id="slow"><option value="1">1×</option><option value="0.5">0.5×</option><option value="0.25">0.25×</option><option value="0.1">0.1×</option></select>
      </label>
      <div class="swipe" data-id="swipe"></div>
    </section>
    <section>
      <h3>Swipe tuning</h3>
      <div class="grid" data-id="tuning"></div>
      <div class="row">
        <button type="button" data-id="tuneReset">Reset to defaults</button>
      </div>
      <div class="muted">Lengths in ball radii (the inset ball's radius); speeds in radii per second. Saved on this phone for internal builds only.</div>
    </section>
    <section>
      <h3>Typed launch</h3>
      <div class="grid">
        <label>Distance m<input data-id="dist" value="22" /></label>
        <label>Lateral m<input data-id="lat" value="0" /></label>
        <label>Speed m/s<input data-id="speed" value="28" /></label>
        <label>Elevation °<input data-id="el" value="14" /></label>
        <label>Aim °<input data-id="az" value="0" /></label>
        <label>Sidespin rev/s<input data-id="side" value="0" title="Positive curls right" /></label>
        <label>Backspin rev/s<input data-id="back" value="0" title="Negative is topspin" /></label>
      </div>
      <div class="row">
        <button type="button" data-id="place">Place ball</button>
        <button type="button" data-id="fire">Fire</button>
      </div>
    </section>
    <section>
      <h3>Contacts</h3>
      <label class="row">Camera
        <select data-id="cam"><option value="ball">Behind the ball</option><option value="front">Goal, front</option><option value="side">Goal, side</option><option value="behind">Behind the goal</option></select>
      </label>
      <select data-id="ctest">${CONTACT_TESTS.map((t, i) => `<option value="${i}">${t.label}</option>`).join('')}</select>
      <div class="row">
        <button type="button" data-id="fireCtest">Fire at the goal</button>
      </div>
      <div class="muted" data-id="contacts"></div>
      <div class="grid" data-id="ctuning"></div>
      <div class="row">
        <button type="button" data-id="ctuneReset">Reset contacts</button>
      </div>
      <div class="muted">Use slow motion (Speed above) to watch posts, bar and net. Saved on this phone for internal builds only.</div>
    </section>
    <section>
      <h3>Keeper</h3>
      <div class="muted" data-id="keeperLive"></div>
      <div class="muted" data-id="tally"></div>
      <div class="row">
        <button type="button" data-id="tallyReset">Reset tally</button>
      </div>
      <div class="muted">Tally: every shot with the wall and keeper on, per difficulty. Targets 70% Easy, 45% Normal, 25% Hard.</div>
      <div class="grid" data-id="ktuning"></div>
      <div class="row">
        <button type="button" data-id="ktuneReset">Reset keeper</button>
      </div>
      <div class="muted">Tunes the current difficulty. Saved on this phone for internal builds only.</div>
    </section>
    <section>
      <h3>Reference kicks</h3>
      <select data-id="ref">${refOptions}</select>
      <div class="row">
        <button type="button" data-id="fireRef">Fire reference</button>
      </div>
      <div class="row">
        <button type="button" data-id="pin">Pin trajectory</button>
        <button type="button" data-id="clearPin">Clear pinned</button>
      </div>
      <div class="ref-result" data-id="refResult"></div>
    </section>
  `;
  const q = <T extends HTMLElement = HTMLElement>(id: string) => panel.querySelector<T>(`[data-id="${id}"]`)!;
  const num = (id: string) => Number(q<HTMLInputElement>(id).value);

  mountTuning(q('tuning'), q('tuneReset'));
  mountContactTuning(q('ctuning'), q('ctuneReset'));
  const keeperTuning = mountKeeperTuning(q('ktuning'), q('ktuneReset'), game);
  game.on('reset', keeperTuning);

  // Playtest tally per difficulty.
  const TALLY_KEY = 'magnus.debug.tally';
  const readTally = (): Record<string, { goals: number; kicks: number }> => {
    try {
      return JSON.parse(localStorage.getItem(TALLY_KEY) ?? '{}');
    } catch {
      return {};
    }
  };
  const showTally = () => {
    const t = readTally();
    q('tally').textContent = DIFFICULTIES.map((d) => {
      const x = t[d] ?? { goals: 0, kicks: 0 };
      return `${d} ${x.goals}/${x.kicks}${x.kicks ? ` (${Math.round((100 * x.goals) / x.kicks)}%)` : ''}`;
    }).join(' · ');
  };
  game.on('end', () => {
    const sc = game.scene;
    if (!sc || !sc.wall || !sc.keeper) return;
    const t = readTally();
    const d = sc.settings.difficulty;
    const x = (t[d] ??= { goals: 0, kicks: 0 });
    x.kicks++;
    if (game.stats?.result === 'goal') x.goals++;
    localStorage.setItem(TALLY_KEY, JSON.stringify(t));
    showTally();
  });
  q('tallyReset').addEventListener('click', () => {
    localStorage.removeItem(TALLY_KEY);
    showTally();
  });
  showTally();

  q<HTMLSelectElement>('cam').addEventListener('change', (e) => view.rig.setView((e.target as HTMLSelectElement).value as CameraView));

  q('fireCtest').addEventListener('click', () => {
    const t = CONTACT_TESTS[Number(q<HTMLSelectElement>('ctest').value)]!;
    game.placeBall(t.params.spot);
    game.kick(t.params, { power: powerForSpeed(t.params.speed, game.ball), withError: false, noKnuckle: true, bare: true, instant: true });
  });

  q<HTMLInputElement>('error').addEventListener('change', (e) => (game.shotError = (e.target as HTMLInputElement).checked));
  q<HTMLSelectElement>('slow').addEventListener('change', (e) => (game.timeScale = Number((e.target as HTMLSelectElement).value)));

  q('rerun').addEventListener('click', () => {
    const v = q<HTMLInputElement>('seedIn').value.trim();
    const seed = v ? Number(v) >>> 0 : game.shot?.seed;
    if (seed !== undefined) game.rerun(seed);
  });

  const typedSpot = () => spotFromDistance(num('dist'), num('lat'));
  q('place').addEventListener('click', () => {
    const spot = typedSpot();
    if (!isValidSpot(spot)) q('refResult').textContent = 'Note: that spot is outside the playable area (18–40 m, outside the penalty area).';
    game.placeBall(spot);
  });
  q('fire').addEventListener('click', () => {
    game.placeBall(typedSpot());
    const speed = num('speed');
    game.kick(
      { spot: game.spot, speed, elevation: num('el') * DEG, azimuth: num('az') * DEG, sidespin: num('side') * REV, backspin: num('back') * REV },
      { power: powerForSpeed(speed, game.ball) },
    );
  });

  q('fireRef').addEventListener('click', () => {
    const [ki, vi] = q<HTMLSelectElement>('ref').value.split(':').map(Number);
    const kick = REFERENCE_KICKS[ki!]!;
    const variant = kick.variants[vi!]!;
    const r = runReferenceKick(game.ball, kick, variant);
    game.placeBall(r.params.spot);
    game.kick(r.params, { power: 1, withError: false, noKnuckle: true, bare: true, instant: true });
    view.setReferenceTrace([], kick.target);
    const rows = r.checks
      .map((c) => {
        const actual = typeof c.actual === 'number' ? c.actual.toFixed(2) : c.actual ? 'yes' : 'no';
        const err = c.error !== undefined ? ` (${(c.error * 100).toFixed(1)}%)` : '';
        return `<li class="${c.pass ? 'pass' : 'fail'}">${c.check.description}: ${actual} vs ${c.check.expected ?? 'yes'}${err}</li>`;
      })
      .join('');
    q('refResult').innerHTML = `
      <div>${r.params.speed.toFixed(1)} m/s, ${(variant.spin / REV).toFixed(1)} rev/s, el ${(r.params.elevation / DEG).toFixed(1)}°, aim ${(r.params.azimuth / DEG).toFixed(1)}°</div>
      <ul>${rows}</ul>
      <div class="muted">Orange ring: assumed entry point. Assumptions: ${kick.assumptions.join(' ')}</div>`;
  });
  q('pin').addEventListener('click', () => view.setReferenceTrace(view.currentTrace()));
  q('clearPin').addEventListener('click', () => view.setReferenceTrace(null));

  const diag = emptyDiagnostics();
  const live = q('live');
  let acc = 0;
  let last = performance.now();
  const tick = (now: number) => {
    acc += now - last;
    last = now;
    if (acc > 100 && !panel.classList.contains('hidden')) {
      acc = 0;
      const f = game.flight;
      if (f) f.diagnostics(diag);
      const rows: [string, string][] = f
        ? [
            ['t', `${f.t.toFixed(3)} s`],
            ['Speed', `${diag.speed.toFixed(2)} m/s (${(diag.speed * 3.6).toFixed(0)} km/h)`],
            ['Spin', `${(diag.spin / REV).toFixed(2)} rev/s (⊥ ${(diag.perpSpin / REV).toFixed(2)})`],
            ['Re', diag.re.toExponential(3)],
            ['S', diag.s.toFixed(3)],
            ['C_D / C_L', `${diag.cd.toFixed(3)} / ${diag.cl.toFixed(3)}`],
            ['C_M / C_S', `${diag.cm.toFixed(4)} / ${diag.cs.toFixed(3)}`],
            ['Drag / lift', `${diag.dragForce.toFixed(2)} / ${diag.liftForce.toFixed(2)} N`],
            ['Knuckle', `${diag.knuckleForce.toFixed(2)} N`],
            ['Height', `${f.state[1]!.toFixed(2)} m`],
            ['Clamped', `${f.clampedSteps} of ${f.steps} steps`],
            ['Net', `${f.netSteps} coupled steps${f.net.awake ? ', moving' : ''}`],
          ]
        : [['Ball', 'waiting for a kick']];
      const info = view.renderer.info.render;
      rows.push(
        ['Frame', `${frameStats.frameMs.toFixed(1)} ms (${(1000 / Math.max(1, frameStats.frameMs)).toFixed(0)} fps)`],
        ['Physics', `${frameStats.physicsMs.toFixed(3)} ms/frame`],
        ['Graphics', `${view.level}${view.autoQuality ? ' (auto)' : ''} · ${info.calls} draws · ${(info.triangles / 1000).toFixed(0)}k tris`],
      );
      live.innerHTML = rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('');
      q('seed').textContent = game.shot ? String(game.shot.seed) : '–';
      const k = game.scene?.keeper;
      q('keeperLive').textContent = k
        ? `Keeper ${k.state}${k.plan.guess ? `, guessing ${k.plan.guess.side > 0 ? 'right' : 'left'}` : ''}; set at x ${k.plan.setX.toFixed(2)} m; ` +
          `reaction ${k.plan.reaction.toFixed(2)} s; saw the ball at ${k.seenAt === null ? '–' : `${k.seenAt.toFixed(2)} s`}, reading from ${k.reactAt === null ? '–' : `${k.reactAt.toFixed(2)} s`}; ` +
          `predicted ${k.prediction ? `x ${k.prediction.x.toFixed(2)}, y ${k.prediction.y.toFixed(2)} at ${k.prediction.t.toFixed(2)} s` : '–'}`
        : 'No keeper';
      q('contacts').textContent = f
        ? `Contacts: ${
            f.contacts
              .map((c) => `${c.kind}${c.panel ? ` (${c.panel})` : ''} ${c.t.toFixed(2)} s at ${c.speed.toFixed(1)} m/s`)
              .join(', ') || 'none'
          }`
        : '';
      const s = game.lastSwipe;
      q('swipe').textContent = s
        ? `Swipe: start (${s.features.startX.toFixed(2)}, ${s.features.startY.toFixed(2)}), angle ${(s.features.angle / DEG).toFixed(1)}°, ` +
          `length ${s.features.verticalLength.toFixed(2)} r, speed ${s.features.speed.toFixed(1)} r/s, bend ${s.features.bend.toFixed(3)} → ` +
          `${s.intent.params.speed.toFixed(1)} m/s, el ${(s.intent.params.elevation / DEG).toFixed(1)}°, aim ${(s.intent.params.azimuth / DEG).toFixed(1)}°, ` +
          `side ${(s.intent.params.sidespin / REV).toFixed(1)}, back ${(s.intent.params.backspin / REV).toFixed(1)} rev/s, power ${s.intent.power.toFixed(2)}` +
          `${s.intent.knuckle ? ', knuckle' : ''} (swipe speed for full power: ${MAPPING.swipeSpeedMax} r/s)`
        : '';
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** Tunable swipe-mapping factors, with display units. */
const TUNABLE: { key: keyof Mapping; label: string; scale: number }[] = [
  { key: 'lengthAtZero', label: 'Length for 0°', scale: 1 },
  { key: 'lengthAtMax', label: 'Length for 35°', scale: 1 },
  { key: 'launchCurve', label: 'Height curve', scale: 1 },
  { key: 'swipeSpeedMin', label: 'Speed, weakest', scale: 1 },
  { key: 'swipeSpeedMax', label: 'Speed, full power', scale: 1 },
  { key: 'powerCurve', label: 'Power curve', scale: 1 },
  { key: 'aimGain', label: 'Aim gain', scale: 1 },
  { key: 'sideSpinAtEdge', label: 'Side spin at edge, rev/s', scale: REV },
  { key: 'bendSpin', label: 'Bend spin, rev/s per bend', scale: REV },
  { key: 'verticalSpinAtEdge', label: 'Top/back spin at edge, rev/s', scale: REV },
  { key: 'centreDeadZone', label: 'No-spin zone, ball radii', scale: 1 },
  { key: 'bendDeadZone', label: 'Straight below this bend', scale: 1 },
];
const TUNING_KEY = 'magnus.debug.mapping';

function mountTuning(grid: HTMLElement, reset: HTMLElement): void {
  try {
    const saved = JSON.parse(localStorage.getItem(TUNING_KEY) ?? '{}') as Partial<Mapping>;
    for (const t of TUNABLE) if (typeof saved[t.key] === 'number') MAPPING[t.key] = saved[t.key]!;
  } catch {
    // Ignore unreadable saved tuning.
  }
  const render = () => {
    grid.innerHTML = TUNABLE.map(
      (t) => `<label>${t.label}<input data-key="${t.key}" inputmode="decimal" value="${+(MAPPING[t.key] / t.scale).toFixed(3)}" /></label>`,
    ).join('');
  };
  const save = () => {
    const out: Partial<Mapping> = {};
    for (const t of TUNABLE) if (MAPPING[t.key] !== DEFAULT_MAPPING[t.key]) out[t.key] = MAPPING[t.key];
    localStorage.setItem(TUNING_KEY, JSON.stringify(out));
  };
  grid.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const t = TUNABLE.find((x) => x.key === input.dataset.key);
    const v = Number(input.value);
    if (!t || !Number.isFinite(v)) return;
    MAPPING[t.key] = v * t.scale;
    save();
  });
  reset.addEventListener('click', () => {
    Object.assign(MAPPING, DEFAULT_MAPPING);
    localStorage.removeItem(TUNING_KEY);
    render();
  });
  render();
}

/** Contact coefficients tunable from the overlay (grass, posts and bar, net). */
const CONTACT_TUNABLE: { label: string; get: () => number; set: (v: number) => void; reset: () => void; key: string }[] = [
  ...(['restitution', 'friction', 'turfDrag', 'rollingResistance'] as const).map((k) => ({
    key: `grass.${k}`,
    label: `Grass ${k === 'turfDrag' ? 'turf drag' : k === 'rollingResistance' ? 'rolling resistance' : k}`,
    get: () => GRASS[k],
    set: (v: number) => (GRASS[k] = v),
    reset: () => (GRASS[k] = DEFAULT_GRASS[k]),
  })),
  ...[0, 1].map((i) => ({
    key: `frame.restitution.${i}`,
    label: `Post/bar restitution at ${DEFAULT_FRAME.restitutionSpeeds[i]} m/s`,
    get: () => FRAME_CONTACT.restitution[i]!,
    set: (v: number) => (FRAME_CONTACT.restitution[i] = v),
    reset: () => (FRAME_CONTACT.restitution[i] = DEFAULT_FRAME.restitution[i]!),
  })),
  {
    key: 'frame.friction',
    label: 'Post/bar friction',
    get: () => FRAME_CONTACT.friction,
    set: (v: number) => (FRAME_CONTACT.friction = v),
    reset: () => (FRAME_CONTACT.friction = DEFAULT_FRAME.friction),
  },
  ...(['stiffness', 'slack', 'recovery', 'airDrag', 'friction'] as const).map((k) => ({
    key: `net.${k}`,
    label: `Net ${k === 'airDrag' ? 'air drag' : k}`,
    get: () => NET[k],
    set: (v: number) => (NET[k] = v),
    reset: () => (NET[k] = DEFAULT_NET[k]),
  })),
];
const CONTACT_KEY = 'magnus.debug.contacts';

function mountContactTuning(grid: HTMLElement, reset: HTMLElement): void {
  try {
    const saved = JSON.parse(localStorage.getItem(CONTACT_KEY) ?? '{}') as Record<string, number>;
    for (const t of CONTACT_TUNABLE) if (typeof saved[t.key] === 'number') t.set(saved[t.key]!);
    resettleNet();
  } catch {
    // Ignore unreadable saved tuning.
  }
  const render = () => {
    grid.innerHTML = CONTACT_TUNABLE.map(
      (t) => `<label>${t.label}<input data-key="${t.key}" inputmode="decimal" value="${+t.get().toFixed(4)}" /></label>`,
    ).join('');
  };
  grid.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const t = CONTACT_TUNABLE.find((x) => x.key === input.dataset.key);
    const v = Number(input.value);
    if (!t || !Number.isFinite(v)) return;
    t.set(v);
    if (t.key.startsWith('net.')) resettleNet();
    const out: Record<string, number> = {};
    for (const x of CONTACT_TUNABLE) {
      const before = x.get();
      x.reset();
      const def = x.get();
      x.set(before);
      if (before !== def) out[x.key] = before;
    }
    localStorage.setItem(CONTACT_KEY, JSON.stringify(out));
  });
  reset.addEventListener('click', () => {
    for (const t of CONTACT_TUNABLE) t.reset();
    resettleNet();
    localStorage.removeItem(CONTACT_KEY);
    render();
  });
  render();
}

/** Tunable keeper values, for the difficulty currently selected. */
const KEEPER_TUNABLE: { key: keyof KeeperSkill; label: string }[] = [
  { key: 'reaction', label: 'Reaction, s' },
  { key: 'handSpeed', label: 'Hand speed, m/s' },
  { key: 'handAccel', label: 'Hand accel, m/s²' },
  { key: 'airAccel', label: 'Mid-air accel, m/s²' },
  { key: 'reach', label: 'Step/dive reach, m' },
  { key: 'positionError', label: 'Position error, m' },
  { key: 'spinRead', label: 'Spin read, 0–1' },
  { key: 'guessChance', label: 'Early guess, 0–1' },
  { key: 'catchSpeed', label: 'Catch speed, m/s' },
];
const KEEPER_KEY = 'magnus.debug.keeper';

/** Returns a function that re-renders the grid for the current difficulty. */
function mountKeeperTuning(grid: HTMLElement, reset: HTMLElement, game: Game): () => void {
  try {
    const saved = JSON.parse(localStorage.getItem(KEEPER_KEY) ?? '{}') as Partial<Record<Difficulty, Partial<KeeperSkill>>>;
    for (const d of DIFFICULTIES) {
      for (const t of KEEPER_TUNABLE) {
        const v = saved[d]?.[t.key];
        if (typeof v === 'number') KEEPER_SKILL[d][t.key] = v;
      }
    }
  } catch {
    // Ignore unreadable saved tuning.
  }
  const render = () => {
    const d = game.settings.difficulty;
    grid.innerHTML = KEEPER_TUNABLE.map(
      (t) => `<label>${d} ${t.label}<input data-key="${t.key}" inputmode="decimal" value="${+KEEPER_SKILL[d][t.key].toFixed(3)}" /></label>`,
    ).join('');
  };
  const save = () => {
    const out: Partial<Record<Difficulty, Partial<KeeperSkill>>> = {};
    for (const d of DIFFICULTIES) {
      for (const t of KEEPER_TUNABLE) {
        if (KEEPER_SKILL[d][t.key] !== DEFAULT_SKILL[d][t.key]) (out[d] ??= {})[t.key] = KEEPER_SKILL[d][t.key];
      }
    }
    localStorage.setItem(KEEPER_KEY, JSON.stringify(out));
  };
  grid.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const t = KEEPER_TUNABLE.find((x) => x.key === input.dataset.key);
    const v = Number(input.value);
    if (!t || !Number.isFinite(v)) return;
    KEEPER_SKILL[game.settings.difficulty][t.key] = v;
    save();
    game.reset();
  });
  reset.addEventListener('click', () => {
    for (const d of DIFFICULTIES) Object.assign(KEEPER_SKILL[d], DEFAULT_SKILL[d]);
    localStorage.removeItem(KEEPER_KEY);
    game.reset();
  });
  render();
  return render;
}
