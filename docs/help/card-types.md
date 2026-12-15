---
title: "Templates and card types"
summary: "A note type presents a note's content through one or more templates. Each template creates one card type — the presentation shape you review, such as Forward,…"
status: "Active"
date: "2026-11-13"
---

# Templates and card types

A **note type** presents a note's content through one or more **templates**. Each
template creates one **card type** — the presentation shape you review, such as Forward,
Reverse, Cloze, or Multiple Choice. A **card** is one repetition unit of a card type, and
it owns its repetition data: memory state, review history, importance, retention, flags,
burial, and suspension.

Content is rendered from the note's current field values through the template; it is not
copied into the card. Editing a note changes what every one of its cards displays without
touching repetition data.

## Edit card types

**Cards…** opens the floating card-types window. Drag its title bar to move it and resize
it from the bottom-right corner.
Its bottom row holds the card-type selector, **Generate**, and the **Type the answer**
Yes/No toggle; the three-line menu at the left of the template tabs mirrors Anki:

- **Restore to Default** discards your edits to the selected card type.
- **Add Card Type…** copies the selected template and appends it. Saving creates its card
  for every existing note whose fields satisfy it; a card type whose name was removed
  earlier brings its old cards' scheduling back.
- **Rename Card Type…** changes the name only.
- **Remove Card Type…** is refused when only one card type remains. Confirming removes
  that card type's cards from every note; the notes, their other cards, and the review
  history stay. Adding the card type back with the same name restores the dropped cards'
  due dates and FSRS state.
- **Reposition Card Type…** moves it to the position you enter.
- **Copy Info to Clipboard** copies the selected card type's front and back text.
- **Deck Override…(off)** and **Browser Appearance…** are placeholders.

The window splits into two halves — **Template** and **Preview** — and you can drag the
divider to resize them. The Template half has **Front**, **Back**, and **Styling** tabs,
with the field box and insert (+) button at the right of the tab strip. Select a field and
press + to append its token to the active template. The
**Styling** tab shows the app default stylesheet read-only; every card uses it, and CSS
saved for this card type is applied after the default, so template rules override
equal-specificity defaults. The default gives front and back field text the same base size
and sets **User note**/**AI note** blocks to 0.9× that size; change the ratio by editing the
default CSS (or its **Customize** copy). **Customize** copies the default into the editable CSS for this
card type, and **Reset CSS** clears it back to the default. Cards created by the template
inherit its CSS, other card types keep their own styling, and the preview applies it without
changing the app itself. Default selectors use stable `fsrs-*` hooks, so you can target
content without depending on internal module classes. Multiple Choice choice rows inherit
the card's font size and family by default; style `ul` or `label` in this tab to adapt their
font, spacing, or layout. The Preview half
previews the card with **Front** and **Back** tabs;
its ⋯ menu toggles **Fill Empty Fields** (blanks show as field names), **Night Mode**, and
**Add Mobile Class**. The swap icon left of the template tabs cycles between both halves,
preview only, and template only when space is tight.

**Generate** makes the card conditional: choose a field and the card type exists only
while that field has text (this is how Basic (optional reversed card) works). **Type the
answer** marks a basic card type so Review shows a Type the answer input; the comparison
ignores case and repeated whitespace, then you still rate the card yourself. A Cloze
template renders the template's cloze field and appends the note type's Back Extra field
below the revealed text when it is filled (ADR 0106).

A field-based Multiple Choice type discovers its choices from the fields named
`choice_1` … `choice_12` (sorted by number). The template names the correct-answer field;
the hidden `choice_fields` list is informational. Adding or renaming a field to `choice_13`
or higher is refused. The template can also use two generated tokens: `{{choices}}`
renders the choice list and `{{correct_answers}}` the correct letters (`c)`, `c), d)`).
The insert (+) menu offers both, and a **Generated** chip row beneath the editor inserts or
removes them and marks the ones in use; the **?** beside the Front/Back/Styling tabs
opens a legend of fields, special fields, conditionals, and filters, and stays available
on every tab; `{{correct_answers}}` is back-only. The word that
introduces the letters is ordinary template text — the built-in back reads
`Correct answer(s): {{correct_answers}}` — so you can translate or delete it. The built-in
type ships six choice fields and an optional `explanation` field rendered below that line.
A clone may add `choice_7` … `choice_12`. A front without
`{{choices}}` makes a self-graded free-recall card; the label stays and the generated
`a) text` key rows follow on the next line. **Restore Factory Template** in the ⋯ menu
restores the built-in Multiple Choice front/back text without touching your CSS.

## Anki template fields, conditionals, and filters

Templates accept Anki's special fields anywhere a note field is allowed:

| Token | Renders |
|---|---|
| `{{FrontSide}}` | The fully rendered front. Back templates only; on a front it renders nothing. |
| `{{Tags}}` | The note's tags, separated by spaces. |
| `{{Type}}` | The note type's name. |
| `{{Deck}}` | The deck's full path (`Parent::Child`). |
| `{{Subdeck}}` | The last deck-path component. |
| `{{Card}}` | The card type's name (for example `Forward`). |
| `{{CardFlag}}` | `flag0` for no flag, otherwise `flag1` … `flag7`. |
| `{{CardID}}` | The card's ID. Unlike Anki's numeric ID, this is a UUID. |

Conditional sections wrap content that appears only when a field or special field has
text: `{{#Back}}…{{/Back}}` shows the block when Back is not empty, and
`{{^Back}}…{{/Back}}` shows it when Back is empty. Sections nest and must close in
order. On the front they also decide whether that card type creates a card.

Filters transform the field they name:

- `{{text:Field}}` strips HTML, for dictionary and search links.
- `{{hint:Field}}` hides the field behind a **Show hint** link.
- `{{type:Field}}` puts a typed-answer box in the card and compares that field;
  `type:nc:` ignores accents, and `type:ci:` ignores case. Only one typed box is
  allowed per card type, and the answer is still rated by hand. When a template uses
  `{{type:…}}`, it takes over from the **Type the answer** switch.
- `{{furigana:Field}}` renders `Text[Reading]` as ruby; `{{kana:Field}}` shows only the
  reading and `{{kanji:Field}}` shows only the base text.
- `{{tag:Prefix}}` takes the value from the first tag under `Prefix::`. With the tag
  `uworld::system::cardiovascular-system`, `{{tag:uworld::system}}` renders
  `Cardiovascular system`: hyphens and underscores become spaces and the first letter is
  capitalized. It renders nothing when no tag matches, so it is usually wrapped in
  `{{#Tags}}…{{/Tags}}`.

`{{FrontSide}}` is the rendered front, not just the front fields, so it includes the
front's text, filters, and conditionals. It does not replay media. TTS (`{{tts}}`) and
the `{{cloze:…}}` filter are not supported: use the dedicated Cloze note type for cloze
cards. Unknown tokens render nothing and are rejected when you save a template.

Editing a built-in note type copies it into your profile the first time, and your notes
move with the copy.
