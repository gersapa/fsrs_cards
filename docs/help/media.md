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

## References

`media:<uuid>` is a stable reference to the image inside the library. Moving, renaming, or
deleting the original file on disk does not affect it. The same image can be used in many
notes; it is stored once per library.

Images are served only to the signed-in user. The workbench fetches the bytes and shows
them from a temporary local URL.

## The Media Library

Open the **Media Library** from its icon on the fixed activity bar, the command palette
(**Open Media Library panel**), or the editor toolbar. It is a normal workbench pane; use the
pane-layout button to detach it into its own window.

- **Type tabs:** All, Images, Audio, and Video. Audio and Video show an “isn’t supported
  yet” empty state until those formats are added.
- **Search** filters by file name. **Usage** filters to All, Used, or Unused.
- **List** shows a thumbnail, name, kind, dimensions (or duration later), size, created
  date, and usage state/count. Click a column title to sort; the arrows set the direction.
  **Thumbnails** switches to a responsive grid.
- **Page size** is 25, 50, or 100. The footer shows the current range, matching size,
  selection, and unused count; **Previous** and **Next** move between pages.
- **Used** items show `1 note` or `N notes` and cannot be deleted until the references are
  removed. **Unused** items can be deleted individually, in a multi-selection, or with
  **Delete unused** (which applies to the current type and search across all pages).
  Deleting is permanent; removing a reference from a note never deletes the image by
  itself.
- **Selection:** click, Ctrl/Cmd-click, Shift-click, or the checkboxes. Keyboard: arrows,
  Home/End, Page Up/Down, Space to toggle, Ctrl/Cmd+A for the page, Enter for details,
  Delete to delete the unused selection, Escape to close, Shift+F10 for the row menu.
- **Hover preview:** pause over a row or tile to see a larger image with its metadata.
- **Details** (double-click, Enter, or the toolbar/menu action) shows the selected item and
  the notes that use it, with **Open note** and **Copy reference**. A multi-selection shows
  the selected count and size instead.

Audio and video uploads, playback, and server-generated thumbnails are not available yet.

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
- CSV and JSON export carry the `media:` reference text but not the image bytes, and
  `.apkg` is not supported.
- The optional [external backup reminder](backups.md) tracks manual portable copies, not
  the automatic snapshots inside the profile.
