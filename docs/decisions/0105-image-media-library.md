---
title: "0105 — Image media library, companion store, and `media:` references"
summary: "ADR 0011 and ADR 0052 deferred Anki .apkg/.colpkg and media files; ADR 0058 allowed only absolute https: images in card fields. The owner now wants PNG, JPEG,…"
status: "Accepted"
date: "2026-11-09"
---

# 0105 — Image media library, companion store, and `media:` references

- **Status:** Accepted
- **Date:** 2026-11-09
- **Amends:** ADR 0011, ADR 0052, ADR 0058

## Context

ADR 0011 and ADR 0052 deferred Anki `.apkg`/`.colpkg` and media files; ADR 0058 allowed
only absolute `https:` images in card fields. The owner now wants PNG, JPEG, and WebP images
to be normal card content. Audio is defined later.

Two constraints shape the design. First, card media must not bloat the main library file:
content and scheduling stay small while images grow independently. Second, both desktop
backup/restore and the "copy the library" story must keep images. Anki's model — a flat
`collection.media/` folder referenced by bare filenames — was rejected: a side folder falls
outside the SQLite snapshot, bare filenames require rewriting every field on rename, and
hosted users would collide in one namespace.

## Decision

### Companion store

- Media metadata and bytes live in a companion SQLite database, `library.media.sqlite`,
  beside `library.sqlite`. The main database keeps only the `media:<uuid>` text reference;
  its schema stays at 35.
- The companion has its own separately versioned schema (`media_meta.schema_version = 1`)
  with `media_files`: `media_id`, `user_id`, `sha256`, `mime_type`, `original_name`,
  `byte_size`, `width`, `height`, `content` (BLOB), and `created_at`. The unique
  `(user_id, sha256)` pair deduplicates identical bytes per user.
- `ensure_media_schema` creates the tables idempotently, records the owning main
  `library_id`, and refuses a newer schema or a companion copied from another library. The
  companion is not part of the main Alembic chain because it is a separate store.
- `MEDIA_DATABASE_URL` can point the store at another database. Otherwise SQLite derives
  the companion file; PostgreSQL uses the main database with the same store schema.
- The companion cannot enforce a foreign key to `users` across databases; every query is
  user-scoped, and the content service checks references before deletion.

### References

- Fields reference images as `![alt](media:<uuid>)`; raw `<img src="media:<uuid>">` is also
  accepted by the existing safe-HTML subset. The identifier is stable across renames and
  note-type conversion, and one image may be referenced from many notes.
- The renderer resolves `media:` only for image `src`; external images remain
  `https:`-only. The reference text participates in `notes.content_hash` like any other
  field text; the bytes do not.

### Editor and manager

- The note editor uploads images from a file picker, clipboard paste, or drop onto a
  field. Uploads insert the Markdown reference at the captured selection; if the field
  changed during the upload, the reference is appended instead of corrupting a stale range.
- Remote `https:` images keep a separate **Image from URL** action.
- A **Media** panel lists every image with its thumbnail, original name, dimensions, size,
  and the number of live notes that reference it. Per-row delete is disabled while the
  image is used; **Delete unused** removes only unreferenced rows after confirmation.

### Validation and serving

- PNG, JPEG, and WebP are accepted up to 10 MB. The server sniffs signatures and reads
  dimensions from PNG IHDR, JPEG SOF markers, or the WebP VP8/VP8L/VP8X chunk; the
  multipart content type is ignored. GIF, SVG, other formats, malformed headers, zero
  dimensions, and more than 50 megapixels are rejected.
- `GET /v1/media/{id}/content` is user-scoped and returns the stored bytes with an ETag,
  `Cache-Control: private, max-age=0, must-revalidate`, and
  `X-Content-Type-Options: nosniff`. The workbench fetches bytes through the authenticated
  API client and renders a `blob:` URL because `<img>` cannot send the bearer token.

### Backups and restore

- Every SQLite snapshot now writes a paired media file with the same stem
  (`library-YYYYMMDD-HHMMSS-<reason>.media.sqlite`). Retention prunes the pair. The main
  database is snapshotted first, then the companion, so a race can leave extra media but
  not a missing blob for a new upload.
- Desktop restore validates the main snapshot and, when present, the paired media snapshot;
  rollback keeps and restores both file sets. A pre-media snapshot restores the main library
  and leaves the current companion untouched.
- Hosted PostgreSQL keeps media in the same database (or a configured media database);
  `pg_dump` covers it. Media bytes are not part of the native JSON/CSV export in this slice.

## Consequences

- The main library stays small and routine backups of content remain fast; the media pair
  carries image bytes.
- A library copied without its companion still opens, and every image renders the
  `[alt]` fallback.
- Media deletion is the sole hard-delete exception: a row is removed only when no live note
  references it. Soft-deleted notes do not protect media.
- The two SQLite files commit separately. A crash can leave an orphan image (shown as
  unused), and a note save racing an unused-image delete has a small window. Hosted
  PostgreSQL can keep both tables in one database.
- Audio/video, GIF/SVG, image occlusion, `.apkg`, media bytes in JSON/CSV export, sync,
  server thumbnails, and EXIF stripping remain out of scope.
