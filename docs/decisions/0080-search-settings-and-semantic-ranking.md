---
title: "0080 — Search settings, semantic ranking display, and scope"
summary: "The search limits were fixed in code: Quick Search showed 1–4 rows with no route to the full result set, Browse always requested 30 semantic notes, its typed…"
status: "Accepted"
date: "2026-11-05"
---

# 0080 — Search settings, semantic ranking display, and scope

- **Status:** Accepted; amended by ADR 0084 (Quick Search rows 1–20 with exact totals and
  expansion; semantic default 40), ADR 0089 (the Scope is the persisted pinned filter),
  and ADR 0099 (Scope is removed; the pinned search holds grammar and meaning and the
  meaning is a separate search field).
- **Date:** 2026-11-05
- **Related:** ADR 0036 (card browser), ADR 0064 (Quick Search), ADR 0072 (semantic
  mode), ADR 0076 (browser search read model), ADR 0077 (card projection),
  `docs/architecture/workbench.md`, `docs/help/browse.md`.

## Context

The search limits were fixed in code: Quick Search showed 1–4 rows with no route to the
full result set, Browse always requested 30 semantic notes, its typed filter was always
empty, and it discarded the retrieval scores. The user asked for sane defaults that are
adjustable in Settings, a larger Quick Search list that points to the Browser when it
fills, a configurable semantic result count, a visible relevance rank/similarity, and a
scope for semantic search that does not reuse the keyword filter tree.

## Decision

### Settings

Add a profile-local `fsrs-cards.search.v1` preference module, surfaced in
Settings → **Browser search** (no backend schema or migration):

- **Semantic results (notes)** 1–100, default 30.
- **Minimum similarity** 0–90%, default 0 (off). The percentage is cosine similarity, not
  a probability.
- **Cards per page** 50/100/200, default 100.
- **Index batch size** 25–200, default 100 (advanced; the backend still caps a request at
  200).

Quick Search's **Rows shown** rises from 1–4 to **1–10**, default 2. The Live, Match case,
and Semantic toggles stay in the toolbar; Settings holds the numeric behavior.

### Retrieval

`POST /v1/retrieval/search` accepts `limit` up to **100** (default 10) and an optional
`min_score` in −1…1. Ranking still scans every indexed candidate; `min_score` removes weak
hits before the limit is applied. Callers that need a smaller bound (the assistant
`find_related` tool) keep it.

### Browser relevance ordering

`GET /v1/browser/cards` accepts `sort=relevance` **only with `note_ids`**. The ordered note
ids become a portable SQL `CASE note_id WHEN … THEN rank` key ahead of the existing
sort-field tiebreakers; the Python fallback and the service's page decoration apply the
same rank order. This is a read-only contract addition; the maintained read model still
filters, counts, and paginates.

Semantic mode defaults to relevance order and renders a **Match** column (`#1 · 87%`) for
each card, using its note's rank and similarity. The column is independent of the saved
column set. Leaving semantic mode restores the previous keyword sort if relevance is still
selected.

### Semantic scope

A **Scope** popover on the semantic icon narrows the candidate notes before ranking:
whole library, decks, tags, note types, card state, flags, or a custom Browser-grammar
filter. The value is passed as retrieval `filter` and shown as a removable chip. The left
filter tree stays inert; a minimum-similarity empty state explains the threshold and points
to Settings.

### Quick Search full list

Quick Search requests `rowsShown + 1`, displays `rowsShown`, and when the extra result
exists shows “More results are available in the Browser” with an **Open in Browser**
action. The intent carries `semantic: true` when Quick Search was in semantic mode; Browse
enables semantic mode (or reports unavailability) before applying the query. The extra row
is discarded before selection, preview, keyboard navigation, and Review, so those flows are
unchanged.

## Consequences

- No schema migration. The OpenAPI snapshot and generated client types change for the
  retrieval limit, `min_score`, and the `relevance` sort value.
- A 100-note retrieval response carries each note's fields; Browse only needs identities
  and scores, so a future ids-only mode is the documented payload fallback.
- Relevance ordering adds a CASE key to the read-model order compiler; if it destabilizes
  the SQL path, the fallback is to show the Match column without changing the order.
- Match case remains a keyword-table preference; semantic scope is resolved by the
  retrieval service's case-insensitive lexical filter.
- Quick Search's one-extra-row probe is negligible and makes the “more results” notice
  truthful instead of a guess.
- All settings remain profile-local UI conveniences; no note, card, FSRS state, or schedule
  is affected.
