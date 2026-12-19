// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. Screens:
// title, play, paused, delivered, crashed, dark (ran out of light). A small pool of floating score
// texts lives here (not in world.js, since they are pure presentation) and is handed to the
// renderer each frame. All sound is synthesised with WebAudio -- no audio files anywhere.
//
// ?seed=N fixes the course layout. ?shot=start|play|end (with &seed=N) stages that scene instead
// of running the loop, paints it twice and sets window.__shotReady for a screenshot.
import { BEST_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import {
  createWorld, EVENT_RING, EVENT_HIT, EVENT_NEAR_MISS, EVENT_CRASHED, EVENT_DELIVERED, EVENT_DARK, EVENT_ROUTE_CLEAR,
} from './world.js';
import { ACTION_CONFIRM, ACTION_PAUSE, ACTION_RESTART, createInput } from './input.js';
import {
  createRenderer, SCREEN_TITLE, SCREEN_PLAY, SCREEN_PAUSED, SCREEN_DELIVERED, SCREEN_CRASHED, SCREEN_DARK,
} from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

// ---------------------------------------------------------------- floating score text

const FLOATER_POOL = 24;
const floaters = Array.from({ length: FLOATER_POOL }, () => ({
  active: false, text: '', x: 0, y: 0, vy: 0, life: 0, maxLife: 1,
}));

function spawnFloater(text, x, y) {
  for (const f of floaters) {
    if (f.active) continue;
    f.active = true;
    f.text = text;
    f.x = x;
    f.y = y;
    f.vy = -28;
    f.maxLife = 0.9;
    f.life = 0.9;
    return;
  }
}

function stepFloaters(dt) {
  for (const f of floaters) {
    if (!f.active) continue;
    f.life -= dt;
    f.y += f.vy * dt;
    if (f.life <= 0) f.active = false;
  }
}

// ---------------------------------------------------------------- sound (WebAudio synthesis only)

function createSound() {
  let ctx = null;
  let engineOsc = null;
  let engineGain = null;
  let windGain = null;
  let unlocked = false;

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    return ctx;
  }

  function unlock() {
    if (unlocked) return;
    const c = ensure();
    if (!c) return;
    unlocked = true;
    if (c.state === 'suspended') c.resume().catch(() => {});

    // Engine hum: a low sawtooth, pitch/volume driven by throttle each frame.
    engineOsc = c.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 70;
    const engineFilter = c.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 500;
    engineGain = c.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineFilter).connect(engineGain).connect(c.destination);
    engineOsc.start();

    // Wind: filtered noise, volume driven by speed.
    const bufferSize = 2 * c.sampleRate;
    const noiseBuffer = c.createBuffer(1, bufferSize, c.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) data[i] = Math.random() * 2 - 1;
    const noise = c.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    const windFilter = c.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 900;
    windFilter.Q.value = 0.6;
    windGain = c.createGain();
    windGain.gain.value = 0;
    noise.connect(windFilter).connect(windGain).connect(c.destination);
    noise.start();
  }

  function tone(freq, duration, type, gainValue, glideTo) {
    const c = ensure();
    if (!c || !unlocked) return;
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, c.currentTime + duration);
    const gain = c.createGain();
    gain.gain.setValueAtTime(gainValue, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + duration);
    osc.connect(gain).connect(c.destination);
    osc.start();
    osc.stop(c.currentTime + duration + 0.02);
  }

  function ringChime() {
    tone(880, 0.22, 'sine', 0.16);
    tone(1320, 0.3, 'sine', 0.09);
  }
  function nearMiss() {
    tone(620, 0.12, 'triangle', 0.08);
  }
  function hit() {
    const c = ensure();
    if (!c || !unlocked) return;
    tone(140, 0.3, 'sawtooth', 0.22, 60);
  }
  function crash() {
    const c = ensure();
    if (!c || !unlocked) return;
    tone(90, 0.9, 'sawtooth', 0.3, 30);
    tone(55, 1.1, 'square', 0.18, 20);
  }
  function fanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      const c = ensure();
      if (!c || !unlocked) return;
      const osc = c.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const gain = c.createGain();
      const start = c.currentTime + i * 0.12;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.5);
      osc.connect(gain).connect(c.destination);
      osc.start(start);
      osc.stop(start + 0.55);
    });
  }
  function ui() {
    tone(440, 0.08, 'square', 0.06);
  }

  function update(plane, phase) {
    if (!unlocked || !ctx) return;
    const flying = phase === 0 || phase === 1;
    const engineTarget = flying ? 0.05 + plane.throttle * 0.07 : 0.015;
    const windTarget = flying ? Math.min(0.05, (plane.speed / 200) * 0.05) : 0.01;
    if (engineGain) {
      engineGain.gain.linearRampToValueAtTime(engineTarget, ctx.currentTime + 0.1);
      engineOsc.frequency.linearRampToValueAtTime(60 + plane.throttle * 90 + (plane.boostActive ? 40 : 0), ctx.currentTime + 0.1);
    }
    if (windGain) windGain.gain.linearRampToValueAtTime(windTarget, ctx.currentTime + 0.15);
  }

  return {
    unlock, ringChime, nearMiss, hit, crash, fanfare, ui, update,
  };
}

const sound = createSound();

// ---------------------------------------------------------------- screenshot mode

function runShot(name) {
  renderer.resize();
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, floaters);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

// ---------------------------------------------------------------- normal play

function runGame() {
  renderer.resize();
  window.addEventListener('resize', () => renderer.resize());
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let bestAnnounced = false;

  function announce(message) {
    status.textContent = message;
  }

  function unlockAudioOnce() {
    sound.unlock();
  }
  window.addEventListener('pointerdown', unlockAudioOnce, { once: true });
  window.addEventListener('keydown', unlockAudioOnce, { once: true });

  function startGame() {
    world.reset();
    for (const f of floaters) f.active = false;
    accumulator = 0;
    screen = SCREEN_PLAY;
    bestAnnounced = false;
    announce('Airborne. Thread the rings before the light runs out.');
  }

  function finish(message) {
    if (world.state.score > best) {
      best = Math.floor(world.state.score);
      saveBest(best);
      bestAnnounced = true;
    }
    announce(message);
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_DELIVERED || screen === SCREEN_CRASHED || screen === SCREEN_DARK)) {
      sound.ui();
      startGame();
    } else if (actions & ACTION_RESTART && screen !== SCREEN_TITLE) {
      sound.ui();
      startGame();
    } else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Flying.');
    }
  }

  function step() {
    if (screen === SCREEN_TITLE) {
      world.step(STEP, { steer: 0, lift: 0, throttleAxis: 0, boostHeld: false }, true);
      return;
    }
    const controls = {
      steer: input.steerAxis(),
      lift: input.liftAxis(),
      throttleAxis: input.throttleAxis(),
      boostHeld: input.boostHeld(),
    };
    const events = world.step(STEP, controls, false);
    const plane = world.state.plane;

    if (events & EVENT_RING) {
      sound.ringChime();
      spawnFloater(`+${Math.round(120 * world.state.comboMult)}`, 640, 360);
    }
    if (events & EVENT_NEAR_MISS) {
      sound.nearMiss();
      spawnFloater('+35 close call', 640, 380);
    }
    if (events & EVENT_HIT) {
      sound.hit();
      announce(plane.hull <= 1 ? `Hull critical, ${plane.hull} left.` : `Hit. Hull ${plane.hull} left.`);
    }
    if (events & EVENT_ROUTE_CLEAR && !(events & EVENT_DELIVERED)) {
      sound.ringChime();
      announce(`Route cleared. Route ${world.state.routeIndex + 1} ahead.`);
    }
    if (events & EVENT_CRASHED) {
      sound.crash();
      finish(`Crashed. Score ${Math.floor(world.state.score)}. Best ${best}.`);
    }
    if (events & EVENT_DARK) {
      sound.crash();
      finish(`The light ran out. Score ${Math.floor(world.state.score)}. Best ${best}.`);
    }
    if (events & EVENT_DELIVERED) {
      sound.fanfare();
      finish(`Delivered. Grade ${world.state.grade}. Score ${Math.floor(world.state.score)}. Best ${best}.`);
    }
    sound.update(plane, world.state.phase);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, MAX_FRAME);
    accumulator += dt;
    last = now;
    handleActions();
    const active = screen === SCREEN_TITLE || screen === SCREEN_PLAY;
    if (active) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    stepFloaters(dt);
    renderer.draw(world.state, screen, floaters);
  }

  // Leaving the tab pauses a running flight rather than letting the sun set unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Last Light Courier. Press Enter or Space to take off.');
  requestAnimationFrame(frame);
}

// Size the canvas correctly before either entry path draws a single frame: both the
// screenshot-staging route (runShot) and interactive play (runGame) need a backing store
// that matches the window, so this runs once up front, ahead of the dispatch below.
renderer.resize();
window.addEventListener('resize', () => renderer.resize());

if (shot) runShot(shot);
else runGame();
