---
title: "0102 — Decks sidebar section order"
summary: "The Decks sidebar renders Pinned, Decks, Tags, and Today in the fixed order held by SIDEBARSECTIONORDER. Collapse, size, and enabled state already persist per…"
status: "Accepted"
date: "2026-11-09"
---

# 0102 — Decks sidebar section order

- **Status:** Accepted
- **Date:** 2026-11-09
- **Related:** ADR 0009 (workbench shell and versioned layout), ADR 0094 (Browse sidebar
  section-title reset and reorder pattern), `docs/architecture/workbench.md`,
  `docs/product/PROJECT_BRIEF.md`.

## Context

The Decks sidebar renders Pinned, Decks, Tags, and Today in the fixed order held by
`SIDEBAR_SECTION_ORDER`. Collapse, size, and enabled state already persist per profile, but
the order did not: a user who wanted Today nearer the top, or Tags above Decks, had no
control. The Browser filter sidebar already lets its five content sections be dragged into
any order (ADR 0094), so the workbench had an established interaction and persistence
pattern to follow.

Two related gaps surfaced with the same request. The Study Mode `⋯` menu called its deck
drag mode **Organize deck**, which implied it reorganized the sidebar even though it only
nests and reorders deck rows. The Pinned section showed New/Learn/Due counts on its rows
but no column-header row, so those numbers were unlabelled unlike the Decks table.

## Decision

- All four section headers are drag handles at all times. Dropping above or below the
  header midpoint moves the section before or after the target; Alt+↑/↓ moves the focused
  header up or down. There is no separate reorder mode.
- The order is a profile-local preference stored as a bare array under
  `fsrs-cards.deck-sidebar.order.v1`, separate from the existing
  `fsrs-cards.deck-sidebar.sections.v1` record. Normalization keeps known ids in stored
  order, drops duplicates and unknown ids, and appends any missing section so a newer build
  cannot make one unreachable. No storage migration is required.
- The layout helpers take the order as an optional argument defaulting to the canonical
  order. Hidden sections (Pinned while **Organize decks** mode is active) are filtered
  after ordering, so the remaining sections keep their relative order and Pinned returns to
  its stored slot when the mode exits.
- Collapse, resize, the at-least-one-expanded rule, and the per-section size bounds are
  unchanged. Bounds follow each section id wherever it is reordered to; Today keeps its
  20% minimum and 40% maximum.
- Pinned and Decks share one New/Learn/Due header component. Pinned adds the trailing pin
  column, and both panes use the same `effectiveColumns` and width-driven hiding.
- The Study Mode toggle is renamed **Organize decks**, describing the deck hierarchy it
  edits rather than the sidebar.

## Consequences

- Sections can be reordered at any time without switching modes; a drag does not collapse
  the section because native HTML5 drag suppresses the trailing click, matching the Browse
  sidebar.
- Section order and section state persist independently. Reordering never rewrites
  collapse or size state, and an older build that ignores the order key still loads the
  section state normally.
- Organize decks mode still hides Pinned, but it no longer implies the sidebar order
  changed.
- No backend, API, schema, migration, or layout-version change. Cross-tab synchronization
  of the order is not added, matching the existing Browse section-order behavior.
