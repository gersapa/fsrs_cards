---
title: "Ctrl/Cmd+L starts or resumes repetitions"
summary: "A global Ctrl/Cmd+L focuses a live card, resumes an active session, or starts the last Overview scope; paused sets stay in Session History. Frontend-only."
status: "Delivered"
date: "2026-12-08"
adrs: "0244"
schema: ""
---

# Ctrl/Cmd+L starts or resumes repetitions

## Objective

Make Ctrl/Cmd+L the keyboard entry to repetitions from any pane. It must resume what is
already in progress before it starts anything new, and it must not disturb a running set
the way Study Now does when it changes scope.

## Decisions

- **A live card wins.** A repetition on screen (stream, session, ad-hoc, or the graded
  pause) is only focused; the queue and review scope are untouched.
- **A running set is resumed.** With no card on screen, an active session is focused and
  reloaded; the chord never pauses it.
- **The last Overview scope starts otherwise.** A query/tag opens a Standard ad-hoc
  review; a deck or All decks opens the sessionless stream. The deck label is resolved for
  the Review header and empty state.
- **Paused sets stay in Session History.** The shortcut does not resume them.
- **Nothing due opens Review's empty state.** No forced fallback and no new session.
- **No pause, no session.** The path never calls `pauseRunningSet` or `startSession`.
- **Desktop-first binding.** Plain Ctrl/Cmd+L is the browser address bar, so the Tauri
  webview is the supported target; the command palette's **Start or resume review** runs
  the same action for the web app.
- **Frontend only.** No API, schema, OpenAPI, generated-client, or scheduler change.

## Implementation

- `shell/reviewSurface.ts` publishes whether a Review card is on screen; ReviewPanel
  updates it with `item !== null`.
- `shell/reviewStart.ts` maps an Overview scope to a stream or ad-hoc target and resolves
  the deck label from the reference-data snapshot, falling back to `loadDeckLabels`.
- `shell/startReviewShortcut.ts` recognizes Ctrl/Cmd+L with the Save/Close modifier guard.
- `Workbench.tsx` adds the chord (after Ctrl+K), the `startOrResumeReview` precedence, and
  the palette command. The stream target emits `review.scopeRequested` so a mounted pane
  clears its completion/ad-hoc state; the ad-hoc target emits `review.adHocRequested`.
- The Settings keyboard-shortcuts model and the help page list the chord, and the stale
  summary wording from ADR 0241 is removed.

## Verification

- `pnpm workbench:typecheck`
- `pnpm test` in `apps/workbench` (176 files, 1522 tests)
- `pnpm e2e ctrl-l.spec.ts command-palette.spec.ts` (9 tests)
- Docs generation and the documentation architecture test.
