---
title: "Import and export"
summary: "Q&A CSV/TSV, fields-only CSV, Library JSON, the full collection archive, and the deck/subdeck archive; Notes JSON and full-metadata CSV are removed."
status: "Active"
date: "2026-11-18"
---

# Import and export

The Transfer panel has two modes:

- **Standard** — the Import/Export tabs for Q&A CSV/TSV, Library JSON, full collection
  `.fsz`, and deck `.fszd` archives. Notes JSON is removed; use Q&A CSV for text notes or
  Library JSON for a full document. Import guesses the separator from the file unless you
  set a default in **Settings → Data & backups → Transfer**; export is tab-delimited by
  default there. Each import and export can still override it.
- **Specialized** — a one-way UWorld `.fszc` container import. It is described below.

Export writes a **Q&A CSV** (one row per note), a **fields-only CSV**, or **Library JSON
v2** (a restorable document). Use **Export CSV** or **Export JSON** to save the result;
**Save as…** re-saves an edited preview. Standard CSV and JSON exports never include image
bytes; the **full collection (.fsz)** and **deck archive (.fszd)** formats described below
are the media-inclusive containers. On export the app asks for a file name and location
when the platform provides a save dialog, and the panel reports the saved folder (or the
browser's download location when a normal download is used).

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

The CSV **Source** selector uses the same note sets, including whole collection, deck, and
deck + subdecks. CSV is one note type per file; a mixed-type deck needs one export per
note type.

A scoped JSON still **Restores** into an empty library or **Merges** into an existing one. It
includes the selected notes, their cards and review history, the note types and decks they use
(with deck ancestors), and the presets/settings needed to restore them. Groups, weight profiles,
and sessions are included only when every card or deck they reference is in scope.

The Notes editor's top bar and the Browser selection bar also have an **Export** menu for the
current note or selection. A deck row's **Export** opens this panel on the JSON deck scope.

## Q&A CSV

The CSV format selector offers **Q&A** and **Fields only**. Q&A is the round-trip format;
Fields only is content interchange for another SRS.

- **Q&A** writes one row per note and one note type per file. Columns are the note type’s
  fields in ordinal order, then `note_guid` (on by default), `tags`, `priority`, and
  `retention`. The file begins with an optional `#` header block, described below. It is
  meant for fast text Q&A; it carries no scheduling state, review history, media bytes,
  note types, or empty decks.
- **Fields only** writes only the field columns: the header is the field names and each row
  has the raw stored values. There is no GUID, deck, tags, priority, or retention. It is
  meant for another SRS system. A basic/cloze file can still re-import by first-field
  matching with the note type and deck chosen in Import; Multiple Choice raw values are
  external-format only, so use Q&A for an MC round-trip.

Scheduling state is exported only in Library JSON and the full collection archive.

## File headers

A Q&A file may start with `#key:value` lines, one per line, before the regular header row.
They are hints: Import preselects what they declare, and every value can still be changed in
the panel.

| Header | Value | Effect |
|---|---|---|
| `#separator` | `Comma`, `Semicolon`, `Tab`, `Space`, `Pipe`, `Colon`, or the literal character | Sets the field separator |
| `#notetype` | Note type key or display name | Preselects the note type |
| `#deck` | `Parent::Child` deck path | Preselects the deck; Import creates the path if it is missing |
| `#tags` | `;`-separated tags | Fills **Tag all notes** |
| `#columns` | Column names separated by the chosen separator | Supplies the column names; the next line is data. Remove it when the file already has a regular header row |
| `#guid column` | 1-based column number | Marks the note GUID column |
| `#tags column` | 1-based column number | Marks the tags column |
| `#priority column` | 1-based column number | Marks the priority column |
| `#retention column` | 1-based column number | Marks the retention column |

`#notetype column` and `#deck column` are recognized from Anki-style files but are not
supported yet: the panel warns and ignores those columns. The Q&A format is one note type
and one deck per file.

The header block is optional. A file without it still works through the mapping section.

## Columns and mapping

A header row is required for Q&A unless `#columns` supplies the column names. Header names
only suggest the mapping; they do not decide it.

- The mapping section lists the target slots in order: the note type’s fields, then
  `note_guid`, `tags`, `priority`, and `retention`.
- Drag a file column onto a target, or use the dropdown on each target. A column can be
  assigned to only one target.
- The preview table shows the first rows in the target order, so you can check the result
  before importing.
- The first note-type field must be mapped. Unmapped optional fields stay empty. Columns
  that are not mapped are ignored.
- The request sends column numbers, not header names. Changing a header label never changes
  the mapping by itself.
- Short rows are padded with empty cells. A row with more cells than the mapped columns is
  reported and the extra cells are ignored; check the separator if this happens often.

The separator is guessed from the start of the file (comma, tab, semicolon, pipe, colon, or
space). Change it if the preview splits the wrong way; **Custom…** accepts one character.
Blank lines are skipped. Row numbers in the result count records, not physical lines.

Fields are imported and exported as raw text. Markdown and the safe HTML subset are
interpreted only when a card is displayed, so formatting survives a CSV round-trip without
being rewritten. Imported HTML is sanitized at render time; there is no unsafe HTML mode.

## Full collection archive (.fsz)

A `.fsz` is a ZIP with `manifest.json`, a `sections/` folder of JSON tables, and a
`media/` folder keyed by SHA-256. It is the media-inclusive, full-fidelity transfer format
and the easiest way to move a collection to another install.

- **Full collection** carries notes, cards, FSRS state and due dates, review logs, note
  types, decks, tags, presets, settings, groups, sessions, priorities, card actions,
  presentations, revision plans, assistant proposal history, and referenced media bytes,
  media tags, and descriptions. Soft-deleted notes, cards, and decks travel too, so the
  Recycle Bin and the deck tree survive a restore.
- **Shareable copy (fresh)** strips repetition data for handing content to someone else:
  no review logs, FSRS memory state, due dates, sessions, presentations, plans, assistant
  proposals, priorities, groups, weight profiles, flags, suspensions, or burials. Presets,
  FSRS parameters, and settings return to defaults, and every card is new. Notes, note
  types, decks, tags, and referenced media with their tags and descriptions survive.
- **Include referenced media** is on by default. Turning it off leaves notes referencing
  `media:<uuid>` without bytes; those notes show the alt-text fallback until the media is
  added separately.
- **Export** asks where to save the file and writes it in the background with a progress
  bar and Cancel. Large archives are written in chunks, not held in memory.
- **Import** previews the archive and offers **Auto** (restore an empty library, otherwise
  merge), **Restore** (empty library; keeps scheduling, history, and internal identity), or
  **Merge** (content only; fresh cards; media deduplicated by SHA-256; soft-deleted notes
  and cards are not merged). The same progress bar and Cancel apply. A failed restore can
  leave unused media in the Media Library; the normal unused-media purge removes it.
- The archive is unencrypted. Anyone who receives the file can read its notes, media, and
  history. It is a transfer archive, not a substitute for the SQLite backup and restore in
  **Settings → Data & backups**.

## Deck archive (.fszd)

A `.fszd` is the same section archive as `.fsz`, limited to one deck subtree or an explicit
note set. Use it to move a deck without carrying the rest of the library.

- **Scope** chooses one deck, that deck with its subdecks, or a note selection. The deck's
  ancestors and empty subdecks travel too, so the tree is recreated. Only active notes,
  cards, and decks are included; use `.fsz` when the Recycle Bin must travel.
- **Full** keeps scheduling state, due dates, review logs, presentations, plans, assistant
  proposal history, priorities, and card actions. **Fresh** is the shareable copy: notes,
  note types, decks, tags, new cards, defaults, and referenced media, with no repetition
  data. Presets and settings return to defaults in a fresh copy.
- **Include referenced media** is on by default. Media bytes, descriptions, and tags travel
  with the archive and are deduplicated on import.
- **Export** asks where to save the file, suggests a deck-based name, and shows the same
  progress bar and Cancel as `.fsz`. The panel reports the saved folder.
- **Import** accepts one or more `.fszd` files. **Auto** restores an empty library and
  merges otherwise; **Restore** requires an empty library; **Merge** adds content with fresh
  cards. Existing notes, Match scope, and tag options work as in `.fsz`.
- The archive is unencrypted and is not a backup.

Splitting a large deck archive uses the same policy as `.fszc` sets. Each part is a complete
`.fszd`; a small set manifest lists the parts and their checksums.

```text
cardiology.fszd-set/
├── cardiology.fszd-set.json
├── fs01.fszd
├── fs02.fszd
└── fs03.fszd
```

Create a set from `apps/api`:

```powershell
uv run python ../../scripts/split_fszd.py path\to\cardiology.fszd --output-dir out\cardiology.fszd-set
```

The splitter separates at note boundaries, repeats the small shared tables in every part,
and omits groups, sessions, plans, or assistant batches that span parts, with a warning.
In the Transfer panel, choose the set manifest together with all `fsNN.fszd` parts. The set
imports in manifest order: the first part may restore an empty library; the rest merge.
Each part can also be imported on its own. Whole-collection `.fsz` splitting is not
available yet.

## Import formats

| Format | What it carries | Notes |
|---|---|---|
| Q&A CSV / TSV / delimited text | Fields plus optional GUID, tags, priority, and retention, with an optional `#` header block | One note type and one deck per file; the mapping preview decides the columns |
| Fields-only CSV | Raw field columns only | External SRS; no GUID, tags, priority, or retention |
| Notes JSON (`fsrs-cards-notes`) | Removed | Use Q&A CSV or Library JSON instead |
| Library JSON (`fsrs-cards` v2) | Note types, decks, notes, cards, review history, sessions | Restore an empty library or merge content |
| Full collection (`.fsz`) | Every non-secret table plus referenced media bytes, tags, and descriptions | Restore an empty library or merge content |
| Deck archive (`.fszd`) | The `.fsz` sections scoped to a deck/subdeck or note set, plus referenced media | Restore an empty library or merge content; parts import as a set |

Open a file with **Choose file**. The panel reads it and shows a preview before anything is
written. An import result reports added, updated, unchanged, ignored, skipped, and row errors.

## Specialized: UWorld `.fszc` containers

A `.fszc` (“FSRS card zipped container”) is a ZIP with a manifest, JSON records, and the
media those records use (PNG/JPEG/WebP images, MP4 video, or supported audio). One
container can hold one record or thousands; the same format covers both.

```text
uworld-block-1.fszc
├── manifest.json
├── records/0001.json
└── media/
    ├── stem.png
    └── explanation.png
```

`manifest.json` declares the format and version, a target note-type hint, an optional
collection source, the record count, and the media list:

```json
{
  "format": "fsrs-cards-container",
  "format_version": 1,
  "note_type": "Uworld Qbank",
  "source": "UWorld Step 1",
  "record_count": 1,
  "media": [
    {
      "path": "media/stem.png",
      "sha256": "<64 lowercase hex>",
      "byte_size": 18234,
      "mime_type": "image/png"
    }
  ]
}
```

Each record names fields that must already exist on the target Multiple Choice note type.
The current UWorld format is the custom **Uworld Qbank** type:

```json
{
  "source_id": "12345",
  "fields": {
    "front": "Which enzyme is deficient in von Gierke disease?",
    "stem_media": "![stem](asset:media/stem.png)",
    "choice_1": "a) Hexokinase",
    "choice_2": "b) Glucose-6-phosphatase",
    "choice_3": "c) Pyruvate kinase",
    "correct": "(b)",
    "explanation": "Von Gierke disease lacks glucose-6-phosphatase.",
    "explanation_media": "![explanation](asset:media/explanation.png)",
    "question_id": "12345"
  },
  "tags": [
    "uworld::step1::biochemistry::metabolism::glycogen-storage-diseases::von-gierke"
  ]
}
```

The 21 fields, in ordinal order:

| # | Field | Required | Role |
|---|---|---|---|
| 0 | `front` | yes | question stem; first field for matching |
| 1 | `stem_media` | no | stem images or video |
| 2 | `choice_1` | yes | choice a |
| 3 | `choice_2` | yes | choice b |
| 4 | `choice_3` | no | choice c |
| 5 | `choice_4` | no | choice d |
| 6 | `choice_5` | no | choice e |
| 7 | `choice_6` | no | choice f |
| 8 | `correct` | no | answer key; collapsed and excluded from search |
| 9 | `explanation` | no | explanation text |
| 10 | `explanation_media` | no | explanation images or video |
| 11 | `user_notes` | no | user notes |
| 12 | `agent_notes` | no | assistant notes |
| 13 | `source` | no | collection provenance |
| 14 | `question_id` | no | UWorld question id |
| 15 | `choice_7` | no | choice g |
| 16 | `choice_8` | no | choice h |
| 17 | `choice_9` | no | choice i |
| 18 | `choice_10` | no | choice j |
| 19 | `choice_11` | no | choice k |
| 20 | `choice_12` | no | choice l |

`correct` is `(a)`–`(l)` for this single-answer type, and at least two choices must be
non-empty. Choices are the fields named `choice_1`…`choice_12`; they are discovered by field
name, not by the template's legacy marker. The old hidden “Uworld Tests” type is retired; use
“Uworld Qbank”.

- `asset:<path>` refers to a media entry in the container. Import uploads the bytes and
  rewrites the placeholder to the library's `media:<uuid>` reference. Do not put a filename
  in a `media:` reference; that namespace belongs to library UUIDs.
- An explicit `guid` wins. Otherwise `source_id` becomes `uworld:<source_id>`, so importing
  the same record again updates it instead of creating a duplicate. Without either, the
  normal first-field matching applies. Use the UWorld QID for both `source_id` and the
  `question_id` field so identity and display agree.
- Multiple Choice values use the canonical form: letter-prefixed `choice_1`…`choice_12`
  (`choice_10` uses `j)`, `choice_12` uses `l)`), `correct` as `(b)` for this single-answer
  type, and optional `explanation`/`explanation_media` fields.
- **Source:** the manifest may carry one collection `source`, and the Specialized import
  asks for one (prefilled from the manifest or the last source used). It fills only empty
  `source` fields; a record's own value and an existing note value win. **Replace existing
  source values** is off by default. If the source is still unknown, import proceeds, the
  report counts the missing records, and the preview suggests a batch tag such as
  `import::uworld-qbank::2026-11-13` so the notes can be found and corrected later. On
  Update, an omitted `source` preserves the existing value; an explicit empty string clears
  it.
- **Tags:** each tag may be up to 512 characters; a note may carry up to 1,000 tags totaling
  at most 64 KiB. Nested tags use `::` and count as one tag. Anki itself has no fixed
  tag-length or count limit (`notes.tags` is one space-separated `TEXT` column), but spaces
  are tag separators there, so prefer `::` and avoid spaces.
- Media is deduplicated by SHA-256 in the Media Library. Re-importing the same bytes
  reuses the existing item (or restores it from the Recycle Bin). The ZIP itself is not
  stored.
- The target must be a Multiple Choice note type. The preview shows the hint match and the
  container's field names; a renamed field skips the affected records with an error. Hints
  match a type by key or display name; a copy imported from `.fsznt` can have a different key
  (and a suffixed name), so choose the intended type in Import options if the preview
  preselects the wrong one. An `.fszc` import never creates a note type: if your library
  does not have the Uworld Qbank type yet, import its `.fsznt` file first from the Note Types
  panel (see [Note types](note-types.md)).
- Limits per container: 4,000,000,000 bytes archive, 6 GiB uncompressed, 20,000 entries,
  10,000 records, 1 MiB per JSON file, 10 MB per image, 250 MB per video (MP4 only), and
  80 MB per audio file (MP3, WAV, M4A, AAC, OGG, or FLAC). Paths may not be absolute,
  contain `..` or backslashes, be duplicated, or be encrypted.
- Import is one-way. Use Settings → Data & backups for full-library copies; a `.fszc` is
  not a backup.

Choose one or more containers, check the preview, pick the destination deck and note type,
then **Import**. The report aggregates every file and lists skipped records with their
record number.

### Import progress and cancel

A progress box appears beside the Import button while a container is processed. It shows
the records handled so far out of the selection's total (`n / N`), a dotted bar, the
percentage at the bar's end, and a ticker with the current question id or first field.
After a few seconds it adds a smoothed records-per-second rate and a rough remaining time.
The count includes every record handled — added, updated, unchanged, ignored, skipped, or
reported as an error. For a set, the count and percentage cover all parts, and the box
names the current part.

The stages are visible because media is prepared before notes are written:

- **Uploading container…** — the file is still being sent; a browser upload cannot report
  bytes, so the bar animates.
- **Reading container…** — the ZIP manifest and records are being validated.
- **Preparing media** — images, video, and audio are being stored; the count is media
  assets.
- **Importing records** — notes are being written; the count is records.
- **Import complete** — 100%, with the final count.
- **Import cancelled** or **Import failed** — the bar changes color and reports where it
  stopped.

**Cancel** stops the import between records (or between media assets). It is a partial
import, not a rollback: notes already written and media already stored stay in the library,
and the report shows what happened. A cancelled import emits `library.changed` like any
other import.

The progress channel is local to the running backend process. If a poll cannot reach it
(for example, a multi-worker hosted deployment), the box stays animated and the import
still completes; cancel is best-effort in that case.

## Splitting a large container

A container over 4 GB, or one that must travel as files under 4 GB, can be split into
independent parts:

```text
uworld.fszc-set/
├── uworld.fszc-set.json
├── fs01.fszc
├── fs02.fszc
└── fs03.fszc
```

Run the splitter from `apps/api`:

```powershell
cd apps/api
uv run python ../../scripts/split_fszc.py path\to\uworld.fszc --output-dir out\uworld.fszc-set
```

Every part is a complete `.fszc` under **4,000,000,000 bytes**, so each one can be copied to
a FAT32 drive or imported on its own. Media entries are stored without re-compression;
only `manifest.json` and record JSON use deflate, keeping splitting and import fast. The set
manifest records each part's size, SHA-256, and record/media counts. Use `--part-size` to
choose a smaller part (for example when a hosted proxy limits upload size) and `--force` to
replace an existing set. `--dry-run` shows the planned parts without writing.

In the Transfer panel, choose the set manifest **together with all** `fsNN.fszc` parts. The
panel shows a per-part table and an aggregate preview. Import sends one request per part and
aggregates the report. Shared media is repeated in each part that needs it and deduplicated
on import, so the report's media count is the number of unique files. A missing, renamed, or
size-mismatched part blocks the import.

## Legacy positional files

A file with no header row, or a type-specific file without a `#notetype` hint, still
imports through the original positional path: the chosen note type’s fields map to the
mapped columns in order, and the request sends column numbers rather than names. The Q&A
mapping preview is the primary path; the old **First row contains column names** toggle
remains for headerless files.

The preview scrolls horizontally across every field. An empty field keeps a minimum
four-character width, and a field is capped at 32 characters with an ellipsis; hover a cell
to see the full value.

## Stable identity and updates

Every note has a permanent GUID. New notes created in the application receive a UUID v7 (a
time-ordered identifier); a GUID supplied by an import or an external editor is kept as-is. Each
note also carries a master `revision` and a canonical SHA-256 `content_hash` over its fields, note
type, and tags. The revision increments only when that content changes; moving a note, changing its
priority or retention, or reviewing it does not. The Q&A export includes `note_guid` by default;
clear **Include note GUID** to omit it. Matching works in this order:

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
Use the default GUID column (or Library JSON) when the first field itself may change.

When a file supplies a `revision`, it is treated as the version the editor started from. If the
library's revision is newer and the content differs, the row is refused with a stale-revision
error; re-export the record and reapply the edit. A supplied revision never sets the stored one —
the application increments it. Library JSON carries `revision` and `content_hash`; Q&A CSV and
fields-only CSV do not.

## Tags, priority, and retention

- Q&A CSV has reserved target slots for `tags`, `priority`, and `retention`. A column named
  `Tag` or `importance` can be mapped to the slot; the header name is only a hint.
- Tags split on `;`; `medicine::cardiology` stays one tag. **Tag all notes** applies to every
  processed note; **Tag updated notes** applies only when an update actually changed the note.
- Each tag may be up to 512 characters; a note may carry up to 1,000 tags totaling 64 KiB.
  Nested tags use `::` and count as one tag. Anki has no fixed tag-length or count limit, but
  spaces separate tags there, so prefer `::` and avoid spaces.
- Priority is 1–5. Retention is `0.80`–`0.97` or a percentage such as `90%`; leave it empty to
  inherit the deck/preset value.
- The default priority and retention apply to new notes. An update changes them only when the
  row supplies a value.

## Notes JSON (removed)

Notes JSON (`fsrs-cards-notes`) is removed. Use Q&amp;A CSV for text notes or Library
JSON for a full document. Opening an old Notes JSON file shows a clear “no longer
supported” message and changes nothing.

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

`choice_1` and `choice_2` are required; `choice_3`–`choice_12` may be empty. The prefix is
the letter for the field number (`choice_10` uses `j)`, `choice_12` uses `l)`). The stored
text is only the
part after the prefix. The `correct` column accepts `(a)` for the single-answer type or
`(b)(c)` for a clone whose **Accepts multiple correct answers** setting is enabled, using
letters up to `(l)`. A mismatched
prefix, an invalid correct cell, a correct letter pointing at an empty choice, duplicate
choice text, or more than one correct letter on a single-answer type reports the row and
skips it.

The optional `explanation` field is an ordinary text column. It follows `correct` in the
default mapping and in CSV export; leave it empty when a note has no explanation.

## Not imported

A single note type is transferred outside this panel: the Note Types panel's ☰ menu has
**Export…** and **Import…** for a self-contained `.fsznt` note type file.
`.apkg`/`.colpkg`, media bytes in standard CSV/JSON exports, math, and per-row deck or
note-type columns (`#notetype column`/`#deck column`) are out of scope. Markdown and the
safe HTML subset arrive as ordinary field text; `https://` image links and `media:`
references travel as text, but standard CSV or JSON export does not include uploaded image
bytes. The specialized `.fszc` import, the full collection `.fsz` archive, and the deck
`.fszd` archive are the exceptions: they carry PNG/JPEG/WebP images, MP4 video, and
supported audio and import them into the Media Library. Library JSON, `.fsz`, and `.fszd`
are content transfer, not backups; use Settings → Data & backups for library snapshots,
**Save a backup folder…** for a self-contained copy outside the backups folder, and
**Restore from file…** or **Restore from folder…** to restore one.
