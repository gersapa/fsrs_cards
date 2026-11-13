---
title: "0138 — Workstream parallel delivery"
summary: "The repository is developed by multiple AI sessions. Governance currently requires “one bounded slice at a time” (§6, §7, §16), while §15 tells concurrent…"
status: "Accepted"
date: "2026-11-13"
---

# 0138 — Workstream parallel delivery

- **Status:** Accepted
- **Date:** 2026-11-13
- **Amends:** SDLC governance §6, §7, §15, §16, Appendix B;
  `docs/tasks/slice-roadmap.md`

## Context

The repository is developed by multiple AI sessions. Governance currently requires “one
bounded slice at a time” (§6, §7, §16), while §15 tells concurrent agents to assign explicit
file/module ownership but provides no mechanism. The roadmap also asks every session to read
the whole documentation set and run the full baseline, including both E2E suites.

That worked when slices touched disjoint files. It does not work now: a slice crosses shared
panel, service, generated-contract, and documentation-index files; the E2E suite shares one
temporary library and runs with one worker, so no single spec is trustworthy alone. Sessions
either collide on shared files or re-verify everything, which increases wall-clock time,
CPU use, and token cost without increasing safety.

## Decision

Adopt a workstream model and make it the mechanism behind §15:

- A **slice** remains the unit of delivery. A **workstream** is one session working one slice
  with declared owned paths.
- Multiple workstreams may run concurrently (currently 4–6). No two active workstreams may
  have overlapping write paths.
- `docs/tasks/ownership.md` is the ownership register. Every active workstream records its
  slice, owner, status, owned path prefixes, shared files it needs, named integrator, scoped
  verification, and integration request.
- Shared files have one **integrator** at a time. The integrator is their only writer;
  feature workstreams submit integration requests. Shared files include the root manifests,
  process and generated documentation, central workbench shell files, backend composition and
  schema files, the OpenAPI snapshot and generated client, CI workflows, and the migration
  head.
- A workstream verifies its owned paths: owned unit tests, touched module integration tests,
  and its own E2E spec. `pnpm ci:backend`, `pnpm ci:frontend`, `pnpm ci:postgres`, and both
  E2E suites are integration gates in CI, nightly, and release, not per-session work.
- Integration happens at each slice boundary, plus fixed slots when more than one workstream
  is active. A workstream that needs a shared file pauses that part of its work and continues
  on owned paths.
- The technical changes that make this safe are recorded separately as they land: E2E worker
  isolation (ADR 0139), panel self-registration (ADR 0140), and generated documentation
  (ADR 0141).

## Consequences

- Parallel sessions can work without colliding, and the full-baseline cost is paid at
  integration and release rather than at every session start.
- The ownership register and integrator introduce a coordination obligation. Stale active
  claims or an unnamed integrator are defects, and the ownership test fails them.
- Shared files serialize work. The integrator is a throughput boundary, mitigated by batching
  and fixed integration slots.
- Scoped verification is weaker than a full baseline. CI, nightly, and the release sequence
  remain mandatory; a workstream must not claim release readiness from scoped checks alone.
- The policy does not itself isolate tests. Until ADR 0139 lands, a workstream that touches
  `apps/workbench/e2e/**` must still run the full E2E suite at integration.
