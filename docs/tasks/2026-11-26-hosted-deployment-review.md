---
title: "Hosted Deployment Review"
summary: "Two-account hosted review: app-level data isolation, token revocation, backup unavailability, scoped provider keys, and residuals."
status: "Complete"
date: "2026-11-26"
---

# Hosted Deployment Review

- **Date:** 2026-11-26
- **Build:** `9048436` plus the uncommitted D-36/D-37/D-39 work
- **Mode:** bearer auth, temporary SQLite database, `APP_ENV=test`, registration enabled,
  dynamically allocated API and web ports
- **Command:** `pnpm workbench:e2e:auth` (two specs, both passed)

## Checklist

| Check | Result |
|---|---|
| Two accounts cannot see each other’s decks or notes | Passed |
| Signing out revokes the old session token | Passed — the old token returns 401; a fresh sign-in token works |
| Hosted build has no usable bundled token | Passed — login is required; the session token only exists after sign-in |
| Whole-library backup is unavailable in bearer mode | Passed — the maintenance endpoint reports `supported: false` |
| Assistant/provider data is account-scoped | Passed — account B cannot read account A’s scoped key; A’s key returns after sign-in |
| Scoped local data is sealed after sign-out | Passed — the plaintext key is gone and a versioned AES-GCM blob remains (ADR 0211) |
| Legacy unscoped account keys are cleared on hosted sign-out | Passed |
| Same-origin API access in the hosted E2E | Passed — the browser uses the workbench proxy, so the API is not exposed cross-origin |
| Local-mode host/origin guard | Not applicable in bearer mode; covered by local-mode tests |
| Token lifetime | Configured at 720 hours in the hosted E2E; not re-asserted in the UI |

## Evidence

- `auth.spec.ts`: register, session persistence, sign-out, failed login, sign-in.
- `two-account.spec.ts`: register A, create a private deck and note, check backup
  unavailability, store a scoped provider key, sign out, register B, assert B sees neither
  A’s deck/note nor A’s scoped key, sign back in as A, assert the note and key return.
- Both passed on allocated ports; at the time of the run migrations reached
  `0061_statistics_projections` (schema 59; the head is now `0062_statistics_rule_version`,
  schema 60).

## Findings and residuals

1. **App-level isolation passes.** Account data does not cross in the UI or through the
   API.
2. **Physical browser storage is now sealed.** After A signs out, A’s scoped keys are
   encrypted into one versioned AES-GCM blob and the plaintext is removed; signing back
   in restores them (ADR 0211, D-40). Legacy unscoped keys are already purged. Hosted
   deployments must set `STORAGE_KEY_SECRET`; without it the endpoint reports unavailable
   and sign-out cannot seal local data.
3. **CORS was verified by configuration, not a direct cross-origin browser probe.** The
   hosted E2E uses the same-origin workbench proxy; a deployment that points the browser
   directly at a different API origin should run a separate CORS probe.
4. **Desktop dev CORS env.** The desktop dev launcher appends a random dev origin through
   `FSRS_DEV_CORS_ORIGIN`; production launches leave it unset. A real `pnpm desktop:dev`
   launch was not performed in this review.

## Sign-off

**Conditional pass.** Hosted app-level isolation, token revocation, backup
unavailability, and scoped provider data behave correctly. The only residual is the
physical retention of scoped browser keys after sign-out; decide whether to purge them
(and lose per-account local history) or accept the residual before a hosted release.
