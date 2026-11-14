---
title: "0107 — Image paste and drop in Fast Add"
summary: "ADR 0105 added the image media store and scoped paste/drop insertion to the Note Editor. Fast Add (ADR 0073) is the capture-first dialog used by the…"
status: "Accepted"
date: "2026-11-09"
---

# 0107 — Image paste and drop in Fast Add

- **Status:** Accepted
- **Date:** 2026-11-09
- **Amends:** ADR 0105
- **Related:** ADR 0073, ADR 0082

## Context

ADR 0105 added the image media store and scoped paste/drop insertion to the Note Editor.
Fast Add (ADR 0073) is the capture-first dialog used by the activity-bar `+`, the command
palette, and `Ctrl/Cmd+Alt+N`. Its fields were plain textareas with no media handlers, so
pasting an image from the clipboard fell through to the browser default and inserted
nothing. The dialog already runs inside `MediaProvider` and already holds the API client;
only the frontend wiring and insertion behavior were missing.

Fast Add must stay a minimal, keyboard-first surface: no toolbar, no preview, and no
change to the save payload beyond the field text it already sends.

## Decision

- The Fast Add question and answer textareas accept image clipboard paste and file drop.
  PNG, JPEG, and WebP up to 10 MB are accepted through the existing
  `POST /v1/media` endpoint; no new media format, limit, endpoint, or schema is introduced.
- An upload inserts `![alt](media:<uuid>)` at the captured selection, or appends it when
  the field changed while the upload was in flight. Multiple files are joined with blank
  lines, and each successful batch emits one `media.changed` event.
- The captured-selection algorithm is a shared pure helper in `media/editorMedia.ts`, used
  by both the Note Editor and Fast Add, so the stale-selection semantics cannot drift.
- Save and `Ctrl/Cmd+Enter` do nothing while an upload is in flight, and the Save button is
  disabled. A muted live line reads “Uploading N image(s)… Save after it finishes.” The
  guard uses a synchronous counter, so it also covers a chord pressed before React
  re-renders.
- Unsupported, oversized, and failed uploads are reported inline while the dialog is open.
  If an upload fails after the dialog has closed, the same message goes through
  `status.hint`; the reference still lands in the in-memory draft when an upload succeeds
  after close. A file event that arrives while a save is committing is consumed without
  uploading, so it cannot add a reference to a draft that is being cleared.
- Media references are removed from the text sent to the semantic-suggestion endpoint
  (`stripMediaReferences`). Saved field text is never rewritten. Media-only fields fall
  below the suggestion minimum and send no request.
- No image picker button or preview is added to Fast Add. Discovery is through the existing
  paste/drop behavior and the media help topic; a later picker can reuse the upload path.

## Consequences

- Images are now a first-class capture path in the fastest note-entry surface, with the
  same storage, validation, ownership, backup, and rendering behavior as the Note Editor.
- The Note Editor's insertion helpers now delegate to the shared pure functions; its
  upload orchestration stays local because it operates on a field map rather than two
  state setters.
- An upload that succeeds after the dialog closes is retained in the profile's in-memory
  draft. An abandoned upload leaves an unused image that the Media panel's unused-delete
  flow can remove, matching the editor.
- Fast Add still does not render a preview; the image appears in the Notes editor,
  Browse/Quick Search previews, Review, and the template preview after save.
- This ADR records a scope extension, not a reinterpretation of ADR 0105: the media
  formats, limits, reference grammar, and serving rules are unchanged.
