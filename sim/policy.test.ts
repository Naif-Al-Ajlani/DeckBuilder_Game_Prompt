import { describe, expect, it } from 'vitest';
import { greedyPolicy, legalOptions, POLICIES, randomPolicy, requirePolicy } from './policy';
import { applyIntent, createGameState } from '../core/intents';
import { testDb } from '../core/testing';
import { seedFromString } from '../core/rng';
import type { CombatState, GameState } from '../core/types';

const db = testDb();

function start(characterId: string, encounterId: string, seed = 4242): GameState {
  const character = db.characters.get(characterId);
  if (character === undefined) throw new Error(`no test character "${characterId}"`);
  return applyIntent(
    createGameState(seed),
    { type: 'startCombat', encounterId, characterId, deck: character.startingDeck },
    db,
  );
}

function combatOf(state: GameState): CombatState {
  if (state.combat === null) throw new Error('expected a case in progress');
  return state.combat;
}

describe('legalOptions', () => {
  it('lists every affordable card in hand', () => {
    const combat = combatOf(start('t-auditor', 't-solo'));
    // 5 cards in hand, all cost 1, 3 Hours available.
    expect(legalOptions(combat, db)).toHaveLength(5);
  });

  it('drops cards the player cannot afford', () => {
    let state = start('t-auditor', 't-solo');
    const first = combatOf(state).hand[0];
    state = applyIntent(state, { type: 'playCard', uid: first!.uid, targetId: 'enemy-0' }, db);
    state = applyIntent(
      state,
      { type: 'playCard', uid: combatOf(state).hand[0]!.uid, targetId: 'enemy-0' },
      db,
    );
    state = applyIntent(
      state,
      { type: 'playCard', uid: combatOf(state).hand[0]!.uid, targetId: 'enemy-0' },
      db,
    );
    expect(combatOf(state).energy).toBe(0);
    expect(legalOptions(combatOf(state), db)).toHaveLength(0);
  });

  it('lists nothing outside the player phase', () => {
    const combat = { ...combatOf(start('t-auditor', 't-solo')), phase: 'enemy' as const };
    expect(legalOptions(combat, db)).toEqual([]);
  });

  it('aims targeted cards at the enemy with the least Standing', () => {
    // Both Dummies start at 30; damage one and the options should switch to it.
    let state = start('t-scripted', 't-duo');
    state = applyIntent(
      state,
      {
        type: 'playCard',
        uid: combatOf(state).hand.find((c) => c.cardId === 't-strike')!.uid,
        targetId: 'enemy-1',
      },
      db,
    );
    const options = legalOptions(combatOf(state), db);
    const targeted = options.filter((option) => option.targetId !== undefined);
    expect(targeted.length).toBeGreaterThan(0);
    for (const option of targeted) {
      expect(option.targetId).toBe('enemy-1');
    }
  });

  it('reports damage after statuses, not the raw card number', () => {
    let state = start('t-scripted', 't-solo');
    // t-strike is 5 base. Apply 2 Liable, and it should report floor(5 * 1.5) = 7.
    state = applyIntent(
      state,
      {
        type: 'playCard',
        uid: combatOf(state).hand.find((c) => c.cardId === 't-expose')!.uid,
        targetId: 'enemy-0',
      },
      db,
    );
    const strike = legalOptions(combatOf(state), db).find(
      (option) => option.card.id === 't-strike',
    );
    expect(strike?.damage).toBe(7);
  });

  it('counts every hit of a multi-hit attack', () => {
    const combat = combatOf(start('t-scripted', 't-solo'));
    const multi = legalOptions(combat, db).find((option) => option.card.id === 't-multi');
    expect(multi?.damage).toBe(9); // 3 damage, 3 times
  });
});

describe('greedy policy', () => {
  it('plays the highest-damage affordable card', () => {
    const combat = combatOf(start('t-scripted', 't-solo'));
    const decision = greedyPolicy.decide({ combat, db, rng: 1 });
    expect(decision.intent.type).toBe('playCard');

    // t-multi deals 9, t-cost deals 8, t-strike deals 5.
    const played = combat.hand.find(
      (card) => decision.intent.type === 'playCard' && card.uid === decision.intent.uid,
    );
    expect(played?.cardId).toBe('t-multi');
  });

  it('falls back to the best Stay when nothing deals damage', () => {
    // A Guard-only hand: no damage available, so it should still block rather
    // than waste the turn.
    const base = combatOf(start('t-scripted', 't-solo'));
    const guard = base.hand.find((card) => card.cardId === 't-guard');
    const combat: CombatState = { ...base, hand: guard === undefined ? [] : [guard] };

    const decision = greedyPolicy.decide({ combat, db, rng: 1 });
    expect(decision.intent.type).toBe('playCard');
  });

  it('ends the turn when it can afford nothing', () => {
    const base = combatOf(start('t-scripted', 't-solo'));
    const combat: CombatState = { ...base, energy: 0, hand: base.hand.filter((c) => c.cardId === 't-strike') };
    expect(greedyPolicy.decide({ combat, db, rng: 1 }).intent.type).toBe('endTurn');
  });

  it('is deterministic and does not consume its generator', () => {
    const combat = combatOf(start('t-scripted', 't-solo'));
    const first = greedyPolicy.decide({ combat, db, rng: 7 });
    const second = greedyPolicy.decide({ combat, db, rng: 7 });
    expect(first.intent).toEqual(second.intent);
    expect(first.rng).toBe(7);
  });
});

describe('random policy', () => {
  it('returns a legal intent', () => {
    const combat = combatOf(start('t-auditor', 't-solo'));
    const uids = new Set(combat.hand.map((card) => card.uid));
    for (let rng = 0; rng < 50; rng += 1) {
      const decision = randomPolicy.decide({ combat, db, rng });
      if (decision.intent.type === 'playCard') {
        expect(uids.has(decision.intent.uid)).toBe(true);
      }
    }
  });

  it('is deterministic for a given generator state', () => {
    const combat = combatOf(start('t-auditor', 't-solo'));
    const a = randomPolicy.decide({ combat, db, rng: 99 });
    const b = randomPolicy.decide({ combat, db, rng: 99 });
    expect(a).toEqual(b);
  });

  it('advances its generator, so it does not loop on one choice', () => {
    const combat = combatOf(start('t-auditor', 't-solo'));
    const decision = randomPolicy.decide({ combat, db, rng: 99 });
    expect(decision.rng).not.toBe(99);
  });

  it('sometimes ends the turn and sometimes plays', () => {
    const combat = combatOf(start('t-auditor', 't-solo'));
    const kinds = new Set<string>();
    let rng = seedFromString('spread');
    for (let i = 0; i < 200; i += 1) {
      const decision = randomPolicy.decide({ combat, db, rng });
      kinds.add(decision.intent.type);
      rng = decision.rng;
    }
    expect(kinds).toEqual(new Set(['playCard', 'endTurn']));
  });

  it('ends the turn when nothing is legal', () => {
    const base = combatOf(start('t-auditor', 't-solo'));
    const combat: CombatState = { ...base, hand: [] };
    expect(randomPolicy.decide({ combat, db, rng: 1 }).intent.type).toBe('endTurn');
  });
});

describe('the policy registry', () => {
  it('ships the two the brief asks for', () => {
    expect(Object.keys(POLICIES).sort()).toEqual(['greedy', 'random']);
  });

  it('names the available policies when asked for one that does not exist', () => {
    expect(() => requirePolicy('perfect')).toThrow(/Unknown policy "perfect"/);
    expect(() => requirePolicy('perfect')).toThrow(/greedy/);
    expect(() => requirePolicy('perfect')).toThrow(/random/);
  });

  it('gives every policy a name and a description', () => {
    for (const policy of Object.values(POLICIES)) {
      expect(policy.name.length).toBeGreaterThan(0);
      expect(policy.description.length).toBeGreaterThan(0);
    }
  });
});
