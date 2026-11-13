---
title: "0106 — Cloze Back Extra field"
summary: "Anki's stock Cloze note type has two fields: the cloze text and Back Extra, which the stock answer template appends below the revealed text…"
status: "Accepted"
date: "2026-11-09"
---

# 0106 — Cloze Back Extra field

- **Status:** Accepted
- **Date:** 2026-11-09
- **Amends:** ADR 0030, ADR 0082

## Context

Anki's stock Cloze note type has two fields: the cloze text and Back Extra, which the stock
answer template appends below the revealed text (`{{cloze:Text}}<br>\n{{Back Extra}}`).
fsrs_cards seeded only the text field; ADR 0030's default-type table and the slice-14
"Known limits" deferred Back Extra. A note-type audit confirmed this is the only gap in the
text-based stock set (Image Occlusion, the other stock type, is tracked separately).

The field is content, not card generation: it adds text to every existing cloze card's
answer without creating cards or touching FSRS state.

## Decision

- The built-in Cloze note type gains an optional text field `back_extra` at ordinal 1.
  Because a fresh database seeds the live `BUILTIN_NOTE_TYPES` tuple, only an upgrade
  migration is needed for existing libraries (`0038_cloze_back_extra`, schema 36).
- Cloze templates carry `render["extra_field"]` naming the field. The server renders the
  question unchanged and appends `<br>\n` plus the rendered extra to the answer only when
  the extra is non-empty; `<br>` is already in the safe-HTML subset (ADR 0058). The client
  preview applies the same rule so editor, browser, and Review agree.
- Renaming the field rewrites `extra_field`; deleting it drops the key, matching Anki's
  deletable Back Extra. The cloze text field and Multiple Choice structural fields keep
  their existing deletion protection.
- Built-in copy-on-write (ADR 0032) is unchanged: a profile that already materialized
  Cloze keeps its own definition, and the migration updates only the shared built-in.
  New clones inherit the field. This mirrors migration `0022`'s explanation field.
- Fast Add (ADR 0082) authorability for cloze types becomes: the template's cloze field
  exists and every other field is optional. Fast Add still authors only the cloze text, so
  Back Extra stays empty there and the full editor remains the way to fill it.
- The sync export/import contract is unchanged apart from the extra field: Library JSON
  carries it as note content, and positional CSV/Notes JSON gain a `back_extra` column.
- The Browser Answer column and the search projection still choose the first field that is
  not the sort field. For Cloze that is now Back Extra instead of blank; this is the
  intended display of user content.

## Consequences

- A Cloze exported before this change no longer matches the built-in field list, so
  Library JSON restore treats it as a differing built-in and recreates it as a suffixed
  custom copy with a warning (`_type_matches` / `_convert_note_types`). That is the
  existing drift rule, not new behavior.
- Existing notes' stored field JSON omits `back_extra`; reads and exports fill it with an
  empty string. The first content save after the upgrade hashes the new empty key, so that
  note's revision advances once. Duplicate detection can miss an untouched old Cloze until
  it is resaved. Rewriting every note hash in the migration was rejected as
  disproportionate for an empty field.
- Materialized Cloze copies do not gain the field automatically; their owners can add it
  through Fields or clone the updated built-in. The migration test pins this scope.
- No API shape change: `CardTemplateOut.render` is already a free-form map, so the OpenAPI
  snapshot and generated client do not change.
- Image Occlusion remains out of scope (ADR 0105) and is covered by a separate design;
  this ADR does not amend that exclusion.
