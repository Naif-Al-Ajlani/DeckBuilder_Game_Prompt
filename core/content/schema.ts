/**
 * Schemas for everything in /content.
 *
 * Two rules drive the shape of this file.
 *
 * 1. Content is data. A card is a list of keyword effects with numbers
 *    attached, never a bespoke function. There is no `if (card.id === 'bash')`
 *    anywhere in the game.
 *
 * 2. The keyword vocabulary is capped at KEYWORD_EFFECT_LIMIT for v1. If a card
 *    needs a keyword that does not exist yet, compose it from what is here or
 *    cut the card. A test enforces the cap, so this is not a guideline.
 *
 * Schemas are strict: an unknown field is an error, not something ignored. A
 * typo in a card's JSON should stop the build, not silently disable an effect.
 */

import { z } from 'zod';

/**
 * The keyword vocabulary. Every card, relic, and enemy action in the game is
 * built out of these and nothing else.
 *
 * M0 ships the five that the starter cards need. M1 fills this out as the
 * combat core lands. It must never exceed KEYWORD_EFFECT_LIMIT.
 */
export const KEYWORD_EFFECTS = [
  'damage',
  'block',
  'draw',
  'gainEnergy',
  'applyStatus',
] as const;

export type KeywordEffectKind = (typeof KEYWORD_EFFECTS)[number];

/** The hard cap on the keyword vocabulary for v1. See the note above. */
export const KEYWORD_EFFECT_LIMIT = 25;

/** Status effects that can be stacked on a combatant. Expanded in M1. */
export const STATUS_EFFECTS = ['strength', 'dexterity', 'vulnerable', 'weak'] as const;
export type StatusEffectId = (typeof STATUS_EFFECTS)[number];

/** Who an effect lands on, resolved at play time against the chosen target. */
export const EFFECT_TARGETS = ['self', 'target', 'allEnemies', 'randomEnemy'] as const;
export type EffectTarget = (typeof EFFECT_TARGETS)[number];

/** What the player must choose before a card can be played. */
export const CARD_TARGETING = ['none', 'enemy'] as const;
export type CardTargeting = (typeof CARD_TARGETING)[number];

export const CARD_TYPES = ['attack', 'skill', 'power'] as const;
export type CardType = (typeof CARD_TYPES)[number];

export const CARD_RARITIES = ['starter', 'common', 'uncommon', 'rare'] as const;
export type CardRarity = (typeof CARD_RARITIES)[number];

/** Identifiers are lowercase kebab-case so they are safe in save files and URLs. */
const idSchema = z
  .string()
  .min(1)
  .regex(/^[a-z][a-z0-9-]*$/, 'ids must be lowercase kebab-case, e.g. "iron-wave"');

const amountSchema = z.number().int().min(0).max(999);

/**
 * One keyword effect. `amount` means whatever the keyword says it means:
 * damage dealt, block gained, cards drawn, status stacks applied.
 */
export const cardEffectSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('damage'),
    amount: amountSchema,
    target: z.enum(EFFECT_TARGETS).default('target'),
    /** Repeats the whole hit, so it re-rolls per-hit modifiers. Used for multi-strikes. */
    times: z.number().int().min(1).max(20).default(1),
  }),
  z.strictObject({
    kind: z.literal('block'),
    amount: amountSchema,
    target: z.enum(EFFECT_TARGETS).default('self'),
  }),
  z.strictObject({
    kind: z.literal('draw'),
    amount: amountSchema,
  }),
  z.strictObject({
    kind: z.literal('gainEnergy'),
    amount: amountSchema,
  }),
  z.strictObject({
    kind: z.literal('applyStatus'),
    status: z.enum(STATUS_EFFECTS),
    amount: amountSchema,
    target: z.enum(EFFECT_TARGETS).default('target'),
  }),
]);

export type CardEffect = z.infer<typeof cardEffectSchema>;

/**
 * The upgraded face of a card. Only the fields that change are listed, so a
 * card that only gets stronger numbers does not restate its whole definition.
 */
export const cardUpgradeSchema = z.strictObject({
  name: z.string().min(1).optional(),
  cost: z.number().int().min(0).max(9).optional(),
  effects: z.array(cardEffectSchema).min(1).optional(),
  text: z.string().min(1),
});

export const cardSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1).max(24),
  type: z.enum(CARD_TYPES),
  rarity: z.enum(CARD_RARITIES),
  /** -1 is the conventional "X cost" marker; M1 decides whether v1 uses it. */
  cost: z.number().int().min(0).max(9),
  targeting: z.enum(CARD_TARGETING),
  effects: z.array(cardEffectSchema).min(1),
  /** Rules text shown on the card. Written by hand so it reads well. */
  text: z.string().min(1).max(160),
  upgrade: cardUpgradeSchema,
});

export type Card = z.infer<typeof cardSchema>;

/** A content file is an array of entries under a named key, so the file self-describes. */
export const cardFileSchema = z.strictObject({
  $schema: z.string().optional(),
  cards: z.array(cardSchema).min(1),
});

export type CardFile = z.infer<typeof cardFileSchema>;

/**
 * Cross-checks that a single file's schema cannot express: an attack that deals
 * no damage, a targeted card whose effects never touch the target, and so on.
 *
 * These are the mistakes that pass a schema and then produce a card that does
 * nothing in a fight.
 */
export function checkCardConsistency(card: Card): string[] {
  const problems: string[] = [];

  const faces: { label: string; effects: readonly CardEffect[] }[] = [
    { label: 'base', effects: card.effects },
    { label: 'upgrade', effects: card.upgrade.effects ?? card.effects },
  ];

  for (const face of faces) {
    const needsATarget = face.effects.some(
      (effect) => 'target' in effect && effect.target === 'target',
    );
    if (needsATarget && card.targeting === 'none') {
      problems.push(
        `${face.label} face has an effect aimed at "target" but the card is targeting: "none"`,
      );
    }
    if (!needsATarget && card.targeting === 'enemy') {
      problems.push(
        `${face.label} face asks the player to pick an enemy but no effect is aimed at "target"`,
      );
    }
    if (card.type === 'attack' && !face.effects.some((effect) => effect.kind === 'damage')) {
      problems.push(`${face.label} face is an attack that deals no damage`);
    }
    if (face.effects.every((effect) => 'amount' in effect && effect.amount === 0)) {
      problems.push(`${face.label} face has nothing but zero-amount effects, so it does nothing`);
    }
  }

  return problems;
}
