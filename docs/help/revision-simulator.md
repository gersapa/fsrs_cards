---
title: "Revision simulator"
summary: "The Revision simulator runs a synthetic exam-revision plan and shows simulated exam-day recall, card traces, and backward-search candidates. It is read-only and never touches your library."
status: "Active"
date: "2026-11-29"
---

# Revision simulator

The Revision simulator replaces the former Exam planner. It runs the
`fsrs-exam-optimizer` revision engine over a **synthetic** collection: you describe three
priority tiers, an FSRS preset, and an exam window, and the engine forecasts exam-day recall
for four revision strategies. It never reads your cards, writes a review, changes a due date,
or saves a plan.

> **Simulated, not measured.** Forecasts assume the synthetic cards behave like the tier
> parameters say. Synthetic inputs are not a claim that one policy is better than another
> for your real collection.

## Running a simulation

1. Open **Revision simulator** from the activity bar, or run **Open Revision Simulator
   panel** in the command palette.
2. Adjust the **collection**: Tier A is always protected, Tier B for every mode except
   A-only, and Tier C only when it has a recall target. Studied and unseen counts are independent within the collection total.
3. Adjust the **FSRS preset**. It starts from the profile's default preset (or the library's
   generic FSRS-6 preset when the profile has none). The 21 FSRS-6 parameters are editable.
4. Choose the **exam window**, the day-start hour, the daily attempt cap, and any off days.
5. On **Forward planning**, pick the protection mode, absence pattern, strategies, seed,
   rollouts, and card samples. On **Backward planning**, pick a goal and the candidate grids.
6. Click **Run simulation**. The run happens in a child process; the panel polls its
   progress. The worker setting is 1, 4, or 8 in the server app and 1 in the desktop app,
   and is stored per profile.

## Reading the result

- **Provenance** records the run id, engine and model versions, seed, and fingerprints.
- **Strategy comparison** shows attempts, joint success, and expected recalls per tier for
  each strategy. The chosen protection policy and the number of candidates evaluated follow
  the table.
- **Exam-day recall** compares the starting projection with the no-study projection.
- **Card comparison** samples per-card recall timelines under the compared strategies.
- **Backward candidates** lists each point of the selected search grid with usability,
  workload, and pass status.

## Import and export

**Export settings** saves the form; **Import settings** restores it. **Export result** saves
the last payload; **Import result** renders that file offline, without the server. Both files
are profile-local JSON and are never uploaded.

## Limits

- Revision windows span 1 to 365 days. The synthetic collection is capped at 200,000 cards.
- Latest tested start and start/workload searches accept candidates 1 to 365 days
  before the exam regardless of the configured revision window. Earlier candidates
  move the common synthetic snapshot earlier. Off days still apply.
- Jobs live in memory. They disappear when the backend restarts; export a result you want to
  keep.
- There is no cancel button; stopping the backend or starting a new run ends the old child
  process.
