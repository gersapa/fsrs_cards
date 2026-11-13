---
title: "0108 — Image Occlusion note type"
summary: "ADR 0030 excluded Image Occlusion because it needs an image-mask editor; ADR 0105 delivered the companion media store but left occlusion out. ADR 0106…"
status: "Accepted"
date: "2026-11-09"
---

# 0108 — Image Occlusion note type

- **Status:** Accepted
- **Date:** 2026-11-09
- **Amends:** ADR 0030, ADR 0105
- **Related:** ADR 0106, ADR 0107

## Context

ADR 0030 excluded Image Occlusion because it needs an image-mask editor; ADR 0105
delivered the companion media store but left occlusion out. ADR 0106 completed Cloze's
stock Back Extra. Image Occlusion is the last Anki stock note type missing from
fsrs_cards.

Anki's stock type holds one image plus a mask document. Each mask shape, or each grouped
set of shapes, becomes a card; cards are scheduled independently. The assessment and the
Anki/IO Enhanced comparison are in [Image Occlusion](../architecture/image-occlusion.md).

## Decision

### Note type

A shared built-in `image_occlusion` (ID `…0007`) with one non-removable template and the
fields `occlusion` (mask JSON, required, excluded from search), `image` (required
`media:<uuid>` reference), `header`, `back_extra`, and `comments`. The template render spec
carries `kind: "image_occlusion"`, `field: "occlusion"`, `image_field: "image"`,
`header_field: "header"`, and `extra_field: "back_extra"`.

- `occlusion` and `image` are structural: the Fields editor refuses to delete them.
  `header`, `back_extra`, and `comments` are ordinary editable fields.
- The template has no front/back text. The Cards window shows its structural bindings and
  CSS only, like a cloze template.
- Note-type conversion to or from Image Occlusion is refused (422, picker disabled).
  Fast Add does not author it.
- Migration `0039_image_occlusion` seeds the built-in in existing libraries and bumps the
  schema to 37; a fresh database seeds it from the live built-in tuple.

### Mask document

The `occlusion` field stores versioned JSON (version 1):

```json
{
  "version": 1,
  "mode": "hide_all_guess_one",
  "mask_color": "#1f2937",
  "mask_opacity": 0.92,
  "shapes": [
    {"id": "<shape-uuid>", "kind": "rect", "group": "<group-uuid>|null",
     "points": [[0.12, 0.2], [0.3, 0.42]], "angle": 0},
    {"id": "<shape-uuid>", "kind": "arrow", "points": [[0.1, 0.1], [0.5, 0.5]],
     "angle": 0}
  ]
}
```

Coordinates are normalized fractions of the image. Shape kinds are `rect`, `ellipse`,
`polygon`, `freehand`, `text`, and `arrow`; `text` and `arrow` are annotations that render
on the card but never generate cards. A shape without `group` is its own group. Modes are
`hide_all_guess_one`, `hide_one_guess_one`, and `hide_all_reveal_all`; the last presents
one card for the whole image. `mask_color` is `#rrggbb` and `mask_opacity` is 0–1. Each
shape's optional `angle` is clockwise degrees normalized to 0–360 and rotates the mask or
annotation about its bounding-box center; it never affects card generation or ordinals.

### Card generation and review

- Card generation parses the document and emits one card per mask group in draw order;
  text and arrow annotations are skipped. Template key plus ordinal is the reconciliation
  key, so geometry edits inside a group preserve the card's FSRS state; adding a group
  appends cards, and removing one soft-deletes its card. Reordering groups can move
  scheduling between ordinals; stable group IDs are a later refinement.
- The content payload gains a structured `occlusion` object (image reference, media ID, alt
  text, mode, target group, shapes including annotations, header, back extra, mask color,
  opacity). The server leaves the answer text as header plus Back Extra; the workbench
  renderer owns the masks.
- Review, the note editor preview, the template preview, and the preview window render the
  image with SVG masks. `hide_all_guess_one` hides every mask and reveals the target on the
  answer; `hide_one_guess_one` hides only the target; `hide_all_reveal_all` reveals every
  mask on the answer. A Toggle Masks control reveals all on the answer. Text labels and
  amber arrows render in every state.
- The image field must contain a `media:<uuid>` reference; the media store supplies bytes,
  usage counting, deletion protection, and backup pairing.

- The note editor replaces the field list with a native-Anki-style canvas: a left tool rail
  (select, rectangle, ellipse, polygon, freehand, text, arrow) and a top bar (undo/redo,
  zoom in/out/fit, grid, snap, mask visibility, delete, duplicate, group/ungroup). A
  permanently visible options row holds mode, card mask color, card opacity (10%–100%), and
  snap. A new shape is selected immediately with eight resize handles; drag to move, drag a
  handle to resize, and drag the round handle above the selection to rotate (Shift snaps to
  15°). Delete removes it, Ctrl/Cmd+D duplicates, and Ctrl/Cmd+Z/Y undo/redo. Freehand
  traces a mask, text places a label, and arrow draws an annotation. Header, Back Extra, and
  Comments sit below the canvas. Paste or drop a PNG/JPEG/WebP anywhere in the editor to set
  or replace the image. The canvas fills the editor pane's available height, and the image
  is fitted into it at 100% (like Anki), with editor masks drawn in the card mask color and
  opacity and a hairline black border; the ordinary text-formatting toolbar is hidden for
  this note type. The Header, Back Extra, and Comments fields follow below and the pane
  scrolls to them. The canvas is a pixel-sized stage derived from the fitted image size and
  zoom, so the image and SVG overlay always share one box and masks are clipped to it;
  drawing waits for the image to load.

### Deferred

- Stable group IDs across group reorder, `.apkg`/IO Enhanced interop, media bytes in
  JSON/CSV export, and hosted thumbnails remain out of
  scope.

## Consequences

- The main schema increments to 37; the media companion schema is unchanged.
- The OpenAPI snapshot and generated client gain the `SessionOcclusionOut` payload.
- The template render map stays a free-form structure, so no new OpenAPI field types are
  needed for the render bindings.
- Drafts that reference a missing media ID render the `[alt]` fallback, matching ADR 0105.
- Older Library JSON exports do not know this built-in; they can carry notes only after the
  type exists. Custom Image Occlusion copies remain possible through the usual clone path.
