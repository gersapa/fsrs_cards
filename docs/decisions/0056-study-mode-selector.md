---
title: "0056 — Study Mode selector and dormant exam-optimized review"
summary: "The Decks sidebar needs a visible mode switcher: SRS optimized (the existing FSRS due-based queues) and Exam optimized. Exam scheduling is not implemented:…"
status: "Accepted"
date: "2026-11-04"
---

# 0056 — Study Mode selector and dormant exam-optimized review

- **Status:** Accepted
- **Date:** 2026-11-04
- **Amended by:** ADR 0172 (exam planning retired)
- **Related:** ADR 0006, ADR 0020, `docs/architecture/scheduling.md`,
  `docs/architecture/workbench.md`.

## Context

The Decks sidebar needs a visible mode switcher: **SRS optimized** (the existing
FSRS due-based queues) and **Exam optimized**. Exam scheduling is not implemented: plans
are user-global, the API exposes no plan status, and no plan currently affects the review
queue. Plan-first queue composition is already decided (ADR 0020) but remains a later
slice (G-001/G-002). The selector must not imply behavior that does not exist.

## Decision

- The Decks sidebar header shows the active mode only, with a menu headed `STUDY MODE`.
  SRS optimized is the default and always selectable. Exam optimized is selectable only
  when `GET /v1/plans/latest` returns a plan; a stale plan still counts as set and shows a
  note.
- The selection is a profile-local preference stored under
  `fsrs-cards.study-mode.v1`. It is not a scheduling input: choosing Exam changes no
  queue, allowance, due date, card, or review log in this iteration.
- Exam optimized is explicitly marked as coming soon; selecting it shows a status hint
  that queues still follow FSRS. A stored Exam selection falls back to SRS for display
  when no plan exists.
- Plan-first review ordering, plan-day sessions, and any scheduler interaction remain
  deferred to the ADR 0020 slice; that work must add the behavior behind the same
  selector rather than introducing another mode switch.

## Consequences

- The selector can ship without touching `fsrs_core` or `exam_revision` and without a
  schema or contract change beyond the read-only `getLatestPlan` call.
- Users see the intended two-mode vocabulary now; the inactive behavior is honest and
  reversible.
- The future exam slice owns the queue integration, the plan-status surface, and the
  decision about what a stale or expired plan does in exam mode.
