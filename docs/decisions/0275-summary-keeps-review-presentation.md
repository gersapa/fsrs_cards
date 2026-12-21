---
title: "0275 — Overview summary keeps Review's Focus and Theater mode"
summary: "Escape from Review in Focus or Theater opens the full Overview summary in the same surface; Study Now and Open review resume Review in that mode, and Escape on the summary leaves the mode."
status: "Accepted"
date: "2026-12-20"
---

# 0275 — Overview summary keeps Review's Focus and Theater mode

- **Status:** Accepted
- **Date:** 2026-12-20
- **Related:** ADR 0200 (Review Focus and Theater modes), ADR 0239 (Review presentation
  survives child panes), ADR 0241 (Review returns to the Overview instead of a pre-flight
  summary).

## Context

Review's Focus and Theater modes are session-only presentation of the mounted Review
pane. When Review returns to the Overview summary, the mode was deliberately exited one
step first (ADR 0200, ADR 0241), so the summary opened as an ordinary middle-pane panel.
During a long repetition session that breaks the immersive surface exactly when the
learner pauses to check the summary, and resuming requires entering Focus or Theater
again.

## Decision

- **Presentation is owned by one session-only shell store.** It holds the active owner
  panel id and mode (`focus` or `theater`). Only the owning, active panel renders the
  mode; other panels render normally. The store is never written to the layout, profile
  storage, the backend, or the session.
- **Review and the Overview can hand the mode to each other atomically.** The Workbench
  moves ownership from the outgoing panel to the Review or Overview instance it focuses
  or opens, without passing through Normal. The mode is carried only on navigation that
  moves between Review and the Overview summary; unrelated pane switches do not hand it
  off.
- **The summary is the full Overview in the same surface.** Focus fixes the Overview
  pane over the app; Theater shows it in the same borderless `FloatingWindow` over the
  existing scrim, using the existing Review theater preferences for transparency and
  maximum width. The shared presentation surface owns Focus/Theater rendering, the Tab
  trap, focus entry, and the close/outside-click exit for both panels.
- **The handoff never uncovers the shell.** Review warms the Overview chunk while it is
  open, and a lazy panel that loads while it owns Focus or Theater renders the same
  presented surface instead of the ordinary blank fallback. The switch therefore keeps
  the Focus surface or Theater window and scrim up on every frame while the module and
  its data load.
- **Escape follows the same review hierarchy in every mode.** Answer → question; the
  ungraded question side or the graded pause → the Overview summary, keeping Focus or
  Theater. The graded pause still applies its held queue first, and the ungraded
  question still cancels without a log. Escape on the presented summary exits the mode
  and leaves the same Overview visible in the normal middle pane. The Theater close
  control, an outside press, and mode toggles still exit directly.
- **Study Now, Open review, and Ctrl/Cmd+L resume in the same mode.** Every Overview
  action that starts or resumes Review carries the current presentation mode, including
  Space/Enter on the Overview and the shell's start-or-resume shortcut pressed from the
  presented summary. If the action fails, the Overview remains presented.
- **No backend, schema, API, client-contract, scheduler, or layout changes.**

## Consequences

- The Review → Overview → Review pause loop keeps the chosen presentation mode, and the
  summary can be read in the same geometry as the card.
- Focus and Theater now apply to two panels (Review and the Overview summary) through a
  shared shell surface and store instead of Review-local state.
- Supersedes the Escape clause of ADR 0200 and the "Focus/Theater exit one step first"
  clauses of ADR 0200 and ADR 0241. The rest of those decisions, including the session-only
  mode and pane suspend/restore behavior, remains.
