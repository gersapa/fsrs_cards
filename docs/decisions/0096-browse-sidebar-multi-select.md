---
title: "0096 — Browse sidebar multi-select facets"
summary: "The Browse filter sidebar was a single committed grammar string. A row was highlighted only when the whole string equalled that row's term, so a compound…"
status: "Accepted"
date: "2026-11-06"
---

# 0096 — Browse sidebar multi-select facets

- **Status:** Accepted
- **Date:** 2026-11-06
- **Related:** ADR 0036 (card browser), ADR 0089 (pinned Browse filter), ADR 0094
  (section-title reset and Untagged), `docs/architecture/workbench.md`,
  `docs/help/browse.md`.

## Context

The Browse filter sidebar was a single committed grammar string. A row was highlighted only
when the whole string equalled that row's term, so a compound filter (`deck:Embryology
is:Review`) showed no row selected. The modifiers appended raw text (Ctrl AND, Shift OR,
Alt NOT), could not remove a clause, and could not express two values from one section
(the grammar ANDs adjacent terms, which matches nothing for two decks or two states).

The reader asked for a multi-select tree: one section's values OR together, sections AND,
and the tree should show the compound selection and let each clause be toggled off.

## Decision

- The sidebar is a facet builder. Included values within a facet are ORed; exclusions are
  AND-NOTed; facets are ANDed:
  `(deck:Embryology or deck:Cardiology) (is:Review or is:Learn) -is:Suspended`.
- A plain click replaces the filter with that row. Ctrl/Cmd-click toggles inclusion;
  Alt-click toggles exclusion. Ctrl on an excluded value moves it to included, Alt on an
  included value moves it to excluded, and repeating the same gesture removes it.
- Shift-click selects the visible range from the last clicked anchor inside the same
  top-level section. The range replaces that facet's included values and clears its
  exclusions; the anchor is retained across consecutive Shift-clicks. The range follows
  rendered rows, so collapsed branches are skipped. An anchor in another section falls
  back to adding only the target and moves the anchor.
- Included rows use the selected background. Excluded rows use the same background with a
  struck-through label, a leading `−`, `aria-pressed="mixed"`, and an "Excluded" tooltip.
- The search box remains the source of truth. A new pure frontend module
  (`panels/browse/sidebarSelection.ts`) parses the tree-relevant subset of the backend
  grammar (implicit AND, `or`, parentheses, leading `-`, quotes and escapes) against the
  known facet values. It recognizes decks (including synthetic `::` parents), note types
  (display names and keys), tags (including synthetic parents), `is:`, `flag:`, the six
  Today buckets, and the Untagged complement. `is:learning` maps to Learn and `notetype:`
  to `note:`. Unknown values, wildcards, bare text, `prop:` terms, and cross-facet or
  mixed-polarity ORs stay as opaque clauses.
- Serialization is canonical: facets in visual order, then opaque text, with multi-value
  facets parenthesized and multi-term Today buckets wrapped. A sidebar click may reorder or
  regroup the typed query; opaque clauses are preserved. Typing alone never rewrites the
  query. Opaque clauses stay last so the first positive clause of a facet keeps its checked
  row when the rewritten query is parsed again.
- A same-facet positive clause typed as an implicit AND (`deck:A deck:B`) cannot be
  expressed as the tree's OR group. The first clause is checked and later positive
  clauses remain opaque, preserving the AND.
- While a filter is pinned, the tree checks reflect the pin only; clicks edit the pin and
  typed text remains a separate `(pin) (text)` layer (ADR 0089). Saved-search rows are
  whole-query macros: they replace the filter and ignore modifiers.
- Semantic mode keeps the tree inert. Table and Quick Search keep their current Shift-range
  and Ctrl-toggle row selection; Alt row behavior and a hidden-rows layer are deferred.
- No backend, OpenAPI, schema, or migration change; `-tag:*` and all facet terms already
  exist in the search grammar.

## Consequences

- Compound filters are visible and editable in the tree; two values from one section now
  mean OR instead of a matching-nothing AND.
- A sidebar click rewrites the query canonically and may move clauses. Opaque text follows
  the facet groups, so the first positive clause of a facet keeps its checked row when the
  rewritten query is parsed again.
- Saved-search rows no longer merge with Ctrl/Shift/Alt; applying one always replaces the
  filter. This removes the second modifier model from the sidebar.
- Shift ranges are visual and section-scoped, not logical; collapsed branches and hidden
  sidebar rows are not selected by a range.
- Unknown or wildcard facet terms remain opaque rather than lighting an arbitrary row.
  Case-insensitive matching follows Match case; a casing that matches more than one value
  stays opaque.
- Table/Quick Search Alt and hidden-row selection remain a separate future feature.
