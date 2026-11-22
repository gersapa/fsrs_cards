---
title: "0166 — Browse element filter dialog"
summary: "Add a SuperMemo-style Element filter modal that builds a canonical grammar fragment with min/max ranges, relative or absolute dates, state, deck, and note-type filters; no API or schema change."
status: "Accepted"
date: "2026-11-21"
---

# 0166 — Browse element filter dialog

- **Status:** Accepted
- **Date:** 2026-11-21
- **Related:** 0036 (card browser and search syntax), 0076 (browser search read model),
  0080 (search settings), 0089 (pinned Browse filter), 0091 (browser metrics),
  0096 (Browse sidebar facets), 0099 (grammar and meaning layers).
- **Superseded UI:** ADR 0167 replaces the modal with a docked row builder. The
  grammar-backed decision and the grammar terms in this record remain in force.

## Context

The Browse panel has a grammar search box, a pinned-search layer, and a multi-select facet
sidebar, but no compact way to express numeric windows such as “stability 2–21 days” or
“last reviewed 7–30 days ago”. A SuperMemo-style **Element filter** was requested: minimum
and maximum fields, learning states, a deck selector defaulted to the current context, and
a note-type selector. A later slice will add a progressive AND/OR/NOT row builder and
saved filters.

Four constraints shaped the design:

1. The Browser is card-level only (ADR 0036). A true Notes mode would need a new read
   model and API, so the modal filters cards and offers a note-type selector instead.
2. The search box is the single source of truth (ADR 0096). A hidden filter object would
   duplicate state and break saved searches and export scopes.
3. The sidebar parser flattened parentheses and dropped group identity, and a plain facet
   click rewrote the whole layer. A structured fragment could not survive a facet edit.
4. The grammar lacked `interval`, `retention`, `postpones`, a last-review range, absolute
   study-day dates, and exact deck/note-type terms. `deck:` always included subdecks and
   `note:` fell back to substring matching.

## Decision

- **The modal is a grammar builder, not a new filter model.** It serializes to one
  canonical nested group, for example
  `((prop:priority=5) (prop:stability>=2 prop:stability<=21) (is:learn or is:review) (deckexact:A::B) (noteexact:Basic))`.
  There are no new request parameters, OpenAPI changes, migrations, or client regeneration.
- **Fields.** Card priority (1–5), reps, lapses, interval, stability, difficulty, effective
  desired retention (shown as a percent and written as a fraction), and postpones. Last
  review and next review each offer relative day windows or absolute study-day dates.
  Statuses are New, Learning (including relearning), Review, Suspended, and Buried. The
  deck selector includes a subtree by default (`deck:`) or exact path (`deckexact:`), and
  note types use `noteexact:`. A-Factor, U-Factor, Forgetting Index, and the SuperMemo
  element ordinal are not exposed: FSRS has no equivalents, and `definition_ordinal` is a
  per-definition/cloze number, not an element number.
- **Composition.** Apply edits the layer that owns the fragment — the working grammar or
  the pin — and leaves the other layer untouched. It replaces the previous fragment and
  ANDs the new one with the remaining text, so typed terms, the pin, saved searches, and
  export scopes keep working.
- **Sidebar preservation.** A group containing nested groups is parsed as one opaque
  clause and re-emitted byte-for-byte. Flat all-facet groups keep their current behavior.
  A plain facet click still replaces the rest of that layer, but it keeps an element group
  in that layer; Ctrl/Cmd, Alt, and Shift already preserve it. This is a deliberate
  amendment to ADR 0096.
- **Grammar additions.** `prop:retention`, `prop:interval`, `prop:last_review` (days ago),
  `prop:postpones`, `prop:last_day` and `prop:due_day` (ISO study dates), `deckexact:`, and
  `noteexact:`/`notetypeexact:`. The Python evaluator and the SQL compiler implement both;
  comparisons exclude rows with no value, including `!=`. Date literals are validated at
  parse time.
- **Draft and saving.** Applied values are remembered per profile under
  `fsrs-cards.browse.element-filter.v1`; Cancel and Escape leave the search untouched.
  A structured filter is saved and reapplied through the existing browser-local
  **Save search…**; no server-side saved-filter store is introduced.
- **Deck context.** Ordering and the initial default come from the latest `deck.selected`
  (including All decks), then the Review scope, then the current review card's deck, then
  All decks. The choice is visible and editable in the dialog.

## Consequences

- The effective query is readable and editable in the search box. It is also longer than a
  hand-written query; the toolbar badge, dialog chips, and preview make it legible, and one
  click clears it.
- Bounds exclude null values. A user who narrows stability, difficulty, interval, or last
  review implicitly leaves out new cards; the dialog says so. An explicit “include missing”
  affordance is deferred.
- A manually typed nested group now becomes opaque instead of lighting facet checks.
  Semantics are unchanged; only the tree decoration differs.
- Priority in the modal is card-level, while the Priority column can show a note average.
  Retention is the effective desired-retention policy, not measured recall; interval is the
  scheduled interval, not stability.
- No schema, migration, or API change is required. The grammar additions are exercised by
  the unit, corpus, and SQL/Python parity suites.
- Phase 2 can build the AND/OR/NOT row builder on the same serialization: each group stays
  a nested group, so the opaque-preservation rule already protects it.
