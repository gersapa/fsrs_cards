---
title: "0055 — Scoped export levels and simple CSV"
summary: "ADR 0054 delivered a whole-library Library JSON export and a CSV export that could be narrowed only by an exact deck and a note type. Curation, AI-assisted…"
status: "Accepted"
date: "2026-11-04"
---

# 0055 — Scoped export levels and simple CSV

- **Status:** Accepted
- **Date:** 2026-11-04
- **Amended:** 2026-11-19 — the export surface and one shared scope control are unified by ADR 0156; UWorld export by ADR 0157.
- **Amends:** ADR 0054 (export formats and scopes).
- **Related:** ADR 0052, ADR 0053, `docs/architecture/synchronization.md`.

## Context

ADR 0054 delivered a whole-library Library JSON export and a CSV export that could be narrowed
only by an exact deck and a note type. Curation, AI-assisted editing, deck distribution, and
migration to another SRS need export at the level the user is looking at: one note, the notes
matched by a Browser filter, a deck, a deck with its subdecks, or the whole collection. The CSV
also needs a content-only variant that another SRS can read without fsrs_cards metadata.

## Decision

### Scopes

A **record is a note**. Every scope resolves to a set of active notes; all of a selected note's
cards and review history travel with it in JSON.

| Scope | Shape | CSV | JSON |
|---|---|---|---|
| Collection | `{kind: "collection"}` | not a selector (an empty search matches all notes) | full Library JSON v2, unchanged |
| Deck | `{kind: "deck", deck_id, include_subdecks}` | no | scoped Library JSON v2; exact deck or the whole subtree |
| Search | `{kind: "search", query}` | yes | scoped Library JSON v2 |
| Notes | `{kind: "notes", note_guids, note_ids}` | yes | scoped Library JSON v2 |

The search scope uses the Browser grammar (`deck:`, `note:`, `tag:`, `field:`, `is:`, `flag:`,
`added:`/`edited:`/`rated:`/`due:`, `prop:`, negation, `or`, parentheses, wildcards). An empty
query matches all active notes. The note scope accepts permanent GUIDs and/or note IDs; unknown
or soft-deleted values are a 422 `invalid_export_scope`, and an empty request is a 422. A scope
with no matches is valid: the JSON has an empty notes list (plus the requested deck structure)
and CSV is header-only.

### API

- `POST /v1/export/json` takes `{"scope": ...}` and returns the same `fsrs-cards` v2 document,
  filtered.
- `POST /v1/export/csv` takes `{"scope": ..., "note_type"?, "delimiter"?, "format"?}`; its scope
  is limited to search and notes (deck/collection are rejected by the request schema).
- The existing `GET /v1/export/json` and `GET /v1/export/csv` remain for the whole collection and
  the legacy exact-deck/note-type filters.
- Scoped exports include active notes only; the whole-collection export keeps soft-deleted rows
  for restore fidelity.

### Scoped Library JSON

The exporter reuses the full flat-library read and filters it before the v2 transform:

- selected notes (active) and all their card definitions, cards, review logs, note options, and
  card priorities;
- the note types and `note_type_prefs` those notes use;
- the selected notes' decks plus every ancestor, walked through `parent_deck_id`; a deck scope
  additionally keeps every deck in the requested subtree, including empty decks;
- presets referenced by kept cards, kept decks, kept review logs, and the settings default;
- the user settings and all five user-global priority labels;
- groups only when every snapshot member card is kept; weight profiles only when every weighted
  deck is kept; sessions only when every session item's card is kept.

A non-collection payload carries a top-level `scope` object with the resolved kind, query or deck
identity, `note_count`, and (for a note scope) the exported GUIDs. The v2 importer ignores it, so a
scoped document still **restores** into an empty library or **merges** into an existing one. The
whole-collection output has no `scope` key and is byte-identical to ADR 0054.

### CSV formats

The full format is unchanged from ADR 0054: metadata columns plus the selected note type's fields
(or the union), with ADR 0048 Multiple Choice prefixes; it round-trips through Import under
Update.

The **simple** format writes only the content field columns:

- the header is the selected note type's field names in ordinal order, or the union of fields when
  no note type is selected;
- one row per note with raw stored field values;
- no GUID, revision, content hash, note type, deck path, tags, priority, or retention;
- Multiple Choice choices are raw text (no `a)` prefix) and `correct` is its raw stored value.

The simple format is content interchange for another SRS, not a full record. A basic/cloze file can
still re-import by first-field matching with the note type and deck chosen in Import; Multiple
Choice simple values are external-format only, so Full is the round-trip format.

### UI

- The Transfer panel's Export tab gains a JSON scope selector (collection, deck, deck + subdecks,
  search, Browser selection, saved search, note GUID list) and a CSV source selector (search,
  Browser selection, saved search, note list) plus a Full/Simple format selector. Saved searches
  are read from the shared profile storage; the Browser selection is shared as note IDs.
- The Notes editor exports the current note directly (JSON, full CSV, or simple CSV). The Browser
  selection bar exports the selected notes the same way. The deck row's **Export** opens the
  Transfer panel on the JSON deck scope.
- Export intent is transient and is not stored in the persisted layout.

## Consequences

- Users can export exactly what they are curating without a separate library or SQL tool.
- A scoped JSON restore creates only the scoped content; a merge adds content with fresh cards
  and ignores scheduling, as before.
- Scoped JSON is a filtered full-library read, so large libraries pay the read cost. Scoped
  exports omit groups/sessions that reference out-of-scope cards; review logs still travel under
  the kept cards, so session attribution can be incomplete in a scoped restore.
- The scoped export is a client-requested export, not an access-control boundary. A short-lived,
  record-scoped token for external editors remains future security work
  (`docs/architecture/synchronization.md`).
