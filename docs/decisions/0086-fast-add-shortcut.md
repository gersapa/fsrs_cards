---
title: "0086 — Fast Add uses Ctrl/Cmd+Alt+N"
summary: "ADR 0085 made Ctrl/Cmd+N the primary Fast Add shortcut with Ctrl/Cmd+Alt+N as a fallback. Browsers reserve Ctrl/Cmd+N for a new window, and the user prefers…"
status: "Accepted"
date: "2026-11-05"
---

# 0086 — Fast Add uses Ctrl/Cmd+Alt+N

- **Status:** Accepted
- **Date:** 2026-11-05
- **Supersedes:** ADR 0085
- **Related:** ADR 0073 (Fast Add), ADR 0082 (quick note types),
  `docs/architecture/workbench.md`.

## Context

ADR 0085 made `Ctrl/Cmd+N` the primary Fast Add shortcut with `Ctrl/Cmd+Alt+N` as a
fallback. Browsers reserve `Ctrl/Cmd+N` for a new window, and the user prefers the chord
that works consistently in both the browser workbench and the desktop shell.

## Decision

- `Ctrl/Cmd+Alt+N` is the Fast Add shortcut again. The handler ignores AltGr, IME
  composition, and auto-repeat, does not open over another modal, and does nothing while
  Fast Add is already open.
- The activity-bar tooltip reads **Quick note (Ctrl + Alt + N)** and `aria-keyshortcuts`
  names `Control+Alt+N Meta+Alt+N`.
- `Ctrl/Cmd+N` is not intercepted.

## Consequences

- The shortcut behaves the same in the browser and the Tauri desktop window.
- ADR 0085 is superseded but remains in the record.
- No backend, schema, or API change.
