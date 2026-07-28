/**
 * Enemy intent selection.
 *
 * The feel target this serves: *every enemy telegraphs its next action before I
 * act*. So an intent is chosen at the start of the case and again the moment an
 * enemy finishes acting — never during the player's turn, and never hidden.
 *
 * Selection is a seeded weighted roll with one constraint: `maxInARow`, which
 * stops an enemy grinding the same action until the fight is boring. That is
 * why enemy state tracks its last action and a run length.
 */

import { pickWeighted, type Draw, type RngState } from './rng';
import { computeDamage, stacksOf } from './statuses';
import type { CombatState, EnemyCombatant } from './types';
import type { Enemy, EnemyAction, EnemyActionKind } from './content/schema';

/**
 * Picks what this enemy will do next.
 *
 * A scripted `firstAction` makes the opening turn of a fight designed rather
 * than rolled, which matters because the first turn is where a player learns
 * what the enemy is.
 */
export function chooseAction(
  rng: RngState,
  enemy: Enemy,
  state: Pick<EnemyCombatant, 'lastActionId' | 'sameActionCount'>,
): Draw<string> {
  if (state.lastActionId === null && enemy.firstAction !== undefined) {
    return { value: enemy.firstAction, rng };
  }

  const eligible = enemy.actions.filter((action) => {
    if (action.maxInARow === undefined) return true;
    if (action.id !== state.lastActionId) return true;
    return state.sameActionCount < action.maxInARow;
  });

  // Every action blocked by its own repeat limit: fall back to the full list
  // rather than leaving the enemy with nothing to do.
  const pool = eligible.length > 0 ? eligible : enemy.actions;
  const picked = pickWeighted(rng, pool, (action) => action.weight);
  return { value: picked.value.id, rng: picked.rng };
}

export function requireAction(enemy: Enemy, actionId: string): EnemyAction {
  const action = enemy.actions.find((candidate) => candidate.id === actionId);
  if (action === undefined) {
    throw new Error(`Enemy "${enemy.id}" has no action "${actionId}"`);
  }
  return action;
}

/**
 * What the player sees above an enemy.
 *
 * Damage is computed live from current state rather than stored when the intent
 * was chosen, so applying Discredited to an enemy updates the number it is
 * showing immediately. A telegraph that goes stale is worse than no telegraph.
 */
export interface Telegraph {
  readonly actionId: string;
  readonly name: string;
  readonly kind: EnemyActionKind;
  /** Damage per hit, after Authority, Discredited and the player's Liable. */
  readonly damage: number | null;
  readonly hits: number;
  /** Stay the enemy will gain, after its Diligence. */
  readonly block: number | null;
  readonly text: string;
}

export function describeIntent(
  combat: CombatState,
  enemyState: EnemyCombatant,
  enemy: Enemy,
): Telegraph | null {
  if (enemyState.intentActionId === null || enemyState.hp <= 0) return null;

  const action = requireAction(enemy, enemyState.intentActionId);
  const player = combat.player;

  let damage: number | null = null;
  let hits = 1;
  let block: number | null = null;

  for (const effect of action.effects) {
    if (effect.kind === 'damage') {
      damage = computeDamage(effect.amount, enemyState.statuses, player.statuses);
      hits = effect.times;
    }
    if (effect.kind === 'block') {
      block = effect.amount + stacksOf(enemyState.statuses, 'diligence');
    }
  }

  const text =
    damage !== null
      ? hits > 1
        ? `${action.name}: ${damage} x${hits}`
        : `${action.name}: ${damage}`
      : block !== null
        ? `${action.name}: ${block} Stay`
        : action.name;

  return { actionId: action.id, name: action.name, kind: action.kind, damage, hits, block, text };
}

/** Every live telegraph, for the UI and for tests that assert what was shown. */
export function describeAllIntents(
  combat: CombatState,
  lookup: (enemyId: string) => Enemy,
): (Telegraph | null)[] {
  return combat.enemies
    .filter((enemyState) => enemyState.hp > 0)
    .map((enemyState) => describeIntent(combat, enemyState, lookup(enemyState.enemyId)));
}
