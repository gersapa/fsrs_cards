---
title: "Selection capture for Quick Note"
summary: "Quick Note starts with the text selected in Review or an assistant reply, from the chord or the right-click Selection menu."
status: "Delivered"
date: "2026-12-14"
adrs: "0258"
schema: ""
---

# Selection capture for Quick Note

## Objective

Let a learner highlight a portion of an answer or explanation and open Quick
Note with that text already in the front field. Add a **Make quick note** action
where the text is being read, so the same capture does not depend on remembering
the chord.

## Decisions

- Capture sources are the existing Review card sides (`[data-card-side]`) and
  assistant reply bodies marked `data-quick-note-selection`.
- The selection is kept in memory, never written to the clipboard.
- A captured selection fills the front only when the question is empty. An
  existing draft wins; the selection waits behind **Selection ready** with
  **Insert** and **Dismiss**.
- The applied state shows **From selection** with **Clear** until the field is
  edited.
- Text is normalized to clean prose and capped at 2,000 characters at a word
  boundary; the chip says **shortened** when it was cut.
- Ctrl/Cmd+Alt+N captures the current selection in the pressed window.
- Review's pronunciation-only context menu becomes a **Selection** menu with
  **Make quick note**, **Pronounce** (when enabled), and **Copy**.
- The assistant reply body offers the same **Make quick note** and **Copy**
  actions.
- `fastAdd.openRequested` carries the text, deck ID, and owning panel ID, so a
  detached Review pane opens Quick Add in its own window.
- No backend, OpenAPI, schema, migration, or scheduling change.

## Changes

- `src/shell/fastAdd/selectionCapture.ts`: source scoping, text normalization,
  and the length cap.
- `src/shell/fastAdd/FastAddDialog.tsx` and `.module.css`: one-shot prefill,
  draft-safe selection chip, Clear/Insert/Dismiss.
- `src/shell/Workbench.tsx` and `src/shell/events.ts`: chord capture, the
  `fastAdd.openRequested` intent, and the owner-window handoff.
- `src/panels/review/ReviewPanel.tsx`: the Selection menu and the Quick Add
  action with the card's deck.
- `src/shell/AssistantChat.tsx`: reply-body capture and the Selection menu.
- Tests `tests/selectionCapture.test.ts`,
  `e2e/fast-add-overlay.spec.ts`, and `e2e/review-pronunciation.spec.ts`.
- Help pages `fast-add.md` and `review.md`, architecture
  `workbench-shell.md`, ADR 0258, the roadmap bullet, and this record.

## Boundaries

- Only the front field is filled automatically. Question/answer splitting,
  automatic cloze wrapping, and assistant-drafted cards stay explicit.
- Review history peek captures through the shared chord because its rendered
  sides carry `data-card-side`; it does not gain its own context menu.
- Selecting text in the note editor, Browse, or other panels is not a capture
  source.

## Acceptance criteria

- With a selection in a Review card side or assistant reply, Ctrl/Cmd+Alt+N
  opens Quick Add with the normalized text in the front.
- An empty front is filled; a non-empty draft is never overwritten and offers
  Insert/Dismiss.
- The applied chip's Clear empties the field and removes the chip.
- Right-clicking selected Review text opens the Selection menu; **Make quick
  note** opens Quick Add with that text and the card's deck.
- A detached Review pane opens Quick Add in its own window.
- With pronunciation enabled, **Pronounce** still runs from the same menu.
- Selecting text in an input, link, or button leaves the native behavior.

## Verification

- `pnpm --filter @fsrs-cards/workbench typecheck` passes.
- `pnpm --filter @fsrs-cards/workbench test` passes: 193 files, 1708 tests.
- `pnpm --filter @fsrs-cards/workbench build` passes.
- `playwright test e2e/fast-add-overlay.spec.ts e2e/review-pronunciation.spec.ts`
  passes: 10 tests, including the chord prefill, the Selection menu, and the
  draft-safe Insert path.
- An earlier full-suite run reported four failures. Three unrelated specs
  (`command-palette`, `ctrl-l`, `review-shortcuts`) passed when re-run on their
  own; the fourth was this slice's new test using `button` for a `menuitem`,
  fixed and re-verified in the targeted run.
- `pnpm docs:generate`, `pnpm docs:check`, and
  `uv run pytest tests/architecture/test_documentation.py -q` pass.

## Completion

Frontend-only slice; delivered in working tree.
