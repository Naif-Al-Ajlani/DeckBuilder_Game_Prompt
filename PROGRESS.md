# Progress

Handoff notes. Assume whoever reads this has no memory of the project.

**Current milestone: M0 — foundation. Complete, awaiting gate verification on a phone.**

---

## How to verify M0

On the machine with the repo:

```bash
npm install
npm run typecheck   # tsc --noEmit, strict
npm run lint        # import boundary + no-Math.random
npm run validate    # every file in /content against its schema
npm test            # 97 tests
npx expo start      # then scan the QR code with Expo Go
```

On the phone, the boot screen is a self-check, not a game. Four things to tap:

1. **Self check panel** — five rows, all green ticks. "Content: 2 cards validated at import" proves /content parsed through the schema at launch.
2. **Determinism panel** — press **Re-shuffle same seed** several times. The chip order must not change, ever. That is the whole replay/save guarantee made visible. Press **New seed** and the order changes.
3. **Cards, with no art** — two cards drawn with typography, a solid accent, and a border. This is the v1 art direction. If these are hard to read on your phone, say so now, because everything else is built on top of them.
4. **Drag test** — drag the yellow card. It should track your finger with no lag, tilt slightly, and spring back on release. This is the gesture and animation path M3's drag-to-play needs, proven before the combat UI is written.

---

## What is done

- **Repo and toolchain.** Expo SDK 57 (React Native 0.86, React 19.2.3), TypeScript 6 in strict mode plus `noUncheckedIndexedAccess`, expo-router 57, Zustand, Reanimated 4, gesture-handler, expo-sqlite. Everything runs in Expo Go — no custom dev build needed, as required through M6.
- **Four-directory skeleton** with the boundaries enforced, not just documented:
  - `/core` — pure TypeScript, runs in Node
  - `/content` — JSON data
  - `/sim` — headless harness, imports /core only
  - `/app` — React Native UI
- **The purity rule, enforced twice.** ESLint `no-restricted-imports` fails the build if anything in `/core` or `/sim` imports react, react-native, expo, zustand, or anything from `/app`. `Math.random` is banned in both via `no-restricted-properties`, and `/core` additionally may not read the clock. On top of that, `tests/architecture.test.ts` scans the source directly, so the guard survives an `eslint-disable` and a skipped lint run. Both layers were confirmed to fail on a deliberately planted violation.
- **Seeded PRNG** (`core/rng.ts`). mulberry32. The entire generator state is one uint32 that lives in game state, so a save is just JSON. Pure functions — every draw returns the value and the next state, nothing advances in place. Includes `shuffle`, `pickWeighted`, `sampleWithoutReplacement`, and a string-to-seed hash for daily runs. `nextInt` uses rejection sampling rather than modulo, so card reward slots are not biased.
- **Content pipeline.** Zod schemas in `core/content/schema.ts`, strict (an unknown field is an error, not something ignored). `npm run validate` walks every JSON file in `/content`, checks the schema, runs cross-field consistency checks, reports **every** problem at once with file and field, and exits non-zero. Confirmed to catch: negative amounts, unknown effect keywords, duplicate ids, an attack that deals no damage, a card that asks for a target it never uses, and a content file not wired into the bundle.
- **Keyword vocabulary cap.** 5 of 25 used. Enforced by both a test and the validator.
- **Entitlements interface** (`app/services/entitlements.ts`) with a dev toggle, behind a React context so M7 swaps one line. A test asserts `/core` never mentions money.
- **CI** — `.github/workflows/ci.yml` runs typecheck, lint, validate, and test on every push.

## Test count

97 passing, 0 failing, 0 skipped.

| File | Tests | Covers |
|---|---|---|
| `core/rng.test.ts` | 30 | determinism, save round-trip mid-sequence, uniformity, shuffle fairness |
| `core/content/schema.test.ts` | 21 | schema strictness, consistency checks, database errors |
| `sim/stats.test.ts` | 15 | summary stats, tally ordering, histograms |
| `tests/architecture.test.ts` | 31 | purity rule, determinism scan, routing, the scanner itself |

## What is stubbed

- **`/sim` has statistics helpers only** (`summarize`, `tally`, `histogram`). There is no runner yet — that is M2. The helpers are there so `/sim` is a real directory the boundary tests can check, and because they are the least speculative part of M2.
- **Two placeholder cards**, `strike` and `defend`. Deliberately generic; they get renamed once the setting is chosen. The keyword vocabulary has the five effects those two cards need and nothing more.
- **The boot screen is not a game.** It is a self-check. M3 replaces it.

## What is broken

Nothing. No failing or skipped tests.

One cosmetic note: `npx expo start` prints `An unknown error occurred while installing React Native DevTools` in a root Docker container. That is the container refusing to run Electron as root. It does not affect the phone or the bundle.

---

## Decisions I made without asking

Tuning numbers and mechanical details, per the brief. Flag any you disagree with.

- **Routes live in `app/routes`, not `app/`.** This one is worth reading. expo-router turns *every* `.ts`/`.tsx` file under its root into a route — there is no underscore or private-folder escape hatch. With the UI in `/app` as the brief specifies, `app/ui/theme.ts` and `app/services/entitlements.ts` would have been published as screens and appeared in the sitemap. Fixed with `expo.extra.router.root: "./app/routes"` in `app.json`, which is a supported first-class config, not a hack. The four-directory structure is unchanged. A test asserts routes stay confined there and that every route has a default export.
- **No TypeScript path aliases.** I set up `@core/*` etc., then removed them. TypeScript 6 deprecates `baseUrl`, and the aliases would have to be kept in sync across Metro, Vitest, tsx, and tsc — four places for the build to break on a phone, for cosmetic benefit at the current nesting depth. All cross-directory imports are relative. Revisit if `/app` gets deep.
- **Zod for content schemas.** Pure, deterministic, runs in Node, gives field-level error messages for free. It is a dependency of `/core`, which the purity rule permits — that rule bans UI and platform, not all packages.
- **Content validates at import time**, so a content mistake crashes the app on launch in development instead of producing a card that silently does nothing on turn nine.
- **Dark theme by default.** This is a phone game played at night. Contrast gets a real pass in M6.
- **One RNG stream**, as the brief specifies. Split streams (separate generators for shuffles, map generation, and rewards) would make replays more robust to inserting an effect mid-run, and would remove a class of reroll exploit. The primitives are written so this is an additive change later, not a rewrite. Noting it rather than acting on it.
- **`strict` plus `noUncheckedIndexedAccess`.** Slightly more friction now; it is the setting that catches off-by-one errors in pile and hand indexing, which is exactly the bug class this genre generates.

---

## Decision I need from you

**Pick a theme and setting.** Nothing gets named until you do — cards, statuses, enemies, and the app itself are all placeholders right now. Three options, in the M0 message. Reply with A, B, or C, or tell me none of them land and I will write three more.

The choice is not cosmetic. With no art in v1, the theme is carried entirely by vocabulary — card names, status names, enemy names — so it directly determines how legible and distinctive the game reads.

---

## What is next (M1 — combat core, no UI)

Turn structure, energy, draw/discard/exhaust piles, block, HP, the effect resolution queue, status effects, enemy intent selection, targeting, death and victory. Ten cards, three enemies.

The two pieces to get right, because retrofitting either means rewriting every card:

1. **`applyIntent(state, intent) -> state`** as the single mutation path. Immutable, no I/O.
2. **Effects push onto a resolution queue** rather than mutating directly, so relics, statuses, and enemy passives can intercept each effect as it resolves.

Gate: 60+ passing tests including at least three full scripted fights asserting exact end state.

**M1 does not start until you pick a theme and say continue.**
