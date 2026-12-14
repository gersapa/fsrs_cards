---
title: "0258 — Selection capture for Quick Note"
summary: "Quick Note can start from text selected in Review or an assistant reply: the chord prefills an empty front, and a selection menu offers Make quick note without overwriting a draft."
status: "Accepted"
date: "2026-12-14"
---

# 0258 — Selection capture for Quick Note

- **Status:** Accepted
- **Date:** 2026-12-14
- **Related:** ADR 0073 (Fast Add as the shell-owned capture dialog), ADR 0082
  (quick note types), ADR 0086 (the global chord), ADR 0256 (global Quick Add
  and the Review freeze), ADR 0257 (Quick Note paste formatting).

## Context

Study material often arrives as prose the learner is already reading: an answer
side, a past card in the history trail, or an assistant explanation. Turning a
sentence of that prose into a card meant selecting it, copying it, opening
Quick Note, and pasting it back into the front field.

Quick Add already knows the owning window, freezes Review while it is open, and
keeps an unsaved draft per profile. Review and the assistant already render
their readable text in marked containers (`data-card-side`), and Review already
opens a selection menu for pronunciation.

## Decision

### Capture only readable study text

`src/shell/fastAdd/selectionCapture.ts` reads the current selection only when it
lives inside one Review card side (`[data-card-side]`) or one marked assistant
reply body (`data-quick-note-selection`). Links, buttons, inputs, textareas,
media, dialogs, and menus keep their native behavior, so selecting text in a
field or on a control never starts a card.

The text is normalized into clean prose: CRLF and non-breaking spaces are
normalized, template indentation is removed, inline space runs collapse, and
paragraph breaks survive. A selection over 2,000 characters is cut at a word
boundary; the dialog reports it as shortened. Nothing is written to the system
clipboard.

### The chord fills an empty front

When Ctrl/Cmd+Alt+N opens Quick Add, a captured selection fills the front field
if it is empty. If a draft already has text, the selection never replaces it:
the dialog shows a **Selection ready** chip with **Insert** and **Dismiss**.
The applied state shows **From selection** with **Clear** while the front still
matches the captured text. Editing the field hides the chip.

The same rules apply to a right-click **Make quick note** action. The intent
carries the text, the current deck, and the owning panel ID; the shell opens
Quick Add in that panel's window, so a detached Review pane opens its own dialog.
Quick Add still closes back to the same card, side, typed answer, selection,
scroll, and focus.

### One selection menu

Review's pronunciation-only right-click menu becomes a **Selection** menu:

- **Make quick note** starts Quick Add with the selected text.
- **Pronounce** appears when pronunciation is enabled, with the existing
  availability state.
- **Copy** copies the selected text, preserving the clipboard action the native
  menu would have offered.

The assistant uses the same two actions on a reply body. The menu label and the
portaled layer ordering follow the existing Review menu.

## Consequences

- Reading an answer or explanation can become a card without a clipboard round
  trip; the learner still writes the answer and saves it through Quick Add.
- A captured selection becomes part of the normal Quick Note draft. If the user
  closes without saving, that text survives as the draft, like any typed text.
- The front is the only auto-filled field. Splitting a selection into a
  question and answer, wrapping it as a cloze, or asking the assistant to draft
  a card remain explicit actions.
- Right-clicking selected card text now always opens the Selection menu; the
  **Copy** item keeps its clipboard function, and links and controls keep the
  native menu.
- No backend, OpenAPI, schema, migration, or scheduling change.
