---
title: "0123 — Media Library maintenance: columns, thumbnails, rename, tags, and search"
summary: "The Media Library is a maintenance browser for the companion image store. Its list columns were fixed, grid thumbnails had one size, records could only keep…"
status: "Accepted"
date: "2026-11-12"
---

# 0123 — Media Library maintenance: columns, thumbnails, rename, tags, and search

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amends:** ADR 0110, ADR 0116

## Context

The Media Library is a maintenance browser for the companion image store. Its list columns
were fixed, grid thumbnails had one size, records could only keep the name captured at
upload, and images had no labels beyond that name. As a library grows, tags, a tag selector,
fast search, and safe renaming become the primary maintenance tools.

Zotero's library UI was the reference for the tag workflow: a tag selector with counts and
live filtering, multi-tag AND filtering, dragging selected items onto a tag, a right-side
Tags tab, library-wide rename/merge/delete, and quick search that filters while typing. Its
colored tags and automatic tags are not adopted.

## Decision

### Columns and thumbnails

- Media list columns are individually resizable. Widths live in device `localStorage`
  (`fsrs-cards.media.column-widths.v1`) and the Name column fills the pane until the user
  gives it an explicit width. Resizers support pointer drag, ArrowLeft/Right, Home, and
  double-click reset. The table uses fixed layout and scrolls horizontally in a narrow
  pane instead of hiding columns.
- The thumbnail grid minimum size is adjustable with Ctrl/Cmd + `+`/`-`, Ctrl/Cmd + wheel,
  and a toolbar slider. The current size and maximum live in the profile preference
  `fsrs-cards.media.v1`; the maximum defaults to **320 px** and is configurable from 160 to
  480 px in Settings → Appearance. The default current size is 168 px.
- Thumbnail cache entries are keyed by `media_id:maxEdge`, so a larger grid does not reuse
  a smaller cached thumbnail. Deleting media clears the thumbnail cache.

### Rename

- `PATCH /v1/media/{media_id}` accepts `original_name` and/or `tags`. A rename updates only
  `media_files.original_name`. It never touches `storage_name`, `sha256`, bytes, note
  fields, or note revisions. Display names may duplicate; the UUID is identity.
- The friendly blob path remains the upload-time name. Backup manifests, incremental backup
  blobs, portable folders, and restore all key off `storage_name` + SHA-256, so keeping it
  immutable is what makes the rename safe. `media-index.csv` is refreshed after a rename.
- The rename dialog shows the notes that use the image before confirming. Notes reference
  `media:<uuid>`, so links, usage counts, backups, and restores are unaffected. Alt text
  already written into a note is not rewritten.

### Tags

- Companion schema **3** adds `media_tags` (`user_id`, `media_id`, tag, `created_at`;
  primary key user/media/tag; user/tag and media indexes). Version 2 upgrades additively:
  `create_all` creates the table and `media_schema_version` is stamped 3. Version 1 still
  takes the existing blob migration. The main library schema stays **40**; no Alembic
  revision is used for the companion.
- Tags are canonical: NFC, collapsed whitespace, casefold, non-printable characters
  rejected, 64 characters maximum after casefolding, 32 tags per media maximum.
- The API returns `tags` on every media row, `tag_counts` for the current result scope,
  and `GET /v1/media/tags` for library-wide counts. `GET /v1/media` accepts repeated
  `tags` parameters and requires all of them (AND). Search `q` matches the file name or
  any tag. `POST /v1/media/bulk-tags` adds/removes tags for a page selection;
  `POST /v1/media/tags/rename` renames or merges a tag across the library;
  `POST /v1/media/tags/delete` removes it everywhere. Delete-unused accepts the same tag
  filter so it cannot delete outside the visible scope.
- The Media Library has a collapsible Zotero-style tag selector with scoped counts, live
  tag filtering, multi-tag AND selection, drag-to-tag (Shift-drop removes), and a
  right-click Rename/Delete/Apply/Remove menu. The Details pane has Info/Tags/Used-by tabs;
  the tag dialog supports single-item replacement and multi-selection add/remove.

### Search

- Search-as-you-type is the existing 250 ms debounced behavior; it now covers names and
  tags. Enter remains an optional immediate commit. No semantic media search is added:
  media metadata is too short for embeddings to outperform exact name/tag search, and a
  media index would need a new lifecycle. A later slice can add “media in related notes”
  using the existing note retrieval, or true media embeddings once descriptions exist.

### Backup merge

`merge_media_databases` now copies the first snapshot and lets later snapshots win for
mutable metadata: it updates `original_name`/`storage_name` for matching media ids,
inserts rows only in the later snapshot, keeps rows only in the earlier one, and replaces
the tags of every media id present in the later snapshot. This preserves a rename or tag
edit made during the main database snapshot. The media schema version is the maximum seen.

## Consequences

- Existing notes and backups keep working; links are UUID-based and the blob path is
  immutable. Renaming is display metadata only, and the on-disk file name may differ from
  the display name.
- Tags live in the companion database, so managed snapshots, portable folders, and restores
  carry them without a manifest change. A v3 backup is refused by an older app that supports
  only v2; v1/v2 backups remain restorable by this version.
- The tag selector and drag-to-tag add interaction code and E2E coverage, but avoid
  coupling the editor or other panels to the Media Library.
- Multi-tag filtering is AND-only; colored tags, automatic tags, saved media searches,
  semantic media search, and tag sorting are out of scope.
