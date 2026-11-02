# Templates and card types

A **note type** presents a note's content through one or more **templates**. Each
template creates one **card type** — the presentation shape you review, such as Forward,
Reverse, Cloze, or Multiple Choice. A **card** is one repetition unit of a card type, and
it owns its repetition data: memory state, review history, priority, retention, flags,
burial, and suspension.

Content is rendered from the note's current field values through the template; it is not
copied into the card. Editing a note changes what every one of its cards displays without
touching repetition data.

## Edit card types

**Cards…** opens Card types for the current note type. The **Options ▾** menu mirrors
Anki:

- **Add Card Type…** copies the selected template and appends it. Saving creates its card
  for every existing note whose fields satisfy it.
- **Rename Card Type…** changes the name only.
- **Remove Card Type…** is refused when only one card type remains. Confirming deletes
  that card type's cards from every note; the notes and their other cards stay, and the
  review history is kept.
- **Reposition Card Type…** moves it to the position you enter.

The **Front Template** and **Back Template** tabs hold the text that builds the card.
`{{field}}` inserts the value of a field; **Insert field** appends the chosen field. Every
token must name a real field. The **Styling** tab explains that cards use the workbench
theme; per-note-type CSS is not stored.

**Generate when** makes the card conditional: choose a field and the card type exists only
while that field has text (this is how Basic (optional reversed card) works). **Type the
answer** marks a basic card type so the answer is typed before it is revealed.

Editing a built-in note type copies it into your profile the first time, and your notes
move with the copy.
