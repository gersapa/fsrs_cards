---
title: "0243 — Preset reschedule on change replays review cards without new logs"
summary: "A per-preset switch replays every active review card's history after a desired-retention or parameter change, in a cancellable batch that writes no review logs, audit rows, or session rows."
status: "Accepted"
date: "2026-12-08"
---

# 0243 — Preset reschedule on change replays review cards without new logs

- **Status:** Accepted
- **Date:** 2026-12-08
- **Related:** ADR 0013 (desired-retention scopes and rescheduling), ADR 0093
  (unified Reschedule action), ADR 0005 (FSRS-6 as the scheduler)

## Context

Changing a preset's desired retention or optimizing its FSRS parameters has so far
applied to future reviews only. Existing review cards kept the due dates computed under
the old settings. Anki's **Reschedule cards on change** option closes that gap: when it
is on, enabling FSRS, changing desired retention, or changing parameters rewrites the due
dates of every review card in the preset.

The repository already owns the correct scheduling path: `reschedule_from_history`
replays each card's current episode through `fsrs_core`'s `ReviewService.reschedule`,
saves the replayed state with compare-and-set, and never appends a review log or a
`card_schedule_changes` row. What was missing was a preset-scoped, cancellable bulk run
around it. ADR 0013's statement that there is no batch scheduling API is the clause this
decision amends; ADR 0093's manual per-card Reschedule and the rule that card state is
written only through `ReviewService` stay intact.

Unlike Anki, this application must not fabricate review entries: review logs are
append-only evidence of real grades. The reschedule therefore changes schedule state
only.

## Decision

- **A per-preset switch, default off.** `PresetOptions.reschedule_on_change` is stored
  in `preset_options` (schema 68). It is shown in the FSRS section of deck options as
  **Reschedule cards on change**. Saving the switch alone never touches due dates.
- **Trigger after a successful change.** When the switch is on, the panel offers the run
  after a preset save that actually changed desired retention, and after **Optimize
  Current** when a preset was optimized. **Optimize All** shows one confirmation for the
  presets it optimized and then runs one job per preset, sequentially.
- **Scope by the card's preset, not the deck's.** A run visits cards whose
  `cards.preset_id` is the preset, that are in `REVIEW`, and whose card definition, note,
  and deck are not deleted. New and learning cards are not replayed; suspended and buried
  review cards are visited but skipped and reported.
- **Replay through the existing path.** Each batch of up to 100 cards calls
  `reschedule_from_history`, which replays the current episode and saves state, step,
  stability, difficulty, due, `last_review`, reps, and lapses with compare-and-set. It
  never imports native FSRS internals, never calls `Scheduler.reschedule_card`, and never
  writes a review log, `card_schedule_changes`, or session rows.
- **Version guard and cancel.** The start call carries the observed `preset.version`.
  Before each batch the run re-reads the version and switch; a changed preset or a
  disabled switch stops the run (`stopped`, reason `preset_changed` or `disabled`) and
  keeps completed cards. Cancel is cooperative between batches, keeps completed cards,
  and reports counts. One run per user at a time is enforced; a second start returns
  conflict with the active run id.
- **Progress is process-local.** The panel generates a `progress_id`, the start request
  runs in the request thread, and the panel polls an in-memory registry while it runs.
  Progress is not persisted and does not survive a backend restart; a closed panel does
  not cancel the run, and the one-run lock blocks a retry until it finishes.
- **Sessions reconcile on read.** A run does not rewrite an active session. Planned items
  whose cards are no longer due reconcile the next time session state is read or the
  session is resumed, exactly like any other due-date change.

## Consequences

- Preset settings now have an opt-in retroactive effect, matching Anki's behavior while
  keeping this application's no-synthetic-logs invariant.
- Cost scales with the number of review cards: one unit of work and a full-history replay
  per card. The batch size and progress endpoint bound the user-visible latency, not the
  total work.
- A reschedule is not individually undoable. The per-card Reschedule and reset actions
  remain available for deliberate corrections.
- Progress ids and reports are ephemeral; automation must call the start endpoint and
  read the final report rather than expecting a durable job record.
