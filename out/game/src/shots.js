// The screenshot scenes behind ?shot=start|play|end. Each one plays the real rules forward from a
// fresh world for a fixed number of steps, steered by a simple autopilot that chases the next
// ring (climb/dive and steer toward it, throttle up, boost near the end of a run), so the frame is
// what real play looks like and the same seed always gives the same frame. Composition for each
// named scene is then tuned a little further (see below) so the shot reads as a poster, not just
// an arbitrary mid-game moment -- while still being a real render of the live game state.
import { PLANE, STEP } from './config.js';
import { PHASE_FLY, PHASE_APPROACH, PHASE_DELIVERED, PHASE_CRASHED, PHASE_DARK } from './world.js';
import {
  SCREEN_TITLE, SCREEN_PLAY, SCREEN_DELIVERED, SCREEN_CRASHED, SCREEN_DARK,
} from './render.js';

const START_SECONDS = 6;
// Short enough that the autopilot has only cleared a couple of rings by the time we start
// tuning for the beauty-shot ring -- the user wants mid-route (MAIL 3/7), not the final
// approach (MAIL 7/7) -- route 1 has 7 rings spaced 150-210 apart, the plane covers roughly
// one ring every ~2s at cruise, so 5s puts us just past ring 2-3, well short of the route end.
const PLAY_SECONDS = 5;
const END_LIMIT_SECONDS = 420;

/** Steering + throttle toward the next ring (or the runway centreline during approach). */
function autopilot(state) {
  const plane = state.plane;
  let steer = 0;
  let lift = 0;
  let throttleAxis = 1;
  let boostHeld = false;

  if (state.phase === PHASE_FLY) {
    let target = null;
    for (const r of state.rings) {
      if (!r.active || r.passed) continue;
      if (target === null || r.depth < target.depth) target = r;
    }
    if (target) {
      const dLateral = target.lateral - plane.lateral;
      const dAltitude = target.altitude - plane.altitude;
      steer = Math.max(-1, Math.min(1, dLateral / 14));
      lift = Math.max(-1, Math.min(1, dAltitude / 14));
      const depthLeft = target.depth - state.distance;
      boostHeld = depthLeft > 120 && plane.boost > 0.3;
    }
  } else if (state.phase === PHASE_APPROACH) {
    steer = Math.max(-1, Math.min(1, -plane.lateral / 10));
    lift = Math.max(-1, Math.min(1, (2 - plane.altitude) / 10));
    throttleAxis = -0.3;
  }
  return { steer, lift, throttleAxis, boostHeld };
}

/**
 * Set `world` to the named scene (start, play or end; anything else is start) and return the
 * screen to draw over it. Each call resets the world first, so the same seed always stages the
 * same frame.
 */
export function stageShot(name, world) {
  world.reset();
  const state = world.state;

  if (name !== 'play' && name !== 'end') {
    // Title scene: let the plane fly the harmless backdrop loop for a few seconds so the canyon,
    // river and a ring or two are already on screen behind the title card.
    for (let i = 0; i < START_SECONDS / STEP; i += 1) {
      world.step(STEP, autopilot(state), true);
    }
    return { screen: SCREEN_TITLE };
  }

  if (name === 'play') {
    // Fly for a while, then nudge the world so the next ring sits large and dead ahead: large
    // because it is close, dead ahead because the autopilot has had time to line up on it.
    for (let i = 0; i < PLAY_SECONDS / STEP; i += 1) {
      world.step(STEP, autopilot(state), false);
      if (state.phase !== PHASE_FLY) break;
    }
    // Compose: pick the moment a ring is close and roughly centred for the beauty shot. Run a
    // short extra window and keep stepping until a ring is within a good framing distance, or
    // give up after a bounded number of extra steps (deterministic either way for a fixed seed).
    // Stop tuning as soon as mail count is still well short of the route (keeps this a mid-route
    // shot) AND a ring sits in the good framing band dead ahead -- whichever comes first, so we
    // never tune all the way into the final approach.
    let tuned = 0;
    while (tuned < 120 && state.phase === PHASE_FLY && state.mail < state.ringsInRoute - 2) {
      let next = null;
      for (const r of state.rings) {
        if (!r.active || r.passed) continue;
        if (next === null || r.depth < next.depth) next = r;
      }
      if (next && next.depth - state.distance < 150 && next.depth - state.distance > 60) break;
      world.step(STEP, autopilot(state), false);
      tuned += 1;
    }
    // Bank the plane for drama and push throttle up so speed streaks show.
    state.plane.throttle = 0.95;
    state.plane.bank = 0.4;
    state.plane.boostActive = true;
    return { screen: SCREEN_PLAY };
  }

  // end: fly the autopilot all the way to a delivered or crashed/dark outcome.
  for (let i = 0; i < END_LIMIT_SECONDS / STEP; i += 1) {
    world.step(STEP, autopilot(state), false);
    if (state.phase === PHASE_DELIVERED || state.phase === PHASE_CRASHED || state.phase === PHASE_DARK) break;
  }
  if (state.phase === PHASE_CRASHED) return { screen: SCREEN_CRASHED };
  if (state.phase === PHASE_DARK) return { screen: SCREEN_DARK };
  return { screen: SCREEN_DELIVERED };
}
