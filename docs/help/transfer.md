# Import and export

The Transfer panel has an **Import** tab and an **Export** tab.

Export writes **Library JSON v2** (the full restorable document) and a **CSV** file with one row
per note. Choose a note type in the Export tab to get that type's fields in ordinal order; the
file then re-imports with the same note type and deck under **Update**. "All note types" produces
a union of fields and is not directly re-importable. Use **Download JSON** or **Download CSV** to
save the result.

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

**Allow HTML in fields** is shown disabled: the editor and review card are plain text, so HTML is
not interpreted.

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
the application increments it. The CSV export includes `note_guid`, `revision`, and
`content_hash` so an exported row can be edited and returned with its identity intact.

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

## Not imported

`.apkg`/`.colpkg`, HTML/rich text, images, audio, math, per-row deck or note-type columns, and
Anki `#key:value` metadata headers are out of scope. Native JSON is content transfer, not a
backup; use Settings → Data & backups for library snapshots.
