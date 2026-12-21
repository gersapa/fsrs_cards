---
title: "0241 — Review returns to the Overview instead of a pre-flight summary"
summary: "Review has no pre-flight summary; Escape leaves for the Overview for the origin scope, the Overview gains a current-session block, and Review shows an end screen after the last card."
status: "Accepted"
date: "2026-12-08"
---

# 0241 — Review returns to the Overview instead of a pre-flight summary

- **Status:** Accepted
- **Date:** 2026-12-08
- **Related:** ADR 0146 (review summary and layered Escape), ADR 0199 (question-side
  Escape), ADR 0207 (graded-pause Escape), ADR 0204 (ad-hoc review), ADR 0045 (review
  streams and sets).

## Context

The Overview is the scope dashboard: it already shows the counts, workload, and
maturity for All decks, a deck, or a browser query. Starting Study Now from it then
opened Review on a pre-flight summary that restated the same figures and required an
extra click before the first card. Session summaries also carried the only place for a
set's limits, target, and weighted coverage, so the summary could not simply be
deleted without moving that information.

## Decision

- **No pre-flight summary.** Review opens directly on the first card for every origin:
  the sessionless stream, a deck/query scope, a filtered or weighted set, and a resumed
  set. `ReviewSummary`, its model, and the Notes-editor "resume past the summary" flag
  are removed.
- **Escape leaves Review for the Overview.** On the answer side Escape still cancels
  back to the question side. On the ungraded question side Escape abandons the
  repetition (no review log, scheduling change, or allowance claim) and returns to the
  Overview. During the graded Next-card pause Escape applies the held queue exactly as
  Next card does, then returns to the Overview. Focus/Theater exit one step first.
- **The Overview is the return point.** It is re-scoped to the origin: a deck (with its
  descendants) or a browser query. Scopes the Overview stats cannot express — an
  explicit card selection, a saved group, a revision target, several decks, or a scope
  that excludes new cards — only focus the Overview; the current-session block carries
  the details. A card-selection Overview scope is a follow-up slice (it needs a
  `card_ids` parameter on the stats endpoint).
- **Previous scope is remembered.** A Review return stores the scope it replaced and the
  Overview header offers one-step **Back**. A plain deck/tag/All-decks change clears it.
- **Current-session block.** The Overview shows the active session's mode, scope,
  counts, new/review limits, target, and weighted coverage, plus an **Open review**
  action. The session's **Review ahead** control moves here from the Review summary.
- **End screen.** After the last card Review shows a completion screen for the finished
  stream, ad-hoc queue, or set, with its counts and a **Back to Overview** action. A
  finished set's screen stands until the next study starts (Study Now or a new session),
  which clears it.
- **No backend, schema, API, or scheduler change.**

## Consequences

- This supersedes the summary-first clause of ADR 0146, the question-side clause of ADR
  0199, and the graded-pause clause of ADR 0207. The answer-side cancel behavior remains.
- Shared session-metric helpers move to `shell/sessionMetrics.ts` so the Overview never
  imports the Review panel; the panel import boundary stays intact.
- `reviewNavigation.ts` models `overview` as the destination and no longer has a
  `summary` view; `presentationEscapeActionFor` maps it to leaving the mode.
- The Review panel's workload fetch and summary clock are removed; the per-card clock
  starts when the card is shown.
- Follow-ups: a `card_ids` Overview scope for browser selections, and any session data
  the Overview should show that is not already in `SessionStateOut`.
- Superseded clause (ADR 0275): Focus/Theater no longer exits one step before the
  Overview. The summary takes over the active mode, and Escape on the summary exits it.
