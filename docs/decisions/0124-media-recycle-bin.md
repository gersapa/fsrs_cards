---
title: "0124 — Media delete confirmation, keyboard delete, and the Recycle Bin"
summary: "The Media Library deleted images permanently after window.confirm. In the desktop WebView that native prompt does not reliably gate the action: the warning…"
status: "Accepted"
date: "2026-11-12"
---

# 0124 — Media delete confirmation, keyboard delete, and the Recycle Bin

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amends:** ADR 0105, ADR 0110, ADR 0116, ADR 0123

## Context

The Media Library deleted images permanently after `window.confirm`. In the desktop
WebView that native prompt does not reliably gate the action: the warning appeared, the
delete request ran, and answering Cancel arrived after the image was already gone. The
same defect affected Delete unused and the tag delete/merge prompts. Deletion was also
irreversible, so a mistaken click lost the image and its tags.

Session History already solves both problems (ADR 0081): an in-panel confirmation dialog,
nullable `deleted_at`, a Recycle Bin view, restore, permanent delete, an explicit Empty
action, and no automatic expiry. The Media Library had no such safety net even though
media is user-owned content referenced by notes.

## Decision

### Confirmation

- The Media Library uses an in-panel `MediaConfirmDialog` for every destructive action.
  It is presentational and shared by the panel and the tag manager; `window.confirm` is not
  used for media or tag deletion. Cancel, Escape, and a backdrop click only close the
  dialog; buttons are disabled while the request is in flight.
- Active-view Delete means **Move to Recycle Bin** and uses the accent confirm button.
  Permanent delete and Empty Recycle Bin use a danger confirm button. A rename that merges
  into an existing tag and a tag delete use the same dialog.
- **Delete/Backspace** on a focused row or tile opens the same confirmation for the
  selected unused items, or for the focused item when there is no selection. In the bin it
  opens permanent delete for the selected/focused items; it never purges silently.

### Data model

- Companion schema **4** adds nullable `media_files.deleted_at` and an index on
  `(user_id, deleted_at)`. The v1→2 blob migration is unchanged; v2/v3 companions gain the
  column additively (`ALTER TABLE` plus applying `create_all` for later tables) and are
  stamped 4. `MEDIA_BLOB_SCHEMA_VERSION` stays 2; the main library schema stays 40 and
  gets no Alembic revision. `media-index.csv` and backup merge rows carry `deleted_at`.
- Active reads (`list_metadata`, `get_metadata`, list counts, detail, tag counts,
  rename/delete tag, edit/bulk tag) filter `deleted_at IS NULL`. Bin reads filter
  `IS NOT NULL`, order by `deleted_at`, and expose `deleted` as a sort.
- `GET /v1/media?deleted=true` lists the bin and always returns `recycled_count`.
  `GET /v1/media/{id}?include_deleted=true` lets the bin Details pane load a frozen row.
  `MediaOut` carries nullable `deleted_at`.
- `GET /v1/media/{id}/content` intentionally serves a recycled row until it is purged, so
  bin thumbnails, hover previews, Details images, and a note that races a soft delete keep
  rendering. Only purge removes content.

### Operations

- `DELETE /v1/media/{id}`, `POST /v1/media/bulk-delete`, and `POST /v1/media/delete-unused`
  soft-delete only active, unused rows. They set `deleted_at`, keep tags and blobs, and do
  not touch note text. An in-use row still returns 409; an id already in the bin is
  reported as missing by the bulk endpoints.
- Batch bin routes avoid a per-item round trip:
  `POST /v1/media/restore` → `{restored, missing}`,
  `POST /v1/media/purge` → `{purged, in_use, missing}`, and
  `POST /v1/media/recycle/empty` → `{purged, in_use}`. Details actions call the batch
  route with one id.
- Restore clears `deleted_at`; tags and blobs were never removed. Purge accepts recycled
  rows only, re-checks note usage immediately before deleting, hard-deletes the row and its
  tags, then releases blob references through the existing reference-counted release.
  In-use recycled rows stay in the bin. Empty does the same for every unreferenced
  recycled row. There is no automatic expiry.
- Re-uploading identical bytes whose row is in the bin restores that row, because the
  `(user_id, sha256)` unique key prevents a second row; tags and bytes are preserved.
- Tags on recycled rows are frozen: active tag counts and rename/delete ignore them, and
  the bin has no edit-tag UI. Restoring makes them editable again.
- Backup snapshots and portable copies include recycled rows and their blobs.
  `merge_media_databases` lets the later snapshot win for `original_name`, `storage_name`,
  and `deleted_at`, so a delete/restore during backup is preserved. A row purged between
  two snapshots can still reappear in that point-in-time backup; this is accepted rather
  than adding tombstones.

### UI and events

- The toolbar gains **Library | Recycle Bin (N)**. Entering the bin resets selection,
  paging, detail, hover, menu and dialog state, tag/usage/kind filters, and sort; it sorts
  by Deleted, descending. Leaving sorts by Created, descending. The profile normalizer
  never restores a stored `deleted` sort into the active view.
- The bin keeps type tabs, name/tag search, list/grid, sort, page size, and Refresh. It
  hides the usage filter, tag pane, Delete unused, rename, and tag editing. It shows
  **Restore**, **Delete permanently…**, and **Empty Recycle Bin…**; the row/tile action
  becomes Restore, the Created column becomes Deleted, and the grid badge reads **In
  Recycle Bin**. A multi-selection in Details offers Restore selected and Delete
  permanently for unused rows.
- `media.changed` keeps its `deleted` flag meaning **permanently gone**: soft delete and
  restore emit `deleted: false`; purge and Empty emit `true`. `MediaContext` only marks
  ids permanently deleted and clears the thumbnail cache on `true`, so bin content remains
  fetchable.
- Deleting unused uses the same confirmation and moves the matching unused scope to the
  bin; its label is **Move unused to Recycle Bin (N)**.

## Consequences

- Cancel is authoritative because the action runs only after the dialog's confirm button,
  never from a native prompt. Delete/Backspace follows the same path.
- A mistaken delete is recoverable until the user purges or empties the bin. Recycled
  images continue to use space and remain restorable; the bin count is explicit.
- The companion schema moves to 4. Older apps refuse a v4 companion, while this version
  upgrades v1–v3 additively. Restoring from a backup written before this change leaves
  every row active.
- The purge usage check is a cross-database read followed by a companion write. A note
  save can still add a reference in that window; the residual race is documented, and
  Restore is the recovery path.
- Locking tags out of the bin avoids recycled tags leaking into active counts and avoids
  editing content the user can no longer see in the library. Automatic bin expiry, a
  separate recycle-bin panel, tag management in the bin, and media bytes in CSV/JSON export
  remain out of scope.
