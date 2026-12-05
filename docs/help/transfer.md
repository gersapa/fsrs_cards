---
title: "Import and export"
summary: "One file-first Import surface for Tab/Pipe-delimited text, archives, split sets, and UWorld containers, plus a five-format Export surface with shared scope, live summary, and unified reports."
status: "Active"
date: "2026-11-19"
---

# Import and export

The Transfer panel has two tabs: **Import** and **Export**. Import is file-first: you choose
a file and the panel detects its format from the contents. Export is format-first: you choose
one of five formats, then a scope and options.

An import run handles one logical item. A split set is selected by its `part01` parent; the
panel resolves the remaining parts. The file extension is only a hint: the archive or
container manifest decides the format. A mismatch warns and requires confirmation before
anything is written.

## Supported formats

| Format | Direction | What it carries |
|---|---|---|
| Tab/Pipe-delimited text | import and export | One row per note, mixed note types and decks, optional GUID, tags, importance, retention, note type, and deck columns. Fields use Tab or Pipe; tags always use commas |
| Collection archive (`.fsz`) | import and export | Every non-secret table plus referenced media bytes, tags, and descriptions |
| Deck archive (`.fszd`) | import and export | The same sections scoped to one deck subtree or note set, plus referenced media |
| UWorld container (`.fszc`) | import and export | A version 3 container with an embedded note type, records, tags, importance/retention, and referenced media |
| Library JSON (`fsrs-cards` v3) | API only | A restorable document for automation and the assistant record workflow; there is no UI |

Notes JSON (`fsrs-cards-notes`) is retired. A legacy payload returns a clear error. The
notes table is the UI text path; the legacy `/v1/export/csv` Q&A route remains for
automation and uses Tab by default (Pipe is the alternative). Library JSON remains available
to automation clients: it accepts format v2 and v3, and a v1 payload is rejected. A v2
priority resets to tier **c**; a v3 record with no importance field inherits, and a v3
deck row's retired `default_importance_tier` is ignored.

## Import

The Import surface reads **File → Destination → Options → Field mapping**. A compact
preflight shows the detected format, counts, samples, warnings, and record errors. The
sticky action bar stays visible; Import is disabled only for a blocking error, and the
reason is shown beside the button. Drag/drop is confined to the Import surface. With no file
selected, **Ctrl+V** (Cmd+V on macOS) pastes TSV/CSV text from the clipboard and inspects it
like a file; paste is ignored while a file is selected and normal paste in an input still
works. The panel detects whether the first non-blank row looks like column names and sets
**First row contains column names** accordingly; a leading blank line or a question-like
first row is treated as data. The toggle remains visible so you can override the detection.

Behavior settings are remembered for this profile: the first-row header toggle, HTML mode,
existing-note mode, create-missing-decks, match scope, default importance and retention,
archive mode, learning-progress choice, update conditions, and UWorld note-type mode. The
destination, tag text, and field mapping are per run.

### Delimited text

- **First row contains column names** is on by default.
- One shared **positional** mapping applies to every note type: regular column N feeds field
  N of the row’s note type. Special columns are excluded from field numbering.
- Six special columns: **note type**, **deck**, **tags**, **GUID**, **importance**, and
  **retention**. The note-type cell carries the display name; import also accepts a note-type
  key. An old generated key such as `basic_7c4b5651` is resolved by its base key or display
  name when the exact key is absent, including an `(imported)` copy. An unknown note type is
  a row error: the other rows still import and the report lists the failed rows with the type
  name. For a new profile, prefer a deck archive because it carries the note type
  definitions.
- `#key:value` header lines are editable hints. They can declare the separator, note type,
  deck, tags, columns, HTML, and special-column numbers. The separator is Tab or Pipe.
- Tags always use commas. A tag that contains a comma, double quote, or line break is
  written in double quotes with internal quotes doubled, for example
  `cardio, "high yield, boards"`. The `::` hierarchy is unchanged.
- HTML is auto-detected, with an editable toggle.
- Existing notes are handled by **Update**, **Preserve**, or **Duplicate**. Preserve is the
  former “ignore” mode. In Duplicate mode, a supplied GUID that already exists is skipped
  and a new note gets a fresh GUID.
- Matching uses the row’s resolved deck. A supplied GUID is authoritative within its note
  type; if it exists under a definition-compatible note type (same field names and card
  templates), the row updates that note under its own type. An incompatible type is a GUID
  conflict. Otherwise the note type’s first field is matched within the scope.
- Importance accepts a tier letter (`a`, `b`, or `c`), a configured label, or `1`–`3`;
  leave the cell blank to inherit the note tier, then **c**. Retention accepts `90`, `90%`, or
  `0.90`; the export writes `90%`.
- Files are UTF-8/BOM tolerant, with comments, RFC-style quoting, Tab/Pipe detection,
  short rows padded, extra cells ignored, and blank lines skipped. A comma-, semicolon-,
  colon-, or space-delimited file previews as one column with a conversion warning; export
  it as Tab or Pipe first.
- Missing deck paths are created. Unknown note types and an empty first field are row
  errors.
- The mapping section is two lists: **Special columns** on the left and the note type's
  **Fields** on the right. Every row is a selector; source options read `3. front` when the
  file has a header and `Column 3` when it does not. There is no drag interaction. The fields
  list keeps ten rows visible and scrolls for a longer note type.
- A file whose rows all resolve to one note type shows that type's real field names; a file
  with several types shows `Field 1`…`Field N`. The note-type column decides per row; the
  **Note type** selector is the fallback for empty cells. The cell resolves by key, display
  name, an earlier `Name (imported)` copy, or the base of an old generated key, matching the
  importer.
- The preview groups rows by the mapped note-type column: ten rows are shared across the
  types, every type gets at least one row when there are more than ten, and at most 30 types
  are shown with a notice when the file has more. The table caps displayed columns at 200 and
  scrolls horizontally and vertically. Hover a truncated cell to see its full value.
- An import is **one transaction**: row savepoints skip invalid rows; a fatal error or
  cancel rolls back every row from that run.

### Archives

The panel detects `.fsz` and `.fszd` archives and shows the archive summary plus note
samples. Import mode is **Auto** (restore an empty library, otherwise merge), **Restore**
(empty library only), or **Merge**. Archives use format 3; a v1 or v2 archive is still
readable, but its old priorities are discarded and those cards reset to importance tier
**c**, which the import report counts. A v3 note with no importance field inherits, and a
v3 deck's retired `default_importance_tier` is ignored.

- **Restore** preserves scheduling, history, identities, and (when chosen) learning
  progress. It requires an empty library.
- **Merge** adds content with fresh cards; scheduling history and learning progress stay
  behind. A Restore-only **Import learning progress** toggle creates fresh cards and drops
  history when off.
- **Notes update** and **note types update** accept If newer, Always, or Never.
- **Merge note types** is safe copy-on-difference: an exact matching local type is reused;
  a differing type is copied with a suffix and the imported notes are remapped. A local type
  is never overwritten.
- Archives keep their stored deck paths. Merge joins same-path normal decks. Deck-kind
  conflicts are deferred until a deck-kind model exists.
- **Include deck presets** is on by default for export. When off, presets are omitted and
  dangling deck preset references map to the target default on import with a warning.
- All included media is imported and deduplicated by SHA-256. A failed restore can leave
  unused media; the normal unused-media purge removes it.

### UWorld containers

A `.fszc` version 3 container is a ZIP with `manifest.json`, `note_type.json`, records, and
media. Version 2 containers stay readable: their old `priority` is discarded and the record
resets to importance tier **c**, which the import report counts. Version 1 containers are
rejected. A v3 record with no `importance` field inherits.

- The manifest requires `qbank_id` and `year`. `year` is a four-digit string or integer and
  is normalized to a string.
- `deck_path` is an optional import hint. Import prefills it, accepts an existing or new
  deck, and creates missing paths.
- `note_type.json` is the authoritative `.fsznt` document. Import uses it by default with
  safe match-or-copy: reuse an exact matching type, otherwise create a suffixed copy; never
  overwrite a local definition. Matching compares fields, templates, and options, not the
  display name, so an earlier `Name (imported)` copy is reused. You may instead choose an
  existing Multiple Choice type.
- Every record requires a normal UUID `guid` and a non-empty `question_id` field. An
  optional `importance` is `a`, `b`, or `c`; when it is absent the record inherits (tier c
  for a new note), and a v2 `priority` is never converted.
- Import adds `qbank::<id>` and `year::<year>` tags. GUID is the only identity; there is no
  automatic qbank duplicate matching.
- Shared note options and source fill/replace-source apply. Source fills only empty `source`
  values; a record value and an existing note value win unless Replace existing source
  values is chosen.
- `asset:<container-path>` refers to media in the container. Import stores the bytes and
  rewrites the reference to `media:<uuid>`.
- Limits per container: 4,000,000,000 bytes archive, 6 GiB uncompressed, 20,000 entries,
  10,000 records, 1 MiB per JSON file, 10 MB per image, 250 MB per video (MP4), and 80 MB
  per audio file (MP3, WAV, M4A, AAC, OGG, or FLAC). Paths may not be absolute, contain
  `..` or backslashes, be duplicated, or be encrypted.

The current UWorld authoring type is the 21-field **Uworld Qbank** type:

| # | Field | Required | Role |
|---|---|---|---|
| 0 | `front` | yes | question stem; first field for matching |
| 1 | `stem_media` | no | stem images or video |
| 2–7 | `choice_1`–`choice_6` | choice_1 and choice_2 yes | choices a–f |
| 8 | `correct` | no | answer key |
| 9 | `explanation` | no | explanation text |
| 10 | `explanation_media` | no | explanation images or video |
| 11 | `user_notes` | no | user notes |
| 12 | `agent_notes` | no | assistant notes |
| 13 | `source` | no | collection provenance |
| 14 | `question_id` | no | UWorld question id |
| 15–20 | `choice_7`–`choice_12` | no | choices g–l |

`correct` is `(a)`–`(l)` and at least two choices must be non-empty. The old hidden “Uworld
Tests” type is retired.

### Building a `.fszc` outside the app

The app’s **Export → UWorld container** is the normal path and embeds the local note type.
If a WebScrapBook or other script builds the container itself, map every row to the 21 field
names above exactly:

- `front` is the question stem.
- `stem_media` is the stem’s `asset:media/...` placeholder (or empty). It is **not** the first
  choice; an off-by-one here shifts `choice_1` and every later field.
- `choice_1`…`choice_12` are choices a–l, each beginning `a)`…`l)`.
- `correct` is `(a)`…`(l)` for this single-answer type.
- `explanation` and `explanation_media` are the explanation text and media.
- `source` is the collection provenance, and `question_id` is the UWorld question id.
- Every record needs a UUID `guid` and a non-empty `question_id`. Version 1 `source_id` is
  rejected.

A media-free skeleton:

```python
import json
import zipfile
from pathlib import Path

def build_fszc(rows, note_type_document, output, qbank_id, year, deck_path=None):
    for row in rows:
        fields = row.get("fields", {})
        if not str(fields.get("question_id", "")).strip():
            raise ValueError(f"missing question_id for {row.get('guid')}")
    manifest = {
        "format": "fsrs-cards-container",
        "format_version": 3,
        "qbank_id": qbank_id,
        "year": str(year),
        "note_type": "note_type.json",
        "record_count": len(rows),
        "media": [],
        "generator": "webscrapbook",
    }
    if deck_path:
        manifest["deck_path"] = deck_path
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest))
        archive.writestr("note_type.json", json.dumps(note_type_document))
        for index, row in enumerate(rows, start=1):
            record = {
                "guid": row["guid"],
                "fields": row["fields"],
                "tags": row.get("tags", []),
                "importance": row.get("importance", "c"),
            }
            archive.writestr(f"records/{index:04}.json", json.dumps(record))
```

`note_type_document` is the `.fsznt` export from **Note Types → Export**. Add media bytes
under `media/` and point fields at `asset:media/<name>` if the rows carry media; the app’s own
exporter does that rewriting automatically. `scripts/make_fszc_sample.py` is a runnable
two-media example of the same layout. When the app changes this contract, update the
**WebScrapBook UWorld Qbank package** (`Wscrap_Editor/uworld-fsrs-cards-export`) in the same
change: its normative `index.html`, `CLAUDE.md`, `note_type.json`, samples, and
`export_fszc.py` validation.

### Import progress and cancel

A progress box appears beside the Import button while a container or archive is processed.
It has two bars. The segmented overall bar shows where the run is across **Upload**, **Read**,
**Media**, and **Records** (a split set shows **Stage parts** before the import stages). The
detailed bar below it shows the current stage, the count, the current item, a throughput
rate, and a rough remaining time. The overall count is **imported records**, never read
sections or media items; those keep their own stage counts. A split set is measured in parts
while it stages, then switches to records when it commits. After 15 seconds without an
update the box says it is still working rather than pretending to advance.

The stages are **Uploading**, **Reading**, **Preparing media**, **Importing records**,
**Import complete**, **Import cancelled**, and **Import failed**. A finished run is replaced
by a short completion summary with the record, media, and part counts and the elapsed time.
Cancel is cooperative: it stops between rows or media assets. A cancelled delimited import
rolls back its single transaction and reports “No changes were made”; a cancelled archive or
container keeps what was already committed and reports the partial count.

### Split sets

A large `.fszc` or `.fszd` can be split into parts:

```text
cardiology.part01.fszd
cardiology.part02.fszd
cardiology.part03.fszd
```

Every part is a complete archive or container. Every part manifest carries a `set` block
with `format: "fsrs-cards-split-set"`, `version: 1`, `set_id`, `archive_name`, `part`, and
`part_count`. `part01` carries the full parts table (name, size, SHA-256, format counts) and
is written last. There is no sidecar JSON.

Split with the scripts from `apps/api`:

```powershell
uv run python ../../scripts/split_fszc.py path\to\uworld.fszc --output-dir out\uworld
uv run python ../../scripts/split_fszd.py path\to\cardiology.fszd --output-dir out\cardiology
```

Select `part01` for a desktop import; the shell resolves siblings by path. In a browser,
select the containing folder so the panel can resolve the parts. The panel uploads and
stages every part, validates the set id, part count and names, sizes, SHA-256, and format,
then imports once. A failed part or a cancel applies no set rows. Media staging follows the
archive rules; orphaned media from a late failure may remain and is cleaned by the normal
unused-media path. Old sidecar sets (`<base>.fszc-set.json`, `fsNN` parts) are not supported
for new imports.

## Import results

The result is a unified **New / Updated / Skipped / Failed** report:

- Exact counts per group, plus a summary for archive and container imports (mode, records,
  notes/cards, media, source fills, and any cards whose old priority was reset to importance
  tier c).
- Up to 200 detail rows per group in the response; each row shows the row number, note type,
  deck, code, and message. When a group has more rows, the panel says so.
- **Download full log** writes the complete CSV log with columns
  `row, action, note_id, guid, note_type, deck, code, message`. The log is user-scoped,
  bounded, and expires with the in-memory report.
- **Show in Browser** opens the Browser on that group’s note IDs and replaces its filter.
  The Browser loads at most 200 IDs; when the group is larger, the first 200 open with a
  notice and the full log remains downloadable.
- A cancelled delimited import reports that no changes were made and keeps the file and options
  ready to retry.

## Export

The Export surface offers five formats over one shared scope control:

1. **Collection archive (`.fsz`)** — the whole library.
2. **Deck archive (`.fszd`)** — one deck, or a deck with its subdecks.
3. **Notes table (`.csv` / `.tsv`)** — one row per note with optional metadata columns.
4. **Cards table (`.csv` / `.tsv`)** — one row per active card with Question and Answer.
5. **UWorld container (`.fszc`)** — one Multiple Choice note type with qbank and year.

The shared scope control offers whole collection, deck, deck + subdecks, search, Browser
selection, saved search, and a pasted note GUID list, filtered to the formats that accept
each scope. A normal open defaults to Deck archive; a deck row opens Deck archive at that
deck; the Browser selection and Note Editor open Notes table. UWorld export is offered only
when the scope resolves to one Multiple Choice note type. A saved search that carries an
RSD condition (a target study day and recall bounds saved from the Browser) also exports
only the cards that condition selects; its date is shown read-only in the scope and summary
and cannot be edited here.

Export shows a live summary before saving and a result banner after saving. The banner
reports the saved path (or browser download location), the counts, **Show in folder** when
the platform provides a path, and **Export again**. There is no inline text preview.

### Archive options

- **Full fidelity** keeps scheduling, history, presets, and settings.
- **Fresh copy** strips review history, FSRS state, due dates, flags, suspensions, burials,
  sessions, presentations, assistant proposals, groups, card-level importance overrides,
  and weight profiles. Note-level importance is kept; deck branch importance resets to
  5.0; presets, FSRS parameters, and settings return
  to defaults, and cards become new.
- **Include referenced media** is on by default.
- **Include deck presets** is on by default.

Collection archives write the whole library. Deck archives write one deck or that deck plus
its subdecks. The filename uses a readable scope name and `YYYYMMDD`; the save dialog chooses
the folder.

### Notes table

The notes table supports every scope. It writes a visible header plus `#separator`, `#html`,
`#tags column`, `#guid column`, `#importance column`, `#retention column`, `#note-type`, and
`#deck` directives.

- Six optional special columns: note type, deck, tags, GUID, importance, and retention. Defaults
  are tags, GUID, importance, and retention on; note type and deck off.
- A single note type uses its real field names. Mixed note types use `Field 1`…`Field N`,
  where N is the widest type in the scope, and force the note type column. The column writes
  the display name; import accepts a name or key. Rows of a shorter note type leave the
  trailing field columns empty; that is expected. To move a deck with its exact fields and
  note types, use the Deck archive instead of the notes table.
- HTML is on by default. The delimiter is Tab by default; Pipe is the only alternative. Tab
  exports use `.tsv` and Pipe exports use `.txt`. Tags use commas with quoting for a tag that
  contains a comma or quote.
- The table round-trips into the delimited importer.

### Cards table

The cards table writes one row per active card with visible `Question` and `Answer` headers.
The delimiter is Tab by default with Pipe as the alternative, HTML is on, and it carries no
metadata columns. It is presentation-only.

### UWorld container

UWorld export requires a scope that resolves to exactly one Multiple Choice note type. It
asks for a **qbank id**, a four-digit **year**, an optional **deck path hint**, and whether
to include referenced media. The container carries GUID, `question_id`, fields, tags,
importance/retention, the embedded note type, qbank/year, the deck hint, and referenced media
bytes. `media:<uuid>` references are rewritten to `asset:media/<sha>.<ext>`. The filename is
`<qbank>_<year>_<YYYYMMDD>.fszc`.

### Save, progress, and cancel

The panel asks for a save location before a long request when the platform supports it; the
browser uses the File System Access picker or a normal download. Archives and containers use
the platform binary writer and show the same two-bar progress box as imports. `.fsz` and
`.fszd` report reading, media, and archive writing; `.fszc` reports reading records, media,
and container build progress, and the final save bar is driven by the bytes written. A
finished export is replaced by a completion summary. Cancel aborts the request and its
progress id; a partial file is removed by the platform adapter (desktop writes a `.part`
file and renames it only on success). The browser fallback reports the download location.

## Removed or API-only paths

- **Library JSON** has no UI. It remains available at `/v1/export/json` and
  `/v1/import/library-json` for automation and the assistant record workflow.
- **Notes JSON** and the full-metadata CSV export are removed.
- **Q&A CSV** and **Fields only** export blocks are replaced by the notes table; the old
  `/v1/export/csv` route remains for automation during the rollout.
- The Browser and Note Editor no longer save JSON/CSV copies directly. Their **Export** menu
  opens this panel with the current note or selection as the scope.

## Media and backups

Delimited text and Library JSON do not carry media bytes; field text keeps `media:<uuid>`
references and the alt-text fallback if the bytes are absent. `.fsz`, `.fszd`, and `.fszc`
carry referenced media and deduplicate it by SHA-256 on import. Archives and containers are
unencrypted transfer files, not backups. Use **Settings → Data & backups** for the paired
SQLite backup and restore.
