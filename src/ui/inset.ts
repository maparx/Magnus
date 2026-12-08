/**
 * The zoomed ball inset in the lower-right corner. Kick swipes start on it and
 * are measured in its space: relative to the inset ball's centre, in units of
 * its radius, y up. A full-screen layer draws the swipe trail.
 *
 * The ball carries its own instructions: a curved arrow on each half shows
 * which way a ball struck there bends, the edges are labelled, and the circle
 * in the middle is the no-spin zone a knuckleball starts in. After a
 * kick the contact point and the swipe stay drawn, fainter, until the ball is
 * placed again, so the player can read the swipe against the result.
 */
import { MAPPING } from '../shot/mapping';
import type { SwipePoint } from '../shot/swipe';

export class BallInset {
  readonly el: HTMLCanvasElement;
  private trail: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private trailCtx: CanvasRenderingContext2D;
  private contact: { x: number; y: number } | null = null;
  private enabled = true;
  private dpr = 1;
  /** Tutorial guide swipe (ball space), drawn under the player's own trail. */
  private guide: { x: number; y: number }[] | null = null;
  private trailPoints: readonly SwipePoint[] = [];
  private guideRaf = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('canvas');
    this.el.className = 'ball-inset';
    this.el.setAttribute('aria-label', 'Ball: swipe up from here to kick');
    this.trail = document.createElement('canvas');
    this.trail.className = 'swipe-trail';
    // The trail sits above the inset, so a guide or trail that starts on the ball shows there too.
    parent.append(this.el, this.trail);
    this.ctx = this.el.getContext('2d')!;
    this.trailCtx = this.trail.getContext('2d')!;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.el.getBoundingClientRect();
    this.el.width = Math.round(r.width * this.dpr);
    this.el.height = Math.round(r.height * this.dpr);
    this.trail.width = Math.round(window.innerWidth * this.dpr);
    this.trail.height = Math.round(window.innerHeight * this.dpr);
    this.draw();
    this.drawTrail();
  }

  /** Ball centre and radius in client (CSS pixel) coordinates. */
  ballGeometry(): { cx: number; cy: number; r: number } {
    const rect = this.el.getBoundingClientRect();
    return { cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2, r: Math.min(rect.width, rect.height) * 0.4 };
  }

  contains(clientX: number, clientY: number): boolean {
    if (!this.enabled) return false;
    const r = this.el.getBoundingClientRect();
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
  }

  /** Client coordinates → inset ball space (ball radii, y up). */
  toBallSpace(clientX: number, clientY: number, t: number): SwipePoint {
    const g = this.ballGeometry();
    return { x: (clientX - g.cx) / g.r, y: -(clientY - g.cy) / g.r, t };
  }

  /** Hides the inset and trail (menus). */
  setVisible(on: boolean): void {
    this.el.classList.toggle('hidden', !on);
    this.trail.classList.toggle('hidden', !on);
    if (on) this.resize();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.el.classList.toggle('disabled', !on);
    this.draw();
    this.drawTrail();
  }

  /** Shows where the swipe started on the ball, and its trail. */
  showSwipe(points: readonly SwipePoint[]): void {
    this.contact = points.length ? { x: Math.max(-1, Math.min(1, points[0]!.x)), y: Math.max(-1, Math.min(1, points[0]!.y)) } : null;
    this.trailPoints = points;
    this.draw();
    this.drawTrail();
  }

  clearSwipe(): void {
    this.trailPoints = [];
    this.contact = null;
    this.draw();
    this.drawTrail();
  }

  /**
   * Shows a guide swipe (tutorial): a dashed path from its start point with a
   * dot running along it, or nothing with null.
   */
  setGuide(points: { x: number; y: number }[] | null): void {
    this.guide = points;
    cancelAnimationFrame(this.guideRaf);
    if (points) {
      const tick = () => {
        this.drawTrail();
        this.guideRaf = requestAnimationFrame(tick);
      };
      this.guideRaf = requestAnimationFrame(tick);
    } else this.drawTrail();
  }

  private drawTrail(): void {
    const g = this.ballGeometry();
    const c = this.trailCtx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, window.innerWidth, window.innerHeight);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const toScreen = (p: { x: number; y: number }) => ({ x: g.cx + p.x * g.r, y: g.cy - p.y * g.r });
    if (this.guide && this.guide.length > 1 && this.enabled) {
      const pts = this.guide.map(toScreen);
      c.strokeStyle = 'rgba(255,210,63,0.9)';
      c.lineWidth = 4;
      c.setLineDash([10, 8]);
      c.beginPath();
      pts.forEach((p, i) => (i === 0 ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y)));
      c.stroke();
      c.setLineDash([]);
      // Arrow head at the end.
      const a = pts[pts.length - 2]!;
      const b = pts[pts.length - 1]!;
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      c.fillStyle = 'rgba(255,210,63,0.95)';
      c.beginPath();
      c.moveTo(b.x + Math.cos(ang) * 10, b.y + Math.sin(ang) * 10);
      c.lineTo(b.x + Math.cos(ang + 2.5) * 12, b.y + Math.sin(ang + 2.5) * 12);
      c.lineTo(b.x + Math.cos(ang - 2.5) * 12, b.y + Math.sin(ang - 2.5) * 12);
      c.fill();
      // Start point, and a "finger" running along the path once a second and a half.
      const s0 = pts[0]!;
      c.strokeStyle = 'rgba(255,210,63,0.95)';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(s0.x, s0.y, 9, 0, Math.PI * 2);
      c.stroke();
      const phase = (performance.now() / 1500) % 1;
      if (phase < 0.6) {
        const u = (phase / 0.6) * (pts.length - 1);
        const i = Math.min(pts.length - 2, Math.floor(u));
        const f = u - i;
        const p = { x: pts[i]!.x + (pts[i + 1]!.x - pts[i]!.x) * f, y: pts[i]!.y + (pts[i + 1]!.y - pts[i]!.y) * f };
        c.fillStyle = 'rgba(255,255,255,0.9)';
        c.beginPath();
        c.arc(p.x, p.y, 11, 0, Math.PI * 2);
        c.fill();
      }
    }
    const points = this.trailPoints;
    if (points.length < 2) return;
    // Bright while the finger draws it, faint once the kick is away.
    c.strokeStyle = this.enabled ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.4)';
    c.lineWidth = 5;
    c.beginPath();
    points.forEach((p, i) => {
      const q = toScreen(p);
      if (i === 0) c.moveTo(q.x, q.y);
      else c.lineTo(q.x, q.y);
    });
    c.stroke();
  }

  draw(): void {
    const c = this.ctx;
    const w = this.el.width;
    const h = this.el.height;
    c.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(w, h) * 0.4;

    // Ball with soft shading.
    const grad = c.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, '#c9ccd2');
    c.fillStyle = grad;
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fill();

    // Panel seams, kept faint so the marks that matter stand out.
    c.save();
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.clip();
    c.strokeStyle = 'rgba(40,46,56,0.22)';
    c.lineWidth = Math.max(1, r * 0.02);
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.ellipse(cx, cy, r * (0.35 + i * 0.28), r * 1.05, (i * Math.PI) / 3, 0, Math.PI * 2);
      c.stroke();
    }
    c.restore();

    // Centre cross and rings at half and full offset, to help choose a contact point.
    c.strokeStyle = 'rgba(20,24,30,0.35)';
    c.lineWidth = Math.max(1, r * 0.012);
    c.beginPath();
    c.moveTo(cx - r, cy);
    c.lineTo(cx + r, cy);
    c.moveTo(cx, cy - r);
    c.lineTo(cx, cy + r);
    c.stroke();
    c.beginPath();
    c.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = 'rgba(20,24,30,0.8)';
    c.lineWidth = Math.max(1.5, r * 0.02);
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.stroke();

    // The no-spin zone: a touch that starts inside it is a knuckleball.
    c.fillStyle = 'rgba(214,69,47,0.16)';
    c.strokeStyle = 'rgba(214,69,47,0.85)';
    c.lineWidth = Math.max(1.5, r * 0.02);
    c.beginPath();
    c.arc(cx, cy, r * MAPPING.centreDeadZone, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    if (this.enabled) {
      // Which way a ball struck on each half bends: a path that goes up and
      // curves away from the side it was struck on.
      c.strokeStyle = 'rgba(214,69,47,0.85)';
      c.fillStyle = 'rgba(214,69,47,0.85)';
      c.lineWidth = Math.max(2, r * 0.045);
      c.lineCap = 'round';
      for (const side of [-1, 1]) {
        // From low on the outer part of the half, up, bending toward the middle.
        const x0 = cx + side * r * 0.74;
        const y0 = cy + r * 0.3;
        const x1 = cx + side * r * 0.46;
        const y1 = cy - r * 0.34;
        const qx = cx + side * r * 0.78;
        const qy = cy - r * 0.22;
        c.beginPath();
        c.moveTo(x0, y0);
        c.quadraticCurveTo(qx, qy, x1, y1);
        c.stroke();
        const ang = Math.atan2(y1 - qy, x1 - qx);
        const head = r * 0.13;
        c.beginPath();
        c.moveTo(x1 + Math.cos(ang) * head * 0.6, y1 + Math.sin(ang) * head * 0.6);
        c.lineTo(x1 + Math.cos(ang + 2.4) * head, y1 + Math.sin(ang + 2.4) * head);
        c.lineTo(x1 + Math.cos(ang - 2.4) * head, y1 + Math.sin(ang - 2.4) * head);
        c.fill();
      }

      // Edge labels: what starting on each side of the ball does.
      const margin = (Math.min(w, h) - 2 * r) / 2;
      const size = Math.max(10 * this.dpr, Math.min(13 * this.dpr, margin * 0.62));
      c.font = `600 ${size}px system-ui, sans-serif`;
      c.fillStyle = 'rgba(255,255,255,0.85)';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('topspin: dips', cx, cy - r - margin / 2);
      c.fillText('backspin: lifts', cx, cy + r + margin / 2);
      c.save();
      c.translate(cx - r - margin / 2, cy);
      c.rotate(-Math.PI / 2);
      c.fillText('curls right', 0, 0);
      c.restore();
      c.save();
      c.translate(cx + r + margin / 2, cy);
      c.rotate(Math.PI / 2);
      c.fillText('curls left', 0, 0);
      c.restore();
    }

    if (this.contact) {
      c.fillStyle = '#ff4d2e';
      c.beginPath();
      c.arc(cx + this.contact.x * r, cy - this.contact.y * r, Math.max(4, r * 0.07), 0, Math.PI * 2);
      c.fill();
    }
  }
}
