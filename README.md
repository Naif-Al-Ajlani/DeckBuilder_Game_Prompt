# Arrears

A single-player roguelike deckbuilder for iOS and Android.

You are an auditor in a purgatorial civil service, collecting on the debts the
dead still owe. You descend through three tiers of an endless bureaucracy,
closing cases. The dead do not want to pay.

- [`DECKBUILDER_BUILD_PROMPT.md`](./DECKBUILDER_BUILD_PROMPT.md) — the spec, and a build log per milestone.
- [`PROGRESS.md`](./PROGRESS.md) — current state, decisions, and what to verify next.
- [`THEME.md`](./THEME.md) — the naming authority. Read it before naming anything.

## Running it

```bash
npm install
npx expo start     # scan the QR code with Expo Go
```

Everything through M6 runs in Expo Go. No custom dev build is needed until M7.

## Checks

```bash
npm run typecheck   # tsc --noEmit, strict
npm run lint        # import boundary + no-Math.random
npm run validate    # every file in /content against its schema
npm test            # vitest
npm run check       # all four
```

## Simulation

```bash
npm run sim                                             # 10,000 cases, greedy
npm run sim -- --mode gauntlet --runs 10000 --deck full # five cases back to back
npm run sim -- --policy random --encounter intake-lien-holder
npm run sim -- --help
```

Reports win rate, turns per case, the damage-taken distribution, and card play
frequency. Every sweep prints its seed and every case carries the seed it was
played with, so any row in a report can be replayed exactly.

## Layout

The directory boundaries are the architecture, not a filing convention.

```
/core        pure TypeScript. Game rules. Runs in Node.
/content     JSON data. Cards, relics, enemies, encounters, maps, rewards.
/sim         headless simulation harness. Imports /core only.
/app         React Native UI. Imports /core. Never the reverse.
```

Three rules hold it together:

- **Purity.** Nothing in `/core` or `/sim` imports react, react-native, expo, a
  state library, or anything from `/app`. Enforced by ESLint and again by
  `tests/architecture.test.ts`, so it survives an `eslint-disable`.
- **Determinism.** One seeded generator lives in game state (`core/rng.ts`).
  `Math.random` is banned in `/core` and `/sim`. The same seed and the same
  intents produce a byte-identical run.
- **Content is data.** Card behavior is composed from a capped vocabulary of
  keyword effects (6 of 25 used). There is no card whose behavior lives in a
  React component.

Game state changes exactly one way:

```ts
applyIntent(state: GameState, intent: Intent, db: ContentDatabase): GameState
```

Immutable, no I/O. Playing a card does not subtract Standing — it pushes effects
onto a resolution queue, and each effect passes an interception point on its way
out, which is where statuses adjust numbers today and relics will hook in later.

Routes live in `app/routes`. expo-router treats every `.ts`/`.tsx` file under its
root as a route, so the router root is set to that subdirectory in `app.json`,
which keeps `app/ui` and `app/services` from being published as screens.
