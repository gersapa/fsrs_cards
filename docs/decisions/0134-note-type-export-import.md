---
title: "0134 — Standalone note type export and import"
summary: "A note type is a content schema: ordered fields with metadata, one or more templates (front/back text, CSS, gating, typed answer, cloze and Image Occlusion…"
status: "Accepted"
date: "2026-11-12"
---

# 0134 — Standalone note type export and import

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amends:** 0011 (import/export scope), 0030 (note-type management), 0032/0033
  (field and template editing), 0040 (per-template CSS)

## Context

A note type is a content schema: ordered fields with metadata, one or more templates
(front/back text, CSS, gating, typed answer, cloze and Image Occlusion bindings, Multiple
Choice markers), a sort field, LaTeX options, the multi-answer flag, and the Fast Add flag.
Today it leaves a library only inside a full **Library JSON v2** document, which carries the
whole library and its notes. There is no small, self-contained way to hand one customized
type to another profile or library.

A note type carries no binary assets. Field values, media references, cards, review
history, decks, and per-note Multiple Choice option rows are note data, not type data, so a
single JSON document is sufficient; a ZIP container would add complexity for no content.

## Decision

### Format

- A portable note type file is a single JSON document with `format:
  "fsrs-cards-note-type"` and `format_version: 1`. The extension is `.fsznt`; the importer
  also accepts `.json`. Detection is content-based.
- The document has `exported_at`, an informational `source` block (`app`,
  `library_schema_version`, `kind` = `builtin`/`custom`, `key`), and a `note_type`
  definition: name, schema version, field list with every metadata value, template list
  with each template's `render` document, sort-field ordinal, LaTeX header/footer and
  dvisvgm flag, `allows_multiple_correct`, and `quick_add`.
- No database IDs are written. Type and template UUIDs are fresh on import. `source.key`
  and `kind` are provenance only; import never binds to a built-in or reuses the source
  key.
- Field and template ordinals are explicit and unique; missing ordinals default to the
  array index. Unknown document/definition/field/template keys and unknown `render` keys
  are warnings; unknown render keys are preserved.
- The accepted size is 4 MiB of UTF-8 content. A newer `format_version` is rejected.
  `note_type.schema_version` is provenance; the importer stores the current
  `NOTE_TYPE_SCHEMA_VERSION` and warns when the file differs.
- Field names must already be canonical. A name the editor would normalize is rejected
  with a clear message instead of being silently renamed, so template tokens cannot drift.

### Built-ins and import semantics

- Exporting a built-in resolves the profile's effective name, LaTeX options, multi-answer
  override, and Fast Add flag, and writes a normal definition (`source.kind = "builtin"`).
- Import **always creates a new custom note type**. Existing rows are never modified. The
  name is taken case-insensitively across visible and hidden types; on a collision it
  becomes `<Name> (imported)`, then `(imported 2)`, truncating the base to stay within 100
  characters. A request may supply a different name, which is resolved the same way.
- The definition is validated before any write: limits and names, unique ordinals and
  keys, one shared kind across templates, token references (including the Multiple Choice
  virtual tokens), `requires_field`, typed-answer rules, cloze/Image Occlusion structural
  fields and the single-template rule, the Multiple Choice correct field, CSS length, and
  `allows_multiple_correct` only on Multiple Choice.
- A legacy option-row Multiple Choice definition (no `choice_n` fields and no
  `correct_field`) is accepted with a warning; its per-note option rows are not carried.
  `choice_fields` is informational and a stale marker only warns.
- Creation uses one content unit of work, `uow.note_types.add`, fresh UUIDs, and a fresh
  generated key. It creates no notes, cards, options, media, or derived projections.

### Contract and UI

- `GET /v1/export/note-type?note_type_id=…` returns the document.
- `POST /v1/import/note-type/inspect` parses the envelope and returns a read-only preview
  (name, proposed name, kind, fields, card types, options, warnings, and `can_import` plus
  `errors` for a semantically invalid definition).
- `POST /v1/import/note-type` takes `{content, name?}` and returns 201 with the created
  `NoteTypeOut`. Envelope failures use the existing transfer error envelope; the new
  oversize case is `413 note_type_file_too_large`.
- The Note Types panel's ☰ menu gains **Export…** and **Import…**. Export suggests
  `<YYYYMMDD>_<note type>_<profile>.fsznt` and writes it through a Save As prompt in the
  desktop app and in Chromium browsers (File System Access API); other browsers use their
  normal download flow. After saving, the panel reports the folder when the platform
  exposes it (desktop) and otherwise the file name and the browser's download location.
  Import reads a file, shows the preview, lets the user adjust the name, and creates the
  type. The Notes panel's Manage Note Types window is unchanged.
- All routes use the local user, matching the other transfer endpoints.
- No main-schema or media-companion schema change; main schema stays 41.

## Consequences

- A note type becomes portable without exporting notes, media, decks, scheduling, or
  review history. It is a transport format, not a backup.
- A built-in snapshot imported elsewhere is a custom type; the receiving library's own
  built-in is untouched. Re-importing the same file creates another copy by design; the
  preview shows the suffixed name before writing.
- A legacy stored CSS value above the 20,000-character authoring limit would not re-import;
  this is accepted as an authoring-limit rule.
- Media references in field text or CSS stay text; Image Occlusion notes still need their
  `media:` images in the receiving library.
- The format is versioned by `format_version`; new optional keys can be added without a
  version bump because unknown keys warn and render extras are preserved.
