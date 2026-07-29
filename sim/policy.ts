/**
 * Bot policies.
 *
 * A policy looks at a combat state and says what to do next. It is the only
 * thing the harness swaps out, so a new bot is a new file and nothing else
 * changes.
 *
 * **A policy has its own generator.** It never draws from the game's RNG. If a
 * random bot pulled from `state.rng`, its coin flips would shift every shuffle
 * and every enemy intent downstream, so the same seed would produce a different
 * *game* depending on who was playing it. Keeping the two streams separate is
 * what lets you replay one seed against two different bots and compare them
 * fairly.
 */

import { faceOf } from '../core/combat';
import { computeDamage } from '../core/statuses';
import { nextInt, type RngState } from '../core/rng';
import { PLAYER_ID } from '../core/types';
import type { CombatState, EnemyCombatant, Intent, StatusStacks } from '../core/types';
import type { ContentDatabase } from '../core/content/database';
import { requireCard } from '../core/content/database';
import type { Card } from '../core/content/schema';

export interface PolicyContext {
  readonly combat: CombatState;
  readonly db: ContentDatabase;
  /** The policy's own generator. Separate from the game's, on purpose. */
  readonly rng: RngState;
}

export interface PolicyDecision {
  /** playCard or endTurn. A policy never starts or ends a case. */
  readonly intent: Extract<Intent, { type: 'playCard' } | { type: 'endTurn' }>;
  readonly rng: RngState;
}

export interface Policy {
  readonly name: string;
  readonly description: string;
  decide(ctx: PolicyContext): PolicyDecision;
}

/** One legal option: a card the player can afford, with its target already picked. */
export interface Option {
  readonly uid: string;
  readonly card: Card;
  readonly upgraded: boolean;
  readonly cost: number;
  readonly targetId: string | undefined;
  /** Damage this play would actually deal, after every status on both sides. */
  readonly damage: number;
  /** Stay this play would actually gain. */
  readonly block: number;
}

export function livingEnemiesOf(combat: CombatState): readonly EnemyCombatant[] {
  return combat.enemies.filter((enemy) => enemy.hp > 0);
}

/**
 * What a card would do right now, in real numbers.
 *
 * Runs the same status math the engine uses, so a bot's idea of "highest
 * damage" matches what the rules will actually produce — including Authority,
 * Discredited and the target's Liable.
 */
function evaluate(
  card: Card,
  upgraded: boolean,
  attacker: StatusStacks,
  defender: StatusStacks,
): { damage: number; block: number } {
  let damage = 0;
  let block = 0;
  for (const effect of faceOf(card, upgraded).effects) {
    if (effect.kind === 'damage') {
      damage += computeDamage(effect.amount, attacker, defender) * effect.times;
    }
    if (effect.kind === 'block') {
      block += effect.amount;
    }
  }
  return { damage, block };
}

/**
 * Every legal play available right now.
 *
 * Targeted cards aim at the living enemy with the least Standing: killing
 * something is worth more than spreading damage, because a dead enemy stops
 * hitting back. Both shipped policies use this, so they differ in *what* they
 * play rather than in who they hit.
 */
export function legalOptions(combat: CombatState, db: ContentDatabase): Option[] {
  if (combat.phase !== 'player') return [];

  const alive = livingEnemiesOf(combat);
  const weakest = alive.reduce<EnemyCombatant | undefined>(
    (best, enemy) => (best === undefined || enemy.hp < best.hp ? enemy : best),
    undefined,
  );

  const options: Option[] = [];
  for (const instance of combat.hand) {
    const card = requireCard(db, instance.cardId);
    const face = faceOf(card, instance.upgraded);
    if (face.cost > combat.energy) continue;

    const needsTarget = card.targeting === 'enemy';
    if (needsTarget && weakest === undefined) continue;

    const defender = needsTarget ? (weakest as EnemyCombatant).statuses : {};
    const { damage, block } = evaluate(card, instance.upgraded, combat.player.statuses, defender);

    options.push({
      uid: instance.uid,
      card,
      upgraded: instance.upgraded,
      cost: face.cost,
      targetId: needsTarget ? (weakest as EnemyCombatant).id : undefined,
      damage,
      block,
    });
  }
  return options;
}

function toIntent(option: Option): Extract<Intent, { type: 'playCard' }> {
  return option.targetId === undefined
    ? { type: 'playCard', uid: option.uid }
    : { type: 'playCard', uid: option.uid, targetId: option.targetId };
}

const END_TURN = { type: 'endTurn' } as const;

/**
 * Plays uniformly at random from everything legal, including ending the turn.
 *
 * This is the floor. It is not meant to be good — it is meant to reach states a
 * sensible bot never would, which is where rules bugs hide. If the random bot
 * can crash the engine or wedge a fight, a player can too.
 */
export const randomPolicy: Policy = {
  name: 'random',
  description: 'Uniformly random among all legal plays, including ending the turn.',
  decide({ combat, db, rng }) {
    const options = legalOptions(combat, db);
    if (options.length === 0) return { intent: END_TURN, rng };

    // Ending the turn is one more option, so the bot does not always empty its hand.
    const drawn = nextInt(rng, 0, options.length + 1);
    if (drawn.value === options.length) return { intent: END_TURN, rng: drawn.rng };
    return { intent: toIntent(options[drawn.value] as Option), rng: drawn.rng };
  },
};

/**
 * Plays the highest-damage affordable card.
 *
 * The brief specifies exactly that. Taken literally it never plays a defensive
 * card, which makes its win rate a measure of the deck's damage and nothing
 * else — so when no affordable card deals damage it falls back to the best
 * Stay, and then to anything else, before ending the turn. Ties break on the
 * cheaper card, so leftover Hours can still be spent.
 */
export const greedyPolicy: Policy = {
  name: 'greedy',
  description:
    'Highest-damage affordable card; falls back to the best Stay, then to any other play.',
  decide({ combat, db, rng }) {
    const options = legalOptions(combat, db);
    if (options.length === 0) return { intent: END_TURN, rng };

    const damaging = options.filter((option) => option.damage > 0);
    if (damaging.length > 0) {
      return { intent: toIntent(best(damaging, (option) => option.damage)), rng };
    }

    const blocking = options.filter((option) => option.block > 0);
    if (blocking.length > 0) {
      return { intent: toIntent(best(blocking, (option) => option.block)), rng };
    }

    return { intent: toIntent(best(options, (option) => -option.cost)), rng };
  },
};

/** Highest score wins; ties break on the cheaper card, then on uid for determinism. */
function best(options: readonly Option[], score: (option: Option) => number): Option {
  let winner = options[0] as Option;
  for (const option of options.slice(1)) {
    const delta = score(option) - score(winner);
    if (delta > 0) {
      winner = option;
    } else if (delta === 0) {
      if (option.cost < winner.cost) winner = option;
      else if (option.cost === winner.cost && option.uid < winner.uid) winner = option;
    }
  }
  return winner;
}

export const POLICIES: Record<string, Policy> = {
  random: randomPolicy,
  greedy: greedyPolicy,
};

export function requirePolicy(name: string): Policy {
  const policy = POLICIES[name];
  if (policy === undefined) {
    throw new Error(`Unknown policy "${name}". Available: ${Object.keys(POLICIES).join(', ')}`);
  }
  return policy;
}

export { PLAYER_ID };
