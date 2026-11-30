---
title: "0219 — Repair reviewed bindings reset by a legacy conversion"
summary: "A one-off, dry-run-first operator script reactivates reviewed card bindings that the pre-0218 conversion detached; card rows and review logs are never rewritten."
status: "Accepted"
date: "2026-11-29"
---

# 0219 — Repair reviewed bindings reset by a legacy conversion

- **Status:** Accepted
- **Date:** 2026-11-29
- **Related:** ADR 0218 (conversion preserves scheduling), ADR 0217 (statistics
  history across regeneration), ADR 0034 (change note type).

## Context

ADR 0218 changed the note-type conversion so matched cards keep their scheduling.
Before it, a bulk conversion soft-deleted every active binding and created fresh
cards. On 2026-11-29 that left 932 `system`-deleted bindings on 466 notes in one
library. `cards` has no `deleted_at` column and the conversion never modified card
rows, so the old cards still hold their due date, FSRS state, reps, lapses, and
version, and the 239 review logs still reference them; only the bindings were
detached. The learner saw those reviews as brand-new cards in Card Counts.

No backup could help: the newest same-library snapshot predated the conversion,
and the later copies belong to a diverged profile library. Restoring a backup or
merging the profile library would have replaced or duplicated unrelated data.

## Decision

- **Repair in place, not from backup.** For each soft-deleted `system` binding
  whose card has `reps > 0`, find the one active binding with the same template
  name and ordinal, park it, and reactivate the old binding on the active
  binding's `template_id` and ordinal. The old row keeps its id, card id, and
  creation time; the card row is not written at all.
- **Skip anything with post-conversion history.** A fresh binding whose card has
  reviews or any review log is left alone, as is a fresh card carrying
  suspensions, flags, burials, importance, or schedule changes. Replacing those
  would discard state the learner created after the conversion. The same rule
  skips unreviewed deleted bindings: there is no scheduling to recover.
- **Explicit and reversible.** `scripts/restore_reviewed_bindings.py` is a
  dry-run report by default. `--apply` takes a `pre-restore` snapshot, checks the
  schema and `PRAGMA integrity_check`, revalidates every pair, writes both phases
  in one transaction through `ContentUnitOfWork`, verifies the result, and then
  commits. It is idempotent: a second run reports zero pairs.
- **No migration and no product feature.** The repair is a one-off operator
  action for data written before ADR 0218. Future conversions preserve
  scheduling, and an automatic repair cannot know whether a learner meant to
  drop a card. The useful product follow-up is an automatic pre-conversion
  snapshot, not a repair UI.

## Consequences

- At the time of the repair, the dry run found 39 safe pairs (178 reviews) and 9
  pairs whose fresh card already had post-conversion history; the 9 were
  reported and skipped. The repair restored the 39 cards with their original due
  dates, states, and lapses, and added, changed, or deleted no review log.
- Card Counts, Browse, and the scheduler read the reactivated bindings; the
  browser projection is refreshed by the unit of work's commit.
- The statistics projection needs no rebuild: it is derived per review log, and
  no log changed.
- Running the script again after the repair reports zero candidates, and a
  snapshot remains beside the library for manual restore through the existing
  desktop flow.
