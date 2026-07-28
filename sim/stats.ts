/**
 * Statistics for the simulation harness.
 *
 * M2 builds the runner that produces the samples; these are the aggregations it
 * reports with. They live here rather than in /core because they describe runs,
 * not rules.
 *
 * Everything is deterministic: no sampling, no estimation, no clock.
 */

export interface Summary {
  readonly count: number;
  readonly min: number;
  readonly max: number;
  readonly mean: number;
  readonly median: number;
  readonly p25: number;
  readonly p75: number;
  readonly p90: number;
}

/** Nearest-rank percentile on a pre-sorted array. `q` is in [0, 1]. */
function percentileOfSorted(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) throw new Error('percentile of an empty sample');
  const rank = Math.ceil(q * sorted.length);
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  return sorted[index] as number;
}

export function summarize(samples: readonly number[]): Summary {
  if (samples.length === 0) {
    throw new Error('summarize() needs at least one sample');
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  const middle = sorted.length / 2;
  const median =
    sorted.length % 2 === 0
      ? ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2
      : (sorted[Math.floor(middle)] as number);

  return {
    count: sorted.length,
    min: sorted[0] as number,
    max: sorted[sorted.length - 1] as number,
    mean: total / sorted.length,
    median,
    p25: percentileOfSorted(sorted, 0.25),
    p75: percentileOfSorted(sorted, 0.75),
    p90: percentileOfSorted(sorted, 0.9),
  };
}

/**
 * Counts occurrences and returns them ordered by count descending, then key
 * ascending. The tiebreak matters: a report that reorders between identical
 * runs is a report you cannot diff.
 */
export function tally<T extends string>(items: Iterable<T>): { key: T; count: number }[] {
  const counts = new Map<T, number>();
  for (const item of items) {
    counts.set(item, (counts.get(item) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => (b.count - a.count) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** Buckets samples into a fixed-width histogram for the damage-taken distribution. */
export function histogram(
  samples: readonly number[],
  bucketWidth: number,
): { from: number; to: number; count: number }[] {
  if (bucketWidth <= 0) throw new Error('histogram() needs a positive bucket width');
  if (samples.length === 0) return [];

  const max = Math.max(...samples);
  const min = Math.min(...samples);
  const firstBucket = Math.floor(min / bucketWidth);
  const lastBucket = Math.floor(max / bucketWidth);

  const buckets = Array.from({ length: lastBucket - firstBucket + 1 }, (_, index) => ({
    from: (firstBucket + index) * bucketWidth,
    to: (firstBucket + index + 1) * bucketWidth,
    count: 0,
  }));
  for (const sample of samples) {
    const bucket = buckets[Math.floor(sample / bucketWidth) - firstBucket];
    if (bucket !== undefined) bucket.count += 1;
  }
  return buckets;
}

/** Formats a ratio as a percentage with one decimal, e.g. 0.1834 -> "18.3%". */
export function asPercent(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}
