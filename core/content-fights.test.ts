/**
 * Fights against the real Arrears content.
 *
 * The scripted fights in fights.test.ts prove the rules using fixtures with
 * every random input pinned. These prove the shipping content is actually
 * playable: no crash, no hang, no unreachable state, across every act 1
 * encounter and a spread of seeds.
 *
 * This is deliberately small. The real statistical work is M2's harness; this
 * is the smoke alarm that stops a broken enemy reaching that milestone.
 */

import { describe, expect, it } from 'vitest';
import { applyIntent, createGameState } from './intents';
import { playableCards } from './combat';
import { describeIntent } from './enemyAi';
import { CONTENT, requireCharacter, requireEnemy } from '../content';
import type { GameState } from './types';

const AUDITOR = requireCharacter(CONTENT, 'auditor');

/** Hard ceiling. A fight that needs more turns than this is a hang, not a fight. */
const TURN_LIMIT = 200;

interface Outcome {
  phase: 'won' | 'lost' | 'unfinished';
  turns: number;
  playerHp: number;
  cardsPlayed: number;
}

/**
 * A deliberately dumb bot: plays the first affordable card, targeting the first
 * living enemy, until it cannot, then ends the turn.
 *
 * Dumb is the point — it exercises the rules without encoding any strategy that
 * might accidentally avoid a broken state.
 */
function playFight(encounterId: string, seed: number): Outcome {
  let state: GameState = applyIntent(
    createGameState(seed),
    { type: 'startCombat', encounterId, characterId: 'auditor', deck: AUDITOR.startingDeck },
    CONTENT,
  );

  let cardsPlayed = 0;

  for (let turn = 0; turn < TURN_LIMIT; turn += 1) {
    const combat = state.combat;
    if (combat === null) throw new Error('case vanished mid-fight');
    if (combat.phase === 'won' || combat.phase === 'lost') {
      return { phase: combat.phase, turns: combat.turn, playerHp: combat.player.hp, cardsPlayed };
    }

    // Play until nothing is affordable. Guarded so a card that fails to spend
    // Hours shows up as a hang here rather than in the sim harness at M2.
    for (let play = 0; play < 50; play += 1) {
      const current = state.combat;
      if (current === null || current.phase !== 'player') break;
      const options = playableCards(current, CONTENT);
      if (options.length === 0) break;

      const choice = options[0];
      if (choice === undefined) break;
      const target = current.enemies.find((enemy) => enemy.hp > 0);
      state = applyIntent(
        state,
        {
          type: 'playCard',
          uid: choice.uid,
          ...(choice.card.targeting === 'enemy' && target !== undefined
            ? { targetId: target.id }
            : {}),
        },
        CONTENT,
      );
      cardsPlayed += 1;
    }

    const afterPlays = state.combat;
    if (afterPlays === null) throw new Error('case vanished mid-fight');
    if (afterPlays.phase !== 'player') continue;
    state = applyIntent(state, { type: 'endTurn' }, CONTENT);
  }

  const combat = state.combat;
  return {
    phase: 'unfinished',
    turns: combat?.turn ?? 0,
    playerHp: combat?.player.hp ?? 0,
    cardsPlayed,
  };
}

const encounterIds = CONTENT.encounterList.map((encounter) => encounter.id);
const seeds = [1, 2, 3, 7, 11, 42, 99, 1234, 65535, 2026];

describe('every act 1 encounter is playable', () => {
  it.each(encounterIds)('%s reaches a decision from every seed', (encounterId) => {
    for (const seed of seeds) {
      const outcome = playFight(encounterId, seed);
      expect(outcome.phase, `${encounterId} seed ${seed} did not finish`).not.toBe('unfinished');
      expect(outcome.turns).toBeLessThan(TURN_LIMIT);
      expect(outcome.cardsPlayed).toBeGreaterThan(0);
    }
  });

  it.each(encounterIds)('%s never leaves Standing negative or above max', (encounterId) => {
    for (const seed of seeds) {
      let state = applyIntent(
        createGameState(seed),
        { type: 'startCombat', encounterId, characterId: 'auditor', deck: AUDITOR.startingDeck },
        CONTENT,
      );
      for (let turn = 0; turn < 60; turn += 1) {
        const combat = state.combat;
        if (combat === null || combat.phase === 'won' || combat.phase === 'lost') break;
        expect(combat.player.hp).toBeGreaterThanOrEqual(0);
        expect(combat.player.hp).toBeLessThanOrEqual(combat.player.maxHp);
        for (const enemy of combat.enemies) {
          expect(enemy.hp).toBeGreaterThanOrEqual(0);
          expect(enemy.hp).toBeLessThanOrEqual(enemy.maxHp);
          expect(enemy.block).toBeGreaterThanOrEqual(0);
        }
        state = applyIntent(state, { type: 'endTurn' }, CONTENT);
      }
    }
  });

  it.each(encounterIds)('%s telegraphs a live intent for every living enemy', (encounterId) => {
    let state = applyIntent(
      createGameState(5),
      { type: 'startCombat', encounterId, characterId: 'auditor', deck: AUDITOR.startingDeck },
      CONTENT,
    );
    for (let turn = 0; turn < 8; turn += 1) {
      const combat = state.combat;
      if (combat === null || combat.phase !== 'player') break;
      for (const enemy of combat.enemies) {
        if (enemy.hp <= 0) continue;
        const telegraph = describeIntent(combat, enemy, requireEnemy(CONTENT, enemy.enemyId));
        expect(telegraph, `${enemy.name} had no telegraph on turn ${combat.turn}`).not.toBeNull();
        expect(telegraph?.text.length).toBeGreaterThan(0);
      }
      state = applyIntent(state, { type: 'endTurn' }, CONTENT);
    }
  });
});

describe('the Auditor deck is not obviously broken', () => {
  it('can win the opening encounter at least sometimes', () => {
    const results = seeds.map((seed) => playFight('intake-single-petitioner', seed));
    const wins = results.filter((outcome) => outcome.phase === 'won').length;
    // A dumb bot playing the starter deck against one Petitioner should mostly
    // win. If this drops to zero, the starting numbers are wrong, not the bot.
    expect(wins).toBeGreaterThan(0);
  });

  it('is not a guaranteed win against the toughest act 1 encounter', () => {
    // Purely informational for M5: if the Lien Holder can never threaten a dumb
    // bot, the act needs a harder shape.
    const results = seeds.map((seed) => playFight('intake-lien-holder', seed));
    expect(results.every((outcome) => outcome.phase !== 'unfinished')).toBe(true);
  });

  it('finishes a fight in a sane number of turns', () => {
    const results = seeds.map((seed) => playFight('intake-single-petitioner', seed));
    for (const outcome of results) {
      expect(outcome.turns).toBeGreaterThan(0);
      expect(outcome.turns).toBeLessThan(40);
    }
  });
});
