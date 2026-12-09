---
title: "0249 — Review card statistics come from the card context"
summary: "The Review stats sidebar reads per-card counts and timing aggregates from an extended CardContextOut, computed in the same full-history scan the history rows already use."
status: "Accepted"
date: "2026-12-09"
---

# 0249 — Review card statistics come from the card context

- **Status:** Accepted
- **Date:** 2026-12-09
- **Related:** ADR 0091 (browser per-card metrics), ADR 0142 (review-log compaction
  and aggregate cost), ADR 0162 (card info identity facts), ADR 0231 (review history
  trail), ADR 0241 (Review returns to the Overview).

## Context

The Review panel's Stats sidebar is becoming a per-card dashboard: memory state,
the next schedule, repetition counts, measured review performance, and static card
identity. The panel already fetches one batch read,
`GET /v1/review/cards/{card_id}/context`, plus the note. That context returned the
preview and only five history rows.

Some aggregates already exist elsewhere. `browser_cards` stores `review_count`,
`postponed_count`, total measured duration, and the average. It does **not** store
the fastest and slowest duration or the number of correct review-state attempts.
The history row read model carries each attempt's `duration_ms`, rating, and
`state_before`, but the client would have to scan an arbitrarily long history to
derive the totals, and its page is limited.

`history_rows` already loads every log for the card so it can compute cumulative
lapses and per-interval postponements before slicing the requested page. The
sidebar aggregates can be computed in that same pass.

## Decision

- **Extend the card context, not the browser index.** Add `CardStatsOut` to
  `CardContextOut`. The sidebar hydrates from the existing one-read context.
- **Compute in the history bundle.** `ReviewSubmissionService.history_bundle`
  returns the history page and the snapshot of full-history stats from one unit of
  work and one log scan. `history_rows` remains a thin wrapper for the history
  endpoint.
- **Reviews mean review-state attempts.** `review_state_count` counts logs whose
  `state_before` is `Review`, excluding learning and relearning. It is deliberately
  not named `review_count`, because `browser_cards.review_count` includes
  relearning. `correct_review_count` is the subset not graded Again; a lapse is an
  Again in the review state and is both a review and an incorrect review.
- **Timing covers every measured attempt.** Fastest, slowest, average, and total
  use every log with a non-null `duration_ms`, regardless of state. A measured
  `0` is a real value; a missing duration is absent, not zero.
- **Postponements are all-time.** Count every schedule change whose kind is
  `postponed`. Do not reuse `NextReviewOut.postponements`, which counts only since
  the last review.
- **Interval is the latest scheduled interval.** Use the newest log's
  `scheduled_interval_seconds` when the card is not New; otherwise null.
- **No new table, projection, or migration.** The aggregate is a read over the
  append-only review logs and schedule changes the service already reads.
- **The sidebar has no history list.** Repetition history stays in the shell-owned
  `ReviewHistoryDialog`. The sidebar shows Memory, Next, and Repetitions always;
  Performance and Card are remembered collapsibles.

## Consequences

- The OpenAPI contract and generated client change; `CardContextOut.stats` is
  required. The contract regeneration sequence must run with the backend change.
- The context payload grows by a small fixed object. The full-log scan already
  happened for `history_rows`, so the change does not add a second scan.
- The new review-state semantics are explicit and documented in the schema and
  help, rather than inferred from the browser's `review_count`.
- Performance and Card are collapsed by default and persist their state per
  profile. Retrievability is refreshed when the sidebar opens because it is a
  forecast, not a stored card field.
- The history dialog and its future timestamp additions are independent of this
  contract.
