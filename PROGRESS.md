# Progress

Handoff notes. Assume whoever reads this has no memory of the project.

**Current milestone: M2 — simulation harness. Complete, awaiting gate sign-off.**

The game is **Arrears**: an auditor in a purgatorial civil service, collecting
on debts the dead still owe. Naming authority is [`THEME.md`](./THEME.md).

---

## How to verify M2

The gate is 10,000 runs with no crash, no infinite loop, and a readable report.

```bash
npm run check                                          # typecheck + lint + validate + test
npm run sim                                            # 10,000 cases, greedy, the default sweep
npm run sim -- --runs 10000 --policy random --deck full
npm run sim -- --mode gauntlet --runs 10000 --deck full   # 50,000 cases
npm run sim -- --help
```

**Result: 10,000 cases in 2.7s. 50,000 cases (gauntlet mode) in 9.1s. No
crashes, no stalls, no illegal intents, on either policy.**

`npm test` is 322 tests, including a 2,000-case version of the gate that runs in
CI, and CI now also runs a 500-case CLI smoke test.

---

## The numbers

Act 1, 10,000 cases per policy, full card pool. **Every result here is
reproducible**: the report prints its seed, and every case carries the seed it
was played with.

### Win rate per case

| Encounter | greedy | random | greedy damage taken (mean / max) |
|---|---|---|---|
| intake-single-petitioner | 100.0% | 100.0% | 2.7 / 9 |
| intake-process-server | 100.0% | 100.0% | 7.1 / 18 |
| intake-lien-holder | 100.0% | 99.1% | 8.6 / 22 |
| intake-two-petitioners | 100.0% | 99.7% | 10.7 / 22 |
| intake-server-and-petitioner | 100.0% | 90.1% | 18.6 / 31 |

### Gauntlet — five cases back to back, Standing carrying over

| Policy | Clear rate | Standing left (mean) | Total turns (mean) |
|---|---|---|---|
| greedy | **99.1%** | 22.3 | 13.6 |
| random | **2.0%** | 0.2 | 14.3 |

### Card play frequency, greedy, full pool (plays per case)

`levy` 3.13 · `continuance` 1.48 · `writ-of-seizure` 0.90 · `overreach` 0.88 ·
`distraint` 0.82 · `expedite` 0.60 · `accrue` 0.22 · `discredit` 0.16 ·
`notice-of-default` 0.09 · `standing-order` 0.04

## What the numbers say

Three findings, all for M5. I am not tuning anything now — the brief puts the
balance pass after the UI, and tuning against five encounters with no elites,
no boss, no relics and no rewards would be tuning against the wrong game.

1. **Act 1 is far too easy, and the gap between the bots is the proof.** Greedy
   clears the gauntlet 99.1% of the time. The brief's target is a greedy bot
   clearing a *full run* 15–25% of the time. Act 1 is meant to be the free act,
   and acts 2 and 3 do not exist yet — but 99.1% has no headroom in it.

2. **Single cases are too forgiving; attrition is the only real pressure.** The
   random bot wins 90–100% of *individual* cases and clears only 2.0% of
   gauntlets. So almost nothing is decided within a case — what kills you is
   Standing spent across several. That is a legitimate design for a deckbuilder,
   but right now it is the *only* pressure, which is why single fights feel
   trivial to a bot.

3. **Three cards are nearly dead weight to a greedy bot**: `standing-order`
   (0.04 plays per case), `notice-of-default` (0.09), `discredit` (0.16).
   Partly a real balance signal and partly a known blind spot — a greedy bot
   cannot value setup, because setup only pays off on a later turn it does not
   look at. Do not cut these three on this evidence alone. M5 wants a third
   policy that looks one turn ahead before that call is fair.

---

## What is done

### M2 — the simulation harness

- **`sim/policy.ts`** — the `Policy` interface plus the two the brief asks for.
  **A policy has its own generator**, seeded from the run seed but never drawn
  from the game's. If a random bot pulled from `state.rng`, its coin flips would
  shift every shuffle downstream and the same seed would produce a different
  *game* depending on who played it. Keeping the streams separate is what lets
  one seed be replayed against two bots and compared fairly — there is a test
  for exactly that.
- **`sim/runner.ts`** — `runFight` plays one complete case; `runGauntlet` plays
  several with Standing carrying over. A turn cap and a per-turn play cap mean a
  stalled bot is recorded as an outcome rather than hanging the sweep.
- **`sim/report.ts`** — win rate, turns per case, damage-taken distribution and
  histogram, card play frequency, and a list of cards never played.
- **`sim/cli.ts`** — `npm run sim`, with `--runs`, `--policy`, `--mode`,
  `--encounter`, `--deck`, `--seed`, `--character`.

### Two engine changes M2 forced

- **The log is now capped** (`LOG_LIMIT`, 400 entries). `core/types.ts` had
  claimed it was capped since M1; it was not. It is deep-cloned on every intent,
  so an unbounded log makes a long case quadratic — invisible in a single fight,
  very visible across 50,000.
- **`startCombat` accepts `startingHp`**, so Standing carries between cases.
  M4's run structure needs this anyway.

### Standing from M0 and M1

Seeded PRNG, four-directory skeleton, the import boundary enforced by ESLint and
a source scan, content validator, `applyIntent` as the only mutation path, the
effect resolution queue, turn structure, five statuses, telegraphed enemy
intents, 10 cards / 3 enemies / 5 encounters / 1 character.

## Test count

322 passing, 0 failing, 0 skipped.

| File | Tests |
|---|---|
| `core/combat.test.ts` | 66 |
| `tests/architecture.test.ts` | 55 |
| `sim/runner.test.ts` | 27 |
| `core/content/schema.test.ts` | 33 |
| `core/fights.test.ts` | 32 |
| `sim/policy.test.ts` | 18 |
| `core/rng.test.ts` | 30 |
| `core/statuses.test.ts` | 19 |
| `core/content-fights.test.ts` | 18 |
| `sim/stats.test.ts` | 15 |

## What is stubbed

- **No map, relics, shop, rest, rewards, or acts 2 and 3.** All M4. The gauntlet
  is a stand-in for a run: five act 1 encounters in difficulty order with
  Standing carrying over, and no healing or card rewards between them.
- **No card upgrades in play.** The flag and the upgrade faces exist; nothing
  sets them yet.
- **No save to disk.** State is serializable and round-trip tested; expo-sqlite
  is not wired up. M4.
- **The phone screen is a developer readout, not a game.** M3.

## What is broken

Nothing. No failing or skipped tests.

---

## Decisions I made without asking

- **The greedy bot has a documented fallback.** The brief says "plays the
  highest-damage affordable card". Taken literally it never plays a defensive
  card, which makes its win rate a measure of the deck's damage and nothing
  else. So: highest damage first, then the best Stay, then anything, then end
  the turn. Ties break on the cheaper card so leftover Hours still get spent.
- **Both bots target the enemy with the least Standing.** Killing something
  outright removes an attacker, which beats spreading damage. Both policies use
  the same targeting so they differ in *what* they play, not in who they hit.
- **`--deck full` exists.** Card rewards are M4, so the only deck a run has is
  the 10-card starter, which holds three distinct cards — making card play
  frequency meaningless for the other seven. `--deck full` adds one of every
  card as a stand-in for a mid-run deck.
- **The gauntlet orders act 1 by total enemy Standing**, easiest first. The
  content database sorts by id, which is alphabetical and would open with the
  Lien Holder. Replaced by the real map in M4.
- **A test fixture with real variance was added** (`t-varied`). Every other
  fixture is deliberately pinned for the scripted fights, which meant nothing
  could prove a seed changes a fight.

## Nothing is blocked on you

Two things are outstanding but neither blocks M3:

- **PR #2 is open and green.** It now carries M1 and M2. Merge when you want.
- **The M0/M1 phone check was never done.** Neither milestone's gate depends on
  it (M1's gate is the test suite), but M3's gate is entirely "I play a fight on
  my phone", so a broken Expo Go setup would surface there. Worth confirming
  `npx expo start` opens before M3 rather than during it.

---

## What is next (M3 — combat UI)

Hand fanned at the bottom, drag a card onto a target to play it, Hours counter,
docket and filed pile counts, intent above each enemy, status chips, end-turn
button, damage and Stay animation. One-handed portrait first.

Gate: you play a full case on your phone, win and lose, without reading
instructions.

Everything M3 needs from the engine already exists: `playableCards` for what is
legal, `describeIntent` for the telegraph, the log for animation, and drag plus
spring physics were proven on device back at M0.

M3 does not start until you say continue.
