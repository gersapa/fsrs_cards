# Documentation Index

- **Status:** Complete inventory of `docs/`; kept current by
  `apps/api/tests/architecture/test_documentation.py`.
- **Date:** 2026-11-09

[`CLAUDE.md`](../CLAUDE.md) is the always-on entry point. This page is the complete map of
the repository documentation: read the owning document before changing a subject, and do
not restate it elsewhere. The index is navigation only; each document keeps its own
authority.

## Start here

| If you are… | Read |
|---|---|
| New to the repository | [`README.md`](../README.md), [`CLAUDE.md`](../CLAUDE.md), [Architecture overview](architecture/overview.md) |
| Changing product behavior | [Product brief](product/PROJECT_BRIEF.md), the owning architecture document, and the ADRs |
| Planning or closing a slice | [Slice roadmap](tasks/slice-roadmap.md), [SDLC governance](SDLC-GOVERNANCE.md) |
| Changing an API, schema, or invariant | [Database](architecture/database.md), [Synchronization](architecture/synchronization.md), [Scheduling](architecture/scheduling.md), ADRs |
| Integrating or changing exam planning | [exam_revision integration](architecture/exam-revision-integration.md), [Scheduling](architecture/scheduling.md), ADRs 0006, 0019, 0020, 0056 |
| Simulating workload or retention | [Simulation](architecture/simulation.md), [Scheduling](architecture/scheduling.md) |
| Working on the frontend | [Frontend workbench](architecture/workbench.md), [Help topics](help/) |
| Verifying work | [Testing](testing.md), [Slice roadmap §How to resume](tasks/slice-roadmap.md#how-to-resume-in-a-new-session) |
| Hosting or deploying | [`deploy/README.md`](../deploy/README.md) |

## Product and process

- [Product brief](product/PROJECT_BRIEF.md) — canonical scope, requirements, and exclusions.
- [SDLC governance](SDLC-GOVERNANCE.md) — process authority, quality gates, releases, risk.
- [Project initialization report](PROJECT-INITIALIZATION-REPORT.md) — dated 2026-11-01
  baseline audit; point-in-time and non-normative.
- [Testing](testing.md) — test layers, local gates, per-area expectations, E2E operations.
- [Slice roadmap](tasks/slice-roadmap.md) — current work, evidence, and handoff.
- [AI assistant roadmap](tasks/ai-assistant-roadmap.md) — proposed capability catalog,
  proposal/inbox and retrieval design, security model, and slice plan (2026-11-04).

## Architecture

- [Overview](architecture/overview.md) — system context, modules, runtime, auth, siblings.
- [Domain model](architecture/domain-model.md) — vocabulary, entities, invariants.
- [Scheduling and planning](architecture/scheduling.md) — FSRS and `exam_revision`
  boundaries, queues, sessions, review stream, daily accounting.
- [exam_revision integration](architecture/exam-revision-integration.md) — the
  app-owned integration contract: data mapping, request construction, capacity
  precedence, persistence, plan-aware queue, workbench defaults, verification,
  and the current gaps.
- [Simulation and forecasting](architecture/simulation.md) — fsrs-full forecast,
  retention, and scenario capabilities; the planned read-only Simulation area;
  dependency and pin notes. Assessment only, not implemented.
- [Database and persistence](architecture/database.md) — library file, schema, migrations,
  backups, import/export storage, PostgreSQL portability.
- [Frontend workbench](architecture/workbench.md) — shell, panels, layout, events,
  assistant, design tokens, platform adapters.
- [AI assistant](architecture/assistant.md) — capability broker, proposal/inbox boundary,
  context bridge, local retrieval, external MCP bridge, and the slice traceability.
- [Synchronization](architecture/synchronization.md) — note GUID, content hash, revision,
  and the future master/student model.
- [Image Occlusion](architecture/image-occlusion.md) — design assessment for the missing
  Anki stock note type; not implemented.

## Decisions

- [ADR index](decisions/README.md) — all accepted decisions, 0001–0134.

## Online help

- [Browse](help/browse.md) — search grammar, filters, columns, embedded editor.
- [Note editor](help/note-editor.md) — top bar, preview, fields, Multiple Choice authoring.
- [Note types](help/note-types.md) — picker, Note Types panel, field editing.
- [Card types](help/card-types.md) — templates, styling, generated tokens.
- [Graphics statistics](help/graphics-statistics.md) — scope, tabs, graphs, visibility.
- [Transfer](help/transfer.md) — import/export formats, scopes, identity rules.
- [Media](help/media.md) — image formats, upload/paste/drop, references, and the manager.
- [Backups](help/backups.md) — snapshots, external copies, the reminder, and restore.
- [Profiles](help/profiles.md) — desktop profiles, switching, password lock, deletion.
- [Simulation](help/simulation.md) — read-only workload forecasts, engines, retention
  comparison, and warnings.
- [Assistant](help/assistant.md) — providers, keys, library consent, current-card
  context, and the read-only boundary.

## Contracts and operations

- [OpenAPI snapshot](contracts/openapi.v1.json) — the committed API contract and source of
  the generated TypeScript client. Never hand-edit.
- [`deploy/README.md`](../deploy/README.md) — hosted deployment, environment variables,
  and PostgreSQL operations.

## Maintenance

- Adding, moving, or deleting a Markdown document under `docs/` requires an inline relative
  link on this page. The documentation test fails on an unindexed file.
- Adding an ADR requires a file in `decisions/` and a row in
  [`decisions/README.md`](decisions/README.md).
- Adding or renaming a help topic requires the `docs/help/<topic>.md` file and the matching
  `HelpTopic` value in `apps/workbench/src/shell/help.ts`.
- `CLAUDE.md` is capped at 200 lines (target 180). Task-specific behavior belongs in the
  owning architecture document plus a routing-table row, not in `CLAUDE.md`.
