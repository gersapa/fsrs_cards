---
title: "0222 — Assistant reads the on-screen review card on demand"
summary: "Consent-gated get_current_card lets the built-in assistant read the visible review card's rendered question, answer, choices, and note fields only when the learner asks, with a lookup receipt."
status: "Accepted"
date: "2026-11-30"
---

# 0222 — Assistant reads the on-screen review card on demand

- **Status:** Accepted
- **Date:** 2026-11-30
- **Related:** 0037 (browser-local chat), 0042 (library read tools), 0059 (capability
  broker and consent), 0060 (proposals).

## Context

ADR 0042 gave the assistant read-only library tools behind a per-provider `library-read`
consent. ADR 0059 added the capability broker: reads may run after consent, writes are
proposals, and every read that sends note content is receipted.

The A1 context bridge let Review's **⋯ → Explain this card** action open the assistant with
a removable **Current card** chip. That action emits IDs and a label; the chat fetches the
note by ID at send time. It does not help a learner who simply types "explain this
question" or "explain that answer" in the assistant while a card is on screen: the model
has no card context and says it cannot read it.

The learner wants to ask about the visible card in plain chat. Attaching the card to every
message would send card content even when the message is unrelated, and would put the card
into stored conversation turns. A backend endpoint is unnecessary: the rendered card
already exists in the Review panel, and chat is assembled in the webview.

## Decision

### A client-only read tool

Add `get_current_card` to the assistant's fixed read-tool surface. Like the other read
tools it is declared in `apps/workbench/src/shell/assistant.ts`, advertised only while the
provider's `library-read` consent is on, and executed in the webview through the existing
API client. It has no arguments, so no provider-specific tool-calling mode is needed.

It returns the card the Review panel is showing:

- card, note, and deck IDs; note type/template label; card kind;
- the rendered question and answer as plain text, including the answer before reveal;
- the visible multiple-choice options in display order;
- whether the answer is revealed;
- a bounded note snapshot (fields, tags, deck) fetched by note ID at call time.

The result is bounded like `get_note` (4,000 characters per field, 12 options at 500
characters each, 4,000 characters of note snapshot) and passes through the existing 16 KB
tool-result cap. A successful call produces a **Library lookups** receipt such as
"Read the current card (Basic · Forward)". When no Review card is open the tool returns a
data error and the chat continues.

### How the card is published

The Review panel publishes a `ReviewCardSubject` to
`apps/workbench/src/shell/reviewCardScope.ts` — the same module that already exposes the
current review deck for the Add action. It publishes while the summary is closed and a card
is present; Dockview activation is not required, because clicking the assistant can leave
the visible pane unfocused. An owner token makes cleanup safe when two Review panes are
mounted; the most recently rendered pane wins. The subject is a live shell scope, not an
event payload and not a stored `ChatTurn`.

`AssistantChat` captures the subject once when the learner sends a message and passes it to
the tool through `AssistantLibraryReader.getCurrentCard`; the note read happens inside the
tool call. Snapshotting at send time keeps the turn anchored to the card the learner asked
about even if they grade it while the provider is thinking.

### Egress and consent

- With `library-read` off, `get_current_card` is absent from the provider's tool list and
  no card content is sent. The existing consent dialog and per-provider storage are
  unchanged.
- The tool is not attached to the message and is not written into conversation history.
  Revoking consent therefore takes effect on the next message without history filtering,
  unlike a stored context snapshot.
- The answer is included even before the learner reveals it. This matches the existing
  **Explain this card** action, which already sends the note's fields under the same
  consent.
- External MCP bridge clients cannot use the tool: the bridge is server-side and has no
  access to the workbench's on-screen state. The bridge surface is unchanged.

## Consequences

- A learner can ask "explain this question" or "explain the answer" in plain chat while
  reviewing; no menu action or paste is required.
- Tool results are not persisted in the chat turn, so a later follow-up re-reads the card
  and the conversation keeps the receipt for each read.
- A visible but unfocused Review pane still serves its card. A Review pane in a background
  tab can also serve its card; the receipt names what was read, and the learner can remove
  the tool's effect by leaving Review.
- Multiple-choice recognition cards deliberately withhold the correct option until the
  card is answered. Before that the tool returns the question and options; the note
  snapshot still carries the authored fields. After answering it returns the correct
  option text.
- No backend, database, migration, OpenAPI, generated-client, or automation-token change
  is required.
- Tests cover the tool schema and bounds, consent-off absence, the no-card error, the
  scope's owner isolation, and the plain-chat Playwright flow.
