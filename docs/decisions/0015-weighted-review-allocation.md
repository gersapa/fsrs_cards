---
title: "0015 — Weighted review allocation"
summary: "A weighted review session lets the learner allocate a limited session across decks by relative importance or exam blueprint frequency (e.g., cardiology 50,…"
status: "Accepted"
date: "2026-10-31"
---

# 0015 — Weighted review allocation

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

A weighted review session lets the learner allocate a limited session across decks by
relative importance or exam blueprint frequency (e.g., cardiology 50, genetics 7.5)
without treating deck weights as card priority.

## Decision

- Weighted review is an explicit session mode started by the user. It targets
  **REVIEW-state cards only**; NEW cards are excluded and introduced through the normal
  new-card path. Learning/relearning cards are shown outside the allocation and can make
  the session exceed the target; the session dialog states this.
- Deck/subdeck weights are relative ratios, entered as **0–100 with one decimal**, stored
  as **integer tenths (0–1000)** for exact SQLite/PostgreSQL arithmetic. They are
  normalized across the selected decks.
- A deck uses its nearest explicit weight, then its parent’s. Absent weight is different
  from explicit `0`:
  - absent: inherit nearest explicit ancestor, or ask/error if none;
  - explicit `0`: no cards from that deck;
  - all selected weights `0`: error.
- The user sets a session target card count. Due-card allocation is bounded by each
  deck’s preset’s remaining review allowance; with ahead disabled, the target is the
  smallest of the user target, the sum of per-preset allowances, and eligible due cards.
  With ahead enabled, the target is not reduced by allowances; due cards fill first and
  ahead cards fill the remainder, bypassing allowances.
- Allocate slots with normalized weights and largest-remainder rounding. Cap each deck at
  its eligible cards (due first, then ahead) and at its preset’s due allowance. Redistribute
  surplus by bounded water-filling over the remaining eligible counts, with deterministic
  tie-breaks (fractional remainder, then deck ID).
- Fill order:
  1. due cards in the deck, up to its allocation;
  2. ahead cards in the same deck, within the horizon, up to the remainder;
  3. redistribute unused slots to other decks with eligible cards, same order.
- Weighted + filtered review is not combinable in v1. Ahead is a mode on a weighted
  session, not a separate session kind; ahead items are tagged `ahead` at item level and
  consume the weighted target.
- Weights can be saved in reusable named profiles and overridden per session. The editor
  accepts a single value with an optional min–max helper that computes the midpoint.

## Consequences

- Weighted review respects daily review limits for due cards; only ahead bypasses them.
- The allocation algorithm lives in one pure module with table-driven tests for rounding,
  ties, exhaustion, and multi-preset caps.
- Parent-weight inheritance is independent per selected deck; two children without weights
  each inherit the parent value.
