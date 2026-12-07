import './style.css';
import { Sound, contactSound, play } from './audio/sound';
import { DEFAULT_BALL } from './data/balls';
import { Game } from './game/game';
import type { Flight } from './physics/flight';
import { KICKER_RUNUP } from './render/kicker';
import { View } from './render/view';
import { swipeToShot } from './shot/mapping';
import { intentReadout, touchReadout } from './shot/readout';
import { analyzeSwipe } from './shot/swipe';
import { App } from './ui/app';
import { Hud } from './ui/hud';
import { BallInset } from './ui/inset';
import { attachInput } from './ui/input';
import { Pwa } from './ui/pwa';

const app = document.getElementById('app')!;
const game = new Game(DEFAULT_BALL);
// The kicker runs in after the swipe; the physics starts at the strike.
game.runUp = KICKER_RUNUP;
game.recordReplays = true;
const view = new View(app, game);
const inset = new BallInset(app);
const hud = new Hud(app, game);
const sound = new Sound(false);
const pwa = new Pwa();
const flow = new App(app, game, view, inset, hud, sound, pwa);

// Browsers start audio only from a user gesture: every tap makes sure it runs.
app.addEventListener('pointerdown', () => sound.unlock(), { capture: true });
// No sound from a game in the background (another app, a locked phone).
document.addEventListener('visibilitychange', () => sound.setPaused(document.hidden));

game.on('reset', () => {
  inset.clearSwipe();
  inset.setEnabled(true);
});
// The swipe stays drawn on the ball until the next kick, to read against the result.
game.on('kick', () => inset.setEnabled(false));

// Sounds: the strike, then every contact as the flight reaches it.
let played = 0;
game.on('kick', () => (played = 0));
game.on('strike', () => {
  const v = game.shot?.launch.velocity;
  sound.strike(v ? Math.hypot(v.x, v.y, v.z) : 20);
});
function playContacts(f: Flight, from: number, until: number, onlyAfter = -Infinity): number {
  let i = from;
  for (; i < f.contacts.length; i++) {
    const c = f.contacts[i]!;
    if (c.t > until) break;
    if (c.t <= onlyAfter) continue;
    const name = contactSound(c.kind, c.part);
    if (name) play(sound, name, c.speed);
  }
  return i;
}
// Replays play their contacts again as the replay passes them.
let replayT = -Infinity;
let replayFlight: Flight | null = null;

attachInput(app, inset, {
  canKick: () => flow.canKick(),
  onKickStart: () => {
    view.rig.setView('ball');
    view.rig.snapBack();
  },
  onLook: (dx, dy) => view.rig.look(dx, dy),
  onKickMove: (points) => hud.setReadout(touchReadout(points)),
  onKickCancel: () => hud.setReadout([]),
  onKickEnd: (points) => {
    const swipe = analyzeSwipe(points);
    if (!swipe) {
      inset.clearSwipe();
      hud.setReadout([]);
      return;
    }
    const intent = swipeToShot(swipe, game.spot, game.ball);
    game.lastSwipe = { features: swipe, intent };
    game.kick(intent.params, { power: intent.power });
    hud.setReadout(intentReadout(intent));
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
  if (f && game.phase !== 'aiming' && game.phase !== 'runup') played = playContacts(f, played, f.t);
  flow.tick();
  view.render(alpha, dt);
  const rp = view.replayFrame;
  if (rp) {
    const rf = rp.flight;
    if (rf !== replayFlight || rp.t < replayT) {
      replayFlight = rf;
      replayT = rp.t - 1e-6;
    }
    if (replayT < 0 && rp.t >= 0) sound.strike(Math.hypot(rf.launch.velocity.x, rf.launch.velocity.y, rf.launch.velocity.z));
    playContacts(rf, 0, rp.t, replayT);
    replayT = rp.t;
  } else replayFlight = null;
  view.sampleFrame(dt);
  frameStats.frameMs += (dt * 1000 - frameStats.frameMs) * 0.1;
  requestAnimationFrame(frame);
}
game.on('kick', () => (lastPhysicsMs = 0));
requestAnimationFrame(frame);

if (__DEBUG__) {
  void import('./debug/overlay').then((m) => m.mountDebugOverlay(app, game, view, frameStats));
  // Handles for automated checks of internal builds (screenshots, offline test).
  (globalThis as { __magnus?: unknown }).__magnus = { game, view, flow, sound };
}

if (import.meta.env.PROD) pwa.register();
