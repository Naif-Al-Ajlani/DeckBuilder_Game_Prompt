/**
 * Scripted fights: complete cases played to a decision, asserting the exact end
 * state.
 *
 * These are the tests that catch a rules regression that unit tests miss —
 * ordering bugs, a status decaying on the wrong turn, Stay clearing at the
 * wrong moment. Every number below is worked out by hand in the comments, so a
 * failure tells you which rule moved rather than just that a number changed.
 *
 * The fixtures in core/testing.ts pin every random input, so none of this
 * depends on a lucky seed.
 */

import { describe, expect, it } from 'vitest';
import { applyIntent, createGameState, replay } from './intents';
import { testDb } from './testing';
import type { CombatState, GameState, Intent } from './types';

const db = testDb();
const enemy0 = 'enemy-0';

function combatOf(state: GameState): CombatState {
  if (state.combat === null) throw new Error('expected a case in progress');
  return state.combat;
}

function startIntent(characterId: string, encounterId: string): Intent {
  const character = db.characters.get(characterId);
  if (character === undefined) throw new Error(`no test character "${characterId}"`);
  return { type: 'startCombat', encounterId, characterId, deck: character.startingDeck };
}

/** Plays a card by content id, so a script reads as the cards it plays. */
function play(state: GameState, cardId: string, targetId?: string): GameState {
  const instance = combatOf(state).hand.find((candidate) => candidate.cardId === cardId);
  if (instance === undefined) {
    throw new Error(
      `"${cardId}" is not in hand. Hand: ${combatOf(state)
        .hand.map((c) => c.cardId)
        .join(', ')}`,
    );
  }
  return applyIntent(state, { type: 'playCard', uid: instance.uid, targetId }, db);
}

const endTurn = (state: GameState): GameState => applyIntent(state, { type: 'endTurn' }, db);

// ---------------------------------------------------------------------------

describe('scripted fight 1: a clean win', () => {
  /**
   * Test Auditor (50 Standing, 3 Hours, draws 5) with ten identical 5-damage
   * strikes, against a Dummy (30 Standing, hits for 7).
   *
   * Turn 1: three strikes for 15. Dummy 30 -> 15. Dummy hits: Auditor 50 -> 43.
   * Turn 2: three strikes for 15. Dummy 15 -> 0, before it acts again.
   */
  function playIt(): GameState {
    let state = applyIntent(createGameState(1234), startIntent('t-auditor', 't-solo'), db);
    for (let i = 0; i < 3; i += 1) state = play(state, 't-strike', enemy0);
    state = endTurn(state);
    for (let i = 0; i < 3; i += 1) state = play(state, 't-strike', enemy0);
    return state;
  }

  it('ends in victory on turn 2', () => {
    const combat = combatOf(playIt());
    expect(combat.phase).toBe('won');
    expect(combat.turn).toBe(2);
  });

  it('leaves the Auditor on exactly 43 Standing', () => {
    // One Dummy hit of 7 got through, on turn 1 only.
    expect(combatOf(playIt()).player.hp).toBe(43);
  });

  it('leaves the Dummy on 0', () => {
    expect(combatOf(playIt()).enemies[0]?.hp).toBe(0);
  });

  it('accounts for every card', () => {
    const combat = combatOf(playIt());
    const total =
      combat.hand.length + combat.docket.length + combat.filed.length + combat.expunged.length;
    expect(total).toBe(10);
    expect(combat.filed).toHaveLength(8); // 6 played + 2 discarded at end of turn 1
    expect(combat.hand).toHaveLength(2);
  });

  it('records the case closing as the last thing that happened', () => {
    expect(combatOf(playIt()).log.at(-1)).toMatchObject({ kind: 'victory', turn: 2 });
  });
});

describe('scripted fight 2: a loss on schedule', () => {
  /**
   * Test Frail (15 Standing) against a Brute (100 Standing, hits for 8). The
   * Auditor cannot out-damage it and has no defense in the deck.
   *
   * Turn 1: 3 strikes, Brute 100 -> 85. Brute hits: 15 -> 7.
   * Turn 2: 3 strikes, Brute  85 -> 70. Brute hits:  7 -> 0. Struck off.
   */
  function playIt(): GameState {
    let state = applyIntent(createGameState(99), startIntent('t-frail', 't-brute-solo'), db);
    for (let i = 0; i < 3; i += 1) state = play(state, 't-strike', enemy0);
    state = endTurn(state);
    for (let i = 0; i < 3; i += 1) state = play(state, 't-strike', enemy0);
    state = endTurn(state);
    return state;
  }

  it('ends in defeat on turn 2', () => {
    const combat = combatOf(playIt());
    expect(combat.phase).toBe('lost');
    expect(combat.turn).toBe(2);
  });

  it('leaves the Auditor on exactly 0 Standing', () => {
    expect(combatOf(playIt()).player.hp).toBe(0);
  });

  it('leaves the Brute on exactly 70', () => {
    expect(combatOf(playIt()).enemies[0]?.hp).toBe(70);
  });

  it('does not start another player turn after the loss', () => {
    // The turn counter must not tick past the turn the player died on.
    expect(combatOf(playIt()).turn).toBe(2);
    expect(combatOf(playIt()).log.at(-1)?.kind).toBe('defeat');
  });
});

describe('scripted fight 3: statuses, the queue, and the whole vocabulary', () => {
  /**
   * Test Scripted (50 Standing, 9 Hours, draws its whole 10-card deck) against
   * a Brute (100 Standing, hits for 8).
   *
   * TURN 1 — plays Expose, Power, Strike, Multi, Cost, Guard, Poison, Weaken.
   *   Expose:  Brute gains 2 Liable.
   *   Power:   Auditor gains 2 Authority. Card goes to the expunged pile.
   *   Strike:  (5 + 2 Authority) = 7, Liable -> floor(10.5) = 10.  Brute 100 -> 90
   *   Multi:   3 hits of (3 + 2) = 5, Liable -> floor(7.5) = 7.    Brute  90 -> 69
   *   Cost:    (8 + 2) = 10, Liable -> 15.                         Brute  69 -> 54
   *            and the Auditor pays 3 Standing.                    Auditor 50 -> 47
   *   Guard:   Auditor gains 5 Stay.
   *   Poison:  Brute gains 3 Interest.
   *   Weaken:  Brute gains 2 Discredited.
   *   Hours spent: 7 of 9.
   *
   *   End of turn: 2 unplayed cards are filed. 7 played cards are filed. Power
   *   is expunged, so 9 cards are in the filed pile.
   *
   *   Brute's turn: Stay clears. Interest bites for 3 (ignores Stay).
   *                                                                Brute  54 -> 51
   *                 Interest decays 3 -> 2.
   *                 Hits for 8, Discredited -> floor(6) = 6. Auditor has 5 Stay,
   *                 so 1 gets through.                              Auditor 47 -> 46
   *                 Liable 2 -> 1, Discredited 2 -> 1.
   *
   * TURN 2 — the 9 filed cards are reshuffled and all drawn. Plays Strike, Multi, Cost.
   *   Strike:  (5 + 2) = 7, Liable -> floor(10.5) = 10.            Brute  51 -> 41
   *   Multi:   3 hits of 5, Liable -> 7 each.                      Brute  41 -> 20
   *   Cost:    10, Liable -> 15.                                   Brute  20 ->  5
   *            Auditor pays 3.                                     Auditor 46 -> 43
   *
   *   Brute's turn: Interest bites for 2.                          Brute   5 ->  3
   *                 Interest 2 -> 1.
   *                 Hits for 8, Discredited -> 6, no Stay.         Auditor 43 -> 37
   *                 Liable 1 -> 0, Discredited 1 -> 0.
   *
   * TURN 3 — Strike: (5 + 2) = 7, no Liable left.                  Brute   3 ->  0
   */
  function turnOne(): GameState {
    let state = applyIntent(createGameState(7), startIntent('t-scripted', 't-brute-solo'), db);
    state = play(state, 't-expose', enemy0);
    state = play(state, 't-power');
    state = play(state, 't-strike', enemy0);
    state = play(state, 't-multi', enemy0);
    state = play(state, 't-cost', enemy0);
    state = play(state, 't-guard');
    state = play(state, 't-poison', enemy0);
    state = play(state, 't-weaken', enemy0);
    return state;
  }

  it('applies Authority, then Liable, in that order', () => {
    const combat = combatOf(turnOne());
    expect(combat.enemies[0]?.hp).toBe(54);
    expect(combat.player.hp).toBe(47);
  });

  it('leaves 2 of 9 Hours after eight cards', () => {
    expect(combatOf(turnOne()).energy).toBe(2);
  });

  it('puts the power in the expunged pile and everything else in hand', () => {
    const combat = combatOf(turnOne());
    expect(combat.expunged.map((instance) => instance.cardId)).toEqual(['t-power']);
    expect(combat.hand).toHaveLength(2);
  });

  function afterEnemyTurnOne(): GameState {
    return endTurn(turnOne());
  }

  it('ticks Interest before the Brute acts, ignoring its Stay', () => {
    expect(combatOf(afterEnemyTurnOne()).enemies[0]?.hp).toBe(51);
  });

  it('decays Interest, Liable and Discredited by exactly one stack', () => {
    const enemy = combatOf(afterEnemyTurnOne()).enemies[0];
    expect(enemy?.statuses).toEqual({ interest: 2, liable: 1, discredited: 1 });
  });

  it('lets Stay absorb all but 1 of the Brute weakened hit', () => {
    expect(combatOf(afterEnemyTurnOne()).player.hp).toBe(46);
  });

  it('keeps Authority, which does not decay', () => {
    expect(combatOf(afterEnemyTurnOne()).player.statuses).toEqual({ authority: 2 });
  });

  it('reshuffles the filed pile and draws all 9 remaining cards', () => {
    const combat = combatOf(afterEnemyTurnOne());
    expect(combat.turn).toBe(2);
    expect(combat.hand).toHaveLength(9);
    expect(combat.docket).toHaveLength(0);
    expect(combat.energy).toBe(9);
  });

  function playToTheEnd(): GameState {
    let state = afterEnemyTurnOne();
    state = play(state, 't-strike', enemy0);
    state = play(state, 't-multi', enemy0);
    state = play(state, 't-cost', enemy0);
    state = endTurn(state);
    // Turn 3.
    state = play(state, 't-strike', enemy0);
    return state;
  }

  it('reaches turn 3 with the Brute on 3 and the Auditor on 37', () => {
    let state = afterEnemyTurnOne();
    state = play(state, 't-strike', enemy0);
    state = play(state, 't-multi', enemy0);
    state = play(state, 't-cost', enemy0);
    expect(combatOf(state).enemies[0]?.hp).toBe(5);
    state = endTurn(state);
    expect(combatOf(state).turn).toBe(3);
    expect(combatOf(state).enemies[0]?.hp).toBe(3);
    expect(combatOf(state).player.hp).toBe(37);
  });

  it('has let both debuffs expire by turn 3', () => {
    let state = afterEnemyTurnOne();
    state = play(state, 't-strike', enemy0);
    state = play(state, 't-multi', enemy0);
    state = play(state, 't-cost', enemy0);
    state = endTurn(state);
    expect(combatOf(state).enemies[0]?.statuses).toEqual({ interest: 1 });
  });

  it('ends in victory on turn 3 with the Auditor on 37', () => {
    const combat = combatOf(playToTheEnd());
    expect(combat.phase).toBe('won');
    expect(combat.turn).toBe(3);
    expect(combat.player.hp).toBe(37);
    expect(combat.enemies[0]?.hp).toBe(0);
  });
});

describe('scripted fight 4: two enemies, one dies early', () => {
  /**
   * Two Dummies (30 Standing each, 7 damage each). Kill the first outright on
   * turn 1, then confirm only the survivor acts.
   *
   * Expose: enemy-0 gains 2 Liable.
   * Multi:  3 hits of floor(3 * 1.5) = 4.   enemy-0 30 -> 18
   * Cost:   floor(8 * 1.5) = 12.            enemy-0 18 ->  6, Auditor 50 -> 47
   * Strike: floor(5 * 1.5) = 7.             enemy-0  6 ->  0
   * Enemy turn: only enemy-1 acts, for 7.   Auditor 47 -> 40
   */
  function playIt(): GameState {
    let state = applyIntent(createGameState(2026), startIntent('t-scripted', 't-duo'), db);
    state = play(state, 't-expose', enemy0);
    state = play(state, 't-multi', enemy0);
    state = play(state, 't-cost', enemy0);
    state = play(state, 't-strike', enemy0);
    return endTurn(state);
  }

  it('kills the first Dummy and leaves the second untouched', () => {
    const enemies = combatOf(playIt()).enemies;
    expect(enemies[0]?.hp).toBe(0);
    expect(enemies[1]?.hp).toBe(30);
  });

  it('only takes one hit, from the survivor', () => {
    expect(combatOf(playIt()).player.hp).toBe(40);
  });

  it('keeps the case going', () => {
    expect(combatOf(playIt()).phase).toBe('player');
    expect(combatOf(playIt()).turn).toBe(2);
  });

  it('stops telegraphing for the dead one', () => {
    const enemies = combatOf(playIt()).enemies;
    expect(enemies[0]?.intentActionId).toBeNull();
    expect(enemies[1]?.intentActionId).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------

describe('determinism', () => {
  /** The exact intent list from scripted fight 1. */
  const script: Intent[] = [
    startIntent('t-auditor', 't-solo'),
    ...Array.from({ length: 3 }, () => ({ type: 'playCard' as const, uid: '', targetId: enemy0 })),
  ];

  it('replays a seed and an intent list to a byte-identical state', () => {
    // Card uids are deterministic, so a literal intent list is replayable.
    let a = applyIntent(createGameState(555), startIntent('t-scripted', 't-solo'), db);
    const uid = combatOf(a).hand[0]?.uid as string;
    const intents: Intent[] = [
      startIntent('t-scripted', 't-solo'),
      { type: 'playCard', uid, targetId: enemy0 },
      { type: 'endTurn' },
    ];

    const first = replay(555, intents, db);
    const second = replay(555, intents, db);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    a = first;
    expect(a.combat).not.toBeNull();
  });

  it('produces different fights from different seeds', () => {
    const a = applyIntent(createGameState(1), startIntent('t-auditor', 't-solo'), db);
    const b = applyIntent(createGameState(2), startIntent('t-auditor', 't-solo'), db);
    // Same content, so the same cards; the uid order differs because the
    // shuffle differs.
    expect(combatOf(a).docket.map((c) => c.uid)).not.toEqual(combatOf(b).docket.map((c) => c.uid));
  });

  it('survives a save and reload mid-fight', () => {
    let state = applyIntent(createGameState(4242), startIntent('t-auditor', 't-solo'), db);
    state = play(state, 't-strike', enemy0);

    const saved = JSON.parse(JSON.stringify(state)) as GameState;
    expect(saved).toEqual(state);

    const fromSave = endTurn(saved);
    const straightThrough = endTurn(state);
    expect(JSON.stringify(fromSave)).toBe(JSON.stringify(straightThrough));
  });

  it('keeps state serializable at every step of a full fight', () => {
    let state = applyIntent(createGameState(31337), startIntent('t-auditor', 't-solo'), db);
    for (let turn = 0; turn < 20 && combatOf(state).phase === 'player'; turn += 1) {
      const round = JSON.parse(JSON.stringify(state));
      expect(round).toEqual(state);
      state = endTurn(state);
    }
    expect(['won', 'lost']).toContain(combatOf(state).phase);
  });

  it('is unaffected by the order tests run in', () => {
    // A shared mutable content database or a module-level counter would show up
    // here as a difference between the first and second identical run.
    const first = applyIntent(createGameState(77), startIntent('t-auditor', 't-solo'), db);
    const second = applyIntent(createGameState(77), startIntent('t-auditor', 't-solo'), db);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  void script;
});

describe('applyIntent purity', () => {
  it('does not touch the state it was given', () => {
    const before = applyIntent(createGameState(808), startIntent('t-scripted', 't-solo'), db);
    const snapshot = JSON.parse(JSON.stringify(before));

    const uid = combatOf(before).hand[0]?.uid as string;
    applyIntent(before, { type: 'playCard', uid, targetId: enemy0 }, db);
    applyIntent(before, { type: 'endTurn' }, db);

    expect(before).toEqual(snapshot);
  });

  it('returns a state that shares no objects with the input', () => {
    const before = applyIntent(createGameState(909), startIntent('t-auditor', 't-solo'), db);
    const after = endTurn(before);

    expect(after.combat).not.toBe(before.combat);
    expect(after.combat?.player).not.toBe(before.combat?.player);
    expect(after.combat?.enemies[0]).not.toBe(before.combat?.enemies[0]);
    expect(after.combat?.hand).not.toBe(before.combat?.hand);
  });

  it('leaves the previous state playable, so undo is possible', () => {
    const start = applyIntent(createGameState(111), startIntent('t-auditor', 't-solo'), db);
    const played = play(start, 't-strike', enemy0);
    expect(combatOf(played).energy).toBe(2);

    // The earlier state still has full Hours and a full hand.
    expect(combatOf(start).energy).toBe(3);
    expect(combatOf(start).hand).toHaveLength(5);

    // And it can be played forward again to the same place.
    const replayed = play(start, 't-strike', enemy0);
    expect(JSON.stringify(replayed)).toBe(JSON.stringify(played));
  });
});
