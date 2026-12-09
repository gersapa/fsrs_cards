---
title: "0146 — Review summary page and layered Escape"
summary: "Every Review flow opens on a read-only pre-flight summary; Escape walks a card-front → Next card gate → summary hierarchy without writing a review."
status: "Superseded"
date: "2026-11-14"
---

# 0146 — Review summary page and layered Escape

- **Status:** Superseded by ADR 0241 (the summary-first clause).
- **Date:** 2026-11-14
- **Related:** ADR 0045 (review stream, sets, sessions), ADR 0057 (query-scoped summaries
  and filtered sessions), ADR 0087 (due for the whole study day), ADR 0104 (Next card gate
  and repetition restart).

## Context

The Review panel currently opens directly on a card (or on the optional Next card gate)
regardless of where the review came from. There is no pre-flight view of the set's scope,
counts, limits, target, or workload, and Escape has no panel-level meaning. A learner who
wants to check what they are about to study must start the first card, and a learner who
wants to stop a repetition has no way back except rating it or leaving the panel.

The Next card gate already provides a ready screen between cards and a repetition reset
when it is re-armed (ADR 0104). The Review panel already subscribes to every session and
scope event, so it can show a summary before the first card without changing the session
model.

## Decision

- **Summary first.** The Review panel opens on a summary for every origin: the sessionless
  stream, an explicit set, a filtered or weighted set, a resumed set, and a newly started
  set. The summary is shown on mount, when the pane becomes active, and when a new
  session/scope starts; ordinary data reloads and the transition after a session ends do
  not re-show it.
- **Read-only stream.** The ordinary review stream stays sessionless (ADR 0045). Its
  summary is a read-only pre-flight view of the current scope and queue counts; no session
  is created for ordinary review.
- **Summary content.** The set's scope/criteria (`describeSessionScope`, or the review
  scope label), its counts (stream due/learning/review/new; session
  remaining/reviewed/planned/skipped plus pending states), the available daily counts,
  session limits, target/weighted coverage/ahead when present, and an Overview workload
  estimate when one deck/query scope can answer it. Card-selection sets say “N cards
  selected”; the query/tag/group/deck scope is shown when the session stores it.
- **Next card.** The summary's primary button opens the first card front directly. The
  Next card gate is not inserted between the summary and the first card.
- **Layered Escape.** Escape walks `card front → Next card gate → summary`. Escape on the
  summary does nothing. Escape on the answer side does not abandon the repetition. Escape
  on the front abandons the current repetition: no review log, no scheduling change, no
  allowance claim; the timer/presentation/selection reset and the same card stays pending
  behind a one-off Next card gate. The one-off gate works even when the Settings → Study →
  Next card preference is off; the preference still controls normal post-rating gating.
- **Overlay priority.** Menus, dialogs, the flag popover, and the floating Deck Options
  window own Escape first. The review hierarchy only runs when the pane is active, the
  event was not already consumed, and no dialog/menu/input owns focus.
- **No completion screen.** After the last card of a session the panel keeps today's
  fallback to the stream; the summary appears again on the next open.
- **Create then summarize.** Filtered sets are created before their summary because the API
  has no session preview; leaving at the summary leaves the set active or paused.
- **No backend or schema change.** The summary uses existing session/stream/overview data;
  the Escape flow is workbench-only.

## Consequences

- The ordinary Review panel now has a pre-flight screen; tests and help that expect a card
  immediately after Study Now or a session start must dismiss the summary (the E2E support
  helper does this by default).
- The summary re-appears after switching panes, and the per-card clock does not run while
  it is shown; the same card stays pending.
- The workload estimate is omitted or annotated for card-ID and multi-deck scopes, which
  the Overview stats endpoint cannot represent as one scope.
- An abandoned multiple-choice front leaves an unanswered presentation record (existing
  serve behavior) but no review log, scheduling change, or allowance claim.
- Session completion remains the stream fallback, not a completion summary.
