---
title: "0037 — Assistant chat layout and local conversation history"
summary: "The secondary sidebar hosted a minimal assistant: a header with an ⋯ menu, an in-memory conversation, and a textarea. Selecting a provider and storing its API…"
status: "Accepted"
date: "2026-11-01"
---

# 0037 — Assistant chat layout and local conversation history

- **Status:** Accepted; amended by ADR 0042 (2026-11-02) to allow opt-in, read-only
  library tools. Keys and chat text still stay in the browser profile, and the assistant
  still cannot modify the library.
- **Date:** 2026-11-01
- **Vocabulary:** follows ADR 0031. Extends the assistant introduced with the workbench
  header and secondary-sidebar refinements.

## Context

The secondary sidebar hosted a minimal assistant: a header with an `⋯` menu, an
in-memory conversation, and a textarea. Selecting a provider and storing its API key both
lived behind that menu, and clearing the chat discarded the conversation.

The requested design is the ChatGPT iPhone layout: a circular history button, a centered
`Chat | Skills` segmented control, a new-chat/actions pill, unbubbled assistant replies
with an action row, a per-conversation options menu, a pill composer with a `+`
attachment menu, and a history drawer with search, pinned and recent chats, and a footer
new-chat button. Several of those controls have no product behavior yet.

The assistant is browser-only: it calls the selected provider directly from the webview
and never sends content through the FSRS backend. Conversation history must therefore
stay in this browser profile.

## Decision

This is a workbench-panel change. There is no API, schema, migration, CSP, or layout
schema change, and no new backend module.

### Toolbar and modes

The panel toolbar has three regions:

- A circular **Chat history** button that opens the drawer.
- A centered segmented control, **Chat** and **Skills**. Chat is the conversation;
  Skills is a placeholder pane until a skill contract exists. The choice persists under
  `fsrs-cards.assistant.mode.v1`.
- A right-side control: a circular **New chat** button when the active conversation is
  empty, or a pill holding **New chat** and **Conversation options**.

### Conversation history

Conversations are a browser-local list stored under
`fsrs-cards.assistant.conversations.v1`, with the active conversation id under
`fsrs-cards.assistant.active.v1`. A conversation is `{id, title, createdAt, updatedAt,
pinned, archived, messages}`; a message is `{role, content, attachments?}`. Titles derive
from the first user message, whitespace-collapsed and truncated to 48 characters. Pinned
chats sort before the rest, then by most recently updated. The store keeps at most 60
conversations and drops malformed entries item by item instead of failing the panel.

The drawer lists Pinned, Recents (first eight, with **See all…**), and Archived sections.
Its search button opens an inline filter over titles and message text. Selecting a
conversation restores it; **New chat** reuses an existing empty conversation or creates
one; the footer holds a blue **New chat** pill and an avatar button that opens Assistant
settings. Escape or the close button dismisses the drawer.

Each history row carries a `⋯` menu for **Pin/Unpin**, **Rename**, and **Delete**.
Pin moves the chat into the Pinned section and Unpin returns it to Recents. Rename edits
the title inline: Enter or blur saves, Escape cancels, and an empty title keeps the
previous one. Delete uses a two-step confirmation in the row menu; deleting the active
conversation selects the next most recently updated unarchived chat or starts a new one.
Archived rows offer Rename and Delete but not Pin. The row menu is the same action set as
the drawer context, and the conversation menu in the toolbar keeps its own Pin, Archive,
and Delete entries.

The conversation menu shows Share, Pin, Add to project, Lock chat, Uploaded files, Find
in chat, Archive, and Delete under the conversation title. Pin, Uploaded files, Archive
(and Unarchive), and Delete work; Delete uses a two-step in-menu confirmation. Share, Add
to project, Lock chat, and Find in chat are disabled placeholders.

### Messages and composer

User turns are right-aligned bubbles in the accent-soft token; assistant turns are
unbubbled GFM Markdown with an action row. Copy works; thumbs-down, read-aloud, and share
are disabled placeholders.

The composer is a rounded pill: a `+` menu with Camera, Photos, Files, and Plugins, the
textarea, and either a send button (when there is text or an attachment) or the disabled
mic and voice buttons. **Files** accepts text files (`text/*`, `.md`, `.txt`, `.csv`,
`.tsv`, `.json`, `.log`, `.yaml`, `.yml`), up to five at a time, each truncated to 20,000
characters. Attachment names appear as chips in the transcript and under the composer; the
file text is expanded into the prompt sent to the provider and is never sent to the FSRS
backend. Camera, Photos, Plugins, mic, and voice are disabled placeholders.

### Settings

Assistant settings (provider and one API key per provider) moves from the old `⋯` menu to
the drawer's avatar button. With no key saved, the empty state also offers **Add API
key**. Provider, key storage, masking, and direct-from-webview calls are unchanged: keys
remain under `fsrs-cards.assistant.api-key.<provider>.v1`, only the last four characters
are shown, and keys never reach the backend.

Assistant settings also carries **Text size**: `A−` and `A+` step the assistant's own
typography between 80% and 140% in 10% increments and a live preview shows the result. The
value persists under `fsrs-cards.assistant.font-size.v1` and is applied as an
`--assistant-font-scale` custom property on the panel root, so it scales the chat, drawer,
menus, and settings dialog without touching the application zoom. Changing browser or app
zoom (`Ctrl +/-`) still scales the whole application, including this panel.

## Consequences

- Conversation history is local to this browser profile: no sync, export, or server
  backup, and clearing site data removes it.
- Assistant text size is a per-browser-profile preference independent of application
  zoom; the two multiply when both are changed.
- History search is a case-insensitive substring match, not a ranked index.
- Attachments are limited to text and are re-sent with the conversation on every later
  turn, which costs tokens proportional to attached text.
- One provider request is in flight per panel; switching conversations while a reply is
  pending is allowed and the reply lands in the conversation it was sent from.
- Skills, camera, photos, plugins, mic, voice, share, project assignment, locking, and
  in-chat find remain UI placeholders and need their own decisions before they gain
  behavior.
