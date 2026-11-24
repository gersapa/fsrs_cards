---
title: "Exam planner revision calendar"
summary: "Define the planner window with a revision start date and exam date, paint off days on a heatmap, expand weekday and day caps into a complete map, and cap the horizon at twelve months."
status: "Delivered"
date: "2026-11-24"
adrs: "0192"
---

# Exam planner revision calendar

## Objective

Replace the planner's typed date and per-date cap lists with a calendar the user
can actually paint, and make the horizon explicit. The planner now asks for the
revision start date and the exam date; every other day is a study day unless the
user marks it off.

## Changes

- **Revision start date and window.** The pane sends `plan_start_at` aligned to
  the saved `day_start_hour` (the later of that boundary and now for today) and
  renders the window from the start day to the day before the exam's study day.
  The exam day itself is never a study day.
- **Heatmap calendar.** `ExamCalendar` renders week columns and
  Sunday–Saturday rows with an adaptive cell size, month labels, day numbers at
  readable sizes, a green first-day outline, a red non-selectable exam day, and
  a legend. Click toggles a day; drag paints; shift-click paints a range;
  weekday-row buttons toggle every matching day; presets mark weekends off,
  invert, or clear; undo restores the previous set.
- **Off days, not a typed whitelist.** Painted days are sent as
  `blackout_dates`; `allowed_study_dates` is always null, so the optimizer
  applies its default of every day in the window.
- **Weekday and per-day caps.** The form adds seven weekday cap inputs and the
  calendar adds a day-cap inspector. When any of them is set, the pane expands
  them plus the daily cap into the complete `daily_attempt_caps` map and sends
  `daily_attempt_cap: null`. The map is derived on submit, so repainting cannot
  leave a stale or incomplete map. A weekday or day cap without a daily cap is
  rejected before posting.
- **Twelve-month horizon.** The adapter rejects a window longer than 366 days in
  `build_exam_scenario`, which covers create, from-policy, and comparison
  requests. The pane validates the same bound and caps the exam input range.
  The optimizer's exam-after-start rule remains the library's.
- **Removed controls.** Allowed study dates, blackout dates, and the per-date
  cap textarea are gone from the pane. The comparison section builds from the
  same scenario object, so it inherits the dates, caps, and blackout list.
- **Tag scope correction.** While tracing eligibility, the adapter was found to
  re-apply the requested tags to the optimizer's exact-match `Scope`. The
  snapshot pre-filter already matches nested tags (`parent` covers
  `parent::child`), so the second exact check dropped nested-only cards. The
  adapter now leaves the library's `include_tags` empty; an integration test
  proves a parent tag still plans the nested card.
- **Tests.** New pure tests cover date math, study-day mapping, window
  validation, week/month cells, presets, cap expansion, and adaptive sizing.
  The model and comparison tests cover the request payload. The Playwright spec
  paints an off day, expands weekday and day caps, rejects a long horizon, and
  still covers create/replan/rolling replan.

## Not in this slice

- No API schema, database, migration, or OpenAPI shape change. `plan_start_at`,
  `blackout_dates`, and `daily_attempt_caps` already existed.
- No change to the optimizer library or its twelve-month behavior; the cap is
  app policy.
- No separate month-grid view; adaptive cell sizing covers short and long
  windows.

## Verification

- `pnpm workbench:typecheck`, targeted Vitest, full Vitest 1228 passed, and
  `pnpm workbench:build`; `pnpm ci:frontend` passes.
- `pnpm ci:backend`: 1333 passed, 7 skipped; targeted
  `tests/integration/exam_planning` (27 passed) after the tag-scope correction;
  `ruff check` and `mypy src` clean.
- Targeted Playwright `e2e/exam-planner.spec.ts` (3 passed) plus
  `exam-compare.spec.ts` and `exam-policy-plan.spec.ts` (2 passed).
- `uv run pytest tests/architecture/test_documentation.py -q` after the docs
  update.
