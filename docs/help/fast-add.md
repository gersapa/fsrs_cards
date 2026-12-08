---
title: "Fast Add"
summary: "Fast Add is the quick-note window: type the fields, pick a deck, add tags, and save with Ctrl/Cmd+Enter, with capture shortcuts and image paste/drop."
status: "Active"
date: "2026-11-20"
---

# Fast Add

Fast Add is the small window for capturing a note without opening the full
editor. It stays open after a save so you can add the next note immediately.

## Opening it

- The **+** button on the activity bar.
- The command palette's **Add note (Fast Add)**.
- **Ctrl/Cmd+Alt+N**.

The dialog does not open over another modal, and the chord ignores auto-repeat,
IME composition, and AltGr.

## Note type

The lower-left chip is the quick-note type selector. It lists the types marked
**Include in quick note type selector** in Note Types → Options and that Fast Add
can author: a Basic type whose fields after the first two are optional, or a
Cloze type whose other fields are optional. If nothing is marked, every eligible
type is offered. Basic is the initial default; your last manual choice is
remembered.

A Cloze type shows one text field and no answer row. Extra fields such as Back
Extra stay empty in Fast Add; use the full editor when you need them.

## Fields, deck, and tags

- The first field is the question/front (or the cloze text). The second field is
  the answer/back for a Basic type.
- The deck selector uses the active deck context, then the last Fast Add deck,
  then the root **Default** deck, then the first deck. The full `Parent::Child`
  path is shown.
- Tags are comma-separated. Suggested tags are included while the Tags field is
  untouched; click a suggested chip to remove it, or start typing to make the
  remaining suggestions opt-in. The limits and similarity thresholds are in
  Settings → Assistant & automation → **Fast Add suggestions**.

## Capture shortcuts

Fast Add accepts two shortcuts in the question/front field:

- `==answer==` or `==answer|hint==` becomes a native cloze deletion. If the
  note is Basic and the answer is empty, Fast Add switches to Cloze
  automatically and shows an Undo notice.
- `question::answer` splits into the question and answer fields when you paste
  or save. A line containing only `::` splits a multiline note.

See [Capture shortcuts](capture-shortcuts.md) for the full rules, protections,
and the two Settings toggles.

## Images

Paste or drop PNG, JPEG, WebP, or SVG images into either field, up to 10 MB each. A
diagram copied from a rendered explanation keeps its SVG. Each file uploads and inserts
`![name](media:<uuid>)` at the cursor. A muted upload
line appears while files are in flight; Save and Ctrl/Cmd+Enter wait until the
upload finishes. Unsupported or oversized files are reported inline.

## Keys and saving

- **Tab** follows question → answer → deck → tags → Save. The type chip is
  click-only and skipped by Tab.
- **Enter** inserts a newline in a field, saves on the Save button, and saves in
  the Tags input.
- **Ctrl/Cmd+S** saves and stays open, like **Ctrl/Cmd+Enter**. **Ctrl/Cmd+W**
  closes the window like its close button. **Ctrl/Cmd+Shift+Enter** saves and
  closes. **Escape** closes and returns focus to where it was before the dialog
  opened.
- Save requires a question (and a cloze deletion for a Cloze note). The answer
  may be empty; a Basic question-only note is valid.
- On success the fields and tags clear, the deck and type stay, and the question
  regains focus. Errors keep every input; an unreachable backend keeps the draft.

Unsaved text is kept in memory for this profile, not in the library. It clears
after a successful save and does not survive an app restart.

The **?** in the header opens this page. The one-line tip under the fields shows
the two capture markers.

Related help: [Capture shortcuts](capture-shortcuts.md),
[The note editor](note-editor.md), [Note types](note-types.md).
