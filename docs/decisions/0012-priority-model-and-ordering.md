---
title: "0012 — Priority model and session ordering"
summary: "Review order must reflect the learner’s judgment of importance without changing FSRS memory state or conflating priority with exam planning. The learner wants…"
status: "Accepted"
date: "2026-10-31"
---

# 0012 — Priority model and session ordering

- **Status:** Accepted
- **Date:** 2026-10-31
- **Amended by:** ADR 0172 (exam planning retired); ADR 0202 (importance tiers replace
  card priority and revise the ordering keys).

## Context

Review order must reflect the learner’s judgment of importance without changing FSRS
memory state or conflating priority with exam planning. The learner wants a simple,
stable value per card, visible relative to the current scope, with configurable ordering.

## Decision

- Each card has a priority value **1–5**, default **3**; labels are configurable
  (`priority_labels`). The stored value is the weight; a percentile is computed per
  active scope (collection, deck, subdeck, selection) and is a view only.
- **Normal sessions use only the card’s own priority.** Deck/subdeck priority values are
  not inherited and have no effect in normal sessions.
- Weighted review uses deck/subdeck **allocation weights**, a separate concept (ADR 0015).
- Groups have retention overrides and scope membership only; **no group priority in v1**.
- Priority ordering defaults to **category order A**:
  - learning/relearning first, ordered by step due, priority as tie-breaker;
  - review cards next;
  - new cards last.
  The session may choose **B** (review and new merged after learning). Within review/new,
  the order is configurable as `priority_first` (default) or `due_first`:
  - review priority-first: `(priority, due, card_id)`
  - review due-first: `(due, priority, card_id)`
  - new priority-first: `(priority, created_at, card_id)`
  - new due-first: `(created_at, priority, card_id)`
- Priority orders new-card introduction only within the new-card allowance. It never
  increases the new-card limit.
- Priority never changes `due`, `stability`, `difficulty`, `reps`, `lapses`, retention, or
  any review log. It is app-owned metadata.
- Randomization rules are in ADR 0017.

## Consequences

- `card_priorities` is a separate app table keyed by `(user_id, card_id)`; the fsrs-core
  `cards` table is unchanged.
- The custom session queue must implement the sort keys; `QueueService` cannot, because
  it caps before policy and `QueueItem` has no priority.
- Changing priority never triggers rescheduling.
- Percentile tie handling and the reference-scope selector remain UI details.
