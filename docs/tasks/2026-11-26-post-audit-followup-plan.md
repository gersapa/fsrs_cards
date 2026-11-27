---
title: "Post-Audit Follow-Up Plan"
summary: "Plan for the remaining non-PostgreSQL decisions: statistics lifecycle, collision-proof dev tooling, and the hosted multi-account review."
status: "Complete"
date: "2026-11-26"
---

# Post-Audit Follow-Up Plan

- **Date:** 2026-11-26
- **Source:** [Audit Decision Register](2026-11-26-audit-decision-register.md)
- **State:** Complete. Slices 1–3 delivered and verified; D-22 (PostgreSQL) stays
  deferred. Slices 1–3 delivered and verified; committed as `cb5bff4`.
- **Rule:** one slice per approval; no commits, tags, or pushes unless the user asks.

## Slice 1 — statistics lifecycle (D-36, D-37)

**Projection reads: subtract deleted history at read time**
- Add a repository read for review logs whose card has no active definition/note pair
  (the complement of the active join), respecting `since_day`.
- For unscoped statistics, read the projection and subtract the grouped deleted-history
  buckets. Remove the raw-log fallback for this case.
- Keep deck/query scoped requests on their current exact path.
- Tests: projection vs raw equality with (a) deleted reviewed content, (b) deleted
  unreviewed content, (c) restore, (d) purge. Assert the projection path is used when
  deleted content has no history.

**D-36: one projection rebuild per purge operation**
- Remove the per-note rebuild from `purge_note`/`purge_card`.
- Call one rebuild after a single purge, after a batch purge, and after `empty()`.
- Tests: emptying a bin with several reviewed notes rebuilds once and still matches raw
  history; single purge and restore remain exact.

**D-37: projection rule version and recompute**
- Store the rule set each user's projection follows; a mismatch falls back to the exact
  raw log instead of serving numbers built under old boundaries.
- Ship a recompute command for one user or the whole library, and stamp the current
  version from every rebuild.

**Verify:** statistics, recycle-bin, transfer, migration, and undo suites; ruff; mypy.

**Delivered:** `statistics_review_buckets` reads plus grouped deleted-history subtraction
in `modules/statistics/service.py`; `list_deleted_review_logs` and the tightened
`has_deleted_review_history` in the repository; one `rebuild_statistics` per single,
batch, and empty purge. Schema 60 (`0062_statistics_rule_version`, ADR 0210)
stamps `users.statistics_rule_version` with `STATISTICS_RULE_VERSION`; a stale
version makes unscoped reads use the exact raw log, and
`scripts/recompute_statistics.py` rebuilds and restamps (D-37). Targeted suites
passed (statistics, recycle bin, transfer, undo, migration; 175 tests), ruff and
mypy clean. Equivalence tests cover deleted reviewed content, deleted unreviewed
content, restore, and purge.

## Slice 2 — collision-proof dev tooling (D-39)

1. **Launcher.** Add a small cross-platform launcher that allocates free loopback ports by
   binding to port 0, writes the chosen ports to the child processes, and retries on a
   bind race. Modes: API, workbench, desktop dev, hosted E2E.
2. **Desktop dev.** Allocate the Vite port, set `WORKBENCH_PORT`, generate a Tauri
   `--config` override whose `devUrl` and dev command use that port, and start
   `tauri dev`. The bundled backend already uses `--port 0`.
3. **API dev.** Allocate the API port, pass it to uvicorn and to the workbench proxy, so
   nothing depends on 8000.
4. **Hosted E2E.** Allocate the API and web ports in the Playwright config instead of
   fixed 8000/5174.
5. **Cargo target.** Give each worktree/session its own `.cargo-target/<slug>` and add an
   exclusive build lock for any target that must be shared. Add the folder to `.gitignore`.
6. **Smoke test.** Start two API/workbench stacks concurrently and assert both become
   ready; fail if a fixed port or shared target is reintroduced.
7. **Cleanup.** After a final process check, stop the known stale API/desktop/cargo
   processes. If a desktop window is open, confirm before stopping.

**Verify:** launcher/smoke tests, `pnpm workbench:typecheck`, scoped E2E, Tauri check with
the new target, and a second concurrent launch.

**Delivered:** `scripts/dev_launcher.py` (api, workbench, stack, desktop, hosted-e2e,
doctor), `scripts/dev_support.py`, `scripts/cargo_target.py`, per-worktree
`.cargo-target/<slug>`, dynamic Playwright ports (`playwright.ports.ts` and both configs),
launcher-routed root scripts, and `scripts/smoke_dev_stacks.py`. The smoke test started
two concurrent API/workbench stacks and both became ready (ports 59303/59304 and
59314/59315, 8.4 s). The launcher allocates every port by binding to 0 and retries on a
lost bind. Stale processes were **not** stopped; that step needs confirmation because a
desktop window may be open. A real `pnpm desktop:dev` launch was verified: the launcher
starts an API on an allocated port, points the Vite proxy at it, and the **FSRS Cards**
window loaded and made successful API calls. The launch also exposed and fixed a missing
`WORKBENCH_API_TARGET` in desktop mode. Launcher children are now in a kill-on-close job
object, so a hard-killed launcher reaps them, and `pnpm dev:clean` /
`python scripts/dev_launcher.py doctor --clean` stops only verified repository processes
and removes stale state.

## Slice 3 — hosted multi-account review (D-35)

Use the collision-proof launcher to start a bearer-mode API and workbench.

Checklist:
- register account A and B;
- A creates a deck, note, assistant conversation, and provider key;
- sign out, sign in as B; assert none of A's data or preferences appear;
- sign back in as A; assert A's data returns;
- confirm the hosted build has no `VITE_API_TOKEN` fallback;
- confirm whole-library backup endpoints are unsupported in bearer mode;
- confirm CORS/host rules and token lifetime behavior;
- capture request/response evidence.

Write `docs/tasks/2026-11-26-hosted-deployment-review.md` with the checklist, results,
and a sign-off. Any defect becomes a new decision; do not fix silently.

**Verify:** the review document, the hosted auth E2E, and docs tests.

**Delivered:** `apps/workbench/e2e-auth/two-account.spec.ts` and
[Hosted Deployment Review](2026-11-26-hosted-deployment-review.md). `pnpm workbench:e2e:auth`
passed both specs on an allocated web port; isolation, token revocation, backup
unavailability, and scoped provider keys behave correctly. Residual: scoped
localStorage keys stay under the old account prefix after sign-out (not app-visible to the
next account); a purge is a product decision recorded in the review document.

## Order

1. Slice 1 and Slice 2 can run in parallel (backend vs tooling).
2. Slice 3 runs after Slice 2 so it uses the dynamic ports.
3. Final: `pnpm ci:backend`, `pnpm ci:frontend`, docs checks, scoped E2E, disposable
   Alembic round-trip, and the Tauri check.

## Risks

- The deleted-history subtraction adds a query proportional to deleted reviewed content;
  a huge deleted history is still cheaper than the full log but should be measured.
- The port allocator has a small bind race; retry and fail clearly.
- Tauri config overrides must be verified in a real dev launch; a smoke test is required.
- Stopping processes is irreversible for an open window; confirm if one is active.
- The hosted review may find issues; they are recorded as follow-ups, not silently fixed.
