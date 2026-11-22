---
title: "Exact tag filter"
summary: "Make tag: match only the tag or child tags, add tagexact: for one tag, and add a Tag filter row with Include child tags."
status: "Delivered"
date: "2026-11-21"
adrs: "0169"
---

# Exact tag filter

## Objective

Stop `tag:heart` from matching arbitrary tag-name substrings such as
`uworld::topic::chronic-heart-failure`, and give users an explicit exact-tag option in the
grammar and the filter row builder.

## Requirement IDs / ADRs

ADR 0169. Builds on ADR 0036 (search syntax), 0076 (SQL/Python parity), 0096 (sidebar
facets), 0167 (filter row builder), and 0168 (shared search fields).

## In scope

- `tag:` matches the exact tag or a child tag (`heart`, `heart::failure`).
- Wildcards (`*`, `_`) remain the broad tag search (`tag:*heart*`).
- `tagexact:heart` matches only the exact tag.
- The Tag filter row: multi-value chips, searchable indented picker, and **Include child
  tags**. On emits `tag:`; off emits `tagexact:`. One Include row per term. Picking Tag
  opens the picker; it lists existing tags with note counts and synthesized `::` parents,
  and hides synthetic parents when **Include child tags** is off. Selecting a tag keeps the
  search box focused for adding more.
- Python evaluator, SQL compiler, unit tests, corpus/parity tests, and API tests.
- Help, architecture, ADR, roadmap, and slice records.

## Out of scope

- Changing deck or note-type matching.
- Any schema, migration, API, OpenAPI, or generated-client change.
- A separate tag-term UI outside the filter row.

## Acceptance criteria

- `tag:heart` does not match `uworld::topic::chronic-heart-failure`.
- `tag:heart` matches `heart` and `heart::failure`; `tagexact:heart` matches only `heart`.
- `tag:*heart*` matches tags containing heart.
- The Tag filter row switches between `tag:` and `tagexact:` for the selected tags.
- SQL and Python agree for every new corpus query.
- The one-row model and the null/duplicate rules continue to apply.

## Verification

- `uv run pytest tests/unit/content/test_browser_search.py tests/integration/content/test_browser_api.py tests/integration/content/test_search_equivalence.py tests/integration/content/test_search_corpus.py -q`
- `pnpm workbench:typecheck`, `pnpm workbench:test`, `pnpm workbench:build`
- `pnpm e2e --grep "tag rows switch"`
- `pnpm docs:check`
