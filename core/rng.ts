/**
 * The one random number generator in the game.
 *
 * `Math.random` is banned in /core and /sim (see eslint.config.js). Everything
 * random — shuffles, card rewards, map generation, enemy intent rolls — draws
 * from here, and the generator's entire state is a single unsigned 32-bit
 * integer that lives inside GameState. That is what makes the whole thing work:
 * state is serializable for free, so a save is just JSON, and the same seed
 * replayed through the same intents produces a byte-identical run.
 *
 * The generator is mulberry32. It is small, fast, and passes gjrand's smallcrush
 * — far more than a card game needs.
 *
 * Every function here is pure: it takes an RngState and returns the value it
 * drew alongside the *next* RngState. Nothing advances in place. Callers thread
 * the new state back into GameState.
 */

/** The complete state of the generator: one uint32. */
export type RngState = number;

/** A drawn value plus the generator state that follows it. */
export interface Draw<T> {
  readonly value: T;
  readonly rng: RngState;
}

/**
 * Hashes a string into a seed, so a run can be identified by something a person
 * can type or share ("daily-2026-07-28") rather than a raw integer.
 *
 * FNV-1a, 32-bit.
 */
export function seedFromString(text: string): RngState {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  // Final avalanche, so that seeds differing by one character don't produce
  // generators that start off correlated.
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 2246822507);
  hash ^= hash >>> 13;
  return hash >>> 0;
}

/** Draws a uint32 in [0, 2^32). The primitive every other draw is built on. */
export function nextUint32(rng: RngState): Draw<number> {
  const state = (rng + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { value: (t ^ (t >>> 14)) >>> 0, rng: state >>> 0 };
}

/** Draws a float in [0, 1). */
export function nextFloat(rng: RngState): Draw<number> {
  const drawn = nextUint32(rng);
  return { value: drawn.value / 4294967296, rng: drawn.rng };
}

/**
 * Draws an integer in [minInclusive, maxExclusive).
 *
 * Uses rejection sampling rather than a modulo, because modulo bias would make
 * low card-reward slots measurably more likely than high ones over a run.
 */
export function nextInt(rng: RngState, minInclusive: number, maxExclusive: number): Draw<number> {
  const span = maxExclusive - minInclusive;
  if (!Number.isInteger(minInclusive) || !Number.isInteger(maxExclusive)) {
    throw new Error(`nextInt needs integer bounds, got [${minInclusive}, ${maxExclusive})`);
  }
  if (span <= 0) {
    throw new Error(`nextInt needs a non-empty range, got [${minInclusive}, ${maxExclusive})`);
  }

  // Largest multiple of span that fits in a uint32; draws at or above it are
  // rejected so every outcome is exactly equally likely.
  const limit = 4294967296 - (4294967296 % span);
  let current = rng;
  // Terminates with probability 1; in the worst case (span just over 2^31) each
  // iteration has a ~50% chance of accepting.
  for (;;) {
    const drawn = nextUint32(current);
    current = drawn.rng;
    if (drawn.value < limit) {
      return { value: minInclusive + (drawn.value % span), rng: current };
    }
  }
}

/** Draws an integer in [minInclusive, maxInclusive]. */
export function nextIntInclusive(
  rng: RngState,
  minInclusive: number,
  maxInclusive: number,
): Draw<number> {
  return nextInt(rng, minInclusive, maxInclusive + 1);
}

/** Returns true with the given probability in [0, 1]. */
export function nextChance(rng: RngState, probability: number): Draw<boolean> {
  const drawn = nextFloat(rng);
  return { value: drawn.value < probability, rng: drawn.rng };
}

/** Picks one item uniformly. Throws on an empty list rather than returning undefined. */
export function pick<T>(rng: RngState, items: readonly T[]): Draw<T> {
  if (items.length === 0) {
    throw new Error('pick() called on an empty list');
  }
  const drawn = nextInt(rng, 0, items.length);
  return { value: items[drawn.value] as T, rng: drawn.rng };
}

/**
 * Picks one item with integer or fractional weights. Used for card rarity rolls
 * and enemy intent selection.
 */
export function pickWeighted<T>(
  rng: RngState,
  items: readonly T[],
  weightOf: (item: T, index: number) => number,
): Draw<T> {
  if (items.length === 0) {
    throw new Error('pickWeighted() called on an empty list');
  }

  let total = 0;
  const weights: number[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const weight = weightOf(items[i] as T, i);
    if (weight < 0 || !Number.isFinite(weight)) {
      throw new Error(`pickWeighted() got an invalid weight ${weight} at index ${i}`);
    }
    weights.push(weight);
    total += weight;
  }
  if (total <= 0) {
    throw new Error('pickWeighted() needs at least one item with a positive weight');
  }

  const drawn = nextFloat(rng);
  let threshold = drawn.value * total;
  for (let i = 0; i < items.length; i += 1) {
    threshold -= weights[i] as number;
    if (threshold < 0) {
      return { value: items[i] as T, rng: drawn.rng };
    }
  }
  // Only reachable through floating point drift at the very top of the range.
  return { value: items[items.length - 1] as T, rng: drawn.rng };
}

/**
 * Fisher-Yates. Returns a new array; the input is never touched.
 *
 * This is the draw pile shuffle, so its exact sequence of draws is part of the
 * replay contract. Changing the loop direction here changes every existing seed.
 */
export function shuffle<T>(rng: RngState, items: readonly T[]): Draw<T[]> {
  const result = items.slice();
  let current = rng;
  for (let i = result.length - 1; i > 0; i -= 1) {
    const drawn = nextInt(current, 0, i + 1);
    current = drawn.rng;
    const j = drawn.value;
    const swap = result[i] as T;
    result[i] = result[j] as T;
    result[j] = swap;
  }
  return { value: result, rng: current };
}

/** Draws `count` distinct items. Throws if there are not enough to draw from. */
export function sampleWithoutReplacement<T>(
  rng: RngState,
  items: readonly T[],
  count: number,
): Draw<T[]> {
  if (count > items.length) {
    throw new Error(`sampleWithoutReplacement() wanted ${count} of ${items.length} items`);
  }
  const shuffled = shuffle(rng, items);
  return { value: shuffled.value.slice(0, count), rng: shuffled.rng };
}
