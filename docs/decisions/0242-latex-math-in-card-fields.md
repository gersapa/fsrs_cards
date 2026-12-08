---
title: "0242 — LaTeX math in card fields"
summary: "Card fields render \\(...\\), \\[...\\] and $$...$$ with KaTeX after sanitization; single dollars stay text and imported HTML remains closed."
status: "Accepted"
date: "2026-12-08"
---

# 0242 — LaTeX math in card fields

- **Status:** Accepted
- **Date:** 2026-12-08
- **Amends:** ADR 0058, which deferred math. Fields stay raw text; the safe-HTML
  sanitizer remains the gate for imported content.
- **Related:** ADR 0126 (source-preserving editor), ADR 0240 (SVG is media, not inline
  markup).

## Context

Card fields are raw Markdown rendered by `CardMarkdown` as GFM plus a closed safe-HTML
subset. ADR 0058 explicitly left math unavailable. Content copied from ChatGPT or other
mathematical sources uses TeX delimiters such as `\( ARR = CER - EER \)` and
`\[ \boxed{NNT = \frac{1}{ARR}} \]`. CommonMark treats `\(` and `\[` as character escapes,
so the backslashes disappear before any math parser can see them and the card shows the
literal command text.

The extension point matters: micromark resolves CommonMark escapes before any remark
transformer runs, so an mdast transformer cannot recover `\(...\)`. A pre-parse string
normalizer would have to re-implement code-span, fence and escape handling and would
force a decision about dollar escaping.

## Decision

- **Delimiters.** `remark-math-extended` 6.1.1 parses TeX delimiters at the micromark
  layer with `backslashDelimiters: true` and `singleDollarTextMath: false`:
  `\( ... \)` is inline math, `\[ ... \]` is display math when it starts a block and its
  `\]` is followed only by spaces or a line ending, and `$$ ... $$` remains dollar math.
  A single `$...$` is never math, so prices in clinical text stay text. ChatGPT sometimes
  copies a formula with a doubled delimiter backslash (`\\[ ... \\]`, `\\( ... \\)`);
  `CardMarkdown` collapses a matched doubled pair before Markdown parsing, outside code
  spans, fenced code, and existing math, so both forms render the same.
- **Rendering.** `rehype-katex` 7.0.1 with KaTeX 0.16.47 runs **after**
  `rehype-sanitize`. KaTeX output is generated markup; sanitizing it first would strip
  its classes, styles, MathML and SVG. KaTeX uses `trust: false` (so `\href`, `\url`,
  `\htmlClass`, `\htmlStyle` and `\includegraphics` stay inert), `strict: "ignore"`,
  `maxSize: 20`, `maxExpand: 1000`, `output: "htmlAndMathml"`, and the theme's danger
  colour for errors. Malformed TeX becomes an in-place error, never a thrown render.
- **Inline surfaces.** Compact choice rows keep a closed element allowlist. It is
  extended with the MathML/SVG tag names KaTeX emits so radicals and stretchy delimiters
  survive. This is safe because the sanitizer already ran: raw `<math>` or `<svg>` in a
  field is stripped before KaTeX can generate anything. No sanitizer schema or class
  vocabulary change is required: `language-math` already matches the existing
  `code` className rule, which is what rehype-katex detects.
- **Scope.** Every `CardMarkdown` surface renders math: Review front/back and segments,
  choice rows, Browse hover and Quick Search previews, note-editor preview, templates
  preview and occlusion cards. Dense Browse/Quick Search result cells remain the raw
  source projection; math appears in their previews.
- **No storage change.** Fields remain raw text. There is no schema, API, OpenAPI,
  CSV/JSON or `.fszc` change; no migration and no content-hash change.
- **Dependencies.** `remark-math-extended@6.1.1` (MIT, a community fork of
  `remark-math`), `rehype-katex@7.0.1`, and `katex@0.16.47` (the 0.16 line required by
  rehype-katex). If the fork is abandoned, the fallback is to vendor the small
  `micromark-extension-math-extended` or use `remark-math` plus a tested pre-parse
  normalizer.
- **Out of scope.** The assistant chat (`AssistantMarkdown`), a toolbar math-insert
  action, applying a note type's LaTeX header/footer, and single-dollar math.

## Consequences

- Existing notes containing `\(` or `\[` change meaning: they are now math delimiters.
  A literal backslash-parenthesis cannot be written outside a code span because the
  doubled form is also treated as math for ChatGPT compatibility. Unmatched delimiters
  fall back to normal Markdown. Mid-line `\[...\]` is not display math; only a
  block-start form is.
- KaTeX CSS and fonts load with the lazy card-renderer chunk, so the entry bundle does
  not grow. The Tauri CSP already permits self-hosted fonts (`font-src 'self' data:`)
  and inline styles (`style-src 'self' 'unsafe-inline'`).
- Raw `<code class="language-math">` HTML now reaches KaTeX rather than staying inert.
  This is KaTeX parsing, not HTML injection, and is bounded by `trust: false` and the
  expansion/size caps. A future hardening can tag remark-math nodes and filter on a
  private attribute.
- Card text that was copied from ChatGPT displays correctly without editing: the
  renderer recognizes the same delimiters ChatGPT emits.
