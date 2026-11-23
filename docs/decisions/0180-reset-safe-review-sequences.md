---
title: "0180 — Reset-safe review-log sequences"
summary: "Allocate review-log sequence as the card's append order past the stored maximum so Reset (Forget) can never collide, and replay only the current episode when rescheduling from history."
status: "Accepted"
date: "2026-11-23"
---

# 0180 — Reset-safe review-log sequences

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0164 (one-step review undo), ADR 0142/0144 (review-log storage and
  compact identifiers), and the optimizer's F-01 finding (reset/sequence collision)

## Context

`Reset Cards… (Forget)` returns a card to NEW and sets its FSRS `reps` to 0 while the
review logs stay append-only. `fsrs_core.application.review_service.ReviewService` stamps
each new log with `sequence = card.reps`, and `review_logs` enforces a unique
`(user_id, card_id, sequence)`. The first review after a reset therefore reused sequence 0
and failed with a storage validation error: a reviewed card could be reset, but it could
never be reviewed again.

The same counter assumption reached undo (`card.reps == log.sequence + 1`) and full-history
rescheduling, which replays **every** log for a card. After a reset the replayed history
contains a log whose `state_before` is NEW after a REVIEW episode, so verification raised
`ReplayMismatch` (or, with verification off, produced a wrong card).

The sibling's F-01 requires the app to treat a reset as an episode boundary and to stop
assuming that `sequence` is the FSRS counter. The sibling is read-only and remains the
authority for FSRS math; the app owns log identity and history selection.

## Decision

- **`sequence` is the card's append order, allocated by the app at insert.** The SQL
  review-log repository keeps the core's candidate sequence unless the card already has a
  higher one, in which case it writes `max(existing) + 1`. This preserves the legacy
  sequence for normal and truncated histories (where `reps` may be ahead of the stored
  logs) and guarantees uniqueness after a reset. `reps` stays the FSRS counter and is still
  zeroed by a reset.
- **Undo identifies the latest review by the highest per-card sequence**, not by `reps`,
  and restores the pre-review counter as `post_review_reps - 1`. The undo snapshot is
  captured when the pre-review card agrees with the log's before-state; the exact counter
  comparison is replaced by the state relation (NEW requires 0, anything else requires at
  least 1).
- **Full-history rescheduling replays only the current episode.** A dedicated episode-scoped
  unit of work filters `list_for_card` to the logs after the most recent reset boundary,
  defined as a log with `state_before == NEW` that has a predecessor. The core's
  `reschedule` keeps its own verification and replay logic; only its input history is
  narrowed. History, statistics, exports, and the browser still read every log.
- **No schema or API change.** The unique index stays `(user_id, card_id, sequence)`; no
  reset-epoch column, migration, or export schema change is required.

## Consequences

- Reset is now the reversible "forget" action it claims to be: the next review appends a
  fresh unique sequence, the card restarts at `reps = 1`, and undo restores it to NEW.
- Pre-reset logs remain available for history, statistics, exports, and the optimizer
  ledger. A reset still changes the card snapshot, so an advisory plan becomes stale in the
  ordinary way.
- Code must not assume `reps == sequence` or `reps == sequence + 1`; the append order and
  the FSRS counter are separate values. A card whose `reps` is ahead of its stored logs
  keeps its existing sequence numbering.
- The episode boundary is inferred from the log shape rather than stored explicitly. That
  matches the optimizer library's reset-episode handling and also treats an imported
  NEW-state log after prior logs as a boundary, which is the only way that shape arises.
- A reset during an active optimizer session is subject to the existing session and budget
  rules; the sequence fix does not change optimizer caps or queue selection.
