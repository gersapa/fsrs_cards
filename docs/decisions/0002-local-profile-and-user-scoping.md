---
title: "0002 — Local profile and user scoping"
summary: "v1 is a single-learner desktop application, but the same API and schema must become a multi-user webapp later. Retrofitting ownership into every table is…"
status: "Accepted"
date: "2026-10-31"
---

# 0002 — Local profile and user scoping

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

v1 is a single-learner desktop application, but the same API and schema must become a
multi-user webapp later. Retrofitting ownership into every table is expensive.

## Decision

- v1 has one local `users` row (the local profile). No login, tokens, or account UI.
- Every user-owned table carries `user_id`, indexed and foreign-keyed to `users`.
- Every repository call is user-scoped; cross-user reads return not-found and cross-user
  writes fail validation.
- The local profile ID is resolved once at the composition root, not read ad hoc from
  headers or storage.
- Authentication (bearer tokens, hosted identity) is a later slice and must not change
  the domain services.

## Consequences

- The SQLite schema is multi-user-shaped even though v1 is not.
- Tests can create multiple users to prove isolation.
- No module may add a cross-user query, including statistics and planning.
