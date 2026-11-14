---
title: "0092 — Per-user Browser editor default"
summary: "The embedded card editor pane in the Browser remembered its open/closed state in browser-local storage under fsrs-cards.browse.editor-pane.v1, defaulting to…"
status: "Accepted"
date: "2026-11-06"
---

# 0092 — Per-user Browser editor default

- **Status:** Accepted
- **Date:** 2026-11-06
- **Amends:** ADR 0039 (embedded card editor in the browser)

## Context

The embedded card editor pane in the Browser remembered its open/closed state in
browser-local storage under `fsrs-cards.browse.editor-pane.v1`, defaulting to open. That
made the Browser busy on first use, and the choice did not follow the user: another
browser profile, another device, or a fresh browser profile always opened the pane. The
owner asked for the editor to start closed by default, for the open/closed state to be a
user setting, and for the choice to be preserved across profiles.

## Decision

- The Browser opens with the card editor hidden unless the user turns on **Open the card
  editor when the Browser opens** in Settings → **Browser editor**.
- Store the preference per user in an app-owned `browser_settings` table (migration
  `0037`, schema 35): one row with `editor_open` (boolean, default false) and
  `updated_at`. Missing rows use the service default. The table is not exported or
  imported with the library.
- `GET/PATCH /v1/settings` gains a nested `browser` object carrying `editor_open`. The
  PATCH remains version-gated with the rest of the user settings; an omitted field keeps
  the stored value.
- The Browser reads the setting when the panel mounts and applies it to the pane. The
  pane's show/hide toggle (toolbar, editor header, or View → **Show Card Editor**) writes
  the new state back through the same settings PATCH, so the setting and the visible pane
  agree. Choosing View → **Editor Layout → Bottom/Right** reveals the pane for the
  session without changing the preference.
- Dock and size remain browser-local geometry under `fsrs-cards.browse.editor-pane.v1`;
  the stored open flag is ignored and dropped on the next save.

## Consequences

- The default is closed, and a user who prefers the editor open gets it open everywhere
  they sign in.
- The Browser makes one `GET /v1/settings` call when it mounts. A settings PATCH from the
  pane can race another settings save; the pane refetches once on `409` and otherwise
  keeps its local state.
- The local-mode library keeps the preference for its single user; hosted libraries keep
  it per account.
