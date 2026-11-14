---
title: "0085 — Ctrl/Cmd+N opens Fast Add"
summary: "Fast Add opened with Ctrl/Cmd+Alt+N. The user asked for Ctrl/Cmd+N as the application's general shortcut for a quick note. Browsers reserve Ctrl/Cmd+N for…"
status: "Superseded"
date: "2026-11-05"
---

# 0085 — Ctrl/Cmd+N opens Fast Add

- **Status:** Superseded by ADR 0086
- **Date:** 2026-11-05
- **Related:** ADR 0073 (Fast Add), ADR 0082 (quick note types),
  `docs/architecture/workbench.md`.

## Context

Fast Add opened with `Ctrl/Cmd+Alt+N`. The user asked for `Ctrl/Cmd+N` as the
application's general shortcut for a quick note. Browsers reserve `Ctrl/Cmd+N` for opening a
new window; the Tauri desktop shell has no such browser chrome, so the chord can be the
primary shortcut there. A fallback is still needed for the browser workbench.

## Decision

- `Ctrl/Cmd+N` opens Fast Add. The handler ignores Alt, Shift, IME composition, auto-repeat,
  and AltGr, does not open over another modal, and does nothing while Fast Add is already
  open (so it cannot reset a capture in progress).
- `Ctrl/Cmd+Alt+N` remains as a fallback for browser tabs where the bare chord is reserved.
- The activity-bar tooltip and `aria-keyshortcuts` name `Ctrl/Cmd+N` first and keep the Alt
  chord as an accessible alternate. The command palette entry is unchanged.
- No backend, schema, or API change.

## Consequences

- The desktop app gets the requested one-chord capture. In a plain browser tab the browser
  may still open a window before the page can prevent it; the Alt fallback is documented
  in the workbench architecture doc.
- The shortcut decision in ADR 0073 is amended; ADR 0073 remains the record of the dialog
  itself.
