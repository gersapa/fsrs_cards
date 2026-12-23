---
title: "Media"
summary: "Images, video, and audio can be uploaded into card fields and shown in the editor preview, Review, Browse hover previews, Quick Search, and the Preview window."
status: "Active"
date: "2026-11-13"
---

# Media

Images, video, and audio can be uploaded into card fields and shown in the editor preview,
Review, Browse hover previews, Quick Search, and the Preview window.

## Supported files

- **Images:** PNG, JPEG, WebP, and SVG up to **10 MB** each. Pasting a diagram rendered
  by a web page (for example ChatGPT) captures the SVG and stores it as an image.
- **Video:** MP4 up to **250 MB** each.
- **Audio:** MP3, WAV, M4A, AAC, OGG, and FLAC up to **80 MB** each.
- GIF, MOV/WebM/MKV, and other containers are not supported.
- The server checks the file's actual signature; renaming a file does not make it valid.

## Adding media

1. Put the cursor in a field.
2. Click **Insert media** in the editor toolbar and choose **Upload from this device…**, or
   paste a file from the clipboard, or drop a file onto the field. To reuse an item that is
   already in the library, choose **Choose from media library…** instead, search or filter
   by kind, select the item, and click **Insert**.
3. The file uploads (or the existing item is inserted) and a reference appears at the
   cursor:

   ```markdown
   ![holiday](media:018f0000-0000-7000-8000-000000000001)
   ```

The same reference renders as an image, an inline video player with controls, or an inline
audio player with controls, depending on what was uploaded. Nothing autoplays. You can
select several files at once; each one is inserted on its own line. **Image from URL** still
inserts a remote `https://` image.

In the quick note window (`Ctrl/Cmd+Alt+N`) there is no toolbar: paste or drop the file into
the question or answer field. The note saves only after the upload finishes.

The text in square brackets is the alt text. For images it is what you see if the file
cannot be loaded, so keep it meaningful.

## Linking media to text

A field can link words to media instead of placing it inline:

1. Select the words in the field (for example, “the diagram” in an explanation field).
2. Click **Link selection to media** in the editor toolbar, beside **Insert link**.
3. Search the picker, choose an image, video, or audio file, and click **Link**.

The selection becomes `[the diagram](media:<uuid>)`. A double-click often includes the
space after the word; the link replaces only the words and leaves that space in place. In
the live preview and during review, click the words to open the media in a floating
window; drag its title bar to move it, drag the corner to resize it, and press Escape or
click × to close it. An image opens fitted to fill the window in whichever direction
reaches an edge first (small images scale up); the percentage is relative to the image's
natural pixels, so 100% is actual size. Zoom with the −/+ toolbar, Ctrl/Cmd+wheel, or
Ctrl/Cmd + plus/minus, reset with **Fit** or Ctrl/Cmd+0, drag to pan when zoomed, and
double-click to cycle fit → 100% → 150% → 200% around the clicked point. Two-finger pinch works on a touch screen. The Media Library
details preview opens the same viewer when clicked. The media loads only when the link is
clicked, which keeps long
explanations compact. The insertion is one undo step (see
[the note editor](note-editor.md#undo-and-redo)). The picker shows the same media
collection as the Media Library; it does not upload or delete anything.

During Review and in a past-card peek, a library SVG on the revealed back fills the answer
column up to the visible card height, and a back-side image — including a remote picture
that a card link rendered — shows a zoom-in cursor and a magnifier badge on hover. Click
the image, or double-click any inline image, to open the same zoomable viewer; it matches
the current Review window in Standard, Focus, and Theater and re-fits when you switch
modes. Close it with its × button or Ctrl/Cmd+W; clicking outside it or pressing Escape
leaves it open. Raw image-occlusion images,
raw remote Markdown images, images inside a media link, video, and audio keep their normal
behavior.
See [Review](review.md#the-card).

## References

`media:<uuid>` is a stable reference to the file inside the library. Moving, renaming, or
deleting the original file on disk does not affect it. The same file can be used in many
notes; it is stored once per library. Both `![alt](media:<uuid>)` embeds and
`[text](media:<uuid>)` links count as usage, so media used only as a link is still
protected from deletion.

Media is served only to the signed-in user. The workbench fetches the bytes and shows
them from a temporary local URL.

## The Media Library

Open the **Media Library** from its icon on the fixed activity bar, the command palette
(**Open Media Library panel**), or the editor toolbar. It is a normal workbench pane; use the
pane-layout button to detach it into its own window.

- **Type tabs:** All, Images, Audio, and Video filter the library by kind.
- **Search** filters by file name, **tags**, and the media's stable ID/code (the UUID shown
  in its `media:` reference) as you type (no Enter required). **Usage**
  filters to All, Used, or Unused.
- **List** shows a thumbnail, name, tags, kind, dimensions (images/video) or duration
  (video/audio), size, created date, and usage state/count. Click a column title to sort;
  the arrows set the direction. Drag a column edge to resize it; arrow keys adjust the
  focused edge, Home or a double-click resets it. The Name column fills the pane until you
  resize it.
- **Thumbnails** switches to a responsive grid. Video rows show a first frame captured in
  the browser; audio rows show a note icon. Change the tile size with Ctrl/Cmd + `+` or
  `-`, Ctrl/Cmd + wheel, or the **Thumbnail size** slider. The maximum is set in Settings →
  Appearance → Media Library thumbnails (default 320 px, range 160–480 px).
- **Page size** is 25, 50, or 100. The footer shows the current range, matching size,
  selection, and unused count; **Previous** and **Next** move between pages.
- **Used** items show `1 note` or `N notes` and cannot be deleted until the references are
  removed. **Unused** items can be moved to the Recycle Bin individually, in a
  multi-selection, or with **Move unused to Recycle Bin** (which applies to the current
  type, search, and tag filters across all pages). Removing a reference from a note never
  deletes the file by itself. Every delete action opens a confirmation dialog and does
  nothing until you choose **Move to Recycle Bin**.
- **Recycle Bin:** the **Library | Recycle Bin (N)** toggle in the toolbar opens deleted
  media. It keeps its tags and can be restored until you delete it permanently. Choose a
  row or tile and use **Restore** to return it to the library, **Delete permanently…** for
  the selected unused items, or **Empty Recycle Bin…** for everything in it. Media still
  referenced by a note stays in the bin when you purge or empty it. Recycle Bin thumbnails
  and previews still load; only permanent deletion removes the files.
- **Selection:** click, Ctrl/Cmd-click, Shift-click, or the checkboxes. Keyboard: arrows,
  Home/End, Page Up/Down, Space to toggle, Ctrl/Cmd+A for the page, F2 to rename, Enter for
  details, Delete to move the unused selection (or the focused unused item) to the Recycle
  Bin, Escape to close, Shift+F10 for the row menu. In the Recycle Bin, Delete opens
  permanent delete for the selected or focused item.
- **Hover preview:** pause over a row or tile to see a larger preview with its metadata. A
  video shows its first frame; an audio file shows its icon. The frame grows to 420 px but
  is capped by the window and never upscales past the real pixels.
- **Details** (double-click, Enter, or the toolbar/menu action) has **Info**, **Tags**, and
  **Used by** tabs. Info shows the media with a player for video and audio, its metadata
  (including dimensions, duration, tags, and description), **Rename**, **Edit tags**,
  **Edit description**, **Copy reference**, and **Move to Recycle Bin…**; Used by lists the
  notes with **Open note**. A multi-selection shows the selected count and size instead. In
  the Recycle Bin the pane is read-only, shows the deleted date, and offers **Restore** and
  **Delete permanently…**.

Other containers, transcoding, server-generated thumbnails, and progressive streaming are
not available.

## Descriptions

**Edit description** in the Details pane stores up to 2,000 characters of free text about
the media. The description is not the note's alt text and does not change any reference;
it travels with the media in a full collection (`.fsz`) archive and is restored with it.
**Clear** removes it.

## Renaming media

Press **F2** on the focused row or tile, or choose **Rename…** from the row/tile menu or the
Details pane. The dialog shows the notes using the media before you confirm.

Renaming changes only the display name. Notes link to the media by its stable ID, so the
links, usage counts, backups, and restores keep working; alt text already written into a
note is not changed. The file inside `library.media` keeps the name it had when it was
uploaded, so the display name and the file name may differ. Names do not have to be unique.

## Tags

Tags are lowercase, case-insensitive labels shared across the library. The **Tags** pane on
the left lists tags with counts. It shows tags in the current results by default; choose
**All tags** to see the whole library. Type in **Filter tags** to narrow the list.

- Click a tag to filter the list; click again to remove it. Select several tags to require
  **all** of them. **Clear tags** removes the filter.
- Drag selected rows or tiles onto a tag to add it. Hold Shift while dropping to remove
  that tag. You can also right-click a tag for **Apply to selection** or **Remove from
  selection**.
- Right-click a tag to rename or delete it across every media item that uses it. Renaming
  to an existing tag merges the two tags. **Manage tags…** shows the same operations with
  counts.
- The Details **Tags** tab and the row/tile **Edit tags…** action edit one item or a
  multi-selection. A single item replaces its tags; a selection uses Add/Remove fields and
  leaves other tags alone. Up to 32 tags per item, 64 characters each.
- When editing **one item**, a **Suggested** row above the existing tags offers current
  media tags ranked from the image name, alt/link text, nearby note text, the tags of notes
  using it, other images in those notes, and—when the local embedding model and note index
  are available—semantically similar notes. Clicking a chip only adds it to the Tags field;
  nothing is saved until **Save tags**, and no new tag is invented. The row is absent when
  there is no useful evidence.
- Settings → Assistant & automation → **Media Library tag suggestions** controls this row:
  show/hide it, the maximum chips (default 8), semantic matching, the semantic similarity
  threshold (default 30%), the semantic-only cap (default 2), and how many notes provide
  context (default 5). These preferences are per profile. Setting the cap to 0 keeps
  suggestions lexical without disabling the whole row.
- The tag pane width can be dragged, and its collapsed state is remembered on this device.

Semantic search over media is not available yet; search currently matches names, tags,
and media codes.
The suggested-tag row is an advisory ranking of existing tags, not a media search.
