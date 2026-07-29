/**
 * applyIntent — the only way game state ever changes.
 *
 *     applyIntent(state: GameState, intent: Intent): GameState
 *
 * Immutable, no side effects, no I/O. That single signature buys saves, crash
 * recovery, replay, undo, and testability at once, which is why there is no
 * second path that mutates state directly no matter how convenient it would
 * look from the UI.
 *
 * Purity is achieved by cloning once at the top and mutating the clone. See
 * core/draft.ts for why, and tests/purity.test.ts for the proof.
 */

import { createCombat, endPlayerTurn, playCard } from './combat';
import { RESOLUTION_BUDGET, type ResolutionContext } from './effects';
import { deepClone, type Draft } from './draft';
import { IllegalIntentError, type GameState, type Intent } from './types';
import type { ContentDatabase } from './content/database';
import type { RngState } from './rng';

/** Bumped when the shape of a save changes. */
export const SAVE_VERSION = 1;

export function createGameState(seed: RngState): GameState {
  return { seed, rng: seed, combat: null, version: SAVE_VERSION, nextUid: 0 };
}

export function applyIntent(state: GameState, intent: Intent, db: ContentDatabase): GameState {
  const draft = deepClone(state) as Draft<GameState>;

  switch (intent.type) {
    case 'startCombat': {
      if (draft.combat !== null && draft.combat.phase !== 'won' && draft.combat.phase !== 'lost') {
        throw new IllegalIntentError('A case is already in progress');
      }
      const uids = { next: draft.nextUid };
      const created = createCombat(
        db,
        intent.encounterId,
        intent.deck,
        intent.characterId,
        draft.rng,
        uids,
        intent.startingHp,
      );
      draft.combat = created.combat;
      draft.rng = created.rng;
      draft.nextUid = uids.next;
      return draft as GameState;
    }

    case 'playCard': {
      const ctx = requireCombatContext(draft);
      playCard(ctx, db, intent.uid, intent.targetId);
      draft.rng = ctx.rng;
      return draft as GameState;
    }

    case 'endTurn': {
      const ctx = requireCombatContext(draft);
      endPlayerTurn(ctx, db);
      draft.rng = ctx.rng;
      return draft as GameState;
    }
  }
}

function requireCombatContext(draft: Draft<GameState>): ResolutionContext {
  if (draft.combat === null) {
    throw new IllegalIntentError('There is no case in progress');
  }
  return { combat: draft.combat, rng: draft.rng, budget: RESOLUTION_BUDGET };
}

/**
 * Replays a run from its seed and its intents.
 *
 * This is the determinism contract made executable: the same seed and the same
 * intent list must produce a byte-identical state. Used by tests, and it is
 * what makes a bug report reproducible from a save file.
 */
export function replay(
  seed: RngState,
  intents: readonly Intent[],
  db: ContentDatabase,
): GameState {
  let state = createGameState(seed);
  for (const intent of intents) {
    state = applyIntent(state, intent, db);
  }
  return state;
}
