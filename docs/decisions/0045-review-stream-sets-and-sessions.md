---
title: "0045 — Review stream, sets, and sessions"
summary: "ADR 0014 made a session the vehicle for every review: a scope, settings, a persisted ordered working set, and a lifecycle. That is right for weighted,…"
status: "Accepted"
date: "2026-11-02"
---

# 0045 — Review stream, sets, and sessions

- **Status:** Accepted
- **Date:** 2026-11-02
- **Amended by:** ADR 0172 (exam planning retired)
- **Supersedes:** ADR 0014 (review lifecycle), ADR 0016 (filtered review ends the current
  session)
- **Amends:** ADR 0015 (filtered + weighted combination)
- **Keeps:** ADR 0012 (ordering), ADR 0017 (randomization), ADR 0018 (daily accounting),
  ADR 0019 (statistics breakdown and plan staleness)

## Context

ADR 0014 made a session the vehicle for every review: a scope, settings, a persisted
ordered working set, and a lifecycle. That is right for weighted, filtered, ahead, and
plan-shaped review, which are bounded blocks. It is wrong for ordinary review.

Anki and SuperMemo have no object for ordinary review: the learner starts, reviews what
the scheduler considers due at that moment, and stops. A bounded block exists only when
the learner asks for one — a SuperMemo set, an Anki filtered deck. This application fused
the two jobs into one row, and the fusion produces observable friction:

- Ordinary review requires Start and End. The queue is materialized once at `queue_as_of`,
  so cards that become due later never enter it (`sessions/service.py:306-323`).
- The only way to recompute is to start a new session, which abandons the current one
  (ADR 0014); a filtered session abandons it too (ADR 0016).
- An empty scope refuses to start (`EmptySessionScope`), including the ordinary "nothing
  is due" case.
- A session left running across midnight keeps the study day and allowances captured at
  start.
- Review submission is gated on a planned item — `SessionNotFound`,
  `SessionItemNotFound`, `SessionItemNotPlanned` in `modules/reviews/service.py:76-99` —
  so no card can be reviewed outside a session.

At the same time, a set cannot be expressed as a deck: a card belongs to exactly one deck,
while a set spans decks and tags. The product needs both a sessionless stream and a
first-class bounded block.

## Decision

Separate three concepts.

- **Review stream** — ordinary review. No persisted entity. The queue is computed from
  current scheduler state on every load.
- **Set** — a reusable selection definition: a scope (the shared filter grammar), optional
  deck weights, an optional ahead axis and horizon, and an optional target. A set is "a way
  of filtering information". It holds no progress.
- **Session** — one run over a set: a bounded block of repetitions with a quantity target,
  a membership snapshot, a lifecycle, and reconciliation against current card state. The
  word keeps its current meaning: the block of repetitions, not the filter.

### Review stream

- `GET /v1/review/queue` is read-only and returns the current learning, review, and new
  candidates with the existing category/priority/randomization policy. It writes nothing.
- The Review panel shows the stream when no session is running. The empty state reads
  "nothing due", not a failed start.
- `POST /v1/reviews` accepts a nullable `session_id`. With a session, today's membership
  gate stays. Without one, the card is validated (exists, not deleted, not suspended) and
  the review proceeds through `ReviewService` unchanged.
- Stream reviews are untagged and claim daily slots normally. "Untagged" means `normal` in
  the statistics kind breakdown.

### Sets

- A set is composed from independent axes: `scope`, `weights`, `ahead`, `target`. The
  `mode` enum (`normal` / `weighted` / `filtered`) stops being the contract.
- Filtered and weighted are combinable (ADR 0015 previously forbade it). The weight ratio
  is resolved over the first-level deck branches present in the filtered universe; weight
  inheritance follows ADR 0025, and a deck with no eligible member receives no slots.
- Ahead is an axis on any set, not a session kind. Items remain tagged `ahead` (ADR 0016).
- Sets may initially be ephemeral (assembled at session start) or reference existing saved
  searches, groups, and weight profiles. A dedicated named-set table is deferred until
  reuse demands it; introducing one needs its own ADR and a reversible migration.

### Sessions

- A session snapshots its member cards and records `queue_as_of`, the resolved target, and
  its status: `running`, `paused`, `completed`, or `abandoned`.
- Several sessions may be paused; at most one is running. The partial unique index on the
  running status is retained. Starting a session **pauses** the running one; it never
  abandons it, and filtered review no longer destroys the current session.
- **Membership is a view, not a lock.** On open and on resume, each pending item is
  reconciled against current card state:
  1. a missing, soft-deleted, suspended, or buried card is resolved;
  2. an item tagged `ahead` is resolved when the card's `last_review` is later than the
     session's `queue_as_of`;
  3. any other item is resolved when the card is no longer due now. A card that is due
     again — including a same-day learning repetition — stays pending.
- The session completes when no unresolved planned item remains. `target_count` is a plan,
  not a hard cap.
- Unreviewed members stay visible in the stream; they are not hidden. Double review is
  prevented by reconciliation, not exclusion: a member reviewed outside the session is
  dropped once its state shows it is satisfied.
- Progress is presented as **remaining**, not as the count of in-session reviews, because
  a member may be satisfied outside the session.

### Daily accounting, statistics, and plans

- Ahead and filtered reviews remain real logs excluded from normal allowances at the claim
  level (ADR 0018). `review_session_items` stays the tag carrier; no new table is needed
  because every ahead/filtered review still belongs to a session.
- Stream reviews are untagged and claim normally.
- Statistics keep the item-kind breakdown (ADR 0019); untagged logs report as `normal`.
- Plan staleness is unchanged: only tagged ahead/filtered items can mark a plan stale. A
  stream review cannot, because it is an ordinary due review.

### Exam planning

A plan day is a session whose membership the planner supplies and whose target is the
day's capacity. This ADR reserves the shape; daily plan-shaped sessions remain their own
slice.

## Consequences

- ADR 0014 is superseded for the review lifecycle; its scope/settings/seed persistence and
  one-running-session rule remain. ADR 0016's "filtered ends the current session" is
  superseded by pause. ADR 0015's filtered + weighted exclusion is lifted. ADRs 0012,
  0017, 0018, and 0019 remain in force.
- No schema migration is required for the stream: it is read-only plus an optional
  `session_id`. Session changes reuse the existing rows; `session_items.created_at` is the
  planning instant for reconciliation.
- Tests must prove: the stream queue equals the normal-session candidate set at the same
  instant; a review without a session succeeds and claims normally; a session review still
  requires membership; reconciliation drops satisfied members, keeps a same-day re-due
  learning card, and resolves an ahead member by `last_review`; two paused sessions coexist
  with one running; starting a session pauses rather than abandons; a composed
  filtered + weighted set allocates over the filtered universe.
- Risks: reconciliation cost is bounded by session size; weighted ratios drift when
  members are reviewed outside the session (report the drift, do not rebalance silently);
  a long-paused session re-includes cards that became due again; the Review panel must not
  present in-session review counts as completion.
- The workbench's **Start a session** empty state becomes the stream's empty state; starting
  a session moves to an explicit set action.

## Delivery

- **Slice 13 — Review stream:** `GET /v1/review/queue`, optional `session_id` on submit,
  Review panel defaults to the stream, no `mode = normal` sessions created by the UI.
- **Slice 15 — Sets and reconciled sessions (renumbered from 14 on 2026-11-03):** composable set configuration, pause instead
  of abandon, multiple paused sessions, reconciliation on open/resume, progress as
  remaining.
