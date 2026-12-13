---
title: "Copy the whole Review card"
summary: "Alt+C (or Ctrl+Alt+C) copies the whole Review card as plain text, drops a repeated front, and reports Card copied; Alt+C avoids the Windows AltGr conflict."
status: "Delivered"
date: "2026-12-03"
---

# Copy the whole Review card

## Objective

Make **Ctrl/Cmd+Alt+C** copy what the user expects from Review: the whole card,
not one clicked side. The stock Basic back repeats the front through `{{n}}`,
so the copied text must not repeat the question. The chord also did nothing on
Windows, where the desktop webview reports Ctrl+Alt as AltGraph.

## Changes

- **Shortcut model:** `panels/review/reviewShortcuts.ts` gains
  `resolveReviewCopyShortcut`. It accepts **Alt+C** and Ctrl/Cmd+Alt+C by `key`
  or by the physical `code` (`KeyC`), rejects repeats, composition, Shift, and
  prevented events, and lets text inputs, dialogs, and menus keep the chord.
  Alt+C is the working chord because Windows/WebView2 consumes Ctrl+Alt+C
  before the page sees it. AltGraph is deliberately not a rejection; excluding
  text targets keeps real AltGr characters working in the typed-answer input.
- **Copy text:** new `panels/review/reviewCopy.ts` builds plain text from
  `item.content` (never the DOM, which unmounts the front once revealed). It
  converts the rendered question and answer with `htmlToText`, turns the
  `<hr id=answer>` marker into a break, normalizes CRLF/NBSP, and strips only a
  complete leading repeat of the front from the answer. Later legitimate
  repeats survive. Multiple-choice cards add lettered options and, once
  answered, the correct choices; free-recall multiple choice adds no options.
- **Clipboard and feedback:** `copyTextToClipboard` copies through a hidden
  textarea and `execCommand("copy")` first (keeping the keydown's user
  activation), restoring focus and selection; the panel falls back to
  `navigator.clipboard.writeText`. Success or failure emits
  `status.hint` (`Card copied`).
- **Review panel:** the copy effect uses the resolver and builder; the
  last-clicked-side ref and its `onPointerDown` recording are removed.
  `data-card-side` markers stay for pronunciation. The effect also copies a
  peeked past card from its history-trail snapshot, so a previously graded
  card can be copied without leaving the comparison.
- **Settings and help:** the shortcut row is **Copy card contents**; the
  Review and keyboard-shortcut help describe whole-card copy, repeat removal,
  and the multiple-choice behavior.

## No schema, API, or scheduler change

Presentation and clipboard behavior only.

## Verification

- `apps/workbench/tests/reviewCopy.test.ts` covers the Basic repeat, trailing
  source, occlusion header repeat, partial prefixes, later repeats, entity and
  CRLF normalization, empty sides, and multiple choice answered/unanswered, plus
  the history-trail snapshot builder.
- `apps/workbench/tests/reviewShortcuts.test.ts` covers the physical-key
  fallback, AltGraph acceptance, rejected modifiers/composition, and kept
  targets; `keyboardShortcuts.test.ts` covers the new label.
- `e2e/review-action-bar.spec.ts` reads the clipboard after the chord and
  asserts the front appears once followed by the answer, plus the status hint;
  `e2e/review-history.spec.ts` copies a peeked past card.
- `pnpm workbench:typecheck`, the targeted Vitest files, `pnpm workbench:build`,
  the targeted Playwright spec, and the documentation gate pass.
