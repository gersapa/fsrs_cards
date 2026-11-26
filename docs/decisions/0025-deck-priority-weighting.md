---
title: "0025 — Deck/subdeck priority weighting"
summary: "ADR 0012 made priority a card-only value and explicitly said deck/subdeck priority is not inherited. The user wants most reviews to reflect the relative…"
status: "Accepted"
date: "2026-11-01"
---

# 0025 — Deck/subdeck priority weighting

- **Status:** Accepted
- **Date:** 2026-11-01
- **Amended by:** ADR 0205 (importance tiers; `priority_weight` becomes
  `branch_importance_tenths` and card priority becomes a tier).

## Context

ADR 0012 made priority a card-only value and explicitly said deck/subdeck priority is not
inherited. The user wants most reviews to reflect the relative importance of the deck or
subdeck the learner chose, without turning that hierarchy into a scheduling parameter or a
preset option. A deck can contain several first-level branches, and the same card can be
reviewed from a deck, a subdeck, or a filtered set.

## Decision

- Priority remains app-owned metadata. Presets never store priority.
- Every deck/subdeck has a **priority weight 0–100, default 50**. It is stored on the deck,
  not on the preset.
- For a session scoped to exactly one deck, the effective order weight of a card is:

  `card priority (1–5, default 3) × first-level branch weight`

  where the branch is the immediate child of the selected deck containing the card's deck.
  The selected deck's own weight is **not** used. Cards sitting directly in the selected
  deck get the neutral weight 50.
- For a session scoped to a subdeck, the same rule applies to that subdeck's first-level
  children. A leaf subdeck therefore orders by card priority alone.
- For a filtered set that spans multiple decks, or a tag/group/card-selection scope with no
  single deck root, the order weight is the **explicit card priority only**. This keeps the
  order predictable and visible to the user.
- A weight of 0 does not remove a card; it ranks it last. The existing exploration
  randomization still injects low-weight cards so they are not starved.
- Weighted review allocation (ADR 0015) remains a separate, temporary per-session deck
  budget. It does not read or write deck priority.
- Exam plan-first priority (ADR 0020) remains above user priority.
- Priority never changes `due`, stability, difficulty, reps, lapses, retention, or review
  logs, and never triggers rescheduling.

## Consequences

- `decks` gains `priority_weight` (migration `0011_deck_priority_weight`).
- The session queue computes weights from the deck hierarchy and sorts by effective weight;
  randomization bands use effective weight rather than the raw 1–5 card band.
- Deck tooling and the Deck Options panel expose the deck weight.
- ADR 0012 is amended: its card-only ordering rule now applies to multi-deck/filtered
  scopes, while single-deck scopes use the branch multiplier.
