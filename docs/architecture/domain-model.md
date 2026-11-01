# Domain Model

- **Status:** Slices 1–12 implemented: scheduling, content, session, session-item,
  presentation, planning, auth/identity, and backup metadata tables exist. Group/session
  retention precedence and plan-aware session shaping remain pending (see §7 of the
  initialization report).
- **Date:** 2026-11-01

## Entity ownership

| Area | Tables | Owner |
|---|---|---|
| Library | `library_meta` | app |
| Identity | `users` | app (local profile and hosted email/password accounts) |
| Content | `note_types`, `note_type_fields`, `card_templates`, `notes`, `note_options`, `card_definitions`, `decks`, `tags`, `note_tags` | content module |
| Priority and retention | `card_priorities`, `priority_labels`, `groups`, `group_members`, `weight_profiles`, `weight_profile_decks` | content/priority module |
| Scheduling | `presets`, `cards`, `review_logs`, `user_settings`, `user_day_counters` (optional; log counting is the primary claim path) | fsrs-core contract; app persists |
| Sessions | `review_sessions`, `review_session_items` | reviews/session module |
| Presentation | `card_presentations`, `card_presentation_options` | content/reviews |
| Planning | `revision_plans`, `revision_plan_versions`, `revision_plan_days`, `revision_planned_reviews`, `revision_capacity_observations`, `revision_plan_adjustments`, plus stale columns | planning module |

Every user-owned row carries `user_id`. The local profile is a real `users` row so the
future hosted webapp does not need a schema fork.

## Content

**NoteType** — stable ID, name (`basic`, `basic_reversed`, `cloze`, `multiple_choice`), a
field schema, and one or more card templates. Built-ins are code-defined in v1; the
tables store them so custom types can be added later without a migration.

**NoteTypeField** — ordinal, name, type (`text`, `options`), required flag.

**CardTemplate** — template ID, name, an ordinal, and a render specification. Basic has
`basic_forward`; Basic+Reversed has `basic_forward` and `basic_reverse`; Cloze creates one
card per cloze ordinal at authoring time; Multiple Choice has `mc_single`.

**Note** — `note_type_id`, `fields` JSON validated against the note type (carrying a
`schema_version`), `deck_id`, soft-delete timestamp, timestamps. Notes never store FSRS
state.

**NoteOption** — a multiple-choice option: `option_id`, `user_id`, `note_id`, immutable
authoring `position`, `text`, `is_correct`, soft-delete timestamp. Options are normalized
so presentations can reference stable IDs. Normal authoring is 2–5 options; the hard cap
is 8.

**CardDefinition** — the content-to-scheduling link: `note_id`, `template_id`,
`fsrs_card_id` (unique per user), soft-delete timestamp. The FSRS card owns all memory
state.

**Deck** — hierarchical content taxonomy. A deck selects a preset and may carry a
retention override. Decks are not scheduling buckets. `parent_id` links the hierarchy and
`name` stores one segment; `position` orders siblings. Decks are the only note containers;
the tree's Top level is grouping only and cannot hold cards. The app seeds a Default deck
and uses it for a new note when no specific deck is selected. The new-deck input resolves
`Parent::Child` paths into rows and creates missing ancestors. Do not store `::` in
`decks.name`. Moving or reordering a deck updates `parent_id`/`position` only; its segment
name and descendants are unchanged, the derived full path changes, and self/descendant
moves are rejected.

**Tag** — normalized (`lower(trim(name))`), unique per user; `note_tags` is the join. Tags
use `::` for hierarchy (e.g. `medicine::cardiology::arrhythmias`); the full path is stored
as one tag and there is no tag parent table.

## Priority and retention

**CardPriority** — `(user_id, card_id)` key, priority 1–5 (default 3), timestamps. Priority
orders cards in a session; it never changes FSRS state. Percentile is computed per active
scope and is not stored.

**PriorityLabel** — per-library/user labels for the five values. Labels are presentation
only; the numeric weight is authoritative.

## Card actions

**CardFlag** — `(user_id, card_id)` key with an integer 1–7. Flags are presentation and
search metadata; they never affect scheduling. Clearing a flag deletes the row.

**CardBurial** — `(user_id, card_id)` key with `buried_at` and `until_day` (ISO study day).
A buried card is excluded from normal, weighted, and ahead queues while the user's current
study day is earlier than `until_day`; the row expires by comparison and needs no sweep.
Burying a note buries every active card of that note.

**Card reset / set due date** — these write the FSRS card (NEW state or a new `due`) through
the card repository with its version as a compare-and-set guard. Review logs are never
rewritten. Set due date applies only to cards that have entered learning.

**Note suspension / mark** — note suspension applies `card_suspensions` to every active card
of the note; marking toggles the reserved `marked` tag.

**Note editor card options** — the note editor's Priority and Retention controls apply to
every active card generated by the note: priority through `card_priorities`, retention as
each card's `retention_override` (80–97% or inherit). There is no note-level retention row in
the precedence chain; `NoteOut.retention_mixed` reports when saved cards disagree.

**Deck retention override** — `decks.retention_override` (nullable). Resolution is card >
temporary session > persistent group > nearest subdeck > deck > preset. A card-level
value always wins.

**Group** — a dynamic saved filter or a snapshot selection. It carries a retention
override and scope membership; it has no priority in v1. Snapshot membership lives in
`group_members` and is immutable until refreshed. Dynamic membership is computed from the
versioned filter grammar.

**WeightProfile** — a named, reusable set of deck/subdeck allocation weights for weighted
review. Weights are integer tenths (0–1000), corresponding to the 0–100 one-decimal UI.

## Sessions

**ReviewSession** — `mode` (`normal`/`weighted`/`filtered`), `allow_ahead`, versioned
scope and settings JSON, seed, target count, coverage, `queue_as_of`, status
(`active`/`paused`/`ended`/`abandoned`), `ended_reason`, timestamps. One active session per
user.

**ReviewSessionItem** — one card in a session: `source_kind`
(`normal`/`weighted`/`ahead`/`filtered`), `status` (`planned`/`reviewed`/`skipped`),
nullable `log_id` (unique when present), `card_id`, `ordinal`, `original_due`, `study_day`.
This is the join point for daily-limit exclusion, resumability, and statistics breakdowns.

A filtered session ends the current session; already-reviewed items remain saved. Restore
after an app restart recomputes the remaining queue from the stored scope, seed, and
`queue_as_of`.

## Scheduling

**Preset** — 21 FSRS-6 weights, desired retention, learning/relearning steps, maximum
interval, fuzz, daily new/review limits, version. Owned by `fsrs-core` semantics.

**Card** — `fsrs_core.domain.Card`: state, step, stability, difficulty, due, last_review,
reps, lapses, retention override, version, preset. The only place memory state is stored.

**ReviewLog** — append-only, exactly the `fsrs_core.domain.ReviewLog` fields: rating,
review time, stored study day, timezone/day-start snapshot, elapsed days, retention
source, before/after state, intervals, duration, sequence.

**UserSettings** — IANA timezone, day-start hour, default preset, version.

**UserDayCounter** — atomic new/review slot claims keyed by the stored `study_day`.

## Presentation (multiple choice and future modes)

**CardPresentation** — one serving of a card: `presentation_id`, `user_id`, `card_id`,
optional `review_log_id` (pre-generated for idempotency), `created_at`, `served_at`,
`answered_at`, `selected_option_id`, `is_correct`.

**CardPresentationOption** — `presentation_id`, `option_id`, `display_position`; unique
`(presentation_id, option_id)` and `(presentation_id, display_position)`; check
`display_position BETWEEN 0 AND 7`.

The presentation model is review metadata, not scheduling state. It lets the server
guarantee the reshuffle rule against the previous completed presentation.

## Planning

**RevisionPlan** — plan identity, user, target instant/timezone, target retention, start
day, available days, status, and the full `PlanRequest` JSON (so replan can round-trip
every policy, blackout day, and session time). The API accepts
`blackout_before_target_days` as an input count, but the stored request always holds the
resolved concrete blackout dates, and the count must be fewer than the window. The
read-only `POST /v1/plans/window` preview resolves the start/day pair from the settings
calendar and never persists a plan. It also carries `stale_at`, `stale_reason`, and
`stale_resolution` (`replan`/`continue`).

**RevisionPlanVersion** — append-only version with reason, created time, capacity and
forecast JSON.

**RevisionPlanDay** — per-version study day and estimated minutes.

**RevisionPlannedReview** — card, day, reason, predicted recalls, stability before,
priority weight.

**RevisionCapacityObservation** — per user/day completed reviews, minutes, queue-had-work,
unusual/blackout flags, source, day type, seconds per review.

**RevisionPlanAdjustment** — card, old/new day, kind (added/removed/moved), reason.

## Relationships and lifecycles

```text
NoteType ─► Note ─► CardDefinition ─► FSRS Card ─► ReviewLog
                     ▲
                CardTemplate

Plan ─► PlanVersion ─► PlanDay ─► PlannedReview ──(card_id, study_day)──► ReviewLog
```

- Creating a note creates all cards its templates generate in one transaction.
- Editing note fields never touches FSRS state.
- A review writes exactly one card update and one log in one UnitOfWork.
- A plan version references cards by ID and day only; it never references a review log
  row or mutates scheduling state.

## Invariants

1. A card belongs to exactly one note and one template; `fsrs_card_id` is unique per
   user.
2. No module stores stability, difficulty, due, reps, lapses, or FSRS version outside
   `cards`.
3. Review logs are append-only; corrections are new rows.
4. Notes and cards are separate; deleting a card never deletes its note.
5. Deleting a note removes every card generated from it.
6. v1 deletion is soft deletion for notes/card definitions; the card leaves queues,
   reviews, and statistics. Physical purge is deferred.
7. Every user-owned query filters by `user_id`.
8. Flexible JSON carries a `schema_version` when it can evolve.
9. Presentation rows never influence FSRS state.
10. Plans never write cards or review logs.
11. Multiple-choice authoring order is immutable; only presentation order changes.
12. Absolute option cap is 8; normal authoring is 2–5.
13. Card priority never changes FSRS state, due dates, or retention.
14. Desired retention is the only retention field; no forgetting-index column exists.
15. Card-level desired retention always wins; the app resolves the full chain to one
    scalar before calling `ReviewService`.
16. One active review session per user. Session items carry item-level source kind and
    status; a pending item without a log is harmless.
17. Ahead/filtered logs are excluded from normal daily allowances at the claim level, but
    remain real logs for replay, statistics, and capacity.
18. Randomization changes order only; it never changes the selected set or plan coverage.
19. A plan is stale after a filtered review, or after an ahead review outside plan scope
    or on a different original due day; the user decides whether to replan.
20. Weighted-review weights are integer tenths; allocation never exceeds per-preset due
    allowances and redistributes only after deck/preset caps.
