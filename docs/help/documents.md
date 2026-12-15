---
title: "Documents"
summary: "Ad hoc Markdown documents live in standalone panel tabs, carry metadata and tags, save explicitly, and delete into the Recycle Bin."
status: "Active"
date: "2026-12-14"
---

# Documents

Documents are plain, editable Markdown notes kept in the library. They are not
notes or cards: they have no card types, decks, review schedule, or stats, and
they never appear in Review or Browse.

## Create and open

Open the command palette (Ctrl/Cmd+K) and choose:

- **New document** creates an empty document and opens it in its own panel tab.
- **Open document…** lists saved documents by title, a one-line context when
  present, and tag chips. If any saved document has tags, a **Tag** filter
  narrows the list to one tag. Choosing a document opens it, or focuses its tab
  if it is already open.

Each tab holds one document, so you can keep several documents open in separate
tabs or split panes.

## Edit and save

The title field is at the top. When the title is empty, it fills once from the
first visible line of the body with Markdown markers removed; after that it is
never overwritten, and you can edit it freely.

Below the title, **Details** expands the optional metadata:

- **Context** — why this document was added (plain text).
- **Source** — a URL, book, or citation.
- **Tags** — comma-separated tags using the same tag rules as notes. Suggested
  chips come from tags already used on notes; clicking one adds it to this
  document only and does not change any note.
- **Summary** — a short Markdown summary, with pasted web content converted to
  Markdown.

The body is a Markdown editor below the metadata. An **Unsaved changes** marker
appears after you edit any field or tag. Choose **Save** or press Ctrl/Cmd+S to
save; the Save button stays disabled while the document is clean. Pasted web
content is converted to Markdown on paste. Images and other files are not
imported in documents.

**Preview** switches between the editor and the rendered view; **Edit** switches
back. Preview shows the context, the source (URLs open with the system browser),
tag chips, and the summary above the rendered body. The summary is limited to
three visible lines; **Show more** and **Show less** toggle the rest.

## Delete

**Move to Recycle Bin…** asks for confirmation, then soft-deletes the document
and closes its tab. The document appears in the Recycle Bin under the
Documents filter, where it can be restored or permanently deleted. Restoring
keeps all metadata and tags; permanent deletion removes the tags too. Emptying
the Recycle Bin also purges deleted documents.
