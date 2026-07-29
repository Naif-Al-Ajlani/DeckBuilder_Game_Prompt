import { describe, expect, it } from 'vitest';
import { runFight, runGauntlet, TURN_LIMIT } from './runner';
import { greedyPolicy, randomPolicy } from './policy';
import { buildFightReport, buildRunReport, formatFightReport, formatRunReport } from './report';
import { testDb } from '../core/testing';
import { seedFromString } from '../core/rng';
import type { FightResult } from './runner';

const db = testDb();

function fight(encounterId: string, characterId: string, seed: number): FightResult {
  return runFight({ db, policy: greedyPolicy, encounterId, characterId, seed });
}

describe('runFight', () => {
  it('reaches a decision', () => {
    const result = fight('t-solo', 't-auditor', 1);
    expect(['won', 'lost']).toContain(result.outcome);
  });

  it('beats a Dummy with the greedy bot', () => {
    expect(fight('t-solo', 't-auditor', 1).outcome).toBe('won');
  });

  it('loses to a Brute with a frail Auditor', () => {
    expect(fight('t-brute-solo', 't-frail', 1).outcome).toBe('lost');
  });

  it('accounts for damage taken exactly', () => {
    const result = fight('t-solo', 't-auditor', 5);
    expect(result.damageTaken).toBe(result.hpBefore - result.hpAfter);
    expect(result.hpBefore).toBe(50);
  });

  it('records the cards it played', () => {
    const result = fight('t-solo', 't-auditor', 5);
    expect(result.cardsPlayed.length).toBeGreaterThan(0);
    for (const cardId of result.cardsPlayed) {
      expect(db.cards.has(cardId)).toBe(true);
    }
  });

  it('never produces an illegal intent', () => {
    // A policy that suggests plays the rules refuse is a bug, not a strategy.
    for (let seed = 0; seed < 40; seed += 1) {
      expect(fight('t-solo', 't-auditor', seed).illegalIntents).toBe(0);
      expect(
        runFight({ db, policy: randomPolicy, encounterId: 't-duo', characterId: 't-auditor', seed })
          .illegalIntents,
      ).toBe(0);
    }
  });

  it('stays under the turn limit', () => {
    for (let seed = 0; seed < 40; seed += 1) {
      const result = fight('t-duo', 't-auditor', seed);
      expect(result.turns).toBeLessThanOrEqual(TURN_LIMIT);
      expect(result.outcome).not.toBe('turnLimit');
    }
  });

  it('is deterministic for a seed', () => {
    expect(fight('t-duo', 't-auditor', 31337)).toEqual(fight('t-duo', 't-auditor', 31337));
  });

  it('produces different fights from different seeds', () => {
    // t-varied is the one fixture with a Standing range and actions that
    // actually roll. (t-duo would not work here: identical deck, fixed
    // Standing, one action — every seed is byte-identical, which is correct.
    // Nor would t-alternator, whose maxInARow forces a fixed alternation.)
    const results = Array.from({ length: 20 }, (_, seed) =>
      fight('t-varied-solo', 't-auditor', seed),
    );
    expect(new Set(results.map((result) => result.damageTaken)).size).toBeGreaterThan(1);
  });

  it('is byte-identical across seeds when the content has no variance at all', () => {
    // Fixed Standing, one enemy action, ten identical cards: nothing to roll.
    // This is a property of the fixture, and a useful check that the engine is
    // not introducing randomness of its own.
    const results = [1, 2, 3, 4].map((seed) => fight('t-duo', 't-auditor', seed));
    const first = results[0] as FightResult;
    for (const result of results.slice(1)) {
      expect(result.damageTaken).toBe(first.damageTaken);
      expect(result.turns).toBe(first.turns);
    }
  });

  it('respects a starting Standing below maximum', () => {
    const result = runFight({
      db,
      policy: greedyPolicy,
      encounterId: 't-solo',
      characterId: 't-auditor',
      seed: 9,
      startingHp: 12,
    });
    expect(result.hpBefore).toBe(12);
  });

  it('gives the two policies visibly different results', () => {
    // If a random bot did as well as a greedy one, the game would have no
    // decisions in it worth making.
    const seeds = Array.from({ length: 60 }, (_, i) => i);
    const greedyWins = seeds.filter(
      (seed) =>
        runFight({ db, policy: greedyPolicy, encounterId: 't-duo', characterId: 't-auditor', seed })
          .outcome === 'won',
    ).length;
    const randomWins = seeds.filter(
      (seed) =>
        runFight({ db, policy: randomPolicy, encounterId: 't-duo', characterId: 't-auditor', seed })
          .outcome === 'won',
    ).length;
    expect(greedyWins).toBeGreaterThan(randomWins);
  });

  it('does not let the policy generator change the game', () => {
    // Same seed, two different bots: the enemy Standing roll is part of the
    // game's stream, so it must be identical regardless of who is playing.
    const a = runFight({
      db,
      policy: greedyPolicy,
      encounterId: 't-solo',
      characterId: 't-auditor',
      seed: 777,
    });
    const b = runFight({
      db,
      policy: randomPolicy,
      encounterId: 't-solo',
      characterId: 't-auditor',
      seed: 777,
    });
    expect(a.hpBefore).toBe(b.hpBefore);
  });
});

describe('runGauntlet', () => {
  const easy = ['t-solo', 't-solo', 't-solo'];

  it('carries Standing between cases', () => {
    const run = runGauntlet({
      db,
      policy: greedyPolicy,
      encounterIds: easy,
      characterId: 't-auditor',
      seed: 3,
    });
    for (let i = 1; i < run.fights.length; i += 1) {
      expect(run.fights[i]?.hpBefore).toBe(run.fights[i - 1]?.hpAfter);
    }
  });

  it('stops the moment the Auditor is struck off', () => {
    const run = runGauntlet({
      db,
      policy: greedyPolicy,
      encounterIds: ['t-brute-solo', 't-solo', 't-solo'],
      characterId: 't-frail',
      seed: 3,
    });
    expect(run.outcome).toBe('died');
    expect(run.fights).toHaveLength(1);
    expect(run.casesCleared).toBe(0);
  });

  it('counts cleared cases', () => {
    const run = runGauntlet({
      db,
      policy: greedyPolicy,
      encounterIds: easy,
      characterId: 't-auditor',
      seed: 3,
    });
    if (run.outcome === 'cleared') {
      expect(run.casesCleared).toBe(easy.length);
    }
  });

  it('is deterministic for a seed', () => {
    const options = {
      db,
      policy: greedyPolicy,
      encounterIds: easy,
      characterId: 't-auditor',
      seed: 8080,
    };
    expect(runGauntlet(options)).toEqual(runGauntlet(options));
  });
});

describe('the M2 gate, in miniature', () => {
  // The full 10,000 is `npm run sim`. This is the version that runs in CI.
  it('plays 2,000 cases with no crash, no stall, and no illegal intent', () => {
    const results: FightResult[] = [];
    for (let seed = 0; seed < 1000; seed += 1) {
      results.push(fight('t-duo', 't-auditor', seed));
      results.push(
        runFight({
          db,
          policy: randomPolicy,
          encounterId: 't-duo',
          characterId: 't-auditor',
          seed,
        }),
      );
    }
    expect(results).toHaveLength(2000);
    expect(results.every((result) => result.outcome !== 'turnLimit')).toBe(true);
    expect(results.reduce((sum, result) => sum + result.illegalIntents, 0)).toBe(0);
  });
});

describe('reports', () => {
  const deck = ['t-strike', 't-guard'];
  const results = Array.from({ length: 30 }, (_, seed) => fight('t-solo', 't-auditor', seed));

  it('computes a win rate', () => {
    const report = buildFightReport('label', 'greedy', results, deck, 10);
    expect(report.winRate).toBeCloseTo(report.wins / report.fights);
    expect(report.wins + report.losses + report.turnLimitHits).toBe(report.fights);
  });

  it('reports card play frequency in descending order', () => {
    const report = buildFightReport('label', 'greedy', results, deck, 10);
    for (let i = 1; i < report.cardPlays.length; i += 1) {
      expect(report.cardPlays[i]!.plays).toBeLessThanOrEqual(report.cardPlays[i - 1]!.plays);
    }
  });

  it('flags cards in the deck that were never played', () => {
    const report = buildFightReport('label', 'greedy', results, [...deck, 't-never-drawn'], 10);
    expect(report.neverPlayed).toContain('t-never-drawn');
  });

  it('shares sum to one', () => {
    const report = buildFightReport('label', 'greedy', results, deck, 10);
    const total = report.cardPlays.reduce((sum, row) => sum + row.share, 0);
    expect(total).toBeCloseTo(1, 5);
  });

  it('refuses to report on nothing rather than dividing by zero', () => {
    expect(() => buildFightReport('label', 'greedy', [], deck, 1)).toThrow(/at least one result/);
    expect(() => buildRunReport('label', 'greedy', [], [], 1)).toThrow(/at least one result/);
  });

  it('formats a fight report as readable text', () => {
    const text = formatFightReport(buildFightReport('a label', 'greedy', results, deck, 1234));
    expect(text).toContain('a label');
    expect(text).toContain('WIN RATE');
    expect(text).toContain('TURNS PER CASE');
    expect(text).toContain('DAMAGE TAKEN DISTRIBUTION');
    expect(text).toContain('CARD PLAY FREQUENCY');
  });

  it('formats a run report as readable text', () => {
    const runs = Array.from({ length: 10 }, (_, seed) =>
      runGauntlet({
        db,
        policy: greedyPolicy,
        encounterIds: ['t-solo', 't-solo'],
        characterId: 't-auditor',
        seed,
      }),
    );
    const text = formatRunReport(
      buildRunReport('gauntlet', 'greedy', runs, ['t-solo', 't-solo'], 1234),
    );
    expect(text).toContain('CLEAR RATE');
    expect(text).toContain('WHERE RUNS END');
  });

  it('counts where runs ended', () => {
    const encounters = ['t-solo', 't-brute-solo'];
    const runs = Array.from({ length: 20 }, (_, seed) =>
      runGauntlet({ db, policy: greedyPolicy, encounterIds: encounters, characterId: 't-frail', seed }),
    );
    const report = buildRunReport('gauntlet', 'greedy', runs, encounters, 1);
    const totalDeaths = report.deathsByCase.reduce((sum, row) => sum + row.deaths, 0);
    expect(totalDeaths).toBe(report.died + report.stalled);
  });
});

describe('seeds are reproducible from a report', () => {
  it('replays a single case from its recorded seed', () => {
    const original = fight('t-duo', 't-auditor', seedFromString('report-row'));
    const replayed = runFight({
      db,
      policy: greedyPolicy,
      encounterId: original.encounterId,
      characterId: 't-auditor',
      seed: original.seed,
    });
    expect(replayed).toEqual(original);
  });
});
