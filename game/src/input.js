// Keyboard, mouse and touch input for the plane. Steering and throttle are read as continuous
// axes each frame (so held keys, a dragging mouse and a dragging finger all compose naturally);
// one-shot presses (start, pause, restart) are queued as bit flags and taken once by the loop, so
// a press that lands between two frames is never lost and never double-counted.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_RESTART = 4;

const STEER_LEFT = new Set(['ArrowLeft', 'KeyA']);
const STEER_RIGHT = new Set(['ArrowRight', 'KeyD']);
const CLIMB = new Set(['ArrowUp', 'KeyW']);
const DIVE = new Set(['ArrowDown', 'KeyS']);
const THROTTLE_UP = new Set(['ShiftLeft', 'ShiftRight', 'Equal', 'NumpadAdd']);
const THROTTLE_DOWN = new Set(['ControlLeft', 'ControlRight', 'Minus', 'NumpadSubtract']);
const BOOST = new Set(['Space']);
const CONFIRM = new Set(['Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const RESTART = new Set(['KeyR']);

export function createInput(target) {
  let steer = 0; // -1 left .. 1 right, from keys
  let lift = 0; // -1 dive .. 1 climb, from keys
  let throttleKey = 0; // -1 down .. 1 up, from keys
  let boostHeld = false;
  let actions = 0;

  // Mouse / pointer steering: drag from the point the pointer went down, normalised by a generous
  // radius. Optional and additive with the keyboard so either works at any time.
  let pointerActive = false;
  let pointerOriginX = 0;
  let pointerOriginY = 0;
  let pointerDX = 0;
  let pointerDY = 0;
  const POINTER_RADIUS = 140;

  // Track left/right/up/down as independent held-booleans so releasing one key doesn't cancel the
  // opposite key if both were briefly held (keyboards do send both down events out of order).
  let leftHeld = false;
  let rightHeld = false;
  let upHeld = false;
  let downHeld = false;
  let throttleUpHeld = false;
  let throttleDownHeld = false;

  function recompute() {
    steer = (rightHeld ? 1 : 0) - (leftHeld ? 1 : 0);
    lift = (upHeld ? 1 : 0) - (downHeld ? 1 : 0);
    throttleKey = (throttleUpHeld ? 1 : 0) - (throttleDownHeld ? 1 : 0);
  }

  window.addEventListener('keydown', (event) => {
    let handled = true;
    if (STEER_LEFT.has(event.code)) leftHeld = true;
    else if (STEER_RIGHT.has(event.code)) rightHeld = true;
    else if (CLIMB.has(event.code)) upHeld = true;
    else if (DIVE.has(event.code)) downHeld = true;
    else if (THROTTLE_UP.has(event.code)) throttleUpHeld = true;
    else if (THROTTLE_DOWN.has(event.code)) throttleDownHeld = true;
    else if (BOOST.has(event.code)) boostHeld = true;
    else if (CONFIRM.has(event.code)) { if (!event.repeat) actions |= ACTION_CONFIRM; }
    else if (PAUSE.has(event.code)) { if (!event.repeat) actions |= ACTION_PAUSE; }
    else if (RESTART.has(event.code)) { if (!event.repeat) actions |= ACTION_RESTART; }
    else handled = false;
    if (handled) event.preventDefault();
    recompute();
  });

  window.addEventListener('keyup', (event) => {
    if (STEER_LEFT.has(event.code)) leftHeld = false;
    else if (STEER_RIGHT.has(event.code)) rightHeld = false;
    else if (CLIMB.has(event.code)) upHeld = false;
    else if (DIVE.has(event.code)) downHeld = false;
    else if (THROTTLE_UP.has(event.code)) throttleUpHeld = false;
    else if (THROTTLE_DOWN.has(event.code)) throttleDownHeld = false;
    else if (BOOST.has(event.code)) boostHeld = false;
    recompute();
  });

  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    leftHeld = rightHeld = upHeld = downHeld = throttleUpHeld = throttleDownHeld = false;
    boostHeld = false;
    pointerActive = false;
    recompute();
  });

  target.addEventListener('pointerdown', (event) => {
    pointerActive = true;
    pointerOriginX = event.clientX;
    pointerOriginY = event.clientY;
    pointerDX = 0;
    pointerDY = 0;
    actions |= ACTION_CONFIRM;
    target.setPointerCapture?.(event.pointerId);
  });
  target.addEventListener('pointermove', (event) => {
    if (!pointerActive) return;
    pointerDX = event.clientX - pointerOriginX;
    pointerDY = event.clientY - pointerOriginY;
  });
  function releasePointer() {
    pointerActive = false;
    pointerDX = 0;
    pointerDY = 0;
  }
  target.addEventListener('pointerup', releasePointer);
  target.addEventListener('pointercancel', releasePointer);
  target.addEventListener('contextmenu', (event) => event.preventDefault());

  function clamp(value, lo, hi) {
    return value < lo ? lo : value > hi ? hi : value;
  }

  return {
    /** -1..1 lateral steering axis, keyboard plus drag. */
    steerAxis() {
      const drag = pointerActive ? clamp(pointerDX / POINTER_RADIUS, -1, 1) : 0;
      return clamp(steer + drag, -1, 1);
    },
    /** -1..1 climb/dive axis, keyboard plus drag (dragging up climbs). */
    liftAxis() {
      const drag = pointerActive ? clamp(-pointerDY / POINTER_RADIUS, -1, 1) : 0;
      return clamp(lift + drag, -1, 1);
    },
    /** -1, 0 or 1: throttle intent from the keyboard only. */
    throttleAxis() {
      return throttleKey;
    },
    boostHeld() {
      return boostHeld;
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}
