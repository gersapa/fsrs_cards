---
title: "0093 — Unified Reschedule action"
summary: "The workbench had two overlapping scheduling actions. Set due date allowed any target, including today or a past day, and recorded nothing. Postpone required a…"
status: "Accepted"
date: "2026-11-06"
---

# 0093 — Unified Reschedule action

- **Status:** Accepted
- **Date:** 2026-11-06
- **Amends:** ADR 0028 (Review card menu), ADR 0066 (Browser row menu), ADR 0091
  (the Postpone section and the `card_postponements` table).

## Context

The workbench had two overlapping scheduling actions. **Set due date** allowed any target,
including today or a past day, and recorded nothing. **Postpone** required a target later
than the card's current due and recorded a counted event. Both appeared in the Browser row
menu and the Review card menu, and a third copy of Set due date appeared in the Browser
Cards menu. The Browser dialog also exposed two full-width inputs (a day number and a
native date field) even though the desired interaction was a compact short-form box and a
clickable calendar.

The clarified model is one operation. The user sets an **absolute target study day** —
today plus a short duration, or a day picked on a calendar — and the server compares that
target with each card's own due day. A later target is a postponement, an earlier target is
an advance, and the same day is a no-op. The intent is per card, not per dialog, so a mixed
selection works without a separate mode.

## Decision

- **One endpoint.** `POST /v1/cards/{card_id}/reschedule` with
  `CardRescheduleSchema { days?: int (>= 0), date?: YYYY-MM-DD }`, exactly one.
  `days` is counted from today's study day. The response is
  `CardRescheduleOut { due, outcome: "postponed" | "advanced" | "unchanged",
  postponed_count }`.
- **Absolute target.** The target cannot be before today. New cards are refused; they have
  no review due date. Only `cards.due` changes — stability, difficulty, steps, and review
  logs stay untouched — and the card is unburied.
- **Per-card classification.** `new_due > card.due` is postponed, `<` is advanced, `==`
  is unchanged. A changed card appends one `card_schedule_changes` row with `kind`,
  `old_due`, `new_due`, the absolute days moved, and the timestamp.
- **One counter.** Only `kind='postponed'` increments the Browser's `postponed_count`
  (the **Pos** column). Advances are logged but have no visible counter. Reset does not
  clear the count.
- **Removed actions.** `POST /cards/{id}/due-date` and `POST /cards/{id}/postpone`, their
  schemas, service methods, client methods, and every "Set due date…" and "Postpone…" menu
  entry are removed. The Browser row menu, Browser Cards menu, and Review card menu each
  carry exactly one **Reschedule…** entry.
- **One shared dialog.** `RescheduleDialog` in `src/shell/reschedule/` is used by Browse
  and Review. It has a One day / Spread toggle, a compact duration box accepting
  `d/w/m/y` with decimals and spaces (`1d`, `3w`, `4m`, `2.5m`, `1y`, `2y 3m`; a bare
  number is days, so `3` and `3d` are the same; months are 30 days, years 365), a `?`
  button whose tooltip explains the format and the selected card's relative due status, and
  one inline month calendar. The box sits to the right of its question and is focused
  empty on open; Enter applies and Escape cancels. The calendar selects one day
  in One day mode; in Spread mode the first click sets the start, the second sets the end,
  the range stays highlighted, a third click starts a new range, and Clear resets it.
- **Spread.** Distribute the selected non-new cards evenly across the inclusive start/end
  range, priority 5 first (earliest days); ties use the earlier due day and then the card
  id. Spread is disabled unless more than one non-new card is selected.
- **Deferred.** A per-card relative delay based on each card's own due day ("mercy") is not
  part of this decision. It needs its own discussion and design.

## Consequences

- The separate "move a due date earlier with an uncounted action" workflow is gone.
  Reschedule is the only manual due-day action; every later move counts in Pos, including
  administrative moves that the old Set due date would not have counted.
- The Browser and Review menus lose one action each and gain one shared window. The same
  format and the same runtime path apply everywhere.
- Migration `0036_card_schedule_changes` renames the append-only postponement table to
  `card_schedule_changes`, adds `kind`, copies existing rows as `postponed`, rebuilds the
  Browser projection, and bumps the schema to 34. (Migration `0037` later bumps to 35 for
  the unrelated Browser editor setting.)
- The event row keeps `old_due`, `new_due`, and `days` for audit and future analysis even
  though only the kind and the Pos count are surfaced.
- Automatically adjusting priority from postpone counts remains pending resolution, as in
  ADR 0091.

## References

- ADR 0091 — Browser column model, derived metrics, and postpone
- ADR 0028 — Review card actions
- ADR 0066 — Browser row keyboard and context menu
