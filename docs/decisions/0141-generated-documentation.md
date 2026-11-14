---
title: "0141 — Generated documentation"
summary: "Documentation indexes are generated from YAML front matter and append-only slice records, with a docs:check gate that fails on stale output."
status: "Accepted"
date: "2026-11-13"
---

# 0141 — Generated documentation

- **Status:** Accepted
- **Date:** 2026-11-13

## Context

The documentation index and ADR index were hand-maintained shared files. Every slice edited
the same rows, the ADR counts had drifted (`0001–0134` in one place, `0001–0119` in another,
while the actual index reached 0139), and the 3,800-line roadmap mixed delivered history,
current work, and handoff instructions. Phase 4a put flat YAML front matter on every
Markdown file under `docs/`, giving the indexes a stable metadata source.

## Decision

- `scripts/generate_docs.py` is the single generator. It uses only the standard library,
  sorts all inputs, never reads the clock, and supports `--check` with a unified diff and a
  nonzero exit when output is stale.
- `docs/decisions/README.md` is fully generated from the ADR files and their front matter.
  The header count and range are computed from the files.
- `docs/README.md` keeps its curated preamble and “Start here” table. The index region
  between `<!-- docs-index:begin -->` and `<!-- docs-index:end -->` is generated from the
  front matter of every Markdown document under `docs/`.
- `docs/tasks/delivered-log.md` is generated from append-only records at
  `docs/tasks/slices/YYYY-MM-DD-<slug>.md`. A delivery is a new file, never an edit to an
  existing record.
- `pnpm docs:generate` writes the generated files; `pnpm docs:check` fails when they are
  stale. The documentation test calls the same `render_all()` function without writing and
  also validates marker regions, slice-record uniqueness, ADR references, and the generated
  ADR count.
- The legacy roadmap body is frozen as historical delivery history. Its resume and
  documentation-maintenance sections point at the generated indexes, the delivered log, and
  the generator. New delivery entries go to `docs/tasks/slices/`, not the roadmap.

## Consequences

- The indexes cannot go stale: a missing document or ADR fails the generator check.
- A new document must carry `title`, `summary`, `status`, and `date` front matter. A new
  slice adds a record file; no one edits a shared index row.
- The generated regions are not hand-edited. The curated preamble, help-topic parity, the
  `CLAUDE.md` budget, and the existing link checks remain.
- The roadmap keeps its historical value without remaining the write target for every
  slice.
