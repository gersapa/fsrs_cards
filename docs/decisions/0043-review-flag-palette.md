---
title: "0043 — Six-color flag palette shown inline in the review menu"
summary: "ADR 0028 gave the review card-actions menu an Anki-style flag submenu with seven fixed colors (Red, Orange, Green, Blue, Pink, Turquoise, Purple) plus Clear.…"
status: "Accepted"
date: "2026-11-02"
---

# 0043 — Six-color flag palette shown inline in the review menu

- **Status:** Accepted
- **Date:** 2026-11-02

## Context

ADR 0028 gave the review card-actions menu an Anki-style flag submenu with seven fixed
colors (Red, Orange, Green, Blue, Pink, Turquoise, Purple) plus Clear. In practice the
extra colors were unused, the submenu cost a click and hid the card's current color, and
the palette did not match the six flags users wanted: red, orange, green, blue, yellow,
and white.

## Decision

- The selectable palette is **six colors**: Red (1), Orange (2), Green (3), Blue (4),
  Yellow (5), White (6). Pink, Turquoise and Purple are no longer offered. White is a
  real flag color, not a "clear" affordance.
- The palette renders **inline on the `Flag card` row**, as colored dots to its right.
  There is no flag submenu. The White dot is an off-white gray, flat-filled like the
  others (no border), so the row reads as one set. The current flag is marked with a
  focus ring on its dot.
- Clicking the **currently set** flag clears it; the card then has no flag. Browse's bulk
  `Flag…` picker keeps an explicit `No flag` entry.
- The card-actions popover widens from 232px to 272px to fit the six swatches.
- Token mapping changes: `--flag-5` becomes yellow and `--flag-6` becomes off-white.
  `--flag-7` stays purple as the browser's marked-note row accent and is not a flag.
- The stored flag remains an integer and the API keeps accepting 0–7 so older libraries
  still load. Under the new palette a stored 6 renders as White and a stored 7 renders as
  `Flag 7`; both can be cleared by clicking them off. The browser's flag filter, column
  labels, and bulk `Flag…` picker show the same six entries plus No flag.

This supersedes only the flag-color and flag-UI portion of ADR 0028; the rest of that ADR
stands.

## Consequences

- One click sets a flag and the current color is visible without opening a submenu.
- Browse, Review, and the card info dialog share one palette and one set of labels.
- No migration is required. Legacy flag 6 values change appearance from turquoise to
  white; legacy 7 values remain readable and clearable.

## Amendments

- 2026-11-02: the first draft used a gray "no flag" swatch; it was replaced with White as
  a sixth flag color, with click-to-clear for removal.
