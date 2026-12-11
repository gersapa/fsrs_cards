---
title: "0254 — Review history forgetting curve"
summary: "The Review history dialog gains a collapsed, read-only forgetting curve sampled by fsrs_core, with first/last range modes and a difficulty hover readout."
status: "Accepted"
date: "2026-12-10"
---

# 0254 — Review history forgetting curve

- **Status:** Accepted
- **Date:** 2026-12-10
- **Related:** ADR 0231 (Review history footer and side cue), ADR 0249 (Review card
  stats context), ADR 0005 (FSRS scheduling authority).

## Context

Anki's Card Info screen shows a native forgetting curve below the repetition table: each
repetition resets recall to 100%, FSRS decays it between repetitions, the past is solid, the
future dashed, a dashed line marks desired retention, and hovering a point reports date,
elapsed time, retrievability, and stability. Our Review history dialog shows the table but
not the curve, so a reviewer cannot see how memory moved between repetitions or how it will
move before the next one.

The dialog already has the newest review rows, the Next row, and the current desired
retention. The full review log, the preset version of each log, and the preset's optimize
history are available server-side. The graph is analysis only; it must never write cards,
logs, presets, or sessions and must not reimplement FSRS in the app or the browser.

## Decision

### One read-only, engine-sampled endpoint

`GET /v1/cards/{card_id}/forgetting-curve?range=week|month|year|all&mode=first|last`
returns a sampled series, the review instants, the domain, the forecast end, and the due
instant. The service loads the card's full ascending review log, the presets, and their
optimizations, then delegates to a pure builder. The only FSRS calls are
`SchedulerEngine.retrievability_at` and `retrievability_at_seconds`; interval, range,
sampling, and forecast logic live in the reviews module and contain no FSRS math.

### Segments and decay

- Each review opens a segment carrying its `stability_after` and `difficulty_after`.
- A closed interval ending at the next review uses the **next log's** decay, which is the
  decay in effect when that repetition was graded; this matches the table's `Ret`.
- The open tail uses the **card's current preset** decay, matching the Next row. Stability
  and difficulty remain the last review's post values.
- A reset (`state_before is NEW`) starts a new segment. The renderer does not connect
  across it, and the reset review has no pre-grading value.
- A card that is currently `NEW` has no forecast tail; its last review still renders as a
  spike, but no decay is invented after it.
- Retrievability is clamped to `[0, 1]`; raw seconds are clamped to `u32`; invalid
  stability or decay skips the point rather than failing the request.

### Windows

- `first`: from the first review to `first + N days` (N = 7, 30, or 365).
- `last`: the last N days ending now, plus the forecast.
- `all`: the whole history plus the forecast; the mode is echoed but does not change the
  domain.
- The frontend owns the adaptive default: Week at 7 days of history or less, Month at 30,
  Year at 365, otherwise All time.

### Forecast

The dashed line reaches the real due date, then extends by one scheduled interval ("if I
miss it once"). The extension has a one-day floor so sub-day learning steps stay visible
and a 365-day cap so a long interval cannot flatten the history. An overdue card starts the
extension at today. The due date is returned separately and marked on the chart.

This replaces Anki's first-interval heuristic (arbitrary end, unrelated to the schedule)
and a raw 2–5× multiplier (negative for overdue cards, unbounded for long intervals).

### UI and tooltip

The curve sits below the table in a native `<details>` disclosure. It starts collapsed
when the profile has no saved choice; opening or closing it is remembered per profile
through `profileStorage`, the same seam the Review stats collapsibles use. The summary is
the chip; the expanded panel offers a
`From start / Up to now` toggle and the four range chips, with labels that switch between
First and Last. The SVG uses the chart tokens, a bottom-to-top green/blue/red gradient, a
dashed target line, a due marker, and solid/dashed segment runs.

Hover reports Date, Elapsed, Retrievability, Stability, and Difficulty. Retrievability is
the estimate at the hovered instant; Stability and Difficulty are the values written by the
last completed review and change only at the next review. At a review spike R is 1 and S/D
are that review's post values; the table's `Ret` is the pre-grading value. The tooltip is
pointer-only; the repetition table remains the accessible data view.

The builder caps the response at about 1200 points and 300 review markers, preserving
segment boundaries and setting `truncated` when samples are dropped.

## Alternatives rejected

- **Client-side FSRS math:** violates the hard boundary that `fsrs_core` owns scheduling
  and retrievability.
- **Adding points to `CardContextOut`:** the Review stats sidebar never renders them and
  the context is fetched on every card change.
- **Anki's first-interval forecast heuristic:** visually compact but unrelated to the
  card's schedule.
- **A 2–5× now-to-due multiplier:** negative when overdue, unbounded for long intervals,
  and not an interpretable review unit.

## Consequences

A new public endpoint and response schemas; the OpenAPI snapshot and generated client
change. The dialog fetches lazily on first expand and caches per `mode:range`. No schema,
migration, or write path changes. The historical-decay rule differs from Anki, which applies
the current decay to the whole history; ours matches our own table's stored `Ret`.
