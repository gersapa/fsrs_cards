---
title: "0169 — Exact tag filter semantics"
summary: "Make tag: match only the tag or its child tags, add tagexact: for a single tag, and expose Include child tags in the Tag filter row; arbitrary tag-name substrings now require wildcards."
status: "Accepted"
date: "2026-11-21"
---

# 0169 — Exact tag filter semantics

- **Status:** Accepted
- **Date:** 2026-11-21
- **Related:** 0036 (browser search syntax), 0076 (search read model),
  0096 (sidebar facets), 0167 (filter row builder), 0168 (shared search fields).

## Context

`tag:heart` was implemented as a substring search over the whole tag name. In a library
with hierarchical tags such as `uworld::topic::chronic-heart-failure`, it matched tags that
merely contained “heart” somewhere in a segment, so the Browser returned many more cards
than the `heart` tag's note count. The documented intent is “the tag or a child tag”, and
users reasonably read `tag:heart` as the tag `heart` and its `heart::…` children.

## Decision

- **`tag:name` matches the exact tag or its child tags.** `tag:heart` matches `heart` and
  `heart::failure`; it does not match `uworld::topic::chronic-heart-failure`.
- **Wildcards are the explicit broad search.** `tag:*heart*` and `tag:heart*` still match
  inside tag names; `*`/`_` keep their documented meaning.
- **`tagexact:name` matches only that tag name.** It has no child-tag or substring fallback.
- **Both engines agree.** The Python evaluator and the SQL compiler use the same
  exact/prefix/wildcard semantics; the corpus and parity suites cover it.
- **The Tag filter row exposes the choice.** `Tag` is a multi-value categorical row with a
  searchable indented picker and **Include child tags**. On emits `tag:`; off emits
  `tagexact:`. The one-Include-row-per-term rule applies.
- **No schema, migration, API, OpenAPI, or generated-client change.**

## Consequences

- `tag:cardio` no longer finds `cardiology` implicitly; the user writes `tag:cardio*` or
  `tag:cardiology`. The help explains this.
- Existing saved searches keep their text but may return fewer rows until the user adds a
  wildcard or uses the exact tag they meant.
- A tag's note count and the Browser's card rows can still differ when a note generates
  several cards, or when a parent tag includes child tags.
- `tag:` remains the sidebar facet's subtree form; `tagexact:` is available in the search
  box and through the Tag filter row.
