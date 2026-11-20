---
title: "Capture shortcuts"
summary: "Add ==answer|hint== cloze sugar and question::answer splitting to Fast Add and the note editor, with guarded type switching, undo, and profile-local toggles."
status: "Delivered"
date: "2026-11-20"
adrs: "0163"
---

# Capture shortcuts

## Objective

Make Fast Add and the note editor faster to author without adding a second stored syntax.
`==answer|hint==` becomes the native cloze marker the app already renders, and
`question::answer` (including a standalone `::` line) fills the first two fields. A Basic
note may switch to Cloze automatically when the shortcut is unambiguous, and both shortcuts
can be turned off per profile.

## Requirement IDs / ADRs

ADR 0163. Adds REQ-CONTENT-007 to the product brief. Related: 0049 (cloze hints), 0058
(Markdown fields), 0047 (positional type conversion), 0034 (changing a saved note's type).

## In scope

- Pure `src/noteTypes/captureSyntax.ts` parser for cloze sugar and the Q/A split.
- Cloze sugar converts while typing; Q/A splits on paste and save (never per keystroke).
- Type switch to the built-in Cloze type in Fast Add and in a new, untouched note in the
  editor; Undo notice; saved notes use the existing type picker.
- Protected regions: `{{…}}`, inline/fenced code, Markdown links/images, autolinks, URLs,
  IPv6 literals, and escaped markers. Cloze wins when both shortcuts appear.
- Profile-local **Capture shortcuts** settings section with both shortcuts on by default.
- Fast Add, note editor, settings, help, architecture, product brief, roadmap, ADR, and
  slice record updates.
- Vitest parser and Fast Add capture tests; focused Playwright coverage for both surfaces.

## Out of scope

- Backend, OpenAPI, generated client, schema, migration, or desktop-artifact changes.
- Multi-line `==…==` clozes, grouped `c1` alternatives, or a literal-pipe escape in the
  answer; native `{{cN::…}}` remains available for those cases.
- Changing the review rendering of an existing cloze hint (`[hint]` stays).
- Auto-reverting a type switch when the shortcut text is later deleted; Undo and the type
  picker remain the explicit paths.

## Verification

- `pnpm workbench:test` (parser, Fast Add capture, pre-existing suite).
- `pnpm workbench:typecheck` and `pnpm workbench:build`.
- `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/fast-add.spec.ts
  e2e/notes-authoring.spec.ts e2e/capture-settings.spec.ts` on an isolated web port.
- `uv run pytest tests/architecture/test_documentation.py -q` after the documentation
  updates.

## Notes

The `==…==` marker is an app shorthand; ADR 0163 records that it is not stored. The parser
normalises it to the existing native cloze marker, so `preview.ts` and the backend renderer
are unchanged. The Fast Add image paste path from ADR 0107 and the editor media paste path
are unaffected: files take precedence over text in the paste handler.
