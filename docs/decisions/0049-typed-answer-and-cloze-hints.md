---
title: "0049 — Typed-answer review and cloze hints"
summary: "ADR 0030 authored answer_mode: \"typed\" and exposed it to session content, but the Review panel still used reveal-then-rate. Anki's cloze syntax also allows a…"
status: "Accepted"
date: "2026-11-03"
---

# 0049 — Typed-answer review and cloze hints

- **Status:** Accepted
- **Date:** 2026-11-03
- **Related:** ADR 0030 (typed-answer authoring), ADR 0033 (template editing).

## Context

ADR 0030 authored `answer_mode: "typed"` and exposed it to session content, but the Review
panel still used reveal-then-rate. Anki's cloze syntax also allows a hint
(`{{c1::text::hint}}`), which the original cloze parser treated as part of the revealed
answer.

## Decision

### Typed answer

- A card whose session content has `answer_mode: "typed"` shows a single-line **Type the
  answer** input on the question side, in place of the free-reveal behavior.
- Enter or **Show answer** reveals the back. The comparison is client-side and forgiving:
  trim, case-fold, and collapse repeated whitespace. It does not ignore punctuation or
  accept alternate spellings.
- The reveal shows the correct answer, the learner's answer, and Correct/Incorrect. The
  learner still chooses AGAIN/HARD/GOOD/EASY; correctness never selects a rating.
- The same behavior works in the sessionless review stream and in session blocks because
  both expose `SessionCardContentOut.answer_mode`.

### Cloze hints

- `CLOZE_PATTERN` accepts `{{cN::answer}}` and `{{cN::answer::hint}}`.
- The question side renders `[...]` for a deletion without a hint and `[hint]` when one is
  supplied; the answer side renders the text without the hint.
- The workbench mirror in `src/noteTypes/preview.ts` follows the same rules.

## Consequences

- No API or schema change; `answer_mode` already travels in session content.
- The comparison rule is documented in the typed-answer help; a future multi-answer or
  fuzzy-match policy would be a new decision.
- Cloze Back Extra remains an optional future field; this decision covers hints only.
