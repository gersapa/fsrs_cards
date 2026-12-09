---
title: "Preset reschedule on change"
summary: "A per-preset switch offers a cancellable bulk replay of every active review card after a desired-retention or parameter change, writing no review logs, audit rows, or session rows."
status: "Delivered"
date: "2026-12-08"
adrs: "0243"
schema: "68"
---

# Preset reschedule on change

## Objective

DO-5 of the [deck options slice map](../deck-options-slice-map.md): implement Anki's
**Reschedule cards on change**. Changing desired retention or optimizing a preset no
longer affects future reviews only; with the switch on, the app offers to replay every
active review card under the preset and update its due date.

## Decisions

- **Opt-in and prompted.** The switch is off by default. It triggers only after a
  successful save that actually changed desired retention, or after an optimize. Optimize
  All shows one confirmation and then runs one job per optimized preset, sequentially.
- **Scope by the card's preset.** Eligible cards are `REVIEW` rows whose `preset_id` is
  the preset and whose card definition, note, and deck are live. Moving a deck's preset
  does not rewrite existing cards. New and learning cards are not replayed.
- **Suspended and buried are skipped.** They stay in the preview breakdown and count as
  skipped in the run rather than being replayed.
- **Replay, never fabricate logs.** Each page calls the existing
  `reschedule_from_history`: current-episode replay through `fsrs_core` with
  compare-and-set save. No review log, `card_schedule_changes` row, or session row is
  written. This differs from Anki, which adds a review entry per card.
- **Version guard and cooperative cancel.** The start carries the observed preset version.
  Between batches the run rechecks version and switch; a changed preset or disabled switch
  stops with `preset_changed` / `disabled` and keeps completed cards. Cancel stops between
  batches and keeps completed cards. A per-card failure counts and continues.
- **One run per user.** A second start returns conflict with the active run id. Progress
  lives in an in-process registry keyed by user, preset, and a client-generated id, and
  expires shortly after the run; it does not survive a restart.
- **Sessions are not rewritten.** A planned item reconciles the next time session state
  is read or the session resumes, like any other due-date change.
- **No audit or undo.** The run is not individually reversible; per-card Reschedule and
  Reset remain the deliberate correction paths.

## Changes

- `PresetOptions.reschedule_on_change` (default false) with storage column, read/write
  mapping, schemas, and API mapping; migration `0071_preset_reschedule_on_change`,
  schema 67 → 68.
- `PresetRescheduleCounts` / `PresetRescheduleScope` in content models, with
  `review_scope` (the run's page total, including suspended and buried review cards).
- `CardDefinitionRepository.list_review_card_ids_for_preset` (keyset page over cards →
  definitions → notes → decks) and `count_preset_reschedule_scope` (disjoint state
  breakdown plus suspended, buried, inactive, and review scope).
- `ContentService.preset_reschedule_scope`, `preset_reschedule_page`, and
  `preset_reschedule_guard`.
- `modules/reviews/reschedule_progress.py`: thread-safe, user-scoped in-memory registry
  (`begin`, `snapshot`, `request_cancel`, `record`, `finish`) with one active run per user,
  duplicate-id rejection, and expiry.
- `ReviewSubmissionService`: `reschedule_from_history(..., require_preset_id=...)`,
  `preset_reschedule_preview`, `preset_reschedule_progress`,
  `cancel_preset_reschedule`, and `preset_reschedule` with batched replay, guard, cancel,
  and outcome aggregation.
- Endpoints: `GET /v1/presets/{id}/reschedule/preview`,
  `POST /v1/presets/{id}/reschedule`,
  `GET /v1/presets/{id}/reschedule/progress/{progress_id}`, and
  `POST /v1/presets/{id}/reschedule/progress/{progress_id}/cancel`, with an error mapping
  for disabled, conflict, busy, and unknown progress.
- Workbench: enables **Reschedule cards on change**, tracks the option in the preset save,
  detects a real retention change, prompts after save/optimize/optimize-all, and adds
  `PresetRescheduleDialog` with confirmation, live progress, cancel, stopped/failed, and
  per-preset outcome states. The dialog emits `cards.changed` when finished.
- OpenAPI snapshot and generated client regenerated with four new client methods.

## Verification

- Registry unit tests cover begin/snapshot/finish, duplicate ids, one run per user,
  cross-user independence, cancel, preset mismatch, invalid ids, expiry, and records after
  finish.
- `test_preset_reschedule` covers multi-card scope with a suspended and a new card,
  skipped counts, no logs and no audit rows, due movement, a stable second run,
  switch/version rejection, a busy second run, a mid-run preset change, and a
  between-batch cancel.
- API tests cover preview counts, the disabled and stale-version conflicts, an empty-scope
  completion with a done snapshot, unknown progress, and validation.
- Migration 0071 covers the column, default, schema 68, and downgrade; schema assertions
  across migrations, maintenance, desktop, transfer, and backup were bumped to 68.
- `ruff check` and `mypy src` pass; workbench typecheck passes with the regenerated
  contract.
