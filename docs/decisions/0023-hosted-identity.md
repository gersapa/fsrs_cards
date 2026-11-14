---
title: "0023 — Hosted email/password identity"
summary: "ADR 0021 deferred registration, password login, and token expiry; v1 used only management-issued bearer tokens. The hosted webapp needs self-service accounts,…"
status: "Accepted"
date: "2026-10-31"
---

# 0023 — Hosted email/password identity

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

ADR 0021 deferred registration, password login, and token expiry; v1 used only
management-issued bearer tokens. The hosted webapp needs self-service accounts, and the
workbench needs a login flow that does not affect the local-first desktop app. No SMTP or
email infrastructure exists.

## Decision

- **Accounts:** hosted users register with a normalized (trimmed, lowercased) unique email,
  a password, and an optional display name (defaulting to the email local part). The local
  profile and legacy users keep `NULL` email/password and `is_active = true`.
- **Registration policy:** open self-registration behind `REGISTRATION_ENABLED` (code
  default off; the deployment example enables it). There is no email verification and no
  email-based password reset. Operators recover passwords with
  `scripts/reset_password.py`, which updates the Argon2id hash and revokes all of the user's
  tokens.
- **Passwords:** Argon2id (`argon2-cffi`) with library defaults, minimum 12 characters
  (`PASSWORD_MIN_LENGTH`), maximum 1024, no complexity rules. Unknown emails verify against
  a cached dummy hash; valid logins rehash when parameters change.
- **Sessions:** opaque bearer tokens (not JWT) with a 30-day default expiry
  (`AUTH_TOKEN_TTL_HOURS=720`). Only hashes are stored. Resolution requires an unrevoked,
  unexpired token and an active user. Login creates a token; logout revokes only the
  current token; multiple devices are allowed. There is no refresh or rotation flow;
  expired sessions return the browser to login. Management tokens have no expiry unless
  `--expires-in-days` is passed.
- **Transport:** the hosted browser stores only the raw token in
  `localStorage["fsrs-cards.session.token.v1"]` and sends it as a Bearer header. The
  desktop continues to use its per-launch `FSRS_API_TOKEN`; local mode never shows a login
  screen.
- **API:** `GET /v1/auth/config` (public), `POST /v1/auth/register` (201),
  `POST /v1/auth/login`, `GET /v1/auth/me`, and `POST /v1/auth/logout` (204). Login and
  registration are rejected with 403 in local mode. `HTTPBearer` documents the scheme on
  protected operations; 401s use the standard envelope and `WWW-Authenticate: Bearer`.
  Login failures are generic (`invalid_credentials`) for unknown, wrong, and inactive
  accounts.
- **Rate limiting:** an in-process fixed-window limiter for login and registration, keyed by
  both `(client IP, email)` and client IP. Login defaults to 10 attempts per 15 minutes and
  registration to 5 per hour; 429 responses include `Retry-After`. The limiter assumes one
  API process; multi-worker or multi-replica deployments need a shared store or proxy
  limits.
- **UI:** the workbench resolves `/v1/auth/config`, probes `/v1/auth/me`, and shows a
  login/register gate when login is enabled and no usable token exists. A 401 on a
  logged-in session clears the token and returns to login. Sign-out is offered only for
  browser sessions. Hosted static serving is not part of this slice.
- **Schema:** migration `0008_identity` adds `users.email`, `users.password_hash`,
  `users.is_active`, a unique email index, and `api_tokens.expires_at`; schema version 8.

## Consequences

- Hosted deployments must use HTTPS; a localStorage token is readable by XSS, so the
  hosted static deployment must ship a strict CSP.
- Open registration without email verification can be abused. Operators should enable it
  only while onboarding, rate-limit at the edge, and disable it after creating accounts.
  There is no self-service password recovery.
- The in-process limiter does not coordinate across workers or replicas; the default
  deployment runs one uvicorn worker.
- Downgrading migration 0008 destroys email addresses, password hashes, active flags, and
  token expiries.
- Browser layouts remain shared between accounts on the same browser until per-user layout
  scoping is implemented; layouts contain only panel IDs.
- OAuth, email verification/reset, refresh-token rotation, account-deactivation UI, and
  hosted static serving remain future work.
