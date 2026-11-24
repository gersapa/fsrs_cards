---
title: "Insert media from the library in the Note Editor"
summary: "The editor's Insert media button now offers a library picker and an upload choice, inserting an existing image, video, or audio item inline."
status: "Delivered"
date: "2026-11-24"
---

# Insert media from the library in the Note Editor

## Objective

Let the editor insert an item that already exists in the Media Library, not only
upload a new file. The toolbar's **Insert media** button previously opened the OS
file picker; the only library-backed action was **Link selection to media**, which
creates a link.

## Changes

- **Insert media** is now a two-item menu: **Choose from media library…** opens the
  shared picker in insert mode; **Upload from this device…** keeps the existing file
  upload path. The trigger uses an MDI icon instead of an emoji glyph and exposes
  `aria-haspopup`/`aria-expanded`.
- `MediaPickerDialog` gains `mode="insert"` (default `link`), an All/Images/Audio/Video
  kind filter, and mode-specific copy. The existing link flow and labels are unchanged.
- Picking a library item captures the field selection before the menu opens and inserts
  `![name](media:<uuid>)` at that range, using `mediaAltFromName` for the alt text. The
  same grammar covers images, video, and audio; `MediaEmbed` chooses the element from the
  stored MIME type (ADR 0129).
- Cancel returns focus to the captured range; the insert picker and the menu participate
  in the editor's Escape/topmost-overlay order.
- No backend, schema, API, scheduler, or media-format change.

## Not in this slice

- No multi-select; one library item is inserted per pick.
- No change to paste/drop uploads, the Media Library panel, or Fast Add.
- No inline rendered thumbnail in the raw field; the Preview/Review shows the embed.

## Verification

- `pnpm workbench:typecheck` passes.
- `tests/editorMedia.test.ts` covers the alt text and the single embed for video/audio
  item names.
- `e2e/media.spec.ts` covers the two upload tests through the new menu, inserting an
  existing image/video/audio from the picker with kind filtering, the rendered players,
  and undo; the link-picker test is unchanged.
- `e2e/notes-editor.spec.ts` asserts the menu opens with both choices and Escape closes it.
- Documentation regenerated; the documentation test passes.
