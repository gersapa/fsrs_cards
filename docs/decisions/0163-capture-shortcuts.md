---
title: "0163 — Capture shortcuts for Fast Add and the note editor"
summary: "Turn ==answer|hint== into native cloze markers and split question::answer into the first two fields, with guarded type switching and profile-local toggles."
status: "Accepted"
date: "2026-11-20"
---

# 0163 — Capture shortcuts for Fast Add and the note editor

- **Status:** Accepted
- **Date:** 2026-11-20
- **Related:** 0049 (typed-answer and cloze hints), 0058 (Markdown and safe HTML fields),
  0047 (positional note-type conversion), 0034 (changing a saved note's type), 0082 (quick
  note types).

## Context

Fast Add and the note editor are optimised for capture speed, but their fields still use
explicit authoring syntax. A cloze needs `{{c1::answer::hint}}` on a Cloze note, and a
basic question and answer need two fields even when the pair is typed or pasted as one
line. Two external conventions are close to this workflow:

- Anki's native cloze syntax uses `{{cN::answer}}` and `{{cN::answer::hint}}`; the review
  question shows `[hint]`. The app already stores and renders exactly this form.
- Obsidian_to_Anki documents a compact "Remnote single-line style" using `question::answer`.
  The app's own nested-tag and deck paths also use `::`, so any shortcut must not interpret
  those.

`==…==` is a common highlight marker in Obsidian, not a documented Anki addon syntax. This
record treats the `==answer|hint==` form as an app capture shorthand, not a compatibility
format. The stored and rendered value remains the native cloze marker.

## Decision

- **Cloze sugar.** In the question/front field, `==answer==` and `==answer|hint==` become
  `{{cN::answer}}` and `{{cN::answer::hint}}`. Multiple pairs get consecutive ordinals
  after the highest existing deletion. The sugar is single-line, non-empty, and rejects
  whitespace immediately inside the delimiters; the hint starts at the first `|`.
- **Q/A split.** The first eligible top-level `::` splits the value into the first two
  fields (the question/answer pair for the common types). A line containing only `::` is
  the multiline form. The split runs on text paste and on save, never on every keystroke:
  the answer does not exist when the second colon is typed, and live splitting would move
  the caret and break undo/IME. The inline form and the standalone line share one rule.
- **Guards.** Both shortcuts ignore existing `{{…}}` markers, inline code and fenced code
  blocks, Markdown links/images, autolinks, URLs, IPv6 literals, and an escaped marker
  (`\==`, `\::`). A run of three or more colons is not a separator. When a cloze pair and a
  separator both appear, the cloze sugar wins and the `::` stays literal.
- **Type switching.** A Basic note switches to the built-in `cloze` type (or the first
  available cloze type) only when a cloze pair is detected, the answer is empty, and the
  type was not chosen by hand. Fast Add allows this when its remembered/default type was
  not manually changed; the note editor allows it only on a new note whose other fields
  are empty. The switch shows an **Undo** notice. A saved note must use the note-type
  picker, where the existing positional warning and confirmation still apply; choosing
  Cloze there converts the pending `==…==` text.
- **Literal fallback.** If the answer/second field is already filled, if no cloze type is
  available, or if the user chose a type by hand, the text is left literal and an inline
  notice explains why. Saving is never silently changed.
- **Preferences.** Two profile-local toggles, **Capture shortcuts** under Settings → Study,
  default both shortcuts on and can disable each. Values live in localStorage beside the
  other authoring preferences, so no API, OpenAPI, schema, or migration change is needed.
- **Scope.** The shortcuts author the Basic question/answer shape and the Cloze text
  field. The note editor leaves Multiple Choice and Image Occlusion fields alone; those
  types have their own authoring surfaces and a positional `::` split would land in a
  choice or structural field. Fast Add already offers only Basic and Cloze.
- **One parser.** The pure `noteTypes/captureSyntax.ts` parser owns the rules; Fast Add and
  the note editor only decide when to run it and how to present the result. The renderer,
  templates, and stored field shape do not learn `==` or the shortcut.

## Consequences

- Typing `==red|basic color==` on a fresh Basic note produces a Cloze note with
  `{{c1::red::basic color}}`; the review front shows `[basic color]` exactly as an existing
  cloze hint does.
- A pasted `question::answer` fills both fields immediately; a typed pair splits when the
  user saves. The difference is deliberate and documented.
- Text that legitimately contains `==` or `::` in a question needs `\==`/`\::` or the
  matching toggle. Code spans, fences, links, URLs, and existing cloze markers are already
  protected.
- The editor's existing per-type drafts preserve the literal text for the **Undo** action;
  Fast Add keeps a small snapshot because it has no per-type text drafts. The in-memory
  Fast Add draft also records the type chosen for it, including an automatic Cloze switch,
  so reopening a closed draft does not show cloze text in a Basic field.
- No backend, contract, generated client, schema, migration, or desktop-artifact change is
  involved.
