---
title: "Follow-up scoring depth: Revision Planner 0.2.0 handoff"
summary: "Revision Planner 0.2.0 completes the follow-up-depth handoff; the app pins 0.2.0, imports MAX_FOLLOW_UP_DEPTH, and moves the CI ref, with no contract change."
status: "Delivered"
date: "2026-12-05"
---

# Follow-up scoring depth: Revision Planner 0.2.0 handoff

## What the library delivered

Revision Planner **0.2.0** is committed at
`76faaca9633e1e1fa4525fe93807fe8e98c9aa60` ("complete follow-up depth handoff for
0.2.0") and pushed to `origin/master` on top of `e95223e`. It closes the four items in the
slice record:

- Depth-1 and depth-2 goldens, plus native/generic path parity at every depth.
- `comparison_gain`: at depth > 0, the relearning-alternative comparison uses the same
  branched expected-gain-per-attempt value that ranks the adaptive queues; depth 0 keeps the
  legacy one-step `expected_rating_gain`, so depth-0 plans are unchanged.
- Leaf elapsed-day sharing in `_value`, avoiding a repeated calendar computation per grade.
- Version `0.2.0`, plus the missed issues: public `MAX_FOLLOW_UP_DEPTH`, a read-only
  `follow_up_depth` property (scores are cached per scheduler), `Plan.follow_up_depth`
  provenance, and updated API/architecture/README documentation.

Verified in the library at `76faaca`: full pytest suite, `ruff check src`, and `mypy src`
all pass.

## App-side consequence (addressed here)

- `apps/api/pyproject.toml` requires `revision-planner==0.2.0`; `apps/api/uv.lock` records
  0.2.0 for the editable sibling.
- `infrastructure/exam_optimizer/settings.py` imports `MAX_FOLLOW_UP_DEPTH` and includes
  `("follow_up_depth", 0, MAX_FOLLOW_UP_DEPTH)` in the scenario bounds validation, so the
  shipped JSON bound cannot exceed the library's supported maximum.
- `.github/actions/checkout-siblings/action.yml` defaults the fsrs-exam-optimizer ref to
  `76faaca9633e1e1fa4525fe93807fe8e98c9aa60`; `ci.yml` and `e2e.yml` consume that default.
- The Revision Simulator keeps its existing contract: the request and result payloads are
  untyped dictionaries, so the OpenAPI snapshot and generated client do not change.

## Contract notes

`Plan.follow_up_depth` is additive library provenance. The app does not serialize the whole
`Plan` (it reads `plan.adaptive`, `plan.eligible_days`, and the strategy forecasts), so the
simulator result shape is unchanged. `effective_inputs.study.planner_options` already
reports `follow_up_depth` through `asdict(planner.options)`.

## Deferred / optional

- Per-node `distribution` memoization was not part of 0.2.0; leaf elapsed sharing is the
  delivered optimization. Depth 2 therefore keeps the same engine-call cost as before.
- The depth-1/2 goldens lock the current behavior; an analytic, hand-computed golden and a
  rerun of `scripts/bench_follow_up.py` remain optional library follow-ups.

## Verification

- `cd apps/api && uv lock --check` — lock consistent; `uv sync` installs the editable
  sibling.
- `uv run python -c "import revision_planner as r; print(r.__version__, r.MAX_FOLLOW_UP_DEPTH)"`
  — `0.2.0 2`.
- `uv run pytest tests/unit/exam_optimizer tests/integration/revision_simulator tests/architecture -q`
  — 121 passed, including the new settings-bound test.
- `uv run pytest tests/test_openapi_snapshot.py -q` — 1 passed (no contract change).
- `uv run ruff check .` and `uv run mypy src` — clean (272 source files).
- `pnpm docs:generate` / `pnpm docs:check` and the documentation test — current; 12
  documentation tests pass.

## Boundary

No sibling-library edits were made from this repository. Revision Planner
`76faaca9633e1e1fa4525fe93807fe8e98c9aa60` is the source of truth for the library side; the
app consumes it through the editable path locally and the pinned checkout in CI.
