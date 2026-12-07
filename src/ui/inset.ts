/**
 * The zoomed ball inset in the lower-right corner. Kick swipes start on it and
 * are measured in its space: relative to the inset ball's centre, in units of
 * its radius, y up. A full-screen layer draws the swipe trail.
 */
import type { SwipePoint } from '../shot/swipe';

export class BallInset {
  readonly el: HTMLCanvasElement;
  private trail: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private trailCtx: CanvasRenderingContext2D;
  private contact: { x: number; y: number } | null = null;
  private enabled = true;
  private dpr = 1;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('canvas');
    this.el.className = 'ball-inset';
    this.el.setAttribute('aria-label', 'Ball: swipe up from here to kick');
    this.trail = document.createElement('canvas');
    this.trail.className = 'swipe-trail';
    parent.append(this.trail, this.el);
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

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.el.classList.toggle('disabled', !on);
    if (!on) this.contact = null;
    this.draw();
  }

  /** Shows where the swipe started on the ball, and its trail. */
  showSwipe(points: readonly SwipePoint[]): void {
    this.contact = points.length ? { x: Math.max(-1, Math.min(1, points[0]!.x)), y: Math.max(-1, Math.min(1, points[0]!.y)) } : null;
    this.draw();
    const g = this.ballGeometry();
    const c = this.trailCtx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (points.length < 2) return;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(255,255,255,0.85)';
    c.lineWidth = 5;
    c.beginPath();
    points.forEach((p, i) => {
      const x = g.cx + p.x * g.r;
      const y = g.cy - p.y * g.r;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    c.stroke();
  }

  clearSwipe(): void {
    this.trailCtx.clearRect(0, 0, this.trail.width, this.trail.height);
    this.contact = null;
    this.draw();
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

    // Panel seams.
    c.save();
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.clip();
    c.strokeStyle = 'rgba(40,46,56,0.55)';
    c.lineWidth = Math.max(1, r * 0.025);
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

    // Edge hints: what starting on each side of the ball does.
    if (this.enabled) {
      const margin = (Math.min(w, h) - 2 * r) / 2;
      const size = Math.max(9 * this.dpr, Math.min(12 * this.dpr, margin * 0.55));
      c.font = `600 ${size}px system-ui, sans-serif`;
      c.fillStyle = 'rgba(255,255,255,0.75)';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('dip', cx, cy - r - margin / 2);
      c.fillText('lift', cx, cy + r + margin / 2);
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
