---
title: "Quieter Review counts and faster flag picking"
summary: "The Review header counts use neutral text with state-colored dots, the kicker flags with a glyph, and F advances through the flag palette while Space or Enter applies the choice."
status: "Delivered"
date: "2026-12-09"
adrs: "0043, 0100"
schema: ""
---

# Quieter Review counts and faster flag picking

## Objective

The four stream counts in the Review header used the full card-state palette at 14px,
so the saturated hues competed with the card. The kicker's flag indicator was a colored
circle rather than the flag glyph used by the flag button. The flag palette also required
moving the highlight and then staging a choice before Enter committed it.

## Changes

- **Header counts:** Due, learning, review, and new stay neutral secondary text and each
  is preceded by a 6px state-colored dot. The dot color mixes the state token 70% with
  secondary text, following the softer retrievability treatment. Session headers remain
  plain text.
- **Kicker flag:** the colored circle is replaced by the shared filled `FlagGlyph` at
  11px, colored by the `--flag-*` token. The `Flagged: <label>` title and the absence of
  an indicator when unflagged are unchanged.
- **Flag palette:** F still opens the palette on the stored flag. Each further F advances
  the highlight through Red, Orange, Green, Blue, Yellow, White, and No flag, wrapping.
  Space and Enter both apply the highlighted choice; Escape cancels. Left/Right keep
  moving the highlight and now move the checked state with it. Click-to-commit,
  right-click clear, and outside-click close are unchanged. The behavior is shared by
  Review (live and past card) and the Notes/Browse editor.
- **No contract or schema change:** no API, OpenAPI, migration, or scheduler change.

## Verification

- `tests/flags.test.ts` covers the cycle order, wraparound, No flag, and legacy 7.
- The flag-button E2E covers opening without advancing, F cycling, Space/Enter accept,
  Escape cancel, the glyph, and click/right-click behavior. The card-tools, review-history,
  and review-next-card E2E cover the same flow in Review, the past card, and the Notes
  editor.
- `pnpm workbench:typecheck`, `pnpm workbench:test`, `pnpm workbench:build`, the targeted
  Playwright specs, and the documentation tests pass.
