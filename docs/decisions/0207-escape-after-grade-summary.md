---
title: "0207 — Escape after a grade returns to the Review summary"
summary: "Escape during the graded pause applies the held queue and returns to the summary, including after the last card; the summary itself still ignores Escape."
status: "Superseded"
date: "2026-11-26"
---

# 0207 — Escape after a grade returns to the Review summary

- **Status:** Superseded by ADR 0241 (the graded-pause clause).
- **Date:** 2026-11-26
- **Related:** ADR 0199 (question-side Escape to the summary), ADR 0189
  (graded-card pause), ADR 0146 (Review summary and layered Escape), ADR 0200
  (Focus/Theater).

## Context

With Settings → Study → **Next card** on, a rating leaves the graded card on screen
in its revealed state with a **Next card** button and holds the queue update. ADR
0199 made the graded pause ignore Escape, so the pause had one exit: Next card. The
owner wants Escape after a grade to return to the summary, including when the graded
card was the last one, where the summary is the natural end screen.

## Decision

- **Escape during the graded pause returns to the summary.** It applies the held
  queue update exactly as **Next card** does, so the summary describes the state the
  rating produced. The grade, its review log, and its scheduling change remain; this
  is navigation, not a cancel, and no attempt is restarted.
- **The last card is included.** Escape after the final grade opens the summary end
  screen instead of doing nothing.
- **The summary's Next card opens the next card's front.** When the summary is shown
  over a pause (for example after the pane becomes active again), its Next card also
  resumes the held queue rather than returning to the paused card.
- **The summary still ignores Escape**, and overlays, dialogs, menus, and
  contenteditable surfaces still consume it first.
- **Focus/Theater back out one step per Escape:** graded card → summary (stays in
  the mode) → leave the mode.
- **No backend, schema, API, or scheduler change.**

## Consequences

- This amends the graded-pause clause of ADR 0199; the question-side and answer-side
  clauses and the summary no-op remain.
- `reviewNavigation.ts` returns `"summary"` from `escapeActionFor` while paused;
  `ReviewPanel` calls `resumeFromPause` before opening the summary, and
  `startFromSummary` resumes a held pause.
- `tests/reviewNavigation.test.ts`, `tests/reviewPresentation.test.ts`, and
  `e2e/review-next-card.spec.ts` cover the pause, the last card, and the
  presentation step.
