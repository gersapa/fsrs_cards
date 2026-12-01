---
title: "0226 — Revision Simulator saved defaults"
summary: "The Simulator stores one saved scenario per user and data source, folds it into the defaults with live profile counts, and lets Reset and Clear manage it."
status: "Accepted"
date: "2026-12-01"
---

# 0226 — Revision Simulator saved defaults

- **Status:** Accepted
- **Date:** 2026-12-01
- **Amends:** ADR 0225 (the Simulator now stores one user preference row)
- **Related:** ADR 0215 (pre-reset Simulator), ADR 0109 (read-only simulation)

## Context

FSRS2000's simulator let the learner save the current scenario as the startup defaults.
The first `fsrs_cards` Simulator kept only per-source browser drafts, and the backend
defaults document stayed read-only. The user asked for the same explicit action here, with
the defaults stored in the library rather than a file.

## Decision

1. Store one row per user and data source in `revision_simulator_defaults`
   (`user_id`, `source` composite primary key, `config` JSON, `config_schema_version`,
   `updated_at`). Schema version **64**. Missing row means the derived defaults.
2. `PUT /v1/revision-simulations/defaults/{source}` validates the request with the same
   `normalize_config` path as a run and stores it; `DELETE` is idempotent. Both return the
   refreshed defaults document, including `saved` flags and a notice.
3. `GET /defaults` re-validates a saved config before applying it. A synthetic config
   replaces the derived values; a profile config supplies only editable values, while
   `collection_size`, `day_start_hour`, and per-tier `size`, `unseen_count`, `stability`,
   and `difficulty` stay live from the profile. Invalid, stale, or unsupported rows are
   reported and ignored rather than failing the endpoint.
4. Precedence for seeding the pane is applied saved default, then the existing browser
   draft, then the shipped/profile-derived defaults. Save and Clear remove the source's
   browser draft so it cannot resurrect stale values.
5. The rows travel in full-collection archives with the other per-user settings. Profile
   defaults are re-masked on read, so importing into a different library is safe.
6. Read-only scheduling is unchanged: saving a preference writes no card, `due`, review
   log, preset, session, or plan. Jobs and results remain in memory.

## Consequences

- One reversible migration and a schema-version bump.
- The defaults endpoint becomes user-specific even for the synthetic collection, while
  the shipped document remains the fallback.
- A future settings editor for the shipped JSON is still separate; this ADR only stores
  user overrides.
