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

Next available migration is `0068`, taking `library_meta.schema_version` from 64 to 65.
Each schema-bearing slice below consumes the next migration number in the order it lands.

## Summary

| Slice | Item | Status | Depends on | Schema |
|---|---|---|---|---|
| DO-1 | Auto sibling burying — storage and API | Ready | — | 0068 → 65 |
| DO-2 | Auto sibling burying — queue behavior and UI | Ready | DO-1 | Maybe none |
| DO-3 | New cards ignore review limit | Needs decision | Product spec | Unknown |
| DO-4 | Limits start from top | Needs decision | Product spec | Unknown |
| DO-5 | Preset reschedule on change | Needs decision | New ADR | None |
| DO-6 | Audio playback foundation | Blocked | Card audio rendering | Likely |
| DO-7 | Audio preset toggles | Blocked | DO-6 | Yes |
| DO-8 | Easy Days | Blocked | `fsrs_core` weekday load | Yes |
| DO-9 | Auto Advance reminder polish | Optional | Product spec | None |
| DO-10 | Deck options accuracy cleanup | Delivered 2026-12-07 | — | None |

Suggested order: **DO-1 → DO-2 → DO-3/DO-4 decisions → DO-5 ADR → DO-9 → DO-6/DO-7 →
DO-8**. (DO-10 is delivered.)

## DO-1 — Auto sibling burying: storage and API

**Goal.** Add the three preset switches and the burial metadata that DO-2 needs.

- Add preset option booleans, default `false`: `bury_new_siblings`,
  `bury_review_siblings`, `bury_interday_learning_siblings`.
- Extend `card_burials` with a source/reason discriminator (for example a nullable
  `reason` `"manual" | "auto"`) so an undone review can remove only the burials it
  created. Confirm whether a per-review group id is needed instead.
- Migration `0068`; update `PresetOptions`, defaults, row mapping, schemas,
  `update_preset_options`, and `preset_options` table checks.
- Keep the checkboxes disabled in the panel until DO-2 lands.
- Tests: defaults and round-trip, migration up/down, API validation, no queue change.

**Acceptance.** The three flags are stored, versioned, exported/imported, and readable
by the queue code; existing burials remain valid.

**Out of scope.** Any change to review submission or queue composition.

## DO-2 — Auto sibling burying: queue behavior and UI

**Goal.** Honor the three switches while reviewing.

- On the authoritative grade of a card, bury the same note's other active cards of the
  matching class until the next study day:
  - **New siblings** — other `NEW` cards of the same note when a new card is first
    graded.
  - **Review siblings** — other `REVIEW` cards of the same note when a review card is
    graded.
  - **Interday learning siblings** — other interday learning cards of the same note when
    one is graded.
- Never bury the graded card. A note is the sibling unit; cards in other notes are
  untouched even when they share a deck.
- Burials share the existing `card_burials` path, so the normal, weighted, ahead, and
  session queues already exclude them. Skip planned session items that become buried.
- Undo of the review restores the pre-review card and removes only the auto-burials
  created by that review. Manual burials stay.
- Enable the three checkboxes and add the help text; note that a burial expires at the
  next study day.
- Tests: each switch on/off, same-note boundary, deck-spanning note, next-day expiry,
  interaction with manual bury, session skip, undo reversal, multi-deck/filtered scopes.

**Acceptance.** With all three off the queue is unchanged. With a switch on, answering
one card hides its same-class siblings for the rest of the study day.

**Open decision.** Whether "first grade of the day" or "every grade" triggers the
burial. Recommend first grade only, matching the day-scoped burial model.

## DO-3 — New cards ignore review limit

**Status: Needs decision.** Today the new and review allowances are independent, so new
cards already behave as if this option is on. Anki's checkbox only has an observable
"off" behavior (withhold new cards once the review limit is exhausted), which this app
does not model.

Decide one of:

1. **Current behavior is the intended "on".** Remove the disabled checkbox and document
   that limits are independent. No schema.
2. **Add the switch.** Add `new_cards_ignore_review_limit` (default `true`) and, when
   off, gate new-card introduction on the deck's remaining review allowance. This couples
   two budgets and needs queue plus claim tests.

**Acceptance (option 2).** The flag round-trips; queue and daily-claim behavior agree;
today-only and deck overrides are honored; the help text explains the coupling.

## DO-4 — Limits start from top

**Status: Needs decision.** Limits here apply to each card's immediate deck, and there is
no cross-deck daily pool for a "top of the deck list" rule to govern. Define whether the
option means deck-tree gathering order, study-scope order, or Anki's cross-deck limit
application.

Decide one of:

1. **Not applicable.** Remove the planned checkbox and record why in the help text.
2. **Define a concrete rule.** Write the rule, add storage, and apply it when a limit
   caps candidates. This needs a product spec before any code.

**Acceptance.** Either the control is gone with an explanation, or the specified rule is
covered by queue tests.

## DO-5 — Preset reschedule on change

**Status: Needs decision / new ADR.** The panel disables this today: changing FSRS
parameters or desired retention affects future reviews only.

- Write an ADR for a bulk, preset-scoped reschedule. It must use a supported `fsrs_core`
  path; never call `Scheduler.reschedule_card` and never reimplement FSRS math.
- Define scope (every deck using the preset, or only future cards), what happens to
  running/paused sessions, whether review logs are replayed, and how a partial failure
  rolls back.
- Add a preset flag, a bulk endpoint with progress/cancel, an explicit confirmation, and
  the UI switch.
- Tests: parameter change vs retention change, sample replay parity with the engine,
  session reconciliation, concurrent edit, performance ceiling.

**Acceptance.** A confirmed change recomputes the documented cards once, with the same
cards/state a fresh `fsrs_core` replay would produce, and no hand-written schedule math.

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

**Status: Optional.** The current "Show Reminder" path shows a reminder and pauses; it
does not rate the card, and multiple-choice questions never auto-reveal. Decide whether
that is the intended contract.

- If intended: replace the panel’s “pauses instead of rating” caveat with a precise
  explanation and add a test.
- If not: make the reminder non-blocking and define the multiple-choice timing.
- No schema either way.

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
