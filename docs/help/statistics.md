---
title: "Statistics"
summary: "Statistics is the library summary: retention, again and lapse rates, reviews logged, the next seven days, recent workload, and the interval distribution."
status: "Active"
date: "2026-11-20"
---

# Statistics

**Statistics** is the compact library summary. It reads the same review history
as the Graphics Statistics window but presents the headline numbers and tables
instead of the six graph tabs.

Open it from the **Statistics** activity or the command palette. The header
shows the retained-review day range and a **Refresh** button. The panel refreshes
itself after a review, an undo, or a session end.

## Headline tiles

- **Retention** — the share of reviews that were recalled, with the review count
  for the range.
- **Again rate** — the share of reviews answered Again, with the lapse count.
- **Lapse rate** — lapses divided by reviews.
- **Reviews logged** — the number of reviews in the range, with the session-item
  kind breakdown underneath.

## Tables

- **Next 7 days** — the number of cards due on each of the next seven study
  days.
- **Recent days** — the last ten study days with reviews answered and time spent
  in minutes.
- **Interval distribution** — how many cards currently sit in each interval bin,
  from the shortest to the unbounded top bin.

Statistics is read-only: it never schedules, resets, or edits a card. The
[Graphics Statistics](graphics-statistics.md) window has the Anki-style graphs and
its own graph-order and visibility settings.

The **?** in the Statistics header opens this page.

Related help: [Graphics Statistics](graphics-statistics.md), [Review](review.md),
[Session history](history.md).
