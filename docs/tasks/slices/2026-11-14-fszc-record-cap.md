---
title: "FSZC record and entry caps"
summary: "Raise the per-container FSZC limits to 20,000 entries and 10,000 records, with mirrored splitter and exporter checks."
status: "Delivered"
date: "2026-11-14"
adrs: "0147"
---

# FSZC record and entry caps

## Outcome

- The backend FSZC importer accepts containers with up to **10,000 records** and
  **20,000 entries**; the previous pair was 5,000 records and 10,000 entries.
- The standalone splitter and the external exporter's `--check` mirror the same pair, so a
  part that the importer accepts is never rejected by the splitter or exporter.
- The manifest `record_count` range is 1–10,000. The archive, uncompressed, per-file JSON,
  compression-ratio, and per-kind media caps are unchanged, and no schema changed.
- `docs/help/transfer.md` and `docs/architecture/database.md` state the new limits; ADR
  0147 records the contract change. Existing containers remain valid.

## Evidence

- `uv run pytest tests/unit/import_export/test_fszc.py
  tests/unit/import_export/test_fszc_splitter.py -q` passed, including the new cap
  assertions, the over-entry rejection, and the over-cap manifest rejection.
- `pnpm docs:generate`/`pnpm docs:check` and
  `uv run pytest tests/architecture/test_documentation.py -q` passed.
