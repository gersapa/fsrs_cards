---
title: "0192 — Exam planner revision calendar and twelve-month horizon"
summary: "The planner window is defined by a revision start date and the exam date; off days are painted on a heatmap, weekday and day caps expand into a complete map, and horizon is capped at twelve months."
status: "Accepted"
date: "2026-11-24"
---

# 0192 — Exam planner revision calendar and twelve-month horizon

- **Status:** Accepted
- **Date:** 2026-11-24
- **Related:** ADR 0175 (advisory plan pane), ADR 0182 (planner scenario
  controls), ADR 0191 (stored grade models), optimizer ADR-0006 (budget
  accounting).

## Context

The planner expressed allowed study days, blackout dates, and per-date attempt
caps as comma-separated or `YYYY-MM-DD=count` text. The optimizer treats the
allowed list as a whitelist when supplied and otherwise allows every study day
up to the exam, then subtracts blackouts; a per-date cap map must contain an
entry for every effective study day. The text controls made ordinary use
unrealistic: selecting a study schedule meant typing dozens of dates, a typo
silently dropped a date, and any change to the effective set invalidated a
hand-written cap map.

The API already accepted `plan_start_at`, but the pane always sent `null`, so
every plan started at the request instant. The optimizer already rejects an
exam at or before the plan start, but nothing bounded a very long horizon.

## Decision

- **Two dates define the window.** The form exposes a date-only **Revision
  start date** (default today, never in the past) and the existing **Exam date
  and time**. The calendar spans the start day through the day before the exam's
  study day. The plan start instant is aligned to the saved `day_start_hour`; for
  a start of today, the later of that boundary and now is sent so the first day
  is not scheduled in the past.
- **One painted set, expressed as blackouts.** Unpainted days are study days.
  Clicking, dragging, shift-clicking a range, or toggling a weekday row marks
  days off. The request sends those days as `blackout_dates`, leaves
  `allowed_study_dates` empty, and never asks the user to type a date list.
- **Whole-window heatmap.** Week columns and Sunday–Saturday rows span the
  window with an adaptive cell size fitted to the pane. Cells show day numbers
  when large enough; the first day is outlined in green, the exam day is red and
  not selectable, and the legend states each state. Presets mark weekends off,
  invert, or clear the set; a bounded undo history covers paint mistakes.
- **Caps stay capacity controls, not a typed schedule.** The daily attempt cap
  remains the default. Seven weekday caps and a per-day cap in the calendar
  inspector are optional; when either is set, the pane expands them plus the
  daily cap into the complete day-to-cap map the optimizer requires and sends
  the scalar cap as null. A weekday or day cap without a daily cap is rejected.
- **Twelve-month horizon.** The adapter rejects a planning window longer than
  366 days with a `422 validation_error`. The pane applies the same rule before
  posting and caps the exam input's range.
- **No schema, migration, or request-shape change.** `plan_start_at`,
  `blackout_dates`, and `daily_attempt_caps` already exist; the pane simply
  populates them. The free-text allowed/blackout and per-date fields are
  removed. Replan and rolling replan keep their stored request and reset the
  plan start to now, as before.

## Consequences

- The common case — every day is a study day except weekends and a few dates —
  is expressed by painting the off days, and the API receives exactly the same
  blackout list it always supported.
- The user no longer maintains map completeness; the pane derives it from the
  window and the painted set, so repainting cannot strand a stale cap map.
- A cap map can be large (up to 366 entries) and is stored in the plan request
  payload, which is acceptable for a per-user advisory plan.
- The twelve-month bound is app policy, enforced in the adapter so create,
  compare, and policy-backed plans share it. The library itself remains
  uncapped.
- The pane now reads `day_start_hour` from settings to place the plan start; a
  profile whose timezone differs from the browser still relies on the browser's
  local calendar for the painted dates.
- The planner help and workbench inventory describe the calendar instead of the
  text controls.
