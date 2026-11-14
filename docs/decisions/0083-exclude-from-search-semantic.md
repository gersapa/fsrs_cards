---
title: "0083 — Exclude-from-search fields are excluded from semantic indexing"
summary: "ADR 0061 said semantic indexing \"sees every note field.\" Meanwhile, the Browser's keyword grammar already honors each note type field's exclude from search…"
status: "Accepted"
date: "2026-11-05"
---

# 0083 — Exclude-from-search fields are excluded from semantic indexing

- **Status:** Accepted
- **Date:** 2026-11-05
- **Related:** ADR 0061 (local semantic retrieval), ADR 0070 (multilingual model),
  ADR 0076 (browser search read model), ADR 0080 (search settings),
  `docs/architecture/assistant.md`, `docs/help/note-types.md`.

## Context

ADR 0061 said semantic indexing "sees every note field." Meanwhile, the Browser's keyword
grammar already honors each note type field's **exclude from search** flag: bare terms skip
those fields, while `field:name` can still target them explicitly. The owner expects one
flag to mean one thing, so a field hidden from keyword search should also be hidden from
semantic matching.

## Decision

- Build the retrieval document from the note's **index fields**: every stored field except
  note-type fields marked `exclude_from_search`. Empty values are still skipped and the
  composed text remains capped at 8,000 characters.
- Keep the full field map on the index document and in semantic hit payloads; the flag
  controls matching, not display or preview.
- Make the retrieval document identity cover the composition:
  `retrieval-document-v1` + the note's canonical content hash + a note-type signature over
  field ordinal, name, `exclude_from_search`, and the type key.
  - Toggling exclusion, renaming/reordering fields, or changing the type changes the
    signature, so affected vectors become stale and the existing **Index now** bar prompts
    a re-index.
  - The document version is part of the hash, so the first run after this change re-embeds
    every note once, removing vectors built from fields that are now excluded.
- Fast Add draft suggestions and related-note retrieval use the same filtered document.
- No schema migration: the vector's stored `content_hash` is the derived index hash.

## Consequences

- `exclude_from_search` now means "not matched by bare keyword terms and not embedded for
  semantic search." `field:name` still finds the field explicitly, and the value remains
  visible in cards, previews, and hit payloads.
- Any note-type field metadata edit invalidates that type's vectors. Re-indexing is bounded
  and user-visible, as before; there is still no background worker.
- Excluded-field value edits also change the canonical hash and trigger a re-index even
  though the text is not embedded. This is harmless, just slightly conservative.
- The canonical `note_hashes` used by assistant selection checks is unchanged; retrieval
  uses the separate derived `retrieval_hashes`.
