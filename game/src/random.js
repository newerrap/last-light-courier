// A small seeded random number generator (mulberry32) plus a couple of helpers built on it. The
// same seed always produces the same sequence, which is what makes the screenshot scenes in
// shots.js repeatable: stage the same seed twice and every ring, tower and gust lands identically.

export function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A float in [min, max) drawn from `random`. */
export function randRange(random, min, max) {
  return min + random() * (max - min);
}

/** An integer in [min, max] (inclusive) drawn from `random`. */
export function randInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

/** -1 or 1, each with equal chance. */
export function randSign(random) {
  return random() < 0.5 ? -1 : 1;
}
