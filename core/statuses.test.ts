import { describe, expect, it } from 'vitest';
import {
  addStacks,
  computeBlock,
  computeDamage,
  orderedStatusIds,
  stacksOf,
  STATUS_DEFINITIONS,
  statusDefinition,
} from './statuses';
import { STATUS_EFFECTS } from './content/schema';
import type { StatusStacks } from './types';

describe('status definitions', () => {
  it('defines every status in the schema', () => {
    for (const id of STATUS_EFFECTS) {
      expect(statusDefinition(id).id).toBe(id);
    }
  });

  it('defines nothing the schema does not know about', () => {
    expect(Object.keys(STATUS_DEFINITIONS).sort()).toEqual([...STATUS_EFFECTS].sort());
  });

  it('gives every status a name and a description', () => {
    for (const id of STATUS_EFFECTS) {
      expect(statusDefinition(id).name.length).toBeGreaterThan(0);
      expect(statusDefinition(id).description.length).toBeGreaterThan(0);
    }
  });
});

describe('computeDamage', () => {
  it('passes damage through untouched with no statuses', () => {
    expect(computeDamage(6, {}, {})).toBe(6);
  });

  it('adds Authority', () => {
    expect(computeDamage(6, { authority: 3 }, {})).toBe(9);
  });

  it('applies Discredited as a 25% cut, rounded down', () => {
    expect(computeDamage(6, { discredited: 1 }, {})).toBe(4); // floor(4.5)
    expect(computeDamage(10, { discredited: 1 }, {})).toBe(7); // floor(7.5)
  });

  it('does not stack Discredited past its first stack', () => {
    expect(computeDamage(10, { discredited: 1 }, {})).toBe(
      computeDamage(10, { discredited: 5 }, {}),
    );
  });

  it('applies Liable as a 50% increase, rounded down', () => {
    expect(computeDamage(6, {}, { liable: 1 })).toBe(9);
    expect(computeDamage(7, {}, { liable: 1 })).toBe(10); // floor(10.5)
  });

  it('applies Authority before the multipliers', () => {
    // (6 + 2) * 1.5 = 12, not 6 * 1.5 + 2 = 11.
    expect(computeDamage(6, { authority: 2 }, { liable: 1 })).toBe(12);
  });

  it('applies Discredited before Liable, flooring between them', () => {
    // 10 -> floor(7.5) = 7 -> floor(10.5) = 10.
    // The other order would give floor(15 * 0.75) = 11, so the order is load-bearing.
    expect(computeDamage(10, { discredited: 1 }, { liable: 1 })).toBe(10);
  });

  it('never returns a negative number', () => {
    expect(computeDamage(0, {}, {})).toBe(0);
    expect(computeDamage(1, { discredited: 1 }, {})).toBe(0);
  });
});

describe('computeBlock', () => {
  it('passes Stay through untouched with no statuses', () => {
    expect(computeBlock(5, {})).toBe(5);
  });

  it('adds Diligence', () => {
    expect(computeBlock(5, { diligence: 2 })).toBe(7);
  });

  it('never returns a negative number', () => {
    expect(computeBlock(0, {})).toBe(0);
  });
});

describe('addStacks', () => {
  it('adds and accumulates', () => {
    const statuses: StatusStacks = {};
    addStacks(statuses, 'authority', 2);
    addStacks(statuses, 'authority', 3);
    expect(stacksOf(statuses, 'authority')).toBe(5);
  });

  it('removes the key entirely at zero, so equal states compare equal', () => {
    const statuses: StatusStacks = {};
    addStacks(statuses, 'liable', 2);
    addStacks(statuses, 'liable', -2);
    expect(statuses).toEqual({});
    expect('liable' in statuses).toBe(false);
  });

  it('does not go negative', () => {
    const statuses: StatusStacks = {};
    addStacks(statuses, 'liable', 1);
    addStacks(statuses, 'liable', -5);
    expect(stacksOf(statuses, 'liable')).toBe(0);
  });
});

describe('orderedStatusIds', () => {
  it('returns a fixed order regardless of insertion order, so chips never reshuffle', () => {
    const a: StatusStacks = { discredited: 1, authority: 1, interest: 1 };
    const b: StatusStacks = { interest: 1, discredited: 1, authority: 1 };
    expect(orderedStatusIds(a)).toEqual(orderedStatusIds(b));
    expect(orderedStatusIds(a)).toEqual(['authority', 'interest', 'discredited']);
  });

  it('omits statuses at zero stacks', () => {
    expect(orderedStatusIds({})).toEqual([]);
  });
});
