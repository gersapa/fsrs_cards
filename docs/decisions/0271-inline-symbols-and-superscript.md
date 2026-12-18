---
title: "0271 — Selection toolbar superscript, subscript, and study symbols"
summary: "Selection toolbar adds superscript/subscript toggles and a study-symbol grid in Review and Documents preview; symbol clicks replace selected text and save through existing updates."
status: "Accepted"
date: "2026-12-18"
---

# 0271 — Selection toolbar superscript, subscript, and study symbols

- **Status:** Accepted
- **Date:** 2026-12-18
- **Related:** ADR 0265 (inline selection formatting), ADR 0058 (safe HTML
  subset), ADR 0259 (ad hoc Documents panel), ADR 0270 (document editor parity).

## Context

ADR 0265 added the right-click selection toolbar with bold, italic, underline,
strikethrough, and five highlight colors. Two study-editing needs remained:

- The sanitizer already allows `<sup>` and `<sub>`, but learners could not apply
  them from the selection toolbar or the Notes and Document editor toolbars.
- Study cards commonly need arrows and science/math symbols (`↑ ↓` for
  increase/decrease, `± × ÷ ≈ ≠ ≤ ≥ ° µ Δ α β ✓ ✗`). Typing or pasting each
  character interrupted the edit.

## Decision

1. **Superscript and subscript inline formats.** `superscript` (`<sup>…</sup>`)
   and `subscript` (`<sub>…</sub>`) join the inline format vocabulary with the
   same exact-match toggle, nesting, and overlap rules. The selection toolbar
   shows `x²` and `x₂` toggles next to B/I/U/S; the Notes editor and Document
   editor toolbars add the same buttons next to their Bold/Underline controls.
   No Markdown delimiter unwrapping is added for them.
2. **Study-symbol grid in the selection menu.** When symbol insertion is enabled
   (Review selection menu and Documents preview selection menu), the toolbar
   renders a six-column, three-row grid of the 18 symbols below the highlight
   swatches. The menu widens from 180px to 240px for these selection menus.
3. **Symbol click replaces the selection.** Clicking a symbol replaces the
   selected raw source range with the symbol character. The transform reuses the
   existing selection-to-source mapping (field copies and cloze answer/hint
   slots), rejects ranges that cut through a managed HTML tag, and keeps a
   wrapper when the selection is inside it. The result saves immediately through
   the same note-field (fields only, `change_importance: false`) or document
   (body only) update and in-place refresh path as formatting.
4. **No new persistence.** No API, schema, migration, FSRS, or generated-client
   changes; symbol characters are plain Unicode text in the existing Markdown
   source.

## Consequences

- Inline formatting is still limited to single-block selections and the
  sanitized inline HTML subset; symbols are inserted in place rather than
  wrapped.
- Review reveal state, timer, session, and trail position remain untouched by
  symbol replacement, as with formatting.
- Docs and help list the new toggles and symbol grid.
