---
title: "Overview summary keeps Review's Focus and Theater mode"
summary: "Escape from Review in Focus or Theater shows the full Overview summary in the same surface; Study Now and Open review resume Review in that mode, and Escape on the summary exits the mode."
status: "Delivered"
date: "2026-12-20"
adrs: "0275"
schema: ""
---

# Overview summary keeps Review's Focus and Theater mode

## Objective

Keep Focus or Theater active when Review pauses into the Overview summary, and resume
Review in the same mode from the summary.

## Decisions

- `shell/studyPresentation.ts`: session-only owner/mode store shared by Review and
  Overview, with an atomic handoff and a hook that renders an inactive owner normally.
- `shell/StudyPresentationSurface.tsx` (and CSS): panel-neutral Focus/Theater surface
  extracted from Review. It owns the fixed Focus surface, Theater `FloatingWindow` and
  scrim, Tab trapping, and focus entry; Review and Overview supply their own panel
  section, test id, and Theater labels.
- `shell/Workbench.tsx` and `shell/events.ts`: Review → Overview carries the current mode
  on `overview.scopeRequested`; Overview → Review carries it on
  `review.scopeRequested`, `review.adHocRequested`, and `review.focusRequested`. The
  Workbench hands ownership to the resolved target panel before it renders.
- `panels/review/ReviewPanel.tsx`, `reviewNavigation.ts`, `reviewPresentation.ts`:
  Focus/Theater uses the same Escape hierarchy as Normal (answer → question; question or
  graded pause → Overview) and no longer exits the mode first. The old Review-only
  presentation surface and session store are removed.
- `panels/overview/OverviewPanel.tsx`: the full Overview renders in the shared surface
  when handed a mode; Escape on the presented summary exits to normal Overview; Study
  Now, Space/Enter, Open review, and Ctrl/Cmd+L pass the mode back to Review.
- `shell/lazyPanel.tsx`, panel definitions, and `shell/Workbench.tsx`: the lazy loader
  exposes a preload that resolves the component synchronously, Review warms the Overview
  chunk, and a presented panel keeps the shared surface mounted while its module loads.
  This removes the blank shell/scrim gap between Review and the Overview.
- `docs/decisions/0275-summary-keeps-review-presentation.md`; no backend, OpenAPI, schema,
  migration, FSRS, or generated-client changes.

## Verification

- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/studyPresentation.test.ts tests/reviewPresentation.test.ts tests/reviewNavigation.test.ts` — 3 files, 14 tests passed.
- `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/review-presentation.spec.ts --reporter=line` — 15 passed, covering Focus, Theater, Study Now, Open review, Ctrl/Cmd+L from the presented summary, graded pause, close/outside exit, and per-frame checks that neither Focus nor Theater drops its presented surface or scrim while the Overview module loads.
- `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/overview.spec.ts e2e/review-return-overview.spec.ts --reporter=line` — 10 passed, covering normal Overview and Review return behavior.
- `pnpm ci:frontend` gate (typecheck, client tests, workbench tests, build) — passed.
- Docs: `pnpm docs:generate`, then `uv run pytest tests/architecture/test_documentation.py -q` from `apps/api` — passed.
