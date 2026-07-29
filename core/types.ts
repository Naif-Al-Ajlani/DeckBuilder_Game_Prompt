/**
 * The shape of game state.
 *
 * Everything here is plain serializable data — objects, arrays, numbers,
 * strings. No class instances, no functions, no Maps, no Dates. That is what
 * makes a save `JSON.stringify(state)`, a crash recovery a reload, and a replay
 * a seed plus a list of intents.
 *
 * The only way any of this changes is `applyIntent(state, intent) => state`.
 * There is no second path.
 */

import type { RngState } from './rng';
import type { EnemySilhouette, StatusId } from './content/schema';

/** Stable within a single case. "player", or "enemy-0", "enemy-1", ... */
export type CombatantId = string;

export const PLAYER_ID: CombatantId = 'player';

/** Status stacks. Only non-zero entries are kept, so state stays small and diffable. */
export type StatusStacks = Partial<Record<StatusId, number>>;

export interface Combatant {
  readonly id: CombatantId;
  readonly name: string;
  /** Standing. */
  readonly hp: number;
  readonly maxHp: number;
  /** Stay. Absorbs damage, cleared at the start of the owner's turn. */
  readonly block: number;
  readonly statuses: StatusStacks;
}

export interface EnemyCombatant extends Combatant {
  /** Content id, e.g. "petitioner". */
  readonly enemyId: string;
  readonly silhouette: EnemySilhouette;
  readonly color: string;
  /**
   * The action this enemy will take on its next turn. Chosen before the player
   * acts and never hidden — every enemy telegraphs.
   */
  readonly intentActionId: string | null;
  /** Drives `maxInARow`, so an enemy cannot grind the same action forever. */
  readonly lastActionId: string | null;
  readonly sameActionCount: number;
}

/**
 * A specific copy of a card. Two Levies in a deck are two instances with the
 * same cardId and different uids, so upgrading one does not upgrade the other
 * and the UI has a stable key to animate against.
 */
export interface CardInstance {
  readonly uid: string;
  readonly cardId: string;
  readonly upgraded: boolean;
}

export type CombatPhase = 'player' | 'enemy' | 'won' | 'lost';

export interface CombatState {
  readonly encounterId: string;
  readonly turn: number;
  readonly phase: CombatPhase;
  /** Hours available right now. */
  readonly energy: number;
  /** Hours restored at the start of each of the player's turns. */
  readonly energyPerTurn: number;
  readonly player: Combatant;
  readonly enemies: readonly EnemyCombatant[];
  readonly hand: readonly CardInstance[];
  /** Draw pile. Index 0 is the top. */
  readonly docket: readonly CardInstance[];
  readonly filed: readonly CardInstance[];
  readonly expunged: readonly CardInstance[];
  readonly handLimit: number;
  readonly cardsPerTurn: number;
  readonly log: readonly LogEntry[];
}

/**
 * A record of what happened, in order.
 *
 * The UI animates from this rather than diffing two states, and tests assert
 * against it. Capped at LOG_LIMIT (see core/effects.ts): it is deep-cloned on
 * every intent, so an unbounded log makes a long fight quadratic.
 */
export interface LogEntry {
  readonly turn: number;
  readonly kind: LogKind;
  /** Plain language, used by the UI and to make a failing test readable. */
  readonly text: string;
  readonly actor?: CombatantId;
  readonly target?: CombatantId;
  readonly amount?: number;
}

export type LogKind =
  | 'combatStart'
  | 'turnStart'
  | 'cardPlayed'
  | 'damage'
  | 'block'
  | 'status'
  | 'draw'
  | 'energy'
  | 'shuffle'
  | 'death'
  | 'enemyAction'
  | 'turnEnd'
  | 'victory'
  | 'defeat';

export interface GameState {
  /** The seed the run started from. Never changes; used to identify a run. */
  readonly seed: RngState;
  /** The live generator state. Advances as the run draws from it. */
  readonly rng: RngState;
  readonly combat: CombatState | null;
  /** Bumped when the save format changes, so old saves can be detected. */
  readonly version: number;
  /** Monotonic counter behind every CardInstance uid. Keeps uids unique and deterministic. */
  readonly nextUid: number;
}

/**
 * Everything the player can do. The only input to `applyIntent`.
 *
 * An intent names a card by uid rather than by hand position, so a UI that
 * re-sorts the hand cannot desync from the rules.
 */
export type Intent =
  | {
      readonly type: 'startCombat';
      readonly encounterId: string;
      readonly characterId: string;
      /** The deck as it stands right now. It evolves across a run, so it is passed in. */
      readonly deck: readonly string[];
      /**
       * Standing to start on. Omit for full. Standing carries between cases in a
       * run, so the fight engine must not assume every case starts at full.
       */
      readonly startingHp?: number;
    }
  | { readonly type: 'playCard'; readonly uid: string; readonly targetId?: CombatantId }
  | { readonly type: 'endTurn' };

/** Raised when an intent cannot legally be applied. Never thrown for a rules outcome. */
export class IllegalIntentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalIntentError';
  }
}
