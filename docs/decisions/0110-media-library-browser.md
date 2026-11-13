---
title: "0110 — Media Library browser"
summary: "ADR 0105 delivered images in card fields and a simple Media panel: a flat list with a thumbnail, usage count, and delete. The owner wants a maintenance browser…"
status: "Accepted"
date: "2026-11-09"
---

# 0110 — Media Library browser

- **Status:** Accepted
- **Date:** 2026-11-09
- **Amends:** ADR 0105

## Context

ADR 0105 delivered images in card fields and a simple Media panel: a flat list with a
thumbnail, usage count, and delete. The owner wants a maintenance browser for the companion
media store: a type selector, Browse-like rows with created date and usage state, clear
delete eligibility, hover previews, and a thumbnail grid. Audio and video are not supported
yet, but the structure should be ready for them.

## Decision

### One panel, not a second surface

- The existing `media` pane becomes the **Media Library**. The panel type and config are
  unchanged, so no layout-version bump is needed. Saved panes titled “Media” are renamed to
  “Media Library” idempotently during layout migration.
- The command palette entry becomes **Open Media Library panel**; the editor toolbar still
  opens the same pane. It remains a normal Dockview pane and can be detached.

### Browser behavior

- Type tabs are All / Images / Audio / Video. Audio and Video show explicit empty states
  until uploads exist.
- The toolbar adds a debounced name search, a usage filter (All / Used / Unused), a
  List/Thumbnails toggle, sort + direction, page size (25 / 50 / 100), Refresh, and
  **Delete unused**.
- List mode is a semantic `role="grid"` table with sortable headers and columns for
  thumbnail, name, kind, dimensions/duration, size, created date, usage state/count, and a
  delete action. Grid mode uses responsive thumbnail tiles with usage badges.
- Selection is page-scoped: click, Ctrl/Cmd toggle, Shift range, a checkbox column, and a
  header checkbox. Keyboard navigation reuses `shell/rowSelection.ts`; grid navigation uses
  a column-aware helper. Space toggles, Enter opens details, Delete deletes the eligible
  selection, Ctrl/Cmd+A selects the page, Escape closes the menu/preview/details, and
  Shift+F10 opens the context menu.
- A collapsible details pane shows the selected item, its metadata, and the notes/decks
  using it, with **Open note** (the existing `note.editRequested` path). Multi-selection
  shows a count/size summary.
- Hover previews appear after a 400 ms dwell and use the shared single-owner preview slot;
  they are suppressed while the same item is open in the details pane.
- Filter/search/view/sort/page-size state resets when the panel opens; view, sort,
  direction, page size, and details-open persist per profile under
  `fsrs-cards.media.v1`.

### List API

`GET /v1/media` accepts
`kind=all|image|audio|video`, `usage=all|used|unused`, `q` (name substring, ≤200),
`sort=created|name|kind|size|usage|dimensions`, `direction=asc|desc`,
`limit=1..200` (default 50), and `offset≥0`. The response adds `kind`, `total`, `offset`,
`limit`, `total_bytes`, `unused_count`, and `kind_counts`.

- `kind` is derived from the MIME prefix (`image` / `audio` / `video` / `other`); it is not
  stored and needs no companion schema change.
- `q` filters case-folded `original_name`; `kind_counts` counts the `q + usage` scope
  ignoring `kind`; `unused_count` counts the `q + kind` scope ignoring `usage`.
- Sort direction applies only to the primary key; ties break by case-folded name and media
  ID so pages are stable.
- The service reads all companion metadata and the content usage map, merges, filters,
  sorts, and slices in Python. Usage and metadata live in different databases, so there is
  no cross-database join. This is one usage scan per request; a future derived usage index
  is the escalation for very large catalogs.

### Details and deletion

- `GET /v1/media/{media_id}` returns the list fields plus `usage_count`, the first 100
  `used_by` references (note ID, title, deck ID/path, updated time), and
  `used_by_truncated`. The content module implements the reference read through the
  existing `MediaUsagePort`; titles use the raw sort field with `sort_text`/`answer_text`
  fallback.
- `POST /v1/media/bulk-delete` deletes only unused requested IDs and reports `in_use` and
  `missing` without failing the batch. `POST /v1/media/delete-unused` deletes all unused
  items matching the committed kind/search across pages. The per-item `DELETE` keeps its
  204/404/409 behavior.
- The documented race remains: a note save between the usage scan and the companion commit
  can make a just-referenced row deletable.

### Thumbnails

- List and grid thumbnails are generated in the browser with `createImageBitmap` and a
  canvas, limited to four concurrent decodes, and cached in a separate 512-entry / 16 MiB
  object-URL LRU. The full-blob cache is reserved for the details pane and the single hover
  preview. Failures fall back to the full image. No server thumbnail endpoint or image
  library dependency is added.
- The pure Browse preview placement math moves to `shell/previewPosition.ts` so the media
  panel does not import another panel.

### Audio and video later

The kinds, counts, icons, and empty states are present now. When uploads land, the
companion schema becomes version 2 (MIME whitelist, `duration_ms`, nullable dimensions), the
content endpoint gains `Range`/206, and the UI adds kind-specific players. No audio or video
behavior is implemented by this decision.

## Consequences

- The main library schema and companion schema stay unchanged; the change is an additive
  API plus a panel rewrite.
- Media maintenance becomes possible without opening notes: filter by type/usage, inspect
  the notes using an item, and delete only what is unused.
- The list endpoint performs one content usage scan per request; search is debounced and a
  future derived count/index is the next optimization.
- Client thumbnail generation costs one decode per visible item but keeps full images out
  of the list/grid memory budget.
