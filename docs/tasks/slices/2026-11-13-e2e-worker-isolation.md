---
title: "E2E worker isolation"
summary: "One API and temporary library per Playwright worker, a DEV-only browser base override, fresh request contexts, split specs, and a 281-test parallel suite."
status: "Delivered"
date: "2026-11-13"
adrs: "0139"
schema: "42"
---

# E2E worker isolation

## Outcome

ADR 0139 gives every Playwright worker its own API process, free port, and temporary
library. The browser receives the worker URL through a DEV-only runtime override, every test
gets a fresh API request context, and the fixture resets the Browser editor setting and
active sessions before each test. The suite no longer depends on file order.

All 39 specs moved to the worker fixture; 328 `${API}` interpolations, leftover `/api`
paths, and `page.request` calls were removed. The note-type specs clone their own Basic and
Multiple Choice types. `shell.spec.ts` and `browse.spec.ts` were split into 17 topic files;
the suite is 281 tests across 54 files, with a tagged `@smoke` subset.

## Evidence

- Full suite at four workers: 281/281 passed in 8m 41s.
- Full suite at one worker: 281/281 passed in 24m 40s.
- Smoke subset at two workers: 4/4 passed.
- `pnpm ci:frontend`: 47 client tests, 848 workbench tests, both typechecks, and the build.
- The production bundle contains no `__FSRS_API_BASE__` reference.
