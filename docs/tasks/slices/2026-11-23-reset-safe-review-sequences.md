---
title: "Reset-safe review sequences"
summary: "Allocate review-log sequence past the stored maximum so Reset can be reviewed again, make undo reset-aware, and replay only the current episode when rescheduling."
status: "Delivered"
date: "2026-11-23"
adrs: "0180"
---

# Reset-safe review sequences

## Objective

Fix F-01: after `Reset Cards… (Forget)` the next review collided with the existing
`(user_id, card_id, sequence)` unique index, so a reset card could never be reviewed again.
Make undo and full-history rescheduling correct across the reset boundary without changing
the schema, the API, or the sibling's FSRS math.

## Changes

- `SqlReviewLogRepository.add` allocates `sequence` as the card's append order: it keeps
  the core's candidate unless the card already has a higher sequence, then writes one past
  the stored maximum. This preserves the legacy numbering for normal and truncated
  histories and guarantees uniqueness after a reset.
- `ReviewSubmissionService` reads the persisted log back after submit so the response
  carries the allocated sequence; the core's returned object is pre-insert.
- Undo identifies the latest review by the highest per-card `sequence` (a new
  `latest_sequence` repository method) and restores `reps` as `post_review_reps - 1`. The
  undo snapshot writer's exact counter comparison is replaced by the log's state relation.
- Full-history rescheduling uses an episode-scoped unit of work whose `list_for_card`
  returns only the logs after the most recent reset boundary. Display, statistics, exports,
  history, and the optimizer ledger still read every log.
- No schema, migration, API, OpenAPI, or frontend change. ADR 0180 records the decision.

## Not in this slice

- No explicit reset-epoch column; the boundary is inferred from a NEW-state log that has a
  predecessor, matching the optimizer library's episode handling.
- The optimizer's behavior fitting (SLICE-07B) remains blocked on populated, reset-safe
  history; this slice makes the app-side history safe.
- No automatic session rollover or optimizer budget change.

## Verification

- New regression tests: review → reset → review (unique sequence), undo after reset
  (restores NEW and removes only the new log), and full-history reschedule after a reset
  (replays the current episode instead of failing).
- Affected suites pass: `tests/integration/sessions`, `tests/integration/content`,
  `tests/integration/statistics`, `tests/integration/transfer`,
  `tests/integration/fsrs_store`, `tests/unit/reviews`, and `tests/architecture`.
- `uv run ruff check .` and `uv run mypy src` are clean.
- Full `pnpm ci:backend` passes: 1265 passed, 7 skipped, with ruff and mypy clean.
