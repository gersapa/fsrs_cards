# The note editor

The Notes panel is a create/edit window, not a library list.

- **Top bar:** the note type picker, the card type selector, the deck, a separator, and
  the pane-layout icon. In split view the controls align with the editor column; when you
  collapse the preview with the swap icon they stay available on the full-width bar. The
  swap icon toggles between the two-area view and the editor only. Each of the
  first three controls has a ⋯ menu that opens Fields…, Card types…, or the New deck
  window.
  Choosing a different type while editing an existing note converts it: fields with the
  same name keep their values and the note's cards are rebuilt from the new templates.
  If the two note types have a different number of fields, a warning names the values
  that will be lost and asks you to confirm first. Type and Deck are available in both
  new and edit modes.
- **Preview (left):** the selected generated card, stacked as **Front of the Card** and
  **Back of the Card** (the back takes the remaining space; a small band separates them).
  An empty side shows a small **Empty** flag at the right of its title row. The split
  starts at 30/70; drag the divider (or focus it and use the arrow keys) to change it, and
  the workbench remembers it in this browser profile.
  The **Card type** selector in the top bar switches between the cards the note generates.
  The **Preview** button opens
  a window that looks exactly like the card during review: question, options, Show answer,
  the answer block, and the four response buttons (They only reset the preview; nothing is
  recorded). Card tabs and Close are included.
- **Bottom actions:** Open note…, New note, Preview, Save, Cancel (plus Delete note when
  editing) sit at the right edge of the editor's bottom bar. On its left, read-only blue
  status text shows the current retention (Inherit, a percentage, or Mixed) and priority
  label; the ⋯ button beside it sets both. Open note… opens a searchable window and Preview opens the review-style card
  window.
- **Editor (right):** the note-type fields (each starts one line tall and grows with its
  text; hover a field to reveal its small × clear button), multiple-choice options, and a
  fixed Tags bar above the bottom actions.

Above the fields is the editing toolbar: Fields…, Cards…, Type settings, Preview, then
style, paragraph, and insert groups. Plain-text insertions (lists, indent/outdent,
horizontal rule, ™, Cloze) work today; rich text, images, links, math, and HTML are shown
but disabled. Field headers collapse with their chevron.

**Fields…** edits the note type's field list and each field's description, font, size,
and options. **Cards…** edits the templates that create the note type's card types.

Retention and Priority apply to every card the note generates. Saving content never
changes a card's FSRS memory state.
