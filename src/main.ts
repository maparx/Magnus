import './style.css';
import { DEFAULT_BALL } from './data/balls';
import { Game } from './game/game';
import { View } from './render/view';
import { analyzeSwipe } from './shot/swipe';
import { swipeToShot } from './shot/mapping';
import { App } from './ui/app';
import { Hud } from './ui/hud';
import { BallInset } from './ui/inset';
import { attachInput } from './ui/input';

const app = document.getElementById('app')!;
const game = new Game(DEFAULT_BALL);
const view = new View(app, game);
const inset = new BallInset(app);
const hud = new Hud(app, game);
const flow = new App(app, game, view, inset, hud);

game.on('reset', () => {
  inset.clearSwipe();
  inset.setEnabled(true);
});
game.on('kick', () => inset.setEnabled(false));

attachInput(app, inset, {
  canKick: () => flow.canKick(),
  onKickStart: () => {
    view.rig.setView('ball');
    view.rig.snapBack();
  },
  onLook: (dx, dy) => view.rig.look(dx, dy),
  onKickEnd: (points) => {
    const swipe = analyzeSwipe(points);
    if (!swipe) {
      inset.clearSwipe();
      return;
    }
    const intent = swipeToShot(swipe, game.spot, game.ball);
    game.lastSwipe = { features: swipe, intent };
    game.kick(intent.params, { power: intent.power });
    window.setTimeout(() => inset.clearSwipe(), 350);
  },
});

/** Frame timing, read by the debug overlay. */
export const frameStats = { frameMs: 0, physicsMs: 0 };

let lastT = performance.now();
let lastPhysicsMs = 0;
function frame(now: number) {
  const dt = Math.max(0, (now - lastT) / 1000);
  lastT = now;
  const alpha = game.update(dt);
  const f = game.flight;
  const physicsTotal = f?.stepTimeMs ?? 0;
  frameStats.physicsMs = Math.max(0, physicsTotal - lastPhysicsMs);
  lastPhysicsMs = physicsTotal;
  view.render(alpha, dt);
  frameStats.frameMs += (dt * 1000 - frameStats.frameMs) * 0.1;
  requestAnimationFrame(frame);
}
game.on('kick', () => (lastPhysicsMs = 0));
requestAnimationFrame(frame);

if (__DEBUG__) {
  void import('./debug/overlay').then((m) => m.mountDebugOverlay(app, game, view, frameStats));
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}
