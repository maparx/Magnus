/**
 * Touch and mouse input. A drag that starts on the ball inset is a kick
 * swipe; any other drag looks around. The shot is fully decided when the
 * swipe ends.
 */
import type { SwipePoint } from '../shot/swipe';
import type { BallInset } from './inset';

export interface InputHandlers {
  canKick(): boolean;
  /** Finger touched the inset: snap the camera back behind the ball. */
  onKickStart(): void;
  /** The swipe so far, on touch-down and on every move. */
  onKickMove?(points: readonly SwipePoint[]): void;
  /** The touch ended without a kick (cancelled by the system). */
  onKickCancel?(): void;
  onKickEnd(points: SwipePoint[]): void;
  onLook(dx: number, dy: number): void;
}

export function attachInput(surface: HTMLElement, inset: BallInset, h: InputHandlers): void {
  let pointerId: number | null = null;
  let mode: 'kick' | 'look' | null = null;
  let points: SwipePoint[] = [];
  let last = { x: 0, y: 0 };

  const push = (e: PointerEvent) => {
    // Coalesced events give the full-rate path on phones that batch pointer moves.
    const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const ev of evs.length ? evs : [e]) points.push(inset.toBallSpace(ev.clientX, ev.clientY, ev.timeStamp / 1000));
  };

  surface.addEventListener('pointerdown', (e) => {
    if (pointerId !== null) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, input, select, label, .panel')) return;
    pointerId = e.pointerId;
    surface.setPointerCapture(e.pointerId);
    last = { x: e.clientX, y: e.clientY };
    if (inset.contains(e.clientX, e.clientY) && h.canKick()) {
      mode = 'kick';
      points = [];
      push(e);
      h.onKickStart();
      inset.showSwipe(points);
      h.onKickMove?.(points);
    } else {
      mode = 'look';
    }
    e.preventDefault();
  });

  surface.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointerId) return;
    if (mode === 'kick') {
      push(e);
      inset.showSwipe(points);
      h.onKickMove?.(points);
    } else if (mode === 'look') {
      h.onLook(e.clientX - last.x, e.clientY - last.y);
    }
    last = { x: e.clientX, y: e.clientY };
  });

  const end = (e: PointerEvent, cancelled: boolean) => {
    if (e.pointerId !== pointerId) return;
    if (mode === 'kick') {
      if (!cancelled) push(e);
      const pts = points;
      points = [];
      if (cancelled) {
        inset.clearSwipe();
        h.onKickCancel?.();
      } else h.onKickEnd(pts);
    }
    pointerId = null;
    mode = null;
  };
  surface.addEventListener('pointerup', (e) => end(e, false));
  surface.addEventListener('pointercancel', (e) => end(e, true));
  // A finger resting on the ball to choose the contact point must not open a long-press menu.
  surface.addEventListener('contextmenu', (e) => e.preventDefault());
}
