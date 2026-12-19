// Every tuning number, colour and palette in one place for LAST LIGHT COURIER. The playfield is a
// fixed 1280x720 logical canvas; the renderer scales it to the window, so no rule below depends on
// the screen's real size. Distances along the flight path ("depth") are in abstract course-units;
// the pseudo-3D projector in render.js turns depth + lateral + altitude offsets into screen pixels.

export const FIELD = { width: 1280, height: 720, horizonY: 300 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

// ---------------------------------------------------------------- plane / flight model

export const PLANE = {
  maxLateral: 46,
  maxAltitude: 34,
  minAltitude: -30,
  steerSpeed: 72,
  liftSpeed: 60,
  bankRate: 3.4,
  maxBank: 0.62,
  minSpeed: 62,
  maxSpeed: 150,
  throttleRate: 0.9,
  boostSpeed: 1.85,
  boostMax: 1,
  boostDrain: 0.55,
  boostPerRing: 0.34,
  boostMinToUse: 0.08,
};

export const HULL = { max: 3, invulnerable: 1.1 };

// ---------------------------------------------------------------- course generation

export const ROUTES = [
  { rings: 7, ringSpacing: [150, 210], towers: 5, lightSeconds: 95, minGap: 34, maxGap: 58 },
  { rings: 10, ringSpacing: [130, 190], towers: 9, lightSeconds: 100, minGap: 28, maxGap: 50 },
  { rings: 13, ringSpacing: [115, 170], towers: 14, lightSeconds: 108, minGap: 24, maxGap: 44 },
];

export const RING = {
  radius: 15,
  collideRadius: 17,
  nearMissRadius: 26,
  approachDistance: 640,
};

export const TOWER = {
  minRadius: 10,
  maxRadius: 18,
  minHeightAbove: 46,
};

export const SCORING = {
  ringBase: 120,
  comboStep: 0.22,
  comboMax: 3.2,
  nearMissBonus: 35,
  throttleRate: 10,
  deliveryBase: 400,
  routeClearBonus: 250,
  lightBonus: 3,
};

export const GRADE_THRESHOLDS = [
  { grade: 'S', score: 5200 },
  { grade: 'A', score: 3600 },
  { grade: 'B', score: 2200 },
  { grade: 'C', score: 0 },
];

// ---------------------------------------------------------------- landing / runway

export const RUNWAY = {
  approachDepth: 260,
  touchdownDepth: 26,
  safeLateral: 20,
  safeAltitude: 16,
  maxSinkSpeed: 46,
};

// ---------------------------------------------------------------- visuals

export const PALETTE = {
  // Brightened so the sunset oranges/magentas dominate even as the light-remaining darken
  // factor is applied -- the old near-black top tones made the sky read as night by mid-flight.
  skyTop: '#241452',
  skyUpper: '#5a1f78',
  skyMid: '#b02e74',
  skyLower: '#e85a4f',
  skyHorizon: '#ffb347',
  sun: '#ffe9a8',
  sunCore: '#fff6df',
  canyonFar: '#4a2a55',
  canyonMid: '#6d2f4f',
  canyonNear: '#8a3a46',
  river: '#2ad6c9',
  riverDeep: '#0f6b73',
  mesa: '#5a2c45',
  windowLit: '#ffd77a',
  plane: '#c23b33',
  planeCream: '#f4e3c1',
  planeDark: '#7c211c',
  prop: '#2a2024',
  ring: '#ffd34d',
  ringCore: '#fff4cf',
  towerRock: '#241522',
  towerCloud: '#4b3a55',
  lightning: '#e4e8ff',
  hud: '#ffe9c2',
  hudDim: 'rgba(255,233,194,0.55)',
  hudPanel: 'rgba(28,16,24,0.55)',
  hudBrass: '#caa05a',
  danger: '#ff5a4d',
  good: '#7af0c2',
  text: '#fbeedd',
  muted: '#caa98f',
};

export const FONT_DISPLAY = '"Georgia", "Times New Roman", serif';
export const FONT_HUD = '"Courier New", ui-monospace, monospace';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'last-light-courier.best';

/** How many pooled hazard/decor slots exist for each kind; pools are allocated once, at boot. */
export const POOL = { rings: 16, towers: 24, particles: 220, birds: 10, houses: 18, floaters: 24 };
