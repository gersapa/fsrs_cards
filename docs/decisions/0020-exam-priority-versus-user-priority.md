---
title: "0020 — Exam priority versus user priority"
summary: "Two ordering signals coexist: the card's app-owned priority (1–5, ADR 0012) and the exam plan produced by exam_revision. The plan decides which cards are worth…"
status: "Superseded"
date: "2026-10-31"
---

# 0020 — Exam priority versus user priority

- **Status:** Superseded by ADR 0172
- **Date:** 2026-10-31

## Context

Two ordering signals coexist: the card's app-owned priority (1–5, ADR 0012) and the
exam plan produced by `exam_revision`. The plan decides which cards are worth reviewing on
which day toward a target; user priority expresses importance within the learner's own
workload. This decision was explicitly deferred in earlier slices.

## Decision

**Plan-first in v1.**

- While an active plan exists, the plan's card/day coverage is authoritative for session
  construction. Normal sessions that follow the plan use planned cards for the day first.
- User priority orders cards **within** a planned day and fills spare capacity outside the
  plan's selected set. It never removes a planned card or moves coverage to a different
  day.
- When no plan exists, sessions use the normal priority ordering (ADR 0012) unchanged.
- Ahead/filtered reviews outside the plan make the plan stale (ADR 0019); the learner
  chooses replan or continue. Priority does not silently override a stale plan.
- No combined exam/user priority weight is stored. The plan is the exam signal; the card
  priority remains the in-session signal. A future weighting decision needs a new ADR.
- The planner keeps equal card weights (exam_revision ADR-0011); user priority is applied
  by the app when it shapes the daily session, not by the planner's assignment.

## Consequences

- The session queue needs a plan-aware mode: plan coverage first, then priority-ordered
  spare cards. Slice 7 exposes plan/day data; a later session update wires it into the
  queue.
- A stale plan never auto-replans and never blocks reviews; the user decides.
- Statistics and plan reports remain separate from priority ordering; neither mutates the
  other.
