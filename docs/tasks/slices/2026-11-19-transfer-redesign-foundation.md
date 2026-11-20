---
title: "Import/export redesign foundation"
summary: "Verify the ADR 0153–0155 transfer baseline and record ADRs 0156–0157 for the unified transfer surface, mixed CSV, reports, table exports, UWorld v2, split sets, and atomic set import."
status: "Delivered"
date: "2026-11-19"
adrs: "0156, 0157"
schema: "45"
---

# Import/export redesign foundation

## Objective

Establish the verified starting point for the approved import/export redesign and record the
two architecture decisions that the later slices implement. This slice changes documentation
only; it adds no runtime behavior.

## Requirement IDs / ADRs

ADR 0156 (unified transfer surface, mixed CSV, reports, tables) and ADR 0157 (UWorld v2,
app export, split sets, atomic set import). They amend ADRs 0011, 0048, 0052, 0054, 0055,
0125, 0132, 0137, 0147, 0148, 0151, 0153, 0154, and 0155.

## In scope

- Baseline verification of the existing ADR 0153–0155 transfer tree.
- ADR 0156 and ADR 0157 with the import/export-only deferred list.
- This slice record and a roadmap pointer.

## Out of scope

- Every runtime change: the unified surface, CSV engine, reports, table exports, UWorld v2,
  split sets, platform save, and E2E rewrites arrive in later slices.

## Acceptance criteria

- The working tree matches baseline `638c327` on branch `transfer-redesign`.
- ADRs 0156 and 0157 are indexed by the generated documentation.
- The documentation test and generator check pass.

## Verification

- `pnpm ci:backend` and `pnpm ci:frontend` on the baseline tree.
- `pnpm docs:generate` and `pnpm docs:check`.
- `cd apps/api && uv run pytest tests/architecture/test_documentation.py -q`.

## Status

Delivered.

## Outcome

- Two accepted ADRs define the redesign's surface, contracts, and deferred scope.
- No schema, migration, OpenAPI, or code change.
