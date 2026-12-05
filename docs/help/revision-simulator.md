---
title: "Exam"
summary: "The Exam activity holds the read-only Revision Simulator and the placeholder Revision Scheduler. The Simulator plans against your profile or a synthetic collection."
status: "Active"
date: "2026-12-01"
---

# Exam

The **Exam** activity's sidebar lists two windows:

- **Revision Simulator** — estimates exam-day recall and searches for a revision plan.
- **Revision Scheduler** — will turn a plan into dated study work. It is still a
  placeholder and does nothing yet.

Selecting Exam opens the Simulator by default. Use the sidebar buttons to switch windows.

## Data sources

The Simulator has one switch at the top of the pane:

- **My profile** — reads this profile's active cards, decks, presets, retention chain, and
  deck importance. Counts, tier statistics, time zone, study-day boundary, retention, and
  steps start from the library and are read-only where they describe the collection.
- **Simulator defaults** — uses the shipped FSRS2000 assumptions: 20,000 cards in a 1:3:4
  split, 50% unseen, America/Denver, 80% retention, and the mock deck weights.

Each source keeps its own edits. Switching re-seeds the form from that source; the last
completed result stays available from **Show last completed results**. If the profile has
no active cards or no usable preset, the pane falls back to the synthetic collection and
says so in the result.

## Forward Planning

Forward Planning builds the scenario you describe and reports the exam-day forecast:

- three priority tiers (A Vital, B High-Yield, C Testable) with studied and unseen counts,
  recall targets, importance weights, and typical stability and difficulty;
- the exam date, revision window, blackouts, daily and total caps, and time limits;
- protection mode, new-card intake, protection timing, and the four strategies
  (no revision, regular FSRS, regular plus optimized spare capacity, fully optimized);
- follow-up scoring depth for adaptive strategies, from 0 (assume a Good follow-up) to 2;
- absence allowances and the number of paired simulations;
- the FSRS scheduling target, grade model, learning and relearning steps;
- for the synthetic source only, two mock deck weights.

**Follow-up scoring depth** controls how the simulator estimates the gain after a
scheduled attempt. At **0** (the default) a follow-up is assumed to be a deterministic
**Good**, which is fast. At **1** or **2** the estimate branches over the grade
distribution for that many follow-up levels: more accurate, but slower. Depth 2 branches
two levels and is materially slower on large runs. The option applies to adaptive scoring
only: the two optimized Forward strategies (**regular plus optimized spare capacity** and
**fully optimized**) and every Backward run. **No revision** and **regular FSRS** ignore it.

The **Study before revision starts** option in **Planner and new cards** applies to both
Forward and Backward. **Regular FSRS at scenario daily cap** (the default) replays normal
study from today to the revision start at the **Attempts per day** cap and regular
new-card rate, then plans the revision window from that projected state. **No study**
holds the collection at today's state until the revision window. Profile mode projects
the observation-to-start gap; synthetic Forward starts at the revision window, so the
option has no Forward effect for that source. Backward catch-up always replays regular
FSRS on elapsed days and is not controlled by this option.

When a protection tier has no cards already in study, there is nothing to protect: the
run skips that tier's recall target, reserves no protection attempts for it, and reports
the tier as not protected instead of failing. A protected tier that does have cards needs
a recall target; leave the target empty only when the tier is empty.

Tier C follows the protection mode and its own inputs. **Protect A · weight B/C** and
**Protect A + B · maximize C** protect Tier C automatically when it has cards already in
study and a recall target, in both Forward and Backward. **Protect A + B · least work**
never protects Tier C and ignores its target. An empty Tier C, or one without a recall
target, is never protected.

### Relearning reassessment

The **Relearning reassessment (experimental)** section can defer a card that is in
relearning when another card would produce a better recall gain. Enter the number of
revision attempts before a card becomes eligible; 0 turns reassessment off for that tier.
It applies to fully optimized plans, and a deferred card keeps its FSRS state and due date.

- **Vital** and **High-Yield** reassessment work in every protection mode.
- **Testable** reassessment works in **Protect A** and **Protect A + B · maximize C**.
  In Protect A it competes with High-Yield by importance weight; in maximize C it competes
  only against other Testable cards. It is ignored in **Protect A + B · least work**.
- The Testable recall target is separate from reassessment. In **Protect A** and
  **Protect A + B · maximize C** it protects Tier C when the tier has cards already in
  study; in **Protect A + B · least work** it is ignored.

The result shows the starting snapshot, a projection with no revision study, strategy
comparison, tier cohorts, expected recall for cards already in study, the final outlook,
and **Card Comparison**. It also states the before-revision assumption that produced the
starting state. Card Comparison samples cards per tier and draws each sampled card's
modeled recall over time, with markers for the attempts the simulator scheduled.

## Backward Planning

Backward Planning searches for a plan that meets your recall targets. Pick one goal:

- **Lowest daily cap** — the smallest workload that still meets the goals.
- **Latest revision start** — the shortest revision window that still meets the goals.
- **Catch-up workload** — replay regular FSRS on elapsed days except the dates you missed,
  then measure the remaining workload.
- **Maximum new-card intake** — the most new cards that fit the workload.
- **Start-date and workload tradeoff** — fix either the start date or the daily cap and
  search the other.

Each goal can search automatically, compare the candidates you enter, or scan a range.
A passing candidate must meet the protected tiers' targets. Tier C is included in
**Protect A** and **Protect A + B · maximize C** when it has cards already in study and a
recall target; **Protect A + B · least work** ignores it. A date entered in **Date caps**
keeps its own attempt cap during a search; the candidate daily cap applies to the other
days.

The **Maximum new-card intake** goal compares plans that start new cards; the search does
not force new starts on its own, so the run honours the new-card intake setting you chose.

Backward uses the same **Study before revision starts** choice as Forward for workload,
intake, start, and frontier searches. **Catch-up workload** is the exception: it always
replays regular FSRS on elapsed days, and the option is disabled for that goal.

In **My profile** mode the library cannot rewind cards, so backward planning only tests
revision starts from today onward, and **catch-up** means planned future misses: the
re-plan date and every missed date must be today or later. The pane explains this; the
backend enforces it. Synthetic mode keeps FSRS2000's full 1–365-day range.

## Saved defaults

**Save as default** stores the current form for the active data source in the library, so
the same values seed the pane the next time it opens. **My profile** and **Simulator
defaults** each keep their own saved scenario, and the save covers both planning tabs when
the backward settings are complete.

**Reset** returns to the saved default for the active source. **Clear saved default**
removes it, and Reset (or the next open) falls back to the shipped FSRS2000 assumptions or
the values derived from your profile. Profile mode keeps collection-derived values live:
tier counts, tier statistics, the collection size, and the study-day boundary always come
from the current profile even when a saved default exists. If a saved default can no
longer be applied, the pane says so and uses the derived values; Clear stays available.
Saved defaults travel with a full-collection archive. They are stored in the library, not
in the browser; the browser draft is only a fallback.

## Import, export, and provenance

**Export settings** and **Import settings** move a scenario as JSON. **Export results**
and **Import results** move a completed forecast or search, so a run can be kept outside
the pane. A run records its effective inputs, snapshot fingerprint, engine version, grade
model, seed, and whether the collection was the profile or synthetic, under **Inputs used
for this run**.

## What a run never does

The Simulator is read-only. A run never writes a card, due date, review log, preset, or
session. Saving a default stores only form values; it never changes scheduling data. Long runs execute in a separate worker process; a finished job is kept briefly
in memory, and results you want to keep should be exported.

## Limits

- Revision windows are 1–365 days; collections are 1–200,000 cards.
- Very large collections, many rollouts, and policy search take minutes. Progress is shown
  while the worker runs.
- Profile runs use the whole library. A deck-subtree picker and a settings UI for editing
  the shipped defaults are later slices.

## Progress and cancel

While a run is active the pane shows a segmented bar with one segment per forward strategy,
then a detailed bar for the current stage. Segments are sized by planned work when every
strategy's workload is known before the run; otherwise they share the width equally. The
overall bar counts strategies, not work units, so it stays honest even when strategies take
very different amounts of time. The detailed bar shows the stage label, its unit (work units,
cards, policies, or candidates), throughput, and a rough remaining time. If no progress
arrives for 15 seconds the pane says it is still working.

**Cancel simulation** stops the worker process and marks the run cancelled; a cancelled run
is not a result and is not restored as one. Backward searches run as a single stage, so only
the detailed bar appears. A finished run is replaced by a summary with the strategy count and
elapsed time.

## Current status

The Revision Scheduler window is a placeholder. It does not read your library or save a
plan. The Simulator's earlier pre-reset behaviour is historical and documented in ADR 0215
and ADR 0225.
