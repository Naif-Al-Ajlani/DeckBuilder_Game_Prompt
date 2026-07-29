/**
 * The headless runner.
 *
 * Plays complete cases, and sequences of cases, with no UI and no clock. Every
 * source of variance is a seed, so any result the harness reports can be
 * replayed exactly by re-running that seed.
 *
 * Two hard limits exist so 10,000 runs cannot hang: a per-case turn cap and a
 * per-turn play cap. Hitting either is recorded as a distinct outcome rather
 * than swallowed — a bot that stalls is a finding, not a crash.
 */

import { applyIntent, createGameState } from '../core/intents';
import { seedFromString, type RngState } from '../core/rng';
import { IllegalIntentError } from '../core/types';
import type { GameState, Intent } from '../core/types';
import type { ContentDatabase } from '../core/content/database';
import { requireCharacter } from '../core/content/database';
import type { Policy } from './policy';

/** A case that needs more turns than this is stalled, not close. */
export const TURN_LIMIT = 100;
/** Hours are finite, so a turn that plays more cards than this is looping. */
export const PLAYS_PER_TURN_LIMIT = 60;

export type FightOutcome = 'won' | 'lost' | 'turnLimit';

export interface FightResult {
  readonly encounterId: string;
  readonly seed: RngState;
  readonly outcome: FightOutcome;
  readonly turns: number;
  readonly hpBefore: number;
  readonly hpAfter: number;
  readonly damageTaken: number;
  /** Card ids in the order they were played. */
  readonly cardsPlayed: readonly string[];
  /**
   * Intents the policy offered that the rules refused. Should always be zero;
   * anything else is a bug in a policy or in `legalOptions`, and the report
   * calls it out rather than hiding it.
   */
  readonly illegalIntents: number;
}

export interface RunResult {
  readonly seed: RngState;
  readonly outcome: 'cleared' | 'died' | 'stalled';
  /** How many cases were closed before the run ended. */
  readonly casesCleared: number;
  readonly fights: readonly FightResult[];
  readonly hpAtEnd: number;
  readonly totalTurns: number;
}

export interface FightOptions {
  readonly db: ContentDatabase;
  readonly policy: Policy;
  readonly encounterId: string;
  readonly characterId: string;
  readonly seed: RngState;
  readonly deck?: readonly string[];
  readonly startingHp?: number;
}

/** Plays one complete case and reports what happened. */
export function runFight(options: FightOptions): FightResult {
  const { db, policy, encounterId, characterId, seed } = options;
  const character = requireCharacter(db, characterId);
  const deck = options.deck ?? character.startingDeck;

  const startIntent: Intent = {
    type: 'startCombat',
    encounterId,
    characterId,
    deck,
    ...(options.startingHp === undefined ? {} : { startingHp: options.startingHp }),
  };

  let state: GameState = applyIntent(createGameState(seed), startIntent, db);
  // The policy's stream is derived from the run seed but kept separate, so the
  // same seed produces the same *game* no matter which bot is playing it.
  let policyRng: RngState = seedFromString(`policy:${seed}:${policy.name}`);

  const combatAtStart = state.combat;
  if (combatAtStart === null) throw new Error('startCombat produced no case');
  const hpBefore = combatAtStart.player.hp;

  const cardsPlayed: string[] = [];
  let illegalIntents = 0;

  for (let turn = 0; turn < TURN_LIMIT; turn += 1) {
    const combat = state.combat;
    if (combat === null) throw new Error('the case vanished mid-fight');
    if (combat.phase === 'won' || combat.phase === 'lost') break;

    let endedTurn = false;
    for (let play = 0; play < PLAYS_PER_TURN_LIMIT; play += 1) {
      const current = state.combat;
      if (current === null || current.phase !== 'player') break;

      const decision = policy.decide({ combat: current, db, rng: policyRng });
      policyRng = decision.rng;

      const chosen = decision.intent;
      if (chosen.type === 'endTurn') {
        state = applyIntent(state, chosen, db);
        endedTurn = true;
        break;
      }

      const played = current.hand.find((instance) => instance.uid === chosen.uid);
      try {
        state = applyIntent(state, chosen, db);
        if (played !== undefined) cardsPlayed.push(played.cardId);
      } catch (error) {
        if (!(error instanceof IllegalIntentError)) throw error;
        // Do not let one bad suggestion stall the whole run, but do count it.
        illegalIntents += 1;
        state = applyIntent(state, { type: 'endTurn' }, db);
        endedTurn = true;
        break;
      }
    }

    // The play cap was hit without the policy choosing to stop.
    if (!endedTurn) {
      const current = state.combat;
      if (current !== null && current.phase === 'player') {
        state = applyIntent(state, { type: 'endTurn' }, db);
      }
    }
  }

  const combat = state.combat;
  if (combat === null) throw new Error('the case vanished before it finished');

  const outcome: FightOutcome =
    combat.phase === 'won' ? 'won' : combat.phase === 'lost' ? 'lost' : 'turnLimit';

  return {
    encounterId,
    seed,
    outcome,
    turns: combat.turn,
    hpBefore,
    hpAfter: combat.player.hp,
    damageTaken: hpBefore - combat.player.hp,
    cardsPlayed,
    illegalIntents,
  };
}

export interface RunOptions {
  readonly db: ContentDatabase;
  readonly policy: Policy;
  /** Cases played in order, Standing carrying between them. */
  readonly encounterIds: readonly string[];
  readonly characterId: string;
  readonly seed: RngState;
  readonly deck?: readonly string[];
}

/**
 * Plays a sequence of cases with Standing carrying over, which is as close to a
 * full run as the game gets before M4 adds the map, rewards and rest sites.
 *
 * It already answers the question that matters for balance: can the Auditor
 * survive several cases in a row on one pool of Standing.
 */
export function runGauntlet(options: RunOptions): RunResult {
  const { db, policy, encounterIds, characterId, seed } = options;
  const character = requireCharacter(db, characterId);
  const deck = options.deck ?? character.startingDeck;

  const fights: FightResult[] = [];
  let hp = character.maxHp;
  let totalTurns = 0;
  let casesCleared = 0;

  for (let index = 0; index < encounterIds.length; index += 1) {
    const encounterId = encounterIds[index] as string;
    // Each case gets its own seed derived from the run seed, so a single case
    // can be replayed in isolation from the report.
    const fightSeed = seedFromString(`${seed}:${index}:${encounterId}`);

    const result = runFight({
      db,
      policy,
      encounterId,
      characterId,
      seed: fightSeed,
      deck,
      startingHp: hp,
    });

    fights.push(result);
    hp = result.hpAfter;
    totalTurns += result.turns;

    if (result.outcome === 'won') {
      casesCleared += 1;
      continue;
    }
    return {
      seed,
      outcome: result.outcome === 'lost' ? 'died' : 'stalled',
      casesCleared,
      fights,
      hpAtEnd: hp,
      totalTurns,
    };
  }

  return { seed, outcome: 'cleared', casesCleared, fights, hpAtEnd: hp, totalTurns };
}
