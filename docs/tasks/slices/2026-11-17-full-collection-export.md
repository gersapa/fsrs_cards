---
title: "Full collection export/import (.fsz)"
summary: "Add a media-inclusive section-based .fsz collection archive with full and fresh modes, restore/merge import, and media descriptions."
status: "Delivered"
date: "2026-11-17"
adrs: "0151"
schema: "44"
---

# Full collection export/import (.fsz)

## Objective

Add a single portable collection archive that preserves the whole collection (including
media) for archival and moving to another install, and a fresh-copy variant that strips all
repetition data for handing the content to someone else.

## Requirement IDs / ADRs

ADR 0151; amends ADRs 0011, 0052, 0053, 0054, 0055, 0105, 0115, 0116, 0125, 0129 and 0134.

## In scope

- `.fsz` ZIP format with `manifest.json`, chunked section files and content-addressed media.
- Full and fresh export modes; referenced media included by default with an exclude option.
- Restore (empty library, full fidelity) and merge (content-only) import.
- Media `description` column (companion schema 6), API and Media Library editing.
- Transfer panel export/import UI, streamed file save, progress and cancel.
- ADR, help, architecture, product brief and generated docs.

## Out of scope

- Anki `.apkg`/`.colpkg`.
- Unreferenced media, encryption, identity rows, tokens, backup settings, derived indexes.
- Main-library schema or Alembic changes.
- Media description search.

## Acceptance criteria

- A full `.fsz` restores every included section, media bytes, media tags and descriptions,
  with scheduling state, logs and internal IDs intact.
- A fresh `.fsz` restores notes, note types, decks, tags and media as new cards with default
  presets and settings, and no repetition data.
- Merge adds content, creates fresh cards, dedupes media by SHA-256 and recomputes hashes on
  UUID remaps.
- Corrupt, oversized, unsafe or newer-version archives are rejected before any write.
- The archive never contains user identity, credentials, tokens or derived indexes.
- Progress and cancel work for export and import; the UI streams to a picked file.

## Verification

- Backend unit, integration, media migration and architecture suites.
- OpenAPI export, client generation and client tests.
- Workbench typecheck, Vitest, build and Playwright `.fsz` flow.
- `pnpm docs:generate`, `pnpm docs:check`, documentation test.

## Status

Delivered.

## Outcome

- The `.fsz` format is implemented as a section-based ZIP: `manifest.json`, chunked
  `sections/*.json`, and content-addressed `media/<sha256>.<ext>`. Export builds to a
  temp archive with progress and cancel, then streams it; the workbench writes it to a
  file picked with the File System Access API and falls back to a Blob download.
- `mode=full` writes every non-secret table plus referenced media. `mode=fresh` writes
  note types, decks, tags, active notes, cards as new, and referenced media, with default
  presets/settings. `PRIVATE_OR_DERIVED` excludes identity, tokens, backup settings,
  metadata rows, and derived indexes.
- Restore validates the manifest, checksums, duplicate IDs, paths, and media before one
  main-library transaction; it preserves internal IDs and media UUIDs. Merge is
  content-only, dedupes media by SHA-256, remaps collisions, and recomputes content
  hashes through the existing `import_notes` engine.
- Media gains a nullable `description` (companion schema 6) with an editable Media Library
  dialog; the archive carries descriptions, tags, and original names.
- The Transfer panel has Full collection (.fsz) export and import blocks with the reused
  `.fszc` progress bar and Cancel.

## Verification

- Backend full suite: passed (`uv run pytest`).
- Scoped suites: `tests/unit/import_export`, `tests/integration/transfer`,
  `tests/integration/media`, `tests/architecture` passed.
- `uv run ruff check .`: clean. `uv run mypy src`: 220 files, no issues.
- OpenAPI export and client generation rerun; `pnpm client:typecheck` and
  `pnpm client:test` passed (49 tests).
- `pnpm workbench:typecheck`, full `pnpm workbench:test`, and `pnpm workbench:build`
  passed.
- `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/transfer-fsz.spec.ts`
  passed (1 test).
- `pnpm docs:generate`, `pnpm docs:check`, and the documentation/ownership architecture
  tests passed.
- Not run: PostgreSQL integration suite (no main schema change), desktop packaging
  (no desktop changes).

## Follow-up (2026-11-18)

A real 594-note, 847-media archive exposed three restore/merge defects, now fixed and
covered:

- Merge re-validated stored Multiple Choice text as if it were CSV (`choice field 1 must
  begin with 'a'`). Library JSON and `.fsz` now pass `stored_choices=True` through
  `import_notes`, so already-normalized values are accepted; CSV, Notes JSON, and `.fszc`
  keep strict prefix checking.
- Restore hit `card_definitions` unique-key collisions after template edits: the archive
  held soft-deleted definitions for the same note/template/ordinal. Restore now keeps one
  definition per key (active first, then newest) and drops dependent session items,
  presentations/options, card actions, and plan rows that referenced the dropped cards.
- Extras insertion left `UtcDateTime` values as strings because the type-decorator's
  `python_type` is `object`; the codec now walks `impl` to find the real Python type.
- The v2 deck conversion forced `deleted_at = None`, resurrecting soft-deleted decks after a
  restore. Deck deletion is now preserved, so the restored tree matches the source.
- Import/export progress could stay at the last server phase because the response completed
  before a final poll; the panel now marks the bar done from the result and tracks the
  snapshot total while running.

The full archive now restores (594 notes, 597 cards, 195 logs, 847 media, 0 errors) and
merges its 156 active notes with media (0 errors). Merge reports how many soft-deleted notes
it skipped and the panel shows warnings. Regression tests:
`test_merge_accepts_stored_field_based_choices` and
`test_unique_definitions_prefers_active_then_newest`.
