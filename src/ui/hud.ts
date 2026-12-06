/** On-screen controls and the after-shot stats card. The screen stays clear while aiming. */
import type { Game } from '../game/game';
import { PRESET_SPOTS, distanceOf, zoneOf } from '../game/spots';

const RESULT_LABEL: Record<string, string> = {
  goal: 'Goal',
  wide: 'Wide',
  over: 'Over the bar',
  ground: 'Landed short',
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
          <button type="button" data-id="next">Next spot</button>
          <button type="button" data-id="retry">Retry same spot</button>
        </div>
      </div>
      <div class="hint" data-id="hint">Swipe up from the ball to kick</div>
      <div class="stats-card hidden" data-id="card" role="status" aria-live="polite"></div>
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
        <div class="result ${s.result === 'goal' ? 'goal' : ''}">${RESULT_LABEL[s.result ?? ''] ?? ''}</div>
        <dl>
          <div><dt>Speed</dt><dd>${s.speedKmh.toFixed(0)} km/h</dd></div>
          <div><dt>Spin</dt><dd>${s.spinRevs.toFixed(1)} rev/s</dd></div>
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
