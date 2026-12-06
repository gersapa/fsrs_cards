---
title: "Note-field presentation"
summary: "User-note and AI-note fields render as labelled, role-tinted blocks on cards, previews, the editor, and Browse; blank fields render nothing."
status: "Delivered"
date: "2026-12-05"
adrs: "—"
---

# Note-field presentation

## Objective

Make a learner note and an assistant note recognisable at a glance. Fields named
like a user note or an AI note render as a tinted block with a left border and a
real subtitle on every card face and preview: amber **User note**, violet **AI
note**. The block appears only when the field has content. The note editor's
field block and the Browser's note-field columns carry the same role accent.

## Changes

- **Detection:** new `modules/content/note_fields.py` and
  `noteTypes/noteFields.ts` normalise case, Unicode width, spaces, hyphens, and
  underscores, then match only the aliases `user note(s)`, `ai note(s)`, and
  `agent note(s)`. The role is inferred at render time; it is never stored, so
  renaming a field removes the treatment.
- **Render contract:** template rendering emits `user_note` / `ai_note` runs
  instead of folding a note field into text (including the `text:` filter). The
  session payload's `TemplateSegmentOut.kind` gains both kinds. `runs_text` and
  `segments_text` include note text; `typed_answer` excludes it so a typed
  comparison never expects a note, while `answer_only` (cards-table export)
  keeps it.
- **Workbench:** `cardSegments` groups a note run separately, and
  `TemplateSegments` renders a labelled `<section>` with a heading, dot, and
  card Markdown. Review, Review peek, the note editor preview, Note Types,
  Browse hover preview, and Quick Search inherit it. `styles/tokens.css` adds
  `--note-user-*` / `--note-ai-*` aliases resolved from `--warning` and
  `--chart-purple`, so every palette and nested theme preview adapts.
- **Editor and Browse:** note-field blocks are tinted and accented in the note
  editor; note-field columns are accented in Browse.
- **Built-in template:** `UWORLD_QBANK_BACK_TEMPLATE` drops its manual
  `<h2>Note:</h2>` / `<h2>AI Note:</h2>` headings. Data-only migration
  `0067_note_field_headings` rewrites the shared built-in row when it still
  holds the old text, leaves user-owned copies untouched, and does not change
  `library_meta.schema_version` (stays 64).

## Limits

- A renamed note field stops matching; this is the accepted name-only trade-off.
- A note token placed inline in a sentence becomes a block and splits the
  surrounding Markdown. Stock templates place these fields on their own lines.
- Cloze and Image Occlusion cards build their answer strings directly and do not
  render the block; no built-in type combines those renderers with note fields.
  This is a follow-up if custom types need it.
- Existing user-owned UWorld clones keep their manual headings and will show
  both the old heading and the new subtitle until edited.

## Verification

Backend unit tests cover the matcher, run splitting, blank omission, the
`text:` filter, conditionals, FrontSide propagation, note text in
`runs_text`/`segments_text`, and `typed_answer` exclusion. Integration tests
cover the served session segments and the 0067 migration. The shared
`templateLanguage.json` fixture keeps the Python and TypeScript renderers in
lockstep. Workbench Vitest covers the matcher, segment grouping, the rendered
block and its blank state, and Browser column roles. Contract snapshot and
generated client were regenerated.
