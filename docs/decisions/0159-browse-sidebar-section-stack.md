---
title: "0159 — Browse filter sidebar single-scroll accordion and full tag tree"
summary: "Make the Browse filter sidebar a single-scroll accordion of natural-height sections with sticky headers, remove the tag cap, and keep tag rows memoized."
status: "Accepted"
date: "2026-11-20"
---

# 0159 — Browse filter sidebar single-scroll accordion and full tag tree

- **Status:** Accepted
- **Date:** 2026-11-20
- **Amends:** 0036 (card browser), 0094 (Browse section-title reset; header click and
  reset icon), 0102 (Decks sidebar section order; all-collapsed state).
- **Related:** 0063 (drag updates), 0080 (search preferences), 0158 (whole-match
  selection), `docs/help/browse.md`, `docs/architecture/workbench.md`.

## Context

The Browse filter sidebar had two gaps.

First, the Tags section built its tree from `buildTagTree(visibleTags.slice(0, 300))`.
The slice ran before the `Parent::Child` tree was built, so any tag outside the first
300 names disappeared with its branch, and the parent counts rolled up only the
survivors. The primary Decks sidebar used the same API and tree builder without a cap,
so the two places disagreed about the same library. A user could not select from the
whole filtered collection in the Browser tree.

Second, the five reorderable sections could be collapsed individually, but the sidebar
was one `overflow: auto` column. Collapse state was local to the mount, there was no
Collapse All / Expand All, and the section headers did not stay visible.

A fixed-height section stack was tried first: expanded sections shared the body by
fractions, each body scrolled independently, and splitters resized adjacent sections.
That model is a good fit for a compact IDE pane, but it forced a long filter tree into a
small viewport whenever other sections were open, and nested scrollbars made deep tree
browsing awkward. The owner asked for a single-scroll accordion instead: collapsible
headers over naturally sized content, one scrollbar for the whole stack, and sticky
headers while browsing a long tree. ADR 0094 deliberately made the Browse section
chevron toggle while the title clicked to reset the filter; the owner asked for
VS Code-style header toggling, with the reset moved to a small header icon.

The owner also required that removing the cap must not make selecting a tag lag. A
recursive render of thousands of rows re-rendered the whole tree on every unrelated
Browser state change and on every facet click.

## Decision

### Full tag tree

Remove the 300-tag cap from the Browse tree. The Tags tree always shows the whole
filtered collection (or the whole collection when the Filter box is empty). This is an
explicit product rule: a browser tree must reach every tag, deck, and note type.

`buildTagTree` now indexes each level with a `Map` and sorts each level once after all
tags are inserted, instead of sorting on every insertion. The output and ordering are
unchanged; the build is roughly linear in the number of tag segments.

The Browser tag tree is flattened into expanded rows and rendered with memoized rows.
Each row receives primitives plus stable callbacks backed by refs, so a facet click only
re-renders the rows whose included/excluded styling changed. Collapsed branches are
flattened away. The untagged row remains above the tree.

### Browse filter sidebar

The Browse filter sidebar is a single-scroll accordion:

- Saved Searches and Today stay pinned first; the five content sections keep their
  reorderable order.
- The only scrollbar is the filter stack below the fixed Filter/controls row. Section
  bodies keep their natural height; there are no fractions, grow values, size bounds, or
  splitters in the Browser. A single expanded section is simply as tall as its content.
- Section header rows are sticky at the top of the stack with an opaque surface
  background, so the header of the section being browsed stays visible while its content
  scrolls underneath.
- Expanded/collapsed state persists per profile under the unchanged
  `fsrs-cards.browse.section-stack.v1`; the existing order key is unchanged. Payloads
  written by the earlier fixed-stack build still load, with their `fraction` ignored.
- Every section may be collapsed. The all-collapsed state is valid and persists.

The filter search box and a compact Collapse All / Expand All control stay fixed above
the stack; the View menu also carries **Collapse All Sections** and **Expand All
Sections**. The primary Decks sidebar keeps its separate resizable stack and the shared
`SectionSplitter`; the two sidebars intentionally no longer use the same layout model.

### Header behavior

Clicking a section header (chevron or title) toggles that section. The title is still the
drag handle and the Alt+↑/↓ reorder target. The former title-click reset moves to a small
`↺` button in the header for the five reorderable sections. It clears the typed search
and the pinned filter, and is disabled when there is nothing to clear. This supersedes
ADR 0094's "title never toggles" rule.

A committed sidebar search still opens the sections with a match temporarily. That
temporary open state is layout-only and does not overwrite the saved collapse state;
toggling a reveal-only section closes it without changing the preference.

### Decks sidebar

The primary Decks sidebar keeps its resizable stack. It gets **Collapse all sections**
and **Expand all sections** in its deck options menu. The at-least-one-expanded rule and
the forced reopen on load are removed, so an all-collapsed primary sidebar is valid and
persists.

## Consequences

- No backend, API, OpenAPI, client-generated, schema, or migration change. All state is
  profile-local presentation under a new storage key; older builds ignore it and keep
  their existing defaults.
- The Browse sidebar uses one scroll container and natural heights; the Decks sidebar
  keeps its persisted resizable stack and splitters. They share the section-toggle
  interaction and the tree builder, but not the layout model, storage, or section ids.
- Browser fractions are ignored and rewritten away on the next save; no migration is
  required because the payload keeps its key and version.
- The Browser tag tree is not virtualized. The first expansion of a very large tag tree
  still renders every visible row, but selection and filtering no longer re-render the
  whole tree (memoized rows, stable callbacks, collapsed branches not rendered).
  Virtualization remains the next escalation if a 10k-tag library still feels slow.
- The reveal-open set is layout-only; the user's persisted collapse state is not
  rewritten by search.
- The reset icon is the only clear-filter affordance in a header; the documented search
  Clear and unpin paths are unchanged.
- Tests: tag-tree unit coverage beyond the old cap and at 5,000 tags; browser accordion
  state, order, reveal, collapse-all, and persistence units; the primary-stack units
  updated for all-collapsed; Browser Playwright coverage for header toggling, collapse
  all, persistence, the reset icon, the uncapped tag tree, the single stack scrollbar,
  and sticky headers; Decks coverage for its unchanged stack and collapse-all commands.
