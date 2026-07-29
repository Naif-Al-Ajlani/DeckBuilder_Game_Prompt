# Build brief: mobile roguelike deckbuilder

You are building a shippable single-player roguelike deckbuilder for iOS and Android. I am the product owner. You write all the code.

Read this whole file before you type anything. Then start at M0.

## How we work

Work in milestones. Each milestone ends at a gate. At a gate you stop, tell me exactly what to tap on my phone to verify it, and wait for me to say continue. Do not start the next milestone on your own.

When you finish a milestone, write to `PROGRESS.md`: what is done, what is stubbed, what is broken, what is next, and any decision I need to make. Assume you will lose all memory of this project between sessions and that file is the only handoff.

Ask me when a decision is architectural and has more than one defensible answer. Do not ask me about tuning numbers. Pick one, put it in the content JSON, and note it in `PROGRESS.md`.

Never report a milestone as done because the code compiles. Done means I played it on a real phone.

## Stack

Fixed. Do not substitute without asking.

- Expo, latest stable SDK, TypeScript in strict mode
- expo-router for navigation
- Zustand for UI state
- react-native-reanimated and react-native-gesture-handler for card motion and drag
- expo-sqlite for saves
- Vitest for testing the logic core
- ESLint with an import-boundary rule (see below)

No game engine. No canvas, no Skia, no Phaser. Cards and enemies are React Native views. This is a turn-based game with no physics and no real-time rendering, so a canvas layer buys nothing and costs debuggability.

Everything through M6 must run in Expo Go on my phone. Do not add a library that requires a custom dev build before M7. If you think you need one, stop and ask.

## Architecture

Four directories. The boundaries are the point.

    /core        pure TypeScript. Game rules. Runs in Node.
    /content     JSON data. Cards, relics, enemies, encounters, maps, rewards.
    /sim         headless simulation harness. Imports /core only.
    /app         React Native UI. Imports /core. Never the reverse.

**The purity rule.** No file in `/core` may import `react`, `react-native`, `expo`, or anything from `/app`. Add an ESLint `no-restricted-imports` rule that fails the build on violation, and set it up in M0 before you write game code. If you ever find yourself wanting to break this rule, the design is wrong somewhere else.

**State shape.** Game state is a plain serializable object. The only way it changes is:

    applyIntent(state: GameState, intent: Intent): GameState

Immutable, no side effects, no I/O. This one signature gives you saves, crash recovery, replay, undo, and testability at the same time. Do not add a second path that mutates state directly, no matter how convenient it looks in the UI layer.

**Determinism.** One seeded PRNG lives in core state (mulberry32 or sfc32, implement it yourself, it is nine lines). Every run has a seed. The same seed plus the same intent sequence must produce a byte-identical run, every time. `Math.random` is banned everywhere in `/core` and `/sim` — add it to the lint rule. Without this the sim harness is worthless and no bug is reproducible.

**Effects, not mutations.** Playing a card does not subtract HP. It pushes effects onto a resolution queue, and the queue resolves them one at a time, letting relics, statuses, and enemy passives intercept each effect as it resolves. Build this in M1. Retrofitting it later means rewriting every card.

**Content is data.** Card behavior is composed from a small vocabulary of keyword effects defined in code, and each card in `/content` is a list of those effects with numbers attached. Cap the vocabulary at 25 keyword effects for v1. If a card needs a 26th, either compose it from what exists or cut the card. Sixty bespoke card implementations is how this project dies.

Write a validator script that checks every content file against its schema and fails loudly. Run it in CI and before every gate.

## Scope ceiling for v1

Do not exceed any of these before the game is fun to play.

- 1 playable character
- 40 class cards, 20 neutral cards
- 15 relics
- 25 regular enemies, 6 elites, 3 bosses
- 3 acts, roughly 14 nodes each, branching map
- Target run length 35–50 minutes

Adding content before the core loop is fun is the most common way this genre fails. When you are tempted to add a fourth act, add a test instead.

## Art

No image assets in v1. None.

Cards are typography, solid shapes, and one accent color per card type. Enemies are geometric silhouettes with a name, a color, and a size. Status effects are labeled chips. Damage numbers are text that moves.

The game must be legible and satisfying with zero drawn art before anyone draws anything. If you are blocked waiting on an asset, you have broken this rule. Art gets added after M6, over the top of a working game, and only if the game is worth illustrating.

## Milestones

**M0 — foundation.** Repo, Expo app that boots, TypeScript strict, Vitest running, ESLint with the import-boundary and no-Math.random rules active, directory skeleton, one trivial passing test, one trivial content file passing the validator. Also propose three theme and setting options in one paragraph each and wait for me to pick one before naming anything.
*Gate:* `npm test`, `npm run lint`, `npm run validate` all pass, and `npx expo start` opens the app on my phone.

**M1 — combat core, no UI at all.** Turn structure, energy, draw/discard/exhaust piles, block, HP, the effect queue, status effects, enemy intent selection, targeting, death and victory conditions. Ten cards and three enemies is enough content for this stage.
*Gate:* 60 or more passing tests, including at least three full scripted fights that assert the exact end state. Show me the test names.

**M2 — simulation harness.** A headless runner that plays complete fights and eventually complete runs, driven by pluggable bot policies. Ship two: a random policy and a greedy policy that plays the highest-damage affordable card. Output win rate, average turns per fight, damage taken distribution, and card play frequency.
*Gate:* 10,000 runs execute without a crash, without an infinite loop, and print a readable report. This is the milestone people skip, and skipping it is why AI-written deckbuilders play badly. Do not skip it.

**M3 — combat UI.** Hand fanned at the bottom, drag a card onto a target to play it, energy counter, draw and discard pile counts, enemy intent icons above each enemy, status chips, turn button, damage and block animation. Handle the one-handed portrait case first.
*Gate:* I play a full fight on my phone, win and lose, without reading instructions.

**M4 — run structure and persistence.** Branching map with node types (fight, elite, event, shop, rest, treasure), card rewards with skip, gold, relics, a shop, campfire rest and upgrade, deck view, act transitions, boss fights. Save after every intent; resume exactly where I left off.
*Gate:* I complete act 1 on my phone, then force-quit the app mid-fight, reopen it, and land back in the same fight with the same hand and the same enemy intents.

**M5 — balance pass.** Use the sim, not your intuition. Set the target so the greedy bot clears a full run somewhere in the 15–25% range, then tune toward it. Report the before and after numbers, list every card and relic you changed, and flag the cards the bot never picks and the ones it always picks.
*Gate:* a written balance report with numbers from actual sim runs.

**M6 — meta and polish.** Run history, statistics, unlocks tied to runs played, a daily seeded run, settings, haptics, sound hooks (silent is acceptable), onboarding for the first fight, accessibility pass on text size and color contrast.
*Gate:* I play three runs and do not hit a bug or a confusing screen.

**M7 — monetization and store prep.** Only now. See below.

## Monetization

Free to download. Act 1 is fully playable forever at no cost, with no timers and no ads. One non-consumable purchase unlocks acts 2 and 3, the additional characters, and daily runs. RevenueCat wrapping `react-native-purchases` for the entitlement layer.

No ads, no energy system, no consumable currency, no loot boxes. This audience actively abandons deckbuilders that do those things, and it undercuts the paid unlock anyway.

From M0, put the entitlement behind an interface with a dev toggle:

    interface Entitlements { hasFullVersion(): boolean }

Use a hardcoded implementation until M7, then swap in the RevenueCat one. Never gate content by checking a purchase API inside game logic — `/core` must not know that money exists.

At M7, before wiring anything: check current App Store and Play commission rates and the current rules on external purchase links, since both have moved recently. Check what comparable premium deckbuilders charge today rather than assuming. Note that IAP cannot be tested in Expo Go, so M7 needs a dev build and sandbox accounts on both stores.

## Feel targets

These are what make the genre work, and they are easy to lose while chasing features.

Every enemy telegraphs its next action before I act. A turn takes a few seconds when I know what to do. Drag-to-play must feel immediate, with no network call and no async gap between my finger and the card moving. A run that ends should end because of a decision I made six fights ago, and I should be able to name that decision.

## Do not

- Build UI before the core is tested
- Call `Math.random` in `/core` or `/sim`
- Hardcode card behavior inside a React component
- Add content before the loop is fun
- Write a custom map or card editor
- Start monetization before M6 is done
- Reach for a canvas renderer to fix an animation problem
- Tell me a milestone is complete without telling me how to verify it

## Commits and hygiene

Small commits, Conventional Commits format. Every gate is a tagged commit. Keep `PROGRESS.md` current. If a test starts failing and you cannot fix it in one attempt, leave it failing, mark it, and tell me — do not delete it or comment it out.

Start with M0 now.

---

# Build log

Appended as the build proceeds. The brief above is the spec and is not edited;
this section records what was actually built, the versions it was built on, and
the decisions that resolved ambiguities in the spec. `PROGRESS.md` carries the
live handoff state — this is the durable record.

## M0 — foundation (complete, awaiting gate verification)

**Stack as built.** Expo SDK 57, React Native 0.86, React 19.2.3, TypeScript 6.0
in strict mode, expo-router 57, Zustand 5, Reanimated 4.5 (with
react-native-worklets 0.10), gesture-handler 2.32, expo-sqlite 57, Vitest 3,
ESLint 9 flat config with typescript-eslint 8. Zod 4 was added for content
schemas. Everything runs in Expo Go; no custom dev build is required, as the
brief requires through M6.

**Two amendments to the spec**, both forced by the toolchain rather than chosen:

1. **Routes live in `app/routes`, not `app/`.** The spec assigns `/app` to the
   React Native UI. expo-router turns *every* `.ts`/`.tsx` file beneath its root
   into a route, with no underscore or private-directory escape, so
   `app/ui/theme.ts` and `app/services/entitlements.ts` would have been
   published as screens. Resolved with `expo.extra.router.root: "./app/routes"`
   in `app.json`, a first-class supported config. The four-directory
   architecture is unchanged; only the router's view of `/app` narrows.

2. **No TypeScript path aliases.** `@core/*` and friends were set up and then
   removed. TypeScript 6 deprecates `baseUrl`, and aliases would need to stay in
   sync across Metro, Vitest, tsx, and tsc. Cross-directory imports are relative.

**How the rules in the spec are enforced.** The purity rule and the ban on
`Math.random` are checked twice: by ESLint `no-restricted-imports` /
`no-restricted-properties`, and again by `tests/architecture.test.ts`, which
scans source directly so the guard survives an `eslint-disable` or a skipped
lint run. `/core` additionally may not read the clock. Both layers were
confirmed to fail against a deliberately planted violation rather than assumed
to work. A further test asserts `/core` never mentions entitlements, purchases,
or RevenueCat.

**Deviation from the spec's ban on `Math.random`:** none. `core/rng.ts`
implements mulberry32 as specified. Its state is a single uint32 held in game
state, so saves are plain JSON. `nextInt` uses rejection sampling rather than a
modulo, because modulo bias would make low card-reward slots measurably more
likely than high ones over a run.

**Scope held.** Keyword vocabulary is 5 of the 25 cap. Content is two
placeholder cards. `/sim` has statistics helpers but no runner — that is M2. No
image assets.

**Open decision:** the theme and setting are unchosen, so nothing is named yet.

## Theme chosen — Arrears

Option B. You are an auditor in a purgatorial civil service, collecting on debts
the dead still owe. Chosen because it is the one setting where shipping with no
art reads as a deliberate look rather than something unfinished — a game that
looks like paperwork is *supposed* to be typography on a flat field — and
because compounding *Interest* gives the scaling mechanic for free.

`THEME.md` is the naming authority: Standing is hit points, Hours is energy,
Stay is block, Fees is gold, Precedent is a relic, and the piles are Docket,
Filed and Expunged. Legibility wins every tie; if a name makes a player ask what
it does, the name is wrong.

## M1 — combat core, no UI (complete, awaiting gate sign-off)

**259 tests pass, 0 fail, 0 skipped.** The gate asked for 60 or more including
three full scripted fights; there are four, each playing a complete case to a
decision with every number worked out by hand in a comment.

**Built:** `applyIntent(state, intent, db) => state` as the only mutation path;
the effect resolution queue with its interception point; turn structure; the
four piles with reshuffle; five status effects; seeded enemy intent selection
with a repeat cap; and a live-computed telegraph. Content is 10 cards, 3
enemies, 5 encounters and 1 character, using 6 of the 25 keyword slots.

**Decisions worth recording:**

- The damage formula order — base, +Authority, Discredited, Liable, flooring
  between the multipliers — is load-bearing, and the tests assert it rather than
  assuming it.
- Multi-hit attacks emit one effect per hit, so Stay is consumed a hit at a time
  and each hit is intercepted separately.
- `applyIntent` clones its input once and mutates the clone. Nested spreads over
  a state this shape would be unreadable and easy to get subtly wrong. The
  function is pure from the outside, and three tests assert that — the input is
  untouched, no objects are shared with the output, and an earlier state is
  still playable. That is a stronger guarantee than `readonly`, which is erased
  at runtime.
- `startCombat` carries the deck and character id explicitly, because the deck
  evolves across a run in M4.

**One bug found and fixed:** a dead enemy kept its stale intent, so state
claimed a corpse was still telegraphing. Caught by scripted fight 4.

**M1 has no combat UI, by design.** The phone screen is a developer readout of
the engine — content counts, an opening telegraph, and the log of a complete
headless fight. M3 replaces it.

## M2 — simulation harness (complete, awaiting gate sign-off)

**Gate met: 10,000 cases in 2.7s, and 50,000 cases in gauntlet mode in 9.1s. No
crashes, no infinite loops, no illegal intents, on either policy.** `npm test`
is 322 tests and includes a 2,000-case version that runs in CI, alongside a
500-case CLI smoke test.

**Built:** a `Policy` interface with the two bots the brief specifies (random
and greedy); `runFight` for one complete case and `runGauntlet` for several with
Standing carrying over; and a report covering win rate, turns per case, the
damage-taken distribution, and card play frequency. `npm run sim` drives it all.

**The headline finding, for M5:** the greedy bot clears the five-case act 1
gauntlet **99.1%** of the time, against the brief's 15–25% target for a full
run. The random bot clears **2.0%** — but wins 90–100% of *individual* cases.
So almost nothing is decided inside a single case; attrition across several is
the only real pressure. Three cards are near-unplayed by the greedy bot
(`standing-order`, `notice-of-default`, `discredit`), which is partly a balance
signal and partly a known blind spot: a greedy bot cannot value setup, because
setup pays off on a turn it never looks at. M5 wants a lookahead policy before
those three are judged.

Nothing has been tuned. Tuning now would mean tuning against five encounters
with no elites, no boss, no relics and no rewards — the wrong game.

**Decisions worth recording:**

- **A policy has its own generator**, seeded from the run seed but never drawn
  from the game's. Otherwise a random bot's coin flips shift every shuffle
  downstream, and one seed produces a different *game* depending on who is
  playing it. This is what makes bot-vs-bot comparison on a fixed seed valid,
  and there is a test for it.
- **The greedy bot falls back** to the best Stay, then to any play, when no
  affordable card deals damage. Read literally the brief's greedy bot never
  blocks, which would make its win rate a measure of deck damage alone.
- **`--deck full`** stands in for a mid-run deck, because card rewards are M4
  and the 10-card starter holds only three distinct cards.

**Two engine changes M2 forced:**

- **The log is now actually capped.** `core/types.ts` had claimed it was capped
  since M1 and it was not. The log is deep-cloned on every intent, so leaving it
  unbounded makes a long case quadratic — invisible in one fight, very visible
  across 50,000.
- **`startCombat` accepts `startingHp`** so Standing carries between cases,
  which M4's run structure needs regardless.
