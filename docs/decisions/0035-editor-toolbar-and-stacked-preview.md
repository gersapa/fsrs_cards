---
title: "0035 — Editor toolbar and stacked card preview"
summary: "The Notes editor offered only Fields…, Cards…, Cloze, and Clear field above the fields, and its preview showed one side at a time behind Front/Back buttons.…"
status: "Accepted"
date: "2026-11-01"
---

# 0035 — Editor toolbar and stacked card preview

- **Status:** Accepted
- **Date:** 2026-11-01
- **Amended:** 2026-11-04 — fields render Markdown and a sanitized safe-HTML subset, and the
  formatting toolbar is active (ADR 0058); the plain-text limitation and follow-up are
  superseded.
- **Amended:** 2026-11-10 — the stacked-preview clause is superseded by the tabbed preview
  (ADR 0113); the toolbar, Preview window, top-bar, toggle, and action placement stand.
- **Vocabulary:** follows ADR 0031.

## Context

The Notes editor offered only Fields…, Cards…, Cloze, and Clear field above the
fields, and its preview showed one side at a time behind Front/Back buttons. Users asked
for the basic editing menu that Anki (and note-taking apps) place above the fields, for
an explicit Preview action, for larger hit targets, and for a preview that shows the
front and back at once — because a field called “front” may be reversed by a template
and must not be confused with the card's front.

Fields remain plain text (ADR 0029); this ADR does not introduce HTML storage.

## Decision

### Toolbar

A three-row toolbar sits above the fields:

1. **Actions and style:** Fields…, Cards…, Type settings (opens note-type management),
   Preview; editing font and size (read-only here; configured per field in Fields…);
   Bold, Italic, Underline, Strikethrough.
2. **Paragraph and insert:** alignment buttons; Insert image, Insert link, horizontal
   rule, bulleted and numbered lists, indent/outdent, ™, abbreviation, math, HTML source;
   Cloze and its ordinal for cloze types.
3. **Status:** Clear field and the focused-field hint.

Field editors start one line tall and grow with their content (no fixed rows, nothing
hidden); every field starts at the same height. Each field header carries a small × to
the left of the HTML-source icon; it appears on hover or focus and clears that field. The Tags input sits in a fixed bar above
the bottom actions, separated by a light border, so it stays visible while the field list
scrolls.

**Functional now (plain text):** Fields…, Cards…, Type settings, Preview, Clear field,
Cloze insertion, bulleted/numbered lists, indent/outdent, horizontal rule, ™.

**Pending (disabled with explanatory titles):** bold, italic, underline, strikethrough,
alignment, text/highlight color, clear formatting, insert image, insert link,
abbreviation, math, HTML source. They need a rich-text rendering decision; fields are
currently validated and rendered as plain text. The buttons are present so the set is
complete and the layout can be refined (the user will reorganize it later).

Icon hit targets are 32px with 14px glyphs (about 120% of the previous size).

### Preview

- **Stacked preview:** the left pane shows **Front of the Card** above a small visible
  separator band, then **Back of the Card**, which takes the remaining height. The
  Front/Back buttons are gone. The long titles avoid confusion with fields named
  `front`/`back` that a template may reverse. There is no note-type kicker above the
  blocks (the Type control already shows it); an empty side is marked by a small
  **Empty** flag on the right of that block's title row, and nothing is written inside the
  block. The blocks split 30/70 by default; a horizontal divider between them is
  draggable and keyboard-adjustable (arrow keys, 15–80%) and the split is remembered per
  browser profile (`fsrs-cards.notes.preview-split.v1`).
- **Preview button:** opens a Preview window that reproduces the review card face exactly
  (question, multiple-choice options, Show answer, answer block, in the review styling),
  including the four response buttons (Again/Hard/Good/Easy) once the answer is shown —
  they only reset the preview and record nothing. Card tabs appear when the note
  generates several cards, and each tab starts unrevealed; Close ends the preview.
  The preview lists exactly the cards the note will generate: a template whose
  `requires_field` is blank shows no tab, matching the server's card generation.
- **Top bar order:** Note type, Card type, Deck, a separator, then the pane-layout (swap)
  icon at the right. The bar spans the whole create/edit work area — the preview and the
  editor alike — from its left edge to its right edge, and the swap icon never hides it.
  The three controls share that width evenly and are 120–250px wide: they shrink with the
  panel and wrap onto another line only once they hit the minimum. The pane toggle keeps
  the right corner level with the first row of controls. Retention and Priority are
  no longer in the top bar. Card type is a compact
  selector over the cards the note generates (Forward, Reverse, Cloze 1…); it drives the
  preview and replaces the old card tabs in the preview pane. Each of Note type, Card
  type, and Deck carries a small ⋯ menu: Fields…, Card types…, and New deck… respectively,
  so the toolbar no longer duplicates Fields…/Cards… and the form no longer carries an
  add-deck box.
- **Two-state preview toggle:** the swap icon switches between **editor with two areas**
  (preview plus editor) and **editor only**; there is no preview-only state. The Note
  type, Card type, and Deck controls stay available in both states.
- **Action placement:** Open note…, New note, Preview, Save, Cancel (and Delete note when
  editing) sit in a right-aligned row pinned to the bottom border of the editor area, not
  in the top bar. At the left end of that row, read-only status text shows
  `Retention: Inherit` (or `90%`, or `Mixed`) and `Priority: Very high`, in the blue focus
  token for contrast. A ⋯ button immediately left of that text opens one menu that sets
  both values (Retention choices, then Priority choices). The status text, the ⋯ button,
  and the action buttons share one 32px row so their centers align. Open note… is a searchable window; New deck… is a small window. The
  Draft/Saved pill is gone.
- Multiple-choice options appear under the front and the correct answer under the back.

## Consequences

- No API, schema, or layout change.
- Tests cover the stacked preview headings and Empty flags, the draggable and remembered
  split, the review-style Preview window with card tabs and response buttons, the pinned
  action row with the Open note window, field collapse, and the plain-text insertions.
- Reaching parity with Anki's formatting requires a follow-up decision: the recommended
  path is a Markdown subset (storage stays plain text, rendering through the existing
  `react-markdown`/`remark-gfm` stack with no raw HTML), which would make bold, italic,
  strikethrough, lists, links, and image-by-URL functional. Underline, color, per-range
  font and alignment have no GFM equivalent and would need a richer model or stay out.
