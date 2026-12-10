---
title: "Guest review batches and an app-session trail"
summary: "Quick Find becomes search-and-select, Review runs bounded guest batches over the frozen live queue, and one app-session trail records every grade and its mode."
status: "Delivered"
date: "2026-12-10"
adrs: "0252"
schema: ""
---

# Guest review batches and an app-session trail

## Objective

Let a reviewer search and select one or many cards in Quick Find and review them in the
Review pane at the current point without disturbing the live card, queue, timer, or scroll.
Define nested Standard ⊆ Forced ⊆ Cram boundaries. Make the review trail last for the whole
app run, hold 100 entries, offer a jump list, and record each card's review mode. Keep the
mode register on the trail only, with no schema or API change.

## Decisions

- Activity is defined by **A** (active), **D** (due now), and **N** (no review in the
  current stored study day; a card with no `last_review` is N, otherwise `last_review` maps
  through the study-day calendar). Standard is `A ∧ D` plus new within the new limit, Forced
  is `A ∧ (D ∨ N)`, and Cram is `A`; the modes nest. Cram's exclusive set is "not due and
  already reviewed today."
- Forced early reviews are ordinary reviews: no `ahead` tag, normal statistics, and daily
  claims bypassed through `bypass_limits`.
- The backend Forced boundary now also includes a future REVIEW card not reviewed today;
  the request/response shapes and OpenAPI snapshot are unchanged.
- One card resolves Standard → Forced → Cram automatically in the preflight; a batch picks a
  mode explicitly.
- Quick Find no longer grades. It selects cards, runs a preflight, and hands a card-ID
  selection plus mode to the target Review pane through `review.guestBatchRequested`.
- The Review pane runs the batch as a guest layer over the held live queue: sessionless
  grades, live state/queue/stream/clock frozen, server queue order, a 100-card cap, and an
  exact return to the held card, clock, queue, and scroll.
- The preflight shows eligible versus skipped counts and reasons, offers Standard → Forced →
  Cram, **Review eligible only**, **Unsuspend/Unbury & include**, and Cancel. There is no
  silent fallback.
- Cards blocked mid-batch are skipped and summarized. A mid-batch daily-limit refusal pauses
  with **Continue remaining as Forced** or **Stop**; continuing records Forced for the
  remaining cards.
- Undo reverts the log and removes the trail entry; while the batch is open it reinserts the
  card at its batch position, and after the batch closes it does not. Cram practice-only
  grades have no log and no undo.
- One global in-memory trail is shared by every Review pane and Quick Find. It holds 100
  entries, does not reset on scope/deck, ad-hoc, session, Cram again, pane removal, or
  layout reset, and clears on reload, a profile switch (which reloads the workbench), and
  manual **Clear history**.
- The footer counter opens a newest-first jump list with label, rating, mode chip, and time,
  plus **Current card** and **Clear history**.
- The mode register is trail-only: session `null`, stream `standard`, ad-hoc Standard/Forced
  that mode, ad-hoc Cram `cram`, guest the resolved mode. A durable log/statistics register
  is out of scope.
- A global trail with two possible Review panes is intentional because the app assumes one
  live Review surface.
- The former `review.quickFindGraded` event is removed; `review.guestBatchEnded` reports the
  batch close.

## Changes

- Backend: `modules/sessions/service.py` `_forced_candidates` extends its REVIEW branch to
  keep a card that is due or not reviewed today.
- Frontend trail: `shell/reviewTrailStore.ts` becomes one global trail;
  `shell/reviewPeek.ts` raises the cap to 100 and adds the `mode` field;
  `ReviewHistoryControls`/`ReviewPanel` render the jump list and mode chip; `Workbench`
  stops clearing the trail on pane removal and layout reset.
- Frontend batch: new `shell/guestBatch.ts` (pending request and start helper) and
  `shell/guestReview.ts` (ladder, preflight classification, advance/undo helpers, daily-limit
  check). `ReviewPanel` gains guest state, item precedence, sessionless submit, frozen clock,
  pause handling, undo, and exit/restore. `shell/events.ts` carries the two guest events.
- Frontend Quick Find: `shell/quickFind/QuickFindWindow.tsx` becomes search-and-select with
  multi-select, row menu, and preflight; the inline grade decision helpers are removed and
  the daily-limit check moves to `shell/guestReview.ts`. The mode descriptions in
  `shell/adHocReview.ts` follow the new Forced boundary.
- Docs: new ADR 0252, updated `docs/architecture/scheduling.md`,
  `docs/architecture/workbench-session.md`, `docs/architecture/workbench-shell.md`,
  `docs/help/review.md`, and `docs/help/browse.md`.
- No schema migration and no expected OpenAPI or generated-client change.

## Verification

The implementers run these commands; this record claims no test results of its own.

- Backend: `uv run pytest tests/integration/sessions/test_ad_hoc_queue.py
  tests/integration/sessions/test_stream_reviews.py -q`, then `pnpm ci:backend`.
- Frontend: `pnpm ci:frontend` (typecheck, unit tests, build), with the targeted suites
  `tests/reviewTrail.test.ts`, `tests/reviewPeekHistory.test.ts`, `tests/quickFind.test.ts`,
  `tests/guestReview.test.ts`, `tests/adHocReview.test.ts`, and `tests/reviewStream.test.ts`.
- E2E: new `e2e/guest-review.spec.ts`, plus updated `e2e/quick-find.spec.ts` and
  `e2e/review-history.spec.ts`; `e2e/ad-hoc-review.spec.ts` needs no change and still passes.
- Contract: `pnpm openapi:export` is not expected to change; verify the snapshot is clean.
- Docs: `uv run pytest tests/architecture/test_documentation.py -q` from `apps/api`.
