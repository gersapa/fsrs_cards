---
title: "0167 — Browse filter row builder"
summary: "Replace the element-filter modal with a docked, collapsible row builder: rows AND, categorical values are visible chips, Include/Exclude is one toggle, and saved filters reuse saved searches."
status: "Accepted"
date: "2026-11-21"
---

# 0167 — Browse filter row builder

- **Status:** Accepted
- **Date:** 2026-11-21
- **Related:** 0036 (card browser), 0076 (search read model), 0089 (pinned filter),
  0091 (browser metrics), 0096 (sidebar facets), 0099 (grammar and meaning layers),
  0166 (grammar-backed element filter).

## Context

ADR 0166 introduced a grammar-backed element-filter modal. Reviewing it against real
filtering workflows showed that a fixed grid of min/max fields is the wrong authoring
surface: users need to add only the conditions they care about, keep multi-value
categorical choices visible, and save reusable filters. The replacement keeps 0166's core
decision — the filter is ordinary search grammar, not a second filter model — and changes
the UI to a docked row builder.

## Decision

- **Docked, collapsible strip.** The builder sits directly below the search and meaning
  fields. The toolbar **Filter** button shows or hides the whole strip; the chevron only
  collapses the row body to a one-line bar.
- **Rows are the unit.** Each row is `[Include/Exclude toggle] [Term] [values] [×]`. Rows
  combine with AND. Values inside a categorical row are ORed. The toggle is one button that
  shows the current mode and switches on click.
- **Terms.** Deck, Tag, State (New/Learning/Review), Note type, Suspended, Buried, Card
  priority, Retention, Stability, Difficulty, Interval, Reps, Lapses, Postpones, Last
  review, and Due date. Leeches are deferred; Lapses min/max covers that use case.
- **Visible categorical values.** Deck, Tag, State, and Note type are multi-value rows.
  Every selected value is a chip; the picker only edits them. A deck row orders the current
  context's branch first, marks it `(current)`, and has **Include subdecks**. A tag row has
  **Include child tags**; turning it off emits `tagexact:`. A second Include row for the
  same categorical term warns because the rows intersect.
- **Availability is separate.** Suspended and Buried are two boolean rows, not part of the
  FSRS state row.
- **Ranges and dates.** Priority uses the library's priority labels. Retention accepts a
  percentage or fraction with a unit toggle (`%` default). Stability and Interval accept
  days or `d`/`w`/`m`/`y`. Difficulty is 1–10. Reps, lapses, and postpones are integers.
  Last review and Due date offer relative day windows or absolute study-day dates.
- **Nulls.** Include means “matches the row.” Exclude is its negation, so cards with no
  value match an exclusion for Stability, Difficulty, Interval, and Last review. Those
  rows carry the hint “Cards with no value match this exclusion.” No `is:missing` grammar
  term is added in this slice.
- **One Include row per term.** The term picker marks a term already included and disables
  it, so the user edits the existing row instead of adding an intersecting duplicate.
  Categorical values live in one row; a range or date term is one whole interval. Include +
  Exclude on the same term remains available for a donut. Suspended and Buried are one row
  each. Older saved filters with duplicate Include rows are flagged for cleanup. Cross-term
  OR needs a later group builder.
- **Row cap.** Default 10, configurable 5–20 in Settings → Browser search, stored
  profile-local under `fsrs-cards.browse.filter-row-limit.v1`.
- **Saved filters reuse Saved Searches.** One browser-local store. **Save search** keeps
  text, meaning, and filter. **Save filter** stores only the current filter fragment. The
  manager loads, renames, and deletes entries, and shows a Filter/Search badge. Rename is a
  new operation on the saved-search store; no server storage is added.
- **Zero results are disclosed.** An active filter with no matches shows the rows and a
  clear action instead of an unexplained empty table.
- **Grammar-backed.** The rows serialize to one canonical nested group, e.g.
  `((deck:Default or deck:Anatomy) -(is:suspended) (prop:priority>=3 prop:priority<=5))`.
  The search box stays the source of truth; the sidebar treats the group as opaque; saved
  searches and export scopes keep working. No schema, migration, API, OpenAPI, or
  generated-client change is required.

## Consequences

- A filter can be assembled, edited, saved, renamed, loaded, and cleared without typing
  the grammar. The generated query stays visible for inspection.
- The strip is a draft editor: Apply writes the fragment into the search or pin layer.
  Hiding the strip does not change the applied search.
- Multi-value categorical rows are the only OR in this slice. Disjoint ranges and
  cross-term OR remain a future group-builder slice.
- The four nullable terms use mathematical negation. Users who want “has a value and is
  outside the range” need the future missing-value control.
- The row cap is a presentation preference, not a limit on what the grammar can express.
