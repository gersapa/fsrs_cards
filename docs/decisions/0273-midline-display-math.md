---
title: "0273 — Mid-line display math renders as a block"
summary: "Matched single-backslash \\[...\\] delimiters are lifted onto their own lines before Markdown parsing so a formula starting mid-sentence still renders as display math."
status: "Accepted"
date: "2026-12-18"
---

# 0273 — Mid-line display math renders as a block

- **Status:** Accepted
- **Date:** 2026-12-18
- **Amends:** ADR 0242 (LaTeX math in card fields), which left a mid-line `\[...\]`
  as ordinary text.

## Context

ADR 0242 relies on `remark-math-extended` to parse `\[...\]` as display math only when
the opener starts a block and the closer ends one. A formula written inside a sentence,
such as `Winter's formula\[` followed by the formula and `\]` on later lines, has the
opener mid-line. CommonMark consumes `\[` and `\]` as character escapes before the math
parser runs, so the preview showed the raw TeX instead of a formula.

## Decision

- **Lift matched display delimiters.** `CardMarkdown`'s pre-parse normalizer
  (`normalizeCardMath`) still collapses ChatGPT's doubled backslashes, then lifts each
  matched `\[...\]` pair onto its own lines: a line break is inserted before the opener
  when text precedes it on the same line, and after the closer when non-whitespace text
  follows it. The stored field text is unchanged.
- **Same protected regions.** The lift skips code spans, fenced code, existing inline
  math (`\(...\)`) and dollar math (`$$...$$`), and does not match across a blank line
  or a doubled backslash.
- **Offset map.** The normalized-to-source offset map treats an unmatched newline in
  the normalized text as an insertion, so rendered-text formatting and caret resolution
  still map to the original field source.
- **No other change.** Delimiter recognition, KaTeX options, the sanitizer order,
  inline allowlists and storage remain as decided in ADR 0242.

## Consequences

- Existing notes with `\[...\]` mid-sentence now render a display formula block; the
  surrounding text splits around the block.
- Code spans and fenced code still show `\[` and `\]` literally.
- No schema, API, import/export or `.fszc` change.
