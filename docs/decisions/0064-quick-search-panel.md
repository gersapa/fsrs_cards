---
title: "0064 — Quick Search panel and card-level review"
summary: "The Decks sidebar's Search action opened the full Browser and focused its search box. The user wants a fast card locator instead: a compact, middle-pane search…"
status: "Accepted"
date: "2026-11-04"
---

# 0064 — Quick Search panel and card-level review

- **Status:** Accepted
- **Date:** 2026-11-04
- **Amended by:** ADR 0069 (preview placement and default width), ADR 0080 (rows 1–10
  and the full-list Browser handoff), ADR 0084 (rows 1–20, default 10, exact totals, and
  optional expansion).
- **Related:** ADR 0036, ADR 0045, ADR 0061, ADR 0063,
  `docs/architecture/workbench.md`, `docs/architecture/scheduling.md`.

## Context

The Decks sidebar's Search action opened the full Browser and focused its search box. The
user wants a fast card locator instead: a compact, middle-pane search that uses the Browser
grammar, shows only the main and back fields for a very small set of results, supports the
semantic retrieval that now exists (ADR 0061), and lets the user start a repetition of the
selected cards without leaving the search flow.

## Decision

- Add a `quick-search` panel type in the middle pane, opened or focused by the Decks
  sidebar's **Search** action. It has no Browser filter tree/sidebar, pagination, or total;
  it is a search box plus a short result list.
- The result count is a local preference: **2 rows by default, 1–4**, and the API `limit`
  is that count. Each row shows only `BrowserRowOut.sort_field` (main/front) and `answer`
  (back). The Browser grammar is reused unchanged, with a 200 ms as-you-type debounce and a
  request-generation guard.
- Selection: click selects, Shift+click or Shift+Up/Down selects a block, arrows move,
  Enter or a right-click **Review** starts a repetition. Card mode passes the selected
  `card_ids` to a filtered session. Semantic mode searches `POST /v1/retrieval/search`
  (note-level hits), resolves selected notes with `getNote(...).cards`, and passes those
  card ids to the same filtered session.
- The filtered session is the existing durable session object. Starting one pauses any
  active set; leaving it unfinished leaves the active session on the Review panel, and
  paused sets appear in its Resume list. No new review log or session table is introduced.
- The semantic icon is enabled only when `GET /v1/retrieval/status` reports available. If
  the index is incomplete, the panel offers an **Index now** batch loop with progress.
- A delayed hover preview (default 500 ms, 0 disables; width default 280 px, 200–400)
  shows the rendered card front in a fixed portal beside the result. It uses the shared
  preview pipeline (`previewCards`/`renderPreview`, `TemplateSegments`, `CardMarkdown`,
  `scopedCss`), caches note types/previews, and disappears when the hover leaves the row.
- Preferences (`rowsShown`, `hoverDelayMs`, `thumbnailWidth`, `semantic`) are profile-local
  localStorage under `fsrs-cards.quick-search.v1`, edited by a **Quick search tool**
  section in Settings. No backend settings schema or migration changes.

## Consequences

- No API/contract change beyond using the existing Browser, session, note, and retrieval
  endpoints. The layout accepts the new panel type without a version bump.
- Each keystroke still scans the Browser rows server-side; the debounce and row limit keep
  the interaction bounded, and an indexed quick-search endpoint remains a future option.
- The Review panel is the sessions list for unfinished quick-search blocks; a dedicated
  Sessions surface is deferred.
- Semantic results are note-level; card-level review is resolved through the note's cards,
  which is explicit and bounded by the small result count.
