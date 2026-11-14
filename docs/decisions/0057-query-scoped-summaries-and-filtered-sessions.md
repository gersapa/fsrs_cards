---
title: "0057 — Query-scoped summaries and filtered sessions"
summary: "The Decks sidebar's Tags section needs to behave like a deck: clicking a tag shows a filtered summary in the Overview panel and its Study Now begins repetition…"
status: "Accepted"
date: "2026-11-04"
---

# 0057 — Query-scoped summaries and filtered sessions

- **Status:** Accepted
- **Date:** 2026-11-04
- **Related:** ADR 0020, ADR 0036, ADR 0045, ADR 0055,
  `docs/architecture/scheduling.md`, `docs/architecture/workbench.md`.

## Context

The Decks sidebar's Tags section needs to behave like a deck: clicking a tag shows a
filtered summary in the Overview panel and its Study Now begins repetition on that
portion. Browse's `tag:` term matches a tag and all descendants, which is what the tag
tree's rolled-up counts represent. The session scope's existing `tag` field is an **exact
tag-name match** and cannot express that set. Scoped exports already establish the
Browser grammar as a server-side way to resolve a query to records.

## Decision

- Add a Browser-grammar **query scope** alongside the existing card selectors:
  `CardFilter.query`, `SessionScope.query`, and `ScopeSchema.query`. The content service
  resolves it with `search_card_ids` (the unbounded counterpart of the Browser search)
  and intersects it with the deck/tag/group/card scope so active-deck, suspension, and
  soft-delete rules remain authoritative.
- `GET /v1/stats/overview` accepts `query`. The report filters its rows with the same
  search and scopes review logs, today's study figures, the heatmap, and the done estimate
  to the matched cards. `OverviewStatsOut` echoes the query. A `tag:<path>` query uses the
  unquoted tag path as its title; any other query uses `Search: <query>`.
- The Overview panel's shared scope becomes `{deckId, query, label}`. An empty scope is
  All Decks. A tag row emits a query scope; the panel renders the same summary, study, and
  heatmap widgets and hides Add (no deck). Deck and All Decks scopes clear the query.
- A query-scoped Study Now starts a **filtered session** with
  `scope.query`, `filtered: true`, and `include_new: true` explicitly, then emits
  `session.started`. Filtered sessions keep their existing semantics: snapshot membership,
  ahead disabled, and reviews that bypass the normal daily allowances. The Review panel
  needs no change because it already renders the active session.
- Today rows open the Browser with the corresponding query for now. Today-based filtered
  summaries/sessions by name or date are deferred and would reuse the same query scope.
- The exact `scope.tag` field remains for existing callers; the new UI uses `query` so
  parent tags include descendants.

## Consequences

- A tag behaves like a virtual deck without creating a persistent deck or note.
- Query resolution is a Python scan of the denormalized Browser rows, matching the cost
  of the Browser and Graphics statistics and the scoped-export precedent. Large libraries
  pay that cost per summary/session start; an index-backed resolver is a future
  optimization.
- The statistics and session JSON are additive: sessions without `query` load with
  `None`, so the scope schema version stays 1.
- Tag counts in the sidebar remain note counts from `GET /v1/tags`, while the summary
  shows card counts; the difference is documented rather than papered over.
