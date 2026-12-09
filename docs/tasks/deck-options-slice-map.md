---
title: "Deck Options Pending Slice Map"
summary: "Ordered slice map for every behavior on the deck Options page that is still disabled, placeholder, or only partially implemented."
status: "Active"
date: "2026-12-07"
---

# Deck Options Pending Slice Map

## Purpose

The deck **Options** panel exposes more controls than the runtime currently honors.
This map lists every pending behavior on that page as an independently shippable
slice, with dependencies, schema impact, acceptance criteria, and open decisions.
Use it for accounting: update a slice's status here when work starts or lands, and add
the usual slice record and delivered-log row on completion.

Status legend: **Ready** (specified, can start), **Needs decision** (product or ADR
choice first), **Blocked** (depends on missing lower-level capability), **Optional**
(no functional gap; polish or removal).

Next available migration is `0072`, taking `library_meta.schema_version` from 68 to 69.
Each schema-bearing slice below consumes the next migration number in the order it lands.

## Summary

| Slice | Item | Status | Depends on | Schema |
|---|---|---|---|---|
| DO-1 | Auto sibling burying — storage and API | Delivered 2026-12-08 | — | 0068 → 65 |
| DO-2 | Auto sibling burying — queue behavior and UI | Delivered 2026-12-08 | DO-1 | None |
| DO-3 | New cards ignore review limit | Delivered 2026-12-08 | Product spec | 0069 → 66 |
| DO-4 | Limits start from top | Delivered 2026-12-08 | Anki manual | 0070 → 67 |
| DO-5 | Preset reschedule on change | Delivered 2026-12-08 | ADR 0243 | 0071 → 68 |
| DO-6 | Audio playback foundation | Blocked | Card audio rendering | Likely |
| DO-7 | Audio preset toggles | Blocked | DO-6 | Yes |
| DO-8 | Easy Days | Blocked | `fsrs_core` weekday load | Yes |
| DO-9 | Auto Advance reminder polish | Delivered 2026-12-08 | — | None |
| DO-10 | Deck options accuracy cleanup | Delivered 2026-12-07 | — | None |

Remaining: **DO-6/DO-7** (blocked on audio playback) and **DO-8** (blocked upstream on
`fsrs_core` weekday load). DO-1 through DO-5, DO-9, and DO-10 are delivered.

## DO-1 — Auto sibling burying: storage and API

**Status: Delivered 2026-12-08.** Record:
[2026-12-08-burying-storage](slices/2026-12-08-burying-storage.md).

**Goal.** Add the three preset switches and the burial metadata that DO-2 needs.

- Add preset option booleans, default `false`: `bury_new_siblings`,
  `bury_review_siblings`, `bury_interday_learning_siblings`.
- Extend `card_burials` with `reason` (`manual`/`auto`) and a nullable
  `source_log_id` pointing at the review that created an automatic burial. Deleting
  that review cascades away its automatic burials; manual burials have no source. An
  automatic burial never replaces a manual one. (A per-review group id was unnecessary:
  the review log id is the group.)
- Migration `0068`; update `PresetOptions`, defaults, row mapping, schemas,
  `update_preset_options`, and `preset_options` table checks.
- Keep the checkboxes disabled in the panel until DO-2 lands.
- Tests: defaults and round-trip, migration up/down, API validation, no queue change.

**Acceptance.** The three flags are stored, versioned, exported/imported, and readable
by the queue code; existing burials remain valid.

**Out of scope.** Any change to review submission or queue composition.

## DO-2 — Auto sibling burying: queue behavior and UI

**Status: Delivered 2026-12-08.** Record:
[2026-12-08-sibling-burying-behavior](slices/2026-12-08-sibling-burying-behavior.md).

**Goal.** Honor the three switches while reviewing.

- **Trigger:** the first grade of a card in the study day, in both the session and stream
  paths, including Cram's authoritative first grade. Later grades that day do not bury
  again.
- On that grade, bury the same note's other active cards of the matching class until the
  next study day:
  - **New siblings** — other `NEW` cards of the same note when a new card is graded.
  - **Review siblings** — other `REVIEW` cards of the same note when a review card is
    graded.
  - **Interday learning siblings** — other `LEARNING`/`RELEARNING` cards of the same note
    whose last review was on an earlier study day, when such a card is graded.
- Never bury the graded card. A note is the sibling unit; cards in other notes are
  untouched even when they share a deck.
- Burials share the existing `card_burials` path with `reason = auto` and
  `source_log_id`, so the normal, weighted, ahead, and session queues already exclude
  them. Skip planned session items that become buried.
- Undo of the review restores the pre-review card and removes only the auto-burials
  created by that review. Manual burials stay and are never replaced.
- The three checkboxes are enabled with scope help; a burial expires at the next study
  day.
- Tests: each switch on/off, first-grade-only guard, interday vs same-day learning,
  Cram trigger and repeat practice, provenance, next-day expiry, interaction with manual
  bury, and undo reversal.

**Acceptance.** With all three off the queue is unchanged. With a switch on, answering
one card hides its same-class siblings for the rest of the study day.

**Decision.** First grade of the study day only, matching the day-scoped burial model;
Cram's first authoritative grade triggers it too.

## DO-3 — New cards ignore review limit

**Status: Delivered 2026-12-08 (option 2).** Record:
[2026-12-08-new-cards-review-limit](slices/2026-12-08-new-cards-review-limit.md).

**Goal.** Add Anki's switch, default **on**, which keeps today's behavior: the new and
review allowances are independent.

- Preset boolean `new_cards_ignore_review_limit`, default `true` (migration `0069`,
  schema 65 → 66).
- When **off**, a deck's new allowance is capped by its remaining review allowance for
  the study day: `new_remaining = min(new_remaining, review_remaining)` per deck, after
  the normal today-only → deck → preset resolution and today's used counts.
- The cap is applied when a session or read-only queue is planned, matching Anki's
  queue-time behavior. Grading still claims only the new slot, so a session planned
  under the old allowance is never rejected mid-way.
- Enable the checkbox in **New Cards** with help that explains the coupling.
- Tests: flag round-trip, on/off, remaining-review cap, today-only limit, started
  session, grading a planned new card, and migration up/down.

**Acceptance.** With the switch on the queue is unchanged. With it off, a deck with no
review slots left offers no new cards, and a preset stores the choice.

## DO-4 — Limits start from top

**Status: Delivered 2026-12-08 (Anki-faithful).** Record:
[2026-12-08-limits-start-from-top](slices/2026-12-08-limits-start-from-top.md).

**Rule.** Applies only to a single-deck study scope (one deck, no tag/group/cards/query/
RSD); multi-deck, filtered, and weighted scopes keep per-deck limits.

- A selected deck's resolved limits always cap the total gathered from its subdecks, and
  each subdeck's own limit still caps its share (Anki's parent rule, option-independent).
- With the preset's `limits_start_from_top` on, every ancestor's resolved limits also cap
  the total, so the effective total is the minimum along the chain.
- A pool's usage is today's new/review slots over its whole subtree; a candidate must
  pass its immediate-deck budget and every pool.
- A session snapshots the resolved policy in `settings_json` (settings schema 4); claims
  reuse it, so grading never applies a setting the plan did not use. Old sessions without
  the key add no pools.
- Ad hoc grading derives a policy from the card's deck: option-on ancestor caps apply;
  parent totals are queue-gated because the selected top deck is unknown.

**Acceptance.** Parent studies cap at the selected deck's limit; subdecks ignore
ancestors when off and obey all ancestors when on; tests cover today-only and deck
overrides, multi-deck scopes, and claim rejection.

## DO-5 — Preset reschedule on change

**Status: Delivered 2026-12-08 (Anki-faithful, no synthetic logs).** Record:
[2026-12-08-preset-reschedule](slices/2026-12-08-preset-reschedule.md), ADR 0243.

**Rule.** A preset switch, off by default, offers a retroactive replay after a desired
retention change or an optimize. Scope is every live `REVIEW` card whose own preset is
this preset; new and learning cards are not replayed, and suspended or buried review
cards are skipped.

- Preset boolean `reschedule_on_change`, default `false` (migration `0071`, schema
  67 → 68).
- The run pages eligible cards at 100 per batch and calls the existing
  `reschedule_from_history` (current-episode replay through `fsrs_core`, compare-and-set
  save). It writes no review log, `card_schedule_changes` row, or session row.
- The start call carries the observed preset version; between batches the run rechecks
  the version and switch. A changed preset or a disabled switch stops the run with
  completed cards kept. Cancel is cooperative between batches.
- One run per user; the panel polls an in-process progress registry with a
  client-generated id. Optimize All shows one confirmation and runs one job per optimized
  preset, sequentially.
- The panel enables **Reschedule cards on change**, prompts only after a retention change
  or an optimize, previews the eligible and skipped counts, and shows progress, cancel,
  and the per-preset outcome.

**Acceptance.** A confirmed change recomputes exactly the review cards under the preset
with the same state a `fsrs_core` replay produces; no review entries exist afterwards;
a mid-run preset edit stops the run; cancel keeps completed cards.

## DO-6 — Audio playback foundation

**Status: Blocked.** The preset audio switches describe card audio, but the card surface
has no audio playback path today. First define and deliver audio field rendering
(`[sound:…]` or a typed media field), manual play controls, and the no-autoplay policy.
This is a product/architecture slice of its own; it must not be smuggled into DO-7.

## DO-7 — Audio preset toggles

**Status: Blocked on DO-6.**

- Add `dont_play_audio_automatically` and `skip_question_on_replay` to preset options.
- Enable the two checkboxes and wire them into the card player’s play/replay behavior.
- Tests: default no-autoplay, manual play, replaying the answer does not replay question
  audio, and both switches off preserving today’s behavior.

## DO-8 — Easy Days

**Status: Blocked upstream.** Weekday load reduction belongs to `fsrs_core`; the sibling
is read-only. When it exposes weekday-load support, add the preset weekday settings, the
UI, the scheduler input, and tests. Until then the section stays a documented placeholder.

## DO-9 — Auto Advance reminder polish

**Status: Delivered 2026-12-08 (reminder pauses by design).** Record:
[2026-12-08-auto-advance-reminder](slices/2026-12-08-auto-advance-reminder.md).

**Rule.** Show Reminder displays a reminder and waits; it never reveals the answer or
rates the card, and a multiple-choice recognition card never reveals itself on a timer.
The question and answer decisions live in `panels/review/autoAdvance.ts`, the Options
note states the contract instead of calling it a limitation, and unit tests lock the
behavior. No schema or API change; no behavior change.

## DO-10 — Deck options accuracy cleanup

**Status: Delivered 2026-12-07.** Record:
[2026-12-07-deck-options-accuracy](slices/2026-12-07-deck-options-accuracy.md).

Small, independent fixes that make the page honest:

- Give optimizer state `waiting` its own label instead of “Optimized recently”.
- Guard `savePreset` so preset-option edits cannot be silently skipped when the options
  payload failed to load; show an error instead.
- Clarify branch importance help: the selected deck’s own value is ignored; cards directly
  in it use neutral 5.0; it composes only in a single-deck, no-other-selector scope and
  not for weighted sets.
- Clarify that maximum answer seconds is enforced by the Review panel client.
- Keep the Display Order help text aligned with the single-deck scope rule.
- Tests: panel text/behavior where practical; no API change.

## Appendix — related but not on the Options page

- **Session-level Display Order override.** ADR 0026 allows a later wave where a session
  start overrides the preset values; the panel currently presents them as single-deck
  defaults.
- **Group retention override.** Stored but not read by scheduling; decide whether to wire
  or remove it.
- **Preset reassignment flow.** Removing an in-use preset stays blocked; a guided
  reassign-then-remove flow is future work.

## Accounting rules

1. Change a slice's status here when it starts and when it lands.
2. On delivery, add a `docs/tasks/slices/<date>-<slug>.md` record and a delivered-log row.
3. Add the current-work entry to the roadmap.
4. Update the owning architecture/help document; run
   `uv run pytest tests/architecture/test_documentation.py -q` after documentation changes.
5. Each schema-bearing slice takes the next migration number and bumps
   `EXPECTED_SCHEMA_VERSION`.
