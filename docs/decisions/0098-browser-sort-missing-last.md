---
title: "0098 — Browser rows with no value sort last"
summary: "Browse sorting had no explicit no-value policy. interval, firstreview, and lastreview used raw column order, so SQLite put NULLs first ascending while…"
status: "Accepted"
date: "2026-11-08"
---

# 0098 — Browser rows with no value sort last

- **Status:** Accepted
- **Date:** 2026-11-08
- **Amends:** ADR 0036 (browser sort contract), ADR 0091 (browser sorting)
- **Clarifies:** ADR 0076 (SQL and Python search equivalence)

## Context

Browse sorting had no explicit no-value policy. `interval`, `first_review`, and
`last_review` used raw column order, so SQLite put NULLs first ascending while PostgreSQL
put them last; `difficulty`, `stability`, `easyness`, `time_average`, and field columns
used an ad-hoc `CASE` that put NULLs first ascending. The Python oracle did the opposite:
nulls last ascending and first descending. Because the SQL path picks the page window
before the Python re-sort, a mixed library could show the wrong rows on a page, not merely
a different order. Users browsing or selecting rows asked for no-value rows to stay at the
bottom in both directions.

Zero is not universally "no value": due today, priority, interval below 0.1 days, and 0%
retrievability are real values. The policy must be column-aware.

## Decision

- **One shared policy.** `modules/content/browser_sort.py` owns the classification and both
  sort engines consume it. `is_missing`/`browser_value_key`/`sort_browser_rows` drive the
  Python oracle; `MISSING_RULES` drives the SQL `CASE` expressions.
- **No value, always last.** Missing rows sort below rows with a value in both ascending
  and descending order. The missing flag is always ascending; only value keys and
  tie-breakers follow `direction`.
- **What counts as no value.**
  - NULL: `interval`, `first_review`, `last_review`, `difficulty`, `stability`,
    `time_average`; `easyness` when interval is NULL, stability is NULL, or stability is
    `<= 0`.
  - Zero: `reps`, `reviews` (review_count), `lapses`, `postponed`, `flag`.
  - Blank: `sort_field`, `answer`, `tags`, `deck`, `card`, `card_type`, `note_type`, and
    `field:<name>` (absent row or empty string).
  - Never: `due`, `retention`, `priority`, `state`, `added`, `edited`, `none`, and the
    relevance rank.
- **Tie-breakers stay deterministic.** Every sort keeps `note_id`, `definition_ordinal`,
  `card_id` after the value keys, so missing groups and equal values are stable.
- **Relevance.** Rank remains primary; the sort-field blank rule applies only as a
  tie-break inside each rank.
- **No contract shape change.** `sort` remains a string query parameter; the response
  model, schema, and OpenAPI snapshot are unchanged.

## Consequences

- Mixed reviewed/unreviewed libraries now sort consistently between SQLite and PostgreSQL
  and between the SQL and Python backends, including pages that straddle the value/
  no-value boundary.
- Ascending no longer surfaces never-reviewed cards first. `is:new`, `flag:0`,
  `prop:reps=0`, and the sidebar filters are the way to find those rows.
- Selection, drag, bulk actions, and undo are unaffected: they key off `card_id`, and
  sorting only changes row order.
- The leading `CASE` may stop SQLite/PostgreSQL from using an index-ordered scan for blank
  text sorts (`sort_prefix`, `answer_prefix`, `tags_prefix`, `template_name_fold`). Metric
  columns were already unindexed. Measure with `scripts/benchmark_browser_search.py`; the
  dependency-free `CASE`/`OR`/`COALESCE` form is portable across both dialects.
- Tests cover the shared policy directly, SQL/Python parity for every sort and both
  directions, and pagination windows around the missing boundary.
