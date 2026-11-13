---
title: "0036 — Card browser and its search syntax"
summary: "The workbench had a Browse & Start panel, which is a session launcher: deck/tag scope, ordering, and randomization for a new session. It is not a card browser.…"
status: "Accepted"
date: "2026-11-01"
---

# 0036 — Card browser and its search syntax

- **Status:** Accepted; superseded in part by ADR 0039 (the read-only detail pane became
  an embedded card editor). Amended by ADR 0072 (optional `note_ids` filter), ADR 0076
  (SQL search path and maintained search read model), and ADR 0080 (`relevance` sort).
- **Date:** 2026-11-01
- **Vocabulary:** follows ADR 0031.

## Context

The workbench had a **Browse & Start** panel, which is a session launcher: deck/tag
scope, ordering, and randomization for a new session. It is not a card browser. Anki
users expect a Browse window that lists every card in a sortable table, supports query
terms (`deck:`, `tag:`, `is:`, flags, dates, properties), shows the selected note's
fields, and acts on a selection.

There was no card-level listing endpoint. `GET /v1/notes` lists notes with a deck filter
and an opaque cursor only, and its `CardOut` rows carry no flags, suspension, burial,
deck path, or note-type name. The session queue API is not a search API and its counts
exclude/inclusion policies would leak into the browser.

The requirement is a local-first browser: it must behave the same on SQLite and
PostgreSQL, and search semantics must not drift between the two.

## Decision

### Panel and activity

Add a **Browse** activity (magnifier icon, first after Library) that opens the `browse`
panel. The panel contains its own Anki-style filter sidebar, so it does not depend on the
contextual sidebar's deck tree. The existing session launcher is renamed **Start Session**
(panel type `browser` keeps its key) to distinguish it from the browser. Layout schema
stays version 6: a new activity and panel type are backwards compatible, and old layouts
parse unchanged.

### API

`GET /v1/browser/cards` accepts:

- `query` — the search expression (empty lists everything)
- `sort` — `sort_field`, `answer`, `card`, `deck`, `due`, `state`, `reps`, `lapses`,
  `difficulty`, `stability`, `priority`, `flag`, `added`, `edited`, or `tags`
- `direction` — `asc` or `desc`
- `limit` (1–500, default 100) and `offset`
- `note_ids` — optional repeated UUID filter used by semantic mode to project note-level
  retrieval hits onto their cards (ADR 0072); absent means unfiltered, an empty set matches
  nothing

It returns `BrowserPageOut`: `total`, `offset`, `limit`, and `items`. Each
`BrowserRowOut` is one card: card and note IDs, note type key/name, template key/name and
ordinal, deck ID and full `Parent::Child` path, the note's fields and field names, the
sort field's name and text, the second field's text as `answer`, tags, FSRS state/due/
reps/lapses/stability/difficulty, priority, flag, suspended, buried, marked, created/
edited timestamps, and the last review instant.

The endpoint lives in the content module because cards and notes are content. It reads
through a dedicated `BrowserRepository` port implemented by
`SqlBrowserRepository`: one joined read over cards, card definitions, notes, templates,
priorities, flags, suspensions, and burials, plus a note-tag read. Search filtering and
sorting happen in the service. That keeps JSON-field text search and multi-column sort
portable without dialect-specific `json_extract`/`->>` SQL; the cost is loading the
user's card rows per query, acceptable for a local library. If a library becomes large
enough to matter, an index-backed query is a later ADR, not a silent change to semantics.

### Search language

`modules/content/search.py` parses the term set and evaluates it against a `BrowserRow`:

- bare words match any field not marked `exclude_from_search`
- `field:value` matches one named field; unknown keys are treated as field names
- `deck:name` matches the deck or its subdecks; `note:name` matches a type name or key
- `tag:name` matches the tag or its child tags (`tag:geo` finds `geo::europe`)
- `is:` — `new`, `learn`, `review`, `due`, `suspended`, `buried`, `flagged`, `marked`,
  `young`, `mature`. `due` means non-new, due now, not suspended, not buried. `young`/
  `mature` use FSRS stability below/at least 21 days, matching deck maturity counts.
- `flag:0`–`7`
- `added:N`, `edited:N`, `rated:N`, `due:N` — study-day windows; `due:N` means due within
  N days, and `due:0` is today. Study days come from the user's settings calendar.
- `prop:` comparisons `=`, `!=`, `<`, `<=`, `>`, `>=` on `due` (day difference), `flag`,
  `reps`, `lapses`, `difficulty`, `stability`, `priority`
- `-term` negation, `or`, parentheses, quoted values, and `*`/`_` wildcards

Malformed expressions are a 422 `content_error` with a message naming the bad term;
unknown sort columns and directions are rejected the same way. Unknown `is:` values and
invalid `prop:` names are errors rather than silent no-matches, so typos surface.

### Client behavior

- The filter sidebar mirrors the grammar: Today (Due/Added/Edited/Studied/Overdue),
  Flags, Card State, Decks, Note Types, Tags, and Saved Searches. Clicking an entry
  replaces the query text; Ctrl-click appends AND, Shift-click appends a parenthesized
  OR, and Alt-click appends the negation, following Anki's sidebar modifiers. A sidebar
  Filter box narrows the lists by name.
- Rows carry Anki's accent precedence: flag color, then suspended yellow, then marked
  purple.
- Saved searches and the visible-column choice are browser-profile conveniences in
  `localStorage` (`fsrs-cards.browse.saved-searches`, `fsrs-cards.browse.columns`); they
  hold no card content and failures are swallowed.
- Sorting is server-side and repeatable; clicking the active header reverses direction.
- Selection is click/Ctrl-click/Shift-click, with Select all for the current page.
- Actions use existing endpoints: note edit through `note.editRequested`, card
  suspend/unsuspend/bury, card flags, and note deletion with confirmation. Every action
  reloads the page and emits `cards.changed`.
- The detail pane previews the first selected card's note fields, tags, type, and deck.
  Editing stays in the Notes panel; the browser does not duplicate the authoring surface.

## Consequences

- No schema change; the search endpoint reads existing tables.
- Renaming Browse & Start to Start Session changes only titles and labels; saved layouts
  keep their stored title strings and continue to parse.
- The browser loads all of a user's card rows per search. Practical for local libraries;
  a query-plan-level optimization is deferred.
- Inline editing of note fields in the detail pane, per Anki, is not implemented. The
  Edit action and double-click route to the Notes editor, which owns field authoring,
  validation, multiple-choice options, and type conversion.
- The browser is card-mode only. Anki's Notes mode (one row per note with aggregated
  due/interval/review values), its sidebar selection tool for dragging decks/tags, and
  its Notes/Cards menu commands (Change Deck, Set Due Date, Reset, Reposition, Create
  Copy, Add/Remove Tags, Find Duplicates, Find and Replace, Go shortcuts) are not
  implemented. The current action set uses existing card/note endpoints and is the
  baseline the follow-up work extends; none of those commands exist in the backend yet.
- Tests: parser unit tests cover every term and malformed input; API integration tests
  cover filtering, sorting, paging, suspension/flag/burial visibility, flags, and the
  error envelope; Vitest covers formatting, saved searches, columns, and layout parsing;
  Playwright covers search, filters, selection, the column chooser, saved searches, and
  activity focus behavior.
