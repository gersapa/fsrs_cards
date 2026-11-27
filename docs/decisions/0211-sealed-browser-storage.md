---
title: "0211 — Seal hosted browser storage on sign-out"
summary: "Hosted accounts keep their local profile data encrypted at rest after sign-out, using a per-account key derived by the server and released only after login."
status: "Accepted"
date: "2026-11-26"
---

# 0211 — Seal hosted browser storage on sign-out

- **Status:** Accepted
- **Date:** 2026-11-26
- **Related:** ADR 0001 (system context), ADR 0023 (hosted identity), the audit
  decision register D-40.

## Context

Hosted profile data — assistant conversations, provider keys, saved searches, and
preferences — lives in browser `localStorage` under a per-user prefix. The prefix
keeps other accounts from reading it through the app, but after sign-out the
plaintext remains readable in browser devtools on a shared machine. Purging it on
sign-out would close that gap but lose the account’s local history and force the
provider key to be re-entered.

## Decision

- **One server-derived key per account.** `GET /v1/auth/storage-key`, authenticated
  as that account, returns a base64url 32-byte value derived with
  HMAC-SHA256 over `browser-storage:<user_id>` using `STORAGE_KEY_SECRET`. The
  server stores no per-user key. A secret shorter than 32 bytes is a startup
  configuration error; an unset secret leaves the endpoint returning
  `503 storage_key_unavailable`.
- **Seal on sign-out.** The client encrypts every key under
  `fsrs-cards.profile.<user>.` into one AES-GCM blob stored at
  `fsrs-cards.sealed.<user>.<key-fingerprint>.v1`, then removes the plaintext
  keys and drops the in-memory key. The blob includes a random 12-byte IV and is
  versioned; the key fingerprint keeps a rotated-key blob from being overwritten.
- **Restore on login.** After a hosted login or a restored session, the client
  fetches the account key, decrypts the sealed blob, restores the plaintext keys
  for the active session, and removes the blob. If decryption fails (for example
  after a secret rotation) the blob is left in place rather than destroyed.
- **Session expiry seals too.** The unauthorized handler runs the same seal path
  before clearing the session, so an expired token does not leave plaintext.
- **Local desktop profiles are unchanged.** They are single-user, unscoped, and
  never call this module. The server key is only used when browser login is
  enabled.
- **Deployment contract.** Hosted deployments set `STORAGE_KEY_SECRET` to 32+
  random bytes. Without it, accounts still work, but sign-out cannot seal local
  data and the old plaintext remains; this is documented in `deploy/README.md`.

## Consequences

- Signing out on a shared browser leaves only ciphertext; signing back in restores
  the account’s local history and provider key.
- The key travels over the authenticated API connection. An attacker who can
  already act as the account, read devtools while it is signed in, or compromise
  the server can still reach the data; this decision addresses the signed-out
  shared-machine case, not a compromised session.
- Rotating `STORAGE_KEY_SECRET` makes existing sealed blobs unreadable. They are
  retained for recovery; the next sign-out seals a fresh blob with the new key
  only after the plaintext is restored, which requires the old key.
- The server never stores provider API keys; only the derived storage key is
  computed on demand.
- No database schema change. The endpoint and the client method are additive.
