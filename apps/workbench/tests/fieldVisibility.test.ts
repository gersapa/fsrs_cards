import type { NoteTypeFieldOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  adjacentField,
  firstFocusableField,
  visibleFieldDefs,
} from "../src/noteEditor/fieldVisibility";

function field(name: string): NoteTypeFieldOut {
  return {
    collapsed: false,
    description: null,
    exclude_from_search: false,
    field_type: "text",
    font_name: null,
    font_size: null,
    html_editor: false,
    name,
    ordinal: 0,
    required: false,
    rtl: false,
    sort_field: false,
  };
}

const front = field("front");
const back = field("back");
const answer = field("answer");
const occlusion = field("occlusion");

describe("editor field visibility", () => {
  it("leaves ordinary fields in place", () => {
    expect(visibleFieldDefs([front, back], null, [])).toEqual([front, back]);
  });

  it("drops the choice correct-answer field", () => {
    expect(visibleFieldDefs([front, answer, back], "answer", [])).toEqual([
      front,
      back,
    ]);
  });

  it("drops the image-occlusion image and mask fields", () => {
    expect(
      visibleFieldDefs([front, occlusion, back], null, [
        "occlusion",
        "image",
      ]),
    ).toEqual([front, back]);
  });

  it("focuses the first field that is not collapsed", () => {
    expect(
      firstFocusableField([front, back], {
        collapsed: { front: true },
        hidden: false,
      }),
    ).toBe(back);
  });

  it("does not focus while the mask editor hides the field list", () => {
    expect(
      firstFocusableField([front, back], { collapsed: {}, hidden: true }),
    ).toBeNull();
  });

  it("does not focus when every field is collapsed", () => {
    expect(
      firstFocusableField([front], {
        collapsed: { front: true },
        hidden: false,
      }),
    ).toBeNull();
  });

  it("picks the adjacent field in either direction", () => {
    expect(
      adjacentField([front, back, answer], { hidden: false }, "front", 1),
    ).toBe(back);
    expect(
      adjacentField([front, back, answer], { hidden: false }, "answer", -1),
    ).toBe(back);
  });

  it("stops at the first and last field", () => {
    expect(
      adjacentField([front, back], { hidden: false }, "front", -1),
    ).toBeNull();
    expect(
      adjacentField([front, back], { hidden: false }, "back", 1),
    ).toBeNull();
  });

  it("has no neighbor while the mask editor hides the field list", () => {
    expect(
      adjacentField([front, back], { hidden: true }, "front", 1),
    ).toBeNull();
  });

  it("ignores a field name that is not rendered", () => {
    expect(
      adjacentField([front, back], { hidden: false }, "missing", 1),
    ).toBeNull();
  });
});
