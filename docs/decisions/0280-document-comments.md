---
title: "0280 — Document comments in a floating reading window"
summary: "Documents gain an auto-saved Markdown comments field after Summary; Preview opens comments in a non-modal floating window from its context menu or toolbar; schema 73."
status: "Accepted"
date: "2026-12-25"
---

# 0280 — Document comments in a floating reading window

- **Status:** Accepted
- **Date:** 2026-12-25
- **Related:** ADR 0259 (ad hoc Documents panel), ADR 0260 (document metadata),
  ADR 0270 (document editor parity), ADR 0274 (caret edits and undo), ADR 0127
  (floating preview windows).

## Context

Documents carry `title`, Markdown `body`, plain-text `context` and `source`,
Markdown `summary`, a folder, and document-owned tags. A reader wants to write
free-form Markdown commentary while reading a rendered document in Preview,
without leaving the article or polluting the reading page with comment text.
The field is named `comments` (label **Comments**) to match the request and to
stay distinct from Summary and from the app's note/card vocabulary.

## Decision

### Field and storage

- `documents.comments` is optional Markdown, default `""`, at most 50,000
  characters (`COMMENTS_MAX_LENGTH`), validated through the existing document
  validation path with a 422 response.
- In the field order it follows Summary: Context → Source → Folder → Tags →
  Summary → Comments. The API create/update/document payloads add `comments`
  after `summary`; `DocumentSummaryOut` (the document list payload) excludes it,
  as it excludes `body`, `summary`, and `source`.
- Comments remain document-only metadata: not notes, cards, scheduling state,
  search, retrieval, or import/export rows. Backups and Recycle Bin restore
  carry the column with the document row automatically.

### Preview and floating window

- Preview does not render Comments inline; it stays a clean article.
- While reading, the article right-click context menu offers **Open comments**
  (selection format menu, caret symbol menu, and a Preview-area menu for clicks
  CardMarkdown does not claim). A small **Comments** toolbar toggle is visible
  in Preview for discoverability.
- Comments open in a small, non-modal, draggable and corner-resizable
  `FloatingWindow` containing a Markdown field editor. Its position and size are
  remembered as profile-scoped UI state (not library data). The article remains
  scrollable and selectable, and Escape/Ctrl/Cmd+W close the topmost window
  through the shared floating-window stack.
- Edit mode keeps the Comments Markdown field inside Details after Summary.
  Switching from Preview to Edit or changing documents closes the window.

### Auto-save

- Editing Comments in either place auto-saves through
  `PATCH /v1/documents/{id}` with only `{ comments }`: changes are debounced
  (~500 ms), coalesced to the latest text, and written serially. Pending text
  is flushed when the window closes, Preview exits, the document switches, or
  the panel unmounts. An explicit **Save**/Ctrl/Cmd+S awaits the pending comment
  write and includes Comments in its full document update.
- A failed auto-save keeps the draft, surfaces the existing panel error banner,
  and retries on the next edit/flush. Comments participate in the normal dirty
  comparison and Save button.

## Consequences

- Migration `0076_document_comments` adds the column and bumps
  `library_meta.schema_version` from 72 to 73; `EXPECTED_SCHEMA_VERSION` becomes
  73 and `EXPECTED_ALEMBIC_REVISION` becomes `0076_document_comments`.
- The OpenAPI snapshot and generated client types add `comments` to document
  create/update/output schemas.
- Tests cover API round-trip and limit validation, migration upgrade/downgrade,
  context-menu activation, floating-window editing, auto-save flushing, and the
  edit-mode field order after Summary.
