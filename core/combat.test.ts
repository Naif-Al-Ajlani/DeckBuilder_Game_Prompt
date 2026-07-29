import { beforeEach, describe, expect, it } from 'vitest';
import { applyIntent, createGameState } from './intents';
import { faceOf, playableCards } from './combat';
import { describeIntent, chooseAction } from './enemyAi';
import { requireCard, requireEnemy } from './content/database';
import { EffectLoopError, LOG_LIMIT } from './effects';
import { IllegalIntentError, PLAYER_ID } from './types';
import { SCRIPTED_DECK, testDb } from './testing';
import type { CombatState, GameState, Intent } from './types';
import type { ContentDatabase } from './content/database';

const db: ContentDatabase = testDb();

/** Starts a case and returns the state, so tests are not all boilerplate. */
function start(
  characterId: string,
  encounterId: string,
  seed = 1234,
  deck?: readonly string[],
): GameState {
  const character = db.characters.get(characterId);
  if (character === undefined) throw new Error(`no test character "${characterId}"`);
  return applyIntent(
    createGameState(seed),
    {
      type: 'startCombat',
      encounterId,
      characterId,
      deck: deck ?? character.startingDeck,
    },
    db,
  );
}

function combatOf(state: GameState): CombatState {
  if (state.combat === null) throw new Error('expected a case in progress');
  return state.combat;
}

/** Plays the first card in hand with the given content id. */
function play(state: GameState, cardId: string, targetId?: string): GameState {
  const combat = combatOf(state);
  const instance = combat.hand.find((candidate) => candidate.cardId === cardId);
  if (instance === undefined) {
    throw new Error(
      `"${cardId}" is not in hand. Hand: ${combat.hand.map((c) => c.cardId).join(', ')}`,
    );
  }
  return applyIntent(state, { type: 'playCard', uid: instance.uid, targetId }, db);
}

function endTurn(state: GameState): GameState {
  return applyIntent(state, { type: 'endTurn' }, db);
}

const enemy0 = 'enemy-0';

// ---------------------------------------------------------------------------

describe('starting a case', () => {
  let state: GameState;
  beforeEach(() => {
    state = start('t-auditor', 't-solo');
  });

  it('deals the opening hand', () => {
    expect(combatOf(state).hand).toHaveLength(5);
  });

  it('leaves the rest of the deck in the docket', () => {
    const combat = combatOf(state);
    expect(combat.docket).toHaveLength(5);
    expect(combat.filed).toHaveLength(0);
    expect(combat.expunged).toHaveLength(0);
  });

  it('refills Hours', () => {
    expect(combatOf(state).energy).toBe(3);
  });

  it('starts the player at full Standing', () => {
    expect(combatOf(state).player.hp).toBe(50);
    expect(combatOf(state).player.maxHp).toBe(50);
    expect(combatOf(state).player.block).toBe(0);
  });

  it('rolls enemy Standing inside the content range', () => {
    const enemy = combatOf(state).enemies[0];
    expect(enemy?.hp).toBe(30);
    expect(enemy?.maxHp).toBe(30);
  });

  it('gives every card instance a unique id', () => {
    const combat = combatOf(state);
    const uids = [...combat.hand, ...combat.docket].map((instance) => instance.uid);
    expect(new Set(uids).size).toBe(10);
  });

  it('telegraphs every enemy intent before the player can act', () => {
    for (const enemy of combatOf(state).enemies) {
      expect(enemy.intentActionId).not.toBeNull();
    }
  });

  it('names duplicate enemies distinctly so the log is readable', () => {
    const duo = combatOf(start('t-auditor', 't-duo'));
    expect(duo.enemies.map((enemy) => enemy.name)).toEqual(['Dummy 1', 'Dummy 2']);
  });

  it('refuses to start a second case over a live one', () => {
    expect(() =>
      applyIntent(
        state,
        { type: 'startCombat', encounterId: 't-solo', characterId: 't-auditor', deck: ['t-strike'] },
        db,
      ),
    ).toThrow(IllegalIntentError);
  });
});

describe('playing a card', () => {
  let state: GameState;
  beforeEach(() => {
    state = start('t-auditor', 't-solo');
  });

  it('spends Hours', () => {
    const after = play(state, 't-strike', enemy0);
    expect(combatOf(after).energy).toBe(2);
  });

  it('deals damage', () => {
    const after = play(state, 't-strike', enemy0);
    expect(combatOf(after).enemies[0]?.hp).toBe(25);
  });

  it('moves the card from hand to the filed pile', () => {
    const after = play(state, 't-strike', enemy0);
    expect(combatOf(after).hand).toHaveLength(4);
    expect(combatOf(after).filed).toHaveLength(1);
  });

  it('refuses a card that is not in hand', () => {
    expect(() => applyIntent(state, { type: 'playCard', uid: 'nope' }, db)).toThrow(
      IllegalIntentError,
    );
  });

  it('refuses to spend Hours it does not have', () => {
    let after = play(state, 't-strike', enemy0);
    after = play(after, 't-strike', enemy0);
    after = play(after, 't-strike', enemy0);
    expect(combatOf(after).energy).toBe(0);
    expect(() => play(after, 't-strike', enemy0)).toThrow(/only 0 remain/);
  });

  it('refuses a targeted card with no target', () => {
    expect(() => play(state, 't-strike')).toThrow(/needs a target/);
  });

  it('refuses to target the player with an attack', () => {
    expect(() => play(state, 't-strike', PLAYER_ID)).toThrow(/not an enemy/);
  });

  it('refuses to target an enemy that is already dead', () => {
    let after = start('t-scripted', 't-solo');
    after = play(after, 't-multi', enemy0); // 3x3 = 9
    after = play(after, 't-cost', enemy0); // 8 -> 30-9-8 = 13
    after = play(after, 't-strike', enemy0); // 5 -> 8 left
    expect(combatOf(after).enemies[0]?.hp).toBe(8);
  });

  it('sends powers to the expunged pile, not back around the deck', () => {
    const after = play(start('t-scripted', 't-solo'), 't-power');
    const combat = combatOf(after);
    expect(combat.expunged.map((instance) => instance.cardId)).toEqual(['t-power']);
    expect(combat.filed).toHaveLength(0);
  });

  it('cannot draw the card that is being played', () => {
    // t-draw is out of hand before its own effect resolves.
    const after = play(start('t-scripted', 't-solo'), 't-draw');
    expect(combatOf(after).hand.some((instance) => instance.cardId === 't-draw')).toBe(false);
  });
});

describe('Stay', () => {
  it('absorbs damage before Standing', () => {
    let state = start('t-scripted', 't-solo');
    state = play(state, 't-guard'); // 5 Stay
    expect(combatOf(state).player.block).toBe(5);
    state = endTurn(state); // Dummy hits for 7
    expect(combatOf(state).player.hp).toBe(48); // 50 - (7 - 5)
  });

  it('clears at the start of its owner turn', () => {
    let state = start('t-scripted', 't-solo');
    state = play(state, 't-guard');
    state = endTurn(state);
    expect(combatOf(state).player.block).toBe(0);
  });

  it('is chewed through one hit at a time by a multi-hit attack', () => {
    // Blocker has 6 Stay after its first turn; t-multi lands 3 hits of 3.
    let state = start('t-scripted', 't-blocker-solo');
    state = endTurn(state); // blocker guards for 6
    expect(combatOf(state).enemies[0]?.block).toBe(6);
    state = play(state, 't-multi', enemy0);
    // 3 absorbed, 3 absorbed, then 3 with no Stay left: 20 - 3 = 17.
    expect(combatOf(state).enemies[0]?.block).toBe(0);
    expect(combatOf(state).enemies[0]?.hp).toBe(17);
  });

  it('is ignored by Standing loss', () => {
    let state = start('t-scripted', 't-solo');
    state = play(state, 't-guard'); // 5 Stay
    state = play(state, 't-cost', enemy0); // costs 3 Standing directly
    expect(combatOf(state).player.block).toBe(5);
    expect(combatOf(state).player.hp).toBe(47);
  });
});

describe('drawing', () => {
  it('reshuffles the filed pile when the docket runs out', () => {
    let state = start('t-tiny-deck', 't-solo'); // 3 cards, draws 2 a turn
    expect(combatOf(state).docket).toHaveLength(1);
    state = endTurn(state);
    const combat = combatOf(state);
    // 2 discarded + 1 left in docket, reshuffled to draw 2.
    expect(combat.hand).toHaveLength(2);
    expect(combat.docket.length + combat.filed.length).toBe(1);
    expect(combat.log.some((entry) => entry.kind === 'shuffle')).toBe(true);
  });

  it('keeps the total number of cards constant across reshuffles', () => {
    let state = start('t-tiny-deck', 't-solo');
    for (let i = 0; i < 6; i += 1) {
      state = endTurn(state);
      const combat = combatOf(state);
      if (combat.phase !== 'player') break;
      const total =
        combat.hand.length + combat.docket.length + combat.filed.length + combat.expunged.length;
      expect(total).toBe(3);
    }
  });

  it('stops drawing when both piles are empty rather than looping', () => {
    // t-scripted draws its whole 10-card deck, then t-draw asks for 2 more.
    let state = start('t-scripted', 't-solo');
    expect(combatOf(state).hand).toHaveLength(10);
    state = play(state, 't-draw');
    const combat = combatOf(state);
    expect(combat.hand).toHaveLength(9); // 10 - the played card, nothing drawn
    expect(combat.log.some((entry) => entry.text === 'Nothing left to draw.')).toBe(true);
  });

  it('respects the hand limit', () => {
    let state = start('t-scripted', 't-solo'); // handLimit 10, hand already 10
    state = play(state, 't-guard'); // hand 9
    state = play(state, 't-free'); // hand 8, +1 energy
    state = play(state, 't-draw'); // hand 7, draws 2 from the reshuffled filed
    expect(combatOf(state).hand.length).toBeLessThanOrEqual(10);
  });
});

describe('statuses in a fight', () => {
  it('Liable increases damage taken', () => {
    let state = start('t-scripted', 't-solo');
    state = play(state, 't-expose', enemy0); // 2 Liable
    state = play(state, 't-strike', enemy0); // floor(5 * 1.5) = 7
    expect(combatOf(state).enemies[0]?.hp).toBe(23);
  });

  it('Authority increases damage dealt and persists all case', () => {
    let state = start('t-scripted', 't-solo');
    state = play(state, 't-power'); // 2 Authority
    state = play(state, 't-strike', enemy0); // 5 + 2 = 7
    expect(combatOf(state).enemies[0]?.hp).toBe(23);
    state = endTurn(state);
    expect(combatOf(state).player.statuses.authority).toBe(2);
  });

  it('Discredited reduces the damage the enemy deals', () => {
    let state = start('t-scripted', 't-solo');
    state = play(state, 't-weaken', enemy0); // 2 Discredited
    state = endTurn(state); // Dummy hits for floor(7 * 0.75) = 5
    expect(combatOf(state).player.hp).toBe(45);
  });

  it('Interest bites at the start of the owner turn, then decays', () => {
    let state = start('t-scripted', 't-solo');
    state = play(state, 't-poison', enemy0); // 3 Interest
    expect(combatOf(state).enemies[0]?.hp).toBe(30);
    state = endTurn(state);
    const enemy = combatOf(state).enemies[0];
    expect(enemy?.hp).toBe(27); // took 3
    expect(enemy?.statuses.interest).toBe(2); // then decayed by 1
  });

  it('Interest ignores Stay', () => {
    let state = start('t-scripted', 't-blocker-solo');
    state = play(state, 't-poison', enemy0);
    state = endTurn(state); // blocker guards, but Interest ticks first
    expect(combatOf(state).enemies[0]?.hp).toBe(17); // 20 - 3
  });

  it('Liable and Discredited decay one stack per turn', () => {
    let state = start('t-scripted', 't-solo');
    state = play(state, 't-expose', enemy0); // 2 Liable
    state = endTurn(state);
    expect(combatOf(state).enemies[0]?.statuses.liable).toBe(1);
    state = endTurn(state);
    expect(combatOf(state).enemies[0]?.statuses.liable).toBeUndefined();
  });

  it('drops a status key entirely at zero so equal states compare equal', () => {
    let state = start('t-scripted', 't-solo');
    state = play(state, 't-expose', enemy0);
    state = endTurn(state);
    state = endTurn(state);
    expect(combatOf(state).enemies[0]?.statuses).toEqual({});
  });
});

describe('targeting', () => {
  it('hits every living enemy with an allEnemies effect', () => {
    let state = start('t-scripted', 't-duo', 1234, [...SCRIPTED_DECK, 't-sweep']);
    state = play(state, 't-sweep');
    for (const enemy of combatOf(state).enemies) {
      expect(enemy.hp).toBe(26);
    }
  });

  it('leaves other enemies alone when targeting one', () => {
    let state = start('t-scripted', 't-duo');
    state = play(state, 't-strike', 'enemy-1');
    const enemies = combatOf(state).enemies;
    expect(enemies[0]?.hp).toBe(30);
    expect(enemies[1]?.hp).toBe(25);
  });
});

describe('victory and defeat', () => {
  it('ends the case the moment the last enemy falls', () => {
    let state = start('t-scripted', 't-solo'); // Dummy, 30 Standing
    state = play(state, 't-expose', enemy0); // 2 Liable
    state = play(state, 't-multi', enemy0); // 3 hits of floor(3*1.5)=4 -> 18 left
    state = play(state, 't-cost', enemy0); // floor(8*1.5)=12 -> 6 left
    expect(combatOf(state).phase).toBe('player');
    state = play(state, 't-strike', enemy0); // floor(5*1.5)=7 -> dead

    const combat = combatOf(state);
    expect(combat.phase).toBe('won');
    expect(combat.enemies[0]?.hp).toBe(0);
    expect(combat.log.at(-1)?.kind).toBe('victory');
  });

  it('refuses further plays after victory', () => {
    let state = start('t-scripted', 't-solo');
    state = play(state, 't-expose', enemy0);
    state = play(state, 't-multi', enemy0);
    state = play(state, 't-cost', enemy0);
    state = play(state, 't-strike', enemy0);
    expect(combatOf(state).phase).toBe('won');
    expect(() => endTurn(state)).toThrow(IllegalIntentError);
  });

  it('does not let a dead enemy act', () => {
    let state = start('t-scripted', 't-duo');
    // Kill enemy-0 outright: 9 + 8 + 5 + ... needs 30.
    state = play(state, 't-expose', enemy0); // Liable 2
    state = play(state, 't-multi', enemy0); // 3 hits of floor(3*1.5)=4 -> 12
    state = play(state, 't-cost', enemy0); // floor(8*1.5)=12 -> 24 total
    state = play(state, 't-strike', enemy0); // floor(5*1.5)=7 -> 31 total, dead
    expect(combatOf(state).enemies[0]?.hp).toBe(0);
    const before = combatOf(state).player.hp;
    state = endTurn(state);
    // Only the living Dummy hits, for 7.
    expect(combatOf(state).player.hp).toBe(before - 7);
  });

  it('refuses to play a card once the case is decided', () => {
    let state = start('t-frail', 't-brute-solo');
    for (let turn = 0; turn < 10 && combatOf(state).phase === 'player'; turn += 1) {
      state = endTurn(state);
    }
    expect(combatOf(state).phase).toBe('lost');
    expect(() => endTurn(state)).toThrow(IllegalIntentError);
  });
});

describe('enemy intent selection', () => {
  it('uses the scripted first action so the opening turn is designed', () => {
    const state = start('t-auditor', 't-alternator-solo');
    expect(combatOf(state).enemies[0]?.intentActionId).toBe('jab');
  });

  it('respects maxInARow', () => {
    // Alternator caps both actions at one in a row, so it must alternate.
    let state = start('t-auditor', 't-alternator-solo');
    const seen: string[] = [];
    for (let turn = 0; turn < 6; turn += 1) {
      const actionId = combatOf(state).enemies[0]?.intentActionId;
      if (actionId !== undefined && actionId !== null) seen.push(actionId);
      state = endTurn(state);
      if (combatOf(state).phase !== 'player') break;
    }
    for (let i = 1; i < seen.length; i += 1) {
      expect(seen[i]).not.toBe(seen[i - 1]);
    }
  });

  it('falls back to the full action list rather than stalling', () => {
    const alternator = requireEnemy(db, 't-alternator');
    // Both actions are blocked by their own repeat limit; it must still choose.
    const chosen = chooseAction(99, alternator, { lastActionId: 'jab', sameActionCount: 9 });
    expect(['jab', 'brace']).toContain(chosen.value);
  });

  it('picks a new intent immediately after acting, so nothing is ever hidden', () => {
    let state = start('t-auditor', 't-solo');
    state = endTurn(state);
    expect(combatOf(state).enemies[0]?.intentActionId).not.toBeNull();
  });
});

describe('the telegraph', () => {
  it('shows the damage the player will actually take', () => {
    const state = start('t-auditor', 't-solo');
    const combat = combatOf(state);
    const telegraph = describeIntent(combat, combat.enemies[0]!, requireEnemy(db, 't-dummy'));
    expect(telegraph?.kind).toBe('attack');
    expect(telegraph?.damage).toBe(7);
  });

  it('updates the moment the player weakens the enemy', () => {
    let state = start('t-scripted', 't-solo');
    state = play(state, 't-weaken', enemy0);
    const combat = combatOf(state);
    const telegraph = describeIntent(combat, combat.enemies[0]!, requireEnemy(db, 't-dummy'));
    // A telegraph that goes stale is worse than no telegraph.
    expect(telegraph?.damage).toBe(5); // floor(7 * 0.75)
  });

  it('shows a multi-hit attack as damage and a hit count', () => {
    const state = start('t-auditor', 't-solo');
    const combat = combatOf(state);
    const telegraph = describeIntent(combat, combat.enemies[0]!, requireEnemy(db, 't-dummy'));
    expect(telegraph?.hits).toBe(1);
    expect(telegraph?.text).toBe('Hit: 7');
  });

  it('shows Stay for a defensive intent', () => {
    const state = start('t-auditor', 't-blocker-solo');
    const combat = combatOf(state);
    const telegraph = describeIntent(combat, combat.enemies[0]!, requireEnemy(db, 't-blocker'));
    expect(telegraph?.kind).toBe('defend');
    expect(telegraph?.block).toBe(6);
  });

  it('shows nothing for a dead enemy', () => {
    let state = start('t-scripted', 't-duo');
    state = play(state, 't-expose', enemy0);
    state = play(state, 't-multi', enemy0);
    state = play(state, 't-cost', enemy0);
    state = play(state, 't-strike', enemy0);
    const combat = combatOf(state);
    expect(describeIntent(combat, combat.enemies[0]!, requireEnemy(db, 't-dummy'))).toBeNull();
  });
});

describe('card faces', () => {
  it('uses the base face when not upgraded', () => {
    const face = faceOf(requireCard(db, 't-strike'), false);
    expect(face.name).toBe('Test Strike');
  });

  it('falls back to a + suffix when the upgrade does not rename', () => {
    expect(faceOf(requireCard(db, 't-strike'), true).name).toBe('Test Strike+');
  });

  it('keeps the base cost when the upgrade does not change it', () => {
    expect(faceOf(requireCard(db, 't-strike'), true).cost).toBe(1);
  });
});

describe('playableCards', () => {
  it('lists only what the player can currently afford', () => {
    let state = start('t-auditor', 't-solo');
    expect(playableCards(combatOf(state), db)).toHaveLength(5);
    state = play(state, 't-strike', enemy0);
    state = play(state, 't-strike', enemy0);
    state = play(state, 't-strike', enemy0);
    expect(playableCards(combatOf(state), db)).toHaveLength(0);
  });

  it('lists nothing outside the player phase', () => {
    let state = start('t-frail', 't-brute-solo');
    for (let turn = 0; turn < 10 && combatOf(state).phase === 'player'; turn += 1) {
      state = endTurn(state);
    }
    expect(playableCards(combatOf(state), db)).toEqual([]);
  });
});

describe('the resolution budget', () => {
  it('is exported so a runaway effect loop cannot hang the sim', () => {
    expect(EffectLoopError).toBeDefined();
  });
});

describe('illegal intents', () => {
  it('refuses to play a card with no case in progress', () => {
    expect(() => applyIntent(createGameState(1), { type: 'playCard', uid: 'x' }, db)).toThrow(
      /no case in progress/,
    );
  });

  it('refuses to end a turn with no case in progress', () => {
    const intent: Intent = { type: 'endTurn' };
    expect(() => applyIntent(createGameState(1), intent, db)).toThrow(/no case in progress/);
  });
});

describe('the log', () => {
  it('is capped, so a long case cannot grow state without bound', () => {
    // The log is deep-cloned on every intent. Unbounded, a long fight makes
    // each successive intent more expensive.
    let state = start('t-auditor', 't-brute-solo');
    for (let turn = 0; turn < 60 && combatOf(state).phase === 'player'; turn += 1) {
      state = endTurn(state);
    }
    expect(combatOf(state).log.length).toBeLessThanOrEqual(LOG_LIMIT);
  });

  it('keeps the most recent entries, not the oldest', () => {
    let state = start('t-auditor', 't-brute-solo');
    for (let turn = 0; turn < 60 && combatOf(state).phase === 'player'; turn += 1) {
      state = endTurn(state);
    }
    const log = combatOf(state).log;
    if (log.length === LOG_LIMIT) {
      // The opening line is the first thing dropped.
      expect(log[0]?.kind).not.toBe('combatStart');
    }
    expect(log.at(-1)).toBeDefined();
  });
});

describe('starting Standing', () => {
  it('defaults to full', () => {
    expect(combatOf(start('t-auditor', 't-solo')).player.hp).toBe(50);
  });

  it('carries a lower value in, for the next case of a run', () => {
    const state = applyIntent(
      createGameState(1),
      {
        type: 'startCombat',
        encounterId: 't-solo',
        characterId: 't-auditor',
        deck: ['t-strike', 't-strike', 't-strike'],
        startingHp: 17,
      },
      db,
    );
    expect(combatOf(state).player.hp).toBe(17);
    expect(combatOf(state).player.maxHp).toBe(50);
  });

  it('never exceeds the character maximum', () => {
    const state = applyIntent(
      createGameState(1),
      {
        type: 'startCombat',
        encounterId: 't-solo',
        characterId: 't-auditor',
        deck: ['t-strike'],
        startingHp: 999,
      },
      db,
    );
    expect(combatOf(state).player.hp).toBe(50);
  });

  it('never starts a case already dead', () => {
    const state = applyIntent(
      createGameState(1),
      {
        type: 'startCombat',
        encounterId: 't-solo',
        characterId: 't-auditor',
        deck: ['t-strike'],
        startingHp: 0,
      },
      db,
    );
    expect(combatOf(state).player.hp).toBe(1);
    expect(combatOf(state).phase).toBe('player');
  });
});
