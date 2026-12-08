/**
 * In-game overlay: the top bar (what you are playing, and the buttons of the
 * current mode), the after-shot stats card, one big action button ("Next
 * kick"), the "How to kick" card and the tutorial card. The app decides what
 * goes in each; the screen stays clear while aiming.
 */
import type { Game } from '../game/game';

export interface HudButton {
  id: string;
  label: string;
  onClick(): void;
  primary?: boolean;
}

export interface TutorialCard {
  step: number;
  total: number;
  title: string;
  how: string;
  /** Feedback on the last attempt. */
  feedback: string;
  ok: boolean;
}

const HELP_HTML = `
  <h2>How to kick</h2>
  <p>Every kick is one swipe up from the ball in the lower-right corner. Where you start on the ball and how you swipe set the shot. You can rest your finger on the ball first: the label beside it names the spin that spot gives, and after the swipe it shows the shot you asked for. Drag anywhere else to look around.</p>
  <dl>
    <div><dt>Power</dt><dd>Swipe faster for a harder shot. Only the flick counts, not the time your finger rests on the ball.</dd></div>
    <div><dt>Height</dt><dd>Swipe further up for a higher shot. A short flick stays low.</dd></div>
    <div><dt>Aim</dt><dd>Swipe straight up to aim at the middle of the goal; tilt the swipe left or right to aim that way.</dd></div>
    <div><dt>Curl</dt><dd>Start on the <b>left</b> half of the ball to curl it <b>right</b>, and on the right half to curl it left: the red arrows on the ball show the bend. For extra curl, draw the swipe as the path you want: a swipe that bends to the right curls right.</dd></div>
    <div><dt>Dip</dt><dd>Start above the centre for topspin, which makes the ball dip. Below the centre gives backspin and a little extra lift.</dd></div>
    <div><dt>Knuckle</dt><dd>Start inside the small circle in the middle of the ball and swipe straight and fast. With no spin the ball wobbles unpredictably.</dd></div>
  </dl>
  <p class="muted">Watch the keeper before you shoot: a keeper who leans to one side has already guessed.</p>
  <button type="button" data-id="helpClose">Got it</button>`;

export class Hud {
  readonly root: HTMLElement;
  private label: HTMLElement;
  private dots: HTMLElement;
  private buttons: HTMLElement;
  private hint: HTMLElement;
  private card: HTMLElement;
  private action: HTMLButtonElement;
  private helpCard: HTMLElement;
  private tutorialCard: HTMLElement;
  private onAction: (() => void) | null = null;
  private readout: string[] = [];

  constructor(
    parent: HTMLElement,
    private game: Game,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'hud';
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="spot-label"><span data-id="label"></span><span class="dots" data-id="dots"></span></div>
        <div class="hud-buttons" data-id="buttons"></div>
      </div>
      <div class="hint" data-id="hint" aria-live="off"></div>
      <div class="replay-badge" aria-live="polite"><b>Replay</b><span>Tap to skip</span></div>
      <div class="stats-card hidden" data-id="card" role="status" aria-live="polite"></div>
      <button type="button" class="hud-action primary hidden" data-id="action"></button>
      <div class="tutorial-card panel hidden" data-id="tutorial" role="status" aria-live="polite"></div>
      <div class="help-card panel hidden" data-id="helpCard">${HELP_HTML}</div>`;
    parent.appendChild(this.root);
    const q = <T extends HTMLElement = HTMLElement>(id: string) => this.root.querySelector<T>(`[data-id="${id}"]`)!;
    this.label = q('label');
    this.dots = q('dots');
    this.buttons = q('buttons');
    this.hint = q('hint');
    this.card = q('card');
    this.action = q<HTMLButtonElement>('action');
    this.helpCard = q('helpCard');
    this.tutorialCard = q('tutorial');
    this.action.addEventListener('click', () => this.onAction?.());
    q('helpClose').addEventListener('click', () => this.setHelp(false));

    game.on('reset', () => {
      this.readout = [];
      this.update();
    });
    game.on('kick', () => this.update());
    game.on('end', () => this.update());
    this.update();
  }

  setVisible(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
    if (!on) this.setHelp(false);
  }

  /** While a replay plays: a "Replay" badge, and the cards and buttons step aside. */
  setReplay(on: boolean): void {
    this.root.classList.toggle('replaying', on);
  }

  setLabel(text: string): void {
    this.label.textContent = text;
  }

  /** Session progress dots: true goal, false miss, null still to take. */
  setDots(results: (boolean | null)[] | null): void {
    this.dots.innerHTML = results ? results.map((r) => `<i class="${r === null ? '' : r ? 'goal' : 'miss'}"></i>`).join('') : '';
  }

  setButtons(buttons: HudButton[]): void {
    this.buttons.innerHTML = '';
    for (const b of buttons) {
      const el = document.createElement('button');
      el.type = 'button';
      el.dataset.id = b.id;
      el.textContent = b.label;
      if (b.primary) el.classList.add('primary');
      el.addEventListener('click', () => b.onClick());
      this.buttons.appendChild(el);
    }
  }

  /** The big button at the bottom ("Next kick"), or none. */
  setAction(label: string | null, onClick?: () => void): void {
    this.action.classList.toggle('hidden', !label);
    this.action.textContent = label ?? '';
    this.onAction = onClick ?? null;
  }

  get helpOpen(): boolean {
    return !this.helpCard.classList.contains('hidden');
  }

  setHelp(open: boolean): void {
    this.helpCard.classList.toggle('hidden', !open);
  }

  setTutorial(t: TutorialCard | null): void {
    this.tutorialCard.classList.toggle('hidden', !t);
    if (!t) return;
    this.tutorialCard.innerHTML = `
      <div class="tutorial-step">Kick ${t.step} of ${t.total}</div>
      <h2>${t.title}</h2>
      <p>${t.how}</p>
      ${t.feedback ? `<p class="feedback ${t.ok ? 'ok' : ''}">${t.feedback}</p>` : ''}`;
  }

  /**
   * What the current swipe does, in a line or two beside the ball inset: the
   * spin of the touch while the finger is down, then the shot the swipe
   * asked for until the result shows. Empty goes back to the kick hint.
   */
  setReadout(lines: string[]): void {
    // Called on every touch sample: only touch the page when the words change.
    if (lines.length === this.readout.length && lines.every((l, i) => l === this.readout[i])) return;
    this.readout = lines;
    this.update();
  }

  private showHint(): void {
    const lines = this.readout;
    this.hint.classList.toggle('readout', lines.length > 0);
    this.hint.replaceChildren(
      ...(lines.length ? lines : ['Swipe up from the ball to kick']).map((text) => {
        const el = document.createElement('div');
        el.textContent = text;
        return el;
      }),
    );
  }

  update(): void {
    const { game } = this;
    // The hint while aiming, the swipe's readout until the result, then the stats card takes over.
    this.hint.classList.toggle('hidden', game.phase === 'done' || (game.phase !== 'aiming' && this.readout.length === 0));
    this.showHint();
    const s = game.stats;
    if (game.phase === 'done' && s) {
      this.card.innerHTML = `
        <div class="result ${s.result === 'goal' ? 'goal' : ''}">${s.label}${s.note ? `<small>${s.note}</small>` : ''}</div>
        <dl>
          <div><dt>Speed</dt><dd>${s.speedKmh.toFixed(0)} km/h</dd></div>
          <div><dt>Spin</dt><dd>${s.spinRevs.toFixed(1)} rev/s<small>${s.spinType}</small></dd></div>
          <div><dt>Curve</dt><dd>${s.curve.toFixed(2)} m</dd></div>
          <div><dt>Flight time</dt><dd>${s.flightTime.toFixed(2)} s</dd></div>
          <div><dt>Max height</dt><dd>${s.maxHeight.toFixed(2)} m</dd></div>
        </dl>`;
      this.card.classList.remove('hidden');
    } else {
      this.card.classList.add('hidden');
    }
  }
}
