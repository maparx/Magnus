/** On-screen controls and the after-shot stats card. The screen stays clear while aiming. */
import type { Game } from '../game/game';
import { PRESET_SPOTS, distanceOf, zoneOf } from '../game/spots';

const RESULT_LABEL: Record<string, string> = {
  goal: 'Goal',
  wide: 'Wide',
  over: 'Over the bar',
  rest: 'Stopped',
  out: 'Out of play',
  timeout: 'Time up',
};

export class Hud {
  private root: HTMLElement;
  private spotLabel: HTMLElement;
  private hint: HTMLElement;
  private card: HTMLElement;
  private spotIndex = 0;

  constructor(parent: HTMLElement, private game: Game) {
    this.root = document.createElement('div');
    this.root.className = 'hud';
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="spot-label" data-id="spot"></div>
        <div class="hud-buttons">
          <button type="button" data-id="help" aria-expanded="false">How to kick</button>
          <button type="button" data-id="next">Next spot</button>
          <button type="button" data-id="retry">Retry same spot</button>
        </div>
      </div>
      <div class="hint" data-id="hint">Swipe up from the ball to kick</div>
      <div class="stats-card hidden" data-id="card" role="status" aria-live="polite"></div>
      <div class="help-card panel hidden" data-id="helpCard">
        <h2>How to kick</h2>
        <p>Every kick is one swipe up from the ball in the lower-right corner. Where you start on the ball and how you swipe set the shot.</p>
        <dl>
          <div><dt>Power</dt><dd>Swipe faster for a harder shot.</dd></div>
          <div><dt>Height</dt><dd>Swipe further up for a higher shot. A short flick stays low.</dd></div>
          <div><dt>Aim</dt><dd>Swipe straight up to aim at the middle of the goal; tilt the swipe left or right to aim that way.</dd></div>
          <div><dt>Curl</dt><dd>Start on the <b>left</b> half of the ball to curl it <b>right</b>, and on the right half to curl it left. For extra curl, draw the swipe as the path you want: a swipe that bends to the right curls right.</dd></div>
          <div><dt>Dip</dt><dd>Start above the centre for topspin, which makes the ball dip. Below the centre gives backspin and a little extra lift.</dd></div>
          <div><dt>Knuckle</dt><dd>Start dead centre and swipe straight and fast. With almost no spin the ball wobbles unpredictably.</dd></div>
        </dl>
        <button type="button" data-id="helpClose">Got it</button>
      </div>
    `;
    parent.appendChild(this.root);
    const q = (id: string) => this.root.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
    this.spotLabel = q('spot');
    this.hint = q('hint');
    this.card = q('card');

    q('next').addEventListener('click', () => {
      this.spotIndex = (this.spotIndex + 1) % PRESET_SPOTS.length;
      game.placeBall(PRESET_SPOTS[this.spotIndex]!.spot);
    });
    q('retry').addEventListener('click', () => game.reset());
    const helpCard = q('helpCard');
    const help = q('help');
    const setHelp = (open: boolean) => {
      helpCard.classList.toggle('hidden', !open);
      help.setAttribute('aria-expanded', String(open));
    };
    help.addEventListener('click', () => setHelp(helpCard.classList.contains('hidden')));
    q('helpClose').addEventListener('click', () => setHelp(false));

    game.on('reset', () => this.update());
    game.on('kick', () => this.update());
    game.on('end', () => this.update());
    this.update();
  }

  update(): void {
    const { game } = this;
    const spot = game.spot;
    const zone = zoneOf(spot);
    const preset = PRESET_SPOTS.find((p) => p.spot.x === spot.x && p.spot.z === spot.z);
    this.spotLabel.textContent = `${game.ball.name} · ${preset?.label ?? `${distanceOf(spot).toFixed(1)} m${zone ? `, ${zone}` : ''}`}`;
    this.hint.classList.toggle('hidden', game.phase !== 'aiming');

    const s = game.stats;
    if (game.phase === 'done' && s) {
      this.card.innerHTML = `
        <div class="result ${s.result === 'goal' ? 'goal' : ''}">${RESULT_LABEL[s.result ?? ''] ?? ''}${s.frameNote ? `<small>${s.frameNote}</small>` : ''}</div>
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
