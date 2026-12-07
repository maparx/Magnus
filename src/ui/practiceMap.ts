/**
 * Free practice setup: a top-down map to place the ball anywhere 18–40 m from
 * goal outside the penalty area (spec, "Free practice"), plus the wall and
 * keeper toggles and the keeper difficulty. A tap or drag on the map moves
 * the ball to the nearest spot the rules allow; the zones are tinted.
 */
import type { Difficulty } from '../actors/keeper';
import { wallLayout } from '../actors/wall';
import { GOAL, GOAL_AREA, PENALTY_ARC_RADIUS, PENALTY_AREA, PENALTY_SPOT, PITCH } from '../physics/constants';
import { MAX_DISTANCE, type Spot, type Zone, ZONE_NAME, displayZone, nearestValidSpot, spotLabel } from '../game/spots';

export interface PracticeSetup {
  difficulty: Difficulty;
  wall: boolean;
  keeper: boolean;
}

export interface PracticeMapHandlers {
  /** "Play from here": place the ball at the chosen spot. */
  onPlace(spot: Spot): void;
  /** Wall, keeper or difficulty changed (applies at once). */
  onSetup(change: Partial<PracticeSetup>): void;
  getSetup(): PracticeSetup;
  onClose(): void;
}

const ZONE_TINT: Record<Zone, string> = {
  central: 'rgba(255, 210, 63, 0.42)',
  angled: 'rgba(96, 176, 255, 0.42)',
  long: 'rgba(255, 128, 86, 0.42)',
  wide: 'rgba(196, 128, 255, 0.42)',
};

/** Map extent in metres: x across, z from just behind the goal to past 40 m. */
const X_HALF = PITCH.width / 2 + 2;
const Z_MIN = -3;
const Z_MAX = MAX_DISTANCE + 3;

export class PracticeMap {
  readonly el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private readout: HTMLElement;
  private zoneCache: HTMLCanvasElement | null = null;
  private zoneCacheKey = '';
  private candidate: Spot = { x: 0, z: 20 };
  private dragging = false;

  constructor(
    parent: HTMLElement,
    private h: PracticeMapHandlers,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'map-panel panel hidden';
    this.el.innerHTML = `
      <div class="map-wrap"><canvas class="map-canvas" aria-label="Pitch map: tap to place the ball"></canvas></div>
      <div class="map-side">
        <h2>Place the ball</h2>
        <div class="map-readout" data-id="readout"></div>
        <ul class="map-legend">
          ${(Object.keys(ZONE_TINT) as Zone[]).map((z) => `<li><i style="background:${ZONE_TINT[z]}"></i>${ZONE_NAME[z]}</li>`).join('')}
        </ul>
        <div class="segmented" role="radiogroup" aria-label="Keeper difficulty">
          <button type="button" data-diff="easy" role="radio">Easy</button>
          <button type="button" data-diff="normal" role="radio">Normal</button>
          <button type="button" data-diff="hard" role="radio">Hard</button>
        </div>
        <label class="check"><input type="checkbox" data-id="wallOn" /> Wall</label>
        <label class="check"><input type="checkbox" data-id="keeperOn" /> Goalkeeper</label>
        <div class="map-actions">
          <button type="button" class="primary" data-id="place">Play from here</button>
          <button type="button" data-id="close">Cancel</button>
        </div>
      </div>`;
    parent.appendChild(this.el);
    this.canvas = this.el.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.readout = this.el.querySelector('[data-id="readout"]')!;

    const q = (id: string) => this.el.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
    q('place').addEventListener('click', () => h.onPlace({ ...this.candidate }));
    q('close').addEventListener('click', () => h.onClose());
    this.el.addEventListener('click', (e) => {
      const d = (e.target as HTMLElement).closest<HTMLElement>('[data-diff]')?.dataset.diff;
      if (d === 'easy' || d === 'normal' || d === 'hard') {
        h.onSetup({ difficulty: d });
        this.syncSetup();
      }
    });
    this.el.addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement;
      if (input.dataset.id === 'wallOn') h.onSetup({ wall: input.checked });
      if (input.dataset.id === 'keeperOn') h.onSetup({ keeper: input.checked });
      this.syncSetup();
      this.draw();
    });

    const pick = (e: PointerEvent) => {
      const r = this.canvas.getBoundingClientRect();
      const t = this.transform(r.width, r.height);
      const x = (e.clientX - r.left - t.ox) / t.s;
      const z = (e.clientY - r.top - t.oy) / t.s + Z_MIN;
      this.candidate = nearestValidSpot({ x, z });
      this.draw();
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.canvas.setPointerCapture(e.pointerId);
      pick(e);
      e.preventDefault();
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.dragging) pick(e);
    });
    const stop = () => (this.dragging = false);
    this.canvas.addEventListener('pointerup', stop);
    this.canvas.addEventListener('pointercancel', stop);
    window.addEventListener('resize', () => {
      if (this.isOpen) this.resize();
    });
  }

  get isOpen(): boolean {
    return !this.el.classList.contains('hidden');
  }

  open(current: Spot): void {
    this.candidate = { ...current };
    this.el.classList.remove('hidden');
    this.syncSetup();
    this.resize();
  }

  close(): void {
    this.el.classList.add('hidden');
  }

  private syncSetup(): void {
    const st = this.h.getSetup();
    this.el.querySelectorAll<HTMLElement>('[data-diff]').forEach((b) => {
      const on = b.dataset.diff === st.difficulty;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
      (b as HTMLButtonElement).disabled = !st.keeper;
    });
    this.el.querySelector<HTMLInputElement>('[data-id="wallOn"]')!.checked = st.wall;
    this.el.querySelector<HTMLInputElement>('[data-id="keeperOn"]')!.checked = st.keeper;
  }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.draw();
  }

  /** Metres → CSS pixels: px = ox + x·s, py = oy + (z − Z_MIN)·s. */
  private transform(w: number, h: number) {
    const s = Math.min(w / (2 * X_HALF), h / (Z_MAX - Z_MIN));
    return { s, ox: w / 2, oy: (h - (Z_MAX - Z_MIN) * s) / 2 };
  }

  /** Zone tints, computed once per size, one CSS pixel at a time. */
  private zones(w: number, h: number): HTMLCanvasElement {
    const W = Math.max(1, Math.round(w));
    const H = Math.max(1, Math.round(h));
    const key = `${W}x${H}`;
    if (this.zoneCache && this.zoneCacheKey === key) return this.zoneCache;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    const img = g.createImageData(W, H);
    const t = this.transform(W, H);
    const rgba: Record<Zone, number[]> = {
      central: [255, 210, 63],
      angled: [96, 176, 255],
      long: [255, 128, 86],
      wide: [196, 128, 255],
    };
    for (let py = 0; py < H; py++) {
      const z = (py + 0.5 - t.oy) / t.s + Z_MIN;
      if (z <= 0 || z > MAX_DISTANCE) continue;
      for (let px = 0; px < W; px++) {
        const x = (px + 0.5 - t.ox) / t.s;
        const zone = displayZone({ x, z });
        if (!zone) continue;
        const o = (py * W + px) * 4;
        const [r, gg, b] = rgba[zone];
        img.data[o] = r!;
        img.data[o + 1] = gg!;
        img.data[o + 2] = b!;
        img.data[o + 3] = 107;
      }
    }
    g.putImageData(img, 0, 0);
    this.zoneCache = c;
    this.zoneCacheKey = key;
    return c;
  }

  draw(): void {
    const c = this.ctx;
    const dpr = this.canvas.width / Math.max(1, this.canvas.getBoundingClientRect().width);
    const w = this.canvas.width / dpr;
    const h = this.canvas.height / dpr;
    if (!(w > 0 && h > 0)) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const t = this.transform(w, h);
    const P = (x: number, z: number) => ({ x: t.ox + x * t.s, y: t.oy + (z - Z_MIN) * t.s });

    // Grass and zones.
    c.fillStyle = '#3f6a3b';
    const tl = P(-X_HALF, Z_MIN);
    c.fillRect(tl.x, tl.y, 2 * X_HALF * t.s, (Z_MAX - Z_MIN) * t.s);
    c.drawImage(this.zones(w, h), 0, 0, w, h);

    // Lines.
    c.strokeStyle = 'rgba(255,255,255,0.85)';
    c.lineWidth = 1.5;
    const line = (pts: [number, number][]) => {
      c.beginPath();
      pts.forEach(([x, z], i) => {
        const p = P(x, z);
        if (i === 0) c.moveTo(p.x, p.y);
        else c.lineTo(p.x, p.y);
      });
      c.stroke();
    };
    const hw = PITCH.width / 2;
    line([[-hw, Z_MAX], [-hw, 0], [hw, 0], [hw, Z_MAX]]);
    const pw = PENALTY_AREA.width / 2;
    line([[-pw, 0], [-pw, PENALTY_AREA.depth], [pw, PENALTY_AREA.depth], [pw, 0]]);
    const gw = GOAL_AREA.width / 2;
    line([[-gw, 0], [-gw, GOAL_AREA.depth], [gw, GOAL_AREA.depth], [gw, 0]]);
    const half = Math.acos((PENALTY_AREA.depth - PENALTY_SPOT) / PENALTY_ARC_RADIUS);
    const sp = P(0, PENALTY_SPOT);
    c.beginPath();
    c.arc(sp.x, sp.y, PENALTY_ARC_RADIUS * t.s, Math.PI / 2 - half, Math.PI / 2 + half);
    c.stroke();
    // Goal.
    c.fillStyle = '#ffffff';
    const g0 = P(-GOAL.width / 2, -1.8);
    c.globalAlpha = 0.5;
    c.fillRect(g0.x, g0.y, GOAL.width * t.s, 1.8 * t.s);
    c.globalAlpha = 1;
    c.lineWidth = 3;
    line([[-GOAL.width / 2, 0], [GOAL.width / 2, 0]]);

    // Distance rings at 18, 25, 30 and 40 m.
    c.lineWidth = 1;
    c.setLineDash([4, 4]);
    c.strokeStyle = 'rgba(255,255,255,0.45)';
    c.fillStyle = 'rgba(255,255,255,0.8)';
    c.font = '11px system-ui, sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    const o = P(0, 0);
    for (const r of [18, 25, 30, 40]) {
      c.beginPath();
      c.arc(o.x, o.y, r * t.s, 0.05, Math.PI - 0.05);
      c.stroke();
      const lp = P(0, r);
      c.fillText(`${r} m`, lp.x + 3, lp.y - 6);
    }
    c.setLineDash([]);

    // Ball, the line to goal, and the wall if it is on.
    const ball = this.candidate;
    const b = P(ball.x, ball.z);
    c.strokeStyle = 'rgba(255,255,255,0.6)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(b.x, b.y);
    c.lineTo(o.x, o.y);
    c.stroke();
    if (this.h.getSetup().wall) {
      c.fillStyle = '#1b1f2a';
      for (const p of wallLayout(ball)) {
        const q = P(p.x, p.z);
        c.beginPath();
        c.arc(q.x, q.y, Math.max(2.5, 0.3 * t.s), 0, Math.PI * 2);
        c.fill();
      }
    }
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#111';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(b.x, b.y, 6, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    this.readout.textContent = spotLabel(ball);
  }
}
