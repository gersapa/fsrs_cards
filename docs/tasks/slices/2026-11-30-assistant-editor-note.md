---
title: "Assistant reads the note open in the Notes editor"
summary: "Consent-gated get_editing_note reads the saved note open in Notes, including its field names and dirty flag, and drafts an AI Inbox update confined to that note."
status: "Delivered"
date: "2026-11-30"
adrs: "0224"
---

# Assistant reads the note open in the Notes editor

## Objective

Let a learner who is editing a note in the Notes panel ask the assistant about it — for
example, "append this explanation to the AI Note field" — without first selecting it in
Browse or opening it in Review. The assistant reads the saved note on demand and drafts the
field change for human approval.

## Changes

- **Scope:** `shell/editingNoteScope.ts` publishes an `EditingNoteSubject` (note ID, draft
  note type, real field names, label, dirty flag) with an owner token.
- **Editor:** `NoteEditor` publishes the subject only when hosted by the Notes panel, the
  pane is active, a saved note is open in edit mode, and the editor is not on a new note.
  The Browser's embedded editor and the floating card window do not publish.
- **Tool:** `shell/assistant.ts` adds `get_editing_note`, returns the note type, field
  names, saved fields, and tags, and includes a save-first warning when the editor is
  dirty. The tool is advertised only under `library-read`; the receipt names the read.
- **Writes:** the assistant's `propose_updates` wrapper confines the draft to the open note
  with a one-note selection scope. Nothing is written directly; the change waits in the AI
  Inbox and approval uses the existing diff, `content_hash` CAS, and undo path.
- **Tests:** unit coverage for the tool schema, bounds, dirty warning, no-note error, and
  scope owner isolation; Playwright coverage for editing a `basic_user_ai_note` note and
  verifying the drafted `AI Note` proposal.
- **Docs:** ADR 0224; architecture, help, testing, product brief, and roadmaps.

## Not in this slice

- No direct write or auto-approval; every change waits in the AI Inbox.
- No editor context from the Browser's embedded card editor or the floating card window.
- Unsaved notes are not read; the assistant asks the learner to save first.

## Verification

- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/assistant.test.ts tests/editingNoteScope.test.ts` passes.
- `pnpm workbench:typecheck` passes.
- `UV_NO_SYNC=1 pnpm --filter @fsrs-cards/workbench exec playwright test e2e/assistant-chat.spec.ts` passes.
- `pnpm ci:frontend`, `pnpm docs:check`, and the backend documentation test pass.
