---
title: "0162 — Note GUID and card ID columns in the Browser"
summary: "Expose the stable note GUID and the per-card card_id as unchecked, display-only Browser columns and copy actions, without a schema change."
status: "Accepted"
date: "2026-11-20"
---

# 0162 — Note GUID and card ID columns in the Browser

- **Status:** Accepted
- **Date:** 2026-11-20
- **Amends:** 0091 (Browser column model, derived metrics, and postpone)
- **Related:** 0039 (embedded card editor), 0053 (note identity and future sync),
  0158 (Browser whole-match selection).

## Context

Notes carry a permanent, user-unique `guid` (UUID v7 for application-created notes; imports
preserve their own value). Cards have no separate GUID: each card has its own `card_id` UUID
and a `card_definition_id` binding it to a note, template, and ordinal. One note can produce
several cards, and those cards share the note's GUID.

The Browser is one row per card. Its row payload carried `card_id`, `card_definition_id`, and
`note_id`, but not the stable note `guid`, and the header chooser offered no identity column.
The GUID is the value users need when matching a row to an import, a scoped export, a support
report, or a future sync record; the card ID is the value they need for one specific card.

## Decision

- **Row payload.** Add `guid` (the note GUID) to `BrowserRowOut`. The Browser projection read
  joins `notes` on `(user_id, note_id)`; `browser_cards` keeps no GUID column and the schema
  does not change. The plain-table read used by the rebuild path selects the same value.
- **Columns.** Add two entries to `BROWSE_COLUMNS`: **Note GUID** and **Card ID**. Both are
  unchecked by default, display-only (no sort key), and render in a monospace face. They
  appear in the right-click header chooser, the View → Columns list, pinning, width
  persistence, and the column model automatically.
- **Copy actions.** Card info lists both identity facts with a Copy button beside each. The
  row menu adds **Copy note GUID** (enabled for one note) and **Copy card ID** (enabled for
  one card). Clipboard writes use the owning window so a detached Browse popout still works.
- **Not included.** No `guid:`/`cid:` search key, no sort, and no export column. The values
  are identity aids, not scheduling or search facets.

## Consequences

- A note with several cards shows the same Note GUID on each of its rows; Card ID differs per
  row. This is intentional: the GUID identifies the note, the card ID identifies the row.
- The column is wide because it shows the full 36-character UUID. It starts hidden, is
  resizable, and the measured-width rule from ADR 0091 gives it the full-value minimum once
  enabled.
- The identity values stay read-only display data; no new write path, user-owned row, or
  migration is introduced.
