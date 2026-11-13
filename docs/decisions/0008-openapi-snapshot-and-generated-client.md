---
title: "0008 — OpenAPI snapshot and generated client"
summary: "The React workbench must be typed against the backend without duplicating request and response models. Drift between backend and frontend is a common source of…"
status: "Accepted"
date: "2026-10-31"
---

# 0008 — OpenAPI snapshot and generated client

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

The React workbench must be typed against the backend without duplicating request and
response models. Drift between backend and frontend is a common source of runtime errors.

## Decision

- FastAPI's OpenAPI schema is the contract.
- `pnpm openapi:export` writes `docs/contracts/openapi.v1.json`.
- `pnpm client:generate` runs `openapi-typescript` into
  `packages/api-client/src/generated/schema.d.ts`; the generated file is committed and
  never hand-edited.
- A backend test compares the live schema with the committed snapshot and fails when it is
  stale, naming the regeneration command.
- The hand-written client wraps `fetch`, maps the error envelope to `FsrsCardsApiError`,
  and accepts an injected `fetch` for tests.
- Breaking API changes move to a new versioned prefix rather than silently changing `/v1`.

## Consequences

- Every API change requires `openapi:export` → `client:generate` → typecheck/tests.
- The client package publishes source only; consumers typecheck against `src/index.ts`.
- The snapshot diff is reviewable and belongs in the same change as the endpoint.
