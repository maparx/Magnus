# Validation report (milestones 1 to 4)

Generated with `npm run reference -- --md`. Re-run it after any table or physics change.

**How to read it.** The *fit* rows are the published wind-tunnel points each ball's table is fitted to; the milestone 1 exit requires each within 5% (enforced in `tests/aero.test.ts`). *Check* rows are independent published values shown for comparison only. The reference kicks are fired from their published launch values with no shot error and no knuckle noise; values the sources do not give (spot lateral position, entry point, and usually the launch angles) are assumptions listed in `src/reference/kicks.ts`, and the launch angles are solved so the ball enters at the assumed point.

**Status.** All fit points are within 1.5%. The reference kicks miss the 5% and 10% thresholds: Carlos and Ronaldo take too long to reach the goal, and Beckham arrives too fast and curls too much. Carlos (1997) and Beckham (2001) start at nearly the same speed and spin but imply drag coefficients about 2× apart, so no single table can match both. Ronaldo's published 26.8 m/s equals 22 m ÷ 0.82 s exactly, which looks like an average speed: with any realistic drag a 26.8 m/s launch cannot arrive in 0.82 s.

**Three balls (milestone 4).** Classic 32 and Smooth join the Modern 6-panel, built by the same generator (`npm run tables`) and held to the same 5% check on their fit points. Their non-spinning drag comes from the Hossain et al. 2017 fits of wind-tunnel data: the 32-panel Tango 12 for Classic 32, the Jabulani for Smooth. Spin data exists for one ball type only, so all three share the lift, spin-drag and spin-decay models; on Smooth the low-spin lift loss moves up with its later drag crisis (modelled), and its two Re 3.3×10⁵ spin points become checks because that Re is still inside its crisis. Knuckle force is modelled per ball: Classic 32 0.8× the Modern ball, Smooth higher and flatter, after Hong & Asai 2014, who found the Jabulani's force fluctuations already the largest at 20 m/s. One spec claim is not backed by the data found: published 32-panel balls do not have their drag crisis at a clearly lower speed than modern ones (Tango 12's fit drops at about the same speed, only more gradually; Hong & Asai put a conventional 32-panel ball's critical Re at 2.5–2.8×10⁵, above the Brazuca's 2.2–2.5×10⁵). The tables follow the data.

**Decision (Dec 6, 2026).** The tables stay fitted to wind-tunnel data, which is the controlled measurement; the reference-kick values come from TV footage with simple models. For milestone 1 the reference kicks are a tracked comparison rather than a pass/fail gate: the gaps above are recorded here and re-checked whenever the tables change (for example after the CFD swap in milestone 6). Better launch data for any kick can replace its values in `src/reference/kicks.ts`.

**Collisions (milestone 2).** Grass is tuned against the FIFA turf tests, run in the simulation as their test methods describe: the 2 m vertical drop, the angle ball rebound (50 km/h at 30°, no spin) and the 1 m ramp ball roll. Their published FIFA Quality Pro ranges are the targets, aiming at the middle of each range; all three land within 1% of it (enforced within 10% and inside the range in `tests/collisions.test.ts`). Posts and bar use the same impulse model with a restitution that falls with impact speed: 0.85 at the FIFA 2 m steel-plate drop (rebound 1.44 m, FIFA Quality Pro balls 1.35–1.55 m) down to a modelled 0.70 at 30 m/s. Spin is checked against the only published football bounce measurements with spin found, two oblique impacts on a rigid rubber mat (Rezaei et al. 2011, *Journal of Sports Sciences* 29(11)): outbound speeds match within 3%, outbound spin within 14%, and the backspin case leaves 17% flatter than measured, because the Coulomb friction model has no tangential elasticity (the real ball over-spins slightly as it leaves). That is a tracked comparison like the reference kicks.

**Decision (Dec 7, 2026): grass spin is tracked, not gated.** The spec's milestone 2 exit asks for spin changes on grass within 10% of published measurements. No published measurement of a football's spin change on grass was found (the turf tests above measure speeds and heights only), so the grass spin change is reported below without a comparison and does not block milestone 2. Better data can be added to `src/reference/collisions.ts` when it turns up.

**Net.** The net has no published measurements to compare with; it is checked by behaviour in `tests/collisions.test.ts` (it catches 20–38 m/s shots, bags 0.4–0.8 m behind its rest shape, never lets the ball through, and the ball drops inside the goal) and by eye in slow motion, using the contact test shots in the debug overlay.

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

## Classic 32: table vs published points

| Role | Coeff | Re | S | Published | Table | Error | Within 5% | Source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fit | cd | 1.05e+5 | 0.00 | 0.541 | 0.540 | -0.1% | yes | hossain2017 |
| fit | cd | 1.36e+5 | 0.00 | 0.526 | 0.523 | -0.7% | yes | hossain2017 |
| fit | cd | 1.66e+5 | 0.00 | 0.472 | 0.470 | -0.2% | yes | hossain2017 |
| fit | cd | 1.81e+5 | 0.00 | 0.416 | 0.415 | -0.0% | yes | hossain2017 |
| fit | cd | 1.96e+5 | 0.00 | 0.345 | 0.345 | +0.0% | yes | hossain2017 |
| fit | cd | 2.11e+5 | 0.00 | 0.277 | 0.277 | +0.1% | yes | hossain2017 |
| fit | cd | 2.26e+5 | 0.00 | 0.227 | 0.229 | +1.0% | yes | hossain2017 |
| fit | cd | 2.41e+5 | 0.00 | 0.197 | 0.199 | +0.8% | yes | hossain2017 |
| fit | cd | 2.71e+5 | 0.00 | 0.175 | 0.176 | +0.6% | yes | hossain2017 |
| fit | cd | 3.01e+5 | 0.00 | 0.173 | 0.173 | +0.1% | yes | hossain2017 |
| fit | cd | 3.76e+5 | 0.00 | 0.180 | 0.180 | -0.0% | yes | hossain2017 |
| fit | cd | 4.52e+5 | 0.00 | 0.187 | 0.187 | -0.0% | yes | hossain2017 |
| fit | cd | 5.27e+5 | 0.00 | 0.195 | 0.195 | +0.0% | yes | hossain2017 |
| fit | cl | 3.34e+5 | 0.06 | 0.150 | 0.150 | -0.1% | yes | asai2007 |
| fit | cl | 3.34e+5 | 0.19 | 0.290 | 0.290 | -0.1% | yes | asai2007 |
| check | cl | 3.34e+5 | 0.31 | 0.330 | 0.326 | -1.3% | yes | asai2007 |
| check | cl | 2.11e+5 | 0.50 | 0.350 | 0.334 | -4.6% | yes | goffCarre2012 |
| check | cl | 2.75e+5 | 0.25 | 0.300 | 0.313 | +4.3% | yes | goffCarre2009 |
| check | cl | 2.60e+5 | 0.49 | 0.290 | 0.338 | +16.5% | no | goffCarre2009 |
| check | cl | 2.72e+5 | 0.71 | 0.310 | 0.340 | +9.6% | no | goffCarre2009 |
| check | cd | 2.65e+5 | 0.00 | 0.165 | 0.179 | +8.6% | no | hongAsai2014 |
| check | cd | 4.07e+5 | 0.18 | 0.250 | 0.272 | +9.0% | no | asai2007 |

## Classic 32: reference kicks

| Kick | Values | Launch | Check | Published | Simulated | Error | Pass |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Roberto Carlos | Dupeux et al. 2011 | 38.0 m/s, 88.0 rad/s, el 16.0°, az 23.6° | Flight time to the goal line | 1.16 | 1.36 | +17.2% | FAIL |
| Roberto Carlos | Dupeux et al. 2011 | 38.0 m/s, 88.0 rad/s, el 16.0°, az 23.6° | Goes wide of the wall, then hooks back inside the post | yes | yes |  | PASS |
| | | | _other values_ | | t 1.36 s, v 19.85 m/s, side 10.96 m, max h 3.90 m, wall clearance 1.42 m, heading 11.00 m outside post | | |
| Roberto Carlos | Croxford et al. 2017 | 36.7 m/s, 57.8 rad/s, el 14.0°, az 21.7° | Flight time to the goal line | 1.16 | 1.32 | +14.1% | FAIL |
| Roberto Carlos | Croxford et al. 2017 | 36.7 m/s, 57.8 rad/s, el 14.0°, az 21.7° | Goes wide of the wall, then hooks back inside the post | yes | yes |  | PASS |
| | | | _other values_ | | t 1.32 s, v 21.22 m/s, side 9.86 m, max h 3.09 m, wall clearance 1.22 m, heading 9.75 m outside post | | |
| David Beckham | Goff & Carré 2009 | 36.0 m/s, 63.0 rad/s, el 12.7°, az 6.8° | Ball speed at the goal line | 19 | 22.85 | +20.3% | FAIL |
| David Beckham | Goff & Carré 2009 | 36.0 m/s, 63.0 rad/s, el 12.7°, az 6.8° | Sideways movement from the launch heading at the goal line | 3 | 6.05 | +101.5% | FAIL |
| David Beckham | Goff & Carré 2009 | 36.0 m/s, 63.0 rad/s, el 12.7°, az 6.8° | Rises above bar height, then dips under the bar | yes | yes |  | PASS |
| | | | _other values_ | | t 0.97 s, v 22.85 m/s, side 6.05 m, max h 2.54 m, wall clearance -2.24 m, heading -6.92 m outside post | | |
| Cristiano Ronaldo | Shankara 2018 | 26.8 m/s, 31.4 rad/s, el 16.3°, az 14.9° | Flight time to the goal | 0.82 | 1.00 | +22.3% | FAIL |
| | | | _other values_ | | t 1.00 s, v 19.31 m/s, side 3.46 m, max h 2.55 m, wall clearance -0.36 m, heading 2.12 m outside post | | |

## Classic 32: knuckle check

Non-spinning 30 m/s kicks over 25 m (200 seeds): impact SD horizontal 0.22 m, vertical 0.22 m (Hong & Asai 2014 Brazuca kick robot: 0.20–0.22 m horizontal, 0.22–0.45 m vertical).
Largest sideways wobble over the first 15 m, median over seeds: 0.10 m (Cohen et al. 2012: about 0.2 m).

## Smooth: table vs published points

| Role | Coeff | Re | S | Published | Table | Error | Within 5% | Source |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fit | cd | 1.05e+5 | 0.00 | 0.484 | 0.484 | -0.0% | yes | gah2014 |
| fit | cd | 1.51e+5 | 0.00 | 0.483 | 0.483 | -0.0% | yes | gah2014 |
| fit | cd | 1.96e+5 | 0.00 | 0.478 | 0.478 | -0.0% | yes | gah2014 |
| fit | cd | 2.26e+5 | 0.00 | 0.462 | 0.461 | -0.2% | yes | gah2014 |
| fit | cd | 2.56e+5 | 0.00 | 0.406 | 0.402 | -1.0% | yes | gah2014 |
| fit | cd | 2.71e+5 | 0.00 | 0.354 | 0.352 | -0.7% | yes | gah2014 |
| fit | cd | 2.86e+5 | 0.00 | 0.293 | 0.295 | +0.7% | yes | gah2014 |
| fit | cd | 3.01e+5 | 0.00 | 0.236 | 0.237 | +0.4% | yes | gah2014 |
| fit | cd | 3.31e+5 | 0.00 | 0.169 | 0.171 | +1.7% | yes | gah2014 |
| fit | cd | 3.76e+5 | 0.00 | 0.149 | 0.153 | +2.4% | yes | gah2014 |
| fit | cd | 4.52e+5 | 0.00 | 0.162 | 0.162 | -0.0% | yes | gah2014 |
| fit | cd | 5.27e+5 | 0.00 | 0.178 | 0.178 | +0.0% | yes | gah2014 |
| check | cl | 3.34e+5 | 0.06 | 0.150 | 0.144 | -4.0% | yes | asai2007 |
| check | cl | 3.34e+5 | 0.19 | 0.290 | 0.282 | -2.8% | yes | asai2007 |
| check | cl | 3.34e+5 | 0.31 | 0.330 | 0.321 | -2.7% | yes | asai2007 |
| check | cl | 2.11e+5 | 0.50 | 0.350 | 0.317 | -9.3% | no | goffCarre2012 |
| check | cl | 2.75e+5 | 0.25 | 0.300 | 0.235 | -21.7% | no | goffCarre2009 |
| check | cl | 2.60e+5 | 0.49 | 0.290 | 0.322 | +11.0% | no | goffCarre2009 |
| check | cl | 2.72e+5 | 0.71 | 0.310 | 0.338 | +9.1% | no | goffCarre2009 |
| check | cd | 3.45e+5 | 0.00 | 0.140 | 0.158 | +12.9% | no | hongAsai2014 |
| check | cd | 4.07e+5 | 0.18 | 0.250 | 0.243 | -2.9% | yes | asai2007 |

## Smooth: reference kicks

| Kick | Values | Launch | Check | Published | Simulated | Error | Pass |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Roberto Carlos | Dupeux et al. 2011 | 38.0 m/s, 88.0 rad/s, el 18.0°, az 23.8° | Flight time to the goal line | 1.16 | 1.34 | +15.9% | FAIL |
| Roberto Carlos | Dupeux et al. 2011 | 38.0 m/s, 88.0 rad/s, el 18.0°, az 23.8° | Goes wide of the wall, then hooks back inside the post | yes | no |  | FAIL |
| | | | _other values_ | | t 1.34 s, v 20.00 m/s, side 11.06 m, max h 4.77 m, wall clearance 1.43 m, heading 11.12 m outside post | | |
| Roberto Carlos | Croxford et al. 2017 | 36.7 m/s, 57.8 rad/s, el 13.5°, az 21.6° | Flight time to the goal line | 1.16 | 1.29 | +11.0% | FAIL |
| Roberto Carlos | Croxford et al. 2017 | 36.7 m/s, 57.8 rad/s, el 13.5°, az 21.6° | Goes wide of the wall, then hooks back inside the post | yes | yes |  | PASS |
| | | | _other values_ | | t 1.29 s, v 22.18 m/s, side 9.79 m, max h 2.96 m, wall clearance 1.20 m, heading 9.68 m outside post | | |
| David Beckham | Goff & Carré 2009 | 36.0 m/s, 63.0 rad/s, el 12.5°, az 6.8° | Ball speed at the goal line | 19 | 23.74 | +24.9% | FAIL |
| David Beckham | Goff & Carré 2009 | 36.0 m/s, 63.0 rad/s, el 12.5°, az 6.8° | Sideways movement from the launch heading at the goal line | 3 | 6.02 | +100.7% | FAIL |
| David Beckham | Goff & Carré 2009 | 36.0 m/s, 63.0 rad/s, el 12.5°, az 6.8° | Rises above bar height, then dips under the bar | yes | yes |  | PASS |
| | | | _other values_ | | t 0.95 s, v 23.74 m/s, side 6.02 m, max h 2.49 m, wall clearance -2.24 m, heading -6.90 m outside post | | |
| Cristiano Ronaldo | Shankara 2018 | 26.8 m/s, 31.4 rad/s, el 16.1°, az 14.6° | Flight time to the goal | 0.82 | 0.99 | +20.9% | FAIL |
| | | | _other values_ | | t 0.99 s, v 19.23 m/s, side 3.37 m, max h 2.51 m, wall clearance -0.39 m, heading 2.03 m outside post | | |

## Smooth: knuckle check

Non-spinning 30 m/s kicks over 25 m (200 seeds): impact SD horizontal 0.37 m, vertical 0.37 m (Hong & Asai 2014 Brazuca kick robot: 0.20–0.22 m horizontal, 0.22–0.45 m vertical).
Largest sideways wobble over the first 15 m, median over seeds: 0.18 m (Cohen et al. 2012: about 0.2 m).

## Collisions: grass against the FIFA turf tests

| Test | Published range | Target | Simulated | Error vs target | Within 10% | Source |
| --- | --- | --- | --- | --- | --- | --- |
| Vertical rebound, 2 m drop (height of the underside after the bounce) | 0.6–0.85 m | 0.725 m | 0.72 m | -0.6% | yes | FIFA Quality Pro, natural-turf run-off and football turf (Handbook of Requirements 2015) |
| Angle ball rebound, 50 km/h at 30° (speed after / before) | 45–60 % | 52.5 % | 52.42 % | -0.2% | yes | FIFA Quality Pro range (Handbook of Requirements 2015); test conditions from the FIFA test manual 2024 |
| Ball roll from the 1 m ramp (distance) | 4–8 m | 6 m | 5.96 m | -0.7% | yes | FIFA Quality Pro (Handbook of Requirements 2015) |
| Ball rebound from 2 m on steel (rebound height) | 1.35–1.55 m | 1.45 m | 1.44 m | -0.3% | yes | FIFA Quality Pro ball test 03 (Testing Manual 2018) |

Spin after the angle ball rebound (no spin in): 10.4 rev/s of topspin, leaving at 36.5°. No published measurement of spin change on grass was found, so this has no comparison yet.

## Collisions: rigid contact against published oblique impacts with spin

| Case | In | Published out | Simulated out | Speed error | Angle error | Spin error |
| --- | --- | --- | --- | --- | --- | --- |
| Topspin | 19.05 m/s at 29.6°, -59.66 rad/s | 14.94 m/s at 33.6°, -100.48 rad/s | 14.79 m/s at 31.9°, -114.2 rad/s | -1.0% | -5.1% | +13.7% |
| Backspin | 18.08 m/s at 22.9°, 58.4 rad/s | 9.22 m/s at 46.5°, -77.78 rad/s | 9.51 m/s at 38.7°, -67.5 rad/s | +3.2% | -16.8% | -13.2% |

## Collisions: contact test shots

| Shot | Result | Contacts | Deepest point behind the line | Ends at |
| --- | --- | --- | --- | --- |
| Hard into the net | goal | net (back) 0.58 s, 30.1 m/s | 2.42 m | (-0.00, 0.11, -0.32) |
| Off the post | woodwork | post 0.82 s, 22.6 m/s | 0.00 m | (-3.86, 0.11, 10.43) |
| In off the post | goal | post 0.82 s, 22.6 m/s; net (back) 1.10 s, 10.0 m/s; net (left) 1.91 s, 4.2 m/s; net (left) 2.80 s, 0.3 m/s | 2.04 m | (-3.69, 0.11, -1.03) |
| Off the bar | woodwork | bar 0.82 s, 22.1 m/s | 0.00 m | (0.00, 2.28, 7.24) |
| Bar and in | goal | bar 0.82 s, 22.1 m/s; net (roof) 1.25 s, 6.2 m/s | 0.62 m | (-0.00, 0.12, -0.62) |
| Onto the roof of the net | over | net (roof) 1.65 s, 12.3 m/s; net (roof) 1.90 s, 0.6 m/s | 1.42 m | (-0.00, 2.28, -0.97) |
| Inside of the side netting | goal | net (right) 0.85 s, 22.5 m/s | 1.90 m | (2.75, 0.11, -0.99) |


## Wall and goalkeeper (milestone 3)

Generated with `npm run playtest -- --kicks 40 --seed 2 --spots --md`.

**Exit check.** The milestone 3 exit asks for goal rates in Vs goalkeeper near 70% on Easy, 45% on Normal and 25% on Hard over playtests. Real playtests on a phone decide; the debug overlay keeps a tally per difficulty (Keeper section). Between tuning changes, a simulated shooter gives a repeatable estimate (`src/reference/playtest.ts`): for each spot it plans shots that clear the wall and go in at least 0.35 m inside the frame, picks among the quarter hardest for the keeper, aims away from a guessing keeper's lean half of the time, and executes with its own imprecision (aim and launch angle 0.7°, speed 2.5%, spin 8% plus 0.3 rev/s, standard deviations) on top of the game's shot error. That shooter scores about 85% against an empty goal, so it stands for an engaged player after some practice; the rates below scale with that assumption. Each difficulty is played over its own fixed Vs goalkeeper sequence (`VS_SEQUENCES` in `src/game/spots.ts`); the rows without a keeper use the Normal sequence.

The keeper values were tuned in milestone 3 on seed 1 (20 kicks per spot) over the provisional sequence, which became the Normal sequence. Milestone 4 gave Easy a closer, more central sequence and Hard a farther, wider one, with no change to the keeper. On seed 2 below, 400 fresh kicks per setup, each over its own sequence: **73% Easy, 45% Normal, 24% Hard**. `tests/actors.test.ts` checks that the rates fall from Easy to Hard on a smaller sample.

| Setup | Target | Goals | Rate | Results | Keeper touched | Wall touched |
| --- | --- | --- | --- | --- | --- | --- |
| No wall, no keeper | – | 338/400 | 85% | goal 338, wide 35, woodwork 17, over 10 | 0 | 0 |
| Wall only | – | 337/400 | 84% | goal 337, wide 31, woodwork 18, over 10, rest 2, blocked 2 | 0 | 7 |
| Wall and keeper, easy | 70% | 292/400 | 73% | goal 292, wide 32, saved 26, woodwork 19, caught 12, over 10, rest 5, blocked 4 | 49 | 12 |
| Wall and keeper, normal | 45% | 178/400 | 45% | goal 178, saved 106, caught 50, wide 37, woodwork 12, over 12, blocked 3, rest 2 | 179 | 9 |
| Wall and keeper, hard | 25% | 96/400 | 24% | saved 142, caught 96, goal 96, wide 37, woodwork 12, over 9, blocked 5, rest 3 | 252 | 7 |

A shot that comes back off a post or the bar now ends there ("woodwork") instead of when the ball stops rolling up the pitch ("rest"), so those shots moved from one column to the other. The goals, and so the rates, are the same kick for kick as before that change.

Goal rate per spot, in sequence order (zone and rate):

- easy: central 88% | central 75% | central 75% | angled 83% | angled 68% | long 65% | angled 73% | long 60% | wide 45% | long 45%
- normal: central 70% | central 38% | central 33% | angled 35% | angled 40% | long 43% | angled 13% | long 75% | wide 23% | long 40%
- hard: central 13% | central 13% | central 10% | angled 20% | long 57% | angled 8% | angled 8% | long 40% | wide 18% | long 45%

**Reference data used.** Hard is close to an elite keeper: movement onset about 0.2 s after the strike, hands up to 5.4 m/s (peak centre-of-mass speeds of 4–5 m/s were measured in diving saves, and the hands lead the body: "On-Field Biomechanical Assessment of High and Low Dive in Competitive 16-Year-Old Goalkeepers through Wearable Sensors", *Sensors* 2022), and 1.05 m of step or dive beyond a 2.2 m standing reach. The wall delays the reading by 40% of the time it hides the ball, after skilled keepers moved about 70 ms later when a wall hid the ball for about 200 ms ("A goalkeeper's performance in stopping free kicks reduces when the defensive wall blocks their initial view of the ball", *PLOS ONE* 2020, doi:10.1371/journal.pone.0243287). Normal and Easy are slower, shorter and less well placed as a game difficulty rather than real keepers (Easy reacts after 0.5 s).

| Value | Easy | Normal | Hard |
| --- | --- | --- | --- |
| Reaction (s) | 0.50 | 0.29 | 0.22 |
| Hand speed (m/s) | 2.9 | 4.3 | 5.4 |
| Hand acceleration before / after push-off (m/s²) | 12 / 5 | 18 / 6 | 26 / 7 |
| Step or dive reach (m) | 0.40 | 0.80 | 1.05 |
| Position error, SD (m) | 0.50 | 0.15 | 0.04 |
| Spin read | 0.2 | 0.6 | 0.85 |
| Early guess | 25% | 10% | 3% |
| Catch speed (m/s) | 11 | 17 | 20 |

**Animation.** The keeper is procedural, as recommended: a capsule body posed each physics step from the hands' target, so what is drawn is exactly what the ball hits. If it looks weak on the phone, authored animation clips can drive the drawing later while the same capsules stay the physics.
