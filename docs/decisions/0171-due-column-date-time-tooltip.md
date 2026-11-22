---
title: "0171 — Due column: date-only cells with an exact-time tooltip"
summary: "Browser Due cells show clock time only for learning/relearning due today and the calendar date otherwise; the exact instant is in a tooltip, so the column fits the date."
status: "Accepted"
date: "2026-11-22"
---

# 0171 — Due column: date-only cells with an exact-time tooltip

- **Status:** Accepted
- **Date:** 2026-11-22
- **Related:** 0036 (card browser), 0087 (review due for the whole study day),
  0091 (browser column model and metrics), 0093 (unified reschedule).

## Context

The Browser **Due** column appended the clock time to learning and relearning cards
(`11/14/2026 9:30 AM`) and showed only the time when such a card was due today
(`11:41 PM`). The table measures each column from its widest full cell, so one cross-day
learning row made the Due column wide enough for date and time even though the precise
minute matters only for a step that returns later today.

Cross-day learning is real, not a formatting edge case. Learning and relearning due
instants are `review_at + step` and are deliberately not normalised to a study day
(ADR 0087); steps are free-form positive durations and accept days (`10m 1d`, `1d 3d`), and
rescheduling a non-new learning card, a full-fidelity import, or an early filtered review
can also land the next step on a later study day. The cross-day representation therefore
cannot be removed; only its clock time can.

The exact instant remains useful on demand (for example when a card looks overdue by a few
minutes), so it belongs in a tooltip rather than the one-line cell.

## Decision

- **Date mode.** `formatDueDisplay(row, "date")` in `panels/browse/browseUtils.ts`:
  - a new card (`state 0`) reads `—`;
  - a learning or relearning card with `days_until_due === 0` shows its clock time
    (`formatDueTime`);
  - every other card shows the calendar date (`formatShortDay`) with no time.
- **Days mode.** Unchanged: the relative study-day offset (`formatRelativeDays`).
- **Tooltip.** The Due `<td>` carries `title={dueCellTitle(row)}`: the exact local date and
  time (`formatTimestamp`, e.g. `Nov 13, 2026, 11:41 PM`), or
  `New card — no scheduled due yet` for a new card. `dueCellTitle` is a pure helper beside
  `formatDueDisplay`.
- **Card info.** `formatDueFact` / `formatDueCell` keep the full date, time, and relative
  offset; only the table cell changes.
- **No third mode.** The column chooser keeps **Due.date** and **Due.days**. The existing
  width probe still measures both, so switching modes never resizes the column; with the
  cross-day time gone, the measured minimum is the calendar-date width. A width the user
  dragged by hand stays stored until the header is double-clicked.
- **Sorting, filters, and search** continue to use the raw `due` instant and `due_day`;
  the projection is display-only.

## Consequences

- The default Due column is roughly the calendar-date width instead of date + time.
- A cross-day learning card no longer shows its minute in the cell; the tooltip keeps it.
- Unit tests cover the mixed rule and the tooltip text; the existing Playwright Due-display
  test also asserts the cell tooltip contains a clock time.
- No schema, API, or storage change; the Due display preference key is unchanged.
