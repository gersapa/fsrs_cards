---
title: "0268 — Review history arrows without the jump list"
summary: "The Review history footer shows only the older and newer arrows; the earlier-card counter and its jump list are removed."
status: "Accepted"
date: "2026-12-17"
---

# 0268 — Review history arrows without the jump list

- **Status:** Accepted
- **Date:** 2026-12-17
- **Related:** ADR 0252 (guest review batches and app-session trail)

## Context

ADR 0252 added an app-session trail with a footer counter ("N earlier") that opened a
jump list of graded cards. The trail footer now sits in the review header row, centered
over the sheet; the counter text dominated that row beside the card kicker and count
chip. The two arrows and the keyboard arrows already cover stepping backward and forward,
and the jump list and its **Clear history** action saw no use.

## Decision

Remove the counter button, the jump list, and its **Clear history** action from the
Review history footer. The footer renders only the `‹` and `›` arrows (plus the read-only
past-card chip while peeking). On a card wide enough for the kicker and the count chip,
the arrows are centered over the sheet on the kicker row; on narrower cards they stay in
the card footer at the bottom left of the card. ArrowLeft/ArrowRight and the trail itself
are unchanged.

## Consequences

- The trail can no longer be jumped through directly or cleared by hand; it still clears
  on reload or profile switch, and **Undo grade** still removes the restored card.
- The mode register stays trail-only and still drives the chip in the peek banner.
- ADR 0252's footer-counter and jump-list clauses are superseded; its trail, peek, and
  mode-register behavior still applies.
