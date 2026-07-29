/**
 * The effect resolution queue.
 *
 * Playing a card does not subtract Standing. It pushes effects onto this queue,
 * and the queue resolves them one at a time. Between "an effect is next" and
 * "the effect has happened" there is an interception point, which is where
 * statuses modify numbers today and where relics and enemy passives will hook
 * in at M4 without any card being rewritten.
 *
 * Two ordering rules, both deliberate:
 *
 * - Follow-up effects (an effect that spawns another) resolve *immediately*,
 *   before the rest of the queue. A retaliation should land before the next
 *   card effect, not after it.
 * - Nothing resolves once the case is decided. A dead enemy's retaliation does
 *   not kill the Auditor after victory.
 */

import { shuffle, type RngState } from './rng';
import { addStacks, computeBlock, computeDamage, statusDefinition } from './statuses';
import {
  PLAYER_ID,
  type CardInstance,
  type CombatState,
  type Combatant,
  type CombatantId,
  type EnemyCombatant,
  type LogEntry,
} from './types';
import type { Draft } from './draft';
import type { StatusId } from './content/schema';

/**
 * A unit of work in the queue. Concrete: every target is already resolved to a
 * combatant id, so nothing here has to ask "which enemy did they mean".
 */
export type Effect =
  | { kind: 'damage'; source: CombatantId; target: CombatantId; amount: number }
  | { kind: 'block'; target: CombatantId; amount: number }
  | {
      kind: 'applyStatus';
      source: CombatantId;
      target: CombatantId;
      status: StatusId;
      amount: number;
    }
  | { kind: 'draw'; amount: number }
  | { kind: 'gainEnergy'; amount: number }
  /** Ignores Stay. Interest ticking, and cards that cost Standing. */
  | { kind: 'loseHp'; target: CombatantId; amount: number };

export interface ResolutionContext {
  combat: Draft<CombatState>;
  rng: RngState;
  /** Guards against an effect loop wedging the sim harness. */
  budget: number;
}

/**
 * An effect that spawns effects, spawns effects that spawn effects... A relic
 * that retaliates against retaliation would loop forever and hang all 10,000
 * sim runs. This is the ceiling per resolution.
 */
export const RESOLUTION_BUDGET = 2000;

export class EffectLoopError extends Error {
  constructor(effect: Effect) {
    super(
      `Effect resolution exceeded ${RESOLUTION_BUDGET} steps while resolving "${effect.kind}". ` +
        `Something is spawning effects without terminating.`,
    );
    this.name = 'EffectLoopError';
  }
}

/**
 * The log is what the UI animates from and what tests read, but it is also part
 * of game state, which means it is deep-cloned on every single intent. Left
 * unbounded, a long fight makes every subsequent intent more expensive and a
 * 10,000-run simulation quadratic.
 *
 * Only the tail matters — nothing replays from the log, since a replay is the
 * seed plus the intents.
 */
export const LOG_LIMIT = 400;

export function pushLog(combat: Draft<CombatState>, entry: LogEntry): void {
  combat.log.push(entry);
  if (combat.log.length > LOG_LIMIT) {
    combat.log.splice(0, combat.log.length - LOG_LIMIT);
  }
}

function log(ctx: ResolutionContext, entry: Omit<LogEntry, 'turn'>): void {
  pushLog(ctx.combat, { turn: ctx.combat.turn, ...entry });
}

export function findCombatant(
  combat: Draft<CombatState>,
  id: CombatantId,
): Draft<Combatant> | Draft<EnemyCombatant> | undefined {
  if (id === PLAYER_ID) return combat.player;
  return combat.enemies.find((enemy) => enemy.id === id);
}

export function isAlive(combat: Draft<CombatState>, id: CombatantId): boolean {
  const combatant = findCombatant(combat, id);
  return combatant !== undefined && combatant.hp > 0;
}

export function livingEnemies(combat: Draft<CombatState>): Draft<EnemyCombatant>[] {
  return combat.enemies.filter((enemy) => enemy.hp > 0);
}

export function isDecided(combat: Draft<CombatState>): boolean {
  return combat.phase === 'won' || combat.phase === 'lost';
}

/**
 * Moves the top card of the docket into hand, shuffling the filed pile back in
 * when the docket runs out.
 *
 * Returns false when nothing could be drawn — both piles empty, or the hand is
 * full. Running out of cards is a legal state, not an error.
 */
function drawOne(ctx: ResolutionContext): boolean {
  const { combat } = ctx;

  if (combat.hand.length >= combat.handLimit) {
    log(ctx, { kind: 'draw', text: 'Hand is full.', amount: 0 });
    return false;
  }

  if (combat.docket.length === 0) {
    if (combat.filed.length === 0) {
      log(ctx, { kind: 'draw', text: 'Nothing left to draw.', amount: 0 });
      return false;
    }
    const shuffled = shuffle(ctx.rng, combat.filed);
    ctx.rng = shuffled.rng;
    combat.docket = shuffled.value as Draft<CardInstance>[];
    combat.filed = [];
    log(ctx, {
      kind: 'shuffle',
      text: `Shuffled ${combat.docket.length} filed cards back into the docket.`,
      amount: combat.docket.length,
    });
  }

  const card = combat.docket.shift();
  if (card === undefined) return false;
  combat.hand.push(card);
  return true;
}

export function drawCards(ctx: ResolutionContext, count: number): number {
  let drawn = 0;
  for (let i = 0; i < count; i += 1) {
    if (!drawOne(ctx)) break;
    drawn += 1;
  }
  if (drawn > 0) {
    log(ctx, { kind: 'draw', text: `Drew ${drawn} card${drawn === 1 ? '' : 's'}.`, amount: drawn });
  }
  return drawn;
}

function nameOf(combat: Draft<CombatState>, id: CombatantId): string {
  return findCombatant(combat, id)?.name ?? id;
}

/**
 * Applies one already-intercepted effect and returns any effects it spawned.
 *
 * This is the only function in the codebase that reduces Standing.
 */
function applyEffect(ctx: ResolutionContext, effect: Effect): Effect[] {
  const { combat } = ctx;

  switch (effect.kind) {
    case 'damage': {
      const target = findCombatant(combat, effect.target);
      if (target === undefined || target.hp <= 0) return [];

      const absorbed = Math.min(target.block, effect.amount);
      const throughToHp = effect.amount - absorbed;
      target.block -= absorbed;
      target.hp = Math.max(0, target.hp - throughToHp);

      log(ctx, {
        kind: 'damage',
        actor: effect.source,
        target: effect.target,
        amount: effect.amount,
        text:
          absorbed > 0
            ? `${nameOf(combat, effect.target)} takes ${throughToHp} damage (${absorbed} stayed).`
            : `${nameOf(combat, effect.target)} takes ${throughToHp} damage.`,
      });

      return checkDeath(ctx, effect.target);
    }

    case 'loseHp': {
      const target = findCombatant(combat, effect.target);
      if (target === undefined || target.hp <= 0) return [];
      target.hp = Math.max(0, target.hp - effect.amount);
      log(ctx, {
        kind: 'damage',
        target: effect.target,
        amount: effect.amount,
        text: `${nameOf(combat, effect.target)} loses ${effect.amount} Standing.`,
      });
      return checkDeath(ctx, effect.target);
    }

    case 'block': {
      const target = findCombatant(combat, effect.target);
      if (target === undefined || target.hp <= 0) return [];
      target.block += effect.amount;
      log(ctx, {
        kind: 'block',
        target: effect.target,
        amount: effect.amount,
        text: `${nameOf(combat, effect.target)} gains ${effect.amount} Stay.`,
      });
      return [];
    }

    case 'applyStatus': {
      const target = findCombatant(combat, effect.target);
      if (target === undefined || target.hp <= 0) return [];
      if (effect.amount === 0) return [];
      addStacks(target.statuses, effect.status, effect.amount);
      log(ctx, {
        kind: 'status',
        actor: effect.source,
        target: effect.target,
        amount: effect.amount,
        text: `${nameOf(combat, effect.target)} gains ${effect.amount} ${
          statusDefinition(effect.status).name
        }.`,
      });
      return [];
    }

    case 'draw': {
      drawCards(ctx, effect.amount);
      return [];
    }

    case 'gainEnergy': {
      combat.energy += effect.amount;
      log(ctx, {
        kind: 'energy',
        amount: effect.amount,
        text: `Gained ${effect.amount} Hour${effect.amount === 1 ? '' : 's'}.`,
      });
      return [];
    }
  }
}

/** Records a death and decides the case if that was the last one that mattered. */
function checkDeath(ctx: ResolutionContext, id: CombatantId): Effect[] {
  const { combat } = ctx;
  const combatant = findCombatant(combat, id);
  if (combatant === undefined || combatant.hp > 0) return [];

  log(ctx, { kind: 'death', target: id, text: `${combatant.name} is struck off.` });

  // A corpse must not keep telegraphing. Cleared here rather than on the enemy's
  // turn, because an enemy that dies during the player's turn never gets one.
  const deadEnemy = combat.enemies.find((enemy) => enemy.id === id);
  if (deadEnemy !== undefined) {
    deadEnemy.intentActionId = null;
    deadEnemy.block = 0;
  }

  if (id === PLAYER_ID) {
    combat.phase = 'lost';
    log(ctx, { kind: 'defeat', text: 'The Auditor is struck off.' });
  } else if (livingEnemies(combat).length === 0) {
    combat.phase = 'won';
    log(ctx, { kind: 'victory', text: 'Case closed.' });
  }
  return [];
}

/**
 * The interception point.
 *
 * Every effect passes through here before it applies. Statuses adjust numbers
 * today; relics and enemy passives join them at M4. Returning null cancels the
 * effect outright.
 */
function interceptEffect(ctx: ResolutionContext, effect: Effect): Effect | null {
  const { combat } = ctx;

  switch (effect.kind) {
    case 'damage': {
      const source = findCombatant(combat, effect.source);
      const target = findCombatant(combat, effect.target);
      if (target === undefined || target.hp <= 0) return null;
      const amount = computeDamage(effect.amount, source?.statuses ?? {}, target.statuses);
      return { ...effect, amount };
    }

    case 'block': {
      const target = findCombatant(combat, effect.target);
      if (target === undefined || target.hp <= 0) return null;
      return { ...effect, amount: computeBlock(effect.amount, target.statuses) };
    }

    default:
      return effect;
  }
}

/**
 * Resolves effects until the queue drains or the case is decided.
 *
 * Returns the advanced RNG state; callers thread it back into GameState.
 */
export function resolveEffects(ctx: ResolutionContext, effects: readonly Effect[]): void {
  const queue: Effect[] = [...effects];

  while (queue.length > 0) {
    if (isDecided(ctx.combat)) return;

    const effect = queue.shift() as Effect;

    ctx.budget -= 1;
    if (ctx.budget <= 0) throw new EffectLoopError(effect);

    const intercepted = interceptEffect(ctx, effect);
    if (intercepted === null) continue;

    // Follow-ups jump the queue so a reaction lands next to what caused it.
    const followUps = applyEffect(ctx, intercepted);
    if (followUps.length > 0) queue.unshift(...followUps);
  }
}

/** Start-of-turn ticks: Interest bites, then decays by one. */
export function tickStartOfTurn(ctx: ResolutionContext, id: CombatantId): void {
  const combatant = findCombatant(ctx.combat, id);
  if (combatant === undefined || combatant.hp <= 0) return;

  const interest = combatant.statuses.interest ?? 0;
  if (interest > 0) {
    resolveEffects(ctx, [{ kind: 'loseHp', target: id, amount: interest }]);
    const after = findCombatant(ctx.combat, id);
    if (after !== undefined) addStacks(after.statuses, 'interest', -1);
  }
}

/** End-of-turn decay: Liable and Discredited each lose a stack. */
export function tickEndOfTurn(ctx: ResolutionContext, id: CombatantId): void {
  const combatant = findCombatant(ctx.combat, id);
  if (combatant === undefined || combatant.hp <= 0) return;

  for (const statusId of Object.keys(combatant.statuses) as StatusId[]) {
    if (statusDefinition(statusId).decays) {
      addStacks(combatant.statuses, statusId, -1);
    }
  }
}
