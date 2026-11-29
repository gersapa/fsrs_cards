---
title: "0220 — Windowed rows in the Browser table"
summary: "The Browse table renders only the rows inside the viewport, with spacer rows preserving the scroll height; 1,000 rows now paint in ~720 panel nodes, sort in ~0.1 s, and scroll at ~60 fps."
status: "Accepted"
date: "2026-11-29"
---

# 0220 — Windowed rows in the Browser table

- **Status:** Accepted
- **Date:** 2026-11-29
- **Amends:** 0216 (larger pages; the table "renders up to 1,000 real rows without
  virtualisation"), 0158 (the table is not virtualised and every row is a real grid row).
- **Related:** 0036 (browser card table), 0084 (table paging), 0078 (Browser menu).

## Context

ADR 0216 raised Cards per page to 50/100/200/400/1000 (default 400) and accepted that the
table rendered every row. A production-build benchmark with a mocked 1,000-row page
measured the cost on the same machine:

| Metric | 400 rows | 1,000 rows |
|---|---|---|
| Panel DOM | 8,284 nodes / 6,000 cells | 20,280 nodes / 15,000 cells |
| Sort (fetch + render) | ~930 ms | ~3.5 s |
| Select all / none | ~80–110 ms | ~190–250 ms |
| Scroll | ~18 ms/frame (~54 fps) | ~29–32 ms/frame (~33 fps), 20–30 frames > 50 ms |

A `content-visibility` experiment made the result worse and was reverted. Interactive cost
scaled with the page, not with what the user can see, and the 1,000-row page is a supported
choice, so the table needed a rendering strategy whose cost tracks the viewport.

## Decision

### Windowed rows inside the real table

The Browse table keeps its `<table>`, sticky header, pinned columns, selection, keyboard
grid, hover preview, and drag behaviour. Only rows in `[start, end)` are mounted; a
`<tr aria-hidden="true" role="presentation">` spacer above and below carries the remaining
height so the scrollbar and paging geometry stay honest.

- `panels/browse/rowWindow.ts` owns the arithmetic: `computeRowWindow` (sanitizes
  non-finite and negative input, keeps at least one row for a non-empty page, preserves
  `topPad + (end - start) * rowHeight + bottomPad = count * rowHeight`),
  `scrollTopForRow` (`nearest` and `start` alignment, clamped to the scrollable range), and
  `rovingIndexForWindow`.
- `panels/browse/useRowWindow.ts` owns the plumbing: an rAF-throttled passive scroll
  listener, a `ResizeObserver` on the scroll container, a layout-effect clamp when the row
  count or viewport shrinks, and a `frozen` flag while a native drag is in flight.
- Row height is fixed and measured from the first rendered data row (24 px class default,
  measured value wins); the sticky header's measured height is the row area's offset.
  Because rows begin at content y = `headerHeight`, the first visible row is
  `floor(scrollTop / rowHeight)`, and the available row space is
  `clientHeight - headerHeight`.
- Four rows of overscan on each side keep fast keyboard and wheel movement smooth.

### Interaction rules

- **Scroll resets to the top when the result key changes** (grammar, meaning, match case,
  sort, direction, offset, page size, RSD, note scope). A background refresh keeps the
  position.
- **Wheel scrolling keeps logical focus.** `focusedCardId` stays the logical row; if the
  wheel unmounts it and DOM focus falls to the body, the scroll container takes focus
  (`tabIndex={-1}`) so arrows continue from that row and reveal it. Focus is never taken
  from an input or another pane.
- **Keyboard handling moved to the scroll container**, so a focused row that scrolls out
  of the window does not take the handler with it. Home/End/PageUp/PageDown, arrows, Space,
  Enter, Shift-range, Ctrl+A, Escape, and the row menu still operate on the logical row.
- **Reveal then focus.** `focusRow` focuses a rendered row directly; otherwise it scrolls
  the window to the row and a layout effect focuses it once mounted.
- **Column minimum widths are progressive.** The existing off-screen probe measures only
  rendered rows and keeps the widest value seen, so minima may grow as longer content
  scrolls into view. The accumulator resets only when the page, visible columns, or
  importance labels change; an empty window never wipes it. Rescans are debounced 100 ms
  while scrolling.
- **Drag freezes the window** so the source row stays mounted; the drag-end handler syncs
  the scroll position.
- **ARIA keeps the grid contract:** `aria-rowcount = page items + 1`, the header row is
  `aria-rowindex=1`, data rows carry their page-global `aria-rowindex`, and exactly one
  rendered row is a tab stop (`rovingIndexForWindow` falls back to the nearest rendered
  edge when the logical row was scrolled away). Spacers have no grid roles.
- Selecting, `Select all`, whole-match selection, paging, and bulk actions still operate on
  `page.items`, not on the rendered window.

## Consequences

Production build, same machine, mocked page, after the change:

| Metric | 400 rows | 1,000 rows |
|---|---|---|
| Panel DOM | 726 nodes / 331 cells | 722 nodes / 331 cells |
| Sort (fetch + render) | ~100 ms | ~116 ms |
| Select all / none | ~68 ms | ~51 ms |
| Scroll | ~16.7 ms/frame, 0 frames > 50 ms | ~16.6 ms/frame, 0 frames > 50 ms |

- Interactive cost is now bounded by the viewport (~22 rendered rows) instead of the page,
  and the 1,000-row page is the same cost as 400 rows.
- `border-collapse: collapse` makes the spacer height advisory; a sub-pixel-ish rounding
  difference is possible but does not accumulate because each spacer is computed from the
  full page height, not from the previous spacer.
- Column minima can grow slightly while scrolling through longer content; the width is
  persisted on the normal save path.
- The hover preview and drag source stay valid because the window is frozen or cleared
  when their row leaves the rendered range.
- E2E asserts use `tbody tr[data-card-id]`, `aria-rowcount`, the scroll container test id,
  and pager text; counting all `tbody tr` on a large page is no longer valid because
  spacers are `<tr>`s too.
- Tests: `tests/rowWindow.test.ts` covers the math; `e2e/browse-virtualization.spec.ts`
  covers bounded rendering, scroll window movement, Home/End/PageDown, context menu,
  hover preview, drag, and grid counts at 1,000 rows. Pager, drag, note-type,
  quick-search, and search specs were updated to the windowed DOM.
