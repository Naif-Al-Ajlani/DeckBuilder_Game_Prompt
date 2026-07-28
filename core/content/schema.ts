/**
 * Schemas for everything in /content.
 *
 * Two rules drive the shape of this file.
 *
 * 1. Content is data. A card is a list of keyword effects with numbers
 *    attached, never a bespoke function. There is no `if (card.id === 'levy')`
 *    anywhere in the game.
 *
 * 2. The keyword vocabulary is capped at KEYWORD_EFFECT_LIMIT for v1. If a card
 *    needs a keyword that does not exist yet, compose it from what is here or
 *    cut the card. A test enforces the cap, so this is not a guideline.
 *
 * Schemas are strict: an unknown field is an error, not something ignored. A
 * typo in a card's JSON should stop the build, not silently disable an effect.
 *
 * Naming follows THEME.md. Standing is hit points, Hours is energy, Stay is
 * block.
 */

import { z } from 'zod';

/**
 * The keyword vocabulary. Every card and every enemy action in the game is
 * built out of these and nothing else.
 *
 * It must never exceed KEYWORD_EFFECT_LIMIT.
 */
export const KEYWORD_EFFECTS = [
  'damage',
  'block',
  'draw',
  'gainEnergy',
  'applyStatus',
  'loseHp',
] as const;

export type KeywordEffectKind = (typeof KEYWORD_EFFECTS)[number];

/** The hard cap on the keyword vocabulary for v1. See the note above. */
export const KEYWORD_EFFECT_LIMIT = 25;

/** Status effects. Behavior lives in core/statuses.ts; these are the ids. */
export const STATUS_EFFECTS = [
  'authority',
  'diligence',
  'liable',
  'discredited',
  'interest',
] as const;
export type StatusId = (typeof STATUS_EFFECTS)[number];

/**
 * Who an effect lands on, resolved at play time.
 *
 * "target" means the opponent picked by the player, or — when an enemy acts —
 * the Auditor. "self" means whoever is acting.
 */
export const EFFECT_TARGETS = ['self', 'target', 'allEnemies', 'randomEnemy'] as const;
export type EffectTarget = (typeof EFFECT_TARGETS)[number];

/** What the player must choose before a card can be played. */
export const CARD_TARGETING = ['none', 'enemy'] as const;
export type CardTargeting = (typeof CARD_TARGETING)[number];

export const CARD_TYPES = ['attack', 'skill', 'power'] as const;
export type CardType = (typeof CARD_TYPES)[number];

export const CARD_RARITIES = ['starter', 'common', 'uncommon', 'rare'] as const;
export type CardRarity = (typeof CARD_RARITIES)[number];

/** Drives the telegraph the player reads before deciding anything. */
export const ENEMY_ACTION_KINDS = ['attack', 'defend', 'debuff', 'buff'] as const;
export type EnemyActionKind = (typeof ENEMY_ACTION_KINDS)[number];

export const ENEMY_TIERS = ['normal', 'elite', 'boss'] as const;
export type EnemyTier = (typeof ENEMY_TIERS)[number];

/** Geometric silhouettes. There is no art in v1; an enemy is a shape and a color. */
export const ENEMY_SILHOUETTES = ['slab', 'spire', 'coil', 'ledger', 'swarm'] as const;
export type EnemySilhouette = (typeof ENEMY_SILHOUETTES)[number];

/** Identifiers are lowercase kebab-case so they are safe in save files and URLs. */
const idSchema = z
  .string()
  .min(1)
  .regex(/^[a-z][a-z0-9-]*$/, 'ids must be lowercase kebab-case, e.g. "writ-of-seizure"');

const amountSchema = z.number().int().min(0).max(999);
const hexColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'colors must be #RRGGBB');

/**
 * One keyword effect. `amount` means whatever the keyword says it means:
 * damage dealt, Stay gained, cards drawn, status stacks applied.
 */
export const cardEffectSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('damage'),
    amount: amountSchema,
    target: z.enum(EFFECT_TARGETS).default('target'),
    /** Repeats the whole hit, so Stay is chewed through one hit at a time. */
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
  z.strictObject({
    /** Ignores Stay. Used for costs the player pays, and for Interest ticking. */
    kind: z.literal('loseHp'),
    amount: amountSchema,
    target: z.enum(EFFECT_TARGETS).default('self'),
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
  cost: z.number().int().min(0).max(9),
  targeting: z.enum(CARD_TARGETING),
  effects: z.array(cardEffectSchema).min(1),
  /** Rules text shown on the card. Written by hand so it reads well. */
  text: z.string().min(1).max(160),
  upgrade: cardUpgradeSchema,
});

export type Card = z.infer<typeof cardSchema>;

/**
 * One thing an enemy can do on its turn.
 *
 * `weight` drives the seeded roll. `maxInARow` stops an enemy repeating itself
 * into a boring pattern, and is the reason enemy state tracks its last action.
 */
export const enemyActionSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1).max(24),
  kind: z.enum(ENEMY_ACTION_KINDS),
  weight: z.number().int().min(1).max(100),
  maxInARow: z.number().int().min(1).max(9).optional(),
  effects: z.array(cardEffectSchema).min(1),
});

export type EnemyAction = z.infer<typeof enemyActionSchema>;

export const enemySchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1).max(24),
  tier: z.enum(ENEMY_TIERS),
  /** Standing is rolled from this inclusive range at the start of the case. */
  hp: z.tuple([z.number().int().min(1).max(999), z.number().int().min(1).max(999)]),
  silhouette: z.enum(ENEMY_SILHOUETTES),
  color: hexColorSchema,
  actions: z.array(enemyActionSchema).min(1),
  /** A scripted opener, so a fight's first turn is designed rather than rolled. */
  firstAction: idSchema.optional(),
});

export type Enemy = z.infer<typeof enemySchema>;

export const encounterSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1).max(32),
  act: z.number().int().min(1).max(3),
  kind: z.enum(ENEMY_TIERS),
  enemies: z.array(idSchema).min(1).max(5),
});

export type Encounter = z.infer<typeof encounterSchema>;

/**
 * A playable character.
 *
 * Starting Standing, Hours per turn and the opening deck are tuning numbers, so
 * they live in content rather than in code.
 */
export const characterSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1).max(24),
  description: z.string().min(1).max(160),
  maxHp: z.number().int().min(1).max(999),
  energyPerTurn: z.number().int().min(1).max(9),
  cardsPerTurn: z.number().int().min(1).max(10),
  handLimit: z.number().int().min(1).max(20),
  /** Card ids, repeated for duplicates. */
  startingDeck: z.array(idSchema).min(1).max(40),
});

export type Character = z.infer<typeof characterSchema>;

export const cardFileSchema = z.strictObject({
  $schema: z.string().optional(),
  cards: z.array(cardSchema).min(1),
});

export const characterFileSchema = z.strictObject({
  $schema: z.string().optional(),
  characters: z.array(characterSchema).min(1),
});

export const enemyFileSchema = z.strictObject({
  $schema: z.string().optional(),
  enemies: z.array(enemySchema).min(1),
});

export const encounterFileSchema = z.strictObject({
  $schema: z.string().optional(),
  encounters: z.array(encounterSchema).min(1),
});

/** Which schema a content file should be checked against, from its top-level key. */
export type ContentFileKind = 'cards' | 'enemies' | 'encounters' | 'characters';

export function detectFileKind(data: unknown): ContentFileKind | null {
  if (typeof data !== 'object' || data === null) return null;
  const record = data as Record<string, unknown>;
  if (Array.isArray(record.cards)) return 'cards';
  if (Array.isArray(record.enemies)) return 'enemies';
  if (Array.isArray(record.encounters)) return 'encounters';
  if (Array.isArray(record.characters)) return 'characters';
  return null;
}

/**
 * Cross-checks that a schema cannot express: an attack that deals no damage, a
 * targeted card whose effects never touch the target, and so on.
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
    if (face.effects.every((effect) => effect.amount === 0)) {
      problems.push(`${face.label} face has nothing but zero-amount effects, so it does nothing`);
    }
  }

  return problems;
}

export function checkEnemyConsistency(enemy: Enemy): string[] {
  const problems: string[] = [];
  const [minHp, maxHp] = enemy.hp;

  if (minHp > maxHp) {
    problems.push(`Standing range is inverted: [${minHp}, ${maxHp}]`);
  }

  const actionIds = new Set<string>();
  for (const action of enemy.actions) {
    if (actionIds.has(action.id)) {
      problems.push(`duplicate action id "${action.id}"`);
    }
    actionIds.add(action.id);

    const dealsDamage = action.effects.some((effect) => effect.kind === 'damage');
    if (action.kind === 'attack' && !dealsDamage) {
      problems.push(`action "${action.id}" telegraphs an attack but deals no damage`);
    }
    if (action.kind !== 'attack' && dealsDamage) {
      // The telegraph is the core promise of the genre. An action that deals
      // damage while showing a shield is a lie to the player.
      problems.push(`action "${action.id}" deals damage but telegraphs "${action.kind}"`);
    }
  }

  if (enemy.firstAction !== undefined && !actionIds.has(enemy.firstAction)) {
    problems.push(`firstAction "${enemy.firstAction}" is not one of its actions`);
  }

  return problems;
}
