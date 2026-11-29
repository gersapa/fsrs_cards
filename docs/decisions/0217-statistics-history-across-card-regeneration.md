---
title: "0217 — Statistics count history through the note, not the card binding"
summary: "Collection statistics keep reviews recorded before a note-type change; only history for notes in the Recycle Bin leaves the figures."
status: "Accepted"
date: "2026-11-29"
---

# 0217 — Statistics count history through the note, not the card binding

- **Status:** Accepted
- **Date:** 2026-11-29
- **Related:** ADR 0034 (change note type), ADR 0047 (positional conversion),
  ADR 0209 (statistics projections), ADR 0210 (rule version and recompute).

## Context

Changing a note type soft-deletes the note's current card bindings and creates
fresh cards from the target templates (ADR 0034, ADR 0047). Review logs stay
append-only and keep the card id they were written with, so the old binding is
the only link between that history and the note.

Statistics scoped review history by the *active* binding. After a conversion,
every review recorded on the replaced binding disappeared from the Overview and
graphics figures even though its note was still in the collection. The graphics
panel could show a small fraction of the learner's real repetitions, and the
counts dropped immediately after a bulk **Change Note Type** with no user
action that looked like deleting history.

## Decision

- **The note is the unit of collection history.** A review log belongs to the
  collection while the note it was recorded for is live. The soft-deleted state
  of the card binding no longer matters: note-type conversions and template
  regeneration keep their history.
- **Unscoped reads** still use the projection and subtract a grouped
  complement, but the complement is now "logs whose note is no longer live"
  (deleted note or legacy log with no binding), not "logs without an active
  binding/note pair". A soft-deleted binding joined to a live note stays in the
  result.
- **Deck and query scopes** select notes through their current cards, then load
  every binding of those notes and include its logs. Scoping by current card ids
  alone would re-introduce the loss for converted notes.
- **The Recycle Bin keeps its meaning.** Restoring a deleted note brings its
  history back; permanently purging it removes the logs as before. Deleting a
  single card while the note stays live keeps that card's recorded reviews in
  the collection figures.
- **No migration or rule-version bump.** Storage and projection dimensions are
  unchanged; only the read-time liveness condition moves from the binding to
  the note.

## Consequences

- The Overview and graphics counts survive note-type changes, template-driven
  card regeneration, and card-level deletion.
- A converted card still starts with fresh FSRS state; only the historical
  review figures carry over.
- History for notes sitting in the Recycle Bin is excluded until restore, and
  the existing recycle-bin statistics tests continue to cover that boundary.
- The raw and projection paths stay exactly equal: both use the live-note
  predicate, and a test reviews a card, converts its note type, and asserts the
  collection and deck-scoped reports still count the review.
