---
title: "0087 — Review cards are due for their whole study day"
summary: "fsrscore's due policy keeps a REVIEW card's original time of day inside the target study day: reviewing at 14:00 with a one-day interval makes the card due at…"
status: "Accepted"
date: "2026-11-05"
---

# 0087 — Review cards are due for their whole study day

- **Status:** Accepted
- **Date:** 2026-11-05
- **Amended by:** ADR 0172 (exam planning retired)
- **Amends:** ADR 0079 (Today due buckets by study day).
- **Related:** ADR 0045, ADR 0057, `docs/architecture/scheduling.md`,
  `docs/architecture/workbench.md`.

## Context

`fsrs_core`'s due policy keeps a REVIEW card's original time of day inside the
target study day: reviewing at 14:00 with a one-day interval makes the card due
at 14:00, not at the day's start. The scheduler's unit is still the study day —
`apply_due_policy` clamps the due instant to that day, and `_elapsed_days` counts
whole study days, so reviewing the card earlier on its due day produces the same
FSRS update.

The app nevertheless treated availability as `due <= now` in the review queue,
the deck list's Due count, the Overview's Review counter, and reconciliation.
ADR 0079 made the Today buckets whole-study-day (`prop:due=0`), so the same
library could show "Due today 8" in the sidebar while the Review header, the
deck Due column, and the Overview's Review row all showed 0. When a review card
became due at its preserved time of day it appeared mid-day, after the app had
already announced it as due.

## Decision

- REVIEW cards are available for their whole study day: a card is due when
  `due < start of the next study day`, not when `due <= now`.
- LEARNING and RELEARNING steps stay instant-based (`due <= now`); their steps
  are minute-level and can cross a study-day boundary.
- The rule applies to normal, weighted, and sessionless review composition, to
  reconciliation's `not_due` check for due-driven members, to every deck's Due
  and Learn counts, and to the Overview's Learning/Review/Due/Total counters.
- The Review header's "due" figure is `learning + review`, the cards the stream
  offers after today's remaining allowance. It matches the Today section's All
  due count unless that allowance is exhausted or a learning step has not yet
  ripened. New cards stay listed separately and are not counted as due; the
  stream's `total` field (learning + review + new) is not labelled due.
- The Today buckets, their queries, and Added/Edited/Studied are unchanged.
- No scheduling math changes: `fsrs_core`, `exam_revision`, the schema, the
  OpenAPI contract, and generated clients are untouched.

## Consequences

- A review card due later today is offered immediately and remains due across
  the day; reopening a set no longer drops it for being "not due yet".
- The sidebar Today counts, the Review header, the deck list, the Overview
  summary, and the study widget agree on the same "due" number in the normal
  case; the header can be smaller only when the daily review allowance is spent
  or a learning step is still ripening.
- Reviewing a due-today card earlier in the day is on time, not an ahead review:
  FSRS sees the same elapsed study days and the same target study day.
- Learning steps still ripen during the day, so they can briefly differ from a
  whole-day Today bucket until their instant arrives.
