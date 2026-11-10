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

The note editor replaces its field list with an Image Occlusion canvas built on the media
store. It mirrors native Anki's editor:

- Choose or replace an image through the media upload API; store the returned
  `media:<uuid>` in `image`. Paste a PNG/JPEG/WebP anywhere in the editor, or drop one on
  the canvas, to set or replace it.
- Left tool rail: Select, Rectangle, Ellipse, Polygon, Freehand, Text, Arrow. A new shape
  is selected immediately with eight resize handles; drag to move, drag a handle to resize.
  A round rotate handle above the selection rotates it (Shift snaps to 15°); rotation is
  stored per shape as clockwise degrees and applies to masks and annotations.
- Top bar: undo/redo, zoom in/out/fit, grid, snap, mask visibility, delete, duplicate, and
  group/ungroup. A permanently visible options row under it holds Mode, Card mask color,
  Card opacity (10%–100%), and Snap. `Ctrl/Cmd+D` duplicates, `Ctrl/Cmd+Z`/`Shift+Z` undo
  and redo, and Delete removes the selection.
- The canvas is a pixel-sized stage derived from the available width and zoom; the
  image and SVG overlay share that box, masks are clipped to it, and drawing is disabled
  until the image has loaded. This keeps portrait images and low zoom levels aligned.
- The canvas fills the editor pane's available height. The image is fitted into it at 100%
  using both width and height (`min(viewportW/imageW, viewportH/imageH)`), so a portrait
  image uses the full height and is centered. Editor masks use the options row's Card mask
  color and Card opacity, with a hairline black border; toggling mask visibility keeps the
  border and removes the fill. The ordinary text-formatting toolbar is not shown for this
  note type, so the pane's scroll area starts at the occlusion editor. Header, Back Extra,
  and Comments follow below and the editor pane scrolls to them.
- Freehand traces a mask; Text places a label; Arrow draws an annotation. Labels and arrows
  never create cards.
- The mode, mask color (`#rrggbb`), and opacity are saved in the `occlusion` document with
  the note. Group/ungroup selected masks; the document saves with the note.
- The note editor preview, template preview, preview window, Review, Browser hover, and
  Quick Search render the same masks and annotations.
- Fast Add does not author occlusion notes (no quick-add compatibility). CSV import maps the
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

### Touchpoints

- Backend discriminator: `NoteType.kind` (`modules/content/models.py`) gains
  `image_occlusion`; rendering and validation branch on the template's `kind`.
- Workbench: every `kind` branch (Note Types panel, note editor, preview, quick add,
  template editor, options, fields editor) needs an occlusion case.
- Note-type conversion: disable to and from occlusion in both directions (422 and disabled
  picker), like the Multiple Choice family rule in `_validate_type_change`.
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
