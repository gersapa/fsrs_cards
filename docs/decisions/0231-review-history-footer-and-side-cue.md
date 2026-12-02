---
title: "0231 — Review history lives in the card footer"
summary: "The graded-card trail moves from the Review header to the card footer beside the timer, hides until the first grade, and marks the active past-card side with a solid accent segment."
status: "Accepted"
date: "2026-12-02"
---

# 0231 — Review history lives in the card footer

- **Status:** Accepted
- **Date:** 2026-12-02
- **Related:** ADR 0230 (review history peek), ADR 0189 (graded-card pause),
  ADR 0200 (Focus and Theater)

## Context

ADR 0230 put the graded-card trail in the Review header and used a tinted active
segment for the past card's **Front / Back** control. Using the first build showed two
problems. At zero entries the header rendered `0 graded`, which reads like progress but
is a disabled control, and it competed with the session counts. The active segment was
low-contrast and could be mistaken for an unselected button.

## Decision

1. **The trail is a card footer, not a header control.** The `‹` / position / `›`
   group sits at the lower left inside the card, on the same row as the answer timer at
   the lower right. It belongs to the card surface being compared, so it stays visible
   in the peek surface and does not compete with the header's session-level counts.
2. **Zero entries render no trail.** The history group is omitted until the run has at
   least one graded card. The footer then contains only the timer when the preset shows
   one, so there is no dead control and no misleading progress text.
3. **The timer moves with the footer.** The header no longer repeats the timer. The
   same `ReviewTimer` value and the optional maximum-answer suffix render at the footer's
   right edge, including while a frozen graded pause or a peek is showing.
4. **The active past-card side is a solid accent segment.** The **Front / Back** control
   keeps its segmented shape but fills the active side with `--accent` and `--on-accent`
   at semibold weight, and a small **Side** label precedes the group. The read-only
   banner and its `read only` text remain above the card; the footer adds a small
   read-only chip while peeking.
5. **No behavioral change.** Navigation, keyboard precedence, Escape order, clock
   exclusion, auto-advance suspension, the in-memory cap, and the no-write guarantees
   are exactly as decided in ADR 0230.

## Consequences

- The header is session-level again: counts and the cram-practice note only. The
  `headerMetaWithSidebar` alignment hack and the header timer rule are removed.
- The footer is a sibling of the scrolling card body inside the card's column, so it
  stays pinned to the bottom while long card content scrolls.
- The trail label is `N earlier` live and `Past card X of N` while peeking; the read-only
  chip and the banner both state that the surface is not live.
- No backend, schema, OpenAPI, API-client, or review-log change.
