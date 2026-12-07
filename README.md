# Magnus

A realistic free-kick game for the browser, named after the Magnus effect that makes a spinning ball curl. TypeScript, Three.js and a custom physics core; installable as a PWA, landscape, built for mid-range Android phones.

The design spec lives in the project files. This repository is built milestone by milestone.

## Milestone 4: modes and UI (this build)

- **Home menu** (`src/ui/app.ts`): Free practice, Vs goalkeeper, Tutorial and Settings; the ball picker and best scores sit beside them.
- **Free practice**: training with no score. "Move ball" opens a top-down map (`src/ui/practiceMap.ts`): tap or drag to place the ball anywhere 18–40 m from goal, wide spots included; a tap inside the penalty area or out of range snaps to the nearest allowed spot. The map tints the four zones, shows the wall and has the wall and keeper switches and the keeper difficulty. "Retry same spot" repeats the last position.
- **Vs goalkeeper** (`src/game/session.ts`): pick Easy, Normal or Hard, then 10 kicks against the wall and keeper from that difficulty's fixed spot sequence (`VS_SEQUENCES` in `src/game/spots.ts`), farther and wider as the session goes on. Progress dots and the running score sit in the top bar, "Next kick" moves on, and the summary shows the score and the best. Normal is the sequence the keeper was tuned on; Easy starts closer, Hard farther and wider. Simulated goal rates on each difficulty's own sequence: 73%, 45%, 24% (`docs/validation.md`).
- **Tutorial** (`src/game/tutorial.ts`): runs on first launch, and from the menu or Settings later. Four kicks with no wall or keeper: power, curl, dip and knuckleball. Each shows its swipe on the ball inset (a dashed path with a moving finger), then checks each attempt and says what to change, until the kick scores with that technique. It can be skipped.
- **Three balls** (`src/data/balls/`): Modern 6-panel, Classic 32 and Smooth, each with its own coefficient tables (`npm run tables`). Drag comes from published wind-tunnel fits (Brazuca, Tango 12 and Jabulani); Smooth has its drag crisis at a higher speed and knuckles the most, Classic 32 the least. Top speeds 138, 140 and 143 km/h.
- **Settings and saving** (`src/game/settings.ts`): sound on or off, graphics Auto, Low, Medium or High (render resolution for now), replay the tutorial, reset best scores. Saved on the phone, as the spec lists: best score per difficulty, keeper difficulty, wall and keeper switches, last ball, sound, graphics and whether the tutorial is done. Settings saved by milestone 3 carry over. There are no sounds yet; they come with milestone 5.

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
npm test             # unit tests, including the 5% wind-tunnel fit check and the collision checks
npm run reference    # validation report
npm run playtest     # simulated goal rates per keeper difficulty (about 2 minutes)
npm run build        # internal build with the debug overlay, in dist/
npm run build:release
```

## Deploy

`.github/workflows/deploy.yml` publishes the internal build to GitHub Pages on every push to `main`. It needs Pages enabled with source "GitHub Actions" (Settings → Pages). GitHub Pages on a private repository needs a paid GitHub plan; otherwise point any static host (Netlify, Cloudflare Pages) at `npm run build` and `dist/`.
