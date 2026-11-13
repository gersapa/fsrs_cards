---
title: "0067 — Today buckets use query-scoped summaries"
summary: "The Today section's buckets (is:due, added:1, edited:1, rated:1, prop:due<0) opened the full Browser with the filter applied, while tag rows opened a…"
status: "Accepted"
date: "2026-11-05"
---

# 0067 — Today buckets use query-scoped summaries

- **Status:** Accepted
- **Date:** 2026-11-05
- **Amends:** ADR 0057 (which left Today rows on the Browser for the first slice).
- **Related:** ADR 0064, `docs/architecture/workbench.md`.

## Context

The Today section's buckets (`is:due`, `added:1`, `edited:1`, `rated:1`, `prop:due<0`)
opened the full Browser with the filter applied, while tag rows opened a query-scoped
Overview summary and could start a filtered session. The user asked for Today to behave
like tags: a filtered summary and Study Now over the bucket.

## Decision

- Clicking a Today row emits `overview.scopeRequested` with the bucket query and a
  `Today: <bucket>` label. The Overview query report and Study Now's filtered session already
  support arbitrary Browser-grammar queries, so no new API, schema, or session behavior is
  introduced.
- The row highlights while its query is the active Overview scope, mirroring the Tags
  section.
- The Today bucket semantics stay as documented: Due/Added/Edited/Studied/Overdue counts
  cover today and the previous study day where applicable, and the row count can differ
  from the filtered summary's card total (for example, Studied counts review logs). The
  filtered session snapshots the matching cards when it starts.
- Deck and pinned rows gain **Open in Browser** in their row menus, using the existing
  `deck:<path>` Browser query. This is a UI shortcut; it does not change scheduling or
  review behavior.

## Consequences

- Today, Tags, and the Quick Search all use one query-scope vocabulary; the Browser remains
  available for deck cards through the row menu rather than as the Today click destination.
- No backend or contract change; the existing query scope and filtered-session machinery
  carry the behavior.
