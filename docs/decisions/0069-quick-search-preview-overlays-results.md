---
title: "0069 — Quick Search hover preview overlays the result rows"
summary: "The Quick Search hover thumbnail opened to the right of the hovered row (or flipped to its left near the viewport edge). That read as a separate floating card…"
status: "Accepted"
date: "2026-11-05"
---

# 0069 — Quick Search hover preview overlays the result rows

- **Status:** Accepted
- **Date:** 2026-11-05
- **Amends:** ADR 0064 (preview placement and default width).

## Context

The Quick Search hover thumbnail opened to the right of the hovered row (or flipped to
its left near the viewport edge). That read as a separate floating card beside the list.
The user asked for a temporary thumbnail that overlays part of the visible result rows,
with its right border aligned to the Quick Search box's right border and never extending
past the results edge. They also asked for a 300 px default while keeping the setting.

## Decision

- The hover preview stays a portaled, `pointer-events: none` temporary layer, but it is
  positioned over the results: `left = search box right edge - preview width`, with the
  top aligned to the hovered row (clamped to the viewport).
- Preview width is `min(configured width, results width)`, so the right edge always meets
  the search box border and the thumbnail never spills outside the results column.
- The default thumbnail width becomes 300 px; the 200–400 px setting and the 500 ms
  default delay (0 disables) are unchanged. Existing saved preferences keep their value.

## Consequences

- No portal flip logic or row-relative gap remains; the preview is anchored to the search
  bar's border box and re-placed on resize.
- The thumbnail intentionally covers the right part of the rows it previews; leaving the
  row or scrolling dismisses it as before.
- Frontend-only; no API, schema, or layout change.
