---
title: "Project Initialization Report"
summary: "FSRS Cards is a feature-complete v1, not a prototype. Slices 0–12 delivered content authoring, FSRS scheduling, every session mode with daily accounting,…"
status: "Active"
date: "2026-11-01"
---

# Project Initialization Report

- **Status:** Baseline audit for 2026-11-01. Point-in-time and non-normative: it records
  what was found, not what must always be true. Superseded by a later audit when the state
  changes.
- **Date:** 2026-11-01
- **Renumbering note (2026-11-03):** this audit's references to a future “Slice 14 —
  Requirement Completion” (G-001/G-002 and the plan-aware session work) now track as
  **Slice 15**. Slice 14 is the note-type integrity and field-based Multiple Choice work.
- **Baseline:** branch `master`, commit `dcfff77fe9f825342b424faa42b0f54a039fc527`, clean
  working tree at audit start, no git remote configured.
- **Method:** static inspection of the repository, the two sibling libraries, and the
  documentation; plus a re-run of the fast verification suite. Playwright, the gated
  PostgreSQL suite, Rust tests, desktop packaging, Docker Compose, and the packaged restore
  drill were **not** re-run for this audit and are reported as the 2026-10-31 baseline.
- **Tool versions at audit:** Python 3.11, uv 0.12.17, Node 26.1.0 locally (CI target
  22.12.0), pnpm 10.34.9, Rust 1.77.2, FastAPI 0.162.0, SQLAlchemy 2.1.6, Alembic 1.20.1,
  Pydantic 2.14.2, React 19.3.1, Vite 8.3.5, Playwright 1.64.1, Tauri 2.
- **Sibling baseline:** `fsrs-core` at
  `e03a8f43bdbebbd683b491686a9e2d6a85af49e9`; `exam_revision` at
  `ed814b053c3bb5361c6e4a612bd2efb72e2f90aa`.

## 1. Executive summary

FSRS Cards is a feature-complete v1, not a prototype. Slices 0–12 delivered content
authoring, FSRS scheduling, every session mode with daily accounting, multiple-choice
presentations, statistics, exam planning with staleness, import/export, hosted
email/password identity, PostgreSQL support, a Windows desktop sidecar and installer, and
automatic/manual desktop backups with in-app restore. The fast suite re-run on 2026-11-01
passed (208 passed, 7 PostgreSQL skips; ruff, strict mypy, migration round-trip, client and
workbench typechecks/tests, and the Vite build all passed).

The engineering baseline is the gap. At audit time the repository had **no CI, no git
remote, no requirement IDs, no risk register, no test-strategy document, no release
criteria, no Definition of Done, no LICENSE, and no CHANGELOG**. This change adopts
`docs/SDLC-GOVERNANCE.md`, which defines requirement IDs, quality gates, Definition of Done,
risk management, and release control, and adds a GitHub Actions PR gate. Adoption and
backfill are M1 work; CI is unproven until the three private repositories, repository
variables, and sibling token exist. Two requirements that the
product brief and accepted ADRs describe as settled are **not implemented** in the session
path: plan-aware daily session shaping (`G-001`) and group/session retention precedence
(`G-002`). The architecture is sound enough to extend; it should not be rebuilt.

Overall status:

- **Implemented and tested:** the local desktop product and the hosted API feature set.
- **Integrated:** browser/Tauri workbench, SQLite/PostgreSQL adapters, identity, backups,
  Docker Compose, OpenAPI client.
- **Release-ready:** only for private/personal desktop use. The installer is unsigned and
  has no auto-update; hosted mode has no static frontend server, no CSP deployment, no email
  recovery, and no backup automation.
- **Released:** nothing. There are no tags or published artifacts.

## 2. Current assessment

| Dimension | Assessment |
|---|---|
| Product capability | Complete for v1, plus desktop packaging, hosted identity, and library safety. |
| Correctness evidence | Broad automated suite; fast suite re-run passed on 2026-11-01. |
| Architecture | Modular monolith with enforced boundaries; portable SQLite/PostgreSQL schema; thin Tauri shell. Sound. |
| Reproducibility | **Weak.** Builds depend on two editable sibling checkouts at `D:/_Projects/Kuremo/...`; no CI, no remote, no commit pins in the lockfile. |
| Release control | **Absent.** No version tags, changelog, signing, release checklist, or branch protection. |
| Requirements control | **Weak.** No requirement IDs or acceptance criteria; brief and ADRs have drifted. |
| Data safety | Strong local backup/restore implemented; hosted backup remains operator-run; backups are unencrypted. |
| Security posture | Reasonable for local use; hosted mode still needs HTTPS/CSP deployment, email recovery, shared rate limiting, and dependency scanning. |

## 3. Existing assets and reusable modules

- **`fsrs_core`** — authoritative FSRS-6 scheduler wrapping py-fsrs. It owns memory state,
  presets, study-day semantics, persistence ports, `ReviewService`, `StatsService`, and the
  reusable `run_store_contract` suite. Version 0.1.0; no tags or CI.
- **`exam_revision`** — deadline planner on top of fsrs-core. It owns `PlanningReader`,
  `PlanRepository`, `Planner.generate_plan`/`replan`, capacity/forecast/feasibility, and
  deterministic simulations. Version 0.1.0; no tags or CI; no `py.typed`.
- **FastAPI modular monolith** — 8 modules (`health`, `identity`, `content`, `sessions`,
  `reviews`, `planning`, `import_export`, `maintenance`) and 9 infrastructure adapter areas,
  with a single composition root and 67 HTTP endpoints.
- **React/Dockview workbench** — 10 panels, activity bar, contextual sidebar, command
  palette, versioned layout, typed event bus, browser/Tauri platform adapters, and a
  browser login/register gate.
- **Generated API client** — committed OpenAPI 3.1 snapshot (49 paths, 89 schemas) and a
  typed `packages/api-client` client with 60+ methods.
- **Tauri 2 desktop shell** — sidecar lifecycle, single-instance guard, per-launch token,
  dynamic loopback transport, PyInstaller one-dir backend, unsigned NSIS installer, and
  Rust-side restore with rollback.
- **Backup/restore** — online integrity-checked SQLite snapshots
  (`daily`/`pre-migration`/`manual`/`pre-restore`), ten-daily retention, maintenance API, and
  a two-step Settings restore.
- **Deployment** — staged Docker build context, Docker Compose with PostgreSQL 16,
  migration entrypoint, health check, environment template, and account/password runbooks.
- **Tests and docs** — pytest/unit/integration/architecture/postgres suites, Vitest,
  Playwright, Rust unit tests, 24 ADRs, five architecture documents, and the slice roadmap.
- **Not reusable from `learning-app`** — it is a separate sibling; never import or copy its
  code. Only proven patterns may be reused.

## 4. Capability inventory

| Domain | Evidence | Status |
|---|---|---|
| Content and authoring | `modules/content`, `infrastructure/content`, `tests/integration/content` | Implemented, tested |
| FSRS store adapter | `infrastructure/fsrs_adapter`, `tests/integration/fsrs_store` | Implemented, contract-tested |
| Sessions and queues | `modules/sessions`, `tests/integration/sessions`, `tests/unit/sessions` | Implemented, tested; `G-001`/`G-002` partial |
| Reviews and presentations | `modules/reviews`, `tests/integration/sessions/test_presentations*` | Implemented, tested |
| Exam planning | `modules/planning`, `infrastructure/planning`, `tests/integration/planning` | Implemented, tested; queue wiring `G-001` |
| Import/export | `modules/import_export`, `infrastructure/import_export`, `tests/integration/transfer` | Implemented, tested |
| Identity | `modules/identity`, `infrastructure/identity`, `tests/integration/identity` | Implemented, tested |
| Maintenance/backups | `modules/maintenance`, `infrastructure/backup`, Rust restore | Implemented, tested |
| Desktop | `apps/desktop`, PyInstaller spec, NSIS bundle | Implemented, manually verified |
| Hosting | `deploy/`, Docker Compose, PostgreSQL suite | Implemented, locally verified |
| Workbench | `apps/workbench/src`, 10 panels, Vitest/Playwright | Implemented, tested |
| Contracts | `docs/contracts/openapi.v1.json`, `packages/api-client`, snapshot test | Implemented, enforced |
| Documentation | brief, architecture, ADRs, roadmap | Present; coverage gaps in §6 |

## 5. Architecture assessment

### 5.1 System shape (retain; no rewrite)

```text
React workbench (browser or Tauri)
        │ HTTP JSON /v1
        ▼
FastAPI modular monolith ──► fsrs_core      (memory scheduling)
        │               └──► exam_revision  (deadline planning)
        ▼
SQLite library file (desktop)  /  PostgreSQL (hosted)
```

Dependency direction is one-way:

```text
fsrs_cards ──► exam_revision ──► fsrs_core
```

`learning-app` is not in this chain and must never be imported.

### 5.2 Module map

| Layer | Components |
|---|---|
| Composition | `app_factory.py`, `composition.py`, `desktop.py`, `main.py` |
| API modules | `health`, `identity`, `content`, `sessions`, `reviews`, `planning`, `import_export`, `maintenance` |
| Adapters | `infrastructure/{database,fsrs_adapter,content,sessions,reviews,planning,import_export,identity,backup}` |
| Shared | error envelope, dependencies, logging |
| Frontend | `app/` (boot/auth/services), `shell/` (registry/events/layout), `panels/` (10), `platform/` (browser/Tauri) |
| Desktop | Rust lifecycle/restore, PyInstaller backend, NSIS bundle |
| Contracts | OpenAPI snapshot, generated TypeScript schema, hand-written client |

### 5.3 Strengths

- Clear module boundaries and a single composition root; modules do not read each other’s
  tables.
- The fsrs-core store contract is a real gate, not documentation.
- Architecture tests enforce no legacy imports and confine `fsrs` to the adapter.
- Portable SQLAlchemy types, UTC normalization, reversible migrations, and a public schema
  version.
- The OpenAPI snapshot and generated client prevent undocumented API drift.
- Panels are isolated; the typed event bus and versioned layout are production-quality.
- The desktop shell is thin and the backup/restore path has a rollback safety net.

### 5.4 Weaknesses

- Sibling dependencies are editable paths; the lockfile records the path, not the sibling
  commit. Builds are reproducible only on this machine.
- No CI or remote; all verification is manual.
- No frontend lint/format/coverage configuration and no component-level UI tests.
- `exam_revision` lacks `py.typed`; mypy is silenced for the whole package.
- Documentation drift and no requirement traceability.
- Two settled requirements are not wired into the session path (`G-001`, `G-002`).
- Hosted release concerns (static serving, CSP, email recovery, monitoring, backup
  automation) are deferred.

## 6. Documentation coverage

| Artefact | Status | Evidence or gap |
|---|---|---|
| Vision | Partial | `PROJECT_BRIEF.md` §1 and README; no standalone vision/metrics. |
| PRD | Partial | Brief is canonical but has no IDs, personas, or per-requirement acceptance criteria. |
| User stories | Missing | No “As a … I want …” stories. |
| Design system | Partial | `tokens.css` is authoritative; `workbench.md` explains tokens; no component/typography/spacing specification. |
| User flows | Partial | Review/session flows are described; no dedicated flow catalogue. |
| Screen specifications | Partial | `workbench.md` panel catalogue and regions; no per-screen states or wireframes. |
| Risk register | Missing | Seeded in §8 of this report; living register is M1. |
| Test strategy | Partial | `CLAUDE.md`, `workbench.md`, and the roadmap; governance §8 adds the process, but there is no standalone strategy document. |
| Release criteria | Partial | v1 success criteria and slice verification; governance §9.5 adds a checklist, but there is no formal sign-off record. |
| Deployment docs | Present | `deploy/README.md`, README, ADRs 0021/0022. |
| Maintenance docs | Partial | Account/config/backup runbooks; no dependency/upgrade calendar. |
| Recovery docs | Partial | Desktop restore and rollback; hosted recovery is `pg_dump` guidance only. |
| Architecture docs | Present | Five documents under `docs/architecture/`. |
| API contract | Present | OpenAPI snapshot and generated client. |
| ADR log | Present | ADRs 0001–0024. |
| Requirement traceability | Missing | No requirement → ADR → slice → test mapping. |
| Definition of Done | Partial | The roadmap’s “tests with code” guidance; governance §14 now defines the gates, but adoption is M1. |
| LICENSE / CHANGELOG / SECURITY / CONTRIBUTING | Missing | No files. |
| CI | Missing at audit | Workflow added in M0; first green run pending. |

Recommended target structure (create documents when a milestone needs them; do not create
empty folders):

```text
docs/
├── SDLC-GOVERNANCE.md
├── PROJECT-INITIALIZATION-REPORT.md
├── product/PROJECT_BRIEF.md
├── architecture/{overview,domain-model,database,scheduling,workbench}.md
├── decisions/0001–0024
├── tasks/slice-roadmap.md
├── contracts/openapi.v1.json
└── future: quality/{test-strategy,release-criteria,risk-register}.md
             operations/{maintenance,recovery,monitoring}.md
             design/{design-system,user-flows,screen-specifications}.md
```

## 7. Missing or conflicting requirements

| ID | Finding | Evidence | Classification |
|---|---|---|---|
| G-001 | Plan-aware daily session shaping is not implemented. | ADR 0020 settles plan-first; no `modules/sessions` code references plans/planned reviews; the “Sessions and the queue” section of `docs/architecture/scheduling.md` says it is still pending; brief §6 says the queue can follow the plan. | Partial requirement; Slice 14 |
| G-002 | Group/session retention precedence is not implemented. | ADR 0013 and brief §3 require card > session > group > subdeck > deck > preset; code resolves card > nearest deck/subdeck > preset only; group overrides are stored but not applied; the “Sessions and the queue” section of `scheduling.md` lists it as pending. | Partial requirement; Slice 14 |
| G-003 | No requirement IDs or acceptance criteria at audit time. | No `REQ-`/`FR-`/`NFR-` identifiers existed in `docs/`; the governance document now defines the scheme, but the brief is not backfilled. | Process gap; M1 |
| G-004 | No nonfunctional requirements. | No performance, availability, accessibility, recovery, or security targets. | Process gap; M1 |
| G-005 | No release gate or Definition of Done at audit time. | The roadmap had verification sequences only; governance now defines the process, but adoption is M1. | Process gap; M1 |
| G-006 | No CI at audit. | No `.github/`, GitLab, Azure, CircleCI, or Jenkins configuration; no remote. | Addressed in M0; first green run pending |
| G-007 | Hosted frontend serving and CSP are deferred. | `deploy/README.md` says the frontend server is not shipped. | Deferred; M4 |
| G-008 | No email verification or email-based password reset. | ADR 0023; `reset_password.py` is operator-only. | Deferred; M4 |
| G-009 | Browser layout is not per-user scoped. | Roadmap “Deferred to later slices”; layout storage key is shared. | Deferred; M4 |
| G-010 | No hosted backup automation or DR plan. | `deploy/README.md` uses operator `pg_dump`/`pg_restore`. | Deferred; M3 |
| G-011 | Installer is unsigned and has no auto-update. | README and ADR 0022. | Deferred; M3 |
| G-012 | Import is additive/non-idempotent; JSON requires an empty library and excludes plans; MC option columns are HTTP-only; soft-delete purge undefined; priority-weighted curve deferred. | Roadmap “Deferred” and ADRs 0011/0017. | Deferred; M5 |

Conflicts and drift observed at audit time:

- Brief §6 calls the final exam-vs-user-priority rule a “later decision”; ADR 0020 already
  settles plan-first. ADR 0019 also calls it pending; the newer ADR wins.
- The brief’s success criteria remain v1-only even though hosted identity, desktop
  packaging, and backups were added in slices 10–12.
- The brief does not state that JSON import requires an empty library or that plans are
  excluded from JSON transfer.
- `docs/tasks/slice-roadmap.md` said slice 12 was uncommitted although `dcfff77` is HEAD.
- `docs/architecture/domain-model.md` said slices 1–7 and `scheduling.md` said 3–7 at audit
  time; both are corrected in this change.
- The “Sessions and the queue” section of `scheduling.md` accurately lists group/session
  retention and plan-aware shaping as pending; this is a finding, not stale text.
- `CONTRACT_VERSION` is documentation-only; no code constant exists in either repository.
- Sibling versions are duplicated in `pyproject.toml` and `__init__.py`; there are no tags.

## 8. Risk register seed

Scores are impact × likelihood (1–5). This is the seed for the living register created in
M1.

| ID | Risk | Impact | Likelihood | Mitigation | Verification |
|---|---|---|---|---|---|
| R-001 | No CI or remote; regressions are caught only locally. | 5 | 4 | Commit the GitHub Actions gate; require it on `master`. | First green PR run; branch protection |
| R-002 | Editable siblings are unpinned; builds are not reproducible off this machine. | 5 | 4 | CI checks out the audited commit SHAs; consider publishing packages later. | CI uses the audited SHAs |
| R-003 | Private sibling repos need a PAT; misconfiguration blocks CI. | 3 | 3 | Fine-grained read-only PAT; repository variables; rotation note. | First CI run |
| R-004 | Unsigned installer triggers SmartScreen/AV. | 3 | 4 | Code signing in M3. | Signed installer on a clean VM |
| R-005 | No auto-update; users stay on old schema/app versions. | 3 | 3 | Define an update strategy in M3. | Update drill |
| R-006 | Backups contain the whole library and are unencrypted. | 4 | 3 | Protect the folder; consider encryption in M3. | Restore drill; permission review |
| R-007 | Hosted tokens live in localStorage; no deployed CSP. | 4 | 3 | HTTPS + strict CSP; consider httpOnly cookies later. | Hosted security review |
| R-008 | Rate limiter is in-process; one worker. | 3 | 3 | Shared limiter before scaling. | Multi-worker test |
| R-009 | SQLite writer contention under load. | 3 | 2 | WAL, `BEGIN IMMEDIATE`, busy timeout; monitor. | Concurrency tests |
| R-010 | `0008_identity` downgrade destroys credentials. | 4 | 2 | Back up before downgrade; document the data loss. | Migration drill |
| R-011 | Soft-deleted content is never purged. | 3 | 3 | Define retention/purge policy. | Purge test |
| R-012 | CSV import is additive and duplicates on re-import. | 3 | 4 | Dedupe/idempotency slice. | Re-import test |
| R-013 | G-001 plan-first is promised but not wired. | 4 | 4 | Slice 14. | Plan-aware queue tests |
| R-014 | G-002 retention precedence is incomplete. | 3 | 4 | Slice 14. | Precedence tests |
| R-015 | Documentation drift and no requirement traceability. | 3 | 4 | Governance, IDs, traceability table. | Doc review |
| R-016 | No LICENSE; distribution rights unclear. | 3 | 3 | Choose a license in M1. | LICENSE file |
| R-017 | No performance, accessibility, or security baselines. | 3 | 3 | Add baselines and scans in M1/M3. | Baseline reports |
| R-018 | No desktop/Rust CI. | 3 | 3 | Release workflow in M3. | Windows runner run |
| R-019 | No hosted backup automation or DR plan. | 4 | 3 | Automate dumps and document RTO/RPO in M3. | Restore drill |
| R-020 | `exam_revision` lacks `py.typed`; mypy override hides type errors. | 2 | 3 | Add `py.typed` upstream; remove override. | mypy without override |
| R-021 | Sibling versions are duplicated and untagged. | 3 | 3 | Versioning/release policy in M1. | Tagged builds |
| R-022 | Fork PRs cannot read repository variables/secrets. | 2 | 2 | Same-repo branches; owner-run workflow for forks. | Documented policy |

## 9. Prioritized milestones

- **M0 — Governance baseline (this change).** Governance document, this report, CLAUDE.md
  authority map, CI workflow added, fast-suite evidence recorded. Exit: docs reviewed and
  the workflow is present.
- **M1 — Engineering baseline.** First green CI run; repository variables/secret; branch
  protection; requirement IDs for new work; release checklist and Definition of Done;
  LICENSE; dependency scanning; CHANGELOG. Exit: CI required on `master`; the release
  checklist is usable.
- **M2 — Requirement completion.** Close G-001 (plan-aware queue) and G-002 (group/session
  retention precedence). Exit: acceptance tests and docs updated; full suite passes.
- **M3 — Release readiness.** Code signing, version tags, GitHub Releases, installer
  signing, update strategy, hosted monitoring/backup automation, DR plan. Exit: release
  checklist passes on real artifacts in the target environment.
- **M4 — Hosted webapp completion.** Static serving, CSP, per-user layout scoping, email
  verification/reset, shared rate limiter. Exit: hosted browser E2E passes.
- **M5 — Product backlog.** Import idempotency, soft-delete purge, priority-weighted curve,
  session-history refinements. Exit: prioritized and accepted backlog.

No dates are assigned; estimates require the milestone’s discovery pass.

## 10. Recommended first vertical slice

**Slice 13 — Engineering Baseline (M1).** Make the CI gate green on GitHub, add
the repository variables/secret and branch protection, introduce requirement IDs for new
work, and adopt the release checklist and Definition of Done. Acceptance: a pull request
runs the backend, PostgreSQL, and frontend jobs; required checks block merges; the
governance/report are linked from `CLAUDE.md`; the first run evidence is recorded.

**Slice 14 — Requirement Completion (M2).** Wire plan-first into `SessionQueueService` and
complete group/session retention precedence through one resolved scalar before
`ReviewService`. Acceptance: plan coverage precedes user priority; spare capacity fills
outside the plan; session/group overrides win in the documented order; tests cover both
paths and the full suite passes.

## 11. Testing and CI strategy

| Suite | Scope | Where |
|---|---|---|
| Backend unit | pure queue/weighted/horizon/shuffle/password/rate-limit/backup logic | PR |
| Backend integration | HTTP and database flows, content, sessions, reviews, planning, transfer, identity, maintenance | PR |
| fsrs store contract | `run_store_contract` over SQLite | PR |
| Migration round-trip | upgrade → downgrade base → upgrade | PR |
| PostgreSQL | store contract, concurrency, schema, bearer auth, identity | PR with service container |
| Architecture | import boundaries | PR |
| OpenAPI snapshot | committed contract is current | PR |
| Workbench Vitest | layout, registry, events, auth, CSV headers, client plumbing | PR |
| API client Vitest | token/backup/auth plumbing | PR |
| Playwright local | shell, import→review, backups | Nightly/manual |
| Playwright auth | hosted register/login/logout | Nightly/manual |
| Rust | sidecar event parsing, backup path/restore helpers | Release/manual |
| Desktop smoke/bundle | frozen backend, installer, restore drill | Release/manual |
| Docker Compose | image, migrations, health, auth smoke | Release/manual |

Known gaps: no coverage threshold, no frontend lint/format, no component-level UI tests,
no property-based backend tests, no performance benchmarks, no accessibility automation, no
security/dependency scanning, and no automated DR exercise.

CI prerequisites (owner action): create and push three private repositories
(`fsrs_cards`, `fsrs-core`, `exam_revision`); set `FSRS_CORE_REPOSITORY`/`FSRS_CORE_REF` and
`EXAM_REVISION_REPOSITORY`/`EXAM_REVISION_REF` (use the audited SHAs); add a fine-grained
`SIBLING_REPOS_TOKEN` with read-only contents access; enable workflows and branch
protection. The workflow is present but cannot be proven until the first push.

> **Update 2026-11-07:** ADR 0097 replaced `fsrs-core` with `fsrs-full`. Use
> `FSRS_FULL_REPOSITORY`/`FSRS_FULL_REF` for the sibling; the current audited pins are in
> `docs/SDLC-GOVERNANCE.md` §9.2. The repositories and workflows now exist; configure the
> variables and token, then prove CI with a first green run.

## 12. Specific next actions

1. Review and accept this report and `docs/SDLC-GOVERNANCE.md`.
2. Create the three private GitHub repositories and push the local histories.
3. Configure the repository variables and `SIBLING_REPOS_TOKEN`; use the audited sibling
   SHAs.
4. Run the first CI workflow, fix any environment-specific failures, and record the
   evidence.
5. Enable branch protection on `master` with the backend, PostgreSQL, and frontend checks.
6. Add `LICENSE`, `CHANGELOG`, and dependency/security scanning (M1).
7. Adopt requirement IDs and acceptance criteria for new work (M1).
8. Start Slice 13 (engineering baseline) and then Slice 14 (G-001/G-002).
9. Run the full verification sequence before any release candidate and record the result.

## Appendix A — Verification evidence (2026-11-01)

Executed from a clean tree at `dcfff77`:

| Command | Result |
|---|---|
| `uv sync` in `apps/api` | 59 packages resolved; environment synchronized |
| `uv run pytest` | **208 passed, 7 skipped**, 1 Starlette deprecation warning, 47.12 s |
| `uv run ruff check .` | All checks passed |
| `uv run mypy src` | Success: no issues in 104 source files |
| `alembic upgrade head → downgrade base → upgrade head` | Passed; schema 0001→0008 round-trip |
| `pnpm client:typecheck` | Passed |
| `pnpm client:test` | 12 tests passed |
| `pnpm workbench:typecheck` | Passed |
| `pnpm workbench:test` | 31 tests passed in 6 files |
| `pnpm workbench:build` | Vite 8.3.5 build passed; 174 modules; chunk-size warning |

Not re-run: Playwright local (12) and auth (1), PostgreSQL (7), Rust (5), desktop
build/smoke/bundle, Docker Compose, and the packaged restore drill. The 2026-10-31 baseline
reported those passing; this audit did not independently reproduce them.

## Appendix B — Key file map

- Backend app: `apps/api/src/fsrs_cards_api/{main,app_factory,composition,desktop}.py`
- Modules: `apps/api/src/fsrs_cards_api/modules/`
- Adapters: `apps/api/src/fsrs_cards_api/infrastructure/`
- Migrations: `apps/api/migrations/versions/0001–0008`
- Tests: `apps/api/tests/`
- Workbench: `apps/workbench/src/`
- Desktop: `apps/desktop/src-tauri/`, `apps/desktop/backend/fsrs_cards_api.spec`
- Client: `packages/api-client/`
- Deployment: `deploy/`
- Scripts: `scripts/`, `apps/api/scripts/`
- Docs: `docs/`
- CI: `.github/workflows/`, `.github/actions/checkout-siblings/`

## Appendix C — Brief’s ten required outputs

| Required output | Where answered |
|---|---|
| 1. Current project assessment | §1–§2 |
| 2. Existing assets and reusable modules | §3 |
| 3. Proposed high-level architecture | §5 |
| 4. Repository/documentation structure | §6 |
| 5. Missing or conflicting requirements | §7 |
| 6. Major risks and open decisions | §8; §7 for open decisions |
| 7. Prioritized development milestones | §9 |
| 8. Recommended first vertical slice | §10 |
| 9. Initial testing and CI strategy | §11 |
| 10. Specific next implementation actions | §12 |
