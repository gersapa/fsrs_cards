---
title: "Follow-up scoring depth: Revision Planner 0.2.1 handoff"
summary: "Revision Planner 0.2.1 delivers the follow-up-depth handoff and memoized distributions; the app pins 0.2.1, validates MAX_FOLLOW_UP_DEPTH, and moves the CI ref."
status: "Archived"
date: "2026-12-05"
---

# Follow-up scoring depth: Revision Planner 0.2.1 handoff

- **Archived:** 2026-12-05

## What the library delivered

Revision Planner **0.2.1** is committed at
`6806e467bf1f9b7b3ab21319ec923f9249a76a02` ("release: bump revision-planner to 0.2.1")
and pushed to `origin/master`, on top of the 0.2.0 delivery.

Revision Planner **0.2.0** at
`76faaca9633e1e1fa4525fe93807fe8e98c9aa60` ("complete follow-up depth handoff for
0.2.0") closed the four items in the slice record:

- Depth-1 and depth-2 goldens, plus native/generic path parity at every depth.
- `comparison_gain`: at depth > 0, the relearning-alternative comparison uses the same
  branched expected-gain-per-attempt value that ranks the adaptive queues; depth 0 keeps the
  legacy one-step `expected_rating_gain`, so depth-0 plans are unchanged.
- Leaf elapsed-day sharing in `_value`, avoiding a repeated calendar computation per grade.
- Version `0.2.0`, plus the missed issues: public `MAX_FOLLOW_UP_DEPTH`, a read-only
  `follow_up_depth` property (scores are cached per scheduler), `Plan.follow_up_depth`
  provenance, and updated API/architecture/README documentation.

Revision Planner **0.2.1** (`d3a780b2111ac6b52316a7fb94d8bca24c5dbe08`, "perf: memoize
normalized grade distributions per card and instant") adds:

- Distribution memoization: `AdaptiveScheduler` caches the normalized grade distribution per
  `(card state, attempt instant)` in addition to its recall and score LRU caches. The grade
  model is a pure function of the card, instant, preset, memory, and previous rating, so the
  cache is behavior-preserving.
- A regression test (`test_distribution_is_memoized_per_card_and_instant`) counts grade-model
  calls and asserts one call per unique `(card, instant)`, with a new instant or card adding
  a call.
- Architecture documentation for the cache, its purity assumption, and the remaining
  analytic-golden future item.

Verified in the library: the full pytest suite, `ruff check src`, and `mypy src` pass; the
0.2.1 release commit changes only the package version.

## App-side consequence (addressed here)

- `apps/api/pyproject.toml` requires `revision-planner==0.2.1`; `apps/api/uv.lock` records
  0.2.1 for the editable sibling.
- `infrastructure/exam_optimizer/settings.py` imports `MAX_FOLLOW_UP_DEPTH` and includes
  `("follow_up_depth", 0, MAX_FOLLOW_UP_DEPTH)` in the scenario bounds validation, so the
  shipped JSON bound cannot exceed the library's supported maximum.
- `.github/actions/checkout-siblings/action.yml` defaults the fsrs-exam-optimizer ref to
  `6806e467bf1f9b7b3ab21319ec923f9249a76a02`; `ci.yml` and `e2e.yml` consume that default.
- The Revision Simulator keeps its existing contract: the request and result payloads are
  untyped dictionaries, so the OpenAPI snapshot and generated client do not change.

## Contract notes

`Plan.follow_up_depth` is additive library provenance. The app does not serialize the whole
`Plan` (it reads `plan.adaptive`, `plan.eligible_days`, and the strategy forecasts), so the
simulator result shape is unchanged. `effective_inputs.study.planner_options` already
reports `follow_up_depth` through `asdict(planner.options)`.

## Post-0.2.0 follow-ups (0.2.1 status)

- **Distribution memoization — delivered in 0.2.1.** `AdaptiveScheduler` caches the
  normalized grade distribution per `(card state, attempt instant)`. It is committed at
  `d3a780b` and released at `6806e46`; the app pin, lock, and CI ref now target 0.2.1. It is
  behavior-preserving and covered by a regression test that counts grade-model calls.
- **Future implementation to consider: an analytic, hand-computed depth-1/2 golden.** The
  current depth goldens lock the implementation's output, and the reference tree mirrors
  the same policy. A tiny synthetic tree with explicit expected recall and attempt counts
  would validate depth counting, budget cuts, and horizon cuts independently, so a shared
  semantic error could not pass. It remains documented as future work in the library's
  architecture guide. The memoized build was benchmarked when released; it shows no clear
  wall-time change because the branch tree mostly evaluates distinct states and whole-score
  caching already covers repeated calls.

## Verification

- `cd apps/api && uv lock --check` — lock consistent; `uv sync` installs the editable
  sibling.
- `uv run python -c "import revision_planner as r; print(r.__version__, r.MAX_FOLLOW_UP_DEPTH)"`
  — `0.2.1 2`.
- `uv run pytest tests/unit/exam_optimizer tests/integration/revision_simulator tests/architecture tests/test_openapi_snapshot.py`
  — 122 passed, including the settings-bound test and no OpenAPI snapshot change.
- `uv run ruff check .` and `uv run mypy src` — clean (272 source files).
- `pnpm docs:generate` / `pnpm docs:check` and the documentation test — current; 12
  documentation tests pass.
- Full gates with the current working tree: `pnpm ci:backend` — 1574 passed, 7 skipped;
  `pnpm ci:frontend` — passed (client and workbench typechecks, tests, and build).

## Boundary

No sibling-library edits were made from this repository. Revision Planner
`6806e467bf1f9b7b3ab21319ec923f9249a76a02` is the source of truth for the library side
(0.2.1, including the 0.2.0 delivery at `76faaca`); the app consumes it through the editable
path locally and the pinned checkout in CI.
