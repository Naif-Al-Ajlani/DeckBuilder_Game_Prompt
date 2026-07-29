/**
 * `npm run sim` — the simulation harness entry point.
 *
 * Examples:
 *   npm run sim                                  # the default sweep
 *   npm run sim -- --runs 10000 --policy greedy
 *   npm run sim -- --mode gauntlet --runs 2000
 *   npm run sim -- --encounter intake-lien-holder --policy random --runs 500
 *
 * Everything is seeded. `--seed` reproduces a previous sweep exactly.
 */

import { CONTENT } from '../content';
import { requireCharacter } from '../core/content/database';
import { seedFromString, type RngState } from '../core/rng';
import { POLICIES, requirePolicy } from './policy';
import { runFight, runGauntlet, type FightResult, type RunResult } from './runner';
import {
  buildFightReport,
  buildRunReport,
  formatFightReport,
  formatRunReport,
} from './report';
import { DIM, GREEN, RED, RESET, YELLOW } from '../scripts/ansi';

interface Args {
  runs: number;
  policy: string;
  mode: 'fight' | 'gauntlet' | 'sweep';
  encounter: string | undefined;
  seed: RngState;
  character: string;
  deck: 'starter' | 'full';
}

function parseArgs(argv: readonly string[]): Args {
  const args: Args = {
    runs: 10000,
    policy: 'greedy',
    mode: 'sweep',
    encounter: undefined,
    seed: seedFromString('arrears'),
    character: 'auditor',
    deck: 'starter',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    switch (flag) {
      case '--runs':
        args.runs = Number(value);
        i += 1;
        break;
      case '--policy':
        args.policy = String(value);
        i += 1;
        break;
      case '--mode':
        args.mode = String(value) as Args['mode'];
        i += 1;
        break;
      case '--encounter':
        args.encounter = String(value);
        args.mode = 'fight';
        i += 1;
        break;
      case '--seed':
        args.seed = seedFromString(String(value));
        i += 1;
        break;
      case '--character':
        args.character = String(value);
        i += 1;
        break;
      case '--deck':
        args.deck = String(value) as Args['deck'];
        i += 1;
        break;
      case '--help':
      case '-h':
        printHelp();
        process.exit(0);
        break;
      default:
        if (flag !== undefined && flag.startsWith('--')) {
          console.error(`${RED}Unknown flag ${flag}${RESET}`);
          printHelp();
          process.exit(1);
        }
    }
  }

  if (!Number.isFinite(args.runs) || args.runs < 1) {
    console.error(`${RED}--runs must be a positive number${RESET}`);
    process.exit(1);
  }
  return args;
}

function printHelp(): void {
  console.log(`
  npm run sim -- [options]

    --runs <n>         how many cases or runs to play      (default 10000)
    --policy <name>    ${Object.keys(POLICIES).join(' | ')}                      (default greedy)
    --mode <mode>      fight | gauntlet | sweep            (default sweep)
    --encounter <id>   simulate one encounter (implies --mode fight)
    --character <id>   which character to play             (default auditor)
    --deck <kind>      starter | full                      (default starter)
                       full adds one of every card, so the whole pool is
                       exercised before card rewards exist in M4
    --seed <text>      any string; the whole sweep derives from it
`);
}

/** Derives a per-case seed from the sweep seed, so any single case is replayable. */
function caseSeed(sweepSeed: RngState, index: number): RngState {
  return seedFromString(`${sweepSeed}:${index}`);
}

/**
 * The deck the bot plays with.
 *
 * Card rewards arrive in M4, so until then the starting deck is the only deck a
 * run ever has — and it holds three distinct cards, which makes card play
 * frequency almost meaningless for the other seven. `--deck full` adds one of
 * every card, standing in for a mid-run deck so the whole pool gets exercised.
 */
function buildDeck(args: Args): string[] {
  const character = requireCharacter(CONTENT, args.character);
  const deck = [...character.startingDeck];
  if (args.deck === 'full') {
    for (const card of CONTENT.cardList) {
      if (!deck.includes(card.id)) deck.push(card.id);
    }
  }
  return deck;
}

/**
 * Act 1, easiest first.
 *
 * The content database sorts by id, which is alphabetical and would put the
 * Lien Holder first — a gauntlet that opens with its hardest case tells you
 * nothing about pacing. Ordering by total enemy Standing is a stand-in until M4
 * brings the real map and its node ordering.
 */
function act1InDifficultyOrder(): string[] {
  return CONTENT.encounterList
    .filter((encounter) => encounter.act === 1)
    .map((encounter) => {
      const standing = encounter.enemies.reduce((sum, enemyId) => {
        const enemy = CONTENT.enemies.get(enemyId);
        if (enemy === undefined) return sum;
        const [low, high] = enemy.hp;
        return sum + (low + high) / 2;
      }, 0);
      return { id: encounter.id, standing };
    })
    .sort((a, b) => a.standing - b.standing || (a.id < b.id ? -1 : 1))
    .map((entry) => entry.id);
}

function simulateFights(args: Args, encounterId: string, deck: readonly string[]): FightResult[] {
  const policy = requirePolicy(args.policy);
  const results: FightResult[] = [];
  for (let i = 0; i < args.runs; i += 1) {
    results.push(
      runFight({
        db: CONTENT,
        policy,
        encounterId,
        characterId: args.character,
        seed: caseSeed(args.seed, i),
        deck,
      }),
    );
  }
  return results;
}

function simulateGauntlets(
  args: Args,
  encounterIds: readonly string[],
  deck: readonly string[],
): RunResult[] {
  const policy = requirePolicy(args.policy);
  const results: RunResult[] = [];
  for (let i = 0; i < args.runs; i += 1) {
    results.push(
      runGauntlet({
        db: CONTENT,
        policy,
        encounterIds,
        characterId: args.character,
        seed: caseSeed(args.seed, i),
        deck,
      }),
    );
  }
  return results;
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const character = requireCharacter(CONTENT, args.character);
  const deck = buildDeck(args);

  const act1 = act1InDifficultyOrder();

  console.log('');
  console.log(`${DIM}Arrears — simulation harness${RESET}`);
  console.log(
    `${DIM}seed ${args.seed} · character ${character.name} · ` +
      `${args.deck} deck of ${deck.length}${RESET}`,
  );

  let totalIllegal = 0;
  let totalStalls = 0;

  if (args.mode === 'gauntlet') {
    const started = Date.now();
    const results = simulateGauntlets(args, act1, deck);
    const report = buildRunReport(
      `GAUNTLET — ${act1.length} cases back to back, Standing carrying over`,
      args.policy,
      results,
      act1,
      Date.now() - started,
    );
    console.log(formatRunReport(report));
    totalStalls += report.stalled;
    totalIllegal += results.reduce(
      (sum, run) => sum + run.fights.reduce((s, fight) => s + fight.illegalIntents, 0),
      0,
    );
  } else {
    const encounters =
      args.mode === 'fight' && args.encounter !== undefined ? [args.encounter] : act1;

    // A sweep splits the run budget across every encounter so each gets a
    // meaningful sample rather than one encounter getting all of it.
    const perEncounter =
      args.mode === 'fight' ? args.runs : Math.max(1, Math.floor(args.runs / encounters.length));

    for (const encounterId of encounters) {
      const started = Date.now();
      const results = simulateFights({ ...args, runs: perEncounter }, encounterId, deck);
      const report = buildFightReport(
        `${encounterId}`,
        args.policy,
        results,
        deck,
        Date.now() - started,
      );
      console.log(formatFightReport(report));
      totalIllegal += report.illegalIntents;
      totalStalls += report.turnLimitHits;
    }
  }

  const problems: string[] = [];
  if (totalIllegal > 0) problems.push(`${totalIllegal} illegal intents`);
  if (totalStalls > 0) problems.push(`${totalStalls} cases hit the turn limit`);

  if (problems.length > 0) {
    console.log(`${YELLOW}  Finished with: ${problems.join(', ')}.${RESET}`);
  } else {
    console.log(`${GREEN}  No crashes, no stalls, no illegal intents.${RESET}`);
  }
  console.log('');
}

main();
