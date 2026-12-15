---
title: "0260 — Document metadata fields"
summary: "Documents gain derived title, context, Markdown summary, source, and document-owned tags with shared note tag canonicalization and suggestions; body stays body; schema 70."
status: "Accepted"
date: "2026-12-14"
---

# 0260 — Document metadata fields

- **Status:** Accepted
- **Date:** 2026-12-14
- **Related:** ADR 0259 (ad hoc Documents panel), ADR 0047 (content Recycle Bin),
  ADR 0126 (Markdown field editor).

## Context

ADR 0259 delivered a standalone Documents entity with only `title` and Markdown
`body`. A document library needs enough metadata to describe why a document was
kept and to find it later without turning documents into notes, cards, or
scheduled reading items. The existing `body` name is kept in the schema, API, and
UI; it is not renamed to `content`.

## Decision

### Metadata fields

Each document carries, in addition to `title` and Markdown `body`:

- `context` — optional plain text describing why the document was added (at most
  2,000 characters).
- `summary` — optional Markdown summary (at most 20,000 characters), rendered
  through the same sanitized `CardMarkdown` path as the body.
- `source` — optional free text such as a URL, book, or citation (at most 2,000
  characters).
- `tags` — optional document-owned tags stored in `document_tags`, at most 100
  tags per document, 512 characters per tag, and 64 KiB of tags in total.

`body` remains `body` everywhere. Validation failures raise the existing 422
document error. The list payload returned for the picker adds `context` and
`tags`; `body`, `summary`, and `source` remain out of the list payload.

### Derived title, filled once

When the title is empty and the body changes in the editor, the workbench fills
the title from the first non-empty body line with visible text, stripping
Markdown heading, quote, list, emphasis, code, and link syntax and truncating at
200 characters on a word boundary. A non-empty title is never overwritten and
remains freely editable. Derivation is a UI convenience only; the backend does
not derive titles.

### Summary collapse

In Preview mode the summary sits above the rendered body inside a container
limited to three visible lines; a Show more / Show less toggle appears when the
summary overflows. The collapse state is local UI state and is not persisted.

### Document-owned tags with note-tag suggestions

Tags are document-owned rows in `document_tags` (`user_id`, `document_id`,
`tag`). They share the note-tag canonicalization rule (trim, NFC-normalize,
lowercase, deduplicate, sort) through the shared helper in
`shared/tags.py`, but they are not rows in `tags` or `note_tags` and never
change note tag counts or the tag sidebar. The document Tags field suggests
existing note tags via `GET /v1/tags`; clicking a suggestion only edits the
document's tag text. The Open document picker shows tag chips and filters the
loaded list locally by one tag. No tag writes, text search, or new query
contract are added.

### Recycle Bin

Soft delete and restore preserve the document row and its tags. Purging a
document explicitly deletes its `document_tags` rows in the same transaction
before removing the document row, independent of SQLite foreign-key pragmas.

## Consequences

- Migration `0073_document_details` adds the three columns and the
  `document_tags` table and bumps `library_meta.schema_version` from 69 to 70;
  `EXPECTED_SCHEMA_VERSION` becomes 70 and `EXPECTED_ALEMBIC_REVISION` becomes
  `0073_document_details`.
- The OpenAPI contract and generated client types add the metadata fields to
  document create/update/out payloads and `context`/`tags` to the summary.
- Scheduling, reading sessions, extracts, full-text or semantic search, export,
  and note/card links remain out of scope.
