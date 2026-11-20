---
title: "0125 — FSZC container import for the UWorld note type"
summary: "The standard import formats (CSV/TSV, Notes JSON, Library JSON) deliberately carry no media bytes: an image is a media: reference, and a file without the…"
status: "Accepted"
date: "2026-11-12"
---

# 0125 — FSZC container import for the UWorld note type

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amended:** 2026-11-19 — the v2 contract, embedded note type, required GUID/question_id, and app export are defined by ADR 0157; v1 containers are rejected.
- **Amends:** ADR 0011, ADR 0052, ADR 0105, ADR 0116

## Context

The standard import formats (CSV/TSV, Notes JSON, Library JSON) deliberately carry no media
bytes: an image is a `media:<uuid>` reference, and a file without the companion store
renders the alt-text fallback (ADR 0105/0116). That is correct for general transfer, but a
UWorld question block is mostly screenshots. Rebuilding those references by hand is not
practical, and a plain Library JSON export is too heavy and too broad for importing a single
question or a block of questions.

The owner keeps a per-user custom clone of the Multiple Choice note type named “Uworld
tests”. A specialized import should populate it from a small, self-contained archive while
preserving the library's existing identity, deduplication, validation, and transaction
rules.

## Decision

### Container

- The specialized format is `.fszc` (“FSRS card zipped container”), a ZIP with
  `manifest.json`, `records/*.json`, and `media/*`. There is one format; a single-record
  container is N = 1, and the same reader accepts a block of records.
- A single optional top-level folder is stripped after validation, so a ZIP produced by
  “Send to → Compressed folder” works. Mixed roots are refused.
- `manifest.json` declares `format: "fsrs-cards-container"`, `format_version: 1`, a
  `note_type` hint (key or display name), `record_count`, and a `media` list with each
  path, SHA-256, and optional size/MIME hints. Unknown manifest keys are warnings.
- Each record carries `fields` (names must exist on the target note type), optional
  `guid`/`source_id`, tags, priority, retention, revision, and content hash. The first field
  is required.
- An explicit `guid` wins; otherwise `source_id` derives `uworld:<source_id>`. Without
  either, the existing first-field matching applies. This makes re-imports updates rather
  than duplicates.
- Field text uses `asset:<container-path>` for media. Import rewrites each placeholder to
  the canonical `media:<uuid>` after the bytes are ingested. `media:<filename>` is never a
  valid container reference because `media:` is the library's UUID namespace.
- Multiple Choice values follow the existing canonical form: `choice_1`…`choice_8` with
  letter-prefixed cells, `correct` as `(b)` (or `(b)(c)`), and plain `explanation` text.

### Target note type

- The import targets an existing **Multiple Choice** note type, typically the user's custom
  “Uworld tests” clone. No built-in type is seeded and no note type is created
  automatically.
- The request sends the resolved note-type key; the manifest hint only preselects it. The
  preview lists Multiple Choice candidates, marks the hint match, and shows field mismatches
  before anything is written.
- Field names must match the live type. A renamed field is a per-record `invalid_note`
  error, not a silent drop.

### Media ingestion

- Media entries are read as raw bytes from the ZIP; they are never base64-encoded, extracted
  to disk, re-encoded, or stored as part of the container. The ZIP is transport only.
- Bytes go through `MediaService.import_many`, which computes the SHA-256, deduplicates
  against the per-user `(user_id, sha256)` row, restores a Recycle Bin row when its bytes
  are re-imported, writes content-addressed blobs, and refreshes `media-index.csv` once per
  batch. A container is batched (100 assets or 64 MiB) so memory stays bounded.
- The repository gains `add_many`, which loads the taken storage-name set once instead of
  once per image. `MediaService.upload` keeps its existing behavior as the one-item path.
- Unreferenced media listed in the manifest is a warning and is not imported. A record that
  references a missing, unlisted, oversized, malformed, or checksum-mismatched asset is
  skipped with an error; other records still import.

### Safety and limits

- Entries are allow-listed (`manifest.json`, `records/<name>.json`, `media/<name>`).
  Directory entries and `__MACOSX`/`.DS_Store` are ignored. Unknown paths are warnings and
  still count toward the caps.
- Refused: absolute paths, `..`, backslashes, NUL, drive-like names, duplicate entries,
  encrypted entries (traditional or strong), and compression other than store or deflate.
- Caps: 256 MiB archive, 1 GiB uncompressed, 10,000 entries, 5,000 records, 1 MiB manifest
  and record JSON, 10 MiB per image (the existing media cap), and a 1,000:1 per-entry
  compression ratio. A `record_count` mismatch refuses the container.
- Container-level problems return `422 container_format_error` or
  `422 unsupported_container_version`; oversize returns `413 container_too_large`. No
  traceback or filesystem path is exposed.

### Contract and UI

- `POST /v1/import/fszc/inspect` (multipart) returns a read-only preview;
  `POST /v1/import/fszc` (multipart file plus a JSON `options` form field) imports. One file
  per request; the workbench sequences a multi-file selection and aggregates the reports.
- The response is the existing `ImportReportOut` with `format: "fszc"` and counts for
  records and media added/reused/restored/invalid.
- The Transfer panel gains **Standard** and **Specialized** modes. Standard keeps the
  existing Import/Export tabs. Specialized is import-only and targets the Multiple Choice
  type.
- Two profile-local separator preferences live in Settings → Data & backups → Transfer:
  import defaults to Guess (so comma and tab files keep working), and standard export
  defaults to Tab. Comma/semicolon/pipe/colon/space are also available, and each action can
  override them. They do not change the API contract or the database.
- No main-schema or media-companion schema change: main schema stays 40 and the media
  companion stays 4.

## Consequences

- The media-free guarantee now has one explicit exception: the specialized import. Standard
  CSV/TSV/Notes JSON/Library JSON exports remain media-free, and `.fszc` is not a backup
  format.
- Re-importing the same container updates notes and reuses blobs. Changing a `source_id`
  creates a new note; changing a note-type field name breaks mapping until the container or
  the type is corrected.
- Records are imported with the existing partial-success model: a bad record is reported
  and skipped, valid records commit in chunks of 200. Media referenced only by rejected
  records can become unused; the Media Library shows that and the Recycle Bin/sweep handle
  cleanup.
- The format is one-way in this slice. A writer can be added later without changing the
  reader contract.
- Preview and import each upload the file, matching the existing inspect-then-import
  pattern. Very large hosted containers may later need a staged preview token.
- There is no per-record progress or cancellation; the UI shows a file counter and the
  aggregate report.
