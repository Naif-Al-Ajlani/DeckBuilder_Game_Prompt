import { describe, expect, it } from 'vitest';
import {
  nextChance,
  nextFloat,
  nextInt,
  nextIntInclusive,
  nextUint32,
  pick,
  pickWeighted,
  sampleWithoutReplacement,
  seedFromString,
  shuffle,
  type RngState,
} from './rng';

/** Convenience for tests: pull `count` floats and return them with the final state. */
function take(rng: RngState, count: number): { values: number[]; rng: RngState } {
  const values: number[] = [];
  let current = rng;
  for (let i = 0; i < count; i += 1) {
    const drawn = nextFloat(current);
    values.push(drawn.value);
    current = drawn.rng;
  }
  return { values, rng: current };
}

describe('rng determinism', () => {
  it('produces the same sequence for the same seed', () => {
    const a = take(12345, 50);
    const b = take(12345, 50);
    expect(a.values).toEqual(b.values);
    expect(a.rng).toBe(b.rng);
  });

  it('produces different sequences for different seeds', () => {
    const a = take(1, 20);
    const b = take(2, 20);
    expect(a.values).not.toEqual(b.values);
  });

  it('never mutates the state it was handed', () => {
    const seed = 999;
    const first = nextUint32(seed);
    const second = nextUint32(seed);
    expect(first).toEqual(second);
    expect(seed).toBe(999);
  });

  it('keeps rng state serializable as a plain uint32', () => {
    let rng: RngState = seedFromString('save-round-trip');
    for (let i = 0; i < 100; i += 1) {
      rng = nextUint32(rng).rng;
      expect(Number.isInteger(rng)).toBe(true);
      expect(rng).toBeGreaterThanOrEqual(0);
      expect(rng).toBeLessThan(4294967296);
      // A save is JSON. If this ever fails, saves are lossy.
      expect(JSON.parse(JSON.stringify({ rng })).rng).toBe(rng);
    }
  });

  it('survives a save/load round trip mid-sequence', () => {
    const straightThrough = take(777, 20);

    const firstHalf = take(777, 8);
    const reloaded = JSON.parse(JSON.stringify({ rng: firstHalf.rng })).rng as RngState;
    const secondHalf = take(reloaded, 12);

    expect([...firstHalf.values, ...secondHalf.values]).toEqual(straightThrough.values);
  });
});

describe('seedFromString', () => {
  it('is stable across calls', () => {
    expect(seedFromString('daily-2026-07-28')).toBe(seedFromString('daily-2026-07-28'));
  });

  it('separates seeds that differ by one character', () => {
    const a = seedFromString('daily-2026-07-28');
    const b = seedFromString('daily-2026-07-29');
    expect(a).not.toBe(b);
    // And the generators must not start off correlated.
    expect(take(a, 5).values).not.toEqual(take(b, 5).values);
  });

  it('returns a uint32', () => {
    for (const text of ['', 'a', 'run-1', 'a much longer seed string than usual']) {
      const seed = seedFromString(text);
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThan(4294967296);
    }
  });
});

describe('nextFloat', () => {
  it('stays in [0, 1)', () => {
    let rng: RngState = 42;
    for (let i = 0; i < 5000; i += 1) {
      const drawn = nextFloat(rng);
      expect(drawn.value).toBeGreaterThanOrEqual(0);
      expect(drawn.value).toBeLessThan(1);
      rng = drawn.rng;
    }
  });

  it('has a mean near 0.5 over many draws', () => {
    const { values } = take(seedFromString('mean'), 20000);
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    expect(mean).toBeGreaterThan(0.48);
    expect(mean).toBeLessThan(0.52);
  });
});

describe('nextInt', () => {
  it('stays inside the requested range', () => {
    let rng: RngState = 7;
    for (let i = 0; i < 5000; i += 1) {
      const drawn = nextInt(rng, 3, 9);
      expect(drawn.value).toBeGreaterThanOrEqual(3);
      expect(drawn.value).toBeLessThan(9);
      expect(Number.isInteger(drawn.value)).toBe(true);
      rng = drawn.rng;
    }
  });

  it('covers every value in a small range roughly evenly', () => {
    const counts = new Map<number, number>();
    let rng: RngState = seedFromString('uniform');
    const draws = 60000;
    for (let i = 0; i < draws; i += 1) {
      const drawn = nextInt(rng, 0, 6);
      counts.set(drawn.value, (counts.get(drawn.value) ?? 0) + 1);
      rng = drawn.rng;
    }
    expect(counts.size).toBe(6);
    const expected = draws / 6;
    for (const count of counts.values()) {
      expect(Math.abs(count - expected) / expected).toBeLessThan(0.05);
    }
  });

  it('handles a single-value range', () => {
    expect(nextInt(1, 4, 5).value).toBe(4);
  });

  it('includes both ends of nextIntInclusive', () => {
    const seen = new Set<number>();
    let rng: RngState = 3;
    for (let i = 0; i < 200; i += 1) {
      const drawn = nextIntInclusive(rng, 1, 3);
      seen.add(drawn.value);
      rng = drawn.rng;
    }
    expect([...seen].sort()).toEqual([1, 2, 3]);
  });

  it('rejects an empty or inverted range', () => {
    expect(() => nextInt(1, 5, 5)).toThrow(/non-empty/);
    expect(() => nextInt(1, 5, 2)).toThrow(/non-empty/);
  });

  it('rejects non-integer bounds', () => {
    expect(() => nextInt(1, 0, 3.5)).toThrow(/integer bounds/);
  });
});

describe('nextChance', () => {
  it('is never true at probability 0 and always true at probability 1', () => {
    let rng: RngState = 11;
    for (let i = 0; i < 500; i += 1) {
      const never = nextChance(rng, 0);
      const always = nextChance(rng, 1);
      expect(never.value).toBe(false);
      expect(always.value).toBe(true);
      rng = never.rng;
    }
  });

  it('lands near the requested rate', () => {
    let rng: RngState = seedFromString('chance');
    let hits = 0;
    const trials = 20000;
    for (let i = 0; i < trials; i += 1) {
      const drawn = nextChance(rng, 0.25);
      if (drawn.value) hits += 1;
      rng = drawn.rng;
    }
    expect(hits / trials).toBeGreaterThan(0.23);
    expect(hits / trials).toBeLessThan(0.27);
  });
});

describe('pick', () => {
  it('only returns items from the list', () => {
    const items = ['a', 'b', 'c'] as const;
    let rng: RngState = 5;
    for (let i = 0; i < 300; i += 1) {
      const drawn = pick(rng, items);
      expect(items).toContain(drawn.value);
      rng = drawn.rng;
    }
  });

  it('throws on an empty list rather than returning undefined', () => {
    expect(() => pick(1, [])).toThrow(/empty/);
  });
});

describe('pickWeighted', () => {
  it('respects the weights', () => {
    const items = ['common', 'rare'] as const;
    const weights = { common: 9, rare: 1 } as const;
    let rng: RngState = seedFromString('weights');
    let rares = 0;
    const trials = 20000;
    for (let i = 0; i < trials; i += 1) {
      const drawn = pickWeighted(rng, items, (item) => weights[item]);
      if (drawn.value === 'rare') rares += 1;
      rng = drawn.rng;
    }
    expect(rares / trials).toBeGreaterThan(0.08);
    expect(rares / trials).toBeLessThan(0.12);
  });

  it('never returns a zero-weight item', () => {
    const items = ['yes', 'no'] as const;
    let rng: RngState = 21;
    for (let i = 0; i < 500; i += 1) {
      const drawn = pickWeighted(rng, items, (item) => (item === 'yes' ? 1 : 0));
      expect(drawn.value).toBe('yes');
      rng = drawn.rng;
    }
  });

  it('rejects all-zero weights and negative weights', () => {
    expect(() => pickWeighted(1, ['a', 'b'], () => 0)).toThrow(/positive weight/);
    expect(() => pickWeighted(1, ['a', 'b'], () => -1)).toThrow(/invalid weight/);
  });
});

describe('shuffle', () => {
  it('returns a permutation and leaves the input alone', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const frozen = [...input];
    const drawn = shuffle(seedFromString('shuffle'), input);
    expect(input).toEqual(frozen);
    expect([...drawn.value].sort((a, b) => a - b)).toEqual(frozen);
  });

  it('is deterministic for a seed', () => {
    const deck = ['strike', 'strike', 'defend', 'defend', 'bash'];
    expect(shuffle(4242, deck).value).toEqual(shuffle(4242, deck).value);
  });

  it('actually reorders', () => {
    const deck = Array.from({ length: 20 }, (_, i) => i);
    const drawn = shuffle(seedFromString('reorder'), deck);
    expect(drawn.value).not.toEqual(deck);
  });

  it('handles empty and single-item lists', () => {
    expect(shuffle(1, []).value).toEqual([]);
    expect(shuffle(1, ['only']).value).toEqual(['only']);
  });

  it('distributes a small deck evenly across positions', () => {
    // Each of 4 cards should land in each of 4 slots about a quarter of the time.
    const deck = ['a', 'b', 'c', 'd'];
    const counts = new Map<string, number[]>(deck.map((card) => [card, [0, 0, 0, 0]]));
    let rng: RngState = seedFromString('positions');
    const trials = 20000;
    for (let i = 0; i < trials; i += 1) {
      const drawn = shuffle(rng, deck);
      rng = drawn.rng;
      drawn.value.forEach((card, slot) => {
        const slots = counts.get(card);
        if (slots === undefined) throw new Error(`shuffle produced an unknown card "${card}"`);
        slots[slot] = (slots[slot] ?? 0) + 1;
      });
    }
    const expected = trials / 4;
    for (const slots of counts.values()) {
      for (const count of slots) {
        expect(Math.abs(count - expected) / expected).toBeLessThan(0.06);
      }
    }
  });
});

describe('sampleWithoutReplacement', () => {
  it('returns the requested number of distinct items', () => {
    const pool = ['a', 'b', 'c', 'd', 'e'];
    const drawn = sampleWithoutReplacement(seedFromString('rewards'), pool, 3);
    expect(drawn.value).toHaveLength(3);
    expect(new Set(drawn.value).size).toBe(3);
    for (const item of drawn.value) {
      expect(pool).toContain(item);
    }
  });

  it('throws when the pool is too small', () => {
    expect(() => sampleWithoutReplacement(1, ['a'], 2)).toThrow(/wanted 2 of 1/);
  });
});
