import { describe, expect, it } from 'vitest';
import { asPercent, histogram, summarize, tally } from './stats';

describe('summarize', () => {
  it('describes a simple sample', () => {
    const result = summarize([1, 2, 3, 4]);
    expect(result.count).toBe(4);
    expect(result.min).toBe(1);
    expect(result.max).toBe(4);
    expect(result.mean).toBe(2.5);
    expect(result.median).toBe(2.5);
  });

  it('takes the middle value for an odd-length sample', () => {
    expect(summarize([5, 1, 3]).median).toBe(3);
  });

  it('does not mutate the input order', () => {
    const samples = [3, 1, 2];
    summarize(samples);
    expect(samples).toEqual([3, 1, 2]);
  });

  it('reports percentiles', () => {
    const result = summarize(Array.from({ length: 100 }, (_, i) => i + 1));
    expect(result.p25).toBe(25);
    expect(result.p75).toBe(75);
    expect(result.p90).toBe(90);
  });

  it('handles a single sample', () => {
    const result = summarize([7]);
    expect(result).toMatchObject({ count: 1, min: 7, max: 7, mean: 7, median: 7, p90: 7 });
  });

  it('refuses an empty sample rather than returning NaN', () => {
    expect(() => summarize([])).toThrow(/at least one sample/);
  });
});

describe('tally', () => {
  it('counts and orders by count descending', () => {
    expect(tally(['a', 'b', 'a', 'c', 'a', 'b'])).toEqual([
      { key: 'a', count: 3 },
      { key: 'b', count: 2 },
      { key: 'c', count: 1 },
    ]);
  });

  it('breaks ties by key so reports are diffable between runs', () => {
    expect(tally(['z', 'y', 'x']).map((row) => row.key)).toEqual(['x', 'y', 'z']);
  });

  it('returns an empty list for no items', () => {
    expect(tally([])).toEqual([]);
  });
});

describe('histogram', () => {
  it('buckets samples at a fixed width', () => {
    expect(histogram([0, 1, 5, 6, 12], 5)).toEqual([
      { from: 0, to: 5, count: 2 },
      { from: 5, to: 10, count: 2 },
      { from: 10, to: 15, count: 1 },
    ]);
  });

  it('keeps empty buckets in the middle so the shape is visible', () => {
    const result = histogram([0, 20], 5);
    expect(result).toHaveLength(5);
    expect(result.map((bucket) => bucket.count)).toEqual([1, 0, 0, 0, 1]);
  });

  it('counts every sample exactly once', () => {
    const samples = Array.from({ length: 500 }, (_, i) => (i * 7) % 97);
    const total = histogram(samples, 10).reduce((sum, bucket) => sum + bucket.count, 0);
    expect(total).toBe(samples.length);
  });

  it('returns nothing for an empty sample', () => {
    expect(histogram([], 5)).toEqual([]);
  });

  it('rejects a zero or negative bucket width', () => {
    expect(() => histogram([1], 0)).toThrow(/positive bucket width/);
  });
});

describe('asPercent', () => {
  it('formats a ratio to one decimal', () => {
    expect(asPercent(0.1834)).toBe('18.3%');
    expect(asPercent(0)).toBe('0.0%');
    expect(asPercent(1)).toBe('100.0%');
  });
});
