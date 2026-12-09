---
title: "App default card stylesheet"
summary: "Every card surface injects an app default stylesheet before the template's scoped CSS; the Styling tab shows it read-only with Customize and Reset, and Image Occlusion adds an occlusion layer."
status: "Delivered"
date: "2026-12-09"
adrs: "0247"
schema: "68"
---

# App default card stylesheet

## Objective

Give every card a styled baseline without requiring per-template CSS, while keeping the
template as the storage unit and override point. The Styling tab shows the default
read-only, **Customize** copies it into the editable `render.css`, and **Reset CSS** clears
the template back to the default. Image Occlusion gets an additional default layer; the
Uworld Qbank CSS is unchanged.

## Decisions

- One frontend `CONTENT_DEFAULT_CSS` baseline is composed before every template's scoped
  CSS, so template rules win equal-specificity ties by source order.
- `OCCLUSION_DEFAULT_CSS` is appended for `image_occlusion` templates only.
- Default selectors use stable `fsrs-*` hooks inside `:where()`, so a bare element selector
  in template CSS overrides them.
- The default uses one selector per rule and no at-rules other than `@media`, because
  `scopedCss` prefixes only the first selector of a top-level comma list and drops other
  at-rules.
- The default is app-level: it is not seeded, stored per template, exported, or part of
  the `.fsznt`/`.fszc` contracts. A Customize copy is ordinary template CSS and travels
  with the template.
- CSS modules remain the structural fallback; the default does not own layout or
  interaction.
- User-owned templates are never rewritten except by explicit Customize, consistent with
  ADR 0208 and ADR 0032.

## Implementation

- `src/noteTypes/defaultCardCss.ts` defines `CONTENT_DEFAULT_CSS`,
  `OCCLUSION_DEFAULT_CSS`, `defaultCssFor`, `composeCardCss`, `scopedCardCss`, and
  `cardKindFor`; values mirror `TemplateSegments.module.css`,
  `CardMarkdown.module.css`, and `OcclusionCard.module.css`.
- Card surfaces compose the default plus template CSS through `scopedCardCss`:
  `preview.ts`, `NoteEditor.tsx`, `ReviewPanel.tsx`, `ReviewPeekCard.tsx`, and the Styling
  tab in `TemplatesEditor.tsx` are wired, with shared control styles in
  `editors.module.css`.
- Tests in `tests/defaultCardCss.test.ts` cover layer order, the occlusion addition, the
  `scopedCss` constraints, and kind resolution. `tests/templateSegments.test.ts` and
  `tests/cardMarkdown.test.ts` assert the new stable hooks. `e2e/card-default-styling.spec.ts`
  covers the read-only default, Customize/Reset, override precedence, Image Occlusion, and
  Review.
- No API, schema, migration, OpenAPI, generated-client, or external `.fszc` package change.

## Verification

- `pnpm ci:frontend` — passed (client typecheck/tests, workbench typecheck/tests, build).
  A transient type error from concurrent `shell/quickFind/` work was present mid-slice and
  resolved before the final run; it was outside this slice.
- Targeted unit tests: `tests/defaultCardCss.test.ts`, `tests/templateSegments.test.ts`,
  `tests/cardMarkdown.test.ts` — 46 passed. Full workbench suite — 1,556 passed.
- Targeted e2e: `e2e/card-default-styling.spec.ts` — 6 passed, including a Uworld Qbank
  precedence check. Regression specs (`card-face-alignment`, `note-type-changes`,
  `aa-multiple-choice-template`, `template-legend`, `theme-contrast`, `quick-search`,
  `browse-interaction`, `review-history`, `image-occlusion`) — 66 passed.
- Backend content sanity: `tests/integration/content/test_note_type_api.py` and
  `test_content_service.py` — 106 passed.
- `pnpm docs:generate`, `pnpm docs:check`, and
  `uv run pytest tests/architecture/test_documentation.py -q` — passed.
