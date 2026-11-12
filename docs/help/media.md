# Media

Images can be uploaded into card fields and shown in the editor preview, Review, Browse
hover previews, Quick Search, and the Preview window.

## Supported images

- **PNG**, **JPEG**, and **WebP** up to **10 MB** each.
- GIF, SVG, video, and audio are not supported yet.
- The server checks the file's actual signature; renaming a file does not make it valid.

## Adding an image

1. Put the cursor in a field.
2. Click **Insert image** in the editor toolbar, or paste an image from the clipboard, or
   drop an image file onto the field.
3. The image uploads and a reference is inserted at the cursor:

   ```markdown
   ![holiday](media:018f0000-0000-7000-8000-000000000001)
   ```

You can select several files at once. Each one is inserted on its own line. **Image from
URL** still inserts a remote `https://` image.

In the quick note window (`Ctrl/Cmd+Alt+N`) there is no toolbar: paste or drop the image
into the question or answer field. The note saves only after the upload finishes.

The text in square brackets is the alt text. It is what you see if the image cannot be
loaded, so keep it meaningful.

## Linking an image to text

A field can link words to an image instead of placing the image inline:

1. Select the words in the field (for example, “the diagram” in an explanation field).
2. Click **Link selection to media** in the editor toolbar, beside **Insert link**.
3. Search the picker, choose an image, and click **Link**.

The selection becomes `[the diagram](media:<uuid>)`. A double-click often includes the
space after the word; the link replaces only the words and leaves that space in place. In
the live preview and during review, click the words to open the image in a floating
window; drag its title bar to move it, drag the corner to resize it, and press Escape or
click × to close it. The image loads only when the link is clicked, which keeps long
explanations compact. The insertion is one undo step (see
[the note editor](note-editor.md#undo-and-redo)). The picker shows the same image
collection as the Media Library; it does not upload or delete anything.

## References

`media:<uuid>` is a stable reference to the image inside the library. Moving, renaming, or
deleting the original file on disk does not affect it. The same image can be used in many
notes; it is stored once per library. Both `![alt](media:<uuid>)` images and
`[text](media:<uuid>)` links count as usage, so an image used only as a link is still
protected from deletion.

Images are served only to the signed-in user. The workbench fetches the bytes and shows
them from a temporary local URL.

## The Media Library

Open the **Media Library** from its icon on the fixed activity bar, the command palette
(**Open Media Library panel**), or the editor toolbar. It is a normal workbench pane; use the
pane-layout button to detach it into its own window.

- **Type tabs:** All, Images, Audio, and Video. Audio and Video show an “isn’t supported
  yet” empty state until those formats are added.
- **Search** filters by file name **and tags** as you type (no Enter required). **Usage**
  filters to All, Used, or Unused.
- **List** shows a thumbnail, name, tags, kind, dimensions (or duration later), size,
  created date, and usage state/count. Click a column title to sort; the arrows set the
  direction. Drag a column edge to resize it; arrow keys adjust the focused edge, Home or
  a double-click resets it. The Name column fills the pane until you resize it.
- **Thumbnails** switches to a responsive grid. Change the tile size with Ctrl/Cmd + `+`
  or `-`, Ctrl/Cmd + wheel, or the **Thumbnail size** slider. The maximum is set in
  Settings → Appearance → Media Library thumbnails (default 320 px, range 160–480 px).
- **Page size** is 25, 50, or 100. The footer shows the current range, matching size,
  selection, and unused count; **Previous** and **Next** move between pages.
- **Used** items show `1 note` or `N notes` and cannot be deleted until the references are
  removed. **Unused** items can be moved to the Recycle Bin individually, in a
  multi-selection, or with **Move unused to Recycle Bin** (which applies to the current
  type, search, and tag filters across all pages). Removing a reference from a note never
  deletes the image by itself. Every delete action opens a confirmation dialog and does
  nothing until you choose **Move to Recycle Bin**.
- **Recycle Bin:** the **Library | Recycle Bin (N)** toggle in the toolbar opens deleted
  images. They keep their tags and can be restored until you delete them permanently.
  Choose a row or tile and use **Restore** to return it to the library, **Delete
  permanently…** for the selected unused images, or **Empty Recycle Bin…** for everything
  in it. Images still referenced by a note stay in the bin when you purge or empty it.
  Recycle Bin thumbnails and previews still load; only permanent deletion removes the
  files.
- **Selection:** click, Ctrl/Cmd-click, Shift-click, or the checkboxes. Keyboard: arrows,
  Home/End, Page Up/Down, Space to toggle, Ctrl/Cmd+A for the page, F2 to rename, Enter for
  details, Delete to move the unused selection (or the focused unused image) to the
  Recycle Bin, Escape to close, Shift+F10 for the row menu. In the Recycle Bin, Delete
  opens permanent delete for the selected or focused item.
- **Hover preview:** pause over a row or tile to see a larger image with its metadata. Its
  frame grows to 420 px but is capped by the window and never upscales past the image's
  real pixels.
- **Details** (double-click, Enter, or the toolbar/menu action) has **Info**, **Tags**, and
  **Used by** tabs. Info shows the image and metadata with **Rename**, **Edit tags**,
  **Copy reference**, and **Move to Recycle Bin…**; Used by lists the notes with **Open
  note**. A multi-selection shows the selected count and size instead. In the Recycle Bin
  the pane is read-only, shows the deleted date, and offers **Restore** and **Delete
  permanently…**.

Audio and video uploads, playback, and server-generated thumbnails are not available yet.

## Renaming an image

Press **F2** on the focused row or tile, or choose **Rename…** from the row/tile menu or the
Details pane. The dialog shows the notes using the image before you confirm.

Renaming changes only the display name. Notes link to the image by its stable ID, so the
links, usage counts, backups, and restores keep working; alt text already written into a
note is not changed. The image file inside `library.media` keeps the name it had when it was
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
- Right-click a tag to rename or delete it across every image that uses it. Renaming to an
  existing tag merges the two tags. **Manage tags…** shows the same operations with counts.
- The Details **Tags** tab and the row/tile **Edit tags…** action edit one image or a
  multi-selection. A single image replaces its tags; a selection uses Add/Remove fields and
  leaves other tags alone. Up to 32 tags per image, 64 characters each.
- The tag pane width can be dragged, and its collapsed state is remembered on this device.

Semantic search over images is not available yet; search currently matches names and tags.

## Backups, copies, and export

The library is the main `library.sqlite`, a small `library.media.sqlite` metadata database,
and the image files in `library.media/`. Desktop backups handle all three together; images
are copied only when they are new, so a large image library does not make every snapshot
large. **Save a backup folder…** writes a self-contained copy with friendly image names and
a `media-index.csv`; **Restore from folder…** validates it before restoring.

- If you copy only `library.sqlite` to another computer, the notes and scheduling arrive but
  the images do not; each image shows its alt text instead.
- Copy the main file, the media metadata file, and the `library.media` folder to carry the
  complete library.
- Do not edit files inside `library.media`; their names and hashes are managed by the app.
  A renamed image keeps its upload-time file name; the library, tags, and backups use the
  display name from the metadata database. Images in the Recycle Bin are included in
  backups and portable copies, so a restore brings back the bin state too.
- CSV and JSON export carry the `media:` reference text but not the image bytes, and
  `.apkg` is not supported.
- The optional [external backup reminder](backups.md) tracks manual portable copies, not
  the automatic snapshots inside the profile.
