/** On-screen controls and the after-shot stats card. The screen stays clear while aiming. */
import type { Game } from '../game/game';
import { PRESET_SPOTS, distanceOf, zoneOf } from '../game/spots';

export class Hud {
  private root: HTMLElement;
  private spotLabel: HTMLElement;
  private hint: HTMLElement;
  private card: HTMLElement;
  private spotIndex = 0;
  private setupButton!: HTMLElement;

  constructor(parent: HTMLElement, private game: Game) {
    this.root = document.createElement('div');
    this.root.className = 'hud';
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="spot-label" data-id="spot"></div>
        <div class="hud-buttons">
          <button type="button" data-id="setup" aria-expanded="false"></button>
          <button type="button" data-id="help" aria-expanded="false">How to kick</button>
          <button type="button" data-id="next">Next spot</button>
          <button type="button" data-id="retry">Retry same spot</button>
        </div>
      </div>
      <div class="hint" data-id="hint">Swipe up from the ball to kick</div>
      <div class="stats-card hidden" data-id="card" role="status" aria-live="polite"></div>
      <div class="help-card setup-card panel hidden" data-id="setupCard">
        <h2>Wall and keeper</h2>
        <div class="segmented" role="radiogroup" aria-label="Keeper difficulty">
          <button type="button" data-diff="easy" role="radio">Easy</button>
          <button type="button" data-diff="normal" role="radio">Normal</button>
          <button type="button" data-diff="hard" role="radio">Hard</button>
        </div>
        <label class="check"><input type="checkbox" data-id="wallOn" /> Wall</label>
        <label class="check"><input type="checkbox" data-id="keeperOn" /> Goalkeeper</label>
        <p class="muted">Watch the keeper before you shoot: a keeper who leans to one side has already guessed.</p>
        <button type="button" data-id="setupClose">Done</button>
      </div>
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
    help.addEventListener('click', () => {
      setSetup(false);
      setHelp(helpCard.classList.contains('hidden'));
    });
    q('helpClose').addEventListener('click', () => setHelp(false));

    const setupCard = q('setupCard');
    const setup = q('setup');
    this.setupButton = setup;
    const setSetup = (open: boolean) => {
      setupCard.classList.toggle('hidden', !open);
      setup.setAttribute('aria-expanded', String(open));
      if (open) this.syncSetup(setupCard);
    };
    setup.addEventListener('click', () => {
      setHelp(false);
      setSetup(setupCard.classList.contains('hidden'));
    });
    q('setupClose').addEventListener('click', () => setSetup(false));
    setupCard.addEventListener('click', (e) => {
      const d = (e.target as HTMLElement).closest<HTMLElement>('[data-diff]')?.dataset.diff;
      if (d === 'easy' || d === 'normal' || d === 'hard') {
        game.setSettings({ difficulty: d });
        this.syncSetup(setupCard);
      }
    });
    setupCard.addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement;
      if (input.dataset.id === 'wallOn') game.setSettings({ wall: input.checked });
      if (input.dataset.id === 'keeperOn') game.setSettings({ keeper: input.checked });
      this.syncSetup(setupCard);
    });

    game.on('reset', () => this.update());
    game.on('kick', () => this.update());
    game.on('end', () => this.update());
    this.update();
  }

  private syncSetup(card: HTMLElement): void {
    const st = this.game.settings;
    card.querySelectorAll<HTMLElement>('[data-diff]').forEach((b) => {
      const on = b.dataset.diff === st.difficulty;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
    card.querySelector<HTMLInputElement>('[data-id="wallOn"]')!.checked = st.wall;
    card.querySelector<HTMLInputElement>('[data-id="keeperOn"]')!.checked = st.keeper;
  }

  update(): void {
    const { game } = this;
    const st = game.settings;
    const name = st.difficulty[0]!.toUpperCase() + st.difficulty.slice(1);
    this.setupButton.textContent = st.keeper ? `Keeper: ${name}${st.wall ? '' : ', no wall'}` : st.wall ? 'Wall only' : 'No wall or keeper';
    const spot = game.spot;
    const zone = zoneOf(spot);
    const preset = PRESET_SPOTS.find((p) => p.spot.x === spot.x && p.spot.z === spot.z);
    this.spotLabel.textContent = `${game.ball.name} · ${preset?.label ?? `${distanceOf(spot).toFixed(1)} m${zone ? `, ${zone}` : ''}`}`;
    this.hint.classList.toggle('hidden', game.phase !== 'aiming');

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
