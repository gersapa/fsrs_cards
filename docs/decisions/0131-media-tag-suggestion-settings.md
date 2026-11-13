---
title: "0131 — Media tag suggestion settings"
summary: "ADR 0130 introduced context-aware media tag suggestions with fixed gates: eight chips, two semantic-only slots, five context notes, a 0.30 semantic similarity…"
status: "Accepted"
date: "2026-11-12"
---

# 0131 — Media tag suggestion settings

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amends:** ADR 0130

## Context

ADR 0130 introduced context-aware media tag suggestions with fixed gates: eight chips,
two semantic-only slots, five context notes, a 0.30 semantic similarity floor, and semantic
matching whenever the local model was available. Those values suit most libraries but are
not universal. The user asked for full advanced settings and chose **Settings → Assistant &
automation**, beside the existing note-editor tag-chip preference.

The note-editor chip toggle is profile-local and saves immediately. Media Library layout
preferences are also profile-local. The media suggestion settings follow that convention:
they are display/behavior preferences, not shared content or a backend settings contract.

## Decision

### Controls and defaults

A new **Media Library tag suggestions** section sits under Settings → Assistant &
automation. It exposes:

| Control | Range/default | Effect |
|---|---|---|
| Show suggested tags in the Media Library tag editor | on | Off means no endpoint request and no Suggested row; existing tags remain. |
| Maximum suggested tags | 4–12, default 8 | Passed as the request limit. |
| Use local semantic matching | on | Off asks the backend to skip the retrieval tier; lexical/co-occurrence still run. |
| Semantic similarity threshold | 0–100%, default 30% | Cosine floor for similar notes; affects only the semantic tier. |
| Maximum semantic-only suggestions | 0–5, default 2 | Keeps semantic neighbours from crowding out explicit evidence. |
| Notes used as context | 1–10, default 5 | Live notes read for title/alt/note/co-occurrence evidence. |

Dependent controls disable when suggestions are off, and the semantic threshold/cap disable
when semantic matching is off. **Reset media suggestions** restores these fields to defaults
without changing the note-editor toggle. Values save immediately and stay in the current
profile. The storage key remains `fsrs-cards.tag-suggestions.v1`; older payloads normalize
missing media fields to the defaults.

The precedence tiers, internal semantic share floor, minimum support, co-occurrence rule,
and popularity tie-break remain fixed. These settings tune eligibility and limits, not the
governance that keeps explicit evidence ahead of semantic guesses.

### API

`GET /v1/media/{media_id}/tag-suggestions` gains optional validated query parameters:

```text
limit=8                 1..20
semantic=true           bool
semantic_min_score=.30  0..1
semantic_limit=2        0..5
note_limit=5            1..10
```

The service clamps options again for direct callers. Semantic-off and semantic-limit-zero
skip the retrieval adapter and return `mode: "lexical"`. The response shape is unchanged.
The defaults exactly reproduce pre-ADR behavior, so other clients are unaffected. No schema
or migration change and no write path are introduced.

## Consequences

- Users can hide the feature, reduce cost/latency by disabling semantics, tune the semantic
  floor, or shorten the context window without losing the precedence guarantee.
- Settings are per profile; switching profiles does not carry them, matching the note-editor
  chip toggle and Media Library preferences.
- The API remains usable by clients that do not send the new parameters, with the previous
  behavior.
- These controls do not expose precedence weights, semantic support/share internals, or
  per-media overrides.
