---
title: "0147 — Raise the FSZC record and entry caps"
summary: "Raise the per-container FSZC limits to 20,000 entries and 10,000 records while keeping the archive, uncompressed, JSON, and media caps unchanged."
status: "Accepted"
date: "2026-11-14"
---

# 0147 — Raise the FSZC record and entry caps

- **Status:** Accepted
- **Date:** 2026-11-14
- **Related:** ADR 0125 (FSZC container import), ADR 0132 (multi-volume sets).

## Context

ADR 0125 caps each `.fszc` container at 10,000 archive entries and 5,000 records. The
entry pair also constrained the media headroom: a container with the maximum records could
carry at most 4,999 media entries beside the manifest.

The UWorld Qbank bank now needs more than 5,000 records in one container before splitting
is worthwhile. Raising only the record cap to 10,000 would not be realizable, because the
manifest is itself an entry: a 10,000-record container has at least 10,001 entries and
would still fail the entry check.

## Decision

- Raise `MAX_RECORDS` from 5,000 to **10,000** and `MAX_ENTRIES` from 10,000 to
  **20,000** in the backend importer and the standalone splitter. A container at the record
  cap still has room for 9,999 media entries plus its manifest.
- A manifest `record_count` is accepted from 1 to 10,000; the record-file count must match
  it.
- Keep the other caps unchanged: 4,000,000,000 bytes archive, 6 GiB uncompressed, 1 MiB
  manifest and per-record JSON, the 1,000:1 compression-ratio guard, and the per-kind media
  caps (10 MB image, 250 MB video, 80 MB audio).
- The multi-volume splitter mirrors the new caps per part; a set can still carry more than
  10,000 records across its parts.
- No schema change. Existing containers remain valid; only the accepted range widens.

## Consequences

- A 10,000-record single container imports without splitting, and the exporter's `--check`
  and splitter enforce the same widened limits.
- The uncompressed and entry caps still bound parse time and memory; a container cannot
  reach the record cap with arbitrarily many media entries.
- The import help, the database architecture contract, and the external exporter
  specification must state the new pair; the documentation test and the splitter-equality
  test keep them aligned.
