---
title: "0168 — Shared search fields and the launcher model"
summary: "Extract one shared grammar + meaning search field component for Browse and Quick Search; Quick Search stays an always-live launcher while Browse keeps its table, filter, pin, and save controls."
status: "Accepted"
date: "2026-11-21"
---

# 0168 — Shared search fields and the launcher model

- **Status:** Accepted
- **Date:** 2026-11-21
- **Related:** 0036 (card browser), 0099 (Browse search layers and Quick Search),
  0167 (Browse filter row builder).

## Context

Browse and Quick Search already share the same search engine: the Browser grammar,
the meaning field, AND combination, match case, minimum similarity, and result semantics.
Their search bars had drifted: Browse used side-by-side fields with Go, Live, Pin, Clear,
Filter, and Help; Quick Search used a stacked meaning field with per-field clear buttons and
only Aa and Help. The user asked for one visual language and then asked why the two
surfaces should behave differently.

The distinction that matters is **what the surface is for**:

- **Search** (Quick Search) is a launcher: find something fast, then open or review it.
- **Browser search** is a workspace: refine, inspect, sort, filter, select, and bulk-act.

## Decision

- **One shared `shell/SearchFields.tsx`.** It renders the grammar input, the meaning field
  with the sparkle, the single **Aa** match-case toggle, **Clear**, and the `?` guide. Both
  panels use it, so placeholders, labels, parsing, match case, and the semantic field cannot
  drift.
- **Browse supplies surface slots.** The shared row accepts `beforeMatch`, `afterMatch`,
  and `afterClear` nodes. Browse passes **Go**, **Live**, **Pin**, and **Filter**; Quick
  Search passes none. The draggable grammar/meaning divider is a Browse-only separator.
- **Quick Search stays a launcher.** It is always live with the existing 200 ms debounce,
  Enter opens or reviews the focused card, and it keeps its short result list, hover
  preview, block selection, and **Open in Browser**. It has no filter rows, pin, saved
  searches, table chrome, pagination, or Go/Live mode.
- **Shared semantics, different surfaces.** Match case, grammar, meaning, AND combination,
  minimum similarity, and result semantics are identical. The surface differences are
  explicit and documented rather than accidental.
- **Use the available width.** The shared row and Browse form no longer cap at 1040px; the
  grammar and meaning fields stretch into the toolbar's free space, with wrapping on narrow
  panes.
- **No backend, schema, API, OpenAPI, or generated-client change.**

## Consequences

- A future search control is added once and offered to each surface through props/slots,
  rather than copied into two search bars.
- Quick Search remains fast and compact; it is not a second Browser. Users who need
  filters, pin, saved searches, sorting, or bulk actions use **Open in Browser**.
- Enter keeps its surface-specific meaning: Browse submits, Quick Search reviews the
  focused card.
- Adding Go/Live/Pin/Filter to Quick Search later would be a deliberate launcher-model
  change, not a styling update.
