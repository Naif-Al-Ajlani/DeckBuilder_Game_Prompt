/**
 * Turns raw JSON from /content into a validated, indexed database that the rest
 * of the game reads from.
 *
 * The game never reads a JSON file directly. It asks the database for a card by
 * id and gets a parsed, schema-checked object or a thrown error naming the file
 * and the field. Content mistakes should be loud and early, not a card that
 * quietly does nothing on turn nine of a run.
 */

import {
  cardFileSchema,
  characterFileSchema,
  checkCardConsistency,
  checkEnemyConsistency,
  detectFileKind,
  encounterFileSchema,
  enemyFileSchema,
  type Card,
  type Character,
  type Encounter,
  type Enemy,
} from './schema';

/** One JSON file as loaded from disk or bundled by Metro. */
export interface ContentSource {
  /** Path shown in error messages, e.g. "content/cards/auditor.json". */
  readonly path: string;
  readonly data: unknown;
}

export interface ContentDatabase {
  readonly cards: ReadonlyMap<string, Card>;
  readonly enemies: ReadonlyMap<string, Enemy>;
  readonly encounters: ReadonlyMap<string, Encounter>;
  readonly characters: ReadonlyMap<string, Character>;
  /** Stable, id-sorted, so anything that iterates content stays deterministic. */
  readonly cardList: readonly Card[];
  readonly enemyList: readonly Enemy[];
  readonly encounterList: readonly Encounter[];
  readonly characterList: readonly Character[];
}

export class ContentError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`Content failed validation:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ContentError';
    this.problems = problems;
  }
}

function byId<T extends { id: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Validates every content file and collects every problem before throwing, not
 * just the first. One run of the validator should tell you everything that is
 * wrong.
 */
export function buildContentDatabase(sources: readonly ContentSource[]): ContentDatabase {
  const problems: string[] = [];
  const cards = new Map<string, Card>();
  const enemies = new Map<string, Enemy>();
  const encounters = new Map<string, Encounter>();
  const characters = new Map<string, Character>();
  const seenIn = new Map<string, string>();

  /** Rejects an id already used by anything, so a save never resolves ambiguously. */
  function claimId(kind: string, id: string, path: string): boolean {
    const previous = seenIn.get(id);
    if (previous !== undefined) {
      problems.push(`${path}: duplicate ${kind} id "${id}" (also in ${previous})`);
      return false;
    }
    seenIn.set(id, path);
    return true;
  }

  for (const source of sources) {
    const kind = detectFileKind(source.data);
    if (kind === null) {
      problems.push(
        `${source.path}: cannot tell what this file is. ` +
          `A content file needs a top-level "cards", "enemies", "encounters", or "characters" array.`,
      );
      continue;
    }

    const schema =
      kind === 'cards'
        ? cardFileSchema
        : kind === 'enemies'
          ? enemyFileSchema
          : kind === 'encounters'
            ? encounterFileSchema
            : characterFileSchema;
    const parsed = schema.safeParse(source.data);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const where = issue.path.length > 0 ? issue.path.join('.') : '(root)';
        problems.push(`${source.path}: ${where}: ${issue.message}`);
      }
      continue;
    }

    if ('cards' in parsed.data) {
      for (const card of parsed.data.cards) {
        if (!claimId('card', card.id, source.path)) continue;
        for (const problem of checkCardConsistency(card)) {
          problems.push(`${source.path}: card "${card.id}": ${problem}`);
        }
        cards.set(card.id, card);
      }
    } else if ('enemies' in parsed.data) {
      for (const enemy of parsed.data.enemies) {
        if (!claimId('enemy', enemy.id, source.path)) continue;
        for (const problem of checkEnemyConsistency(enemy)) {
          problems.push(`${source.path}: enemy "${enemy.id}": ${problem}`);
        }
        enemies.set(enemy.id, enemy);
      }
    } else if ('encounters' in parsed.data) {
      for (const encounter of parsed.data.encounters) {
        if (!claimId('encounter', encounter.id, source.path)) continue;
        encounters.set(encounter.id, encounter);
      }
    } else {
      for (const character of parsed.data.characters) {
        if (!claimId('character', character.id, source.path)) continue;
        characters.set(character.id, character);
      }
    }
  }

  // Cross-file check: an encounter that names an enemy which does not exist
  // would crash at the start of a fight, which is the worst time to find out.
  for (const encounter of encounters.values()) {
    for (const enemyId of encounter.enemies) {
      if (!enemies.has(enemyId)) {
        problems.push(
          `encounter "${encounter.id}" references enemy "${enemyId}", which does not exist`,
        );
      }
    }
  }

  // A starting deck that names a card which does not exist would crash on the
  // first turn of a run.
  for (const character of characters.values()) {
    for (const cardId of character.startingDeck) {
      if (!cards.has(cardId)) {
        problems.push(
          `character "${character.id}" starts with card "${cardId}", which does not exist`,
        );
      }
    }
  }

  if (problems.length > 0) {
    throw new ContentError(problems);
  }

  return {
    cards,
    enemies,
    encounters,
    characters,
    cardList: byId([...cards.values()]),
    enemyList: byId([...enemies.values()]),
    encounterList: byId([...encounters.values()]),
    characterList: byId([...characters.values()]),
  };
}

/** Looks up a card, throwing with the id rather than returning undefined. */
export function requireCard(db: ContentDatabase, id: string): Card {
  const card = db.cards.get(id);
  if (card === undefined) throw new Error(`No card with id "${id}" in the content database`);
  return card;
}

export function requireEnemy(db: ContentDatabase, id: string): Enemy {
  const enemy = db.enemies.get(id);
  if (enemy === undefined) throw new Error(`No enemy with id "${id}" in the content database`);
  return enemy;
}

export function requireEncounter(db: ContentDatabase, id: string): Encounter {
  const encounter = db.encounters.get(id);
  if (encounter === undefined) {
    throw new Error(`No encounter with id "${id}" in the content database`);
  }
  return encounter;
}

export function requireCharacter(db: ContentDatabase, id: string): Character {
  const character = db.characters.get(id);
  if (character === undefined) {
    throw new Error(`No character with id "${id}" in the content database`);
  }
  return character;
}
