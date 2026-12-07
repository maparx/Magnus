/**
 * The game's flow (milestone 4): home menu, Free practice, Vs goalkeeper
 * sessions, the tutorial, the settings menu and best scores. Everything the
 * player chooses that the spec lists under "Saving" is saved on the phone.
 *
 * Milestone 5: the setting follows the mode (training ground for Free
 * practice, the tutorial and the menu; the night stadium for Vs goalkeeper),
 * the crowd and the whistle play in Vs goalkeeper, goals replay
 * automatically (a tap skips), and the home menu offers to install the app.
 */
import type { Difficulty } from '../actors/keeper';
import type { Sound } from '../audio/sound';
import { BALLS, BALL_BLURB, ballById } from '../data/balls';
import type { Game } from '../game/game';
import { SESSION_KICKS, VsSession } from '../game/session';
import {
  type BestScores,
  type Graphics,
  type KeyValueStore,
  type Settings,
  clearBest,
  loadBest,
  loadSettings,
  recordBest,
  saveSettings,
} from '../game/settings';
import { DEFAULT_SPOT, type Spot, spotLabel } from '../game/spots';
import { TUTORIAL_STEPS, type TutorialVerdict } from '../game/tutorial';
import type { View } from '../render/view';
import type { Hud } from './hud';
import type { BallInset } from './inset';
import { PracticeMap } from './practiceMap';
import type { Pwa } from './pwa';
import type { ReplayRecording } from '../game/replay';

export type Mode = 'menu' | 'practice' | 'vs' | 'tutorial';

const DIFFS: Difficulty[] = ['easy', 'normal', 'hard'];
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const GRAPHICS: { id: Graphics; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
];

type Screen = 'home' | 'vsPick' | 'settings' | 'summary' | 'leave' | null;

export class App {
  mode: Mode = 'menu';
  readonly settings: Settings;
  readonly best: BestScores;
  session: VsSession | null = null;
  /** Set when the last finished session beat the saved best, and whether there was one. */
  private newBest = false;
  private hadBest = false;
  private tutorialIndex = 0;
  private tutorialVerdict: TutorialVerdict | null = null;
  private practiceSpot: Spot = DEFAULT_SPOT;
  private screen: Screen = null;
  private screens: HTMLElement;
  private map: PracticeMap;
  private resetArmed = false;
  private storage: KeyValueStore | null | undefined;
  /** A goal's recording, waiting to finish before it replays. */
  private pendingReplay: ReplayRecording | null = null;

  constructor(
    parent: HTMLElement,
    private game: Game,
    private view: View,
    private inset: BallInset,
    private hud: Hud,
    private sound: Sound,
    private pwa: Pwa | null = null,
    storage?: KeyValueStore | null,
  ) {
    this.settings = loadSettings(storage);
    this.best = loadBest(storage);
    this.storage = storage;
    game.setBall(ballById(this.settings.ball));
    this.settings.ball = game.ball.id;
    view.setQuality(this.settings.graphics);
    sound.setEnabled(this.settings.sound);
    pwa?.onChange(() => {
      if (this.screen === 'home') this.render();
    });

    this.screens = document.createElement('div');
    this.screens.className = 'screens panel';
    parent.appendChild(this.screens);
    this.screens.addEventListener('click', (e) => this.onScreenClick(e));

    this.map = new PracticeMap(parent, {
      onPlace: (spot) => {
        this.practiceSpot = spot;
        this.map.close();
        this.game.placeBall(spot);
      },
      onSetup: (change) => {
        Object.assign(this.settings, change);
        this.save();
        this.game.setSettings(change);
      },
      getSetup: () => ({ difficulty: this.settings.difficulty, wall: this.settings.wall, keeper: this.settings.keeper }),
      onClose: () => this.map.close(),
    });

    game.on('end', () => this.onShotEnd());
    game.on('reset', () => {
      this.pendingReplay = null;
      this.refresh();
      // The referee's whistle before each kick in Vs goalkeeper.
      if (this.mode === 'vs' && this.screen === null) this.sound.whistle(0.5);
    });

    // A tap anywhere skips a replay (and does nothing else).
    parent.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.view.replaying) return;
        e.stopPropagation();
        e.preventDefault();
        this.view.stopReplay();
      },
      { capture: true },
    );

    if (this.settings.tutorialDone) this.toMenu();
    else this.startTutorial();
  }

  private save(): void {
    saveSettings(this.settings, this.storage);
  }

  /** A swipe may start a kick: playing, aiming, and no card or menu open. */
  canKick(): boolean {
    return this.mode !== 'menu' && this.screen === null && !this.map.isOpen && !this.hud.helpOpen && this.game.phase === 'aiming' && !this.view.replaying;
  }

  /** Per frame: starts a goal's replay once its recording is complete. */
  tick(): void {
    const rec = this.pendingReplay;
    if (!rec || this.view.replaying) return;
    if (rec !== this.game.replay || this.game.phase !== 'done') {
      this.pendingReplay = null;
      return;
    }
    if (!rec.complete && !rec.flight.ended) return;
    this.pendingReplay = null;
    if (this.screen !== null || this.mode === 'menu') return;
    this.view.playReplay(rec, () => this.refresh());
    this.refresh();
  }

  /** Puts the setting, crowd and quality to the mode. */
  private stage(): void {
    this.view.setEnvironment(this.mode === 'vs' ? 'stadium' : 'training');
    this.sound.setAmbience(this.mode === 'vs');
  }

  // ---------------------------------------------------------------------------
  // Modes

  toMenu(): void {
    this.mode = 'menu';
    this.session = null;
    this.inset.setGuide(null);
    this.map.close();
    this.stage();
    // The scene behind the menu: the practice spot with the practice setup.
    this.game.setup(this.practiceSpot, this.practiceScene());
    this.show('home');
  }

  startPractice(): void {
    this.mode = 'practice';
    this.session = null;
    this.inset.setGuide(null);
    this.stage();
    this.show(null);
    this.game.setup(this.practiceSpot, this.practiceScene());
  }

  startVs(difficulty: Difficulty): void {
    this.mode = 'vs';
    this.session = new VsSession(difficulty);
    this.newBest = false;
    this.inset.setGuide(null);
    this.stage();
    this.show(null);
    this.game.setup(this.session.spot, { wall: true, keeper: true, difficulty });
  }

  startTutorial(): void {
    this.mode = 'tutorial';
    this.session = null;
    this.tutorialIndex = 0;
    this.stage();
    this.show(null);
    this.loadTutorialStep();
  }

  private practiceScene() {
    return { wall: this.settings.wall, keeper: this.settings.keeper, difficulty: this.settings.difficulty };
  }

  private loadTutorialStep(): void {
    const step = TUTORIAL_STEPS[this.tutorialIndex]!;
    this.tutorialVerdict = null;
    this.game.setup(step.spot, { wall: false, keeper: false, difficulty: 'normal' });
    this.inset.setGuide(step.guide);
  }

  private finishTutorial(): void {
    this.settings.tutorialDone = true;
    this.save();
    this.toMenu();
  }

  private nextVsKick(): void {
    const s = this.session;
    if (!s) return;
    if (s.finished) {
      this.show('summary');
      return;
    }
    this.game.placeBall(s.spot);
  }

  private onShotEnd(): void {
    const stats = this.game.stats;
    if (!stats) return;
    if (stats.result === 'goal') {
      this.pendingReplay = this.game.replay;
      this.sound.cheer();
    } else if (stats.result === 'caught' || stats.result === 'saved' || stats.result === 'woodwork' || ((stats.result === 'wide' || stats.result === 'over') && this.nearMiss())) {
      this.sound.groan();
    }
    if (this.mode === 'vs' && this.session && this.game.scene && this.game.spot === this.session.spot && !this.session.finished) {
      const s = this.session;
      s.record(stats.result === 'goal');
      if (s.finished) {
        this.hadBest = this.best[s.difficulty] !== null;
        this.newBest = recordBest(this.best, s.difficulty, s.goals, this.storage);
      }
    }
    if (this.mode === 'tutorial' && this.game.shot) {
      const step = TUTORIAL_STEPS[this.tutorialIndex]!;
      this.tutorialVerdict = step.check({ intent: this.game.shot.intent, stats });
    }
    this.refresh();
  }

  /** The ball crossed the line within a metre of the frame. */
  private nearMiss(): boolean {
    const c = this.game.flight?.crossing;
    if (!c) return false;
    return Math.abs(c.position.x) < 3.66 + 1 && c.position.y < 2.44 + 1;
  }

  // ---------------------------------------------------------------------------
  // In-game overlay for the current mode

  private refresh(): void {
    const { game, hud } = this;
    const playing = this.mode !== 'menu';
    const replay = this.view.replaying;
    hud.setVisible(playing && this.screen === null);
    hud.setReplay(replay);
    this.inset.setVisible(playing && this.screen === null && !replay);
    document.body.dataset.mode = this.mode;
    hud.setDots(null);
    hud.setTutorial(null);
    hud.setAction(null);
    const finished = game.phase === 'done';
    const done = finished && !replay;
    const help = { id: 'help', label: 'How to kick', onClick: () => hud.setHelp(!hud.helpOpen) };

    if (this.mode === 'practice') {
      const st = this.settings;
      const setup = st.keeper ? `Keeper: ${cap(st.difficulty)}${st.wall ? '' : ', no wall'}` : st.wall ? 'Wall only' : 'No wall or keeper';
      hud.setLabel(`Free practice · ${game.ball.name} · ${spotLabel(game.spot)} · ${setup}`);
      hud.setButtons([
        { id: 'menu', label: 'Menu', onClick: () => this.toMenu() },
        { id: 'map', label: 'Move ball', onClick: () => this.openMap() },
        { id: 'retry', label: 'Retry same spot', onClick: () => game.reset() },
        help,
      ]);
      if (done) hud.setAction('Retry same spot', () => game.reset());
    } else if (this.mode === 'vs' && this.session) {
      const s = this.session;
      const kick = Math.min(s.index + (finished ? 0 : 1), SESSION_KICKS);
      hud.setLabel(`Vs goalkeeper · ${cap(s.difficulty)} · Kick ${kick} of ${SESSION_KICKS} · ${s.goals} ${s.goals === 1 ? 'goal' : 'goals'}`);
      hud.setDots(Array.from({ length: SESSION_KICKS }, (_, i) => s.results[i] ?? null));
      hud.setButtons([{ id: 'menu', label: 'Menu', onClick: () => (s.index > 0 && !s.finished ? this.show('leave') : this.toMenu()) }, help]);
      if (done) hud.setAction(s.finished ? 'See your score' : 'Next kick', () => this.nextVsKick());
    } else if (this.mode === 'tutorial') {
      const step = TUTORIAL_STEPS[this.tutorialIndex]!;
      const v = this.tutorialVerdict;
      hud.setLabel(`Tutorial · ${game.ball.name}`);
      hud.setButtons([{ id: 'skip', label: 'Skip tutorial', onClick: () => this.finishTutorial() }]);
      hud.setTutorial({
        step: this.tutorialIndex + 1,
        total: TUTORIAL_STEPS.length,
        title: step.title,
        how: step.how,
        feedback: done && v ? v.message : '',
        ok: done && !!v?.ok,
      });
      if (done && v?.ok) {
        const last = this.tutorialIndex === TUTORIAL_STEPS.length - 1;
        hud.setAction(last ? 'Finish tutorial' : 'Next kick', () => {
          if (last) this.finishTutorial();
          else {
            this.tutorialIndex++;
            this.loadTutorialStep();
          }
        });
      } else if (done) hud.setAction('Try again', () => game.reset());
    }
  }

  private openMap(): void {
    this.hud.setHelp(false);
    this.map.open(this.game.spot);
  }

  // ---------------------------------------------------------------------------
  // Menu screens

  private show(screen: Screen): void {
    this.screen = screen;
    this.resetArmed = false;
    this.render();
    this.refresh();
  }

  private render(): void {
    const el = this.screens;
    el.classList.toggle('hidden', this.screen === null);
    el.innerHTML = this.screen ? `<div class="screen panel screen-${this.screen}">${this.html(this.screen)}</div>` : '';
  }

  private bestText(d: Difficulty): string {
    const b = this.best[d];
    return b === null ? 'no score yet' : `best ${b}/${SESSION_KICKS}`;
  }

  private html(screen: Exclude<Screen, null>): string {
    const st = this.settings;
    switch (screen) {
      case 'home':
        return `
          <div class="home-main">
            <h1>Magnus</h1>
            <p class="muted">Free kicks with real ball flight.</p>
            <button type="button" class="big primary" data-act="practice">Free practice<small>Any spot, any setup</small></button>
            <button type="button" class="big" data-act="vsPick">Vs goalkeeper<small>10 kicks, beat your best</small></button>
            <div class="row">
              <button type="button" data-act="tutorial">Tutorial</button>
              <button type="button" data-act="settings">Settings</button>
            </div>
            ${
              this.pwa?.canInstall || this.pwa?.canFullscreen
                ? `<div class="row">
              ${this.pwa.canInstall ? '<button type="button" data-act="install">Install app</button>' : ''}
              ${this.pwa.canFullscreen ? '<button type="button" data-act="fullscreen">Play full screen</button>' : ''}
            </div>`
                : ''
            }
          </div>
          <div class="home-side">
            <h2>Ball</h2>
            <div class="ball-pick" role="radiogroup" aria-label="Ball">
              ${BALLS.map(
                (b) => `<button type="button" role="radio" aria-checked="${b.id === st.ball}" class="${b.id === st.ball ? 'on' : ''}" data-ball="${b.id}">
                  <b>${b.name}</b><small>${BALL_BLURB[b.id] ?? ''}</small></button>`,
              ).join('')}
            </div>
            <h2>Best scores</h2>
            <dl class="best">
              ${DIFFS.map((d) => `<div><dt>${cap(d)}</dt><dd>${this.best[d] === null ? '–' : `${this.best[d]}/${SESSION_KICKS}`}</dd></div>`).join('')}
            </dl>
          </div>`;
      case 'vsPick':
        return `
          <h2>Vs goalkeeper</h2>
          <p class="muted">Ten kicks against the wall and the keeper, from spots that get farther and wider. Pick the keeper.</p>
          <div class="diff-pick">
            ${DIFFS.map((d) => `<button type="button" class="big" data-diff="${d}">${cap(d)}<small>${this.bestText(d)}</small></button>`).join('')}
          </div>
          <button type="button" data-act="home">Back</button>`;
      case 'settings':
        return `
          <h2>Settings</h2>
          <div class="setting"><span>Sound</span>
            <div class="segmented" role="radiogroup" aria-label="Sound">
              <button type="button" role="radio" data-sound="on" class="${st.sound ? 'on' : ''}" aria-checked="${st.sound}">On</button>
              <button type="button" role="radio" data-sound="off" class="${st.sound ? '' : 'on'}" aria-checked="${!st.sound}">Off</button>
            </div>
          </div>
          <div class="setting"><span>Graphics</span>
            <div class="segmented" role="radiogroup" aria-label="Graphics quality">
              ${GRAPHICS.map((g) => `<button type="button" role="radio" data-gfx="${g.id}" class="${st.graphics === g.id ? 'on' : ''}" aria-checked="${st.graphics === g.id}">${g.label}</button>`).join('')}
            </div>
          </div>
          <p class="muted">${this.view.autoQuality ? `Auto adjusts the graphics to hold 60 frames a second; it is on ${cap(this.view.level)} now.` : 'Auto adjusts the graphics to hold 60 frames a second.'}</p>
          <div class="row">
            <button type="button" data-act="tutorial">Replay tutorial</button>
            <button type="button" data-act="resetBest" class="${this.resetArmed ? 'danger' : ''}">${this.resetArmed ? 'Tap again to reset' : 'Reset best scores'}</button>
          </div>
          <button type="button" class="primary" data-act="home">Done</button>`;
      case 'summary': {
        const s = this.session!;
        const prev = this.best[s.difficulty];
        return `
          <h2>Vs goalkeeper · ${cap(s.difficulty)}</h2>
          <div class="score">${s.goals}<small>/${SESSION_KICKS}</small></div>
          <div class="dots big">${s.results.map((r) => `<i class="${r ? 'goal' : 'miss'}"></i>`).join('')}</div>
          <p class="${this.newBest && this.hadBest ? 'new-best' : 'muted'}">${
            this.newBest ? (this.hadBest ? 'New best score!' : 'Saved as your best score.') : `Your best: ${prev}/${SESSION_KICKS}`
          }</p>
          <div class="row">
            <button type="button" class="primary" data-diff="${s.difficulty}">Play again</button>
            <button type="button" data-act="home">Menu</button>
          </div>`;
      }
      case 'leave':
        return `
          <h2>Leave this session?</h2>
          <p class="muted">The score so far will not count.</p>
          <div class="row">
            <button type="button" data-act="leave">Leave</button>
            <button type="button" class="primary" data-act="stay">Keep playing</button>
          </div>`;
    }
  }

  private onScreenClick(e: Event): void {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!t) return;
    const act = t.dataset.act;
    const st = this.settings;
    if (t.dataset.ball) {
      st.ball = t.dataset.ball;
      this.save();
      this.game.setBall(ballById(st.ball));
      this.render();
      return;
    }
    if (t.dataset.diff) {
      this.startVs(t.dataset.diff as Difficulty);
      return;
    }
    if (t.dataset.sound) {
      st.sound = t.dataset.sound === 'on';
      this.save();
      this.sound.unlock();
      this.sound.setEnabled(st.sound);
      this.render();
      return;
    }
    if (t.dataset.gfx) {
      st.graphics = t.dataset.gfx as Graphics;
      this.save();
      this.view.setQuality(st.graphics);
      this.render();
      return;
    }
    switch (act) {
      case 'practice':
        this.startPractice();
        break;
      case 'vsPick':
      case 'settings':
        this.show(act);
        break;
      case 'home':
        if (this.mode === 'menu') this.show('home');
        else this.toMenu();
        break;
      case 'tutorial':
        this.startTutorial();
        break;
      case 'resetBest':
        if (this.resetArmed) {
          clearBest(this.best, this.storage);
          this.resetArmed = false;
        } else this.resetArmed = true;
        this.render();
        break;
      case 'leave':
        this.toMenu();
        break;
      case 'install':
        void this.pwa?.install().then(() => this.render());
        break;
      case 'fullscreen':
        void this.pwa?.fullscreen().then(() => this.render());
        break;
      case 'stay':
        this.show(null);
        break;
    }
  }
}
