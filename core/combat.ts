/**
 * Turn structure, piles, and card play.
 *
 * Everything here operates on a Draft — a private clone owned by `applyIntent`.
 * Nothing in this file is called from outside the engine, and nothing in it
 * touches the caller's state.
 *
 * Turn order, once, so it is written down somewhere:
 *
 *   Player turn start:  Stay clears, Interest bites, Hours refill, draw.
 *   Player acts:        any number of playCard intents.
 *   Player turn end:    hand is filed, Liable and Discredited decay.
 *   Enemy turn:         for each living enemy, in order — Stay clears,
 *                       Interest bites, it takes its telegraphed action, its
 *                       debuffs decay, and it picks its next intent.
 *   Then the next player turn begins.
 */

import { nextIntInclusive, pick, shuffle, type RngState } from './rng';
import { chooseAction, requireAction } from './enemyAi';
import {
  drawCards,
  findCombatant,
  pushLog,
  isDecided,
  livingEnemies,
  resolveEffects,
  tickEndOfTurn,
  tickStartOfTurn,
  RESOLUTION_BUDGET,
  type Effect,
  type ResolutionContext,
} from './effects';
import {
  IllegalIntentError,
  PLAYER_ID,
  type CardInstance,
  type CombatState,
  type CombatantId,
  type EnemyCombatant,
} from './types';
import type { Draft } from './draft';
import {
  requireCard,
  requireCharacter,
  requireEnemy,
  requireEncounter,
  type ContentDatabase,
} from './content/database';
import type { Card, CardEffect, EffectTarget } from './content/schema';

/** Threads the id counter through combat setup so uids stay deterministic. */
export interface UidSource {
  next: number;
}

function makeInstance(uids: UidSource, cardId: string, upgraded = false): Draft<CardInstance> {
  const uid = `c${uids.next}`;
  uids.next += 1;
  return { uid, cardId, upgraded };
}

function newContext(combat: Draft<CombatState>, rng: RngState): ResolutionContext {
  return { combat, rng, budget: RESOLUTION_BUDGET };
}

/**
 * The face of a card that is actually in play: base, or the upgrade's overrides
 * layered on top of it.
 */
export function faceOf(card: Card, upgraded: boolean): {
  name: string;
  cost: number;
  effects: readonly CardEffect[];
  text: string;
} {
  if (!upgraded) {
    return { name: card.name, cost: card.cost, effects: card.effects, text: card.text };
  }
  return {
    name: card.upgrade.name ?? `${card.name}+`,
    cost: card.upgrade.cost ?? card.cost,
    effects: card.upgrade.effects ?? card.effects,
    text: card.upgrade.text,
  };
}

/**
 * Turns a content effect, whose target is a role like "allEnemies", into
 * concrete effects whose targets are combatant ids.
 *
 * From an enemy's point of view "target" is the Auditor, so the same content
 * shape drives both sides.
 */
export function expandEffects(
  ctx: ResolutionContext,
  effects: readonly CardEffect[],
  actor: CombatantId,
  chosenTarget: CombatantId | undefined,
): Effect[] {
  const out: Effect[] = [];
  const actorIsPlayer = actor === PLAYER_ID;

  const resolveTargets = (role: EffectTarget): CombatantId[] => {
    switch (role) {
      case 'self':
        return [actor];
      case 'target':
        if (actorIsPlayer) return chosenTarget === undefined ? [] : [chosenTarget];
        return [PLAYER_ID];
      case 'allEnemies':
        if (actorIsPlayer) return livingEnemies(ctx.combat).map((enemy) => enemy.id);
        return [PLAYER_ID];
      case 'randomEnemy': {
        if (!actorIsPlayer) return [PLAYER_ID];
        const alive = livingEnemies(ctx.combat);
        if (alive.length === 0) return [];
        const picked = pick(ctx.rng, alive);
        ctx.rng = picked.rng;
        return [picked.value.id];
      }
      default:
        return [];
    }
  };

  for (const effect of effects) {
    switch (effect.kind) {
      case 'damage': {
        for (const target of resolveTargets(effect.target)) {
          // One effect per hit, so Stay is chewed through a hit at a time and
          // each hit is intercepted separately.
          for (let i = 0; i < effect.times; i += 1) {
            out.push({ kind: 'damage', source: actor, target, amount: effect.amount });
          }
        }
        break;
      }
      case 'block': {
        for (const target of resolveTargets(effect.target)) {
          out.push({ kind: 'block', target, amount: effect.amount });
        }
        break;
      }
      case 'applyStatus': {
        for (const target of resolveTargets(effect.target)) {
          out.push({
            kind: 'applyStatus',
            source: actor,
            target,
            status: effect.status,
            amount: effect.amount,
          });
        }
        break;
      }
      case 'loseHp': {
        for (const target of resolveTargets(effect.target)) {
          out.push({ kind: 'loseHp', target, amount: effect.amount });
        }
        break;
      }
      case 'draw': {
        if (actorIsPlayer) out.push({ kind: 'draw', amount: effect.amount });
        break;
      }
      case 'gainEnergy': {
        if (actorIsPlayer) out.push({ kind: 'gainEnergy', amount: effect.amount });
        break;
      }
    }
  }

  return out;
}

/** Builds the opening state of a case. */
export function createCombat(
  db: ContentDatabase,
  encounterId: string,
  deck: readonly string[],
  characterId: string,
  rng: RngState,
  uids: UidSource,
  startingHp?: number,
): { combat: Draft<CombatState>; rng: RngState } {
  const encounter = requireEncounter(db, encounterId);
  const character = requireCharacter(db, characterId);

  let current = rng;

  const enemies: Draft<EnemyCombatant>[] = encounter.enemies.map((enemyId, index) => {
    const enemy = requireEnemy(db, enemyId);
    const [minHp, maxHp] = enemy.hp;
    const rolled = nextIntInclusive(current, minHp, maxHp);
    current = rolled.rng;
    return {
      id: `enemy-${index}`,
      enemyId,
      // Two of the same enemy need distinguishing names, or the log is unreadable.
      name:
        encounter.enemies.filter((id) => id === enemyId).length > 1
          ? `${enemy.name} ${encounter.enemies.slice(0, index + 1).filter((id) => id === enemyId).length}`
          : enemy.name,
      hp: rolled.value,
      maxHp: rolled.value,
      block: 0,
      statuses: {},
      silhouette: enemy.silhouette,
      color: enemy.color,
      intentActionId: null,
      lastActionId: null,
      sameActionCount: 0,
    };
  });

  const instances = deck.map((cardId) => makeInstance(uids, cardId));
  const shuffled = shuffle(current, instances);
  current = shuffled.rng;

  const combat: Draft<CombatState> = {
    encounterId,
    turn: 1,
    phase: 'player',
    energy: 0,
    energyPerTurn: character.energyPerTurn,
    player: {
      id: PLAYER_ID,
      name: character.name,
      hp:
        startingHp === undefined
          ? character.maxHp
          : Math.max(1, Math.min(startingHp, character.maxHp)),
      maxHp: character.maxHp,
      block: 0,
      statuses: {},
    },
    enemies,
    hand: [],
    docket: shuffled.value,
    filed: [],
    expunged: [],
    handLimit: character.handLimit,
    cardsPerTurn: character.cardsPerTurn,
    log: [
      {
        turn: 1,
        kind: 'combatStart',
        text: `${encounter.name}.`,
      },
    ],
  };

  const ctx = newContext(combat, current);

  // Intents are chosen before the player can act. Always.
  for (const enemyState of combat.enemies) {
    chooseNextIntent(ctx, db, enemyState);
  }

  beginPlayerTurn(ctx, db);

  return { combat, rng: ctx.rng };
}

function chooseNextIntent(
  ctx: ResolutionContext,
  db: ContentDatabase,
  enemyState: Draft<EnemyCombatant>,
): void {
  if (enemyState.hp <= 0) {
    enemyState.intentActionId = null;
    return;
  }
  const enemy = requireEnemy(db, enemyState.enemyId);
  const chosen = chooseAction(ctx.rng, enemy, enemyState);
  ctx.rng = chosen.rng;
  enemyState.intentActionId = chosen.value;
}

export function beginPlayerTurn(ctx: ResolutionContext, db: ContentDatabase): void {
  const { combat } = ctx;
  if (isDecided(combat)) return;

  combat.phase = 'player';
  combat.player.block = 0;
  pushLog(combat, {
    turn: combat.turn,
    kind: 'turnStart',
    text: `Turn ${combat.turn}.`,
    actor: PLAYER_ID,
  });

  tickStartOfTurn(ctx, PLAYER_ID);
  if (isDecided(combat)) return;

  combat.energy = combat.energyPerTurn;
  drawCards(ctx, combat.cardsPerTurn);
  void db;
}

/**
 * Plays a card from hand.
 *
 * The card leaves hand before its effects resolve and lands in the filed pile
 * after, so a card that draws cards can never draw itself.
 */
export function playCard(
  ctx: ResolutionContext,
  db: ContentDatabase,
  uid: string,
  targetId: CombatantId | undefined,
): void {
  const { combat } = ctx;

  if (combat.phase !== 'player') {
    throw new IllegalIntentError(`Cannot play a card during the ${combat.phase} phase`);
  }

  const handIndex = combat.hand.findIndex((instance) => instance.uid === uid);
  if (handIndex === -1) {
    throw new IllegalIntentError(`Card "${uid}" is not in hand`);
  }
  const instance = combat.hand[handIndex] as Draft<CardInstance>;
  const card = requireCard(db, instance.cardId);
  const face = faceOf(card, instance.upgraded);

  if (face.cost > combat.energy) {
    throw new IllegalIntentError(
      `${face.name} costs ${face.cost} Hour${face.cost === 1 ? '' : 's'} but only ${
        combat.energy
      } remain`,
    );
  }

  if (card.targeting === 'enemy') {
    if (targetId === undefined) {
      throw new IllegalIntentError(`${face.name} needs a target`);
    }
    const target = findCombatant(combat, targetId);
    if (target === undefined || targetId === PLAYER_ID) {
      throw new IllegalIntentError(`"${targetId}" is not an enemy in this case`);
    }
    if (target.hp <= 0) {
      throw new IllegalIntentError(`${target.name} is already struck off`);
    }
  }

  combat.energy -= face.cost;
  combat.hand.splice(handIndex, 1);
  pushLog(combat, {
    turn: combat.turn,
    kind: 'cardPlayed',
    actor: PLAYER_ID,
    target: targetId,
    text: `Played ${face.name}.`,
  });

  resolveEffects(ctx, expandEffects(ctx, face.effects, PLAYER_ID, targetId));

  // Powers are permanent for the case; they do not come back around.
  if (card.type === 'power') {
    combat.expunged.push(instance);
  } else {
    combat.filed.push(instance);
  }
}

export function endPlayerTurn(ctx: ResolutionContext, db: ContentDatabase): void {
  const { combat } = ctx;

  if (combat.phase !== 'player') {
    throw new IllegalIntentError(`Cannot end a turn during the ${combat.phase} phase`);
  }

  // The hand is filed before the enemies act.
  while (combat.hand.length > 0) {
    combat.filed.push(combat.hand.shift() as Draft<CardInstance>);
  }
  pushLog(combat, { turn: combat.turn, kind: 'turnEnd', actor: PLAYER_ID, text: 'Turn ended.' });

  tickEndOfTurn(ctx, PLAYER_ID);
  if (isDecided(combat)) return;

  combat.phase = 'enemy';
  runEnemyTurn(ctx, db);
  if (isDecided(combat)) return;

  combat.turn += 1;
  beginPlayerTurn(ctx, db);
}

function runEnemyTurn(ctx: ResolutionContext, db: ContentDatabase): void {
  const { combat } = ctx;

  for (const enemyState of combat.enemies) {
    if (isDecided(combat)) return;
    if (enemyState.hp <= 0) continue;

    enemyState.block = 0;
    tickStartOfTurn(ctx, enemyState.id);
    if (isDecided(combat) || enemyState.hp <= 0) continue;

    const actionId = enemyState.intentActionId;
    if (actionId !== null) {
      const enemy = requireEnemy(db, enemyState.enemyId);
      const action = requireAction(enemy, actionId);

      pushLog(combat, {
        turn: combat.turn,
        kind: 'enemyAction',
        actor: enemyState.id,
        text: `${enemyState.name} uses ${action.name}.`,
      });

      resolveEffects(ctx, expandEffects(ctx, action.effects, enemyState.id, PLAYER_ID));

      enemyState.sameActionCount = actionId === enemyState.lastActionId
        ? enemyState.sameActionCount + 1
        : 1;
      enemyState.lastActionId = actionId;
    }

    if (isDecided(combat)) return;
    tickEndOfTurn(ctx, enemyState.id);
    chooseNextIntent(ctx, db, enemyState);
  }
}

/** Exposed for the sim harness and tests: what can legally be played right now. */
export function playableCards(
  combat: CombatState,
  db: ContentDatabase,
): { uid: string; card: Card; cost: number }[] {
  if (combat.phase !== 'player') return [];
  return combat.hand
    .map((instance) => {
      const card = requireCard(db, instance.cardId);
      return { uid: instance.uid, card, cost: faceOf(card, instance.upgraded).cost };
    })
    .filter((entry) => entry.cost <= combat.energy);
}
