---
title: "Importance tiers"
summary: "Replace card priority 1–5 with global importance tiers a/b/c, note defaults and per-card overrides, a renamed branch importance, and format v3, without changing scheduling."
status: "Delivered"
date: "2026-11-24"
adrs: "0205"
schema: "55"
---

# Importance tiers

## Objective

Replace the coarse per-card priority with three named importance tiers so a learner can
express exam-preparation judgment once per note and override it per card, while a deck can
carry a relative branch emphasis and the Browser can set note or card importance in bulk.
The feature stays ordering/allocation-only:
it never changes due dates, intervals, retention, daily limits, review logs, or FSRS
parameters.

## Delivered behavior

- **Tiers and labels.** a = Vital (9.0), b = High-Yield (5.0), c = Testable (2.0). Labels
  and values are global per user, editable, >0 and <10, stored as integer tenths 1–99, and
  must stay ordered a > b > c.
- **Resolution.** Explicit card tier > explicit note tier > c. `notes.importance` is
  nullable and `card_importance` stores only overrides. The deck/subtree default tier was
  removed by ADR 0206, so there is no `deck` importance source.
- **Branch importance.** `decks.priority_weight` is renamed `branch_importance_tenths`
  (1.0–9.9, integer tenths 10–99, default 50). A single-deck scope orders by `card value × branch / 50`; multi-deck
  and filtered scopes use the card value alone.
- **Browser and search.** The projection carries `importance_tier` and
  `importance_source`, plus the note average and per-card breakdown. The numeric value is
  joined from the labels, so a label edit needs no reindex. Search and sort expose
  importance; `prop:priority` remains a one-release alias.
- **Sessions.** Importance-first and due-first order keys use the effective value.
  Learning stays first. Randomization and weighted allocation are unchanged.
- **UI.** Settings edits the three labels; Deck Options edits branch importance; the note
  editor sets the note tier (**Default (c)** clears it); Review sets or clears a card
  override; Browse shows the column, filter, sort, and a bulk menu with **Set note
  importance** (all sibling cards inherit) and **Set card importance** (selected cards
  override, the direct/default action); Transfer maps the
  `#importance column`; the exam planner labels the action field **Plan order**.
- **Formats v3.** `.fsz`/`.fszd` archive format 3, library JSON 3, and `.fszc` 3. The notes
  table and delimited text use the `#importance column` directive. Legacy v1/v2 archives
  and v2 `.fszc` containers reset old priorities to c and report the count; library JSON
  accepts v2/v3 (v1 is rejected); a v3 record with no importance field inherits.
- **Exam planning.** The app-facing action field is `plan_order`; the adapter passes the
  resolved tier 1–3 as `user_priority` scope metadata.
- **Migration.** `0057_importance_tiers`, schema 55. Old card priorities are discarded
  (all cards resolve to c), old labels are replaced by the defaults, and branch importance
  maps the old 0–100 value with `max(10, min(99, old))` (0 and 1–9 become 10, 100
  becomes 99).

## Amendment (ADR 0206)

The deck/subtree default importance tier was removed after delivery. Resolution is now
**card > note > c**, `importance_source` is `card`/`note`/`default`, and migration
`0059_remove_deck_default_importance` drops `decks.default_importance_tier` and its check
at schema 57. Formats stay v3; export omits the retired field and import ignores it.
Branch importance, note defaults, and card overrides are unchanged.

## Verification

- Backend: resolution, label validation/monotonicity, browser projection refresh, session
  ordering, import/export v3 and dual-read reset, assistant, exam planning, migration
  up/down; ruff; mypy.
- Frontend: Settings, Deck Options, note editor, Review, Browse, Transfer, exam planner;
  client typecheck/test; workbench typecheck/Vitest/build.
- Contract: `pnpm openapi:export` with no diff, then client generation/typecheck/test.
- E2E: browse, card actions, review, note editor, transfer, session, assistant, planner.
- Docs: `pnpm docs:generate`, `pnpm docs:check`, and the architecture documentation test.

## Boundary

No sibling repository change. `fsrs_core` scheduling and the read-only optimizer contract
are unchanged; handoffs are recorded under `docs/tasks/handoffs/`.
