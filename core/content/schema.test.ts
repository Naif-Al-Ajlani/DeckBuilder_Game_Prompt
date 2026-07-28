import { describe, expect, it } from 'vitest';
import {
  cardSchema,
  checkCardConsistency,
  KEYWORD_EFFECTS,
  KEYWORD_EFFECT_LIMIT,
  type Card,
} from './schema';
import { buildContentDatabase, ContentError, requireCard } from './database';
import { CONTENT } from '../../content';

/** A minimal valid card, spread over in tests that want one field wrong. */
function validCard(overrides: Partial<Card> = {}): unknown {
  return {
    id: 'test-card',
    name: 'Test Card',
    type: 'attack',
    rarity: 'common',
    cost: 1,
    targeting: 'enemy',
    effects: [{ kind: 'damage', amount: 6 }],
    text: 'Deal 6 damage.',
    upgrade: { effects: [{ kind: 'damage', amount: 9 }], text: 'Deal 9 damage.' },
    ...overrides,
  };
}

describe('keyword vocabulary', () => {
  it('stays within the v1 cap', () => {
    // If this fails, do not raise the cap. Compose the card from existing
    // keywords or cut the card.
    expect(KEYWORD_EFFECTS.length).toBeLessThanOrEqual(KEYWORD_EFFECT_LIMIT);
  });

  it('has no duplicate keywords', () => {
    expect(new Set(KEYWORD_EFFECTS).size).toBe(KEYWORD_EFFECTS.length);
  });
});

describe('cardSchema', () => {
  it('accepts a well-formed card', () => {
    expect(cardSchema.safeParse(validCard()).success).toBe(true);
  });

  it('fills in effect target defaults', () => {
    const parsed = cardSchema.parse(validCard());
    expect(parsed.effects[0]).toMatchObject({ kind: 'damage', target: 'target', times: 1 });
  });

  it('rejects an unknown field instead of ignoring it', () => {
    // A typo in a card's JSON must stop the build, not silently disable an effect.
    const result = cardSchema.safeParse(validCard({ damage: 6 } as Partial<Card>));
    expect(result.success).toBe(false);
  });

  it('rejects an unknown effect keyword', () => {
    const result = cardSchema.safeParse(
      validCard({ effects: [{ kind: 'explode', amount: 3 }] } as unknown as Partial<Card>),
    );
    expect(result.success).toBe(false);
  });

  it('rejects ids that are not kebab-case', () => {
    for (const id of ['Strike', 'iron_wave', '9-lives', 'iron wave', '']) {
      expect(cardSchema.safeParse(validCard({ id })).success).toBe(false);
    }
  });

  it('rejects a card with no effects', () => {
    expect(cardSchema.safeParse(validCard({ effects: [] })).success).toBe(false);
  });

  it('requires an upgrade face', () => {
    const card = validCard() as Record<string, unknown>;
    delete card.upgrade;
    expect(cardSchema.safeParse(card).success).toBe(false);
  });
});

describe('checkCardConsistency', () => {
  it('passes a coherent card', () => {
    expect(checkCardConsistency(cardSchema.parse(validCard()))).toEqual([]);
  });

  it('catches an attack that deals no damage', () => {
    const card = cardSchema.parse(
      validCard({
        type: 'attack',
        targeting: 'none',
        effects: [{ kind: 'block', amount: 5 }],
        upgrade: { effects: [{ kind: 'block', amount: 8 }], text: 'Gain 8 Block.' },
      } as Partial<Card>),
    );
    expect(checkCardConsistency(card).join(' ')).toMatch(/attack that deals no damage/);
  });

  it('catches a card that asks for a target it never uses', () => {
    const card = cardSchema.parse(
      validCard({
        type: 'skill',
        targeting: 'enemy',
        effects: [{ kind: 'block', amount: 5 }],
        upgrade: { effects: [{ kind: 'block', amount: 8 }], text: 'Gain 8 Block.' },
      } as Partial<Card>),
    );
    expect(checkCardConsistency(card).join(' ')).toMatch(/no effect is aimed at "target"/);
  });

  it('catches an effect aimed at a target the card never asks for', () => {
    const card = cardSchema.parse(
      validCard({ targeting: 'none' } as Partial<Card>),
    );
    expect(checkCardConsistency(card).join(' ')).toMatch(/targeting: "none"/);
  });

  it('checks the upgrade face too, not just the base face', () => {
    const card = cardSchema.parse(
      validCard({
        upgrade: { effects: [{ kind: 'block', amount: 8 }], text: 'Gain 8 Block.' },
      } as Partial<Card>),
    );
    const problems = checkCardConsistency(card).join(' ');
    expect(problems).toMatch(/upgrade face/);
    expect(problems).not.toMatch(/base face/);
  });
});

describe('buildContentDatabase', () => {
  it('reports every problem at once rather than stopping at the first', () => {
    let caught: ContentError | undefined;
    try {
      buildContentDatabase([
        { path: 'a.json', data: { cards: [validCard({ id: 'bad id' }), validCard({ cost: 99 })] } },
      ]);
    } catch (error) {
      caught = error as ContentError;
    }
    expect(caught).toBeInstanceOf(ContentError);
    expect((caught as ContentError).problems.length).toBeGreaterThan(1);
  });

  it('names the file in every problem', () => {
    try {
      buildContentDatabase([{ path: 'content/cards/oops.json', data: { cards: [{}] } }]);
      expect.unreachable('should have thrown');
    } catch (error) {
      for (const problem of (error as ContentError).problems) {
        expect(problem).toContain('content/cards/oops.json');
      }
    }
  });

  it('rejects a duplicate id across files', () => {
    try {
      buildContentDatabase([
        { path: 'a.json', data: { cards: [validCard()] } },
        { path: 'b.json', data: { cards: [validCard()] } },
      ]);
      expect.unreachable('should have thrown');
    } catch (error) {
      expect((error as ContentError).problems.join(' ')).toMatch(/duplicate card id "test-card"/);
    }
  });

  it('sorts the card list by id so iteration is deterministic', () => {
    const db = buildContentDatabase([
      {
        path: 'a.json',
        data: { cards: [validCard({ id: 'zeta' }), validCard({ id: 'alpha' })] },
      },
    ]);
    expect(db.cardList.map((card) => card.id)).toEqual(['alpha', 'zeta']);
  });
});

describe('bundled content', () => {
  it('loads and validates at import time', () => {
    expect(CONTENT.cardList.length).toBeGreaterThan(0);
  });

  it('has the starter cards the game needs to deal an opening hand', () => {
    expect(requireCard(CONTENT, 'strike').type).toBe('attack');
    expect(requireCard(CONTENT, 'defend').type).toBe('skill');
  });

  it('throws a named error for a card that does not exist', () => {
    expect(() => requireCard(CONTENT, 'no-such-card')).toThrow(/no-such-card/);
  });
});
