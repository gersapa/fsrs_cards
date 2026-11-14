---
title: "Simulation"
summary: "The Simulation panel forecasts how much reviewing your current cards will cost and compares retention choices. It is read-only: it never schedules a card,…"
status: "Active"
date: "2026-11-13"
---

# Simulation

The Simulation panel forecasts how much reviewing your current cards will cost and compares
retention choices. It is **read-only**: it never schedules a card, writes a review, changes a
preset, or saves a forecast.

## Running a forecast

1. Open **Simulation** from the activity bar, or run **Open Simulation panel** in the command
   palette.
2. Choose the scope: **All decks**, one deck (including its subdecks), and/or a Browser
   query. Suspended, buried, and soft-deleted cards are excluded.
3. Choose a horizon, outcome mode, and engine:
   - **Good** assumes every review succeeds; it is deterministic and optimistic.
   - **Profile** samples outcomes from the learner profile. Set a seed and, for Schedule,
     several replicates to average independent runs.
   - **Schedule** drives the real scheduler day by day and is the product forecast.
   - **Upstream** is the faster aggregate simulator. It ignores real step delays,
     timezone/DST, and replicates, and always samples its profile. Its results are labelled
     separately and are never averaged with Schedule.
4. Click **Run forecast**. Changing a control after a result marks it stale; run again to
   update it.

The panel shows the daily new/learning/review workload, an estimated-time total, mean and
peak reviews per day, overloaded days, and the static due overlay. If the horizon ends with
reviews still queued or new cards not introduced, a truncation warning explains the backlog;
a truncated forecast is not feasible.

## Comparing retention

The retention section runs the Schedule engine for each selected retention value against a
daily minutes budget. It shows the workload and feasibility for each point and recommends
the highest retention that fits. If nothing fits, it shows the lowest-work point and says so.
The official efficiency optimum is not computed in this version.

## Reading the result

- Assumptions list the engine, outcome mode, seed, replicates, review hour, and that fuzzing
  is off for reproducible output.
- Overloaded days mean the day exceeds a limit or carries backlog/overdue work; they are a
  signal to narrow the scope, raise capacity, or adjust the horizon.
- Forecasts are snapshots. Reviews, edits, suspensions, burials, settings changes, and
  imports mark a result stale but do not fetch a new one automatically.
