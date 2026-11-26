---
title: "Audit Decided Work Plan"
summary: "Ordered delivery plan for the 29 recorded audit decisions: documentation, data-loss security, review and session correctness, performance, tooling, and exam accuracy."
status: "Complete"
date: "2026-11-26"
---

# Audit Decided Work Plan

- **Date:** 2026-11-26
- **Source:** [Audit Decision Register](2026-11-26-audit-decision-register.md) and
  [Whole-Repository Audit Ledger](2026-11-26-whole-repo-audit-ledger.md)
- **State:** all 29 decisions recorded; nothing in this plan has been implemented.
- **Rule:** one slice per approval. No commits, tags, or pushes unless the user asks.
  Each slice ends with its scoped checks and a short result note in the ledger.

## Decision-to-slice map

| Slice | Decisions |
|---|---|
| 0. Lock the flicker fix | D-21 |
| 1. Documentation truth | D-01, D-02, D-03, D-04, D-05, D-06 |
| 2. Data-loss and import security | D-07, D-08, D-09 |
| 3. Account, local-mode, error, and assistant security | D-10, D-11, D-12, D-13, D-14 |
| 4. Review integrity | D-15 |
| 5. Session state, ordering, and limits | D-17 |
| 6. Browser projection and search | D-16 |
| 7. Deletion safety and durability | D-23, D-24, D-29 |
| 8. Large-library performance | D-18, D-25 |
| 9. API performance | D-20 |
| 10. Tooling and shell hardening | D-19 |
| 11. Exam planning accuracy | D-26, D-27, D-28 |
| 12. Final gate | all slices |
| After release | D-22 |

## Slice 0 — lock the flicker fix

- **D-21.** Add a permanent Playwright regression test that samples the card during a grade
  and fails if the graded front reappears without its answer.
- Files: `apps/workbench/e2e/review-stream.spec.ts` or a small new spec.
- Verify: the targeted spec, then `pnpm workbench:test` and `pnpm workbench:typecheck`.

## Slice 1 — documentation truth

- **D-01:** rename the newer `0204-promote-builtin-note-types` record to **0208**; update
  its H1, filename, index, and every citation.
- **D-02:** add `adrs: "0208"` and `schema: "56"` to the promotion delivery record.
- **D-03:** remove the ADR 0200 citation from the grading-styles delivery record.
- **D-04:** correct the governance “exam planning retired” sentence and the overview
  “priorities” wording.
- **D-05:** replace the CLAUDE.md current-state list with a roadmap/delivery-log pointer;
  keep the file at or under 200 lines.
- **D-06:** choose one owner for the command lists and link from the other two.
- Verify: `pnpm docs:generate && pnpm docs:check`; documentation and help tests.

## Slice 2 — data-loss and import security

- **D-07:** disable whole-library backup outside local mode and require a backup marker
  before overwriting a folder.
- **D-08:** ignore the client filename and confine staged writes; enforce the existing
  format caps (`.fszc` 4 GB / 6 GiB / 20k; `.fszd` 16 GiB / 32 GiB / 200k), a 200-part
  maximum, streaming reads, zero/missing-hash rejection, and transfer error envelopes.
- **D-09:** scope note-type lookup to the importing user; validate the archive before media
  writes; rewrite media references inside option text.
- Files: backup service/maintenance API; set/archive import and media modules; transfer tests.
- Verify: transfer, media, backup, and maintenance suites; crafted-filename and
  oversized-archive cases; transfer E2E.

## Slice 3 — account, local-mode, error, and assistant security

- **D-10:** scope hosted storage by account and purge it on any account change.
- **D-11:** accept `VITE_API_TOKEN` only for loopback local mode; ignore it when login is
  enabled.
- **D-12:** redact password/token/secret fields from validation errors; use generic text
  for 5xx and unknown errors.
- **D-13:** require an explicit unauthenticated-local opt-in and add host/origin checks.
- **D-14:** filter replayed library context at send time and re-check consent on job resume.
- Files: `App.tsx`, auth/platform/storage, shared error handling, assistant context.
- Verify: auth/identity/profile/assistant tests; two-account E2E; local desktop smoke.

## Slice 4 — review integrity

- **D-15:** fix all five — recompute note hashes after built-in template materialization;
  re-check membership in the session commit hook; skip leech on retry; accept a supplied
  log id only when it belongs to the item; send a review log id from session submissions.
- Files: `modules/reviews/service.py`, `modules/content/service.py`,
  `infrastructure/content/repositories.py`, workbench review submit.
- Verify: sessions, reviews, content, and fsrs-store suites; review E2E.

## Slice 5 — session state, ordering, and limits

- **D-17:** stamp the state cache before reads (or invalidate from the commit listener);
  make generation bumps atomic; truncate target-count sets before randomization; exclude
  suspended (and weighted: buried) cards from ahead allocation; count existing ahead items;
  recompute deck limits inside the review transaction or fail on a study-day mismatch.
- Files: `modules/sessions/service.py`, `shared/generation.py`,
  `infrastructure/fsrs_adapter/repositories.py`.
- Verify: sessions, reviews, and fsrs-store suites; review E2E.

## Slice 6 — browser projection and search

- **D-16:** in small commits — dirty/rebuild rows on note-type and template renames; resolve
  ancestor retention; clear review columns when no logs remain; rebuild `tags_text`; chunk
  card-id queries; accept apostrophes in bare terms; canonicalize tags in `ensure`.
- Files: content service, browser index, search grammar, tag repositories.
- Verify: content/browser/search suites; browse E2E.

## Slice 7 — deletion safety and durability

- **D-23:** re-check the deleted predicate in recycle purge; count soft-deleted notes in
  media usage before permanent purge.
- **D-24:** refuse or reassign note types on the 0058 downgrade; mark identity-less backups
  unverified.
- **D-29:** scope or remove the simulation count helpers.
- Verify: recycle, media, migration, backup, and simulation suites; disposable Alembic
  round-trip.

## Slice 8 — large-library performance

- **D-18:** chunk simulation card-id queries; aggregate statistics in SQL; cache retrieval
  vectors per generation; add a cheap staleness check before rebuilding a plan snapshot.
- **D-25:** constant-size simulation scan pages; validate the graphics `deck_id`; map
  retrieval failures to typed errors; avoid rebuilding the plan on every read.
- Verify: before/after measurements, targeted suites, then `pnpm ci:backend`.

## Slice 9 — API performance

- **D-20:** slimmer review-queue payload; one batch card-context endpoint replacing the
  eight per-card GETs; next-card delta after a grade. Statistics projections follow after.
- Contract order: API → `pnpm openapi:export` → `pnpm client:generate` →
  `pnpm client:typecheck && pnpm client:test` → workbench typecheck/test/build →
  review E2E → `uv run pytest tests/test_openapi_snapshot.py`.
- Verify: contract diff, review E2E, transition timing, no hand-edited generated client.

## Slice 10 — tooling and shell hardening

- **D-19:** make the app entry lazy (factory) and defer media sweeps for tooling; compare
  token bytes safely; refuse unknown Alembic revisions in the desktop guard; extend the
  native-import architecture guard; add a portable partial unique index for the local
  profile; isolate event-bus handlers; trap modal focus; normalize the backend base URL.
- Verify: architecture tests, migration round-trip, auth/platform/events tests, desktop
  `cargo check`/smoke where the shell is touched.

## Slice 11 — exam planning accuracy

- **D-26:** planning eligibility excludes suspended cards and includes buried cards; align
  both the displayed count and the recall denominator.
- **D-27:** expand deck subtrees.
- **D-28:** skip the observation read when personalized modeling is off.
- Verify: exam planning, comparison, optimizer adapter, and snapshot suites. No sibling
  edits; if the optimizer cannot express the D-26 eligibility rule, write a handout.

## Slice 12 — final gate

`pnpm ci:backend`, `pnpm ci:frontend`, `pnpm docs:generate && pnpm docs:check`, scoped E2E,
disposable Alembic round-trip if migrations changed, and desktop smoke if startup or local
mode changed. Review `git status --porcelain`; no commits. PostgreSQL stays deferred under
D-22.

## Deferred and follow-ups

- **D-22:** PostgreSQL gate is skipped until a release is prepared.
- Statistics projections are a follow-up to Slice 9.
- Any slice that reveals a sibling-owned contract need pauses and writes a handout instead
  of editing `fsrs-full` or `fsrs-exam-optimizer`.

## Delivery status

Slices 0–11 are implemented and Slice 12 passed on 2026-11-26: backend and frontend
gates, docs checks, 27 review E2E specs, the hosted auth E2E, the disposable Alembic
round-trip, and the Tauri check. Schema version is now 60
(`0062_statistics_rule_version`, ADR 0210); the projection work landed as
`0061_statistics_projections` (schema 59, ADR 0209) before it.

Remaining after this pass:

- **D-22:** PostgreSQL gate at release time.

Completed after the first pass: D-30 desktop export streaming, D-31 chunked note-type
edits, D-32 Overview 12-month default with an explicit all-time action and cache, D-33
next-card delta, D-34 exact statistics projections, D-35 hosted two-account review,
D-36 one rebuild per purge, D-37 projection rule version and recompute, and D-39
collision-proof dev tooling. D-38 is closed as superseded. Evidence is in the
[follow-up plan](2026-11-26-post-audit-followup-plan.md) and the
[audit ledger](2026-11-26-whole-repo-audit-ledger.md).
