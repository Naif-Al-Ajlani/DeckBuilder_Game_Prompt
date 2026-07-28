/**
 * Status effect behavior.
 *
 * The ids live in the content schema; what they *do* lives here, in code. A
 * status is behavior, not data, and trying to express "takes 50% more damage"
 * in JSON is how a content pipeline turns into a scripting language.
 *
 * See THEME.md for the naming.
 */

import type { StatusId } from './content/schema';
import type { StatusStacks } from './types';

export interface StatusDefinition {
  readonly id: StatusId;
  readonly name: string;
  readonly description: string;
  readonly kind: 'buff' | 'debuff';
  /** Loses one stack at the end of the owner's turn. */
  readonly decays: boolean;
  /** Does something at the start of the owner's turn. */
  readonly ticks: boolean;
}

export const STATUS_DEFINITIONS: Record<StatusId, StatusDefinition> = {
  authority: {
    id: 'authority',
    name: 'Authority',
    description: 'Deals 1 more damage per stack.',
    kind: 'buff',
    decays: false,
    ticks: false,
  },
  diligence: {
    id: 'diligence',
    name: 'Diligence',
    description: 'Gains 1 more Stay per stack.',
    kind: 'buff',
    decays: false,
    ticks: false,
  },
  liable: {
    id: 'liable',
    name: 'Liable',
    description: 'Takes 50% more damage.',
    kind: 'debuff',
    decays: true,
    ticks: false,
  },
  discredited: {
    id: 'discredited',
    name: 'Discredited',
    description: 'Deals 25% less damage.',
    kind: 'debuff',
    decays: true,
    ticks: false,
  },
  interest: {
    id: 'interest',
    name: 'Interest',
    description: 'At the start of its turn, lose Standing equal to Interest, then lose 1 Interest.',
    kind: 'debuff',
    decays: false,
    ticks: true,
  },
};

export function statusDefinition(id: StatusId): StatusDefinition {
  return STATUS_DEFINITIONS[id];
}

export function stacksOf(statuses: StatusStacks, id: StatusId): number {
  return statuses[id] ?? 0;
}

/**
 * The damage formula, in one place.
 *
 * Order matters and is fixed: base, then Authority, then the attacker's
 * Discredited, then the defender's Liable. Each multiplier floors before the
 * next applies, which is why 6 damage with both Discredited and Liable is 6 ->
 * floor(4.5)=4 -> floor(6)=6, not floor(6 * 0.75 * 1.5)=6. Both happen to land
 * on 6 here; they diverge at other numbers, so the order is asserted in tests.
 */
export function computeDamage(
  base: number,
  attacker: StatusStacks,
  defender: StatusStacks,
): number {
  let amount = base + stacksOf(attacker, 'authority');
  if (amount < 0) amount = 0;
  if (stacksOf(attacker, 'discredited') > 0) {
    amount = Math.floor(amount * 0.75);
  }
  if (stacksOf(defender, 'liable') > 0) {
    amount = Math.floor(amount * 1.5);
  }
  return Math.max(0, amount);
}

/** Stay gained, after Diligence. */
export function computeBlock(base: number, gainer: StatusStacks): number {
  return Math.max(0, base + stacksOf(gainer, 'diligence'));
}

/**
 * Adds stacks, dropping the key entirely when it reaches zero so that two
 * states that mean the same thing compare equal.
 */
export function addStacks(statuses: StatusStacks, id: StatusId, delta: number): void {
  const next = stacksOf(statuses, id) + delta;
  if (next <= 0) {
    delete statuses[id];
  } else {
    statuses[id] = next;
  }
}

/** The status ids on a combatant, in a fixed order so the UI never reshuffles chips. */
export function orderedStatusIds(statuses: StatusStacks): StatusId[] {
  const order: StatusId[] = ['authority', 'diligence', 'interest', 'liable', 'discredited'];
  return order.filter((id) => stacksOf(statuses, id) > 0);
}
