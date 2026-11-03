# The note editor

The Notes panel is a create/edit window, not a library list.

- **Top bar:** the note type picker, the card type selector, the deck, a separator, and
  the pane-layout icon. The bar runs the full width of the work area, above both the
  preview and the editor, and the swap icon toggles the preview without hiding it. Each of
  the first three controls has a ⋯ menu that opens Fields…, Card types…, or the New deck
  window.
  Changing type keeps a separate draft for each type: fields map positionally (field 2 to
  field 2, and so on), typed values survive switching away and back, and the change is
  applied when you save. A new note may switch between every type. A saved note may change
  from any type to Multiple Choice (with a warning about the positional map), but a
  Multiple Choice note cannot change to another family; a single-answer MC note may move to
  a multi-answer clone, not the reverse. Warning text lists values with no matching
  position before you confirm. Type and Deck are available in both new and edit modes.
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
- **Bottom actions:** Open…, New, Save, Cancel (plus Delete note when
  editing) sit at the right edge of the editor's bottom bar. On its left, read-only blue
  status text shows the current retention (Inherit, a percentage, or Mixed) and priority
  label; the ⋯ button beside it sets both. Open… opens a searchable window. Preview sits
  at the end of the tags row and opens the review-style card window.
- **Editor (right):** the note-type fields (each starts one line tall and grows with its
  text; hover a field to reveal its small × clear button), the Multiple Choice choice grid
  (rows A–H; choices 1 and 2 required, 3–8 optional; radio-only correct controls, one group
  for the single-answer type and independent toggles for a multi-answer clone), and a fixed
  Tags bar above the bottom actions. Typed-answer cards show their input in Review; cloze
  `{{c1::text::hint}}` shows `[hint]` on the question.

Above the fields is the editing toolbar: Fields…, Cards…, Type settings, Preview, then
style, paragraph, and insert groups. Plain-text insertions (lists, indent/outdent,
horizontal rule, ™, Cloze) work today; rich text, images, links, math, and HTML are shown
but disabled. Field headers collapse with their chevron.

**Fields…** edits the note type's field list and each field's description, font, size,
and options. **Cards…** edits the templates that create the note type's card types.

Retention and Priority apply to every card the note generates. Saving content never
changes a card's FSRS memory state.
