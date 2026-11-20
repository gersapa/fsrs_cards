---
title: "Image Occlusion"
summary: "Anki's stock note types are Basic, Basic (and reversed card), Basic (optional reversed card), Basic (type in the answer), Cloze, and Image Occlusion.…"
status: "Active"
date: "2026-11-09"
---

# Image Occlusion

- **Status:** **Implemented** (ADR 0108, schema 37): the note type, mask document, card
  generation, content payload, read renderer, and the native-Anki-style authoring canvas
  (tool rail, selection handles, zoom, undo/redo, freehand/text/arrow annotations, mask
  color/opacity). Stable group IDs across reorder and Anki `.apkg` interop remain out of
  scope.
- **Date:** 2026-11-09

## Why this exists

Anki's stock note types are Basic, Basic (and reversed card), Basic (optional reversed
card), Basic (type in the answer), Cloze, and **Image Occlusion**. fsrs_cards seeds the
first five (plus Multiple Choice), and ADR 0106 completed Cloze's stock Back Extra field.
Image Occlusion is the last missing stock type and the one visual-subject users expect.

## How Anki's Image Occlusion works

An Image Occlusion note holds one image and a set of masks (shapes) drawn over it. Each
shape, or each grouped set of shapes, becomes its own card. A five-shape image therefore
produces five cards, each asking about one region at a time. Cards are ordinary cards:
the SRS schedules them independently, with no forced sequence; Anki's sibling burying is
the only thing that keeps related cards apart in a session.

- **Native Anki (23.10+)** — one note per image. Fields: Occlusion (mask JSON), Image,
  Header, Back Extra, Comments. Modes: **Hide All, Guess One** (every mask is hidden and one
  is revealed on the answer) and **Hide One, Guess One** (only the target is hidden).
  Review has a **Toggle Masks** button that temporarily reveals the whole image.
- **Image Occlusion Enhanced add-on** (the predecessor) — one sibling note per mask, with
  hidden ID and base64 mask-image fields; it pre-renders mask images rather than storing
  shapes. It adds **Hide All, Reveal All** (one card, every mask hidden on the front and all
  revealed on the back), shape grouping (`G`), in-group editing, a labels layer (`X`),
  arrows, a shape library, and keyboard-driven shape tools. Editing a shape preserves its
  card's scheduling; grouping and ungrouping rebuild the affected cards.

**Value:** high for anatomy, histology, maps, chemical structures, and any labelled
diagram. **Cost:** high — a canvas editor, a mask renderer, and stable shape-to-card
reconciliation, none of which the text note types need.

## Proposed model

### Note type and fields

A new template kind `image_occlusion` with one non-removable template and these fields:

| Field | Type | Notes |
|---|---|---|
| `occlusion` | text (JSON) | Versioned mask document; required; excluded from search and never edited as raw text |
| `image` | text | A `media:<uuid>` reference from ADR 0105; required |
| `header` | text | Shown above the image on the front and back |
| `back_extra` | text | Shown below the image on the back |
| `comments` | text | Authoring notes only; never rendered |

`occlusion` and `image` are structural: the Fields editor must refuse to delete them, as
it already does for the cloze text and Multiple Choice correct field. `header`,
`back_extra`, and `comments` are ordinary editable fields.

The media store already validates PNG/JPEG/WebP, stores bytes in the companion database,
serves them with an ETag, counts `media:<uuid>` references in note fields, and protects
in-use images. Storing the reference in the `image` field means usage counting, deletion
protection, backup pairing, and the existing renderer all apply without new storage code.

### Occlusion document

The `occlusion` field stores a versioned JSON document (schema version 1), not HTML and not
rendered mask images:

```json
{
  "version": 1,
  "mode": "hide_all_guess_one",
  "shapes": [
    {"id": "<uuid>", "kind": "rect", "group": "<uuid>",
     "points": [[0.12, 0.20], [0.30, 0.42]], "style": "mask"},
    {"id": "<uuid>", "kind": "polygon", "group": "<uuid>",
     "points": [[0.5, 0.1], [0.6, 0.2], [0.55, 0.3]], "style": "mask"}
  ],
  "labels": [
    {"id": "<uuid>", "text": "Left ventricle", "points": [[0.4, 0.4]]}
  ]
}
```

Coordinates are normalized `[x, y]` fractions of the image, so masks survive resizing and
Retina/zoom differences. Shape kinds: `rect`, `ellipse`, `polygon`, `freehand`, `text`.
`labels` and `text` shapes are annotations and never generate cards. Stable shape and
group UUIDs are the reconciliation key; draw order is the array order.

### Card generation and reconciliation

- One card per group, or per ungrouped shape. `card_definitions.template_key` is the single
  occlusion template; the ordinal identifies the group.
- `card_definitions` gains a nullable `occlusion_group_id` (or a small mapping table). Shape
  and group edits inside an existing group keep the card and therefore its FSRS state.
  Adding a shape or group creates a card; removing one soft-deletes its card. Grouping and
  ungrouping deliberately rebuild the affected cards, matching Anki where scheduling is not
  preserved across a group change.
- Cloze-ordinal reconciliation is not reused: occlusion groups can be reordered and renamed,
  so the stable group ID is required.

### Authoring

The note editor shows an Image Occlusion canvas in place of its field list while the
mask editor is visible. It mirrors native Anki's editor:

- Choose or replace an image through the media upload API; store the returned
  `media:<uuid>` in `image`. Paste a PNG/JPEG/WebP anywhere in the editor, or drop one on
  the canvas, to set or replace it.
- The ordinary NoteEditor formatting toolbar stays visible above the editor. For this
  note type its first row also carries **Toggle Mask Editor** (`Ctrl+Alt+Shift+M`) and
  **Reset Image Occlusion**. Toggling hides the canvas and shows Header, Back Extra, and
  Comments through the normal field editor, so formatting, focus, and media insertion
  work there; toggling back returns to the canvas with its zoom and undo history intact.
  Reset asks for confirmation, clears every mask and annotation, and, when adding a new
  note, clears the image so the picker returns; an existing note keeps its image. Reset
  is disabled until an image is loaded.
- Left tool rail, matching Anki 26.09.4: **Select** (S), **Rectangle** (R), **Ellipse** (E),
  **Polygon** (P), **Text** (T), and **Fill** (C). A new shape is selected immediately
  with eight blue resize handles; drag to move, drag a handle to resize. A round rotate
  handle above the selection rotates it (Shift snaps to 15°); rotation is stored per shape
  as clockwise degrees and applies to masks and annotations. Rotation is applied in screen
  space with an aspect-compensated SVG matrix, so a rotated mask stays rigid (a rotated
  rectangle keeps its right angles) on non-square images.
- Mask toolbar, in Anki's order: mode dropdown, undo/redo, zoom out/in/reset, eye
  (translucency), delete, duplicate, group, ungroup, select all, and an alignment dropdown
  with the six Anki alignments. Grouped masks select, move, resize, rotate, duplicate, and
  fill as one unit; alignment follows Anki (a single object aligns to the canvas, a
  multi-selection to the selection bounds).
- Zoom is continuous from 0.5 to 5 in ×1.1 steps (`[` out, `]` in, `F` reset); 1 means
  fitted. Ctrl/Cmd+wheel zooms around the pointer, the wheel pans, and Space/middle-drag
  pans. There is no percentage readout, grid, or snap.
- The canvas is our existing SVG/DOM editor, retained as the supported implementation
  rather than replaced with Fabric.js; Anki parity is applied to its behavior and
  appearance. It is a pixel-sized stage derived from the available width and zoom; the
  image and SVG overlay share that box, masks are clipped to it, and drawing is disabled
  until the image has loaded. This keeps portrait images and low zoom levels aligned.
- The canvas fills the editor pane's available height. The image is fitted into it at 100%
  using both width and height (`min(viewportW/imageW, viewportH/imageH)`), so a portrait
  image uses the full height and is centered. Masks default to Anki's `#ffeba2` fill with a
  `#212121` 1 px border; the eye toggles every mask between opaque (1) and translucent
  (0.4). Legacy notes keep their stored mask color/opacity until changed.
- **Fill** opens a modern color popover: current color/hex, the native browser color input,
  a 12×4 basic palette, a persisted custom palette, and a screen-color picker when the
  browser supports it. Clicking a mask writes that shape's `fill` (or every mask in its
  group); new masks still start `#ffeba2`. Each fill is one undo entry.
- **Text** creates Anki's white text object with black Arial text, initially "text" and
  fully selected. Editing is multiline: Enter inserts a line, Ctrl/Cmd+Enter or blur
  commits, and Escape cancels. It is movable, resizable (the font scales), and rotatable;
  its size is stored as a fraction of the image height and scales with the image. Text
  remains an annotation and never creates cards.
- The mode, mask color/opacity, per-shape fill, rotation, and text size are saved in the
  `occlusion` document with the note. Freehand and arrow shapes from older documents still
  render but are no longer offered as tools.
- The note editor preview, template preview, preview window, Review, Browser hover, and
  Quick Search render the same masks and annotations.
- Fast Add does not author occlusion notes (no quick-add compatibility). Delimited import maps the
  JSON and media reference as raw text; Library JSON carries them normally.

### Review and preview

One shared renderer serves Review, Browse hover preview, the editor preview, and Quick
Search:

- Render the image from its `media:<uuid>` reference with SVG masks positioned by fractional
  coordinates; reveal only the target group (Hide One), show all masks and reveal one (Hide
  All, Guess One), or hide/reveal all (Hide All, Reveal All).
- Header above the image; Back Extra below on the answer; Comments never shown.
- Toggle Masks and keyboard controls; alt text from the image's alt text or original name.
- No typed answer and no Multiple Choice behavior.

### Media loading and card layout

- `MediaImage` resolves `media:<uuid>` references through `MediaContext`. It now reports
  `onLoad` for an image that is already complete when the element mounts (cached blobs),
  and reports missing media through `onError` once per media ID instead of leaving a
  permanent loading state.
- The Image Occlusion editor only clears `imageReady`/`imageSize` when the media ID
  actually changes. A remount after Save therefore keeps the cached image's load result;
  replacing or resetting the image still resets the canvas.
- `OcclusionCard`'s viewport takes its height from the image (no CSS size containment).
  Text size is computed from a `ResizeObserver`-measured viewport height, so the note
  preview, template preview, preview window, Review, Browser hover, and Quick Search keep
  non-zero image, mask, and text geometry.

### Anki 26.09.4 parity status

The mask editor was rebuilt against desktop Anki 26.09.4 (tag `26.09.4`). This is the
authoritative list of what is implemented and what is intentionally different.

**Implemented**

| Area | Detail |
|---|---|
| Shell | Full-height left rail, 32 px controls, 5 px radii, MDI icons, grid layout with the toolbar above the canvas |
| Tools | Select, Rectangle, Ellipse, Polygon, Text, Fill; shortcuts S, R, E, P, T, C |
| Toolbar | Mode dropdown, undo/redo, zoom out/in/reset, eye/translucency, delete, duplicate, group, ungroup, select all, six-item alignment dropdown |
| Modes | Hide All/Guess One, Hide One/Guess One, and (deliberate extra) Hide All/Reveal All |
| Mask look | `#ffeba2` default fill, `#212121` 1 px non-scaling border, opaque/0.4 via the eye |
| Per-mask fill | Optional shape `fill`; Fill recolors the clicked mask or its whole group; one undo entry |
| Color picker | Modern popover with native browser input, 12×4 basic palette, persisted custom palette, hex, and EyeDropper when available |
| Text | White box, black Arial, initial "text" selected; multiline editing (Enter adds a line, Ctrl/Cmd+Enter or blur commits, Escape cancels); editable, movable, resizable (font scales), rotatable, never a card |
| Selection | Eight blue handles plus rotation; grouped masks select/move/resize/rotate/delete/duplicate/fill as a unit |
| Alignment | Single object aligns to the canvas; multi-selection aligns each object to the selection bounds |
| Zoom/pan | 0.5–5 in ×1.1 steps; `[`/`]`/`F`; Ctrl/Cmd+wheel anchored at the pointer; wheel and Space/middle-drag pan |
| Keyboard | Anki's tool keys, Ctrl/Cmd+Z, Ctrl+Y / Ctrl/Cmd+Shift+Z, Delete, D, G, U, A, L, `[`, `]`, F, Shift+align keys; arrow nudging retained |
| Note toolbar | `mdiViewDashboard` / `mdiTableRefresh` buttons, blue active state, exact tooltips; ADR 0111 toggle/reset behavior |
| Data | Optional per-shape `fill` and `font_size` validated by the API, carried in the content payload, OpenAPI and generated client |
| Renderers | Editor, note preview, template preview, preview window, Review, Browser hover, and Quick Search share the same mask/text styles |
| Tests | Backend payload/validation tests, workbench unit tests, and eight Image Occlusion Playwright flows |

**Intentional differences and not implemented**

| Item | Reason |
|---|---|
| Hide All/Reveal All remains a third mode | User decision: keep the existing mode selectable and preserve current notes; Anki 26.09.4 offers two |
| Modern color popover instead of Qt's Select Color window | User decision: modern design preferred; the native picker chrome is supplied by the browser/webview |
| Pinch-to-zoom | **Future development:** not implemented in this slice; the target is desktop mouse/keyboard. Add pointer-based two-finger handling and touch testing later |
| Fabric.js internals | **Previous behavior retained:** the existing SVG/DOM editor is the supported implementation. Keeping it preserves its gestures, undo history, serialization, and tests and avoids a rewrite; Anki parity is applied to its behavior and appearance. User-visible geometry/gestures match, pixel-level control details may differ |
| Surrounding note editor chrome | Scope was the Image Occlusion editor only; Anki's whole Add/Edit window was not copied |
| Freehand and Arrow tools | Removed to match Anki's six-tool rail; the document parser and renderer still accept legacy freehand/arrow shapes |
| Grid, Snap, mask-visibility toggle, opacity slider | Not in Anki 26.09.4; removed. The eye replaces mask visibility with translucency |
| `mdiZoomReset` / `mdiCopy` names | Not exported by `@mdi/js`; equivalent `mdiMagnifyScan` and `mdiContentCopy` icons are used |
| Magnify `M` | Anki lists the shortcut but 26.09.4 has no magnifier implementation; the user confirmed `]` zooms in and `[` zooms out, so `M` is unused |
| Color palette sync | Custom colors live in `localStorage` per browser profile; there is no library-level palette setting |
| Eyedropper everywhere | The button is hidden when the browser does not expose `EyeDropper` |
| Replace-image button | Removed for Anki parity; paste/drop still replaces the image, and Reset returns to the picker when adding. Editing Reset keeps the image by design |
| Existing mask colors/opacity | Old notes keep their stored document color/opacity until the first fill/eye action; no destructive bulk migration |
| Pixel-exact toolbar wrapping | Our note toolbar is larger than Anki's; in narrow panes the mask toolbar wraps rather than hiding controls |
| `.apkg` / IO Enhanced import and stable group IDs | Pre-existing deferred items recorded in ADR 0108; unchanged by this parity work |
| Touch/mobile layout | Desktop workbench target; no touch-specific affordances beyond pointer handling |

### Touchpoints

- Backend discriminator: `NoteType.kind` (`modules/content/models.py`) gains
  `image_occlusion`; rendering and validation branch on the template's `kind`.
- Workbench: every `kind` branch (Note Types panel, note editor, preview, quick add,
  template editor, options, fields editor) needs an occlusion case.
- Note-type conversion: refuse to and from occlusion in both directions (422 on save), like
  the Multiple Choice family rule in `_validate_type_change`; the picker lets the target be
  selected and explains the refusal in a message without changing the note.
- Templates editor: the single occlusion template has no front/back text; it shows mode and
  shape-editor settings instead.
- Schema: one main-library migration for `occlusion_group_id` (or the mapping table) when
  the slice starts; the media companion schema is unchanged.

## Slicing

1. **IO-1 — type and generation:** note type, fields, occlusion JSON, card generation and
   reconciliation, read-only renderer driven by seeded documents; tests for scheduling
   retention across edits.
2. **IO-2 — authoring:** canvas editor, shape tools, grouping, labels, undo/redo.
3. **IO-3 — polish:** modes, Toggle Masks, accessibility, Library JSON/CSV round-trip,
   help topic, documentation gate.

## Open questions

- Image ownership when a note is copied: reuse the same `media:<uuid>` or duplicate the
  image bytes? Reuse is cheaper and the media store already supports shared references.
- Media garbage collection with soft-deleted notes: ADR 0105 treats soft-deleted notes as
  not protecting media, so an occlusion note in the recycle bin can lose its image.
- Hosted storage and thumbnails for large occlusion images.
- Anki `.apkg` import and Image Occlusion Enhanced interop remain out of scope; the
  native single-note JSON model is the migration target if it is added.
