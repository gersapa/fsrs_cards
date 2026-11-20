---
title: "Exam planner"
summary: "The Planner builds a read-only exam plan from a target date, study window, capacity, and deck scope; it shows the forecast and replans when the plan goes stale."
status: "Active"
date: "2026-11-20"
---

# Exam planner

The **Planner** builds a read-only plan toward a fixed exam date. It forecasts
what the current cards can do with the time and daily capacity you give it. A
plan never changes due dates, cards, or review logs; it is a forecast and a
reference for the Review and Decks screens.

Open it from the **Planner** activity or the command palette. The header shows
the study timezone the plan will use.

## Creating a plan

Fill the **New plan** form:

- **Target date/time** and **Target timezone** — when the exam starts. The
  study-day boundary follows the app's stored calendar.
- **Label** — the name shown on the plan, for example “Final”.
- **Start date** or **Days available** — the study window. Entering one updates
  the other. The window runs from the start date through the day before the
  exam study day.
- **Target retention** — the recall target, 0.01–0.99.
- **Minutes/day** — the study time available each day.
- **Max reviews/day** — optional hard cap.
- **Session time** — the time of day the plan assumes you study.
- **Blackout days** — the last days before the exam with no study. They must be
  fewer than the days available.
- **Include new cards** and **Allow second passes** — whether the plan may
  introduce unseen cards and revisit material.
- **Deck checkboxes** — the decks and subdecks in scope. Select at least one.

**Create plan** is enabled when the window calculation is ready. The plan is
stored as a new version; creating another plan keeps the earlier versions in
the planner's history.

## Reading the result

The result card shows the version, target, timezone, and study window. Its
tiles summarize:

- **Expected recall** against the target (or “maximize” when no target was
  given).
- **10th percentile** and coverage.
- **Capacity** in reviews per day, with confidence and valid days.
- **Feasible** and the gap to the target.

The **all-good bound** is a best-case reference, not the expected result. Plan
warnings explain what limits the forecast; **Options** lists the alternatives the
planner considered. The day table lists the planned reviews and minutes per study
day.

**Replan** recalculates the latest plan against the current card states.

## A stale plan

When cards or settings change after a plan was made, the Planner marks the plan
**Plan needs a decision** and shows the reason and detection time. Choose:

- **Replan now** — build a new version from the current state.
- **Continue with current plan** — keep the existing plan; it stays marked
  stale until a later replan.

The planner never replans silently.

## Relationship to the other screens

- [Review](review.md) and [Decks](decks.md) consume the current study state; the
  planner only forecasts it.
- The [Simulation](simulation.md) panel is the read-only what-if forecast for
  workload and retention without creating a fixed-date plan.

The **?** in the Planner header opens this page.

Related help: [Simulation](simulation.md), [Review](review.md),
[Decks](decks.md).
