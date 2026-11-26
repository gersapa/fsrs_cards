---
title: "Review grading-button styles"
summary: "Settings → Appearance offers Tinted fill, Soft wash (default), and Tinted outline for the Review grading buttons; the choice is profile-local and independent of the theme."
status: "Delivered"
date: "2026-11-26"
adrs: "0200"
---

# Review grading-button styles

## Objective

Give the four Review grading buttons a color-coded Again/Hard/Good/Easy look
without the saturation of a typical colored-button row, and let each profile
choose how much color to show.

## Changes

- **Preference:** `theme/gradingButtons.ts` stores one profile-local style —
  **Tinted fill**, **Soft wash** (default), or **Tinted outline** — under
  `fsrs-cards.review.grading-style.v1`. It is independent of the color theme.
- **Shared styles:** `theme/gradingButtons.module.css` defines fixed muted rating
  hues and three mixes:
  - Tinted fill — 22% hue over `surface-2`, 55% hue border.
  - Soft wash — 10% hue wash plus a 7px rating dot.
  - Tinted outline — neutral fill, 65% hue border, 55% hue label tint.
  The hues mix with the active theme's surfaces, so the same choice works in
  every palette. Labels and intervals are centered.
- **Review:** the rating row gets `data-grading-style` and `data-rating` markers,
  so the selected style and the four hues apply live without changing layout.
  The single **Next card** / **Show answer** action follows the same style with
  the theme accent and keeps its 504 × 45 geometry.
- **Settings:** Appearance gains **Grading buttons** with a radio card and a
  four-chip preview for each style. Changes reach an open Review pane through
  the shared preference subscription.
- **Docs/help:** Settings, Review, Keyboard shortcuts (unchanged keys), and the
  workbench architecture document describe the choice and default.

## Verification

- `tests/gradingButtons.test.ts` covers the default, normalization, persistence,
  and subscription.
- `e2e/review-grading-style.spec.ts` verifies the default Soft wash, selecting
  Tinted outline, the `data-grading-style` result, and four distinct rating
  border hues in a stream review.
- `e2e/review-action-bar.spec.ts` continues to verify the action-slot geometry
  with the default style.
- Workbench typecheck/build and the documentation gate.

## No schema, API, or scheduler change

Appearance state only; it never reaches the library or the scheduler.
