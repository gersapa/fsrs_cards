---
title: "0248 — Quick Find during Review"
summary: "A shell-owned Ctrl/Cmd+F floating window searches and previews cards, grades one in isolation as a real sessionless review or Cram, and appends it to the Review trail."
status: "Accepted"
date: "2026-12-09"
---

# 0248 — Quick Find during Review

- **Status:** Accepted
- **Date:** 2026-12-09
- **Related:** ADR 0038 (popout panes), ADR 0059 (no direct assistant writes),
  ADR 0146 (layered Escape), ADR 0204 (ad-hoc review), ADR 0230 and ADR 0231 (Review
  history peek), ADR 0239 (Review presentation survives children).

## Context

During repetitions the reviewer sometimes needs a card that is not on the current
breadcrumb trail: an earlier card, a related card, or one just remembered. Leaving Review
to search Browse loses the current card, its timer, and the place in the queue. The Review
peek trail only covers cards graded in the current run, and the Quick Search panel is a
separate docked surface that cannot grade.

The pieces existed separately: `FloatingWindow`, Quick Search's search path, the
sessionless ad-hoc review queue, the grading endpoints, and the peek-trail data model.
What was missing was a surface that could open from any pane and a trail store that
accepted appends from outside the Review panel.

## Decision

- **Shell-owned overlay.** Quick Find is a modal floating window owned by the workbench
  shell, not a panel. The shell portals it into the active pane's owning document body,
  so a detached pane keeps it in its popout. The shell remembers the opener element and
  restores focus to it, or to that document's Review panel when the opener is gone.
- **Global chord with two exclusions.** Ctrl/Cmd+F opens or focuses Quick Find from every
  pane, including inside note-editor fields. It is ignored inside a modal dialog and in the
  Browse pane, which keeps Ctrl+F for its own search box. A second press while Quick Find
  is open focuses its search input. The same installer runs in each popout window.
- **Read-only preview.** The result list uses the shared Quick Search path; the right side
  previews the card with the same segment renderers as Review. Previewing never serves a
  presentation and never writes. Multiple choice previews the authored option order;
  correctness comes from `getNote(...).options[].is_correct` and is hidden on the front.
  A semantic note hit is resolved through `getNote`; a note with several cards shows a
  small card chooser. Preview reads `GET /v1/review/cards/{card_id}/content`, which renders
  any existing card without consulting a review queue: suspended and buried cards stay
  readable, and only a deleted card is a 404. Reviewability is a grading concern, so the
  preview must not use the ad-hoc queue as its content source.
- **Safe real grade, otherwise Cram.** Immediately before grading, the overlay re-checks
  the active session, the Cram queue, and the Standard queue for the card. With no active
  session and a Standard item it submits a sessionless real review (`session_id: null`,
  daily claims apply). Otherwise it uses Cram, which never replaces the Review queue or
  the reviewer's place; its badge and notice say that the first Cram grade of a card each
  study day schedules and later grades are practice only. A real submit refused with
  `409 daily_limit_exceeded` retries once as Cram with the same `review_log_id`; no other
  error falls back.
- **Never the card on screen.** Each Review pane publishes its live card in
  `shell/reviewLiveCard.ts`. Quick Find refuses to grade that card, a card with no
  review-ready item, and a card with no target Review pane, explaining which case applies.
  A suspended or buried card stays previewable but its grade is blocked with that state
  named; only the preview and search hide nothing.
- **Cross-pane trail append.** A graded result is appended to the target Review pane's
  trail through `shell/reviewTrailStore.ts`; the Review panel subscribes and sees it without
  remounting or reloading its queue. Only a grade that scheduled the card removes it from a
  sessionless local queue. The entry stores the pre-grade snapshot and uses the client
  `review_log_id`, so retries are idempotent and Undo prefers the exact log id.
- **Pause contract.** `review.quickFindOpened` freezes the Review card clock and suspends
  question/answer auto-advance; `review.quickFindClosed` restores the clock with the
  overlay interval removed and restarts the full auto-advance interval. The live card,
  peek index, queue, and scroll position never move. Rating, reveal, history arrows, and
  card-tool keys stay inactive while the overlay is open.
- **Owning-document rule.** The shortcut, focus capture, and portal all resolve the active
  pane's window and document; the main window is not assumed. Removing the target Review
  pane or resetting the layout closes Quick Find.

Shared pure modules moved to `src/shell/` (`reviewCard`, `typedAnswer`, `reviewPeek`,
`reviewTrailStore`, `quickSearch/`) so the shell can use them without importing a panel;
the panel files remain re-export shims and the existing tests keep their paths.

## Consequences

- A real Quick Find grade can bury siblings or trigger leech changes; Review shows those on
  its next natural reload rather than immediately.
- Recognition multiple choice marks its answer through a served presentation, so that
  preview-to-grade step writes a presentation row. Preview alone never does.
- Typed-answer entry, undo in the overlay, editor find, note-level preview, hover expansion,
  saved searches, and immediate sibling reconciliation are deferred.
- The Browse decision reads "Browse keeps Ctrl+F"; an editor-specific find can be added
  later without changing this chord's ownership elsewhere.
