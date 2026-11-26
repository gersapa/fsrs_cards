---
title: "Review action bar and card-copy shortcut"
summary: "One fixed Review action slot holds Next card, Show answer, or the four ratings; summary Enter/Space starts, and Ctrl+Alt+C copies the clicked card side."
status: "Delivered"
date: "2026-11-25"
adrs: "0199, 0200"
---

# Review action bar and card-copy shortcut

## Objective

Keep the primary Review action in the same place and at the same size through
the pre-flight summary, the question side, the answer side, and the graded
pause, and make the card text easy to copy from the review surface.

## Changes

- **One action bar:** `ReviewActionBar` renders a single bottom slot outside the
  scrolling content. It holds **Next card** on the summary and after a rating,
  **Show answer** on the front, or the four rating buttons on the answer side.
  The rating row is centered and capped at four 120px buttons plus gaps; the
  single button matches the row's actual width and 45px height. The flag and
  card-actions controls sit beside it. The slot stays anchored while the summary
  or card scrolls above it.
- **Summary:** the summary's **Next card** moved from the summary card into the
  action bar. **Space/Enter** on the summary starts the first card even when the
  button does not have focus; a focused button keeps native activation.
- **Escape:** leaving Focus or Theater restores focus to the Review surface, so
  the ADR 0199 answer → question → summary hierarchy continues to work.
- **Copy:** click the front or back, then **Ctrl/Cmd+Alt+C** to select the whole
  clicked side and copy it. A rich selection is used when available with a text
  fallback. Side markers (`data-card-side`) distinguish the question and answer.
- **Settings:** Keyboard shortcuts lists **Start from the summary**, **Copy
  clicked card side**, Focus/Theater, and the review navigation row.
- The built workbench was rebuilt: the stale dist still referenced
  `listPriorityLabels`; current source and chunks use `listImportanceLabels`.

## Verification

- `e2e/review-action-bar.spec.ts` (stream, no session) verifies the summary
  button, summary Enter, Show answer and rating widths/heights, the copy
  selection, Escape answer → question → summary, and Escape after leaving both
  Focus and Theater.
- `e2e/review-presentation.spec.ts` and `e2e/review-theater-settings.spec.ts`
  cover the modes, scrim, floating window, and preferences.
- `tests/keyboardShortcuts.test.ts` covers the new shortcut rows.
- Workbench typecheck, build, and docs gate pass. The card/session E2E is
  blocked while another workstream changes the session API
  (`ContentService.card_branch_weights`).

## No schema, API, or scheduler change

Presentation and clipboard behavior only.
