---
title: "Auto sibling burying behavior"
summary: "The three preset switches now hide same-note siblings after the first grade of a study day, stamp automatic burials with their review, and let undo restore exactly those cards."
status: "Delivered"
date: "2026-12-08"
adrs: "—"
schema: "65"
---

# Auto sibling burying behavior

## Objective

DO-2 of the [deck options slice map](../deck-options-slice-map.md): make the three
sibling-burying switches stored by DO-1 actually hide cards. After the first grade of a
card in the study day, hide that note's other active cards of the matching class until
the next study day.

## Decisions

- **First grade of the study day only.** A card's later grades that day do not bury
  again; the day-scoped burial model already gets the card back tomorrow.
- **Cram counts.** Cram's first authoritative grade is a real review and triggers the
  same burial. Later Cram grades in the day are practice-only and bury nothing.
- **Interday means an earlier study day.** A learning sibling is buried only when its
  own last review was on an earlier study day, so same-day learning repetitions are not
  hidden.
- **Reuse DO-1 provenance.** Automatic rows carry `reason = auto` and the review log as
  `source_log_id`; undo therefore removes exactly that review's burials and never a
  manual one.
- **Never fail a committed review.** Burial runs after the review commits and only logs
  an exception, matching the leech side-effect pattern.

## Changes

- `ContentService.bury_review_siblings` resolves the reviewed card's note, applies the
  preset switches to active same-note siblings, and writes automatic burials through the
  existing repository. It never targets the graded card and skips notes with no active
  siblings.
- `ReviewSubmissionService._apply_sibling_burial` runs after `_apply_leech` in both the
  session and stream submission paths. It skips the burial when the card already has a
  review log in the study day (the first-grade guard) and treats a learning review as
  interday from the log's elapsed study days.
- The deck Options **Burying** checkboxes are enabled, read and save the three preset
  flags, and carry per-row help plus a scope note.
- No schema, migration, or OpenAPI change.

## Verification

- `tests/integration/reviews/test_sibling_burial.py` covers new/review/interday classes,
  the same-day learning exclusion, switch-off, first-grade-only guard, Cram trigger and
  repeat practice, and automatic provenance.
- `tests/integration/content/test_burial_provenance.py` covers manual-preserved-by-auto
  and undo cascading automatic burials.
- Review, Cram, and content test suites pass; `ruff check` and `mypy src` pass.
- Workbench typecheck and tests pass with the enabled checkboxes.