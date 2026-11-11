# Import and export

The Transfer panel has an **Import** tab and an **Export** tab.

Export writes **Library JSON v2** (a restorable document) and a **CSV** file with one row per
note. Use **Download JSON** or **Download CSV** to save the result.

## Export levels

A record is a note. The JSON **Scope** selector chooses what to export:

- **Whole collection** — the full Library JSON, unchanged.
- **Deck** — the notes in that deck only.
- **Deck + subdecks** — that deck and every descendant, including empty subdecks.
- **Search** — the Browser search grammar (`tag:`, `deck:`, `field:`, `is:`, `flag:`,
  `added:`, `edited:`, `rated:`, `due:`, `prop:`, `or`, negation, parentheses, wildcards). An
  empty search matches every note.
- **Browser selection** — the notes selected in the Browser (available after selecting cards
  there).
- **Saved search** — one of the searches saved in the Browser.
- **Note list** — note GUIDs pasted one per line or comma-separated; one GUID exports a single
  note.

A scoped JSON still **Restores** into an empty library or **Merges** into an existing one. It
includes the selected notes, their cards and review history, the note types and decks they use
(with deck ancestors), and the presets/settings needed to restore them. Groups, weight profiles,
and sessions are included only when every card or deck they reference is in scope.

The Notes editor's top bar and the Browser selection bar also have an **Export** menu for the
current note or selection. A deck row's **Export** opens this panel on the JSON deck scope.

## CSV formats

The CSV **Source** selector offers Search, Browser selection, Saved search, and Note list. Deck
and whole-collection scopes are JSON-only; an empty search matches all notes.

- **Full (with metadata)** writes `note_guid`, `revision`, `content_hash`, note type, deck path,
  tags, priority, retention, then the fields. Choose a note type to get that type's fields in
  ordinal order; the file re-imports with that note type under **Update** (choose the destination
  deck in Import). “All note types” produces a union of fields and is not directly re-importable.
  Multiple Choice choices keep the `a)` prefixes and the correct field its `(a)` marks.
- **Simple (content only)** writes only the field columns: the header is the field names and each
  row has the raw stored values. There is no GUID, revision, deck, tags, priority, or scheduling
  state. It is meant for another SRS system. A basic/cloze simple file can still re-import by
  first-field matching with the note type and deck chosen in Import; Multiple Choice simple values
  are raw and external-format only, so use Full for an MC round-trip.

Scheduling state is exported only in Library JSON.

## Import formats

| Format | What it carries | Notes |
|---|---|---|
| CSV / TSV / delimited text | Rows of fields plus optional GUID, tags, priority, and retention | One note type and one deck per file |
| Notes JSON (`fsrs-cards-notes`) | The same note-level content as a CSV | One note type and one deck per file |
| Library JSON (`fsrs-cards` v2) | Note types, decks, notes, cards, review history, sessions | Restore an empty library or merge content |

Open a file with **Choose file**. The panel reads it and shows a preview before anything is
written. An import result reports added, updated, unchanged, ignored, skipped, and row errors.

## Columns are positional

A CSV column never means anything because of its header text. The header row only labels the
columns in the Field mapping card so you can rearrange them. The import request sends column
numbers, not names.

- The first note-type field must be mapped; an empty first field is a row error.
- Short rows are padded with empty cells. A row with more cells than the first data row is
  reported and skipped.
- The field separator is guessed from the start of the file (comma, tab, semicolon, pipe, colon,
  or space). Change it if the preview splits the wrong way; **Custom…** accepts one character.
- Turn off **First row contains column names** when the file has no header.
- Blank lines are skipped. Row numbers in the result count records, not physical lines.

Fields are imported and exported as raw text. Markdown and the safe HTML subset are
interpreted only when a card is displayed, so formatting survives a CSV/JSON round-trip
without being rewritten. Imported HTML is sanitized at render time; there is no unsafe
HTML mode.

## Stable identity and updates

Every note has a permanent GUID. New notes created in the application receive a UUID v7 (a
time-ordered identifier); a GUID supplied by an import or an external editor is kept as-is. Each
note also carries a master `revision` and a canonical SHA-256 `content_hash` over its fields, note
type, and tags. The revision increments only when that content changes; moving a note, changing its
priority or retention, or reviewing it does not. The GUID column is optional; matching works in
this order:

1. **GUID** — a supplied GUID identifies the note, even if its fields changed. A GUID belonging
   to another note type is an error; a GUID belonging to a deleted note gets a fresh GUID.
2. **First field** — with no GUID, the note type's first field is normalized (case, spacing,
   Unicode form) and matched within the **Match scope** (Note Type, or Note Type and the selected
   deck's subtree).

The **Existing notes** choice decides what happens to a match:

- **Update** (default) merges the mapped fields into the note, adds tags, and updates priority or
  retention only when the row supplies a value. The deck, cards, and scheduling state are kept.
  Identical content is counted as unchanged and nothing is written.
- **Ignore** skips matched notes.
- **Duplicate** always creates a new note. A GUID column is ignored in this mode.

A CSV without a GUID whose first field changed cannot match the old note; it becomes a new note.
Use a GUID column (or Library JSON) when the first field itself may change.

When a file supplies a `revision`, it is treated as the version the editor started from. If the
library's revision is newer and the content differs, the row is refused with a stale-revision
error; re-export the record and reapply the edit. A supplied revision never sets the stored one —
the application increments it. The Full CSV export includes `note_guid`, `revision`, and
`content_hash` so an exported row can be edited and returned with its identity intact; the
Simple CSV omits them.

## Tags, priority, and retention

- Tags split on `;`; `medicine::cardiology` stays one tag. **Tag all notes** applies to every
  processed note; **Tag updated notes** applies only when an update actually changed the note.
- Priority is 1–5. Retention is `0.80`–`0.97` or a percentage such as `90%`; leave it empty to
  inherit the deck/preset value.
- The default priority and retention apply to new notes. An update changes them only when the
  row supplies a value.

## Notes JSON

A simple, note-centric file. The Import options still choose the note type and deck.

```json
{
  "format": "fsrs-cards-notes",
  "format_version": 1,
  "note_type": "basic",
  "deck": "Medicine::Cardiology",
  "notes": [
    {
      "guid": "optional-stable-id",
      "fields": { "Front": "What is the capital of France?", "Back": "Paris" },
      "tags": ["geography", "europe"],
      "priority": 3,
      "retention": 0.9
    },
    {
      "fields": ["What is 7 x 8?", "56"],
      "tags": "math;arithmetic"
    }
  ]
}
```

`fields` is either an object keyed by field name or an array in the note type's field order.
`guid` is optional; without it the first-field fallback applies. Each note may also carry
`revision` (the base version, used for stale-edit detection) and `content_hash` (informational;
the application recomputes it). `note_type` and `deck` at the top are hints that preselect the
Import options.

## Library JSON

A full library document with `"format": "fsrs-cards"` and `"format_version": 2`. It references
note types by key, decks by full path, and notes by GUID, with each note carrying its `revision`
and `content_hash`. **Restore** requires an empty library
and keeps cards and review history; **Merge** adds content to any library with fresh cards and
reports that scheduling and history were not imported. The old `format_version: 1` payload is no
longer supported; re-export from a version that writes the new format.

## Multiple Choice

Use one column for the question and one column for each choice. A choice cell begins with its
slot letter and a separator.

```text
front,choice_1,choice_2,choice_3,correct
"Which city is the capital of France?","a) Paris","b) London","c) Berlin","(a)"
```

`choice_1` and `choice_2` are required; choices 3–8 may be empty. The stored text is only the
part after the prefix. The `correct` column accepts `(a)` for the single-answer type or
`(b)(c)` for a clone whose **Accepts multiple correct answers** setting is enabled. A mismatched
prefix, an invalid correct cell, a correct letter pointing at an empty choice, duplicate choice
text, or more than one correct letter on a single-answer type reports the row and skips it.

The optional `explanation` field is an ordinary text column. It follows `correct` in the
default mapping and in CSV export; leave it empty when a note has no explanation.

## Not imported

`.apkg`/`.colpkg`, media bytes (image and audio files), math, per-row deck or note-type
columns, and Anki `#key:value` metadata headers are out of scope. Markdown and the safe HTML
subset arrive as ordinary field text; `https://` image links and `media:` references travel
as text, but uploaded image bytes are not included in CSV or JSON export. Native JSON is
content transfer, not a backup; use Settings → Data & backups for library snapshots,
**Save a backup folder…** for a self-contained copy outside the backups folder, and
**Restore from file…** or **Restore from folder…** to restore one.
