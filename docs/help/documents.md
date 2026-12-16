---
title: "Documents"
summary: "Ad hoc Markdown documents live in standalone panel tabs, carry metadata and tags, save explicitly, and delete into the Recycle Bin."
status: "Active"
date: "2026-12-14"
---

# Documents

Documents are plain, editable Markdown notes kept in the library. They are not
notes or cards: they have no card types, decks, review schedule, or stats, and
they never appear in Review or Browse. Documents have their own folders, separate
from decks.

## Documents sidebar

Click the **Documents** icon on the activity bar to open the Documents sidebar.
At the top:

- **Read documents** — placeholder for the planned reading summary and scheduled
  reading; the document scheduler is not built yet.
- **New document** — creates an empty document and opens it in its own panel tab.
  When a folder is selected, the new document is placed in that folder.
- **Open documents…** — lists saved documents by title, a one-line context when
  present, and tag chips. If any saved document has tags, a **Tag** filter
  narrows the list to one tag. Choosing a document opens it, or focuses its tab
  if it is already open.
- **Document browser** — placeholder for the planned simpler document browser.

The same **New document** and **Open document…** commands also exist in the
command palette (Ctrl/Cmd+K). Each tab holds one document, so you can keep
several documents open in separate tabs or split panes.

## Folders

The sidebar below the actions shows a folders-only tree with **All documents** at
the top. Selecting a folder lists its direct documents below the tree; selecting
**All documents** lists every document and marks unfiled ones. Clicking a
document in this list opens it in **Preview** (reading) mode. Folders are
independent of decks: create them yourself with **New folder** in the ⋯ options
menu (a folder selected in the tree becomes the parent) or **New subfolder** in
a folder’s right-click menu.

Turn on **Organize folders** in the ⋯ menu to drag documents onto folders or onto
**All documents** (to unfile them), and to drag folders onto other folders or
**All documents** to move them. A folder’s right-click menu also offers
**Rename…**, **Move to**, and **Delete folder…**. Deleting a folder is lossless:
its subfolders and documents move to its parent folder (or the top level). You can
also change a document’s folder from the **Folder** selector in its Details
section.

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
tag chips, and the summary above the rendered body. While reading in Preview, select
text and right-click to open a format menu (bold, italic, underline, strikethrough,
and five highlight colors); selecting text alone opens no popup. Applying a style
updates and saves the document body immediately, without switching to the editor. The summary is limited to
three visible lines; **Show more** and **Show less** toggle the rest. While
reading in Preview, **Ctrl/Cmd + +**, **Ctrl/Cmd + -**, and **Ctrl/Cmd + wheel**
adjust the text size, and **Ctrl/Cmd + 0** resets it; the text size is shared
with the card text size setting.

## Delete

**Move to Recycle Bin…** asks for confirmation, then soft-deletes the document
and closes its tab. The document appears in the Recycle Bin under the
Documents filter, where it can be restored or permanently deleted. Restoring
keeps all metadata and tags; permanent deletion removes the tags too. Emptying
the Recycle Bin also purges deleted documents.
