# Milestone 1 validation report

Generated with `npm run reference -- --md`. Re-run it after any table or physics change.

**How to read it.** The *fit* rows are the published wind-tunnel points the Modern 6-panel table is fitted to; the milestone 1 exit requires each within 5% (enforced in `tests/aero.test.ts`). *Check* rows are independent published values shown for comparison only. The reference kicks are fired from their published launch values with no shot error and no knuckle noise; values the sources do not give (spot lateral position, entry point, and usually the launch angles) are assumptions listed in `src/reference/kicks.ts`, and the launch angles are solved so the ball enters at the assumed point.

**Status.** All fit points are within 1.5%. The reference kicks miss the 5% and 10% thresholds: Carlos and Ronaldo take too long to reach the goal, and Beckham arrives too fast and curls too much. Carlos (1997) and Beckham (2001) start at nearly the same speed and spin but imply drag coefficients about 2× apart, so no single table can match both. Ronaldo's published 26.8 m/s equals 22 m ÷ 0.82 s exactly, which looks like an average speed: with any realistic drag a 26.8 m/s launch cannot arrive in 0.82 s.

**Decision (Dec 6, 2026).** The tables stay fitted to wind-tunnel data, which is the controlled measurement; the reference-kick values come from TV footage with simple models. For milestone 1 the reference kicks are a tracked comparison rather than a pass/fail gate: the gaps above are recorded here and re-checked whenever the tables change (for example after the CFD swap in milestone 6). Better launch data for any kick can replace its values in `src/reference/kicks.ts`.

## Modern 6-panel: table vs published points

| Role | Coeff | Re | S | Published | Table | Error | Within 5% | Source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fit | cd | 1.05e+5 | 0.00 | 0.473 | 0.473 | -0.1% | yes | gah2014 |
| fit | cd | 1.36e+5 | 0.00 | 0.468 | 0.466 | -0.5% | yes | gah2014 |
| fit | cd | 1.66e+5 | 0.00 | 0.434 | 0.433 | -0.3% | yes | gah2014 |
| fit | cd | 1.81e+5 | 0.00 | 0.386 | 0.385 | -0.1% | yes | gah2014 |
| fit | cd | 1.96e+5 | 0.00 | 0.313 | 0.313 | +0.0% | yes | gah2014 |
| fit | cd | 2.11e+5 | 0.00 | 0.243 | 0.244 | +0.2% | yes | gah2014 |
| fit | cd | 2.26e+5 | 0.00 | 0.201 | 0.203 | +1.4% | yes | gah2014 |
| fit | cd | 2.41e+5 | 0.00 | 0.182 | 0.183 | +0.8% | yes | gah2014 |
| fit | cd | 2.71e+5 | 0.00 | 0.175 | 0.175 | +0.3% | yes | gah2014 |
| fit | cd | 3.01e+5 | 0.00 | 0.178 | 0.178 | +0.0% | yes | gah2014 |
| fit | cd | 3.76e+5 | 0.00 | 0.189 | 0.189 | +0.0% | yes | gah2014 |
| fit | cd | 4.52e+5 | 0.00 | 0.200 | 0.200 | +0.0% | yes | gah2014 |
| fit | cd | 5.27e+5 | 0.00 | 0.211 | 0.211 | -0.0% | yes | gah2014 |
| fit | cl | 3.34e+5 | 0.06 | 0.150 | 0.150 | -0.1% | yes | asai2007 |
| fit | cl | 3.34e+5 | 0.19 | 0.290 | 0.290 | -0.1% | yes | asai2007 |
| check | cl | 3.34e+5 | 0.31 | 0.330 | 0.326 | -1.3% | yes | asai2007 |
| check | cl | 2.11e+5 | 0.50 | 0.350 | 0.334 | -4.6% | yes | goffCarre2012 |
| check | cl | 2.75e+5 | 0.25 | 0.300 | 0.313 | +4.3% | yes | goffCarre2009 |
| check | cl | 2.60e+5 | 0.49 | 0.290 | 0.338 | +16.5% | no | goffCarre2009 |
| check | cl | 2.72e+5 | 0.71 | 0.310 | 0.340 | +9.6% | no | goffCarre2009 |
| check | cd | 4.64e+5 | 0.00 | 0.201 | 0.202 | +0.5% | yes | shankara2018 |
| check | cd | 5.11e+5 | 0.00 | 0.196 | 0.209 | +6.6% | no | shankara2018 |
| check | cd | 2.35e+5 | 0.00 | 0.155 | 0.187 | +20.6% | no | hongAsai2014 |
| check | cd | 4.07e+5 | 0.18 | 0.250 | 0.283 | +13.2% | no | asai2007 |

## Modern 6-panel: reference kicks

| Kick | Values | Launch | Check | Published | Simulated | Error | Pass |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Roberto Carlos | Dupeux et al. 2011 | 38.0 m/s, 88.0 rad/s, el 16.0°, az 23.6° | Flight time to the goal line | 1.16 | 1.38 | +18.9% | FAIL |
| Roberto Carlos | Dupeux et al. 2011 | 38.0 m/s, 88.0 rad/s, el 16.0°, az 23.6° | Goes wide of the wall, then hooks back inside the post | yes | yes |  | PASS |
| | | | _other values_ | | t 1.38 s, v 19.49 m/s, side 10.97 m, max h 3.86 m, wall clearance 1.42 m, heading 11.02 m outside post | | |
| Roberto Carlos | Croxford et al. 2017 | 36.7 m/s, 57.8 rad/s, el 14.3°, az 21.8° | Flight time to the goal line | 1.16 | 1.34 | +15.8% | FAIL |
| Roberto Carlos | Croxford et al. 2017 | 36.7 m/s, 57.8 rad/s, el 14.3°, az 21.8° | Goes wide of the wall, then hooks back inside the post | yes | yes |  | PASS |
| | | | _other values_ | | t 1.34 s, v 20.79 m/s, side 9.89 m, max h 3.16 m, wall clearance 1.22 m, heading 9.79 m outside post | | |
| David Beckham | Goff & Carré 2009 | 36.0 m/s, 63.0 rad/s, el 12.8°, az 6.8° | Ball speed at the goal line | 19 | 22.45 | +18.2% | FAIL |
| David Beckham | Goff & Carré 2009 | 36.0 m/s, 63.0 rad/s, el 12.8°, az 6.8° | Sideways movement from the launch heading at the goal line | 3 | 6.06 | +102.0% | FAIL |
| David Beckham | Goff & Carré 2009 | 36.0 m/s, 63.0 rad/s, el 12.8°, az 6.8° | Rises above bar height, then dips under the bar | yes | yes |  | PASS |
| | | | _other values_ | | t 0.98 s, v 22.45 m/s, side 6.06 m, max h 2.57 m, wall clearance -2.24 m, heading -6.94 m outside post | | |
| Cristiano Ronaldo | Shankara 2018 | 26.8 m/s, 31.4 rad/s, el 16.4°, az 14.9° | Flight time to the goal | 0.82 | 1.01 | +23.1% | FAIL |
| | | | _other values_ | | t 1.01 s, v 19.14 m/s, side 3.47 m, max h 2.57 m, wall clearance -0.35 m, heading 2.13 m outside post | | |

## Modern 6-panel: knuckle check

Non-spinning 30 m/s kicks over 25 m (200 seeds): impact SD horizontal 0.27 m, vertical 0.28 m (Hong & Asai 2014 Brazuca kick robot: 0.20–0.22 m horizontal, 0.22–0.45 m vertical).
Largest sideways wobble over the first 15 m, median over seeds: 0.13 m (Cohen et al. 2012: about 0.2 m).

