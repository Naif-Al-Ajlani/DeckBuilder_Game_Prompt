/**
 * Turns raw JSON from /content into a validated, indexed database that the rest
 * of the game reads from.
 *
 * The game never reads a JSON file directly. It asks the database for a card by
 * id and gets a parsed, schema-checked object or a thrown error naming the file
 * and the field. Content mistakes should be loud and early, not a card that
 * quietly does nothing on turn nine of a run.
 */

import { checkCardConsistency, cardFileSchema, type Card } from './schema';

/** One JSON file as loaded from disk or bundled by Metro. */
export interface ContentSource {
  /** Path shown in error messages, e.g. "content/cards/starter.json". */
  readonly path: string;
  readonly data: unknown;
}

export interface ContentDatabase {
  readonly cards: ReadonlyMap<string, Card>;
  /** Stable, id-sorted, so anything that iterates content stays deterministic. */
  readonly cardList: readonly Card[];
}

export class ContentError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`Content failed validation:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ContentError';
    this.problems = problems;
  }
}

/** Validates card files and collects every problem before throwing, not just the first. */
export function buildContentDatabase(sources: readonly ContentSource[]): ContentDatabase {
  const problems: string[] = [];
  const cards = new Map<string, Card>();
  const seenIn = new Map<string, string>();

  for (const source of sources) {
    const parsed = cardFileSchema.safeParse(source.data);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const where = issue.path.length > 0 ? issue.path.join('.') : '(root)';
        problems.push(`${source.path}: ${where}: ${issue.message}`);
      }
      continue;
    }

    for (const card of parsed.data.cards) {
      const previous = seenIn.get(card.id);
      if (previous !== undefined) {
        problems.push(`${source.path}: duplicate card id "${card.id}" (also in ${previous})`);
        continue;
      }
      seenIn.set(card.id, source.path);

      for (const problem of checkCardConsistency(card)) {
        problems.push(`${source.path}: card "${card.id}": ${problem}`);
      }
      cards.set(card.id, card);
    }
  }

  if (problems.length > 0) {
    throw new ContentError(problems);
  }

  const cardList = [...cards.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { cards, cardList };
}

/** Looks up a card, throwing with the id rather than returning undefined. */
export function requireCard(db: ContentDatabase, id: string): Card {
  const card = db.cards.get(id);
  if (card === undefined) {
    throw new Error(`No card with id "${id}" in the content database`);
  }
  return card;
}
