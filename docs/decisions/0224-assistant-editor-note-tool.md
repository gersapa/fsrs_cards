---
title: "0224 — Assistant reads the open note in the Notes editor on demand"
summary: "Consent-gated get_editing_note reads the note open in Notes, including its field names and unsaved flag, and lets the assistant draft an AI Inbox update confined to that note."
status: "Accepted"
date: "2026-11-30"
---

# 0224 — Assistant reads the open note in the Notes editor on demand

- **Status:** Accepted
- **Date:** 2026-11-30
- **Related:** 0042 (library read tools), 0059 (capability broker and consent), 0060
  (AI Inbox and proposals), 0222 (on-demand review-card read).

## Context

ADR 0222 added an on-demand `get_current_card` read for the card showing in Review. A
learner who moves to the Notes editor has no equivalent context: asking the assistant to
"append this to the AI Note field" returns "No card is open" and the assistant cannot
discover the note's real fields. The write path already exists — `propose_updates` drafts
field changes for the AI Inbox under the `library-propose` consent — but it needs the note
ID, the note type's field names, and the current saved values.

Reading the editor's unsaved draft is not safe for proposals: approval revalidates against
the saved note, and the note type or field may not exist until the learner saves.

## Decision

### Publish the open note from the Notes panel

The Notes panel publishes an `EditingNoteSubject` to
`apps/workbench/src/shell/editingNoteScope.ts` while a saved note is open in edit mode and
the assistant context is enabled; a visible but unfocused pane still counts:

- note ID;
- draft note type key and name;
- the type's real field names, including `AI Note` for
  `basic_user_ai_note`;
- a label for receipts;
- a `dirty` flag from the editor's existing unsaved-changes check.

An owner token makes cleanup safe with two panes. The subject is a live shell scope, not
an event payload, and is never stored on a chat turn. The Browser's embedded editor and
the floating card window do not publish; the Notes panel is the only host.

### Read the note on demand

Add `get_editing_note` to the read-tool surface. It is client-only, advertised only under
`library-read`, and returns the subject plus the saved note fetched by ID at call time
(fields, tags, cards), bounded like `get_note`. When `dirty` is true it also returns a
warning and the assistant asks the learner to save before proposing. When no saved note is
open it returns a data error. The receipt names the read.

### Confine the update to the open note

The assistant's `propose_updates` wrapper uses `{note_ids: [editingNoteId], query: ""}` as
the selection scope when an editing note is captured, even if a Browse selection is also
attached. The server therefore validates and applies the draft only to the open note.
Nothing is written by the tool; the change waits in the AI Inbox for human approval.

## Consequences

- A learner can edit a note in the Notes panel and ask the assistant to append text to a
  real field such as `AI Note`. After saving, the assistant reads the note, drafts the
  changed field with the existing before/after diff, and the learner approves it in the AI
  Inbox.
- Unsaved changes are surfaced as a save-first warning rather than silently proposing
  against a stale note. A changed note type must be saved before its new fields exist.
- The embedded Browser editor does not publish a subject; use the Browse selection's
  **Ask assistant** action there.
- Field edits never change FSRS scheduling state; approval uses the existing
  `content_hash` compare-and-set and undo path.
- No backend, database, migration, OpenAPI, generated-client, or automation-token change
  is required.
- Tests cover the tool schema and bounds, the dirty warning, the no-note error, scope
  owner isolation, and a Playwright flow that edits a `basic_user_ai_note` note and
  verifies the drafted `AI Note` proposal.
