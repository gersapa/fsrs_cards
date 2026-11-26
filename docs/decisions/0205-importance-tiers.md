---
title: "0205 — Importance tiers replacing card priority"
summary: "Card priority 1–5 becomes three global importance tiers a/b/c with note and deck defaults, a renamed branch importance, and format v3; ordering and allocation only, never FSRS state."
status: "Accepted"
date: "2026-11-24"
---

# 0205 — Importance tiers replacing card priority

- **Status:** Accepted
- **Date:** 2026-11-24
- **Supersedes/amends:** ADR 0012 (priority model and session ordering), ADR 0025
  (deck/subdeck priority weighting).
- **Amended by:** ADR 0206 (removes the deck/subtree default importance tier; resolution
  becomes card > note > c).
- **Related:** ADR 0015 (weighted review allocation), ADR 0018 (daily-limit accounting),
  ADR 0053 (note identity and content hashing), ADR 0174 (read-only optimizer adapter),
  ADR 0175 (advisory exam plan store).

## Context

The app-owned card priority is a 1–5 integer with global labels. It is ordering-only and
never touches FSRS state, but it is coarse, per-card only, and does not express a learner's
exam-preparation judgment well. A note's sibling cards cannot share a default, a deck cannot
carry a default, and the deck branch multiplier uses a separate 0–100 scale. The learner
wants stable, named importance tiers, note-level defaults with per-card overrides, and one
consistent numeric scale for the card value and the deck branch.

## Decision

### Tiers and labels

- Three tiers replace the five priority values: **a = Vital**, **b = High-Yield**,
  **c = Testable**. Default values are **9.0**, **5.0**, and **2.0**.
- Labels and values are **global per user**, editable, greater than 0 and less than 10, and
  stored as integer tenths (1–99). Values must stay ordered **a > b > c**; an invalid save
  is rejected.
- A new profile gets the three defaults lazily through `ContentService.ensure_defaults`.
  Existing priority labels are replaced by them; there is no label migration.

### Resolution and storage

- Resolution precedence is **explicit card tier > explicit note tier > the nearest
  deck/subdeck default tier > c**. The note tier is the default for all sibling cards; a
  card override wins and survives note-level changes.
- `notes.importance` is a nullable 1–3 tier. It is excluded from `notes.content_hash`, like
  deck, priority, and retention were.
- `card_importance` replaces `card_priorities` and stores only explicit card overrides;
  absence inherits. `decks.default_importance_tier` is nullable and inherited from the
  nearest ancestor.
- `decks.branch_importance_tenths` renames `decks.priority_weight` and moves it onto the
  1.0–9.9 scale (integer tenths **10–99**, default **50**, neutral). The old 0–100 value
  is clamped with `max(10, min(99, old_value))`: 0 and 1–9 become 10 (1.0), 50 stays 50,
  and 100 becomes 99.
- The API exchanges tier letters `"a" | "b" | "c"` and decimal values 1.0–9.9; storage
  uses the integer tier 1–3 and integer tenths.

### Ordering and branch composition

- In a **single-deck scope**, a card's effective ordering weight is
  `resolved card value × (branch_importance_tenths / 50.0)`. In a **multi-deck or filtered
  scope**, the effective weight is the resolved card value alone.
- Importance-first review order is `(effective_value, due, card_id)`; due-first is
  `(due, effective_value, card_id)`. New cards use `(effective_value, created_at,
  card_id)` or `(created_at, effective_value, card_id)`. Learning remains first.
- **Ordering and allocation only.** Importance never changes `due`, stability,
  difficulty, retention, intervals, daily limits, review logs, session allowance claims,
  or FSRS parameters, and never triggers a reschedule. Weighted review allocation
  (ADR 0015) remains a separate mechanism and does not read importance.
- The browser projection stores `importance_tier` and `importance_source`
  (`card`/`note`/`deck`/`default`), plus `importance_avg` and `importance_breakdown` for a
  note. It stores tiers, not values; the numeric value and label are joined from
  `importance_labels`, so editing a label reorders queues without reindexing the browser.

### Migration and reset

`0057_importance_tiers` (down revision `0056_basic_back_front_side`) raises the schema to
**55**:

1. Create `importance_labels` (PK `(user_id, tier)`, label up to 40 characters, value
   1–99 tenths, checks for tier/value/non-empty label) and seed the three defaults for
   existing users; drop `priority_labels`.
2. Add nullable `notes.importance` with a tier check using a direct dialect-aware `ALTER
   TABLE`, avoiding a full batch rebuild of the large notes table.
3. Drop `card_priorities` and create an empty `card_importance`. Every old card priority is
   discarded and resolves to **c**.
4. Rename `decks.priority_weight` to `branch_importance_tenths`, clamp the old 0–100
   value with `max(10, min(99, old_value))` (0 and 1–9 become 10, 100 becomes 99), add
   nullable `default_importance_tier`, and replace the check with 10–99.
5. Alter `browser_cards` and rebuild each user's projection; every card resolves to c
   because no explicit note or deck tier exists yet.

The downgrade restores the old tables and columns and the old 0–100 check; because the
upgrade clamp is lossy, the original branch value is not recoverable. The reset
**content is not recoverable**; the schema is
reversible but the old priority values are not.

### Formats v3 and compatibility

- `.fsz`/`.fszd` archives use `ARCHIVE_FORMAT_VERSION = 3` and schema 55, with
  `card_importance`, `importance_labels`, note `importance`, deck
  `branch_importance_tenths`/`default_importance_tier` sections.
- Library JSON uses `format_version: 3` with the same deck, note, card, and label fields.
- `.fszc` uses `FSZC_FORMAT_VERSION = 3`; records carry `importance` (`a`/`b`/`c`)
  instead of `priority`.
- Delimited text and the notes table use the `#importance column` directive and an
  `importance` special column. Export writes the tier letter; import accepts a letter, a
  configured label, or 1–3, and a blank cell inherits.
- `.fsz`/`.fszd` v1 and v2 stay readable, and `.fszc` v2 stays readable (v1 remains
  rejected). Library JSON accepts **v2 and v3**; a v1 payload is rejected. A v2 archive or
  container discards its old priorities and resets the affected cards to **c**, and the
  import report states the count. A v3 archive, library-JSON, or `.fszc` record with no
  importance field **inherits** rather than resetting.
- The external WebScrapBook UWorld package is updated for `.fszc` v3; the app-side handoff
  is recorded separately.

### Exam planning and sibling boundary

- The app-facing exam-plan action field becomes **`plan_order`**. The read-only optimizer
  adapter continues to read the sibling's `priority` and expose it as `plan_order`, and
  accepts a legacy stored `priority` when `plan_order` is absent.
- The adapter passes the resolved tier (1–3) as `user_priority` in the optimizer snapshot.
  That is scope metadata only; it does not become an optimizer objective.
- **No sibling repository is changed.** `fsrs_core` scheduling, optimizer weights,
  parameters, and the optimizer contract are unchanged. The queue policy remains
  app-owned.

## Consequences

- Every priority reference is renamed: database tables/columns, API fields, the generated
  client, browser projection and search, sessions, import/export, assistant proposals, and
  UI. Saved searches may read `prop:importance`; `prop:priority` is accepted only as a
  one-release alias.
- Existing libraries and v1/v2 archives lose old priority values by design; the UI and
  import reports say so. There is no automatic conversion from 1–5 to a/b/c.
- A note-tier change updates every sibling card without an override. A deck-default change
  rebuilds that deck subtree. A deck move keeps the tier but may change the resolved value
  if the new deck's nearest default differs, so both subtrees are refreshed.
- A label value change needs no browser reindex; it bumps the session/state cache so
  queues recompute.
- The spread is wider than before: tier c at 2.0 with a low branch (0.1) ranks far below
  tier a at 9.0 with a high branch. The existing exploration quota keeps low-importance
  cards from starving.
- Two meanings of "priority" remain outside the app: the optimizer's `priority` /
  `user_priority` contract and the app-facing `plan_order`. The documentation names the
  owner in each case.
- Tests cover resolution precedence (all four sources, sibling inheritance, nearest
  ancestor, clearing overrides), labels CRUD/validation and monotonicity, browser
  projection refresh on card/note/deck changes and deck moves, single-deck branch
  composition versus multi-deck ordering, no scheduling-field writes, v3 round trips,
  v1/v2 dual-read reset, `.fszc` v2, and the migration round trip.
