---
title: "0013 — Desired retention scopes and rescheduling"
summary: "The app uses FSRS’s desired_retention only; “forgetting index” is a legacy term and must not appear as a stored field. Users need retention defaults at several…"
status: "Accepted"
date: "2026-10-31"
---

# 0013 — Desired retention scopes and rescheduling

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

The app uses FSRS’s `desired_retention` only; “forgetting index” is a legacy term and must
not appear as a stored field. Users need retention defaults at several scopes without
ambiguous precedence, and changing retention affects intervals, not ordering.

## Decision

- The only stored/used term is **desired retention** (`0 < R < 1`). No forgetting-index
  column, API field, or UI state; it may appear only as an explanatory legacy term.
- Precedence:
  `card > temporary session override > persistent group override > nearest subdeck > deck > preset`.
- **Card-level retention always wins**, including inside a session. A temporary session
  override applies only to cards without a card-level override and is never persisted to
  cards.
- Deck/subdeck overrides resolve to the **nearest explicit ancestor**, then parent; if no
  ancestor has one, the preset default applies.
- If a session includes cards affected by conflicting persistent group retention
  overrides, block the session and require the user to choose one group. Cards with a
  card-level override are unaffected and do not trigger the block.
- The app resolves the full chain into **one scalar** and passes it as
  `deck_retention_override` on every `submit`, `preview`, and `reschedule` call.
  `fsrs-core` only knows card/deck/preset sources, so logs for group/subdeck/session
  overrides record `retention_source = deck`. Store the true source in session-item or
  override metadata if audit matters.
- Changing retention is **prospective by default**: existing cards keep their due dates
  until their next real review. An explicit “apply and reschedule now” action replays each
  affected card’s logs under the current configuration, card by card; there is no batch
  API. It never fabricates reviews or rewrites logs.
- `reschedule` replays **all** logs for a card, including ahead/filtered logs. Those were
  real reviews and must remain part of the memory history.
- Weighted review may use a temporary session override through the same mechanism.

## Consequences

- Every submit/preview path must use the same resolved value; tests cover this.
- Reschedule-now on a large deck iterates cards and may need background progress.
- Retention-source statistics cannot distinguish group/subdeck/session; the app’s own
  metadata is the only place to recover provenance.
