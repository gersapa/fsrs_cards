---
title: "FSRS Stats Steps report"
summary: "A read-only FSRS Stats window reproduces fsrs4anki-helper's Today, true-retention, FSRS summary, and Steps Stats sections for one preset or the whole collection."
status: "Delivered"
date: "2026-12-03"
adrs: "0235"
---

# FSRS Stats Steps report

## Objective

Bring the fsrs4anki-helper **FSRS Stats** report into a separate **FSRS Stats** window:
the Today table, the true-retention table, the FSRS Stats summary (studied cards, review
time, knowledge acquisition rate), and **Steps Stats** with short-term delay and retention
distributions, fitted stability, and recommended learning and relearning steps. The report
is read-only; nothing is applied to cards or presets automatically.

## Changes

- **Contract:** `GET /v1/stats/steps?scope=preset|collection&preset_id=&range=1m|1y|all&desired_retention=`
  returns the six Steps sample rows, the recommendation statuses, the preset name and
  basis preset, the Today columns, the true-retention rows, and the summary. The OpenAPI
  snapshot and generated client changed; the hand-written client gained scope support.
- **Repository:** `SqlStatisticsRepository.list_steps_samples` extracts the add-on's six
  groups with portable `ROW_NUMBER()` SQL. Scope follows the card's current `preset_id`
  (what the scheduler reads) or, in collection scope, every live card. The range applies
  to the anchor review. New aggregate queries supply the Today activity buckets (including
  a supermature elapsed bucket), daily learned/relearned transitions, summary cards, and
  total review time. No migration; the existing review-log and card indexes cover them.
- **Algorithm:** `modules/statistics/steps.py` reproduces the add-on's quartiles, four
  retention bins, outlier trim, and ternary-search stability fit. The only FSRS call is
  the public `PlanningMath.retrievability_at_seconds`; the step inverse is a binary search
  over the same curve. Presets use their own FSRS-6 decay for both the fit and the
  recommendation. The add-on's intended 0%/100% guard is implemented.
- **Sections:** Today shows true retention, supermature rate (elapsed ≥ 100 days), passed
  and flunked reviews, new cards learned, and cards relearned for the past day/week/month.
  Retention shows young/mature/total pass, fail, and retention plus learned/relearned for
  Today, Yesterday, Last week, and Last year. The summary reports studied cards (excluding
  suspended), total review time, and knowledge acquisition rate.
- **Service:** `GraphicsStatisticsService.steps_stats` validates the preset (404 via the
  existing `PresetNotFound`), resolves the study-day cutoff, and caches the fitted
  analysis per scope/user/preset/range/day/generation and the Today/Retention/Summary
  context per scope/user/preset/day/generation. In collection scope the default preset's
  parameters and desired retention are the basis; preset scope stays the default.
- **Window:** `panels/fsrsStats` adds a self-registering `fsrs-stats` panel with a scope
  selector (this preset or all presets), preset and Steps-range selectors, an editable
  desired-retention field, the Today and Retention tables, the FSRS summary, the add-on
  Steps table and recommendation block, its warning, and both interpretation lists. It is
  available from the Statistics activity's sidebar and the command palette, refreshes
  after review events, and persists its scope, preset, and range per profile.
- **Settings:** **Steps stats** is no longer a planned placeholder; the toggle is active
  and gates the window. Settings now hides the scheduling scopes whose behaviour is not
  integrated, leaving only **Selected cards**.
- **Docs:** help page `docs/help/fsrs-stats.md`, ADR 0235, the workbench panel table, and
  the roadmap entry.

## Verification

- `uv run pytest tests/unit/statistics tests/integration/statistics -q` — passed,
  including the new Today/Retention/Summary and collection-scope tests.
- `uv run ruff check` and `uv run mypy src/fsrs_cards_api/modules/statistics src/fsrs_cards_api/infrastructure/statistics/repository.py src/fsrs_cards_api/composition.py`
  — passed.
- `pnpm openapi:export`, `pnpm client:generate`, `pnpm client:typecheck` — passed.
- `pnpm workbench:typecheck` and the FSRS Stats formatting Vitest files — passed.
- `pnpm docs:generate`, `pnpm docs:check`, documentation test — passed.
- `pnpm ci:backend` — passed.
- `pnpm ci:frontend` — typecheck, full Vitest suite, and Vite build passed.
- `pnpm exec playwright test e2e/fsrs-stats.spec.ts` — the window opens from the
  Statistics activity, shows its help button, and renders the disabled-setting hint.
- The live tables with real review sequences are covered by `test_steps_api.py`; a manual
  desktop session with 100+ short-term reviews was not run.
