---
title: "0127 — Preview windows close on a single Escape"
summary: "Preview surfaces are opened over the workbench: the Note editor Preview modal, the Browser and Quick Search row thumbnails, the Media hover preview, and…"
status: "Accepted"
date: "2026-11-12"
---

# 0127 — Preview windows close on a single Escape

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amended by:** ADR 0133, which makes the Note editor Preview a
  `FloatingWindow`. It now closes through the shared floating-window Escape stack rather
  than `useEscapeToClose`; the topmost-only rule remains.

## Context

Preview surfaces are opened over the workbench: the Note editor Preview modal, the
Browser and Quick Search row thumbnails, the Media hover preview, and floating windows
such as Deck Options, the floating card editor, the profile manager, and the Media link
viewer. Their Escape behavior had grown uneven: some closed only while focus happened to
be inside, some listeners were bound to the main document and failed in detached panes,
and stacked floating windows could all close from one keypress. The user also runs an
AutoHotkey double-Escape shortcut; a global `Esc::Return` in one of those scripts can
swallow Escape before any application sees it, which is outside the app's control.

## Decision

1. **A single Escape closes the topmost preview window.** The visible × and Close
   controls remain as alternative paths.
2. **The first Escape is consumed by the preview it closes**, so the host window does not
   also close from the same keypress. The listener is removed when the preview closes.
3. **Later Escapes follow the focused host's normal behavior.** The app implements no
   double-press logic or timeout; an external AutoHotkey double-press shortcut remains
   independent and may close the host if it matches.
4. **Preview handlers bind to the owning document**, not the module's global document, so
   detached/popout panes behave the same. They run in the capture phase and only act when
   the key event or focused element is inside that preview, so an overlay in another pane
   is not closed by mistake.
5. **Floating windows share an open-window stack:** one Escape closes only the most
   recently opened (or most recently clicked/focused) window in that document. A second
   Escape then reaches the host.
6. **New preview windows use the shared `useEscapeToClose` hook** (or the floating-window
   stack) and add an Escape test, rather than each inventing its own listener.

## Consequences

- Preview windows are keyboard-dismissible in every host, including detached panes.
- Nested previews close one layer per Escape, matching the topmost rule.
- The app cannot compensate for an OS-level AutoHotkey hook that consumes Escape; users
  must scope or pause such scripts when they want the application to receive the key.
- Existing overlays that are not preview windows keep their own Escape semantics; the
  rule applies specifically to preview windows and floating windows.
