---
title: "Graphics Statistics"
summary: "The Graphics Statistics window shows the same review history as Anki's graphs. Select Graphics statistics on the fixed activity bar, then choose Open Graphics…"
status: "Active"
date: "2026-11-13"
---

# Graphics Statistics

The Graphics Statistics window shows the same review history as Anki's graphs. Select
**Graphics statistics** on the fixed activity bar, then choose **Open Graphics Statistics
panel** in the sidebar.

The original **Statistics** panel is separate and unchanged. Continue to use it for its
retention tiles, forecast tables, interval distribution, and session-kind breakdown (see
[Statistics](statistics.md)); both views read the same review history, but neither replaces
the other. Graphics Statistics is read-only: it never schedules, edits, or deletes cards.

## Scope controls

- **Deck** — `Collection (all decks)` or one deck. A deck includes all of its
  subdecks. The deck picker uses full `Parent::Child` paths.
- **Search** — the browser's search grammar (`tag:`, `deck:`, `note:`, `is:`,
  `field:` and the rest). Press **Search** to apply it; **Clear** removes it.
- **last 12 months / all history** — the calendar's range. Every graph keeps its
  own range control.
- The three-dot menu has **Refresh** and **Reset graph options**.

## Tabs

The window is split into six focused tabs; each tab shows only its own graphs.

| Tab | Graphs | Why they belong together |
|---|---|---|
| Calendar | Calendar | A year-at-a-glance view of when studying happened. |
| Workload | Today, Added, Future Due | What was done today, what was added, and what is coming due. |
| Collection | Card Counts, Reviews | The composition of the collection and the volume of reviews answered. |
| Retention | Retention, Review Intervals | How well cards are remembered and when they return. |
| Card Memory | Card Stability, Card Difficulty, Card Retrievability | FSRS characteristics of individual cards — not collection or habit statistics. |
| Review Habits | Hourly Breakdown, Answer Buttons | Supporting detail about when and how you answer, rather than headline results. |

Each graph is movable inside its tab: drag its **⠿** grip, or focus the grip and
press **Alt+Left/Right**. The per-tab order and the last selected tab are remembered
in this browser profile.

## Graphs

| Graph | What it shows | Controls |
|---|---|---|
| Today | Reviews answered today, split into Learning, Young, Mature, and Relearning. | — |
| Future Due | Cards scheduled for each future day, with a cumulative line. | Backlog, 1 month / 3 months / 1 year / all |
| Calendar | Review counts for each day of the selected year. Darker/lighter cells mean fewer/more reviews. | Year arrows |
| Reviews | Reviews or study minutes per day, week, or month. | Time, 1 month / 3 months / 1 year / all |
| Card Counts | New, Learning, Relearning, Young, and Mature cards as a pie. | Separate suspended/buried cards |
| Review Intervals | Current review-card intervals and their median. | 1 month / 50% / 95% / all of the distribution |
| Card Stability | Current FSRS stability and its median. | 1 month / 50% / 95% / all |
| Card Difficulty | Current FSRS difficulty on a 0–100% axis, colored easy to hard. | — |
| Card Retrievability | Probability that each review card is recalled today, plus average retrievability and estimated total knowledge. | — |
| Retention | Pass rate (Hard/Good/Easy) of reviews of cards in the Review state at least one study day after their previous review; learning, relearning, and same-day reviews are excluded. | Young / Mature / All column emphasis |
| Hourly Breakdown | Reviews answered in each local hour, with the success-rate line. | 1 month / 3 months / 1 year |
| Answer Buttons | Again/Hard/Good/Easy presses for Learning, Young, and Mature cards. | 1 month / 3 months / 1 year |
| Added | Cards added over time. | 1 month / 3 months / 1 year / all |

Suspended cards stay out of the Future Due schedule and the Card Counts pie;
buried cards remain in their New/Learning/Young/Mature slices. The Card Counts
toggle moves both suspended and buried cards into their own slices, and the
footer total then covers every current card.

## Choosing graphs

Open **Settings → Statistics** and clear any graph you do not want. The checkboxes
are grouped under the same six tab titles. The choice is kept in this browser profile and
applies immediately to an open Graphics Statistics window; **Show all graphs** restores
the full set. Hiding a graph changes only the display, never the library; a tab whose
graphs are all hidden says so instead of disappearing.

The active tab is stored under `fsrs-cards.statistics.active-tab.v1` and each tab's
graph order under `fsrs-cards.statistics.graph-order.v1`. The ⋯ menu resets the graph
options or the per-tab order.
