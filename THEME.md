# Arrears — setting and vocabulary

You are an auditor in a purgatorial civil service, collecting on debts the dead
still owe. You descend through three tiers of an endless bureaucracy, closing
cases. The dead do not want to pay.

This file is the naming authority. With no art in v1, the theme is carried
entirely by vocabulary, so the words have to be consistent and they have to be
legible before they are clever. **Legibility wins every tie.** If a name makes a
player ask "what does this actually do", the name is wrong.

## Mechanics vocabulary

The left column is what the player sees. The right is the generic mechanic, for
anyone reading the code who needs to know what it maps to.

| Arrears | Mechanic | Notes |
|---|---|---|
| **Standing** | hit points | Your professional standing. At zero you are struck off. |
| **Hours** | energy | Billable hours. Refills each turn. |
| **Stay** | block | A legal stay. Absorbs damage, lost at the start of your turn. |
| **Fees** | gold | M4. |
| **Precedent** | relic | Permanent, changes how all later cases resolve. M4. |
| **Docket** | draw pile | Cases pending. |
| **Filed** | discard pile | |
| **Expunged** | exhaust pile | Gone for the rest of the case. |
| **Case** | combat encounter | |

## Status effects

| Arrears | Mechanic | Behavior |
|---|---|---|
| **Authority** | strength | +1 damage per stack. Permanent for the case. |
| **Diligence** | dexterity | +1 Stay per stack when gaining Stay. Permanent for the case. |
| **Liable** | vulnerable | Takes 50% more damage. Loses 1 stack at end of owner's turn. |
| **Discredited** | weak | Deals 25% less damage. Loses 1 stack at end of owner's turn. |
| **Interest** | poison | At the start of the owner's turn, lose that much Standing (ignores Stay), then lose 1 stack. |

`Interest` is the one worth keeping. It compounds, it reads as obviously bad
without a tooltip, and it falls straight out of the theme.

## The world

- **The player** is *The Auditor*.
- **Enemies** are claimants, debtors and defaulters — people and offices with
  outstanding obligations.
- **Elites** are *Contested Cases*. **Bosses** hold offices: the Registrar, and
  so on.
- **Acts**: 1 — *The Intake Hall*. 2 — *The Stacks*. 3 — *The Chancery*.
- **Map nodes** (M4): fight = *Case*, elite = *Contested Case*, event =
  *Irregularity*, shop = *Commissary*, rest = *Recess*, treasure =
  *Unclaimed Estate*.

## Tone

Dry, procedural, faintly menacing. The bureaucracy is not evil, it is
indifferent, and it has been running a very long time. Card text stays in plain
rules language — flavor lives in the names, not in paragraphs the player has to
read mid-fight.

Avoid: puns, winking, exclamation marks, and any card text longer than two
short sentences.
