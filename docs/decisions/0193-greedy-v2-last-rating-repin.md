---
title: "0193 — Greedy v2, last_rating, and the optimizer re-pin"
summary: "Pass the selected grade model to both optimizer engines, supply learning cards' latest rating in the snapshot, accept changed greedy results, and pin the optimizer at the greedy_v2 release."
status: "Accepted"
date: "2026-11-24"
---

# 0193 — Greedy v2, last_rating, and the optimizer re-pin

- **Status:** Accepted (2026-11-24)
- **Context:** ADR 0188 (explicit opt-in), ADR 0190 (plan provenance), ADR
  0191 (stored models), optimizer ADR-0041 and its app-consumption amendment.
- **Decision owner:** project owner.

## Context

`fsrs-exam-optimizer` replaced its deterministic-Good greedy engine with
`greedy_v2` at commit `cd52c05` (version 0.2.0). Greedy now ranks by expected
gain over the resolved grade model, exactly like Monte Carlo's selector, and
`CardMemoryState.last_rating` is an optional additive field that supplies the
plan-time learning row for LEARNING/RELEARNING cards. The library warns when a
learning card omits it and falls back to the model's Again-conditioned row.

ADR 0191's adapter deliberately passed the grade model only to Monte Carlo and
emitted `personalized_model_greedy_no_effect`. That decision is superseded for
greedy by the library change.

## Decision

1. `optimize_for_user` passes the resolved model to `optimize_schedule` for both
   `"greedy"` and `"monte_carlo"`. The `personalized_model_greedy_no_effect`
   warning is removed.
2. `build_memory_snapshot` populates `last_rating` for LEARNING and RELEARNING
   cards from the latest `review_logs.rating`, using the canonical review-log
   order (review time, sequence, log id). NEW and REVIEW cards keep
   `last_rating=None`; the fingerprinted snapshot includes the ratings so a
   changed input is visible.
3. Greedy plans, predicted recall, priorities, quality diagnostics, and run ids
   change. The app accepts them as new engine results; historical `greedy_v1`
   plans and run ids are not reproducible and are not treated as a regression.
4. `FSRS_EXAM_OPTIMIZER_REF` moves to `cd52c05` (0.2.0, `greedy_v2`) only after
   the scoped backend and frontend gates pass.

## Consequences

- Personalized and stored-model choices now affect greedy plans, not only
  comparisons and Monte Carlo plans.
- Snapshot construction reads one bounded latest-rating query for learning
  cards; README/plan fingerprints change, and stale-plan detection remains
  correct because the ratings are hashed.
- A plan made before this change keeps its stored disclosure and provenance but
  its exact schedule cannot be reproduced by the new engine.
- The library remains the owner of the valuation, fallback, and warning
  thresholds; the app only supplies the model and the optional rating.
