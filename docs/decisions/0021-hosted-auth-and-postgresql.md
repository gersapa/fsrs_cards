---
title: "0021 — Hosted authentication and PostgreSQL deployment"
summary: "The desktop application is a single-user local library with no login. The hosted webapp must use the same API and schema with multiple users,…"
status: "Accepted"
date: "2026-10-31"
---

# 0021 — Hosted authentication and PostgreSQL deployment

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

The desktop application is a single-user local library with no login. The hosted webapp
must use the same API and schema with multiple users, bearer-authenticated requests, and
PostgreSQL. Authentication must not change domain services or every query's shape.

## Decision

- **Authentication modes:** `AUTH_MODE=local` (default) resolves the single local profile;
  `AUTH_MODE=bearer` requires `Authorization: Bearer <token>`, resolves an active token to
  its user, and returns `401` in the standard error envelope otherwise.
- Tokens are random, shown once, and stored only as SHA-256 hashes in `api_tokens`
  (`token_id`, `user_id`, `token_hash`, label, created/revoked times). Tokens are issued and
  revoked with management scripts; there is no self-service registration in this slice.
- Every endpoint uses the current-user dependency; all repositories and queries remain
  user-scoped. `ensure_defaults` bootstraps presets/decks/settings/labels per user.
- **PostgreSQL** is supported through the same SQLAlchemy models and migrations. UUIDs,
  JSON, UTC timestamps, partial indexes, and cursor comparisons stay portable. Daily-slot
  claims take a `FOR UPDATE` lock on the user's settings row before counting, which serializes
  claims per user; SQLite keeps `BEGIN IMMEDIATE`.
- **Deployment** uses a multi-stage image built from a staged context
  (`scripts/prepare_deploy_context.py`) containing the API and its two sibling libraries,
  because Docker cannot copy files outside its build context. Compose runs PostgreSQL plus
  the API; the entrypoint runs Alembic before uvicorn. CORS origins and JSON logging are
  environment-driven. Secrets are environment variables; raw tokens are never stored.
- SQLite remains the desktop default and is not migrated away from.

## Consequences

- The local profile path stays for desktop; hosted mode must never fall back to it.
- Token hashing means a database leak does not expose usable tokens; revocation is
  immediate. There is no token expiry in v1.
- PostgreSQL concurrency behavior is tested in a dedicated suite gated by
  `TEST_POSTGRES_URL`; the SQLite suite remains the default CI path.
- The deployment image requires the sibling repositories at build time; versioning them
  into a package registry is future work.
- Multi-user registration, password login, OAuth, and token expiry remain future work.
