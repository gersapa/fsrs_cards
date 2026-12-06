---
title: "Parallel delivery program report"
summary: "Status, problems, diagnostics, plan, results, benchmarks, hardware scaling, and a reusable playbook from the parallel-delivery program."
status: "Archived"
date: "2026-11-13"
schema: "42"
---

# Parallel delivery program report

- **Archived:** 2026-12-05

This report is the durable reference for the workstream, E2E isolation, generated
documentation, panel self-registration, and god-file program run on 2026-11-13. It records
what was delivered, what broke, how each failure was diagnosed, the measured results, and
how the approach generalizes to other projects.

## 1. Executive summary

The repository can now support 4–6 concurrent workstreams without every session waiting for
or verifying the whole baseline:

- workstreams have declared owned paths, a shared-file integrator, and a scoped-verification
  matrix (ADR 0138, `docs/tasks/ownership.md`);
- every Playwright worker has its own API process and temporary library (ADR 0139), so specs
  no longer depend on file order or shared state;
- the documentation indexes and delivered log are generated and checked (ADR 0141);
- panels self-register from `definition.ts` files and panels cannot import each other
  (ADR 0140);
- three move-only pilots reduced the largest files without changing behavior.

The local release gate and real GitHub Actions are green. The program also produced two
platform-specific fixes that had been invisible on Windows: a stale sibling pin versus the
committed lockfile, and a Windows-only FSZC test fixture.

## 2. Status of the workflow as of 2026-11-13

| Area | State |
|---|---|
| Workstream policy | Active: ADR 0138, ownership register, scoped verification, integrator list |
| E2E isolation | Active: one API + one temporary library per Playwright worker, fresh request context per test |
| E2E suite | 281 tests across 54 files; `@smoke` subset; four workers locally and in CI |
| Documentation | 141 ADRs, 7 slice records, generated indexes, `docs:check`, 24 architecture tests |
| Panels | 21 `definition.ts` files; glob-built registry; boundary and parity tests |
| God files | Three pilots delivered; no big-bang restructure |
| Local gates | `ci:backend`, `ci:frontend`, migration round-trip, contract check, four-worker E2E all green |
| GitHub Actions | `ci.yml` green on the final commit; `e2e.yml` green on manual dispatch |
| Installer | Rebuilt, clean-installed, drilled, uninstalled/reinstalled |
| PR | [#2](https://github.com/gersapa/fsrs_cards/pull/2), ready for review, not merged |
| Schema | 42, unchanged by the program |

The four-worker suite is the release criterion. The one-worker serial run remains a
diagnostic for order coupling, not a gate.

## 3. Problems encountered

Each entry records the symptom, the diagnosis, and the resolution.

1. **Process contradiction.** Governance said "one bounded slice at a time", while §15
   assumed concurrent agents without a mechanism, and the roadmap required every session to
   verify the full baseline.
   *Resolution:* ADR 0138 and `docs/tasks/ownership.md`; one slice per workstream, declared
   owned paths, a dedicated integrator for shared files, and scoped checks.

2. **Shared E2E harness.** One API and one library were shared by 39 specs; specs depended on
   file order (`zz-` prefixes, `decks[0]`, shared note types); a single spec was not
   trustworthy. Baseline: 280/281 in 15m37s, serial only.
   *Resolution:* ADR 0139; per-worker API/library/port; DEV-only API-base override in
   `src/platform/browser.ts`; fresh `APIRequestContext` per test; process-tree teardown; all
   specs seed their own data; shell/browse specs split into topic files.

3. **Full baseline per session.** Every session paid the whole test suite.
   *Resolution:* scoped-verification matrix; full gates at integration, nightly, and release.

4. **Documentation drift.** ADR ranges and counts were hardcoded; indexes were hand-edited;
   front matter was absent; each slice touched the same index files.
   *Resolution:* generated `docs/decisions/README.md`, the docs index region, and
   `docs/tasks/delivered-log.md`; flat YAML front matter on every doc; `docs:check` and
   documentation tests; append-only slice records.

5. **Central panel registry and no boundary.** A 250-line registry required every panel
   change to edit the same file, and panels could import each other.
   *Resolution:* ADR 0140; one `definition.ts` per panel; `import.meta.glob` registry;
   module augmentation for derived types; a scan test that rejects cross-panel, registry,
   Dockview, and Tauri imports; layout-schema parity test.

6. **God files.** `content/service.py` (5,885 lines), `BrowsePanel.tsx` (6,378),
   `NoteEditor.tsx` (4,447), `Workbench.tsx` (2,032) concentrated conflicts.
   *Resolution:* three move-only pilots with pure tests; no behavior change; no further
   splits in this program.

7. **Stale hosted-auth spec.** `e2e-auth/auth.spec.ts` still used the removed "Library"
   activity and an ambiguous "Hosted library" text (header and status bar).
   *Resolution:* open the Note Editor shortcut; scope the badge to the banner. This was
   found only by running the release gate.

8. **Serial E2E flakes.** The one-worker full run passed 277/281 in 33m24s; four failures
   passed in isolation and at four workers (details in §7).

9. **CI had never been proven.** The first real runs failed at `uv lock --check`: CI pinned
   `FSRS_FULL_REF` to `790cb53` (fsrs-full 0.2.0) while the committed `uv.lock` records
   0.3.0 from `6c2670a`. The next run exposed a Linux-only FSZC fixture (`..\evil`).
   *Resolution:* update the repository variable to the pushed 0.3.0 commit; use portable
   `../evil` in the test.

10. **Lost worker-API evidence.** An `ECONNREFUSED` left no server output because the fixture
    kept the process logs in memory.
    *Resolution:* each worker API writes stdout, stderr, and exit status to
    `test-results/worker-api-<worker>-<port>.log`.

11. **Desktop build lock.** A running dev instance held `target/debug`, so `cargo check`
    failed with a sharing violation.
    *Resolution:* isolated `CARGO_TARGET_DIR` for that run; after the instance closed, the
    normal `pnpm desktop:check` also passed (4.83s).

12. **Schema constant drift.** `scripts/smoke_desktop_backend.py` hardcoded schema 41 while
    the app was at 42.
    *Resolution:* read `EXPECTED_SCHEMA_VERSION` from `schema.py`.

13. **Packaged restore drill was undocumented.** The WebView2 debugging mechanism, the
    corruption timing, and the data-safety step were not written down.
    *Resolution:* a step-by-step section in `docs/testing.md`; drill executed and recorded.

## 4. Diagnostic evaluation

Failures were classified before being fixed:

- **Process defects** (1–3): fixed by policy and tooling, not by changing runtime code.
- **Test-isolation defects** (2, 7, 8): fixed at the harness or spec level; the app behavior
  was not changed.
- **Generated-artifact defects** (4): fixed by generating and checking, so the failure mode
  becomes a test failure rather than drift.
- **Platform assumptions** (9, 11): found only outside Windows; fixed by making fixtures
  portable and by removing the file-lock dependency.
- **Release-environment gaps** (12, 13): fixed by reading the source of truth and documenting
  the manual procedure.

Diagnostic methods that worked:

- Reproduce a failing spec alone, then with preloaded data (60 extra cards) and repeated runs
  (13 attempts) to separate a product defect from a flake.
- Compare Windows and Linux behavior directly; the FSZC failure was explained by
  `zipfile` using `os.sep` when normalizing entry names.
- Reproduce the lockfile failure with the exact pinned sibling commits, then bisect the
  variable: pinned 0.2.0 fails, 0.3.0 passes.
- Read process creation times and ports to prove a worker/API restart instead of guessing.
- Watch the sidecar log, process table, and WAL files during the packaged drill.

## 5. Detailed plan (executed and reusable)

1. **Phase 0 — baseline.** Record commit, test counts, wall time, migration head, and known
   failures before changing anything.
2. **Phase 1 — policy.** ADR, governance amendments, ownership register, integrator, scoped
   verification, resume instructions.
3. **Phase 2 — guards.** Migration-head test, panel-import boundary test, ownership parser.
4. **Phase 3 — E2E isolation.** Spike with 1 vs 2 workers; then per-worker API/library,
   DEV-only base override, fresh request contexts, spec split, order removal, smoke tag,
   worker logging.
5. **Phase 4 — documentation.** Front matter migration; deterministic generator; generated
   indexes and delivered log; documentation tests; no hardcoded counts.
6. **Phase 5 — panel registration.** `panelTypes.ts` augmentation maps; one `definition.ts`
   per panel; glob registry; derived types; completeness and parity tests.
7. **Phase 6 — god-file pilots.** Move-only extractions with pure tests; targeted suites and
   affected E2E; no public renames.
8. **Phase 7 — integration and release.** Backend, frontend, migration round-trip, contract,
   four-worker E2E, smoke, hosted auth, Rust, cargo check, frozen backend, desktop smoke.
9. **Release environment.** Real CI on a branch/PR, dispatched E2E, installer build, clean
   install, launch/shutdown checks, WebView2 restore drill with data backup/restore,
   uninstall/reinstall, docs.

Each phase ended with evidence and a pause for owner confirmation.

## 6. Results obtained

| Gate | Result |
|---|---|
| `pnpm ci:backend` | 988 passed, 7 skipped; ruff and mypy clean |
| `pnpm ci:frontend` | 47 client + 859 workbench tests; typecheck; build |
| Migration round-trip | `downgrade base` then `upgrade head` on a disposable library |
| Contract check | export → generate → typecheck → client tests; empty diff |
| E2E, four workers (local) | 281/281, 10m18s, no retries |
| E2E, Ubuntu CI | 280 passed + 1 flaky retried, 10.8m; auth 1/1 |
| Smoke subset | 4/4, 52s |
| Rust | 21/21 |
| `desktop:check` | Pass in the normal target directory (4.83s) |
| Frozen backend smoke | Schema 42 |
| Installer | 44.59 MiB, SHA-256 `f052566a47615e8347f58c6b20b7613bb6ed3159b8801c0e157b4b388d282d60` |
| Packaged drill | Snapshot restore and corrupted-restore rollback passed |
| App data | 11,062 files, 4,674,527,922 bytes, backed up and restored byte-identically |
| CI `ci.yml` (final) | SQLite 8m15s, PostgreSQL 1m13s, Frontend 1m10s — all pass |

## 7. Benchmarks

### E2E wall-clock

| Configuration | Result | Wall time |
|---|---|---|
| Baseline, shared harness, 1 worker | 280/281 | 15m37s |
| Phase 3b, isolated, 1 worker | 281/281 | 24m40s |
| Phase 3b, isolated, 4 workers | 281/281 | 8m41s |
| Phase 6/7, isolated, 4 workers | 281/281 | 8m44s–10m18s |
| Phase 7 serial diagnostic, 1 worker | 277/281 | 33m24s |
| Ubuntu CI, 4 workers | 280 + 1 flaky retried | 10.8m |

The four-worker speedup is about 2.8–3.2×. Phase 3a spike: two tests took 22.0s at one worker
and 18.7–19.0s at two workers, with per-worker API startup dominating that small sample.

### Other measurements

| Item | Value |
|---|---|
| Backend local suite | 18m23s (988 passed) |
| Workbench tests | 859 across 111 files |
| Client tests | 47 |
| Architecture tests | 24 |
| Documents under `docs/` | 180 (including this report) |
| ADRs | 141 |
| Slice records | 7 |
| E2E files / tests | 54 / 281 |
| Panel definitions | 21 |
| Backend installer payload | 1,159 files |

### Serial-run failures (diagnostic)

- `browse-menu.spec.ts:257` — `Last Card` left row 3 unfocused once; the failure snapshot
  showed unrelated rows, so the panel's search state had been lost. Not reproduced in 13
  isolated repetitions, including 60 preloaded cards.
- `editor-tag-suggestions.spec.ts:25` — transient `ECONNREFUSED`; the worker restarted with
  a fresh API and library.
- Two `media.spec.ts` tests — a 60s page-setup timeout and a 120s test timeout late in the
  long serial run.

None failed at four workers or in CI. They are recorded as environment/ordering flakes.
The Ubuntu CI run had one different flake: `browse-interaction.spec.ts:722`, a hover preview
not visible within 1.5s, which passed on the CI retry.

## 8. Problematic situations and open risks

- **One unreproduced UI state anomaly.** The Browse search-state loss is the only serial
  failure that could indicate a real race. It has no reproduction; treat a recurrence as a
  signal to audit panel remounts and search-intent events.
- **Flaky budget.** The suite tolerates one retry in CI. A rising flake rate would erode the
  signal; track it per spec.
- **E2E is nightly/manual, not per-PR.** `ci.yml` covers backend, PostgreSQL, and frontend on
  PRs; `e2e.yml` runs on dispatch and a 03:00 UTC schedule. A PR can merge without E2E.
- **Pinned siblings versus path dependencies.** The lockfile records the editable sibling
  versions, so CI pins must match them. This was the root cause of the first CI failure and
  remains a maintenance point whenever a sibling version changes.
- **Unsigned installer.** SmartScreen and AV warnings are expected; signing is a release
  decision.
- **One app identifier.** The dev app and the installed app share the identifier and the
  single-instance guard, so only one can run at a time.
- **Real-profile risk.** The drill runs on the active profile; the backup/restore step is
  mandatory, not optional.
- **Runner size.** GitHub's Ubuntu runner is small; 4 workers plus Chromium plus the API is
  close to the CPU limit. Timeouts and retries absorb this, but it is why CI E2E is slower
  than a workstation.
- **No GPU usage.** The application and its tests are CPU-bound; a GPU does not accelerate
  Playwright, SQLite, or the scheduler.

## 9. Adjusting for different hardware

- **Faster CPU / more cores.** Scale Playwright workers with physical cores, not threads:
  start at `min(4, cores / 2)` locally and one worker per 1.5–2 effective cores on CI. Each
  worker adds a browser, an API process, and a temporary library; startup dominates small
  runs, so measure from 2 to 4 to 6 and stop when wall time flattens. Faster CPUs also reduce
  the serial-run timeouts and the page-setup flakes.
- **Memory.** Budget roughly 300–500 MB per Playwright worker (Chromium + API + library) and
  keep 25% headroom. More workers without memory cause swaps and the timeout pattern seen in
  the serial media tests.
- **Disk.** SSD/NVMe helps worker startup (Alembic, uvicorn, Chromium profile) and the
  PyInstaller build far more than CPU does beyond four workers. The backend payload is about
  120 MB installed; the app-data directory can reach multiple GB with media and WebView2
  cache.
- **GPU.** No effect on E2E, backend tests, migrations, or the desktop shell. Semantic
  retrieval measures CPU vs GPU once per hardware fingerprint: queries use the faster
  provider (normally CPU), batched indexing uses the faster provider (normally GPU)
  (ADR 0145), so model-specific benchmarks can use it. Keep the E2E workers on CPU cores
  and do not raise worker counts just because a GPU exists; E2E uses the deterministic
  hashing embedder and the ONNX quality tests pin CPU.
- **Slower machines / CI.** Keep retries at 1 in CI, treat the serial run as diagnostic, use
  the smoke subset for fast feedback, and avoid raising global timeouts; give heavy specs
  their own timeout.
- **Network.** GitHub-hosted runners pay for sibling checkouts and dependency installs. Local
  cache and pinned refs matter more than CPU for the first minute of each job.

## 10. Can this be standardized for any project?

Yes, for a project with (a) a service or app with an HTTP/database backend, (b) an automated
UI suite, and (c) more than one person or agent working at once. The desktop drill is
specific to a packaged desktop shell; the rest generalizes.

### The playbook

1. **Define the delivery unit and ownership.** One slice per workstream; declared path
   prefixes; a shared-file list with one integrator; a scoped-verification matrix. Add a
   machine-readable register and a test that rejects overlapping active paths.
2. **Make verification scoped.** Owned unit tests, touched integration tests, and the
   workstream's E2E spec are the per-session gate. Full suites run at integration, nightly,
   and release.
3. **Isolate integration tests.** One backend process, database, and port per worker; a
   fresh request context per test; seed data through the API; a test-only base-URL override;
   process-tree teardown; persist worker logs.
4. **Remove order dependence.** Split giant specs by topic; rename `zz-` files; each test
   creates its own decks, note types, notes, and settings; reset shared account settings in
   a fixture.
5. **Generate what everyone edits.** Indexes, logs, and catalogs are generated from
   append-only records with front matter; `--check` fails on drift; tests enforce coverage,
   links, and budgets.
6. **Replace central registries.** Self-registering modules plus derived types and a boundary
   test; keep a central list only where a stable order is part of the product.
7. **Refactor in move-only slices.** Extract pure helpers with tests; no behavior change; run
   the owning suite before and after; use `git diff --color-moved` for review.
8. **Prove CI on a real branch.** Pin sibling dependencies to commits that match the
   lockfile; run the PR gate on the real runner; dispatch expensive workflows manually once;
   fix platform assumptions instead of adding retries.
9. **Drill the packaged product.** Build, install, launch twice, kill the tree, restore a
   backup, corrupt a backup, uninstall. Back up real user data first and restore it after.
10. **Measure and publish.** Record wall time, flake rate, and CI job times in the repo so the
    next session does not re-litigate the same choices.

### Adaptation notes

- **Monorepos:** ownership paths map to packages; the integrator owns lockfiles, root config,
  generated indexes, and shared UI/API entry points.
- **Non-Playwright UI tests:** the same isolation applies to Cypress, Selenium, or WebdriverIO
  (per-worker backend and database; no shared fixtures).
- **Other CI providers:** the jobs are ordinary commands; the gated database job and the
  nightly UI job are the pattern, not GitHub-specific YAML.
- **No packaged desktop app:** skip the NSIS/WebView2 section; keep the frozen-artifact smoke
  test if there is a bundled binary.
- **Small teams:** collapse the integrator into a rotating role, but keep the shared-file list
  and the one-writer rule.

### Anti-patterns this program removed

- one shared E2E database and one worker for everything;
- specs that depend on file order or on another spec's data;
- every session running the whole baseline;
- hand-maintained ADR ranges and documentation indexes;
- a central panel registry plus unrestricted cross-panel imports;
- giant service/panel/editor files with no pure seams;
- CI pins that drift from the committed lockfile;
- manual release drills with no written steps.

## 11. Conclusions

- Parallel delivery is now a supported mode, not an aspiration: ownership, isolation,
  generated records, self-registration, and scoped verification are in place and tested.
- The measured result is about a 3× reduction in E2E wall time (24m40s → 8m41s at the time of
  the switch; 10–11 minutes on a small CI runner), with no loss of coverage: 281 tests remain
  and CI runs them.
- The remaining failures are flakes, not regressions. One Browse state anomaly is unreproduced
  and should be watched; the others are resource or transient infrastructure effects.
- Real CI found two defects that local Windows checks could not: a sibling pin versus
  lockfile mismatch and a platform-dependent test fixture. This validates the decision to
  treat "CI unproven" as a real gap.
- The approach is standardizable as a ten-step playbook. Its cost is concentrated in the
  one-time harness, documentation, and registry work; its benefit compounds with every
  concurrent workstream and every release.

## 12. Appendix

- ADRs: 0138 workstream delivery, 0139 E2E worker isolation, 0140 panel self-registration,
  0141 generated documentation.
- Owner-facing records: `docs/tasks/ownership.md`, `docs/tasks/slice-roadmap.md`,
  `docs/tasks/slices/2026-11-13-*.md`.
- CI runs:
  [43508650820](https://github.com/gersapa/fsrs_cards/actions/runs/43508650820) (first
  green after the ref fix),
  [43510053299](https://github.com/gersapa/fsrs_cards/actions/runs/43510053299),
  [43511754754](https://github.com/gersapa/fsrs_cards/actions/runs/43511754754),
  [43513160158](https://github.com/gersapa/fsrs_cards/actions/runs/43513160158) (final).
- E2E run: [43509663097](https://github.com/gersapa/fsrs_cards/actions/runs/43509663097).
- PR: [gersapa/fsrs_cards#2](https://github.com/gersapa/fsrs_cards/pull/2).
- Glossary:
  - **Workstream** — one session working one slice with declared owned paths.
  - **Integrator** — the only writer of shared files.
  - **Scoped verification** — owned tests, touched integration tests, and the workstream's
    E2E spec, instead of the whole baseline.
  - **Serial / one-worker** — all E2E tests in one worker with one API and library.
  - **Flake** — a test that fails once and passes on an identical rerun; recorded, not
    silently retried.
