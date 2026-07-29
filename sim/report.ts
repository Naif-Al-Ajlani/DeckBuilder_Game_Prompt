/**
 * Turning simulation results into something a person can read and act on.
 *
 * The numbers the brief asks for: win rate, average turns per case, the
 * distribution of damage taken, and how often each card gets played. The last
 * one is the most useful for balance — a card the greedy bot never plays is
 * either too expensive, too weak, or badly worded, and a card it always plays
 * is probably the only real choice in the deck.
 */

import { asPercent, histogram, summarize, tally, type Summary } from './stats';
import type { FightResult, RunResult } from './runner';

export interface CardPlayRow {
  readonly cardId: string;
  readonly plays: number;
  /** Plays per case, so decks of different lengths compare. */
  readonly perFight: number;
  /** Share of all cards played. */
  readonly share: number;
}

export interface FightReport {
  readonly label: string;
  readonly policy: string;
  readonly fights: number;
  readonly wins: number;
  readonly losses: number;
  readonly turnLimitHits: number;
  readonly winRate: number;
  readonly turns: Summary;
  readonly damageTaken: Summary;
  readonly damageHistogram: { from: number; to: number; count: number }[];
  readonly cardPlays: readonly CardPlayRow[];
  /** Cards in the deck that were never played once. */
  readonly neverPlayed: readonly string[];
  readonly illegalIntents: number;
  readonly elapsedMs: number;
}

export function buildFightReport(
  label: string,
  policy: string,
  results: readonly FightResult[],
  deck: readonly string[],
  elapsedMs: number,
): FightReport {
  if (results.length === 0) throw new Error('buildFightReport() needs at least one result');

  const wins = results.filter((result) => result.outcome === 'won').length;
  const losses = results.filter((result) => result.outcome === 'lost').length;
  const turnLimitHits = results.filter((result) => result.outcome === 'turnLimit').length;

  const allPlays = results.flatMap((result) => result.cardsPlayed);
  const totalPlays = allPlays.length;
  const counted = tally(allPlays);

  const cardPlays: CardPlayRow[] = counted.map((row) => ({
    cardId: row.key,
    plays: row.count,
    perFight: row.count / results.length,
    share: totalPlays === 0 ? 0 : row.count / totalPlays,
  }));

  const played = new Set(allPlays);
  const neverPlayed = [...new Set(deck)].filter((cardId) => !played.has(cardId)).sort();

  const damage = results.map((result) => result.damageTaken);

  return {
    label,
    policy,
    fights: results.length,
    wins,
    losses,
    turnLimitHits,
    winRate: wins / results.length,
    turns: summarize(results.map((result) => result.turns)),
    damageTaken: summarize(damage),
    damageHistogram: histogram(damage, 10),
    cardPlays,
    neverPlayed,
    illegalIntents: results.reduce((sum, result) => sum + result.illegalIntents, 0),
    elapsedMs,
  };
}

export interface RunReport {
  readonly label: string;
  readonly policy: string;
  readonly runs: number;
  readonly cleared: number;
  readonly died: number;
  readonly stalled: number;
  readonly clearRate: number;
  readonly casesCleared: Summary;
  readonly hpAtEnd: Summary;
  readonly totalTurns: Summary;
  /** How often the run ended at each position in the gauntlet. */
  readonly deathsByCase: readonly { index: number; encounterId: string; deaths: number }[];
  readonly elapsedMs: number;
}

export function buildRunReport(
  label: string,
  policy: string,
  results: readonly RunResult[],
  encounterIds: readonly string[],
  elapsedMs: number,
): RunReport {
  if (results.length === 0) throw new Error('buildRunReport() needs at least one result');

  const deaths = encounterIds.map((encounterId, index) => ({
    index,
    encounterId,
    deaths: results.filter(
      (result) => result.outcome !== 'cleared' && result.casesCleared === index,
    ).length,
  }));

  return {
    label,
    policy,
    runs: results.length,
    cleared: results.filter((result) => result.outcome === 'cleared').length,
    died: results.filter((result) => result.outcome === 'died').length,
    stalled: results.filter((result) => result.outcome === 'stalled').length,
    clearRate: results.filter((result) => result.outcome === 'cleared').length / results.length,
    casesCleared: summarize(results.map((result) => result.casesCleared)),
    hpAtEnd: summarize(results.map((result) => result.hpAtEnd)),
    totalTurns: summarize(results.map((result) => result.totalTurns)),
    deathsByCase: deaths,
    elapsedMs,
  };
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const BAR = '█';

function bar(fraction: number, width = 24): string {
  const filled = Math.round(Math.max(0, Math.min(1, fraction)) * width);
  return BAR.repeat(filled).padEnd(width, '·');
}

function rule(width = 66): string {
  return '─'.repeat(width);
}

function summaryLine(label: string, summary: Summary, unit = ''): string {
  return (
    `  ${label.padEnd(16)} ` +
    `mean ${summary.mean.toFixed(1)}${unit}`.padEnd(14) +
    `median ${summary.median}${unit}`.padEnd(15) +
    `p90 ${summary.p90}${unit}`.padEnd(11) +
    `max ${summary.max}${unit}`
  );
}

export function formatFightReport(report: FightReport): string {
  const lines: string[] = [];

  lines.push(rule());
  lines.push(`  ${report.label}`);
  lines.push(`  policy: ${report.policy}    cases: ${report.fights}`);
  lines.push(rule());
  lines.push('');

  lines.push(`  WIN RATE   ${bar(report.winRate)}  ${asPercent(report.winRate)}`);
  lines.push(
    `  ${report.wins} won · ${report.losses} lost` +
      (report.turnLimitHits > 0 ? ` · ${report.turnLimitHits} hit the turn limit` : ''),
  );
  lines.push('');

  lines.push('  TURNS PER CASE');
  lines.push(summaryLine('turns', report.turns));
  lines.push('');

  lines.push('  STANDING LOST');
  lines.push(summaryLine('damage taken', report.damageTaken));
  lines.push('');

  lines.push('  DAMAGE TAKEN DISTRIBUTION');
  const peak = Math.max(...report.damageHistogram.map((bucket) => bucket.count), 1);
  for (const bucket of report.damageHistogram) {
    const range = `${bucket.from}-${bucket.to - 1}`.padStart(8);
    lines.push(
      `  ${range}  ${bar(bucket.count / peak, 32)} ${String(bucket.count).padStart(6)}`,
    );
  }
  lines.push('');

  lines.push('  CARD PLAY FREQUENCY');
  lines.push(`  ${'card'.padEnd(20)}${'plays'.padStart(9)}${'per case'.padStart(11)}${'share'.padStart(9)}`);
  for (const row of report.cardPlays) {
    lines.push(
      `  ${row.cardId.padEnd(20)}${String(row.plays).padStart(9)}` +
        `${row.perFight.toFixed(2).padStart(11)}${asPercent(row.share).padStart(9)}`,
    );
  }

  if (report.neverPlayed.length > 0) {
    lines.push('');
    lines.push(`  NEVER PLAYED: ${report.neverPlayed.join(', ')}`);
    lines.push('  A card the bot never plays is too expensive, too weak, or badly worded.');
  }

  if (report.illegalIntents > 0) {
    lines.push('');
    lines.push(`  !! ${report.illegalIntents} illegal intents were refused by the rules.`);
    lines.push('  !! That is a bug in a policy or in legalOptions, not a balance finding.');
  }

  lines.push('');
  lines.push(`  ${(report.elapsedMs / 1000).toFixed(1)}s`);
  lines.push('');
  return lines.join('\n');
}

export function formatRunReport(report: RunReport): string {
  const lines: string[] = [];

  lines.push(rule());
  lines.push(`  ${report.label}`);
  lines.push(`  policy: ${report.policy}    runs: ${report.runs}`);
  lines.push(rule());
  lines.push('');

  lines.push(`  CLEAR RATE ${bar(report.clearRate)}  ${asPercent(report.clearRate)}`);
  lines.push(
    `  ${report.cleared} cleared · ${report.died} died` +
      (report.stalled > 0 ? ` · ${report.stalled} stalled` : ''),
  );
  lines.push('');

  lines.push('  PER RUN');
  lines.push(summaryLine('cases cleared', report.casesCleared));
  lines.push(summaryLine('Standing left', report.hpAtEnd));
  lines.push(summaryLine('total turns', report.totalTurns));
  lines.push('');

  lines.push('  WHERE RUNS END');
  const worst = Math.max(...report.deathsByCase.map((row) => row.deaths), 1);
  for (const row of report.deathsByCase) {
    lines.push(
      `  ${String(row.index + 1).padStart(2)}. ${row.encounterId.padEnd(30)}` +
        `${bar(row.deaths / worst, 20)} ${String(row.deaths).padStart(6)}`,
    );
  }

  lines.push('');
  lines.push(`  ${(report.elapsedMs / 1000).toFixed(1)}s`);
  lines.push('');
  return lines.join('\n');
}
