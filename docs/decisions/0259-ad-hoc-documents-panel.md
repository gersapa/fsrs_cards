---
title: "0259 — Ad hoc Documents panel"
summary: "Documents are a standalone user-scoped Markdown entity with its own panel tab, explicit Save, and delete into the Recycle Bin; they are not notes or cards and carry no scheduling."
status: "Accepted"
date: "2026-12-14"
---

# 0259 — Ad hoc Documents panel

- **Status:** Accepted
- **Date:** 2026-12-14
- **Related:** ADR 0047 (content Recycle Bin), ADR 0091 (event bus),
  ADR 0126 (Markdown field editor), ADR 0247 (app default card stylesheet),
  ADR 0258 (selection capture for Quick Note).

## Context

The product is card-only and the brief keeps incremental reading, articles,
extracts, and reading schedules out of scope. A separate discussion proposed an
Article entity with its own resurfacing scheduler, independent of FSRS. That
scheduling needs its own design and ADR: FSRS-6 grades recall, and reading a
document is not a recall grade.

Before any scheduling, there is a smaller need: a place to write and keep
plain documents that is independent of notes and cards. A note is a container
whose note type and templates generate cards; a document has no fields, no
templates, no cards, and no schedule state. Authoring it must stay editable
after the first paste.

## Decision

### A standalone entity, not a note or a card

`documents` is a user-scoped table with `document_id`, `user_id`, `title`,
`body` (Markdown), `deleted_at`, `created_at`, and `updated_at`. It has no
note type, deck, tags, FSRS card, review log, preset, or scheduling columns. It
is not exposed to retrieval, the assistant read tools, or import/export
formats. Database backups include it because they copy the library.

### One document per panel, explicit Save

The Documents panel is a registered workbench panel (`panels/documents/`). Its
config carries the `documentId`; several tabs/splits may show different
documents at once. `New document` and `Open document…` are command-palette
commands; opening an already-open document focuses its panel instead of
duplicating it. The title input and body Markdown editor are controlled; changes
stay local until **Save** (or Ctrl/Cmd+S), and an unsaved-changes marker shows
the dirty state. Pasted HTML is converted through `pastedHtmlToMarkdown` like
card fields; pasted files/media are ignored in this slice.

The body renders through the same sanitized Markdown path as card fields
(`CardMarkdown`), with no custom per-document CSS in this slice.

### Soft delete into the content Recycle Bin

Deleting a document sets `deleted_at` and closes its panel tab. The existing
Recycle Bin lists it under a Documents filter alongside notes and cards, and
restores it (clears `deleted_at`) or permanently purges it (hard delete).
Emptying the bin purges deleted documents too. No scheduling, search, media,
or export behavior is added.

## Consequences

- Schema version 69 (`0072_documents`); the migration creates and drops the
  table and indexes.
- The Recycle Bin contract gains the `document` kind, nullable note/card
  columns on entries, a `documents` count, document restore/purge endpoints,
  and `documents_purged` on empty. Existing note/card behavior is unchanged.
- Scheduling, extracts, reading sessions, search/retrieval, and export of
  documents remain out of scope. Any resurfacing scheduler must be a separate
  design that does not reuse FSRS presets, review logs, or optimizer data.
