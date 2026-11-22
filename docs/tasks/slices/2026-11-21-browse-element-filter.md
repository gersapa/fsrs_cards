---
title: "Browse filter row builder"
summary: "Replace the element-filter modal with a docked, collapsible row builder: rows AND, categorical values are visible chips, Include/Exclude is one toggle, and saved filters reuse saved searches."
status: "Delivered"
date: "2026-11-21"
adrs: "0167"
---

# Browse filter row builder

## Objective

Give the Browser a compact, persistent filter builder without introducing a second filter
model: rows write ordinary search grammar, stay visible in the strip, and can be saved,
renamed, loaded, and cleared.

## Requirement IDs / ADRs

ADR 0167. Builds on ADRs 0036 (card browser), 0076 (search read model), 0089/0099 (pin and
search layers), 0091 (browser metrics), 0096 (sidebar facets), and 0166 (grammar-backed
element filter).

## In scope

- A docked, collapsible filter strip below the search and meaning fields. The toolbar
  **Filter** button shows or hides the whole strip; the chevron collapses only the rows.
- Rows with one Include/Exclude toggle, a term picker, value controls, and a remove button.
  Rows combine with AND. At least one row remains; blank rows do nothing. Only one value
  picker is open at a time; a click outside its row, or focus leaving the row, collapses
  it back to chips.
- Deck, State, and Note type as one multi-value row each, with every selected value visible
  as a chip. Deck includes a searchable indented picker, current-deck-first ordering, and
  Include subdecks.
- Suspended and Buried as separate boolean rows.
- Ranges for priority (labelled), retention (`%` / `0.x` unit toggle), stability and
  interval (`d`/`w`/`m`/`y`), difficulty, reps, lapses, and postpones.
- Last review and Due date with relative day windows or absolute study-day dates.
- One Include row per term. The term picker marks and disables a term already included, so
  the user edits the existing row. Categorical values live in one row; a range or date term
  is one whole interval. Include + Exclude on the same term remains available for a donut.
  Suspended and Buried are one row each; older saved filters with duplicates are flagged.
- Null exclusion disclosure for stability, difficulty, interval, and last review.
- A full-width **＋ Add row** below the rows.
- A profile-local row cap (default 10, configurable 5–20 in Settings → Browser search).
- A saved-filter manager with Save filter, Load, Rename, and Delete, reusing the saved
  search store and showing Filter/Search badges.
- A zero-result empty state that names the active rows and offers Clear.
- Unit, sidebar, and E2E coverage; architecture, help, ADR, roadmap, and slice records.

## Out of scope

- Cross-term OR groups and disjoint-range unions.
- A per-row “missing values” control or an `is:missing` grammar term.
- Leeches; Lapses min/max covers the use case for now.
- A floating/pop-out filter window.
- A custom tree popover for the deck picker; the delivered picker is an inline, searchable,
  indented list.
- Any schema, migration, API, OpenAPI, or generated-client change.

## Acceptance criteria

- A filter can be built, edited, applied, cleared, saved, renamed, loaded, and deleted
  without typing grammar by hand.
- Rows combine with AND; categorical values are ORed and visible as chips.
- The Include/Exclude toggle is one button showing the current mode.
- The top Filter button hides the whole bar; the chevron only collapses the rows.
- Null behavior is disclosed, duplicate categorical Includes warn, and the row cap is
  enforced.
- Saved filters reuse the existing store; Save filter stores only the filter fragment, and
  Save search continues to keep text and meaning.
- The search box remains the source of truth; sidebar facet clicks preserve the group.
- The workbench typecheck, unit suite, build, and targeted E2E pass; no backend change.

## Verification

- `pnpm workbench:typecheck`, `pnpm workbench:test`, `pnpm workbench:build`
- `pnpm e2e --grep "row builder|boolean rows"`
- `pnpm docs:check`
- Backend tests remain green; the grammar and API are unchanged.
