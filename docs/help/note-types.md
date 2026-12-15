---
title: "Note types"
summary: "A note is the content you author: one value per field. Its note type is the schema — the fields and one or more templates. Each template creates one card type…"
status: "Active"
date: "2026-11-13"
---

# Note types

A **note** is the content you author: one value per field. Its **note type** is the
schema — the fields and one or more templates. Each template creates one **card type**
(Forward, Reverse, Cloze…), and each **card** is one repetition unit of a card type that
owns its own repetition data.

## Pick a note type

Click the **Type** control above the editor. The Choose Note Type window filters the
list by name or field, and Choose applies the selection. A new note may switch freely. A
saved note changes type on Save: fields map positionally, the editor keeps a per-type draft
so switching away and back restores values. A refused target (Image Occlusion to or from
another family, Multiple Choice to another family, or multi- to single-answer MC) stays
selectable; choosing it opens a message explaining the rule and leaves the note's current
type selected, so you can try another type or cancel.

## The Note types activity

The activity bar's **Note types** item opens its sidebar; choose **Open Note Types panel**
for a filterable list of note types and Fields / Templates / Options tabs for the selected
type. It is the same editing surface as the dialogs in the Notes panel. The list scrolls
when it is long, and the divider beside it can be dragged to make the list wider; the width
is remembered in this browser. While a **Fields**, **Templates**, or **Options** tab has
focus, **Ctrl/Cmd+S** saves the note type. In the dialog or detached-window
version, **Ctrl/Cmd+W** closes it like its Close button and asks before
discarding unsaved changes.

The ☰ menu holds **Clone…**, **Rename…**, **Delete…**, a divider, **Export…**, **Import…**,
another divider, and **Restore…**.

- **Clone…** copies the selected type and opens a name window prefilled with
  `<Name> (copy)`. Fields and card templates are copied; notes are not.
- **Rename…** changes the display name. Saved notes keep their content.
- **Delete…** warns first. It is refused while any saved note still uses the type; in that
  case the dialog shows the count and disables Delete. Notes you deleted keep their review
  history, so a type that only those notes reference is hidden for your profile instead of
  erased. A hidden type keeps its name reserved; renaming or cloning to that name shows
  why and asks you to reuse it explicitly. Permanently deleting its notes in the Recycle
  Bin removes the hidden type and frees the name. Deleting a built-in also only hides it
  for your profile.
- **Restore…** lists the default types, including hidden ones, with a Hidden, Modified, or
  Default status. Restoring a default makes it visible again and resets your name, LaTeX,
  multi-answer, and Fast Add overrides. Customized copies and their notes are not changed;
  if a copy already uses the name, the restored type is named `<Name> (restored)`.

## Export and import a note type

**Export…** writes the selected note type to one `.fsznt` file (JSON text; `.json` is also
accepted on import). The suggested file name is
`YYYYMMDD_<note type>_<profile>.fsznt`, for example
`20261112_Uworld Qbank_Default.fsznt`; the profile segment is the active local profile
(or `default` in a browser). The desktop app opens a Save As dialog so you choose the folder
and can change the file name; Chromium browsers show the same picker; other browsers use
their normal download flow. After saving, the status bar reports the folder when the app
knows it (desktop), otherwise the saved file name and your browser's download location.
The file carries the fields and their settings, every card type
(front/back, styling CSS, generate-when field, typed answer, Cloze and Image Occlusion
bindings, Multiple Choice correct field), the sort field, the LaTeX options, and the
Multiple Choice and Fast Add flags. It carries no notes, cards, decks, media, or review
history. Exporting a built-in writes your profile's effective name and options.

**Import…** reads a file and shows a preview before anything is written. Import always
creates a new custom note type and never changes an existing type. If the name is already
in use, the imported type is named `<Name> (imported)`, then `(imported 2)`, and so on; you
can edit the name in the preview. The definition must be self-contained: every field a card
type references must be present, and Cloze and Image Occlusion types keep their single card
type. Warnings (unknown keys, a legacy option-row Multiple Choice type, or a newer schema
version) do not block the import; an error does. Importing a built-in snapshot therefore
creates a custom copy beside the built-in.

## Manage note types

**Manage…** in the picker opens the Note Types window:

- **Add…** creates a new note type by copying one that already exists. Fields and card
  templates are copied; they are not editable yet.
- **Rename…** changes the display name. Saved notes keep their content.
- **Delete** removes the type. It is refused while any saved note still uses it; a type
  whose notes were deleted or moved to another type is hidden instead, because their old
  cards and review history are kept.
- **Options…** stores this note type's LaTeX header and footer, the dvisvgm switch,
  (for Multiple Choice) **Accepts multiple correct answers**, and **Include in quick note
  type selector**. The quick-selector option controls which types appear in Fast Add; the
  shared Basic and Cloze types are selected by default. Any type may be marked, but Fast
  Add only offers basic types whose extra fields are optional and cloze types whose
  non-cloze fields are optional (Back Extra stays empty in Fast Add); the
  dialog says when a marked type cannot be authored there. Field text renders math with
  KaTeX, but this note type's LaTeX header/footer and dvisvgm switch are still stored
  without being applied. The same multi-answer setting appears below the
  field-option list in the Fields window.

## Edit fields

**Fields…** opens the field editor for the current note type: a floating two-pane window
you can move, resize, and detach. The left pane lists the fields with Add, Delete (press
Delete twice), and Rename along the bottom. Turn on **Organize fields** in the ☰ menu, then
drag rows to reorder them; the same menu sets one Font and Size for every field of the note
type. Select a field to edit its description, the browser sort field, right-to-left text,
the legacy HTML-editor flag (kept for compatibility; fields render Markdown and safe HTML),
collapsing, and exclusion from unqualified searches. An excluded field is skipped by bare
keyword terms **and by semantic search**, but `field:name` can still find it explicitly.
The divider between the two panes is draggable.

Renaming a field moves every note's content to the new name and updates the card
templates that use it. Deleting a field removes its content from notes and its references
from templates. The first time you edit a built-in note type, it is copied into your
profile and your notes move with the copy, so nobody else's defaults change.

Adding a field does not put it on a card by itself; open **Cards…** and insert the field
token into a template to use it.

## Default types

| Type | Fields | Card types created |
| Basic | front, back, source | one forward card |
| Basic + Reversed | front, back, source | forward and reverse |
| Basic (optional reversed card) | front, back, source, add_reverse | forward, plus reverse when add_reverse has text |
| Basic (type in the answer) | front, back, source | one card with a typed-answer box |
| Basic with user and AI note field | front, back, source, User Note, AI Note | one forward card; the two note fields follow the answer |
| Cloze | text, back_extra, source | one card per `{{cN::…}}` deletion (hints allowed); back_extra, when filled, follows the revealed text on the answer |
| Multiple Choice | front, choice_1…choice_12 (built-in six), correct, explanation, source | one card; at least two choices, up to twelve; explanation optional; templates may use the generated `{{choices}}`/`{{correct_answers}}` tokens |
| Image Occlusion | occlusion, image, header, back_extra, comments, source | one card per mask shape or grouped set; Hide All/Reveal All is one card; text and arrow annotations never create cards; the image is a `media:` reference and masks are drawn, colored, and rotated in the editor |
| Uworld Qbank | front, stem_media, choice_1…choice_12, correct, explanation, explanation_media, user_notes, agent_notes, source, question_id | one Multiple Choice card; the back shows the correct answer, explanation, notes, and Subject/System/Topic read from `uworld::subject`, `uworld::system`, and `uworld::topic` tags |
| Uworld Tests | front, stem_media, choice_1…choice_12, correct, explanation, explanation_media, user_notes, agent_notes, source, question_id | one Multiple Choice card; the question ID, question, media, choices, correct answer, explanation, notes, source, and question ID are laid out by the template |

Fields named like `User Note`/`User Notes`, `AI Note`/`AI Notes`, or
`Agent Note`/`Agent Notes` (case, spaces, hyphens, and underscores are ignored) render as
labelled blocks on every card face and preview: amber **User note** and violet **AI note**.
Only a non-empty field renders a block, and renaming it removes the treatment. Front and
back text share the card's base size; the app default stylesheet sets note text at 0.9×
of it, so Customize the default CSS to change the ratio. A table too wide for the column
scrolls sideways instead of crushing its cells. The default types spell them
`User Note`/`AI Note` and `user_notes`/`agent_notes`.

Every built-in back ends with the note's `source`, separated from the answer by a
blank line; the cloze and image-occlusion renderers append it after the generated
answer. An empty source adds nothing.

Renaming a built-in note type and deleting it affect only your profile.
