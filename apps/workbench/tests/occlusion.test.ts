import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  emptyOcclusionDocument,
  occlusionCardGroups,
  occlusionImageAlt,
  occlusionMediaId,
  occlusionShapesForGroup,
  occlusionViewFromFields,
  parseOcclusion,
  serializeOcclusion,
  type OcclusionDocumentData,
} from "../src/noteTypes/occlusion";

const MEDIA = "![cell](media:00000000-0000-4000-8000-00000000abcd)";

function noteType(): NoteTypeOut {
  return {
    note_type_id: "00000000-0000-4000-8000-000000000007",
    key: "image_occlusion",
    name: "Image Occlusion",
    kind: "image_occlusion",
    is_builtin: true,
    note_count: 0,
    latex_header: null,
    latex_footer: null,
    latex_svg: false,
    allows_multiple_correct: false,
    quick_add: false,
    fields: [
      "occlusion",
      "image",
      "header",
      "back_extra",
      "comments",
    ].map((name, ordinal) => ({
      name,
      ordinal,
      required: name === "occlusion" || name === "image",
      field_type: "text",
      rtl: false,
      font_name: null,
      font_size: null,
      html_editor: false,
      collapsed: false,
      description: "",
      exclude_from_search: name === "occlusion",
      sort_field: false,
    })),
    templates: [
      {
        template_id: "t",
        key: "occlusion",
        name: "Image Occlusion",
        ordinal: 0,
        render: {
          kind: "image_occlusion",
          field: "occlusion",
          image_field: "image",
          header_field: "header",
          extra_field: "back_extra",
        },
      },
    ],
  } as unknown as NoteTypeOut;
}

function document(
  mode: OcclusionDocumentData["mode"] = "hide_all_guess_one",
): OcclusionDocumentData {
  return {
    version: 1,
    mode,
    shapes: [
      {
        id: "s1",
        kind: "rect",
        group: "g1",
        points: [
          [0.1, 0.1],
          [0.3, 0.3],
        ],
        angle: 0,
        fill: "#e5ff73",
      },
      {
        id: "s2",
        kind: "ellipse",
        group: "g1",
        points: [
          [0.4, 0.4],
          [0.6, 0.6],
        ],
        angle: 0,
      },
      {
        id: "s3",
        kind: "polygon",
        group: null,
        points: [
          [0.7, 0.7],
          [0.8, 0.7],
          [0.75, 0.9],
        ],
        angle: 0,
      },
    ],
    maskColor: "#ffeba2",
    maskOpacity: 1,
  };
}

describe("occlusion documents", () => {
  it("parses and round-trips a document", () => {
    const parsed = parseOcclusion(serializeOcclusion(document()));
    expect(parsed).toEqual(document());
  });

  it("treats malformed JSON and unknown shapes leniently", () => {
    expect(parseOcclusion("not json")).toBeNull();
    const parsed = parseOcclusion(
      JSON.stringify({
        version: 1,
        mode: "hide_all_guess_one",
        shapes: [{ id: "x", kind: "unknown", points: [[0, 0]] }],
      }),
    );
    expect(parsed?.shapes).toEqual([]);
    const badFill = parseOcclusion(
      JSON.stringify({
        version: 1,
        mode: "hide_all_guess_one",
        shapes: [
          { id: "x", kind: "rect", points: [[0, 0], [1, 1]], fill: "yellow" },
        ],
      }),
    );
    expect(badFill?.shapes[0]?.fill).toBeUndefined();
  });

  it("returns an empty document with the stock mode", () => {
    expect(emptyOcclusionDocument()).toEqual({
      version: 1,
      mode: "hide_all_guess_one",
      shapes: [],
      maskColor: "#ffeba2",
      maskOpacity: 1,
    });
  });
});

describe("occlusion card groups", () => {
  it("groups shapes by group id and keeps ungrouped shapes separate", () => {
    expect(occlusionCardGroups(document())).toEqual(["g1", "s3"]);
    expect(
      occlusionShapesForGroup(document(), "g1").map((shape) => shape.id),
    ).toEqual(["s1", "s2"]);
    expect(
      occlusionShapesForGroup(document(), "s3").map((shape) => shape.id),
    ).toEqual(["s3"]);
  });

  it("returns one target group for Hide All, Reveal All", () => {
    expect(occlusionCardGroups(document("hide_all_reveal_all"))).toEqual([""]);
  });

  it("skips text and arrow annotations", () => {
    const withLabels = document();
    withLabels.shapes.push({
      id: "t1",
      kind: "text",
      points: [[0.5, 0.5]],
      text: "label",
    });
    withLabels.shapes.push({
      id: "a1",
      kind: "arrow",
      points: [
        [0.1, 0.1],
        [0.5, 0.5],
      ],
    });
    expect(occlusionCardGroups(withLabels)).toEqual(["g1", "s3"]);
  });

  it("preserves mask color, opacity, and rotation", () => {
    const source = document();
    source.maskColor = "#112233";
    source.maskOpacity = 0.5;
    source.shapes[0] = { ...source.shapes[0]!, angle: 45 };
    const parsed = parseOcclusion(serializeOcclusion(source));
    expect(parsed?.maskColor).toBe("#112233");
    expect(parsed?.maskOpacity).toBe(0.5);
    expect(parsed?.shapes[0]?.angle).toBe(45);
    expect(parsed?.shapes[0]?.fill).toBe("#e5ff73");
  });
});

describe("occlusion views", () => {
  it("extracts the media reference and alt text", () => {
    expect(occlusionMediaId(MEDIA)).toBe(
      "00000000-0000-4000-8000-00000000abcd",
    );
    expect(occlusionMediaId("https://example.com/cell.png")).toBe("");
    expect(occlusionImageAlt(MEDIA)).toBe("cell");
  });

  it("selects the card's target group by ordinal", () => {
    const fields = {
      occlusion: serializeOcclusion(document()),
      image: MEDIA,
      header: "Cell",
      back_extra: "Mitochondria",
    };
    const first = occlusionViewFromFields(noteType(), fields, 0);
    expect(first?.targetGroup).toBe("g1");
    expect(first?.mediaId).toBe("00000000-0000-4000-8000-00000000abcd");
    expect(first?.header).toBe("Cell");
    expect(first?.backExtra).toBe("Mitochondria");
    expect(occlusionViewFromFields(noteType(), fields, 1)?.targetGroup).toBe(
      "s3",
    );
    expect(occlusionViewFromFields(noteType(), fields, 5)?.targetGroup).toBe(
      "g1",
    );
  });

  it("uses an empty target for Hide All, Reveal All", () => {
    const fields = {
      occlusion: serializeOcclusion(document("hide_all_reveal_all")),
      image: MEDIA,
    };
    expect(
      occlusionViewFromFields(noteType(), fields, 0)?.targetGroup,
    ).toBe("");
  });
});
