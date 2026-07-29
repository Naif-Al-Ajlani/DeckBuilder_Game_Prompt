/**
 * Test fixtures: a small content set with every random input pinned.
 *
 * Scripted fights are only worth writing if their end state can be worked out
 * by hand, so this content removes every source of variance the shipping
 * content has:
 *
 * - enemy Standing ranges are a single value, so the roll is fixed
 * - test enemies have exactly one action, so intent selection cannot vary
 * - the scripted character draws its whole deck every turn, so the *contents*
 *   of the hand are fixed even though the shuffle order is not
 *
 * What is left is the rules, which is what these tests are actually about.
 * Fights against the real content are covered separately.
 */

import { buildContentDatabase, type ContentDatabase } from './content/database';

function attack(id: string, name: string, cost: number, amount: number, times = 1) {
  return {
    id,
    name,
    type: 'attack',
    rarity: 'common',
    cost,
    targeting: 'enemy',
    effects: [{ kind: 'damage', amount, times }],
    text: `Deal ${amount} damage${times > 1 ? ` ${times} times` : ''}.`,
    upgrade: { effects: [{ kind: 'damage', amount: amount + 2, times }], text: 'Upgraded.' },
  };
}

const TEST_CARDS = [
  attack('t-strike', 'Test Strike', 1, 5),
  attack('t-multi', 'Test Multi', 1, 3, 3),
  {
    id: 't-guard',
    name: 'Test Guard',
    type: 'skill',
    rarity: 'common',
    cost: 1,
    targeting: 'none',
    effects: [{ kind: 'block', amount: 5 }],
    text: 'Gain 5 Stay.',
    upgrade: { effects: [{ kind: 'block', amount: 8 }], text: 'Gain 8 Stay.' },
  },
  {
    id: 't-expose',
    name: 'Test Expose',
    type: 'skill',
    rarity: 'common',
    cost: 1,
    targeting: 'enemy',
    effects: [{ kind: 'applyStatus', status: 'liable', amount: 2 }],
    text: 'Apply 2 Liable.',
    upgrade: { effects: [{ kind: 'applyStatus', status: 'liable', amount: 3 }], text: 'More.' },
  },
  {
    id: 't-weaken',
    name: 'Test Weaken',
    type: 'skill',
    rarity: 'common',
    cost: 1,
    targeting: 'enemy',
    effects: [{ kind: 'applyStatus', status: 'discredited', amount: 2 }],
    text: 'Apply 2 Discredited.',
    upgrade: {
      effects: [{ kind: 'applyStatus', status: 'discredited', amount: 3 }],
      text: 'More.',
    },
  },
  {
    id: 't-poison',
    name: 'Test Poison',
    type: 'skill',
    rarity: 'common',
    cost: 1,
    targeting: 'enemy',
    effects: [{ kind: 'applyStatus', status: 'interest', amount: 3 }],
    text: 'Apply 3 Interest.',
    upgrade: { effects: [{ kind: 'applyStatus', status: 'interest', amount: 5 }], text: 'More.' },
  },
  {
    id: 't-power',
    name: 'Test Power',
    type: 'power',
    rarity: 'common',
    cost: 1,
    targeting: 'none',
    effects: [{ kind: 'applyStatus', status: 'authority', amount: 2, target: 'self' }],
    text: 'Gain 2 Authority.',
    upgrade: {
      effects: [{ kind: 'applyStatus', status: 'authority', amount: 3, target: 'self' }],
      text: 'More.',
    },
  },
  {
    id: 't-cost',
    name: 'Test Cost',
    type: 'attack',
    rarity: 'common',
    cost: 0,
    targeting: 'enemy',
    effects: [
      { kind: 'damage', amount: 8 },
      { kind: 'loseHp', amount: 3, target: 'self' },
    ],
    text: 'Deal 8 damage. Lose 3 Standing.',
    upgrade: {
      effects: [
        { kind: 'damage', amount: 11 },
        { kind: 'loseHp', amount: 3, target: 'self' },
      ],
      text: 'More.',
    },
  },
  {
    id: 't-draw',
    name: 'Test Draw',
    type: 'skill',
    rarity: 'common',
    cost: 0,
    targeting: 'none',
    effects: [{ kind: 'draw', amount: 2 }],
    text: 'Draw 2 cards.',
    upgrade: { effects: [{ kind: 'draw', amount: 3 }], text: 'Draw 3 cards.' },
  },
  {
    id: 't-free',
    name: 'Test Free',
    type: 'skill',
    rarity: 'common',
    cost: 0,
    targeting: 'none',
    effects: [{ kind: 'gainEnergy', amount: 1 }],
    text: 'Gain 1 Hour.',
    upgrade: { effects: [{ kind: 'gainEnergy', amount: 2 }], text: 'Gain 2 Hours.' },
  },
  {
    id: 't-sweep',
    name: 'Test Sweep',
    type: 'attack',
    rarity: 'common',
    cost: 1,
    targeting: 'none',
    effects: [{ kind: 'damage', amount: 4, target: 'allEnemies' }],
    text: 'Deal 4 damage to all enemies.',
    upgrade: {
      effects: [{ kind: 'damage', amount: 6, target: 'allEnemies' }],
      text: 'Deal 6 damage to all enemies.',
    },
  },
];

/** The ten cards the scripted character holds, in deck order. */
export const SCRIPTED_DECK = [
  't-expose',
  't-power',
  't-strike',
  't-multi',
  't-cost',
  't-guard',
  't-poison',
  't-weaken',
  't-draw',
  't-free',
];

const TEST_ENEMIES = [
  {
    id: 't-dummy',
    name: 'Dummy',
    tier: 'normal',
    hp: [30, 30],
    silhouette: 'slab',
    color: '#888888',
    actions: [
      { id: 'hit', name: 'Hit', kind: 'attack', weight: 1, effects: [{ kind: 'damage', amount: 7 }] },
    ],
  },
  {
    id: 't-brute',
    name: 'Brute',
    tier: 'normal',
    hp: [100, 100],
    silhouette: 'slab',
    color: '#888888',
    actions: [
      { id: 'hit', name: 'Hit', kind: 'attack', weight: 1, effects: [{ kind: 'damage', amount: 8 }] },
    ],
  },
  {
    id: 't-blocker',
    name: 'Blocker',
    tier: 'normal',
    hp: [20, 20],
    silhouette: 'slab',
    color: '#888888',
    actions: [
      {
        id: 'guard',
        name: 'Guard',
        kind: 'defend',
        weight: 1,
        effects: [{ kind: 'block', amount: 6 }],
      },
    ],
  },
  {
    /** Two actions with a repeat cap, for testing intent selection. */
    id: 't-alternator',
    name: 'Alternator',
    tier: 'normal',
    hp: [50, 50],
    silhouette: 'coil',
    color: '#888888',
    firstAction: 'jab',
    actions: [
      {
        id: 'jab',
        name: 'Jab',
        kind: 'attack',
        weight: 50,
        maxInARow: 1,
        effects: [{ kind: 'damage', amount: 5 }],
      },
      {
        id: 'brace',
        name: 'Brace',
        kind: 'defend',
        weight: 50,
        maxInARow: 1,
        effects: [{ kind: 'block', amount: 5 }],
      },
    ],
  },
  {
    /**
     * The only fixture with real variance: a Standing range and two actions
     * that genuinely roll. Everything else is pinned, which is what the
     * scripted fights need — but it means nothing else can prove the seed
     * changes a fight.
     */
    id: 't-varied',
    name: 'Varied',
    tier: 'normal',
    hp: [20, 40],
    silhouette: 'swarm',
    color: '#888888',
    actions: [
      { id: 'jab', name: 'Jab', kind: 'attack', weight: 50, effects: [{ kind: 'damage', amount: 4 }] },
      { id: 'slam', name: 'Slam', kind: 'attack', weight: 50, effects: [{ kind: 'damage', amount: 9 }] },
    ],
  },
];

const TEST_ENCOUNTERS = [
  { id: 't-solo', name: 'Solo Dummy', act: 1, kind: 'normal', enemies: ['t-dummy'] },
  { id: 't-duo', name: 'Two Dummies', act: 1, kind: 'normal', enemies: ['t-dummy', 't-dummy'] },
  { id: 't-brute-solo', name: 'Solo Brute', act: 1, kind: 'normal', enemies: ['t-brute'] },
  { id: 't-blocker-solo', name: 'Solo Blocker', act: 1, kind: 'normal', enemies: ['t-blocker'] },
  {
    id: 't-alternator-solo',
    name: 'Solo Alternator',
    act: 1,
    kind: 'normal',
    enemies: ['t-alternator'],
  },
  { id: 't-varied-solo', name: 'Solo Varied', act: 1, kind: 'normal', enemies: ['t-varied'] },
];

const TEST_CHARACTERS = [
  {
    id: 't-auditor',
    name: 'Test Auditor',
    description: 'Fifty Standing, three Hours, five cards, ten identical strikes.',
    maxHp: 50,
    energyPerTurn: 3,
    cardsPerTurn: 5,
    handLimit: 10,
    startingDeck: Array.from({ length: 10 }, () => 't-strike'),
  },
  {
    id: 't-frail',
    name: 'Test Frail',
    description: 'Fifteen Standing. Dies on schedule.',
    maxHp: 15,
    energyPerTurn: 3,
    cardsPerTurn: 5,
    handLimit: 10,
    startingDeck: Array.from({ length: 10 }, () => 't-strike'),
  },
  {
    id: 't-scripted',
    name: 'Test Scripted',
    description: 'Draws its entire deck every turn, so the hand contents are fixed.',
    maxHp: 50,
    energyPerTurn: 9,
    cardsPerTurn: 10,
    handLimit: 10,
    startingDeck: SCRIPTED_DECK,
  },
  {
    id: 't-tiny-deck',
    name: 'Test Tiny Deck',
    description: 'Three cards, for testing reshuffles and running out of cards.',
    maxHp: 50,
    energyPerTurn: 3,
    cardsPerTurn: 2,
    handLimit: 10,
    startingDeck: ['t-strike', 't-strike', 't-guard'],
  },
];

let cached: ContentDatabase | undefined;

/** The test content database. Built once; it is immutable. */
export function testDb(): ContentDatabase {
  if (cached === undefined) {
    cached = buildContentDatabase([
      { path: 'test/cards.json', data: { cards: TEST_CARDS } },
      { path: 'test/enemies.json', data: { enemies: TEST_ENEMIES } },
      { path: 'test/encounters.json', data: { encounters: TEST_ENCOUNTERS } },
      { path: 'test/characters.json', data: { characters: TEST_CHARACTERS } },
    ]);
  }
  return cached;
}
