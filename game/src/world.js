// The game's rules and state, with no drawing and no browser in it: the plane's flight model, the
// course (rings, storm towers, river/canyon decoration), collisions, scoring, combo, boost, the sun
// timer, and the final approach to the lighthouse runway. step() advances one fixed step and
// returns what happened as bit flags, so the caller (main.js or an autopilot in shots.js) can react
// without the world knowing about screens, sound or pixels. Nothing here allocates after
// createWorld returns except the small per-event arrays step() hands back for juice (particles are
// pooled; those arrays are tiny plain objects created only on the frame an event actually happens).
import {
  FIELD, PLANE, HULL, ROUTES, RING, TOWER, SCORING, GRADE_THRESHOLDS, RUNWAY, POOL,
} from './config.js';
import { randRange, randInt, randSign } from './random.js';

export const PHASE_FLY = 0;
export const PHASE_APPROACH = 1;
export const PHASE_DELIVERED = 2;
export const PHASE_CRASHED = 3;
export const PHASE_DARK = 4;

export const EVENT_RING = 1;
export const EVENT_HIT = 2;
export const EVENT_NEAR_MISS = 4;
export const EVENT_CRASHED = 8;
export const EVENT_DELIVERED = 16;
export const EVENT_DARK = 32;
export const EVENT_ROUTE_CLEAR = 64;
export const EVENT_BOOST_READY = 128;

/** The plane's speed in depth-units/second at the current throttle and boost state. */
function forwardSpeed(plane) {
  const base = PLANE.minSpeed + (PLANE.maxSpeed - PLANE.minSpeed) * plane.throttle;
  const boosting = plane.boostActive ? PLANE.boostSpeed : 1;
  return base * boosting;
}

function gradeFor(score) {
  for (const row of GRADE_THRESHOLDS) if (score >= row.score) return row.grade;
  return 'C';
}

/** A fresh pool entry; `active` toggles it in and out of use without ever reallocating. */
function makeRing() {
  return { active: false, depth: 0, lateral: 0, altitude: 0, passed: false, index: -1 };
}
function makeTower() {
  return { active: false, depth: 0, lateral: 0, radius: 10, heightAbove: 60, flicker: 0, seed: 0 };
}
function makeParticle() {
  return { active: false, depth: 0, lateral: 0, altitude: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, size: 3, kind: 'spark', hue: 0 };
}
function makeBird() {
  return { active: false, depth: 0, lateral: 0, altitude: 0, phase: 0, speed: 1 };
}
function makeHouse() {
  return { active: false, depth: 0, lateral: 0, lit: true, flicker: 0 };
}

export function createWorld(random) {
  const plane = {
    lateral: 0, altitude: 6, bank: 0,
    throttle: 0.55, boost: PLANE.boostMax, boostActive: false,
    invulnerable: 0, hull: HULL.max,
    speed: PLANE.minSpeed,
  };

  const rings = Array.from({ length: POOL.rings }, makeRing);
  const towers = Array.from({ length: POOL.towers }, makeTower);
  const particles = Array.from({ length: POOL.particles }, makeParticle);
  const birds = Array.from({ length: POOL.birds }, makeBird);
  const houses = Array.from({ length: POOL.houses }, makeHouse);

  const state = {
    plane,
    rings, towers, particles, birds, houses,
    phase: PHASE_FLY,
    routeIndex: 0,
    ringsCleared: 0,
    ringsInRoute: 0,
    distance: 0, // total depth travelled this route, for spawning and parallax
    nextRingDistance: 0, // distance at which the next ungenerated ring/tower batch starts
    combo: 0,
    comboMult: 1,
    score: 0,
    mail: 0,
    lightRemaining: 0,
    lightTotal: 1,
    elapsed: 0,
    shakeTime: 0,
    shakeMag: 0,
    flashTime: 0,
    grade: 'C',
    landed: false,
    approachProgress: 0,
    endSeconds: 0,
    screenHint: 'fly',
  };

  function spawnParticle(kind, depth, lateral, altitude, speedSpread, life, size, hue) {
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      if (p.active) continue;
      p.active = true;
      p.kind = kind;
      p.depth = depth;
      p.lateral = lateral;
      p.altitude = altitude;
      const a = random() * Math.PI * 2;
      const s = randRange(random, speedSpread * 0.2, speedSpread);
      p.vx = Math.cos(a) * s;
      p.vy = randRange(random, -s * 0.6, s * 0.6);
      p.vz = Math.sin(a) * s * 0.6;
      p.maxLife = life;
      p.life = life;
      p.size = size;
      p.hue = hue;
      return p;
    }
    return null;
  }

  function burst(kind, depth, lateral, altitude, count, speedSpread, life, size, hue) {
    for (let i = 0; i < count; i += 1) spawnParticle(kind, depth, lateral, altitude, speedSpread, life * (0.7 + random() * 0.6), size, hue);
  }

  function shake(mag, time) {
    state.shakeMag = Math.max(state.shakeMag, mag);
    state.shakeTime = Math.max(state.shakeTime, time);
  }

  // ---------------------------------------------------------------- course generation

  function freeRing() {
    for (const r of rings) if (!r.active) return r;
    return null;
  }
  function freeTower() {
    for (const t of towers) if (!t.active) return t;
    return null;
  }
  function freeBird() {
    for (const b of birds) if (!b.active) return b;
    return null;
  }
  function freeHouse() {
    for (const h of houses) if (!h.active) return h;
    return null;
  }

  /** Lay out the whole route's rings and towers up front (deterministic given `random`'s state). */
  function buildRoute(routeIndex) {
    const route = ROUTES[Math.min(routeIndex, ROUTES.length - 1)];
    for (const r of rings) r.active = false;
    for (const t of towers) t.active = false;
    for (const b of birds) b.active = false;
    for (const h of houses) h.active = false;

    let depth = 220;
    let lateral = 0;
    let altitude = 4;
    const laneMargin = PLANE.maxLateral * 0.7;
    for (let i = 0; i < route.rings; i += 1) {
      const ring = freeRing();
      if (!ring) break;
      lateral += randRange(random, -laneMargin, laneMargin);
      lateral = Math.max(-laneMargin, Math.min(laneMargin, lateral));
      altitude += randRange(random, -14, 14);
      altitude = Math.max(PLANE.minAltitude + 10, Math.min(PLANE.maxAltitude - 6, altitude));
      ring.active = true;
      ring.depth = depth;
      ring.lateral = lateral;
      ring.altitude = altitude;
      ring.passed = false;
      ring.index = i;
      depth += randRange(random, route.ringSpacing[0], route.ringSpacing[1]);
    }
    state.ringsInRoute = route.rings;
    state.ringsCleared = 0;

    const courseLength = depth;
    for (let i = 0; i < route.towers; i += 1) {
      const tower = freeTower();
      if (!tower) break;
      tower.active = true;
      tower.depth = randRange(random, 300, courseLength - 80);
      tower.lateral = randSign(random) * randRange(random, 14, PLANE.maxLateral * 1.15);
      tower.radius = randRange(random, TOWER.minRadius, TOWER.maxRadius);
      tower.heightAbove = TOWER.minHeightAbove + random() * 40;
      tower.flicker = random() * Math.PI * 2;
      tower.seed = random() * 1000;
    }

    for (const bird of birds) {
      if (random() < 0.6) continue;
      const b = freeBird();
      if (!b) break;
      b.active = true;
      b.depth = randRange(random, 100, courseLength);
      b.lateral = randRange(random, -70, 70);
      b.altitude = randRange(random, 10, 40);
      b.phase = random() * Math.PI * 2;
      b.speed = randRange(random, 0.6, 1.4);
    }
    for (const house of houses) {
      if (random() < 0.3) continue;
      const h = freeHouse();
      if (!h) break;
      h.active = true;
      h.depth = randRange(random, 60, courseLength);
      h.lateral = randSign(random) * randRange(random, 90, 230);
      h.lit = random() < 0.8;
      h.flicker = random() * Math.PI * 2;
    }

    state.distance = 0;
    state.routeLength = courseLength;
    state.lightTotal = route.lightSeconds;
    state.lightRemaining = route.lightSeconds;
  }

  function reset() {
    plane.lateral = 0;
    plane.altitude = 6;
    plane.bank = 0;
    plane.throttle = 0.55;
    plane.boost = PLANE.boostMax;
    plane.boostActive = false;
    plane.invulnerable = 0;
    plane.hull = HULL.max;
    plane.speed = PLANE.minSpeed;

    state.phase = PHASE_FLY;
    state.routeIndex = 0;
    state.combo = 0;
    state.comboMult = 1;
    state.score = 0;
    state.mail = 0;
    state.elapsed = 0;
    state.shakeTime = 0;
    state.shakeMag = 0;
    state.flashTime = 0;
    state.grade = 'C';
    state.landed = false;
    state.approachProgress = 0;
    state.endSeconds = 0;
    for (const p of particles) p.active = false;
    buildRoute(0);
  }

  function nextUnclearedRing() {
    let best = null;
    for (const r of rings) {
      if (!r.active || r.passed) continue;
      if (best === null || r.depth < best.depth) best = r;
    }
    return best;
  }

  function startApproach() {
    state.phase = PHASE_APPROACH;
    state.approachProgress = 0;
    state.distance = state.routeLength;
  }

  function startNextRoute() {
    state.routeIndex += 1;
    buildRoute(state.routeIndex);
    state.phase = PHASE_FLY;
  }

  // ---------------------------------------------------------------- step

  /**
   * One fixed step. `controls` is { steer, lift, throttleAxis, boostHeld } all in -1..1 (or bool
   * for boostHeld). With `harmless` set (title-screen backdrop) the plane still flies the course
   * but nothing can hit it and nothing scores, so it's safe to run forever behind a menu.
   */
  function step(dt, controls, harmless) {
    let events = 0;
    state.elapsed += dt;

    // ---- throttle & boost ----
    const throttleTarget = Math.max(0, Math.min(1, plane.throttle + controls.throttleAxis * PLANE.throttleRate * dt));
    plane.throttle += (throttleTarget - plane.throttle) * Math.min(1, dt * 6);
    const wantsBoost = controls.boostHeld && plane.boost > PLANE.boostMinToUse;
    plane.boostActive = wantsBoost;
    if (wantsBoost) plane.boost = Math.max(0, plane.boost - PLANE.boostDrain * dt);

    plane.speed = forwardSpeed(plane);

    // ---- steering ----
    const steerBoostFactor = plane.boostActive ? 0.82 : 1;
    plane.lateral += controls.steer * PLANE.steerSpeed * steerBoostFactor * dt;
    plane.lateral = Math.max(-PLANE.maxLateral, Math.min(PLANE.maxLateral, plane.lateral));
    plane.altitude += controls.lift * PLANE.liftSpeed * dt;
    plane.altitude = Math.max(PLANE.minAltitude, Math.min(PLANE.maxAltitude, plane.altitude));

    const targetBank = Math.max(-PLANE.maxBank, Math.min(PLANE.maxBank, -controls.steer * PLANE.maxBank));
    plane.bank += (targetBank - plane.bank) * Math.min(1, dt * PLANE.bankRate);

    if (plane.invulnerable > 0) plane.invulnerable = Math.max(0, plane.invulnerable - dt);
    if (state.shakeTime > 0) state.shakeTime = Math.max(0, state.shakeTime - dt);
    if (state.flashTime > 0) state.flashTime = Math.max(0, state.flashTime - dt);

    if (state.phase === PHASE_FLY) {
      if (!harmless) {
        state.lightRemaining = Math.max(0, state.lightRemaining - dt);
        if (state.lightRemaining <= 0) {
          state.phase = PHASE_DARK;
          events |= EVENT_DARK;
          return events;
        }
      }

      state.distance += plane.speed * dt;

      // ring collisions / passing
      for (const r of rings) {
        if (!r.active || r.passed) continue;
        const dz = r.depth - state.distance;
        if (dz < -20) {
          // missed it entirely without passing through the plane-check window: counts as a miss.
          r.passed = true;
          state.combo = 0;
          state.comboMult = 1;
          continue;
        }
        if (dz > 24 || dz < -6) continue;
        const dx = plane.lateral - r.lateral;
        const dy = plane.altitude - r.altitude;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= RING.collideRadius) {
          r.passed = true;
          if (!harmless) {
            state.mail += 1;
            state.combo += 1;
            state.comboMult = Math.min(SCORING.comboMax, 1 + state.combo * SCORING.comboStep);
            state.score += Math.round(SCORING.ringBase * state.comboMult);
            plane.boost = Math.min(PLANE.boostMax, plane.boost + PLANE.boostPerRing);
            state.ringsCleared += 1;
            events |= EVENT_RING;
            burst('ring', r.depth, r.lateral, r.altitude, 18, 12, 0.6, 3, 50);
          }
        } else if (dist <= RING.nearMissRadius && !harmless) {
          r.passed = true;
          state.combo = Math.max(0, state.combo); // combo doesn't advance but doesn't reset either
          state.score += SCORING.nearMissBonus;
          events |= EVENT_NEAR_MISS;
          burst('feather', state.distance, plane.lateral, plane.altitude, 10, 0.5, 2, 40);
        }
      }

      // tower collisions (cylinders rising from the canyon floor to heightAbove, infinite below)
      if (!harmless && plane.invulnerable === 0) {
        for (const t of towers) {
          if (!t.active) continue;
          const dz = t.depth - state.distance;
          if (dz < -16 || dz > 16) continue;
          const dx = plane.lateral - t.lateral;
          if (Math.abs(dx) > t.radius + 6) continue;
          const ceiling = PLANE.minAltitude + t.heightAbove;
          if (plane.altitude < ceiling) {
            plane.hull -= 1;
            plane.invulnerable = HULL.invulnerable;
            state.combo = 0;
            state.comboMult = 1;
            shake(14, 0.35);
            events |= EVENT_HIT;
            burst('smoke', state.distance, plane.lateral, plane.altitude, 14, 1.1, 5, 0);
            if (plane.hull <= 0) {
              state.phase = PHASE_CRASHED;
              events |= EVENT_CRASHED;
            }
            break;
          }
        }
      }
      // ground / ceiling collision is implicit via altitude clamp; scraping the floor still hurts
      if (!harmless && plane.invulnerable === 0 && plane.altitude <= PLANE.minAltitude + 0.5) {
        plane.hull -= 1;
        plane.invulnerable = HULL.invulnerable;
        state.combo = 0;
        state.comboMult = 1;
        shake(10, 0.3);
        events |= EVENT_HIT;
        burst('smoke', state.distance, plane.lateral, plane.altitude, 10, 0.9, 4, 0);
        if (plane.hull <= 0) {
          state.phase = PHASE_CRASHED;
          events |= EVENT_CRASHED;
        }
      }

      if (events & EVENT_CRASHED) return events;

      const uncleared = nextUnclearedRing();
      if (uncleared === null && state.distance >= state.routeLength - 40) {
        startApproach();
      }
    } else if (state.phase === PHASE_APPROACH) {
      state.distance += plane.speed * dt;
      const remaining = Math.max(0, RUNWAY.approachDepth - (state.distance - state.routeLength));
      state.approachProgress = 1 - remaining / RUNWAY.approachDepth;
      if (!harmless) state.lightRemaining = Math.max(0, state.lightRemaining - dt * 0.4);

      if (remaining <= RUNWAY.touchdownDepth) {
        const aligned = Math.abs(plane.lateral) <= RUNWAY.safeLateral && plane.altitude <= RUNWAY.safeAltitude && plane.altitude >= PLANE.minAltitude;
        if (aligned && !harmless) {
          state.score += Math.round(SCORING.deliveryBase + state.lightRemaining * SCORING.lightBonus);
          if (state.routeIndex >= ROUTES.length - 1) {
            state.score += SCORING.routeClearBonus;
            state.phase = PHASE_DELIVERED;
            state.landed = true;
            state.grade = gradeFor(state.score);
            events |= EVENT_DELIVERED | EVENT_ROUTE_CLEAR;
          } else {
            state.score += SCORING.routeClearBonus;
            events |= EVENT_ROUTE_CLEAR;
            startNextRoute();
          }
        } else if (!harmless) {
          plane.hull -= 1;
          shake(16, 0.4);
          events |= EVENT_HIT;
          if (plane.hull <= 0) {
            state.phase = PHASE_CRASHED;
            events |= EVENT_CRASHED;
          } else {
            // Give them a little more runway rather than ending instantly on a rough landing.
            state.distance -= 30;
          }
        } else {
          // harmless (title backdrop) landings always "succeed" silently, looping the route.
          state.phase = PHASE_DELIVERED;
          state.landed = true;
        }
      }
    }

    if (!harmless) state.score += plane.throttle * SCORING.throttleRate * dt;

    // ---- ambient particles: engine smoke trail when damaged, nothing fancy otherwise ----
    if (plane.hull < HULL.max && Math.floor(state.elapsed * 14) !== Math.floor((state.elapsed - dt) * 14)) {
      spawnParticle('trail', state.distance - 6, plane.lateral + randRange(random, -2, 2), plane.altitude - 2, 3, 0.8, 4, 0);
    }

    // ---- advance particles ----
    for (const p of particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.depth -= plane.speed * dt * 0.5; // particles drift relative to the world, scrolling past
      p.lateral += p.vx * dt;
      p.altitude += p.vy * dt;
      p.depth += p.vz * dt;
    }

    return events;
  }

  reset();
  return {
    state,
    reset,
    step,
    buildRoute,
    gradeFor,
  };
}
