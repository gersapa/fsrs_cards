---
title: "0244 — Ctrl/Cmd+L starts or resumes repetitions"
summary: "A global Ctrl/Cmd+L focuses a live card, resumes an active session, or starts the last Overview scope; it never pauses a set and never resumes a paused one."
status: "Accepted"
date: "2026-12-08"
---

# 0244 — Ctrl/Cmd+L starts or resumes repetitions

- **Status:** Accepted
- **Date:** 2026-12-08
- **Related:** ADR 0241 (Review/Overview return), ADR 0204 (ad-hoc review), ADR 0045
  (review streams and one-running-set rule), ADR 0086 (browser-reserved chord
  precedent).

## Context

Study Now is available only while the Overview pane is active, and it always starts the
requested scope by pausing a running set. A learner who wants the keyboard to take them
into repetitions from anywhere needs a predictable answer to "resume what?" — the card on
screen, a running set, or a new queue. Without an explicit order the shortcut would either
reset the card the learner is looking at or silently start a second queue.

## Decision

Ctrl/Cmd+L in the workbench, in this order:

1. **A card on screen wins.** If Review is showing a repetition (stream, session, ad-hoc,
   or the graded Next-card pause), the chord only focuses the Review pane. The queue and
   `reviewScope` are left untouched.
2. **A running set is resumed.** When no card is on screen, an active session is focused
   and reloaded. The set is never paused, and no start/resume API is required beyond the
   existing `getActiveSession` read.
3. **Otherwise start the last Overview scope.** A query/tag scope starts a Standard ad-hoc
   review over the query with new cards included; a deck or All decks starts the
   sessionless stream. The deck label is resolved for the Review header and empty message.
4. **A paused set is not resumed.** Paused sets remain a Session History action.
5. **Nothing due shows Review's empty state.** No forced fallback and no status-only hint.
   An end screen or a finished ad-hoc queue counts as "nothing on screen", so the chord
   starts a new round and clears the completion slot.
6. **No pause and no new session.** The path never calls `pauseRunningSet` and never calls
   `startSession`; it mirrors Overview Study Now, which starts a stream or ad-hoc queue.

The chord ignores Alt/Shift, repeat, IME composition, and AltGr, and refuses over Fast Add
and modal dialogs. Plain Ctrl/Cmd+L is the browser address bar, so the desktop Tauri
webview is the supported target; the command palette's **Start or resume review** command
runs the same action for the web app.

The implementation is frontend-only: no API, schema, OpenAPI, generated-client, or
scheduler change. A small shell module publishes whether a Review card is on screen,
because only the Review panel knows that state and the shell must decide before mutating
`reviewScope`.

## Consequences

- One Review pane is assumed for the live marker, matching `reviewScope`'s existing
  assumption.
- A browser tab may keep Ctrl/Cmd+L for its address bar even after `preventDefault`; the
  palette command is the fallback and the help page documents the desktop scope.
- Focus/Theater's detached window does not receive the workbench's global chord; the live
  marker still prevents a reset of the card it shows.
- The settings pane lists the global binding and the help page spells out the precedence,
  so the behavior is discoverable without opening this ADR.
