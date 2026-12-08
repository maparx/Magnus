# Magnus

A realistic free-kick game for the browser, named after the Magnus effect that makes a spinning ball curl. TypeScript, Three.js and a custom physics core; installable as a PWA, landscape, built for mid-range Android phones.

The design spec lives in the project files. This repository is built milestone by milestone.

## Review pass: seeing the shot and reading the controls (this build)

A review of the whole game after milestone 5. Nothing here changes the aero tables or the keeper, and the only swipe setting changed is the knuckleball zone; the simulated goal rates per difficulty are the same kick for kick (`docs/validation.md`).

- **Camera** (`src/render/camera.ts`): the aiming view is narrower (36° instead of 50°) and tilted down so the ball stays at the bottom, which makes the goal about half as large again (22% of the screen's width from 20 m, was 15%). At the kick the camera cranes back and up and stays there through the flight, so the goal and wall show above the kicker's head instead of behind their body.
- **Kicker** (`src/render/kicker.ts`): after the follow-through the kicker steps off to the striking foot's side, away from the ball's line, instead of across the view.
- **Off the post, off the bar** (`src/physics/flight.ts`): a ball that comes back off the frame and clear of the goal mouth is decided there (a new end reason, `woodwork`), like a ball sent back by the wall or keeper. It used to roll to rest first, 7–8 s later, and read "Stopped". The result reads "Off the post" or "Off the bar" ("Saved, tipped onto the post" after a keeper touch), and the crowd groans. In-off goals are unchanged.
- **Swipe power** (`src/shot/swipe.ts`): power comes from the flick itself, the last quarter of a second at most and never the time the finger rested on the ball before moving. Resting a finger for 0.3 s to pick the spot used to turn a full-power flick into the weakest kick; a swipe made in one motion measures the same as before.
- **Reading the controls** (`src/shot/readout.ts`, `src/ui/inset.ts`, `src/ui/hud.ts`): the ball inset labels its edges (topspin dips, backspin lifts, curls left, curls right) and shows the bend direction as arrows. While a finger is on the ball a line names the spin that touch gives, and updates as the swipe bends. After the kick the swipe stays on the inset, with its reading (speed, launch angle, direction, spin), until the next kick, so a result can be traced back to the swipe that made it.
- **Knuckleball zone** (`src/shot/mapping.ts`): the no-spin zone at the centre of the ball is a circle of 20% of the ball's radius (it was 5%, about half a millimetre on a phone), drawn on the ball inset, and a swipe that bends less than 4% of its length counts as straight. Both blend back to the plain mapping just outside the zone, so spin has no jump at the edge and every start point beyond 30% of the radius, and every bend beyond 8%, gives exactly the spin it gave before. Both values can be tuned in the debug overlay.
- **Smaller things**: sound pauses when the game is in the background; larger buttons on touch screens; no long-press menu over the game; the stats card no longer wraps its values on small phones and stays clear of the tutorial card.

Still open: the frame rate on a real phone (this environment draws with a software renderer).

## Milestone 5: art, audio and polish

- **Two settings** (`src/render/environment.ts`): Free practice, the tutorial and the menu are on a daytime training ground (fenced pitch, trees, clubhouse, cones, hills, sunlight). Vs goalkeeper is a night stadium under floodlights: four two-tier stands with roofs and a low-detail crowd painted on the tiers (it jumps when you score), scrolling LED boards and four floodlight towers. Everything is built from code (canvas textures, instancing, merged meshes), so there are no asset files; a frame is about 30 draw calls and 60–80k triangles.
- **People** (`src/render/figure.ts`, `poses.ts`, `kicker.ts`, `clips.ts`): stylized figures in kit (shirt, shorts, socks, boots, gloves for the keeper), all drawn as a few instanced meshes. The wall and keeper are fitted to their physics rigs every frame, with elbows, knees and feet added by IK, plus short clips where code alone looked stiff: the wall's gather, tuck and landing; the keeper's split step and the trailing leg folding in a dive. Visuals only: the capsules the ball hits and their timing are unchanged, so the milestone 3 goal rates still hold.
- **Kicker run-up**: when the swipe ends the shot is decided, and the kicker runs in (1 s, four steps, plant foot beside the ball, backswing, strike, follow-through), then steps aside so the trajectory stays in view. A ball curled to the right is struck left-footed, from the other side. The physics starts at the strike (`Game.runUp`, `'strike'` event); headless code keeps the run-up at 0. The camera eases back for the run-up and follows the ball part of the way in flight.
- **Sounds** (`src/audio/sound.ts`): strike, grass bounces, posts and bar, net, wall and keeper touches everywhere; in Vs goalkeeper also the crowd, a whistle before each kick, a roar for goals and an "ooh" for saves and near misses. All synthesized with Web Audio (no audio files), loudness by impact speed, started on the first tap and only when Sound is on in Settings (turning it off suspends audio at once).
- **Replays** (`src/game/replay.ts`, `src/render/replayPlayer.ts`): every goal replays automatically in slow motion, first from the side (0.6×), then from behind the goal through the net (0.4×), about six seconds; a tap anywhere skips. The game records the states (ball spin, wall and keeper rigs, the net) as it simulates, and the replay reads them back, nothing is simulated again. The sounds play again with it.
- **Graphics quality** (`src/render/quality.ts`): Low (1× resolution, no real-time shadows), Medium (up to 1.5×, shadows) and High (up to 2×, sharper shadows, floodlight glow). Auto starts at Medium on a phone, steps down within a couple of seconds if frames run slower than about 54 fps, and steps up after a long run of fast frames; a level that failed is not retried. On a 60 Hz screen the frame rate cannot show spare headroom, so Auto stays on Medium there unless it has to drop. Settings shows the level Auto chose; the debug overlay shows the level, fps, draw calls and triangles.
- **Install, offline and landscape** (`public/sw.js`, `public/manifest.webmanifest`, `src/ui/pwa.ts`): the build writes every file of the game into the service worker, which caches the whole game on the first visit, so it starts and plays with no connection. PNG icons (192, 512, maskable) make it installable in Chrome; on Android the home menu shows "Install app" when Chrome offers it. The installed app opens full screen and locked to landscape. In a browser tab, "Play full screen" enters full screen and locks landscape where the browser allows; otherwise the rotate screen covers portrait.

### Exit check on the phone (60 fps, installs and runs offline)

1. Open the Pages link in Chrome, play one kick, then go back to the menu: "Install app" appears (or use Chrome's menu, "Install app"). Install it.
2. Turn on airplane mode and open Magnus from the home screen: it should start and play.
3. Open the DBG panel during a Vs goalkeeper kick and a replay: the Frame row should read about 16.7 ms (60 fps), and Graphics shows the level Auto settled on.

Checked here in headless Chromium: installability (no errors from Chrome's own check), offline restart after the first visit, and the CPU cost of a frame with the CPU slowed 4× (about 3–4 ms for physics, poses and draw submission, in both settings and during replays). The GPU side needs a real phone; this environment draws with a software renderer.

## Milestone 4: modes and UI

- **Home menu** (`src/ui/app.ts`): Free practice, Vs goalkeeper, Tutorial and Settings; the ball picker and best scores sit beside them.
- **Free practice**: training with no score. "Move ball" opens a top-down map (`src/ui/practiceMap.ts`): tap or drag to place the ball anywhere 18–40 m from goal, wide spots included; a tap inside the penalty area or out of range snaps to the nearest allowed spot. The map tints the four zones, shows the wall and has the wall and keeper switches and the keeper difficulty. "Retry same spot" repeats the last position.
- **Vs goalkeeper** (`src/game/session.ts`): pick Easy, Normal or Hard, then 10 kicks against the wall and keeper from that difficulty's fixed spot sequence (`VS_SEQUENCES` in `src/game/spots.ts`), farther and wider as the session goes on. Progress dots and the running score sit in the top bar, "Next kick" moves on, and the summary shows the score and the best. Normal is the sequence the keeper was tuned on; Easy starts closer, Hard farther and wider. Simulated goal rates on each difficulty's own sequence: 73%, 45%, 24% (`docs/validation.md`).
- **Tutorial** (`src/game/tutorial.ts`): runs on first launch, and from the menu or Settings later. Four kicks with no wall or keeper: power, curl, dip and knuckleball. Each shows its swipe on the ball inset (a dashed path with a moving finger), then checks each attempt and says what to change, until the kick scores with that technique. It can be skipped.
- **Three balls** (`src/data/balls/`): Modern 6-panel, Classic 32 and Smooth, each with its own coefficient tables (`npm run tables`). Drag comes from published wind-tunnel fits (Brazuca, Tango 12 and Jabulani); Smooth has its drag crisis at a higher speed and knuckles the most, Classic 32 the least. Top speeds 138, 140 and 143 km/h.
- **Settings and saving** (`src/game/settings.ts`): sound on or off, graphics Auto, Low, Medium or High, replay the tutorial, reset best scores. Saved on the phone, as the spec lists: best score per difficulty, keeper difficulty, wall and keeper switches, last ball, sound, graphics and whether the tutorial is done. Settings saved by milestone 3 carry over.

## Milestone 3: wall and goalkeeper

- **Wall** (`src/actors/wall.ts`): every player 9.15 m from the ball, shoulder to shoulder, with the end player just outside the line from the ball to the near post and the rest toward the middle. Players by zone follow the spec (central 4–5, angled 2–3, long range 3–4, wide 1–2). They jump at the strike, each with a small random delay and height from the shot's seed, so a low shot can go under a jumping wall. Each player is a body capsule and a head sphere; the ball deflects off them with the shared contact model.
- **Goalkeeper** (`src/actors/keeper.ts`): fully procedural, a capsule body (legs, torso, arms, gloves, head) posed every physics step from where the keeper wants the hands. Starts on the open side, the part of the goal the wall does not hide, and shuffles toward it at the strike. Reads the ball after a reaction time with a simplified flight model (gravity, drag and a share of the true spin, by difficulty; never the knuckle noise) and re-predicts every 100 ms, so a late curl or dip can wrong-foot it. Reacts later while the wall hides the ball. Sometimes guesses early, and leans that way while you aim: that lean is the tell. Steps, crouches, jumps or dives toward the predicted point within a reach limit; catches a ball that reaches both hands near the body below a catch speed, and otherwise parries it with physics (`src/physics/rig.ts`: moving capsules, swept contacts, the same impulse model as posts and grass).
- **Difficulty** (Easy, Normal, Hard): reaction time, hand speed and acceleration, reach, positioning error, spin read, early-guess chance (25%, 10%, 3%) and catch speed. Tuned with a simulated shooter (`npm run playtest`) to goal rates of about 70%, 45% and 25% over a provisional 10-spot Vs goalkeeper sequence; see `docs/validation.md`.
- **In the game**: Free practice sets the difficulty and turns the wall and keeper on or off (remembered on the phone). Results read "Saved, caught", "Saved, tipped wide", "Blocked, by the wall" and so on. A shot that the wall or keeper sends back away from goal ends there.
- **Debug overlay**: live keeper reading (when it saw the ball, when it started reading, its prediction), tuning of each difficulty's values on the phone, and a tally of your own goal rates per difficulty for the playtest exit check. Test shots and reference kicks fire with no wall or keeper.

## Milestone 2: collisions

- **Posts and crossbar** (`src/physics/frame.ts`): round 0.12 m posts and bar as capsules, hit with a swept test so a full-power shot cannot skip through them in one 1/240 s step. The same impulse model as the grass (`src/physics/contact.ts`), with restitution falling with impact speed, so spin changes the rebound and the rebound changes the spin: in-off-the-post goals and bounces off the bar happen on their own.
- **Net** (`src/physics/net.ts`): a spring-damper mesh (back, roof and sides, about 800 nodes) held on the frame, pegged at the ground and slightly slack, so it hangs and bags. Strands only pull, give back little of the energy a ball puts in, and the ball meets the net through inelastic contacts with friction, so a shot drops into the goal. Ball and net are stepped together in 4 substeps while the ball is near the net; away from it the ball keeps its RK4 step and still panels sleep. The view draws the net from the mesh, so it moves.
- **Goal rule**: a goal when the whole ball is over the goal line (as wide as the posts) after entering between the posts and under the bar. The result and stats appear at that moment, and the ball runs on into the net for a few seconds. The stats card notes "in off the post", "off the bar" and so on.
- **Grass tuning** (`src/physics/ground.ts`): restitution, friction, a turf-drag term and rolling resistance tuned to the FIFA turf tests (2 m drop, angle ball rebound, 1 m ramp roll); all within 1% of the middle of the FIFA Quality Pro ranges. See `docs/validation.md`.
- **Debug overlay**: shots that hit the post, bar, roof, side netting and back of the net; fixed goal cameras (front, side, behind) to watch them in slow motion; the contact log; and live tuning of the grass, post and net coefficients.

## Milestone 1: ball flight and swipe

- **Physics core** (`src/physics/`): gravity, drag, Magnus lift (perpendicular spin only, with the zero-spin guard), knuckle force and spin-decay torque, integrated with RK4 at a fixed 240 Hz, independent of rendering. Every random draw comes from one seeded generator, so any shot can be re-run from its seed.
- **Aero tables** (`src/data/balls/modern6.json`): C_D, C_L and C_M over (Re, S) for the Modern 6-panel ball, read with bilinear interpolation and clamped at the edges, plus knuckle amplitude and frequency. Each cell records whether it is backed by measurements or modelled, and the file lists the published points it is fitted to with their sources. Generated by `npm run tables` (`scripts/build-aero-tables.ts`); CFD tables can later replace the JSON with no code change.
- **Swipe controls** (`src/shot/`, `src/ui/`): kicks start on the zoomed ball inset (lower right); dragging anywhere else looks around. Start point sets side, back and top spin; swipe angle sets aim; vertical length sets launch angle (0–35°); swipe speed sets power; a swipe drawn like the ball's path adds curl in the direction it bends (a "How to kick" card explains all of it). Spin costs speed, and shot error grows with power. Scale factors are starting values in `DEFAULT_MAPPING`; the debug overlay can tune them live on a phone.
- **Grey-box scene** (`src/render/`): pitch, goal and net drawing, ball, trajectory trace and the after-shot stats (speed, spin, curve, flight time, max height). The ball bounces and rolls on the grass (restitution, friction and spin, `src/physics/ground.ts`).
- **Debug overlay** (`src/debug/`, the DBG button): live speed, spin, Re, S, coefficients, forces and clamped steps; frame and physics times; re-run a seed; fire typed launch values; fire the reference kicks; pin a trajectory for comparison. Compiled out of release builds (`npm run build:release`).
- **Validation** (`docs/validation.md`, `npm run reference`): table values against the published wind-tunnel points, and the Roberto Carlos 1997, Beckham 2001 and Ronaldo 2018 reference kicks.

## Develop

```sh
npm install
npm run dev          # local server; open on a phone on the same network with --host
npm test             # unit tests: the 5% wind-tunnel fit check, collisions, modes, milestone 5's run-up, replays, poses and quality, and the review pass
npm run reference    # validation report
npm run playtest     # simulated goal rates per keeper difficulty (about 2 minutes)
npm run build        # internal build with the debug overlay, in dist/
npm run build:release
```

## Deploy

`.github/workflows/deploy.yml` publishes the internal build to GitHub Pages on every push to `main`. It needs Pages enabled with source "GitHub Actions" (Settings → Pages). GitHub Pages on a private repository needs a paid GitHub plan; otherwise point any static host (Netlify, Cloudflare Pages) at `npm run build` and `dist/`.
