---
title: "LaTeX math in card fields"
summary: "Card fields render ChatGPT-style LaTeX with KaTeX; single dollars stay text and the sanitizer still runs before rendering."
status: "Delivered"
date: "2026-12-08"
adrs: "0242"
schema: ""
---

# LaTeX math in card fields

## Objective

Render the TeX delimiters that ChatGPT and other mathematical sources emit
(`\(...\)`, `\[...\]`, `$$...$$`) in every card-text surface, without changing stored
text, the schema, or the API. A single dollar must never become math, so prices in
medical content stay text.

## Decisions

- **Parser-level delimiters.** `remark-math-extended` 6.1.1 parses TeX delimiters at the
  micromark layer with `backslashDelimiters: true` and `singleDollarTextMath: false`.
  CommonMark resolves `\(`/`\[` escapes before remark transformers, so a string normalizer
  or mdast transformer cannot recover them.
- **ChatGPT's doubled backslash.** `collapseDoubleBackslashMath` collapses a matched
  `\\[...\\]` or `\\(...\\)` pair before Markdown parsing. It skips code spans, fenced
  code, existing math, and pairs that cross a blank line, so TeX line breaks and literal
  code stay verbatim.
- **Sanitize, then render.** `rehype-katex` 7.0.1 + KaTeX 0.16.47 run after
  `rehype-sanitize`; the sanitizer schema and class vocabulary stay unchanged. KaTeX uses
  `trust: false`, `strict: "ignore"`, `maxSize: 20`, `maxExpand: 1000` and renders
  malformed TeX as an in-place error.
- **Compact inline surfaces** add KaTeX's generated MathML/SVG tag names to the
  post-sanitize allowlist. Raw `<math>`/`<svg>` is stripped before that list applies.
- **Scope:** every `CardMarkdown` surface. Dense Browse/Quick Search result cells keep
  their raw-source projection; the assistant chat, a toolbar math insert, the note-type
  LaTeX header/footer, and single-dollar math are out of scope.
- **No storage or contract change:** no schema, migration, API, OpenAPI, CSV/JSON or
  `.fszc` change.

## Changes

- `apps/workbench/package.json` / `pnpm-lock.yaml` — `remark-math-extended@6.1.1`,
  `rehype-katex@7.0.1`, `katex@0.16.47`.
- `apps/workbench/src/noteTypes/CardMarkdown.tsx` — math remark plugin, KaTeX rehype
  plugin, CSS import, inline allowlist switch.
- `apps/workbench/src/noteTypes/cardMath.ts` (new) — KaTeX options, math element
  vocabulary, combined inline allowlist.
- `apps/workbench/src/noteTypes/CardMarkdown.module.css` — display-math scrolling,
  compact inline display math, text-scaled KaTeX.
- `apps/workbench/tests/cardMarkdown.test.ts` — delimiter, currency, code, escape, error,
  inline-SVG and sanitizer regressions.
- `apps/workbench/e2e/math-rendering.spec.ts` (new) and `e2e/support/sessions.ts` —
  Review math and currency E2E coverage.
- `docs/decisions/0242-latex-math-in-card-fields.md`,
  `docs/help/note-editor.md`, `docs/help/note-types.md`,
  `docs/architecture/workbench-panels.md`, the roadmap and this record.

## Verification

- `pnpm vitest run tests/cardMarkdown.test.ts tests/templateSegments.test.ts
  tests/cardMarkdownPolicy.test.ts` — 38 passed.
- `pnpm test` — 1,522 passed across 176 files.
- `pnpm typecheck` — clean.
- `pnpm build` — clean; KaTeX JS/CSS/fonts land in the lazy `TemplateSegments` chunk and
  the entry chunk contains no KaTeX code. The entry size still reflects the unrelated
  uncommitted review-overview-return work.
- `pnpm ci:frontend` — passed (client typecheck/tests, workbench typecheck/tests/build).
- `pnpm playwright test e2e/math-rendering.spec.ts` — added, but not run: the current
  working tree's API fails to start with
  `ReviewSubmissionService.__init__() missing 1 required keyword-only argument:
  'reschedule_progress'` (an unrelated in-progress backend change). Re-run once the API
  starts cleanly.
- `pnpm docs:check` and `apps/api/tests/architecture/test_documentation.py` — passed after
  generating the indexes.
