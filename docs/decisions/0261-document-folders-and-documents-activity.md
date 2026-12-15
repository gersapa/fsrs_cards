---
title: "0261 — Document folders and Documents activity"
summary: "Documents gain an independent folder tree (not decks), a Documents activity with Read/New/Open/Browser sidebar actions, and shell-only placeholder panels for reading and browsing; schema 71."
status: "Accepted"
date: "2026-12-14"
---

# 0261 — Document folders and Documents activity

- **Status:** Accepted
- **Date:** 2026-12-14
- **Related:** ADR 0259 (ad hoc Documents panel), ADR 0260 (document metadata),
  ADR 0047 (content Recycle Bin), ADR 0091 (event bus).

## Context

Documents are standalone Markdown entities reachable only from the command palette
or an open tab. Navigating a document library needs a subject hierarchy like the deck
tree, without mixing documents into decks (decks carry scheduling presets, limits,
queues, and export semantics that documents do not have). The workbench also needs a
Documents activity so these actions live in the primary collapsible sidebar.

## Decision

### Independent folder tree, never decks

`document_folders` is a user-scoped tree owned by the documents module
(`folder_id`, `user_id`, `parent_id`, `name`, `position`, timestamps). It mirrors the
deck tree’s navigation and organize behavior (nested rows, sibling position order,
rename, move, cycle prevention) but never shares rows, queries, or lifecycles with
`decks`. A document carries a nullable `folder_id`; `null` means unfiled. Folders are
created manually; no deck-mirroring or sync helper reads deck tables.

Deleting a folder is structural and lossless: its child folders and contained
documents move to the folder’s parent (or top level) and the folder row is removed.
Folders are not sent to the Recycle Bin.

### Documents activity and sidebar

The fixed ActivityBar gains a Documents icon with the usual primary-sidebar behavior
(open, collapse, resize, persisted width). The Documents contextual sidebar has a
title, `?` Help button, and options menu (`New folder`, `Organize folders`), followed
by actions in this order:

1. **Read documents** — opens a shell-only placeholder panel. A later slice designs
   the summary page and reading scheduler; no reading state or backend is added here.
2. **New document** — creates a document in the selected folder (or unfiled) and
   opens its panel.
3. **Open documents…** — opens the existing document picker dialog.
4. **Document browser** — opens a shell-only placeholder panel for the planned simpler
   document browser.

Below the actions, the sidebar shows a folders-only tree with an **All documents**
root row and a document list for the selected folder. Selecting a folder lists its
direct documents; selecting **All documents** lists every active document and marks
unfiled ones. Clicking a document opens or focuses its panel. **Organize folders**
enables dragging documents onto folders or **All documents** (to unfile) and dragging
folders to reparent them, plus folder context-menu actions for new subfolder, rename,
move to a folder/top level, and delete. The Documents panel Details section also has
a **Folder** selector so documents can be assigned without dragging.

### Data contract

`GET/POST /v1/document-folders` and `PATCH/DELETE /v1/document-folders/{folder_id}`
provide folder CRUD and moves. Document create/update payloads accept `folder_id`
(explicit `null` unfiles; omission leaves it unchanged), and document out/summary
payloads return `folder_id`.

## Consequences

- Migration `0074_document_folders` adds `document_folders` and nullable
  `documents.folder_id` (FK `ON DELETE SET NULL`) and bumps
  `library_meta.schema_version` from 70 to 71; `EXPECTED_SCHEMA_VERSION` becomes 71
  and `EXPECTED_ALEMBIC_REVISION` becomes `0074_document_folders`.
- The OpenAPI contract and generated client add folder operations and `folder_id`.
- Document reading schedules, summaries, a real document browser, folder recycling,
  and deck-to-folder synchronization remain out of scope.
