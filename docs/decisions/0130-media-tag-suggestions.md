---
title: "0130 — Media tag suggestions from image and note context"
summary: "The Media Library's MediaTagsDialog shows every existing media tag in a single flat chip row. With a large vocabulary that is a memory and scanning task: the…"
status: "Accepted"
date: "2026-11-12"
---

# 0130 — Media tag suggestions from image and note context

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amends:** ADR 0123

## Context

The Media Library's `MediaTagsDialog` shows every existing media tag in a single flat chip
row. With a large vocabulary that is a memory and scanning task: the image already has a
name, the notes that use it carry alt/link text and surrounding prose, and those notes are
tagged. None of that context is used when choosing media tags.

The note editor already suggests tags from semantically similar notes. Media tags are a
separate vocabulary, so the editor endpoint cannot be reused directly. Suggestions must also
remain useful when the optional local embedding model is not installed.

## Decision

### Scope and interaction

- Suggestions appear only in the single-image tag dialog. Multi-selection keeps the existing
  Add/Remove fields; no automatic suggestion is made for a mixed selection.
- A **Suggested** chip row appears above the existing-tag row. Clicking a chip only appends
  its tag to the edit field; the user still presses **Save tags**. Applied tags disappear
  from the row immediately.
- Only existing active media tags are candidates. The feature never invents a tag, never
  changes note tags, and never writes until the user saves.
- There is no new preference in this slice. When there is no evidence the row is absent;
  when the embedding model is unavailable, lexical/co-occurrence suggestions still appear.

### Context

For one active image:

- its `original_name`;
- up to five live notes that contain `media:<uuid>`, newest first, with their note tags, all
  media ids in the note, and up to six mentions: inline-image alt text, inline-link label,
  and a 160-character window around the reference;
- cards are not scanned separately because card text is generated from note fields.

`shared/media_references.py` owns the pure mention extraction. Note reads stay behind the
`MediaUsagePort`/content boundary.

### Precedence

Evidence is tiered; a tier is chosen before scores are compared:

1. **Named** — tag appears in the image title or alt/link text.
2. **Curated** — tag is a tag on an associated note, or appears in nearby note text.
3. **Behavioural** — tag is on another active image used by the same notes.
4. **Semantic** — tag is on images in semantically similar live notes.

A candidate takes its highest tier. Selection is all named, then curated, then behavioural,
then at most **two semantic-only** chips, up to eight. Popularity never creates a suggestion;
it only breaks ties. A semantic suggestion therefore cannot displace a tag found in the
image name, a note tag, or a co-occurring image. This keeps the chips explainable and avoids
the common failure mode of an embedding neighbour crowd-out.

### Semantic layer

The optional adapter is a thin view over `RetrievalService.search`: it queries the existing
note index with the compact media context, takes up to 50 similar notes, extracts their
media ids, excludes the current image and media already seen in the associated notes, and
weights the remaining media by hit score. The media module maps those ids to its own active
tag vocabulary; no tag-embedding index or catalog port is added. A missing model, thin
index, uncommitted query, or retrieval error simply leaves the lexical tiers in place.

### Contract and storage

`GET /v1/media/{media_id}/tag-suggestions?limit=8` returns
`{items: [{tag, score, support, tier, reason}], mode, indexed, total, coverage}`. It is
read-only, user-scoped, active-media-only (missing/recycled → 404), and adds no error class.
There is no main-schema or companion-schema change; suggestions are derived at request time.

## Consequences

- The single-image tag dialog becomes faster to use as the media vocabulary grows, while
  remaining deterministic and explainable through its reasons.
- A user can still ignore every chip and type a new tag; nothing is auto-applied.
- Lexical and co-occurrence suggestions work offline without the embedding model. Semantic
  suggestions require the existing local model and a sufficiently indexed note library.
- The endpoint scans live notes to find references, like the existing usage counts. It is
  requested only when the dialog opens, not while typing, and can gain a cache later if
  profiling shows the need.
- Multi-selection, new-tag proposals, a disable preference, and background suggestion
  precomputation remain out of scope.
