---
title: "Expanded theme gallery"
summary: "Add ten dark and ten light palettes adapted from popular editor and Obsidian themes, grouped into More dark and More light, each solved to WCAG AA."
status: "Delivered"
date: "2026-11-20"
---

# Expanded theme gallery

## Objective

Broaden the workbench beyond the twelve original palettes so a learner can pick a familiar
editor or Obsidian theme. Add ten dark and ten light variants, keep the picker navigable,
and hold every palette to the same contrast contract as the existing themes.

## Requirement IDs / ADRs

Presentation only; no ADR. Extends the theme system described in
[Workbench §Settings layout and themes](../../architecture/workbench.md#panel-contracts)
and [Workbench §Design tokens](../../architecture/workbench.md#design-tokens).

## In scope

- **More dark:** Catppuccin Macchiato, Catppuccin Frappé, Rosé Pine Moon, Everforest Dark,
  Kanagawa, Night Owl, Ayu Mirage, Solarized Dark, GitHub Dark, Monokai.
- **More light:** Rosé Pine Dawn, Everforest Light, Ayu Light, Atom One Light, Gruvbox
  Light, Nord Light, Quiet Light, Material Lighter, Blue Topaz, Things.
- Five picker sections in `theme.ts`: Essentials, Popular dark, More dark, Popular light,
  More light.
- `[data-theme]` blocks in `src/styles/tokens.css` for all twenty palettes, with the new
  light themes added to the shared light mark, heat, flag, and state-hue lists.
- `scripts/gen_themes.py`, the authoring helper that solves text, status, and accent hues
  from each palette's surfaces so every guarded pair reaches AA. It prints the blocks to
  stdout rather than leaving an artifact in the workbench source tree.

## Out of scope

- Custom user palettes, per-theme density or font changes, and theme import/export.
- Changing the default theme or the System preference.

## Acceptance criteria

- Settings → Theme lists 32 palettes in five groups and each preview renders with the real
  tokens.
- Selecting any palette applies it immediately, persists across reloads, and updates
  detached windows.
- `tests/themeTokens.test.ts` passes for every palette: text, accent text, danger, success,
  warning, card-state hues, button foregrounds, status bar, and the activity bar. It also
  checks the stylesheet's selector lines and brace balance so a bad bulk edit cannot slip
  through with every theme still parsing.
- The Decks sidebar's derived New/Learn/Due counts use the row's text color on hover and
  selected rows, because those surfaces are lighter than the base card in several palettes.
- The rendered contrast audit reports zero failures for all 32 palettes.

## Verification

- `pnpm workbench:typecheck`
- `pnpm workbench:test`
- `pnpm workbench:build`
- `AUDIT_THEMES=<all 32 ids> pnpm --filter @fsrs-cards/workbench exec playwright test e2e/theme-contrast.spec.ts`
- `pnpm docs:generate && pnpm docs:check`
- `cd apps/api && uv run pytest tests/architecture/test_documentation.py -q`

## Evidence

- `pnpm ci:frontend` passed (client and workbench typecheck, tests, and build).
- `pnpm workbench:test` passed 1,124 tests across 129 files, including 66 token-contrast
  assertions and 8 theme-choice tests.
- The rendered contrast audit passed 1/1 with zero failures for all 32 palettes in 8m 12s,
  covering the shell, every activity sidebar, the main panels, menus, dialogs, the
  assistant, and the command palette.
- Theme picker Playwright spec passed 2/2.
- `pnpm docs:generate`, `pnpm docs:check`, and the documentation test passed.
- Light themes keep the established white-on-accent convention, so shared primary buttons
  that paint `--status-text` on `--accent` remain readable; a few brand accents were
  darkened to reach 4.5:1 for that pairing.
- One audit finding outside the token layer was fixed: the Decks sidebar's New/Learn/Due
  counts now use the row text color on hover and selected rows.

## Known limit

The palettes are adaptations, not byte-for-byte copies of the upstream themes; surface
levels are mapped onto the workbench's four-surface model. The helper script is not part of
the build and is not run by CI.
