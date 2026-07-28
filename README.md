# Deckbuilder

Working title. A single-player roguelike deckbuilder for iOS and Android.

The full spec is in [`DECKBUILDER_BUILD_PROMPT.md`](./DECKBUILDER_BUILD_PROMPT.md).
Current state, decisions, and what to verify next are in [`PROGRESS.md`](./PROGRESS.md).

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
  keyword effects. There is no card whose behavior lives in a React component.

Routes live in `app/routes`. expo-router treats every `.ts`/`.tsx` file under its
root as a route, so the router root is set to that subdirectory in `app.json`,
which keeps `app/ui` and `app/services` from being published as screens.
