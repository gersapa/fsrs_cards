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

## The Media panel

Open the Media panel from the command palette (**Open Media panel**) or from the editor
toolbar. It lists every image with its dimensions, size, and how many notes use it.

- **Used** images cannot be deleted. Remove the reference from the note first.
- **Unused** images can be deleted individually or with **Delete unused**.
- Deletion is permanent.

## Backups, copies, and export

The library is two files: `library.sqlite` and, once images are used,
`library.media.sqlite`. Desktop backups and restore handle both together.

- If you copy only `library.sqlite` to another computer, the notes and scheduling arrive but
  the images do not; each image shows its alt text instead.
- Copy both files to carry the complete library.
- CSV and JSON export carry the `media:` reference text but not the image bytes, and
  `.apkg` is not supported.
