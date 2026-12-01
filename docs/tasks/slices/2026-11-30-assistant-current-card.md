---
title: "Assistant reads the on-screen review card on demand"
summary: "The built-in assistant gains a consent-gated get_current_card read tool; Review publishes the visible card subject and the chat reads it when asked, with a lookup receipt and no stored turn context."
status: "Delivered"
date: "2026-11-30"
adrs: "0222"
---

# Assistant reads the on-screen review card on demand

## Objective

Let the learner ask the built-in assistant about the card currently showing in Review in
plain chat ("explain this question", "explain that answer") without opening the card's
menu or pasting content. The read is on demand, consent-gated, and receipted; nothing is
attached to every message.

## Changes

- **Scope:** `shell/reviewCardScope.ts` gains `ReviewCardSubject` and an owner-token
  set/clear/get/reset API beside the existing review-deck accessors.
- **Review:** `ReviewPanel` builds a plain-text subject (question, answer, options, reveal
  state, IDs, label) from the live card and served presentation, and publishes it only
  while the pane is active, the summary is closed, and a card is present.
- **Tool:** `shell/assistant.ts` adds `get_current_card` to the read tool surface, bounds
  its result (4,000-character faces, 12 options, 4,000-character note snapshot, 16 KB
  overall), returns a no-card data error, and names the receipt
  "Read the current card (label)". Both consented system prompts tell the model when to
  call it.
- **Chat:** `AssistantChat` captures the subject at send time and reads the note by ID
  inside the tool call. Only the chat library gets the tool; bulk jobs do not. Nothing is
  written to the stored turn.
- **Answer before reveal:** the tool includes the rendered answer even when the learner has
  not revealed it, matching **Explain this card**. Multiple-choice recognition returns
  options before it is answered and the correct option text afterward.
- **Tests:** unit coverage for the tool schema, result bounds, no-card error, consent-off
  absence, and scope owner isolation; Playwright coverage for the plain-chat read, the
  consent-off absence, and the no-card error.
- **Docs:** ADR 0222; `architecture/assistant.md`, `help/assistant.md`, `testing.md`,
  `PROJECT_BRIEF.md`, and the assistant roadmap.

## Not in this slice

- No auto-attach or per-message context chip.
- No backend chat endpoint, OpenAPI or generated-client change, and no `get_current_card`
  in the external MCP bridge.
- No withholding of the answer before reveal, and no image or occlusion understanding.

## Verification

- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/assistant.test.ts tests/reviewCardScope.test.ts` passes.
- `pnpm workbench:typecheck` passes.
- `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/assistant-chat.spec.ts` passes.
- `pnpm ci:frontend`, `pnpm docs:check`, and the backend documentation test pass.
