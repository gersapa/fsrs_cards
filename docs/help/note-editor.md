---
title: "The note editor"
summary: "The Notes panel is a create/edit window, not a library list."
status: "Active"
date: "2026-11-13"
---

# The note editor

The Notes panel is a create/edit window, not a library list.

- **Top bar:** the note type picker, the card type selector, the deck, a separator, and
  the pane-layout icon. The bar runs the full width of the work area, above both the
  preview and the editor, and the swap icon toggles the preview without hiding it. Each of
  the first three controls has a ⋯ menu that opens Fields…, Card types…, or the New deck
  window. The footer's **Card properties** menu reaches the same note type, card type, and
  deck choices along with retention and importance.
  Changing type keeps a separate draft for each type: fields map positionally (field 2 to
  field 2, and so on), typed values survive switching away and back, and the change is
  applied when you save. A new note may switch between every type. A saved note may change
  from any type to Multiple Choice (with a warning about the positional map), but a
  Multiple Choice note cannot change to another family; a single-answer MC note may move to
  a multi-answer clone, not the reverse. Choosing a refused target explains the rule in a
  message and leaves the note's current type selected. Warning text lists values with no
  matching position before you confirm. Type and Deck are available in both new and edit
  modes.
- **Footer card controls:** three icons sit beside the retention/importance status. The
  **flag** shows the flag of the card currently selected by the
  **Card type** control. A left click opens the Red, Orange, Green, Blue,
  Yellow, White, and No flag palette; **F** does the same when focus is not in a field,
  and **Alt+F** works while you are typing. A right click clears the flag. In the palette,
  Left and Right move, and **F** advances to the next choice; **Space** or **Enter**
  applies the highlighted choice, and **Escape** cancels; clicking a color commits at
  once. Changing **Card type** moves the flag target to that card. A new note, or a
  card that has not been saved yet, shows the control disabled with a save-first hint.
  Flagging a card does not change the note's
  content or mark the editor dirty. The **sliders** icon opens **Card properties** and the
  **⋮** icon opens **Card actions** (both described under Bottom actions); **P** and **M**
  open them, or **Alt+P** and **Alt+M** while a field has focus. **S** opens the card's
  **Card info** (Alt+S while typing). The same trio and keys
  are in the Browser's embedded editor and its floating editor window.
- **Preview (left):** the selected generated card with **Front** and **Back** tabs. Front
  is selected whenever a card is opened; the face you choose stays while you edit and
  save, and opening another card (New, a different note, Card type, or Note type) starts
  on Front again. The Back tab shows only what the note type's back template renders.
  The stock Basic back templates start with `{{FrontSide}}`, which repeats the question,
  then the answer and the note's `source` after a blank line; remove `{{FrontSide}}` to
  show only the answer. Multiple Choice shows
  the revealed result, and Image Occlusion shows the unmasked image. The pane applies the
  app default stylesheet (ADR 0247) and then the card type's template CSS, so template rules
  override equal-specificity defaults. An empty front or back says so in place of its
  content.
  The **Card type** selector in the top bar switches between the cards the note generates.
  The **Preview** button opens a non-modal floating window over the workbench. The card is
  shown at its real review size — it is never scaled down; text wraps to the window and
  the card face scrolls when it is taller than the window. The window opens at 80% of the
  app window and can be dragged by its title bar and resized from the corner, but never
  grows past 80% of the current window. It remembers its position and size per profile, so
  it can stay beside the editor on a large screen. The card tabs stay at the top; the four
  rating buttons (or **Show answer**) and the window's **Close** stay fixed at the bottom
  while the card scrolls. It looks exactly like the card during review: the question
  side, the template's answer block, and ratings that only reset the preview (nothing is
  recorded). **Esc**, ×, and Close dismiss it. The card text starts at the size set in
  **Settings → Appearance → Card text size**; **Ctrl/Cmd + +**, **Ctrl/Cmd + -**, and
  **Ctrl/Cmd + wheel** adjust it, and **Ctrl/Cmd + 0** resets it. A card with no
  template CSS starts left aligned, and its Front and Back first lines share the
  card origin; the note type's own CSS can override that.
- **Bottom actions:** Open…, New, Save, Cancel (plus Delete note when
  editing) sit at the right edge of the editor's bottom bar. **Ctrl/Cmd+S** saves
  the open note from anywhere in the editor; **Ctrl/Cmd+W** runs the same close
  path as Cancel, including the unsaved-changes confirmation. An editor opened from
  Review closes back to that Review card, even from a detached editor window. Save always
  responds: if the
  note cannot be saved it reports what is missing (for example choose a deck, or mark a
  correct Multiple Choice answer). On its left, read-only blue
  status text shows the current retention (Inherit, a percentage, or Mixed) and importance
  label. The **sliders** button beside it is **Card properties**, one keyboard-navigable menu:
  it opens with no item focused; the first Down selects the current importance tier (the
  profile default when the note has none), and the first Up selects Deck. After that,
  Up/Down move between sections (wrapping from Importance to Deck), Left/Right stay inside
  the focused row, Home/End jump to the first or last section, Enter or Space chooses, and
  Escape closes it and returns focus to the button. **Importance** leads with **a**,
  **b**, and **c** in one row and a legend of the
  profile's labels and weights (higher weights rank first); the current tier is marked,
  and a note without a tier says which profile default applies. **Retention** follows with
  the profile's percentage options and **Inherit** at the end. **Note type**, **Card
  type**, and **Deck** come last. Opening one of those three pickers returns to the menu
  on that row when the picker or dialog closes, whether you choose a value or cancel.
  **Note type** opens the same searchable picker as the top bar. **Deck** opens a
  searchable list of deck paths with the current deck marked and a **New deck…** action;
  the chosen deck is a draft change saved with the note. **Card type** lists the note's
  generated cards to choose which one the preview shows, with **Edit templates…** opening
  the Cards… window; the preview choice applies immediately and is not saved. The menu
  warns when sibling cards override the note (“N of M cards override this note”).
  Retention, importance, note type, and deck are draft changes applied by **Save**.
  The **⋮** button opens the same tabbed **Card actions** dialog as Review, with **Card**,
  **Note**, **Deck**, and **Media** tabs, for the card the preview shows. Opening focuses the
  Card tab. **Card** holds **Undo grade** (disabled here because there is no live review
  queue), **Bury card**/**Bury until tomorrow (buried)**, **Skip…** (disabled with a live
  review hint), **Reset card to new**, **Reschedule…**, **Suspend
  card**/**Unsuspend card**, **Review history** (also Alt+H), **Copy card ID**, Assistant,
  and **Delete card**; **Note** holds **Edit note**, **Mark note**/**Unmark note**,
  **Bury note**, **Suspend note**/**Unsuspend note**, **Create copy**, **Copy note GUID**,
  and **Delete note**. **Deck** opens the current deck's options window, and **Media**
  keeps the disabled audio placeholders. Up/Down move between enabled entries, Left/Right
  switch tabs on the tab strip, and Escape closes the menu and returns focus to the button.
  Bury, suspend, reschedule, reset, and delete apply immediately and report in the notice
  above the editor; reset, delete card, and delete note ask for a second click on the
  same entry. Copying the card ID or note GUID writes to the clipboard without changing the
  note. None of these actions marks the note dirty; deleting removes the note and its
  cards just like the top bar's delete. Read-only **Card info** stays on **S** / **Alt+S**
  rather than in the menu.
  Open… opens a searchable window. Preview sits at the end of the tags row and opens the
  review-style card window.
- **Editor (right):** the note-type fields (each starts one line tall and grows with its
  text; hover a field to reveal its small × clear button), including the Multiple Choice
  choice fields `choice_1`…`choice_12` (the built-in ships six; `choice_1` and `choice_2`
  are required, the rest optional). Each
  field header starts with a correct-answer radio before the count, ×, and source buttons:
  it is active on `choice_1`…`choice_12` (one group for the single-answer type and
  independent toggles for a multi-answer clone) and disabled on every other field. The
  radio stores the letter for the field number (`choice_5` = e). Opening an editor puts
  the caret at the end of the first field you can type in. **Tab** moves from a field's
  text to the next field and **Shift+Tab** to the previous; a field visited for the first
  time takes the caret at its end, and returning to it restores the caret you left there.
  A collapsed field's label is its stop instead, and the per-field header controls
  (correct-answer radio, count, ×, `<>`) are skipped. At the first or last field, Tab
  continues into the surrounding form. A fixed
  Tags bar sits above the bottom actions. When suggested tags are available, a second row
  of `+` chips appears below the Tags input; clicking one appends it, and tags already in
  the input (including saved tags) are hidden. The row is capped at about two lines and
  scrolls. Turn the chips off in Settings → Assistant & automation → **Note editor tag
  suggestions**. Separate tags with commas; each tag may be up to 512 characters, and a note
  may carry at most 1,000 tags totaling 64 KiB. Use `::` for nested tags. Typed-answer cards
  show their input in Review; cloze
  `{{c1::text::hint}}` shows `[hint]` on the question. A filled **back_extra** field
  follows the revealed cloze on the answer; the Cloze toolbar only inserts deletions into
  the cloze text field, because deletions elsewhere never generate cards. Typing
  `==answer|hint==` in the front or cloze field converts it to the native marker and
  switches a new note to Cloze when it is safe; `question::answer` splits into the first
  two fields on paste or save. See [Capture shortcuts](capture-shortcuts.md).
  Deleting a note moves it to the Recycle Bin instead of removing it; use the Recycle Bin activity to restore or permanently delete it.

Multiple Choice templates can place the generated `{{choices}}` and `{{correct_answers}}`
tokens. The text before the letters is template text, so the built-in back shows
`Correct answer(s): c)` or `Correct answer(s): c), d)`; the optional `explanation` field
renders below it. Previews show authored choice order; in Review, selecting a choice only
marks it, and **Show answer** submits it and reveals the back with green correct rows, red
selected-wrong rows, and the correct letters. A card with one correct answer uses radio
buttons; a card with several uses checkboxes, even when the note type accepts multiple
correct answers. Choice rows keep the radio/checkbox, letter,
and text on one line on the card background, with long text wrapping under the text; the
Preview window's Show answer reveals the back without requiring a selection. A template
whose front has no `{{choices}}` becomes a self-graded free-recall card: the template's
label stays and the generated `a) text` key rows follow on the next line; rating records no
correctness.

Above the fields is the editing toolbar: Fields…, Cards…, Type settings, Preview, then
style, paragraph, and insert groups. An Image Occlusion note replaces the field list with
a native-Anki-style canvas, and the toolbar gains two adjacent buttons at the right of its
first row: the blue dashboard **Toggle Mask Editor** (`Ctrl+Alt+Shift+M`) and the
table-refresh **Reset Image Occlusion**. The mask toolbar's **?** opens this guide. The
mask editor is shown by default; toggling it
off shows the **Header**, **Back Extra**, and **Comments** fields in the normal editor
(the occlusion and image fields stay hidden), so the formatting tools, focus, and image
insertion work there. The left rail holds **Select** (S), **Rectangle** (R), **Ellipse**
(E), **Polygon** (P), **Text** (T), and **Fill** (C). The mask toolbar holds the mode
dropdown (Hide All/Guess One, Hide One/Guess One, Hide All/Reveal All), undo/redo, zoom
out/in/reset, the eye (translucency), delete, duplicate, group, ungroup, select all, and
alignment. A new shape is selected immediately with eight resize handles: drag the shape to
move it, drag a handle to resize, drag the round handle above it to rotate (hold Shift to
snap to 15°), **Delete** removes it, `D` duplicates, `G`/`U` group/ungroup, and `A` selects
all. Zoom with the magnifier buttons, `[`/`]`, or Ctrl/Cmd+wheel (wheel and Space-drag pan);
`F` resets the zoom. Clicking a grouped mask selects the whole group. The canvas fills the
available editor height; the image is fitted into it at 100% (a tall image uses the full
height) and masks use Anki's pale-yellow fill with a thin dark border. The eye switches
every mask between opaque and 40% translucent. **Fill** opens a colour popover with basic,
custom, native, and screen-pick controls; click a mask to recolour it (or its group), and
new masks still start pale yellow. **Text** creates a white box with black Arial text,
initially "text"; it can be edited, moved, resized, and rotated and never creates a card.
Press Enter for a new line, Ctrl/Cmd+Enter or click away to commit, and Escape to cancel.
**Reset Image Occlusion** asks for confirmation, clears every mask and annotation, and
returns to the image picker when you are adding a note (an existing note keeps its image);
it is disabled until an image is loaded. Paste a PNG, JPEG, WebP, or SVG anywhere in the
editor, or drop one on the canvas, to set or replace the image. Each mask or grouped set becomes
one card, and the occlusion and image fields cannot be deleted in Fields…. For
other types, bold, italic, strikethrough, underline, highlight,
colour, alignment, bullet/numbered lists, links and images insert Markdown or the safe
tags; indent/outdent, horizontal rule, ™ and Cloze also work. **Insert media** offers two
choices: **Choose from media library…** inserts an existing image, video, or audio item
inline, and **Upload from this device…** adds a new file (an image PNG, JPEG, WebP, or SVG
up to 10 MB, an MP4 video up to 250 MB, or supported audio up to 80 MB). Files can also be
pasted or dropped onto a field. Pasting a diagram copied from a rendered explanation keeps
its SVG as an image, so the field stores a normal `![diagram](media:<uuid>)` reference. The
reference renders an inline image, a video player, or an audio player. A paste of rich HTML
from ChatGPT or Obsidian keeps its basic formatting: headings, emphasis, lists, links,
blockquotes, code, simple tables, and the safe inline tags become Markdown; KaTeX and
MathJax formulas become LaTeX. Obsidian-style `$...$` that clearly looks like math is
normalized to `\(...\)` on paste, while prices such as `$5 and $10` are left alone.
Math renders from the delimiters described under **Formulas** below; the toolbar has no
math-insert action, and abbreviation remains unavailable. The `<>` button on a field
header toggles the raw Markdown source for that field. Field headers collapse with their
chevron. A field named like a user note or AI note keeps its field block and header
tinted with the role accent, matching the block the card face shows.

**Link selection to media** turns text into a link to an image, video, or audio file in the
library, which is handy in an explanation or Back Extra field. Select the words in the
field, click the media-link button (next to **Insert link**), search the picker, choose an
item, and click **Link**. The selection becomes `[your words](media:<uuid>)`; this is one
undoable edit.
In the live preview and in Review, clicking that text opens the image in a floating window
that you can move and resize; Escape or × closes it. An image opens fitted to fill the
window in whichever direction reaches an edge first (small images scale up); the percentage
is relative to natural pixels, so 100% is actual size. Use the −/+ toolbar, Ctrl/Cmd+wheel,
or Ctrl/Cmd + plus/minus to zoom, reset with **Fit** or Ctrl/Cmd+0, drag to pan when zoomed,
and double-click to cycle fit → 100% → 150% → 200% around the clicked point; pinch works on a touch screen.
The image is not downloaded or shown until the link is clicked, so the explanation stays
compact.

## Editing appearance

The field editor draws a 2 px text caret in the theme's text colour, and selected text
uses the theme's accent tint. Native fields, such as Tags and search boxes, use the same
caret colour at their platform width.

## Rendered links

The field editor shows a complete inline link as its label, in the card-link style (accent
colour, underlined), with the brackets and target hidden:

```text
A 27-year-old man comes          (the stored text is [man](media:<uuid>))
```

- Click the label to put the caret in it and edit the words in place; the target stays
  hidden.
- Delete the words down to nothing, or press Backspace/Delete next to the rendered link,
  and the whole link is removed, not just part of its Markdown.
- The `<>` button on the field header shows that field's raw Markdown, including the
  target, so you can edit or copy it. Press it again to go back to the rendered view. It
  is a view switch: the stored text, the preview, and the dirty state do not change.
- Ctrl/Cmd+click a rendered `media:` link to open its image in the floating viewer.
- Images, bold, lists, and other Markdown still appear as source; only complete inline
  links are rendered. Fast Add (the quick note window) continues to show raw Markdown.

Card faces, Review, and the live preview behave as before: external links open outside the
app, and `media:` links open the image in a floating window.

## Undo and redo

Undo (`↶`) and redo (`↷`) sit at the left of the editing toolbar. They cover the **field
text of the open draft**: typing, paste/drop, formatting, links, image insertion, cloze,
clear-field, and Multiple Choice correct-answer marks. Tags, deck, note type, retention,
and importance are not in that history; neither is the previewed card face, which is a
preview choice rather than saved content.

- While a field is focused, `Ctrl+Z` undoes and `Ctrl+Shift+Z` or `Ctrl+Y` redoes. The
  Tags input and dialog fields keep their own undo.
- A burst of typing is one undo step (about 0.7 seconds of continuous typing); each
  toolbar action is its own step.
- The buttons are disabled at the ends of the history and while saving. Opening or
  creating another note, changing the note type or field list, and saving clear it.
- The Image Occlusion canvas has its own undo/redo in the mask toolbar; the field buttons
  are disabled while the mask editor is visible.
- Inline actions leave surrounding spaces alone. If a double-click selects `beta ` and you
  apply Bold or a link, the result is `**beta** ` or `[beta](media:<uuid>) ` with the
  space kept.

Fields are stored as raw Markdown text. Card faces render **bold**, *italic*, ~~strike~~,
`code`, lists, links and images, plus these safe tags: `<u>`, `<mark>`, `<sub>`, `<sup>`,
and `<span class="c-red">`-style colours (`c-red`, `c-green`, `c-blue`, `c-amber`,
`c-muted`, `hl-red`, `hl-orange`, `hl-yellow`, `hl-green`, `hl-blue`). The five
highlight classes are soft tints: red/pink, orange, yellow, light green, and light
blue. Selecting rendered text in Review or a document preview and right-clicking can also
apply bold, italic, underline, strikethrough, superscript, subscript, and these highlights
in place (ADR 0265, ADR 0271). The same selection menu shows a grid of common study
symbols below the highlights (`↑ ↓ → ← ± × ÷ ≈ ≠ ≤ ≥ ° µ Δ α β ✓ ✗`); clicking one replaces
the selected text with that symbol. A plain click on rendered card or document preview
text places only a bare caret; right-clicking that caret opens a symbols-only palette so
a symbol can be inserted at that point without replacing text. While the caret is
active, typing (including Space) inserts text at the caret, Backspace and Delete
remove the adjacent rendered character, Ctrl+Backspace and Ctrl+Delete remove the
adjacent word, and Escape deactivates the caret (clicks on links, media, math,
code, or ambiguous text place no caret; formatting appears only for a selection).
Ctrl+Z undoes and Ctrl+Shift+Z or Ctrl+Y redoes inline edits — typing, deletion,
symbol insertion, and selection formatting/replacement — for the current
card/document session while the caret is active; history is not kept across
reloads. The Notes and Document editor toolbars also have
Superscript (`x²`) and Subscript (`x₂`) buttons beside Bold/Underline. Wrap a block in
`<div class="align-center">` (also `align-left`, `align-right`, `align-justify`) with a
blank line before and after the inner text. On card faces, external links open outside the
app; a link whose target is `media:<uuid>` opens the media in a floating window instead.
The field editor renders links as their labels; use its `<>` source toggle to edit the raw
target. Remote images must use an `https://` URL; uploaded media uses a `media:` reference
that points at the local media store (see [Media](media.md)). If text should stay literal,
escape Markdown characters with `\` and write angle brackets as `&lt;` and `&gt;`.

## Formulas

Card faces render LaTeX with KaTeX. Use `\(...\)` for inline math and `\[...\]` for
display math; `$$...$$` also works, displaying when it starts its own block. Type or paste
the delimiters directly — formulas copied from ChatGPT already use them; a doubled
backslash such as `\\[ ... \\]` also works. A `\[...\]` formula renders as a display
block even when it starts mid-sentence: the preview lifts it onto its own lines, while
code spans and fenced code keep the delimiters literal. Single dollars are not math when
stored, so
`$5-$10` remains a price; a pasted `$...$` that clearly looks like math is normalized to
`\(...\)` on the way in. A formula KaTeX cannot parse shows in red in place. The field keeps the raw
source (use `<>` to edit it), while the preview and Review show the rendered formula.

## Diagrams

Write a fenced code block whose language is `mermaid` — three backticks, then
`mermaid`, the diagram source, and a closing fence. The live preview, the Preview
window, Review/repetitions, and the document Preview render it as an SVG diagram,
using the light or dark Mermaid theme that matches the app theme. The field keeps
the fence and source verbatim; edit them with `<>` or in the field. If Mermaid
cannot parse the source, the card shows the original code block plus a short
error line instead of the diagram. Diagram links open outside the app like other
card links.

**Fields…** edits the note type's field list and each field's description, font, size,
and options. **Cards…** edits the templates that create the note type's card types.

Retention and importance apply to every card the note generates. The note importance is
the default for all sibling cards, while a card-level override in Review or Browse wins
for that card. Note type, deck, retention, and importance are drafts until **Save**;
choosing a previewed card face only changes the preview. Saving content never changes a
card's FSRS memory state.
