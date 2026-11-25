---
title: "Template-driven back face"
summary: "Review and both editor previews now show only the note type's answer template on the back; the front repeats only through {{FrontSide}}, with no typed-answer exception."
status: "Delivered"
date: "2026-11-24"
---

# Template-driven back face

## Objective

Stop the UI from adding the front above the answer. The back side must show exactly
what the note type's back template renders; repeating the question is opt-in through
`{{FrontSide}}`, including for typed-answer cards.

## Changes

- **Review:** the non-Multiple-Choice question block renders only while the card is
  unrevealed. On reveal the answer block renders `answer_segments`, which already
  contains `{{FrontSide}}` when the template uses it. Multiple Choice, Image
  Occlusion, the typed input, and the typed result are unchanged.
- **Editor inline preview:** the Back tab renders only `preview.back`, with the
  existing "Empty back" placeholder. The separate front block is removed.
- **Floating Preview:** the question block renders only while unrevealed; on reveal
  only the answer block renders, matching Review.
- **Cloze:** the revealed answer already contains the full text, so the masked
  question is no longer repeated above it.
- **Typed answer:** no UI exception; its stock back template includes
  `{{FrontSide}}`, so the question stays by default, and removing the token hides it.
  Session card content now carries `typed_answer`, the answer template rendered
  without `{{FrontSide}}` and the answer rule, so the comparison still checks only
  the answer.
- **Cards-table export:** the Answer column uses the same answer-only render, so a
  template that repeats the front does not duplicate the question in the export.
- **Stock templates:** Basic, Basic (and reversed card), Basic (optional reversed
  card), and Basic (type in the answer) now start their back with `{{FrontSide}}`, a
  rule, and the answer field. Migration `0056_basic_back_front_side` rewrites the
  shared built-in templates (schema 54) and leaves materialized user copies alone.
- The session content contract gains the optional `typed_answer` field; the OpenAPI
  snapshot and generated client were regenerated.

## Not in this slice

- No change to the Browse hover preview, which intentionally shows both faces as an
  overview.
- No change to Multiple Choice or Image Occlusion rendering; Multiple Choice already
  repeats the front in its template.
- No rewrite of materialized or custom back templates.

## Verification

- `pnpm workbench:typecheck` passes.
- The workbench unit suite passes (143 files, 1,249 tests).
- The focused E2E set passes (85 tests): notes editor, review stream, review
  summary, graded-card pause, Multiple Choice templates, note-type changes, media,
  image occlusion, Markdown field links, and the new `template-back-face.spec.ts`
  cases for a plain back, `{{FrontSide}}`, cloze, typed answer, and Multiple Choice.
- Backend content and session tests pass, including the typed-answer answer string,
  `typed_answer`, and the migration chain (schema 54, head
  `0056_basic_back_front_side`). `test_migration_0056.py` proves the rewrite touches
  the shared built-ins only and reverses cleanly.
- Documentation regenerated; the documentation test passes.
