---
title: "Workstream policy and guard tests"
summary: "Workstream delivery policy, ownership register, scoped verification, and migration, panel-import, and ownership guards."
status: "Delivered"
date: "2026-11-13"
adrs: "0138"
schema: "42"
---

# Workstream policy and guard tests

## Outcome

ADR 0138 replaced the serial “one bounded slice at a time” rule with a workstream model:
one slice per workstream, declared owned paths, one integrator for shared files, and scoped
verification during work. `docs/tasks/ownership.md` is the ownership register, with the
shared-file list, integrator role, and scoped-verification matrix.

The guard tests enforce one linear Alembic chain and the expected head, the workbench
panel-import boundary, and the ownership register itself. The media and transfer preference
modules moved from panel directories to `src/media/` and `src/transfer/` so Settings no
longer imports another panel.

## Evidence

- Architecture tests: 19 passed, including the new migration-head, panel-import, and
  ownership tests.
- The panel-import test found three real cross-panel imports; moving the shared preference
  modules removed them.
- Workbench: 848 Vitest tests, typecheck, and build pass.
- No schema or API change.
