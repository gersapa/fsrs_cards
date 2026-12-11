---
title: "Software Development Lifecycle Governance"
summary: "Process authority: roles, slices, quality gates, evidence, change control, releases, and risk."
status: "Active"
date: "2026-11-01"
---

# Software Development Lifecycle Governance

- **Status:** Active process authority for this repository; adopted 2026-11-01. Changes to
  this document require the project owner’s approval.
- **Applies to:** every human contributor, AI coding agent, architectural decision, slice,
  test, release, and subsequent modification of this repository.
- **Method:** structured SDLC governance combined with iterative, risk-based delivery,
  vertical slices, continuous integration, automated verification, and controlled releases.
- **Provenance:** adapted from a generic SDLC governance brief supplied by the project owner.
  Where that brief describes another product (incremental reading, AI assistance, iPad,
  multi-pane documents), this document and `docs/product/PROJECT_BRIEF.md` take precedence.

## 0. Purpose and document model

This document governs **how work is managed**. It does not restate **what the product is**
or **how it is technically built**. Those remain in separate authoritative documents, and
this repository uses a three-layer model:

1. **Governance (this document)** — process, roles, gates, evidence, change control.
2. **Product** — `docs/product/PROJECT_BRIEF.md`: scope, requirements, exclusions,
   success criteria.
3. **Technical** — `docs/architecture/` for the current design and `docs/decisions/` for
   settled decisions (ADRs).

The dated `docs/PROJECT-INITIALIZATION-REPORT.md` is the baseline audit. It is
point-in-time and non-normative: it records what was found, not a permanent requirement.

Authority is layered, not duplicated:

| Layer | Authority | How it changes |
|---|---|---|
| Product scope | `docs/product/PROJECT_BRIEF.md` | Explicit brief revision; architectural effects need an ADR |
| Technical decisions | `docs/decisions/` (index: `docs/decisions/README.md`) | New ADR; accepted ADRs are not re-litigated |
| Current technical description | `docs/architecture/` | Update whenever a contract or invariant changes |
| Current work | `docs/tasks/slice-roadmap.md` | Update at the end of every slice |
| Process | this document | Owner approval |
| Commands and boundaries | `CLAUDE.md` | Update when commands or invariants change |
| Documentation navigation | `docs/README.md`, `docs/decisions/README.md` | Add, move, or delete a document or ADR; keep the index complete |
| Baseline audit | `docs/PROJECT-INITIALIZATION-REPORT.md` | Supersede with a later dated audit |

If two documents conflict, **stop and record the conflict** in the initialization report or
the risk register. Resolve it through a brief revision or a new ADR. Never silently choose
one side.

## 1. Mission and engineering objectives

The end goal is not an application that merely runs. It is a reproducible, testable,
maintainable, deployable product whose functionality can be extended without repeatedly
rebuilding its foundation. Optimize for sustainable quality, not maximum code generation.

All decisions support these objectives:

1. **Correctness** — behavior matches explicit, testable specifications.
2. **Maintainability** — components are understandable, documented, and independently
   modifiable.
3. **Modularity** — coupling is minimized through defined boundaries and typed interfaces.
4. **Extensibility** — new capabilities do not require a foundation rewrite.
5. **Portability** — domain logic stays independent of presentation and platform code.
6. **Data integrity** — no corruption, loss, inconsistent updates, or incompatible
   migrations.
7. **Performance** — responsiveness and efficient resource use as data grows.
8. **Security and privacy** — protect local data, credentials, integrations, and users.
9. **Reproducibility** — development, testing, builds, and deployment are repeatable.
10. **Verifiability** — no feature is complete without evidence that acceptance criteria
    are satisfied.

### 1.1 Project scope guardrails

- This is a **card-only** spaced-repetition product. Incremental reading, articles,
  extracts, reading schedules, knowledge graphs, gap finders, autonomous study agents, and
  AI features that modify the library are permanently out of scope unless the product
  brief is explicitly revised and an ADR is accepted. The single in-scope AI feature is
  the optional built-in study assistant (REQ-ASSIST-001, ADR 0037): a browser-local chat
  that uses a user-supplied provider key, keeps conversations in the browser profile, and
  cannot modify the library. Its opt-in, per-provider, read-only library tools
  (REQ-ASSIST-002, ADR 0042) are the only permitted AI access to library content.
- The desktop is **Windows-first, local-first**. A hosted webapp is the planned second
  environment. Mobile applications are out of scope.
- Hosted multi-user PostgreSQL is **not** server sync. Cloud synchronization is out of
  scope until a separate decision.
- `fsrs-full` (import package `fsrs_core`) is the authoritative FSRS-6 scheduler and
  parameter optimizer. It may not be modified from this repository or reimplemented here.
  `fsrs-exam-optimizer` ships Revision Planner 0.2.1 (package `revision_planner`). The app
  imports it only through the read-only `infrastructure/exam_optimizer/` adapter; the Exam
  activity's Simulator forecasts and searches must never write cards, `due`, review logs,
  presets, or sessions (ADR 0225). The Revision Scheduler remains a placeholder.
- `learning-app` is an unrelated sibling. Never import or copy it; only proven patterns may
  be reused.

## 2. Discovery and audit

Before starting a milestone or a substantial change:

- Inspect the repository, current documentation, existing implementation, configuration,
  dependencies, and tests.
- Identify what is complete, partial, experimental, broken, or unimplemented.
- Identify reusable components and already-settled decisions.
- Record technical debt, constraints, assumptions, and risks.
- Establish the baseline build and test results.
- Distinguish **verified facts** from **assumptions** and **proposals**.

Preserve working functionality unless a documented change is approved. The current baseline
is `docs/PROJECT-INITIALIZATION-REPORT.md` (2026-11-01). Re-audit at each milestone or when
the repository state changes materially, and supersede the baseline with a new dated report.

## 3. Requirements engineering

### 3.1 Requirement shape

Every significant requirement states:

- **What** — expected behavior.
- **Why** — user benefit or technical necessity.
- **Who** — affected user or subsystem.
- **When** — triggering conditions and states.
- **Where** — interface, module, or system boundary.
- **How** — expected interactions and observable results, without over-specifying
  implementation.
- **Exceptions** — error conditions, boundaries, and alternative flows.
- **Acceptance** — objective criteria proving success.

### 3.2 Identifiers and traceability

Use stable identifiers:

```text
REQ-<AREA>-NNN     functional requirement (e.g. REQ-SESS-014)
NFR-<AREA>-NNN     nonfunctional requirement (e.g. NFR-PERF-002)
G-NNN              confirmed gap or missing requirement
R-NNN              risk
ADR-NNNN           architecture decision
SLICE-NN           delivery slice
```

The existing `PROJECT_BRIEF.md` has no IDs. New work must add IDs and acceptance criteria.
Backfilling the whole brief is tracked debt, not a blocker for current work. Maintain a
traceability table from requirement → ADR/slice → test as part of the roadmap or a future
quality document.

### 3.3 Prioritization

Classify capabilities as **MVP**, **Core**, **Advanced**, or **Future**. Changes to
priority require updating the roadmap and the affected requirements. Use dependency-aware
ordering and risk-based prioritization.

### 3.4 Scope control

- AI agents may propose requirements but must not silently redefine product scope.
- A new capability that changes user-visible behavior needs a brief revision and, when it
  affects architecture or data, an ADR.
- Do not expand scope while implementing an unrelated slice.

## 4. UX/UI design

The shared React workbench is the only UI implementation (browser and Tauri).

- Information architecture: activity bar, contextual sidebar, single-pane Dockview
  workspace with explicit splits and detached panes, status bar, and `Ctrl/Cmd+K` command
  palette.
- Panels declare themselves in their own `src/panels/<dir>/definition.ts`; the
  `PANEL_REGISTRY` is derived from those definitions (ADR 0140). Opening a panel whose type
  is already active focuses the existing instance rather than duplicating it.
- Panels receive `{instance}` and use `useServices()`/`usePlatform()`. They never import
  another panel, the registry, Dockview, or Tauri APIs.
- Cross-panel communication uses the typed event bus with IDs, not whole objects.
- Layouts are strict, versioned Zod schemas with pure migrations; malformed or future
  layouts fall back to the default. Layouts contain no note or card content.
- `apps/workbench/src/styles/tokens.css` is authoritative. Production UI uses `var(--token)`
  only; no raw colors.
- Desktop-only APIs stay behind `src/platform/` adapters.
- Every screen defines empty, loading, error, disabled, success, and recovery states where
  applicable.
- Keyboard navigation, focus management, labels, and scaling are part of acceptance, not an
  afterthought.

Known gaps: no standalone design-system, user-flow, or per-screen specification document,
and no automated accessibility audit. These are recorded in the initialization report and
scheduled when a UI milestone needs them. Do not create empty design folders preemptively.

## 5. Architecture and technical design

### 5.1 Architecture of record

```text
React workbench (browser or Tauri)
        │ HTTP JSON /v1
        ▼
FastAPI modular monolith ──► fsrs-full      (scheduling + optimization)
        ▼
SQLite library file (desktop)  /  PostgreSQL (hosted)
```

Dependency direction is one-way: `fsrs_cards → fsrs-full`.

### 5.2 Rules

- Keep domain and application logic independent of desktop/Tauri and presentation code.
- Modules communicate through typed interfaces and application services, never by reading
  another module’s tables.
- The composition root assembles engines, adapters, and services once.
- API errors use the single envelope `{"error": {"code", "message", "details"}}`; never leak
  SQL/ORM exceptions.
- The OpenAPI snapshot is the API contract. Change order: edit API → `pnpm openapi:export` →
  `pnpm client:generate` → `pnpm client:typecheck` → `pnpm client:test`.
- The database schema is a public interoperability contract. Use portable SQLAlchemy types,
  UTC instants, stored study days, and reversible migrations.
- Do not introduce microservices, distributed services, background workers, or
  premature abstractions without a demonstrated need and an ADR.
- Do not replace a functioning module merely because another approach is easier to
  generate.
- Record significant decisions as ADRs. Accepted ADRs are historical; a correction is a new
  ADR, not an edit.

### 5.3 Sibling dependency policy

- `fsrs-full` and `fsrs-exam-optimizer` are read-only editable path dependencies.
- CI must check out **pinned commits**, not floating branches, so a sibling change cannot
  silently alter behavior. Record the audited SHAs in the initialization report and update
  them deliberately.
- Before upgrading a sibling: read its documentation and changelog/commit history, run its
  tests, run this repository’s store-contract and future tests, run the full suite, update
  the lockfile, and record the new SHAs.
- Do not vendor, fork, or patch a sibling from this repository unless an ADR explicitly
  approves it.

## 6. Planning, roadmap, and task decomposition

Organize work hierarchically:

```text
Product → Milestone → Epic → Slice → Task → Subtask
```

Use **vertical slices** that deliver usable behavior through UI, logic, persistence, and
tests. A slice is the unit of delivery; a workstream is one session working one slice with
declared owned paths. Multiple workstreams may run concurrently under §15 and
[ADR 0138](decisions/0138-workstream-parallel-delivery.md). Prefer one bounded slice per
workstream at a time.

Every slice records:

- Identifier and objective.
- Related requirement IDs and ADRs.
- Rationale and expected outcome.
- Dependencies and prerequisites.
- Affected modules and interfaces.
- Implementation boundaries (what is explicitly not included).
- Acceptance criteria.
- Required tests and verification commands.
- Documentation/migration requirements.
- Completion status and evidence.

The living roadmap is `docs/tasks/slice-roadmap.md`. Do not invent delivery dates without a
credible estimate and sufficient information. Keep the roadmap’s baseline, slice table, and
handoff order current.

## 7. Implementation and AI-agent operating rules

For every task:

1. Read the relevant specifications and inspect existing implementations.
2. Confirm dependencies, interfaces, and affected areas.
3. Identify assumptions and unresolved decisions.
4. Define or update verification criteria.
5. Implement the smallest coherent change satisfying the task.
6. Add or update automated tests.
7. Run the relevant checks.
8. Review for regressions, security, performance, and maintainability.
9. Update documentation and task status.
10. Provide a factual completion report.

Mandatory rules:

- Never assume an uninspected component is missing. Search first.
- Never silently change an established architectural contract.
- Never replace a functioning module because an alternative is easier to generate.
- Avoid unrelated refactoring during feature implementation.
- Reuse existing patterns where suitable.
- Keep changes traceable through version control.
- Do not claim tests passed unless they were actually executed.
- Never fabricate test output, implementation status, or performance results.
- Explicitly disclose incomplete work, skipped tests, limitations, and unresolved issues.
- Ask for a decision when alternatives materially change product behavior, architecture,
  compatibility, security, or cost. For minor reversible choices, follow project
  conventions and record the assumption.
- One bounded slice at a time per workstream. Concurrent workstreams declare their slice,
  owned paths, shared-file needs, and named integrator in
  [ownership.md](tasks/ownership.md) (ADR 0138); overlapping owned write paths are invalid.
  At the end of a slice, report evidence and pause for owner review. The established
  practice is a short pause (about two minutes) and then continue unless the owner objects;
  do not block indefinitely on minor uncertainty.

## 8. Testing and quality assurance

Testing operates throughout the lifecycle, not at the end. Apply risk-based levels; not
every feature needs every category.

| Category | Purpose | This repository |
|---|---|---|
| Unit | isolated functions and business rules | `apps/api/tests/unit`, Vitest pure-logic tests |
| Integration | modules, storage, services, HTTP | `apps/api/tests/integration` |
| Contract | incompatible changes at boundaries | `run_store_contract`, OpenAPI snapshot |
| End-to-end | complete user workflows | Playwright local and auth suites |
| Regression | breakage caused by new changes | add a test with every confirmed bug |
| Property-based | invariants across generated inputs | limited |
| Edge-case | boundaries, invalid input, unusual states | present in unit/integration |
| Performance | latency, memory, throughput | not yet baselined |
| Stress/longevity | sustained or excessive workloads | not yet automated |
| Security | authorization, injection, secrets, dependencies | partial; no scanning yet |
| Accessibility | keyboard, focus, labels, contrast, scaling | partial; no automation |
| Data integrity | transactions, migrations, backups, restore | strong backend coverage |
| Compatibility | OS, dependency, platform versions | Windows/PostgreSQL manually |
| Recovery | crash, interruption, corrupted state | desktop restore drill |
| Acceptance | requirement meets user expectations | slice acceptance criteria |

Critical areas that must stay deterministic:

- FSRS calculations and state transitions.
- Daily-slot accounting and ahead/filtered exclusion.
- Timezone/study-day/DST behavior.
- Card/note lifecycle and review-log append-only guarantees.
- Migrations and backup/restore.
- Multiple-choice reshuffling.
- Import/export fidelity and schema versions.

Rules:

- Tests accompany code in the same slice.
- Every confirmed bug receives a regression test when practical.
- Use fixtures and deterministic clocks/seeds; never depend on wall-clock flakiness.
- Mock or record AI/HTTP integrations if they are ever added; keep nondeterministic quality
  evaluations separate from deterministic tests.
- A release cannot proceed with unresolved critical defects, unacceptable data-integrity
  risks, or failed mandatory checks.

## 9. CI/CD, environments, and release management

### 9.1 Environments

| Environment | Purpose |
|---|---|
| Development | Local API, Vite workbench, SQLite library. |
| CI | Automated lint, typecheck, tests, builds on every pull request. |
| Staging/beta | Production-like acceptance testing. **Not yet established.** |
| Production | Hosted Docker Compose/PostgreSQL or the packaged desktop installer. |

### 9.2 Committed CI gate

The repository defines a GitHub Actions PR gate (`.github/workflows/ci.yml`):

- **backend** — ruff, mypy, migration round-trip, pytest on SQLite.
- **postgres** — PostgreSQL 16 service and the gated `tests/integration/postgres` suite.
- **frontend** — client/workbench typecheck, Vitest, Vite build, generated-client drift.

A nightly/manual workflow (`.github/workflows/e2e.yml`) runs Playwright local and auth.
Desktop/packaging remains a release/manual check until a Windows release workflow exists.
Every workflow that installs the backend sets up the pinned Rust 1.97.0 toolchain first,
because `fsrs-full` compiles its scheduler/optimizer extension during `uv sync`.

CI uses two sibling repositories. In the `fsrs_cards` GitHub repository set:

| Name | Kind | Value |
|---|---|---|
| `FSRS_FULL_REPOSITORY` | variable | `gersapa/fsrs-full` |
| `FSRS_FULL_REF` | variable | `5e3910e8d16143b6b9ff1358a2f7f4c55102a27b` (2026-11-23) |
| `FSRS_EXAM_OPTIMIZER_REPOSITORY` | variable | `gersapa/fsrs-exam-optimizer` |
| `SIBLING_REPOS_TOKEN` | secret | fine-grained PAT with **Contents: Read** on both siblings |

The pinned SHAs are the audited commits. Update them deliberately and record the new values
in this table. A pinned SHA must remain reachable from a pushed branch, even if it is not on
the default branch.

The current `fsrs-full` pin is `5e3910e8d16143b6b9ff1358a2f7f4c55102a27b` (0.4.1,
the injected `fuzz_draw` landing; CHANGE-04). The read-only Simulation slice was audited at
`a1c10c45d81c8fffd0272a6063997fea25e3800b` (ADR 0109). The GitHub repository variable
`FSRS_FULL_REF` must be set to the current SHA; the value lives in repository settings,
not in a checked-in file. The frozen desktop backend must be rebuilt so its `_native`
extension includes the current native functions.

CI and E2E use `fsrs-exam-optimizer` commit
`6806e467bf1f9b7b3ab21319ec923f9249a76a02` (Revision Planner 0.2.1, including the
follow-up-depth handoff and distribution memoization; ADR 0225). The
distribution is `revision-planner` and the import package is `revision_planner`; the app
requires `revision-planner==0.2.1`. To update the pin, change the default
`fsrs_exam_optimizer_ref` in `.github/actions/checkout-siblings/action.yml` and rerun the
backend and E2E checks.

The app's own floor in `apps/api/pyproject.toml` matches the optimizer:
`fsrs-full>=0.4.1,<0.5`. `apps/api/uv.lock` resolves 0.4.1. Move the lockfile and the
sibling dependency pins together: CI runs `uv sync --frozen`, so a new lock paired with an
old `FSRS_FULL_REF` cannot resolve.

The workflow checks the main repository out into `fsrs_cards/`, `fsrs-full` into
`Kuremo/fsrs-full`, and `fsrs-exam-optimizer` into `fsrs-exam-optimizer/` so the
`../../../Kuremo/...` and `../../../fsrs-exam-optimizer` path dependencies resolve. Every
checkout uses `persist-credentials: false`. The token is read-only and should be rotated;
never log it.

Fork pull requests cannot read repository variables or the sibling token. The pipeline is
for same-repository branches; fork contributions need an owner-run workflow or a GitHub App.
The repositories exist, the repository variables and the `SIBLING_REPOS_TOKEN` secret are
configured, and the workflow is green on `master` for Backend (SQLite), Backend (PostgreSQL),
and Frontend (2026-11-23). The local `pnpm ci:*` commands remain the pre-push gate.

### 9.3 Branch and merge control

- Protect `master` (or the remote default branch) with required status checks.
- Do not merge with failing required checks.
- Keep changes reviewable; do not mix unrelated refactors.
- No direct pushes to a protected release branch once branch protection is enabled.

### 9.4 Release pipeline

1. Validate code and dependency state.
2. Execute automated quality gates.
3. Build reproducible, versioned artifacts.
4. Run security and compatibility checks.
5. Test installation, first launch, upgrade, and migration.
6. Validate backup and recovery.
7. Write release notes and known limitations.
8. Sign and package desktop builds where required.
9. Publish through the approved channel.
10. Verify the released artifact and monitor failures.

### 9.5 Release checklist

- [ ] CI is green on the release commit.
- [ ] The full verification sequence in `docs/tasks/slice-roadmap.md` passes.
- [ ] Migration round-trip passes against a copy of a real library.
- [ ] Backup/restore drill passes on the desktop.
- [ ] Versions are bumped consistently (root/package manifests, Tauri, Python, schema).
- [ ] `CHANGELOG` and release notes are updated.
- [ ] The installer is built, signed where applicable, installed, launched, and uninstalled.
- [ ] The hosted image builds; migrations, health, and auth smoke checks pass.
- [ ] Artifact checksums and known limitations are published.
- [ ] Post-release verification passes.

Use semantic versioning where appropriate. **Status vocabulary is not interchangeable:**
implemented, tested, integrated, release-ready, and released are distinct.

## 10. Security, privacy, and data protection

- Perform threat modeling proportionate to risk; a hosted public release requires a
  dedicated review.
- Never commit production secrets. Keep credentials out of source and logs.
- Apply least privilege to files, services, and operating-system capabilities.
- Validate all untrusted input, including imported CSV/JSON and future AI output.
- Store only hashes for tokens and Argon2id hashes for passwords. Never log plaintext
  tokens or passwords.
- Local mode is for single-user local deployments only; never enable it on a shared host.
- Hosted deployments require HTTPS and a strict CSP. Browser tokens currently live in
  localStorage; treat XSS as a credential-theft risk.
- Hosted rate limiting is in-process and assumes one uvicorn worker. Add a shared limiter
  before scaling.
- Desktop backups contain the entire library and are unencrypted; protect the backups
  folder and document that copies are sensitive.
- Control transmission of content to third parties. The built-in assistant sends chat text
  to the selected provider, and — only after per-provider consent — note and card content
  read through its tools. Adding a provider, a data scope, or any library write requires an
  ADR, explicit consent, and a privacy review.
- No telemetry or diagnostics without user consent.
- Track dependency vulnerabilities; add scanning in M1. Treat sibling repositories as
  dependencies too.
- Separate local-first data from cloud synchronization. Synchronization is not required for
  the first release and is out of scope until decided.

## 11. Documentation and knowledge management

### 11.1 Canonical documents

| Document | Purpose |
|---|---|
| `README.md` | Product overview and quick start. |
| `CLAUDE.md` | Agent/developer entry point: repository identity, routing table, always-on boundaries, commands, testing gate, commit policy (capped at 200 lines). |
| `docs/README.md` | Complete documentation index and task routing. |
| `docs/SDLC-GOVERNANCE.md` | Process authority (this document). |
| `docs/PROJECT-INITIALIZATION-REPORT.md` | Dated baseline audit. |
| `docs/product/PROJECT_BRIEF.md` | Canonical product requirements. |
| `docs/architecture/` | Current technical design. |
| `docs/decisions/` | Accepted ADRs and their index (`README.md`). |
| `docs/testing.md` | Test layers, local gates, and per-area coverage expectations. |
| `docs/help/` | In-app help topics; must match the `HelpTopic` union. |
| `docs/tasks/slice-roadmap.md` | Current work and handoff. |
| `docs/contracts/openapi.v1.json` | API contract snapshot. |
| `deploy/README.md` | Hosted operations runbook. |

### 11.2 Rules

- Specifications are authoritative for intended behavior; code and executable tests are
  evidence of implemented behavior.
- Architectural decisions require rationale and consequences.
- Documentation changes with the code and with contract changes.
- Keep a traceable relationship between requirements, implementation, and tests.
- Record unresolved questions and assumptions explicitly.
- Preserve historical decisions; mark superseded documents rather than rewriting history.
- Keep instructions concise and discoverable; avoid duplicating the same rule in multiple
  places. `CLAUDE.md` points to authority, it does not restate the brief.
- `CLAUDE.md` is budgeted at 200 lines (target 180). Task-specific behavior belongs in the
  owning `docs/architecture/*.md` document plus a routing-table row.
- Every Markdown document under `docs/` must be linked from `docs/README.md`; every ADR must
  be linked from `docs/decisions/README.md`. Use inline relative Markdown links so the
  checker can resolve them.
- Adding or renaming a Help topic requires the `docs/help/<topic>.md` file and the matching
  `HelpTopic` value in `apps/workbench/src/shell/help.ts`, changed together.
- Every new user-facing surface — a panel, action menu, dialog, keyboard shortcut, or
  markup shortcut — ships with an in-context way to reach its help: a `HelpButton`, a
  one-line hint, or both. A help page with no in-app path is not discoverable and does not
  satisfy this rule. Syntax-only features are especially easy to miss; give them a visible
  tip in the place where the user types.
- The mechanical help guard is
  `apps/api/tests/architecture/test_help_coverage.py`: every `HelpTopic` must have an in-app
  entry, every panel must be assigned to an existing topic, and every tracked action menu
  must name a topic and a help-owning file. A new panel or menu without a map entry is a
  failing test, not a reminder.
- **Merge to master:** the documentation gate is `pnpm docs:check` plus
  `uv run pytest tests/architecture/test_documentation.py tests/architecture/test_help_coverage.py -q`.
  A merge is not complete while a changed user-facing surface lacks an in-context help
  entry.
- **Help audit cadence:** per slice, review only the changed surfaces; before every merge,
  run the mechanical gate; at each milestone/release, run the full help-coverage matrix
  over every activity, panel, and action menu; after a UI or action-menu refactor, and
  monthly while the UI is changing, spot-check the high-traffic menus for accuracy and
  stale wording. Record gaps as roadmap slices.
- `apps/api/tests/architecture/test_documentation.py` enforces document-index coverage,
  relative-link resolution, the `CLAUDE.md` line budget, and help-topic parity. An index gap
  or broken link is a failing test, not a warning.
- Documentation freshness: when a slice changes a command, schema, contract, or invariant,
  update the affected document in the same slice. Stale status lines are defects.
- Use the repository’s existing style: H1, `**Status:**`/`**Date:**`, numbered sections,
  tables, and `text` diagrams.

### 11.3 Document lifecycle and archival

Every document belongs to one retention class:

| Class | Examples | Retention |
|---|---|---|
| Current reference | `architecture/`, `product/`, `help/`, `testing.md` | Keep current; trim or split at the 1,000-line budget; move rationale into an ADR. Never archive by age. |
| Decision record | `decisions/` | Permanent; never edit an accepted record; supersede it with a new ADR. |
| Delivery record | `tasks/slices/`, `tasks/delivered-log.md` | Permanent and append-only. |
| Point-in-time work | completed plans, audits, handoffs, program reports, closed workstreams | Move to `archive/` after delivery and record the outcome in an ADR or delivery record. Open or deferred work stays in `tasks/`. |

Archived records are read-only and are read only when tracing an earlier decision. The
generated `archive/README.md` indexes them; `docs/README.md` links only that index. Never
move an ADR or a slice record.

**Rolling current-work sections.** The slice roadmap is a living handoff, not a history. It
keeps current work and the newest delivered slices; older delivered bullets compress to one
or two lines or drop out, because their permanent record is the slice file and the delivered
log. Never archive the roadmap or delete a slice record. When a new slice would cross the
1,000-line budget, trim the oldest current-work bullets in that same slice; the
documentation gate fails otherwise.

Every slice updates the owning documents and archives any point-in-time record it finishes.
Every ten delivered slices, and at each release, run `pnpm docs:audit` and hold a docs garden
pass. The audit reports over-budget living documents and archive candidates; it never moves
or deletes anything.

## 12. Risk, change, and dependency management

### 12.1 Risk register

Maintain a living register (created in M1) using this shape:

| Field | Meaning |
|---|---|
| ID | `R-NNN` |
| Risk | one sentence |
| Impact / likelihood | 1–5 each |
| Score | impact × likelihood |
| Mitigation | concrete action |
| Verification | how the mitigation is proven |
| Owner | role responsible |
| Status | open / mitigated / accepted / closed |
| Review date | next review |

The initialization report seeds R-001–R-022. Review the register at each milestone and
before a release. Accepting a risk requires owner approval and a review date.

### 12.2 Change requests

Evaluate:

1. Why the change is needed.
2. Requirements and components affected.
3. Compatibility and migration implications.
4. Test and documentation changes.
5. Impact on priorities and release readiness.
6. Whether an ADR or explicit approval is required.

Do not expand scope without updating the roadmap and dependencies.

### 12.3 Dependency management

- Update via the package managers (`uv`, `pnpm`); lockfiles are committed.
- Pin CI tool versions (uv, Node, pnpm) and sibling commits.
- Review dependency and sibling changes for behavior, security, and license implications.
- Do not add a dependency for a problem the standard library or an existing package solves.

## 13. Maintenance and long-term evolution

Establish ongoing processes for:

- Bug reporting, classification, prioritization, and resolution.
- Security and dependency updates.
- Performance monitoring and regression detection.
- Compatibility with supported operating systems and PostgreSQL versions.
- Backup and recovery verification.
- Database and schema migrations.
- Technical-debt assessment and architecture reviews.
- Feature deprecation and migration.
- Documentation and test-suite maintenance: keep living references within budget, archive
  completed point-in-time records, and run the scheduled garden pass (§11.3).
- Release support and incident response.

Introduce diagnostics and telemetry only with user consent. Monitor real failures, not only
development test results. Define support policies for older versions, database
compatibility, and recovery from unsuccessful updates. Reassess abstractions periodically
as the product grows.

## 14. Definition of Done and quality gates

A **task** is done when:

- Acceptance criteria are satisfied.
- The implementation is integrated.
- Relevant automated tests pass.
- No known critical regression remains.
- Security and performance implications are addressed.
- Data contracts and migrations are compatible or documented.
- Documentation is updated, including in-context help for every new user-facing surface,
  and the help-coverage guard passes.
- The work is reviewed according to risk.
- Evidence and remaining limitations are recorded.

A **slice** is done when its requirements, tests, docs, and verification evidence are
complete, every new user-facing action or shortcut has an in-context help entry, and the
roadmap is updated. New or moved documents are indexed, the help-coverage guard passes, and
`cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_help_coverage.py`
passes.

A **milestone** is complete when its required features and integration criteria are met.

A **release** is complete when the deployable artifact passes the release gates and is
verified in its target environment.

Exceptions and waivers require owner approval, a stated scope, an expiry date, and a
compensating control. Record them in the risk register.

## 15. AI-agent workflow and continuity

At the start of every substantial session:

1. Read `CLAUDE.md`, then only the routed sections: the current work in the slice roadmap,
   the owned workstream in ownership, and the owning architecture and ADRs. Treat
   `docs/README.md` as a map, not a document. Read the initialization report only when
   auditing the baseline; never read the full ADR set.
2. Inspect repository status and recent changes.
3. Identify the active milestone and slice.
4. Review dependencies and unfinished work.
5. Inspect existing implementation before editing.
6. Establish scope and a verification plan.

At the end of the session, report:

- Work completed.
- Files and modules changed.
- Requirements addressed.
- Commands executed and their outcomes.
- Unverified assumptions and outstanding defects.
- Architectural decisions made or proposed.
- Documentation updated.
- Recommended next task.

Record durable state in repository-managed documents, not only in conversation. For
concurrent agents, use the workstream model in
[ownership.md](tasks/ownership.md) (ADR 0138): every active workstream records its slice,
owned path prefixes, shared files it needs, and the named integrator. A workstream that
needs a shared file requests the integrator rather than editing it. The integrator batches
shared-file edits and integrates at the declared cadence. Scoped verification is the
workstream gate; the full baseline runs in CI, nightly, and release.

Review cadence: evidence per slice, an audit per milestone, and periodic dependency/security
reviews. A release review is mandatory before publishing any artifact.

## 16. Immediate execution directive — phase status

| Phase | Status |
|---|---|
| A — Audit | **Complete.** `docs/PROJECT-INITIALIZATION-REPORT.md` records the 2026-11-01 baseline. |
| B — Structure | **Started.** This document defines the process and document map; the report maps current assets. |
| C — Specify | **Open.** Requirement IDs/NFRs, design docs, and formal release criteria are gap items (G-003–G-005). |
| D — Plan | **Seeded.** Milestones M0–M5 and Slice 13/Slice 15 are recommended; the owner prioritizes. |
| E — Validate | **Partially proven.** The architecture is validated by slices 0–12; CI is the next end-to-end proof. |
| F — Execute | **Ready.** Begin one bounded slice per workstream after owner approval; serialize shared files through their integrator (ADR 0138); preserve working behavior. |

Do not stop all work for minor uncertainty. Proceed on low-risk, reversible assumptions when
appropriate; request a decision for consequential ambiguity.

## Appendix A — Verification commands

The canonical command list is in [CLAUDE.md](../CLAUDE.md#commands) and the
[roadmap](tasks/slice-roadmap.md). Documentation integrity commands stay here because they
are part of the documentation workflow.

Documentation integrity is part of the backend suite:

```powershell
cd apps/api
uv run pytest tests/architecture/test_documentation.py
```

The full release sequence remains in `docs/tasks/slice-roadmap.md`.

## Appendix B — Slice template

```text
Slice NN — <name>
- Objective:
- Requirement IDs / ADRs:
- Dependencies:
- Affected modules/interfaces:
- In scope:
- Out of scope:
- Acceptance criteria:
- Tests (unit/integration/contract/e2e):
- Verification commands:
- Documentation/migration updates:
- Workstream:
- Owned paths:
- Shared files / integrator:
- Scoped verification:
- Full-baseline deferral:
- Evidence:
- Status:
```

## Appendix C — Requirement ID scheme

```text
REQ-<AREA>-NNN    AREA: CONTENT, SESS, REV, PLAN, IMP, IDENT, MAINT, DESKTOP, HOST, ASSIST
NFR-<AREA>-NNN    AREA: PERF, SEC, A11Y, REL, DATA
G-NNN             confirmed gap
R-NNN             risk
```

New requirements add IDs and acceptance criteria at creation. Backfill of the existing brief
is tracked as debt and does not block current work.

## Appendix D — Risk register format

See §12.1. The seed is R-001–R-022 in the initialization report. The living register must
record owner, status, and review date for every item.

## Appendix E — Adaptation notes for the source brief

- The source brief describes incremental reading, AI assistance, and iPad support.
  Incremental reading and iPad support are **out of scope** here. The only in-scope AI
  capability is the built-in study assistant (REQ-ASSIST-001, ADR 0037), a browser-local
  chat that cannot modify the library and may read it only through its opt-in,
  per-provider read tools (REQ-ASSIST-002, ADR 0042); all other AI assistance is out of
  scope.
  The card-only scope in `PROJECT_BRIEF.md` governs.
- The source brief’s document tree is a template, not a mandate. This repository maps it onto
  its existing `docs/product`, `docs/architecture`, `docs/decisions`, and `docs/tasks`
  structure and creates missing documents when a milestone needs them.
- The source brief’s “initial execution” phases are satisfied by this governance layer and
  the initialization report; Phase F begins after owner approval.
- The source brief’s generic “AI provider abstraction” and “document processing” sections do
  not apply today. Adding either requires a product-brief revision, an ADR, and a privacy
  review.
