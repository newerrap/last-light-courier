# Last Light Courier

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/newerrap/last-light-courier/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/newerrap/last-light-courier/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

A pseudo-3D biplane mail run down a sunset canyon. Thread the glowing rings to build combo
score, dodge the rock towers and storm gusts, and land on the runway before the light runs
out.

## Story

You fly the last mail biplane of the day, down a canyon painted orange and purple by a sinking
sun. Every ring you thread is a parcel delivered and your combo multiplier climbing; every
tower you clip costs you a hull point; and above it all, a bar of daylight drains to the
second. Clear every ring on a route, line up with the runway lights, and put the plane down
before the canyon goes dark.

## Controls

| Action | Keys |
| --- | --- |
| Steer left / right | Arrow Left/Right or A / D |
| Climb / dive | Arrow Up/Down or W / S |
| Throttle up / down | Shift / Ctrl (or + / -) |
| Boost | Space |
| Pause | P |
| Restart | R |
| Confirm (title, results) | Enter or Space |

On touch screens, drag anywhere on the canvas to steer and adjust altitude.

Each ring cleared raises your combo multiplier; missing one resets it. Clipping a tower or the
canyon floor costs a hull point (you have a few to spare) and resets your combo. Holding
throttle up scores steadily and burns daylight a little faster; boost trades stored fuel for a
burst of speed and tighter handling. Land aligned with the runway, lights green, before the
light bar hits zero.

## Running it

The game is a plain set of static files under `game/` -- no build step, no bundler, no
network request. Open it directly, or serve it locally:

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser.

Useful query parameters while developing:

- `?seed=N` -- fixes the course layout for a given seed.
- `?shot=start|play|end` -- stages a specific screen deterministically (used to produce the
  screenshots in `screenshots/`).

### Building the dossier

Outside the grader's container, point `MAKEFUN_OUTPUT_DIR` at a local folder to see what
`main.ts` would hand in:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

This copies `game/` and `screenshots/` to the output directory and writes `dossier.json`, the
summary the judge reads.

## Project layout

```
game/
  index.html        entry page, loads src/main.js as an ES module
  src/
    config.js       tuning constants: field size, plane/hull physics, routes, rings,
                     towers, scoring, palette, fonts
    random.js       seeded RNG (mulberry32) so a given seed always plays the same
    input.js        keyboard / pointer / touch input, continuous axes + one-shot actions
    world.js        game state and simulation: flight, ring/tower collision, scoring,
                     route progression, light countdown
    render.js       pseudo-3D canvas renderer: sky, canyon, rings, towers, biplane, HUD
    shots.js        deterministic autopilot used to stage the screenshot scenes
    main.js         boot, fixed-step loop, input wiring, WebAudio sound, screen flow
screenshots/        1-title.jpg, 2-flight.jpg, 3-delivered.jpg
main.ts             copies game/ + screenshots/ to /output and writes dossier.json
serve.ts            tiny static file server for local play
vendor/             vendored make.fun library (unmodified)
```

## License

MIT -- see [LICENSE](./LICENSE).
