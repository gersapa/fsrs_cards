---
title: "0113 — Tabbed note-editor card preview"
summary: "The live preview in the Notes panel and the Browse embedded editor showed Front of the Card and Back of the Card stacked with a draggable, profile-persisted…"
status: "Accepted"
date: "2026-11-10"
---

# 0113 — Tabbed note-editor card preview

- **Status:** Accepted
- **Date:** 2026-11-10
- **Supersedes:** the stacked-preview clause of ADR 0035 only; that record's toolbar,
  Preview window, top-bar, two-state toggle, and action-placement decisions stand.

## Context

The live preview in the Notes panel and the Browse embedded editor showed **Front of the
Card** and **Back of the Card** stacked with a draggable, profile-persisted divider. The
stack divided a small pane between two faces, and the preview did not apply the active
template's CSS (ADR 0040), so a styled card type did not look like Review. Users asked for
a tabbed preview that shows one face at a time and matches the card as reviewed.

## Decision

1. The live preview has **Front** and **Back** tabs. Front is selected whenever a card is
   opened. The chosen face survives editing and saving, and opening another card resets to
   Front: New, a different note, a different Card type, and a Note type change.
2. **Back** renders the card as Review does after **Show answer**: question and answer for
   Basic and Cloze, the revealed result for Multiple Choice, and the mode-aware revealed
   image for Image Occlusion. It carries no review chrome (no Show answer button, rating
   buttons, or typed-answer input). Image Occlusion remains non-interactive in the pane,
   with no mask toggle.
3. The pane and the Preview window apply the active template's scoped CSS
   (`render.css`, ADR 0040) inside a `.card` content root, so author `.card` rules resolve.
   The Preview window stays interactive (selection, Show answer, and the rating preview).
4. The Front/Back divider and its persisted split are removed. The old
   `fsrs-cards.notes.preview-split.v1` key is ignored and left untouched.
5. A face with no content says “Empty front” or “Empty back”; no tabs render when the note
   generates no card.

## Consequences

- One face gets the full pane and the preview matches the Review card for CSS-bearing note
  types.
- ADR 0035's stacked-preview clause is superseded; its other decisions remain in force.
- Tests cover the default face, keeping the chosen face while editing and saving, resetting
  on opening a card, the Back face per note type, Image Occlusion reveal, and scoped CSS.
- The Preview window remains the interactive preview; the live pane is display-only.
