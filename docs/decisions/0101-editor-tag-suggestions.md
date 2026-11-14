---
title: "0101 — Editor tag suggestions as click-to-add chips"
summary: "Fast Add shows semantic tag suggestions as chips, backed by POST /v1/retrieval/suggest, but the shared NoteEditor used by the Notes panel and the Browser's…"
status: "Accepted"
date: "2026-11-09"
---

# 0101 — Editor tag suggestions as click-to-add chips

- **Status:** Accepted
- **Date:** 2026-11-09
- **Related:** ADR 0088 (suggestion neighbourhood), ADR 0090 (configurable Fast Add
  suggestions), ADR 0039 (embedded Browser editor), `docs/architecture/workbench.md`,
  `docs/help/note-editor.md`.

## Context

Fast Add shows semantic tag suggestions as chips, backed by
`POST /v1/retrieval/suggest`, but the shared `NoteEditor` used by the Notes panel and the
Browser's docked and floating editors offered only a plain comma-separated Tags input.
The Tags bar sits between the scrolling field form and the fixed action footer, so a
suggestion surface must not consume height when there is nothing to suggest.

An editor also differs from a fresh Fast Add draft: silently merging suggestions into an
existing note would add tags the user never chose when they press Save.

## Decision

- Extract the debounced, single-flight suggestion hook into a neutral
  `src/tagSuggestions/` module consumed by both Fast Add and `NoteEditor`. The retrieval
  endpoint, 650 ms debounce, 100-neighbour window, coverage/size suppression, and 503
  latch are unchanged.
- Render a conditional second row inside the existing tags bar: a muted “Suggested” label
  and wrapping chips below the Tags input and preview button. The strip is capped at about
  two chip lines and scrolls vertically; when no suggestions are visible it renders
  nothing, so the normal editor keeps its current height.
- Suggestions are **click-to-add only**. A chip appends its tag to the comma-separated
  input; nothing is merged on Save, so editing an existing note cannot gain tags without
  an explicit click.
- Filter suggestions case-insensitively against the tags already in the input. This
  covers typed tags and saved tags because editing loads `note.tags` into the same field.
- Add a profile-local preference, `fsrs-cards.tag-suggestions.v1` (`editorChips`, default
  on), with a checkbox in Settings → Assistant & automation → **Note editor tag
  suggestions**. Open editors subscribe to the preference and hide/show the strip live.
  Fast Add keeps its existing always-on behavior and its included-versus-optional chip
  semantics.
- The editor renders no diagnostics line for a missing model or a thin index; it simply
  shows no chips. Fast Add and Settings remain the diagnostic surfaces.
- No database, OpenAPI, or generated-client change is required.

## Consequences

- One implementation reaches the Notes panel and both Browser editor hosts because they
  render the same `NoteEditor`.
- The layout cost is conditional: roughly 22–48 px only while suggestions exist, absorbed
  by the scrolling field form above.
- The preference follows the browser profile, not the account, matching other
  presentation-only preferences such as Quick Search and the Browser's live search.
- The suggestion request depends only on the note type and field text, not on the tags
  field, so typing tags filters chips locally without another retrieval call.
- An in-flight response that arrives after a note switch or after the toggle is turned off
  is discarded by the hook's latest-signature check.
