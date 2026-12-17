---
title: "0269 — Past-card header without the peek banner"
summary: "The peek banner is removed; a past card uses a PAST CARD chip with Front/Back in its top row, and long note-type names cap at 32 characters with an ellipsis and full-name tooltip."
status: "Accepted"
date: "2026-12-17"
---

# 0269 — Past-card header without the peek banner

- **Status:** Accepted
- **Date:** 2026-12-17
- **Related:** ADR 0230 (review history peek), ADR 0231 (review history footer and
  side cue), ADR 0252 (guest batches and app-session trail), ADR 0268 (arrows without
  the jump list)

## Context

The peek banner below the review surface repeated state that the top-row arrows and
`PAST CARD` chip already conveyed and made a past card look unlike the live card. A
second row also competed with the card kicker for vertical space. Long note-type names
in the kicker could crowd the header row, especially once the past-card controls sit
beside it.

## Decision

1. **No separate peek banner.** A past card is marked by the existing `PAST CARD` chip
   in its top row. The visible position (`N of M`), rating (`rated ...`), and mode chip
   (`STANDARD` / `FORCED` / `CRAM`) are removed; the trail still stores the mode register
   internally. The review header's queue-count chip and expanded controls are hidden
   while a past card shows, so counts belong only to the active current card.
2. **Front / Back moves beside the chip.** The history arrows keep the live card's
   position (centered above the sheet on a wide card, bottom-left footer on a narrow
   card). The `PAST CARD` chip and the **Front** / **Back** segmented control sit in the
   top row to the right of the kicker. The active side stays a solid accent segment.
   Hovering the control shows `Space and Enter flips the card`; the same hint is exposed
   to assistive technology.
3. **Accessibility keeps the context.** The past card's accessible label still names its
   trail position, rating, side, and past-card status. A visually hidden polite status
   region updates with the same information when stepping through the trail.
4. **Note-type names are capped.** The review card kicker (live and past card) shows at
   most 32 code points for the note-type name, including the ellipsis, and ellipsizes
   earlier if the row is too narrow. The full name is always available in the hover
   tooltip and the span's accessible label.
5. **No behavioral change.** Navigation, keyboard precedence, Escape order, clock
   exclusion, auto-advance suspension, the in-memory trail, and the no-write guarantees
   remain as decided in ADR 0230 and ADR 0252.

## Consequences

- The peek banner, its mode chip, and the visible **Side** label are removed; the
  banner/mode-chip/visible-side clauses of ADR 0231 and ADR 0268 are superseded.
- The past card reads like the live card: the top row is the kicker plus its controls,
  and the compare surface differs only by the `PAST CARD` chip, Front/Back, and the
  return-to-current action.
- Long note-type names no longer push the kicker or collide with the top-row controls.
- No backend, schema, OpenAPI, API-client, or review-log change.
