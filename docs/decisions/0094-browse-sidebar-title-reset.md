---
title: "0094 — Browse sidebar section-title reset and Untagged filter"
summary: "The Browse filter sidebar had no direct way back to the whole collection from the tree. The toolbar Clear removes only the typed text, and a pinned scope has…"
status: "Accepted"
date: "2026-11-06"
---

# 0094 — Browse sidebar section-title reset and Untagged filter

- **Status:** Accepted
- **Date:** 2026-11-06
- **Related:** ADR 0036 (card browser), ADR 0089 (pinned Browse filter),
  `docs/architecture/workbench.md`, `docs/help/browse.md`.

## Context

The Browse filter sidebar had no direct way back to the whole collection from the tree.
The toolbar **Clear** removes only the typed text, and a pinned scope has its own unpin
chip; returning to all cards therefore took two separate actions. The five reorderable
section titles (Flags, Card State, Decks, Note Types, Tags) were single buttons that both
toggled the section and acted as the drag handle. Tags also had no fixed entry for notes
with no tags.

## Decision

- The five reorderable sections gain a chevron button immediately before the title. The
  chevron owns `aria-expanded` and expand/collapse; the title remains the drag handle and
  the Alt+↑/↓ reorder target.
- Clicking the title clears both filter layers — the committed/typed query and the pinned
  filter — so the table shows the whole collection. It is a no-op when both are already
  empty. The title never toggles the section.
- Saved Searches and Today are not reorderable and keep their single click-to-toggle
  header.
- The Tags section begins with a fixed **Untagged** row that applies `-tag:*`. It has no
  count because the browser-counts contract has no untagged total. Alt-clicking a negated
  term now returns its complement (so Untagged inverts to `tag:*`) instead of producing a
  double negation.
- Drop-before/after is measured against the whole title row, not the chevron.

## Consequences

- A title click is now a one-step full reset, which coexists with ADR 0089's Clear
  (text-only) and unpin (pin-only) paths; the literal **Clear** behaviour is unchanged.
- Clicking a title where users previously clicked to collapse clears the query instead.
  The visible chevron, its accessible name, and the title tooltip carry the new model.
- No backend, OpenAPI, schema, or migration change; `-tag:*` is already supported by the
  Python evaluator and the SQL compiler.
