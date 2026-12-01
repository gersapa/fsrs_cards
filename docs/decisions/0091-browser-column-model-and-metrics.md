---
title: "0091 — Browser column model, derived metrics, and postpone"
summary: "The Browser table had fifteen fixed columns, five defaults, no width control, a toolbar Columns menu, and no row preview. The user asked for an Anki-like…"
status: "Accepted"
date: "2026-11-06"
---

# 0091 — Browser column model, derived metrics, and postpone

- **Status:** Accepted
- **Date:** 2026-11-06
- **Amends:** ADR 0036 (the original browser table's fixed column set).

## Context

The Browser table had fifteen fixed columns, five defaults, no width control, a toolbar
Columns menu, and no row preview. The user asked for an Anki-like browser: narrow
abbreviated headers with full-name tooltips, draggable widths, a right-click header
chooser, three-state sorting, a scaled hover thumbnail, a fuller scheduling/metric set,
and a counted Postpone action. Anki's **Ease** column is a stored SM-2 field
(`cards.factor`, per-mille, initially 2500; Again/Hard/Easy change it) that FSRS does not
use, so this FSRS-only library has no equivalent value to show.

## Decision

- **Column model.** One ordered `BROWSE_COLUMNS` table drives headers, tooltips, the
  selector, defaults, and widths. Headers show short headings (`p`, `RI`, `Due`, `Int`,
  `NR`, `1R`, `Rep`, `Rev`, `Lap`, `Pos`, `Ret`, `Dif`, `ED`, `Sta`); the full name and
  description are the tooltip and accessible name. Any column, including Sort Field, can
  be unchecked; zero columns shows a **Choose columns…** empty state. The chooser's
  **Fields** submenu lists every note field in the collection; checked fields become
  columns immediately after Sort Field in note-type field order, and a field column sorts
  by that field through `note_search_fields`.
- **Defaults.** Sort Field, Decks, Priority, Desired Retention, Next Repetition,
  Interval, Last Repetition, First Repetition, Repetitions, Reviews, Lapses, Postponed,
  Retrievability, Difficulty, and Stability. Every other column (including Back, Tags,
  Note Type, Card Type, and Time average) is available but unchecked.
- **Widths.** Columns are resizable with a pointer or keyboard, reset on double-click,
  and persist under `fsrs-cards.browse.column-widths.v1`. The table uses exact column
  widths, so dragging never redistributes spare width into the other columns. **Sort
  Field** fills the remaining pane width and cannot go below 12ch + 16px; dragging it
  stores a fixed width, and double-click/Home returns to fill. Every other column's
  minimum is measured from the widest full cell on the current page (an off-screen clone
  with the cell's computed font, plus 16px padding and a 2px buffer), bounded below by
  its character floor: 3ch + 16px for `p`/`RI`/`Int`/`Rep`/`Rev`/`Lap`/`Pos`/`Ret`/`Dif`/
  `Sta`, 4ch + 16px for `ED`/`Time`. Tags and Fields-submenu columns keep a 20ch base
  minimum and still grow when their content is wider. The measured minimum is the
  default width, the drag/keyboard floor, and the `aria-valuemin`; a stored custom width
  renders at least that wide, and the table scrolls horizontally rather than ellipsizing
  values. Old numeric default widths migrate once; custom widths are untouched.
- **Selector.** Right-clicking a header opens a portaled chooser with **Fields** on top,
  then **Pin**, then the fixed column list; the toolbar Columns button is removed, and
  the Browse menu's View → Columns remains as the keyboard-accessible duplicate. The Pin
  section freezes the clicked column and every visible column to its left
  (`position: sticky` with cumulative offsets); the rest scroll under the boundary. The
  pin persists under `fsrs-cards.browse.pinned-column.v1`; a hidden pinned column falls
  back to the visible columns before it.
- **Sorting.** A header cycles ascending → descending → none. Field columns use
  `sort=field:<name>` (the `note_search_fields` join). `none` is a real API sort
  (`sort=none`) ordered by note creation and card ordinal; the initial table state is
  none. Retrievability is display-only because it changes with the clock. `sort=due`
  keeps the internal due timestamp but treats a new card (state 0, no scheduled due) as
  a missing value, so new cards sort last in both directions through the shared
  `MISSING_RULES` policy.
- **Metrics.** Priority shows the note average when a note has several cards, with each
  card type and value in the tooltip; sorting uses the average. Desired retention
  resolves card → deck → preset. Interval is current `due − last_review`. First/last
  repetition come from review-log study days. Reviews counts Review and Relearning
  state-before rows (learning excluded). Time average is mean review duration.
  Difficulty shows the stored FSRS value on its native 1–10 scale (up to one decimal);
  retrievability is computed for the visible page by `fsrs_core`. The Due cell shows `—`
  for a new card and never `New`; otherwise it shows the due day/relative time and is
  colored by state: learning yellow, relearning orange, due today light red/pink,
  overdue red. Future review cards keep the normal text color.
- **Due display.** The Due cell shows one representation at a time, chosen from the
  column chooser's **Due display** section: **Due.date** (the default — calendar day;
  learning/relearning keep their clock time) or **Due.days** (the relative offset only).
  The choice persists per profile under `fsrs-cards.browse.due-display.v1`. The
  content measurement uses the wider of the two representations for the Due column, so
  switching modes never changes the measured minimum or the column width.
- **Priority display.** The priority column shows the configured label by default,
  including the nearest label for a fractional note average. The column chooser's
  **Priority display** section switches between **Priority.labels** (the default) and
  **Priority.numbers**; the choice persists per profile under
  `fsrs-cards.browse.priority-display.v1`. Sorting remains numeric (the note average), and
  the content measurement uses the label form, so switching to numbers does not shrink
  the column. Labels are the per-user priority labels edited in Settings.
- **Ease.** No Ease column is added. The experimental **ED** column is
  `(interval ÷ stability) × 10`, rounded to one decimal with no sign (raw `350%` → `35`,
  `150%` → `15`), so it sits on a scale comparable to difficulty's native 1–10. New cards
  and zero-stability cards show "—". It is not in the default set, for the user's
  correlation test. Sorting stays on the raw ratio because the scale is monotonic.
- **Hover thumbnail.** A 500 ms dwell shows a portaled scaled replica of the review
  show-answer face as a cursor-anchored tooltip: 20 px right of the pointer, top-aligned
  and vertically clamped, at most 450 px wide (also capped to the viewport). The frame
  shrinks to the scaled card content and is never taller than 4:3 (width × 3/4); taller
  content is clipped at the bottom. The deck breadcrumb sits inside the frame, followed
  by the full front, a rule, and the back. When the right side does not fit, placement
  falls back below, then left — never above — and a viewport too small for any side uses
  the least-displaced clamped candidate. The rules live in the pure `previewPosition.ts`
  module. The card face keeps its template CSS and is scaled with `transform`; tiny type
  uses antialiasing, geometric precision, and optical sizing.
- **Postpone.** `POST /v1/cards/{id}/postpone` moves only `due` forward (days from today
  or a chosen study day), keeps the FSRS memory state, unburied the card, and appends a
  `card_postponements` event. The per-card `postponed_count` is projected into the
  Browser. Only the Postpone action increments it; reset does not clear it. The action
  is offered in the Review card menu and the Browser row menu (single or multi-selection).

## Consequences

- Migration 0034 (schema 32) adds the metric projection columns; migration 0035
  (schema 33) adds the append-only postponement table. Both rebuild the projection.
- Metrics derived from review logs are refreshed from `SqlReviewLogRepository.add`
  because the core review service saves the card before appending its log.
- Sorting by the new metrics is server-side and indexed; retrievability is deliberately
  not sortable. Field columns and `field:<name>` sort keys read `note_search_fields` with
  an outer join, so they need no schema change. The fallback Python path uses the same
  projection.
- Difficulty stays on its native 1–10 scale; ED is a fixed ×10 relative score and can
  exceed 10. Neither needs a collection-wide aggregate or a schema change.
- **Refinement 2026-11-09 — thumbnail lifecycle.** The hover thumbnail now dismisses on
  every editor-open path (selection, Enter, row menu, toolbar, floating window), on any
  pointer-down in the owning document, on a table/pane resize under a stationary pointer,
  on window blur or hiding, and on pane unmount, in addition to leaving the row, scrolling,
  and Escape. A module-level owner registry (`shell/hoverPreviewOwner.ts`) allows at most
  one Browse or Quick Search thumbnail at a time across split panes and detached windows;
  Quick Search portals into its owning document and uses the same dismissal rules. The
  fixed preview layer no longer uses paint/layout containment, because a transform-scaled
  child could leave stale composited tiles after replacement or unmount.
- **Refinement 2026-11-29 — configurable answer-side preview.** The dwell is now a
  profile preference (200–2000 ms, default 800) and the thumbnail renders only the answer
  side, without the separate front block or divider (ADR 0221). Size, cursor anchoring,
  placement fallbacks, and dismissal are unchanged.
- Automatically adjusting priority from postpone counts is **pending resolution**: it
  needs a validated signal and is not implemented here.

## References

- Anki deck options: <https://docs.ankiweb.net/deck-options.html>
- Anki ease storage: <https://github.com/ankitects/anki/blob/main/rslib/src/card/mod.rs>
- Anki review-state deltas:
  <https://github.com/ankitects/anki/blob/main/rslib/src/scheduler/states/review.rs>
- Anki card schema: <https://github.com/ankitects/anki/blob/main/rslib/src/storage/schema11.sql>
