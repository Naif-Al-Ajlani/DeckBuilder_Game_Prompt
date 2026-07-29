# Progress

Handoff notes. Assume whoever reads this has no memory of the project.

**Current milestone: M1 — combat core, no UI. Complete, awaiting gate sign-off.**

The theme is chosen: **Arrears**. You are an auditor in a purgatorial civil
service, collecting on debts the dead still owe. Naming authority is
[`THEME.md`](./THEME.md) — read it before naming anything.

---

## How to verify M1

M1's gate is the test suite, not the phone. The brief asks for 60 or more
passing tests including at least three full scripted fights that assert exact
end state.

```bash
npm install
npm run check                              # typecheck + lint + validate + test
npx vitest run --reporter=verbose core/fights.test.ts   # the scripted fights
```

**259 tests pass. 0 fail. 0 skipped.**

There are four scripted fights, not three. Each plays a complete case to a
decision and asserts the exact end state, with every number worked out by hand
in a comment above the test — so a failure tells you which rule moved, not just
that a number changed.

| Fight | What it pins down |
|---|---|
| 1 — a clean win | Victory on turn 2, Auditor on exactly 43 Standing, all 10 cards accounted for across the piles |
| 2 — a loss on schedule | Defeat on turn 2, Auditor on exactly 0, Brute on exactly 70, turn counter does not tick past the death |
| 3 — statuses, the queue, and the whole vocabulary | Three turns, all six keywords, all five statuses. Authority applies before Liable; Interest bites through Stay; debuffs decay exactly one stack per turn; the reshuffle deals 9 cards, not 10, because the power was expunged |
| 4 — two enemies, one dies early | A dead enemy does not act, does not keep a telegraph, and the survivor still hits |

The fixtures behind them pin every random input — single-value Standing ranges,
single-action enemies, and a character that draws its whole deck each turn — so
none of it rests on a lucky seed. Real content is covered separately by
`core/content-fights.test.ts`, which plays every act 1 encounter across ten
seeds.

If you also want to see it on the phone: `npx expo start`. The screen is a
**developer readout, not the game** — M1 has no combat UI by design. It shows
content counts, the opening telegraph for a Lien Holder case, and the log of a
complete headless fight. "New seed" replays a different case.

---

## What is done

### M1 — the combat core

- **`applyIntent(state, intent, db) => state`** is the only way state changes.
  Immutable, no I/O. Three intents: `startCombat`, `playCard`, `endTurn`.
- **The effect queue.** Playing a card pushes effects; the queue resolves them
  one at a time through an interception point where statuses adjust numbers
  today and relics and enemy passives will hook in at M4 with no card rewritten.
  Follow-up effects jump the queue so a reaction lands next to its cause.
  Nothing resolves after the case is decided. A resolution budget of 2000 steps
  turns a runaway effect loop into a thrown error rather than a hung sim.
- **Turn structure.** Player turn: Stay clears, Interest bites, Hours refill,
  draw. Enemy turn: per enemy, Stay clears, Interest bites, it takes its
  telegraphed action, debuffs decay, it picks its next intent.
- **Piles.** Docket, hand, filed, expunged. The docket reshuffles from the filed
  pile when it empties. Running out of cards is a legal state, not an error.
  Powers go to expunged, so they do not come back around.
- **Statuses.** Authority, Diligence, Liable, Discredited, Interest. The damage
  formula is in one place with a fixed, tested order: base, then Authority, then
  the attacker's Discredited, then the defender's Liable, flooring between the
  multipliers.
- **Enemy intents.** Chosen at the start of a case and again the instant an
  enemy finishes acting, so an intent is never hidden. Seeded weighted roll with
  a `maxInARow` cap. A scripted `firstAction` makes the opening turn designed
  rather than rolled.
- **The telegraph is computed live**, not stored. Weakening an enemy updates the
  number it is showing immediately. A telegraph that goes stale is worse than no
  telegraph.
- **Content**: 10 cards, 3 enemies, 5 encounters, 1 character. 6 of the 25
  keyword slots used.

### Still standing from M0

Seeded PRNG, the four-directory skeleton, the import boundary enforced by both
ESLint and a source scan, the content validator, the entitlements interface,
CI. See the M0 section of the build log in `DECKBUILDER_BUILD_PROMPT.md`.

## Test count

259 passing, 0 failing, 0 skipped.

| File | Tests | Covers |
|---|---|---|
| `core/combat.test.ts` | 57 | turn structure, piles, energy, targeting, victory, intents, telegraphs |
| `tests/architecture.test.ts` | 55 | purity rule, determinism scan, routing, the scanner itself |
| `core/content/schema.test.ts` | 33 | schema strictness, consistency checks, bundled content |
| `core/fights.test.ts` | 32 | four scripted fights, determinism, applyIntent purity |
| `core/rng.test.ts` | 30 | determinism, save round-trip, uniformity, shuffle fairness |
| `core/statuses.test.ts` | 19 | the damage formula and its ordering |
| `core/content-fights.test.ts` | 18 | every act 1 encounter, 10 seeds, no hang or bad state |
| `sim/stats.test.ts` | 15 | summary stats, tally ordering, histograms |

## What is stubbed

- **`/sim` still has statistics helpers only.** No runner — that is M2.
- **No relics, no map, no run structure, no shop, no rest.** All M4.
- **No upgrade path in play.** Cards carry an `upgraded` flag and every card has
  an upgrade face, but nothing upgrades one yet; that is the campfire in M4.
- **No save/load to disk.** State is serializable and the round trip is tested,
  but expo-sqlite is not wired up. M4.
- **The phone screen is a readout, not a game.** M3.

## What is broken

Nothing. No failing or skipped tests.

One bug was found and fixed during M1: a dead enemy kept its stale
`intentActionId`, so the state said a corpse was still telegraphing. Found by
scripted fight 4, fixed in `checkDeath`.

---

## Decisions I made without asking

Tuning numbers and mechanical detail, per the brief. Flag any you disagree with.

- **The Auditor**: 70 Standing, 3 Hours a turn, draws 5, hand limit 10. Starting
  deck is 5 Levy, 4 Continuance, 1 Overreach. All in
  `content/characters/auditor.json`, not in code.
- **Damage order**: base, +Authority, then Discredited (×0.75), then Liable
  (×1.5), flooring between each. The order is load-bearing and asserted — the
  other order gives different numbers.
- **Interest** ticks at the start of the owner's turn and ignores Stay, then
  loses one stack. **Liable** and **Discredited** lose a stack at the end of the
  owner's turn. **Authority** and **Diligence** never decay.
- **Powers go to the expunged pile.** Simplest thing that keeps the card counts
  honest; the player sees them as spent for the case.
- **Multi-hit attacks emit one effect per hit**, so Stay is chewed through a hit
  at a time and each hit is intercepted separately. This is what makes
  Distraint different from a single 8-damage hit against a blocker.
- **`startCombat` carries the deck and the character id** rather than reading a
  character's starting deck, because the deck evolves across a run in M4.
- **Enemy Standing is rolled from a range** at the start of a case, so repeat
  encounters are not identical.
- **No X-cost cards in v1.** Decided while writing the schema; the cost field is
  a plain non-negative integer.
- **`applyIntent` clones once and mutates the clone.** Nested spreads for a
  state this shape would be unreadable and easy to get subtly wrong. From the
  outside the function is pure, and three tests assert the input is untouched,
  that no objects are shared with the output, and that an earlier state is still
  playable — which is a stronger guarantee than `readonly`, since that is erased
  at runtime.

## Decisions I still owe you

Nothing blocking. One thing worth flagging for M5:

- The content-fight smoke test shows a dumb bot beating a single Petitioner
  most of the time with the starter deck. That is intentional for the opening
  encounter, but it means act 1's difficulty curve is currently unmeasured. M2's
  harness is what turns that from a guess into a number.

---

## What is next (M2 — simulation harness)

A headless runner that plays complete fights, and eventually complete runs,
driven by pluggable bot policies. Two to ship: a random policy, and a greedy
policy that plays the highest-damage affordable card. Output win rate, average
turns per fight, damage-taken distribution, and card play frequency.

Gate: 10,000 runs execute without a crash, without an infinite loop, and print a
readable report.

The pieces M2 needs already exist: `playableCards` lists legal plays,
`RESOLUTION_BUDGET` turns an effect loop into an error instead of a hang, and
`sim/stats.ts` has the aggregations the report needs.

**The brief is explicit that this is the milestone people skip and that skipping
it is why AI-written deckbuilders play badly. I am not skipping it.**

M2 does not start until you say continue.
