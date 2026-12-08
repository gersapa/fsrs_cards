---
title: "Review presentation survives child panes"
summary: "Focus and Theater are remembered per Review pane for the session, so the Notes editor, Browse, or another child pane returns to the same mode."
status: "Delivered"
date: "2026-12-07"
adrs: "0239"
---

# Review presentation survives child panes

## Objective

Keep the Review presentation mode (Normal/Focus/Theater) when a child pane opened from
Review replaces it. The Notes editor round trip (`note.editRequested`) and every other
child pane remove the Review panel from its Dockview group, so `ReviewPanel` unmounted and
lost its component-local mode. Closing the child returned to a Normal Review.

## Changes

- New `reviewPresentationSession.ts` remembers the mode in memory, keyed by the stable
  Review `PanelInstance.id`; `"normal"` clears the entry. Nothing is written to the
  layout, profile storage, the backend, or the session.
- `ReviewPanel` reads the remembered mode once on mount, restores it in a layout effect
  before paint, and mirrors every change back. React StrictMode's simulated effect
  remount reads the cached value through a ref instead of the store.
- Only the active pane applies the mode: `surfacePresentation` renders an inactive Review
  normally, so it cannot leave a fixed surface or scrim over another pane, and reapplies
  the remembered mode on reactivation. The Tab trap and the Focus/Theater header buttons
  follow the applied mode. This replaces ADR 0200's reset-on-inactive rule.
- Removed the old reset-to-normal effect; Escape, Space/Enter, Alt+B, Alt+H, peek, and the
  O/T handlers were already active-gated.
- Fixed the Focus header button's stale shortcut label (the handler uses **O**, not
  **F**).
- New `tests/reviewPresentationSession.test.ts`; `e2e/review-presentation.spec.ts` gains
  the Focus/Theater Notes-editor round trip and the Browse return.

## Verification

- `pnpm exec vitest run tests/reviewPresentationSession.test.ts
  tests/reviewPresentation.test.ts tests/reviewResume.test.ts` — 3 files, 8 tests pass.
- `pnpm typecheck` in `apps/workbench` — passes.
- `pnpm exec playwright test e2e/review-presentation.spec.ts --project=chromium` — 5
  tests pass, including the new round-trip test.
- `pnpm ci:frontend` — typecheck, client tests, workbench tests, and build pass.
- `pnpm docs:generate` and `tests/architecture/test_documentation.py` pass.
