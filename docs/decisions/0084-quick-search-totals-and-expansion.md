---
title: "0084 — Quick Search totals and expansion; semantic default 40"
summary: "Quick Search showed a fixed row count with an \"extra row\" probe and a generic \"more results are available\" line. The user could not tell how many matches…"
status: "Accepted"
date: "2026-11-05"
---

# 0084 — Quick Search totals and expansion; semantic default 40

- **Status:** Accepted
- **Date:** 2026-11-05
- **Related:** ADR 0064 (Quick Search), ADR 0080 (search settings and match display),
  ADR 0083 (semantic field scope), `docs/architecture/workbench.md`,
  `docs/help/browse.md`.

## Context

Quick Search showed a fixed row count with an "extra row" probe and a generic "more results
are available" line. The user could not tell how many matches existed or whether expanding
was worthwhile, and the row cap (1–10) and semantic default (30) felt arbitrary. The user
asked to make the list expansion optional, allow up to 20 rows with a default of 10, keep
the semantic ceiling at 100 but default to 40, and show the total match count.

## Decision

- **Quick Search rows:** 1–20, default **10**. The panel initially shows that many.
- **Optional expansion:** when more matches exist and the setting is below 20, **Show more**
  expands the visible list to 20. **Open in Browser** remains for everything beyond the cap.
- **Total count:** the panel always states how many matches exist ("Showing 10 of 47
  matches"). Keyword mode uses the browser page's `total`; semantic mode uses a new
  `matched` count in `POST /v1/retrieval/search`, which counts ranked notes after the
  minimum-similarity filter and before the limit. The previous extra-row probe is removed.
- **Semantic Browser results:** default **40** (range 1–100 unchanged).
- Settings in **Quick search tool** and **Browser search** show the new defaults/ranges.
- No schema migration. The retrieval response gains one field; OpenAPI/client types are
  regenerated.

## Consequences

- Quick Search no longer guesses whether more exist: it receives an exact total and can show
  a truthful count. For semantic search the total is matching notes, not cards.
- Expanding to 20 issues one more request at the larger limit; the list remains bounded, so
  it stays a compact locator rather than a second Browser.
- The semantic retrieval payload carries one extra integer; the settings and client types
  change, but no stored data or scheduler behavior does.
- Existing profiles keep their saved row count; a saved value above 20 is clamped to 20, and
  profiles without one start at 10.
