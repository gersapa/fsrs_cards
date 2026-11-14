---
title: "0017 — Session randomization"
summary: "Strict priority ordering can make sessions predictable and starve low-priority cards. The learner wants a configurable randomization layer, but it must not…"
status: "Accepted"
date: "2026-10-31"
---

# 0017 — Session randomization

- **Status:** Accepted; the priority-weighted-random curve is deferred
- **Date:** 2026-10-31

## Context

Strict priority ordering can make sessions predictable and starve low-priority cards. The
learner wants a configurable randomization layer, but it must not destroy priority intent
or exam-plan coverage.

## Decision

All four modes are available per session profile:

1. **Off** — strict priority ordering, deterministic tie-breaks.
2. **Within-band shuffle** — shuffle inside each priority band with a per-session seed.
   Bands are priority levels 1–5 for normal sessions, the due day for ahead, and the deck
   allocation for weighted review.
3. **Priority-weighted random** — sample without replacement with probability proportional
   to a priority-derived weight. The exact curve is deferred to a later ADR; it is not
   required for slice 3.
4. **Exploration quota** — reserve a configurable percentage of session slots (0–100, e.g.
   10 or 20) for cards drawn uniformly from the eligible pool, ignoring priority. Draw
   without replacement; the remaining slots use the selected priority mode.

- Default: **within-band shuffle + 10% exploration**.
- The quota is configurable, not fixed. For weighted review, exploration is applied inside
  each deck’s allocation to preserve deck weights.
- Store the seed on the session. Define a canonical pre-shuffle order so a seed reproduces
  the same session after restart and in tests.
- Randomization applies to review and new cards. Learning/relearning remain ordered by step
  due, with priority as a tie-breaker.
- Randomization only changes order within the selected set. It never changes which planned
  cards are covered, never expands daily limits, and never bypasses exam-plan constraints.
- For ahead, randomization is limited to the same due day; exploration is off by default
  because it conflicts with earliest-due-first.

## Consequences

- Session profiles store mode, quota, and seed policy.
- Tests cover band boundaries, quota rounding, seed replay, and weighted-deck preservation.
- The priority-weighted-random mode ships after the curve is pinned; slice 3 ships the
  other three modes.
