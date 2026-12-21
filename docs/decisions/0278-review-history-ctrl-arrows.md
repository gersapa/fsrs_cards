---
title: "0278 — Ctrl/Cmd+Left and Ctrl/Cmd+Right walk Review history"
summary: "Review history uses Ctrl/Cmd+ArrowLeft and Ctrl/Cmd+ArrowRight instead of plain arrows, leaving plain arrows to the card and its controls."
status: "Accepted"
date: "2026-12-21"
---

# 0278 — Ctrl/Cmd+Left and Ctrl/Cmd+Right walk Review history

- **Status:** Accepted
- **Date:** 2026-12-21
- **Related:** ADR 0230 (review history peek), ADR 0252 (guest batches and the
  app-session trail), ADR 0268 (Review history arrows without the jump list),
  ADR 0269 (past-card header).

## Context

Plain `ArrowLeft` and `ArrowRight` moved along the Review history trail on both
the live card and a past card. Plain arrows are also ordinary navigation and
rating keys elsewhere, so comparing earlier cards could happen accidentally
while moving around the card. The footer's `‹`/`›` controls and the Review pane
should use the same modified chord as other workbench shortcuts.

## Decision

- **Ctrl/Cmd+ArrowLeft walks older; Ctrl/Cmd+ArrowRight walks newer.** Right
  from the newest past card returns to the live card, and the oldest entry
  clamps. Meta works for macOS, matching the other workbench chords.
- **Plain arrows no longer step history.** Plain `ArrowLeft` and `ArrowRight`
  keep their normal card, field, and rating-key behavior. Alt, Shift, auto-repeat,
  IME composition, AltGraph, and typing/media/dialog/menu targets still keep
  their keys.
- **The `‹`/`›` buttons stay clickable** and advertise `Control+ArrowLeft` /
  `Control+ArrowRight` (with Meta alternatives) in their hover titles and
  `aria-keyshortcuts`.
- Settings → Keyboard shortcuts, Review help, and the keyboard-shortcut help
  list Ctrl/Cmd+Left and Ctrl/Cmd+Right. No backend, schema, API, scheduler, or
  storage change.

## Consequences

- History comparison is deliberate and cannot be triggered by a plain arrow
  press on the live card.
- The app-session trail, read-only past-card surface, and footer buttons behave
  as before; only the keyboard chord and its labels change.
