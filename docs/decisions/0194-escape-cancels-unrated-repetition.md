---
title: "0194 — Escape cancels an unrated repetition"
summary: "Escape on the card cancels the current repetition from either side, resets the question side, and writes nothing; Escape after a rating or on the summary does nothing."
status: "Accepted"
date: "2026-11-24"
---

# 0194 — Escape cancels an unrated repetition

- **Status:** Accepted
- **Date:** 2026-11-24
- **Related:** ADR 0146 (review summary and layered Escape), ADR 0189 (graded-card
  pause).

## Context

ADR 0146 made Escape a layered gesture (`card front → Next card gate → summary`)
and deliberately let the answer side keep the key so Escape could not discard a
revealed answer. ADR 0189 removed the gate and made Escape open the summary from
the front.

The owner's intent is different: Escape should cancel a repetition — abandon the
current attempt without a rating — and that must work on the grading side too,
where the learner has revealed the answer but has not committed a rating. In
practice the answer side silently ignored Escape, which read as broken.

## Decision

- **Escape cancels an unrated repetition from either card side.** On the question
  side and on the answer/grading side, before a rating, Escape abandons the
  current attempt: no review log, no scheduling change, no daily-allowance claim.
- **The same card returns to its question side.** Typed answers, multiple-choice
  selections, the reminder, and the per-card clock reset; an answered
  multiple-choice presentation is discarded and a fresh shuffled presentation is
  served so the question side is answerable again. The card stays current and
  pending.
- **Escape after a rating does nothing.** During the graded pause the review is
  already written; Undo grade in the card actions menu is the way back.
- **Escape on the summary does nothing.** The summary still opens on mount and on
  pane activation; it is no longer an Escape target.
- **Overlays win first.** Menus, dialogs, the card info dialog, the reschedule
  dialog, and the floating Deck Options window consume Escape.
- **Focus on the document body counts as the card.** Clicking Show answer
  unmounts the focused button, so the next keydown targets the document body; the
  handler treats the body as belonging to the card rather than ignoring the key.
- **No backend, schema, API, or scheduler change.**

## Consequences

- `reviewNavigation.ts` models the cancel decision instead of layered targets.
- The Review help and the workbench architecture describe cancellation.
- Escape is a discard gesture: an accidental Escape costs the revealed answer and
  the timer, and the card restarts on its question side.
- The summary is reachable by switching panes (it opens on activation); Escape no
  longer navigates to it.

This amends the layered-Escape clause of ADR 0146 and the Escape clause of
ADR 0189.
