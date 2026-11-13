---
title: "Generated documentation"
summary: "YAML front matter across docs, generated indexes and delivered log, append-only slice records, and a docs:check gate."
status: "Delivered"
date: "2026-11-13"
adrs: "0141"
schema: "42"
---

# Generated documentation

## Outcome

ADR 0141 makes documentation navigation a generated artifact. All 169 Markdown files under
`docs/` now carry flat YAML front matter. `scripts/generate_docs.py` generates the ADR index,
the index region in `docs/README.md`, and `docs/tasks/delivered-log.md` from the front matter
and the append-only records under `docs/tasks/slices/`.

`pnpm docs:generate` writes the files; `pnpm docs:check` fails on stale output. The
documentation test calls the same renderer, validates marker regions and slice records, and
keeps the existing link, index, budget, and HelpTopic checks.

## Evidence

- 169/169 documents have front matter; five older cp1252 ADRs were converted to UTF-8.
- Documentation tests: 7 passed; full architecture suite: 19 passed.
- `pnpm docs:check` passes with generated output identical to the working tree.
- No runtime code, schema, or API change.
