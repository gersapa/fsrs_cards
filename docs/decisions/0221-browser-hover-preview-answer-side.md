---
title: "0221 — Browser hover preview shows the answer side with a configurable delay"
summary: "The Browser row thumbnail now waits a user-set 200–2000 ms (default 800) and draws only the card's answer side, keeping the 450 px, 4:3, cursor-anchored frame."
status: "Accepted"
date: "2026-11-29"
---

# 0221 — Browser hover preview shows the answer side with a configurable delay

- **Status:** Accepted
- **Date:** 2026-11-29
- **Amends:** 0091 (hover-thumbnail dwell and content; it also still recorded the retired
  500 ms dwell), 0197 (the consequence that the Browser hover preview "still shows both
  faces as a compact overview").
- **Related:** 0090 (profile-local UI preferences), 0220 (the windowed table keeps the
  preview valid).

## Context

ADR 0091 introduced the Browser hover thumbnail: a scaled, cursor-anchored replica of the
review face, revealed after a fixed dwell, originally 500 ms and later 800 ms. It rendered
the front, a divider, and the back. The first Browser column already shows the front (the
sort field), so the front block duplicated information and pushed the answer below the
4:3 clip for taller cards. The dwell was a module constant and could not be tuned.

## Decision

- Add `hoverPreviewDelayMs` to the profile-local search preferences
  (`SearchPrefs`, `fsrs-cards.search.v1`), normalized on read and write to 200–2000 ms
  with an 800 ms default. Settings → **Browser search** exposes it as **Row preview
  delay (ms)**. Preferences saved before the field existed load with the default.
- The thumbnail renders only the answer side: the structured `preview.back` face with its
  choices and correct-answer marking, the revealed image-occlusion face, or the plain
  `row.answer` text when the note type is unavailable. The separate front block and the
  divider between faces are removed.
- Sizing and placement are unchanged: at most 450 px wide (capped to the viewport),
  shrink-to-content, never taller than 4:3, anchored 20 px right of the pointer with
  below-then-left fallbacks. The deck breadcrumb, dismissal rules, and the single-owner
  registry (ADR 0091 refinement) are unchanged.
- A changed preference applies to the next hover. A pending reveal or a visible thumbnail
  is not restarted or dismissed by the change.

## Consequences

- Stock Basic-family and other back templates that include `{{FrontSide}}` still repeat
  the question inside the answer, so the thumbnail can show it above the answer; that is
  template-defined, not a re-added front block.
- A custom back without `{{FrontSide}}` shows only its answer content. A genuinely empty
  back leaves a short frame with the deck breadcrumb.
- Image-occlusion thumbnails now show only the revealed face; the hidden mask face and
  divider are gone.
- Multiple Choice keeps its back-template choices and correct-answer marker.
- No backend, schema, migration, or API-contract change.
